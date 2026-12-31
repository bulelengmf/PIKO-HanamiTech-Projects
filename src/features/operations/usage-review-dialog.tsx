"use client";

import type { RefObject } from "react";
import { ClipboardCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { UsageKind, UsageReason } from "./usage-domain";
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

const reasonLabelsId: Record<UsageReason, string> = {
  ROUTINE: "Penggunaan rutin",
  EXPIRED: "Kedaluwarsa",
  DAMAGED: "Rusak",
  LOST: "Hilang",
  OTHER: "Lainnya",
};

const reasonLabelsEn: Record<UsageReason, string> = {
  ROUTINE: "Routine use",
  EXPIRED: "Expired",
  DAMAGED: "Damaged",
  LOST: "Lost",
  OTHER: "Other",
};

export function UsageReviewDialog({
  open,
  onOpenChange,
  review,
  busy,
  hasPending,
  isBarista = false,
  reviewTitleRef,
  reviewButtonRef,
  formatQuantity,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  review: UsageRecovery | null;
  busy: boolean;
  hasPending: boolean;
  isBarista?: boolean;
  reviewTitleRef: RefObject<HTMLHeadingElement | null>;
  reviewButtonRef: RefObject<HTMLButtonElement | null>;
  formatQuantity: (raw: string) => string;
  onConfirm: (operation: UsageRecovery) => void;
}) {
  const kindLabels = isBarista ? kindLabelsEn : kindLabelsId;
  const reasonLabels = isBarista ? reasonLabelsEn : reasonLabelsId;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          reviewTitleRef.current?.focus();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (hasPending) {
            document.getElementById("usage-recovery-title")?.focus();
          } else {
            reviewButtonRef.current?.focus();
          }
        }}
      >
        <DialogHeader>
          <DialogTitle ref={reviewTitleRef} tabIndex={-1}>
            {isBarista ? "Review Usage" : "Tinjau pemakaian"}
          </DialogTitle>
          <DialogDescription>
            {isBarista
              ? "Verify item, quantity, and reason before confirming stock deduction."
              : "Periksa barang, jumlah, dan alasan sebelum mengonfirmasi pengurangan stok."}
          </DialogDescription>
        </DialogHeader>
        {review && (
          <div className="space-y-4">
            <div className="rounded-xl border border-border bg-canvas p-4">
              <h3 className="m-0 text-base font-semibold">{review.name}</h3>
              <p className="mt-0.5 mb-2 text-xs text-muted-foreground">{review.sku}</p>
              <p className="m-0 text-2xl font-bold text-primary tabular-nums">
                {formatQuantity(review.payload.quantity)} {review.payload.expected_unit}
              </p>
            </div>
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
              <dt className="text-muted-foreground">{isBarista ? "Type" : "Jenis"}</dt>
              <dd className="m-0 font-medium">{kindLabels[review.payload.kind]}</dd>
              <dt className="text-muted-foreground">{isBarista ? "Reason" : "Alasan"}</dt>
              <dd className="m-0 font-medium">{reasonLabels[review.payload.reason]}</dd>
              {review.payload.note && (
                <>
                  <dt className="text-muted-foreground">{isBarista ? "Note" : "Catatan"}</dt>
                  <dd className="m-0 whitespace-pre-wrap break-words">{review.payload.note}</dd>
                </>
              )}
              {review.payload.source && (
                <>
                  <dt className="text-muted-foreground">{isBarista ? "Source" : "Sumber"}</dt>
                  <dd className="m-0 break-words">
                    {review.payload.source} · {review.payload.reference}
                  </dd>
                </>
              )}
            </dl>
            <DialogFooter>
              <DialogClose asChild>
                <Button type="button" variant="outline" disabled={busy}>
                  {isBarista ? "Back to Edit" : "Kembali mengubah"}
                </Button>
              </DialogClose>
              <Button type="button" onClick={() => onConfirm(review)} disabled={busy}>
                <ClipboardCheck aria-hidden="true" className="size-4" />
                {isBarista ? "Confirm Usage" : "Konfirmasi pemakaian"}
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
