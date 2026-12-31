import { test } from "node:test";
import assert from "node:assert/strict";
import { validateUsagePayload, UsageValidationError } from "../../src/features/operations/usage-domain.ts";

const draft = { item_id: "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA", quantity: "0001,250000", expected_unit: "g", kind: "NON_SALE_USAGE", reason: "ROUTINE" };
function rejects(input, field) {
  assert.throws(() => validateUsagePayload(input), (error) => error instanceof UsageValidationError && error.field === field);
}
test("usage canonicalizes positive decimal strings without including cost fields", () => {
  assert.deepEqual(validateUsagePayload(draft), { ...draft, item_id: draft.item_id.toLowerCase(), quantity: "1.25", note: null, source: null, reference: null, window_start: null, window_end: null });
  rejects({ ...draft, quantity: "0" }, "quantity");
  rejects({ ...draft, quantity: 1 }, "quantity");
  rejects({ ...draft, quantity: "1.5", expected_unit: "pcs" }, "quantity");
  rejects({ ...draft, quantity: "1.0000000" }, "quantity");
  rejects({ ...draft, unit_cost: "100" }, "_form");
  rejects({ ...draft, role: "management" }, "_form");
});
for (const reason of ["EXPIRED", "DAMAGED", "LOST", "OTHER"]) {
  test(reason + " requires a meaningful note", () => {
    rejects({ ...draft, kind: "WASTE", reason, note: "  " }, "note");
    assert.equal(validateUsagePayload({ ...draft, kind: "WASTE", reason, note: " Hasil cek fisik " }).note, "Hasil cek fisik");
  });
}
test("structured reasons cannot bypass waste notes or introduce unapproved CSV posting", () => {
  rejects({ ...draft, kind: "WASTE" }, "reason");
  rejects({ ...draft, reason: "CUSTOM_REASON" }, "reason");
  rejects({ ...draft, kind: "CSV_SALE" }, "kind");
  rejects({ ...draft, source: "POS" }, "source");
  rejects({ ...draft, note: "x".repeat(2001) }, "note");
});
test("routine usage and sale fallback cannot be classified with a waste reason", () => {
  for (const kind of ["NON_SALE_USAGE", "SALE_FALLBACK"])
    for (const reason of ["EXPIRED", "DAMAGED", "LOST", "OTHER"])
      rejects({ ...draft, kind, reason, note: "tercatat" }, "reason");
});
test("sale fallback requires provenance and exact finite ordered source windows", () => {
  const sale = { ...draft, kind: "SALE_FALLBACK", source: "POS", reference: "shift-test", window_start: "2026-01-01T01:00:00.000001Z", window_end: "2026-01-01T01:00:00.000002Z" };
  assert.equal(validateUsagePayload(sale).window_start, sale.window_start);
  rejects({ ...sale, reference: null }, "reference");
  rejects({ ...sale, window_end: sale.window_start }, "window_end");
  rejects({ ...sale, window_start: "2026-02-30T01:00:00Z" }, "window_start");
  rejects({ ...sale, window_start: "2026-01-01T01:00:00" }, "window_start");
  rejects({ ...sale, window_start: "2026-01-01T24:00:00Z" }, "window_start");
  assert.ok(validateUsagePayload({ ...sale, window_start: "2026-01-01T09:00:00+08:00", window_end: "2026-01-01T02:00:00Z" }));
});
