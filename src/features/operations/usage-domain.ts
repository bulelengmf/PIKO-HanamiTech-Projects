import { quantity, type BaseUnit } from "../inventory/domain.ts";

export type UsageKind = "NON_SALE_USAGE" | "WASTE" | "SALE_FALLBACK";
export type UsageReason = "ROUTINE" | "EXPIRED" | "DAMAGED" | "LOST" | "OTHER";
export type UsagePayload = {
  item_id: string;
  quantity: string;
  expected_unit: BaseUnit;
  kind: UsageKind;
  reason: UsageReason;
  note: string | null;
  source: string | null;
  reference: string | null;
  window_start: string | null;
  window_end: string | null;
};
type UsageField = keyof UsagePayload | "_form";
export class UsageValidationError extends Error {
  readonly field: UsageField;
  constructor(field: UsageField, message: string) {
    super(message);
    this.name = "UsageValidationError";
    this.field = field;
  }
}
const fields = ["item_id", "quantity", "expected_unit", "kind", "reason", "note", "source", "reference", "window_start", "window_end"];
const reasons = ["ROUTINE", "EXPIRED", "DAMAGED", "LOST", "OTHER"];
function optionalText(value: unknown, field: UsageField, maximum: number): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string" || value.trim().length > maximum)
    throw new UsageValidationError(field, "Periksa isian dan panjang teks.");
  return value.trim() || null;
}
function windowInstant(value: string | null, field: UsageField): bigint {
  const match = value?.match(/^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.(\d{1,6}))?(?:Z|[+-]\d{2}:\d{2})$/);
  const millis = value ? Date.parse(value) : NaN;
  if (!match || !Number.isFinite(millis) || value?.startsWith("0000") ||
      new Date(match[1] + "T00:00:00Z").toISOString().slice(0, 10) !== match[1])
    throw new UsageValidationError(field, "Masukkan waktu penjualan yang sah beserta zona waktunya.");
  return BigInt(millis) * 1000n + BigInt((match[3] || "").padEnd(6, "0").slice(3));
}

export function validateUsagePayload(value: unknown): UsagePayload {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some((field) => !fields.includes(field)))
    throw new UsageValidationError("_form", "Isian pemakaian tidak sah atau memuat kolom yang tidak diizinkan.");
  const input = value as Record<string, unknown>;
  const item = optionalText(input.item_id, "item_id", 64);
  if (!item || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(item))
    throw new UsageValidationError("item_id", "Pilih barang yang akan dicatat.");
  if (!["pcs", "g", "ml"].includes(input.expected_unit as string))
    throw new UsageValidationError("expected_unit", "Satuan barang tidak sah. Perbarui daftar barang.");
  const unit = input.expected_unit as BaseUnit;
  let qty: string;
  try { qty = quantity(input.quantity, unit); }
  catch (error) { throw new UsageValidationError("quantity", error instanceof Error ? error.message : "Periksa jumlah pemakaian."); }
  if (qty === "0") throw new UsageValidationError("quantity", "Jumlah pemakaian harus lebih dari nol.");
  if (!["NON_SALE_USAGE", "WASTE", "SALE_FALLBACK"].includes(input.kind as string))
    throw new UsageValidationError("kind", "Pilih jenis pemakaian yang tersedia.");
  if (!reasons.includes(input.reason as string) || (input.kind === "WASTE") !== (input.reason !== "ROUTINE"))
    throw new UsageValidationError("reason", "Pilih alasan yang sesuai dengan jenis pemakaian.");
  const note = optionalText(input.note, "note", 2000);
  if (input.reason !== "ROUTINE" && !note)
    throw new UsageValidationError("note", "Tambahkan catatan untuk alasan yang dipilih.");
  const source = optionalText(input.source, "source", 160);
  const reference = optionalText(input.reference, "reference", 160);
  const start = optionalText(input.window_start, "window_start", 40);
  const end = optionalText(input.window_end, "window_end", 40);
  if (input.kind === "SALE_FALLBACK") {
    if (!source) throw new UsageValidationError("source", "Masukkan sumber penjualan.");
    if (!reference) throw new UsageValidationError("reference", "Masukkan referensi penjualan yang stabil.");
    const from = windowInstant(start, "window_start");
    if (windowInstant(end, "window_end") <= from)
      throw new UsageValidationError("window_end", "Waktu akhir harus setelah waktu awal.");
  } else {
    for (const [field, content] of [["source", source], ["reference", reference], ["window_start", start], ["window_end", end]] as const) {
      if (content !== null) throw new UsageValidationError(field, "Sumber penjualan hanya untuk pencatatan penjualan manual.");
    }
  }
  return { item_id: item.toLowerCase(), quantity: qty, expected_unit: unit, kind: input.kind as UsageKind, reason: input.reason as UsageReason, note, source, reference, window_start: start, window_end: end };
}
