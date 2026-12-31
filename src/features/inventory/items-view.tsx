"use client";

import Link from "next/link";
import { useMemo, useState, type FormEvent } from "react";
import { Pencil, Plus, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/feedback";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatCurrency } from "@/lib/format-amount";
import { formatDecimal, type InventoryCategory, type InventoryItem } from "./types";

export function ItemsView({
  items,
  categories,
  busy,
  syncBlocked,
  error,
  onSaveItem,
}: {
  items: InventoryItem[];
  categories: InventoryCategory[];
  busy: boolean;
  syncBlocked: boolean;
  error: string;
  onSaveItem: (formData: FormData, editing: InventoryItem | null) => Promise<boolean>;
}) {
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "archived">("all");
  const [page, setPage] = useState(0);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<InventoryItem | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (categoryFilter && item.category_id !== categoryFilter) return false;
      if (statusFilter === "active" && !item.is_active) return false;
      if (statusFilter === "archived" && item.is_active) return false;
      if (
        q &&
        !`${item.name} ${item.sku} ${item.category}`.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [items, search, categoryFilter, statusFilter]);

  const visible = filtered.slice(page * 25, (page + 1) * 25);

  function openCreate() {
    setEditing(null);
    setDialogOpen(true);
  }

  function openEdit(item: InventoryItem) {
    setEditing(item);
    setDialogOpen(true);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (syncBlocked) return;
    const formData = new FormData(event.currentTarget);
    const saved = await onSaveItem(formData, editing);
    if (saved) {
      setDialogOpen(false);
      setEditing(null);
    }
  }

  async function handleToggleActive(item: InventoryItem) {
    if (syncBlocked) return;
    const formData = new FormData();
    formData.set("name", item.name);
    formData.set("sku", item.sku);
    formData.set("category_id", item.category_id);
    formData.set("base_unit", item.base_unit);
    if (item.minimum_qty !== null) formData.set("minimum_qty", item.minimum_qty);
    if (item.reference_price_idr) formData.set("reference_price_idr", item.reference_price_idr);
    if (!item.is_active) formData.set("is_active", "on");
    await onSaveItem(formData, item);
  }

  const unitLocked = Boolean(editing && editing.quantity !== null);

  return (
    <div className="space-y-3 pb-24 md:pb-0 animate-piko-fade-up motion-reduce:animate-none">
      <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
        <div className="relative md:w-72">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            type="search"
            aria-label="Cari barang"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(0);
            }}
            placeholder="Cari nama barang atau SKU…"
            className="h-9 min-h-9 max-md:min-h-9 py-0 pl-8 text-xs max-md:text-xs font-medium"
          />
        </div>

        <div className="grid grid-cols-2 gap-2 md:flex md:items-center">
          <div className="md:w-40">
            <Select
              aria-label="Filter kategori"
              value={categoryFilter}
              onChange={(e) => {
                setCategoryFilter(e.target.value);
                setPage(0);
              }}
              className="h-9 min-h-9 py-0 text-xs"
            >
              <option value="">Semua kategori</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </div>
          <div className="md:w-36">
            <Select
              aria-label="Filter status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as "all" | "active" | "archived");
                setPage(0);
              }}
              className="h-9 min-h-9 py-0 text-xs"
            >
              <option value="all">Semua</option>
              <option value="active">Aktif</option>
              <option value="archived">Diarsipkan</option>
            </Select>
          </div>
          <Button
            type="button"
            disabled={busy || syncBlocked || categories.length === 0}
            onClick={openCreate}
            className="col-span-2 h-9 shrink-0 text-xs md:col-span-1"
          >
            <Plus aria-hidden="true" className="size-3.5" />
            Tambah Item
          </Button>
        </div>
      </div>

      {categories.length === 0 && (
        <p className="m-0 rounded-xl border border-border bg-card px-3.5 py-2.5 text-xs text-muted-foreground">
          Belum ada kategori.{" "}
          <Link href="/management/categories" className="font-semibold underline">
            Buat kategori terlebih dahulu
          </Link>
          .
        </p>
      )}

      {visible.length === 0 ? (
        <EmptyState
          title={search || categoryFilter || statusFilter !== "all" ? "Item tidak ditemukan" : "Belum ada item"}
          action={
            search || categoryFilter || statusFilter !== "all" ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setSearch("");
                  setCategoryFilter("");
                  setStatusFilter("all");
                  setPage(0);
                }}
              >
                Reset filter
              </Button>
            ) : (
              <Button
                type="button"
                disabled={busy || syncBlocked || categories.length === 0}
                onClick={openCreate}
              >
                <Plus aria-hidden="true" className="size-4" />
                + Tambah Item
              </Button>
            )
          }
        >
          {search || categoryFilter || statusFilter !== "all"
            ? "Coba ubah kata kunci atau filter kategori/status."
            : "Tambahkan item master beserta satuan dasar (pcs, g, atau ml)."}
        </EmptyState>
      ) : (
        <>
          {/* Mobile (< 768px): Compact Item Cards */}
          <div className="grid gap-2.5 md:hidden">
            {visible.map((item) => (
              <Card key={item.id} className="w-full max-w-full min-w-0 overflow-hidden space-y-2.5 p-3.5">
                <div className="flex min-w-0 items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <h2 title={item.name} className="m-0 truncate text-sm font-semibold text-foreground">
                      {item.name}
                    </h2>
                    <p className="m-0 mt-0.5 truncate text-[11px] text-muted-foreground">
                      {item.sku} · {item.category} · {item.base_unit}
                    </p>
                  </div>
                  <Badge tone={item.is_active ? "success" : "neutral"} className="shrink-0">
                    {item.is_active ? "Aktif" : "Diarsipkan"}
                  </Badge>
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-border/50 pt-2 text-xs tabular-nums">
                  <span className="text-muted-foreground">
                    {item.minimum_qty === null
                      ? "Min. —"
                      : `Min. ${formatDecimal(item.minimum_qty)} ${item.base_unit}`}
                  </span>
                  <span className="font-semibold text-foreground">
                    {item.reference_price_idr
                      ? `Ref: Rp ${formatCurrency(item.reference_price_idr)}`
                      : "Ref: —"}
                  </span>
                </div>

                <div className="flex items-center gap-2 border-t border-border/50 pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 flex-1 text-xs"
                    disabled={busy || syncBlocked}
                    onClick={() => openEdit(item)}
                  >
                    <Pencil aria-hidden="true" className="size-3.5" />
                    Edit
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 flex-1 text-xs"
                    disabled={busy || syncBlocked}
                    onClick={() => void handleToggleActive(item)}
                  >
                    {item.is_active ? "Arsipkan" : "Aktifkan"}
                  </Button>
                  {item.quantity === null && item.is_active && !syncBlocked && (
                    <Button asChild size="sm" className="h-8 flex-1 text-xs">
                      <Link href={"/management/opening?item=" + item.id}>Saldo Awal</Link>
                    </Button>
                  )}
                </div>
              </Card>
            ))}
          </div>

          {/* Desktop (>= 768px): Table */}
          <div className="hidden overflow-hidden rounded-xl border border-border bg-card md:block">
            <Table>
              <caption className="sr-only">Daftar master item inventaris</caption>
              <TableHeader className="sticky top-0 z-10 bg-card shadow-[0_1px_0_0_var(--color-border)]">
                <TableRow>
                  <TableHead scope="col">Nama Item</TableHead>
                  <TableHead scope="col">Kategori</TableHead>
                  <TableHead scope="col">Satuan</TableHead>
                  <TableHead scope="col" className="text-right">
                    Min. Stok
                  </TableHead>
                  <TableHead scope="col" className="text-right">
                    Harga Referensi
                  </TableHead>
                  <TableHead scope="col">Status</TableHead>
                  <TableHead scope="col" className="text-right">
                    Aksi
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell className="max-w-[220px]">
                      <div title={item.name} className="truncate text-xs font-semibold text-foreground">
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
                    <TableCell className="text-xs font-medium text-foreground">
                      {item.base_unit}
                    </TableCell>
                    <TableCell className="text-right text-xs tabular-nums">
                      {item.minimum_qty === null
                        ? "—"
                        : `${formatDecimal(item.minimum_qty)} ${item.base_unit}`}
                    </TableCell>
                    <TableCell className="text-right text-xs font-semibold tabular-nums">
                      {item.reference_price_idr
                        ? `Rp ${formatCurrency(item.reference_price_idr)}`
                        : "—"}
                    </TableCell>
                    <TableCell>
                      <Badge tone={item.is_active ? "success" : "neutral"}>
                        {item.is_active ? "Aktif" : "Diarsipkan"}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-8 text-xs"
                          disabled={busy || syncBlocked}
                          onClick={() => openEdit(item)}
                        >
                          <Pencil aria-hidden="true" className="size-3.5" />
                          Edit
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-8 text-xs"
                          disabled={busy || syncBlocked}
                          onClick={() => void handleToggleActive(item)}
                        >
                          {item.is_active ? "Arsipkan" : "Aktifkan"}
                        </Button>
                        {item.quantity === null && item.is_active && !syncBlocked && (
                          <Button asChild size="sm" className="h-8 text-xs">
                            <Link href={"/management/opening?item=" + item.id}>
                              Isi Saldo Awal
                            </Link>
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-muted-foreground">
        <span className="tabular-nums">{filtered.length} barang</span>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={page === 0}
            onClick={() => setPage((p) => p - 1)}
          >
            Sebelumnya
          </Button>
          <span className="tabular-nums">Halaman {page + 1}</span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={(page + 1) * 25 >= filtered.length}
            onClick={() => setPage((p) => p + 1)}
          >
            Berikutnya
          </Button>
        </div>
      </div>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit Item" : "Tambah Item"}</DialogTitle>
          </DialogHeader>

          <form
            id="item-form"
            key={editing?.id ?? "new"}
            onSubmit={(e) => void handleSubmit(e)}
            aria-busy={busy}
            aria-describedby={error ? "feedback-error" : undefined}
            className="grid gap-3"
          >
            <label className="grid gap-1 text-xs font-semibold">
              Nama barang
              <Input
                name="name"
                required
                autoFocus
                maxLength={160}
                defaultValue={editing?.name}
                placeholder="Contoh: Susu UHT Full Cream"
                className="h-9 min-h-9 max-md:min-h-9 py-0 text-xs max-md:text-xs"
              />
            </label>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1 text-xs font-semibold">
                SKU
                <Input
                  name="sku"
                  required
                  maxLength={64}
                  defaultValue={editing?.sku}
                  placeholder="Contoh: DRY-UHT-01"
                  className="h-9 min-h-9 max-md:min-h-9 py-0 text-xs max-md:text-xs"
                />
              </label>

              <label className="grid gap-1 text-xs font-semibold">
                Kategori
                <Select
                  name="category_id"
                  required
                  defaultValue={editing?.category_id ?? ""}
                  className="h-9 min-h-9 py-0 text-xs"
                >
                  <option value="" disabled>
                    Pilih kategori
                  </option>
                  {categories
                    .filter((c) => c.is_active || c.id === editing?.category_id)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </Select>
              </label>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1 text-xs font-semibold">
                Satuan dasar
                <Select
                  name="base_unit"
                  disabled={unitLocked}
                  defaultValue={editing?.base_unit ?? "pcs"}
                  className="h-9 min-h-9 py-0 text-xs"
                >
                  {["pcs", "g", "ml"].map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </Select>
                {unitLocked && (
                  <small className="text-[11px] font-normal text-muted-foreground">
                    Satuan terkunci karena saldo awal sudah dicatat.
                  </small>
                )}
              </label>

              <label className="grid gap-1 text-xs font-semibold">
                Minimum stok (opsional)
                <Input
                  name="minimum_qty"
                  inputMode="decimal"
                  defaultValue={editing?.minimum_qty ?? ""}
                  placeholder="Kosongkan jika tidak ada"
                  className="h-9 min-h-9 max-md:min-h-9 py-0 text-xs max-md:text-xs tabular-nums"
                />
              </label>
            </div>

            <label className="grid gap-1 text-xs font-semibold">
              Harga referensi IDR (opsional)
              <Input
                name="reference_price_idr"
                inputMode="decimal"
                defaultValue={editing?.reference_price_idr ?? ""}
                placeholder="Contoh: 18500"
                className="h-9 min-h-9 max-md:min-h-9 py-0 text-xs max-md:text-xs tabular-nums"
              />
            </label>

            <label className="flex min-h-11 items-center gap-2.5 text-sm font-semibold">
              <input
                type="checkbox"
                name="is_active"
                defaultChecked={editing?.is_active ?? true}
              />
              Barang aktif
            </label>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setDialogOpen(false)}
              >
                Batal
              </Button>
              <Button
                type="submit"
                disabled={busy || syncBlocked || categories.length === 0}
              >
                {busy ? "Menyimpan…" : "Simpan barang"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
