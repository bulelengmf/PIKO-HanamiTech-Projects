import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export function Card({ className, onClick, ...props }: ComponentProps<"section">) {
  return (
    <section
      data-slot="card"
      onClick={onClick}
      className={cn(
        "min-w-0 max-w-full rounded-xl border border-border bg-card p-3.5 text-card-foreground shadow-[0_1px_2px_rgb(23_33_29/0.04)] transition-[transform,border-color,box-shadow] duration-180 ease-out sm:p-4 md:p-5",
        onClick && "cursor-pointer active:scale-[0.99]",
        className,
      )}
      {...props}
    />
  );
}

export function CardHeader({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="card-header"
      className={cn("flex flex-col gap-1.5 pb-3", className)}
      {...props}
    />
  );
}

export function CardTitle({ className, ...props }: ComponentProps<"h2">) {
  return (
    <h2
      data-slot="card-title"
      className={cn("m-0 text-base leading-snug font-semibold text-foreground", className)}
      {...props}
    />
  );
}

export function CardDescription({ className, ...props }: ComponentProps<"p">) {
  return (
    <p
      data-slot="card-description"
      className={cn("m-0 text-xs leading-relaxed text-muted-foreground", className)}
      {...props}
    />
  );
}

export function CardContent({ className, ...props }: ComponentProps<"div">) {
  return <div data-slot="card-content" className={cn("", className)} {...props} />;
}

export function CardFooter({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="card-footer"
      className={cn("flex items-center gap-2 pt-3", className)}
      {...props}
    />
  );
}
