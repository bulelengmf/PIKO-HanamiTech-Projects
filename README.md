# Piko — Purchasing, Inventory & Kitchen Operation

Aplikasi web manajemen inventori F&B mandiri (standalone dari POS) untuk operasional satu outlet kafe secara online-only.

## Ringkasan Stack

- **Framework & UI:** Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4, Radix UI / shadcn primitives
- **Database & Auth:** PostgreSQL / Supabase (`Supabase Auth` + PostgreSQL RPC)
- **Utilitas:** `pg`, JsBarcode, ZXing, Motion, Lucide Icons
- **Pengujian:** Node Test Runner (unit & integration), Playwright (browser)

## Arsitektur Ringkas

- **Modular Monolith + BFF (`/api/v1/*`):** Seluruh mutasi dan pembacaan data melalui API Gateway tunggal di `src/app/api/v1/[...path]/route.ts` dengan sesi cookie `HttpOnly` (`SameSite=Strict`), validasi `Origin`, allowlist payload ketat, dan header `Idempotency-Key` UUID untuk operasi tulis.
- **Keamanan Database (Defense-in-Depth):** Tabel berada di schema `piko_private` dengan RLS aktif (default-deny untuk `anon`/`authenticated`). Seluruh akses aplikasi melewati fungsi RPC `SECURITY DEFINER` dengan validasi aktor dan pembatasan kolom biaya di level server & database.
- **Pemisahan Peran Internal (3 Role):**
  - `management`: Master item/kategori, saldo awal, manajemen akun, persetujuan akhir stock count, koreksi valuasi, dan laporan operasional.
  - `barista`: Pemakaian manual (`NON_SALE_USAGE`, `WASTE`, `SALE_FALLBACK`), pengajuan purchase request, receiving barang (tanpa akses harga/valuasi), dan hitung fisik stock count.
  - `purchaser`: Keputusan line purchase request dan pembuatan purchase order.
- **Ledger & Valuasi:** Pergerakan stok dicatat pada ledger append-only dengan metode perpetual Weighted Average Cost (WAC) dan pemrosesan kuantitas/nominal menggunakan decimal string (tanpa floating point JS).

## Struktur Folder Utama

- `src/` — Kode aplikasi Next.js (App Router, API Gateway, fitur UI per modul, dan helper domain).
- `supabase/migrations/` — File migrasi SQL skema, tabel `piko_private`, RLS, dan fungsi RPC (`0001`–`0033`).
- `scripts/` — Utilitas CLI operasional & verifikasi target Supabase (`cloud.mjs`, `users-create.mjs`, dll.).
- `tests/` — Unit test (`tests/unit/`), integration test (`tests/integration/`), dan browser test Playwright (`tests/browser/`).
- `deploy/vps/` — Contoh konfigurasi deployment VPS (`nginx.conf.example`, `piko.service.example`, `web.env.example`).

## Setup Lokal

1. Instal dependensi:
   ```bash
   npm install
   ```
2. Salin template environment ke `.env.local` dan isi sesuai project Supabase Anda:
   ```bash
   cp .env.example .env.local
   ```
   Variabel utama yang digunakan:
   - `NEXT_PUBLIC_SUPABASE_URL` — URL project Supabase (`https://your-project-ref.supabase.co`)
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` — Publishable key project Supabase
   - `SUPABASE_PROJECT_REF` — ID project ref Supabase (wajib untuk skrip CLI/operasional)
   - `APP_BASE_URL` — Origin lokal aplikasi (mis. `http://localhost:3000`)
   - `PIKO_DEV_ALLOWED_ORIGINS` — Daftar origin HTTP lokal tambahan yang diizinkan saat mode `development` (opsional, dipisahkan koma)
3. Jalankan server pengembangan:
   ```bash
   npm run dev
   ```

## Perintah Verifikasi Aman

```bash
npm run typecheck
npm run lint
npm test
npm run build -- --webpack
```

> **Catatan:** Lihat [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) untuk atribusi lisensi pustaka pihak ketiga.
