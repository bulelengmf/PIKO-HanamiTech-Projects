import { Skeleton } from "./skeleton";

export function StockSkeleton({ label = "Memuat stok…" }: { label?: string }) {
  return (
    <div role="status" className="space-y-3" aria-busy="true" aria-label={label}>
      <div className="space-y-2.5 md:flex md:items-center md:justify-between md:gap-3 md:space-y-0">
        <Skeleton className="h-9 w-full rounded-lg md:w-72" />
        <div className="grid grid-cols-2 gap-2 md:flex md:items-center md:gap-1.5">
          <Skeleton className="h-9 w-full rounded-lg md:w-20" />
          <Skeleton className="h-9 w-full rounded-lg md:w-20" />
          <Skeleton className="h-9 w-full rounded-lg md:w-20" />
          <Skeleton className="h-9 w-full rounded-lg md:w-20" />
          <Skeleton className="col-span-2 h-9 w-full rounded-lg md:w-28" />
        </div>
      </div>
      <div className="space-y-2.5 md:hidden">
        {Array.from({ length: 5 }).map((_, idx) => (
          <div
            key={idx}
            className="flex h-[60px] items-center justify-between gap-3 rounded-xl border border-border bg-card px-3.5 py-2.5"
          >
            <div className="min-w-0 flex-1 space-y-1.5">
              <Skeleton className="h-4 w-3/4 rounded" />
              <Skeleton className="h-3 w-1/2 rounded" />
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1.5">
              <Skeleton className="h-4 w-14 rounded" />
              <Skeleton className="h-5 w-12 rounded-full" />
            </div>
          </div>
        ))}
      </div>
      <div className="hidden md:grid md:grid-cols-12 md:gap-4">
        <div className="md:col-span-12 lg:col-span-8 rounded-xl border border-border bg-card p-4 space-y-2.5">
          {Array.from({ length: 7 }).map((_, idx) => (
            <Skeleton key={idx} className="h-10 w-full rounded-lg" />
          ))}
        </div>
        <div className="hidden lg:block lg:col-span-4 rounded-xl border border-border bg-card p-4 space-y-3">
          <Skeleton className="h-5 w-40 rounded" />
          <Skeleton className="h-12 w-full rounded-xl" />
          {Array.from({ length: 4 }).map((_, idx) => (
            <Skeleton key={idx} className="h-11 w-full rounded-lg" />
          ))}
        </div>
      </div>
    </div>
  );
}

export function UsageSkeleton({ label = "Memuat formulir pemakaian…" }: { label?: string }) {
  return (
    <div role="status" className="mx-auto max-w-xl space-y-4 lg:max-w-none" aria-busy="true" aria-label={label}>
      <div className="lg:grid lg:grid-cols-12 lg:items-start lg:gap-4">
        <div className="space-y-3 lg:col-span-5 lg:rounded-xl lg:border lg:border-border lg:bg-card lg:p-4">
          <div className="space-y-1.5">
            <Skeleton className="h-4 w-16 rounded" />
            <div className="flex items-center gap-2">
              <Skeleton className="h-9 min-w-0 flex-1 rounded-lg" />
              <Skeleton className="h-9 w-16 shrink-0 rounded-lg" />
            </div>
          </div>
          <div className="space-y-1.5">
            <Skeleton className="h-4 w-24 rounded" />
            <div className="grid grid-cols-3 gap-2">
              <Skeleton className="h-12 w-full rounded-xl" />
              <Skeleton className="h-12 w-full rounded-xl" />
              <Skeleton className="h-12 w-full rounded-xl" />
            </div>
          </div>
          <div className="space-y-1.5">
            <Skeleton className="h-4 w-28 rounded" />
            <div className="flex w-full items-center gap-2">
              <Skeleton className="h-9 min-w-0 flex-1 rounded-lg" />
              <Skeleton className="h-9 w-12 shrink-0 rounded-lg" />
              <Skeleton className="h-9 w-12 shrink-0 rounded-lg" />
            </div>
          </div>
          <div className="space-y-1.5">
            <Skeleton className="h-4 w-14 rounded" />
            <Skeleton className="h-16 w-full rounded-lg" />
          </div>
          <Skeleton className="h-10 w-full rounded-lg" />
        </div>
        <div className="hidden lg:block lg:col-span-7 rounded-xl border border-border bg-card p-4 space-y-2.5">
          <Skeleton className="h-5 w-44 rounded" />
          {Array.from({ length: 6 }).map((_, idx) => (
            <Skeleton key={idx} className="h-10 w-full rounded-lg" />
          ))}
        </div>
      </div>
    </div>
  );
}

export function RequestSkeleton({ label = "Memuat permintaan…" }: { label?: string }) {
  return (
    <div role="status" className="grid w-full max-w-full min-w-0 items-start gap-4 lg:grid-cols-12" aria-busy="true" aria-label={label}>
      <div className="space-y-2.5 rounded-xl border border-border bg-card p-3 sm:p-4 lg:col-span-5">
        <div className="flex items-center gap-2">
          <Skeleton className="size-7 rounded-lg" />
          <Skeleton className="h-4 w-28 rounded" />
        </div>
        <div className="flex items-center gap-2">
          <Skeleton className="h-9 min-w-0 flex-1 rounded-lg" />
          <Skeleton className="size-9 shrink-0 rounded-lg" />
        </div>
        <div className="space-y-2">
          {Array.from({ length: 7 }).map((_, idx) => (
            <div
              key={idx}
              className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background px-2.5 py-2"
            >
              <div className="min-w-0 flex-1 space-y-1">
                <Skeleton className="h-3.5 w-2/3 rounded" />
                <Skeleton className="h-3 w-1/3 rounded" />
              </div>
              <Skeleton className="h-8 w-32 shrink-0 rounded-lg" />
            </div>
          ))}
        </div>
      </div>

      <div className="space-y-2.5 lg:col-span-7">
        <Skeleton className="h-4 w-32 rounded" />
        {Array.from({ length: 2 }).map((_, idx) => (
          <div key={idx} className="space-y-2.5 rounded-xl border border-border bg-card p-3 sm:p-3.5">
            <div className="flex items-center justify-between gap-2">
              <Skeleton className="h-4 w-36 rounded" />
              <Skeleton className="h-5 w-20 rounded-full" />
            </div>
            <Skeleton className="h-12 w-full rounded-lg" />
            <Skeleton className="h-3 w-16 rounded" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function PurchasingSkeleton({ label = "Memuat penerimaan…" }: { label?: string }) {
  return (
    <div role="status" className="space-y-3" aria-busy="true" aria-label={label}>
      <div className="space-y-3 md:flex md:items-center md:justify-between md:gap-3 md:space-y-0">
        <Skeleton className="h-9 w-full rounded-lg md:w-72" />
        <Skeleton className="h-9 w-full rounded-lg md:w-64" />
      </div>
      <div className="grid gap-2.5 md:hidden">
        {Array.from({ length: 3 }).map((_, idx) => (
          <div
            key={idx}
            className="space-y-2.5 rounded-xl border border-border bg-card p-3.5"
          >
            <div className="flex items-center justify-between gap-2">
              <Skeleton className="h-4 w-36 rounded" />
              <Skeleton className="h-5 w-16 rounded-full" />
            </div>
            <div className="space-y-1.5">
              <Skeleton className="h-3.5 w-full rounded" />
              <Skeleton className="h-3.5 w-3/4 rounded" />
            </div>
            <div className="flex items-center justify-between pt-1">
              <Skeleton className="h-3 w-16 rounded" />
              <Skeleton className="h-9 w-28 rounded-lg" />
            </div>
          </div>
        ))}
      </div>
      <div className="hidden rounded-xl border border-border bg-card p-4 space-y-2.5 md:block">
        {Array.from({ length: 6 }).map((_, idx) => (
          <Skeleton key={idx} className="h-10 w-full rounded-lg" />
        ))}
      </div>
    </div>
  );
}

export function StockCountDetailSkeleton({ label = "Memuat baris opname…" }: { label?: string }) {
  return (
    <>
      <div role="status" className="grid gap-2.5 md:hidden" aria-busy="true" aria-label={label}>
        {Array.from({ length: 4 }).map((_, idx) => (
          <div key={idx} className="space-y-2 rounded-xl border border-border bg-card p-3">
            <div className="space-y-1">
              <Skeleton className="h-4 w-1/2 rounded" />
              <Skeleton className="h-3 w-1/3 rounded" />
            </div>
            <div className="flex items-center gap-1.5">
              <Skeleton className="size-9 shrink-0 rounded-lg" />
              <Skeleton className="h-9 min-w-0 flex-1 rounded-lg" />
              <Skeleton className="size-9 shrink-0 rounded-lg" />
              <Skeleton className="h-9 w-16 shrink-0 rounded-lg" />
            </div>
          </div>
        ))}
      </div>
      <div role="status" className="hidden rounded-xl border border-border bg-card p-4 space-y-2.5 md:block" aria-busy="true" aria-label={label}>
        {Array.from({ length: 5 }).map((_, idx) => (
          <Skeleton key={idx} className="h-10 w-full rounded-lg" />
        ))}
      </div>
    </>
  );
}

export function StockCountSkeleton({ label = "Memuat stock opname…" }: { label?: string }) {
  return (
    <div role="status" className="space-y-3" aria-busy="true" aria-label={label}>
      <div className="space-y-2 md:flex md:items-center md:justify-between md:gap-3 md:space-y-0">
        <div className="grid w-full grid-cols-4 gap-1.5 md:flex md:w-auto">
          {Array.from({ length: 4 }).map((_, idx) => (
            <Skeleton key={idx} className="h-8 w-full rounded-md md:h-9 md:w-24" />
          ))}
        </div>
        <Skeleton className="h-9 w-full rounded-lg md:w-32" />
      </div>
      <div className="w-full py-1">
        <div className="flex items-center px-3">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div key={idx} className={idx < 3 ? "flex flex-1 items-center" : "shrink-0"}>
              <Skeleton className="size-2.5 shrink-0 rounded-full" />
              {idx < 3 && <Skeleton className="h-[2px] flex-1" />}
            </div>
          ))}
        </div>
        <div className="mt-1.5 grid grid-cols-4 text-center">
          {Array.from({ length: 4 }).map((_, idx) => (
            <Skeleton key={idx} className="mx-auto h-3 w-12 rounded" />
          ))}
        </div>
      </div>
      <div className="grid w-full max-w-full min-w-0 items-start gap-4 lg:grid-cols-[minmax(250px,300px)_minmax(0,1fr)]">
        <div className="grid gap-2">
          {Array.from({ length: 3 }).map((_, idx) => (
            <Skeleton key={idx} className="h-16 w-full rounded-xl" />
          ))}
        </div>
        <StockCountDetailSkeleton label={label} />
      </div>
    </div>
  );
}

export function ListWorkspaceSkeleton({ label = "Memuat data…" }: { label?: string }) {
  return (
    <div role="status" className="space-y-3" aria-busy="true" aria-label={label}>
      <Skeleton className="h-9 w-full rounded-lg" />
      <div className="space-y-2.5">
        {Array.from({ length: 4 }).map((_, idx) => (
          <Skeleton key={idx} className="h-14 w-full rounded-xl" />
        ))}
      </div>
    </div>
  );
}

export function ManagementTableSkeleton({ label = "Memuat data manajemen…" }: { label?: string }) {
  return (
    <div role="status" className="space-y-3" aria-busy="true" aria-label={label}>
      <div className="flex items-center justify-between gap-2">
        <Skeleton className="h-9 flex-1 rounded-lg md:max-w-72" />
        <Skeleton className="h-9 w-32 shrink-0 rounded-lg" />
      </div>
      <div className="grid gap-2.5 md:hidden">
        {Array.from({ length: 5 }).map((_, idx) => (
          <div key={idx} className="space-y-2 rounded-xl border border-border bg-card p-3.5">
            <div className="flex items-center justify-between gap-2">
              <Skeleton className="h-4 w-1/2 rounded" />
              <Skeleton className="h-5 w-16 rounded-full" />
            </div>
            <Skeleton className="h-8 w-full rounded-lg" />
          </div>
        ))}
      </div>
      <div className="hidden rounded-xl border border-border bg-card p-4 space-y-2.5 md:block">
        {Array.from({ length: 6 }).map((_, idx) => (
          <Skeleton key={idx} className="h-10 w-full rounded-lg" />
        ))}
      </div>
    </div>
  );
}

export function ReportSkeleton({ label = "Memuat laporan…" }: { label?: string }) {
  return (
    <div role="status" className="space-y-3" aria-busy="true" aria-label={label}>
      <Skeleton className="h-10 w-full rounded-lg" />
      <div className="rounded-xl border border-border bg-card p-4 space-y-3">
        <div className="flex flex-wrap gap-2">
          {Array.from({ length: 4 }).map((_, idx) => (
            <Skeleton key={idx} className="h-9 w-24 rounded-lg" />
          ))}
        </div>
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 3 }).map((_, idx) => (
            <Skeleton key={idx} className="h-9 w-full rounded-lg" />
          ))}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, idx) => (
          <Skeleton key={idx} className="h-20 w-full rounded-xl" />
        ))}
      </div>
      <div className="hidden rounded-xl border border-border bg-card p-4 space-y-2.5 md:block">
        {Array.from({ length: 5 }).map((_, idx) => (
          <Skeleton key={idx} className="h-10 w-full rounded-lg" />
        ))}
      </div>
    </div>
  );
}
