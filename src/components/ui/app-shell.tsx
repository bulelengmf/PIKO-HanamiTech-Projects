"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useRef, useState, useSyncExternalStore, type ReactNode, type TouchEvent } from "react";
import {
  ArrowDownLeft,
  Boxes,
  ChartNoAxesCombined,
  ChevronDown,
  ClipboardCheck,
  ClipboardList,
  History,
  Layers3,
  LogOut,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Scale,
  ScanLine,
  Truck,
  UserCheck,
  Users,
  Wifi,
  WifiOff,
  type LucideIcon,
} from "lucide-react";
import { LayoutGroup, LazyMotion, domAnimation, m, MotionConfig, useReducedMotion } from "motion/react";
import type { Role } from "@/features/inventory/domain";
import { cn } from "@/lib/utils";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "./alert-dialog";
import { Badge } from "./badge";
import { Button } from "./button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "./collapsible";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "./drawer";
import { ProfileHistoryDrawer } from "./profile-history-drawer";
import { Spinner } from "./spinner";

export type NavigationItem = {
  href: string;
  label: string;
  shortLabel?: string;
  icon: LucideIcon;
  section: "Operasional" | "Manajemen";
  roles?: Role[];
};

type ShellUser = {
  display_name: string;
  role: Role;
};

const defaultNavigation: NavigationItem[] = [
  { href: "/stock", label: "Stok", shortLabel: "Stok", icon: Boxes, section: "Operasional" },
  {
    href: "/usage",
    label: "Pemakaian",
    shortLabel: "Pakai",
    icon: ArrowDownLeft,
    section: "Operasional",
    roles: ["barista", "management"],
  },
  {
    href: "/purchase-requests",
    label: "Permintaan",
    shortLabel: "Permintaan",
    icon: ClipboardList,
    section: "Operasional",
  },
  {
    href: "/purchases",
    label: "Penerimaan",
    shortLabel: "Terima",
    icon: Package,
    section: "Operasional",
    roles: ["barista"],
  },
  {
    href: "/purchases",
    label: "Pembelian & Terima",
    shortLabel: "Pembelian",
    icon: Truck,
    section: "Operasional",
    roles: ["purchaser", "management"],
  },
  {
    href: "/stock-counts",
    label: "Stock Opname",
    shortLabel: "Opname",
    icon: ClipboardCheck,
    section: "Operasional",
    roles: ["barista", "management"],
  },
  {
    href: "/labels",
    label: "Label & Scan",
    shortLabel: "Scan",
    icon: ScanLine,
    section: "Operasional",
  },
  {
    href: "/management/items",
    label: "Master Item",
    shortLabel: "Item",
    icon: Package,
    section: "Manajemen",
    roles: ["management"],
  },
  {
    href: "/management/categories",
    label: "Kategori",
    shortLabel: "Kategori",
    icon: Layers3,
    section: "Manajemen",
    roles: ["management"],
  },
  {
    href: "/management/opening",
    label: "Saldo Awal",
    shortLabel: "Saldo",
    icon: Scale,
    section: "Manajemen",
    roles: ["management"],
  },
  {
    href: "/management/reports",
    label: "Laporan WITA",
    shortLabel: "Laporan",
    icon: ChartNoAxesCombined,
    section: "Manajemen",
    roles: ["management"],
  },
  {
    href: "/management/users",
    label: "Akun Staf",
    shortLabel: "Akun",
    icon: Users,
    section: "Manajemen",
    roles: ["management"],
  },
];

const roleNames: Record<Role, string> = {
  management: "Management",
  barista: "Barista",
  purchaser: "Purchaser",
};

const desktopSectionLabels: Record<NavigationItem["section"], string> = {
  Operasional: "Operasional",
  Manajemen: "Manajemen",
};

function isActivePath(path: string, href: string) {
  return path === href || path.startsWith(href + "/");
}

function getMobileBottomItems(role: Role, entries: NavigationItem[]) {
  const orderByRole: Record<Role, string[]> = {
    barista: ["/usage", "/stock", "/purchase-requests", "/purchases", "/stock-counts"],
    purchaser: ["/purchase-requests", "/purchases", "/stock", "/labels"],
    management: ["/stock", "/purchase-requests", "/purchases", "/stock-counts", "/management/reports"],
  };

  return orderByRole[role]
    .map((href) => entries.find((entry) => entry.href === href))
    .filter((entry): entry is NavigationItem => Boolean(entry));
}

function subscribeOnline(cb: () => void) {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
}

function NavSectionList({
  entries,
  currentPath,
  isCollapsed = false,
  isBarista = false,
}: {
  entries: NavigationItem[];
  currentPath: string;
  isCollapsed?: boolean;
  isBarista?: boolean;
}) {
  const sections: { name: NavigationItem["section"]; items: NavigationItem[] }[] = [];
  for (const entry of entries) {
    const existing = sections.at(-1);
    if (existing?.name === entry.section) {
      existing.items.push(entry);
    } else {
      sections.push({ name: entry.section, items: [entry] });
    }
  }

  return (
    <>
      {sections.map(({ name, items }) => {
        const headingText =
          isBarista && name === "Operasional"
            ? "Operations"
            : desktopSectionLabels[name];
        const links = items.map(({ href, label, icon: Icon }) => {
          const active = isActivePath(currentPath, href);
          return (
            <Link
              key={`${href}-${label}`}
              href={href}
              prefetch={true}
              title={isCollapsed ? label : undefined}
              aria-current={active ? "page" : undefined}
              className={cn(
                "relative flex min-h-9 items-center gap-2.5 rounded-lg border border-transparent px-2.5 py-1.5 text-xs font-medium no-underline transition-colors duration-150 ease-out active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                isCollapsed && "justify-center px-0",
                active
                  ? "text-white"
                  : "text-(--sidebar-muted) hover:bg-[#232f2b] hover:text-white",
              )}
            >
              {active && (
                <m.div
                  layoutId="piko-desktop-nav-active"
                  transition={{ type: "spring", stiffness: 420, damping: 34 }}
                  className="absolute inset-0 rounded-lg border border-[#3c574d] bg-(--sidebar-active)"
                  aria-hidden="true"
                />
              )}
              <Icon aria-hidden="true" className="relative z-10 size-4 shrink-0" />
              {!isCollapsed && <span className="relative z-10 truncate">{label}</span>}
            </Link>
          );
        });

        if (isCollapsed) {
          return (
            <div className="space-y-1" role="group" aria-label={headingText} key={name}>
              {links}
            </div>
          );
        }

        return (
          <Collapsible defaultOpen key={name} className="space-y-1">
            <CollapsibleTrigger
              className="flex w-full items-center justify-between rounded-md px-2.5 pt-3 pb-1 text-[10px] font-bold tracking-widest text-(--sidebar-muted) uppercase hover:text-white"
            >
              <span>{headingText}</span>
              <ChevronDown aria-hidden="true" className="size-3.5 transition-transform duration-150" />
            </CollapsibleTrigger>
            <CollapsibleContent className="space-y-1" role="group" aria-label={headingText}>
              {links}
            </CollapsibleContent>
          </Collapsible>
        );
      })}
    </>
  );
}

function DesktopSidebar({
  entries,
  currentPath,
  collapsed,
  user,
  busy,
  isBarista,
  onToggleCollapse,
  onOpenHistory,
  onOpenLogoutConfirm,
}: {
  entries: NavigationItem[];
  currentPath: string;
  collapsed: boolean;
  user: ShellUser | null;
  busy: boolean;
  isBarista: boolean;
  onToggleCollapse: () => void;
  onOpenHistory: () => void;
  onOpenLogoutConfirm: () => void;
}) {
  return (
    <aside
      className={cn(
        "sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-(--sidebar-border) bg-(--sidebar) text-(--sidebar-ink) transition-[width] duration-150 ease-out md:flex",
        collapsed ? "w-16 px-2 py-4" : "w-[232px] px-3 py-4",
      )}
    >
      <div
        className={cn(
          "mb-4 flex items-center gap-2",
          collapsed ? "flex-col justify-center" : "justify-between px-1",
        )}
      >
        <Link
          className="flex items-center gap-2.5 text-(--sidebar-ink) no-underline"
          href="/stock"
          title={collapsed ? "Piko" : undefined}
        >
          <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-white">
            <Boxes aria-hidden="true" className="size-4" />
          </span>
          {!collapsed && (
            <span className="grid leading-none">
              <span className="text-base font-bold tracking-tight">Piko</span>
              <small className="mt-0.5 text-[9px] font-semibold tracking-widest text-(--sidebar-muted)">
                {isBarista ? "CAFE INVENTORY" : "INVENTARIS KAFE"}
              </small>
            </span>
          )}
        </Link>

        <button
          type="button"
          aria-expanded={!collapsed}
          aria-label={
            isBarista
              ? collapsed
                ? "Expand sidebar"
                : "Collapse sidebar"
              : collapsed
                ? "Luaskan sidebar"
                : "Ciutkan sidebar"
          }
          title={
            isBarista
              ? collapsed
                ? "Expand sidebar"
                : "Collapse sidebar"
              : collapsed
                ? "Luaskan sidebar"
                : "Ciutkan sidebar"
          }
          onClick={onToggleCollapse}
          className="inline-flex size-8 min-h-8 min-w-8 items-center justify-center rounded-lg border border-transparent bg-transparent p-0 text-(--sidebar-muted) transition-colors hover:bg-[#232f2b] hover:text-white active:scale-95 focus-visible:outline-2 focus-visible:outline-ring"
        >
          {collapsed ? (
            <PanelLeftOpen aria-hidden="true" className="size-4" />
          ) : (
            <PanelLeftClose aria-hidden="true" className="size-4" />
          )}
        </button>
      </div>

      <div
        tabIndex={0}
        aria-label={isBarista ? "Main navigation list" : "Daftar navigasi utama"}
        className="min-h-0 flex-1 overflow-y-auto no-scrollbar pr-0.5 focus:outline-none"
      >
        <LayoutGroup id="piko-desktop-nav">
          <nav aria-label={isBarista ? "Main navigation" : "Navigasi utama"} className="space-y-2 pb-4">
            <NavSectionList entries={entries} currentPath={currentPath} isCollapsed={collapsed} isBarista={isBarista} />
          </nav>
        </LayoutGroup>
      </div>

      {user && (
        <div className="mt-auto border-t border-(--sidebar-border) pt-3">
          {collapsed ? (
            <div className="flex flex-col items-center gap-1.5">
              <button
                type="button"
                onClick={onOpenHistory}
                title={`${user.display_name} (${roleNames[user.role]}) — ${isBarista ? "Today's History" : "Riwayat Hari Ini"}`}
                aria-label={isBarista ? "Today's History" : "Riwayat Hari Ini"}
                className="inline-flex size-9 items-center justify-center rounded-lg border border-(--sidebar-border) bg-[#1f2c27] text-xs font-bold text-white transition-colors hover:bg-[#263630]"
              >
                {user.display_name.slice(0, 1).toUpperCase()}
              </button>
              <button
                type="button"
                onClick={onOpenLogoutConfirm}
                disabled={busy}
                title={isBarista ? "Sign Out" : "Keluar"}
                aria-label={isBarista ? "Sign Out" : "Keluar"}
                className="inline-flex size-9 items-center justify-center rounded-lg border border-transparent bg-transparent text-(--sidebar-muted) transition-colors hover:bg-[#2a1f23] hover:text-red-300 disabled:opacity-50"
              >
                <LogOut aria-hidden="true" className="size-4" />
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              <button
                type="button"
                onClick={onOpenHistory}
                title={isBarista ? "View today's history" : "Lihat riwayat hari ini"}
                className="flex w-full items-center gap-2.5 rounded-lg border border-(--sidebar-border) bg-[#1b2723] px-2.5 py-2 text-left transition-colors hover:bg-[#22302b]"
              >
                <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-md bg-primary/80 text-xs font-bold text-white">
                  {user.display_name.slice(0, 1).toUpperCase()}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-semibold text-white">
                    {user.display_name}
                  </div>
                  <div className="truncate text-[11px] text-(--sidebar-muted)">
                    {roleNames[user.role]}
                  </div>
                </div>
                <History aria-hidden="true" className="size-3.5 shrink-0 text-(--sidebar-muted)" />
              </button>

              <button
                type="button"
                onClick={onOpenLogoutConfirm}
                disabled={busy}
                aria-label={isBarista ? "Sign Out" : "Keluar"}
                className="flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-(--sidebar-border) bg-transparent px-2.5 text-xs font-semibold text-(--sidebar-muted) transition-colors hover:border-red-900/60 hover:bg-[#2a1f23] hover:text-red-200 active:scale-[0.97] disabled:opacity-50"
              >
                <LogOut aria-hidden="true" className="size-3.5" />
                <span>{isBarista ? "Sign Out" : "Keluar"}</span>
              </button>
            </div>
          )}
        </div>
      )}
    </aside>
  );
}

function TopBar({
  title,
  sectionLabel,
  user,
  online,
  isBarista,
  onOpenProfile,
}: {
  title: string;
  sectionLabel?: string;
  user: ShellUser | null;
  online: boolean;
  isBarista: boolean;
  onOpenProfile: () => void;
}) {
  return (
    <header className="sticky top-0 z-40 flex min-h-14 items-center justify-between gap-2 border-b border-border bg-background/95 px-4 py-2 backdrop-blur-xs md:h-12 md:min-h-12 md:px-6 md:py-0">
      <div className="flex min-w-0 items-center gap-2.5">
        <Link
          href="/stock"
          className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary text-white transition-transform duration-150 active:scale-95 md:hidden"
          aria-label={isBarista ? "Piko Stock Home" : "Beranda Stok Piko"}
        >
          <Boxes aria-hidden="true" className="size-4" />
        </Link>
        <div className="flex min-w-0 items-center gap-2">
          {sectionLabel && (
            <span className="hidden items-center gap-2 text-xs font-medium text-muted-foreground md:inline-flex">
              <span>{sectionLabel}</span>
              <span aria-hidden="true">/</span>
            </span>
          )}
          <h1 className="m-0 truncate text-sm font-semibold text-foreground md:text-[15px]">
            {title}
          </h1>
          <span
            title={
              isBarista
                ? online
                  ? "Connection active"
                  : "Connection lost"
                : online
                  ? "Koneksi aktif"
                  : "Koneksi terputus"
            }
            className={cn(
              "inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold",
              online ? "bg-success-soft text-success" : "bg-warning-soft text-warning",
            )}
          >
            {online ? (
              <Wifi aria-hidden="true" className="size-3" />
            ) : (
              <WifiOff aria-hidden="true" className="size-3" />
            )}
            <span className="hidden sm:inline">{online ? "Online" : "Offline"}</span>
          </span>
        </div>
      </div>

      {user && (
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={onOpenProfile}
            aria-label={isBarista ? `${roleNames[user.role]} Profile` : `Profil ${roleNames[user.role]}`}
            className="inline-flex min-h-11 items-center gap-2 rounded-full border border-border bg-muted/70 px-3 py-1.5 text-xs font-semibold text-foreground transition-all duration-150 hover:bg-muted active:scale-95 md:hidden"
          >
            <Badge tone="default" className="px-2 py-0.5 text-[11px]">
              {roleNames[user.role]}
            </Badge>
          </button>

          <Badge tone="default" className="hidden px-2.5 py-0.5 text-[11px] md:inline-flex">
            {roleNames[user.role]}
          </Badge>
        </div>
      )}
    </header>
  );
}

function MobileBottomNav({
  user,
  bottomEntries,
  currentPath,
  pendingReceivingsCount,
}: {
  user: ShellUser;
  bottomEntries: NavigationItem[];
  currentPath: string;
  pendingReceivingsCount: number;
}) {
  if (bottomEntries.length === 0) return null;

  return (
    <LayoutGroup id="piko-bottom-nav">
      <nav
        aria-label="Navigasi utama mobile"
        className="fixed inset-x-0 bottom-0 z-40 flex items-stretch border-t border-border bg-background/98 pb-[env(safe-area-inset-bottom)] shadow-[0_-2px_10px_rgb(24_32_29/0.06)] backdrop-blur-xs md:hidden"
      >
        {bottomEntries.map(({ href, shortLabel, label, icon: Icon }) => {
          const active = isActivePath(currentPath, href);
          const showReceivingCount =
            href === "/purchases" && user.role !== "purchaser" && pendingReceivingsCount > 0;
          return (
            <Link
              key={href}
              href={href}
              prefetch={true}
              aria-current={active ? "page" : undefined}
              className={cn(
                "relative flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[10px] font-semibold no-underline transition-all duration-150 ease-out active:scale-[0.97] sm:text-[11px]",
                active
                  ? "text-primary"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <span className="relative inline-flex items-center justify-center rounded-full px-3 py-0.5">
                {active && (
                  <m.div
                    layoutId="piko-bottom-nav-active"
                    transition={{ type: "spring", stiffness: 450, damping: 34 }}
                    className="absolute inset-0 rounded-full bg-primary-soft"
                    aria-hidden="true"
                  />
                )}
                <Icon aria-hidden="true" className="relative z-10 size-5 shrink-0" />
                {showReceivingCount && (
                  <Badge
                    tone="warning"
                    className="absolute -top-1.5 -right-2.5 z-10 min-h-4 min-w-4 justify-center px-1 py-0 text-[10px] leading-none tabular-nums"
                  >
                    {pendingReceivingsCount}
                  </Badge>
                )}
              </span>
              <span className="max-w-full truncate">{shortLabel ?? label}</span>
            </Link>
          );
        })}
      </nav>
    </LayoutGroup>
  );
}

export function AppShell({
  children,
  title,
  user,
  onLogout,
  busy = false,
  pendingReceivingsCount = 0,
  navigation = defaultNavigation,
}: {
  children: ReactNode;
  title: string;
  user: ShellUser | null;
  onLogout: () => void;
  busy?: boolean;
  pendingReceivingsCount?: number;
  navigation?: NavigationItem[];
}) {
  const path = usePathname();
  const router = useRouter();
  const [profileOpen, setProfileOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [pullDistance, setPullDistance] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const touchStartY = useRef<number | null>(null);
  const pullDistanceRef = useRef(0);
  const mainRef = useRef<HTMLElement | null>(null);
  const online = useSyncExternalStore(
    subscribeOnline,
    () => (typeof navigator === "undefined" ? true : navigator.onLine),
    () => true,
  );
  const reducedMotion = useReducedMotion();

  function hasScrolledAncestor(target: EventTarget | null, boundary: HTMLElement) {
    let node = target instanceof HTMLElement ? target : null;
    while (node && node !== boundary) {
      if (node.getAttribute("role") === "dialog" || node.scrollTop > 0) {
        return true;
      }
      node = node.parentElement;
    }
    return false;
  }

  function handleTouchStart(event: TouchEvent<HTMLElement>) {
    const scrollTop = mainRef.current?.scrollTop ?? window.scrollY ?? 0;
    if (scrollTop <= 0 && !refreshing && !hasScrolledAncestor(event.target, event.currentTarget)) {
      touchStartY.current = event.touches[0]?.clientY ?? null;
      pullDistanceRef.current = 0;
    } else {
      touchStartY.current = null;
    }
  }

  function handleTouchMove(event: TouchEvent<HTMLElement>) {
    if (touchStartY.current === null || refreshing) return;
    const scrollTop = mainRef.current?.scrollTop ?? window.scrollY ?? 0;
    if (scrollTop > 0) {
      touchStartY.current = null;
      pullDistanceRef.current = 0;
      setPullDistance(0);
      return;
    }
    const delta = (event.touches[0]?.clientY ?? touchStartY.current) - touchStartY.current;
    if (delta > 0) {
      const next = Math.min(72, delta * 0.5);
      pullDistanceRef.current = next;
      setPullDistance(next);
    }
  }

  function handleTouchEnd() {
    if (touchStartY.current === null) return;
    touchStartY.current = null;
    if (pullDistanceRef.current >= 52 && !refreshing) {
      pullDistanceRef.current = 0;
      setRefreshing(true);
      const pending: Promise<unknown>[] = [];
      window.dispatchEvent(
        new CustomEvent("piko:refresh", {
          detail: {
            register: (promise: Promise<unknown>) => {
              pending.push(promise);
            },
          },
        }),
      );
      router.refresh();
      const minDelay = new Promise<void>((resolve) => {
        window.setTimeout(resolve, 650);
      });
      const safetyTimeout = new Promise<void>((resolve) => {
        window.setTimeout(resolve, 8000);
      });
      void Promise.race([Promise.allSettled([...pending, minDelay]), safetyTimeout]).finally(() => {
        setRefreshing(false);
        setPullDistance(0);
      });
    } else {
      pullDistanceRef.current = 0;
      setPullDistance(0);
    }
  }

  const isBarista = user?.role === "barista";
  const isPurchaser = user?.role === "purchaser";
  const entries = navigation
    .filter((entry) => user && (!entry.roles || entry.roles.includes(user.role)))
    .map((entry) => {
      if (isBarista) {
        const baristaLabels: Record<string, { label: string; shortLabel: string }> = {
          "/usage": { label: "Use", shortLabel: "Use" },
          "/stock": { label: "Stock", shortLabel: "Stock" },
          "/purchase-requests": { label: "Request", shortLabel: "Request" },
          "/purchases": { label: "Receive", shortLabel: "Receive" },
          "/stock-counts": { label: "Count", shortLabel: "Count" },
          "/labels": { label: "Labels", shortLabel: "Labels" },
        };
        const mapped = baristaLabels[entry.href];
        return mapped ? { ...entry, ...mapped } : entry;
      }
      if (isPurchaser) {
        const purchaserLabels: Record<string, { label: string; shortLabel: string }> = {
          "/purchase-requests": { label: "Permintaan", shortLabel: "Permintaan" },
          "/purchases": { label: "Pembelian", shortLabel: "Pembelian" },
          "/stock": { label: "Stok", shortLabel: "Stok" },
          "/labels": { label: "Label & Scan", shortLabel: "Label" },
        };
        const mapped = purchaserLabels[entry.href];
        return mapped ? { ...entry, ...mapped } : entry;
      }
      return entry;
    });
  const activeEntry = entries.find((entry) => isActivePath(path, entry.href));
  const activeSectionLabel = activeEntry
    ? isBarista && activeEntry.section === "Operasional"
      ? "Operations"
      : activeEntry.section
    : undefined;
  const bottomEntries = user ? getMobileBottomItems(user.role, entries) : [];
  const [navMotion, setNavMotion] = useState<{ path: string; index: number; direction: number }>({
    path,
    index: -1,
    direction: 0,
  });
  const navOrder = bottomEntries.length > 0 ? bottomEntries : entries;
  const activeNavIndex = navOrder.findIndex((entry) => isActivePath(path, entry.href));
  if (navMotion.path !== path) {
    const nextDirection =
      navMotion.index >= 0 && activeNavIndex >= 0 && activeNavIndex !== navMotion.index
        ? activeNavIndex > navMotion.index
          ? 1
          : -1
        : 0;
    setNavMotion({
      path,
      index: activeNavIndex >= 0 ? activeNavIndex : navMotion.index,
      direction: nextDirection,
    });
  }

  return (
    <LazyMotion features={domAnimation}>
      <MotionConfig
        reducedMotion="user"
        transition={{ duration: reducedMotion ? 0 : 0.16 }}
      >
        <div className="flex h-dvh w-full overflow-hidden bg-canvas">
          <DesktopSidebar
            entries={entries}
            currentPath={path}
            collapsed={collapsed}
            user={user}
            busy={busy}
            isBarista={isBarista}
            onToggleCollapse={() => setCollapsed((prev) => !prev)}
            onOpenHistory={() => setHistoryOpen(true)}
            onOpenLogoutConfirm={() => setLogoutConfirmOpen(true)}
          />

          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <TopBar
              title={title}
              sectionLabel={activeSectionLabel}
              user={user}
              online={online}
              isBarista={isBarista}
              onOpenProfile={() => setProfileOpen(true)}
            />

            <main
              id="main"
              ref={mainRef}
              tabIndex={-1}
              onTouchStart={handleTouchStart}
              onTouchMove={handleTouchMove}
              onTouchEnd={handleTouchEnd}
              className="mx-auto w-full max-w-[1440px] flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-y-contain px-4 py-3.5 pb-24 focus:outline-none md:px-6 md:py-4 md:pb-6"
            >
              {(pullDistance > 0 || refreshing) && (
                <div
                  role="status"
                  aria-live="polite"
                  className={cn(
                    "mb-3 flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium shadow-xs transition-colors",
                    refreshing
                      ? "border-primary/25 bg-background text-foreground"
                      : "border-border bg-background text-muted-foreground",
                  )}
                >
                  {refreshing && <Spinner className="size-4 text-primary" />}
                  <span>
                    {isBarista
                      ? refreshing
                        ? "Refreshing data…"
                        : pullDistance >= 52
                          ? "Release to refresh"
                          : "Pull to refresh"
                      : refreshing
                        ? "Menyegarkan data…"
                        : pullDistance >= 52
                          ? "Lepas untuk menyegarkan"
                          : "Tarik untuk menyegarkan"}
                  </span>
                </div>
              )}
              <m.div
                key={path}
                initial={
                  reducedMotion || navMotion.direction === 0
                    ? false
                    : { opacity: 0.92, x: navMotion.direction * 18 }
                }
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: reducedMotion ? 0 : 0.18, ease: [0.22, 1, 0.36, 1] }}
              >
                {children}
              </m.div>
            </main>
          </div>

          {user && (
            <MobileBottomNav
              user={user}
              bottomEntries={bottomEntries}
              currentPath={path}
              pendingReceivingsCount={pendingReceivingsCount}
            />
          )}
        </div>

        {user && (
          <Drawer open={profileOpen} onOpenChange={setProfileOpen}>
            <DrawerContent closeLabel={isBarista ? "Close profile" : "Tutup profil"}>
              <DrawerHeader>
                <DrawerTitle className="flex items-center gap-2">
                  <UserCheck aria-hidden="true" className="size-5 text-primary" />
                  <span>{isBarista ? "Active Shift Account" : "Akun Shift Aktif"}</span>
                </DrawerTitle>
                <DrawerDescription>
                  {isBarista
                    ? "Staff member currently signed in on this device."
                    : "Informasi staf yang sedang bertugas di perangkat ini."}
                </DrawerDescription>
              </DrawerHeader>

              <div className="space-y-3 py-2">
                <div className="flex items-center justify-between rounded-xl border border-border bg-canvas p-3.5">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-foreground">
                      {user.display_name}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      Status: {online ? (isBarista ? "Online" : "Terhubung (Online)") : "Offline"}
                    </div>
                  </div>
                  <Badge tone="default">{roleNames[user.role]}</Badge>
                </div>

                {user.role === "management" ? (
                  <div className="space-y-2">
                    <div className="grid grid-cols-2 gap-2" role="navigation" aria-label="Menu manajemen cepat">
                      {[
                        { href: "/usage", label: "Pemakaian & Waste", icon: ArrowDownLeft },
                        { href: "/management/categories", label: "Kategori", icon: Layers3 },
                        { href: "/management/items", label: "Master Item", icon: Package },
                        { href: "/management/opening", label: "Saldo Awal", icon: Scale },
                        { href: "/management/users", label: "Akun Staf", icon: Users },
                        { href: "/labels", label: "Label & Scan", icon: ScanLine },
                      ].map(({ href, label, icon: Icon }) => (
                        <Button
                          key={href}
                          asChild
                          variant="outline"
                          className="h-9 justify-start gap-2 px-2.5 text-xs"
                          onClick={() => setProfileOpen(false)}
                        >
                          <Link href={href}>
                            <Icon aria-hidden="true" className="size-3.5 shrink-0" />
                            <span className="truncate">{label}</span>
                          </Link>
                        </Button>
                      ))}
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      className="h-9 w-full justify-start text-xs"
                      onClick={() => {
                        setProfileOpen(false);
                        setHistoryOpen(true);
                      }}
                    >
                      <History aria-hidden="true" className="size-4" />
                      Riwayat Hari Ini
                    </Button>
                  </div>
                ) : (
                  <>
                    <Button
                      asChild
                      variant="outline"
                      className="w-full justify-start"
                      onClick={() => setProfileOpen(false)}
                    >
                      <Link href="/labels">
                        <ScanLine aria-hidden="true" className="size-4" />
                        {isBarista ? "Labels & Barcode" : "Buka Label & Scan Barcode"}
                      </Link>
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      className="w-full justify-start"
                      onClick={() => {
                        setProfileOpen(false);
                        setHistoryOpen(true);
                      }}
                    >
                      <History aria-hidden="true" className="size-4" />
                      {isBarista ? "Today's History" : "Riwayat Hari Ini"}
                    </Button>
                  </>
                )}
              </div>

              <DrawerFooter>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={busy}
                  onClick={() => {
                    setProfileOpen(false);
                    setLogoutConfirmOpen(true);
                  }}
                >
                  <LogOut aria-hidden="true" className="size-4" />
                  {isBarista ? "Sign Out" : "Keluar dari Sesi"}
                </Button>
              </DrawerFooter>
            </DrawerContent>
          </Drawer>
        )}

        {user && (
          <ProfileHistoryDrawer
            open={historyOpen}
            onOpenChange={setHistoryOpen}
            isBarista={isBarista}
          />
        )}

        <AlertDialog open={logoutConfirmOpen} onOpenChange={setLogoutConfirmOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                {isBarista ? "End current shift session?" : "Akhiri sesi shift sekarang?"}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {isBarista
                  ? "You will need to sign in again with your email and password to continue."
                  : "Anda perlu masuk kembali menggunakan email dan kata sandi untuk melanjutkan transaksi."}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={busy}>
                {isBarista ? "Cancel" : "Batal"}
              </AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                disabled={busy}
                onClick={() => {
                  setLogoutConfirmOpen(false);
                  onLogout();
                }}
              >
                {isBarista ? "Sign Out" : "Keluar"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </MotionConfig>
    </LazyMotion>
  );
}
