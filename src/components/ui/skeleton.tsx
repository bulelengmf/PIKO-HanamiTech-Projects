import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export function Skeleton({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      aria-hidden="true"
      className={cn("relative overflow-hidden rounded-md bg-muted", className)}
      {...props}
    >
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-transparent via-white/55 to-transparent animate-piko-shimmer motion-reduce:hidden" />
    </div>
  );
}
