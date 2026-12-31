import { test } from "node:test";
import assert from "node:assert/strict";
import {
  readRecovery,
  persistRecovery,
} from "../../src/features/inventory/recovery.ts";
const prefix = "piko:opening:user:";
function store() {
  const m = new Map();
  return {
    get length() {
      return m.size;
    },
    key: (i) => [...m.keys()][i] ?? null,
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => m.set(k, v),
    removeItem: (k) => m.delete(k),
  };
}
const a = {
  key: "ca452de0-6799-4ea8-977c-fc67dac71f10",
  item_id: "ca452de0-6799-4ea8-977c-fc67dac71f11",
  quantity: "1",
  unit: "pcs",
  name: "Susu",
  sku: "SUSU",
  category: "Bahan",
  phase: "review",
};
test("different tabs preserve separate operation identities", () => {
  const s = store();
  persistRecovery(s, prefix, a);
  persistRecovery(s, prefix, { ...a, key: a.item_id });
  assert.equal(readRecovery(s, prefix).length, 2);
  s.removeItem(prefix + a.key);
  assert.equal(readRecovery(s, prefix)[0].key, a.item_id);
});
test("restored operations are unknown and quantities canonical", () => {
  const s = store();
  persistRecovery(s, prefix, { ...a, quantity: "01.000" });
  assert.equal(readRecovery(s, prefix)[0].phase, "unknown");
  assert.equal(readRecovery(s, prefix)[0].quantity, "1");
});
test("damaged journal fails closed", () => {
  const s = store();
  s.setItem(prefix + a.key, "{}");
  assert.throws(() => readRecovery(s, prefix));
});
