"use client";

import Link from "next/link";
import { useState } from "react";
import { AlertTriangle, ArrowRight, ChevronLeft, ChevronRight, PackageSearch, Plus, ScanLine, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import { StockDesktopTable } from "./stock-desktop-table";
import { StockMobileCards } from "./stock-mobile-cards";
import { StockMovementDrawer, StockMovementPanel } from "./stock-movement-drawer";
import type { InventoryItem } from "./types";

const statusTabs = [
  {
    value: "",
    label: "Semua",
    enLabel: "All",
    idleClass: "border-slate-300 bg-slate-100 text-slate-800 hover:bg-slate-200/80",
    activeClass: "border-slate-800 bg-slate-800 text-white",
    countIdleClass: "bg-slate-200 text-slate-800",
    countActiveClass: "bg-white/20 text-white",
    spanFull: false,
  },
  {
    value: "Menipis",
    label: "Menipis",
    enLabel: "Low",
    idleClass: "border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100",
    activeClass: "border-amber-600 bg-amber-500 text-white",
    countIdleClass: "bg-amber-200/70 text-amber-950",
    countActiveClass: "bg-white/20 text-white",
    spanFull: false,
  },
  {
    value: "Habis",
    label: "Habis",
    enLabel: "Out",
    idleClass: "border-red-200 bg-red-50 text-red-900 hover:bg-red-100",
    activeClass: "border-red-700 bg-red-600 text-white",
    countIdleClass: "bg-red-200/70 text-red-950",
    countActiveClass: "bg-white/20 text-white",
    spanFull: false,
  },
  {
    value: "Stok cukup",
    label: "Aman",
    enLabel: "Safe",
    idleClass: "border-emerald-200 bg-emerald-50 text-emerald-900 hover:bg-emerald-100",
    activeClass: "border-emerald-700 bg-emerald-600 text-white",
    countIdleClass: "bg-emerald-200/70 text-emerald-950",
    countActiveClass: "bg-white/20 text-white",
    spanFull: false,
  },
  {
    value: "Belum dibuka",
    label: "Belum dibuka",
    enLabel: "Unopened",
    idleClass: "border-sky-200 bg-sky-50 text-sky-900 hover:bg-sky-100",
    activeClass: "border-sky-700 bg-sky-600 text-white",
    countIdleClass: "bg-sky-200/70 text-sky-950",
    countActiveClass: "bg-white/20 text-white",
    spanFull: true,
  },
];

export function StockView({
  visible,
  filteredCount,
  statusCounts,
  search,
  filter,
  page,
  loading = false,
  isManagement,
  isBarista = false,
  onSearchChange,
  onFilterChange,
  onPageChange,
}: {
  visible: InventoryItem[];
  filteredCount: number;
  statusCounts: Record<string, number>;
  search: string;
  filter: string;
  page: number;
  loading?: boolean;
  isManagement: boolean;
  isBarista?: boolean;
  onSearchChange: (next: string) => void;
  onFilterChange: (next: string) => void;
  onPageChange: (next: number) => void;
}) {
  const [selectedItem, setSelectedItem] = useState<InventoryItem | null>(null);
  const isMobile = useIsMobile();
  const outOfStockCount = statusCounts["Habis"] ?? 0;

  return (
    <div className="space-y-4">
      {outOfStockCount > 0 && (
        <div
          role="alert"
          className="flex items-center gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-red-900"
        >
          <AlertTriangle aria-hidden="true" className="size-4 shrink-0 text-red-600" />
          <div className="min-w-0 flex-1">
            <p className="m-0 text-xs font-bold leading-tight text-red-900">
              {isBarista
                ? `${outOfStockCount} ${outOfStockCount === 1 ? "item" : "items"} out of stock`
                : `${outOfStockCount} item stok habis`}
            </p>
            <p className="m-0 mt-0.5 text-[11px] leading-tight text-red-700">
              {isBarista ? "Submit restock request" : "Segera ajukan pengadaan ulang"}
            </p>
          </div>
          <Button
            asChild
            variant="outline"
            size="icon"
            className="size-8 shrink-0 border-red-200 bg-white text-red-700 hover:bg-red-100 hover:text-red-900"
          >
            <Link
              href="/purchase-requests"
              aria-label={isBarista ? "Submit restock request" : "Ajukan restock"}
            >
              <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
          </Button>
        </div>
      )}

      <div className="space-y-2.5 md:flex md:flex-wrap md:items-center md:justify-between md:gap-3 md:space-y-0">
        <div className="relative md:w-72">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            type="search"
            aria-label={isBarista ? "Search items" : "Cari barang"}
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={
              isBarista ? "Search item name..." : "Cari nama barang, SKU, atau kategori…"
            }
            className="h-9 min-h-9 max-md:min-h-9 py-0 pr-9 pl-8 text-xs max-md:text-xs font-medium"
          />
          {search && (
            <button
              type="button"
              aria-label={isBarista ? "Clear search" : "Hapus pencarian"}
              onClick={() => onSearchChange("")}
              className="absolute top-1/2 right-1 inline-flex size-7 min-h-7 min-w-7 -translate-y-1/2 items-center justify-center rounded-md border-0 bg-transparent p-0 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X aria-hidden="true" className="size-3.5" />
            </button>
          )}
        </div>

        <div className="md:flex md:flex-1 md:items-center md:justify-between md:gap-2">
          <div
            role="group"
            aria-label={isBarista ? "Filter stock status" : "Filter status stok"}
            className="grid grid-cols-2 gap-2 md:flex md:flex-wrap md:items-center md:gap-1.5"
          >
            {statusTabs.map((tab) => {
              const active = filter === tab.value;
              return (
                <button
                  key={tab.value || "all"}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onFilterChange(tab.value)}
                  className={cn(
                    "flex h-9 items-center justify-between gap-2 rounded-lg border px-3 text-xs font-semibold transition-all duration-150 ease-out active:scale-[0.97] md:h-9 md:w-auto",
                    tab.spanFull && "col-span-2 w-full md:w-auto",
                    active ? tab.activeClass : tab.idleClass,
                  )}
                >
                  <span className="truncate">{isBarista ? tab.enLabel : tab.label}</span>
                  <span
                    className={cn(
                      "shrink-0 rounded-full px-1.5 py-0.5 text-[11px] leading-none tabular-nums",
                      active ? tab.countActiveClass : tab.countIdleClass,
                    )}
                  >
                    {statusCounts[tab.value] ?? 0}
                  </span>
                </button>
              );
            })}
          </div>

          <Button asChild variant="outline" className="hidden h-9 shrink-0 text-xs md:inline-flex">
            <Link href="/labels">
              <ScanLine aria-hidden="true" className="size-3.5" />
              {isBarista ? "Labels" : "Label & Scan"}
            </Link>
          </Button>
        </div>
      </div>

      {loading ? (
        <>
          <div
            className="space-y-2.5 md:hidden"
            aria-busy="true"
            aria-label={isBarista ? "Loading stock…" : "Memuat stok…"}
          >
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="flex h-[60px] items-center justify-between gap-3 rounded-xl border border-border bg-card px-3.5 py-2.5"
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <Skeleton className="h-4 w-3/4 rounded" />
                  <Skeleton className="h-3 w-1/2 rounded" />
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1.5">
                  <Skeleton className="h-4 w-14 rounded" />
                  <Skeleton className="h-5 w-12 rounded-full" />
                </div>
              </div>
            ))}
          </div>
          <div
            className="hidden md:grid md:grid-cols-12 md:gap-4"
            aria-busy="true"
            aria-label={isBarista ? "Loading stock…" : "Memuat stok…"}
          >
            <div className="md:col-span-12 lg:col-span-8 rounded-xl border border-border bg-card p-4 space-y-2.5">
              {Array.from({ length: 8 }).map((_, idx) => (
                <Skeleton key={idx} className="h-10 w-full rounded-lg" />
              ))}
            </div>
            <div className="hidden lg:block lg:col-span-4 rounded-xl border border-border bg-card p-4 space-y-3">
              <Skeleton className="h-5 w-40 rounded" />
              <Skeleton className="h-12 w-full rounded-xl" />
              {Array.from({ length: 4 }).map((_, idx) => (
                <Skeleton key={idx} className="h-11 w-full rounded-lg" />
              ))}
            </div>
          </div>
        </>
      ) : visible.length === 0 ? (
        <Empty className="border border-border bg-card">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <PackageSearch aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>
              {search || filter
                ? isBarista
                  ? "No results found"
                  : "Tidak ada hasil pencarian"
                : isBarista
                  ? "No items yet"
                  : "Belum ada barang"}
            </EmptyTitle>
            <EmptyDescription>
              {search || filter
                ? isBarista
                  ? "Try another item name, SKU, or status."
                  : "Coba nama, SKU, atau status lain untuk menemukan barang."
                : isManagement
                  ? "Mulai dengan kategori dan barang, lalu catat hasil hitung fisik sebagai saldo awal."
                  : isBarista
                    ? "Management will prepare the item list for daily operations."
                    : "Management akan menyiapkan daftar barang untuk operasional kafe."}
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            {search || filter ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  onSearchChange("");
                  onFilterChange("");
                }}
              >
                {isBarista ? "Reset Filter" : "Reset Filter"}
              </Button>
            ) : isManagement ? (
              <Button asChild>
                <Link href="/management/items">
                  <Plus aria-hidden="true" className="size-4" />
                  Tambah barang
                </Link>
              </Button>
            ) : null}
          </EmptyContent>
        </Empty>
      ) : (
        <>
          <StockMobileCards
            items={visible}
            isManagement={isManagement}
            isBarista={isBarista}
            onOpenMovements={setSelectedItem}
          />

          <div className="hidden md:block lg:hidden">
            <StockDesktopTable
              items={visible}
              selectedItemId={selectedItem?.id}
              isManagement={isManagement}
              isBarista={isBarista}
              onOpenMovements={setSelectedItem}
            />
          </div>

          <div className="hidden lg:grid lg:grid-cols-12 lg:items-start lg:gap-4">
            <div className="lg:col-span-8 min-w-0">
              <StockDesktopTable
                items={visible}
                selectedItemId={selectedItem?.id}
                isManagement={isManagement}
                isBarista={isBarista}
                onOpenMovements={setSelectedItem}
              />
            </div>
            <div className="lg:col-span-4 min-w-0 rounded-xl border border-border bg-card p-4">
              <h2 className="mb-3 text-sm font-semibold text-foreground">
                {isBarista ? "Stock History" : "Riwayat Mutasi Item"}
              </h2>
              <StockMovementPanel
                key={selectedItem?.id ?? "none"}
                item={selectedItem}
                isBarista={isBarista}
              />
            </div>
          </div>
        </>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 text-xs text-muted-foreground">
        <span className="tabular-nums">
          {filteredCount} {isBarista ? (filteredCount === 1 ? "item" : "items") : "barang"}
        </span>
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="size-8"
            aria-label={isBarista ? "Previous page" : "Halaman sebelumnya"}
            disabled={page === 0}
            onClick={() => onPageChange(page - 1)}
          >
            <ChevronLeft aria-hidden="true" className="size-4" />
          </Button>
          <span className="min-w-6 text-center text-xs font-semibold text-foreground tabular-nums">
            {page + 1}
          </span>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="size-8"
            aria-label={isBarista ? "Next page" : "Halaman berikutnya"}
            disabled={(page + 1) * 25 >= filteredCount}
            onClick={() => onPageChange(page + 1)}
          >
            <ChevronRight aria-hidden="true" className="size-4" />
          </Button>
        </div>
      </div>

      {isMobile && (
        <StockMovementDrawer
          item={selectedItem}
          isBarista={isBarista}
          onClose={() => setSelectedItem(null)}
        />
      )}
    </div>
  );
}
