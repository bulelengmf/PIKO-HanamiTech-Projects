import { validateUsagePayload, type UsagePayload } from "./usage-domain.ts";
import { ClientError } from "../../lib/client-api.ts";

export function isRejectedUsageAttempt(failure: unknown, firstAttempt: boolean): boolean {
  return firstAttempt && failure instanceof ClientError && (
    failure.status === 422 && ["INVALID_INPUT", "INVALID_USAGE", "INVALID_ID"].includes(failure.code) ||
    failure.status === 409 && ["SALE_COVERAGE_CONFLICT", "UNIT_CONFLICT"].includes(failure.code)
  );
}

export type UsageRecovery = {
  key: string;
  name: string;
  sku: string;
  payload: UsagePayload;
};
type JournalStorage = Pick<
  Storage,
  "length" | "key" | "getItem" | "setItem" | "removeItem"
>;
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export function usageRecoveryPrefix(userId: string): string {
  if (!uuid.test(userId)) throw new Error("Identitas pemulihan tidak sah.");
  return "piko:usage:" + userId + ":";
}
function parseRecord(raw: string, expectedKey: string): UsageRecovery {
  const record = JSON.parse(raw);
  if (
    !record ||
    !uuid.test(record.key) ||
    record.key !== expectedKey ||
    typeof record.name !== "string" ||
    !record.name ||
    record.name.length > 160 ||
    typeof record.sku !== "string" ||
    !record.sku ||
    record.sku.length > 64 ||
    Object.keys(record).some(
      (key) => !["key", "name", "sku", "payload"].includes(key),
    )
  ) {
    throw new Error(
      "Catatan pemulihan pemakaian tidak sah. Periksa status transaksi.",
    );
  }
  const payload = validateUsagePayload(record.payload);
  if (JSON.stringify(payload) !== JSON.stringify(record.payload)) {
    throw new Error(
      "Payload pemulihan berubah. Jangan membuat operasi pengganti.",
    );
  }
  return { key: record.key, name: record.name, sku: record.sku, payload };
}
export function readUsageRecovery(
  storage: JournalStorage,
  userId: string,
): UsageRecovery[] {
  const prefix = usageRecoveryPrefix(userId);
  const records: UsageRecovery[] = [];
  for (let index = 0; index < storage.length; index++) {
    const key = storage.key(index);
    if (!key?.startsWith(prefix)) continue;
    records.push(
      parseRecord(storage.getItem(key) ?? "null", key.slice(prefix.length)),
    );
  }
  return records;
}
export function persistUsageRecovery(
  storage: JournalStorage,
  userId: string,
  operation: UsageRecovery,
): void {
  const prefix = usageRecoveryPrefix(userId);
  const record = parseRecord(JSON.stringify(operation), operation.key);
  const key = prefix + record.key;
  const existing = storage.getItem(key);
  const serialized = JSON.stringify(record);
  if (
    existing !== null &&
    JSON.stringify(parseRecord(existing, record.key)) !== serialized
  ) {
    throw new Error(
      "Key pemakaian sudah terikat ke data lain. Periksa status operasi semula.",
    );
  }
  storage.setItem(key, serialized);
  if (storage.getItem(key) !== serialized)
    throw new Error(
      "Pemulihan lokal belum tersimpan. Transaksi belum dikirim.",
    );
}
export function removeUsageRecovery(
  storage: JournalStorage,
  userId: string,
  operationKey: string,
): void {
  if (!uuid.test(operationKey)) throw new Error("Key pemulihan tidak sah.");
  const key = usageRecoveryPrefix(userId) + operationKey;
  storage.removeItem(key);
  if (storage.getItem(key) !== null)
    throw new Error(
      "Catatan lokal belum terhapus. Periksa status sebelum operasi baru.",
    );
}
