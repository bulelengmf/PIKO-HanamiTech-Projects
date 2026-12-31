import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
const PROJECT_REF = process.env.SUPABASE_PROJECT_REF || "__unset__";
import { httpClient } from "../helpers/http-client.mjs";

const enabled = process.env.PIKO_ALLOW_DEV_WRITE === PROJECT_REF && !!process.env.DATABASE_URL && !!process.env.PIKO_DEV_PASSWORD && !!process.env.APP_BASE_URL;
test("P3 HTTP usage keeps decimal strings, confirms recovery and denies Purchaser writes", { skip: !enabled }, async () => {
  const manager = await httpClient("management");
  const barista = await httpClient("barista");
  const purchaser = await httpClient("purchaser");
  try {
    const categoryResponse = await manager("categories", "POST", { name: "Test usage HTTP " + randomUUID(), is_active: true });
    assert.equal(categoryResponse.status, 200);
    const category = (await categoryResponse.json()).data;
    const itemResponse = await manager("items", "POST", { category_id: category, sku: "T-" + randomUUID(), name: "Susu UHT", base_unit: "g", minimum_qty: "2", is_active: true });
    assert.equal(itemResponse.status, 200);
    const item = (await itemResponse.json()).data;
    assert.equal((await manager("inventory/opening-balances", "POST", { item_id: item, quantity: "5", expected_unit: "g" }, randomUUID())).status, 200);
    const payload = { item_id: item, quantity: "1,250000", expected_unit: "g", kind: "NON_SALE_USAGE", reason: "ROUTINE", note: null, source: null, reference: null, window_start: null, window_end: null };
    const key = randomUUID();
    const posted = await barista("inventory/usages", "POST", payload, key);
    assert.equal(posted.status, 200);
    const result = (await posted.json()).data;
    assert.equal(result.quantity, "3.75");
    const repeated = await barista("inventory/usages", "POST", { ...payload, quantity: "1.25" }, key);
    assert.equal(repeated.status, 200);
    assert.deepEqual((await repeated.json()).data, result);
    const status = await barista("operations/usage/" + key);
    assert.equal(status.status, 200);
    assert.deepEqual((await status.json()).data, { status: "committed", result });
    assert.equal((await purchaser("inventory/usages", "POST", payload, randomUUID())).status, 403);
    assert.equal((await barista("inventory/usages", "POST", { ...payload, kind: "WASTE", reason: "EXPIRED", note: "" }, randomUUID())).status, 422);
    assert.equal((await barista("inventory/usages", "POST", { ...payload, unit_cost: "999" }, randomUUID())).status, 422);
    const history = await barista("inventory/movements?item_id=" + item + "&offset=0&limit=25");
    assert.equal(history.status, 200);
    const rows = (await history.json()).data.rows;
    assert.equal(rows.length, 2);
    for (const row of rows) {
      assert.equal(typeof row.quantity, "string");
      for (const name of ["unit_cost", "avg_cost", "inventory_value", "cost_is_complete"]) assert.equal(Object.hasOwn(row, name), false);
    }
  } finally { await Promise.all([manager, barista, purchaser].map((request) => request("auth/logout", "POST"))); }
});
