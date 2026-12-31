# Piko UI/UX 2.0 — Design System

Sumber kebenaran visual Piko. Dibentuk dari pencarian UI UX Pro Max untuk inventory management, dashboard operasional, serta validasi responsif, aksesibilitas, dan stack Next.js; rekomendasi landing page/marketing dari generator tidak dipakai untuk aplikasi internal.

## Arah produk

**Flat Design + Swiss minimalism, dengan monitoring operasional padat.** Identitas hangat dan tegas untuk kerja kafe: permukaan terang seperti kertas, tinta arang, hijau stok, dan amber hanya untuk perhatian. Struktur mengutamakan data dan tindakan, bukan ornamen. Desktop memakai navigasi samping ringkas; ponsel memakai navigasi yang mengutamakan tugas utama per role. Tablet mendukung kerja sentuh.

Hindari susunan kartu metrik yang berulang, konten marketing, KPI buatan, gradasi, blur dekoratif, animasi scroll, dan warna status tanpa label teks.

## Token semantik

| Token | Nilai | Pemakaian |
|---|---|---|
| `canvas` | `#F4F5F1` | Latar aplikasi |
| `surface` | `#FFFFFF` | Form, tabel, lembar kerja |
| `ink` | `#17211D` | Teks utama |
| `muted` | `#536158` | Teks sekunder yang tetap terbaca |
| `primary` | `#263A34` | Navigasi, tombol utama |
| `accent` | `#047857` | Stok sehat, tindakan positif |
| `warning` | `#92400E` | Perlu perhatian; selalu dengan teks |
| `danger` | `#B42318` | Gagal/risiko; selalu dengan teks |
| `info` | `#245B8A` | Informasi netral |
| `border` | `#D6DDD7` | Pemisah seperlunya |
| `focus` | `#1D4ED8` | Fokus keyboard yang jelas |

Teks normal minimum 4,5:1. Teks tombol pada bidang warna memakai pasangan putih/gelap yang sudah diuji; warna tidak menjadi satu-satunya pembeda status. Jangan menaruh nilai token mentah berulang di halaman.

## Tipografi dan angka

- **UI:** Inter, fallback `system-ui, sans-serif`, dengan pemuatan swap dan tanpa menahan render.
- **Data:** angka tabular; kode/ID dapat memakai stack monospace sistem.
- Skala ringkas: 12 (metadata), 14 (label/data rapat), 16 (isi dan input), 20 (subjudul), 28–32 (judul halaman). Di ponsel input minimal 16px.
- Baris teks operasional singkat; label field selalu terlihat, angka memakai format lokal Indonesia tanpa mengubah nilai API.

## Spasi, bentuk, elevasi

Gunakan ritme 4/8px: 4, 8, 12, 16, 24, 32. Radius kontrol 8px, panel 12px. Border tipis untuk mengelompokkan; bayangan hanya pada overlay/drawer. Jangan menambah padding besar pada tabel atau ringkasan yang sering dipakai.

## Pola halaman dan role

- **Stok:** pencarian/filter di atas, tabel desktop yang dapat diurutkan dan daftar ringkas pada ponsel. Kuantitas dan status selalu berdampingan; biaya hanya untuk capability yang memang tersedia.
- **Barista:** urutan kerja cepat untuk menerima, meminta, memakai/waste, opname, dan scan. Kontrol sentuh besar; kuantitas diketik/dikonfirmasi manusia.
- **Purchaser:** antrean permintaan → keputusan per line → susun pesanan → pantau penerimaan. Tidak ada tindakan receiving. Harga ditampilkan hanya sesuai akses yang ada.
- **Management:** kesehatan inventori, kontrol operasional dan laporan dari data aktual. Grafik hanya bila API memberi seri yang bermakna; selalu sediakan nilai/tabel yang terbaca.
- **Form berisiko:** pertahankan validasi dekat field, ringkasan kesalahan, tinjauan payload dan konfirmasi sebelum posting. Jangan mengganti retry/idempotensi dengan state visual baru.

## Shell dan responsif

- Desktop ≥1024px: sidebar ringkas yang bisa diringkas, header kontekstual, konten dengan lebar dan kerapatan sesuai tugas.
- Tablet 768–1023px: navigasi kompak; form/tabel menyusun ulang tanpa menyembunyikan tindakan penting.
- Ponsel <768px: navigasi tugas maksimal lima tujuan utama dan akses ke lainnya, kontrol selebar area kerja saat perlu, tabel menjadi baris/kartu berlabel atau scroll lokal yang disengaja.
- Periksa 320, 375, 390, 768, 1024, 1280, 1440px. Tidak ada overflow halaman yang tidak disengaja; sticky bar menyediakan ruang konten dan safe-area.
- Login dan halaman error berdiri sendiri. Halaman lain berbagi shell tanpa perubahan session/authorization.

## Komponen dan keadaan

Pakai primitive Radix yang sudah ada, Lucide, Tailwind, dan komponen rumah yang masih relevan. Tombol/input/select/search, tabel, status, tab, dialog, drawer, feedback, skeleton, empty/error state, paginasi, kontrol tanggal, dan ringkasan konfirmasi memakai token bersama.

Semua kontrol punya label semantik dan fokus terlihat. Target sentuh minimal 44px untuk tindakan utama. Aksi async menonaktifkan duplikasi dan memberi hasil sukses/gagal yang jelas. Error tetap dekat field. Skeleton mempertahankan ruang konten. Dialog dapat ditutup dengan Escape dan dipakai pada layar pendek.

## Motion dan aksesibilitas

Transisi state 120–180ms pada opacity/transform saja; jangan animasikan layout. Hormati `prefers-reduced-motion`. Tidak ada reveal scroll, autoplay, atau hover-only action. Urutan keyboard mengikuti urutan visual; skip link, heading berurutan, kontras WCAG AA, teks status, dan zoom tetap tersedia.

## Implementasi dan batas

Stack aktual: Next.js App Router, React, TypeScript, Tailwind CSS v4, Radix Dialog, Lucide, Motion. Tidak menambah dependency untuk visualisasi dasar; visualisasi tidak boleh mengarang data. Design system mengatur presentasi saja. Auth, API, RLS, capability, validasi, transaksi, jurnal retry, numeric precision, dan aturan bisnis tetap di lapisan yang sekarang.

