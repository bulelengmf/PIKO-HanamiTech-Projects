import type { BaseUnit, Profile } from "./domain";

export type InventoryUser = Profile & {
  user_id: string;
  display_name: string;
};

export type InventoryItem = {
  id: string;
  category_id: string;
  category: string;
  sku: string;
  name: string;
  base_unit: BaseUnit;
  minimum_qty: string | null;
  is_active: boolean;
  quantity: string | null;
  revision: number | null;
  cost_is_complete?: boolean | null;
  average_unit_cost?: string | null;
  inventory_value?: string | null;
  reference_price_idr?: string | null;
};

export type InventoryCategory = {
  id: string;
  name: string;
  is_active: boolean;
};

export function formatDecimal(raw: string) {
  const [a, b] = raw.split(".");
  return (
    a.replace(/\B(?=(\d{3})+(?!\d))/g, ".") +
    (b?.replace(/0+$/, "") ? "," + b.replace(/0+$/, "") : "")
  );
}
