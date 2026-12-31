import { quantity, type BaseUnit } from "../inventory/domain.ts";

export type UsageResult = {
  usageId: string;
  movementId: string;
  itemId: string;
  quantity: string;
  revision: number;
  committedAt: string;
};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function readUsageResult(value: unknown, itemId: string, unit: BaseUnit): UsageResult {
  const failure = () => new Error("Respons posting belum terkonfirmasi. Periksa status operasi yang sama.");
  if (!value || typeof value !== "object" || Array.isArray(value)) throw failure();
  const result = value as Record<string, unknown>;
  if (result.itemId !== itemId || typeof result.usageId !== "string" || !uuid.test(result.usageId) ||
    typeof result.movementId !== "string" || !uuid.test(result.movementId) ||
    typeof result.quantity !== "string" || !/^\d+(?:\.\d{1,6})?$/.test(result.quantity) ||
    typeof result.revision !== "number" || !Number.isSafeInteger(result.revision) || result.revision < 1 ||
    typeof result.committedAt !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(result.committedAt) || !Number.isFinite(Date.parse(result.committedAt))) throw failure();
  quantity(result.quantity, unit);
  return { usageId: result.usageId, movementId: result.movementId, itemId, quantity: result.quantity, revision: result.revision, committedAt: result.committedAt };
}
