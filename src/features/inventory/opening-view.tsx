"use client";

import { useMemo, useState } from "react";
import { Lock, RotateCcw, Search } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/feedback";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useIsMobile } from "@/hooks/use-mobile";
import { formatCurrency, formatUnitCost } from "@/lib/format-amount";
import { operationKey } from "@/lib/operation-key";
import { costIdr, openingValue } from "./cost-model";
import { quantity } from "./domain";
import type { Operation } from "./recovery";
import { formatDecimal, type InventoryItem } from "./types";

function previewTotalValue(qtyRaw: string, costRaw: string, unit: InventoryItem["base_unit"]): string | null {
  if (!qtyRaw.trim() || !costRaw.trim()) return null;
  try {
    const q = quantity(qtyRaw, unit);
    const c = costIdr(costRaw);
    if (c === null) return null;
    return openingValue(q, unit, c);
  } catch {
    return null;
  }
}

export function OpeningView({
  items,
  operation,
  pending,
  recoveryReady,
  busy,
  syncBlocked,
  onSetOperation,
  onSaveOperation,
  onPostOpening,
  onCheckOpening,
  onClearError,
  onError,
}: {
  items: InventoryItem[];
  operation: Operation | null;
  pending: Operation[];
  recoveryReady: boolean;
  busy: boolean;
  syncBlocked: boolean;
  error: string;
  onSetOperation: (operation: Operation | null) => void;
  onSaveOperation: (operation: Operation | null) => void;
  onPostOpening: () => Promise<void>;
  onCheckOpening: () => Promise<void>;
  onClearError: () => void;
  onError: (message: string) => void;
}) {
  const isMobile = useIsMobile();
  const [search, setSearch] = useState("");
  const [drafts, setDrafts] = useState<Record<string, { qty: string; cost: string }>>({});

  const q = search.trim().toLowerCase();
  const unopenedItems = useMemo(
    () =>
      items.filter(
        (i) =>
          i.is_active &&
          i.quantity === null &&
          (!q || `${i.name} ${i.sku} ${i.category}`.toLowerCase().includes(q)),
      ),
    [items, q],
  );
  const postedItems = useMemo(
    () =>
      items.filter(
        (i) =>
          i.quantity !== null &&
          (!q || `${i.name} ${i.sku} ${i.category}`.toLowerCase().includes(q)),
      ),
    [items, q],
  );

  function updateDraft(itemId: string, field: "qty" | "cost", value: string) {
    setDrafts((prev) => ({
      ...prev,
      [itemId]: {
        qty: prev[itemId]?.qty ?? "",
        cost: prev[itemId]?.cost ?? "",
        [field]: value,
      },
    }));
  }

  function submitRow(item: InventoryItem) {
    if (syncBlocked) return;
    onClearError();
    const draft = drafts[item.id] ?? { qty: "", cost: "" };
    try {
      const parsedQty = quantity(draft.qty, item.base_unit);
      const actualCost = costIdr(draft.cost || null);
      onSaveOperation({
        key: operationKey(),
        item_id: item.id,
        name: item.name,
        sku: item.sku,
        category: item.category,
        unit: item.base_unit,
        quantity: parsedQty,
        actual_unit_cost: actualCost,
        cost_evidence: null,
        phase: "review",
      });
    } catch (err) {
      onError(err instanceof Error ? err.message : "Periksa isian saldo awal.");
    }
  }

  const reviewItem = operation
    ? items.find((i) => i.id === operation.item_id)
    : undefined;

  return (
    <div className="space-y-3 pb-24 md:pb-0 animate-piko-fade-up motion-reduce:animate-none">
      {pending.length > 0 && (
        <Card className="space-y-2.5 p-4">
          <div className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
            Transaksi yang dapat dipulihkan
          </div>
          <div
            className="flex flex-wrap gap-2"
            aria-label="Transaksi yang dapat dipulihkan"
          >
            {pending.map((o) => (
              <Button
                key={o.key}
                type="button"
                variant="outline"
                size="sm"
                disabled={busy || syncBlocked}
                onClick={() => onSetOperation(o)}
              >
                <RotateCcw aria-hidden="true" className="size-3.5" />
                Pulihkan {o.name} · {formatDecimal(o.quantity)} {o.unit}
              </Button>
            ))}
          </div>
        </Card>
      )}

      {operation?.phase === "unknown" && (
        <Card className="max-w-2xl space-y-4 p-5">
          <div className="space-y-1">
            <h2 className="m-0 text-base font-semibold text-foreground">
              {operation.name}
            </h2>
            <p className="m-0 text-xs text-muted-foreground">
              {operation.sku} · {operation.category}
            </p>
          </div>

          <div className="rounded-xl border border-[#b8c9be] bg-primary-soft p-4 text-2xl font-bold text-primary tabular-nums">
            {formatDecimal(operation.quantity)} {operation.unit}
          </div>

          <Alert variant="warning">
            <AlertTitle>Status penyimpanan belum diketahui</AlertTitle>
            <AlertDescription>
              Periksa status sebelum mencoba kembali dengan operasi yang sama.
            </AlertDescription>
          </Alert>

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={busy || syncBlocked}
              onClick={() => void onCheckOpening()}
            >
              Periksa status
            </Button>
            <Button
              type="button"
              disabled={busy || syncBlocked}
              onClick={() => void onPostOpening()}
            >
              Coba kembali operasi yang sama
            </Button>
          </div>
        </Card>
      )}

      <Tabs defaultValue="unopened" className="space-y-3">
        <div className="flex flex-col gap-2.5 md:flex-row md:items-center md:justify-between">
          <TabsList className="w-full md:w-auto">
            <TabsTrigger value="unopened" className="flex-1 text-xs md:flex-initial">
              Belum Diisi
              <Badge tone="info" className="px-1.5 py-0 text-[11px] tabular-nums">
                {unopenedItems.length}
              </Badge>
            </TabsTrigger>
            <TabsTrigger value="posted" className="flex-1 text-xs md:flex-initial">
              Sudah Terkunci
              <Badge tone="success" className="px-1.5 py-0 text-[11px] tabular-nums">
                {postedItems.length}
              </Badge>
            </TabsTrigger>
          </TabsList>

          <div className="relative md:w-72">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              type="search"
              aria-label="Cari item saldo awal"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama item atau SKU…"
              className="h-9 min-h-9 max-md:min-h-9 py-0 pl-8 text-xs max-md:text-xs font-medium"
            />
          </div>
        </div>

        <TabsContent value="unopened">
          {unopenedItems.length === 0 ? (
            <EmptyState title={q ? "Item tidak ditemukan" : "Semua item sudah memiliki saldo awal"}>
              {q
                ? "Coba kata kunci lain untuk menemukan item."
                : "Seluruh item aktif sudah dikunci saldo awalnya."}
            </EmptyState>
          ) : isMobile ? (
            <div className="grid gap-2.5">
              {unopenedItems.map((item) => {
                const draft = drafts[item.id] ?? { qty: "", cost: "" };
                return (
                  <Card key={item.id} className="w-full max-w-full min-w-0 space-y-2.5 overflow-hidden p-3.5">
                    <div className="flex min-w-0 items-center justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div title={item.name} className="truncate text-sm font-semibold text-foreground">
                          {item.name}
                        </div>
                        <div className="truncate text-[11px] text-muted-foreground">
                          {item.sku} · {item.category}
                        </div>
                      </div>
                      <Badge tone="neutral" className="shrink-0">
                        {item.base_unit}
                      </Badge>
                    </div>

                    <div className="grid grid-cols-2 gap-2 border-t border-border/50 pt-2.5">
                      <label className="grid gap-1 text-[11px] font-semibold text-muted-foreground">
                        Qty Awal ({item.base_unit})
                        <Input
                          inputMode="decimal"
                          aria-label={`Qty awal ${item.name}`}
                          value={draft.qty}
                          onChange={(e) => updateDraft(item.id, "qty", e.target.value)}
                          placeholder={item.base_unit === "pcs" ? "0" : "0.00"}
                          disabled={busy || syncBlocked || !recoveryReady}
                          className="h-9 min-h-9 max-md:min-h-9 py-0 text-xs max-md:text-xs tabular-nums"
                        />
                      </label>
                      <label className="grid gap-1 text-[11px] font-semibold text-muted-foreground">
                        Biaya Satuan IDR
                        <Input
                          inputMode="decimal"
                          aria-label={`Biaya satuan ${item.name}`}
                          value={draft.cost}
                          onChange={(e) => updateDraft(item.id, "cost", e.target.value)}
                          placeholder="Opsional"
                          disabled={busy || syncBlocked || !recoveryReady}
                          className="h-9 min-h-9 max-md:min-h-9 py-0 text-xs max-md:text-xs tabular-nums"
                        />
                      </label>
                    </div>

                    <Button
                      type="button"
                      className="h-9 w-full text-xs"
                      disabled={busy || syncBlocked || !recoveryReady || !draft.qty.trim()}
                      onClick={() => submitRow(item)}
                    >
                      <Lock aria-hidden="true" className="size-3.5" />
                      Kunci Saldo
                    </Button>
                  </Card>
                );
              })}
            </div>
          ) : (
            <div className="overflow-hidden rounded-xl border border-border bg-card">
              <Table>
                <caption className="sr-only">Daftar barang belum diisi saldo awal</caption>
                <TableHeader className="sticky top-0 z-10 bg-card shadow-[0_1px_0_0_var(--color-border)]">
                  <TableRow>
                    <TableHead scope="col">Nama Item</TableHead>
                    <TableHead scope="col">Satuan</TableHead>
                    <TableHead scope="col">Qty Awal</TableHead>
                    <TableHead scope="col">Biaya Satuan IDR (Opsional)</TableHead>
                    <TableHead scope="col" className="text-right">
                      Pratinjau Nilai
                    </TableHead>
                    <TableHead scope="col" className="text-right">
                      Aksi
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {unopenedItems.map((item) => {
                    const draft = drafts[item.id] ?? { qty: "", cost: "" };
                    const previewVal = previewTotalValue(draft.qty, draft.cost, item.base_unit);
                    return (
                      <TableRow key={item.id}>
                        <TableCell className="max-w-[220px]">
                          <div title={item.name} className="truncate text-xs font-semibold text-foreground">
                            {item.name}
                          </div>
                          <div className="truncate text-[11px] text-muted-foreground">
                            {item.sku} · {item.category}
                          </div>
                        </TableCell>
                        <TableCell className="text-xs font-medium text-foreground">
                          {item.base_unit}
                        </TableCell>
                        <TableCell>
                          <Input
                            inputMode="decimal"
                            aria-label={`Qty awal ${item.name}`}
                            value={draft.qty}
                            onChange={(e) => updateDraft(item.id, "qty", e.target.value)}
                            placeholder={item.base_unit === "pcs" ? "0" : "0.00"}
                            disabled={busy || syncBlocked || !recoveryReady}
                            className="h-9 min-h-9 w-32 py-0 text-xs tabular-nums"
                          />
                        </TableCell>
                        <TableCell>
                          <Input
                            inputMode="decimal"
                            aria-label={`Biaya satuan ${item.name}`}
                            value={draft.cost}
                            onChange={(e) => updateDraft(item.id, "cost", e.target.value)}
                            placeholder="Opsional"
                            disabled={busy || syncBlocked || !recoveryReady}
                            className="h-9 min-h-9 w-40 py-0 text-xs tabular-nums"
                          />
                        </TableCell>
                        <TableCell className="text-right text-xs font-semibold tabular-nums">
                          {previewVal ? `Rp ${formatCurrency(previewVal)}` : "—"}
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            type="button"
                            className="h-9 text-xs"
                            disabled={busy || syncBlocked || !recoveryReady || !draft.qty.trim()}
                            onClick={() => submitRow(item)}
                          >
                            <Lock aria-hidden="true" className="size-3.5" />
                            Kunci Saldo
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </TabsContent>

        <TabsContent value="posted">
          {postedItems.length === 0 ? (
            <EmptyState title="Belum ada saldo awal yang terkunci">
              Item yang sudah dicatat saldo awalnya akan tampil di sini secara permanen.
            </EmptyState>
          ) : (
            <>
              <div className="grid gap-2.5 md:hidden">
                {postedItems.map((item) => (
                  <Card key={item.id} className="w-full max-w-full min-w-0 overflow-hidden space-y-2 p-3.5">
                    <div className="flex min-w-0 items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-semibold text-foreground">{item.name}</div>
                        <div className="truncate text-xs text-muted-foreground">
                          {item.sku} · {item.category}
                        </div>
                      </div>
                      <Badge tone="success">
                        <Lock aria-hidden="true" className="size-3" />
                        Terkunci
                      </Badge>
                    </div>
                    <div className="flex items-center justify-between border-t border-border/60 pt-2 text-sm tabular-nums">
                      <span className="font-bold text-foreground">
                        {formatDecimal(item.quantity ?? "0")} {item.base_unit}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {item.cost_is_complete && item.inventory_value != null
                          ? `Rp ${formatCurrency(item.inventory_value)}`
                          : "Biaya belum lengkap"}
                      </span>
                    </div>
                  </Card>
                ))}
              </div>

              <div className="hidden overflow-hidden rounded-xl border border-border bg-card md:block">
                <Table>
                  <caption className="sr-only">Daftar item yang sudah memiliki saldo awal</caption>
                  <TableHeader className="sticky top-0 z-10 bg-card shadow-[0_1px_0_0_var(--color-border)]">
                    <TableRow>
                      <TableHead scope="col">Barang</TableHead>
                      <TableHead scope="col" className="text-right">
                        Stok Saat Ini
                      </TableHead>
                      <TableHead scope="col" className="text-right">
                        WAC
                      </TableHead>
                      <TableHead scope="col" className="text-right">
                        Nilai Persediaan
                      </TableHead>
                      <TableHead scope="col">Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {postedItems.map((item) => (
                      <TableRow key={item.id}>
                        <TableCell className="max-w-[220px]">
                          <div title={item.name} className="truncate text-xs font-semibold text-foreground">{item.name}</div>
                          <div className="truncate text-[11px] text-muted-foreground">
                            {item.sku} · {item.category}
                          </div>
                        </TableCell>
                        <TableCell className="text-right font-semibold tabular-nums">
                          {formatDecimal(item.quantity ?? "0")} {item.base_unit}
                        </TableCell>
                        <TableCell className="text-right text-xs tabular-nums">
                          {item.cost_is_complete &&
                          item.average_unit_cost !== null &&
                          item.average_unit_cost !== undefined
                            ? `Rp ${formatUnitCost(item.average_unit_cost)} / ${item.base_unit}`
                            : "Belum lengkap"}
                        </TableCell>
                        <TableCell className="text-right text-xs font-semibold tabular-nums">
                          {item.cost_is_complete && item.inventory_value != null
                            ? `Rp ${formatCurrency(item.inventory_value)}`
                            : "—"}
                        </TableCell>
                        <TableCell>
                          <Badge tone="success">
                            <Lock aria-hidden="true" className="size-3" />
                            Terkunci
                          </Badge>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </>
          )}
        </TabsContent>
      </Tabs>

      <AlertDialog
        open={Boolean(operation && operation.phase === "review")}
        onOpenChange={(open) => {
          if (!open && !busy) {
            onSaveOperation(null);
          }
        }}
      >
        {operation && operation.phase === "review" && (
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Konfirmasi Saldo Awal Permanen</AlertDialogTitle>
              <AlertDialogDescription>
                Saldo awal bersifat permanen dan tidak dapat diubah kembali setelah disimpan.
              </AlertDialogDescription>
            </AlertDialogHeader>

            <div className="space-y-3">
              <div>
                <h3 className="m-0 text-base font-semibold text-foreground">{operation.name}</h3>
                <p className="m-0 text-xs text-muted-foreground">
                  {operation.sku} · {operation.category}
                </p>
              </div>

              <div className="rounded-xl border border-[#b8c9be] bg-primary-soft p-4 text-2xl font-bold text-primary tabular-nums">
                {formatDecimal(operation.quantity)} {operation.unit}
              </div>

              <div className="space-y-1 text-sm tabular-nums">
                <p className="m-0">
                  Harga referensi:{" "}
                  {reviewItem?.reference_price_idr
                    ? `Rp ${formatDecimal(reviewItem.reference_price_idr)}`
                    : "belum ada"}
                </p>
                <p className="m-0">
                  Biaya aktual:{" "}
                  {operation.actual_unit_cost === null
                    ? "belum diketahui"
                    : `Rp ${formatDecimal(operation.actual_unit_cost ?? "0")}`}
                </p>
                <p className="m-0 font-semibold">
                  Nilai saldo awal:{" "}
                  {operation.actual_unit_cost == null
                    ? "belum lengkap"
                    : `Rp ${formatDecimal(openingValue(operation.quantity, operation.unit, operation.actual_unit_cost)!)}`}
                </p>
                {operation.cost_evidence && (
                  <p className="m-0 text-muted-foreground">
                    Bukti: {operation.cost_evidence}
                  </p>
                )}
              </div>
            </div>

            <AlertDialogFooter>
              <AlertDialogCancel
                disabled={busy || syncBlocked}
                onClick={() => onSaveOperation(null)}
              >
                Kembali mengubah
              </AlertDialogCancel>
              <AlertDialogAction
                variant="default"
                disabled={busy || syncBlocked}
                onClick={() => void onPostOpening()}
              >
                {busy ? "Memproses…" : "Konfirmasi saldo awal"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        )}
      </AlertDialog>
    </div>
  );
}
