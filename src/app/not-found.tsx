import Link from "next/link";
import { FileQuestion } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

export default function NotFound() {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-canvas px-4 py-8">
      <Card className="grid w-full max-w-md justify-items-center gap-4 p-6 text-center sm:p-8">
        <span className="inline-flex size-12 items-center justify-center rounded-xl bg-primary-soft text-primary">
          <FileQuestion aria-hidden="true" className="size-6" />
        </span>
        <div className="space-y-1.5">
          <p className="eyebrow m-0">404</p>
          <h1 className="m-0 text-xl font-bold tracking-tight text-foreground">
            Halaman tidak ditemukan
          </h1>
          <p className="m-0 text-sm text-muted-foreground">
            Alamat halaman mungkin berubah atau tidak tersedia.
          </p>
        </div>
        <div className="flex w-full flex-col gap-2 pt-1 sm:flex-row sm:justify-center">
          <Button asChild className="sm:flex-1">
            <Link href="/stock">Kembali ke stok</Link>
          </Button>
          <Button asChild variant="outline" className="sm:flex-1">
            <Link href="/login">Masuk ke Piko</Link>
          </Button>
        </div>
      </Card>
    </main>
  );
}
