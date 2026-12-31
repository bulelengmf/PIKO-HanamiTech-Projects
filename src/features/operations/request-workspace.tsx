"use client";
import { operationKey } from "@/lib/operation-key";
import { useCallback, useEffect, useMemo, useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  AlertTriangle,
  ChevronDown,
  ClipboardList,
  Minus,
  Pencil,
  Plus,
  Search,
  Send,
  ShoppingBasket,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { RequestSkeleton } from "@/components/ui/workspace-skeletons";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import {
  Item as UiItem,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from "@/components/ui/item";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import { EmptyState, Feedback } from "@/components/ui/feedback";
import { api, ClientError, getCachedApi, invalidateApiCache } from "@/lib/client-api";
import type { BaseUnit, Profile } from "@/features/inventory/domain";
import { quantity } from "@/features/inventory/domain";
import { formatDecimal } from "@/lib/format-amount";
import {
  validateDecision,
  validateRequest,
  validateRequestLineEdit,
  validateRequestLineCancel,
  validateRequestCancel,
  type DecisionPayload,
  type RequestLine,
  type RequestLineEditPayload,
  type RequestLineCancelPayload,
  type RequestCancelPayload,
} from "./request-domain";
import { readRequestResult } from "./request-result";

type User = Profile & { user_id: string; display_name: string };
type Item = {
  id: string;
  name: string;
  sku: string;
  base_unit: BaseUnit;
  quantity: string | null;
  minimum_qty?: string | null;
  is_active: boolean;
};
type Line = {
  id: string;
  item_id: string;
  sku: string;
  name: string;
  base_unit: BaseUnit;
  quantity: string;
  decision: "pending" | "buy" | "not_bought" | "cancelled";
  reason: string | null;
  revision: number;
  decided_by: string | null;
  decided_at: string | null;
};
type Request = {
  id: string;
  notes: string | null;
  requested_by: string;
  requested_at: string;
  revision: number;
  status: "pending" | "processing" | "not_bought" | "completed" | "cancelled";
  can_modify?: boolean;
  lines: Line[];
};
type Page<T> = { rows: T[]; total: number };
type Recovery = {
  key: string;
  payload: { lines: RequestLine[]; notes: string | null };
  items: Array<{ id: string; name: string; sku: string }>;
};
type PendingChange = {
  path: "purchase-requests/lines/edit" | "purchase-requests/lines/cancel" | "purchase-requests/cancel";
  method: "PATCH" | "POST";
  payload: RequestLineEditPayload | RequestLineCancelPayload | RequestCancelPayload;
  title: string;
  summary: string;
  success: string;
  requestId: string;
  lineId?: string;
};

const keyFor = (id: string) => `piko:request:${id}`;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const statusLabelsId: Record<Request["status"], string> = {
  pending: "Menunggu",
  processing: "Sebagian",
  not_bought: "Tidak Dibeli",
  completed: "Selesai",
  cancelled: "Dibatalkan",
};

const statusLabelsEn: Record<Request["status"], string> = {
  pending: "Pending",
  processing: "Partial",
  not_bought: "Not Bought",
  completed: "Completed",
  cancelled: "Cancelled",
};

const statusTones: Record<Request["status"], "warning" | "info" | "neutral" | "success" | "danger"> = {
  pending: "warning",
  processing: "info",
  not_bought: "danger",
  completed: "success",
  cancelled: "neutral",
};

function showQty(value: string, unit: string) {
  try {
    return `${formatDecimal(quantity(value, unit as BaseUnit))} ${unit}`;
  } catch {
    return `${value} ${unit}`;
  }
}

function safeRecovery(userId: string): Recovery | null {
  const raw = localStorage.getItem(keyFor(userId));
  if (!raw) return null;
  const v = JSON.parse(raw);
  if (!v || !uuid.test(v.key) || !Array.isArray(v.items))
    throw new Error("Catatan pemulihan permintaan tidak sah. Periksa status sebelum mengirim ulang.");
  const payload = validateRequest(v.payload);
  const ids = new Set(payload.lines.map((line) => line.item_id));
  if (
    v.items.length !== ids.size ||
    v.items.some(
      (item: { id?: string; name?: string; sku?: string }) =>
        !item ||
        !uuid.test(item.id ?? "") ||
        !ids.has(item.id!.toLowerCase()) ||
        typeof item.name !== "string" ||
        !item.name ||
        typeof item.sku !== "string" ||
        !item.sku,
    )
  )
    throw new Error("Detail jurnal permintaan berubah. Jangan membuat permintaan pengganti.");
  return { key: v.key, payload, items: v.items };
}

export default function RequestWorkspace() {
  const router = useRouter();
  const initialUser = getCachedApi<User>("auth/me") ?? null;
  const initialItems = getCachedApi<Item[]>("inventory/balances");
  const initialRequestsPage = getCachedApi<Page<Request>>("purchase-requests?offset=0&limit=50");
  const hasWarmCache = Boolean(
    initialUser && initialItems !== undefined && initialRequestsPage !== undefined,
  );

  const [user, setUser] = useState<User | null>(initialUser);
  const [items, setItems] = useState<Item[]>(() => initialItems ?? []);
  const [requests, setRequests] = useState<Request[]>(() => initialRequestsPage?.rows ?? []);
  const [loading, setLoading] = useState(!hasWarmCache);
  const [busy, setBusy] = useState(false);
  const [syncBlocked, setSyncBlocked] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // Cart / Daftar Belanja state
  const [draft, setDraft] = useState<RequestLine[]>([]);
  const [notes, setNotes] = useState("");
  const [pickerSearch, setPickerSearch] = useState("");
  const [onlyLowStock, setOnlyLowStock] = useState(false);

  // Review & Recovery
  const [review, setReview] = useState(false);
  const [recovery, setRecovery] = useState<Recovery | null>(null);
  const [canRetry, setCanRetry] = useState(false);
  const [total, setTotal] = useState(() => initialRequestsPage?.total ?? 0);
  const [journalBlocked, setJournalBlocked] = useState(false);

  // Purchaser Decision state
  const [purchaserSearch, setPurchaserSearch] = useState("");
  const [purchaserFilter, setPurchaserFilter] = useState<"all" | "pending" | "buy" | "not_bought">("all");
  const [decision, setDecision] = useState<{ line: Line; value: DecisionPayload } | null>(null);
  const [decisionReason, setDecisionReason] = useState("");
  const [notBoughtOpenId, setNotBoughtOpenId] = useState<string | null>(null);
  const [lineReasons, setLineReasons] = useState<Record<string, string>>({});

  // Barista Edit / Cancel Dialogs
  const [editModal, setEditModal] = useState<{ request: Request; line: Line; qty: string } | null>(null);
  const [cancelLineModal, setCancelLineModal] = useState<{
    request: Request;
    line: Line;
    reason: string;
  } | null>(null);
  const [cancelReqModal, setCancelReqModal] = useState<{
    request: Request;
    reason: string;
  } | null>(null);

  const role = user?.role;
  const isBarista = role === "barista";
  const isPurchaser = role === "purchaser";
  const statusLabels = isBarista ? statusLabelsEn : statusLabelsId;

  const visibleRequests = useMemo(() => {
    if (!isPurchaser) return requests;
    const q = purchaserSearch.trim().toLowerCase();
    return requests.filter((req) => {
      if (purchaserFilter === "pending" && !req.lines.some((l) => l.decision === "pending")) {
        return false;
      }
      if (purchaserFilter === "buy" && !req.lines.some((l) => l.decision === "buy")) {
        return false;
      }
      if (purchaserFilter === "not_bought" && !req.lines.some((l) => l.decision === "not_bought")) {
        return false;
      }
      if (!q) return true;
      return (
        req.id.toLowerCase().includes(q) ||
        req.requested_by.toLowerCase().includes(q) ||
        req.lines.some(
          (l) => l.name.toLowerCase().includes(q) || l.sku.toLowerCase().includes(q),
        )
      );
    });
  }, [isPurchaser, purchaserFilter, purchaserSearch, requests]);

  const refresh = useCallback(async () => {
    const me = await api<User>("auth/me");
    setUser(me);
    if (typeof window !== "undefined") {
      try {
        setRecovery(safeRecovery(me.user_id));
        setJournalBlocked(false);
      } catch (e) {
        setJournalBlocked(true);
        setError(e instanceof Error ? e.message : "Jurnal permintaan lokal tidak dapat dibaca.");
      }
    }
    const results = await Promise.allSettled([
      api<Item[]>("inventory/balances"),
      api<Page<Request>>("purchase-requests?offset=0&limit=50"),
    ]);
    if (results[0].status === "fulfilled") setItems(results[0].value);
    else setError("Daftar barang belum tersedia. Coba muat ulang.");
    if (results[1].status === "fulfilled") {
      setRequests(results[1].value.rows);
      setTotal(results[1].value.total);
      setSyncBlocked(false);
    } else {
      setSyncBlocked(true);
      setError("Riwayat permintaan belum tersedia. Coba muat ulang.");
    }
    setLoading(false);
    return results[1].status === "fulfilled";
  }, []);

  async function loadMore() {
    setBusy(true);
    setError("");
    try {
      const next = await api<Page<Request>>(
        `purchase-requests?offset=${requests.length}&limit=50`,
      );
      setRequests((current) => [...current, ...next.rows]);
      setTotal(next.total);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Riwayat permintaan belum tersedia.");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void refresh().catch((e) => {
        if (e instanceof ClientError && e.status === 401) router.replace("/login");
        setError("Sesi belum tersedia. Silakan masuk kembali.");
        setLoading(false);
      });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [refresh, router]);

  useEffect(() => {
    function handlePullRefresh(event: Event) {
      const register = (event as CustomEvent<{ register?: (p: Promise<unknown>) => void }>).detail
        ?.register;
      invalidateApiCache();
      const task = refresh().catch(() => {
        setError(
          isBarista
            ? "Failed to refresh requests."
            : "Riwayat permintaan belum tersedia. Coba muat ulang.",
        );
      });
      register?.(task);
    }
    window.addEventListener("piko:refresh", handlePullRefresh);
    return () => window.removeEventListener("piko:refresh", handlePullRefresh);
  }, [refresh, isBarista]);

  function stepItemDraft(item: Item, delta: number) {
    setError("");
    setDraft((prev) => {
      const existing = prev.find((row) => row.item_id === item.id);
      const currentNum = Number.parseFloat((existing?.quantity || "0").replace(",", "."));
      const nextNum = Math.max(0, (Number.isNaN(currentNum) ? 0 : currentNum) + delta);
      if (nextNum <= 0) return prev.filter((row) => row.item_id !== item.id);
      const nextQty = item.base_unit === "pcs" ? String(Math.round(nextNum)) : String(nextNum);
      if (existing) {
        return prev.map((row) =>
          row.item_id === item.id ? { ...row, quantity: nextQty } : row,
        );
      }
      return [...prev, { item_id: item.id, quantity: nextQty, expected_unit: item.base_unit }];
    });
  }

  const catalogItems = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    return items.filter((item) => {
      if (!item.is_active) return false;
      if (q && !`${item.name} ${item.sku}`.toLowerCase().includes(q)) return false;
      if (!onlyLowStock) return true;
      const qty = Number(item.quantity ?? 0);
      const min =
        item.minimum_qty !== null && item.minimum_qty !== undefined
          ? Number(item.minimum_qty)
          : null;
      if (item.quantity === null) return false;
      if (qty <= 0) return true;
      return min !== null && qty <= min;
    });
  }, [items, onlyLowStock, pickerSearch]);

  function updateQuantity(id: string, value: string) {
    setDraft((prev) =>
      prev.map((line) => (line.item_id === id ? { ...line, quantity: value } : line)),
    );
  }

  async function sendRequest() {
    if (!user) return;
    setBusy(true);
    setError("");
    setNotice("");
    let payload;
    try {
      payload = validateRequest({ lines: draft, notes });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Periksa jumlah dan barang.");
      setBusy(false);
      return;
    }
    const key = recovery?.key ?? operationKey();
    const record: Recovery = {
      key,
      payload,
      items: payload.lines.map((line) => {
        const item = items.find((row) => row.id === line.item_id)!;
        return { id: item.id, name: item.name, sku: item.sku };
      }),
    };
    try {
      localStorage.setItem(keyFor(user.user_id), JSON.stringify(record));
      if (localStorage.getItem(keyFor(user.user_id)) !== JSON.stringify(record))
        throw new Error("Jurnal lokal belum tersimpan.");
    } catch {
      setError("Permintaan belum dikirim karena penyimpanan pemulihan lokal gagal.");
      setBusy(false);
      return;
    }
    setRecovery(record);
    try {
      readRequestResult(await api<unknown>("purchase-requests", "POST", payload, key));
      localStorage.removeItem(keyFor(user.user_id));
      setRecovery(null);
      setDraft([]);
      setNotes("");
      setReview(false);
      setNotice(isBarista ? "Purchase request submitted." : "Permintaan pembelian tersimpan.");
      toast.success(isBarista ? "Purchase request submitted." : "Permintaan pembelian tersimpan.");
      await refresh();
    } catch (e) {
      if (e instanceof ClientError && e.status < 500 && e.status !== 409) {
        localStorage.removeItem(keyFor(user.user_id));
        setRecovery(null);
      }
      setError(
        e instanceof Error
          ? e.message
          : "Hasil permintaan belum diketahui. Periksa status operasi.",
      );
      setReview(false);
    } finally {
      setBusy(false);
    }
  }

  async function checkRecovery() {
    if (!recovery || !user) return;
    setBusy(true);
    setError("");
    setCanRetry(false);
    try {
      const status = await api<{ status: string; result?: unknown }>(
        "operations/request/" + recovery.key,
      );
      if (status.status === "committed") {
        readRequestResult(status.result);
        localStorage.removeItem(keyFor(user.user_id));
        setRecovery(null);
        setDraft([]);
        setNotes("");
        setNotice(isBarista ? "Purchase request submitted." : "Permintaan tersimpan.");
        setError("");
        await refresh();
      } else {
        setError(
          isBarista
            ? "Status unknown. Retry the same request using the saved key."
            : "Status belum diketahui. Kirim ulang permintaan yang sama menggunakan key tersimpan.",
        );
        setCanRetry(true);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Status permintaan belum tersedia.");
      setCanRetry(true);
    } finally {
      setBusy(false);
    }
  }

  async function retryRecovery() {
    if (!recovery || !user) return;
    setBusy(true);
    setError("");
    setCanRetry(false);
    try {
      readRequestResult(
        await api<unknown>("purchase-requests", "POST", recovery.payload, recovery.key),
      );
      localStorage.removeItem(keyFor(user.user_id));
      setRecovery(null);
      setDraft([]);
      setNotes("");
      setNotice(isBarista ? "Purchase request submitted." : "Permintaan tersimpan.");
      await refresh();
    } catch (e) {
      if (e instanceof ClientError && e.status < 500 && e.status !== 409) {
        localStorage.removeItem(keyFor(user.user_id));
        setRecovery(null);
      }
      setError(
        e instanceof Error
          ? e.message
          : "Hasil permintaan belum diketahui. Periksa status operasi.",
      );
      setCanRetry(true);
    } finally {
      setBusy(false);
    }
  }

  async function confirmDecision() {
    if (!decision || !user) return;
    setBusy(true);
    setError("");
    setNotice("");
    const key = operationKey();
    try {
      const result = await api<{ lineId: string }>(
        "purchase-requests/decisions",
        "POST",
        decision.value,
        key,
      );
      if (result.lineId !== decision.value.line_id)
        throw new Error("Konfirmasi keputusan belum sah. Muat ulang status permintaan.");
      setNotice("Keputusan line tersimpan dan tercatat.");
      setDecision(null);
      setNotBoughtOpenId(null);
      setLineReasons((prev) => ({ ...prev, [decision.value.line_id]: "" }));
      setSyncBlocked(true);
      if (!(await refresh()))
        setError("Keputusan tercatat, tetapi status terbaru belum tersedia. Muat ulang.");
    } catch (e) {
      setSyncBlocked(true);
      setError(
        e instanceof Error
          ? e.message
          : "Keputusan belum terkonfirmasi. Periksa status permintaan.",
      );
      setDecision(null);
      await refresh().catch(() => {});
    } finally {
      setBusy(false);
    }
  }

  function beginDecision(line: Line, value: "buy" | "not_bought") {
    let payload;
    try {
      payload = validateDecision({
        line_id: line.id,
        revision: line.revision,
        decision: value,
        reason: value === "not_bought" ? lineReasons[line.id] : null,
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Periksa alasan keputusan.");
      return;
    }
    setDecision({ line, value: payload });
    setDecisionReason(
      value === "buy"
        ? "Tandai barang ini untuk dibeli?"
        : "Tandai barang ini tidak dibeli? Alasan akan tercatat di audit.",
    );
  }

  async function executePendingChange(change: PendingChange) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await api<{ requestId: string; lineId?: string }>(
        change.path,
        change.method,
        change.payload,
        operationKey(),
      );
      if (
        result.requestId !== change.requestId ||
        (change.lineId && result.lineId !== change.lineId)
      )
        throw new Error("Hasil perubahan tidak cocok. Muat ulang permintaan.");
      setEditModal(null);
      setCancelLineModal(null);
      setCancelReqModal(null);
      setNotice(change.success);
      setSyncBlocked(true);
      if (!(await refresh()))
        setError("Perubahan tercatat, tetapi status terbaru belum tersedia. Muat ulang.");
    } catch (e) {
      setSyncBlocked(true);
      const changed =
        e instanceof ClientError &&
        ["REVISION_CONFLICT", "REQUEST_LINE_NOT_PENDING", "REQUEST_NOT_FULLY_PENDING"].includes(
          e.code,
        );
      setError(
        changed
          ? "Permintaan telah berubah. Muat ulang dan tinjau status terbaru."
          : e instanceof Error
            ? e.message
            : "Perubahan belum terkonfirmasi.",
      );
      await refresh().catch(() => {});
    } finally {
      setBusy(false);
    }
  }

  if (role && role !== "barista" && role !== "purchaser" && role !== "management") {
    return (
      <main className="p-6">
        <Feedback tone="danger">Akses tidak diizinkan.</Feedback>
      </main>
    );
  }

  return (
    <>
      <div
        className={
          isPurchaser ||
          (draft.length > 0 && (role === "barista" || role === "management") && !recovery && !journalBlocked)
            ? "w-full max-w-full min-w-0 space-y-3 pb-28 md:pb-4"
            : "w-full max-w-full min-w-0 space-y-4"
        }
        aria-busy={loading || busy}
      >
        {(role === "purchaser" || role === "management") &&
          requests.some((request) =>
            request.lines.some((line) => line.decision === "buy"),
          ) && (
            <div className="flex items-center justify-end">
              <Button asChild size="sm">
                <Link href="/purchases">Lanjut ke Pembelian</Link>
              </Button>
            </div>
          )}

        {error && (
          <Feedback tone="danger" id="request-error">
            {error}
          </Feedback>
        )}
        {notice && <Feedback tone="success">{notice}</Feedback>}

        {recovery && (
          <Alert variant="warning">
            <AlertTitle>
              {isBarista ? "Request needs confirmation" : "Permintaan perlu dipastikan"}
            </AlertTitle>
            <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
              <span>
                {isBarista
                  ? `${recovery.items.length} item(s) saved in local journal. Check status before creating a new request.`
                  : `${recovery.items.length} barang tersimpan di jurnal lokal. Periksa status sebelum membuat permintaan baru.`}
              </span>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void checkRecovery()}
                  disabled={busy}
                >
                  {isBarista ? "Check Status" : "Periksa status"}
                </Button>
                {canRetry && (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => void retryRecovery()}
                    disabled={busy}
                  >
                    {isBarista ? "Retry Same Key" : "Kirim ulang key sama"}
                  </Button>
                )}
              </div>
            </AlertDescription>
          </Alert>
        )}

        {loading ? (
          <RequestSkeleton label={isBarista ? "Loading requests…" : "Memuat permintaan…"} />
        ) : (
          <div
            className={
              isPurchaser
                ? "w-full max-w-full min-w-0 space-y-3"
                : "grid w-full max-w-full min-w-0 items-start gap-4 lg:grid-cols-12"
            }
          >
            {/* Direct Item Request List (Barista & Management) */}
            {(role === "barista" || role === "management") &&
              !recovery &&
              !journalBlocked && (
                <Card className="w-full max-w-full min-w-0 box-border p-3 sm:p-4 lg:col-span-5">
                  <CardHeader className="px-0 pt-0 pb-2.5">
                    <div className="flex items-center gap-2">
                      <span className="flex size-7 items-center justify-center rounded-lg bg-primary-soft text-primary">
                        <ShoppingBasket aria-hidden="true" className="size-3.5" />
                      </span>
                      <CardTitle className="text-sm font-semibold">
                        {isBarista ? "New Request" : "Daftar Belanja Baru"}
                      </CardTitle>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-2.5 px-0 pb-0">
                    <div className="flex items-center gap-2">
                      <div className="relative min-w-0 flex-1">
                        <Search
                          aria-hidden="true"
                          className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                        />
                        <Input
                          type="search"
                          aria-label={isBarista ? "Search items" : "Cari barang"}
                          value={pickerSearch}
                          onChange={(e) => setPickerSearch(e.target.value)}
                          placeholder={isBarista ? "Search item name..." : "Cari nama barang..."}
                          className="h-9 min-h-9 max-md:min-h-9 py-0 pr-9 pl-8 text-xs max-md:text-xs font-medium"
                        />
                        {pickerSearch && (
                          <button
                            type="button"
                            aria-label={isBarista ? "Clear search" : "Hapus pencarian"}
                            onClick={() => setPickerSearch("")}
                            className="absolute top-1/2 right-1 inline-flex size-7 min-h-7 min-w-7 -translate-y-1/2 items-center justify-center rounded-md border-0 bg-transparent p-0 text-muted-foreground hover:bg-muted hover:text-foreground"
                          >
                            <X aria-hidden="true" className="size-3.5" />
                          </button>
                        )}
                      </div>
                      <button
                        type="button"
                        data-slot="filter-icon-button"
                        aria-pressed={onlyLowStock}
                        aria-label={
                          isBarista
                            ? "Filter low and out of stock"
                            : "Filter stok menipis & habis"
                        }
                        title={isBarista ? "Low & Out Only" : "Hanya Menipis & Habis"}
                        onClick={() => setOnlyLowStock((prev) => !prev)}
                        className={
                          onlyLowStock
                            ? "inline-flex size-9 min-h-9 min-w-9 shrink-0 items-center justify-center rounded-lg border border-amber-600 bg-amber-500 p-0 text-white shadow-xs transition-all duration-150 ease-out active:scale-[0.97]"
                            : "inline-flex size-9 min-h-9 min-w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-background p-0 text-muted-foreground hover:bg-muted hover:text-foreground transition-all duration-150 ease-out active:scale-[0.97]"
                        }
                      >
                        <AlertTriangle aria-hidden="true" className="size-4" />
                      </button>
                    </div>

                    {catalogItems.length === 0 ? (
                      <p className="m-0 rounded-lg border border-dashed border-border py-5 text-center text-xs text-muted-foreground">
                        {isBarista ? "No matching items." : "Tidak ada barang yang cocok."}
                      </p>
                    ) : (
                      <ItemGroup
                        role="region"
                        aria-label={isBarista ? "Item list" : "Daftar bahan"}
                        tabIndex={0}
                        className="max-h-[404px] gap-2 overflow-y-auto no-scrollbar focus-visible:outline-2 focus-visible:outline-ring"
                      >
                        {catalogItems.map((item, idx) => {
                          const currentDraft = draft.find((d) => d.item_id === item.id);
                          return (
                            <UiItem
                              key={item.id}
                              variant="outline"
                              size="sm"
                              style={{ "--stagger-index": idx } as CSSProperties}
                              className="rounded-lg bg-background px-2.5 py-2 animate-piko-fade-up piko-stagger motion-reduce:animate-none"
                            >
                              <ItemContent className="min-w-0 flex-1 gap-0.5">
                                <ItemTitle className="block w-full truncate text-xs font-semibold">
                                  {item.name}
                                </ItemTitle>
                                <ItemDescription className="text-[11px] tabular-nums">
                                  {isBarista ? "Stock:" : "Stok:"}{" "}
                                  {item.quantity === null ? "—" : formatDecimal(item.quantity)}{" "}
                                  {item.base_unit}
                                </ItemDescription>
                              </ItemContent>
                              <ItemActions className="shrink-0">
                                <InputGroup className="h-8 w-32">
                                  <InputGroupButton
                                    aria-label={isBarista ? `Decrease ${item.name}` : `Kurangi ${item.name}`}
                                    disabled={syncBlocked || !currentDraft}
                                    onClick={() => stepItemDraft(item, -1)}
                                  >
                                    <Minus className="size-3.5" />
                                  </InputGroupButton>
                                  <InputGroupInput
                                    inputMode="decimal"
                                    aria-label={isBarista ? `Quantity ${item.name}` : `Jumlah ${item.name}`}
                                    value={currentDraft?.quantity ?? "0"}
                                    disabled={syncBlocked}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      if (!val || val === "0") {
                                        setDraft((prev) =>
                                          prev.filter((row) => row.item_id !== item.id),
                                        );
                                      } else if (currentDraft) {
                                        updateQuantity(item.id, val);
                                      } else {
                                        setDraft((prev) => [
                                          ...prev,
                                          {
                                            item_id: item.id,
                                            quantity: val,
                                            expected_unit: item.base_unit,
                                          },
                                        ]);
                                      }
                                    }}
                                    className="px-1 text-center text-xs tabular-nums"
                                  />
                                  <InputGroupAddon align="inline-end" className="px-1.5 text-[10px]">
                                    {item.base_unit}
                                  </InputGroupAddon>
                                  <InputGroupButton
                                    aria-label={isBarista ? `Increase ${item.name}` : `Tambah ${item.name}`}
                                    disabled={syncBlocked}
                                    onClick={() => stepItemDraft(item, 1)}
                                  >
                                    <Plus className="size-3.5" />
                                  </InputGroupButton>
                                </InputGroup>
                              </ItemActions>
                            </UiItem>
                          );
                        })}
                      </ItemGroup>
                    )}

                    {draft.length > 0 && (
                      <label className="grid gap-1 text-xs font-semibold text-foreground">
                        {isBarista ? "Note (Optional)" : "Catatan · Opsional"}
                        <textarea
                          value={notes}
                          maxLength={2000}
                          rows={2}
                          disabled={syncBlocked}
                          onChange={(e) => setNotes(e.target.value)}
                          className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs md:text-sm"
                        />
                      </label>
                    )}
                  </CardContent>
                </Card>
              )}

            {/* Request List */}
            <section
              className={
                isPurchaser
                  ? "w-full max-w-full min-w-0 space-y-2.5"
                  : "w-full max-w-full min-w-0 space-y-2.5 lg:col-span-7"
              }
              aria-labelledby={isPurchaser ? undefined : "request-history-title"}
            >
              {isPurchaser ? (
                <div className="space-y-2 md:flex md:items-center md:justify-between md:gap-3 md:space-y-0">
                  <div className="relative md:w-72">
                    <Search
                      aria-hidden="true"
                      className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                    />
                    <Input
                      type="search"
                      aria-label="Cari barang atau pemohon"
                      value={purchaserSearch}
                      onChange={(e) => setPurchaserSearch(e.target.value)}
                      placeholder="Cari barang atau pemohon..."
                      className="h-9 min-h-9 max-md:min-h-9 py-0 pr-9 pl-8 text-xs max-md:text-xs font-medium"
                    />
                    {purchaserSearch && (
                      <button
                        type="button"
                        aria-label="Hapus pencarian"
                        onClick={() => setPurchaserSearch("")}
                        className="absolute top-1/2 right-1 inline-flex size-7 min-h-7 min-w-7 -translate-y-1/2 items-center justify-center rounded-md border-0 bg-transparent p-0 text-muted-foreground hover:bg-muted hover:text-foreground"
                      >
                        <X aria-hidden="true" className="size-3.5" />
                      </button>
                    )}
                  </div>

                  <div
                    className="grid w-full grid-cols-4 gap-1.5 md:flex md:w-auto md:items-center"
                    role="group"
                    aria-label="Filter status permintaan"
                  >
                    {(
                      [
                        { value: "all", label: "Semua" },
                        { value: "pending", label: "Menunggu" },
                        { value: "buy", label: "Akan Dibeli" },
                        { value: "not_bought", label: "Tidak Dibeli" },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        data-slot="status-filter"
                        aria-pressed={purchaserFilter === opt.value}
                        onClick={() => setPurchaserFilter(opt.value)}
                        className={
                          purchaserFilter === opt.value
                            ? "flex h-8 min-h-8 min-w-0 items-center justify-center rounded-md border border-[#263A34] bg-[#263A34] px-1.5 text-center text-[11px] font-medium whitespace-nowrap text-white transition-colors sm:text-xs"
                            : "flex h-8 min-h-8 min-w-0 items-center justify-center rounded-md border border-border bg-card px-1.5 text-center text-[11px] font-medium whitespace-nowrap text-foreground transition-colors hover:bg-muted sm:text-xs"
                        }
                      >
                        <span className="truncate">{opt.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between">
                  <h2 id="request-history-title" className="m-0 text-sm font-semibold">
                    {isBarista ? "Request History" : "Daftar Permintaan"}
                  </h2>
                </div>
              )}

              {visibleRequests.length === 0 ? (
                <EmptyState title={isBarista ? "No requests yet" : "Belum ada permintaan"}>
                  {isBarista
                    ? "Submitted requests will appear here with per-line status."
                    : "Kebutuhan yang dikirim akan muncul di sini beserta status dan keputusan per baris."}
                </EmptyState>
              ) : (
                <div
                  className={
                    isPurchaser
                      ? "grid grid-cols-1 gap-3 md:grid-cols-2 md:items-start"
                      : "space-y-3"
                  }
                >
                  {visibleRequests.map((request, idx) => (
                  <Collapsible key={request.id} defaultOpen>
                    <Card
                      style={{ "--stagger-index": idx } as CSSProperties}
                      className="w-full max-w-full min-w-0 overflow-hidden box-border space-y-2.5 p-3 sm:p-3.5 animate-piko-fade-up piko-stagger motion-reduce:animate-none"
                    >
                      <div className="flex min-w-0 items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <h3 className="m-0 truncate text-sm font-semibold text-foreground">
                            {isBarista ? "Request" : "Permintaan"} #{request.id.slice(0, 8)}
                          </h3>
                          <p className="mt-0.5 mb-0 truncate text-[11px] text-muted-foreground">
                            {request.requested_by} ·{" "}
                            {new Date(request.requested_at).toLocaleString(
                              isBarista ? "en-GB" : "id-ID",
                              { timeZone: "Asia/Makassar" },
                            )}{" "}
                            WITA
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <Badge tone={statusTones[request.status]} className="shrink-0">
                            {statusLabels[request.status]}
                          </Badge>
                          {request.can_modify &&
                            request.lines.every((line) => line.decision === "pending") && (
                              <Button
                                type="button"
                                variant="outline"
                                size="icon"
                                className="size-8 text-muted-foreground hover:border-danger/40 hover:bg-danger-soft hover:text-danger"
                                aria-label={
                                  isBarista ? "Cancel all request" : "Batalkan semua permintaan"
                                }
                                title={isBarista ? "Cancel All" : "Batalkan Semua"}
                                disabled={busy || syncBlocked}
                                onClick={() => setCancelReqModal({ request, reason: "" })}
                              >
                                <Trash2 aria-hidden="true" className="size-3.5" />
                              </Button>
                            )}
                          <CollapsibleTrigger asChild>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="size-8"
                              aria-label={
                                isBarista
                                  ? `Toggle request details ${request.id.slice(0, 8)}`
                                  : `Buka/tutup detail permintaan ${request.id.slice(0, 8)}`
                              }
                            >
                              <ChevronDown aria-hidden="true" className="size-4" />
                            </Button>
                          </CollapsibleTrigger>
                        </div>
                      </div>

                      <CollapsibleContent className="space-y-2.5">
                        {request.notes && (
                          <p className="m-0 rounded-lg bg-muted/50 px-2.5 py-1.5 text-xs text-foreground">
                            {request.notes}
                          </p>
                        )}

                        <ul className="m-0 flex w-full max-w-full min-w-0 list-none flex-col gap-2.5 p-0">
                          {request.lines.map((line) => {
                            const ownerPending =
                              request.can_modify && line.decision === "pending";
                            const canDecide =
                              line.decision === "pending" &&
                              (role === "purchaser" || role === "management");
                            const notBoughtOpen = notBoughtOpenId === line.id;

                            return (
                              <li
                                key={line.id}
                                className="w-full max-w-full min-w-0 overflow-hidden box-border space-y-2 border-t border-border/50 pt-2.5 first:border-t-0 first:pt-0"
                              >
                                <div className="flex w-full min-w-0 items-center justify-between gap-2">
                                  <div className="min-w-0 flex-1">
                                    <strong title={line.name} className="block truncate text-sm font-semibold">
                                      {line.name}
                                    </strong>
                                  </div>
                                  <div className="flex shrink-0 items-center gap-1.5">
                                    <span className="shrink-0 text-xs font-medium text-muted-foreground tabular-nums">
                                      {showQty(line.quantity, line.base_unit)}
                                    </span>
                                    {line.decision !== "pending" && (
                                      <Badge
                                        className="shrink-0"
                                        tone={
                                          line.decision === "buy"
                                            ? "success"
                                            : line.decision === "not_bought"
                                              ? "danger"
                                              : "neutral"
                                        }
                                      >
                                        {line.decision === "buy"
                                          ? isBarista
                                            ? "To Buy"
                                            : "Akan Dibeli"
                                          : line.decision === "cancelled"
                                            ? isBarista
                                              ? "Cancelled"
                                              : "Dibatalkan"
                                            : isBarista
                                              ? "Not Bought"
                                              : "Tidak Dibeli"}
                                      </Badge>
                                    )}
                                  </div>
                                </div>

                                {line.reason && line.decision === "not_bought" ? (
                                  <div
                                    role="note"
                                    className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs text-red-900 animate-piko-fade-up motion-reduce:animate-none"
                                  >
                                    <strong className="font-semibold">
                                      {isBarista ? "Reason: " : "Alasan: "}
                                    </strong>
                                    {line.reason}
                                  </div>
                                ) : line.reason ? (
                                  <p className="m-0 text-xs text-foreground">
                                    {isBarista ? "Reason: " : "Alasan: "}
                                    {line.reason}
                                  </p>
                                ) : null}
                            {line.decided_by && (
                              <p className="m-0 text-[11px] text-muted-foreground">
                                {isBarista ? "Decided by " : "Diputuskan "}
                                {line.decided_by}
                                {line.decided_at
                                  ? ` · ${new Date(line.decided_at).toLocaleString(
                                      isBarista ? "en-GB" : "id-ID",
                                      { timeZone: "Asia/Makassar" },
                                    )} WITA`
                                  : ""}
                              </p>
                            )}

                            {/* Barista Owner Actions on Pending Line */}
                            {ownerPending && (
                              <div className="grid w-full grid-cols-2 gap-2 border-t border-border/70 pt-2">
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  className="h-8 w-full text-xs"
                                  disabled={busy || syncBlocked}
                                  onClick={() =>
                                    setEditModal({
                                      request,
                                      line,
                                      qty: line.quantity,
                                    })
                                  }
                                >
                                  <Pencil aria-hidden="true" className="size-3.5" />
                                  Edit
                                </Button>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  className="h-8 w-full text-xs"
                                  disabled={busy || syncBlocked}
                                  onClick={() =>
                                    setCancelLineModal({
                                      request,
                                      line,
                                      reason: "",
                                    })
                                  }
                                >
                                  <XCircle aria-hidden="true" className="size-3.5 text-danger" />
                                  {isBarista ? "Cancel" : "Batalkan"}
                                </Button>
                              </div>
                            )}

                            {/* Purchaser / Management Decision Actions */}
                            {canDecide && (
                              <div className="space-y-2 border-t border-border/70 pt-2">
                                <div className="grid w-full grid-cols-2 gap-2">
                                  <Button
                                    type="button"
                                    size="sm"
                                    className="flex h-8 w-full items-center justify-center text-center text-xs font-medium"
                                    onClick={() => beginDecision(line, "buy")}
                                    disabled={busy || syncBlocked}
                                  >
                                    Beli
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() =>
                                      setNotBoughtOpenId((prev) =>
                                        prev === line.id ? null : line.id,
                                      )
                                    }
                                    disabled={busy || syncBlocked}
                                    className="flex h-8 w-full items-center justify-center border-danger/40 text-center text-xs font-medium text-danger hover:bg-danger-soft"
                                  >
                                    Tidak Dibeli
                                  </Button>
                                </div>

                                {notBoughtOpen && (
                                  <div className="flex flex-col gap-2 rounded-lg border border-border bg-background p-2.5 animate-piko-fade-up motion-reduce:animate-none sm:flex-row sm:items-center">
                                    <Input
                                      disabled={syncBlocked}
                                      value={lineReasons[line.id] ?? ""}
                                      onChange={(e) =>
                                        setLineReasons((prev) => ({
                                          ...prev,
                                          [line.id]: e.target.value,
                                        }))
                                      }
                                      maxLength={2000}
                                      placeholder="Alasan tidak dibeli (wajib)…"
                                      aria-label={`Alasan tidak membeli ${line.name}`}
                                      className="h-9 min-h-9 max-md:min-h-9 min-w-0 flex-1 py-0 text-xs max-md:text-xs"
                                    />
                                    <Button
                                      type="button"
                                      variant="destructive"
                                      className="h-9 shrink-0 px-3.5 text-xs whitespace-nowrap"
                                      onClick={() => beginDecision(line, "not_bought")}
                                      disabled={
                                        busy ||
                                        syncBlocked ||
                                        !(lineReasons[line.id] ?? "").trim()
                                      }
                                    >
                                      Konfirmasi Tidak Dibeli
                                    </Button>
                                  </div>
                                )}
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                      </CollapsibleContent>
                    </Card>
                  </Collapsible>
                ))}
                </div>
              )}

              {requests.length < total && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void loadMore()}
                  disabled={busy}
                  className="w-full"
                >
                  {isBarista ? "Load more requests" : "Muat permintaan berikutnya"}
                </Button>
              )}

              <div className="flex items-center justify-between pt-1 text-xs text-muted-foreground tabular-nums">
                <span>
                  {requests.length} / {total}
                </span>
              </div>
            </section>
          </div>
        )}
      </div>

      {/* Sticky Bottom Submit Bar */}
      {draft.length > 0 &&
        (role === "barista" || role === "management") &&
        !recovery &&
        !journalBlocked && (
          <div
            role="region"
            aria-label={isBarista ? "Request summary bar" : "Bilah ringkasan permintaan"}
            className="fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-30 border-t border-border bg-background/95 px-4 py-2.5 shadow-[0_-4px_12px_rgb(24_32_29/0.08)] backdrop-blur-xs md:sticky md:bottom-4 md:mt-4 md:rounded-xl md:border"
          >
            <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-3">
              <div className="min-w-0 text-xs font-semibold text-foreground tabular-nums">
                {isBarista
                  ? `${draft.length} ${draft.length === 1 ? "item" : "items"} selected`
                  : `${draft.length} barang dipilih`}
              </div>
              <Button
                type="button"
                size="default"
                disabled={busy || syncBlocked}
                onClick={() => {
                  setError("");
                  setNotice("");
                  try {
                    validateRequest({ lines: draft, notes });
                    setReview(true);
                  } catch (err) {
                    setError(
                      err instanceof Error
                        ? err.message
                        : isBarista
                          ? "Check item quantities."
                          : "Periksa jumlah setiap barang.",
                    );
                  }
                }}
              >
                {busy ? (
                  <Spinner className="size-4" />
                ) : (
                  <ClipboardList aria-hidden="true" className="size-4" />
                )}
                {isBarista ? "Submit Request" : "Ajukan Permintaan"}
              </Button>
            </div>
          </div>
        )}

      {/* Review & Submit Cart Dialog */}
      <Dialog open={review} onOpenChange={setReview}>
        <DialogContent onOpenAutoFocus={(e) => e.preventDefault()}>
          <DialogHeader>
            <DialogTitle>
              {isBarista ? "Review Purchase Request" : "Tinjau Permintaan Pembelian"}
            </DialogTitle>
            <DialogDescription>
              {isBarista
                ? "Verify items and quantities before submitting."
                : "Pastikan barang dan jumlah sudah benar sebelum dikirim."}
            </DialogDescription>
          </DialogHeader>
          <ul
            tabIndex={0}
            aria-label={isBarista ? "Selected request items" : "Daftar barang diajukan"}
            className="my-3 grid max-h-[45vh] list-none gap-2 overflow-y-auto no-scrollbar p-0 text-sm focus:outline-none"
          >
            {draft.map((line) => {
              const item = items.find((x) => x.id === line.item_id)!;
              return (
                <li
                  key={line.item_id}
                  className="flex items-center justify-between gap-2 rounded-lg bg-canvas px-3 py-2"
                >
                  <span className="min-w-0 truncate font-medium">{item.name}</span>
                  <strong className="shrink-0 tabular-nums">
                    {showQty(line.quantity, line.expected_unit)}
                  </strong>
                </li>
              );
            })}
          </ul>
          {notes && (
            <p className="text-xs text-muted-foreground">
              {isBarista ? "Note: " : "Catatan: "}
              {notes}
            </p>
          )}
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">
                {isBarista ? "Back" : "Kembali"}
              </Button>
            </DialogClose>
            <Button type="button" onClick={() => void sendRequest()} disabled={busy}>
              <Send aria-hidden="true" className="size-4" />
              {isBarista ? "Submit Request" : "Kirim permintaan"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Purchaser Decision Confirmation */}
      <Dialog
        open={!!decision}
        onOpenChange={(open) => {
          if (!open) setDecision(null);
        }}
      >
        <DialogContent onOpenAutoFocus={(e) => e.preventDefault()}>
          <DialogHeader>
            <DialogTitle>Konfirmasi Keputusan Baris</DialogTitle>
            <DialogDescription>{decisionReason}</DialogDescription>
          </DialogHeader>
          {decision && (
            <div className="rounded-lg bg-canvas p-3 text-sm">
              <strong>{decision.line.name}</strong> ·{" "}
              <span className="tabular-nums">
                {showQty(decision.line.quantity, decision.line.base_unit)}
              </span>
              {decision.value.reason && (
                <p className="mt-1 mb-0 text-xs text-muted-foreground">
                  Alasan: {decision.value.reason}
                </p>
              )}
            </div>
          )}
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">
                Kembali
              </Button>
            </DialogClose>
            <Button type="button" onClick={() => void confirmDecision()} disabled={busy}>
              Konfirmasi
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Barista Edit Line Dialog */}
      <Dialog
        open={!!editModal}
        onOpenChange={(open) => {
          if (!open) setEditModal(null);
        }}
      >
        <DialogContent onOpenAutoFocus={(e) => e.preventDefault()}>
          <DialogHeader>
            <DialogTitle>
              {isBarista ? "Edit Request Quantity" : "Edit Jumlah Permintaan"}
            </DialogTitle>
            <DialogDescription>
              {editModal?.line.name} ({editModal?.line.base_unit})
            </DialogDescription>
          </DialogHeader>
          {editModal && (
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                try {
                  const payload = validateRequestLineEdit({
                    line_id: editModal.line.id,
                    revision: editModal.line.revision,
                    quantity: editModal.qty,
                    expected_unit: editModal.line.base_unit,
                  });
                  void executePendingChange({
                    path: "purchase-requests/lines/edit",
                    method: "PATCH",
                    payload,
                    title: isBarista ? "Edit line" : "Edit baris",
                    summary: `${editModal.line.name} · ${showQty(payload.quantity, editModal.line.base_unit)}`,
                    success: isBarista
                      ? "Request quantity updated."
                      : "Jumlah permintaan diperbarui.",
                    requestId: editModal.request.id,
                    lineId: editModal.line.id,
                  });
                } catch (err) {
                  setError(
                    err instanceof Error
                      ? err.message
                      : isBarista
                        ? "Invalid quantity."
                        : "Jumlah perubahan tidak sah.",
                  );
                }
              }}
            >
              <label className="grid gap-1.5 text-sm font-semibold">
                {isBarista
                  ? `New quantity (${editModal.line.base_unit})`
                  : `Jumlah baru (${editModal.line.base_unit})`}
                <Input
                  inputMode="decimal"
                  required
                  value={editModal.qty}
                  onChange={(e) =>
                    setEditModal((prev) => (prev ? { ...prev, qty: e.target.value } : null))
                  }
                  className="tabular-nums"
                />
              </label>
              <DialogFooter>
                <DialogClose asChild>
                  <Button type="button" variant="outline">
                    {isBarista ? "Cancel" : "Batal"}
                  </Button>
                </DialogClose>
                <Button type="submit" disabled={busy}>
                  {isBarista ? "Save Changes" : "Simpan perubahan"}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* Barista Cancel Line AlertDialog */}
      <AlertDialog
        open={!!cancelLineModal}
        onOpenChange={(open) => {
          if (!open) setCancelLineModal(null);
        }}
      >
        <AlertDialogContent onOpenAutoFocus={(e) => e.preventDefault()}>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {isBarista ? "Cancel This Item?" : "Batalkan Barang Ini?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {isBarista
                ? `${cancelLineModal?.line.name} will be cancelled from this request.`
                : `${cancelLineModal?.line.name} akan dibatalkan dari permintaan ini.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {cancelLineModal && (
            <div className="space-y-3">
              <label className="grid gap-1.5 text-sm font-semibold">
                {isBarista ? "Cancellation reason · Required" : "Alasan pembatalan · Wajib"}
                <Input
                  value={cancelLineModal.reason}
                  onChange={(e) =>
                    setCancelLineModal((prev) =>
                      prev ? { ...prev, reason: e.target.value } : null,
                    )
                  }
                  placeholder={
                    isBarista
                      ? "Example: wrong entry / no longer needed"
                      : "Contoh: salah input / tidak jadi dipakai"
                  }
                  maxLength={2000}
                />
              </label>
              <AlertDialogFooter>
                <AlertDialogCancel>{isBarista ? "Back" : "Kembali"}</AlertDialogCancel>
                <AlertDialogAction
                  disabled={busy || !cancelLineModal.reason.trim()}
                  onClick={() => {
                    try {
                      const payload = validateRequestLineCancel({
                        line_id: cancelLineModal.line.id,
                        revision: cancelLineModal.line.revision,
                        reason: cancelLineModal.reason,
                      });
                      void executePendingChange({
                        path: "purchase-requests/lines/cancel",
                        method: "POST",
                        payload,
                        title: isBarista ? "Cancel line" : "Batalkan baris",
                        summary: cancelLineModal.line.name,
                        success: isBarista
                          ? "Request line cancelled."
                          : "Baris permintaan dibatalkan.",
                        requestId: cancelLineModal.request.id,
                        lineId: cancelLineModal.line.id,
                      });
                    } catch (err) {
                      setError(
                        err instanceof Error
                          ? err.message
                          : isBarista
                            ? "Invalid cancellation reason."
                            : "Alasan pembatalan tidak sah.",
                      );
                    }
                  }}
                >
                  {isBarista ? "Yes, Cancel Item" : "Ya, Batalkan Barang"}
                </AlertDialogAction>
              </AlertDialogFooter>
            </div>
          )}
        </AlertDialogContent>
      </AlertDialog>

      {/* Barista Cancel Whole Request AlertDialog */}
      <AlertDialog
        open={!!cancelReqModal}
        onOpenChange={(open) => {
          if (!open) setCancelReqModal(null);
        }}
      >
        <AlertDialogContent onOpenAutoFocus={(e) => e.preventDefault()}>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {isBarista ? "Cancel Entire Request?" : "Batalkan Seluruh Permintaan?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {isBarista
                ? `Request #${cancelReqModal?.request.id.slice(0, 8)} will be completely cancelled.`
                : `Permintaan #${cancelReqModal?.request.id.slice(0, 8)} akan dibatalkan seluruhnya.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {cancelReqModal && (
            <div className="space-y-3">
              <label className="grid gap-1.5 text-sm font-semibold">
                {isBarista ? "Cancellation reason · Required" : "Alasan pembatalan · Wajib"}
                <Input
                  value={cancelReqModal.reason}
                  onChange={(e) =>
                    setCancelReqModal((prev) =>
                      prev ? { ...prev, reason: e.target.value } : null,
                    )
                  }
                  placeholder={
                    isBarista ? "Reason for cancelling request…" : "Alasan pembatalan permintaan…"
                  }
                  maxLength={2000}
                />
              </label>
              <AlertDialogFooter>
                <AlertDialogCancel>{isBarista ? "Back" : "Kembali"}</AlertDialogCancel>
                <AlertDialogAction
                  disabled={busy || !cancelReqModal.reason.trim()}
                  onClick={() => {
                    try {
                      const payload = validateRequestCancel({
                        request_id: cancelReqModal.request.id,
                        revision: cancelReqModal.request.revision,
                        reason: cancelReqModal.reason,
                      });
                      void executePendingChange({
                        path: "purchase-requests/cancel",
                        method: "POST",
                        payload,
                        title: isBarista ? "Cancel request" : "Batalkan permintaan",
                        summary: cancelReqModal.request.id.slice(0, 8),
                        success: isBarista ? "Request cancelled." : "Permintaan dibatalkan.",
                        requestId: cancelReqModal.request.id,
                      });
                    } catch (err) {
                      setError(
                        err instanceof Error
                          ? err.message
                          : isBarista
                            ? "Invalid cancellation reason."
                            : "Alasan pembatalan tidak sah.",
                      );
                    }
                  }}
                >
                  {isBarista ? "Yes, Cancel All" : "Ya, Batalkan Semua"}
                </AlertDialogAction>
              </AlertDialogFooter>
            </div>
          )}
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
