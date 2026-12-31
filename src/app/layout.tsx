import type { Metadata } from "next";
import { MotionProvider } from "@/components/ui/motion-provider";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import "./globals.css";

export const metadata: Metadata = {
  title: "Piko | Inventaris dan Operasional Kafe",
  applicationName: "Piko",
  description: "Kelola stok, pembelian, dan operasional kafe dengan Piko.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id">
      <body>
        <a className="skip" href="#main">
          Lewati ke isi
        </a>
        <MotionProvider>
          <TooltipProvider>{children}</TooltipProvider>
        </MotionProvider>
        <Toaster position="top-center" richColors closeButton />
      </body>
    </html>
  );
}
