"use client";

import { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, Info, TriangleAlert, X } from "lucide-react";
import { cn } from "@/lib/utils";

type ToastTone = "default" | "success" | "warning" | "error";
type ToastItem = { id: string; message: string; tone: ToastTone };

const listeners = new Set<(item: ToastItem) => void>();
const pendingQueue: ToastItem[] = [];

export function toast(message: string, tone: ToastTone = "default") {
  const item: ToastItem = { id: `${Date.now()}-${Math.random()}`, message, tone };
  if (listeners.size === 0) {
    pendingQueue.push(item);
    return;
  }
  for (const listener of listeners) listener(item);
}

toast.success = (message: string) => toast(message, "success");
toast.warning = (message: string) => toast(message, "warning");
toast.error = (message: string) => toast(message, "error");

export function Toaster({
  position = "bottom-right",
  richColors = false,
  closeButton = true,
}: {
  position?: "top-center" | "bottom-right";
  richColors?: boolean;
  closeButton?: boolean;
}) {
  const [items, setItems] = useState<ToastItem[]>([]);

  useEffect(() => {
    const handler = (item: ToastItem) => {
      setItems((prev) => [...prev.slice(-2), item]);
      setTimeout(() => {
        setItems((prev) => prev.filter((x) => x.id !== item.id));
      }, 4500);
    };
    listeners.add(handler);
    if (pendingQueue.length > 0) {
      const queued = pendingQueue.splice(0, pendingQueue.length);
      for (const item of queued) handler(item);
    }
    return () => {
      listeners.delete(handler);
    };
  }, []);

  if (items.length === 0) return null;

  return (
    <div
      aria-live="polite"
      data-slot="toaster"
      className={cn(
        "pointer-events-none fixed z-50 flex flex-col gap-2",
        position === "top-center"
          ? "top-4 left-1/2 w-[min(400px,calc(100vw-32px))] -translate-x-1/2"
          : "right-4 bottom-20 w-[min(360px,calc(100vw-32px))] md:bottom-4",
      )}
    >
      {items.map((item) => {
        const Icon =
          item.tone === "success"
            ? CheckCircle2
            : item.tone === "warning"
              ? TriangleAlert
              : item.tone === "error"
                ? AlertCircle
                : Info;
        return (
          <div
            key={item.id}
            data-slot="toast"
            data-tone={item.tone}
            role={item.tone === "error" ? "alert" : "status"}
            className={cn(
              "pointer-events-auto relative flex items-center justify-center gap-2.5 rounded-xl border bg-background px-10 py-3 text-center text-sm font-medium shadow-dialog animate-piko-fade-down transition-[transform,opacity] duration-200 motion-reduce:animate-none",
              item.tone === "success" &&
                (richColors
                  ? "border-success/40 bg-success-soft text-success"
                  : "border-success/30 text-success"),
              item.tone === "warning" &&
                (richColors
                  ? "border-warning/40 bg-warning-soft text-warning"
                  : "border-warning/30 text-warning"),
              item.tone === "error" &&
                (richColors
                  ? "border-danger/40 bg-danger-soft text-danger"
                  : "border-danger/30 text-danger"),
              item.tone === "default" && "border-border text-foreground",
            )}
          >
            <Icon aria-hidden="true" className="size-4 shrink-0" />
            <span className="min-w-0">{item.message}</span>
            {closeButton && (
              <button
                type="button"
                aria-label="Tutup notifikasi"
                onClick={() => setItems((prev) => prev.filter((x) => x.id !== item.id))}
                className="absolute right-2 inline-flex size-8 min-h-8 min-w-8 items-center justify-center rounded-md border-transparent bg-transparent p-0 text-current hover:bg-black/5 focus-visible:outline-2 focus-visible:outline-ring"
              >
                <X aria-hidden="true" className="size-3.5" />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
