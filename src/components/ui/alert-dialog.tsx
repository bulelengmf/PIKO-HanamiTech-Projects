"use client";
import * as React from "react";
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
import { Button } from "./button";

export const AlertDialog = Dialog;
export const AlertDialogTrigger = DialogTrigger;
export const AlertDialogTitle = DialogTitle;
export const AlertDialogDescription = DialogDescription;
export const AlertDialogHeader = DialogHeader;
export const AlertDialogFooter = DialogFooter;

export function AlertDialogContent({
  closeLabel = "Tutup konfirmasi",
  ...props
}: React.ComponentProps<typeof DialogContent>) {
  return <DialogContent role="alertdialog" closeLabel={closeLabel} {...props} />;
}

export function AlertDialogAction({
  variant = "destructive",
  ...props
}: React.ComponentProps<typeof Button>) {
  return <Button variant={variant} {...props} />;
}

export function AlertDialogCancel({
  variant = "outline",
  ...props
}: React.ComponentProps<typeof Button>) {
  return (
    <DialogClose asChild>
      <Button type="button" variant={variant} {...props} />
    </DialogClose>
  );
}
