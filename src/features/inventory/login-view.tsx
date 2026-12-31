"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowRight, Eye, EyeOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/sonner";

export function LoginView({
  busy,
  onLogin,
}: {
  busy: boolean;
  onLogin: (credentials: { email: string; password: string }) => void;
}) {
  const [showPassword, setShowPassword] = useState(false);
  const refreshNotifiedRef = useRef(false);

  useEffect(() => {
    if (refreshNotifiedRef.current) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("refresh") === "1") {
      refreshNotifiedRef.current = true;
      toast.warning("Sesi Anda telah berakhir. Silakan masuk kembali.");
    }
  }, []);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    onLogin({
      email: String(formData.get("email") ?? ""),
      password: String(formData.get("password") ?? ""),
    });
  }

  return (
    <main
      id="main"
      className="flex min-h-dvh flex-col items-center justify-center bg-canvas px-4 py-6 md:p-10"
    >
      <div className="w-full max-w-sm md:max-w-3xl">
        <Card className="grid overflow-hidden p-0 md:grid-cols-2 animate-piko-fade-in motion-reduce:animate-none">
          <div className="p-5 sm:p-6 md:p-8">
            <div className="mb-5 flex flex-col items-center text-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/branding/piko-mascot.png"
                alt="Maskot Piko"
                width={48}
                height={48}
                className="mb-3 size-12 shrink-0 rounded-xl border border-border bg-white object-contain p-1"
              />
              <span className="text-xl font-bold tracking-tight text-primary">Piko</span>
              <small className="mt-0.5 text-[10px] font-semibold tracking-widest text-muted-foreground">
                INVENTARIS KAFE
              </small>
              <h1 className="sr-only">Masuk ke Piko</h1>
            </div>

            <form
              aria-busy={busy}
              className="grid gap-3.5"
              onSubmit={handleSubmit}
            >
              <label className="grid gap-1.5 text-sm font-semibold text-foreground">
                Email
                <Input
                  type="email"
                  name="email"
                  autoComplete="username"
                  placeholder="nama@kafe.id"
                  required
                  maxLength={254}
                />
              </label>

              <label className="grid gap-1.5 text-sm font-semibold text-foreground">
                Kata sandi
                <Input
                  type={showPassword ? "text" : "password"}
                  name="password"
                  autoComplete="current-password"
                  placeholder="Masukkan kata sandi"
                  required
                  maxLength={512}
                />
              </label>

              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-pressed={showPassword}
                onClick={() => setShowPassword((visible) => !visible)}
                className="justify-start px-1 text-xs font-medium text-muted-foreground"
              >
                {showPassword ? (
                  <EyeOff aria-hidden="true" className="size-4" />
                ) : (
                  <Eye aria-hidden="true" className="size-4" />
                )}
                {showPassword ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
              </Button>

              <Button type="submit" size="lg" disabled={busy} className="w-full">
                {busy ? "Memproses…" : "Masuk"}
                <ArrowRight aria-hidden="true" className="size-4" />
              </Button>
            </form>

            <p className="mt-4 mb-0 text-center text-xs text-muted-foreground">
              Butuh akses? Hubungi Management.
            </p>
          </div>

          <div className="relative hidden bg-muted md:block">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/branding/hanami.jpeg"
              alt="Suasana kafe Piko"
              className="absolute inset-0 h-full w-full object-cover"
            />
            <div
              className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#18201d]/25 via-transparent to-transparent"
              aria-hidden="true"
            />
          </div>
        </Card>
      </div>
    </main>
  );
}
