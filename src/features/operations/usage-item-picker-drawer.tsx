"use client";

import { useMemo, useState } from "react";
import { Check, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import type { BaseUnit } from "@/features/inventory/domain";
import { cn } from "@/lib/utils";

export type PickerItem = {
  id: string;
  name: string;
  sku: string;
  category?: string;
  base_unit: BaseUnit;
  quantity: string | null;
};

export function UsageItemPickerDrawer({
  open,
  onOpenChange,
  items,
  selectedId,
  isBarista = false,
  formatQuantity,
  onSelect,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: PickerItem[];
  selectedId: string;
  isBarista?: boolean;
  formatQuantity: (raw: string) => string;
  onSelect: (itemId: string) => void;
}) {
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");

  const categories = useMemo(() => {
    const unique = new Set<string>();
    for (const item of items) {
      if (item.category) unique.add(item.category);
    }
    return Array.from(unique);
  }, [items]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (categoryFilter && item.category !== categoryFilter) return false;
      if (
        q &&
        !`${item.name} ${item.sku} ${item.category ?? ""}`.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [items, search, categoryFilter]);

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent closeLabel={isBarista ? "Close item picker" : "Tutup pemilih barang"}>
        <DrawerHeader>
          <DrawerTitle className="flex items-center gap-2">
            <Search aria-hidden="true" className="size-4 text-primary" />
            <span>{isBarista ? "Select Item" : "Pilih Bahan / Item"}</span>
          </DrawerTitle>
          <DrawerDescription>
            {isBarista
              ? "Search by item name, SKU, or filter by category."
              : "Cari nama barang, SKU, atau saring berdasarkan kategori."}
          </DrawerDescription>
        </DrawerHeader>

        <div className="space-y-3">
          {categories.length > 0 && (
            <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
              <button
                type="button"
                onClick={() => setCategoryFilter("")}
                className={cn(
                  "min-h-9 shrink-0 rounded-full border px-3 py-1 text-xs font-semibold transition-colors",
                  categoryFilter === ""
                    ? "border-primary bg-primary text-white"
                    : "border-border bg-background text-foreground hover:bg-muted",
                )}
              >
                {isBarista ? "All" : "Semua"}
              </button>
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={cn(
                    "min-h-9 shrink-0 rounded-full border px-3 py-1 text-xs font-semibold transition-colors",
                    categoryFilter === cat
                      ? "border-primary bg-primary text-white"
                      : "border-border bg-background text-foreground hover:bg-muted",
                  )}
                >
                  {cat}
                </button>
              ))}
            </div>
          )}

          <Command>
            <CommandInput
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={isBarista ? "Type item name or SKU…" : "Ketik nama barang atau SKU…"}
              autoFocus
            />
            <div
              tabIndex={0}
              aria-label={isBarista ? "Item selection list" : "Daftar pilihan barang"}
              className="h-[46dvh] overflow-y-auto no-scrollbar focus:outline-none"
            >
              <CommandList className="max-h-none">
                {filtered.length === 0 ? (
                  <div className="space-y-2 py-4 text-center">
                    <CommandEmpty className="py-1">
                      {isBarista ? "No items found." : "Barang tidak ditemukan."}
                    </CommandEmpty>
                    {(search || categoryFilter) && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setSearch("");
                          setCategoryFilter("");
                        }}
                      >
                        {isBarista ? "Clear Filter" : "Hapus Filter"}
                      </Button>
                    )}
                  </div>
                ) : (
                  <CommandGroup>
                    {filtered.map((item) => (
                      <CommandItem
                        key={item.id}
                        selected={item.id === selectedId}
                        onClick={() => {
                          onSelect(item.id);
                          onOpenChange(false);
                          setSearch("");
                        }}
                      >
                        <div className="min-w-0">
                          <div className="truncate font-semibold">{item.name}</div>
                          <div className="text-xs text-muted-foreground tabular-nums">
                            {item.category ? `${item.category} · ` : ""}
                            {item.sku} · {isBarista ? "Avail." : "Sisa"} {formatQuantity(item.quantity ?? "0")}{" "}
                            {item.base_unit}
                          </div>
                        </div>
                        {item.id === selectedId && (
                          <Check aria-hidden="true" className="size-4 shrink-0 text-primary" />
                        )}
                      </CommandItem>
                    ))}
                  </CommandGroup>
                )}
              </CommandList>
            </div>
          </Command>
        </div>
      </DrawerContent>
    </Drawer>
  );
}
