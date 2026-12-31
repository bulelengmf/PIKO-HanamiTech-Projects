"use client";
import { operationKey } from "@/lib/operation-key";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  ArrowRight,
  Camera,
  ChevronsUpDown,
  ClipboardCheck,
  Coffee,
  Flame,
  Plus,
  ScanLine,
  Trash2,
  X,
} from "lucide-react";
import { api, ClientError, getCachedApi } from "@/lib/client-api";
import { readUsageResult, type UsageResult } from "./usage-result";
import type { BaseUnit, Profile } from "@/features/inventory/domain";
import { cn } from "@/lib/utils";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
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
import { Card, CardTitle } from "@/components/ui/card";
import { Collapsible, CollapsibleContent } from "@/components/ui/collapsible";
import { Field, FieldLabel, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Item, ItemActions, ItemContent, ItemDescription, ItemTitle } from "@/components/ui/item";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/sonner";
import { BarcodeScanDialog } from "@/components/ui/barcode-scan-dialog";
import { AccessDenied, EmptyState, Feedback } from "@/components/ui/feedback";
import { UsageSkeleton } from "@/components/ui/workspace-skeletons";
import {
  validateUsagePayload,
  UsageValidationError,
  type UsageKind,
  type UsageReason,
  type UsagePayload,
} from "./usage-domain";
import {
  isRejectedUsageAttempt,
  persistUsageRecovery,
  readUsageRecovery,
  removeUsageRecovery,
  usageRecoveryPrefix,
  type UsageRecovery,
} from "./usage-recovery";
import { formatTime } from "./usage-history-list";
import { UsageItemPickerDrawer } from "./usage-item-picker-drawer";
import { UsageRecoveryBanner } from "./usage-recovery-banner";
import { UsageReviewDialog } from "./usage-review-dialog";

type User = Profile & { user_id: string; display_name: string };
type ItemRecord = {
  id: string;
  name: string;
  sku: string;
  category?: string;
  base_unit: BaseUnit;
  quantity: string | null;
  is_active: boolean;
};

type Field = keyof UsagePayload | "_form";
type PageError = { text: string; field: Field };

const kindOptions: {
  value: UsageKind;
  shortLabel: string;
  enShortLabel: string;
  ariaLabel: string;
  enAriaLabel: string;
  icon: typeof Coffee;
}[] = [
  {
    value: "NON_SALE_USAGE",
    shortLabel: "Pemakaian",
    enShortLabel: "Internal Use",
    ariaLabel: "Pemakaian Internal",
    enAriaLabel: "Internal Use",
    icon: Coffee,
  },
  {
    value: "WASTE",
    shortLabel: "Waste",
    enShortLabel: "Waste",
    ariaLabel: "Rusak / Terbuang",
    enAriaLabel: "Waste",
    icon: Trash2,
  },
  {
    value: "SALE_FALLBACK",
    shortLabel: "Darurat",
    enShortLabel: "Emergency Sale",
    ariaLabel: "Penjualan Darurat",
    enAriaLabel: "Emergency Sale",
    icon: Flame,
  },
];

const wasteReasons: { value: UsageReason; label: string; enLabel: string }[] = [
  { value: "EXPIRED", label: "Basi", enLabel: "Expired" },
  { value: "LOST", label: "Hilang", enLabel: "Lost" },
  { value: "DAMAGED", label: "Rusak", enLabel: "Damaged" },
  { value: "OTHER", label: "Lainnya", enLabel: "Other" },
];

const fieldLabelsId: Partial<Record<Field, string>> = {
  item_id: "Barang",
  quantity: "Jumlah pemakaian",
  expected_unit: "Barang",
  kind: "Jenis pemakaian",
  reason: "Alasan",
  note: "Catatan",
  source: "Sumber penjualan",
  reference: "Referensi penjualan",
  window_start: "Awal penjualan",
  window_end: "Akhir penjualan",
};

const fieldLabelsEn: Partial<Record<Field, string>> = {
  item_id: "Item",
  quantity: "Usage quantity",
  expected_unit: "Item",
  kind: "Usage type",
  reason: "Reason",
  note: "Note",
  source: "Sale source",
  reference: "Sale reference",
  window_start: "Sale start",
  window_end: "Sale end",
};

function fieldId(field: Field): string {
  return "usage-" + (field === "expected_unit" ? "item_id" : field);
}

function formatQuantity(raw: string): string {
  const [whole, fraction = ""] = raw.split(".");
  const tail = fraction.replace(/0+$/, "");
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ".") + (tail ? "," + tail : "");
}

function witaInput(raw: FormDataEntryValue | null): string | null {
  if (typeof raw !== "string" || !raw) return null;
  return raw + (raw.length === 16 ? ":00" : "") + "+08:00";
}

function allowed(user: User | null): boolean {
  return !!user && ["barista", "management"].includes(user.role);
}

type UsageMovementRow = {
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

type UsageMovementPage = { rows: UsageMovementRow[]; total: number };

const usageTypes = new Set(["NON_SALE_USAGE", "WASTE", "SALE_FALLBACK"]);

function UsageTodayHistoryPanel({
  refreshTick,
  isBarista,
  formatQuantity,
}: {
  refreshTick: number;
  isBarista: boolean;
  formatQuantity: (raw: string) => string;
}) {
  const [rows, setRows] = useState<UsageMovementRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    api<UsageMovementPage>("inventory/movements?offset=0&limit=25")
      .then((res) => {
        if (!alive) return;
        const filtered = (res.rows ?? []).filter((r) => usageTypes.has(r.movement_type));
        setRows(filtered);
        setError("");
        setLoading(false);
      })
      .catch((err) => {
        if (!alive) return;
        setError(
          err instanceof Error
            ? err.message
            : isBarista
              ? "Unable to load today's history."
              : "Riwayat hari ini belum dapat dimuat.",
        );
        setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [refreshTick, isBarista]);

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card">
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <h2 className="m-0 text-sm font-semibold text-foreground">
          {isBarista ? "Today's History" : "Riwayat Pemakaian Hari Ini"}
        </h2>
        <span className="text-xs font-medium text-muted-foreground tabular-nums">
          {rows.length} {isBarista ? (rows.length === 1 ? "entry" : "entries") : "catatan"}
        </span>
      </div>

      {loading ? (
        <div className="space-y-2 p-4">
          {Array.from({ length: 5 }).map((_, idx) => (
            <div key={idx} className="h-10 animate-pulse rounded-lg bg-muted" />
          ))}
        </div>
      ) : error ? (
        <div className="p-4">
          <Feedback tone="danger">{error}</Feedback>
        </div>
      ) : rows.length === 0 ? (
        <div className="px-4 py-10 text-center">
          <p className="m-0 text-sm font-medium text-foreground">
            {isBarista ? "No usage recorded yet" : "Belum ada pemakaian tercatat"}
          </p>
          <p className="m-0 mt-1 text-xs text-muted-foreground">
            {isBarista
              ? "Entries submitted on the left will appear here immediately."
              : "Catatan yang dikirim di sebelah kiri akan langsung tampil di sini."}
          </p>
        </div>
      ) : (
        <div className="max-h-[calc(100dvh-230px)] overflow-auto no-scrollbar">
          <Table>
            <TableHeader className="sticky top-0 z-10 bg-card shadow-[0_1px_0_0_var(--color-border)]">
              <TableRow>
                <TableHead>{isBarista ? "Item" : "Barang"}</TableHead>
                <TableHead>{isBarista ? "Type" : "Jenis"}</TableHead>
                <TableHead className="text-right">{isBarista ? "Qty" : "Jumlah"}</TableHead>
                <TableHead>{isBarista ? "Note / Actor" : "Catatan / Staf"}</TableHead>
                <TableHead className="text-right">{isBarista ? "Time" : "Waktu"}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => {
                const typeLabel =
                  row.movement_type === "WASTE"
                    ? "Waste"
                    : row.movement_type === "SALE_FALLBACK"
                      ? isBarista
                        ? "Emergency Sale"
                        : "Penjualan"
                      : isBarista
                        ? "Internal Use"
                        : "Pemakaian";
                const cleanQty = row.quantity.replace(/^[+-]/, "");
                return (
                  <TableRow key={row.id}>
                    <TableCell className="max-w-[180px]">
                      <div title={row.name} className="truncate text-xs font-semibold text-foreground">
                        {row.name}
                      </div>
                      <div className="truncate text-[11px] text-muted-foreground">{row.sku}</div>
                    </TableCell>
                    <TableCell>
                      <span
                        className={cn(
                          "inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold",
                          row.movement_type === "WASTE"
                            ? "bg-warning-soft text-warning"
                            : "bg-primary-soft text-primary",
                        )}
                      >
                        {typeLabel}
                      </span>
                    </TableCell>
                    <TableCell className="text-right text-xs font-bold text-foreground tabular-nums">
                      −{formatQuantity(cleanQty)} {row.base_unit}
                    </TableCell>
                    <TableCell className="max-w-[180px]">
                      <div
                        title={row.note ?? row.actor}
                        className="truncate text-xs text-foreground"
                      >
                        {row.note || "—"}
                      </div>
                      <div className="truncate text-[11px] text-muted-foreground">{row.actor}</div>
                    </TableCell>
                    <TableCell className="text-right text-[11px] text-muted-foreground tabular-nums whitespace-nowrap">
                      {formatTime(row.posted_at)}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}

export default function UsageWorkspace() {
  const router = useRouter();
  const initialUser = getCachedApi<User>("auth/me") ?? null;
  const initialItems = getCachedApi<ItemRecord[]>("inventory/balances");
  const hasWarmCache = Boolean(
    initialUser && (!allowed(initialUser) || initialItems !== undefined),
  );
  let initialPending: UsageRecovery[] = [];
  let initialJournalBlocked = true;
  if (typeof window !== "undefined" && initialUser && allowed(initialUser)) {
    try {
      initialPending = readUsageRecovery(localStorage, initialUser.user_id);
      initialJournalBlocked = false;
    } catch {
      initialJournalBlocked = true;
    }
  }

  const [user, setUser] = useState<User | null>(initialUser);
  const [items, setItems] = useState<ItemRecord[]>(() => initialItems ?? []);
  const [loading, setLoading] = useState(!hasWarmCache);
  const [stockLoaded, setStockLoaded] = useState(Boolean(initialItems));
  const [busy, setBusy] = useState(false);
  const [journalBlocked, setJournalBlocked] = useState(initialJournalBlocked);
  const [pending, setPending] = useState<UsageRecovery[]>(initialPending);
  const [review, setReview] = useState<UsageRecovery | null>(null);
  const [overStockPending, setOverStockPending] = useState<UsageRecovery | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [scanOpen, setScanOpen] = useState(false);
  const [itemPickerOpen, setItemPickerOpen] = useState(false);
  const [wastePhotoName, setWastePhotoName] = useState<string | null>(null);
  const [historyTick, setHistoryTick] = useState(0);
  const [error, setError] = useState<PageError | null>(null);
  const [feedback, setFeedback] = useState<{
    tone: "success" | "warning";
    text: string;
  } | null>(null);
  const [kind, setKind] = useState<UsageKind>("NON_SALE_USAGE");
  const [reason, setReason] = useState<UsageReason | "">("ROUTINE");
  const [selectedItem, setSelectedItem] = useState("");
  const [qtyValue, setQtyValue] = useState("");
  const formRef = useRef<HTMLFormElement>(null);
  const reviewButton = useRef<HTMLButtonElement>(null);
  const reviewTitle = useRef<HTMLHeadingElement>(null);
  const inFlight = useRef(false);

  const usableItems = useMemo(
    () => items.filter((item) => item.is_active && item.quantity !== null),
    [items],
  );

  const isBarista = user?.role === "barista";
  const fieldLabels = isBarista ? fieldLabelsEn : fieldLabelsId;
  const currentItem = items.find((item) => item.id === selectedItem);
  const noteRequired = reason !== "" && reason !== "ROUTINE";
  const blocked = busy || journalBlocked || pending.length > 0;

  useEffect(() => {
    let alive = true;
    async function initialize() {
      const me = await api<User>("auth/me");
      if (!alive) return;
      setUser(me);
      if (!allowed(me)) return;
      try {
        setPending(readUsageRecovery(localStorage, me.user_id));
        setJournalBlocked(false);
      } catch {
        setError({
          field: "_form",
          text: "Catatan pemulihan lokal tidak dapat dibaca. Periksa transaksi sebelum membuat pemakaian baru.",
        });
      }
      const stock = await api<ItemRecord[]>("inventory/balances");
      if (!alive) return;
      setItems(stock);
      setStockLoaded(true);
    }
    initialize()
      .catch((failure) => {
        if (!alive) return;
        if (failure instanceof ClientError && failure.status === 401)
          router.replace("/login");
        else
          setError({
            field: "_form",
            text:
              failure instanceof Error
                ? failure.message
                : "Data operasional belum dapat dimuat.",
          });
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [router]);

  useEffect(() => {
    if (!user || !allowed(user)) return;
    const prefix = usageRecoveryPrefix(user.user_id);
    function synchronize(event: StorageEvent) {
      if (event.key !== null && !event.key.startsWith(prefix)) return;
      try {
        setPending(readUsageRecovery(localStorage, user!.user_id));
        setJournalBlocked(false);
      } catch {
        setJournalBlocked(true);
        setError({
          field: "_form",
          text: "Catatan pemulihan lokal berubah atau rusak. Periksa transaksi sebelum melanjutkan.",
        });
      }
    }
    window.addEventListener("storage", synchronize);
    return () => window.removeEventListener("storage", synchronize);
  }, [user]);

  useEffect(() => {
    if (error) document.getElementById("usage-error")?.focus();
  }, [error]);

  useEffect(() => {
    const onPullRefresh = () => {
      void refresh();
    };
    window.addEventListener("piko:refresh", onPullRefresh);
    return () => window.removeEventListener("piko:refresh", onPullRefresh);
  });

  function report(failure: unknown) {
    setError(
      failure instanceof UsageValidationError
        ? { field: failure.field, text: failure.message }
        : {
            field: "_form",
            text:
              failure instanceof Error
                ? failure.message
                : "Permintaan belum dapat diproses.",
          },
    );
  }

  async function refresh() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      const me = await api<User>("auth/me");
      setUser(me);
      if (!allowed(me)) {
        setItems([]);
        return;
      }
      setItems(await api<ItemRecord[]>("inventory/balances"));
      setStockLoaded(true);
      setFeedback((current) =>
        current?.text.includes("Daftar stok belum tersinkron; pencatatan dikunci")
          ? null
          : current,
      );
      try {
        setPending(readUsageRecovery(localStorage, me.user_id));
        setJournalBlocked(false);
      } catch {
        setJournalBlocked(true);
        throw new Error(
          "Catatan pemulihan lokal belum dapat dibaca. Jangan membuat operasi pengganti.",
        );
      }
    } catch (failure) {
      report(failure);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  function submitDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (blocked) return;
    setError(null);
    setFeedback(null);
    const data = new FormData(event.currentTarget);
    try {
      const item = items.find(
        (entry) =>
          entry.id === data.get("item_id") &&
          entry.is_active &&
          entry.quantity !== null,
      );
      const payload = validateUsagePayload({
        item_id: data.get("item_id"),
        quantity: data.get("quantity"),
        expected_unit: item?.base_unit,
        kind,
        reason,
        note: data.get("note"),
        source: kind === "SALE_FALLBACK" ? data.get("source") : null,
        reference: kind === "SALE_FALLBACK" ? data.get("reference") : null,
        window_start:
          kind === "SALE_FALLBACK" ? witaInput(data.get("window_start")) : null,
        window_end:
          kind === "SALE_FALLBACK" ? witaInput(data.get("window_end")) : null,
      });
      if (!item)
        throw new UsageValidationError(
          "item_id",
          isBarista
            ? "Select an active item with an opening balance."
            : "Pilih barang aktif yang sudah memiliki saldo awal.",
        );
      const nextOperation: UsageRecovery = {
        key: operationKey(),
        payload,
        name: item.name,
        sku: item.sku,
      };
      if (Number(payload.quantity) > Number(item.quantity)) {
        setOverStockPending(nextOperation);
        return;
      }
      setReview(nextOperation);
      setDialogOpen(true);
    } catch (failure) {
      report(failure);
    }
  }

  async function finishConfirmed(operation: UsageRecovery, result: UsageResult) {
    if (!user) throw new Error("Sesi belum siap.");
    try {
      removeUsageRecovery(localStorage, user.user_id, operation.key);
      setPending(readUsageRecovery(localStorage, user.user_id));
    } catch {
      setJournalBlocked(true);
      throw new Error(
        "Pemakaian sudah terkonfirmasi di server, tetapi catatan pemulihan lokal belum dapat dihapus. Periksa status operasi semula.",
      );
    }
    const successMsg = isBarista
      ? `Usage recorded. ${operation.name}: ${formatQuantity(operation.payload.quantity)} ${operation.payload.expected_unit}. Confirmed stock: ${formatQuantity(result.quantity)} ${operation.payload.expected_unit}.`
      : `Pemakaian tersimpan. ${operation.name}: ${formatQuantity(operation.payload.quantity)} ${operation.payload.expected_unit}. Saldo terkonfirmasi ${formatQuantity(result.quantity)} ${operation.payload.expected_unit} pada ${formatTime(result.committedAt)}.`;
    setFeedback({
      tone: "success",
      text: successMsg,
    });
    toast.success(
      isBarista
        ? `Usage recorded: ${operation.name} (${formatQuantity(operation.payload.quantity)} ${operation.payload.expected_unit})`
        : `${operation.name} (${formatQuantity(operation.payload.quantity)} ${operation.payload.expected_unit}) tercatat.`,
    );
    formRef.current?.reset();
    setSelectedItem("");
    setQtyValue("");
    setWastePhotoName(null);
    setKind("NON_SALE_USAGE");
    setReason("ROUTINE");
    setHistoryTick((t) => t + 1);
    try {
      setItems(await api<ItemRecord[]>("inventory/balances"));
    } catch {
      setItems((current) =>
        current.map((item) =>
          item.id === operation.payload.item_id
            ? { ...item, quantity: result.quantity }
            : item,
        ),
      );
      setJournalBlocked(true);
      setError(null);
      setFeedback({
        tone: "warning",
        text: isBarista
          ? `Usage recorded. ${operation.name}: ${formatQuantity(operation.payload.quantity)} ${operation.payload.expected_unit}. Stock ${formatQuantity(result.quantity)} ${operation.payload.expected_unit}. Stock list not synced; recording locked until Refresh succeeds.`
          : `Pemakaian tersimpan. ${operation.name}: ${formatQuantity(operation.payload.quantity)} ${operation.payload.expected_unit}. Saldo transaksi ${formatQuantity(result.quantity)} ${operation.payload.expected_unit}. Daftar stok belum tersinkron; pencatatan dikunci sampai Perbarui berhasil.`,
      });
    }
  }

  async function post(operation: UsageRecovery) {
    if (!user || inFlight.current || journalBlocked) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    setFeedback(null);
    let sent = false;
    let firstAttempt = false;
    try {
      try {
        firstAttempt = !readUsageRecovery(localStorage, user.user_id).some(
          (entry) => entry.key === operation.key,
        );
        persistUsageRecovery(localStorage, user.user_id, operation);
        setPending(readUsageRecovery(localStorage, user.user_id));
      } catch {
        setJournalBlocked(true);
        throw new Error(
          isBarista
            ? "Unable to save local recovery journal. Transaction was not sent; check browser storage before continuing."
            : "Catatan pemulihan lokal belum dapat disimpan. Transaksi belum dikirim; periksa penyimpanan browser sebelum melanjutkan.",
        );
      }
      setDialogOpen(false);
      setReview(null);
      sent = true;
      const result = readUsageResult(
        await api<unknown>(
          "inventory/usages",
          "POST",
          operation.payload,
          operation.key,
        ),
        operation.payload.item_id,
        operation.payload.expected_unit,
      );
      await finishConfirmed(operation, result);
    } catch (failure) {
      setDialogOpen(false);
      report(failure);
      if (sent && isRejectedUsageAttempt(failure, firstAttempt)) {
        try {
          removeUsageRecovery(localStorage, user.user_id, operation.key);
          setPending(readUsageRecovery(localStorage, user.user_id));
          setFeedback({
            tone: "warning",
            text: "Pemakaian ditolak tanpa perubahan stok. Periksa isian sebelum mengirim operasi baru.",
          });
        } catch {
          setJournalBlocked(true);
          setError({
            field: "_form",
            text: "Pemakaian ditolak, tetapi catatan pemulihan lokal belum dapat dihapus. Periksa penyimpanan browser sebelum melanjutkan.",
          });
        }
      } else if (sent) {
        setFeedback({
          tone: "warning",
          text: "Status penyimpanan belum diketahui atau pemulihan lokal belum selesai. Periksa status operasi yang sama; jangan membuat key baru.",
        });
      }
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  async function check(operation: UsageRecovery) {
    if (!user || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const result = await api<
        { status: "unknown" } | { status: "committed"; result: UsageResult }
      >("operations/usage/" + operation.key);
      if (result.status === "committed") {
        await finishConfirmed(
          operation,
          readUsageResult(
            result.result,
            operation.payload.item_id,
            operation.payload.expected_unit,
          ),
        );
      } else {
        setFeedback({
          tone: "warning",
          text: isBarista
            ? "Status unknown. Retry with the same operation after checking status; key and data are preserved."
            : "Status belum diketahui. Coba kembali dengan operasi yang sama setelah memeriksa status; key dan data tetap dipertahankan.",
        });
      }
    } catch (failure) {
      report(failure);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  function stepQty(delta: number) {
    const clean = (qtyValue || "0").trim().replace(",", ".");
    const currentNum = Number.parseFloat(clean);
    const base = Number.isNaN(currentNum) ? 0 : currentNum;
    const next = Math.max(1, base + delta);
    const formatted =
      currentItem?.base_unit === "pcs"
        ? String(Math.round(next))
        : String(Number(next.toFixed(6)));
    setQtyValue(formatted);
  }

  function handleBarcodeDetected(code: string) {
    const normalized = code.trim().toLowerCase();
    const match = usableItems.find(
      (i) => i.id.toLowerCase() === normalized || i.sku.toLowerCase() === normalized,
    );
    if (match) {
      setSelectedItem(match.id);
      setError(null);
    } else {
      setError({
        field: "item_id",
        text: isBarista
          ? `Item with code "${code}" not found or has no opening balance.`
          : `Barang dengan kode "${code}" tidak ditemukan atau belum memiliki saldo awal.`,
      });
    }
  }

  function attributes(field: Field) {
    return {
      id: fieldId(field),
      "aria-invalid": error?.field === field || undefined,
      "aria-describedby":
        error?.field === field ? fieldId(field) + "-error" : undefined,
    };
  }

  function fieldError(field: Field) {
    return error?.field === field ? (
      <p id={fieldId(field) + "-error"} className="m-0 text-xs font-medium text-danger">
        {error.text}
      </p>
    ) : null;
  }

  const formCard = (
    <>
      <form
        ref={formRef}
        onSubmit={submitDraft}
        aria-busy={busy}
        aria-describedby={error ? "usage-error" : undefined}
        className="space-y-3"
      >
        <fieldset
          disabled={blocked}
          className="grid min-w-0 grid-cols-1 gap-3 border-0 p-0"
        >
            {/* Combobox + Scan Barcode */}
            <div className="space-y-1.5">
              <label
                htmlFor={fieldId("item_id")}
                className="text-sm font-semibold text-foreground"
              >
                {isBarista ? "Item" : "Barang"}
              </label>
              <input type="hidden" name="item_id" value={selectedItem} />
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  id={fieldId("item_id")}
                  onClick={() => setItemPickerOpen((o) => !o)}
                  aria-expanded={itemPickerOpen}
                  aria-invalid={error?.field === "item_id" || undefined}
                  className="min-w-0 flex-1 justify-between text-left font-normal"
                >
                  <span className="truncate">
                    {currentItem
                      ? `${currentItem.name} (${currentItem.sku} · ${currentItem.base_unit})`
                      : isBarista
                        ? "Select or search item…"
                        : "Pilih atau cari barang…"}
                  </span>
                  <ChevronsUpDown aria-hidden="true" className="size-4 shrink-0 opacity-60" />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setScanOpen(true)}
                  aria-label="Scan Barcode"
                  className="shrink-0"
                >
                  <ScanLine aria-hidden="true" className="size-4" />
                  <span className="hidden sm:inline">Scan</span>
                </Button>
              </div>
              <UsageItemPickerDrawer
                open={itemPickerOpen}
                onOpenChange={setItemPickerOpen}
                items={usableItems}
                selectedId={selectedItem}
                isBarista={isBarista}
                formatQuantity={formatQuantity}
                onSelect={(id) => {
                  setSelectedItem(id);
                  setError(null);
                }}
              />
              {fieldError("item_id")}
            </div>

            {currentItem && (
              <div className="flex items-center justify-between px-1 text-xs">
                <span className="text-muted-foreground">
                  {isBarista ? "Current stock" : "Saldo saat ini"}
                </span>
                <strong className="tabular-nums text-foreground">
                  {formatQuantity(currentItem.quantity!)} {currentItem.base_unit}
                </strong>
              </div>
            )}

            {/* Radio Cards for Kind (3-column horizontal FieldSet) */}
            <FieldSet className="gap-1.5">
              <span className="text-sm font-semibold text-foreground">
                {isBarista ? "Usage Type" : "Jenis Pemakaian"}
              </span>
              <div
                className="grid grid-cols-3 gap-2"
                role="radiogroup"
                aria-label={isBarista ? "Usage type" : "Jenis pemakaian"}
              >
                {kindOptions.map((opt) => {
                  const selected = kind === opt.value;
                  const Icon = opt.icon;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      data-slot="kind-card"
                      role="radio"
                      aria-checked={selected}
                      aria-label={isBarista ? opt.enAriaLabel : opt.ariaLabel}
                      onClick={() => {
                        setKind(opt.value);
                        setReason(opt.value === "WASTE" ? "" : "ROUTINE");
                      }}
                      className={cn(
                        "flex h-12 flex-col items-center justify-center gap-1 rounded-xl border px-2 py-1.5 text-center transition-all duration-150 ease-out active:scale-[0.97]",
                        selected
                          ? "border-primary bg-primary-soft text-primary"
                          : "border-border bg-background text-foreground hover:bg-muted",
                      )}
                    >
                      <Icon aria-hidden="true" className="size-4 shrink-0" />
                      <span className="text-xs font-medium leading-none">
                        {isBarista ? opt.enShortLabel : opt.shortLabel}
                      </span>
                    </button>
                  );
                })}
              </div>
              {fieldError("kind")}
            </FieldSet>

            {/* Waste Reason 2x2 Grid + Custom Photo Evidence */}
            <Collapsible open={kind === "WASTE"}>
              <CollapsibleContent className="space-y-3 animate-piko-fade-up motion-reduce:animate-none">
                <div className="space-y-1.5">
                  <span className="text-sm font-semibold text-foreground">
                    {isBarista ? "Waste Reason" : "Alasan Waste"}
                  </span>
                  <div
                    className="grid grid-cols-2 gap-2"
                    role="radiogroup"
                    aria-label={isBarista ? "Waste reason" : "Alasan waste"}
                  >
                    {wasteReasons.map((opt) => {
                      const selected = reason === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          data-slot="reason-pill"
                          role="radio"
                          aria-checked={selected}
                          onClick={() => setReason(opt.value)}
                          className={cn(
                            "flex h-9 items-center justify-center rounded-lg border px-3 text-center text-xs font-medium whitespace-nowrap transition-all duration-150 ease-out active:scale-[0.97]",
                            selected
                              ? "border-warning bg-warning-soft text-warning"
                              : "border-border bg-background text-foreground hover:bg-muted",
                          )}
                        >
                          {isBarista ? opt.enLabel : opt.label}
                        </button>
                      );
                    })}
                  </div>
                  {fieldError("reason")}
                </div>

                <Field>
                  <FieldLabel htmlFor="usage-waste-photo">
                    {isBarista ? "Attach Photo" : "Foto Bukti"}
                  </FieldLabel>
                  {wastePhotoName ? (
                    <Item variant="outline" size="sm" className="rounded-lg bg-canvas px-3 py-2">
                      <Camera aria-hidden="true" className="size-4 text-primary" />
                      <ItemContent>
                        <ItemTitle className="truncate text-xs">{wastePhotoName}</ItemTitle>
                        <ItemDescription className="text-[11px]">
                          {isBarista ? "Photo selected" : "Foto terpilih"}
                        </ItemDescription>
                      </ItemContent>
                      <ItemActions>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={isBarista ? "Remove photo" : "Hapus foto bukti"}
                          onClick={() => setWastePhotoName(null)}
                        >
                          <X aria-hidden="true" className="size-4" />
                        </Button>
                      </ItemActions>
                    </Item>
                  ) : (
                    <div>
                      <input
                        id="usage-waste-photo"
                        type="file"
                        accept="image/*"
                        className="sr-only"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          setWastePhotoName(file ? file.name : null);
                        }}
                      />
                      <label
                        htmlFor="usage-waste-photo"
                        className="inline-flex h-9 w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-background px-3 text-center text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground"
                      >
                        <Camera aria-hidden="true" className="size-4" />
                        <span>{isBarista ? "Choose Photo" : "Pilih Foto"}</span>
                      </label>
                    </div>
                  )}
                </Field>
              </CollapsibleContent>
            </Collapsible>
            {kind !== "WASTE" && <input type="hidden" name="reason" value={reason} />}

            {/* Qty Input + Quick Stepper for pcs */}
            <div className="space-y-1.5">
              <label
                htmlFor={fieldId("quantity")}
                className="text-sm font-semibold text-foreground"
              >
                {isBarista ? "Usage Quantity" : "Jumlah pemakaian"}
              </label>
              <div className="flex w-full items-center gap-2">
                <Input
                  name="quantity"
                  inputMode="decimal"
                  value={qtyValue}
                  onChange={(e) => setQtyValue(e.target.value)}
                  placeholder={currentItem?.base_unit ?? "0"}
                  required
                  className="h-9 min-h-9 max-md:min-h-9 min-w-0 flex-1 py-0 text-center text-xs max-md:text-xs tabular-nums"
                  {...attributes("quantity")}
                  aria-describedby={
                    error?.field === "quantity" ? "usage-quantity-error" : undefined
                  }
                />
                <div className="flex shrink-0 items-center gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => stepQty(1)}
                    className="h-9 px-3 tabular-nums"
                  >
                    <Plus aria-hidden="true" className="size-3.5" />1
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => stepQty(5)}
                    className="h-9 px-3 tabular-nums"
                  >
                    <Plus aria-hidden="true" className="size-3.5" />5
                  </Button>
                </div>
              </div>
              {fieldError("quantity")}
            </div>

            <label className="grid gap-1.5 text-sm font-semibold text-foreground">
              {isBarista ? "Note" : "Catatan"}
              <textarea
                name="note"
                rows={2}
                maxLength={2000}
                required={noteRequired}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-base md:text-sm"
                {...attributes("note")}
              />
              {fieldError("note")}
            </label>

            {kind === "SALE_FALLBACK" && (
              <div className="grid gap-3 rounded-xl border border-info/30 bg-info-soft p-3.5 animate-piko-fade-up motion-reduce:animate-none">
                <h3 className="m-0 text-sm font-semibold text-info">
                  {isBarista ? "Manual Sale Source (WITA)" : "Sumber penjualan manual (WITA)"}
                </h3>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="grid gap-1 text-xs font-semibold">
                    {isBarista ? "Sale Source" : "Sumber penjualan"}
                    <Input name="source" required maxLength={160} {...attributes("source")} />
                    {fieldError("source")}
                  </label>
                  <label className="grid gap-1 text-xs font-semibold">
                    {isBarista ? "Reference" : "Referensi"}
                    <Input name="reference" required maxLength={160} {...attributes("reference")} />
                    {fieldError("reference")}
                  </label>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="grid gap-1 text-xs font-semibold">
                    {isBarista ? "Sale Start" : "Awal penjualan"}
                    <Input
                      name="window_start"
                      type="datetime-local"
                      step={60}
                      required
                      {...attributes("window_start")}
                    />
                    {fieldError("window_start")}
                  </label>
                  <label className="grid gap-1 text-xs font-semibold">
                    {isBarista ? "Sale End" : "Akhir penjualan"}
                    <Input
                      name="window_end"
                      type="datetime-local"
                      step={60}
                      required
                      {...attributes("window_end")}
                    />
                    {fieldError("window_end")}
                  </label>
                </div>
              </div>
            )}

            <div className="pt-1">
              <Button
                ref={reviewButton}
                type="submit"
                size="lg"
                disabled={blocked || usableItems.length === 0}
                className="h-10 w-full"
              >
                {busy ? (
                  <Spinner className="size-4" />
                ) : (
                  <ClipboardCheck aria-hidden="true" className="size-4" />
                )}
                {busy
                  ? isBarista
                    ? "Processing…"
                    : "Memproses…"
                  : isBarista
                    ? "Record Usage"
                    : "Tinjau pemakaian"}
                {!busy && <ArrowRight aria-hidden="true" className="size-4" />}
              </Button>
            </div>
          </fieldset>
        </form>

        {usableItems.length === 0 && (
          <div className="mt-4">
            <EmptyState title={isBarista ? "No items ready" : "Belum ada barang siap dicatat"}>
              {isBarista
                ? "Management needs to set up active items and opening balances first."
                : "Management perlu menyiapkan barang aktif dan saldo awal terlebih dahulu."}
            </EmptyState>
          </div>
        )}
    </>
  );

  return (
    <>
      <div className="mx-auto max-w-xl space-y-4 lg:max-w-none">

        {error && (
          <Feedback id="usage-error" tone="danger">
            {error.text}
            {error.field !== "_form" && (
              <a className="ml-1 underline" href={"#" + fieldId(error.field)}>
                {isBarista ? "Fix" : "Perbaiki"} {fieldLabels[error.field]?.toLowerCase()}.
              </a>
            )}
          </Feedback>
        )}
        {feedback && <Feedback tone={feedback.tone}>{feedback.text}</Feedback>}

        {allowed(user) && (
          <UsageRecoveryBanner
            pending={pending}
            busy={busy}
            loading={loading}
            journalBlocked={journalBlocked}
            isBarista={isBarista}
            formatQuantity={formatQuantity}
            onCheck={(operation) => void check(operation)}
            onRetry={(operation) => void post(operation)}
          />
        )}

        {loading ? (
          <UsageSkeleton />
        ) : !user ? (
          <Card className="space-y-3">
            <CardTitle>Akses belum tersedia</CardTitle>
            <p className="m-0 text-sm text-muted-foreground">
              Masuk dengan akun aktif untuk mencatat pemakaian.
            </p>
            <Button asChild variant="outline">
              <Link href="/login">Masuk ke Piko</Link>
            </Button>
          </Card>
        ) : !allowed(user) ? (
          <AccessDenied />
        ) : !stockLoaded ? (
          <Card className="space-y-3">
            <CardTitle>{isBarista ? "Stock data unavailable" : "Data stok belum tersedia"}</CardTitle>
            <p className="m-0 text-sm text-muted-foreground">
              {isBarista
                ? "Recording is paused until item data loads successfully."
                : "Pencatatan ditahan sampai data barang berhasil dimuat."}
            </p>
            <Button type="button" variant="outline" onClick={() => void refresh()} disabled={busy}>
              {isBarista ? "Retry" : "Coba lagi"}
            </Button>
          </Card>
        ) : (
          <>
            {journalBlocked && (
              <Feedback tone="warning">
                Status lokal atau data stok belum tersinkron. Tarik layar ke bawah untuk menyegarkan sebelum melanjutkan.
              </Feedback>
            )}

            <div className="lg:grid lg:grid-cols-12 lg:items-start lg:gap-4">
              <div className="lg:col-span-5 lg:rounded-xl lg:border lg:border-border lg:bg-card lg:p-4">
                {formCard}
              </div>
              <div className="hidden lg:block lg:col-span-7">
                <UsageTodayHistoryPanel
                  refreshTick={historyTick}
                  isBarista={isBarista}
                  formatQuantity={formatQuantity}
                />
              </div>
            </div>
          </>
        )}
      </div>

      <BarcodeScanDialog
        open={scanOpen}
        onOpenChange={setScanOpen}
        onCodeDetected={handleBarcodeDetected}
        language={isBarista ? "en" : "id"}
        autoStartCamera
      />

      <UsageReviewDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        review={review}
        busy={busy}
        hasPending={pending.length > 0}
        isBarista={isBarista}
        reviewTitleRef={reviewTitle}
        reviewButtonRef={reviewButton}
        formatQuantity={formatQuantity}
        onConfirm={(operation) => void post(operation)}
      />

      <AlertDialog
        open={Boolean(overStockPending)}
        onOpenChange={(open) => {
          if (!open) setOverStockPending(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {isBarista ? "Quantity exceeds available stock" : "Jumlah melebihi saldo sistem"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {overStockPending &&
                (isBarista
                  ? `You entered ${formatQuantity(overStockPending.payload.quantity)} ${overStockPending.payload.expected_unit} for ${overStockPending.name}, which exceeds current system stock. Continue to review?`
                  : `Anda mencatat ${formatQuantity(overStockPending.payload.quantity)} ${overStockPending.payload.expected_unit} untuk ${overStockPending.name}, melebihi saldo tercatat saat ini. Lanjutkan ke peninjauan?`)}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setOverStockPending(null)}>
              {isBarista ? "Edit Quantity" : "Ubah Jumlah"}
            </AlertDialogCancel>
            <AlertDialogAction
              variant="default"
              onClick={() => {
                if (overStockPending) {
                  setReview(overStockPending);
                  setOverStockPending(null);
                  setDialogOpen(true);
                }
              }}
            >
              {isBarista ? "Continue to Review" : "Lanjutkan Tinjau"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
