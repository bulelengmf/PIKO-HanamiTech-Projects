"use client";
import JsBarcode from "jsbarcode";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownLeft,
  Camera,
  ClipboardCheck,
  Printer,
  Search,
  Share2,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "@/components/ui/sonner";
import { Feedback, LoadingState } from "@/components/ui/feedback";
import { api } from "@/lib/client-api";
import type { BaseUnit, Profile } from "@/features/inventory/domain";

type User = Profile & { user_id: string; display_name: string };
type Item = {
  id: string;
  sku: string;
  name: string;
  category: string;
  base_unit: BaseUnit;
  is_active: boolean;
  label_available: boolean;
  quantity?: string | null;
};
type BalanceItem = {
  id: string;
  sku: string;
  name: string;
  category: string;
  base_unit: BaseUnit;
  is_active: boolean;
  quantity: string | null;
};
type Detected = { rawValue: string };
type Detector = { detect(source: HTMLVideoElement): Promise<Detected[]> };
type DetectorCtor = {
  new (options: { formats: string[] }): Detector;
  getSupportedFormats(): Promise<string[]>;
};
type BarcodeWindow = Window & { BarcodeDetector?: DetectorCtor };

function BarcodeSvg({ value, label }: { value: string; label: string }) {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    JsBarcode(ref.current, value, {
      format: "CODE128",
      displayValue: false,
      margin: 10,
      width: 2,
      height: 44,
      lineColor: "#000000",
      background: "#ffffff",
    });
  }, [value]);

  return (
    <svg
      ref={ref}
      role="img"
      aria-label={`Barcode Code 128 untuk ${label}`}
      className="barcode-svg"
    />
  );
}

const STICKER_PRESETS = {
  "50x30": { width: 50, height: 30 },
  "40x30": { width: 40, height: 30 },
  "58mm": { width: 58, height: 40 },
} as const;

type StickerPreset = keyof typeof STICKER_PRESETS;

function formatWitaDate(offsetDays = 0): string {
  const date = new Date(Date.now() + offsetDays * 86_400_000);
  return date.toLocaleDateString("en-GB", {
    timeZone: "Asia/Makassar",
    day: "2-digit",
    month: "short",
  });
}

async function renderStickerPngBlob(options: {
  items: BalanceItem[];
  copies: number;
  widthMm: number;
  heightMm: number;
  prepDate: string;
  expDate: string | null;
  isBarista: boolean;
}): Promise<Blob | null> {
  const { items, copies, widthMm, heightMm, prepDate, expDate, isBarista } = options;
  // 203 DPI ≈ 8 dots/mm
  const pxPerMm = 8;
  const stickerW = Math.round(widthMm * pxPerMm);
  const stickerH = Math.round(heightMm * pxPerMm);
  const totalStickers = items.length * copies;
  const canvas = document.createElement("canvas");
  canvas.width = stickerW;
  canvas.height = stickerH * totalStickers;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  let row = 0;
  for (const item of items) {
    const barcodeCanvas = document.createElement("canvas");
    JsBarcode(barcodeCanvas, item.id, {
      format: "CODE128",
      displayValue: false,
      margin: 10,
      width: 2,
      height: 44,
      lineColor: "#000000",
      background: "#ffffff",
    });

    for (let c = 0; c < copies; c++) {
      const yOffset = row * stickerH;
      const pad = 12;
      ctx.fillStyle = "#000000";
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.font = "bold 20px Arial, sans-serif";
      const title = item.name.length > 26 ? `${item.name.slice(0, 25)}…` : item.name;
      ctx.fillText(title, stickerW / 2, yOffset + pad, stickerW - pad * 2);

      const maxBarW = stickerW - pad * 2;
      const maxBarH = Math.max(44, stickerH - 76);
      const scale = Math.min(maxBarW / barcodeCanvas.width, maxBarH / barcodeCanvas.height);
      const drawW = Math.floor(barcodeCanvas.width * scale);
      const drawH = Math.floor(barcodeCanvas.height * scale);
      const drawX = Math.floor((stickerW - drawW) / 2);
      const drawY = yOffset + pad + 26;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(barcodeCanvas, drawX, drawY, drawW, drawH);

      ctx.font = "14px Arial, sans-serif";
      const prepLabel = isBarista ? `Prep ${prepDate}` : `Dibuat ${prepDate}`;
      const expLabel = expDate ? ` · Exp ${expDate}` : "";
      const copyLabel = copies > 1 ? ` · ${c + 1}/${copies}` : "";
      ctx.fillText(
        `${prepLabel}${expLabel}${copyLabel}`,
        stickerW / 2,
        yOffset + stickerH - 26,
        stickerW - pad * 2,
      );
      row++;
    }
  }

  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), "image/png");
  });
}

export default function LabelWorkspace() {
  const router = useRouter();
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<number | null>(null);
  const nativeDetector = useRef(false);

  const [user, setUser] = useState<User | null>(null);
  const [code, setCode] = useState("");
  const [item, setItem] = useState<Item | null>(null);
  const [balances, setBalances] = useState<BalanceItem[]>([]);
  const [selectedPrintIds, setSelectedPrintIds] = useState<string[]>([]);
  const [printSearch, setPrintSearch] = useState("");
  const [tab, setTab] = useState<"scan" | "print">("scan");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const [preset, setPreset] = useState<StickerPreset>("50x30");
  const [width, setWidth] = useState(50);
  const [height, setHeight] = useState(30);
  const [copies, setCopies] = useState(1);
  const [shelfLifeDays, setShelfLifeDays] = useState<"0" | "3" | "7" | "custom">("0");
  const [customDays, setCustomDays] = useState("14");
  const [printing, setPrinting] = useState(false);
  const [sharing, setSharing] = useState(false);
  const roleRef = useRef<Profile["role"] | undefined>(undefined);

  const lookup = useCallback(async (value: string) => {
    const query = value.trim();
    if (!query) {
      setError(roleRef.current === "barista" ? "Enter item UUID or SKU." : "Masukkan UUID barang atau SKU.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    setItem(null);
    try {
      const result = await api<Item | null>(
        `inventory/scan?code=${encodeURIComponent(query)}`,
      );
      if (!result) {
        setError(
          "Barang tidak ditemukan. Periksa kode atau masukkan SKU secara manual.",
        );
        return;
      }
      setItem(result);
      setCode(result.id);
      if (result.label_available) {
        setSelectedPrintIds((prev) =>
          prev.includes(result.id) ? prev : [result.id, ...prev],
        );
      }
      setNotice(
        "Barang dikenali. Pemindaian hanya mencari barang; jumlah stok tidak berubah.",
      );
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Pencarian barang belum tersedia.",
      );
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void api<User>("auth/me")
      .then(async (me) => {
        if (!active) return;
        roleRef.current = me.role;
        setUser(me);
        try {
          const b = await api<BalanceItem[]>("inventory/balances");
          if (active) setBalances(b.filter((x) => x.is_active));
        } catch {
          // Optional for multi-select print; lookup still works independently.
        }
        const initial = new URLSearchParams(window.location.search).get("item");
        if (initial) {
          setCode(initial);
          await lookup(initial);
          if (active) setTab("print");
        }
      })
      .catch(() => {
        if (active) setError("Sesi belum tersedia. Silakan masuk kembali.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [lookup]);

  const stopCamera = useCallback(() => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    if (video.current) video.current.srcObject = null;
    setCameraOpen(false);
  }, []);

  const isBarista = user?.role === "barista";

  useEffect(() => {
    const activeStream = stream.current;
    const videoElement = video.current;
    if (!cameraOpen || !activeStream || !videoElement) return;
    let active = true;
    let reader: InstanceType<
      typeof import("@zxing/library").BrowserMultiFormatReader
    > | null = null;
    videoElement.srcObject = activeStream;
    if (nativeDetector.current) {
      const detector = new (window as BarcodeWindow).BarcodeDetector!({
        formats: ["code_128"],
      });
      void videoElement
        .play()
        .then(() => {
          const scan = async () => {
            if (!active) return;
            try {
              const found = await detector.detect(videoElement);
              if (found[0]?.rawValue) {
                const value = found[0].rawValue;
                active = false;
                navigator.vibrate?.(60);
                stopCamera();
                setCode(value);
                void lookup(value);
                return;
              }
            } catch {
              if (active)
                setCameraError(
                  "Pembacaan kamera gagal. Coba arahkan ulang atau masukkan kode manual.",
                );
            }
            if (active) timer.current = window.setTimeout(() => void scan(), 300);
          };
          void scan();
        })
        .catch(() => {
          if (active)
            setCameraError(
              "Pratinjau kamera tidak dapat diputar. Gunakan scanner USB atau masukkan kode manual.",
            );
        });
    } else {
      void import("@zxing/library")
        .then(
          ({
            BrowserMultiFormatReader,
            BarcodeFormat,
            DecodeHintType,
            NotFoundException,
          }) => {
            if (!active) return;
            const hints = new Map();
            hints.set(DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.CODE_128]);
            reader = new BrowserMultiFormatReader(hints);
            return reader.decodeFromVideoElementContinuously(
              videoElement,
              (result, err) => {
                if (!active) return;
                if (result) {
                  const value = result.getText();
                  active = false;
                  navigator.vibrate?.(60);
                  stopCamera();
                  setCode(value);
                  void lookup(value);
                } else if (err && !(err instanceof NotFoundException)) {
                  setCameraError(
                    "Pembacaan kamera gagal. Coba arahkan ulang atau masukkan kode manual.",
                  );
                }
              },
            );
          },
        )
        .catch(() => {
          if (active)
            setCameraError(
              "Pembacaan kamera tidak tersedia. Gunakan scanner USB atau masukkan kode manual.",
            );
        });
    }
    return () => {
      active = false;
      reader?.reset();
      if (timer.current !== null) {
        window.clearTimeout(timer.current);
        timer.current = null;
      }
    };
  }, [cameraOpen, lookup, stopCamera]);

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
      stream.current?.getTracks().forEach((track) => track.stop());
    },
    [],
  );

  async function startCamera() {
    setCameraError("");
    const DetectorClass = (window as BarcodeWindow).BarcodeDetector;
    if (!window.isSecureContext) {
      setCameraError(
        "Kamera memerlukan koneksi aman (HTTPS atau localhost). Gunakan scanner USB atau masukkan kode/SKU manual.",
      );
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        "Kamera Code 128 tidak tersedia di browser ini. Gunakan scanner USB atau masukkan kode/SKU manual.",
      );
      return;
    }
    try {
      nativeDetector.current =
        !!DetectorClass &&
        (await DetectorClass.getSupportedFormats()).includes("code_128");
    } catch {
      nativeDetector.current = false;
    }
    try {
      const attempts: MediaStreamConstraints[] = [
        {
          video: {
            facingMode: { ideal: "environment" },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        },
        { video: { facingMode: "environment" }, audio: false },
        { video: true, audio: false },
      ];
      let acquired: MediaStream | null = null;
      let lastErr: unknown;
      for (const constraints of attempts) {
        try {
          acquired = await navigator.mediaDevices.getUserMedia(constraints);
          break;
        } catch (err) {
          lastErr = err;
          if (err instanceof DOMException && err.name === "NotAllowedError") throw err;
        }
      }
      if (!acquired) throw lastErr;
      stream.current = acquired;
      const track = acquired.getVideoTracks()[0];
      const caps = track?.getCapabilities?.() as
        | (MediaTrackCapabilities & { focusMode?: string[] })
        | undefined;
      if (Array.isArray(caps?.focusMode) && caps.focusMode.includes("continuous")) {
        void track
          .applyConstraints({
            advanced: [{ focusMode: "continuous" } as unknown as MediaTrackConstraintSet],
          })
          .catch(() => undefined);
      }
      setCameraOpen(true);
    } catch {
      stream.current?.getTracks().forEach((track) => track.stop());
      stream.current = null;
      setCameraOpen(false);
      setCameraError(
        "Izin atau kamera tidak tersedia. Scanner USB dan pencarian manual tetap dapat digunakan.",
      );
    }
  }

  const countTarget =
    typeof window === "undefined"
      ? null
      : new URLSearchParams(window.location.search).get("stock_count");

  const matchedBalance = item
    ? balances.find((b) => b.id === item.id)
    : undefined;

  const printableCatalog = useMemo(() => {
    const q = printSearch.trim().toLowerCase();
    const list = balances.length
      ? balances
      : item && item.label_available
        ? [
            {
              id: item.id,
              sku: item.sku,
              name: item.name,
              category: item.category,
              base_unit: item.base_unit,
              is_active: item.is_active,
              quantity: item.quantity ?? null,
            },
          ]
        : [];
    if (!q) return list;
    return list.filter(
      (b) => b.name.toLowerCase().includes(q) || b.sku.toLowerCase().includes(q),
    );
  }, [balances, item, printSearch]);

  const itemsToPrint = useMemo(() => {
    const map = new Map<string, BalanceItem>();
    for (const b of balances) map.set(b.id, b);
    if (item && item.label_available && !map.has(item.id)) {
      map.set(item.id, {
        id: item.id,
        sku: item.sku,
        name: item.name,
        category: item.category,
        base_unit: item.base_unit,
        is_active: item.is_active,
        quantity: item.quantity ?? null,
      });
    }
    return selectedPrintIds
      .map((id) => map.get(id))
      .filter((x): x is BalanceItem => Boolean(x));
  }, [balances, item, selectedPrintIds]);

  const previewCount = Array.from({ length: copies }, (_, index) => index);
  const resolvedDays =
    shelfLifeDays === "custom"
      ? Math.max(1, Math.min(365, Number.parseInt(customDays, 10) || 1))
      : Number(shelfLifeDays);
  const prepDate = formatWitaDate(0);
  const expDate = resolvedDays > 0 ? formatWitaDate(resolvedDays) : null;

  function handlePresetChange(next: StickerPreset) {
    setPreset(next);
    setWidth(STICKER_PRESETS[next].width);
    setHeight(STICKER_PRESETS[next].height);
  }

  function handleThermalPrint() {
    setPrinting(true);
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        try {
          window.print();
          toast.success(
            isBarista
              ? `Preparing ${itemsToPrint.length * copies} label(s) for print.`
              : `Menyiapkan cetak ${itemsToPrint.length * copies} label.`,
          );
        } finally {
          setPrinting(false);
        }
      });
    });
  }

  async function handleSharePng() {
    if (itemsToPrint.length === 0) return;
    setSharing(true);
    try {
      const blob = await renderStickerPngBlob({
        items: itemsToPrint,
        copies,
        widthMm: width,
        heightMm: height,
        prepDate,
        expDate,
        isBarista,
      });
      if (!blob) throw new Error("Canvas unavailable");
      const file = new File([blob], `piko-label-${preset}.png`, { type: "image/png" });
      if (typeof navigator !== "undefined" && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: "Piko Label" });
      } else {
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `piko-label-${preset}.png`;
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        toast.success(isBarista ? "Label PNG downloaded." : "Label PNG diunduh.");
      }
    } catch (err) {
      if (!(err instanceof DOMException && err.name === "AbortError")) {
        toast.error(isBarista ? "Failed to export PNG." : "Gagal membuat gambar PNG.");
      }
    } finally {
      setSharing(false);
    }
  }

  return (
    <>
      <div className="w-full max-w-full min-w-0 box-border space-y-3 pb-28 md:pb-6 animate-piko-fade-up motion-reduce:animate-none">

        <div className="space-y-2 print:hidden">
          {error && <Feedback tone="danger">{error}</Feedback>}
          {notice && <Feedback tone="success">{notice}</Feedback>}
          {cameraError && <Feedback tone="warning">{cameraError}</Feedback>}
        </div>

        {loading ? (
          <LoadingState label={isBarista ? "Loading labels and scanner…" : "Memuat label dan scan…"} />
        ) : (
          <Tabs value={tab} onValueChange={(v) => setTab(v as "scan" | "print")}>
            <TabsList className="w-full md:w-auto print:hidden">
              <TabsTrigger value="scan" className="flex-1 md:flex-initial md:px-6 text-xs">
                Scan
              </TabsTrigger>
              <TabsTrigger value="print" className="flex-1 md:flex-initial md:px-6 text-xs">
                {isBarista ? "Print Label" : "Cetak Label"}
              </TabsTrigger>
            </TabsList>

            {/* TAB 1: SCAN */}
            <TabsContent value="scan" className="grid gap-4 md:grid-cols-12 md:items-start print:hidden">
              <div className="space-y-3 md:col-span-5 md:rounded-xl md:border md:border-border md:bg-card md:p-4">
                <form
                  className="space-y-2.5"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void lookup(code);
                  }}
                >
                  <label className="grid gap-1 text-xs font-semibold">
                    {isBarista ? "Item Code / SKU" : "Kode barang / SKU"}
                    <Input
                      value={code}
                      onChange={(event) => setCode(event.target.value)}
                      maxLength={160}
                      autoComplete="off"
                      autoFocus
                      inputMode="text"
                      placeholder={isBarista ? "Scan barcode or type SKU..." : "Scan barcode atau ketik SKU..."}
                      className="h-9 min-h-9 max-md:min-h-9 py-0 text-xs max-md:text-xs"
                    />
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="submit"
                      disabled={busy || !code.trim()}
                      className="flex h-9 items-center justify-center px-3.5 text-center text-xs"
                    >
                      <Search aria-hidden="true" className="size-3.5" />
                      {isBarista ? "Find Item" : "Cari Barang"}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => void startCamera()}
                      disabled={busy || cameraOpen}
                      className="flex h-9 items-center justify-center px-3.5 text-center text-xs"
                    >
                      <Camera aria-hidden="true" className="size-3.5" />
                      {isBarista ? "Use Camera" : "Gunakan Kamera"}
                    </Button>
                    {cameraOpen && (
                      <Button
                        type="button"
                        variant="outline"
                        onClick={stopCamera}
                        className="flex h-9 items-center justify-center px-3.5 text-center text-xs"
                      >
                        <X aria-hidden="true" className="size-3.5" />
                        {isBarista ? "Close Camera" : "Tutup Kamera"}
                      </Button>
                    )}
                  </div>
                </form>
                {cameraOpen && (
                  <video
                    ref={video}
                    className="max-h-72 w-full rounded-xl bg-foreground object-cover"
                    muted
                    playsInline
                    autoPlay
                    aria-label={isBarista ? "Barcode camera preview" : "Pratinjau kamera barcode"}
                  />
                )}
              </div>

              <div className="min-w-0 md:col-span-7">
                {!item ? (
                  <div className="flex min-h-28 items-center justify-center rounded-xl border border-dashed border-border bg-card p-4 text-center text-xs text-muted-foreground">
                    {isBarista ? "Scan or enter item SKU" : "Scan atau masukkan SKU barang"}
                  </div>
                ) : (
                  <div className="w-full max-w-full min-w-0 overflow-hidden space-y-3 rounded-xl border border-border bg-card p-3.5 animate-piko-fade-up motion-reduce:animate-none">
                    <div className="flex min-w-0 items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <h2 className="m-0 truncate text-sm font-bold">{item.name}</h2>
                        <p className="mt-0.5 mb-0 truncate text-xs text-muted-foreground">
                          {item.sku} · {item.category} · {item.base_unit}
                        </p>
                      </div>
                      <Badge tone={item.is_active ? "success" : "neutral"} className="shrink-0">
                        {item.is_active
                          ? isBarista
                            ? "Active"
                            : "Aktif"
                          : isBarista
                            ? "Archived"
                            : "Arsip"}
                      </Badge>
                    </div>

                    <div className="flex items-center justify-between rounded-lg bg-canvas px-3 py-2">
                      <span className="text-xs font-medium text-muted-foreground">
                        {isBarista ? "Current Stock" : "Stok Saat Ini"}
                      </span>
                      <span className="text-base font-bold text-foreground tabular-nums">
                        {matchedBalance?.quantity ?? item.quantity ?? "—"}{" "}
                        <span className="text-xs font-medium text-muted-foreground">
                          {item.base_unit}
                        </span>
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {countTarget &&
                        ["barista", "management"].includes(user?.role ?? "") && (
                          <Button
                            disabled={!item.is_active}
                            className="flex h-9 items-center justify-center px-3.5 text-center text-xs"
                            onClick={() =>
                              router.push(
                                `/stock-counts?item=${encodeURIComponent(item.id)}${countTarget === "new" ? "" : `&count=${encodeURIComponent(countTarget)}`}`,
                              )
                            }
                          >
                            {isBarista ? "Select for Count" : "Pilih untuk Opname"}
                          </Button>
                        )}
                      {["barista", "management"].includes(user?.role ?? "") && (
                        <Button asChild variant="outline" className="flex h-9 items-center justify-center px-3.5 text-center text-xs">
                          <Link href="/usage">
                            <ArrowDownLeft aria-hidden="true" className="size-3.5" />
                            {isBarista ? "Record Usage" : "Catat Pemakaian"}
                          </Link>
                        </Button>
                      )}
                      {["barista", "management"].includes(user?.role ?? "") && (
                        <Button asChild variant="outline" className="flex h-9 items-center justify-center px-3.5 text-center text-xs">
                          <Link href={`/stock-counts?item=${encodeURIComponent(item.id)}`}>
                            <ClipboardCheck aria-hidden="true" className="size-3.5" />
                            {isBarista ? "Stock Count" : "Opname"}
                          </Link>
                        </Button>
                      )}
                      {item.label_available && (
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => setTab("print")}
                          className="flex h-9 items-center justify-center px-3.5 text-center text-xs"
                        >
                          <Printer aria-hidden="true" className="size-3.5" />
                          {isBarista ? "Print Label" : "Cetak Label"}
                        </Button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </TabsContent>

            {/* TAB 2: CETAK LABEL CODE 128 */}
            <TabsContent value="print" className="grid gap-4 md:grid-cols-12 md:items-start">
              <div className="space-y-3 md:col-span-7 md:rounded-xl md:border md:border-border md:bg-card md:p-4 print:hidden">
                <div className="relative">
                  <Search
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                  />
                  <Input
                    type="search"
                    value={printSearch}
                    onChange={(e) => setPrintSearch(e.target.value)}
                    placeholder={isBarista ? "Search item..." : "Cari barang..."}
                    aria-label={isBarista ? "Search items to print" : "Cari barang untuk dicetak"}
                    className="h-9 min-h-9 max-md:min-h-9 py-0 pl-8 text-xs max-md:text-xs font-medium"
                  />
                </div>
                <div
                  tabIndex={0}
                  aria-label={isBarista ? "Printable items" : "Daftar barang untuk label"}
                  className="max-h-72 space-y-1.5 overflow-y-auto no-scrollbar focus:outline-none"
                >
                  {printableCatalog.length === 0 ? (
                    <p className="py-4 text-center text-xs text-muted-foreground">
                      {isBarista ? "No items available." : "Tidak ada barang tersedia."}
                    </p>
                  ) : (
                    printableCatalog.map((b) => {
                      const checked = selectedPrintIds.includes(b.id);
                      return (
                        <label
                          key={b.id}
                          className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl border border-border bg-card px-3 py-2 animate-piko-fade-up transition-[transform,background-color] duration-150 ease-out hover:bg-muted/40 active:scale-[0.97] motion-reduce:animate-none"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              setSelectedPrintIds((prev) =>
                                e.target.checked
                                  ? [...prev, b.id]
                                  : prev.filter((id) => id !== b.id),
                              )
                            }
                          />
                          <div className="min-w-0 flex-1">
                            <div title={b.name} className="truncate text-xs font-semibold text-foreground">{b.name}</div>
                            <div className="truncate text-[11px] text-muted-foreground">
                              {b.sku} · {b.base_unit}
                            </div>
                          </div>
                        </label>
                      );
                    })
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  <Field>
                    <FieldLabel htmlFor="label-preset" className="text-xs font-semibold">
                      {isBarista ? "Sticker Size" : "Ukuran Stiker"}
                    </FieldLabel>
                    <Select
                      id="label-preset"
                      value={preset}
                      onChange={(e) => handlePresetChange(e.target.value as StickerPreset)}
                      className="h-9 min-h-9 max-md:min-h-9 py-0 text-xs max-md:text-xs"
                    >
                      <option value="50x30">50×30 mm</option>
                      <option value="40x30">40×30 mm</option>
                      <option value="58mm">{isBarista ? "58 mm (Roll)" : "58 mm (Struk)"}</option>
                    </Select>
                  </Field>
                  <label className="grid gap-1 text-xs font-semibold">
                    {isBarista ? "Copies per item" : "Salinan per item"}
                    <Input
                      type="number"
                      min={1}
                      max={24}
                      step={1}
                      value={copies}
                      onChange={(event) =>
                        setCopies(
                          Math.max(1, Math.min(24, Number(event.target.value) || 1)),
                        )
                      }
                      className="h-9 min-h-9 max-md:min-h-9 py-0 text-xs max-md:text-xs tabular-nums"
                    />
                  </label>
                  <Field className="col-span-2 sm:col-span-1">
                    <FieldLabel htmlFor="label-shelf-life" className="text-xs font-semibold">
                      {isBarista ? "Shelf Life" : "Masa Simpan"}
                    </FieldLabel>
                    <Select
                      id="label-shelf-life"
                      value={shelfLifeDays}
                      onChange={(e) =>
                        setShelfLifeDays(e.target.value as "0" | "3" | "7" | "custom")
                      }
                      className="h-9 min-h-9 max-md:min-h-9 py-0 text-xs max-md:text-xs"
                    >
                      <option value="0">{isBarista ? "No expiry" : "Tanpa tanggal simpan"}</option>
                      <option value="3">{isBarista ? "+3 Days" : "+3 Hari"}</option>
                      <option value="7">{isBarista ? "+7 Days" : "+7 Hari"}</option>
                      <option value="custom">{isBarista ? "Custom" : "Kustom"}</option>
                    </Select>
                  </Field>
                </div>

                {shelfLifeDays === "custom" && (
                  <label className="grid max-w-44 gap-1 text-xs font-semibold">
                    {isBarista ? "Custom Days" : "Jumlah Hari"}
                    <Input
                      type="number"
                      min={1}
                      max={365}
                      value={customDays}
                      onChange={(e) => setCustomDays(e.target.value)}
                      className="h-9 min-h-9 max-md:min-h-9 py-0 text-xs max-md:text-xs tabular-nums"
                    />
                  </label>
                )}
              </div>

              <div className="min-w-0 space-y-3 md:col-span-5 md:rounded-xl md:border md:border-border md:bg-card md:p-4">

                {itemsToPrint.length === 0 ? (
                  <div className="flex min-h-28 items-center justify-center rounded-xl border border-dashed border-border bg-card p-4 text-center text-xs text-muted-foreground">
                    {isBarista
                      ? "Select an item to preview label"
                      : "Pilih barang untuk pratinjau label"}
                  </div>
                ) : (
                  <>
                    <div
                      id="piko-print-sheet"
                      tabIndex={0}
                      aria-label={isBarista ? "Label preview" : "Pratinjau label"}
                      className="label-preview-stack max-w-full overflow-x-auto no-scrollbar focus-visible:outline-2 focus-visible:outline-ring"
                    >
                      {itemsToPrint.flatMap((printItem) =>
                        previewCount.map((copy) => (
                          <article
                            key={`${printItem.id}-${copy}`}
                            className="piko-print-label piko-sticker-label rounded-lg border border-border bg-white text-black"
                            style={{ width: `${width}mm`, minHeight: `${height}mm` }}
                          >
                            <strong className="w-full truncate font-bold text-black">
                              {printItem.name}
                            </strong>
                            <BarcodeSvg value={printItem.id} label={printItem.name} />
                            <small className="text-black tabular-nums">
                              {isBarista ? `Prep ${prepDate}` : `Dibuat ${prepDate}`}
                              {expDate ? ` · Exp ${expDate}` : ""}
                              {copies > 1 ? ` · ${copy + 1}/${copies}` : ""}
                            </small>
                          </article>
                        )),
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap print:hidden">
                      <Button
                        type="button"
                        disabled={printing}
                        className="flex h-9 w-full items-center justify-center px-4 text-center text-xs sm:w-auto"
                        onClick={handleThermalPrint}
                      >
                        {printing ? (
                          <Spinner className="size-3.5" />
                        ) : (
                          <Printer aria-hidden="true" className="size-3.5" />
                        )}
                        {isBarista
                          ? `Print ${itemsToPrint.length * copies} Label(s)`
                          : `Cetak ${itemsToPrint.length * copies} Label`}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={sharing}
                        className="flex h-9 w-full items-center justify-center px-4 text-center text-xs sm:w-auto"
                        onClick={() => void handleSharePng()}
                      >
                        {sharing ? (
                          <Spinner className="size-3.5" />
                        ) : (
                          <Share2 aria-hidden="true" className="size-3.5" />
                        )}
                        {isBarista ? "Share / PNG" : "Kirim / PNG"}
                      </Button>
                    </div>
                  </>
                )}
              </div>
            </TabsContent>
          </Tabs>
        )}
      </div>

      <style>{`@page{size:${width}mm ${height}mm;margin:0}@media print{body *{visibility:hidden!important}#piko-print-sheet,#piko-print-sheet *{visibility:visible!important}}`}</style>
    </>
  );
}
