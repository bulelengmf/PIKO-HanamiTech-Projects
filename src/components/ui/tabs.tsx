"use client";
import * as React from "react";
import { cn } from "@/lib/utils";

type TabsContextValue = {
  value: string;
  onValueChange: (next: string) => void;
  baseId: string;
  panels: Set<string>;
  registerPanel: (value: string) => () => void;
};

const TabsContext = React.createContext<TabsContextValue | null>(null);

export function Tabs({
  value: controlledValue,
  defaultValue = "",
  onValueChange,
  className,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
}) {
  const [uncontrolledValue, setUncontrolledValue] = React.useState(defaultValue);
  const [panels, setPanels] = React.useState<Set<string>>(() => new Set());
  const value = controlledValue !== undefined ? controlledValue : uncontrolledValue;
  const baseId = React.useId();

  const handleChange = React.useCallback(
    (next: string) => {
      if (controlledValue === undefined) setUncontrolledValue(next);
      onValueChange?.(next);
    },
    [controlledValue, onValueChange],
  );

  const registerPanel = React.useCallback((panelValue: string) => {
    setPanels((prev) => {
      if (prev.has(panelValue)) return prev;
      const next = new Set(prev);
      next.add(panelValue);
      return next;
    });
    return () => {
      setPanels((prev) => {
        if (!prev.has(panelValue)) return prev;
        const next = new Set(prev);
        next.delete(panelValue);
        return next;
      });
    };
  }, []);

  return (
    <TabsContext.Provider value={{ value, onValueChange: handleChange, baseId, panels, registerPanel }}>
      <div data-slot="tabs" className={cn("flex min-w-0 max-w-full flex-col gap-3", className)} {...props}>
        {children}
      </div>
    </TabsContext.Provider>
  );
}

export function TabsList({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="tabs-list"
      role="tablist"
      className={cn(
        "inline-flex max-w-full flex-wrap items-center gap-1 rounded-xl border border-border bg-muted p-1",
        className,
      )}
      {...props}
    />
  );
}

export function TabsTrigger({
  value,
  className,
  children,
  ...props
}: React.ComponentProps<"button"> & { value: string }) {
  const ctx = React.useContext(TabsContext);
  if (!ctx) throw new Error("TabsTrigger must be used inside Tabs");
  const active = ctx.value === value;
  const tabId = `${ctx.baseId}-tab-${value}`;
  const panelId = `${ctx.baseId}-panel-${value}`;

  const hasPanel = ctx.panels.has(value);

  return (
    <button
      id={tabId}
      type="button"
      role="tab"
      aria-selected={active}
      aria-controls={hasPanel ? panelId : undefined}
      data-state={active ? "active" : "inactive"}
      onClick={() => ctx.onValueChange(value)}
      className={cn(
        "inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-lg border border-transparent px-3 py-1.5 text-sm font-semibold whitespace-nowrap transition-[transform,background-color,border-color,color,box-shadow] duration-150 ease-out active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
        active
          ? "border-border bg-background text-foreground shadow-xs"
          : "bg-transparent text-muted-foreground hover:bg-background/60 hover:text-foreground",
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}

export function TabsContent({
  value,
  className,
  children,
  ...props
}: React.ComponentProps<"div"> & { value: string }) {
  const ctx = React.useContext(TabsContext);
  if (!ctx) throw new Error("TabsContent must be used inside Tabs");
  const { registerPanel, baseId } = ctx;
  React.useEffect(() => registerPanel(value), [registerPanel, value]);
  const active = ctx.value === value;
  if (!active) return null;

  return (
    <div
      id={`${baseId}-panel-${value}`}
      role="tabpanel"
      aria-labelledby={`${baseId}-tab-${value}`}
      data-slot="tabs-content"
      className={cn("outline-none animate-piko-slide-up motion-reduce:animate-none", className)}
      {...props}
    >
      {children}
    </div>
  );
}
