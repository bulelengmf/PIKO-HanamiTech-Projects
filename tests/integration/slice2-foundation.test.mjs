import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { requireDisposableTestTarget as validateTarget } from "../../scripts/cloud-target.mjs";
const PROJECT_REF = process.env.SUPABASE_PROJECT_REF || "__unset__";

const enabled = process.env.PIKO_ALLOW_DEV_WRITE === PROJECT_REF && !!process.env.DATABASE_URL;
async function database(action) {
  const db = new pg.Client(validateTarget(process.env));
  try { await db.connect(); return await action(db); } finally { await db.end(); }
}

test("S2 numeric foundation preserves exact products, nonzero tiny WAC and cumulative residual", { skip: !enabled }, async () => database(async (db) => {
  const result = await db.query(`select
    piko_private._s2_cost('9999999999999999.999999999999')::text as max_price,
    piko_private._s2_cost(null)::text as unknown_price,
    piko_private._s2_wac(0.000000000000000001,999999999999.999999)::numeric(46,30)::text as tiny_wac,
    piko_private._s2_allocate_cost(0.000000000000000001,3,1)::numeric(46,18)::text as first,
    piko_private._s2_allocate_cost(0.000000000000000001,3,2)::numeric(46,18)::text as second,
    piko_private._s2_allocate_cost(0.000000000000000001,3,3)::numeric(46,18)::text as exhausted,
    (piko_private._s2_cost('0.000000000001') * 0.000001)::numeric(46,18)::text as exact_product`);
  assert.deepEqual(result.rows[0], {
    max_price: "9999999999999999.999999999999", unknown_price: null,
    tiny_wac: "0.000000000000000000000000000001",
    first: "0.000000000000000000", second: "0.000000000000000001",
    exhausted: "0.000000000000000001", exact_product: "0.000000000000000001",
  });
  const ties = await db.query("select piko_private._s2_allocate_cost(0.000000000000000001,2,1)::numeric(46,18)::text as half, piko_private._s2_allocate_cost(168000,13,13)::numeric(46,18)::text as full");
  assert.equal(ties.rows[0].half, "0.000000000000000001");
  assert.equal(ties.rows[0].full, "168000.000000000000000000");
  // All 997 tiny allocations telescope to the exact original amount without a negative step.
  const steps = await db.query(`with a as (select n,piko_private._s2_allocate_cost(0.000000000000000007,997,n) amount from generate_series(0,997) n), d as (select amount-lag(amount,1,0::numeric) over(order by n) delta from a) select min(delta)>=0 as monotone,sum(delta)=0.000000000000000007 as conserved from d`);
  assert.deepEqual(steps.rows[0], { monotone: true, conserved: true });
}));

test("S2 numeric boundaries reject nonfinite, overprecision and overflow without silent casts", { skip: !enabled }, async () => database(async (db) => {
  for (const value of ["NaN", "Infinity", "-1", "+1", "1e3", "1.0000000000001", "10000000000000000", "1,5", ""]) {
    await assert.rejects(db.query("select piko_private._s2_cost($1)", [value]));
  }
  for (const [basis, qty, used] of [["1", "0", "0"], ["1", "3", "4"], ["-1", "3", "1"], ["NaN", "3", "1"]]) {
    await assert.rejects(db.query("select piko_private._s2_allocate_cost($1,$2,$3)", [basis, qty, used]));
  }
  const max = await db.query("select (piko_private._s2_cost('9999999999999999.999999999999') * 999999999999.999999)::numeric(46,18) > 0 as fits");
  assert.equal(max.rows[0].fits, true);
}));

test("S2 private tables and internal helpers remain default-deny", { skip: !enabled }, async () => database(async (db) => {
  const tables = ["movement_order", "valuation_events", "valuation_corrections", "manual_usages", "purchase_requests", "purchase_request_lines", "purchases", "purchase_lines", "approvals", "receivings", "receiving_lines"];
  for (const name of tables) {
    const metadata = await db.query("select relrowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='piko_private' and c.relname=$1", [name]);
    assert.equal(metadata.rows[0]?.relrowsecurity, true, name + " RLS");
    await db.query("begin");
    try {
      await db.query("set local role authenticated");
      await assert.rejects(db.query('select * from piko_private."' + name + '"'), { code: "42501" });
    } finally { await db.query("rollback"); }
  }
  const grants = await db.query("select has_function_privilege('authenticated','piko_private._s2_cost(text)','EXECUTE') as allowed");
  assert.equal(grants.rows[0].allowed, false);
}));

test("S2 operations cannot commit without a result and can complete inside subtransactions", { skip: !enabled }, async () => database(async (db) => {
  const actor = (await db.query("select user_id from piko_private.app_users where display_name='Dev management' and is_active and provisioning_state='ready'")).rows[0]?.user_id;
  assert.ok(actor);
  const key = randomUUID();
  await db.query("begin");
  try {
    await db.query("select set_config('request.jwt.claim.sub',$1,true)", [actor]);
    await db.query("select piko_private._s2_claim('request',$1,'{}'::jsonb)", [key]);
    await assert.rejects(db.query("commit"), /OPERATION_INCOMPLETE/);
  } finally { await db.query("rollback"); }
  assert.equal((await db.query("select count(*)::text as count from piko_private.posting_operations where idempotency_key=$1", [key])).rows[0].count, "0");
  await db.query("begin");
  try {
    await db.query("select set_config('request.jwt.claim.sub',$1,true)", [actor]);
    await db.query(`do $$ declare op jsonb; begin begin
      op:=piko_private._s2_claim('request',gen_random_uuid(),'{}'::jsonb);
      perform piko_private._s2_complete((op->>'id')::uuid,'{"checked":true}'::jsonb);
      exception when others then raise; end; end $$`);
    await db.query("set constraints all immediate");
  } finally { await db.query("rollback"); }
}));

test("S2 foundation keeps opening once per item and creates immutable unknown valuation history", { skip: !enabled }, async () => database(async (db) => {
  const actor = (await db.query("select user_id from piko_private.app_users where display_name='Dev management' and is_active and provisioning_state='ready'")).rows[0]?.user_id;
  assert.ok(actor);
  async function rpc(fn, args) {
    await db.query("begin");
    try {
      await db.query("select set_config('request.jwt.claim.sub',$1,true)", [actor]);
      await db.query("set local role authenticated");
      const out = await db.query("select public." + fn + "(" + args.map((_, i) => "$" + (i + 1)).join(",") + ") result", args);
      await db.query("commit"); return out.rows[0].result;
    } catch (error) { await db.query("rollback"); throw error; }
  }
  const category = await rpc("piko_save_category", [null, "Test S2 foundation " + randomUUID(), true]);
  const item = await rpc("piko_save_item", [null, category, "T-" + randomUUID(), "Susu UHT", "pcs", "2", true]);
  const key = randomUUID();
  const opening = await rpc("piko_opening", [key, item, "0", "pcs"]);
  assert.deepEqual(await rpc("piko_opening", [key, item, "0", "pcs"]), opening);
  await assert.rejects(rpc("piko_opening", [randomUUID(), item, "0", "pcs"]));
  const history = await db.query("select o.sequence::text,v.cost_is_complete,v.value_after::text,v.avg_after::text from piko_private.movement_order o join piko_private.valuation_events v on v.movement_id=o.movement_id where o.item_id=$1", [item]);
  assert.deepEqual(history.rows, [{ sequence: "1", cost_is_complete: false, value_after: null, avg_after: null }]);
  await db.query("begin");
  try { await assert.rejects(db.query("update piko_private.valuation_events set cost_is_complete=true where item_id=$1", [item]), /POSTED_IMMUTABLE/); }
  finally { await db.query("rollback"); }
}));

test("S2 physical posting keeps WAC, settles exhaustion, permits unknown cost and rejects overdraft atomically", { skip: !enabled }, async () => database(async (db) => {
  const actor = (await db.query("select user_id from piko_private.app_users where display_name='Dev management' and is_active and provisioning_state='ready'")).rows[0]?.user_id;
  assert.ok(actor);
  await db.query("begin");
  try {
    await db.query("select set_config('request.jwt.claim.sub',$1,true)", [actor]);
    const category = (await db.query("select public.piko_save_category(null,$1,true) id", ["Test S2 rollback " + randomUUID()])).rows[0].id;
    const item = (await db.query("select public.piko_save_item(null,$1,$2,'Susu UHT','pcs','2',true) id", [category, "T-" + randomUUID()])).rows[0].id;
    await db.query("select public.piko_opening($1,$2,'0','pcs')", [randomUUID(), item]);
    async function move(type, qty, price = null, key = randomUUID()) {
      const kind = type === "RECEIVING" ? "receiving" : "usage";
      const claimed = (await db.query("select piko_private._s2_claim($1,$2,$3::jsonb) data", [kind, key, JSON.stringify({ item, type, qty, price })])).rows[0].data;
      if (claimed.replay) return claimed.result;
      const result = (await db.query("select piko_private._s2_post_movement($1,$2,$3,$4,'pcs',$5) data", [claimed.id, item, type, qty, price])).rows[0].data;
      await db.query("select piko_private._s2_complete($1,$2::jsonb)", [claimed.id, JSON.stringify(result)]);
      return result;
    }
    async function balance() {
      return (await db.query("select qty_base::text qty,inventory_value::text value,avg_cost::text average,cost_is_complete complete from piko_private.stock_balances where item_id=$1", [item])).rows[0];
    }
    const firstKey = randomUUID();
    const first = await move("RECEIVING", "5", "12000", firstKey);
    await move("NON_SALE_USAGE", "4");
    assert.deepEqual(await balance(), { qty: "1.000000", value: "12000.000000000000000000", average: "12000.000000000000000000000000000000", complete: true });
    await move("RECEIVING", "12", "13000");
    assert.deepEqual(await balance(), { qty: "13.000000", value: "168000.000000000000000000", average: "12923.076923076923076923076923076923", complete: true });
    assert.deepEqual(await move("RECEIVING", "5", "12000", firstKey), first);
    await move("WASTE", "13");
    assert.deepEqual(await balance(), { qty: "0.000000", value: "0.000000000000000000", average: null, complete: true });
    await move("RECEIVING", "1", "2");
    assert.equal((await balance()).value, "2.000000000000000000");
    await move("RECEIVING", "1");
    assert.deepEqual(await balance(), { qty: "2.000000", value: null, average: null, complete: false });
    await move("NON_SALE_USAGE", "2");
    assert.deepEqual(await balance(), { qty: "0.000000", value: null, average: null, complete: false });
    await move("RECEIVING", "1", "0.000000000001");
    const before = await balance();
    await db.query("savepoint rejected_post");
    try { await assert.rejects(move("WASTE", "2"), /INSUFFICIENT_STOCK/); }
    finally { await db.query("rollback to savepoint rejected_post"); }
    assert.deepEqual(await balance(), before);
    const conserved = await db.query("select b.qty_base=sum(m.delta_base_qty) as matches from piko_private.stock_balances b join piko_private.inventory_movements m on m.item_id=b.item_id where b.item_id=$1 group by b.qty_base", [item]);
    assert.equal(conserved.rows[0].matches, true);
    await db.query("set constraints all immediate");
  } finally { await db.query("rollback"); }
}));
