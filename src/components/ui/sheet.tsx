"use client";
import type { ComponentProps } from "react";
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

export const Sheet = Dialog;
export const SheetTrigger = DialogTrigger;
export const SheetClose = DialogClose;
export const SheetTitle = DialogTitle;
export const SheetDescription = DialogDescription;
export const SheetHeader = DialogHeader;
export const SheetFooter = DialogFooter;

export function SheetContent({
  side = "left",
  closeLabel = "Tutup panel",
  ...props
}: ComponentProps<typeof DialogContent>) {
  return <DialogContent sheet side={side} closeLabel={closeLabel} {...props} />;
}
