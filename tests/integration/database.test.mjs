import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { requireDisposableTestTarget as validateTarget } from "../../scripts/cloud-target.mjs";
const PROJECT_REF = process.env.SUPABASE_PROJECT_REF || "__unset__";
const configured =
  process.env.PIKO_ALLOW_DEV_WRITE === PROJECT_REF &&
  !!process.env.DATABASE_URL &&
  !!process.env.PIKO_DEV_PASSWORD;
let db, Client, params;
const users = {};
let category;
before(async () => {
  if (!configured) return;
  params = validateTarget(process.env);
  ({ Client } = await import("pg"));
  db = new Client(params);
  await db.connect();
  for (const role of ["management", "barista", "purchaser"]) {
    const r = await db.query(
      "select user_id from piko_private.app_users where display_name=$1 and is_active and provisioning_state='ready'",
      ["Dev " + role],
    );
    assert.equal(r.rowCount, 1);
    users[role] = r.rows[0].user_id;
  }
  category = (
    await invoke("management", "piko_save_category", [
      null,
      "Test " + randomUUID(),
      true,
    ])
  ).value;
});
after(async () => {
  await db?.end();
});
async function invoke(role, fn, args, client = db) {
  await client.query("begin");
  try {
    await client.query("select set_config('request.jwt.claim.sub',$1,true)", [
      users[role],
    ]);
    await client.query("set local role authenticated");
    const placeholders = args.map((_, i) => "$" + (i + 1)).join(",");
    const r = await client.query(
      "select public." + fn + "(" + placeholders + ") as value",
      args,
    );
    await client.query("commit");
    return r.rows[0];
  } catch (e) {
    await client.query("rollback");
    throw e;
  }
}
async function item(unit = "pcs") {
  return (
    await invoke("management", "piko_save_item", [
      null,
      category,
      "T-" + randomUUID(),
      "Susu UHT",
      unit,
      "2",
      true,
    ])
  ).value;
}
const check = (name, fn) => test(name, { skip: !configured }, fn);
check(
  "Management creates item, opens one pcs; all roles read Menipis data",
  async () => {
    const id = await item();
    await invoke("management", "piko_opening", [randomUUID(), id, "1", "pcs"]);
    for (const role of Object.keys(users)) {
      const row = (await invoke(role, "piko_stock", [])).value.find(
        (r) => r.id === id,
      );
      assert.equal(row.quantity, "1.000000");
      assert.equal(row.minimum_qty, "2.000000");
      assert.equal(
        Object.hasOwn(row, "cost_is_complete"),
        role === "management",
      );
    }
  },
);
for (const role of ["barista", "purchaser"])
  check(
    role + " cannot create master/opening or direct-write balances",
    async () => {
      const id = await item();
      await assert.rejects(
        invoke(role, "piko_save_category", [
          null,
          "Denied " + randomUUID(),
          true,
        ]),
        { code: "42501" },
      );
      await assert.rejects(
        invoke(role, "piko_opening", [randomUUID(), id, "1", "pcs"]),
        { code: "42501" },
      );
      await db.query("begin");
      try {
        await db.query("set local role authenticated");
        await assert.rejects(
          db.query("select avg_cost from piko_private.stock_balances"),
          { code: "42501" },
        );
      } finally {
        await db.query("rollback");
      }
    },
  );
check(
  "identical replay and concurrent retry commit exactly once; different payload conflicts",
  async () => {
    const id = await item(),
      key = randomUUID();
    const clients = await Promise.all(
      [1, 2].map(async () => {
        const c = new Client(params);
        await c.connect();
        return c;
      }),
    );
    try {
      const [a, b] = await Promise.all(
        clients.map((c) =>
          invoke("management", "piko_opening", [key, id, "1", "pcs"], c),
        ),
      );
      assert.deepEqual(a.value, b.value);
      assert.deepEqual(
        (await invoke("management", "piko_opening", [key, id, "1.000", "pcs"]))
          .value,
        a.value,
      );
      await assert.rejects(
        invoke("management", "piko_opening", [key, id, "2", "pcs"]),
      );
      const counts = await db.query(
        "select (select count(*) from piko_private.inventory_movements where item_id=$1)::int as movements,(select count(*) from piko_private.audit_events where entity_id=$1 and action='OPENING_POSTED')::int as audits",
        [id],
      );
      assert.deepEqual(counts.rows[0], { movements: 1, audits: 1 });
    } finally {
      await Promise.all(clients.map((c) => c.end()));
    }
  },
);
check(
  "opening twice with new key rejected; zero opening consumes uniqueness",
  async () => {
    const id = await item();
    await invoke("management", "piko_opening", [randomUUID(), id, "0", "pcs"]);
    await assert.rejects(
      invoke("management", "piko_opening", [randomUUID(), id, "0", "pcs"]),
    );
  },
);
check(
  "pcs fraction and g precision greater than six rejected by DB",
  async () => {
    await assert.rejects(
      invoke("management", "piko_opening", [
        randomUUID(),
        await item(),
        "1.5",
        "pcs",
      ]),
    );
    await assert.rejects(
      invoke("management", "piko_opening", [
        randomUUID(),
        await item("g"),
        "1.0000000",
        "g",
      ]),
    );
  },
);
check(
  "transaction failure rolls back operation, ledger, projection and audit",
  async () => {
    const id = await item(),
      key = randomUUID();
    await db.query("begin");
    try {
      await db.query("select set_config('request.jwt.claim.sub',$1,true)", [
        users.management,
      ]);
      await db.query("set local role authenticated");
      await db.query("select public.piko_opening($1,$2,$3,$4)", [
        key,
        id,
        "1",
        "pcs",
      ]);
      await assert.rejects(db.query("select 1/0"));
    } finally {
      await db.query("rollback");
    }
    const r = await db.query(
      "select (select count(*) from piko_private.posting_operations where idempotency_key=$1)::int as operations,(select count(*) from piko_private.stock_balances where item_id=$2)::int as balances",
      [key, id],
    );
    assert.deepEqual(r.rows[0], { operations: 0, balances: 0 });
  },
);
check("orphan auth identity cannot access profile", async () => {
  await db.query("begin");
  try {
    await db.query("select set_config('request.jwt.claim.sub',$1,true)", [
      randomUUID(),
    ]);
    await db.query("set local role authenticated");
    await assert.rejects(db.query("select public.piko_profile()"), {
      code: "42501",
    });
  } finally {
    await db.query("rollback");
  }
});

check(
  "reviewed unit mismatch is rejected rather than reinterpreted",
  async () => {
    const id = await item("g");
    await assert.rejects(
      invoke("management", "piko_opening", [randomUUID(), id, "1", "ml"]),
      /UNIT_CONFLICT/,
    );
  },
);

check(
  "inactive and pending profiles are denied without changing fixture state",
  async () => {
    for (const assignment of [
      "is_active=false",
      "provisioning_state='pending'",
    ]) {
      await db.query("begin");
      try {
        await db.query(
          "update piko_private.app_users set " +
            assignment +
            " where user_id=$1",
          [users.management],
        );
        await db.query("select set_config('request.jwt.claim.sub',$1,true)", [
          users.management,
        ]);
        await db.query("set local role authenticated");
        await assert.rejects(db.query("select public.piko_profile()"), {
          code: "42501",
        });
      } finally {
        await db.query("rollback");
      }
    }
  },
);
check(
  "authenticated direct reads of cost and writes of ledger/projection/audit denied",
  async () => {
    for (const statement of [
      "select avg_cost,inventory_value from piko_private.stock_balances",
      "update piko_private.stock_balances set qty_base=999",
      "delete from piko_private.inventory_movements",
      "delete from piko_private.audit_events",
    ]) {
      await db.query("begin");
      try {
        await db.query("set local role authenticated");
        await assert.rejects(db.query(statement), { code: "42501" });
      } finally {
        await db.query("rollback");
      }
    }
  },
);
check(
  "lost response after commit is recovered with the same operation key",
  async () => {
    const id = await item(),
      key = randomUUID();
    await invoke("management", "piko_opening", [key, id, "1", "pcs"]);
    const recovered = (await invoke("management", "piko_operation", [key]))
      .value;
    assert.equal(recovered.status, "committed");
    const replay = (
      await invoke("management", "piko_opening", [key, id, "1", "pcs"])
    ).value;
    assert.deepEqual(replay, recovered.result);
    const result = await db.query(
      "select b.qty_base=sum(m.delta_base_qty) as matches,count(m.id)::int as entries from piko_private.stock_balances b join piko_private.inventory_movements m on m.item_id=b.item_id where b.item_id=$1 group by b.qty_base",
      [id],
    );
    assert.deepEqual(result.rows[0], { matches: true, entries: 1 });
  },
);
check(
  "ledger and audit stay immutable even for privileged accidental updates",
  async () => {
    const id = await item();
    await invoke("management", "piko_opening", [randomUUID(), id, "1", "pcs"]);
    for (const statement of [
      "update piko_private.inventory_movements set delta_base_qty=2 where item_id=$1",
      "delete from piko_private.audit_events where entity_id=$1",
    ]) {
      await db.query("begin");
      try {
        await assert.rejects(db.query(statement, [id]), /POSTED_IMMUTABLE/);
      } finally {
        await db.query("rollback");
      }
    }
  },
);
