"use client";

import { useMemo, useState, type FormEvent } from "react";
import { Archive, ArchiveRestore, Pencil, Plus, Search } from "lucide-react";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { InventoryCategory } from "./types";

export function CategoriesView({
  categories,
  itemCounts = {},
  busy,
  syncBlocked,
  error,
  onSaveCategory,
}: {
  categories: InventoryCategory[];
  itemCounts?: Record<string, number>;
  busy: boolean;
  syncBlocked: boolean;
  error: string;
  onSaveCategory: (payload: {
    id: string | null;
    name: string;
    is_active: boolean;
  }) => Promise<boolean>;
}) {
  const [search, setSearch] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<InventoryCategory | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return categories;
    return categories.filter((c) => c.name.toLowerCase().includes(q));
  }, [categories, search]);

  function openCreate() {
    setEditing(null);
    setDialogOpen(true);
  }

  function openEdit(category: InventoryCategory) {
    setEditing(category);
    setDialogOpen(true);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (syncBlocked) return;
    const formData = new FormData(event.currentTarget);
    const saved = await onSaveCategory({
      id: editing?.id ?? null,
      name: String(formData.get("name") ?? ""),
      is_active: formData.get("is_active") === "on",
    });
    if (saved) {
      setDialogOpen(false);
      setEditing(null);
    }
  }

  return (
    <div className="space-y-3 pb-24 md:pb-0 animate-piko-fade-up motion-reduce:animate-none">
      <div className="flex items-center gap-2 sm:justify-between">
        <div className="relative min-w-0 flex-1 sm:max-w-72">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            type="search"
            aria-label="Cari kategori"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari kategori…"
            className="h-9 min-h-9 max-md:min-h-9 py-0 pl-8 text-xs max-md:text-xs font-medium"
          />
        </div>
        <Button
          type="button"
          disabled={busy || syncBlocked}
          onClick={openCreate}
          className="h-9 shrink-0 text-xs"
        >
          <Plus aria-hidden="true" className="size-3.5" />
          Tambah Kategori
        </Button>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title={search ? "Kategori tidak ditemukan" : "Belum ada kategori"}
          action={
            search ? (
              <Button type="button" variant="outline" onClick={() => setSearch("")}>
                Hapus pencarian
              </Button>
            ) : (
              <Button type="button" disabled={busy || syncBlocked} onClick={openCreate}>
                <Plus aria-hidden="true" className="size-4" />
                + Tambah Kategori
              </Button>
            )
          }
        >
          {search
            ? "Coba kata kunci lain untuk menemukan kategori."
            : "Tambahkan kategori pertama untuk mengelompokkan master barang."}
        </EmptyState>
      ) : (
        <>
          {/* Mobile (< 768px): Cards */}
          <div className="grid gap-2.5 md:hidden">
            {filtered.map((c) => (
              <Card key={c.id} className="min-w-0 space-y-2.5 overflow-hidden p-3.5">
                <div className="flex min-w-0 items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div title={c.name} className="truncate text-sm font-semibold text-foreground">
                      {c.name}
                    </div>
                    <div className="text-[11px] text-muted-foreground tabular-nums">
                      {itemCounts[c.id] ?? 0} item
                    </div>
                  </div>
                  <Badge tone={c.is_active ? "success" : "neutral"} className="shrink-0">
                    {c.is_active ? "Aktif" : "Diarsipkan"}
                  </Badge>
                </div>
                <div className="grid grid-cols-2 gap-2 border-t border-border/50 pt-2.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 text-xs"
                    disabled={busy || syncBlocked}
                    onClick={() => openEdit(c)}
                  >
                    <Pencil aria-hidden="true" className="size-3.5" />
                    Edit
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 text-xs"
                    disabled={busy || syncBlocked}
                    onClick={() =>
                      void onSaveCategory({
                        id: c.id,
                        name: c.name,
                        is_active: !c.is_active,
                      })
                    }
                  >
                    {c.is_active ? (
                      <Archive aria-hidden="true" className="size-3.5" />
                    ) : (
                      <ArchiveRestore aria-hidden="true" className="size-3.5" />
                    )}
                    {c.is_active ? "Arsipkan" : "Aktifkan"}
                  </Button>
                </div>
              </Card>
            ))}
          </div>

          {/* Desktop (>= 768px): Table */}
          <div className="hidden overflow-hidden rounded-xl border border-border bg-card md:block">
            <Table>
              <caption className="sr-only">Daftar kategori master inventaris</caption>
              <TableHeader className="sticky top-0 z-10 bg-card shadow-[0_1px_0_0_var(--color-border)]">
                <TableRow>
                  <TableHead scope="col">Nama Kategori</TableHead>
                  <TableHead scope="col" className="text-right">
                    Jumlah Item
                  </TableHead>
                  <TableHead scope="col">Status</TableHead>
                  <TableHead scope="col" className="text-right">
                    Aksi
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell className="max-w-[280px]">
                      <span title={c.name} className="block truncate text-xs font-semibold text-foreground">
                        {c.name}
                      </span>
                    </TableCell>
                    <TableCell className="text-right text-xs text-muted-foreground tabular-nums">
                      {itemCounts[c.id] ?? 0}
                    </TableCell>
                    <TableCell>
                      <Badge tone={c.is_active ? "success" : "neutral"}>
                        {c.is_active ? "Aktif" : "Diarsipkan"}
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
                          onClick={() => openEdit(c)}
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
                          onClick={() =>
                            void onSaveCategory({
                              id: c.id,
                              name: c.name,
                              is_active: !c.is_active,
                            })
                          }
                        >
                          {c.is_active ? "Arsipkan" : "Aktifkan"}
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? "Edit Kategori" : "Tambah Kategori"}</DialogTitle>
          </DialogHeader>

          <form
            id="category-form"
            key={editing?.id ?? "new"}
            aria-busy={busy}
            aria-describedby={error ? "feedback-error" : undefined}
            className="grid gap-4"
            onSubmit={(e) => void handleSubmit(e)}
          >
            <label className="grid gap-1.5 text-xs font-semibold">
              Nama kategori
              <Input
                name="name"
                required
                autoFocus
                maxLength={100}
                defaultValue={editing?.name}
                placeholder="Contoh: Susu & Dairy"
                className="h-9 min-h-9 max-md:min-h-9 py-0 text-xs max-md:text-xs"
              />
            </label>

            <label className="flex min-h-11 items-center gap-2.5 text-sm font-semibold">
              <input
                name="is_active"
                type="checkbox"
                defaultChecked={editing?.is_active ?? true}
              />
              Kategori aktif
            </label>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setDialogOpen(false)}
              >
                Batal
              </Button>
              <Button type="submit" disabled={busy || syncBlocked}>
                {busy ? "Menyimpan…" : "Simpan kategori"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
