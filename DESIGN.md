# Piko — Design System InventoryFNB

**Status:** Piko Design System **v0.2**. Poppins, Compact, Modern F&B Operations, primary #245B4B, canvas #F7F5F0, surface #FFFFFF, light mode, desktop-first Management dan mobile-first Barista/Purchaser adalah keputusan visual final pengguna. Dokumen ini acuan UI/UX Slice 1, bukan izin coding atau bukti accessibility sudah lulus. Tanggal: 14 November 2026. Riwayat: v0.1 draft → v0.2 finalisasi keputusan visual dan spesifikasi compact.

## 1. Tujuan dan otoritas

Piko membantu staf satu kafe memahami stok dan melakukan tindakan yang tepat dengan aman. Arah **Modern F&B Operations**: hangat, bersih, ringkas, mudah dibaca saat bekerja. Management memperoleh ruang desktop untuk membandingkan dan mengelola data; Barista/Purchaser memperoleh alur mobile yang cepat dibaca dan mudah disentuh. Semua role tetap dapat memakai semua ukuran layar sesuai haknya.

Urutan keputusan: protected areas [AGENTS](AGENTS.md) → [Decision Register](docs/Decision-Register-InventoryFNB-v1.md) → [PRD](docs/PRD-InventoryFNB-MVP.md) → [Technical Design](docs/TechDesign-InventoryFNB-MVP.md) dan [Kontrak Teknis](docs/Kontrak-Teknis-InventoryFNB-Gate0B.md). DESIGN.md menentukan presentasi visual/interaksi, tidak mengubah role, transaksi, kebijakan biaya, atau scope. Konflik dilaporkan sebelum implementasi.

**Slice 1:** Login → Master Item → Opening Balance → Stock Dashboard. Master mencakup kategori dan barang minimal. Di luar Slice 1: purchasing/receiving, WAC produksi, usage/waste, CSV/BOM, opname, barcode, laporan finansial lengkap, deployment. Fitur tersebut tetap P0 pada slice berikutnya; jangan membuat tombol, grafik, menu dummy atau janji fitur yang belum tersedia.

### Prinsip

- **Angka dahulu, dekorasi secukupnya.** Nama barang, jumlah, unit dan status merupakan hierarki utama.
- **Tindakan memiliki akibat yang terlihat.** Simpan metadata berbeda dari posting saldo awal; konfirmasi menunjukkan item dan qty yang akan diposting.
- **Status ditulis, bukan disembunyikan dalam warna.** Qty nol, belum dibuka, error, loading dan hasil belum diketahui berbeda.
- **Ramah tanpa menjadi aplikasi pemasaran.** Tanpa foto kopi hero, ilustrasi besar, mesh gradient, animasi dekoratif, atau font display tipis.
- **Hak akses membentuk informasi.** Barista/Purchaser tidak menerima data valuasi yang kemudian hanya disembunyikan UI.

### Arah yang dipertimbangkan

| Arah | Pertimbangan | Keputusan |
|---|---|---|
| Monokrom teknis | Ringkas, tetapi terlalu dingin untuk konteks operasional kafe | Ambil kedisiplinan hierarki, bukan identitasnya |
| Editorial penuh warna/fotografi | Ekspresif, tetapi mengurangi ruang data dan perhatian pada transaksi | Tidak dipakai untuk layar aplikasi |
| Permukaan hangat + aksen hijau gelap | Tenang, kontras tinggi, membantu membedakan CTA dan status | Disetujui pengguna pada v0.2, dengan Poppins dan Compact |

## 2. Design tokens

Nama token berikut adalah kontrak desain dalam Markdown, bukan CSS/config executable. Warna light theme saja untuk Slice 1; dark mode membutuhkan evaluasi terpisah.

### Warna dasar dan interaksi

| Token | Nilai | Peran |
|---|---|---|
| `color.canvas` | #F7F5F0 | Latar aplikasi hangat |
| `color.surface` | #FFFFFF | Form, tabel, kartu |
| `color.surface-muted` | #EEEFE9 | Area inset/read-only |
| `color.ink` | #252B27 | Teks utama |
| `color.text-secondary` | #536158 | Deskripsi, helper, label tambahan |
| `color.border-subtle` | #D9DED7 | Pemisah dekoratif; bukan satu-satunya batas kontrol |
| `color.border-control` | #7C887F | Batas input dan kontrol pada surface putih |
| `color.primary` | #245B4B | CTA utama dan tautan |
| `color.primary-hover` | #1B483B | Hover tombol utama |
| `color.primary-pressed` | #14372D | Pressed tombol utama |
| `color.on-primary` | #FFFFFF | Teks tombol utama |
| `color.primary-soft` | #E8F0EB | Navigasi terpilih, dengan teks primary |
| `color.focus` | #355EA8 | Focus ring; bukan status stok |
| `color.accent-copper` | #955637 | Aksen kecil pada identitas teks/pengantar, bukan status transaksi |
| `color.accent-soft` | #F5EAE1 | Latar aksen copper |
| `color.disabled-bg` | #EEEFE9 | Kontrol nonaktif |
| `color.disabled-text` | #536158 | Teks nonaktif, disertai alasan bila perlu |

### Warna semantik

| Makna | Teks/ikon | Latar | Contoh label |
|---|---|---|---|
| Success | #246046 | #EAF3EC | Tersimpan; Stok cukup |
| Warning | #805000 | #FFF2D8 | Menipis; Status belum diketahui |
| Danger | #A52C2C | #FDEDEC | Habis; Input perlu diperbaiki |
| Info | #275A85 | #EDF4FA | Belum dibuka; Informasi |

Warning stok dan hasil jaringan boleh memakai keluarga warna sama, tetapi label/ikon/konteks wajib membedakannya. Hijau CTA tidak berarti transaksi sukses. Inactive adalah status master terpisah dari status persediaan; gunakan badge netral **Nonaktif**.

Pasangan warna dihitung dengan luminansi relatif: ink/putih 14,45:1; secondary/canvas 5,99:1; putih/primary 7,86:1; focus/canvas 5,81:1; border-control/putih 3,69:1; success 6,53:1; warning 6,18:1; danger 6,17:1; info 6,55:1; copper/accent-soft 4,84:1. Angka ini pemeriksaan warna statis, bukan sertifikasi accessibility UI. Jangan menurunkan opacity teks atau menukar pasangan token tanpa pemeriksaan ulang.

### Typography

Font utama final **Poppins**. Fallback: **Poppins, system-ui, -apple-system, BlinkMacSystemFont, sans-serif**. Gunakan weight 400/500/600; font gagal dimuat langsung memakai fallback tanpa menyembunyikan teks atau memblok transaksi. Jangan membuka kembali pilihan font sebagai keputusan TBD.

| Token | Desktop size/line-height | Mobile size/line-height | Weight | Penggunaan |
|---|---|---|---|---|
| `type.page-title` | 24/32px | 22/30px | 600 | Judul halaman |
| `type.section-title` | 18/26px | 18/26px | 600 | Bagian/form |
| `type.body` | 14/22px | 14/22px | 400 | Isi ringkas |
| `type.label` | 13/20px | 13/20px | 500 | Label field/kolom |
| `type.helper` | 12/18px | 12/18px | 400 | Catatan opsional; bukan error/status kritis |
| `type.stock-value` | 26/34px | 24/32px | 600 | Qty utama |
| `type.table` | 14/22px | 14/22px | 400 | Isi tabel/list |
| `type.action` | 14/20px | 14/20px | 600 | Tombol |
| `type.input` | 14/22px | **16/24px** | 400 | Text/password/decimal/select |
| `type.critical` | **14/22px** | **16/24px** | 400/500 | Error, unknown/recovery, instruksi konfirmasi penting |

Pengecualian dari skala compact: input mobile 16px membantu keterbacaan angka dan mengurangi risiko auto-zoom browser; error/status penting tidak menggunakan helper 12px. Jika staf kesulitan membaca, naikkan ukuran peran penting dan biarkan komponen bertambah tinggi, bukan memotong informasi. Ukuran font saja tidak membuktikan AA.

Tabular numeric figures (`tnum`) dipakai untuk qty/minimum; lining figures bila tersedia. Dukungan harus diperiksa pada file Poppins aktual; jika digit tidak tabular, gunakan fallback numeric system-ui dengan digit tabular pada sel angka saja. Jangan merapikan angka dengan spasi manual atau rounding. Unit minimum body 14px dan tetap berdekatan dengan qty.

#### Strategi pemuatan Poppins — Next.js, belum dieksekusi

Rekomendasi utama `next/font/google` untuk Poppins weight 400/500/600, font-display swap, disajikan dari origin aplikasi. Font diambil saat build, bukan request Google Fonts dari browser pengguna; build tetap memerlukan jaringan. Bila fetch build tidak diizinkan, siapkan file Poppins berlisensi melalui proses yang diotorisasi dan gunakan `next/font/local`. Ini alternatif delivery untuk Poppins, bukan izin mengganti font final.

Periksa lisensi/sumber, subset huruf Indonesia/angka/tanda baca, glyph/tabular figures, fallback dan layout shift. Jangan preload weight/subset yang tidak dipakai atau membuat teks invisible selama load. **Tidak ada font/asset yang diunduh pada tugas dokumentasi ini.**

Rujukan delivery: [dokumentasi font Next.js](https://nextjs.org/docs/app/getting-started/fonts). Referensi ini menjelaskan self-hosting melalui next/font; bukan izin menjalankan build/fetch font pada tahap dokumentasi.

Huruf sentence case berbahasa Indonesia. Tidak ada uppercase paragraf atau tracking negatif agresif. Gunakan tabular figures untuk kolom qty/angka; unit memakai ukuran yang tetap terbaca, bukan superscript kecil. SKU dapat memakai monospace platform tanpa menjadikan seluruh UI seperti terminal. Jangan mengecilkan font agar tabel muat.

### Spacing, bentuk, elevasi dan motion

| Kelompok | Token/nilai | Aturan |
|---|---|---|
| Spacing | `space.1` 4; `.2` 8; `.3` 12; `.4` 16; `.6` 24; `.8` 32; `.12` 48px | Grid dasar 4px; label→input 8; antarfield 16; antarseksi 24–32 |
| Radius | `radius.control` 8; `.panel` 12; `.badge` 999px | Tombol rounded rectangle; badge boleh pill |
| Border | 1px | Kontrol memakai border-control; divider memakai border-subtle |
| Elevasi | Flat; floating 0/8/24px, opacity hitam 12% | Mayoritas panel flat; shadow untuk dialog/menu saja |
| Motion | 120–180ms untuk feedback | Tidak menunda posting/focus; reduced-motion menghilangkan transisi nonesensial |
| Target | Hit area minimum 44×44px, input mobile 48px | Visual tombol desktop 40px boleh berada di dalam target 44px; target tidak overlap |

## 3. Layout, navigasi dan responsive behavior

| Lebar | Shell dan susunan |
|---|---|
| 320–767px | Satu kolom; gutter 16px; header 56px; form full width; panel padding 16px |
| 768–1023px | Gutter 24px; menu drawer; grid dua kolom hanya bila isi tetap terbaca; form transaksi tetap satu alur vertikal |
| ≥1024px | Management sidebar 224px (240px bila label membutuhkan), header minimum 56px, gutter 24–32px, area isi maksimal 1440px; form maksimal 720px |
| ≥1440px | Tambahan ruang menjadi margin/kolom data; ukuran kontrol dan teks tetap |

Breakpoints adalah spesifikasi layout v0.2, bukan pengenal role/device. Reflow harus tetap berfungsi pada zoom dan ukuran teks besar. Header sticky tidak boleh menutup fokus; bar aksi sticky hanya bila tidak menutupi input/error/keyboard layar. Jika tidak aman, letakkan aksi dalam alur halaman.

**Management desktop:** sidebar teks Piko, Stok, Barang, Kategori; akun/role dan Keluar di header/menu akun. Saldo awal dibuka dari konteks item yang belum dibuka, bukan tombol mutasi saldo umum. Penanda halaman terpilih berupa teks tebal, latar primary-soft dan indikator posisi; bukan warna saja.

**Barista/Purchaser:** landing pada Stok. Header ringkas berisi Piko, judul dan menu akun/role/Keluar. Tidak perlu bottom navigation untuk satu tujuan. Menu master dan opening tidak ditampilkan maupun dapat diakses tanpa izin; penolakan akses langsung tetap wajib di server/DB. Pada slice berikutnya, navigasi diperluas berdasarkan fitur yang benar-benar tersedia.

Drawer memakai nama aksesibel **Buka navigasi**, focus trap, Escape/tombol tutup, dan focus kembali ke pemicu. Gunakan tautan navigasi dan tombol aksi sesuai fungsinya. Nama role selalu teks, tidak diasumsikan dari warna avatar.

## 4. Komponen dan state

### Tombol, tautan dan ikon

- Satu CTA filled utama per area tugas: **Masuk**, **Simpan barang**, atau **Konfirmasi saldo awal**. Secondary: surface putih, teks ink, border-control. Tertiary: tautan primary bergaris bawah untuk link isi teks.
- Hover mengubah fill; pressed memakai primary-pressed; keyboard focus ring 2px focus dengan gap putih 2px. Focus tidak diganti hanya oleh hover.
- Tombol pending memiliki label **Menyimpan…** atau **Memproses…**, indikator loading dan perlindungan submit ganda. Lebar stabil agar isi tidak meloncat. Jangan mengubah pending menjadi sukses dengan timer.
- Disabled memakai warna netral, status programatik dan alasan yang dapat dibaca. Jangan menyampaikan alasan hanya lewat tooltip yang tidak bisa disentuh.
- Ikon outline sederhana 20/24px, stroke konsisten; label teks untuk aksi penting. Ikon dekoratif tidak dibaca screen reader; ikon-only wajib nama aksesibel. Tidak menetapkan dependency ikon pada fase dokumentasi.

### Form

Label selalu terlihat di atas input. Placeholder hanya contoh, bukan pengganti label. Input text/decimal/password tinggi visual 42px desktop dalam area interaktif minimum 44px, dan 48px mobile; font input 14px desktop dan 16px mobile. Field wajib ditandai teks **Wajib** dan semantik programatik. Error menjelaskan tindakan: **Gunakan bilangan bulat untuk pcs**, bukan hanya **Invalid**.

Error inline terhubung ke field; setelah submit gagal, fokus ke ringkasan error dengan tautan ke field. Validasi tidak menghapus nilai. Unit dibaca sebagai teks tetap di dekat input qty, bukan dropdown kemasan. Jangan memakai stepper ±1 untuk g/ml atau mengubah angka dengan scroll tanpa sengaja.

Input desimal mobile menggunakan keyboard decimal tetapi tetap memiliki validasi penuh. Aturan v0.2: satu koma ATAU satu titik sebagai pemisah desimal, tanpa pemisah ribuan pada input; tampilkan contoh **1,250000 g**. Normalisasi menjadi decimal string bertitik sebelum API, tanpa JS floating point. Tolak format campuran/ambigu dan >6 desimal tanpa pembulatan diam-diam. Kontrak contoh dan normalisasi ada di §6; implementasinya harus diuji.

### Tabel dan kartu stok

Desktop: header jelas, nama/SKU rata kiri, qty/minimum rata kanan, unit berdekatan; tinggi baris default 48px, minimum 44px hanya bila seluruh isi dan target muat tanpa overlap. Baris bertambah tinggi saat teks membungkus. Fokus/hover baris tidak menjadi satu-satunya cara menemukan aksi. Tidak ada checkbox massal bila aksi massal belum tersedia.

Mobile: stok menjadi kartu/list dengan nama, SKU, **qty + unit**, minimum, status dan aksi yang diizinkan. Tidak membuang informasi penting saat berpindah dari tabel. Master dapat memakai kartu dengan tombol **Detail/Ubah**; dialog form panjang menjadi halaman penuh. Bila tabel benar-benar perlu scroll horizontal, beri label region dan petunjuk, tanpa membuat seluruh halaman ikut overflow.

Nama barang panjang boleh membungkus dua baris atau lebih; teks penuh tersedia tanpa hover. Qty, unit dan error penting tidak dipotong ellipsis. Contoh data dalam dokumen ini sintetis dan tidak otomatis ditanam sebagai data operasional.

### Badge, alert, dialog dan notifikasi

Badge status stok: **Stok cukup**, **Menipis**, **Habis**, **Belum dibuka**. Ikon/teks membuat makna tetap terbaca tanpa warna. Incomplete cost untuk Management adalah info **Biaya belum tersedia**, bukan error stok dan bukan **Rp0**.

Alert inline dipakai untuk error halaman, koneksi, hasil posting belum diketahui, dan informasi biaya. Toast hanya pelengkap setelah hasil terkonfirmasi; tidak menjadi satu-satunya bukti transaksi. Pesan transaksi penting menetap hingga ditangani, tidak auto-dismiss.

Dialog konfirmasi posting: judul, item, qty/unit, konsekuensi sekali/item, pembatalan dan CTA eksplisit. Fokus awal pada heading atau aksi aman, bukan tombol posting otomatis. Focus trap dan return focus wajib. Data panjang/review mobile boleh memakai halaman review, dengan informasi/konfirmasi setara. Tidak membuat nested modal.

### State data dan koneksi

| State | Presentasi dan perilaku |
|---|---|
| Loading pertama | Skeleton struktur + teks Memuat stok; area data ditandai busy, tidak menampilkan qty nol sementara |
| Empty master | Belum ada barang; Management mendapat Tambah barang, role lain penjelasan hubungi Management |
| Filter kosong | Tidak ada hasil; tampilkan filter aktif dan Hapus filter |
| Error mengambil data | Pesan inline dan Coba lagi; jangan menampilkan data kosong seolah sukses |
| Data lama setelah refetch gagal | Pertahankan data dengan Waktu pembaruan terakhir dan Gagal memperbarui; tidak mengklaim realtime |
| Belum terkirim | Diketahui belum dikirim; pertahankan input, aksi kirim kembali setelah online |
| Sedang diproses | Cegah duplikasi submit; belum menampilkan sukses/qty optimistis |
| Status belum diketahui | Timeout mungkin commit; Periksa status, lalu retry operasi dengan key/payload sama; tidak membuat operasi baru |
| Tersimpan | Hasil commit terkonfirmasi; tampilkan qty/waktu/referensi sesuai izin dan refetch data |
| Sesi berakhir/nonaktif | Jelaskan akses perlu login/pemulihan; jangan bocorkan detail profil/biaya atau menyimpan secret dalam draft |

Online-only: tampilkan banner koneksi ketika relevan; tidak membuat antrean posting offline. Periksa status adalah aksi read; label retry menjelaskan pemulihan operasi yang sama. Jika payload hendak diubah saat hasil belum diketahui, selesaikan pemeriksaan operasi lama dahulu. Jangan memberi tombol **Posting lagi dengan key baru**.

### Spesifikasi komponen Compact v0.2

Aturan bersama untuk **setiap** komponen: tampilkan default/hover/focus/pressed bila interaktif; focus ring 2px dengan gap 2px, target minimum 44×44px, tidak bergantung hover atau warna. Tombol memakai Enter/Space, tautan Enter; kontrol native mempertahankan perilaku keyboard. Disabled adalah state programatik dengan alasan, tidak menyerupai pending; error persisten memakai type.critical, bukan helper kecil. Komponen noninteraktif tidak diberi tab stop/disabled palsu. Konten wrap; tinggi adalah minimum, bukan fixed height yang memotong teks saat zoom. Tidak ada overlay hit area yang menimpa target tetangga.

| Komponen | Dimensi/spacing dan typography | States, keyboard, error/disabled | Responsive |
|---|---|---|---|
| App header | Minimum 56px; padding horizontal 16px mobile, 24px desktop; body/action | Akun/navigation button mengikuti aturan bersama; timestamp/error terpisah, tidak disembunyikan dalam ikon | Judul/akun wrap atau menu; tidak menutupi focus |
| Sidebar desktop | 224–240px; padding 12px; nav visual 40px dalam hit area 44px; label/body | Active: current page + teks/indikator; tautan keyboard; menu terlarang tidak dirender, bukan disabled | Pada <1024px menjadi drawer, tidak menduplikasi tab stops |
| Mobile navigation | Header 56px, drawer maksimal min(320px, lebar viewport dikurangi 32px); padding 16px; body | Pemicu hit 44px, Escape/tutup, focus trap/return; error akun tetap berupa teks | Satu tujuan Stok tidak memerlukan bottom bar; drawer hanya jika navigasi diperlukan |
| Page header | Title + deskripsi; gap 8px, aksi gap 8px; margin bawah 16–24px; page-title/body | Heading semantik, tidak interaktif; CTA mengikuti tombol; error halaman di bawah header | Aksi turun ke baris sendiri, mobile boleh full width |
| Button/icon button | Desktop visual 40px, outer target 44px; mobile visual 44px default, 48px untuk CTA utama; padding x16px; action 14/20; ikon 20px | Pending berlabel, anti double-submit, focus tetap terbaca; disabled menjelaskan sebab; ikon-only accessible name | Label panjang wrap/min-height bertambah; hit area tidak dikurangi |
| Text/decimal input | Desktop visual 42px, hit 44px; mobile 48px; padding x12px; label gap 8px; input 14/16px | Label/required/error terhubung; read-only berbeda dari disabled; tidak menghapus nilai saat error; decimal mengikuti §6 | Satu kolom, unit selalu terlihat; keyboard tidak menutup CTA |
| Select/filter/search | Tinggi mengikuti input; gap toolbar 8px; search minimum ruang teks 160px desktop; input token | Native select default; label jelas, hapus pencarian hit 44px; perubahan filter tidak memindahkan focus; error query tampil inline | Search full width; filter wrap atau disclosure, dengan jumlah filter aktif dan Hapus filter |
| Data table | Header/baris default 48px; cell x12px y8px; table 14/22; label 13/20 | Header/sort semantik, aksi target 44px; pending row tertulis; error inline tanpa mengosongkan hasil lama; data read-only bukan disabled | Di mobile pakai list/kartu ekuivalen; scroll tabel hanya bila perlu, tanpa page overflow |
| Mobile stock list/card | Padding 12px, 16px untuk konten panjang; gap 8px; antarcard 8px; nama/body 14/22, qty stock-value 24/32 | Bukan seluruh kartu menjadi tombol tersembunyi; aksi eksplisit hit 44px; stale/error diberi teks, tidak grey-out seluruh data | Nama/qty/unit/status/minimum tetap ada; tidak menghapus informasi demi ringkas |
| Status badge | Noninteraktif, min-height 24px, padding x8 y2px; label 13/20, ikon 16px | Tidak focusable; teks+ikon+warna, tanpa state hover palsu; badge yang menjadi filter memakai komponen filter hit 44px | Wrap, tidak truncate status penting |
| Alert | Padding 12px, gap 8px; critical 14px desktop/16px mobile; ikon 20px | Live region sesuai urgensi; action/close hit 44px; error/unknown menetap; jangan auto-dismiss atau menonaktifkan seluruh alert | Aksi turun ke baris sendiri; tidak mengecilkan pesan |
| Empty/error/loading | Panel padding 16px; section-title/body; error critical; skeleton mengikuti baris 48px | Busy dan pesan terbaca; retry tombol normal; empty tidak berarti error; skeleton tidak focusable atau menampilkan qty 0 | Full width, teks wrap, tanpa ilustrasi besar wajib |
| Confirmation dialog | Desktop max-width 560px, margin viewport 16px, padding 16px, gap 16px; heading 18/26; critical untuk ringkasan penting | Dialog berlabel; trap/return focus, Escape sebelum submit; pending/unknown tidak menghapus identitas operasi; error tidak auto-close | Mobile review halaman penuh; konten scroll, tombol tidak menutup data/keyboard |
| Transaction recovery | Alert+ringkasan item/qty/status dengan padding 16px; critical; aksi gap 8px | Periksa status read-only; retry key sama; pending/unknown/success/failure berbeda. Mengubah payload ditahan sampai operasi lama terurai | Full width, aksi stack; info penting tidak hanya toast |
| Pagination bila diperlukan | Default page size 25 item; footer gap 8px/padding y12px, body; Prev/Next target 44px | Navigation berlabel, Prev/Next disabled sesuai batas; loading/error mempertahankan halaman dan filter; umumkan hasil selesai, bukan setiap skeleton | Tombol Sebelumnya/Berikutnya wrap; tanpa deretan nomor panjang atau infinite scroll |

Pagination mengikuti kontrak pagination API yang tersedia, tidak mengubah endpoint/schema. Pilihan UI: 25 item per halaman, Prev/Next berbasis cursor/page yang didukung; tampilkan rentang dan total hanya bila server benar-benar menyediakannya. Filter/search mengulang dari halaman awal, sort stabil dari server, dan hasil mutasi memuat ulang halaman yang relevan. Jika data muat satu halaman, footer dapat dihilangkan. Jumlah stok ringkasan tidak dihitung dari halaman yang sedang terlihat saja. Angka total yang belum diketahui tidak ditebak.

**Density contract:** grid 4px; panel/card padding 16px; stock card mobile 12–16px; mobile gutter 16px; desktop gutter 24–32px. Jarak antar hit area minimum 8px bila berdampingan. Tombol visual 40px/input 42px desktop tetap punya ruang layout/target minimum 44px; outer target adalah bagian kontrol yang benar-benar mengaktifkan aksi/focus, bukan sekadar margin kosong. Tidak mengecilkan teks/hit area untuk memuat kolom tambahan.

## 5. Layar Slice 1

### 5.1 Login

Form compact satu kolom maksimal 400px, panel padding 16px dan antarfield 16px, berada pada canvas hangat; judul **Masuk ke Piko**, keterangan **Gunakan akun yang disediakan Management**. Identitas teks Piko saja; tidak membuat logo baru. Desktop form terpusat secara nyaman; mobile mengikuti alur vertikal dengan jarak atas cukup dan tetap dapat discroll saat keyboard terbuka. Judul mengikuti page-title, input 14px desktop/16px mobile, error critical; tombol Masuk 40px visual desktop/hit 44px dan 48px mobile.

Urutan: email → kata sandi → toggle tampilkan/sembunyikan → tombol **Masuk**. Dukung password manager, paste, autocomplete email/current-password. Tidak ada pilih role, signup publik, login sosial, atau link reset palsu. Jika reset belum tersedia, teks bantuan mengarahkan ke Management.

Error credential generik **Email atau kata sandi tidak sesuai**. Gangguan koneksi dibedakan dari credential; password tidak dimasukkan ke log/draft. Setelah sukses profil aktif/ready dan role diverifikasi sebelum diarahkan ke Stok; login Auth saja bukan bukti akun siap digunakan.

### 5.2 Master Item — Management

Desktop judul **Barang** dengan deskripsi pendek dan CTA **Tambah barang**; toolbar pencarian nama/SKU, filter kategori/status. Tabel: Barang/SKU, Kategori, Unit dasar, Minimum, Status master, Status saldo awal, Aksi. Kategori memiliki halaman/form sederhana di shell yang sama; tidak menambah supplier/resep pada Slice 1.

Form item: nama, SKU, kategori aktif, unit dasar pilihan tetap pcs/g/ml, minimum, status aktif. Tidak ada konversi kemasan, edit saldo, harga/WAC, atau upload gambar wajib. Setelah item bertransaksi, unit read-only dengan penjelasan **Satuan dasar tidak dapat diubah setelah transaksi**. Status historis dinonaktifkan, bukan dihapus.

Saat membuat kategori dibutuhkan, gunakan navigasi Kategori lalu kembali ke form yang aman; tidak membuat modal bertingkat atau kehilangan input tanpa peringatan. **Simpan barang** hanya menyimpan metadata, tidak membuka saldo. Item berhasil dibuat mengarah ke detail/daftar dengan status **Belum dibuka** dan aksi **Isi saldo awal** khusus Management.

Mobile Management tetap dapat mengelola: form satu kolom, daftar kartu padding 12–16px, filter dalam disclosure berlabel. Desktop memakai tabel compact default row 48px/cell x12 y8px; nama/SKU membungkus tanpa memotong angka. Pagination muncul bila data melebihi page size. Jangan memaksa pengguna zoom tabel desktop.

### 5.3 Opening Balance — Management

Halaman **Saldo awal: [nama barang]** dengan SKU, kategori, base unit read-only dan catatan **Masukkan hasil hitung fisik. Saldo awal hanya dapat diposting sekali per barang.** Qty wajib diisi secara eksplisit, tidak diisi nol otomatis. Nol sah tetapi membutuhkan konfirmasi manusia sama seperti nilai positif.

Slice 1 tidak menawarkan input harga. Tampilkan info Management **Biaya belum tersedia; valuasi belum lengkap**. CTA awal **Tinjau saldo awal** membuka review yang mencantumkan qty/unit persis, nama/SKU, dan penjelasan bahwa koreksi tidak melalui edit langsung. CTA final **Konfirmasi saldo awal**; secondary **Kembali mengubah**. Tidak membutuhkan checkbox tambahan atau ketik ulang nama barang sebagai ritual konfirmasi.

Posting sukses menampilkan **Saldo awal tersimpan**, qty/unit, waktu WITA, referensi transaksi yang diizinkan, dan **Lihat stok**. Jika server menyatakan sudah dibuka, tampilkan **Saldo awal barang ini sudah tercatat** dan jalur baca; tidak menawarkan reset/edit/hapus atau reversal pada Slice 1.

Timeout mempertahankan halaman review dan snapshot payload, menampilkan **Status penyimpanan belum diketahui. Periksa status sebelum mencoba kembali.** Gunakan operation identity yang sama di seluruh pemulihan, tanpa memaparkan hash/internal key di UI biasa. Technical detail hanya pada pesan bantuan diagnostik yang diperlukan.

### 5.4 Stock Dashboard — semua role sesuai izin

Judul **Stok**, timestamp **Diperbarui [waktu] WITA**, tombol **Perbarui**, pencarian nama/SKU, filter kategori dan status stok. Untuk Slice 1 ini dashboard kuantitas, bukan dashboard finansial lengkap.

Ringkasan berupa jumlah **jenis barang**, bukan total pcs+g+ml. Prioritas daftar: Habis → Menipis → Stok cukup; Belum dibuka memiliki filter/status tersendiri. Filter awal mencakup semua barang aktif yang dapat dilihat; pencarian/filter tidak mengubah data sumber. Pengurutan yang dipilih ditunjukkan secara aksesibel.

| Kondisi | Label | Tampilan |
|---|---|---|
| Belum ada opening | Belum dibuka | Qty belum tersedia, bukan angka 0; tidak dihitung Habis/Menipis |
| Sudah dibuka, qty = 0 | Habis | 0 + unit; prioritas di atas Menipis meski minimum 0 |
| Sudah dibuka, 0 < qty <= minimum | Menipis | Qty/unit dan minimum jelas |
| Sudah dibuka, qty > minimum | Stok cukup | Qty/unit dengan badge tenang |

Management melihat aksi **Tambah barang**, **Ubah barang**, **Isi saldo awal** hanya bila sah, serta metadata incomplete yang diizinkan. Barista/Purchaser melihat kuantitas dan status tanpa kolom biaya, placeholder harga, atau tooltip valuasi. Purchaser belum memperoleh layar harga pembelian karena purchasing di luar Slice 1.

Contoh sintetis: **Susu UHT · UHT-001 · 1 pcs · Minimum 2 pcs · Menipis**. Management melihat **Biaya belum tersedia**; role operasional tidak. Opening nol menjadi **0 pcs · Habis**, bukan **Belum dibuka**. Tidak ada grafik WAC, laba-rugi, tombol beli/usage/opname/scan atau laporan dummy.

### Blueprint informasi v0.2 — belum berupa UI terimplementasi

Desktop Management: sidebar | judul + Tambah barang | pencarian/filter | ringkasan jumlah jenis barang | tabel stok dengan aksi kontekstual. Mobile operasional: header Piko + akun | judul Stok + Perbarui | pencarian/filter | list nama/qty/unit/status. Review opening: identitas barang → qty/unit → konsekuensi sekali/item → Kembali mengubah / Konfirmasi saldo awal.

## 6. Bahasa, angka dan waktu

- Bahasa UI Indonesia; gunakan **Barang**, **Satuan dasar**, **Minimum stok**, **Saldo awal**, **Menipis** secara konsisten. Istilah database Inggris tidak masuk label pengguna.
- Qty disajikan berdasarkan base unit dan presisi bermakna, maksimal enam desimal; jangan membulatkan untuk membuat baris rapi. Desktop numeric column rata kanan; mobile qty dan unit satu kelompok.
- Format display Indonesia dengan decimal comma dan pemisah ribuan; input tidak memakai grouping untuk menghindari ambiguitas. Data API tetap decimal string bertitik.
- Biaya NULL tidak menjadi Rp0. Slice 1 tidak menentukan aturan rounding biaya atau mengimplementasikan WAC.
- Waktu server disimpan UTC; tampilkan tanggal/jam Asia/Makassar dengan label WITA, misalnya **14 Nov 2026, 09.30 WITA**. Contoh waktu ini bukan jadwal pilot.

### Kontrak input numerik v0.2

Qty selalu string; tanpa JavaScript floating-point untuk stok/valuasi. Trim whitespace di ujung; bentuk angka memakai digit ASCII, maksimal satu separator koma ATAU titik dan digit di kedua sisinya. Tidak ada grouping, separator campuran/berulang, spasi internal, unit/currency, notasi ilmiah atau tanda plus/minus. Kosong bukan nol. Batas nilai/range API/DB tetap berlaku, tidak diubah desain.

Separator tunggal **selalu desimal**, bukan ribuan: `1.234` pada g/ml berarti 1,234 satuan, tidak pernah 1234. Helper: **Tanpa pemisah ribuan. Untuk seribu, ketik 1000.** Nilai ditampilkan ulang bersama unit dalam review; jangan menebak maksud grouping dari pola digit.

Normalisasi string: trim → validasi bentuk/scale mentah → ubah koma ke titik → buang leading zero berlebih dan trailing zero pecahan. `0001,250000` menjadi `1.25`, `0,000000` menjadi `0`. pcs divalidasi sebagai nilai integer: `2,000` menjadi `2`, tetapi `2,001` ditolak. g/ml maksimal enam digit pecahan input mentah termasuk nol tambahan; jangan menerima tujuh digit lalu memotongnya. UI/API/SQL menggunakan exact string/decimal, bukan float; API tetap decimal string bertitik.

| Input | Unit/konteks | Hasil |
|---|---|---|
| `12` | pcs | Valid → `12` |
| `2,000` atau `2.0` | pcs | Valid integer → `2`; bukan dua ribu |
| `1,5` | pcs | Tolak: Gunakan bilangan bulat untuk pcs |
| `1,250000` atau `1.25` | g/ml | Valid → `1.25` |
| `0,000001` | g/ml | Valid → `0.000001` |
| `1.234` | g/ml | Valid desimal → `1.234`; bukan 1234 |
| `1000` | semua base unit | Valid seribu, tunduk batas API/DB |
| `0` | opening/minimum | Valid; opening tetap perlu konfirmasi eksplisit |
| kosong | opening wajib | Tolak: Masukkan hasil hitung fisik; tidak default 0 |
| `1.234,56`, `1,234.56`, `1 000`, `1,000,000` | semua | Tolak: Gunakan satu koma atau titik untuk desimal, tanpa pemisah ribuan |
| `1,0000000` | g/ml | Tolak: Maksimal enam angka desimal; jangan round |
| `.5`, `1,`, `1..2` | semua | Tolak: Tulis angka lengkap, misalnya 0,5 |
| `-1`, `+1`, `1e3`, `NaN`, `Infinity`, `12 pcs` | semua | Tolak: Masukkan angka tanpa tanda/notasi/unit |

Uji wajib nanti: paste koma/titik, format campuran, spasi tepi vs internal, zero/empty, leading/trailing zeros, pcs integer vs pecahan, scale 6 vs 7, overflow, dan fingerprint sama untuk nilai kanonik ekuivalen. Unit terpisah; input invalid tidak dinormalisasi menjadi nilai lain yang terlihat sah. Validasi domain tetap server/database walaupun UI dilewati.

## 7. Accessibility dan kriteria review

Target produk WCAG 2.2 AA tetap berlaku; bukan klaim kepatuhan yang sudah dibuktikan. Jangan menyalin klaim kontras/touch-target dari referensi tanpa pengujian Piko sendiri. Skala compact tetap teks kecil untuk batas 4,5:1; weight 600 tidak otomatis menjadi large text. Warna tetap dari v0.1 sehingga rasio statis tidak berubah oleh font/density; keterbacaan glyph, spacing, font load dan state aktual masih perlu diuji.

- Teks biasa minimal 4,5:1, elemen nonteks/batas kontrol yang diperlukan minimal 3:1 terhadap latar terkait. Border-subtle hanya dekoratif. Periksa focus ring pada semua permukaan aktual.
- Semua alur dapat diselesaikan keyboard; skip link, landmark, satu heading utama, heading berurutan dan urutan tab logis. Focus tidak tertutup header, drawer, keyboard atau sticky action.
- Target sentuh minimal 44px sebagai standar Piko; ukuran visual ikon bukan ukuran hit area. Jangan mengandalkan hover, drag, tooltip atau warna saja.
- Input berlabel, error/required terasosiasi; tabel memakai header dan nama/sort yang aksesibel. Login boleh password manager/paste; tidak menuntut tes kognitif tambahan.
- Pengumuman status menggunakan live region secukupnya: sukses/status biasa polite, kegagalan penting sesuai urgensi; jangan membacakan seluruh tabel saat refetch. Focus tidak dicuri oleh refresh latar.
- Reflow pada lebar 320 CSS px, text resize 200%, dan zoom 400% pada desktop; tidak kehilangan informasi/aksi. Scrolling dua dimensi hanya untuk data yang benar-benar memerlukannya.
- Reduced-motion dihormati; skeleton tidak berkedip. Pesan transaksi kritis tidak menghilang karena timer. Tidak ada toast sebagai satu-satunya output.

Checklist saat implementasi diizinkan:

- [ ] Login, master, opening dan dashboard diuji desktop/HP, keyboard dan screen reader.
- [ ] Nama panjang, SKU panjang, error berlapis, nol, pecahan enam desimal dan hasil filter kosong tetap terbaca.
- [ ] Kontras actual termasuk hover/focus/disabled dan semua badge diperiksa.
- [ ] Role operasional tidak menerima biaya pada respons maupun tampilan; Management mendapat info incomplete.
- [ ] Timeout setelah commit, reload pemulihan, double-submit, stale data dan session expiry tidak menghasilkan sukses palsu atau posting ulang.
- [ ] Safe-area/keyboard mobile tidak menutupi field atau CTA; zoom dan reduced-motion tidak merusak alur.
- [ ] Poppins 400/500/600, fallback/font gagal, tabular figures dan layout shift diperiksa; tidak ada teks invisible.
- [ ] Visual 40/42px desktop tetap hit area 44px; resize 200%/zoom 400% tidak memotong label/error/CTA.
- [ ] Parser string dibuktikan dengan contoh §6; qty review sama secara nilai dengan payload kanonik tanpa float/rounding diam-diam.

## 8. Referensi dan orisinalitas

Dibaca dari checkout lokal referensi `awesome-design-md`:

| Sumber | Pelajaran struktur yang dipakai | Identitas yang tidak diadopsi |
|---|---|---|
| README.md | DESIGN.md sebagai kontrak visual Markdown yang melengkapi AGENTS | Instruksi copy-paste desain situs ke produk |
| design-md/vercel/DESIGN.md | Penamaan token, hierarki surface, state kontrol dan aturan do/don't | Logo, Geist sebagai identitas, dominasi CTA hitam dan mesh gradient |
| design-md/shopify/DESIGN.md | Pembedaan konteks transaksional, vocabulary komponen, responsive rules | Fotografi sinematik, font proprietary, warna aloe/pistachio dan tombol pill khas |
| design-md/stripe/DESIGN.md | Ketelitian angka tabular, pemisahan peran warna, spesifikasi komponen | Indigo/mesh khas, Sohne, tipografi tipis dan komposisi marketing |

Ketiganya adalah analisis situs dalam koleksi Awesome DESIGN.md, bukan spesifikasi resmi produk Piko atau standar accessibility. Tidak menyalin frontmatter, token merek, logo, asset, maupun komposisi halaman. Nilai dan aturan Piko di sini dipilih untuk kebutuhan inventory; tidak memerlukan akses internet, unduhan aset, atau menjalankan linter referensi pada fase ini.

## 9. Keputusan terbuka dan batas handoff

Poppins, Compact, Modern F&B Operations, primary #245B4B, canvas #F7F5F0, surface #FFFFFF, light mode dan responsive priority per role **final sesuai keputusan pengguna**. Spesifikasi komponen/layar v0.2 menjadi acuan implementasi; jangan membuka kembali font/palet/density sebagai TBD. Keputusan bisnis D01–D35 tetap berlaku. Perubahan keputusan visual final memerlukan persetujuan baru.

| Masih memerlukan data/bukti | Default / gate |
|---|---|
| Identitas/logo final Piko | Teks Piko saja; jangan membuat logo atau asset tanpa arahan |
| File font aktual/delivery build | Rekomendasi next/font; periksa lisensi/subset, tabular figures/fallback dan jaringan build; tidak mengunduh pada tugas ini |
| Usability compact pada staf nyata | Uji qty/pesan/target pada cahaya dan skala OS nyata; naikkan ukuran peran penting bila perlu |
| Pembuktian locale input | Aturan koma/titik ditetapkan §6; contoh wajib diuji, bukan pilihan format terbuka |
| Device/browser staf dan kenyamanan sentuh | Model nyata DATA MENUNGGU; target sementara 320/390/768/1024/1440 CSS px |
| Detail aksesibilitas dan usability nyata | Uji implementasi dengan pengguna/screen reader sebelum klaim AA |
| Jumlah item pilot | DATA MENUNGGU; pagination §4, total tidak ditebak dan tanpa infinite scroll |
| Dark mode dan branding lanjut | Tidak termasuk Slice 1; tidak membuat token/theme tambahan sekarang |

Dokumentasi selesai bukan izin membuat React/CSS, dependency, database, Supabase changes, commit/push atau deployment. Tunggu persetujuan pengguna sebelum coding UI. Saat diotorisasi, implementasi mengacu pada dokumen ini dan acceptance bisnis secara bersamaan; perubahan visual yang mengubah makna transaksi harus direview kembali.
