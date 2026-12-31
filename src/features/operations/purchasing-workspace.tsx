"use client";
import { operationKey } from "@/lib/operation-key";
import { useCallback, useEffect, useMemo, useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  Camera,
  Check,
  CheckCheck,
  CircleDollarSign,
  PackageCheck,
  Plus,
  Printer,
  Search,
  Send,
  Truck,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Select } from "@/components/ui/select";
import { PurchasingSkeleton } from "@/components/ui/workspace-skeletons";
import { Spinner } from "@/components/ui/spinner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { AccessDenied, EmptyState, Feedback } from "@/components/ui/feedback";
import { api, ClientError, getCachedApi, invalidateApiCache } from "@/lib/client-api";
import { formatCurrency, formatDecimal, formatUnitCost } from "@/lib/format-amount";
import type { BaseUnit, Profile } from "@/features/inventory/domain";
import { isRejectedPurchaseAttempt } from "./purchase-recovery";
import {
  purchasingCapabilities,
  qtyMicros,
  validateCloseRemainder,
  validatePurchase,
  validateReceiving,
  validateValuationCorrection,
} from "./purchase-domain";

type User = Profile & { user_id: string; display_name: string };
type RequestLine = {
  id: string;
  item_id: string;
  name: string;
  sku: string;
  base_unit: BaseUnit;
  quantity: string;
  decision: "pending" | "buy" | "not_bought";
};
type Request = {
  id: string;
  notes: string | null;
  requested_by: string;
  requested_at: string;
  status: string;
  lines: RequestLine[];
};
type PurchaseLine = {
  id: string;
  request_line_id: string;
  item_id: string;
  sku: string;
  name: string;
  base_unit: BaseUnit;
  ordered_qty: string;
  received_qty: string;
  remaining_qty: string;
  unit_price?: string | null;
  received_costs?: Array<{
    quantity: string;
    unit_cost?: string | null;
    received_at: string;
    received_by?: string;
  }>;
  receipts?: Array<{ quantity: string; received_at: string; received_by: string }>;
  remaining_closed: boolean;
  revision: number;
  closed_reason?: string | null;
};
type Purchase = {
  id: string;
  supplier: string | null;
  reference_no: string | null;
  notes: string | null;
  created_by: string;
  created_at: string;
  revision: number;
  status: "processing" | "partially_received" | "received";
  lines: PurchaseLine[];
};
type Page<T> = { rows: T[]; total: number };
type RecoveryItem = {
  movement_id: string;
  item_id: string;
  sku: string;
  name: string;
  base_unit: BaseUnit;
  quantity: string;
  posted_at: string;
  valuation_revision: number;
  cost_is_complete: boolean;
  supplier: string | null;
  purchase_id: string;
};
type DraftLine = {
  request_line_id: string;
  quantity: string;
  expected_unit: BaseUnit;
  unit_price: string;
};
type Review = {
  kind: "purchase" | "receiving" | "close" | "valuation";
  payload: unknown;
  title: string;
  description: string;
};

const statusLabelId = {
  processing: "Menunggu penerimaan",
  partially_received: "Diterima sebagian",
  received: "Selesai",
} as const;
const statusLabelEn = {
  processing: "Pending",
  partially_received: "Partial",
  received: "Completed",
} as const;
const statusTone = {
  processing: "warning",
  partially_received: "info",
  received: "success",
} as const;
const journalKey = (userId: string) => `piko:purchasing:${userId}`;

function displayQty(value: string, unit: string) {
  return `${formatDecimal(value)} ${unit}`;
}

function formatMicros(value: bigint) {
  const whole = value / 1_000_000n;
  const fraction = (value % 1_000_000n).toString().padStart(6, "0").replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : `${whole}`;
}

function parseScaledInt(raw: string, scale: number): bigint | null {
  const clean = raw.trim().replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(clean)) return null;
  const [whole, frac = ""] = clean.split(".");
  if (frac.length > scale) return null;
  return BigInt(whole + frac.padEnd(scale, "0"));
}

function computeLineTotalIdr(qtyStr: string, priceStr: string): string | null {
  const q = parseScaledInt(qtyStr, 6);
  const p = parseScaledInt(priceStr, 6);
  if (q === null || p === null) return null;
  // (q * 1e6) * (p * 1e6) / 1e12 -> rounded to 2 decimal places
  const scaled = q * p;
  const whole = scaled / 1_000_000_000_000n;
  const rem = (scaled % 1_000_000_000_000n) / 10_000_000_000n;
  return rem > 0n ? `${whole}.${rem.toString().padStart(2, "0")}` : `${whole}`;
}

function sumOrderValue(lines: Array<{ qty: string; price?: string | null }>): string | null {
  let total = 0n;
  let hasAny = false;
  for (const line of lines) {
    if (!line.price) continue;
    const q = parseScaledInt(line.qty, 6);
    const p = parseScaledInt(line.price, 6);
    if (q === null || p === null) continue;
    hasAny = true;
    total += q * p;
  }
  if (!hasAny) return null;
  const whole = total / 1_000_000_000_000n;
  const rem = (total % 1_000_000_000_000n) / 10_000_000_000n;
  return rem > 0n ? `${whole}.${rem.toString().padStart(2, "0")}` : `${whole}`;
}

function idemKey() {
  return operationKey();
}

async function allPages<T>(path: string): Promise<T[]> {
  const rows: T[] = [];
  let total = 1;
  while (rows.length < total) {
    const page = await api<Page<T>>(`${path}?offset=${rows.length}&limit=100`);
    total = page.total;
    if (!page.rows.length && rows.length < total)
      throw new Error("Daftar belum lengkap. Muat ulang sebelum melanjutkan.");
    rows.push(...page.rows);
  }
  return rows;
}

function readJournal(userId: string) {
  const raw = localStorage.getItem(journalKey(userId));
  if (!raw) return null;
  const data = JSON.parse(raw) as {
    key: string;
    kind: "purchase" | "receiving" | "close" | "valuation";
    payload: unknown;
  };
  if (
    !data ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      data.key,
    ) ||
    !data.payload ||
    !["purchase", "receiving", "close", "valuation"].includes(data.kind)
  )
    throw new Error("Jurnal pembelian tidak valid. Periksa status sebelum melanjutkan.");
  const canonical =
    data.kind === "purchase"
      ? validatePurchase(data.payload)
      : data.kind === "receiving"
        ? validateReceiving(data.payload)
        : data.kind === "close"
          ? validateCloseRemainder(data.payload)
          : validateValuationCorrection(data.payload);
  if (JSON.stringify(canonical) !== JSON.stringify(data.payload))
    throw new Error(
      "Jurnal operasi bukan payload kanonis. Jangan mengirim ulang payload yang berubah.",
    );
  return data;
}

function RecoveryRow({
  item,
  disabled,
  onVerify,
}: {
  item: RecoveryItem;
  disabled: boolean;
  onVerify: (item: RecoveryItem, cost: string, reason: string) => void;
}) {
  const [cost, setCost] = useState("");
  const [reason, setReason] = useState("");
  return (
    <li className="grid min-w-0 gap-3 rounded-xl border border-border bg-canvas p-3 sm:grid-cols-[minmax(0,1fr)_minmax(130px,180px)_minmax(150px,1fr)_auto]">
      <div className="min-w-0">
        <strong className="block break-words text-sm">{item.name}</strong>
        <span className="text-xs text-muted-foreground tabular-nums">
          {item.sku} · {displayQty(item.quantity, item.base_unit)} ·{" "}
          {item.supplier ?? "Pemasok tidak dicatat"}
        </span>
        <span className="block text-xs text-muted-foreground">
          Diterima{" "}
          {new Date(item.posted_at).toLocaleString("id-ID", { timeZone: "Asia/Makassar" })}{" "}
          WITA · {item.cost_is_complete ? "biaya lengkap" : "biaya belum lengkap"}
        </span>
      </div>
      <label className="grid gap-1 text-xs font-semibold">
        Biaya terverifikasi · IDR / {item.base_unit}
        <Input
          aria-label={`Biaya terverifikasi ${item.name}`}
          inputMode="decimal"
          value={cost}
          onChange={(e) => setCost(e.target.value)}
          className="tabular-nums"
        />
      </label>
      <label className="grid gap-1 text-xs font-semibold">
        Alasan & bukti
        <Input
          aria-label={`Alasan biaya ${item.name}`}
          maxLength={2000}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </label>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="self-end"
        disabled={disabled || !cost.trim() || !reason.trim()}
        onClick={() => onVerify(item, cost, reason)}
      >
        Tinjau verifikasi
      </Button>
    </li>
  );
}

function readCachedPages<T>(path: string): T[] | undefined {
  const rows: T[] = [];
  let total = 1;
  while (rows.length < total) {
    const page = getCachedApi<Page<T>>(`${path}?offset=${rows.length}&limit=100`);
    if (!page) return undefined;
    total = page.total;
    if (!page.rows.length && rows.length < total) return undefined;
    rows.push(...page.rows);
  }
  return rows;
}

export default function PurchasingWorkspace() {
  const router = useRouter();
  const initialUser = getCachedApi<User>("auth/me") ?? null;
  const initialAccess = initialUser ? purchasingCapabilities(initialUser.role) : null;
  const initialRequests = initialAccess?.procure ? readCachedPages<Request>("purchase-requests") : [];
  const initialPurchases = initialAccess && (initialAccess.procure || initialAccess.receive)
    ? readCachedPages<Purchase>("purchases")
    : [];
  const initialRecoveries = initialAccess?.verifyCosts
    ? readCachedPages<RecoveryItem>("valuation/recoveries")
    : [];
  const hasWarmCache = Boolean(
    initialUser &&
      initialRequests !== undefined &&
      initialPurchases !== undefined &&
      initialRecoveries !== undefined,
  );

  const [user, setUser] = useState<User | null>(initialUser);
  const [requests, setRequests] = useState<Request[]>(() => initialRequests ?? []);
  const [purchases, setPurchases] = useState<Purchase[]>(() => initialPurchases ?? []);
  const [recoveries, setRecoveries] = useState<RecoveryItem[]>(() => initialRecoveries ?? []);
  const [loading, setLoading] = useState(!hasWarmCache);
  const [busy, setBusy] = useState(false);
  const [syncBlocked, setSyncBlocked] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [fieldError, setFieldError] = useState<{ id: string; message: string } | null>(null);
  const [requestId, setRequestId] = useState("");
  const [supplier, setSupplier] = useState("");
  const [reference, setReference] = useState("");
  const [draft, setDraft] = useState<DraftLine[]>([]);
  const [receiving, setReceiving] = useState<Record<string, string>>({});
  const [lineConditions, setLineConditions] = useState<Record<string, "Baik" | "Kurang" | "Rusak">>({});
  const [receiptPhotoName, setReceiptPhotoName] = useState<string | null>(null);
  const [bulkReceiveConfirmOpen, setBulkReceiveConfirmOpen] = useState(false);
  const [overReason, setOverReason] = useState("");
  const [closeReason, setCloseReason] = useState<Record<string, string>>({});
  const [review, setReview] = useState<Review | null>(null);
  const [journal, setJournal] = useState<ReturnType<typeof readJournal>>(null);
  const [journalBlocked, setJournalBlocked] = useState(false);
  const [activeTab, setActiveTab] = useState<"receiving" | "po" | null>(null);
  const [baristaTab, setBaristaTab] = useState<"to_receive" | "history">("to_receive");
  const [receiveSearch, setReceiveSearch] = useState("");
  const [poItemSearch, setPoItemSearch] = useState("");
  const [poListSearch, setPoListSearch] = useState("");
  const [selectedPoId, setSelectedPoId] = useState<string | null>(null);
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 767px)");
    const update = () => setIsMobile(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (fieldError) document.getElementById(fieldError.id)?.focus();
    else if (error) document.getElementById("purchase-error")?.focus();
  }, [error, fieldError]);

  const role = user?.role;
  const isBarista = role === "barista";
  const isPurchaser = role === "purchaser";
  const capabilities = role ? purchasingCapabilities(role) : null;
  const resolvedTab = activeTab ?? (role === "barista" ? "receiving" : "po");

  function canOperate(kind: Review["kind"]) {
    return kind === "purchase"
      ? capabilities?.procure === true
      : kind === "receiving"
        ? capabilities?.receive === true
        : kind === "close"
          ? capabilities?.closeRemainder === true
          : capabilities?.verifyCosts === true;
  }

  const refresh = useCallback(async () => {
    const me = await api<User>("auth/me");
    setUser(me);
    const access = purchasingCapabilities(me.role);
    if (!access.procure && !access.receive) {
      setLoading(false);
      return;
    }
    try {
      setJournal(readJournal(me.user_id));
      setJournalBlocked(false);
    } catch (e) {
      setJournalBlocked(true);
      setError(e instanceof Error ? e.message : "Jurnal lokal tidak dapat dibaca.");
    }
    const [requestRows, purchaseRows, recoveryRows] = await Promise.all([
      access.procure ? allPages<Request>("purchase-requests") : Promise.resolve([]),
      allPages<Purchase>("purchases"),
      access.verifyCosts ? allPages<RecoveryItem>("valuation/recoveries") : Promise.resolve([]),
    ]);
    setRequests(requestRows);
    setPurchases(purchaseRows);
    setRecoveries(recoveryRows);
    setSyncBlocked(false);
    setLoading(false);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void refresh().catch((e) => {
        if (e instanceof ClientError && e.status === 401) router.replace("/login");
        setError(e instanceof Error ? e.message : "Data pembelian belum tersedia.");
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
      const task = refresh().catch((e) => {
        setError(e instanceof Error ? e.message : "Data pembelian belum tersedia.");
      });
      register?.(task);
    }
    window.addEventListener("piko:refresh", handlePullRefresh);
    return () => window.removeEventListener("piko:refresh", handlePullRefresh);
  }, [refresh]);

  const orderedLineIds = new Set(
    purchases.flatMap((purchase) => purchase.lines.map((line) => line.request_line_id)),
  );
  const availableRequests = requests
    .map((request) => ({
      ...request,
      lines: request.lines.filter(
        (line) => line.decision === "buy" && !orderedLineIds.has(line.id),
      ),
    }))
    .filter((request) => request.lines.length > 0);
  const selectedRequest = availableRequests.find((request) => request.id === requestId);

  const receivablePurchases = useMemo(
    () =>
      purchases.filter((p) =>
        p.lines.some((l) => !l.remaining_closed && qtyMicros(l.remaining_qty, l.base_unit) > 0n),
      ),
    [purchases],
  );

  const selectedPo = purchases.find((p) => p.id === selectedPoId) ?? null;

  const draftTotalIdr = useMemo(
    () => sumOrderValue(draft.map((d) => ({ qty: d.quantity, price: d.unit_price }))),
    [draft],
  );

  function changeLine(line: RequestLine, patch: Partial<DraftLine>) {
    setDraft((current) =>
      current.map((row) => (row.request_line_id === line.id ? { ...row, ...patch } : row)),
    );
  }

  function addLine(line: RequestLine) {
    setDraft((current) =>
      current.some((row) => row.request_line_id === line.id)
        ? current
        : [
            ...current,
            {
              request_line_id: line.id,
              quantity: line.quantity,
              expected_unit: line.base_unit,
              unit_price: "",
            },
          ],
    );
  }

  function overReceiving(purchase: Purchase) {
    return purchase.lines.some((line) => {
      try {
        return (
          qtyMicros(receiving[line.id] || "0", line.base_unit) >
          qtyMicros(line.remaining_qty, line.base_unit)
        );
      } catch {
        return false;
      }
    });
  }

  function beginPurchase(event: React.FormEvent) {
    if (!capabilities?.procure) return;
    event.preventDefault();
    setError("");
    setNotice("");
    setFieldError(null);
    try {
      for (const line of draft) {
        try {
          if (qtyMicros(line.quantity, line.expected_unit) === 0n)
            throw new Error("Jumlah pembelian harus lebih dari nol.");
        } catch (e) {
          setFieldError({
            id: `purchase-${line.request_line_id}`,
            message: e instanceof Error ? e.message : "Jumlah tidak sah.",
          });
          throw e;
        }
      }
      const payload = validatePurchase({
        request_id: requestId,
        supplier: supplier || null,
        reference_no: reference || null,
        notes: null,
        lines: draft.map((line) => ({ ...line, unit_price: line.unit_price || null })),
      });
      setReview({
        kind: "purchase",
        payload,
        title: "Tinjau pesanan",
        description:
          "Hanya line bertanda dibeli yang masuk ke pesanan. Harga yang diketahui menjadi dasar valuasi saat penerimaan.",
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Periksa line pesanan.");
    }
  }

  function beginReceiving(purchase: Purchase) {
    if (!capabilities?.receive) return;
    setError("");
    setNotice("");
    setFieldError(null);
    try {
      const lines: {
        purchase_line_id: string;
        revision: number;
        quantity: string;
        expected_unit: BaseUnit;
      }[] = [];
      for (const line of purchase.lines) {
        const raw = receiving[line.id];
        if (!raw?.trim()) continue;
        try {
          if (qtyMicros(raw, line.base_unit) === 0n)
            throw new Error("Jumlah penerimaan harus lebih dari nol.");
        } catch (e) {
          setFieldError({
            id: `receiving-${line.id}`,
            message: e instanceof Error ? e.message : "Jumlah tidak sah.",
          });
          throw e;
        }
        lines.push({
          purchase_line_id: line.id,
          revision: line.revision,
          quantity: raw,
          expected_unit: line.base_unit,
        });
      }
      if (role !== "management" && overReceiving(purchase))
        throw new Error(
          role === "barista"
            ? "Quantity exceeds remaining order. Reduce quantity or ask Management to review over-receiving."
            : "Jumlah melebihi sisa pesanan. Kurangi jumlah atau minta Management meninjau over-receiving.",
        );
      const payload = validateReceiving({
        purchase_id: purchase.id,
        lines,
        over_receive_reason: overReceiving(purchase) ? overReason || null : null,
      });
      setReview({
        kind: "receiving",
        payload,
        title: role === "barista" ? "Review Receiving" : "Tinjau penerimaan",
        description:
          role === "barista"
            ? "Only entered quantities will be posted. Remaining order stays active."
            : "Hanya jumlah yang dipilih akan diposting. Sisa pesanan tetap aktif; stok diposting atomik.",
      });
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : role === "barista"
            ? "Check receiving quantities."
            : "Periksa jumlah penerimaan.",
      );
    }
  }

  async function commit(
    operation: Review,
    existing?: {
      key: string;
      kind: "purchase" | "receiving" | "close" | "valuation";
      payload: unknown;
    },
  ) {
    if (!user || !canOperate(operation.kind)) return;
    setBusy(true);
    setError("");
    setNotice("");
    const record = existing ?? { key: idemKey(), kind: operation.kind, payload: operation.payload };
    let firstAttempt = false;
    try {
      const prior = readJournal(user.user_id);
      const encoded = JSON.stringify(record);
      if (prior && JSON.stringify(prior) !== encoded)
        throw new Error(
          "Operasi sebelumnya masih perlu dipastikan. Muat ulang sebelum melanjutkan.",
        );
      firstAttempt = !existing && !prior;
      localStorage.setItem(journalKey(user.user_id), encoded);
      if (localStorage.getItem(journalKey(user.user_id)) !== encoded)
        throw new Error("Jurnal pemulihan lokal belum tersimpan.");
      setJournal(record);
    } catch (e) {
      setJournalBlocked(true);
      setError(
        e instanceof Error ? e.message : "Operasi belum dikirim karena jurnal gagal disimpan.",
      );
      setBusy(false);
      return;
    }
    const path =
      record.kind === "purchase"
        ? "purchases"
        : record.kind === "receiving"
          ? "purchases/receivings"
          : record.kind === "valuation"
            ? "valuation/corrections"
            : "purchases/remainders/close";
    try {
      await api(path, "POST", record.payload, record.key);
      localStorage.removeItem(journalKey(user.user_id));
      if (localStorage.getItem(journalKey(user.user_id)) !== null)
        throw new Error("Jurnal lokal belum terhapus. Periksa penyimpanan sebelum melanjutkan.");
      setJournal(null);
      setReview(null);
      setSelectedPoId(null);
      setNotice(
        record.kind === "purchase"
          ? "Pesanan tersimpan."
          : record.kind === "receiving"
            ? role === "barista"
              ? "Receipt posted and recorded."
              : "Penerimaan terposting dan tercatat."
            : record.kind === "valuation"
              ? "Biaya terverifikasi dan valuasi direkonsiliasi."
              : "Sisa penerimaan ditutup dan disetujui.",
      );
      setDraft([]);
      setReceiving({});
      setOverReason("");
      setSyncBlocked(true);
      setLoading(true);
      await refresh().catch(() => {
        setLoading(false);
        setError(
          role === "barista"
            ? "Operation recorded, but data sync failed. Stock actions locked; refresh before continuing."
            : "Operasi sudah tercatat, tetapi sinkronisasi data gagal. Aksi stok dikunci; muat ulang sebelum melanjutkan.",
        );
      });
    } catch (e) {
      setReview(null);
      if (isRejectedPurchaseAttempt(e, firstAttempt)) {
        try {
          localStorage.removeItem(journalKey(user.user_id));
          if (localStorage.getItem(journalKey(user.user_id)) !== null)
            throw new Error("Jurnal belum terhapus.");
          setJournal(null);
        } catch {
          setJournalBlocked(true);
          setError(
            "Operasi ditolak, tetapi jurnal lokal belum dapat dihapus. Muat ulang untuk memeriksa penyimpanan.",
          );
          return;
        }
        setError(e instanceof Error ? e.message : "Operasi ditolak.");
        await refresh().catch(() =>
          setError("Operasi ditolak. Muat ulang data sebelum melanjutkan."),
        );
      } else {
        setError(
          `${e instanceof Error ? e.message : "Hasil operasi belum diketahui."} Periksa status lalu kirim ulang hanya dengan key dan isi yang sama.`,
        );
      }
    } finally {
      setBusy(false);
    }
  }

  async function retryJournal() {
    if (journal && canOperate(journal.kind))
      await commit(
        { kind: journal.kind, payload: journal.payload, title: "", description: "" },
        journal,
      );
  }

  async function closeRemainder(line: PurchaseLine) {
    setError("");
    setNotice("");
    try {
      const payload = validateCloseRemainder({
        purchase_line_id: line.id,
        revision: line.revision,
        reason: closeReason[line.id],
      });
      setReview({
        kind: "close",
        payload,
        title: "Tutup sisa pesanan",
        description:
          "Stok yang sudah diterima tetap tercatat. Penutupan sisa disetujui Management dan diaudit.",
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Alasan penutupan wajib diisi.");
    }
  }

  function beginValuationCorrection(
    item: RecoveryItem,
    newUnitCost: string,
    reason: string,
  ) {
    setError("");
    setNotice("");
    try {
      const payload = validateValuationCorrection({
        movement_id: item.movement_id,
        revision: item.valuation_revision,
        new_unit_cost: newUnitCost,
        reason,
      });
      setReview({
        kind: "valuation",
        payload,
        title: "Verifikasi biaya penerimaan",
        description:
          "Biaya terverifikasi ditambahkan ke audit dan valuasi direkonsiliasi kronologis.",
      });
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Periksa biaya dan alasan verifikasi.",
      );
    }
  }

  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent("piko:shell-meta", {
        detail: { pendingReceivingsCount: receivablePurchases.length },
      }),
    );
  }, [receivablePurchases.length]);

  if (role && !capabilities?.procure && !capabilities?.receive) {
    return <AccessDenied />;
  }

  const statusLabel = isBarista ? statusLabelEn : statusLabelId;
  const normalizedReceiveSearch = receiveSearch.trim().toLowerCase();
  const matchesReceiveSearch = (po: Purchase) => {
    if (!normalizedReceiveSearch) return true;
    return (
      po.id.toLowerCase().includes(normalizedReceiveSearch) ||
      (po.supplier ?? "").toLowerCase().includes(normalizedReceiveSearch) ||
      (po.reference_no ?? "").toLowerCase().includes(normalizedReceiveSearch) ||
      po.lines.some(
        (l) =>
          l.name.toLowerCase().includes(normalizedReceiveSearch) ||
          l.sku.toLowerCase().includes(normalizedReceiveSearch),
      )
    );
  };
  const filteredReceivablePurchases = receivablePurchases.filter(matchesReceiveSearch);
  const completedPurchases = purchases
    .filter((po) => !receivablePurchases.some((r) => r.id === po.id))
    .filter(matchesReceiveSearch);

  const receivingDrawerBody = selectedPo && (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-9 text-xs"
          disabled={syncBlocked || Boolean(journal) || journalBlocked}
          onClick={() => setBulkReceiveConfirmOpen(true)}
        >
          <CheckCheck aria-hidden="true" className="size-3.5" />
          {isBarista ? "Receive All as Ordered" : "Terima Semua Sesuai Pesanan"}
        </Button>

        <div>
          <input
            id="receiving-receipt-photo"
            type="file"
            accept="image/*"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              setReceiptPhotoName(file ? file.name : null);
            }}
          />
          {receiptPhotoName ? (
            <div className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-canvas px-2.5 text-xs">
              <Camera aria-hidden="true" className="size-3.5 shrink-0 text-primary" />
              <span className="max-w-28 truncate font-medium">{receiptPhotoName}</span>
              <button
                type="button"
                aria-label={isBarista ? "Remove receipt photo" : "Hapus foto nota"}
                onClick={() => setReceiptPhotoName(null)}
                className="inline-flex size-5 min-h-5 min-w-5 items-center justify-center rounded border-0 bg-transparent p-0 text-muted-foreground hover:text-foreground"
              >
                <X aria-hidden="true" className="size-3.5" />
              </button>
            </div>
          ) : (
            <label
              htmlFor="receiving-receipt-photo"
              className="inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-border bg-background px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
            >
              <Camera aria-hidden="true" className="size-3.5" />
              <span>{isBarista ? "Attach Photo" : "Foto Nota"}</span>
            </label>
          )}
        </div>
      </div>

      <div
        tabIndex={0}
        aria-label={isBarista ? "Receiving items list" : "Daftar barang diterima"}
        className="max-h-[55vh] space-y-2.5 overflow-y-auto no-scrollbar focus:outline-none"
      >
        {selectedPo.lines.map((line, idx) => {
          const canReceiveLine =
            !line.remaining_closed && qtyMicros(line.remaining_qty, line.base_unit) > 0n;
          const inputId = `receiving-${line.id}`;
          const invalid = fieldError?.id === inputId;

          return (
            <div
              key={line.id}
              style={{ "--stagger-index": idx } as CSSProperties}
              className="w-full max-w-full min-w-0 box-border space-y-2 rounded-xl border border-border bg-card p-3 animate-piko-fade-up piko-stagger motion-reduce:animate-none"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <strong className="block truncate text-xs font-semibold text-foreground">
                    {line.name}
                  </strong>
                  <span className="text-[11px] text-muted-foreground tabular-nums">
                    {isBarista ? "Remaining:" : "Sisa:"}{" "}
                    {displayQty(line.remaining_qty, line.base_unit)}
                  </span>
                </div>
                {!canReceiveLine && (
                  <Badge tone="success">
                    {isBarista ? "Completed" : "Selesai"}
                  </Badge>
                )}
              </div>

              {canReceiveLine && (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5">
                    <Input
                      id={inputId}
                      aria-label={isBarista ? `Receive ${line.name}` : `Terima ${line.name}`}
                      aria-invalid={invalid}
                      aria-describedby={invalid ? `${inputId}-error` : undefined}
                      inputMode="decimal"
                      placeholder={line.base_unit}
                      disabled={syncBlocked || Boolean(journal) || journalBlocked}
                      value={receiving[line.id] ?? ""}
                      onChange={(e) => {
                        setReceiving((current) => ({
                          ...current,
                          [line.id]: e.target.value,
                        }));
                        if (invalid) setFieldError(null);
                      }}
                      className="h-9 min-h-9 max-md:min-h-9 min-w-0 flex-1 py-0 text-xs max-md:text-xs tabular-nums"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-9 shrink-0 px-2.5 text-xs"
                      disabled={syncBlocked || Boolean(journal) || journalBlocked}
                      onClick={() =>
                        setReceiving((prev) => ({
                          ...prev,
                          [line.id]: line.remaining_qty,
                        }))
                      }
                    >
                      {isBarista ? "Full" : "Penuh"}
                    </Button>
                    <Select
                      aria-label={isBarista ? `Condition ${line.name}` : `Kondisi ${line.name}`}
                      value={lineConditions[line.id] ?? "Baik"}
                      onChange={(e) =>
                        setLineConditions((prev) => ({
                          ...prev,
                          [line.id]: e.target.value as "Baik" | "Kurang" | "Rusak",
                        }))
                      }
                      className="h-9 min-h-9 w-24 shrink-0 py-0 text-xs"
                    >
                      <option value="Baik">{isBarista ? "Good" : "Baik"}</option>
                      <option value="Kurang">{isBarista ? "Short" : "Kurang"}</option>
                      <option value="Rusak">{isBarista ? "Damaged" : "Rusak"}</option>
                    </Select>
                  </div>
                  {invalid && (
                    <p id={`${inputId}-error`} className="m-0 text-xs text-danger">
                      {fieldError.message}
                    </p>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {isBarista && overReceiving(selectedPo) && (
        <Alert variant="warning">
          <AlertDescription>
            Quantity exceeds remaining order. Reduce quantity or ask Management to review over-receiving.
          </AlertDescription>
        </Alert>
      )}

      {role === "management" && overReceiving(selectedPo) && (
        <label className="grid gap-1 text-xs font-semibold">
          Alasan over-receiving
          <Input
            disabled={syncBlocked}
            value={overReason}
            onChange={(e) => setOverReason(e.target.value)}
            maxLength={2000}
            className="h-9 min-h-9 max-md:min-h-9 py-0 text-xs max-md:text-xs"
            required
          />
        </label>
      )}

      <div className="sticky bottom-0 z-10 border-t border-border bg-background/95 pt-2.5 backdrop-blur-xs">
        <Button
          type="button"
          size="lg"
          className="h-10 w-full"
          onClick={() => beginReceiving(selectedPo)}
          disabled={
            busy ||
            syncBlocked ||
            Boolean(journal) ||
            journalBlocked ||
            !selectedPo.lines.some((line) => receiving[line.id]?.trim()) ||
            (role === "management" && overReceiving(selectedPo) && !overReason.trim()) ||
            (isBarista && overReceiving(selectedPo))
          }
        >
          {busy ? (
            <Spinner className="size-4" />
          ) : (
            <PackageCheck aria-hidden="true" className="size-4" />
          )}
          {isBarista ? "Confirm Receipt" : "Tinjau Penerimaan"}
        </Button>
      </div>
    </div>
  );

  return (
    <>
      <div className="w-full max-w-full min-w-0 space-y-3 pb-28 md:pb-6" aria-busy={loading || busy}>

        {error && (
          <Feedback id="purchase-error" tone="danger">
            {error}
          </Feedback>
        )}
        {notice && <Feedback tone="success">{notice}</Feedback>}

        {journal && canOperate(journal.kind) && (
          <Alert variant="warning">
            <AlertTitle>{isBarista ? "Check last operation" : "Periksa operasi terakhir"}</AlertTitle>
            <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
              <span>
                {isBarista
                  ? "Previous response was unknown. Retry uses the exact same key and payload."
                  : "Respons sebelumnya tidak pasti. Retry hanya memakai key dan payload tersimpan."}
              </span>
              <Button type="button" size="sm" onClick={() => void retryJournal()} disabled={busy}>
                {isBarista ? "Retry Same Operation" : "Kirim ulang operasi sama"}
              </Button>
            </AlertDescription>
          </Alert>
        )}

        {loading ? (
          <PurchasingSkeleton
            label={isBarista ? "Loading receiving orders…" : "Memuat pembelian…"}
          />
        ) : isBarista ? (
          <div className="space-y-3">
            <Tabs
              value={baristaTab}
              onValueChange={(v) => setBaristaTab(v as "to_receive" | "history")}
            >
              <div className="space-y-3 md:flex md:items-center md:justify-between md:gap-3 md:space-y-0">
                <div className="relative md:w-72">
                  <Search
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                  />
                  <Input
                    type="search"
                    aria-label="Search item or PO"
                    value={receiveSearch}
                    onChange={(e) => setReceiveSearch(e.target.value)}
                    placeholder="Search item or PO..."
                    className="h-9 min-h-9 max-md:min-h-9 py-0 pr-9 pl-8 text-xs max-md:text-xs font-medium"
                  />
                  {receiveSearch && (
                    <button
                      type="button"
                      aria-label="Clear search"
                      onClick={() => setReceiveSearch("")}
                      className="absolute top-1/2 right-1 inline-flex size-7 min-h-7 min-w-7 -translate-y-1/2 items-center justify-center rounded-md border-0 bg-transparent p-0 text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      <X aria-hidden="true" className="size-3.5" />
                    </button>
                  )}
                </div>

                <TabsList className="w-full md:w-auto">
                  <TabsTrigger value="to_receive" className="flex-1 md:flex-initial">
                    <span>To Receive</span>
                    <Badge tone="warning" className="px-1.5 py-0 text-[11px] tabular-nums">
                      {filteredReceivablePurchases.length}
                    </Badge>
                  </TabsTrigger>
                  <TabsTrigger value="history" className="flex-1 md:flex-initial">
                    <span>Received History</span>
                    <Badge tone="neutral" className="px-1.5 py-0 text-[11px] tabular-nums">
                      {completedPurchases.length}
                    </Badge>
                  </TabsTrigger>
                </TabsList>
              </div>

              <TabsContent value="to_receive" className="space-y-2.5 pt-1">
                {filteredReceivablePurchases.length === 0 ? (
                  <Empty className="border border-border bg-card">
                    <EmptyHeader>
                      <EmptyMedia variant="icon">
                        <PackageCheck aria-hidden="true" />
                      </EmptyMedia>
                      <EmptyTitle>No pending deliveries</EmptyTitle>
                      <EmptyDescription>
                        Purchase orders created by Purchaser will appear here.
                      </EmptyDescription>
                    </EmptyHeader>
                  </Empty>
                ) : (
                  isMobile ? (
                  <div className="grid gap-2.5">
                    {filteredReceivablePurchases.map((purchase, idx) => {
                      const openLines = purchase.lines.filter(
                        (l) =>
                          !l.remaining_closed &&
                          qtyMicros(l.remaining_qty, l.base_unit) > 0n,
                      );
                      const completedCount = purchase.lines.length - openLines.length;
                      return (
                        <div
                          key={purchase.id}
                          style={{ "--stagger-index": idx } as CSSProperties}
                          className="w-full max-w-full min-w-0 overflow-hidden box-border flex flex-col justify-between gap-2.5 rounded-xl border border-border bg-card p-3.5 animate-piko-fade-up piko-stagger motion-reduce:animate-none"
                        >
                          <div className="min-w-0 space-y-2">
                            <div className="flex min-w-0 items-center justify-between gap-2">
                              <span className="min-w-0 flex-1 truncate text-sm font-bold text-foreground">
                                PO #{purchase.id.slice(0, 8)}
                                {purchase.supplier ? ` · ${purchase.supplier}` : ""}
                              </span>
                              <Badge tone={statusTone[purchase.status]} className="shrink-0">
                                {statusLabel[purchase.status]}
                              </Badge>
                            </div>
                            <ul className="m-0 flex min-w-0 list-none flex-col gap-1 p-0 text-xs text-muted-foreground">
                              {openLines.map((line) => (
                                <li key={line.id} className="flex min-w-0 items-center justify-between gap-2 tabular-nums">
                                  <span className="min-w-0 flex-1 truncate font-medium text-foreground">
                                    {line.name}
                                  </span>
                                  <span className="shrink-0">
                                    {displayQty(line.remaining_qty, line.base_unit)}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          </div>
                          <div className="flex items-center justify-between gap-2 pt-1">
                            <span className="text-[11px] font-medium text-muted-foreground tabular-nums">
                              {completedCount}/{purchase.lines.length} items
                            </span>
                            <Button
                              type="button"
                              size="sm"
                              className="h-9 text-xs"
                              onClick={() => setSelectedPoId(purchase.id)}
                              disabled={syncBlocked || Boolean(journal) || journalBlocked}
                            >
                              <PackageCheck aria-hidden="true" className="size-3.5" />
                              Receive Goods
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  ) : (
                  <div className="overflow-hidden rounded-xl border border-border bg-card">
                    <Table>
                      <TableHeader className="sticky top-0 z-10 bg-card shadow-[0_1px_0_0_var(--color-border)]">
                        <TableRow>
                          <TableHead>PO & Supplier</TableHead>
                          <TableHead>Items Remaining</TableHead>
                          <TableHead className="text-right">Progress</TableHead>
                          <TableHead>Status</TableHead>
                          <TableHead className="text-right">Action</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredReceivablePurchases.map((purchase) => {
                          const openLines = purchase.lines.filter(
                            (l) =>
                              !l.remaining_closed &&
                              qtyMicros(l.remaining_qty, l.base_unit) > 0n,
                          );
                          const completedCount = purchase.lines.length - openLines.length;
                          const itemSummary = openLines
                            .map((l) => `${l.name} (${displayQty(l.remaining_qty, l.base_unit)})`)
                            .join(", ");
                          return (
                            <TableRow
                              key={purchase.id}
                              onClick={() => setSelectedPoId(purchase.id)}
                              className="cursor-pointer"
                            >
                              <TableCell className="max-w-[200px]">
                                <div
                                  title={`PO #${purchase.id.slice(0, 8)}${purchase.supplier ? ` · ${purchase.supplier}` : ""}`}
                                  className="truncate text-xs font-semibold text-foreground"
                                >
                                  PO #{purchase.id.slice(0, 8)}
                                  {purchase.supplier ? ` · ${purchase.supplier}` : ""}
                                </div>
                              </TableCell>
                              <TableCell className="max-w-[280px]">
                                <span title={itemSummary} className="block truncate text-xs text-muted-foreground">
                                  {itemSummary || "—"}
                                </span>
                              </TableCell>
                              <TableCell className="text-right text-xs font-medium text-muted-foreground tabular-nums">
                                {completedCount}/{purchase.lines.length}
                              </TableCell>
                              <TableCell>
                                <Badge tone={statusTone[purchase.status]}>
                                  {statusLabel[purchase.status]}
                                </Badge>
                              </TableCell>
                              <TableCell className="text-right">
                                <Button
                                  type="button"
                                  size="sm"
                                  className="h-8 text-xs"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedPoId(purchase.id);
                                  }}
                                  disabled={syncBlocked || Boolean(journal) || journalBlocked}
                                >
                                  <PackageCheck aria-hidden="true" className="size-3.5" />
                                  Receive Goods
                                </Button>
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>
                  )
                )}
              </TabsContent>

              <TabsContent value="history" className="space-y-2.5 pt-1">
                {completedPurchases.length === 0 ? (
                  <Empty className="border border-border bg-card">
                    <EmptyHeader>
                      <EmptyMedia variant="icon">
                        <PackageCheck aria-hidden="true" />
                      </EmptyMedia>
                      <EmptyTitle>No received history yet</EmptyTitle>
                      <EmptyDescription>
                        Completed deliveries will appear here.
                      </EmptyDescription>
                    </EmptyHeader>
                  </Empty>
                ) : (
                  isMobile ? (
                  <div className="grid gap-2.5">
                    {completedPurchases.map((purchase) => (
                      <div
                        key={purchase.id}
                        className="w-full max-w-full min-w-0 box-border space-y-2 rounded-xl border border-border bg-card p-3.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="min-w-0 flex-1 truncate text-sm font-bold text-foreground">
                            PO #{purchase.id.slice(0, 8)}
                            {purchase.supplier ? ` · ${purchase.supplier}` : ""}
                          </span>
                          <Badge tone={statusTone[purchase.status]} className="shrink-0">
                            {statusLabel[purchase.status]}
                          </Badge>
                        </div>
                        <ul className="m-0 grid list-none gap-1 p-0 text-xs text-muted-foreground">
                          {purchase.lines.map((line) => (
                            <li key={line.id} className="flex items-center justify-between gap-2 tabular-nums">
                              <span className="min-w-0 flex-1 truncate font-medium text-foreground">
                                {line.name}
                              </span>
                              <span className="shrink-0">
                                {displayQty(line.received_qty, line.base_unit)} / {displayQty(line.ordered_qty, line.base_unit)}
                              </span>
                            </li>
                          ))}
                        </ul>
                        <div className="text-[11px] font-medium text-muted-foreground tabular-nums">
                          {purchase.lines.length}/{purchase.lines.length} items
                        </div>
                      </div>
                    ))}
                  </div>
                  ) : (
                  <div className="overflow-hidden rounded-xl border border-border bg-card">
                    <Table>
                      <TableHeader className="sticky top-0 z-10 bg-card shadow-[0_1px_0_0_var(--color-border)]">
                        <TableRow>
                          <TableHead>PO & Supplier</TableHead>
                          <TableHead>Items Received</TableHead>
                          <TableHead className="text-right">Count</TableHead>
                          <TableHead>Status</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {completedPurchases.map((purchase) => {
                          const summary = purchase.lines
                            .map((l) => `${l.name} (${displayQty(l.received_qty, l.base_unit)})`)
                            .join(", ");
                          return (
                            <TableRow key={purchase.id}>
                              <TableCell className="max-w-[200px]">
                                <div
                                  title={`PO #${purchase.id.slice(0, 8)}${purchase.supplier ? ` · ${purchase.supplier}` : ""}`}
                                  className="truncate text-xs font-semibold text-foreground"
                                >
                                  PO #{purchase.id.slice(0, 8)}
                                  {purchase.supplier ? ` · ${purchase.supplier}` : ""}
                                </div>
                              </TableCell>
                              <TableCell className="max-w-[320px]">
                                <span title={summary} className="block truncate text-xs text-muted-foreground">
                                  {summary}
                                </span>
                              </TableCell>
                              <TableCell className="text-right text-xs font-medium text-muted-foreground tabular-nums">
                                {purchase.lines.length}/{purchase.lines.length}
                              </TableCell>
                              <TableCell>
                                <Badge tone={statusTone[purchase.status]}>
                                  {statusLabel[purchase.status]}
                                </Badge>
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>
                  )
                )}
              </TabsContent>
            </Tabs>
          </div>
        ) : isPurchaser ? (
          <div className="space-y-4 pb-28 md:pb-4">
            {!journal && !journalBlocked && !syncBlocked && availableRequests.length > 0 && (
              <form className="space-y-3" onSubmit={beginPurchase}>
                <label className="grid gap-1.5 text-xs font-semibold">
                  Pilih Permintaan
                  <Select
                    value={requestId}
                    onChange={(e) => {
                      setRequestId(e.target.value);
                      setDraft([]);
                      setPoItemSearch("");
                    }}
                    className="h-9 min-h-9 max-md:min-h-9 py-0 text-xs max-md:text-xs"
                    required
                  >
                    <option value="">Pilih permintaan…</option>
                    {availableRequests.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.id.slice(0, 8)} · {r.requested_by} ·{" "}
                        {new Date(r.requested_at).toLocaleDateString("id-ID", {
                          timeZone: "Asia/Makassar",
                        })}
                      </option>
                    ))}
                  </Select>
                </label>

                {selectedRequest && (
                  <div className="space-y-2">
                    <div className="relative">
                      <Search
                        aria-hidden="true"
                        className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                      />
                      <Input
                        type="search"
                        aria-label="Cari item dalam permintaan"
                        value={poItemSearch}
                        onChange={(e) => setPoItemSearch(e.target.value)}
                        placeholder="Cari item dalam permintaan..."
                        className="h-9 min-h-9 max-md:min-h-9 py-0 pr-9 pl-8 text-xs max-md:text-xs font-medium"
                      />
                    </div>
                    <div
                      tabIndex={0}
                      aria-label="Daftar item permintaan"
                      className="max-h-[45vh] space-y-2 overflow-y-auto no-scrollbar focus:outline-none"
                    >
                      {selectedRequest.lines
                        .filter((line) => {
                          const q = poItemSearch.trim().toLowerCase();
                          if (!q) return true;
                          return `${line.name} ${line.sku}`.toLowerCase().includes(q);
                        })
                        .map((line) => {
                          const chosen = draft.some((row) => row.request_line_id === line.id);
                          const draftRow = draft.find((row) => row.request_line_id === line.id);
                          const inputId = `purchase-${line.id}`;
                          const invalid = fieldError?.id === inputId;
                          const lineEst =
                            draftRow && draftRow.unit_price
                              ? computeLineTotalIdr(draftRow.quantity, draftRow.unit_price)
                              : null;

                          return (
                            <div
                              key={line.id}
                              className="grid min-w-0 items-end gap-2.5 rounded-xl border border-border bg-card p-3 sm:grid-cols-[minmax(0,1fr)_120px_140px_auto]"
                            >
                              <div className="min-w-0">
                                <strong className="block truncate text-xs font-semibold">
                                  {line.name}
                                </strong>
                                <span className="text-[11px] text-muted-foreground tabular-nums">
                                  {line.sku} · diminta {line.quantity} {line.base_unit}
                                </span>
                                {lineEst && (
                                  <div className="mt-0.5 text-[11px] font-semibold text-primary tabular-nums">
                                    Subtotal: Rp {formatCurrency(lineEst)}
                                  </div>
                                )}
                              </div>
                              <label className="grid gap-1 text-[11px] font-semibold">
                                Jumlah ({line.base_unit})
                                <Input
                                  id={inputId}
                                  aria-label={`Jumlah pesanan ${line.name}`}
                                  aria-invalid={invalid}
                                  aria-describedby={invalid ? `${inputId}-error` : undefined}
                                  inputMode="decimal"
                                  disabled={!chosen}
                                  value={draftRow?.quantity ?? ""}
                                  onChange={(e) => {
                                    changeLine(line, { quantity: e.target.value });
                                    if (invalid) setFieldError(null);
                                  }}
                                  className="h-9 min-h-9 max-md:min-h-9 py-0 text-xs max-md:text-xs tabular-nums"
                                />
                                {invalid && (
                                  <p id={`${inputId}-error`} className="m-0 text-xs text-danger">
                                    {fieldError.message}
                                  </p>
                                )}
                              </label>
                              <label className="grid gap-1 text-[11px] font-semibold">
                                Harga/{line.base_unit} (IDR)
                                <Input
                                  aria-label={`Harga ${line.name}`}
                                  inputMode="decimal"
                                  placeholder="Opsional"
                                  disabled={!chosen}
                                  value={draftRow?.unit_price ?? ""}
                                  onChange={(e) =>
                                    changeLine(line, { unit_price: e.target.value })
                                  }
                                  className="h-9 min-h-9 max-md:min-h-9 py-0 text-xs max-md:text-xs tabular-nums"
                                />
                              </label>
                              <Button
                                type="button"
                                variant={chosen ? "default" : "outline"}
                                className="h-9 px-3.5 text-xs"
                                onClick={() =>
                                  chosen
                                    ? setDraft((current) =>
                                        current.filter((row) => row.request_line_id !== line.id),
                                      )
                                    : addLine(line)
                                }
                                aria-label={`${chosen ? "Hapus dari" : "Tambahkan ke"} pesanan ${line.name}`}
                              >
                                {chosen ? (
                                  <Check aria-hidden="true" className="size-3.5" />
                                ) : (
                                  <Plus aria-hidden="true" className="size-3.5" />
                                )}
                                {chosen ? "Dipilih" : "Pilih"}
                              </Button>
                            </div>
                          );
                        })}
                    </div>
                  </div>
                )}

                <div className="grid gap-2.5 sm:grid-cols-2">
                  <label className="grid gap-1 text-xs font-semibold">
                    Pemasok
                    <Input
                      value={supplier}
                      maxLength={160}
                      onChange={(e) => setSupplier(e.target.value)}
                      placeholder="Nama pemasok · opsional"
                      className="h-9 min-h-9 max-md:min-h-9 py-0 text-xs max-md:text-xs"
                    />
                  </label>
                  <label className="grid gap-1 text-xs font-semibold">
                    Referensi Pemasok
                    <Input
                      value={reference}
                      maxLength={160}
                      onChange={(e) => setReference(e.target.value)}
                      placeholder="Nomor PO/nota · opsional"
                      className="h-9 min-h-9 max-md:min-h-9 py-0 text-xs max-md:text-xs"
                    />
                  </label>
                </div>

                <div className="flex flex-col gap-2.5 rounded-xl border border-border bg-card px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="text-xs">
                    <span className="text-muted-foreground">Estimasi Total PO: </span>
                    <strong className="text-sm tabular-nums text-foreground">
                      {draftTotalIdr ? `Rp ${formatCurrency(draftTotalIdr)}` : "—"}
                    </strong>
                  </div>
                  <Button
                    type="submit"
                    size="lg"
                    disabled={!draft.length || busy}
                    className="h-10 w-full md:w-auto"
                  >
                    <Send aria-hidden="true" className="size-4" />
                    Buat PO
                  </Button>
                </div>
              </form>
            )}

            {purchases.length > 0 && (
              <div className="relative md:w-72">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  type="search"
                  aria-label="Cari PO atau pemasok"
                  value={poListSearch}
                  onChange={(e) => setPoListSearch(e.target.value)}
                  placeholder="Cari PO atau pemasok..."
                  className="h-9 min-h-9 max-md:min-h-9 py-0 pr-9 pl-8 text-xs max-md:text-xs font-medium"
                />
                {poListSearch && (
                  <button
                    type="button"
                    aria-label="Hapus pencarian"
                    onClick={() => setPoListSearch("")}
                    className="absolute top-1/2 right-1 inline-flex size-7 min-h-7 min-w-7 -translate-y-1/2 items-center justify-center rounded-md border-0 bg-transparent p-0 text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <X aria-hidden="true" className="size-3.5" />
                  </button>
                )}
              </div>
            )}

            <div className="space-y-2.5">
              {purchases.length === 0 ? (
                <EmptyState title="Belum ada pesanan">
                  Tinjau permintaan, tandai barang yang dibeli, lalu susun pesanan di sini.
                </EmptyState>
              ) : (
                isMobile ? (
                <div className="grid gap-2.5">
                  {purchases
                    .filter((purchase) => {
                      const q = poListSearch.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        purchase.id.toLowerCase().includes(q) ||
                        (purchase.supplier ?? "").toLowerCase().includes(q) ||
                        (purchase.reference_no ?? "").toLowerCase().includes(q) ||
                        purchase.lines.some((l) =>
                          `${l.name} ${l.sku}`.toLowerCase().includes(q),
                        )
                      );
                    })
                    .map((purchase, idx) => {
                      const orderValue = sumOrderValue(
                        purchase.lines.map((l) => ({
                          qty: l.ordered_qty,
                          price: l.unit_price,
                        })),
                      );
                      const verifiedCostValue = sumOrderValue(
                        purchase.lines.flatMap((l) =>
                          (l.received_costs ?? []).map((rc) => ({
                            qty: rc.quantity,
                            price: rc.unit_cost,
                          })),
                        ),
                      );
                      const completedCount = purchase.lines.filter(
                        (l) =>
                          l.remaining_closed ||
                          qtyMicros(l.remaining_qty, l.base_unit) === 0n,
                      ).length;

                      return (
                        <button
                          key={purchase.id}
                          type="button"
                          onClick={() => setSelectedPoId(purchase.id)}
                          style={{ "--stagger-index": idx } as CSSProperties}
                          className="w-full max-w-full min-w-0 overflow-hidden box-border flex flex-col justify-between gap-2.5 rounded-xl border border-border bg-card p-3.5 text-left animate-piko-fade-up piko-stagger transition-[transform,background-color,border-color] duration-150 ease-out hover:bg-muted/30 active:scale-[0.985] motion-reduce:animate-none"
                        >
                          <div className="w-full min-w-0 space-y-2">
                            <div className="flex min-w-0 items-center justify-between gap-2">
                              <span className="min-w-0 flex-1 truncate text-sm font-bold text-foreground">
                                PO #{purchase.id.slice(0, 8)}
                                {purchase.supplier ? ` · ${purchase.supplier}` : ""}
                              </span>
                              <Badge tone={statusTone[purchase.status]} className="shrink-0">
                                {statusLabel[purchase.status]}
                              </Badge>
                            </div>
                            <ul className="m-0 flex min-w-0 list-none flex-col gap-1 p-0 text-xs text-muted-foreground">
                              {purchase.lines.slice(0, 3).map((line) => (
                                <li
                                  key={line.id}
                                  className="flex min-w-0 items-center justify-between gap-2 tabular-nums"
                                >
                                  <span className="min-w-0 flex-1 truncate font-medium text-foreground">
                                    {line.name}
                                  </span>
                                  <span className="shrink-0">
                                    {displayQty(line.received_qty, line.base_unit)} /{" "}
                                    {displayQty(line.ordered_qty, line.base_unit)}
                                  </span>
                                </li>
                              ))}
                              {purchase.lines.length > 3 && (
                                <li className="text-[11px] text-muted-foreground">
                                  +{purchase.lines.length - 3} item lainnya
                                </li>
                              )}
                            </ul>
                            <div className="flex flex-wrap gap-x-3 gap-y-1 rounded-lg bg-muted/50 px-2.5 py-1.5 text-[11px] tabular-nums">
                              <span>
                                <span className="text-muted-foreground">Nilai Order: </span>
                                <strong className="text-foreground">
                                  {orderValue ? `Rp ${formatCurrency(orderValue)}` : "—"}
                                </strong>
                              </span>
                              <span>
                                <span className="text-muted-foreground">Biaya Diterima: </span>
                                <strong className="text-foreground">
                                  {verifiedCostValue ? `Rp ${formatCurrency(verifiedCostValue)}` : "—"}
                                </strong>
                              </span>
                            </div>
                          </div>
                          <div className="flex w-full items-center justify-between text-[11px] font-medium text-muted-foreground tabular-nums">
                            <span>
                              {completedCount}/{purchase.lines.length} item terpenuhi
                            </span>
                            <span className="font-semibold text-primary">Lihat detail</span>
                          </div>
                        </button>
                      );
                    })}
                </div>
                ) : (
                <div className="overflow-hidden rounded-xl border border-border bg-card">
                  <Table>
                    <TableHeader className="sticky top-0 z-10 bg-card shadow-[0_1px_0_0_var(--color-border)]">
                      <TableRow>
                        <TableHead>PO & Pemasok</TableHead>
                        <TableHead>Daftar Item</TableHead>
                        <TableHead className="text-right">Terpenuhi</TableHead>
                        <TableHead className="text-right">Nilai Order</TableHead>
                        <TableHead className="text-right">Biaya Diterima</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead className="text-right">Aksi</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {purchases
                        .filter((purchase) => {
                          const q = poListSearch.trim().toLowerCase();
                          if (!q) return true;
                          return (
                            purchase.id.toLowerCase().includes(q) ||
                            (purchase.supplier ?? "").toLowerCase().includes(q) ||
                            (purchase.reference_no ?? "").toLowerCase().includes(q) ||
                            purchase.lines.some((l) =>
                              `${l.name} ${l.sku}`.toLowerCase().includes(q),
                            )
                          );
                        })
                        .map((purchase) => {
                          const orderValue = sumOrderValue(
                            purchase.lines.map((l) => ({
                              qty: l.ordered_qty,
                              price: l.unit_price,
                            })),
                          );
                          const verifiedCostValue = sumOrderValue(
                            purchase.lines.flatMap((l) =>
                              (l.received_costs ?? []).map((rc) => ({
                                qty: rc.quantity,
                                price: rc.unit_cost,
                              })),
                            ),
                          );
                          const completedCount = purchase.lines.filter(
                            (l) =>
                              l.remaining_closed ||
                              qtyMicros(l.remaining_qty, l.base_unit) === 0n,
                          ).length;
                          const itemSummary = purchase.lines.map((l) => l.name).join(", ");
                          return (
                            <TableRow
                              key={purchase.id}
                              onClick={() => setSelectedPoId(purchase.id)}
                              className="cursor-pointer"
                            >
                              <TableCell className="max-w-[200px]">
                                <div
                                  title={`PO #${purchase.id.slice(0, 8)}${purchase.supplier ? ` · ${purchase.supplier}` : ""}`}
                                  className="truncate text-xs font-semibold text-foreground"
                                >
                                  PO #{purchase.id.slice(0, 8)}
                                  {purchase.supplier ? ` · ${purchase.supplier}` : ""}
                                </div>
                              </TableCell>
                              <TableCell className="max-w-[220px]">
                                <span title={itemSummary} className="block truncate text-xs text-muted-foreground">
                                  {itemSummary}
                                </span>
                              </TableCell>
                              <TableCell className="text-right text-xs font-medium text-muted-foreground tabular-nums">
                                {completedCount}/{purchase.lines.length}
                              </TableCell>
                              <TableCell className="text-right text-xs font-semibold text-foreground tabular-nums">
                                {orderValue ? `Rp ${formatCurrency(orderValue)}` : "—"}
                              </TableCell>
                              <TableCell className="text-right text-xs text-muted-foreground tabular-nums">
                                {verifiedCostValue ? `Rp ${formatCurrency(verifiedCostValue)}` : "—"}
                              </TableCell>
                              <TableCell>
                                <Badge tone={statusTone[purchase.status]}>
                                  {statusLabel[purchase.status]}
                                </Badge>
                              </TableCell>
                              <TableCell className="text-right">
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  className="h-8 text-xs"
                                  aria-label={`PO #${purchase.id.slice(0, 8)} — Lihat detail`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedPoId(purchase.id);
                                  }}
                                >
                                  Lihat detail
                                </Button>
                              </TableCell>
                            </TableRow>
                          );
                        })}
                    </TableBody>
                  </Table>
                </div>
                )
              )}
            </div>
          </div>
        ) : (
          <Tabs
            value={resolvedTab}
            onValueChange={(v) => setActiveTab(v as "receiving" | "po")}
          >
            <TabsList>
              {capabilities?.receive && (
                <TabsTrigger value="receiving">
                  <span>{isBarista ? "To Receive" : "Perlu Diterima (Receiving)"}</span>
                  <Badge tone="warning" className="px-1.5 py-0 text-[11px] tabular-nums">
                    {receivablePurchases.length}
                  </Badge>
                </TabsTrigger>
              )}
              {capabilities?.procure && (
                <TabsTrigger value="po">
                  <span>Daftar PO / Pembelian</span>
                  <Badge tone="neutral" className="px-1.5 py-0 text-[11px] tabular-nums">
                    {purchases.length}
                  </Badge>
                </TabsTrigger>
              )}
            </TabsList>

            {/* TAB 1: RECEIVING (Barista & Management only) */}
            {capabilities?.receive && (
              <TabsContent value="receiving" className="space-y-4">
                {purchases.length > 0 && (
                  <Card className="space-y-2 p-3.5">
                    <div className="flex items-center justify-between text-xs font-semibold">
                      <span className="text-muted-foreground">
                        {isBarista ? "Receiving Progress" : "Progres Penerimaan"}
                      </span>
                      <span className="tabular-nums text-foreground">
                        {purchases.length - receivablePurchases.length} / {purchases.length}{" "}
                        {isBarista ? "PO completed" : "PO selesai"}
                      </span>
                    </div>
                    <Progress
                      aria-label={isBarista ? "Receiving progress" : "Progres penerimaan"}
                      value={
                        purchases.length > 0
                          ? Math.round(
                              ((purchases.length - receivablePurchases.length) /
                                purchases.length) *
                                100,
                            )
                          : 0
                      }
                    />
                  </Card>
                )}
                {receivablePurchases.length === 0 ? (
                  <Empty className="border border-border bg-card">
                    <EmptyHeader>
                      <EmptyMedia variant="icon">
                        <PackageCheck aria-hidden="true" />
                      </EmptyMedia>
                      <EmptyTitle>
                        {isBarista ? "No pending deliveries" : "Belum ada barang menunggu penerimaan"}
                      </EmptyTitle>
                      <EmptyDescription>
                        {isBarista
                          ? "Purchase orders created by Purchaser will appear here."
                          : "Pesanan yang sudah dibuat Purchaser akan muncul di sini."}
                      </EmptyDescription>
                    </EmptyHeader>
                  </Empty>
                ) : (
                  <div className="grid gap-3 md:grid-cols-2">
                    {receivablePurchases.map((purchase) => {
                      const openLines = purchase.lines.filter(
                        (l) =>
                          !l.remaining_closed &&
                          qtyMicros(l.remaining_qty, l.base_unit) > 0n,
                      );
                      return (
                        <Card key={purchase.id} className="flex flex-col justify-between gap-3 p-4">
                          <div className="space-y-2">
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <h2 className="m-0 text-sm font-bold">
                                  PO #{purchase.id.slice(0, 8)}
                                  {purchase.supplier ? ` · ${purchase.supplier}` : ""}
                                </h2>
                                <p className="mt-0.5 mb-0 text-xs text-muted-foreground">
                                  {new Date(purchase.created_at).toLocaleString("id-ID", {
                                    timeZone: "Asia/Makassar",
                                  })}{" "}
                                  WITA
                                </p>
                              </div>
                              <Badge tone={statusTone[purchase.status]}>
                                {statusLabel[purchase.status]}
                              </Badge>
                            </div>
                            <ul className="m-0 grid list-none gap-1 p-0 text-xs text-muted-foreground">
                              {openLines.map((line) => (
                                <li key={line.id} className="flex justify-between tabular-nums">
                                  <span className="truncate font-medium text-foreground">
                                    {line.name}
                                  </span>
                                  <span>
                                    {isBarista ? "Remaining" : "Sisa"}{" "}
                                    {displayQty(line.remaining_qty, line.base_unit)}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          </div>
                          <Button
                            type="button"
                            onClick={() => setSelectedPoId(purchase.id)}
                            disabled={syncBlocked || Boolean(journal) || journalBlocked}
                            className="w-full"
                          >
                            <PackageCheck aria-hidden="true" className="size-4" />
                            {isBarista
                              ? `Receive Goods (${openLines.length} items)`
                              : `Terima Barang (${openLines.length} item)`}
                          </Button>
                        </Card>
                      );
                    })}
                  </div>
                )}
              </TabsContent>
            )}

            {/* TAB 2: DAFTAR PO / PEMBELIAN (Purchaser & Management only) */}
            {capabilities?.procure && (
              <TabsContent value="po" className="space-y-4">
                {role === "management" && recoveries.length > 0 && (
                  <Card className="space-y-3 border-warning/40 p-4">
                    <div className="flex items-center gap-2.5">
                      <CircleDollarSign aria-hidden="true" className="size-5 text-warning" />
                      <CardTitle>Verifikasi Biaya Belum Diketahui</CardTitle>
                    </div>
                    <ul className="m-0 grid list-none gap-2.5 p-0">
                      {recoveries.map((item) => (
                        <RecoveryRow
                          key={item.movement_id}
                          item={item}
                          disabled={busy || syncBlocked || Boolean(journal) || journalBlocked}
                          onVerify={beginValuationCorrection}
                        />
                      ))}
                    </ul>
                  </Card>
                )}

                {!journal && !journalBlocked && !syncBlocked && availableRequests.length > 0 && (
                  <Card className="p-4 sm:p-5">
                    <CardHeader className="pb-3">
                      <div className="flex items-center gap-2.5">
                        <Truck aria-hidden="true" className="size-5 text-primary" />
                        <CardTitle>Buat PO dari Permintaan Disetujui</CardTitle>
                      </div>
                    </CardHeader>
                    <CardContent>
                      <form className="grid gap-4" onSubmit={beginPurchase}>
                        <label className="grid gap-1.5 text-sm font-semibold">
                          Pilih Permintaan
                          <Select
                            value={requestId}
                            onChange={(e) => {
                              setRequestId(e.target.value);
                              setDraft([]);
                            }}
                            required
                          >
                            <option value="">Pilih permintaan…</option>
                            {availableRequests.map((r) => (
                              <option key={r.id} value={r.id}>
                                {r.id.slice(0, 8)} · {r.requested_by} ·{" "}
                                {new Date(r.requested_at).toLocaleDateString("id-ID", {
                                  timeZone: "Asia/Makassar",
                                })}
                              </option>
                            ))}
                          </Select>
                        </label>

                        {selectedRequest && (
                          <div className="grid gap-2.5">
                            {selectedRequest.lines.map((line) => {
                              const chosen = draft.some(
                                (row) => row.request_line_id === line.id,
                              );
                              const draftRow = draft.find(
                                (row) => row.request_line_id === line.id,
                              );
                              const inputId = `purchase-${line.id}`;
                              const invalid = fieldError?.id === inputId;
                              const lineEst =
                                draftRow && draftRow.unit_price
                                  ? computeLineTotalIdr(draftRow.quantity, draftRow.unit_price)
                                  : null;

                              return (
                                <div
                                  key={line.id}
                                  className="grid min-w-0 items-end gap-3 rounded-xl border border-border bg-canvas/60 p-3 sm:grid-cols-[minmax(0,1fr)_130px_150px_auto]"
                                >
                                  <div className="min-w-0">
                                    <strong className="block truncate text-sm">
                                      {line.name}
                                    </strong>
                                    <span className="text-xs text-muted-foreground tabular-nums">
                                      {line.sku} · diminta {line.quantity} {line.base_unit}
                                    </span>
                                    {lineEst && (
                                      <div className="mt-0.5 text-xs font-semibold text-primary tabular-nums">
                                        Subtotal: Rp {formatCurrency(lineEst)}
                                      </div>
                                    )}
                                  </div>
                                  <label className="grid gap-1 text-xs font-semibold">
                                    Jumlah ({line.base_unit})
                                    <Input
                                      id={inputId}
                                      aria-label={`Jumlah pesanan ${line.name}`}
                                      aria-invalid={invalid}
                                      aria-describedby={invalid ? `${inputId}-error` : undefined}
                                      inputMode="decimal"
                                      disabled={!chosen}
                                      value={draftRow?.quantity ?? ""}
                                      onChange={(e) => {
                                        changeLine(line, { quantity: e.target.value });
                                        if (invalid) setFieldError(null);
                                      }}
                                      className="tabular-nums"
                                    />
                                    {invalid && (
                                      <p
                                        id={`${inputId}-error`}
                                        className="m-0 text-xs text-danger"
                                      >
                                        {fieldError.message}
                                      </p>
                                    )}
                                  </label>
                                  <label className="grid gap-1 text-xs font-semibold">
                                    Harga/{line.base_unit} (IDR)
                                    <Input
                                      aria-label={`Harga ${line.name}`}
                                      inputMode="decimal"
                                      placeholder="Opsional"
                                      disabled={!chosen}
                                      value={draftRow?.unit_price ?? ""}
                                      onChange={(e) =>
                                        changeLine(line, { unit_price: e.target.value })
                                      }
                                      className="tabular-nums"
                                    />
                                  </label>
                                  <Button
                                    type="button"
                                    variant={chosen ? "default" : "outline"}
                                    size="sm"
                                    onClick={() =>
                                      chosen
                                        ? setDraft((current) =>
                                            current.filter(
                                              (row) => row.request_line_id !== line.id,
                                            ),
                                          )
                                        : addLine(line)
                                    }
                                    aria-label={`${chosen ? "Hapus dari" : "Tambahkan ke"} pesanan ${line.name}`}
                                  >
                                    {chosen ? (
                                      <Check aria-hidden="true" className="size-4" />
                                    ) : (
                                      <Plus aria-hidden="true" className="size-4" />
                                    )}
                                    {chosen ? "Dipilih" : "Pilih"}
                                  </Button>
                                </div>
                              );
                            })}
                          </div>
                        )}

                        <div className="grid gap-3 sm:grid-cols-2">
                          <label className="grid gap-1 text-xs font-semibold">
                            Pemasok
                            <Input
                              value={supplier}
                              maxLength={160}
                              onChange={(e) => setSupplier(e.target.value)}
                              placeholder="Nama pemasok · opsional"
                            />
                          </label>
                          <label className="grid gap-1 text-xs font-semibold">
                            Referensi Pemasok
                            <Input
                              value={reference}
                              maxLength={160}
                              onChange={(e) => setReference(e.target.value)}
                              placeholder="Nomor PO/nota · opsional"
                            />
                          </label>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-canvas px-4 py-3">
                          <div className="text-sm">
                            <span className="text-muted-foreground">Estimasi Total PO: </span>
                            <strong className="text-base tabular-nums">
                              {draftTotalIdr ? `Rp ${formatCurrency(draftTotalIdr)}` : "—"}
                            </strong>
                          </div>
                          <Button type="submit" disabled={!draft.length || busy}>
                            <Send aria-hidden="true" className="size-4" />
                            Tinjau Pesanan
                          </Button>
                        </div>
                      </form>
                    </CardContent>
                  </Card>
                )}

                {/* PO History Cards */}
                <div className="space-y-3">
                  {purchases.length === 0 ? (
                    <EmptyState title="Belum ada pesanan">
                      Tinjau permintaan, tandai barang yang dibeli, lalu susun pesanan di sini.
                    </EmptyState>
                  ) : (
                    purchases.map((purchase) => {
                      const orderValue = sumOrderValue(
                        purchase.lines.map((l) => ({
                          qty: l.ordered_qty,
                          price: l.unit_price,
                        })),
                      );
                      const verifiedCostValue = sumOrderValue(
                        purchase.lines.flatMap((l) =>
                          (l.received_costs ?? []).map((rc) => ({
                            qty: rc.quantity,
                            price: rc.unit_cost,
                          })),
                        ),
                      );

                      return (
                        <Card key={purchase.id} className="space-y-3 p-4">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div>
                              <h3 className="m-0 text-sm font-bold">
                                PO #{purchase.id.slice(0, 8)}
                                {purchase.supplier ? ` · ${purchase.supplier}` : ""}
                              </h3>
                              <p className="mt-0.5 mb-0 text-xs text-muted-foreground">
                                {purchase.created_by} ·{" "}
                                {new Date(purchase.created_at).toLocaleString("id-ID", {
                                  timeZone: "Asia/Makassar",
                                })}{" "}
                                WITA
                                {purchase.reference_no ? ` · ${purchase.reference_no}` : ""}
                              </p>
                            </div>
                            <Badge tone={statusTone[purchase.status]}>
                              {statusLabel[purchase.status]}
                            </Badge>
                          </div>

                          {capabilities?.viewCosts && (
                            <div className="flex flex-wrap gap-4 rounded-lg bg-muted/50 px-3 py-2 text-xs tabular-nums">
                              <div>
                                <span className="text-muted-foreground">Nilai Order: </span>
                                <strong className="text-foreground">
                                  {orderValue ? `Rp ${formatCurrency(orderValue)}` : "—"}
                                </strong>
                              </div>
                              <div>
                                <span className="text-muted-foreground">
                                  Biaya Diterima Terverifikasi:{" "}
                                </span>
                                <strong className="text-foreground">
                                  {verifiedCostValue
                                    ? `Rp ${formatCurrency(verifiedCostValue)}`
                                    : "Belum lengkap / belum ada"}
                                </strong>
                              </div>
                            </div>
                          )}

                          <ul className="m-0 grid list-none gap-2.5 p-0">
                            {purchase.lines.map((line) => (
                              <li
                                key={line.id}
                                className="space-y-2 rounded-xl border border-border bg-canvas/50 p-3"
                              >
                                <div className="flex flex-wrap items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <strong className="block truncate text-sm">
                                      {line.name}
                                    </strong>
                                    <span className="text-xs text-muted-foreground tabular-nums">
                                      {line.sku} · Diterima{" "}
                                      {displayQty(line.received_qty, line.base_unit)} /{" "}
                                      {displayQty(line.ordered_qty, line.base_unit)} · Sisa{" "}
                                      {displayQty(line.remaining_qty, line.base_unit)}
                                    </span>
                                  </div>
                                  {line.received_qty !== "0" && (
                                    <Button asChild variant="outline" size="sm">
                                      <Link href={`/labels?item=${encodeURIComponent(line.item_id)}`}>
                                        <Printer aria-hidden="true" className="size-3.5" />
                                        Label
                                      </Link>
                                    </Button>
                                  )}
                                </div>

                                {capabilities?.viewCosts && (
                                  <div className="text-xs text-muted-foreground tabular-nums">
                                    {line.unit_price == null
                                      ? "Harga pesanan belum diketahui"
                                      : `Harga pesanan: Rp ${formatUnitCost(line.unit_price)} / ${line.base_unit}`}
                                    {line.received_costs?.map((cost, idx) => (
                                      <span key={`${line.id}-c-${idx}`} className="block">
                                        Biaya penerimaan ({displayQty(cost.quantity, line.base_unit)}
                                        ):{" "}
                                        {cost.unit_cost == null
                                          ? "belum diketahui"
                                          : `Rp ${formatUnitCost(cost.unit_cost)} / ${line.base_unit}`}
                                      </span>
                                    ))}
                                    {line.remaining_closed &&
                                      ` · Sisa ditutup${line.closed_reason ? `: ${line.closed_reason}` : ""}`}
                                  </div>
                                )}

                                {role === "management" &&
                                  qtyMicros(line.remaining_qty, line.base_unit) > 0n &&
                                  !line.remaining_closed && (
                                    <div className="flex flex-col gap-2 border-t border-border/70 pt-2 sm:flex-row">
                                      <Input
                                        aria-label={`Alasan penutupan ${line.name}`}
                                        disabled={syncBlocked}
                                        value={closeReason[line.id] ?? ""}
                                        onChange={(e) =>
                                          setCloseReason((current) => ({
                                            ...current,
                                            [line.id]: e.target.value,
                                          }))
                                        }
                                        placeholder="Alasan tutup sisa (CANCEL_REMAINDER)…"
                                      />
                                      <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        disabled={
                                          busy ||
                                          syncBlocked ||
                                          Boolean(journal) ||
                                          journalBlocked ||
                                          !(closeReason[line.id] ?? "").trim()
                                        }
                                        onClick={() => void closeRemainder(line)}
                                      >
                                        Tutup Sisa PO
                                      </Button>
                                    </div>
                                  )}
                              </li>
                            ))}
                          </ul>
                        </Card>
                      );
                    })
                  )}
                </div>
              </TabsContent>
            )}
          </Tabs>
        )}
      </div>

      {/* Responsive Receiving / PO Detail Sheet (Desktop) / Drawer (Mobile) */}
      {(() => {
        const purchaserDetailBody = selectedPo ? (
          <div className="space-y-3 overflow-y-auto no-scrollbar pr-1">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-muted/50 px-3 py-2 text-xs">
              <span className="text-muted-foreground">
                {selectedPo.created_by} ·{" "}
                {new Date(selectedPo.created_at).toLocaleString("id-ID", {
                  timeZone: "Asia/Makassar",
                })}{" "}
                WITA
              </span>
              <Badge tone={statusTone[selectedPo.status]}>{statusLabel[selectedPo.status]}</Badge>
            </div>
            {selectedPo.reference_no && (
              <p className="m-0 text-xs text-muted-foreground">
                Referensi: <strong className="text-foreground">{selectedPo.reference_no}</strong>
              </p>
            )}
            <ul className="m-0 flex min-w-0 list-none flex-col gap-2 p-0">
              {selectedPo.lines.map((line) => (
                <li
                  key={line.id}
                  className="w-full max-w-full min-w-0 overflow-hidden box-border space-y-1.5 rounded-xl border border-border bg-card p-3 text-xs"
                >
                  <div className="flex min-w-0 items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <strong className="block truncate text-xs font-semibold text-foreground">
                        {line.name}
                      </strong>
                      <span className="text-[11px] text-muted-foreground tabular-nums">
                        {line.sku} · Diterima {displayQty(line.received_qty, line.base_unit)} /{" "}
                        {displayQty(line.ordered_qty, line.base_unit)} · Sisa{" "}
                        {displayQty(line.remaining_qty, line.base_unit)}
                      </span>
                    </div>
                    {line.received_qty !== "0" && (
                      <Button asChild variant="outline" size="sm" className="h-8 shrink-0 text-xs">
                        <Link href={`/labels?item=${encodeURIComponent(line.item_id)}`}>
                          <Printer aria-hidden="true" className="size-3.5" />
                          Label
                        </Link>
                      </Button>
                    )}
                  </div>
                  <div className="text-[11px] text-muted-foreground tabular-nums">
                    {line.unit_price == null
                      ? "Harga pesanan belum diketahui"
                      : `Harga pesanan: Rp ${formatUnitCost(line.unit_price)} / ${line.base_unit}`}
                    {line.received_costs?.map((cost, idx) => (
                      <span key={`${line.id}-c-${idx}`} className="block">
                        Biaya penerimaan ({displayQty(cost.quantity, line.base_unit)}):{" "}
                        {cost.unit_cost == null
                          ? "belum diketahui"
                          : `Rp ${formatUnitCost(cost.unit_cost)} / ${line.base_unit}`}
                      </span>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ) : null;

        const drawerTitle = isPurchaser
          ? `Detail PO #${selectedPo?.id.slice(0, 8)}${selectedPo?.supplier ? ` · ${selectedPo.supplier}` : ""}`
          : `${isBarista ? "Receive Goods" : "Terima Barang"} · PO #${selectedPo?.id.slice(0, 8)}`;
        const drawerDescription = isPurchaser
          ? "Ringkasan item pesanan, status penerimaan, dan perbandingan biaya."
          : isBarista
            ? "Enter physical quantities received. Leave unreceived lines blank."
            : "Masukkan jumlah fisik yang diterima. Kosongkan baris yang belum tiba.";
        const drawerBody = isPurchaser ? purchaserDetailBody : receivingDrawerBody;

        return isMobile ? (
          <Drawer
            open={!!selectedPo}
            onOpenChange={(open) => {
              if (!open) setSelectedPoId(null);
            }}
          >
            <DrawerContent className="h-[88dvh]">
              <DrawerHeader>
                <DrawerTitle>{drawerTitle}</DrawerTitle>
                <DrawerDescription>{drawerDescription}</DrawerDescription>
              </DrawerHeader>
              {drawerBody}
            </DrawerContent>
          </Drawer>
        ) : (
          <Sheet
            open={!!selectedPo}
            onOpenChange={(open) => {
              if (!open) setSelectedPoId(null);
            }}
          >
            <SheetContent side="right">
              <SheetHeader>
                <SheetTitle>{drawerTitle}</SheetTitle>
                <SheetDescription>{drawerDescription}</SheetDescription>
              </SheetHeader>
              {drawerBody}
            </SheetContent>
          </Sheet>
        );
      })()}

      {/* Confirmation Dialog */}
      <Dialog
        open={!!review}
        onOpenChange={(open) => {
          if (!open) setReview(null);
        }}
      >
        <DialogContent onOpenAutoFocus={(e) => e.preventDefault()}>
          <DialogHeader>
            <DialogTitle>{review?.title}</DialogTitle>
            <DialogDescription>{review?.description}</DialogDescription>
          </DialogHeader>
          <ul className="my-3 grid list-none gap-2 p-0 text-sm">
            {review?.kind === "purchase" &&
              draft.map((line) => (
                <li
                  key={line.request_line_id}
                  className="flex justify-between rounded-lg bg-canvas px-3 py-2 tabular-nums"
                >
                  <span>
                    {selectedRequest?.lines.find((row) => row.id === line.request_line_id)?.name}
                  </span>
                  <strong>
                    {line.quantity} {line.expected_unit}
                    {line.unit_price ? ` · Rp ${line.unit_price}` : ""}
                  </strong>
                </li>
              ))}
            {review?.kind === "receiving" &&
              purchases
                .find((p) => p.id === (review.payload as { purchase_id: string }).purchase_id)
                ?.lines.filter((line) => {
                  try {
                    return qtyMicros(receiving[line.id] || "0", line.base_unit) > 0n;
                  } catch {
                    return false;
                  }
                })
                .map((line) => {
                  const diff =
                    qtyMicros(line.remaining_qty, line.base_unit) -
                    qtyMicros(receiving[line.id], line.base_unit);
                  return (
                    <li
                      key={line.id}
                      className="flex justify-between rounded-lg bg-canvas px-3 py-2 tabular-nums"
                    >
                      <span>{line.name}</span>
                      <strong>
                        +{receiving[line.id]} {line.base_unit} (sisa{" "}
                        {formatMicros(diff > 0n ? diff : 0n)})
                      </strong>
                    </li>
                  );
                })}
          </ul>
          {review?.kind === "receiving" &&
            typeof (review.payload as { over_receive_reason?: unknown }).over_receive_reason ===
              "string" && (
              <p className="text-xs text-muted-foreground">
                Alasan Management:{" "}
                {(review.payload as { over_receive_reason: string }).over_receive_reason}
              </p>
            )}
          {review?.kind === "valuation" && (
            <p className="text-xs text-muted-foreground tabular-nums">
              Biaya baru: Rp {(review.payload as { new_unit_cost: string }).new_unit_cost} / unit.
            </p>
          )}
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">
                {isBarista ? "Back" : "Kembali"}
              </Button>
            </DialogClose>
            <Button
              type="button"
              onClick={() => review && void commit(review)}
              disabled={busy}
            >
              {busy ? (
                <Spinner className="size-4" />
              ) : (
                <CircleDollarSign aria-hidden="true" className="size-4" />
              )}
              {isBarista ? "Confirm & Post" : "Konfirmasi & Posting"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={bulkReceiveConfirmOpen} onOpenChange={setBulkReceiveConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {isBarista ? "Receive all items as ordered?" : "Terima semua sesuai pesanan?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {isBarista
                ? `All items on PO #${selectedPo?.id.slice(0, 8)} will be filled with their remaining ordered quantities.`
                : `Seluruh item pada PO #${selectedPo?.id.slice(0, 8)} akan diisi sesuai sisa jumlah pesanan.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{isBarista ? "Cancel" : "Batal"}</AlertDialogCancel>
            <AlertDialogAction
              variant="default"
              onClick={() => {
                if (selectedPo) {
                  const filled: Record<string, string> = {};
                  for (const line of selectedPo.lines) {
                    if (!line.remaining_closed && qtyMicros(line.remaining_qty, line.base_unit) > 0n) {
                      filled[line.id] = line.remaining_qty;
                    }
                  }
                  setReceiving(filled);
                }
                setBulkReceiveConfirmOpen(false);
              }}
            >
              {isBarista ? "Yes, Fill All" : "Ya, Isi Semua"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
