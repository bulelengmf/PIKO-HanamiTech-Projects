import { test } from "node:test";
import assert from "node:assert/strict";
import { validateOpeningResult, readRecovery, persistRecovery } from "../../src/features/inventory/recovery.ts";

const operation = { item_id: "11111111-1111-4111-8111-111111111111", quantity: "1.25", unit: "g" };
const result = { operationId: "22222222-2222-4222-8222-222222222222", movementId: "33333333-3333-4333-8333-333333333333", itemId: operation.item_id, quantity: "1.250000", unit: "g", revision: 1, committedAt: "2026-11-14T01:00:00Z" };
test("opening confirmation validates matching operation data before clearing recovery", () => {
  assert.deepEqual(validateOpeningResult(result, operation), result);
  for (const change of [{ itemId: result.movementId }, { quantity: "2" }, { quantity: 1.25 }, { unit: "pcs" }, { committedAt: "invalid" }, { movementId: null }, { revision: 0 }]) {
    assert.throws(() => validateOpeningResult({ ...result, ...change }, operation));
  }
  for (const malformed of [null, {}, [], "committed"]) assert.throws(() => validateOpeningResult(malformed, operation));
});

test("opening recovery preserves the confirmed actual cost on retry", () => {
  const entries = new Map();
  const storage = {
    get length() { return entries.size; },
    key(index) { return [...entries.keys()][index] ?? null; },
    getItem(key) { return entries.get(key) ?? null; },
    setItem(key, value) { entries.set(key, value); },
  };
  const prefix = "piko:opening:test:";
  const payload = { ...operation, key: "44444444-4444-4444-8444-444444444444", name: "Test", sku: "T-1", category: "Test", actual_unit_cost: "11000.25", cost_evidence: "Invoice A", phase: "review" };
  persistRecovery(storage, prefix, payload);
  assert.deepEqual(readRecovery(storage, prefix)[0], { ...payload, phase: "unknown" });
  entries.set(prefix + payload.key, JSON.stringify({ ...payload, actual_unit_cost: "not money" }));
  assert.throws(() => readRecovery(storage, prefix));
});
