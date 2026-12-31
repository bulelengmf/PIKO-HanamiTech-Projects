import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { requireApprovedOperationalTestTarget as validateTarget } from "../../scripts/cloud-target.mjs";
const PROJECT_REF = process.env.SUPABASE_PROJECT_REF || "__unset__";
const configured =
  process.env.PIKO_ALLOW_DEV_WRITE === PROJECT_REF &&
  process.env.PIKO_OPERATIONAL_TEST_APPROVAL === PROJECT_REF &&
  !!process.env.DATABASE_URL &&
  !!process.env.PIKO_DEV_PASSWORD &&
  !!process.env.APP_BASE_URL;
async function browser(role) {
  validateTarget(process.env);
  const base = new URL(process.env.APP_BASE_URL);
  if (!["localhost", "127.0.0.1"].includes(base.hostname))
    throw Error(
      "API tests require local application connected to verified dev.",
    );
  const identity = await fetch(base.origin + "/login", { redirect: "error" });
  assert.equal(identity.status, 200, "Expected the local Piko login page before synthetic login");
  assert.match(await identity.text(), /<title>Piko/);
  let cookie = "";
  async function request(path, method = "GET", body) {
    const response = await fetch(base.origin + "/api/v1/" + path, {
      method,
      headers: {
        Origin: base.origin,
        "Content-Type": "application/json",
        Cookie: cookie,
        ...(path === "inventory/opening-balances"
          ? { "Idempotency-Key": randomUUID() }
          : {}),
      },
      ...(method === "GET" ? {} : { body: JSON.stringify(body ?? {}) }),
      redirect: "error",
    });
    const set = response.headers.getSetCookie();
    if (set.length) cookie = set.map((c) => c.split(";")[0]).join("; ");
    return response;
  }
  const login = await request("auth/login", "POST", {
    email: "piko." + role + "@example.test",
    password: process.env.PIKO_DEV_PASSWORD,
  });
  assert.equal(login.status, 200);
  return request;
}
for (const role of ["barista", "purchaser"])
  test(
    role + " HTTP access restricts costs, master and opening",
    { skip: !configured },
    async () => {
      const request = await browser(role);
      try {
        const response = await request("inventory/balances");
        assert.equal(response.status, 200);
        const { data } = await response.json();
        for (const row of data) {
          for (const key of [
            "cost_is_complete",
            "avg_cost",
            "inventory_value",
            "unit_cost",
          ])
            assert.equal(Object.hasOwn(row, key), false);
        }
        assert.equal(
          (
            await request("categories", "POST", {
              name: "Denied " + randomUUID(),
              is_active: true,
            })
          ).status,
          403,
        );
        assert.equal(
          (
            await request("inventory/opening-balances", "POST", {
              item_id: randomUUID(),
              quantity: "1",
              expected_unit: "pcs",
            })
          ).status,
          403,
        );
      } finally {
        await request("auth/logout", "POST");
      }
    },
  );
test(
  "HTTP Management creates master and opening with protected session cookies",
  { skip: !configured },
  async () => {
    const request = await browser("management");
    try {
      const categoryResponse = await request("categories", "POST", {
        name: "HTTP fixture " + randomUUID(),
        is_active: true,
      });
      assert.equal(categoryResponse.status, 200);
      const category = (await categoryResponse.json()).data;
      const itemResponse = await request("items", "POST", {
        category_id: category,
        sku: "HTTP-" + randomUUID(),
        name: "Susu UHT",
        base_unit: "pcs",
        minimum_qty: "2",
        is_active: true,
      });
      assert.equal(itemResponse.status, 200);
      const item = (await itemResponse.json()).data;
      const opening = await request("inventory/opening-balances", "POST", {
        item_id: item,
        quantity: "1",
        expected_unit: "pcs",
      });
      assert.equal(opening.status, 200);
      const balance = (
        await (await request("inventory/balances")).json()
      ).data.find((row) => row.id === item);
      assert.equal(balance.quantity, "1.000000");
      assert.equal(balance.cost_is_complete, false);
    } finally {
      await request("auth/logout", "POST");
    }
  },
);
