"use client";

import type { CSSProperties } from "react";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from "@/components/ui/item";
import { StockBadge } from "@/components/ui/inventory-presentation";
import { formatCurrency, formatUnitCost } from "@/lib/format-amount";
import { stockStatus } from "./domain";
import { formatDecimal, type InventoryItem } from "./types";

export function StockMobileCards({
  items,
  isManagement,
  isBarista = false,
  onOpenMovements,
}: {
  items: InventoryItem[];
  isManagement: boolean;
  isBarista?: boolean;
  onOpenMovements: (item: InventoryItem) => void;
}) {
  return (
    <ItemGroup className="gap-2.5 md:hidden">
      {items.map((item, idx) => {
        const status = stockStatus(item.quantity, item.minimum_qty);
        return (
          <Item
            key={item.id}
            variant="outline"
            size="sm"
            role="button"
            tabIndex={0}
            onClick={() => onOpenMovements(item)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onOpenMovements(item);
              }
            }}
            style={{ "--stagger-index": idx } as CSSProperties}
            className="min-h-[64px] cursor-pointer rounded-xl border border-border bg-card px-3.5 py-2.5 animate-piko-fade-up piko-stagger transition-[transform,background-color,border-color] duration-150 ease-out hover:bg-muted/40 active:scale-[0.985] motion-reduce:animate-none"
          >
            <ItemContent className="min-w-0 flex-1">
              <ItemTitle className="block w-full truncate text-sm font-semibold text-foreground">
                {item.name}
              </ItemTitle>
              <ItemDescription className="truncate text-xs text-muted-foreground">
                {item.category} · {item.sku}
              </ItemDescription>
              {isManagement && item.quantity !== null && (
                <div className="mt-1 flex flex-wrap gap-2 text-[11px] text-muted-foreground tabular-nums">
                  {item.cost_is_complete &&
                  item.average_unit_cost !== null &&
                  item.average_unit_cost !== undefined ? (
                    <>
                      <span>
                        WAC: Rp {formatUnitCost(item.average_unit_cost)}/{item.base_unit}
                      </span>
                      <span className="font-semibold text-foreground">
                        Nilai: Rp {formatCurrency(item.inventory_value ?? null)}
                      </span>
                    </>
                  ) : (
                    <span>Biaya belum lengkap</span>
                  )}
                  {item.reference_price_idr && (
                    <span>Ref: Rp {formatCurrency(item.reference_price_idr)}</span>
                  )}
                </div>
              )}
            </ItemContent>

            <ItemActions className="shrink-0 flex-col items-end gap-1.5">
              <div className="text-right tabular-nums">
                <span className="text-base font-bold text-foreground">
                  {item.quantity === null ? "—" : formatDecimal(item.quantity)}
                </span>{" "}
                <span className="text-xs font-medium text-muted-foreground">
                  {item.base_unit}
                </span>
              </div>
              <StockBadge status={status} isBarista={isBarista} />
            </ItemActions>
          </Item>
        );
      })}
    </ItemGroup>
  );
}
