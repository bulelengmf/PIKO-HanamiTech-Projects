"use client";
import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Calendar, Download, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { AccessDenied, EmptyState, Feedback } from "@/components/ui/feedback";
import { ReportSkeleton } from "@/components/ui/workspace-skeletons";
import { api, ClientError } from "@/lib/client-api";
import type { Profile } from "@/features/inventory/domain";
import {
  reportCurrency,
  reportDecimal,
  reportDefaults,
  reportNames,
  validateReportQuery,
  type ReportKind,
  type ReportResult,
  type ReportRow,
} from "./report-domain";

type User = Profile & { user_id: string; display_name: string };

const time = (value: string) =>
  new Date(value).toLocaleString("id-ID", {
    timeZone: "Asia/Makassar",
    dateStyle: "medium",
    timeStyle: "short",
  }) + " WITA";

const sourceLabels: Record<string, string> = {
  STOCK: "Saldo akhir",
  ORDERED: "Dipesan",
  RECEIVED: "Diterima",
  NON_SALE_USAGE: "Pemakaian internal",
  SALE_FALLBACK: "Penjualan darurat",
  CSV_SALE: "Penjualan CSV",
  WASTE: "Waste",
  COUNT_VARIANCE: "Selisih opname",
};

const sourceHref = (report: ReportKind, row: ReportRow) =>
  report === "variance"
    ? `/stock-counts?count=${encodeURIComponent(row.source_id ?? "")}&item=${encodeURIComponent(row.item_id ?? "")}`
    : report === "purchases"
      ? "/purchases"
      : report === "consumption" || report === "waste"
        ? "/usage"
        : report === "stock"
          ? "/stock"
          : null;

function witaDateString(offsetDays = 0): string {
  const now = new Date();
  const target = new Date(now.getTime() + offsetDays * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Makassar",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(target);
}

function witaMonthStart(): string {
  const today = witaDateString(0);
  return today.slice(0, 8) + "01";
}

export default function ReportWorkspace() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [report, setReport] = useState<ReportKind>("stock");
  const [dates, setDates] = useState(reportDefaults);
  const [actor, setActor] = useState("");
  const [action, setAction] = useState("");
  const [result, setResult] = useState<ReportResult | null>(null);
  const [query, setQuery] = useState<URLSearchParams | null>(null);
  const [offset, setOffset] = useState(0);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const me = await api<User>("auth/me");
        if (!active) return;
        setUser(me);
        if (me.role !== "management") return;
        const params = new URLSearchParams({ report: "stock", ...reportDefaults() });
        const response = await api<ReportResult>(`management/reports?${params}`);
        if (active) {
          setResult(response);
          setQuery(params);
        }
      } catch (e) {
        if (active) {
          if (e instanceof ClientError && e.status === 401) router.replace("/login");
          else setError(e instanceof Error ? e.message : "Laporan belum tersedia.");
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [router]);

  useEffect(() => {
    function handlePullRefresh(event: Event) {
      if (!query) return;
      const register = (event as CustomEvent<{ register?: (p: Promise<unknown>) => void }>).detail
        ?.register;
      register?.(load(query, offset));
    }
    window.addEventListener("piko:refresh", handlePullRefresh);
    return () => window.removeEventListener("piko:refresh", handlePullRefresh);
  });

  async function load(params: URLSearchParams, nextOffset = 0) {
    params = new URLSearchParams(params);
    params.set("offset", String(nextOffset));
    try {
      validateReportQuery(params);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Periode tidak sah.");
      return;
    }
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const response = await api<ReportResult>(`management/reports?${params}`);
      setResult(response);
      setQuery(params);
      setOffset(nextOffset);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Laporan belum tersedia.");
    } finally {
      setBusy(false);
    }
  }

  function runWith(nextReport: ReportKind, nextDates = dates) {
    const params = new URLSearchParams({ report: nextReport, ...nextDates });
    if (nextReport === "audit") {
      if (actor.trim()) params.set("actor", actor.trim());
      if (action.trim()) params.set("action", action.trim());
    }
    void load(params);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    runWith(report, dates);
  }

  function applyPreset(preset: "today" | "yesterday" | "7d" | "month") {
    const today = witaDateString(0);
    const next =
      preset === "today"
        ? { start: today, end: today }
        : preset === "yesterday"
          ? { start: witaDateString(-1), end: witaDateString(-1) }
          : preset === "7d"
            ? { start: witaDateString(-6), end: today }
            : { start: witaMonthStart(), end: today };
    setDates(next);
    runWith(report, next);
  }

  function exportCsv() {
    if (!result || !result.rows.length) return;
    const escape = (val: unknown) => {
      const str = String(val ?? "");
      return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
    };
    const headers = [
      "id",
      "name",
      "kind",
      "quantity",
      "base_unit",
      "value_idr",
      "occurred_at_utc",
      "actor",
      "reason",
    ];
    const lines = [
      headers.join(","),
      ...result.rows.map((r) =>
        [
          r.id,
          r.name,
          sourceLabels[r.kind] ?? r.kind,
          r.quantity ?? "",
          r.base_unit ?? "",
          r.value ?? "",
          r.occurred_at,
          r.actor ?? "",
          r.reason ?? "",
        ]
          .map(escape)
          .join(","),
      ),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `piko-${result.report}-${result.start}-${result.end}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  if (!loading && user && user.role !== "management") {
    return <AccessDenied />;
  }

  return (
    <>
      <div className="space-y-3 pb-24 md:pb-0 animate-piko-fade-up motion-reduce:animate-none">
        {error && <Feedback tone="danger">{error}</Feedback>}

        {loading ? (
          <ReportSkeleton label="Memuat laporan…" />
        ) : (
          user?.role === "management" && (
            <div className="space-y-4 animate-piko-fade-up motion-reduce:animate-none">
              {/* 6-Report Tabs */}
              <Tabs
                value={report}
                onValueChange={(next) => {
                  const nextKind = next as ReportKind;
                  setReport(nextKind);
                  runWith(nextKind, dates);
                }}
              >
                <TabsList className="w-full justify-start overflow-x-auto no-scrollbar">
                  {Object.entries(reportNames).map(([key, name]) => (
                    <TabsTrigger key={key} value={key}>
                      {name}
                    </TabsTrigger>
                  ))}
                </TabsList>
              </Tabs>

              {/* Date Presets & Custom Filter */}
              <div className="rounded-xl border border-border bg-card p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Calendar aria-hidden="true" className="mr-1 size-4 text-muted-foreground" />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-9 text-xs"
                      disabled={busy}
                      onClick={() => applyPreset("today")}
                    >
                      Hari Ini
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-9 text-xs"
                      disabled={busy}
                      onClick={() => applyPreset("yesterday")}
                    >
                      Kemarin
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-9 text-xs"
                      disabled={busy}
                      onClick={() => applyPreset("7d")}
                    >
                      7 Hari
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-9 text-xs"
                      disabled={busy}
                      onClick={() => applyPreset("month")}
                    >
                      Bulan Ini
                    </Button>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-9 text-xs"
                    disabled={busy || !result?.rows.length}
                    onClick={exportCsv}
                  >
                    <Download aria-hidden="true" className="size-3.5" />
                    Export CSV
                  </Button>
                </div>

                <form
                  onSubmit={submit}
                  className="grid items-end gap-2.5 sm:grid-cols-2 lg:grid-cols-5"
                >
                  <label className="grid gap-1 text-xs font-semibold">
                    Dari tanggal (WITA)
                    <Input
                      type="date"
                      value={dates.start}
                      min="2000-01-01"
                      max="2100-12-31"
                      onChange={(e) => setDates((d) => ({ ...d, start: e.target.value }))}
                      required
                      disabled={busy}
                      className="h-9 min-h-9 py-0 text-xs"
                    />
                  </label>
                  <label className="grid gap-1 text-xs font-semibold">
                    Sampai tanggal (WITA)
                    <Input
                      type="date"
                      value={dates.end}
                      min="2000-01-01"
                      max="2100-12-31"
                      onChange={(e) => setDates((d) => ({ ...d, end: e.target.value }))}
                      required
                      disabled={busy}
                      className="h-9 min-h-9 py-0 text-xs"
                    />
                  </label>
                  {report === "audit" && (
                    <>
                      <label className="grid gap-1 text-xs font-semibold">
                        UUID aktor
                        <Input
                          value={actor}
                          onChange={(e) => setActor(e.target.value)}
                          placeholder="Semua aktor"
                          disabled={busy}
                          className="h-9 min-h-9 py-0 text-xs"
                        />
                      </label>
                      <label className="grid gap-1 text-xs font-semibold">
                        Tipe aktivitas
                        <Input
                          value={action}
                          onChange={(e) => setAction(e.target.value)}
                          placeholder="Contoh: COUNT_POSTED"
                          maxLength={80}
                          disabled={busy}
                          className="h-9 min-h-9 py-0 text-xs"
                        />
                      </label>
                    </>
                  )}
                  <Button type="submit" disabled={busy} className="h-9 text-xs">
                    <Search aria-hidden="true" className="size-3.5" />
                    Tampilkan
                  </Button>
                </form>
              </div>

              {busy ? (
                <ReportSkeleton label="Memuat laporan…" />
              ) : (
                result && (
                  <div className="space-y-4 animate-piko-fade-up motion-reduce:animate-none">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                      <strong className="text-sm text-foreground">
                        {reportNames[result.report]}
                      </strong>
                      <span className="tabular-nums">
                        {result.start}–{result.end} WITA ·{" "}
                        {result.total} {result.report === "stock" ? "item" : "baris"}
                      </span>
                    </div>

                    {result.report === "consumption" && (
                      <Feedback>
                        CSV/BOM belum tersedia. Konsumsi mencakup pemakaian manual dan fallback
                        yang telah diposting.
                      </Feedback>
                    )}
                    {result.report === "variance" && (
                      <Feedback>
                        Hanya sesi opname terposting.
                      </Feedback>
                    )}

                    {/* KPI Summary Cards */}
                    {result.report !== "audit" && (
                      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
                        {result.report === "purchases" ? (
                          <>
                            <Card className="p-4">
                              <span className="text-xs font-semibold text-muted-foreground">
                                Nilai Dipesan (Diketahui)
                              </span>
                              <div className="mt-1 text-xl font-bold tabular-nums">
                                Rp {reportCurrency(result.summary.ordered_known_value)}
                              </div>
                            </Card>
                            <Card className="p-4">
                              <span className="text-xs font-semibold text-muted-foreground">
                                Nilai Diterima (Diketahui)
                              </span>
                              <div className="mt-1 text-xl font-bold text-primary tabular-nums">
                                Rp {reportCurrency(result.summary.received_known_value)}
                              </div>
                            </Card>
                          </>
                        ) : (
                          <Card className="p-4">
                            <span className="text-xs font-semibold text-muted-foreground">
                              Nilai Diketahui
                            </span>
                            <div className="mt-1 text-xl font-bold text-primary tabular-nums">
                              {result.summary.known_value === null
                                ? "Belum diketahui"
                                : "Rp " + reportCurrency(result.summary.known_value)}
                            </div>
                          </Card>
                        )}
                        <Card className="p-4">
                          <span className="text-xs font-semibold text-muted-foreground">
                            Data Biaya Belum Lengkap
                          </span>
                          <div className="mt-1 text-xl font-bold tabular-nums">
                            {result.summary.missing_cost_count}{" "}
                            <span className="text-sm font-medium text-muted-foreground">
                              {result.report === "stock" ? "item" : "baris"}
                            </span>
                          </div>
                        </Card>
                      </div>
                    )}

                    {!!result.item_totals?.length && (
                      <section className="space-y-2" aria-label="Total per item">
                        <h2 className="m-0 text-sm font-bold">Total Periode per Item</h2>
                        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                          {result.item_totals.map((item) => (
                            <Card key={item.item_id} className="space-y-1 p-3.5 text-xs">
                              <strong className="block text-sm">{item.name}</strong>
                              <div className="font-semibold tabular-nums">
                                {reportDecimal(item.quantity)} {item.base_unit}
                              </div>
                              <div className="text-muted-foreground tabular-nums">
                                Nilai: Rp {reportCurrency(item.known_value)}
                              </div>
                              {item.missing_cost_count > 0 && (
                                <Badge tone="warning">
                                  {item.missing_cost_count} biaya belum lengkap
                                </Badge>
                              )}
                            </Card>
                          ))}
                        </div>
                      </section>
                    )}

                    {!result.rows.length ? (
                      <EmptyState title="Belum ada data pada periode ini">
                        Pilih periode lain atau periksa transaksi sumber.
                      </EmptyState>
                    ) : (
                      <>
                        {/* Mobile Cards */}
                        <div className="grid gap-2.5 md:hidden">
                          {result.rows.map((row) => (
                            <Card key={row.id} className="min-w-0 space-y-2 overflow-hidden p-3.5 text-sm">
                              <div className="flex min-w-0 items-start justify-between gap-2">
                                <div className="min-w-0 flex-1">
                                  <strong title={row.name} className="block truncate text-xs font-semibold">
                                    {row.name}
                                  </strong>
                                  <span className="block truncate text-[11px] text-muted-foreground">
                                    {sourceLabels[row.kind] ?? row.kind} · {time(row.occurred_at)}
                                    {row.actor && ` · ${row.actor}`}
                                  </span>
                                </div>
                                {result.report !== "audit" && (
                                  <div className="shrink-0 text-right tabular-nums">
                                    <div className="text-xs font-bold">
                                      {row.quantity === null
                                        ? "—"
                                        : `${reportDecimal(row.quantity)} ${row.base_unit}`}
                                    </div>
                                    <div className="text-[11px] text-muted-foreground">
                                      {row.value === null
                                        ? reportCurrency(null)
                                        : "Rp " + reportCurrency(row.value)}
                                    </div>
                                  </div>
                                )}
                              </div>
                              {row.reason && (
                                <p className="m-0 border-t border-border/50 pt-2 text-xs text-muted-foreground">
                                  {row.reason}
                                </p>
                              )}
                            </Card>
                          ))}
                        </div>

                        {/* Desktop Table */}
                        <div className="hidden overflow-hidden rounded-xl border border-border bg-card md:block">
                          <Table aria-label="Baris laporan">
                            <TableHeader className="sticky top-0 z-10 bg-card shadow-[0_1px_0_0_var(--color-border)]">
                              <TableRow>
                                <TableHead scope="col">
                                  {result.report === "audit" ? "Aktivitas" : "Barang & Sumber"}
                                </TableHead>
                                {result.report !== "audit" && (
                                  <>
                                    <TableHead scope="col" className="text-right">
                                      Kuantitas
                                    </TableHead>
                                    <TableHead scope="col" className="text-right">
                                      Nilai (IDR)
                                    </TableHead>
                                  </>
                                )}
                                <TableHead scope="col">Catatan & Sumber</TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {result.rows.map((row) => (
                                <TableRow key={row.id}>
                                  <TableCell>
                                    <div className="font-semibold">{row.name}</div>
                                    <div className="text-xs text-muted-foreground">
                                      {sourceLabels[row.kind] ?? row.kind} ·{" "}
                                      {time(row.occurred_at)}
                                      {row.actor && ` · ${row.actor}`}
                                    </div>
                                  </TableCell>
                                  {result.report !== "audit" && (
                                    <>
                                      <TableCell className="text-right font-semibold tabular-nums">
                                        {row.quantity === null
                                          ? "Belum dihitung"
                                          : `${reportDecimal(row.quantity)} ${row.base_unit}`}
                                      </TableCell>
                                      <TableCell className="text-right tabular-nums">
                                        {row.value === null
                                          ? reportCurrency(null)
                                          : "Rp " + reportCurrency(row.value)}
                                      </TableCell>
                                    </>
                                  )}
                                  <TableCell>
                                    <div className="space-y-1 text-xs">
                                      {row.reason && <div>{row.reason}</div>}
                                      <details>
                                        <summary className="cursor-pointer font-semibold text-primary">
                                          Transaksi sumber
                                        </summary>
                                        <dl className="mt-1 grid grid-cols-[max-content_1fr] gap-x-3 gap-y-0.5 text-muted-foreground">
                                          <dt>ID sumber</dt>
                                          <dd className="m-0 font-mono">
                                            {row.source_id ?? row.id}
                                          </dd>
                                          {row.item_id && (
                                            <>
                                              <dt>ID barang</dt>
                                              <dd className="m-0 font-mono">{row.item_id}</dd>
                                            </>
                                          )}
                                          {row.actor_id && (
                                            <>
                                              <dt>UUID aktor</dt>
                                              <dd className="m-0 font-mono">{row.actor_id}</dd>
                                            </>
                                          )}
                                        </dl>
                                        {sourceHref(result.report, row) && (
                                          <a
                                            href={sourceHref(result.report, row)!}
                                            className="mt-1 inline-block font-semibold underline"
                                          >
                                            Buka modul sumber
                                          </a>
                                        )}
                                      </details>
                                    </div>
                                  </TableCell>
                                </TableRow>
                              ))}
                            </TableBody>
                          </Table>
                        </div>
                      </>
                    )}

                    <nav
                      aria-label="Halaman laporan"
                      className="flex flex-wrap items-center justify-between gap-3 pt-2"
                    >
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busy || offset === 0}
                        onClick={() => query && void load(query, Math.max(0, offset - 25))}
                      >
                        Sebelumnya
                      </Button>
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {result.total === 0 ? 0 : offset + 1}–
                        {Math.min(offset + 25, result.total)} dari {result.total}
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busy || offset + 25 >= result.total}
                        onClick={() => query && void load(query, offset + 25)}
                      >
                        Berikutnya
                      </Button>
                    </nav>
                  </div>
                )
              )}
            </div>
          )
        )}
      </div>
    </>
  );
}
