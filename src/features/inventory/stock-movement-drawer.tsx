"use client";

import { useEffect, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, History, PackageOpen } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Feedback } from "@/components/ui/feedback";
import {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationNext,
  PaginationPrevious,
} from "@/components/ui/pagination";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/client-api";
import { cn } from "@/lib/utils";
import { formatDecimal, type InventoryItem } from "./types";

type MovementRow = {
  id: string;
  movement_type: string;
  quantity: string;
  posted_at: string;
  actor: string;
  reason?: string | null;
  note?: string | null;
};

type MovementResponse = {
  rows: MovementRow[];
  total: number;
};

const PAGE_SIZE = 10;

const movementLabelsId: Record<string, string> = {
  OPENING_BALANCE: "Saldo Awal",
  RECEIVING: "Penerimaan",
  NON_SALE_USAGE: "Pemakaian",
  WASTE: "Waste",
  SALE_FALLBACK: "Penjualan",
  STOCK_COUNT_ADJUSTMENT: "Opname",
  CSV_SALE: "Penjualan POS",
};

const movementLabelsEn: Record<string, string> = {
  OPENING_BALANCE: "Opening Balance",
  RECEIVING: "Receiving",
  NON_SALE_USAGE: "Internal Use",
  WASTE: "Waste",
  SALE_FALLBACK: "Emergency Sale",
  STOCK_COUNT_ADJUSTMENT: "Stock Count",
  CSV_SALE: "POS Sale",
};

const outflowTypes = new Set(["NON_SALE_USAGE", "WASTE", "SALE_FALLBACK", "CSV_SALE"]);

function formatWita(raw: string, isBarista = false): string {
  const date = new Date(raw);
  return Number.isNaN(date.getTime())
    ? isBarista
      ? "Time unavailable"
      : "Waktu belum tersedia"
    : date.toLocaleString(isBarista ? "en-GB" : "id-ID", {
        timeZone: "Asia/Makassar",
        dateStyle: "medium",
        timeStyle: "short",
      }) + " WITA";
}

export function StockMovementPanel({
  item,
  isBarista = false,
}: {
  item: InventoryItem | null;
  isBarista?: boolean;
}) {
  const movementLabels = isBarista ? movementLabelsEn : movementLabelsId;
  const [rows, setRows] = useState<MovementRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [reloadTick, setReloadTick] = useState(0);

  const offset = page * PAGE_SIZE;
  const requestKey = item ? `${item.id}:${offset}:${reloadTick}` : null;
  const loading = Boolean(requestKey && loadedKey !== requestKey);

  useEffect(() => {
    if (!item || !requestKey) return;
    let alive = true;
    api<MovementResponse>(
      `inventory/movements?item_id=${encodeURIComponent(item.id)}&offset=${offset}&limit=${PAGE_SIZE}`,
    )
      .then((res) => {
        if (alive) {
          setRows(res.rows ?? []);
          setTotal(res.total ?? 0);
          setError("");
          setLoadedKey(requestKey);
        }
      })
      .catch((err) => {
        if (alive) {
          setError(
            err instanceof Error
              ? err.message
              : isBarista
                ? "Unable to load stock history."
                : "Riwayat mutasi belum dapat dimuat.",
          );
          setLoadedKey(requestKey);
        }
      });
    return () => {
      alive = false;
    };
  }, [item, offset, requestKey, isBarista]);

  if (!item) {
    return (
      <Empty className="border border-border bg-card">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <History aria-hidden="true" />
          </EmptyMedia>
          <EmptyTitle>{isBarista ? "Select Stock Item" : "Pilih Item Stok"}</EmptyTitle>
          <EmptyDescription>
            {isBarista
              ? "Click an item on the left to view stock movement history."
              : "Klik salah satu item di sebelah kiri untuk melihat riwayat pergerakan stok."}
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="w-full max-w-full space-y-2.5 overflow-x-hidden">
      <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-canvas px-3 py-2">
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold text-foreground">{item.name}</div>
          <div className="truncate text-[11px] text-muted-foreground">
            {item.sku} · {item.category}
          </div>
        </div>
        <div className="shrink-0 text-right tabular-nums">
          <div className="text-sm font-bold text-primary">
            {item.quantity === null ? "—" : formatDecimal(item.quantity)} {item.base_unit}
          </div>
        </div>
      </div>

      {loading ? (
        <div
          className="space-y-2"
          aria-busy="true"
          aria-label={isBarista ? "Loading stock history…" : "Memuat riwayat mutasi…"}
        >
          {Array.from({ length: 4 }).map((_, idx) => (
            <Skeleton key={idx} className="h-11 w-full rounded-lg" />
          ))}
        </div>
      ) : error ? (
        <div className="space-y-2">
          <Feedback tone="danger">{error}</Feedback>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setReloadTick((n) => n + 1)}
          >
            {isBarista ? "Retry" : "Coba lagi"}
          </Button>
        </div>
      ) : rows.length === 0 ? (
        <Empty className="border border-border bg-card py-6">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <PackageOpen aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>{isBarista ? "No stock movements yet" : "Belum ada mutasi"}</EmptyTitle>
            <EmptyDescription>
              {isBarista
                ? "No stock movements recorded yet."
                : "Belum ada pergerakan stok tercatat."}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <>
          <div className="divide-y divide-border rounded-xl border border-border bg-card">
            {rows.map((row) => {
              const isOutflow =
                outflowTypes.has(row.movement_type) || row.quantity.startsWith("-");
              const cleanQty = row.quantity.replace(/^[+-]/, "");
              return (
                <div
                  key={row.id}
                  className="flex items-center justify-between gap-2 px-3 py-2"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-1.5">
                      <Badge
                        tone={isOutflow ? "warning" : "success"}
                        className="shrink-0 px-1.5 py-0 text-[10px]"
                      >
                        {isOutflow ? (
                          <ArrowDownLeft aria-hidden="true" className="size-2.5" />
                        ) : (
                          <ArrowUpRight aria-hidden="true" className="size-2.5" />
                        )}
                        {movementLabels[row.movement_type] ?? row.movement_type}
                      </Badge>
                      <span className="truncate text-[11px] text-muted-foreground">
                        {row.actor}
                      </span>
                    </div>
                    <time
                      dateTime={row.posted_at}
                      className="block truncate text-[11px] text-muted-foreground"
                    >
                      {formatWita(row.posted_at, isBarista)}
                    </time>
                  </div>
                  <div
                    className={cn(
                      "shrink-0 text-right text-xs font-bold tabular-nums",
                      isOutflow ? "text-warning" : "text-success",
                    )}
                  >
                    {isOutflow ? "−" : "+"}
                    {formatDecimal(cleanQty)} {item.base_unit}
                  </div>
                </div>
              );
            })}
          </div>

          {totalPages > 1 && (
            <Pagination>
              <PaginationContent>
                <PaginationItem>
                  <PaginationPrevious
                    href="#prev"
                    onClick={(e) => {
                      e.preventDefault();
                      setPage((p) => Math.max(0, p - 1));
                    }}
                    className={page === 0 ? "pointer-events-none opacity-50" : ""}
                  />
                </PaginationItem>
                <PaginationItem>
                  <span className="px-2 text-xs text-muted-foreground tabular-nums">
                    {page + 1} / {totalPages}
                  </span>
                </PaginationItem>
                <PaginationItem>
                  <PaginationNext
                    href="#next"
                    onClick={(e) => {
                      e.preventDefault();
                      setPage((p) => Math.min(totalPages - 1, p + 1));
                    }}
                    className={page + 1 >= totalPages ? "pointer-events-none opacity-50" : ""}
                  />
                </PaginationItem>
              </PaginationContent>
            </Pagination>
          )}
        </>
      )}
    </div>
  );
}

export function StockMovementDrawer({
  item,
  isBarista = false,
  onClose,
}: {
  item: InventoryItem | null;
  isBarista?: boolean;
  onClose: () => void;
}) {
  return (
    <Drawer
      open={Boolean(item)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DrawerContent closeLabel={isBarista ? "Close stock history" : "Tutup riwayat mutasi"}>
        <DrawerHeader className="px-1 pb-2">
          <DrawerTitle className="flex items-center gap-2 text-base">
            <History aria-hidden="true" className="size-4 text-primary" />
            <span>{isBarista ? "Stock History" : "Riwayat Mutasi"}</span>
          </DrawerTitle>
          <DrawerDescription className="truncate text-xs">
            {item
              ? `${item.name} (${item.sku})`
              : isBarista
                ? "Item stock movements."
                : "Pergerakan stok item."}
          </DrawerDescription>
        </DrawerHeader>

        <div
          tabIndex={0}
          aria-label={isBarista ? "Stock history list" : "Daftar riwayat mutasi"}
          className="max-h-[65dvh] w-full max-w-full overflow-x-hidden overflow-y-auto no-scrollbar px-1 focus:outline-none"
        >
          <StockMovementPanel key={item?.id ?? "empty"} item={item} isBarista={isBarista} />
        </div>
      </DrawerContent>
    </Drawer>
  );
}
