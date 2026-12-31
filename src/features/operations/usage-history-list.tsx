"use client";

import { Clock3, History } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, Feedback } from "@/components/ui/feedback";
import { Select } from "@/components/ui/select";
import type { BaseUnit } from "@/features/inventory/domain";
import type { UsageReason } from "./usage-domain";

export type UsageMovement = {
  id: string;
  item_id: string;
  name: string;
  sku: string;
  base_unit: BaseUnit;
  movement_type: string;
  quantity: string;
  posted_at: string;
  actor: string;
  reason: string | null;
  note: string | null;
  source: string | null;
  reference: string | null;
  window_start: string | null;
  window_end: string | null;
};

export type UsageMovementPage = { rows: UsageMovement[]; total: number };

const movementLabels: Record<string, string> = {
  OPENING_BALANCE: "Saldo awal",
  NON_SALE_USAGE: "Pemakaian Internal",
  WASTE: "Waste",
  SALE_FALLBACK: "Penjualan Darurat",
  RECEIVING: "Penerimaan",
  CSV_SALE: "Penjualan CSV",
};

const reasonLabels: Record<UsageReason, string> = {
  ROUTINE: "Penggunaan rutin",
  EXPIRED: "Kedaluwarsa",
  DAMAGED: "Rusak",
  LOST: "Hilang",
  OTHER: "Lainnya",
};

export function formatTime(raw: string): string {
  const date = new Date(raw);
  return Number.isNaN(date.getTime())
    ? "Waktu belum tersedia"
    : date.toLocaleString("id-ID", {
        timeZone: "Asia/Makassar",
        dateStyle: "medium",
        timeStyle: "short",
      }) + " WITA";
}

export function UsageHistoryList({
  items,
  history,
  historyLoading,
  historyError,
  historyItem,
  offset,
  formatQuantity,
  onSelectHistoryItem,
  onPageChange,
}: {
  items: { id: string; name: string; sku: string }[];
  history: UsageMovementPage;
  historyLoading: boolean;
  historyError: string;
  historyItem: string;
  offset: number;
  formatQuantity: (raw: string) => string;
  onSelectHistoryItem: (itemId: string) => void;
  onPageChange: (nextOffset: number) => void;
}) {
  return (
    <Card className="p-4 sm:p-5">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2">
              <History aria-hidden="true" className="size-4 text-primary" />
              Riwayat Hari Ini & Movement
            </CardTitle>
          </div>
          <label className="grid min-w-0 gap-1 text-xs font-semibold sm:min-w-48">
            Filter barang
            <Select
              value={historyItem}
              onChange={(event) => onSelectHistoryItem(event.target.value)}
            >
              <option value="">Semua barang</option>
              {items.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} · {item.sku}
                </option>
              ))}
            </Select>
          </label>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {historyError && (
          <Feedback tone="warning">
            {historyError}{" "}
            {history.rows.length > 0
              ? "Data sebelumnya tetap ditampilkan."
              : "Gunakan Perbarui untuk mencoba lagi."}
          </Feedback>
        )}
        {historyLoading ? (
          <div role="status" aria-busy="true" className="rounded-lg bg-canvas p-4 text-sm">
            Memuat riwayat…
          </div>
        ) : history.rows.length === 0 && !historyError ? (
          <EmptyState title="Belum ada movement">
            Transaksi yang sudah terkonfirmasi akan tampil di sini.
          </EmptyState>
        ) : (
          <div className="divide-y divide-border rounded-xl border border-border">
            {history.rows.map((movement) => (
              <div
                key={movement.id}
                className="flex flex-col gap-2 p-3.5 sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-foreground">{movement.name}</span>
                    <Badge tone={movement.movement_type === "WASTE" ? "warning" : "info"}>
                      {movementLabels[movement.movement_type] ?? "Pergerakan stok"}
                    </Badge>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {movement.sku}
                    {movement.reason
                      ? ` · ${reasonLabels[movement.reason as UsageReason] ?? movement.reason}`
                      : ""}
                  </div>
                  {movement.note && (
                    <p className="m-0 whitespace-pre-wrap break-words text-xs text-foreground">
                      {movement.note}
                    </p>
                  )}
                  {movement.source && (
                    <p className="m-0 text-xs text-muted-foreground">
                      {movement.source} · {movement.reference}
                    </p>
                  )}
                </div>
                <div className="shrink-0 sm:text-right">
                  <div className="text-base font-bold text-foreground tabular-nums">
                    {formatQuantity(movement.quantity)} {movement.base_unit}
                  </div>
                  <div className="flex items-center gap-1 text-xs text-muted-foreground sm:justify-end">
                    <Clock3 aria-hidden="true" className="size-3" />
                    <time dateTime={movement.posted_at}>{formatTime(movement.posted_at)}</time>
                  </div>
                  <div className="text-xs text-muted-foreground">{movement.actor}</div>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 text-xs text-muted-foreground">
          <span className="tabular-nums">{history.total} movement</span>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              type="button"
              disabled={historyLoading || offset === 0}
              onClick={() => onPageChange(Math.max(0, offset - 25))}
            >
              Sebelumnya
            </Button>
            <span className="tabular-nums">Halaman {Math.floor(offset / 25) + 1}</span>
            <Button
              variant="outline"
              size="sm"
              type="button"
              disabled={historyLoading || offset + 25 >= history.total}
              onClick={() => onPageChange(offset + 25)}
            >
              Berikutnya
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
