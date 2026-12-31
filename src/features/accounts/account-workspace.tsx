"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Search, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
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
import { ManagementTableSkeleton } from "@/components/ui/workspace-skeletons";
import { useIsMobile } from "@/hooks/use-mobile";
import { api, ClientError } from "@/lib/client-api";
import { operationKey } from "@/lib/operation-key";
import type { Profile, Role } from "@/features/inventory/domain";
import { validateUserUpdate, type Account, type UserUpdate } from "./account-domain";
import { isRejectedAccountAttempt } from "./account-recovery";

type User = Profile & { user_id: string; display_name: string };
type Journal = { key: string; payload: UserUpdate };

const roles: Record<Role, string> = {
  barista: "Barista",
  purchaser: "Purchaser",
  management: "Management",
};

const roleTones: Record<Role, "default" | "info" | "neutral"> = {
  management: "default",
  purchaser: "info",
  barista: "neutral",
};

const storageKey = (id: string) => `piko:accounts:${id}`;

function readJournal(id: string): Journal | null {
  const raw = localStorage.getItem(storageKey(id));
  if (!raw) return null;
  const stored = JSON.parse(raw);
  const payload = validateUserUpdate(stored?.payload);
  if (
    typeof stored.key !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      stored.key,
    ) ||
    JSON.stringify(payload) !== JSON.stringify(stored.payload)
  )
    throw new Error(
      "Jurnal perubahan akun tidak sah. Minta operator memeriksa status sebelum melanjutkan.",
    );
  return { key: stored.key, payload };
}

function AccountRow({
  account,
  isLastManager,
  disabled,
  onReview,
}: {
  account: Account;
  isLastManager: boolean;
  disabled: boolean;
  onReview: (value: UserUpdate) => void;
}) {
  const [role, setRole] = useState<Role>(account.role);
  const [active, setActive] = useState(account.is_active);
  const [reason, setReason] = useState("");
  const blocked = disabled || account.provisioning_state !== "ready" || !account.identity_ready;
  const changed = role !== account.role || active !== account.is_active;

  return (
    <TableRow>
      <TableCell className="max-w-[220px]">
        <div title={account.display_name} className="truncate text-xs font-semibold text-foreground">
          {account.display_name}
        </div>
        <div
          title={account.email ?? "Identitas Auth belum tersedia"}
          className="truncate text-[11px] text-muted-foreground"
        >
          {account.email ?? "Identitas Auth belum tersedia"}
        </div>
        {(!account.identity_ready || account.provisioning_state !== "ready") && (
          <Badge tone="warning" className="mt-1">
            Pemulihan dibutuhkan
          </Badge>
        )}
        {isLastManager && (
          <Badge tone="info" className="mt-1">
            <ShieldAlert aria-hidden="true" className="size-3" />
            Akun Management Terakhir
          </Badge>
        )}
      </TableCell>
      <TableCell>
        <div className="flex items-center gap-2">
          <Badge tone={roleTones[account.role]}>{roles[account.role]}</Badge>
          <Select
            aria-label={`Role ${account.display_name}`}
            value={role}
            disabled={blocked || isLastManager}
            onChange={(e) => setRole(e.target.value as Role)}
            className="h-8 min-h-8 w-32 py-0 text-xs"
          >
            {Object.entries(roles).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </div>
      </TableCell>
      <TableCell>
        <div className="flex items-center gap-2">
          <Switch
            aria-label={`Akun aktif ${account.display_name}`}
            checked={active}
            disabled={blocked || isLastManager}
            onCheckedChange={setActive}
          />
          <Badge tone={active ? "success" : "neutral"}>
            {active ? "Aktif" : "Nonaktif"}
          </Badge>
        </div>
      </TableCell>
      <TableCell>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <Input
            aria-label={`Alasan perubahan ${account.display_name}`}
            value={reason}
            disabled={blocked || isLastManager}
            maxLength={2000}
            placeholder="Alasan audit (wajib)…"
            onChange={(e) => setReason(e.target.value)}
            className="h-8 min-h-8 max-md:min-h-8 py-0 text-xs max-md:text-xs"
          />
          <Button
            type="button"
            size="sm"
            className="h-8 shrink-0 text-xs"
            disabled={blocked || isLastManager || !reason.trim() || !changed}
            onClick={() =>
              onReview(
                validateUserUpdate({
                  user_id: account.user_id,
                  role,
                  is_active: active,
                  revision: account.revision,
                  reason,
                }),
              )
            }
          >
            Simpan
          </Button>
        </div>
      </TableCell>
    </TableRow>
  );
}

function AccountMobileCard({
  account,
  isLastManager,
  disabled,
  onReview,
}: {
  account: Account;
  isLastManager: boolean;
  disabled: boolean;
  onReview: (value: UserUpdate) => void;
}) {
  const [role, setRole] = useState<Role>(account.role);
  const [active, setActive] = useState(account.is_active);
  const [reason, setReason] = useState("");
  const blocked = disabled || account.provisioning_state !== "ready" || !account.identity_ready;
  const changed = role !== account.role || active !== account.is_active;

  return (
    <Card className="w-full max-w-full min-w-0 space-y-2.5 overflow-hidden p-3.5">
      <div className="flex min-w-0 items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div title={account.display_name} className="truncate text-sm font-semibold text-foreground">
            {account.display_name}
          </div>
          <div
            title={account.email ?? "Identitas Auth belum tersedia"}
            className="truncate text-[11px] text-muted-foreground"
          >
            {account.email ?? "Identitas Auth belum tersedia"}
          </div>
        </div>
        <Badge tone={roleTones[account.role]} className="shrink-0">
          {roles[account.role]}
        </Badge>
      </div>

      {(!account.identity_ready || account.provisioning_state !== "ready" || isLastManager) && (
        <div className="flex flex-wrap gap-1.5">
          {(!account.identity_ready || account.provisioning_state !== "ready") && (
            <Badge tone="warning">Pemulihan dibutuhkan</Badge>
          )}
          {isLastManager && (
            <Badge tone="info">
              <ShieldAlert aria-hidden="true" className="size-3" />
              Akun Management Terakhir
            </Badge>
          )}
        </div>
      )}

      <div className="flex items-center justify-between gap-2 border-t border-border/50 pt-2.5">
        <Select
          aria-label={`Role ${account.display_name}`}
          value={role}
          disabled={blocked || isLastManager}
          onChange={(e) => setRole(e.target.value as Role)}
          className="h-8 min-h-8 w-36 py-0 text-xs"
        >
          {Object.entries(roles).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
        <div className="flex items-center gap-2">
          <Switch
            aria-label={`Akun aktif ${account.display_name}`}
            checked={active}
            disabled={blocked || isLastManager}
            onCheckedChange={setActive}
          />
          <span className="text-xs font-medium text-foreground">
            {active ? "Aktif" : "Nonaktif"}
          </span>
        </div>
      </div>

      <div className="flex items-center gap-2 border-t border-border/50 pt-2.5">
        <Input
          aria-label={`Alasan perubahan ${account.display_name}`}
          value={reason}
          disabled={blocked || isLastManager}
          maxLength={2000}
          placeholder="Alasan audit…"
          onChange={(e) => setReason(e.target.value)}
          className="h-8 min-h-8 max-md:min-h-8 min-w-0 flex-1 py-0 text-xs max-md:text-xs"
        />
        <Button
          type="button"
          size="sm"
          className="h-8 shrink-0 text-xs"
          disabled={blocked || isLastManager || !reason.trim() || !changed}
          onClick={() =>
            onReview(
              validateUserUpdate({
                user_id: account.user_id,
                role,
                is_active: active,
                revision: account.revision,
                reason,
              }),
            )
          }
        >
          Simpan
        </Button>
      </div>
    </Card>
  );
}

export default function AccountWorkspace() {
  const router = useRouter();
  const isMobile = useIsMobile();
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<"all" | Role>("all");
  const [user, setUser] = useState<User | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [syncBlocked, setSyncBlocked] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [review, setReview] = useState<UserUpdate | null>(null);
  const [journal, setJournal] = useState<Journal | null>(null);
  const [journalBlocked, setJournalBlocked] = useState(false);

  const refresh = useCallback(async () => {
    const me = await api<User>("auth/me");
    setUser(me);
    if (me.role !== "management") {
      setLoading(false);
      return;
    }
    try {
      setJournal(readJournal(me.user_id));
      setJournalBlocked(false);
    } catch (failure) {
      setJournalBlocked(true);
      setError(
        failure instanceof Error ? failure.message : "Jurnal lokal belum dapat dibaca.",
      );
    }
    setAccounts(await api<Account[]>("management/users"));
    setSyncBlocked(false);
    setLoading(false);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void refresh().catch((failure) => {
        if (failure instanceof ClientError && failure.status === 401)
          router.replace("/login");
        setError(
          failure instanceof Error ? failure.message : "Data akun belum tersedia.",
        );
        setLoading(false);
      });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [refresh, router]);

  useEffect(() => {
    function handlePullRefresh(event: Event) {
      const register = (event as CustomEvent<{ register?: (p: Promise<unknown>) => void }>).detail
        ?.register;
      const task = refresh().catch((failure) => {
        setError(failure instanceof Error ? failure.message : "Data akun belum tersedia.");
      });
      register?.(task);
    }
    window.addEventListener("piko:refresh", handlePullRefresh);
    return () => window.removeEventListener("piko:refresh", handlePullRefresh);
  }, [refresh]);

  async function commit(record: Journal, firstAttempt = false) {
    if (!user) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const encoded = JSON.stringify(record);
      const existing = readJournal(user.user_id);
      if (existing && JSON.stringify(existing) !== encoded)
        throw new Error("Operasi lain masih perlu dipastikan.");
      localStorage.setItem(storageKey(user.user_id), encoded);
      if (localStorage.getItem(storageKey(user.user_id)) !== encoded)
        throw new Error("Jurnal belum tersimpan.");
      setJournal(record);
    } catch {
      setJournalBlocked(true);
      setError(
        "Perubahan belum dikirim karena jurnal pemulihan gagal disimpan. Muat ulang untuk memeriksa operasi sebelumnya.",
      );
      setBusy(false);
      return;
    }
    try {
      const { user_id, ...body } = record.payload;
      const result = await api<{
        userId: string;
        revision: number;
        role: Role;
        is_active: boolean;
      }>(`management/users/${user_id}`, "PATCH", body, record.key);
      if (
        result.userId !== user_id ||
        result.revision !== record.payload.revision + 1 ||
        result.role !== record.payload.role ||
        result.is_active !== record.payload.is_active
      )
        throw new Error(
          "Respons perubahan belum sah. Periksa status melalui retry yang sama.",
        );
      setSyncBlocked(true);
      localStorage.removeItem(storageKey(user.user_id));
      if (localStorage.getItem(storageKey(user.user_id)) !== null)
        throw new Error(
          "Jurnal lokal belum terhapus. Periksa penyimpanan sebelum melanjutkan.",
        );
      setJournal(null);
      setReview(null);
      setNotice("Perubahan akun tersimpan dan diaudit.");
      if (user_id === user.user_id && (!result.is_active || result.role !== "management")) {
        router.replace("/login");
        return;
      }
      try {
        await refresh();
      } catch {
        setLoading(false);
        setError("");
        setNotice(
          "Perubahan akun tersimpan dan diaudit. Sinkronisasi gagal; aksi dikunci. Muat ulang sebelum melanjutkan.",
        );
      }
    } catch (failure) {
      setReview(null);
      if (isRejectedAccountAttempt(failure, firstAttempt)) {
        try {
          localStorage.removeItem(storageKey(user.user_id));
          if (localStorage.getItem(storageKey(user.user_id)) !== null)
            throw new Error("Jurnal belum terhapus.");
          setJournal(null);
        } catch {
          setJournalBlocked(true);
          setError(
            "Perubahan ditolak, tetapi jurnal lokal belum dapat dihapus. Periksa penyimpanan sebelum melanjutkan.",
          );
          return;
        }
        setSyncBlocked(true);
        setError(failure instanceof Error ? failure.message : "Perubahan ditolak.");
        await refresh().catch(() => {
          setLoading(false);
          setError(
            "Perubahan ditolak. Data akun belum diperbarui; aksi dikunci. Muat ulang.",
          );
        });
      } else {
        setError(
          `${failure instanceof Error ? failure.message : "Hasil perubahan belum diketahui."} Kirim ulang hanya perubahan dan key yang sama.`,
        );
      }
    } finally {
      setBusy(false);
    }
  }

  const activeReadyManagers = accounts.filter(
    (a) => a.role === "management" && a.is_active && a.provisioning_state === "ready" && a.identity_ready,
  );

  const visibleAccounts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return accounts.filter((a) => {
      if (roleFilter !== "all" && a.role !== roleFilter) return false;
      if (!q) return true;
      return `${a.display_name} ${a.email ?? ""}`.toLowerCase().includes(q);
    });
  }, [accounts, search, roleFilter]);

  if (!loading && user && user.role !== "management") {
    return <AccessDenied />;
  }

  return (
    <>
      <div className="space-y-3 pb-24 md:pb-0 animate-piko-fade-up motion-reduce:animate-none" aria-busy={loading || busy}>
        {!loading && accounts.length > 0 && (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative sm:w-72">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                type="search"
                aria-label="Cari staf"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama atau email…"
                className="h-9 min-h-9 max-md:min-h-9 py-0 pl-8 text-xs max-md:text-xs font-medium"
              />
            </div>
            <div className="sm:w-40">
              <Select
                aria-label="Filter role"
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value as "all" | Role)}
                className="h-9 min-h-9 py-0 text-xs"
              >
                <option value="all">Semua</option>
                <option value="management">Management</option>
                <option value="barista">Barista</option>
                <option value="purchaser">Purchaser</option>
              </Select>
            </div>
          </div>
        )}
        {error && <Feedback tone="danger">{error}</Feedback>}
        {notice && (
          <Feedback tone={syncBlocked ? "warning" : "success"}>{notice}</Feedback>
        )}

        {journal && (
          <Card className="space-y-2 border-warning/40 bg-warning-soft p-4">
            <h2 className="m-0 text-sm font-bold">Perubahan perlu dipastikan</h2>
            <p className="m-0 text-xs">
              Hasil sebelumnya belum diketahui. Retry memakai identitas akun, alasan, revisi, dan
              key yang tersimpan.
            </p>
            <Button
              type="button"
              size="sm"
              disabled={busy || journalBlocked}
              onClick={() => void commit(journal)}
            >
              Kirim ulang perubahan sama
            </Button>
          </Card>
        )}

        {loading ? (
          <ManagementTableSkeleton label="Memuat akun staf…" />
        ) : visibleAccounts.length === 0 ? (
          <EmptyState title={accounts.length === 0 ? "Belum ada akun" : "Akun tidak ditemukan"}>
            {accounts.length === 0
              ? "Akun yang sudah diprovisikan akan muncul di sini."
              : "Coba kata kunci atau filter role lain."}
          </EmptyState>
        ) : isMobile ? (
          <div className="grid gap-2.5">
            {visibleAccounts.map((account) => {
              const isLastManager =
                activeReadyManagers.length === 1 &&
                activeReadyManagers[0].user_id === account.user_id;
              return (
                <AccountMobileCard
                  key={`${account.user_id}:${account.revision}`}
                  account={account}
                  isLastManager={isLastManager}
                  disabled={busy || syncBlocked || Boolean(journal) || journalBlocked}
                  onReview={(value) => {
                    setError("");
                    setReview(value);
                  }}
                />
              );
            })}
          </div>
        ) : (
          <div className="overflow-hidden rounded-xl border border-border bg-card">
            <Table>
              <TableHeader className="sticky top-0 z-10 bg-card shadow-[0_1px_0_0_var(--color-border)]">
                <TableRow>
                  <TableHead scope="col">Staf</TableHead>
                  <TableHead scope="col">Role</TableHead>
                  <TableHead scope="col">Status Akun</TableHead>
                  <TableHead scope="col">Alasan & Simpan</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibleAccounts.map((account) => {
                  const isLastManager =
                    activeReadyManagers.length === 1 &&
                    activeReadyManagers[0].user_id === account.user_id;
                  return (
                    <AccountRow
                      key={`${account.user_id}:${account.revision}`}
                      account={account}
                      isLastManager={isLastManager}
                      disabled={busy || syncBlocked || Boolean(journal) || journalBlocked}
                      onReview={(value) => {
                        setError("");
                        setReview(value);
                      }}
                    />
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </div>

      <Dialog
        open={Boolean(review)}
        onOpenChange={(open) => {
          if (!open) setReview(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Tinjau Perubahan Akun</DialogTitle>
            <DialogDescription>
              Perubahan berlaku pada akses aplikasi dan tercatat dalam log audit.
            </DialogDescription>
          </DialogHeader>
          {review && (
            <div className="space-y-2 text-sm">
              <strong>
                {accounts.find((account) => account.user_id === review.user_id)?.display_name}
              </strong>
              <p className="m-0">
                {roles[accounts.find((account) => account.user_id === review.user_id)!.role]} →{" "}
                {roles[review.role]} · {review.is_active ? "Aktif" : "Nonaktif"}
              </p>
              <p className="m-0 text-muted-foreground">Alasan: {review.reason}</p>
              {review.user_id === user?.user_id && (
                <Feedback tone="warning">
                  Anda mengubah akun sendiri. Akses Management dapat berakhir setelah perubahan
                  tersimpan.
                </Feedback>
              )}
            </div>
          )}
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">
                Kembali
              </Button>
            </DialogClose>
            <Button
              type="button"
              disabled={busy}
              onClick={() =>
                review && void commit({ key: operationKey(), payload: review }, true)
              }
            >
              Konfirmasi Perubahan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
