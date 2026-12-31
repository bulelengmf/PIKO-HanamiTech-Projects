import { quantity, type BaseUnit } from "./domain.ts";
import { costIdr } from "./cost-model.ts";
export type Operation = {
  key: string;
  item_id: string;
  quantity: string;
  unit: BaseUnit;
  name: string;
  sku: string;
  category: string;
  actual_unit_cost?: string | null;
  cost_evidence?: string | null;
  phase: "review" | "unknown";
};
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
type OpeningResult = {
  operationId: string; movementId: string; itemId: string; quantity: string;
  unit: BaseUnit; revision: number; committedAt: string;
};
export function validateOpeningResult(value: unknown, operation: Pick<Operation, "item_id" | "quantity" | "unit">): OpeningResult {
  const result = value as Partial<OpeningResult> | null;
  if (!result || typeof result !== "object" || Array.isArray(result) ||
      typeof result.operationId !== "string" || !uuid.test(result.operationId) ||
      typeof result.movementId !== "string" || !uuid.test(result.movementId) ||
      result.itemId !== operation.item_id || result.unit !== operation.unit ||
      !Number.isSafeInteger(result.revision) || (result.revision ?? 0) < 1 ||
      typeof result.committedAt !== "string" || !Number.isFinite(Date.parse(result.committedAt)))
    throw new Error("Respons saldo awal belum terkonfirmasi. Periksa status operasi yang sama.");
  if (quantity(result.quantity, operation.unit) !== quantity(operation.quantity, operation.unit))
    throw new Error("Jumlah pada respons saldo awal belum terkonfirmasi. Pertahankan operasi semula.");
  return result as OpeningResult;
}
export function readRecovery(storage: Storage, prefix: string): Operation[] {
  const result: Operation[] = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (!key?.startsWith(prefix)) continue;
    const o = JSON.parse(storage.getItem(key) ?? "null");
    if (
      !o ||
      !uuid.test(o.key) ||
      !uuid.test(o.item_id) ||
      typeof o.name !== "string" ||
      typeof o.sku !== "string" ||
      typeof o.category !== "string" ||
      (o.cost_evidence != null && (typeof o.cost_evidence !== "string" || o.cost_evidence.length > 2000)) ||
      !["pcs", "g", "ml"].includes(o.unit) ||
      key !== prefix + o.key
    )
      throw new Error("Data pemulihan tidak sah. Periksa status transaksi.");
    result.push({
      ...o,
      quantity: quantity(o.quantity, o.unit),
      ...(Object.hasOwn(o, "actual_unit_cost") ? { actual_unit_cost: costIdr(o.actual_unit_cost) } : {}),
      cost_evidence: o.cost_evidence ?? null,
      phase: "unknown",
    });
  }
  return result;
}
export function persistRecovery(
  storage: Storage,
  prefix: string,
  operation: Operation,
) {
  storage.setItem(prefix + operation.key, JSON.stringify(operation));
}
