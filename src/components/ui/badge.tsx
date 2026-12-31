import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

const tones = {
  success: "border-success/20 bg-success-soft text-success",
  warning: "border-warning/25 bg-warning-soft text-warning",
  danger: "border-danger/20 bg-danger-soft text-danger",
  info: "border-info/20 bg-info-soft text-info",
  neutral: "border-border bg-muted text-muted-foreground",
  default: "border-primary/20 bg-primary-soft text-primary",
  outline: "border-border bg-background text-foreground",
};

export type BadgeTone = keyof typeof tones;

export function Badge({
  tone = "neutral",
  variant,
  className,
  ...props
}: ComponentProps<"span"> & { tone?: BadgeTone; variant?: BadgeTone }) {
  const resolved = variant ?? tone;
  return (
    <span
      data-slot="badge"
      className={cn(
        "inline-flex min-h-6 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs leading-4 font-semibold whitespace-nowrap transition-colors duration-150 [&_svg]:size-3.5 [&_svg]:shrink-0",
        tones[resolved],
        className,
      )}
      {...props}
    />
  );
}
