"use client";
import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;
export const DialogTitle = DialogPrimitive.Title;
export const DialogDescription = DialogPrimitive.Description;

export function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      className={cn("flex flex-col gap-1.5 pr-10 pb-3 text-left", className)}
      {...props}
    />
  );
}

export function DialogFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn("flex flex-col-reverse gap-2 pt-4 sm:flex-row sm:justify-end", className)}
      {...props}
    />
  );
}

const sheetSides = {
  left: "inset-y-0 left-0 w-[min(320px,calc(100vw-32px))] rounded-r-xl data-[state=open]:animate-piko-slide-left-sheet data-[state=closed]:animate-piko-slide-left-out",
  right: "inset-y-0 right-0 w-[min(540px,calc(100vw-24px))] rounded-l-xl data-[state=open]:animate-piko-slide-right-sheet data-[state=closed]:animate-piko-slide-right-out",
  bottom: "inset-x-0 bottom-0 max-h-[92dvh] rounded-t-2xl data-[state=open]:animate-piko-slide-up-sheet data-[state=closed]:animate-piko-slide-down-sheet",
  top: "inset-x-0 top-0 max-h-[85dvh] rounded-b-2xl data-[state=open]:animate-piko-fade-down data-[state=closed]:animate-piko-scale-out",
};

export function DialogContent({
  className,
  children,
  sheet = false,
  side = "left",
  closeLabel = "Tutup dialog",
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
  sheet?: boolean;
  side?: keyof typeof sheetSides;
  closeLabel?: string;
}) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-black/40 data-[state=open]:animate-piko-fade-in data-[state=closed]:animate-overlay-out data-[state=closed]:opacity-0 motion-reduce:animate-none" />
      <DialogPrimitive.Content
        className={cn(
          "fixed z-50 overflow-y-auto border border-border bg-background p-4 text-foreground shadow-dialog focus:outline-none sm:p-5 motion-reduce:animate-none",
          sheet
            ? sheetSides[side]
            : "top-1/2 left-1/2 max-h-[calc(100dvh-32px)] w-[calc(100%-32px)] max-w-lg -translate-x-1/2 -translate-y-1/2 rounded-xl data-[state=open]:animate-piko-scale-in data-[state=closed]:animate-piko-scale-out",
          className,
        )}
        {...props}
      >
        {children}
        <DialogPrimitive.Close
          className="absolute top-3 right-3 inline-flex size-11 items-center justify-center rounded-lg border border-transparent bg-transparent p-2 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          aria-label={closeLabel}
        >
          <X aria-hidden="true" className="size-5" />
        </DialogPrimitive.Close>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}
