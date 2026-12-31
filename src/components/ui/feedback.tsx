"use client";
import {
  AlertCircle,
  CheckCircle2,
  Info,
  PackageSearch,
  ShieldAlert,
  TriangleAlert,
} from "lucide-react";
import type { ReactNode } from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { Button } from "./button";
import { Skeleton } from "./skeleton";
import { Card } from "./card";

const icons = {
  danger: AlertCircle,
  success: CheckCircle2,
  warning: TriangleAlert,
  info: Info,
};
export function Feedback({
  tone = "info",
  children,
  id,
  className,
}: {
  tone?: keyof typeof icons;
  children: ReactNode;
  id?: string;
  className?: string;
}) {
  const Icon = icons[tone];
  return (
    <div
      id={id}
      tabIndex={tone === "danger" ? -1 : undefined}
      role={tone === "danger" ? "alert" : "status"}
      className={cn("alert flex items-start gap-3", tone, className)}
    >
      <Icon aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}
export function EmptyState({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <Card className="flex flex-col items-center gap-3 border-dashed bg-canvas px-4 py-8 text-center">
      <PackageSearch aria-hidden="true" className="size-8 text-primary" />
      <h2 className="m-0 text-lg font-semibold">{title}</h2>
      <p className="m-0 max-w-md text-muted-foreground">{children}</p>
      {action}
    </Card>
  );
}
export function LoadingState({ label = "Memuat data…" }: { label?: string }) {
  return (
    <div role="status" aria-busy="true" className="panel space-y-4">
      <span className="flex items-center gap-2 font-medium">
        <Info aria-hidden="true" className="size-5 text-primary" />
 {label}
      </span>
      <Skeleton className="h-7 w-1/3" />
      <Skeleton className="h-16 w-full" />
      <Skeleton className="h-16 w-full" />
    </div>
  );
}
export function AccessDenied() {
  return (
    <Card className="mx-auto my-6 grid max-w-md justify-items-center gap-3 p-6 text-center">
      <span className="inline-flex size-11 items-center justify-center rounded-xl bg-warning-soft text-warning">
        <ShieldAlert aria-hidden="true" className="size-5" />
      </span>
      <div className="space-y-1">
        <h2 className="m-0 text-lg font-semibold text-foreground">Akses tidak diizinkan</h2>
        <p className="m-0 text-sm text-muted-foreground">
          Akun Anda tidak memiliki izin untuk membuka halaman ini.
        </p>
      </div>
      <Button asChild variant="outline" className="mt-1">
        <Link href="/stock">Kembali ke stok</Link>
      </Button>
    </Card>
  );
}
