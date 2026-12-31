"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import type { Role } from "@/features/inventory/domain";
import { api, clearApiCache, ClientError, getCachedApi } from "@/lib/client-api";
import { AppShell } from "./app-shell";

type ShellUser = {
  display_name: string;
  role: Role;
};

function resolveShellTitle(pathname: string, role?: Role): string {
  const isBarista = role === "barista";
  const isPurchaser = role === "purchaser";
  if (pathname.startsWith("/stock-counts")) return isBarista ? "Stock Count" : "Stock Opname";
  if (pathname.startsWith("/stock")) return isBarista ? "Stock" : "Stok";
  if (pathname.startsWith("/usage")) return isBarista ? "Use & Waste" : "Pemakaian & Waste";
  if (pathname.startsWith("/purchase-requests")) {
    return isBarista
      ? "Purchase Requests"
      : isPurchaser
        ? "Permintaan Pembelian"
        : "Permintaan Beli";
  }
  if (pathname.startsWith("/purchases")) {
    return isBarista
      ? "Receive Goods"
      : isPurchaser
        ? "Pembelian"
        : "Pembelian & Terima";
  }
  if (pathname.startsWith("/labels")) return isBarista ? "Labels & Scan" : "Label & Scan";
  if (pathname.startsWith("/management/items")) return "Master Item";
  if (pathname.startsWith("/management/categories")) return "Kategori";
  if (pathname.startsWith("/management/opening")) return "Saldo Awal";
  if (pathname.startsWith("/management/reports")) return "Laporan WITA";
  if (pathname.startsWith("/management/users")) return "Akun Staf";
  return "Piko";
}

export function PersistentAppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<ShellUser | null>(() => getCachedApi<ShellUser>("auth/me") ?? null);
  const [busy, setBusy] = useState(false);
  const [pendingReceivingsCount, setPendingReceivingsCount] = useState(0);

  useEffect(() => {
    let alive = true;

    function loadUser() {
      api<ShellUser>("auth/me")
        .then((profile) => {
          if (alive) setUser(profile);
        })
        .catch((err) => {
          if (!alive) return;
          if (err instanceof ClientError && err.status === 401) {
            router.replace("/login");
          }
        });
    }

    loadUser();

    function handleShellMeta(event: Event) {
      const detail = (event as CustomEvent<{ pendingReceivingsCount?: number }>).detail;
      if (typeof detail?.pendingReceivingsCount === "number") {
        setPendingReceivingsCount(detail.pendingReceivingsCount);
      }
    }

    window.addEventListener("piko:refresh", loadUser);
    window.addEventListener("piko:shell-meta", handleShellMeta);
    return () => {
      alive = false;
      window.removeEventListener("piko:refresh", loadUser);
      window.removeEventListener("piko:shell-meta", handleShellMeta);
    };
  }, [router]);

  function handleLogout() {
    setBusy(true);
    api("auth/logout", "POST")
      .catch(() => undefined)
      .finally(() => {
        clearApiCache();
        setUser(null);
        setBusy(false);
        router.replace("/login");
      });
  }

  return (
    <AppShell
      title={resolveShellTitle(pathname, user?.role)}
      user={user}
      onLogout={handleLogout}
      busy={busy}
      pendingReceivingsCount={pendingReceivingsCount}
    >
      {children}
    </AppShell>
  );
}
