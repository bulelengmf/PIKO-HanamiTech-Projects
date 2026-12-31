import {
  AlertTriangle,
  CircleCheck,
  CircleDashed,
  PackageX,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Badge } from "./badge";

const states = {
  Habis: {
    icon: PackageX,
    tone: "danger",
    pill: "bg-red-50 text-red-800 border-red-200",
    dot: "bg-red-500",
  },
  Menipis: {
    icon: AlertTriangle,
    tone: "warning",
    pill: "bg-amber-50 text-amber-800 border-amber-200",
    dot: "bg-amber-500",
  },
  "Stok cukup": {
    icon: CircleCheck,
    tone: "success",
    pill: "bg-emerald-50 text-emerald-800 border-emerald-200",
    dot: "bg-emerald-500",
  },
  "Belum dibuka": {
    icon: CircleDashed,
    tone: "info",
    pill: "bg-blue-50 text-blue-800 border-blue-200",
    dot: "bg-blue-500",
  },
} as const;

const englishLabels: Record<string, string> = {
  Habis: "Out",
  Menipis: "Low",
  "Stok cukup": "Safe",
  "Belum dibuka": "Unopened",
};

export function StockBadge({
  status,
  isBarista = false,
}: {
  status: string;
  isBarista?: boolean;
}) {
  const config = states[status as keyof typeof states] ?? states["Belum dibuka"];
  const label = isBarista
    ? (englishLabels[status] ?? status)
    : status === "Stok cukup"
      ? "Aman"
      : status;
  return (
    <Badge tone={config.tone} className={cn("gap-1.5", config.pill)}>
      <span className={cn("size-2 shrink-0 rounded-full", config.dot)} aria-hidden="true" />
      {label}
    </Badge>
  );
}

export function StockSummaryCard({
  status,
  count,
}: {
  status: string;
  count: number;
}) {
  const { icon: Icon, tone } = states[status as keyof typeof states];
  return (
    <section className={`panel stock-summary summary-${tone}`}>
      <div className="summary-top">
        <span>{status}</span>
        <span className={`summary-icon ${tone}`}>
          <Icon aria-hidden="true" className="size-5" />
        </span>
      </div>
      <strong>{count}</strong>
      <small>jenis barang aktif</small>
    </section>
  );
}
