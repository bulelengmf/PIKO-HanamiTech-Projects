"use client";
import * as React from "react";
import { Search } from "lucide-react";
import { cn } from "@/lib/utils";

export function Command({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="command"
      className={cn(
        "flex flex-col overflow-hidden rounded-xl border border-border bg-background text-foreground animate-piko-scale-in motion-reduce:animate-none",
        className,
      )}
      {...props}
    />
  );
}

export function CommandInput({
  className,
  ...props
}: React.ComponentProps<"input">) {
  return (
    <div className="flex items-center gap-2 border-b border-border px-3">
      <Search aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
      <input
        data-slot="command-input"
        type="search"
        className={cn(
          "flex min-h-11 w-full border-0 bg-transparent px-0 py-2 text-sm text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-0 max-md:min-h-12 max-md:text-base",
          className,
        )}
        {...props}
      />
    </div>
  );
}

export function CommandList({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="command-list"
      role="listbox"
      className={cn("max-h-64 overflow-y-auto p-1.5", className)}
      {...props}
    />
  );
}

export function CommandEmpty({ className, ...props }: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="command-empty"
      className={cn("m-0 py-6 text-center text-sm text-muted-foreground", className)}
      {...props}
    />
  );
}

export function CommandGroup({
  heading,
  className,
  children,
  ...props
}: React.ComponentProps<"div"> & { heading?: string }) {
  return (
    <div data-slot="command-group" className={cn("space-y-1", className)} {...props}>
      {heading && (
        <div className="px-2 py-1 text-[11px] font-bold tracking-wider text-muted-foreground uppercase">
          {heading}
        </div>
      )}
      {children}
    </div>
  );
}

export function CommandItem({
  selected = false,
  className,
  ...props
}: React.ComponentProps<"button"> & { selected?: boolean }) {
  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      data-slot="command-item"
      className={cn(
        "flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border border-transparent px-3 py-2 text-left text-sm font-medium transition-colors",
        selected
          ? "border-primary/25 bg-primary-soft text-primary"
          : "bg-transparent text-foreground hover:bg-muted",
        className,
      )}
      {...props}
    />
  );
}
