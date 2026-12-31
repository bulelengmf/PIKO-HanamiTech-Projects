"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, Flashlight, ScanLine, Search } from "lucide-react";
import { BrowserMultiFormatReader } from "@zxing/library";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "./dialog";
import { Button } from "./button";
import { Input } from "./input";
import { Alert, AlertDescription } from "./alert";

type BarcodeDetectorLike = {
  detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>;
};

type BarcodeWindow = Window & {
  BarcodeDetector?: {
    new (options?: { formats?: string[] }): BarcodeDetectorLike;
    getSupportedFormats?: () => Promise<string[]>;
  };
};

const TARGET_FORMATS = ["code_128", "ean_13", "ean_8", "qr_code", "upc_a", "upc_e"];

async function requestRearCameraStream(): Promise<MediaStream> {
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
  let lastError: unknown;
  for (const constraints of attempts) {
    try {
      return await navigator.mediaDevices.getUserMedia(constraints);
    } catch (err) {
      lastError = err;
      if (err instanceof DOMException && err.name === "NotAllowedError") {
        throw err;
      }
    }
  }
  throw lastError;
}

export function BarcodeScanDialog({
  open,
  onOpenChange,
  onCodeDetected,
  language = "id",
  autoStartCamera,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCodeDetected: (code: string) => void;
  language?: "en" | "id";
  autoStartCamera?: boolean;
}) {
  const isEn = language === "en";
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const trackRef = useRef<MediaStreamTrack | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [manualCode, setManualCode] = useState("");
  const [manualCamera, setManualCamera] = useState<boolean | null>(null);
  const [cameraError, setCameraError] = useState("");
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);

  const isTouchDevice =
    typeof window !== "undefined" &&
    (window.matchMedia?.("(pointer: coarse)").matches || navigator.maxTouchPoints > 0);
  const canUseCamera =
    typeof navigator !== "undefined" &&
    typeof navigator.mediaDevices?.getUserMedia === "function";
  const cameraActive =
    open && (manualCamera ?? ((autoStartCamera ?? isTouchDevice) && canUseCamera));

  const stopMedia = useCallback(() => {
    const track = trackRef.current;
    if (track && torchOn) {
      void track
        .applyConstraints({
          advanced: [{ torch: false } as unknown as MediaTrackConstraintSet],
        })
        .catch(() => undefined);
    }
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    trackRef.current = null;
    setTorchSupported(false);
    setTorchOn(false);
  }, [torchOn]);

  const handleOpenChange = useCallback(
    (next: boolean) => {
      if (!next) {
        setManualCamera(null);
        setCameraError("");
        stopMedia();
      }
      onOpenChange(next);
    },
    [onOpenChange, stopMedia],
  );

  useEffect(() => {
    if (!open || !cameraActive) return;
    let active = true;
    let reader: BrowserMultiFormatReader | null = null;
    let timerId: number | null = null;

    async function start() {
      if (typeof window !== "undefined" && !window.isSecureContext) {
        if (active) {
          setCameraError(isEn ? "Camera requires HTTPS" : "Kamera butuh HTTPS");
          setManualCamera(false);
        }
        return;
      }
      if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
        if (active) {
          setCameraError(isEn ? "Camera unavailable" : "Kamera tidak tersedia");
          setManualCamera(false);
        }
        return;
      }

      let stream: MediaStream;
      try {
        stream = await requestRearCameraStream();
      } catch (err) {
        if (!active) return;
        const denied = err instanceof DOMException && err.name === "NotAllowedError";
        setCameraError(
          denied
            ? isEn
              ? "Camera permission denied"
              : "Izin kamera ditolak"
            : isEn
              ? "Camera unavailable"
              : "Kamera tidak tersedia",
        );
        setManualCamera(false);
        return;
      }

      if (!active) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      streamRef.current = stream;
      const track = stream.getVideoTracks()[0] ?? null;
      trackRef.current = track;
      const caps = track?.getCapabilities?.() as
        | (MediaTrackCapabilities & { focusMode?: string[]; torch?: boolean })
        | undefined;
      if (Array.isArray(caps?.focusMode) && caps.focusMode.includes("continuous")) {
        void track
          .applyConstraints({
            advanced: [{ focusMode: "continuous" } as unknown as MediaTrackConstraintSet],
          })
          .catch(() => undefined);
      }
      setTorchSupported(Boolean(caps?.torch));

      const video = videoRef.current;
      if (!video) return;
      video.srcObject = stream;
      try {
        await video.play();
      } catch {
        // Ignore play abort on fast close
      }

      const handleDecoded = (raw: string) => {
        const trimmed = raw.trim();
        if (!trimmed || !active) return;
        active = false;
        if (timerId !== null) window.clearTimeout(timerId);
        reader?.reset();
        stopMedia();
        setManualCamera(null);
        if (typeof navigator !== "undefined") {
          navigator.vibrate?.(60);
        }
        onCodeDetected(trimmed);
        onOpenChange(false);
      };

      const DetectorClass = (window as BarcodeWindow).BarcodeDetector;
      let useNative = false;
      let supportedFormats = TARGET_FORMATS;
      if (DetectorClass) {
        try {
          const available = (await DetectorClass.getSupportedFormats?.()) ?? TARGET_FORMATS;
          const matched = TARGET_FORMATS.filter((f) => available.includes(f));
          if (matched.length > 0) {
            supportedFormats = matched;
            useNative = true;
          }
        } catch {
          useNative = false;
        }
      }

      if (!active) return;

      if (useNative && DetectorClass) {
        try {
          const detector = new DetectorClass({ formats: supportedFormats });
          const tick = async () => {
            if (!active || !videoRef.current) return;
            try {
              const found = await detector.detect(videoRef.current);
              const value = found[0]?.rawValue;
              if (value) {
                handleDecoded(value);
                return;
              }
            } catch {
              // Keep polling while video frames settle
            }
            if (active) {
              timerId = window.setTimeout(() => void tick(), 180);
            }
          };
          void tick();
          return;
        } catch {
          // Fall back to ZXing if BarcodeDetector instantiation fails
        }
      }

      reader = new BrowserMultiFormatReader();
      try {
        await reader.decodeFromVideoElementContinuously(video, (result) => {
          if (active && result) {
            handleDecoded(result.getText());
          }
        });
      } catch {
        if (active) {
          setCameraError(isEn ? "Camera unavailable" : "Kamera tidak tersedia");
          setManualCamera(false);
          stopMedia();
        }
      }
    }

    void start();
    return () => {
      active = false;
      if (timerId !== null) window.clearTimeout(timerId);
      reader?.reset();
      stopMedia();
    };
  }, [open, cameraActive, onCodeDetected, onOpenChange, isEn, stopMedia]);

  function toggleTorch() {
    const track = trackRef.current;
    if (!track) return;
    const next = !torchOn;
    setTorchOn(next);
    void track
      .applyConstraints({
        advanced: [{ torch: next } as unknown as MediaTrackConstraintSet],
      })
      .catch(() => {
        setTorchOn(!next);
      });
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent closeLabel={isEn ? "Close barcode scanner" : "Tutup pemindai barcode"}>
        <DialogHeader className="pb-2">
          <DialogTitle className="flex items-center gap-2 text-base">
            <ScanLine aria-hidden="true" className="size-4 text-primary" />
            Scan Barcode
          </DialogTitle>
          <DialogDescription className="sr-only">
            {isEn
              ? "Scan barcode with camera or enter SKU."
              : "Pindai barcode dengan kamera atau masukkan SKU."}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          {cameraError && (
            <Alert
              variant="warning"
              className="flex items-center justify-center gap-2 py-2.5 text-center text-xs [&>div]:flex-initial [&>svg]:mt-0 [&>svg]:size-4"
            >
              <AlertDescription className="text-center text-xs">{cameraError}</AlertDescription>
            </Alert>
          )}

          {cameraActive ? (
            <div className="space-y-2">
              <div className="relative overflow-hidden rounded-xl border border-border bg-black">
                <video
                  ref={videoRef}
                  className="aspect-video w-full object-cover"
                  muted
                  playsInline
                  autoPlay
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 flex items-center justify-center"
                >
                  <div className="h-[2px] w-4/5 rounded-full bg-emerald-400/90 shadow-[0_0_8px_rgba(52,211,153,0.8)]" />
                </div>
                {torchSupported && (
                  <Button
                    type="button"
                    size="icon"
                    variant={torchOn ? "default" : "outline"}
                    onClick={toggleTorch}
                    aria-label={isEn ? "Toggle flash" : "Nyalakan lampu flash"}
                    aria-pressed={torchOn}
                    className="absolute top-2 right-2 size-8 bg-black/60 text-white hover:bg-black/80"
                  >
                    <Flashlight aria-hidden="true" className="size-4" />
                  </Button>
                )}
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setManualCamera(false);
                  stopMedia();
                }}
                className="h-9 w-full px-3.5 text-xs font-medium"
              >
                {isEn ? "Stop Camera" : "Tutup Kamera"}
              </Button>
            </div>
          ) : (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setCameraError("");
                setManualCamera(true);
              }}
              className="h-9 w-full px-3.5 text-xs font-medium"
            >
              <Camera aria-hidden="true" className="size-3.5" />
              {isEn ? "Start Camera" : "Buka Kamera"}
            </Button>
          )}

          <form
            className="flex w-full items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const trimmed = manualCode.trim();
              if (!trimmed) return;
              onCodeDetected(trimmed);
              setManualCode("");
              handleOpenChange(false);
            }}
          >
            <Input
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              placeholder={isEn ? "Scan USB or type SKU..." : "Scan USB atau ketik SKU..."}
              aria-label={isEn ? "Barcode or SKU" : "Kode barcode atau SKU"}
              autoFocus
              className="h-9 min-h-9 max-md:min-h-9 min-w-0 flex-1 py-0 text-xs max-md:text-xs"
            />
            <Button
              type="submit"
              className="inline-flex h-9 shrink-0 items-center justify-center px-3.5 text-xs whitespace-nowrap"
            >
              <Search aria-hidden="true" className="size-3.5" />
              {isEn ? "Select" : "Pilih"}
            </Button>
          </form>
        </div>
      </DialogContent>
    </Dialog>
  );
}
