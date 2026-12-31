"use client";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";
import {
  Dialog,
  DialogTrigger,
  DialogClose,
  DialogTitle,
  DialogDescription,
  DialogHeader,
  DialogFooter,
  DialogContent,
} from "./dialog";

export const Drawer = Dialog;
export const DrawerTrigger = DialogTrigger;
export const DrawerClose = DialogClose;
export const DrawerTitle = DialogTitle;
export const DrawerDescription = DialogDescription;
export const DrawerHeader = DialogHeader;
export const DrawerFooter = DialogFooter;

export function DrawerContent({
  className,
  closeLabel = "Tutup laci",
  children,
  ...props
}: ComponentProps<typeof DialogContent>) {
  return (
    <DialogContent
      sheet
      side="bottom"
      closeLabel={closeLabel}
      className={cn("pb-[max(20px,env(safe-area-inset-bottom))]", className)}
      {...props}
    >
      <div className="mx-auto mb-3 h-1.5 w-12 rounded-full bg-border" aria-hidden="true" />
      {children}
    </DialogContent>
  );
}
