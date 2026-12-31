"use client";

import { History } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StockBadge } from "@/components/ui/inventory-presentation";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatCurrency, formatUnitCost } from "@/lib/format-amount";
import { cn } from "@/lib/utils";
import { stockStatus } from "./domain";
import { formatDecimal, type InventoryItem } from "./types";

export function StockDesktopTable({
  items,
  selectedItemId,
  isManagement,
  isBarista = false,
  onOpenMovements,
}: {
  items: InventoryItem[];
  selectedItemId?: string | null;
  isManagement: boolean;
  isBarista?: boolean;
  onOpenMovements: (item: InventoryItem) => void;
}) {
  return (
    <div className="hidden overflow-hidden rounded-xl border border-border bg-card md:block">
      <div className="max-h-[calc(100dvh-250px)] overflow-auto no-scrollbar">
        <Table>
          <caption className="sr-only">
            {isBarista
              ? "Item stock list and availability status"
              : "Daftar stok barang dan status ketersediaan"}
          </caption>
          <TableHeader className="sticky top-0 z-10 bg-card shadow-[0_1px_0_0_var(--color-border)]">
            <TableRow>
              <TableHead scope="col">{isBarista ? "Item" : "Barang"}</TableHead>
              <TableHead scope="col">{isBarista ? "Category" : "Kategori"}</TableHead>
              <TableHead scope="col">Status</TableHead>
              <TableHead scope="col" className="text-right">
                {isBarista ? "Stock" : "Sisa Stok"}
              </TableHead>
              {isManagement && (
                <>
                  <TableHead scope="col" className="text-right">
                    WAC
                  </TableHead>
                  <TableHead scope="col" className="text-right">
                    Nilai Persediaan
                  </TableHead>
                  <TableHead scope="col" className="text-right">
                    Harga Referensi
                  </TableHead>
                </>
              )}
              <TableHead scope="col" className="text-right">
                {isBarista ? "History" : "Mutasi"}
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((item) => {
              const selected = selectedItemId === item.id;
              return (
                <TableRow
                  key={item.id}
                  onClick={() => onOpenMovements(item)}
                  className={cn(
                    "cursor-pointer transition-colors",
                    selected && "bg-primary-soft/60 hover:bg-primary-soft/80",
                  )}
                >
                  <TableCell className="max-w-[220px]">
                    <div
                      title={item.name}
                      className="truncate text-xs font-semibold text-foreground"
                    >
                      {item.name}
                    </div>
                    <div title={item.sku} className="truncate text-[11px] text-muted-foreground">
                      {item.sku}
                    </div>
                  </TableCell>
                  <TableCell className="max-w-[140px]">
                    <span title={item.category} className="block truncate text-xs text-muted-foreground">
                      {item.category}
                    </span>
                  </TableCell>
                  <TableCell>
                    <StockBadge
                      status={stockStatus(item.quantity, item.minimum_qty)}
                      isBarista={isBarista}
                    />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    <div className="text-xs font-bold text-foreground">
                      {item.quantity === null ? "—" : formatDecimal(item.quantity)}{" "}
                      <span className="text-[11px] font-medium text-muted-foreground">
                        {item.base_unit}
                      </span>
                    </div>
                    <div className="text-[11px] text-muted-foreground">
                      {item.minimum_qty === null
                        ? isBarista
                          ? "Min. unset"
                          : "Min. belum diatur"
                        : `Min. ${formatDecimal(item.minimum_qty)} ${item.base_unit}`}
                    </div>
                  </TableCell>
                  {isManagement && (
                    <>
                      <TableCell className="text-right text-xs tabular-nums">
                        {item.quantity === null ? (
                          "—"
                        ) : item.cost_is_complete &&
                          item.average_unit_cost !== null &&
                          item.average_unit_cost !== undefined ? (
                          <span>
                            Rp {formatUnitCost(item.average_unit_cost)} / {item.base_unit}
                          </span>
                        ) : (
                          <span className="text-muted-foreground">Belum lengkap</span>
                        )}
                      </TableCell>
                      <TableCell className="text-right text-xs font-semibold tabular-nums">
                        {item.quantity === null
                          ? "—"
                          : item.cost_is_complete && item.inventory_value != null
                            ? `Rp ${formatCurrency(item.inventory_value)}`
                            : "—"}
                      </TableCell>
                      <TableCell className="text-right text-xs tabular-nums">
                        {item.reference_price_idr
                          ? `Rp ${formatCurrency(item.reference_price_idr)}`
                          : "—"}
                      </TableCell>
                    </>
                  )}
                  <TableCell className="text-right">
                    <Button
                      type="button"
                      variant={selected ? "secondary" : "ghost"}
                      size="sm"
                      className="h-8 text-xs"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenMovements(item);
                      }}
                      aria-label={isBarista ? `Stock history ${item.name}` : `Riwayat mutasi ${item.name}`}
                    >
                      <History aria-hidden="true" className="size-3.5" />
                      {isBarista ? "History" : "Riwayat"}
                    </Button>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
