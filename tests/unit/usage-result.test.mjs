import { test } from "node:test";
import assert from "node:assert/strict";
import { readUsageResult } from "../../src/features/operations/usage-result.ts";

const itemId = "11111111-1111-4111-8111-111111111111";
const result = { usageId: "22222222-2222-4222-8222-222222222222", movementId: "33333333-3333-4333-8333-333333333333", itemId, quantity: "9.000000", revision: 2, committedAt: "2026-11-14T01:00:00.123456+00:00" };
test("usage commit result requires matching item and valid posted identifiers, quantity and time", () => {
  assert.deepEqual(readUsageResult(result, itemId, "pcs"), result);
  for (const invalid of [null, {}, { ...result, itemId: result.usageId }, { ...result, movementId: null }, { ...result, usageId: "" }, { ...result, quantity: 9 }, { ...result, quantity: "-1" }, { ...result, quantity: "1.5" }, { ...result, revision: 0 }, { ...result, committedAt: "not a date" }, { ...result, committedAt: "2026-11-14T01:00:00" }]) {
    assert.throws(() => readUsageResult(invalid, itemId, "pcs"));
  }
});
