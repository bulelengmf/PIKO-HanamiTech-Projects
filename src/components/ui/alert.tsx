import type { ComponentProps } from "react";
import { AlertCircle, CheckCircle2, Info, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";

const variants = {
  default: "border-border bg-card text-foreground",
  info: "border-info/35 bg-info-soft text-info",
  success: "border-success/35 bg-success-soft text-success",
  warning: "border-warning/35 bg-warning-soft text-warning",
  destructive: "border-danger/35 bg-danger-soft text-danger",
};

const icons = {
  default: Info,
  info: Info,
  success: CheckCircle2,
  warning: TriangleAlert,
  destructive: AlertCircle,
};

export type AlertVariant = keyof typeof variants;

export function Alert({
  variant = "default",
  className,
  children,
  ...props
}: ComponentProps<"div"> & { variant?: AlertVariant }) {
  const Icon = icons[variant];
  return (
    <div
      data-slot="alert"
      role={variant === "destructive" ? "alert" : "status"}
      tabIndex={variant === "destructive" ? -1 : undefined}
      className={cn(
        "flex items-start gap-3 rounded-xl border px-4 py-3 text-sm leading-relaxed animate-piko-fade-up motion-reduce:animate-none",
        variants[variant],
        className,
      )}
      {...props}
    >
      <Icon aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
      <div className="min-w-0 flex-1 space-y-1">{children}</div>
    </div>
  );
}

export function AlertTitle({ className, ...props }: ComponentProps<"h3">) {
  return (
    <h3
      data-slot="alert-title"
      className={cn("m-0 text-sm leading-snug font-semibold text-current", className)}
      {...props}
    />
  );
}

export function AlertDescription({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="alert-description"
      className={cn("text-sm leading-relaxed text-current/90", className)}
      {...props}
    />
  );
}
