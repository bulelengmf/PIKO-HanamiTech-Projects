import { test } from "node:test";
import assert from "node:assert/strict";
import { ClientError } from "../../src/lib/client-api.ts";
import {
  isRejectedUsageAttempt,
  readUsageRecovery,
  persistUsageRecovery,
  removeUsageRecovery,
} from "../../src/features/operations/usage-recovery.ts";

const user = "11111111-1111-4111-8111-111111111111";
const otherUser = "22222222-2222-4222-8222-222222222222";
const operation = {
  key: "33333333-3333-4333-8333-333333333333",
  name: "Susu UHT",
  sku: "T-SUSU",
  payload: {
    item_id: "44444444-4444-4444-8444-444444444444",
    quantity: "1",
    expected_unit: "pcs",
    kind: "NON_SALE_USAGE",
    reason: "ROUTINE",
    note: null,
    source: null,
    reference: null,
    window_start: null,
    window_end: null,
  },
};
function storage() {
  const values = new Map();
  return {
    get length() {
      return values.size;
    },
    key: (index) => [...values.keys()][index] ?? null,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
}

test("only a definitive rejection on the first usage attempt permits discarding recovery", () => {
  for (const [status, code] of [[422, "INVALID_INPUT"], [422, "INVALID_USAGE"], [409, "SALE_COVERAGE_CONFLICT"], [409, "UNIT_CONFLICT"]]) {
    const error = new ClientError(code, status, "Rejected");
    assert.equal(isRejectedUsageAttempt(error, true), true);
    assert.equal(isRejectedUsageAttempt(error, false), false);
  }
  for (const error of [new Error("offline"), new ClientError("STATUS_UNKNOWN", 503, "Unknown"), new ClientError("UNAUTHENTICATED", 401, "Expired"), new ClientError("FORBIDDEN", 403, "Forbidden"), new ClientError("IDEMPOTENCY_CONFLICT", 409, "Conflict"), new ClientError("INVALID_INPUT", 500, "Server error"), new ClientError("UNKNOWN_ERROR", 422, "Unknown")]) {
    assert.equal(isRejectedUsageAttempt(error, true), false);
  }
});

test("usage recovery preserves exact operation identity and canonical payload across reloads", () => {
  const store = storage();
  persistUsageRecovery(store, user, operation);
  assert.deepEqual(readUsageRecovery(store, user), [operation]);
  persistUsageRecovery(store, user, operation);
  assert.equal(store.length, 1);
});
test("usage journal keeps independent operations from tabs and users", () => {
  const store = storage();
  const second = { ...operation, key: "55555555-5555-4555-8555-555555555555" };
  persistUsageRecovery(store, user, operation);
  persistUsageRecovery(store, user, second);
  persistUsageRecovery(store, otherUser, operation);
  removeUsageRecovery(store, user, operation.key);
  assert.deepEqual(readUsageRecovery(store, user), [second]);
  assert.deepEqual(readUsageRecovery(store, otherUser), [operation]);
});
test("same usage key cannot be overwritten with a different reviewed payload", () => {
  const store = storage();
  persistUsageRecovery(store, user, operation);
  assert.throws(() =>
    persistUsageRecovery(store, user, {
      ...operation,
      payload: { ...operation.payload, quantity: "2" },
    }),
  );
  assert.deepEqual(readUsageRecovery(store, user), [operation]);
});
test("damaged or noncanonical usage journal fails closed", () => {
  for (const record of [
    "{",
    "{}",
    JSON.stringify({
      ...operation,
      payload: { ...operation.payload, quantity: "01.000" },
    }),
    JSON.stringify({
      ...operation,
      payload: { ...operation.payload, role: "management" },
    }),
  ]) {
    const store = storage();
    store.setItem("piko:usage:" + user + ":" + operation.key, record);
    assert.throws(() => readUsageRecovery(store, user));
  }
});
test("silent storage write or removal failure cannot be treated as successful persistence", () => {
  const store = storage();
  assert.throws(() =>
    persistUsageRecovery({ ...store, setItem() {} }, user, operation),
  );
  persistUsageRecovery(store, user, operation);
  assert.throws(() =>
    removeUsageRecovery({ ...store, removeItem() {} }, user, operation.key),
  );
  assert.deepEqual(readUsageRecovery(store, user), [operation]);
});
