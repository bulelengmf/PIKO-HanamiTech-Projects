import type { ReactNode } from "react";
import { PersistentAppShell } from "@/components/ui/persistent-app-shell";

export default function AppGroupLayout({ children }: { children: ReactNode }) {
  return <PersistentAppShell>{children}</PersistentAppShell>;
}
