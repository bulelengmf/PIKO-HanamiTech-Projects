"use client";
import { operationKey } from "@/lib/operation-key";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCheck,
  Minus,
  Plus,
  ScanLine,
  Search,
  Send,
  ShieldCheck,
  X,
} from "lucide-react";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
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
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group";
import { Progress } from "@/components/ui/progress";
import { Select } from "@/components/ui/select";
import { StockCountDetailSkeleton, StockCountSkeleton } from "@/components/ui/workspace-skeletons";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { AccessDenied, EmptyState, Feedback } from "@/components/ui/feedback";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useIsMobile } from "@/hooks/use-mobile";
import { api, ClientError, getCachedApi, invalidateApiCache } from "@/lib/client-api";
import { cn } from "@/lib/utils";
import type { BaseUnit, Profile } from "@/features/inventory/domain";
import { validateCountLine } from "./stock-count-domain";

type User = Profile & { user_id: string; display_name: string };
type Item = {
  id: string;
  sku: string;
  name: string;
  category?: string;
  base_unit: BaseUnit;
  quantity: string | null;
  is_active: boolean;
};
type Line = {
  item_id: string;
  sku: string;
  name: string;
  base_unit: BaseUnit;
  system_qty_snapshot: string;
  stock_revision_snapshot: number;
  physical_qty: string | null;
  variance: string | null;
  positive_unit_cost: string | null;
  adjustment_movement_id: string | null;
};
type Count = {
  id: string;
  status: "draft" | "submitted" | "approved" | "posted";
  revision: number;
  created_at: string;
  created_by: string;
  approved_by: string | null;
  posted_at: string | null;
  lines: Line[];
};
type Audit = {
  id: string;
  actor: string;
  action: string;
  occurred_at: string;
  operation_id: string | null;
  item_id: string | null;
  quantity: string | null;
};

const steps: Array<{ key: Count["status"]; label: string }> = [
  { key: "draft", label: "Draft" },
  { key: "submitted", label: "Submitted" },
  { key: "approved", label: "Approved" },
  { key: "posted", label: "Posted" },
];

const labels: Record<Count["status"], string> = {
  draft: "Draft",
  submitted: "Submitted",
  approved: "Approved",
  posted: "Posted",
};

const time = (value: string) =>
  new Date(value).toLocaleString("id-ID", {
    timeZone: "Asia/Makassar",
    dateStyle: "medium",
    timeStyle: "short",
  }) + " WITA";

function toMicros(raw: string): bigint | null {
  const clean = raw.trim().replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(clean)) return null;
  const [whole, frac = ""] = clean.split(".");
  if (frac.length > 6) return null;
  return BigInt(whole + frac.padEnd(6, "0"));
}

function formatMicrosSigned(diff: bigint): string {
  const sign = diff > 0n ? "+" : diff < 0n ? "-" : "";
  const abs = diff < 0n ? -diff : diff;
  const whole = abs / 1_000_000n;
  const frac = (abs % 1_000_000n).toString().padStart(6, "0").replace(/0+$/, "");
  return `${sign}${whole}${frac ? "," + frac : ""}`;
}

export default function StockCountWorkspace() {
  const router = useRouter();
  const isMobile = useIsMobile();
  const initialUser = getCachedApi<User>("auth/me") ?? null;
  const initialBalances = getCachedApi<Item[]>("inventory/balances");
  const initialCounts = getCachedApi<Count[]>("stock-counts?offset=0&limit=25");
  const hasWarmCache = Boolean(
    initialUser &&
      (!["barista", "management"].includes(initialUser.role) ||
        (initialBalances !== undefined && initialCounts !== undefined)),
  );

  const [user, setUser] = useState<User | null>(initialUser);
  const [items, setItems] = useState<Item[]>(() =>
    initialBalances ? initialBalances.filter((item) => item.is_active && item.quantity !== null) : [],
  );
  const [counts, setCounts] = useState<Count[]>(() =>
    Array.isArray(initialCounts) ? initialCounts : [],
  );
  const [selected, setSelected] = useState<string[]>([]);
  const [current, setCurrent] = useState<Count | null>(null);
  const [loading, setLoading] = useState(!hasWarmCache);
  const [detailLoading, setDetailLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [syncBlocked, setSyncBlocked] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [areaFilter, setAreaFilter] = useState("Semua");
  const [statusFilter, setStatusFilter] = useState<"all" | "draft" | "submitted" | "completed">("all");
  const [lineSearch, setLineSearch] = useState("");
  const [lineCategory, setLineCategory] = useState("");
  const [newCountOpen, setNewCountOpen] = useState(false);
  const [submitConfirmOpen, setSubmitConfirmOpen] = useState(false);
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [costs, setCosts] = useState<Record<string, string>>({});
  const [audit, setAudit] = useState<Audit[]>([]);
  const pending = useRef<{ path: string; body: unknown; key: string } | null>(null);
  const activeSessionIdRef = useRef<string | null>(null);

  function applySessionDetail(detail: Count) {
    setCurrent(detail);
    setQuantities(
      Object.fromEntries(detail.lines.map((line) => [line.item_id, line.physical_qty ?? ""])),
    );
    setCosts(
      Object.fromEntries(
        detail.lines.map((line) => [line.item_id, line.positive_unit_cost ?? ""]),
      ),
    );
  }

  function prefetchSession(id: string) {
    if (!getCachedApi<Count>(`stock-counts/${id}`)) {
      void api<Count>(`stock-counts/${id}`).catch(() => undefined);
    }
    if (user?.role === "management" && !getCachedApi<Audit[]>(`stock-counts/${id}/audit`)) {
      void api<Audit[]>(`stock-counts/${id}/audit`).catch(() => undefined);
    }
  }

  async function selectSession(count: Count) {
    activeSessionIdRef.current = count.id;
    setError("");
    const cachedDetail = getCachedApi<Count>(`stock-counts/${count.id}`);
    if (cachedDetail) {
      applySessionDetail(cachedDetail);
      setDetailLoading(false);
    } else {
      setCurrent(count);
      setDetailLoading(true);
    }
    try {
      const detailPromise = api<Count>(`stock-counts/${count.id}`);
      const auditPromise =
        user?.role === "management"
          ? api<Audit[]>(`stock-counts/${count.id}/audit`)
          : Promise.resolve([] as Audit[]);
      const [detail, auditRows] = await Promise.all([detailPromise, auditPromise]);
      if (activeSessionIdRef.current !== count.id) return;
      applySessionDetail(detail);
      setAudit(auditRows);
      setSyncBlocked(false);
    } catch (e) {
      if (activeSessionIdRef.current !== count.id) return;
      setError(
        e instanceof Error
          ? e.message
          : user?.role === "barista"
            ? "Failed to load session."
            : "Gagal memuat sesi.",
      );
    } finally {
      if (activeSessionIdRef.current === count.id) setDetailLoading(false);
    }
  }

  async function load(id?: string) {
    const [balances, list] = await Promise.all([
      api<Item[]>("inventory/balances"),
      api<Count[]>("stock-counts?offset=0&limit=25"),
    ]);
    setItems(balances.filter((item) => item.is_active && item.quantity !== null));
    setCounts(Array.isArray(list) ? list : []);
    const target = id ?? current?.id;
    if (target) {
      activeSessionIdRef.current = target;
      const detail = await api<Count>(`stock-counts/${target}`);
      applySessionDetail(detail);
      setAudit(
        user?.role === "management" ? await api<Audit[]>(`stock-counts/${target}/audit`) : [],
      );
    }
    setSyncBlocked(false);
  }

  useEffect(() => {
    let active = true;
    void api<User>("auth/me")
      .then(async (me) => {
        if (!active) return;
        setUser(me);
        if (!["barista", "management"].includes(me.role)) return;
        const [balances, list] = await Promise.all([
          api<Item[]>("inventory/balances"),
          api<Count[]>("stock-counts?offset=0&limit=25"),
        ]);
        if (active) {
          setItems(balances.filter((item) => item.is_active && item.quantity !== null));
          setCounts(Array.isArray(list) ? list : []);
        }
      })
      .catch((e) => {
        if (active) setError(e instanceof Error ? e.message : "Data opname belum tersedia.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [router]);

  useEffect(() => {
    function handlePullRefresh(event: Event) {
      const register = (event as CustomEvent<{ register?: (p: Promise<unknown>) => void }>).detail
        ?.register;
      invalidateApiCache();
      const task = load().catch((e) => {
        setError(e instanceof Error ? e.message : "Data opname belum tersedia.");
      });
      register?.(task);
    }
    window.addEventListener("piko:refresh", handlePullRefresh);
    return () => window.removeEventListener("piko:refresh", handlePullRefresh);
  });

  useEffect(() => {
    if (loading || !user) return;
    const params = new URLSearchParams(window.location.search);
    const itemId = params.get("item");
    const countId = params.get("count");
    if (!itemId) return;
    if (countId) {
      void api<Count>(`stock-counts/${countId}`)
        .then((count) => {
          if (!count.lines.some((line) => line.item_id === itemId))
            throw new Error("Barang tidak ada dalam Draft ini. Pilih barang pada sesi baru.");
          setCurrent(count);
          setQuantities(
            Object.fromEntries(
              count.lines.map((line) => [line.item_id, line.physical_qty ?? ""]),
            ),
          );
          window.setTimeout(() => {
            document
              .querySelector<HTMLInputElement>(`input[data-count-item="${itemId}"]`)
              ?.focus();
          }, 60);
        })
        .catch((e) => setError(e instanceof Error ? e.message : "Sesi opname tidak tersedia."));
    } else {
      void Promise.resolve().then(() => {
        if (items.some((item) => item.id === itemId)) {
          setSelected((ids) => (ids.includes(itemId) ? ids : [...ids, itemId]));
          setNotice("Barang dikenali. Masukkan jumlah fisik setelah Draft dibuat.");
        } else {
          setError("Barang tidak tersedia untuk opname. Periksa saldo awal dan status barang.");
        }
      });
    }
  }, [loading, user, items]);

  async function send(path: string, body: unknown, success: string) {
    setBusy(true);
    setError("");
    setNotice("");
    const same =
      pending.current?.path === path &&
      JSON.stringify(pending.current.body) === JSON.stringify(body);
    const key = same ? pending.current!.key : operationKey();
    pending.current = { path, body, key };
    let committed = false;
    try {
      const result = await api<Count>(path, "POST", body, key);
      committed = true;
      setSyncBlocked(true);
      await load(result.id);
      pending.current = null;
      setNotice(success);
      if (path === "stock-counts") setSelected([]);
    } catch (e) {
      if (!committed && !(e instanceof ClientError && e.code === "STATUS_UNKNOWN"))
        pending.current = null;
      if (committed) {
        setNotice(
          user?.role === "barista"
            ? `${success} Sync failed; actions locked. Refresh before continuing.`
            : `${success} Sinkronisasi gagal; aksi dikunci. Muat ulang sebelum melanjutkan.`,
        );
        setSyncBlocked(true);
        setError("");
      } else {
        setError(
          e instanceof ClientError && ["STALE_COUNT", "COUNT_CHANGED"].includes(e.code)
            ? user?.role === "barista"
              ? "Stock or count data changed since snapshot. Refresh and start a new count session."
              : "Stok atau data hitung berubah sejak snapshot. Muat ulang dan buat sesi opname baru."
            : e instanceof Error
              ? e.message
              : user?.role === "barista"
                ? "Operation not confirmed."
                : "Operasi belum terkonfirmasi.",
        );
      }
    } finally {
      setBusy(false);
    }
  }

  function save(line: Line) {
    const value = quantities[line.item_id] ?? "";
    try {
      validateCountLine({
        system_qty: line.system_qty_snapshot,
        physical_qty: value,
        unit: line.base_unit,
      });
    } catch (e) {
      setNotice("");
      setError(e instanceof Error ? e.message : "Jumlah fisik tidak sah.");
      return;
    }
    void send(
      "stock-counts/lines",
      {
        count_id: current?.id,
        revision: current?.revision,
        item_id: line.item_id,
        physical_qty: value,
      },
      user?.role === "barista" ? "Count saved as Draft." : "Hitungan disimpan sebagai Draft.",
    );
  }

  function stepLineQty(line: Line, delta: number) {
    const raw = (quantities[line.item_id] ?? "").trim().replace(",", ".");
    const cur = raw ? Number.parseFloat(raw) : 0;
    const next = Math.max(0, (Number.isNaN(cur) ? 0 : cur) + delta);
    const formatted = line.base_unit === "pcs" ? String(Math.round(next)) : String(next);
    setQuantities((q) => ({ ...q, [line.item_id]: formatted }));
  }

  const management = user?.role === "management";
  const isBarista = user?.role === "barista";

  if (user && !isBarista && !management) {
    return <AccessDenied />;
  }

  const filteredCounts = counts.filter((c) => {
    if (statusFilter === "all") return true;
    if (statusFilter === "draft") return c.status === "draft";
    if (statusFilter === "submitted") return c.status === "submitted";
    return c.status === "approved" || c.status === "posted";
  });

  const lineCategories = Array.from(
    new Set(
      (current?.lines ?? [])
        .map((line) => items.find((i) => i.id === line.item_id)?.category)
        .filter((c): c is string => Boolean(c)),
    ),
  );

  const visibleLines = (current?.lines ?? []).filter((line) => {
    const cat = items.find((i) => i.id === line.item_id)?.category ?? "";
    if (lineCategory && cat !== lineCategory) return false;
    const q = lineSearch.trim().toLowerCase();
    if (q && !`${line.name} ${line.sku}`.toLowerCase().includes(q)) return false;
    return true;
  });

  const activeStepIndex = current ? steps.findIndex((s) => s.key === current.status) : 0;
  const isCreator = Boolean(current && user && current.created_by === user.user_id);
  const positiveVarianceLines =
    current?.lines.filter(
      (l) => l.variance !== null && !l.variance.startsWith("-") && l.variance !== "0",
    ) ?? [];
  const missingPositiveCost = positiveVarianceLines.some(
    (l) => !(costs[l.item_id] ?? "").trim(),
  );

  if (loading) {
    return (
      <div className="w-full max-w-full min-w-0 pb-28 md:pb-6">
        <h1 className="sr-only">{isBarista ? "Stock Count" : "Stock Opname"}</h1>
        <StockCountSkeleton
          label={isBarista ? "Loading stock counts…" : "Memuat stock opname…"}
        />
      </div>
    );
  }

  return (
    <>
      <div className="w-full max-w-full min-w-0 space-y-3 pb-28 md:pb-6">
        {/* Row 1: Full-Width 4-Column Status Filter; Row 2: + New Count (inline on desktop) */}
        <div className="space-y-2 md:flex md:items-center md:justify-between md:gap-3 md:space-y-0">
          <div
            className="grid w-full grid-cols-4 gap-1.5 md:flex md:w-auto md:items-center"
            role="group"
            aria-label={isBarista ? "Filter count status" : "Filter status opname"}
          >
            {(
              [
                { value: "all", label: isBarista ? "All" : "Semua" },
                { value: "draft", label: isBarista ? "Active Draft" : "Draft Aktif" },
                { value: "submitted", label: "Submitted" },
                { value: "completed", label: isBarista ? "Completed" : "Selesai" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                data-slot="status-filter"
                aria-pressed={statusFilter === opt.value}
                onClick={() => setStatusFilter(opt.value)}
                className={cn(
                  "flex h-8 min-h-8 min-w-0 items-center justify-center rounded-md border px-1.5 text-center text-[11px] font-medium whitespace-nowrap transition-colors sm:text-xs md:h-9 md:px-3",
                  statusFilter === opt.value
                    ? "border-[#263A34] bg-[#263A34] text-white"
                    : "border-border bg-card text-foreground hover:bg-muted",
                )}
              >
                <span className="truncate">{opt.label}</span>
              </button>
            ))}
          </div>

          <Button
            type="button"
            size="sm"
            className="h-9 w-full text-xs md:w-auto md:shrink-0"
            onClick={() => setNewCountOpen(true)}
            disabled={busy || syncBlocked}
          >
            <Plus aria-hidden="true" className="size-3.5" />
            {isBarista ? "New Count" : "Buat Opname"}
          </Button>
        </div>

        {/* Row 3: Passive 4-Stage Dot-Line Status Flow */}
        <div
          aria-label={isBarista ? "Stock Count Stages" : "Tahap Stock Opname"}
          className="w-full py-1"
        >
          <div className="flex items-center px-3">
            {steps.map((step, index) => {
              const reached = current ? index <= activeStepIndex : index === 0;
              const lineReached = current ? index < activeStepIndex : false;
              return (
                <div
                  key={step.key}
                  className={cn("flex items-center", index < steps.length - 1 ? "flex-1" : "shrink-0")}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "size-2.5 shrink-0 rounded-full transition-colors duration-300",
                      reached ? "bg-[#263A34]" : "bg-slate-200",
                    )}
                  />
                  {index < steps.length - 1 && (
                    <span
                      aria-hidden="true"
                      className={cn(
                        "h-[2px] flex-1 transition-colors duration-300",
                        lineReached ? "bg-[#263A34]" : "bg-slate-200",
                      )}
                    />
                  )}
                </div>
              );
            })}
          </div>
          <div className="mt-1.5 grid grid-cols-4 text-center">
            {steps.map((step, index) => {
              const reached = current ? index <= activeStepIndex : index === 0;
              return (
                <span
                  key={step.key}
                  className={cn(
                    "truncate text-[11px] font-medium",
                    reached ? "text-[#263A34]" : "text-slate-400",
                  )}
                >
                  {step.label}
                </span>
              );
            })}
          </div>
        </div>

        {error && <Feedback tone="danger">{error}</Feedback>}
        {!error && notice && <Feedback tone="success">{notice}</Feedback>}

        <div className="grid w-full max-w-full min-w-0 items-start gap-4 lg:grid-cols-[minmax(250px,300px)_minmax(0,1fr)]">
            <div className="w-full max-w-full min-w-0 space-y-2">
              {filteredCounts.length ? (
                <div className="grid gap-2">
                  {filteredCounts.map((count, idx) => (
                    <button
                      key={count.id}
                      type="button"
                      onPointerEnter={() => prefetchSession(count.id)}
                      onTouchStart={() => prefetchSession(count.id)}
                      onClick={() => void selectSession(count)}
                      style={{ "--stagger-index": idx } as CSSProperties}
                      className={cn(
                        "flex w-full max-w-full min-w-0 items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left animate-piko-fade-up piko-stagger transition-[transform,background-color,border-color] duration-150 ease-out active:scale-[0.985] motion-reduce:animate-none",
                        current?.id === count.id
                          ? "border-primary bg-primary-soft/60"
                          : "border-border bg-card hover:bg-muted/40",
                      )}
                    >
                      <span className="min-w-0 flex-1 truncate text-xs font-semibold text-foreground">
                        {time(count.created_at)}
                      </span>
                      <Badge
                        tone={
                          count.status === "posted"
                            ? "success"
                            : count.status === "approved"
                              ? "warning"
                              : "neutral"
                        }
                        className="shrink-0"
                      >
                        {labels[count.status]}
                      </Badge>
                    </button>
                  ))}
                </div>
              ) : (
                <EmptyState title={isBarista ? "No sessions yet" : "Belum ada sesi"}>
                  {isBarista ? "Tap + New Count to start counting." : "Klik + Sesi Baru untuk mulai menghitung."}
                </EmptyState>
              )}
            </div>

            {!current ? (
              <div className="w-full max-w-full min-w-0">
                <EmptyState title={isBarista ? "Select a count session" : "Pilih sesi opname"}>
                  {isBarista
                    ? "Create a new Draft or open an existing session."
                    : "Buat Draft baru atau buka sesi dari daftar."}
                </EmptyState>
              </div>
            ) : (
              <div className="w-full max-w-full min-w-0 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Badge tone={current.status === "posted" ? "success" : "neutral"}>
                      {labels[current.status]}
                    </Badge>
                    <span className="text-xs font-semibold text-muted-foreground tabular-nums">
                      {current.lines.filter((l) => l.physical_qty !== null).length} /{" "}
                      {current.lines.length} {isBarista ? "counted" : "terisi"}
                    </span>
                  </div>
                  {current.status === "draft" && (
                    <Button asChild variant="outline" size="sm" className="h-8 text-xs">
                      <a href={`/labels?stock_count=${encodeURIComponent(current.id)}`}>
                        <ScanLine aria-hidden="true" className="size-3.5" />
                        Scan
                      </a>
                    </Button>
                  )}
                </div>

                <Progress
                  aria-label={isBarista ? "Count progress" : "Progres hitungan opname"}
                  value={
                    current.lines.length > 0
                      ? Math.round(
                          (current.lines.filter((l) => l.physical_qty !== null).length /
                            current.lines.length) *
                            100,
                        )
                      : 0
                  }
                />

                {/* Search + Horizontal Category Chips */}
                <div className="space-y-2">
                  <div className="relative">
                    <Search
                      aria-hidden="true"
                      className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                    />
                    <Input
                      type="search"
                      aria-label={isBarista ? "Search count items" : "Cari item opname"}
                      value={lineSearch}
                      onChange={(e) => setLineSearch(e.target.value)}
                      placeholder={isBarista ? "Search item..." : "Cari barang..."}
                      className="h-9 min-h-9 max-md:min-h-9 py-0 pr-9 pl-8 text-xs max-md:text-xs font-medium"
                    />
                    {lineSearch && (
                      <button
                        type="button"
                        aria-label={isBarista ? "Clear search" : "Hapus pencarian"}
                        onClick={() => setLineSearch("")}
                        className="absolute top-1/2 right-1 inline-flex size-7 min-h-7 min-w-7 -translate-y-1/2 items-center justify-center rounded-md border-0 bg-transparent p-0 text-muted-foreground hover:bg-muted hover:text-foreground"
                      >
                        <X aria-hidden="true" className="size-3.5" />
                      </button>
                    )}
                  </div>

                  {lineCategories.length > 0 && (
                    <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                      <button
                        type="button"
                        onClick={() => setLineCategory("")}
                        className={cn(
                          "inline-flex h-8 min-h-8 shrink-0 items-center justify-center rounded-full border px-3 text-xs font-semibold whitespace-nowrap transition-colors",
                          lineCategory === ""
                            ? "border-primary bg-primary text-white"
                            : "border-border bg-card text-foreground hover:bg-muted",
                        )}
                      >
                        {isBarista ? "All" : "Semua"}
                      </button>
                      {lineCategories.map((cat) => (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setLineCategory(cat)}
                          className={cn(
                            "inline-flex h-8 min-h-8 shrink-0 items-center justify-center rounded-full border px-3 text-xs font-semibold whitespace-nowrap transition-colors",
                            lineCategory === cat
                              ? "border-primary bg-primary text-white"
                              : "border-border bg-card text-foreground hover:bg-muted",
                          )}
                        >
                          {cat}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {detailLoading ? (
                  <StockCountDetailSkeleton
                    label={isBarista ? "Loading session items…" : "Memuat baris opname…"}
                  />
                ) : isMobile ? (
                <div className="grid gap-2.5">
                  {visibleLines.map((line, idx) => {
                    const blindCount = !management && current.status === "draft";
                    const sysMicros = toMicros(line.system_qty_snapshot);
                    const rawInput = quantities[line.item_id] ?? "";
                    const physMicros = rawInput.trim() ? toMicros(rawInput) : null;
                    const liveDiff =
                      sysMicros !== null && physMicros !== null
                        ? physMicros - sysMicros
                        : null;
                    const isPositiveVariance =
                      line.variance !== null &&
                      !line.variance.startsWith("-") &&
                      line.variance !== "0";

                    return (
                      <section
                        key={line.item_id}
                        style={{ "--stagger-index": idx } as CSSProperties}
                        className="w-full max-w-full min-w-0 overflow-hidden box-border space-y-2 rounded-xl border border-border bg-card p-3 animate-piko-fade-up piko-stagger motion-reduce:animate-none"
                      >
                        <div className="flex min-w-0 items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <h2 title={line.name} className="m-0 truncate text-xs font-semibold text-foreground">
                              {line.name}
                            </h2>
                            <p className="m-0 text-[11px] text-muted-foreground tabular-nums">
                              {blindCount
                                ? `${line.sku} · ${line.base_unit}`
                                : `${line.sku} · ${isBarista ? "System" : "Sistem"}: ${line.system_qty_snapshot} ${line.base_unit}`}
                            </p>
                          </div>
                          {!blindCount && (
                            <span className="shrink-0 text-xs tabular-nums">
                              {isBarista ? "Var: " : "Selisih: "}
                              <strong
                                className={cn(
                                  liveDiff !== null && liveDiff > 0n && "text-success",
                                  liveDiff !== null && liveDiff < 0n && "text-danger",
                                )}
                              >
                                {liveDiff !== null
                                  ? `${formatMicrosSigned(liveDiff)} ${line.base_unit}`
                                  : line.variance === null
                                    ? "—"
                                    : `${line.variance} ${line.base_unit}`}
                              </strong>
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5">
                          {current.status === "draft" && (
                            <Button
                              type="button"
                              variant="outline"
                              size="icon"
                              className="size-9 shrink-0"
                              aria-label={isBarista ? `Decrease ${line.name}` : `Kurangi ${line.name}`}
                              disabled={busy || syncBlocked}
                              onClick={() => stepLineQty(line, -1)}
                            >
                              <Minus aria-hidden="true" className="size-3.5" />
                            </Button>
                          )}
                          <InputGroup className="h-9 min-w-0 flex-1">
                            <InputGroupInput
                              id={`count-qty-${line.item_id}`}
                              data-count-item={line.item_id}
                              inputMode="decimal"
                              value={quantities[line.item_id] ?? ""}
                              onChange={(e) =>
                                setQuantities((q) => ({
                                  ...q,
                                  [line.item_id]: e.target.value,
                                }))
                              }
                              disabled={busy || syncBlocked || current.status !== "draft"}
                              aria-label={
                                isBarista
                                  ? `Physical qty ${line.name}`
                                  : `Hasil hitung fisik ${line.name}`
                              }
                              className="h-9 min-h-9 py-0 text-center text-xs font-bold tabular-nums"
                            />
                            <InputGroupAddon align="inline-end" className="text-[11px]">
                              {line.base_unit}
                            </InputGroupAddon>
                          </InputGroup>
                          {current.status === "draft" && (
                            <>
                              <Button
                                type="button"
                                variant="outline"
                                size="icon"
                                className="size-9 shrink-0"
                                aria-label={isBarista ? `Increase ${line.name}` : `Tambah ${line.name}`}
                                disabled={busy || syncBlocked}
                                onClick={() => stepLineQty(line, 1)}
                              >
                                <Plus aria-hidden="true" className="size-3.5" />
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-9 shrink-0 px-2.5 text-xs"
                                disabled={busy || syncBlocked}
                                onClick={() => save(line)}
                              >
                                {isBarista ? "Save" : "Simpan Hitungan"}
                              </Button>
                            </>
                          )}
                        </div>

                        {management &&
                          current.status === "submitted" &&
                          isPositiveVariance && (
                            <label className="grid gap-1 text-xs font-semibold">
                              Harga Satuan Positif (IDR)
                              <Input
                                inputMode="decimal"
                                value={costs[line.item_id] ?? ""}
                                onChange={(e) =>
                                  setCosts((c) => ({
                                    ...c,
                                    [line.item_id]: e.target.value,
                                  }))
                                }
                                disabled={busy || syncBlocked}
                                aria-label={`Unit cost disetujui ${line.name}`}
                                placeholder="> 0"
                                className="h-9 min-h-9 max-md:min-h-9 py-0 text-xs max-md:text-xs tabular-nums"
                              />
                            </label>
                          )}

                        {management &&
                          current.status === "approved" &&
                          line.positive_unit_cost != null && (
                            <p className="m-0 text-xs text-muted-foreground tabular-nums">
                              Biaya disetujui: Rp {line.positive_unit_cost}/{line.base_unit}
                            </p>
                          )}
                      </section>
                    );
                  })}
                </div>
                ) : (
                  <div className="overflow-hidden rounded-xl border border-border bg-card">
                    <Table>
                      <TableHeader className="sticky top-0 z-10 bg-card shadow-[0_1px_0_0_var(--color-border)]">
                        <TableRow>
                          <TableHead>{isBarista ? "Item" : "Barang"}</TableHead>
                          {(management || current.status !== "draft") && (
                            <TableHead className="text-right">
                              {isBarista ? "System" : "Sistem"}
                            </TableHead>
                          )}
                          <TableHead>{isBarista ? "Physical Count" : "Hasil Hitung Fisik"}</TableHead>
                          {(management || current.status !== "draft") && (
                            <TableHead className="text-right">
                              {isBarista ? "Variance" : "Selisih"}
                            </TableHead>
                          )}
                          {management && current.status === "submitted" && (
                            <TableHead>Harga Satuan Positif (IDR)</TableHead>
                          )}
                          {management && current.status === "approved" && (
                            <TableHead className="text-right">Biaya Disetujui</TableHead>
                          )}
                          {current.status === "draft" && (
                            <TableHead className="text-right">{isBarista ? "Action" : "Aksi"}</TableHead>
                          )}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {visibleLines.map((line) => {
                          const blindCount = !management && current.status === "draft";
                          const sysMicros = toMicros(line.system_qty_snapshot);
                          const rawInput = quantities[line.item_id] ?? "";
                          const physMicros = rawInput.trim() ? toMicros(rawInput) : null;
                          const liveDiff =
                            sysMicros !== null && physMicros !== null
                              ? physMicros - sysMicros
                              : null;
                          const isPositiveVariance =
                            line.variance !== null &&
                            !line.variance.startsWith("-") &&
                            line.variance !== "0";

                          return (
                            <TableRow key={line.item_id}>
                              <TableCell className="max-w-[200px]">
                                <div title={line.name} className="truncate text-xs font-semibold text-foreground">
                                  {line.name}
                                </div>
                                <div className="truncate text-[11px] text-muted-foreground">
                                  {line.sku} · {line.base_unit}
                                </div>
                              </TableCell>
                              {!blindCount && (
                                <TableCell className="text-right text-xs text-muted-foreground tabular-nums">
                                  {line.system_qty_snapshot} {line.base_unit}
                                </TableCell>
                              )}
                              <TableCell className="min-w-[180px]">
                                <div className="flex items-center gap-1.5">
                                  {current.status === "draft" && (
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="icon"
                                      className="size-8 shrink-0"
                                      aria-label={isBarista ? `Decrease ${line.name}` : `Kurangi ${line.name}`}
                                      disabled={busy || syncBlocked}
                                      onClick={() => stepLineQty(line, -1)}
                                    >
                                      <Minus aria-hidden="true" className="size-3.5" />
                                    </Button>
                                  )}
                                  <InputGroup className="h-8 min-w-0 flex-1">
                                    <InputGroupInput
                                      id={`count-qty-${line.item_id}`}
                                      data-count-item={line.item_id}
                                      inputMode="decimal"
                                      value={quantities[line.item_id] ?? ""}
                                      onChange={(e) =>
                                        setQuantities((q) => ({
                                          ...q,
                                          [line.item_id]: e.target.value,
                                        }))
                                      }
                                      disabled={busy || syncBlocked || current.status !== "draft"}
                                      aria-label={
                                        isBarista
                                          ? `Physical qty ${line.name}`
                                          : `Hasil hitung fisik ${line.name}`
                                      }
                                      className="h-8 min-h-8 py-0 text-center text-xs font-bold tabular-nums"
                                    />
                                    <InputGroupAddon align="inline-end" className="text-[11px]">
                                      {line.base_unit}
                                    </InputGroupAddon>
                                  </InputGroup>
                                  {current.status === "draft" && (
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="icon"
                                      className="size-8 shrink-0"
                                      aria-label={isBarista ? `Increase ${line.name}` : `Tambah ${line.name}`}
                                      disabled={busy || syncBlocked}
                                      onClick={() => stepLineQty(line, 1)}
                                    >
                                      <Plus aria-hidden="true" className="size-3.5" />
                                    </Button>
                                  )}
                                </div>
                              </TableCell>
                              {!blindCount && (
                                <TableCell className="text-right text-xs font-bold tabular-nums">
                                  <span
                                    className={cn(
                                      liveDiff !== null && liveDiff > 0n && "text-success",
                                      liveDiff !== null && liveDiff < 0n && "text-danger",
                                    )}
                                  >
                                    {liveDiff !== null
                                      ? `${formatMicrosSigned(liveDiff)} ${line.base_unit}`
                                      : line.variance === null
                                        ? "—"
                                        : `${line.variance} ${line.base_unit}`}
                                  </span>
                                </TableCell>
                              )}
                              {management && current.status === "submitted" && (
                                <TableCell>
                                  {isPositiveVariance ? (
                                    <Input
                                      inputMode="decimal"
                                      value={costs[line.item_id] ?? ""}
                                      onChange={(e) =>
                                        setCosts((c) => ({
                                          ...c,
                                          [line.item_id]: e.target.value,
                                        }))
                                      }
                                      disabled={busy || syncBlocked}
                                      aria-label={`Unit cost disetujui ${line.name}`}
                                      placeholder="> 0"
                                      className="h-8 min-h-8 py-0 text-xs tabular-nums"
                                    />
                                  ) : (
                                    <span className="text-xs text-muted-foreground">—</span>
                                  )}
                                </TableCell>
                              )}
                              {management && current.status === "approved" && (
                                <TableCell className="text-right text-xs text-muted-foreground tabular-nums">
                                  {line.positive_unit_cost != null
                                    ? `Rp ${line.positive_unit_cost}/${line.base_unit}`
                                    : "—"}
                                </TableCell>
                              )}
                              {current.status === "draft" && (
                                <TableCell className="text-right">
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    className="h-8 text-xs"
                                    disabled={busy || syncBlocked}
                                    onClick={() => save(line)}
                                  >
                                    {isBarista ? "Save" : "Simpan Hitungan"}
                                  </Button>
                                </TableCell>
                              )}
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>
                )}

                {current.status === "draft" && (
                  <div className="pt-1">
                    <Button
                      type="button"
                      size="lg"
                      className="h-10 w-full md:w-auto"
                      disabled={
                        busy ||
                        syncBlocked ||
                        current.lines.some((l) => l.physical_qty === null)
                      }
                      onClick={() => setSubmitConfirmOpen(true)}
                    >
                      <Send aria-hidden="true" className="size-4" />
                      {isBarista ? "Submit Count" : "Kirim untuk Review"}
                    </Button>

                    <AlertDialog open={submitConfirmOpen} onOpenChange={setSubmitConfirmOpen}>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>
                            {isBarista ? "Lock & submit count session?" : "Kunci & kirim sesi opname?"}
                          </AlertDialogTitle>
                          <AlertDialogDescription>
                            {isBarista
                              ? "Once submitted, this count session will be locked for Management review and cannot be edited."
                              : "Setelah dikirim, sesi opname akan dikunci untuk peninjauan Management dan tidak dapat diubah lagi."}
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel disabled={busy}>
                            {isBarista ? "Cancel" : "Batal"}
                          </AlertDialogCancel>
                          <AlertDialogAction
                            variant="default"
                            disabled={busy}
                            onClick={() => {
                              setSubmitConfirmOpen(false);
                              void send(
                                "stock-counts/submit",
                                { count_id: current.id, revision: current.revision },
                                isBarista
                                  ? "Count submitted for approval."
                                  : "Opname dikirim untuk persetujuan.",
                              );
                            }}
                          >
                            {isBarista ? "Lock & Submit" : "Ya, Kunci & Kirim"}
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </div>
                )}

                {management && current.status === "submitted" && (
                  <div className="space-y-3">
                    {isCreator && (
                      <Alert variant="warning" className="flex items-center justify-center text-center">
                        <AlertDescription className="text-center">
                          Pembuat opname tidak dapat menyetujui dokumennya sendiri.
                        </AlertDescription>
                      </Alert>
                    )}
                    <Button
                      type="button"
                      size="lg"
                      disabled={busy || syncBlocked || isCreator || missingPositiveCost}
                      onClick={() =>
                        void send(
                          "stock-counts/approve",
                          {
                            count_id: current.id,
                            revision: current.revision,
                            costs: positiveVarianceLines.map((l) => ({
                              item_id: l.item_id,
                              unit_cost: costs[l.item_id] ?? "",
                            })),
                          },
                          "Selisih dan biaya disetujui.",
                        )
                      }
                    >
                      <ShieldCheck aria-hidden="true" className="size-4" />
                      Setujui Adjustment
                    </Button>
                  </div>
                )}

                {management && current.status === "approved" && (
                  <Button
                    type="button"
                    size="lg"
                    disabled={busy || syncBlocked}
                    onClick={() =>
                      void send(
                        "stock-counts/post",
                        { count_id: current.id, revision: current.revision },
                        "Adjustment terposting ke ledger.",
                      )
                    }
                  >
                    <CheckCheck aria-hidden="true" className="size-4" />
                    Posting Adjustment
                  </Button>
                )}

                {current.status === "posted" && (
                  <Feedback tone="success">
                    {isBarista
                      ? "Stock count posted. Transaction history is locked."
                      : "Stok dan valuasi telah diposting. Riwayat transaksi tidak dapat diubah."}
                  </Feedback>
                )}

                {management && (
                  <section className="border-t border-border pt-4">
                    <h2 className="mt-0 mb-2 text-sm font-bold">Jejak Aktivitas</h2>
                    {audit.length ? (
                      <ol className="m-0 grid gap-1.5 pl-5 text-xs text-muted-foreground">
                        {audit.map((event) => (
                          <li key={event.id}>
                            <strong className="text-foreground">
                              {event.action.replaceAll("_", " ")}
                            </strong>{" "}
                            · {event.actor} · {time(event.occurred_at)}
                            {event.quantity && ` · ${event.quantity}`}
                          </li>
                        ))}
                      </ol>
                    ) : (
                      <p className="m-0 text-xs text-muted-foreground">
                        Belum ada aktivitas tersimpan.
                      </p>
                    )}
                  </section>
                )}
              </div>
            )}
          </div>
      </div>

      <Drawer open={newCountOpen} onOpenChange={setNewCountOpen}>
        <DrawerContent closeLabel={isBarista ? "Close new count" : "Tutup sesi baru"}>
          <DrawerHeader>
            <DrawerTitle>{isBarista ? "New Count Session" : "Sesi Opname Baru"}</DrawerTitle>
            <DrawerDescription>
              {isBarista
                ? "Select items to include in this count draft."
                : "Pilih barang yang akan dihitung pada sesi opname ini."}
            </DrawerDescription>
          </DrawerHeader>
          <div className="space-y-3 py-2">
            <Select
              aria-label={isBarista ? "Filter storage area" : "Filter area penyimpanan"}
              value={areaFilter}
              onChange={(e) => setAreaFilter(e.target.value)}
            >
              <option value="Semua">{isBarista ? "All Areas" : "Semua Area"}</option>
              <option value="Bar">Bar</option>
              <option value="Chiller">Chiller</option>
              <option value="Gudang">{isBarista ? "Storage" : "Gudang"}</option>
            </Select>
            <div
              tabIndex={0}
              aria-label={isBarista ? "Countable items list" : "Daftar item hitung stok"}
              className="max-h-[45dvh] space-y-2 overflow-y-auto no-scrollbar focus:outline-none"
            >
              {items.length ? (
                items
                  .filter(
                    (item) =>
                      areaFilter === "Semua" ||
                      `${item.name} ${item.category ?? ""} ${item.sku}`
                        .toLowerCase()
                        .includes(areaFilter.toLowerCase()),
                  )
                  .map((item) => (
                    <label
                      key={item.id}
                      className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-border bg-card p-2.5 hover:bg-muted/40"
                    >
                      <input
                        type="checkbox"
                        checked={selected.includes(item.id)}
                        onChange={(e) =>
                          setSelected((ids) =>
                            e.target.checked
                              ? [...ids, item.id]
                              : ids.filter((id) => id !== item.id),
                          )
                        }
                        disabled={busy}
                      />
                      <span className="min-w-0 flex-1">
                        <strong className="block truncate text-xs font-semibold">{item.name}</strong>
                        <small className="text-[11px] text-muted-foreground tabular-nums">
                          {management
                            ? `${item.sku} · ${item.quantity} ${item.base_unit}`
                            : `${item.sku} · ${item.base_unit}`}
                        </small>
                      </span>
                    </label>
                  ))
              ) : (
                <EmptyState title={isBarista ? "No items ready to count" : "Belum ada barang siap hitung"}>
                  {isBarista
                    ? "Record opening balances for active items first."
                    : "Catat saldo awal barang aktif dahulu."}
                </EmptyState>
              )}
            </div>
            <Button
              type="button"
              disabled={busy || syncBlocked || selected.length === 0}
              onClick={() => {
                setNewCountOpen(false);
                void send(
                  "stock-counts",
                  { item_ids: selected },
                  isBarista ? "Count draft created." : "Draft opname dibuat.",
                );
              }}
              className="h-10 w-full"
            >
              <Plus aria-hidden="true" className="size-4" />
              {isBarista ? `Create Draft (${selected.length})` : `Buat Draft (${selected.length})`}
            </Button>
          </div>
        </DrawerContent>
      </Drawer>
    </>
  );
}
