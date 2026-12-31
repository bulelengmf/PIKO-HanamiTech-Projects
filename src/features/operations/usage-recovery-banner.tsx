"use client";

import { RotateCcw, ShieldCheck, TriangleAlert } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import type { UsageKind } from "./usage-domain";
import type { UsageRecovery } from "./usage-recovery";

const kindLabelsId: Record<UsageKind, string> = {
  NON_SALE_USAGE: "Pemakaian Internal",
  WASTE: "Rusak / Terbuang",
  SALE_FALLBACK: "Penjualan Darurat",
};

const kindLabelsEn: Record<UsageKind, string> = {
  NON_SALE_USAGE: "Internal Use",
  WASTE: "Waste",
  SALE_FALLBACK: "Emergency Sale",
};

export function UsageRecoveryBanner({
  pending,
  busy,
  loading,
  journalBlocked,
  isBarista = false,
  formatQuantity,
  onCheck,
  onRetry,
}: {
  pending: UsageRecovery[];
  busy: boolean;
  loading: boolean;
  journalBlocked: boolean;
  isBarista?: boolean;
  formatQuantity: (raw: string) => string;
  onCheck: (operation: UsageRecovery) => void;
  onRetry: (operation: UsageRecovery) => void;
}) {
  if (pending.length === 0) return null;
  const kindLabels = isBarista ? kindLabelsEn : kindLabelsId;

  return (
    <Alert variant="warning">
      <TriangleAlert aria-hidden="true" className="hidden" />
      <AlertTitle id="usage-recovery-title" tabIndex={-1}>
        {isBarista
          ? "Transaction status unknown (STATUS_UNKNOWN)"
          : "Transaksi belum pasti (STATUS_UNKNOWN)"}
      </AlertTitle>
      <AlertDescription className="space-y-3">
        <p className="m-0">
          {isBarista
            ? "Check status or retry with the same key before recording new usage."
            : "Periksa status atau coba lagi dengan key yang sama sebelum mencatat pemakaian baru."}
        </p>
        {pending.map((operation) => (
          <div
            key={operation.key}
            className="rounded-lg border border-warning/40 bg-background p-3 text-foreground"
          >
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div>
                <strong className="text-sm">{operation.name}</strong>
                <div className="text-xs text-muted-foreground">
                  {operation.sku} · {kindLabels[operation.payload.kind]}
                </div>
              </div>
              <strong className="text-base tabular-nums">
                {formatQuantity(operation.payload.quantity)}{" "}
                {operation.payload.expected_unit}
              </strong>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onCheck(operation)}
                disabled={busy || loading}
              >
                <ShieldCheck aria-hidden="true" className="size-4" />
                {isBarista ? "Check Status" : "Cek Status"}
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => onRetry(operation)}
                disabled={busy || loading || journalBlocked}
              >
                <RotateCcw aria-hidden="true" className="size-4" />
                {isBarista ? "Retry Same Key" : "Coba Lagi Key Sama"}
              </Button>
            </div>
          </div>
        ))}
      </AlertDescription>
    </Alert>
  );
}
