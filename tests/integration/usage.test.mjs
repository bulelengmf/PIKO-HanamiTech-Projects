import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { requireApprovedOperationalTestTarget as validateTarget } from "../../scripts/cloud-target.mjs";
const PROJECT_REF = process.env.SUPABASE_PROJECT_REF || "__unset__";

const enabled = process.env.PIKO_ALLOW_DEV_WRITE === PROJECT_REF && process.env.PIKO_OPERATIONAL_TEST_APPROVAL === PROJECT_REF && !!process.env.DATABASE_URL;
async function withDatabase(action) {
  const db = new pg.Client(validateTarget(process.env));
  try { await db.connect(); return await action(db); } finally { await db.end(); }
}
async function invoke(db, actor, fn, args) {
  await db.query("begin");
  try {
    await db.query("select set_config('request.jwt.claim.sub',$1,true)", [actor]);
    await db.query("set local role authenticated");
    const row = await db.query("select public." + fn + "(" + args.map((_, i) => "$" + (i + 1)).join(",") + ") result", args);
    await db.query("commit"); return row.rows[0].result;
  } catch (error) { await db.query("rollback"); throw error; }
}
async function fixture(db, unit = "pcs", amount = "5") {
  const users = Object.fromEntries((await db.query("select role,user_id from piko_private.app_users where is_active and provisioning_state='ready' and display_name='Dev '||role")).rows.map((row) => [row.role, row.user_id]));
  assert.equal(Object.keys(users).length, 3);
  const category = await invoke(db, users.management, "piko_save_category", [null, "Test usage " + randomUUID(), true]);
  const item = await invoke(db, users.management, "piko_save_item", [null, category, "T-" + randomUUID(), "Susu UHT", unit, "2", true]);
  await invoke(db, users.management, "piko_opening", [randomUUID(), item, amount, unit]);
  return { users, item, payload: { item_id: item, quantity: "1", expected_unit: unit, kind: "NON_SALE_USAGE", reason: "ROUTINE", note: null, source: null, reference: null, window_start: null, window_end: null } };
}

test("P3 usage entrypoint denies an unprovisioned identity before examining payload", { skip: !enabled }, async () => withDatabase(async (db) => {
  await assert.rejects(invoke(db, randomUUID(), "piko_post_usage", [randomUUID(), {}]), { code: "42501" });
}));

test("P3 unknown-cost usage posts once, canonical retry recovers and actor binding holds", { skip: !enabled }, async () => withDatabase(async (db) => {
  const { users, item, payload } = await fixture(db);
  const key = randomUUID();
  const result = await invoke(db, users.barista, "piko_post_usage", [key, { ...payload, quantity: "1.000", note: " Test pemakaian " }]);
  assert.equal(result.itemId, item); assert.equal(result.quantity, "4"); assert.ok(result.usageId); assert.ok(result.committedAt);
  assert.deepEqual(await invoke(db, users.barista, "piko_post_usage", [key, { ...payload, note: "Test pemakaian" }]), result);
  await assert.rejects(invoke(db, users.barista, "piko_post_usage", [key, { ...payload, quantity: "2" }]), /IDEMPOTENCY_CONFLICT/);
  assert.deepEqual(await invoke(db, users.barista, "piko_usage_operation", [key]), { status: "committed", result });
  await assert.rejects(invoke(db, users.management, "piko_usage_operation", [key]), { code: "42501" });
  const balance = (await db.query("select qty_base::text qty,inventory_value::text value,cost_is_complete complete from piko_private.stock_balances where item_id=$1", [item])).rows[0];
  assert.deepEqual(balance, { qty: "4.000000", value: null, complete: false });
  const lines = (await db.query("select count(*)::int count from piko_private.manual_usages where item_id=$1", [item])).rows[0];
  assert.equal(lines.count, 1);
}));

test("P3 structured notes, raw quantity and field guards cannot be bypassed through RPC", { skip: !enabled }, async () => withDatabase(async (db) => {
  const { users, item, payload } = await fixture(db);
  for (const reason of ["EXPIRED", "DAMAGED", "LOST", "OTHER"]) {
    await assert.rejects(invoke(db, users.barista, "piko_post_usage", [randomUUID(), { ...payload, kind: "WASTE", reason, note: " " }]));
  }
  for (const blank of ["\t\n", "\u00a0"]) {
    await assert.rejects(invoke(db, users.barista, "piko_post_usage", [randomUUID(), { ...payload, kind: "WASTE", reason: "OTHER", note: blank }]));
  }
  for (const change of [{ kind: "WASTE" }, { reason: "CUSTOM" }, { kind: "CSV_SALE" }, { quantity: "0" }, { quantity: "1.5" }, { quantity: "1.0000000" }, { quantity: 1 }, { unit_cost: "99" }, { role: "management" }]) {
    await assert.rejects(invoke(db, users.barista, "piko_post_usage", [randomUUID(), { ...payload, ...change }]));
  }
  assert.equal((await db.query("select qty_base::text qty from piko_private.stock_balances where item_id=$1", [item])).rows[0].qty, "5.000000");
  const waste = await invoke(db, users.management, "piko_post_usage", [randomUUID(), { ...payload, kind: "WASTE", reason: "DAMAGED", note: "Kemasan rusak saat pemeriksaan" }]);
  assert.equal(waste.quantity, "4");
  await assert.rejects(invoke(db, users.purchaser, "piko_post_usage", [randomUUID(), payload]), { code: "42501" });
}));

test("P3 concurrent valid deductions cannot make stock negative", { skip: !enabled }, async () => withDatabase(async (db) => {
  const { users, item, payload } = await fixture(db);
  const clients = [new pg.Client(validateTarget(process.env)), new pg.Client(validateTarget(process.env))];
  try {
    await Promise.all(clients.map((client) => client.connect()));
    const outcomes = await Promise.allSettled(clients.map((client) => invoke(client, users.barista, "piko_post_usage", [randomUUID(), { ...payload, quantity: "4" }])));
    assert.equal(outcomes.filter((outcome) => outcome.status === "fulfilled").length, 1);
    assert.equal(outcomes.filter((outcome) => outcome.status === "rejected").length, 1);
    assert.equal((await db.query("select qty_base::text qty from piko_private.stock_balances where item_id=$1", [item])).rows[0].qty, "1.000000");
    assert.equal((await db.query("select count(*)::int count from piko_private.manual_usages where item_id=$1", [item])).rows[0].count, 1);
  } finally { await Promise.all(clients.map((client) => client.end())); }
}));

test("P3 fallback source identities and overlapping coverage are protected independently of keys", { skip: !enabled }, async () => withDatabase(async (db) => {
  const { users, payload } = await fixture(db, "g", "10");
  const key = randomUUID();
  const sale = { ...payload, kind: "SALE_FALLBACK", source: "SYNTH_POS", reference: "sale-" + randomUUID(), window_start: "2026-01-01T09:00:00+08:00", window_end: "2026-01-01T10:00:00+08:00" };
  const result = await invoke(db, users.barista, "piko_post_usage", [key, sale]);
  assert.deepEqual(await invoke(db, users.barista, "piko_post_usage", [key, { ...sale, window_start: "2026-01-01T01:00:00Z", window_end: "2026-01-01T02:00:00Z" }]), result);
  await assert.rejects(invoke(db, users.barista, "piko_post_usage", [randomUUID(), sale]));
  await assert.rejects(invoke(db, users.barista, "piko_post_usage", [randomUUID(), { ...sale, reference: "other-" + randomUUID() }]), /SALE_COVERAGE_CONFLICT/);
  const adjacent = await invoke(db, users.management, "piko_post_usage", [randomUUID(), { ...sale, reference: "next-" + randomUUID(), window_start: "2026-01-01T02:00:00Z", window_end: "2026-01-01T03:00:00Z" }]);
  assert.equal(adjacent.quantity, "8");
}));

test("P3 history paginates physical fields and never exposes valuation", { skip: !enabled }, async () => withDatabase(async (db) => {
  const { users, item, payload } = await fixture(db);
  await invoke(db, users.barista, "piko_post_usage", [randomUUID(), payload]);
  await invoke(db, users.management, "piko_post_usage", [randomUUID(), payload]);
  for (const role of ["barista", "management"]) {
    const first = await invoke(db, users[role], "piko_movement_history", [item, 0, 1]);
    const second = await invoke(db, users[role], "piko_movement_history", [item, 1, 1]);
    assert.equal(first.total, 3); assert.equal(first.rows.length, 1);
    assert.notEqual(first.rows[0].id, second.rows[0].id);
    for (const row of [first.rows[0], second.rows[0]]) {
      assert.equal(typeof row.quantity, "string");
      for (const field of ["unit_cost", "avg_cost", "inventory_value", "cost_is_complete", "delta_value", "basis_value"]) assert.equal(Object.hasOwn(row, field), false);
    }
  }
  assert.deepEqual(await invoke(db, users.purchaser, "piko_movement_history", [item, 0, 25]), { rows: [], total: 0 });
}));
