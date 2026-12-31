import { test } from "node:test";
import assert from "node:assert/strict";
import {
  quantity,
  stockStatus,
  roleAllowed,
} from "../../src/features/inventory/domain.ts";

for (const [input, unit, expected] of [
  ["1", "pcs", "1"],
["1000", "pcs", "1000"],
  ["0001,250000", "g", "1.25"],
  ["0.000001", "ml", "0.000001"],
  ["0", "pcs", "0"],
]) {
  test(`quantity ${input} ${unit}`, () =>
    assert.equal(quantity(input, unit), expected));
}
for (const input of [
  "",
  "1,5",
  "1.0000001",
  "-1",
  "+1",
  "1e3",
  "1,234.56",
  "NaN",
  "Infinity",
  "1 000",
  "12 pcs",
  "1000000000000",
"1.000",
"1,000",
]) {
  test(`reject quantity ${input}`, () =>
    assert.throws(() => quantity(input, "pcs")));
}
test("ambiguous grouping is rejected with a specific message", () => {
 assert.throws(() => quantity("1.000", "pcs"), /Untuk seribu, ketik 1000/);
 assert.throws(() => quantity("1,000", "g"), /Untuk seribu, ketik 1000/);
});
test("numeric validation explains the actual invalid input", () => {
 assert.throws(() => quantity("", "pcs"), /wajib diisi/);
 assert.throws(() => quantity("-5", "pcs"), /tidak boleh negatif/);
 assert.throws(() => quantity("abc", "pcs"), /Masukkan angka/);
 assert.throws(() => quantity("1.5", "pcs"), /bilangan bulat/);
});
test("reject raw precision greater than six even trailing zero", () =>
  assert.throws(() => quantity("1.0000000", "g")));
test("opening zero and unopened are different", () => {
  assert.equal(stockStatus(null, "2"), "Belum dibuka");
  assert.equal(stockStatus("0", "0"), "Habis");
  assert.equal(stockStatus("1", "2"), "Menipis");
  assert.equal(stockStatus("3", "2"), "Stok cukup");
});
test("exact decimal comparison without float", () =>
  assert.equal(stockStatus("0.000001", "0.000002"), "Menipis"));
test("unset minimum stock does not create a low-stock threshold", () => {
  assert.equal(stockStatus("1", null), "Stok cukup");
  assert.equal(stockStatus("0", null), "Habis");
});
test("only ready active Management writes", () => {
  for (const role of ["barista", "purchaser"])
    assert.equal(
      roleAllowed({ role, is_active: true, provisioning_state: "ready" }, true),
      false,
    );
  assert.equal(roleAllowed(null, false), false);
  assert.equal(
    roleAllowed(
      { role: "management", is_active: false, provisioning_state: "ready" },
      true,
    ),
    false,
  );
  assert.equal(
    roleAllowed(
      { role: "management", is_active: true, provisioning_state: "pending" },
      true,
    ),
    false,
  );
  assert.equal(
    roleAllowed(
      { role: "management", is_active: true, provisioning_state: "ready" },
      true,
    ),
    true,
  );
});
