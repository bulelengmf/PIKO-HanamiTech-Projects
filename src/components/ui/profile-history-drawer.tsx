"use client";

import { useEffect, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, Clock3, History } from "lucide-react";
import { api } from "@/lib/client-api";
import { Badge } from "./badge";
import { Button } from "./button";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "./drawer";
import { EmptyState, Feedback } from "./feedback";
import { Skeleton } from "./skeleton";

type MovementRow = {
  id: string;
  name: string;
  sku: string;
  base_unit: string;
  movement_type: string;
  quantity: string;
  posted_at: string;
  actor: string;
  reason?: string | null;
  note?: string | null;
};

type MovementPage = { rows: MovementRow[]; total: number };

const movementLabelsId: Record<string, string> = {
  OPENING_BALANCE: "Saldo Awal",
  RECEIVING: "Penerimaan",
  NON_SALE_USAGE: "Pemakaian",
  WASTE: "Waste",
  SALE_FALLBACK: "Penjualan Darurat",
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

function formatQty(raw: string): string {
  const [whole, fraction = ""] = raw.replace(/^[+-]/, "").split(".");
  const tail = fraction.replace(/0+$/, "");
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ".") + (tail ? "," + tail : "");
}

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

export function ProfileHistoryDrawer({
  open,
  onOpenChange,
  isBarista = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  isBarista?: boolean;
}) {
  const movementLabels = isBarista ? movementLabelsEn : movementLabelsId;
  const [rows, setRows] = useState<MovementRow[]>([]);
  const [loadedTick, setLoadedTick] = useState<number | null>(null);
  const [tick, setTick] = useState(0);
  const [error, setError] = useState("");

  const loading = open && loadedTick !== tick;

  useEffect(() => {
    if (!open) return;
    let alive = true;
    api<MovementPage>("inventory/movements?offset=0&limit=25")
      .then((res) => {
        if (alive) {
          setRows(res.rows ?? []);
          setError("");
          setLoadedTick(tick);
        }
      })
      .catch((err) => {
        if (alive) {
          setError(
            err instanceof Error
              ? err.message
              : isBarista
                ? "Unable to load history."
                : "Riwayat belum dapat dimuat.",
          );
          setLoadedTick(tick);
        }
      });
    return () => {
      alive = false;
    };
  }, [open, tick, isBarista]);

  return (
    <Drawer
      open={open}
      onOpenChange={(next) => {
        if (next) setTick((t) => t + 1);
        onOpenChange(next);
      }}
    >
      <DrawerContent closeLabel={isBarista ? "Close today's history" : "Tutup riwayat hari ini"}>
        <DrawerHeader>
          <DrawerTitle className="flex items-center gap-2">
            <History aria-hidden="true" className="size-4 text-primary" />
            <span>{isBarista ? "Today's History" : "Riwayat Hari Ini"}</span>
          </DrawerTitle>
          <DrawerDescription>
            {isBarista
              ? "Latest stock movements (WITA)."
              : "Catatan pergerakan stok terbaru (waktu WITA)."}
          </DrawerDescription>
        </DrawerHeader>

        <div
          tabIndex={0}
          aria-label={isBarista ? "Transaction history list" : "Daftar riwayat transaksi"}
          className="max-h-[65dvh] overflow-y-auto no-scrollbar pr-1 focus:outline-none"
        >
          {loading ? (
            <div className="space-y-2 py-2">
              {Array.from({ length: 4 }).map((_, idx) => (
                <Skeleton key={idx} className="h-14 w-full rounded-lg" />
              ))}
            </div>
          ) : error ? (
            <div className="space-y-2 py-2">
              <Feedback tone="danger">{error}</Feedback>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setTick((t) => t + 1)}
              >
                {isBarista ? "Retry" : "Coba lagi"}
              </Button>
            </div>
          ) : rows.length === 0 ? (
            <EmptyState title={isBarista ? "No history yet" : "Belum ada riwayat"}>
              {isBarista
                ? "Confirmed transactions will appear here."
                : "Transaksi yang sudah terkonfirmasi akan tampil di sini."}
            </EmptyState>
          ) : (
            <div className="divide-y divide-border rounded-xl border border-border bg-card">
              {rows.map((movement) => {
                const isOutflow =
                  outflowTypes.has(movement.movement_type) ||
                  movement.quantity.startsWith("-");
                return (
                  <div
                    key={movement.id}
                    className="flex items-start justify-between gap-3 p-3"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-sm font-semibold text-foreground">
                          {movement.name}
                        </span>
                        <Badge tone={movement.movement_type === "WASTE" ? "warning" : "info"}>
                          {isOutflow ? (
                            <ArrowDownLeft aria-hidden="true" className="size-3" />
                          ) : (
                            <ArrowUpRight aria-hidden="true" className="size-3" />
                          )}
                          {movementLabels[movement.movement_type] ?? movement.movement_type}
                        </Badge>
                      </div>
                      <div className="flex items-center gap-1 text-xs text-muted-foreground">
                        <Clock3 aria-hidden="true" className="size-3" />
                        <time dateTime={movement.posted_at}>
                          {formatWita(movement.posted_at, isBarista)}
                        </time>
                        <span>· {movement.actor}</span>
                      </div>
                      {movement.note && (
                        <p className="m-0 text-xs text-foreground">{movement.note}</p>
                      )}
                    </div>
                    <div className="shrink-0 text-right text-sm font-bold text-foreground tabular-nums">
                      {isOutflow ? "−" : "+"}
                      {formatQty(movement.quantity)} {movement.base_unit}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </DrawerContent>
    </Drawer>
  );
}
