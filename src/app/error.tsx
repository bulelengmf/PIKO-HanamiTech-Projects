"use client";

import Link from "next/link";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

export default function ErrorPage({
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  return (
    <main id="main" className="flex min-h-dvh items-center justify-center bg-canvas px-4 py-8">
      <Card
        role="alert"
        className="grid w-full max-w-md justify-items-center gap-4 p-6 text-center sm:p-8"
      >
        <span className="inline-flex size-12 items-center justify-center rounded-xl bg-danger-soft text-danger">
          <AlertTriangle aria-hidden="true" className="size-6" />
        </span>
        <div className="space-y-1.5">
          <p className="eyebrow m-0 text-danger">Terjadi kendala</p>
          <h1 className="m-0 text-xl font-bold tracking-tight text-foreground">
            Halaman belum dapat dibuka
          </h1>
          <p className="m-0 text-sm text-muted-foreground">
            Coba muat ulang. Jika masalah berlanjut, kembali masuk dan hubungi Management.
          </p>
        </div>
        <div className="flex w-full flex-col gap-2 pt-1 sm:flex-row sm:justify-center">
          <Button type="button" onClick={retry} className="sm:flex-1">
            <RotateCcw aria-hidden="true" className="size-4" />
            Coba lagi
          </Button>
          <Button asChild variant="outline" className="sm:flex-1">
            <Link href="/login">Ke halaman masuk</Link>
          </Button>
        </div>
      </Card>
    </main>
  );
}
