"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, ClientError, getCachedApi, invalidateApiCache } from "../../lib/client-api";
import { quantity, stockStatus, type BaseUnit } from "./domain";
import { costIdr } from "./cost-model";
import { readRecovery, persistRecovery, validateOpeningResult, type Operation } from "./recovery";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { AccessDenied, Feedback } from "@/components/ui/feedback";
import { ManagementTableSkeleton, StockSkeleton } from "@/components/ui/workspace-skeletons";
import { toast } from "@/components/ui/sonner";
import { CategoriesView } from "./categories-view";
import { ItemsView } from "./items-view";
import { LoginView } from "./login-view";
import { OpeningView } from "./opening-view";
import { StockView } from "./stock-view";
import { formatDecimal, type InventoryCategory, type InventoryItem, type InventoryUser } from "./types";
import {
  Plus,
  ShieldCheck,
} from "lucide-react";

const format = formatDecimal;

type User = InventoryUser;
type Item = InventoryItem;
type Category = InventoryCategory;
type View = "login" | "stock" | "items" | "categories" | "opening";

async function loadWorkspace(view: View, onUser?: (user: User) => void) {
  const user = await api<User>("auth/me");
  onUser?.(user);
  if (view !== "stock" && user.role !== "management")
    return { user, items: [] as Item[], categories: [] as Category[] };
  const [items, categories] = await Promise.all([
    api<Item[]>("inventory/balances"),
    api<Category[]>("categories"),
  ]);
  return { user, items, categories };
}

const labels: Record<View, string> = {
  login: "Masuk ke Piko",
  stock: "Stok",
  items: "Master Item",
  categories: "Kategori",
  opening: "Saldo Awal",
};

export default function Workspace({ view }: { view: View }) {
  const router = useRouter();
  const initialUser = view !== "login" ? (getCachedApi<User>("auth/me") ?? null) : null;
  const initialItems = view !== "login" ? getCachedApi<Item[]>("inventory/balances") : undefined;
  const initialCategories = view !== "login" ? getCachedApi<Category[]>("categories") : undefined;
  const hasWarmCache = Boolean(
    view !== "login" &&
      initialUser &&
      ((view !== "stock" && initialUser.role !== "management") ||
        (initialItems !== undefined && initialCategories !== undefined)),
  );

  const [user, setUser] = useState<User | null>(initialUser);
  const [items, setItems] = useState<Item[]>(() => initialItems ?? []);
  const [categories, setCategories] = useState<Category[]>(() => initialCategories ?? []);
  const [loading, setLoading] = useState(view !== "login" && !hasWarmCache);
  const [busy, setBusy] = useState(false);
  const [syncBlocked, setSyncBlocked] = useState(false);
  const [message, setMessage] = useState("");
  const [messageTone, setMessageTone] = useState<"success" | "warning">("success");
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const [page, setPage] = useState(0);
  const [operation, setOperation] = useState<Operation | null>(null);
  const [pending, setPending] = useState<Operation[]>([]);
  const [recoveryReady, setRecoveryReady] = useState(false);
  const refreshAttempted = useRef(false);

  useEffect(() => {
    if (error) document.getElementById("feedback-error")?.focus();
  }, [error]);

  useEffect(() => {
    if (view !== "login" || new URLSearchParams(window.location.search).get("refresh") !== "1") return;
    if (refreshAttempted.current) return;
    refreshAttempted.current = true;
    void api("auth/refresh", "POST")
      .then(() => api<User>("auth/me"))
      .then(() => {
        router.replace("/stock");
      })
      .catch(() => {});
  }, [view, router]);

  const management = user?.role === "management";
  const storageKey = user ? "piko:opening:" + user.user_id + ":" : null;

  const reload = useCallback(async () => {
    const [u, data, cats] = await Promise.all([
      api<User>("auth/me"),
      api<Item[]>("inventory/balances"),
      api<Category[]>("categories"),
    ]);
    setUser(u);
    setItems(data);
    setCategories(cats);
    setSyncBlocked(false);
  }, []);

  useEffect(() => {
    if (view === "login") return;
    let alive = true;
    loadWorkspace(view, (profile) => {
      if (alive) setUser(profile);
    })
      .then(({ user: u, items: data, categories: cats }) => {
        if (!alive) return;
        setUser(u);
        setItems(data);
        setCategories(cats);
        try {
          const recovered = readRecovery(localStorage, "piko:opening:" + u.user_id + ":");
          setPending(recovered);
          setOperation(recovered[0] ?? null);
          setRecoveryReady(true);
        } catch {
          setError("Pemulihan lokal tidak tersedia. Periksa stok sebelum membuat operasi baru.");
        }
      })
      .catch((e) => {
        if (!alive) return;
        if (e instanceof ClientError && e.status === 401) router.replace("/login");
        else setError(e.message);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [view, router]);

  useEffect(() => {
    function handleRefresh() {
      invalidateApiCache();
      void reload().catch((e) => {
        setError(e instanceof Error ? e.message : "Permintaan gagal.");
      });
    }
    window.addEventListener("piko:refresh", handleRefresh);
    return () => window.removeEventListener("piko:refresh", handleRefresh);
  }, [reload]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    setMessage("");
    setMessageTone("success");
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Permintaan gagal.");
    } finally {
      setBusy(false);
    }
  }

  async function syncAfterCommit(msg: string) {
    setSyncBlocked(true);
    try {
      await reload();
      setMessage(msg);
    } catch {
      setMessageTone("warning");
      setMessage(`${msg} Data terbaru belum tersinkron; aksi inventaris dikunci sampai berhasil diperbarui.`);
    }
  }

  function saveOperation(o: Operation | null) {
    if (!storageKey) throw new Error("Sesi belum siap.");
    if (o) persistRecovery(localStorage, storageKey, o);
    else if (operation) localStorage.removeItem(storageKey + operation.key);
    setPending(readRecovery(localStorage, storageKey));
    setOperation(o);
  }

  async function postOpening() {
    if (!operation || syncBlocked) return;
    const o = { ...operation, phase: "unknown" as const };
    await run(async () => {
      saveOperation(o);
      const posted = validateOpeningResult(
        await api<unknown>(
          "inventory/opening-balances",
          "POST",
          {
            item_id: o.item_id,
            quantity: o.quantity,
            expected_unit: o.unit,
            ...(Object.hasOwn(o, "actual_unit_cost")
              ? {
                  actual_unit_cost: o.actual_unit_cost ?? null,
                  cost_evidence: o.cost_evidence ?? null,
                }
              : {}),
          },
          o.key,
        ),
        o,
      );
      saveOperation(null);
      await syncAfterCommit(
        `${o.name}: ${format(o.quantity)} ${o.unit} tersimpan pada ${new Date(posted.committedAt).toLocaleString("id-ID", { timeZone: "Asia/Makassar" })} WITA.`,
      );
    });
  }

  async function checkOpening() {
    if (!operation || syncBlocked) return;
    await run(async () => {
      const result = await api<{ status: string; result?: unknown }>(
        "operations/opening/" + operation.key,
      );
      if (result.status === "committed") {
        validateOpeningResult(result.result, operation);
        saveOperation(null);
        await syncAfterCommit("Saldo awal tersimpan. Hasil commit terkonfirmasi.");
      } else {
        setMessageTone("warning");
        setMessage("Status belum diketahui. Coba kembali dengan operasi yang sama.");
      }
    });
  }

  async function saveItem(data: FormData, editingItem: Item | null): Promise<boolean> {
    if (syncBlocked) return false;
    const unit = (
      editingItem?.quantity !== null && editingItem ? editingItem.base_unit : data.get("base_unit")
    ) as BaseUnit;
    let ok = false;
    await run(async () => {
      const minimum = data.get("minimum_qty") ? quantity(data.get("minimum_qty"), unit) : null;
      await api("items", editingItem ? "PATCH" : "POST", {
        id: editingItem?.id ?? null,
        category_id: data.get("category_id"),
        sku: data.get("sku"),
        name: data.get("name"),
        base_unit: unit,
        minimum_qty: minimum,
        reference_price_idr: costIdr(data.get("reference_price_idr") || null),
        is_active: data.get("is_active") === "on",
      });
      await syncAfterCommit("Barang tersimpan. Saldo tidak diubah.");
      ok = true;
    });
    return ok;
  }

  async function saveCategory(payload: {
    id: string | null;
    name: string;
    is_active: boolean;
  }): Promise<boolean> {
    if (syncBlocked) return false;
    let ok = false;
    await run(async () => {
      await api("categories", payload.id ? "PATCH" : "POST", payload);
      await syncAfterCommit("Kategori tersimpan.");
      ok = true;
    });
    return ok;
  }

  const baseItems = useMemo(
    () => items.filter((i) => view === "items" || i.is_active),
    [items, view],
  );

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = {
      "": baseItems.length,
      Menipis: 0,
      Habis: 0,
      "Stok cukup": 0,
      "Belum dibuka": 0,
    };
    for (const i of baseItems) {
      const s = stockStatus(i.quantity, i.minimum_qty);
      counts[s] = (counts[s] ?? 0) + 1;
    }
    return counts;
  }, [baseItems]);

  const filtered = baseItems.filter(
    (i) =>
      (i.name + " " + i.sku + " " + i.category).toLowerCase().includes(search.toLowerCase()) &&
      (!filter || stockStatus(i.quantity, i.minimum_qty) === filter),
  );
  const visible = filtered.slice(page * 25, (page + 1) * 25);

  if (view === "login") {
    return (
      <LoginView
        busy={busy}
        onLogin={(credentials) =>
          void run(async () => {
            try {
              await api("auth/login", "POST", credentials);
              router.replace("/stock");
            } catch (e) {
              const msg = e instanceof Error ? e.message : "Permintaan gagal.";
              toast.error(msg);
            }
          })
        }
      />
    );
  }

  return (
    <>
      <div className="space-y-4">
        {view === "stock" && management && !syncBlocked && (
          <div className="flex justify-end">
            <Button asChild size="sm" className="h-9 text-xs">
              <Link href="/management/items">
                <Plus aria-hidden="true" className="size-3.5" />
                Tambah barang
              </Link>
            </Button>
          </div>
        )}

        {error && (
          <Feedback id="feedback-error" tone="danger">
            {error}
          </Feedback>
        )}
        {message && <Feedback tone={messageTone}>{message}</Feedback>}
        {pending.length > 0 && view !== "opening" && management && (
          <Alert variant="warning">
            <AlertDescription>
              Ada saldo awal yang perlu dikonfirmasi.{" "}
              <Link href="/management/opening" className="font-semibold underline">
                Pulihkan transaksi
              </Link>
            </AlertDescription>
          </Alert>
        )}

        {loading ? (
          view === "stock" ? (
            <StockSkeleton />
          ) : (
            <ManagementTableSkeleton label={`Memuat ${labels[view].toLowerCase()}…`} />
          )
        ) : !user ? (
          <Card className="space-y-3">
            <CardTitle>Akses belum tersedia</CardTitle>
            <p className="m-0 text-sm text-muted-foreground">
              Masuk dengan akun aktif yang telah disiapkan Management.
            </p>
            <Button asChild variant="outline">
              <Link href="/login">Masuk</Link>
            </Button>
          </Card>
        ) : view !== "stock" && !management ? (
          <AccessDenied />
        ) : (
          <>
            {view === "stock" && (
              <StockView
                visible={visible}
                filteredCount={filtered.length}
                statusCounts={statusCounts}
                search={search}
                filter={filter}
                page={page}
                isManagement={management}
                isBarista={user.role === "barista"}
                onSearchChange={(next) => {
                  setSearch(next);
                  setPage(0);
                }}
                onFilterChange={(next) => {
                  setFilter(next);
                  setPage(0);
                }}
                onPageChange={setPage}
              />
            )}

            {view === "items" && (
              <ItemsView
                items={items}
                categories={categories}
                busy={busy}
                syncBlocked={syncBlocked}
                error={error}
                onSaveItem={saveItem}
              />
            )}

            {view === "categories" && (
              <CategoriesView
                categories={categories}
                itemCounts={items.reduce<Record<string, number>>((acc, item) => {
                  acc[item.category_id] = (acc[item.category_id] ?? 0) + 1;
                  return acc;
                }, {})}
                busy={busy}
                syncBlocked={syncBlocked}
                error={error}
                onSaveCategory={saveCategory}
              />
            )}

            {view === "opening" && (
              <OpeningView
                items={items}
                operation={operation}
                pending={pending}
                recoveryReady={recoveryReady}
                busy={busy}
                syncBlocked={syncBlocked}
                error={error}
                onSetOperation={setOperation}
                onSaveOperation={saveOperation}
                onPostOpening={postOpening}
                onCheckOpening={checkOpening}
                onClearError={() => setError("")}
                onError={setError}
              />
            )}
          </>
        )}

        <footer className="flex flex-wrap items-center gap-2 pt-2 text-xs text-muted-foreground">
          <ShieldCheck aria-hidden="true" className="size-4" />
          Piko · Waktu laporan WITA · Hanya online
        </footer>
      </div>
    </>
  );
}
