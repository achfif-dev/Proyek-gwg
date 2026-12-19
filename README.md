# GWG Super App — Sistem Manajemen Konsinyasi (White Label)

**Sistem Manajemen Konsinyasi** untuk mengelola wilayah, rute, toko, produk, kontrol kunjungan bulanan, stok, laporan, dan bagi hasil — dalam satu aplikasi web yang bisa diakses dari HP maupun komputer, bisa diinstall seperti aplikasi native, dan tetap berfungsi walau sinyal lemah/offline.

Aplikasi ini **white label** — instance bawaan sudah dikonfigurasi untuk **Generasi Wangi Group (GWG)**, tapi bisa dipakai perusahaan konsinyasi lain dengan identitas & database Firebase sendiri, cukup lewat wizard, **tanpa perlu edit/fork kode sama sekali**. Lihat [§5.B](#5b-untuk-perusahaan-lain-setup-white-label-tanpa-edit-kode) kalau Anda perusahaan lain yang ingin memakai aplikasi ini.

![Node](https://img.shields.io/badge/node-%3E%3D18.0.0-339933?logo=node.js&logoColor=white)
![React](https://img.shields.io/badge/react-18.2-61DAFB?logo=react&logoColor=white)
![Vite](https://img.shields.io/badge/vite-5-646CFF?logo=vite&logoColor=white)
![PWA](https://img.shields.io/badge/PWA-installable-5A0FC8?logo=pwa&logoColor=white)
![White Label](https://img.shields.io/badge/white--label-ready-C49A1A)
![License](https://img.shields.io/badge/license-private-lightgrey)

---

## Daftar Isi

1. [Ringkasan Aplikasi](#1-ringkasan-aplikasi)
2. [Tech Stack](#2-tech-stack)
3. [Cara Kerja & Alur Data](#3-cara-kerja--alur-data)
4. [Login & Peran Pengguna (Role)](#4-login--peran-pengguna-role)
5. [Setup Awal Aplikasi](#5-setup-awal-aplikasi)
   - [5.A Untuk Instance GWG yang Sudah Berjalan](#5a-untuk-instance-gwg-yang-sudah-berjalan)
   - [5.B Untuk Perusahaan Lain: Setup White Label (Tanpa Edit Kode)](#5b-untuk-perusahaan-lain-setup-white-label-tanpa-edit-kode)
6. [Panduan Tiap Menu (Tab)](#6-panduan-tiap-menu-tab)
7. [Import & Ekspor Data](#7-import--ekspor-data)
8. [Backup, Restore & Reset Database](#8-backup-restore--reset-database)
9. [Pencegahan Data Duplikat](#9-pencegahan-data-duplikat)
10. [Mode Lokal vs Mode Cloud (Firebase)](#10-mode-lokal-vs-mode-cloud-firebase)
11. [Mode Offline & Sinkronisasi Otomatis](#11-mode-offline--sinkronisasi-otomatis)
12. [Arsip Data Lama (Google Drive)](#12-arsip-data-lama-google-drive)
13. [Instalasi & Menjalankan Secara Lokal](#13-instalasi--menjalankan-secara-lokal)
14. [Build Production & Deploy](#14-build-production--deploy)
15. [Install sebagai Aplikasi (PWA) & Membuat APK Android](#15-install-sebagai-aplikasi-pwa--membuat-apk-android)
16. [Struktur Proyek](#16-struktur-proyek)
17. [Tips & Troubleshooting](#17-tips--troubleshooting)
18. [Catatan Keamanan](#18-catatan-keamanan)
19. [Akuntansi Jurnal (Double-Entry)](#19-akuntansi-jurnal-double-entry)
20. [Pengujian Otomatis (Tests)](#20-pengujian-otomatis-tests)
21. [Firebase Rules & Dokumen Pendukung](#21-firebase-rules--dokumen-pendukung)

---

## 1. Ringkasan Aplikasi

GWG Super App adalah aplikasi web (Progressive Web App) yang menangani seluruh proses bisnis konsinyasi produk ke toko-toko, mulai dari:

- Pendataan **wilayah**, **rute**, dan **toko** tempat produk dititipkan.
- Pendataan **produk** dan harga.
- Pencatatan **kontrol bulanan** (kunjungan rutin sales ke toko: stok awal, terjual, bonus).
- Pelacakan **stok** otomatis per toko per produk.
- **Rekap** penjualan harian/bulanan/kuartal/tahunan.
- Simulasi **bagi hasil** ke beberapa pihak (pemilik, investor, manajer, dll), lengkap dengan **Neraca Keuangan** (Kas Opname/buku kas, Stock Opname, Amortisasi Aset, rasio BOPO/SHU/ROE) dan simulasi **Laporan Pajak** (UMKM Non-PKP vs PKP).
- **Manajemen pengguna** dengan 4 level akses (Admin, Manajer, Sales, Viewer), plus status "Aktif/Diam" per pengguna.
- **Alur persetujuan Sales** — Kontrol Bulanan, Penyesuaian Stok, dan Tarik Toko yang diajukan Sales masuk status "menunggu" dulu, baru memengaruhi stok setelah disetujui Admin/Manajer (atau otomatis setelah 24 jam). Lihat [§6.6](#66-kontrol-bulanan).
- **Pembukuan berpasangan (double-entry)** berjalan di belakang layar sebagai jurnal umum, dengan Neraca versi Jurnal sebagai pembanding. Lihat [§19](#19-akuntansi-jurnal-double-entry).
- **Backup otomatis**, restore, dan reset database dengan pengaman berlapis.
- **Impor/Ekspor** data lewat Excel, CSV, PDF, HTML, JPG, JSON.
- **Bekerja penuh walau offline/sinyal lemah** — perubahan tersimpan aman di perangkat dan otomatis sinkron begitu online lagi.
- **Arsip data lama** ke Google Drive (15GB gratis, tanpa perlu upgrade paket Firebase) supaya kuota database gratis tidak cepat penuh, tanpa kehilangan data histori.
- **Bisa diinstall** langsung dari browser (Android/iOS/Desktop) seperti aplikasi native, bahkan bisa dibungkus jadi file `.apk`.
- **White Label** — nama perusahaan, logo, warna, database Firebase, dan akun Super Admin bisa dikustomisasi lewat wizard tanpa edit kode, sehingga perusahaan konsinyasi lain bisa memakai aplikasi yang sama dengan identitas & data masing-masing.

Aplikasi bisa berjalan dalam dua mode:
- **Mode Cloud** — data tersinkron real-time lewat Firebase, bisa diakses banyak pengguna & perangkat sekaligus.
- **Mode Lokal** — jika Firebase belum dikonfigurasi, data tetap tersimpan di perangkat (browser) saja.

---

## 2. Tech Stack

| Bagian | Teknologi |
|---|---|
| Framework UI | **React 18** — disusun modular per fitur di `src/features/*` (lihat [§16](#16-struktur-proyek)), bukan lagi satu file besar |
| Build tool | **Vite 5** |
| PWA / offline | **vite-plugin-pwa** (Workbox) — auto-generate service worker & manifest |
| Backend / database | **Firebase Realtime Database** (data aktif, real-time) — per-instance, dikonfigurasi lewat `.env` atau Setup Wizard |
| Autentikasi | **Firebase Authentication** (Login Google) |
| Branding & white label | **`src/config/appConfig.js`** — konfigurasi identitas/warna/logo/Firebase/Super Admin tersimpan di `localStorage`, diisi lewat **Setup Wizard** (`src/features/setup/SetupWizard.jsx`) |
| Arsip data lama | **Google Drive** via Drive REST API (file JSON per tahun, 15GB gratis) |
| Cache & antrean offline | **IndexedDB** (native browser API) + `localStorage` (fallback) |
| Ekspor data | **SheetJS (xlsx)**, serta generator CSV/PDF/HTML/JPG buatan sendiri |
| Hosting | **Netlify** (juga kompatibel dengan Vercel) |
| Pembungkus APK Android | **Capacitor** — build otomatis lewat GitHub Actions (`.github/workflows/android-build.yml`), appId & nama APK ikut mengikuti `.env` |

Aplikasi ini sengaja dibuat **tanpa backend server sendiri** — semua logika bisnis berjalan di sisi client (browser), dan Firebase hanya dipakai sebagai database + autentikasi + penyimpanan file. Ini membuatnya bisa di-deploy sebagai situs statis (cocok untuk Netlify/Vercel gratis).

---

## 3. Cara Kerja & Alur Data

Struktur data disusun berjenjang (hierarkis), dan **wajib diisi berurutan dari atas ke bawah**:

```
📍 Wilayah  →  🛣️ Rute  →  🏪 Toko  →  🧴 Produk (terpisah)
                                   ↓
                          📋 Kontrol Bulanan
                                   ↓
                     📑 Rekap   +   💰 Bagi Hasil
```

- Satu **Wilayah** memiliki banyak **Rute**.
- Satu **Rute** memiliki banyak **Toko**.
- Satu **Toko** menjual satu atau lebih **Produk** dari Master Produk.
- Setiap kunjungan sales ke toko dicatat sebagai satu baris **Kontrol Bulanan** (berisi stok awal, jumlah terjual, dan bonus per produk).
- Dari data Kontrol Bulanan, sistem otomatis menghitung **stok toko**, **revenue**, **rekap laporan**, dan **simulasi bagi hasil**.

> 🔑 **Penting:** Sebelum bisa menambahkan Toko, Anda harus sudah punya minimal satu Rute. Sebelum menambahkan Rute, harus sudah ada minimal satu Wilayah.

---

## 4. Login & Peran Pengguna (Role)

### Cara Login
- Login menggunakan **akun Google** (tombol "Masuk dengan Google").
- Akun pertama yang login (saat tabel Pengguna masih kosong) otomatis menjadi **Admin**.
- Akun Google berikutnya yang login otomatis terdaftar sebagai **Viewer** (hanya bisa melihat), kecuali Admin menaikkan role-nya di tab **Pengguna**.

### 4 Level Role

| Role | Akses Tab | Bisa Ubah Data? | Catatan |
|---|---|---|---|
| **Admin** | Semua tab (termasuk Pengguna) | ✅ Ya, semua | Bisa reset database, backup/restore, kelola pengguna, arsip data |
| **Manajer** | Semua tab kecuali Pengguna | ✅ Ya, semua kecuali data pengguna | Bisa akses Bagi Hasil |
| **Sales** | Hanya Dashboard, Kontrol, Rekap | ✅ Ya, khusus Kontrol Bulanan | Bisa dibatasi hanya melihat 1 wilayah tugas |
| **Viewer** | Hanya Dashboard, Kontrol, Rekap | ❌ Tidak bisa ubah apa pun | Role default untuk akun baru, paling aman |

- Sales bisa diberi **"Wilayah Tugas"** tertentu (diatur Admin di tab Pengguna) sehingga Dashboard, Kontrol, dan Rekap-nya otomatis terkunci hanya menampilkan data wilayah tersebut.
- Sistem memiliki **Super Admin** (email tetap dikonfigurasi di kode) yang perannya selalu Admin dan **tidak bisa diubah/dihapus** siapa pun lewat tab Pengguna — ini pengaman utama supaya aplikasi tidak pernah kehilangan akses admin sepenuhnya.
- Ada juga **jalur darurat anti-deadlock**: jika suatu saat tabel Pengguna kosong dari role Admin, siapa pun yang login otomatis diberi akses Admin sementara agar bisa memperbaiki data pengguna.

---

## 5. Setup Awal Aplikasi

Ada **dua skenario** tergantung siapa yang memakai aplikasi ini — pilih sesuai kondisi Anda.

### 5.A Untuk Instance GWG yang Sudah Berjalan

Kalau Anda mengelola instance **Generasi Wangi Group** yang sudah aktif (repo `main`), kredensial **tidak lagi disimpan sebagai file `.env` di repo** (demi keamanan — repo ini publik). Nilainya sekarang tersimpan sebagai **GitHub Secrets** dan dibaca otomatis oleh workflow GitHub Actions saat build APK.

- **Build lewat GitHub Actions (APK)** — tidak perlu setup apa pun, selama 13 Secrets `VITE_*` sudah tersimpan di Settings → Secrets and variables → Actions (lihat [§15.B](#b-membuat-file-apk-otomatis-lewat-github-actions)).
- **Build lewat Netlify/Vercel (versi web/PWA)** — karena `.env` tidak lagi di-commit, Netlify/Vercel **tidak otomatis tahu** kredensial ini. Nilai yang sama (13 variabel) harus diisi manual sekali di dashboard masing-masing (Site settings → Environment variables). Lihat [§14](#14-build-production--deploy).

Kalau kedua tempat itu sudah diisi, langsung lanjut ke bagian *Login Pertama Kali* di bawah — tidak ada langkah tambahan lain.

### 5.B Untuk Perusahaan Lain: Setup White Label (Tanpa Edit Kode)

Aplikasi ini bisa dipakai perusahaan konsinyasi lain dengan identitas & database Firebase sendiri, **tanpa fork/edit satu baris kode pun** — cukup lewat **Setup Wizard** bawaan aplikasi. Alurnya:

**Langkah 1 — Deploy dulu apa adanya**
Deploy repo ini ke Netlify/Vercel seperti biasa (lihat [§14](#14-build-production--deploy)) — **tidak perlu ubah apa pun dulu**, cukup hubungkan repo dan biarkan proses build berjalan dengan nilai bawaan.

**Langkah 2 — Pastikan kredensial Firebase bawaan GWG TIDAK ikut terpakai**
File `.env` sudah tidak ada di repo ini (sengaja, demi keamanan — lihat `.env.example` untuk daftar variabel yang dikenali). Supaya Setup Wizard otomatis muncul (bukan diam-diam memakai database GWG), cukup **jangan isi** variabel `VITE_FIREBASE_*` di tempat Anda build:

- **Deploy via Netlify/Vercel**: jangan tambahkan Environment Variables `VITE_FIREBASE_*` sama sekali di dashboard (Site settings → Environment variables) — biarkan kosong/tidak diisi.
- **Build via GitHub Actions (fork repo sendiri)**: jangan isi Secrets `VITE_FIREBASE_*` di Settings → Secrets and variables → Actions.

Boleh isi variabel branding (`VITE_APP_TITLE`, `VITE_APP_SHORT_NAME`, dll) lebih dulu supaya judul tab browser & nama APK ikut benar sejak awal (opsional — bisa juga diatur belakangan lewat wizard, lihat Langkah 4). Daftar lengkap 13 variabel yang dikenali ada di `.env.example`.

**Langkah 3 — Buat project Firebase sendiri**
1. Buka [Firebase Console](https://console.firebase.google.com) → **Buat project baru** (gratis).
2. Di project baru itu, aktifkan **Realtime Database** (mode production, region terdekat) dan **Authentication → Sign-in method → Google**.
3. Buka **Project Settings → Your apps → tambah app Web (</>)** → salin kode konfigurasi SDK yang muncul (blok `const firebaseConfig = {...}`).
4. *(Opsional, hanya untuk fitur Arsip/Upload ke Google Drive)* — di [Google Cloud Console](https://console.cloud.google.com) untuk project yang sama, aktifkan **Google Drive API** dan tambahkan scope `drive.file` ke OAuth consent screen. Detail lengkap di [§12](#12-arsip-data-lama-google-drive).

**Langkah 4 — Isi Setup Wizard**
Buka situs yang sudah di-deploy tadi. Karena `.env` sudah dikosongkan, halaman Login otomatis menampilkan **🚀 Setup Aplikasi (White Label)**. Ikuti 4 langkahnya:
1. **Branding** — nama perusahaan, nama aplikasi, tagline, teks footer, warna utama/aksen, logo (opsional, maks ±900 KB).
2. **Firebase** — tempel apa adanya kode `firebaseConfig` dari Langkah 3 ke kotak "Tempel Kode Konfigurasi Firebase", klik **🔍 Ambil Otomatis dari Teks** (field di bawahnya terisi otomatis), atau isi manual satu-satu.
3. **Super Admin** — email akun Google yang akan **selalu** punya akses Admin penuh apa pun yang tercatat di tabel Pengguna (boleh dikosongkan; akun Google pertama yang login otomatis jadi Admin selama tabel Pengguna masih kosong).
4. **Ringkasan** — cek sekali lagi, lalu klik **💾 Simpan & Muat Ulang**.

Aplikasi akan reload otomatis dan langsung memakai identitas & database baru tersebut — halaman Login berikutnya sudah menampilkan branding perusahaan Anda.

> 💡 Setup Wizard yang sama juga bisa dibuka kapan saja lewat menu **☰ → ⚙️ Setup Aplikasi (White Label)** (khusus Admin yang sudah login) kalau suatu saat ingin mengubah branding/Firebase/Super Admin instance yang sudah jalan. Buka **Panduan Setup White Label** (`PANDUAN-SETUP-WHITE-LABEL.md`) di root repo untuk versi lebih lengkap + FAQ.

**Langkah 5 (opsional) — Build APK dengan identitas sendiri**
Kalau ingin APK Android dengan nama & Package ID sendiri (bukan `com.gwg.superapp`), isi juga Secrets `VITE_APP_ID` dan `VITE_APP_SHORT_NAME` di GitHub (Settings → Secrets and variables → Actions) sebelum menjalankan workflow build — `android-build.yml`/`release-build.yml` otomatis membaca nilai ini lewat step "Buat file .env dari GitHub Secrets". Lihat [§15](#15-install-sebagai-aplikasi-pwa--membuat-apk-android).

**Langkah 6 (sangat disarankan) — Ganti ikon PWA & logo default**
Setup Wizard **tidak bisa** mengganti ini — beda dengan branding lain, file-file berikut dibaca browser langsung sebagai file gambar biasa (bukan lewat JavaScript/wizard), jadi harus diganti manual di repo sebelum build:
- `public/logo.png` — logo default yang tampil sebelum wizard selesai diisi, dan dipakai sebagai fallback kalau field logo di wizard dikosongkan.
- `public/icons/icon-192.png`, `icon-512.png`, `apple-touch-icon.png`, `favicon-32.png`, `favicon-16.png` — ikon yang muncul di home-screen HP saat aplikasi di-install (PWA), di-bake ke `manifest.webmanifest` **saat build**.

Ganti kelima file ini (ukuran & nama file tetap sama, isinya saja diganti) dengan logo perusahaan Anda sebelum `npm run build` / push ke `main` — kalau dilewati, ikon home-screen & logo sebelum-login tetap menampilkan logo GWG walau branding lain sudah sesuai.

### C. Login Pertama Kali
1. Buka aplikasi, klik **"Masuk dengan Google"**.
2. Akun pertama yang login otomatis menjadi **Admin**.
3. Mulai isi data secara berurutan: **Wilayah → Rute → Toko → Produk**.

### D. Menambahkan Pengguna Lain
1. Minta rekan kerja login sekali dengan akun Google mereka (otomatis masuk sebagai Viewer).
2. Admin membuka tab **Pengguna**, cari akun tersebut, klik **Edit**, lalu ubah **Role** (Admin/Manajer/Sales/Viewer) dan **Wilayah Tugas** (khusus Sales) sesuai kebutuhan.

---

## 6. Panduan Tiap Menu (Tab)

Semua tab (kecuali Dashboard) memiliki pola yang sama:
**Tambah** → isi form modal → **Simpan**. **Edit** → klik ikon pensil di baris tabel. **Hapus** → klik ikon hapus (perlu konfirmasi), atau pilih beberapa baris sekaligus dengan checkbox lalu **Hapus Terpilih**. Setiap tabel bisa **dicari/difilter** dan **diekspor**.

### 6.1 Dashboard
Ringkasan kondisi bisnis secara real-time:
- Kartu statistik: Toko Aktif, Total Wilayah, Total Pendapatan, Laba Bersih Estimasi (70% margin), Total Produk, Entri Kontrol, Total Bonus, Pengguna.
- Grafik batang **Revenue per Wilayah** dan **Performa Produk** (jumlah terjual per produk).
- Tabel **Rute Aktif** (jumlah toko & revenue per rute).
- Ringkasan **Simulasi Bagi Hasil** (mengikuti konfigurasi di tab Bagi Hasil).
- Tabel **8 Data Kontrol Terbaru**.
- Bisa diekspor sebagai ringkasan 3 kolom (Kategori/Metrik/Nilai).
- Untuk user **Sales** dengan wilayah tugas, Dashboard otomatis hanya menampilkan data wilayah tersebut (ditandai badge 🔒).

**Kartu "Perlu Perhatian"** (di bawah kartu statistik): daftar **perkiraan stok habis** per toko/produk dan **toko terlambat dikontrol** (>35 hari). Ini perkiraan dari penjualan antar-kunjungan yang termuat, bukan kepastian; produk dengan data kurang dari 14 hari tidak ditandai. Sales hanya melihat wilayahnya. Admin/Manajer bisa mengubah ambangnya lewat ikon ⚙ di kartu (berlaku untuk semua pengguna; disimpan di `gwg_data/_config/analitikToko`, **butuh Firebase Rules v18**). Aturan lengkap & batasannya: `CHANGES-peringatan-perhatian-toko.md`.

**Kartu "Toko Terlewat di Rute"** *(khusus Admin/Manajer, di atas "Perlu Perhatian")*: menandai toko yang terlewat saat sales mengerjakan sebuah rute. Memakai **siklus wilayah** yang sama dengan tab Rekap: satu toko cukup dikontrol sekali per siklus, di rute mana pun.
- Sebuah rute dianggap **dikerjakan** pada suatu hari bila minimal 50% toko rute itu yang belum selesai di siklus (dan minimal 2 toko) dikontrol hari itu. Beberapa toko rute lain yang ikut dikontrol saat mengerjakan rute berbeda **tidak** membuat rute itu dianggap dimulai, jadi tidak memicu alarm. Ambangnya satu konstanta (`AMBANG_RUTE_DIKERJAKAN` di `src/lib/tokoTerlewat.js`).
- Toko yang sudah dikontrol lebih awal di siklus berjalan otomatis tidak dihitung. Alarm **hilang sendiri** begitu ada kontrol untuk toko itu, termasuk berstatus *Toko Tutup* (cara mempertanggungjawabkan toko yang tidak bisa dikunjungi). Kontrol *menunggu persetujuan* dihitung kunjungan; yang *ditolak* tidak.
- Hari yang sudah lewat (3 hari ke belakang) tampil sebagai banner merah di tab mana pun; **hari ini** hanya tampil di kartu dengan label "belum selesai".
- **Batasan:** alarm membaca tanggal kontrol dan siapa yang menginputnya. Bila satu admin menginput kontrol dari laporan sales (misalnya lewat grup WhatsApp), kontrol yang belum sempat diinput akan terbaca terlewat dan kolom "dikerjakan oleh" berisi admin itu, bukan sales di lapangan. Fitur ini paling berguna saat sales menginput sendiri. Sales yang melewati toko tanpa input apa pun di rute itu tidak terdeteksi. Hanya data tahun berjalan yang dihitung. Notifikasi hanya di dalam aplikasi, bukan push ke HP. Tanpa perubahan Firebase Rules. Detail: `CHANGES-lisensi-sembunyi-superadmin-toko-terlewat.md`.

### 6.2 Master Wilayah
- Menyimpan daftar wilayah operasional (contoh: Bangkalan Utara, Bangkalan Selatan, Sampang, dst).
- Kolom: ID, Nama Wilayah, Deskripsi, jumlah Rute, jumlah Toko di wilayah tersebut.
- Otomatis terurut abjad.
- **Validasi anti-duplikat**: nama wilayah yang sama (tanpa membedakan huruf besar/kecil atau spasi) tidak bisa disimpan dua kali.
- **Deteksi & Gabungkan Duplikat**: jika ada wilayah lama yang terlanjur duplikat (misalnya dari sinkronisasi antar perangkat), sistem menampilkan badge ⚠️ **Duplikat** dan tombol **"Gabungkan N Duplikat"** yang otomatis memindahkan semua rute dari wilayah duplikat ke satu wilayah utama, lalu menghapus data duplikatnya — aman digunakan berkali-kali.

### 6.3 Master Rute
- Menyimpan daftar rute kunjungan sales di dalam suatu wilayah.
- Kolom: ID, Nama Rute, Wilayah, jumlah Toko, Keterangan.
- Filter berdasarkan nama rute atau wilayah.
- Terurut otomatis: per Wilayah (abjad) dulu, lalu Nama Rute (urutan alami — "Rute 2" tampil sebelum "Rute 10").
- **Validasi anti-duplikat**: nama rute yang sama di dalam wilayah yang sama tidak bisa disimpan dua kali (nama rute yang sama masih boleh dipakai di wilayah yang berbeda).

### 6.4 Master Toko
- Menyimpan seluruh toko tempat produk dititipkan.
- Setiap toko punya: Nama, Rute (+ Wilayah otomatis mengikuti), Status, Produk yang dijual, Catatan.
- **Status toko** ada 3:
  - **Aktif** — toko normal, muncul di dropdown Kontrol Bulanan.
  - **Baru** — toko baru/masa percobaan; otomatis berubah jadi **Aktif** setelah 30 hari sejak Tanggal Masuk.
  - **Non-Aktif** — toko ditarik/berhenti; tidak muncul lagi di dropdown Kontrol bulan berikutnya.
- **Validasi anti-duplikat**: nama toko yang sama di dalam rute yang sama tidak bisa disimpan dua kali (nama toko yang sama masih boleh dipakai di rute lain).
- **Import Toko dari Excel**: unduh template, isi data massal, lalu unggah kembali.
  - Jika ada baris dengan nama toko yang sama di rute yang sama (duplikat), sistem **tidak langsung melewatkannya** — akan muncul dialog konfirmasi berisi daftar toko yang terdeteksi duplikat, dan Anda memilih: **Batalkan Impor**, **Tetap Tambahkan Semua**, atau **Lewati Duplikat** (disarankan).
- **Panel "Daftar Stok Produk per Toko"** (bisa ditampilkan/disembunyikan): tabel stok tiap toko per produk, bisa difilter per wilayah/rute/produk, dan diupdate manual lewat tombol **Update** (untuk koreksi stok, stok opname, atau setup awal).

### 6.5 Master Produk
- Menyimpan daftar produk yang dijual (kode, nama, tipe bebas, harga dasar, bonus per kunjungan, status aktif, urutan tampil yang diatur pakai tombol ↑/↓).
- Kode produk unik (1–4 huruf, misal `R`, `B`, `P`, `LP`) dan dipakai sebagai identitas kolom di Kontrol Bulanan.
- Produk yang di-nonaktifkan tidak akan muncul lagi di form Kontrol Bulanan maupun form Toko, tapi data historisnya tetap tersimpan.
- **Harga Modal / HPP (opsional)** — kalau diisi, dipakai di sub-tab Neraca Keuangan → Ringkasan Rasio untuk menghitung **Laba Kotor Riil**, sebagai pembanding terhadap asumsi Margin Laba % yang dipakai di Laporan Laba Rugi resmi (§6.8.1). Kalau belum diisi untuk suatu produk, sistem akan menandai dengan peringatan supaya angka pembanding ini tidak dianggap akurat.

### 6.6 Kontrol Bulanan
Ini adalah **jantung operasional harian** aplikasi — tempat sales mencatat hasil kunjungan ke setiap toko.

**Menambah entri kontrol:**
1. Klik **Tambah Kontrol**, pilih Wilayah → Rute → Toko (cascade, hanya menampilkan toko berstatus Aktif/Baru).
2. Isi Tanggal kunjungan.
3. Isi **Stok Awal**, **Terjual**, dan **Bonus** untuk tiap produk yang dijual toko tersebut.
4. Jika tidak ada produk terjual, wajib pilih **Status Kunjungan**: Toko Tutup, Tidak Terjual, Bermasalah, atau Isi Manual (dengan catatan bebas).
5. Simpan — stok toko di Master Toko otomatis diperbarui (**Stok Akhir = Stok Awal − Terjual + Bonus**).

**Dua mode tampilan:**
- **Tabel** — daftar semua entri kontrol yang sudah tercatat, bisa difilter per wilayah/rute/bulan/kata kunci.
- **Bulanan (per Rute)** — menampilkan **semua toko** di rute terpilih (bukan hanya yang sudah dikontrol), sehingga terlihat jelas toko mana yang **belum dikontrol** bulan ini. Ada toggle **"Hanya Belum Dikontrol (tanggal terpilih)"** untuk fokus ke toko yang belum dikunjungi hari itu.

**Fitur tambahan di tab ini:**
- **Tambah Toko Cepat** — menambahkan toko baru langsung dari tab Kontrol tanpa pindah ke Master Toko (rute otomatis mengikuti filter aktif).
- **Tarik / Non-Aktifkan Toko** — mengubah status toko jadi Non-Aktif langsung dari sini, sekaligus mencatat sisa stok yang dikembalikan.
- **Edit Status Toko** — mengubah status Aktif/Baru/Non-Aktif toko tanpa mengubah stok (berbeda dari "Tarik Toko" yang mempengaruhi stok).
- **Penyesuaian Stok** (Tambah/Kurang/Tarik Sebagian) — mencatat perubahan stok di luar siklus kontrol rutin (misal: retur, kejadian lapangan, titip produk baru). Jika jenis "Tambah" mengandung produk yang belum terdaftar di toko tersebut, produk itu otomatis didaftarkan ke profil toko.
- **Penjualan Luar Rute** — mencatat penjualan yang terjadi di luar kunjungan rute normal (misalnya penjualan perorangan) tanpa harus mengaitkannya ke toko/rute tertentu, supaya tetap tercatat dalam laporan.
- **Import Kontrol dari Excel** — unduh template, isi data massal kunjungan, unggah kembali; stok toko yang terdampak otomatis disinkronkan ulang.
- **Ekspor** — tabel kontrol lengkap dengan ringkasan Total Entri, Total Revenue, Total Bonus, dan Revenue Rata-rata di bagian bawah file ekspor.
- Data kontrol dipartisi **per tahun** — secara default hanya **tahun kalender berjalan** yang otomatis dimuat (`KONTROL_LIVE_YEARS = 1` di `useDB.js`; tahun lain dimuat manual lewat **Muat Data Tahun Lama**), untuk menghemat kuota Firebase gratis (lihat [§11](#11-mode-offline--sinkronisasi-otomatis) dan [§12](#12-arsip-data-lama-google-drive)).
- Sales dengan **Wilayah Tugas** hanya bisa melihat & menambah kontrol untuk toko-toko di wilayahnya sendiri.

**Alur persetujuan (khusus pengajuan Sales):**
- **Kontrol Bulanan** yang diinput Sales berstatus **"menunggu"**; yang diinput Admin/Manajer langsung **"disetujui"**.
- **Penyesuaian Stok** dan **Tarik / Non-Aktifkan Toko** oleh Sales juga berstatus "menunggu" (Tarik Toko memakai koleksi `penarikanToko`).
- Admin/Manajer meninjau lewat tombol **"Tinjau Pengajuan"** (daftar toko, tanggal, detail produk) lalu menyetujui/menolak. Pengajuan yang tidak ditinjau dalam **24 jam** otomatis disetujui.
- Stok Master Toko, ceklis "Produk yang Dijual", dan status toko baru berubah **setelah** pengajuan disetujui (manual maupun otomatis).
- Detail & alasan desain: `CHANGES-persetujuan-sales.md`.

**Performa:** kolom pencarian teks di semua tab yang memakai FilterBar kini menunggu ±250 ms setelah berhenti mengetik, dan ekspor dibangun hanya saat menu Ekspor diklik (lihat `CHANGES-kontrol-filter-cepat.md`).

### 6.7 Rekap
Laporan agregat dalam 4 mode periode:
- **Harian** — per rute, untuk satu tanggal tertentu.
- **Bulanan** — per wilayah (atau per rute jika satu wilayah dipilih).
- **Kuartal** — per 3 bulan (Q1–Q4) dalam satu tahun.
- **Tahunan** — total satu tahun penuh.

Setiap mode menampilkan: jumlah toko dikunjungi, total stok/terjual/bonus per produk, total revenue, dan bisa diekspor. Sales dengan Wilayah Tugas otomatis terkunci hanya melihat rekap wilayahnya.

### 6.8 Bagi Hasil
*(Khusus Admin & Manajer)*

Tab ini punya **3 sub-tab**: **Bagi Hasil & Laba Rugi**, **Neraca Keuangan Lengkap**, dan **Laporan Pajak (Coretax)**. Filter periode (Bulanan/Tahunan/Kustom) di bagian atas berlaku untuk ketiga sub-tab sekaligus.

#### 6.8.1 Bagi Hasil & Laba Rugi
Menghitung simulasi pembagian keuntungan ke beberapa pihak berdasarkan data Kontrol Bulanan pada periode terpilih, dengan struktur Laporan Laba Rugi berlapis (Pendapatan → Laba Kotor → Laba Usaha → SHU/Laba Bersih) yang bisa disesuaikan lewat tombol **Konfigurasi**:

- **Metode Hitung Laba Kotor** — bisa dipilih salah satu:
  - **Margin % (Asumsi)** — cara lama: Laba Kotor = Pendapatan − Beban Usaha, lalu dikalikan persentase Margin yang diisi manual. Cocok kalau belum semua produk diisi Harga Modal/HPP.
  - **HPP Produk (Riil)** — Laba Kotor = Pendapatan − HPP sesungguhnya, dihitung dari field **Harga Modal** tiap produk (§6.5) dikali jumlah terjual pada periode itu. Lebih akurat, tapi butuh HPP terisi untuk semua produk yang laku (kalau ada yang belum diisi, sistem kasih peringatan karena HPP-nya dianggap Rp0 sementara).
- **Beban Usaha** — sekarang berupa **daftar item bebas** (bukan 4 kategori tetap lagi): bisa tambah/hapus/ganti nama item sesuai kebutuhan, misalnya "Gaji Karyawan", "Gaji Sales/Komisi", "Sewa Tempat", "Listrik & Internet", dst — masing-masing diisi nominal manual per periode. Ditambah **Biaya Amortisasi** yang terhitung otomatis dari daftar aset (§6.8.2), semuanya sudah tersambung ke Laporan Laba Rugi.
- **Kewajiban Dana Cadangan (opsional)** — fitur khusus yang bisa diaktif/nonaktifkan sesuai kebijakan masing-masing bisnis (karena aplikasi ini dipakai white-label, tiap perusahaan bisa beda kebijakan): sekian Rupiah dari **setiap pcs produk terjual** otomatis disisihkan sebagai kewajiban/cadangan darurat SEBELUM sisa laba dibagi ke pihak. Contoh: Rp500/pcs. Muncul sebagai pengurang SHU di Laba Rugi, dan sebagai baris **Kewajiban** akumulatif di Laporan Neraca (§6.8.2).
- **Modal Disetor / Ekuitas** juga diatur di sini (tombol Konfigurasi), dipakai sebagai pembagi rumus ROE & komponen Ekuitas di Laporan Neraca.
- **Daftar Pihak** (default: Pemilik Utama 60%, Investor A 20%, Manajer Ops 10%, Karyawan Pool 10%) — masing-masing bisa diatur:
  - **Basis perhitungan**: dari **Laba Bersih/SHU** atau dari **Pendapatan (Revenue)**.
  - **Persentase (%)** bagian masing-masing pihak.
  - Warna & keterangan untuk identifikasi.
- Pihak bisa ditambah, diedit, atau dihapus sesuai struktur bisnis Anda.
- Grafik **Tren Revenue & Laba (12 Bulan Terakhir)** juga memakai formula yang sama persis (Metode HPP/Margin, Beban Usaha, Dana Cadangan) supaya angkanya konsisten dengan Laporan Laba Rugi periode berjalan, bukan sekadar `revenue × margin%` seperti sebelumnya.
- **Cairkan ke Kas** — tiap pihak punya tombol untuk mencatat pencairan bagi hasilnya sebagai transaksi **Kas Keluar** otomatis (kategori "Pencairan Bagi Hasil") di Buku Kas, supaya tidak perlu dicatat manual dua kali. Ada juga tombol **"Cairkan Semua ke Kas"** untuk sekaligus semua pihak yang belum dicairkan pada periode berjalan. Sistem menandai pihak yang sudah dicairkan (badge "✓ Dicairkan") berdasarkan kombinasi periode + pihak, supaya tidak tercatat dobel — dan bisa dibatalkan (otomatis menghapus entri Kas terkait) kalau salah catat.

#### 6.8.2 Neraca Keuangan Lengkap
Kumpulan alat pembukuan & rasio keuangan, terbagi jadi 8 bagian:

- **Ringkasan Rasio** — kartu ringkas **BOPO** (Beban Usaha ÷ Pendapatan), **SHU/Laba Bersih**, **ROE** (Laba Bersih ÷ Modal Disetor, termasuk estimasi disetahunkan untuk mode Bulanan), **Laba Kotor Riil (HPP)** sebagai pembanding kalau masih pakai Metode Margin %, dan total Biaya Amortisasi periode berjalan.
- **Kas Opname** — **buku kas lengkap** (catat tiap transaksi masuk/keluar dengan kategori & keterangan, saldo berjalan otomatis), plus fitur **cocokkan saldo fisik vs saldo sistem** (opname kas) yang langsung menampilkan selisihnya. Transaksi kas juga bisa masuk otomatis dari fitur Cairkan ke Kas (§6.8.1) dan pelunasan Hutang/Piutang (di bawah).
- **Stock Opname** — bandingkan **stok sistem** (total stok konsinyasi yang tercatat beredar di semua toko) dengan **stok fisik hasil hitung manual** per produk. Setiap sesi opname disimpan sebagai riwayat (tanggal, selisih pcs, selisih Rp) yang bisa dibuka & **diedit** lagi kapan saja. (Ini terpisah dari stok Gudang Pusat di bawah.)
- **Amortisasi Aset** — daftar aset tetap (kendaraan, peralatan toko, sistem/software, dll) dengan nilai perolehan, nilai residu, dan umur ekonomis. Penyusutan bulanan dihitung otomatis (garis lurus) dan nilainya ikut mengurangi Laba Bersih/SHU di sub-tab Bagi Hasil & Laba Rugi.
- **Gudang Pusat** — ledger stok gudang pusat (terpisah dari stok yang sudah dititip ke toko): catat transaksi **Masuk** (pembelian/produksi baru, retur dari toko) dan **Keluar** (distribusi ke sales/toko, rusak/hilang/kadaluarsa, penyesuaian). Saldo stok per produk dihitung otomatis dari akumulasi semua transaksi, dan nilainya ikut masuk ke Persediaan di Laporan Neraca.
- **Hutang/Piutang** — catat hutang (ke supplier, bank, investor) dan piutang (dari toko/konsinyasi, karyawan) dengan nominal awal & jumlah terbayar. Tombol **"Bayar"/"Tagih"** per baris otomatis mencatat pelunasan (sebagian atau penuh) sekaligus membuat entri Kas Keluar/Masuk yang bersangkutan — jadi Buku Kas dan Hutang/Piutang selalu sinkron.
- **Laporan Neraca** — laporan posisi keuangan format **Aset = Kewajiban + Ekuitas** per akhir periode terpilih:
  - **Aset Lancar**: Kas & Setara Kas, Piutang Usaha, **Persediaan** (gabungan Stok Gudang Pusat + Stok Beredar di Toko, dinilai pakai Harga Modal/HPP — fallback ke Harga Jual kalau HPP produk itu belum diisi, ditandai peringatan).
  - **Aset Tetap**: total nilai buku aset (setelah dikurangi akumulasi amortisasi).
  - **Kewajiban**: Hutang Usaha yang masih outstanding, ditambah **Kewajiban Dana Cadangan** akumulatif kalau fitur itu diaktifkan (§6.8.1) — dihitung dari total seluruh pcs terjual sepanjang sejarah aplikasi × tarif per pcs, bukan cuma periode berjalan.
  - **Ekuitas**: Modal Disetor + **Laba Ditahan** — karena aplikasi ini belum memakai pembukuan berpasangan (double-entry) penuh, Laba Ditahan dihitung sebagai **angka sisa** (Total Aset − Total Kewajiban − Modal Disetor), bukan akumulasi transaksi historis bulanan, sehingga Neraca selalu balance secara matematis by design.
- **Tutup Buku** — kunci data bulan tertentu (hanya tersedia saat filter periode = Bulanan) supaya transaksi Kas, Stock Opname, & Hutang/Piutang di bulan itu tidak bisa ditambah/diubah/dihapus lagi tanpa sengaja. Setiap penutupan menyimpan snapshot angka penting (saldo kas, total aset, SHU) sebagai arsip, dan bisa **dibuka kuncinya lagi** kapan saja kalau memang perlu dikoreksi (lewat tombol "Buka Kunci" di riwayat, atau otomatis muncul saat mencoba mengedit data di bulan terkunci).

> Catatan: "Stok Sistem" (Stock Opname) mengacu ke stok konsinyasi yang beredar di toko saja; stok Gudang Pusat dicatat & dihitung terpisah di sub-bagian Gudang Pusat, lalu digabung lagi khusus untuk valuasi Persediaan di Laporan Neraca.

#### 6.8.3 Laporan Pajak (Coretax)
Simulasi kewajiban pajak berdasarkan pendapatan & laba kotor periode terpilih, ditampilkan dalam **2 skema berdampingan** supaya bisa dibandingkan:

- **Skema A — UMKM Non-PKP**: PPh Final 0,5% dari omzet bruto (PP 55/2022), lengkap dengan catatan batas bebas pajak untuk Orang Pribadi (≤ Rp500 juta/tahun), batas maksimal peredaran bruto (Rp4,8 miliar/tahun), dan jangka waktu pemakaian skema per jenis badan usaha.
- **Skema B — PKP**: PPN Keluaran 11% dari omzet + PPh Badan 22% (atau 11% efektif jika memenuhi fasilitas diskon 50% Pasal 31E).
- Ada kolom **Nama Usaha & NPWP** opsional untuk kop laporan, dan tombol **Ekspor Excel**.
- **Fitur ini murni alat bantu hitung** — bukan pengganti pelaporan resmi. Kewajiban sebenarnya tetap harus dilaporkan lewat **Coretax DJP** ([pajak.go.id](https://www.pajak.go.id)), dan angka simulasi belum memperhitungkan Pajak Masukan (kredit PPN), koreksi fiskal, PPh 21 karyawan, atau kompensasi rugi — selalu cek ke konsultan pajak/aturan terbaru sebelum dipakai untuk pelaporan sungguhan.

### 6.9 Pengguna
*(Khusus Admin)*

- Daftar seluruh akun yang pernah login, lengkap dengan status **🟢 Online** real-time jika sedang aktif memakai aplikasi.
- Admin bisa mengubah **Role** dan **Wilayah Tugas** tiap pengguna, atau menghapus akun.
- **Pengaman built-in:**
  - Tidak bisa menghapus atau menurunkan role **Admin terakhir** — harus ada Admin lain dulu.
  - Email tidak boleh dobel untuk dua pengguna berbeda.
  - Akun **Super Admin** (👑) terkunci total — tidak bisa diubah/dihapus lewat tab ini oleh siapa pun.
  - Akun Super Admin **disembunyikan dari pengguna lain**: tidak tampil di tabel Pengguna, hitungan "pengguna terdaftar", hasil ekspor, daftar "Pengguna Terhubung", maupun hitungan pengguna di Dashboard. Ini hanya penyamaran tampilan: barisnya tetap ada di database dan masih bisa ditemukan oleh orang yang memeriksa data atau kode aplikasi. Super Admin sendiri tetap melihat semuanya.
- **Email Diblokir** — daftar email yang pernah dihapus Admin (sehingga tidak otomatis mendaftar ulang saat login lagi). Bisa **dipulihkan** kapan saja agar bisa login normal lagi (akan masuk sebagai Viewer).

### 6.10 Lisensi Langganan *(opsional, khusus Super Admin)*
Menu ☰ → **Lisensi (Super Admin)**. Dipakai bila aplikasi disewakan: perpanjang +30/+90 hari atau +1 tahun, atur tanggal aktif, masa tenggang (0–90 hari), pesan banner, **Nonaktifkan sekarang**, dan **Aktifkan kembali**. Data disimpan di `gwg_data/_license`.
- Setelah masa aktif dan masa tenggang lewat, semua pengguna **selain Super Admin** menjadi **baca-saja** (lewat guard Viewer yang sudah ada), dengan banner penjelasan. Data tetap bisa dibaca dan diekspor. Perubahan yang tertunda di antrean offline **tidak dibuang** saat ditolak server; tersimpan sebagai "ditolak" dan bisa dikirim ulang setelah lisensi aktif.
- Penegakan ada di **Firebase Rules v32** (membandingkan `_license/batas` dengan jam server), bukan di layar. Tanpa Rules v32 panel akan menampilkan error saat menyimpan dan tidak ada yang diblokir. Tanpa node `_license`, perilaku aplikasi tidak berubah sama sekali.
- Super Admin dikenali dari node `gwg_data/_config/superAdminEmail` di database (bukan dari placeholder di file Rules). File v32 hanya memuat 2 placeholder `__SUPER_ADMIN_EMAIL__`, sama dengan v31 (baris 137 dan 292). Setelah memasang v32, pastikan panel Lisensi bisa menyimpan; bila gagal, node itu kemungkinan kosong.
- Untuk instance yang dipakai sendiri, fitur ini boleh dibiarkan tidak aktif (tidak perlu memasang v32).

---

## 7. Import & Ekspor Data

### Ekspor (tersedia di hampir semua tab)
Klik tombol **📤 Ekspor**, pilih format:
- 📊 **CSV**
- 🟢 **Excel (.xlsx)**
- 🌐 **HTML**
- 📋 **JSON**
- 📄 **PDF** (orientasi landscape)
- 🖼️ **JPG**

### Import (tersedia di Master Toko & Kontrol Bulanan)
1. Klik **📥 Import Toko** / **📥 Import Kontrol** → **⬇️ Download Template Excel** untuk mendapatkan format kolom yang benar.
2. Isi data pada template Excel tersebut.
3. Klik **⬆️ Upload File Excel** dan pilih file yang sudah diisi.
4. Sistem akan memvalidasi setiap baris (kolom wajib, rute/toko harus sudah terdaftar, format tanggal, dll) dan menampilkan ringkasan **berhasil / dilewati** beserta daftar error per baris.
5. Khusus **Import Toko**: jika ditemukan toko duplikat (nama sama dalam rute yang sama), proses berhenti sejenak dan meminta konfirmasi Anda sebelum melanjutkan (lihat bagian [Pencegahan Data Duplikat](#9-pencegahan-data-duplikat)).

---

## 8. Backup, Restore & Reset Database

*(Menu tersedia lewat ikon ☰ di header, khusus Admin)*

- **Backup Otomatis Harian** — sistem otomatis membuat backup sekali sehari per perangkat setiap kali ada aktivitas, disimpan di Firebase & localStorage (maksimal 30 backup tersimpan, backup lebih lama otomatis dibersihkan).
- **💾⚡ Backup Cepat** — membuat backup sekarang juga dan langsung mengunduhnya sebagai file `.json`.
- **💾 Backup & Restore** — melihat riwayat semua backup (tanggal & alasan), dan memilih satu snapshot untuk **dipulihkan** (menimpa seluruh data saat ini dengan data dari backup tersebut).
- **⚠️ Reset Database** — menghapus **seluruh data** secara permanen. Dilindungi 2 langkah:
  1. **Langkah 1**: wajib isi alasan reset (minimal 10 karakter) untuk dicatat di log.
  2. **Langkah 2**: wajib mengetik persis **"HAPUS PERMANEN"** untuk mengonfirmasi.
  - Sistem otomatis membuat backup **sebelum** menjalankan reset, sehingga data masih bisa dipulihkan lewat menu Backup & Restore jika reset tidak disengaja.

---

## 9. Pencegahan Data Duplikat

Aplikasi ini memiliki beberapa lapis pencegahan agar data tidak tercatat dua kali:

| Data | Aturan Duplikat |
|---|---|
| Wilayah | Nama wilayah harus unik (case-insensitive, abaikan spasi berlebih) |
| Rute | Nama rute harus unik **di dalam wilayah yang sama** |
| Toko | Nama toko harus unik **di dalam rute yang sama** |
| Pengguna | Email harus unik untuk semua pengguna |
| Import Toko | Sistem mendeteksi calon duplikat dan **meminta konfirmasi** sebelum menyimpan, bukan langsung melewatkan otomatis |

Jika Anda menemukan data duplikat yang **sudah terlanjur tersimpan** (misalnya dari sebelum validasi ini aktif, atau dari sinkronisasi ganda antar perangkat), buka tab **Master Wilayah** — sistem akan menandainya dengan badge ⚠️ **Duplikat** dan menyediakan tombol untuk menggabungkannya secara otomatis.

---

## 10. Mode Lokal vs Mode Cloud (Firebase)

| | Mode Lokal | Mode Cloud (Firebase) |
|---|---|---|
| Login | Tidak perlu | Wajib login Google |
| Penyimpanan | `localStorage` + IndexedDB browser | Firebase Realtime Database + cache lokal |
| Akses multi-perangkat | ❌ Tidak bisa | ✅ Bisa, real-time |
| Multi-pengguna | ❌ Tidak bisa | ✅ Bisa, dengan role masing-masing |
| Backup cloud | ❌ Tidak ada | ✅ Otomatis harian + manual |
| Status "Pengguna Aktif" | ❌ Tidak ada | ✅ Ada (indikator online real-time) |

Jika kredensial Firebase belum dikonfigurasi (`.env` kosong dan Setup Wizard belum diisi/dibatalkan), aplikasi otomatis berjalan di **Mode Lokal** dan menampilkan banner peringatan kuning di bagian atas halaman. Lihat [§5.B](#5b-untuk-perusahaan-lain-setup-white-label-tanpa-edit-kode) untuk cara mengaktifkan Mode Cloud dengan Firebase sendiri.

---

## 11. Mode Offline & Sinkronisasi Otomatis

Aplikasi ini dirancang untuk tetap bisa dipakai penuh oleh sales di lapangan **walau sinyal lemah atau hilang total**, dengan 2 lapis mekanisme:

### A. Cache lokal berkapasitas besar (IndexedDB)
- Seluruh database disalin ke **IndexedDB** (bukan cuma `localStorage` yang dibatasi ~5–10MB), sehingga data tetap termuat utuh walau app dibuka dalam kondisi offline total.
- Saat app dibuka, data langsung tampil dari cache lokal ini terlebih dulu, baru disinkronkan dengan cloud kalau ada koneksi.

### B. Antrean tulis offline yang persisten (Write Queue)
- Setiap kali data ditambah/diedit/dihapus (Kontrol, Toko, Stok, dll), perubahan **langsung dicatat ke antrean lokal (IndexedDB) dulu**, baru dicoba dikirim ke Firebase.
- Kalau gagal terkirim (offline), perubahan **tetap aman tersimpan** di antrean — tidak hilang walau HP mati/aplikasi ditutup sebelum sempat online lagi.
- Antrean otomatis dikirim ulang lewat 3 pemicu:
  1. Event `online` dari browser (begitu sinyal kembali).
  2. Otomatis begitu koneksi Firebase (`.info/connected`) kembali tersambung.
  3. Percobaan otomatis setiap 10 detik (jaring pengaman untuk sinyal seluler yang naik-turun).
  4. Saat aplikasi dibuka/login kembali (menyapu sisa antrean dari sesi sebelumnya).
- Pengiriman memakai **jendela paralel** (hingga 20 tulisan sekaligus) agar input kontrol yang cepat tidak menumpuk di sinyal lambat; tulisan dalam satu jendela tidak atomik (tiap path berdiri sendiri).
- Jika pengiriman tidak mendapat balasan server (±25 detik), koneksi diputus-sambung otomatis lalu dikirim ulang; antrean yang menggantung >90 detik diambil alih agar tidak macet sampai halaman di-refresh.
- Edit berkali-kali ke record yang sama saat offline **tidak menumpuk** — hanya versi terakhir yang disimpan & dikirim.
- Indikator sinkronisasi di header (`SyncIndicator`) menggabungkan semua kondisi jadi satu status, urutan prioritas: **ditolak** (oleh Rules) › **offline** › **putus dari server** › **gagal baca** › **macet** (>45 dtk tanpa kemajuan) › **mengirim** › **memuat** › **OK**. Status "OK" hanya muncul jika Firebase benar-benar terhubung (bukan sekadar HP punya sinyal).
  - Di HP, ikon tetap tampil dengan badge jumlah perubahan tertunda.
  - **Ketuk ikon** untuk melihat penjelasan; pada status "macet" ditampilkan kode & pesan kendala terakhir, pada status "ditolak" halaman menggulir ke banner penolakan.
- Perbaikan antrean macet & ikon sinkron **belum seluruhnya teruji di perangkat/RTDB asli** (lihat `CHANGES-antrean-*.md` dan `CHANGES-ikon-sinkronisasi.md` bagian "Belum diuji").

> Ini membuat sales bisa input data kunjungan toko di daerah tanpa sinyal, lanjut ke toko berikutnya, dan begitu HP dapat sinyal lagi (walau sebentar), data otomatis terkirim tanpa perlu aksi manual apa pun.

---

## 12. Arsip Data Lama (Google Drive)

Karena tabel **Kontrol Bulanan** terus bertambah tiap bulan, ada mekanisme arsip untuk menjaga kuota gratis Firebase Realtime Database (1GB) tidak cepat penuh dalam pemakaian bertahun-tahun. Arsip disimpan ke **Google Drive** (bukan Firebase Storage) — Google kini mewajibkan paket berbayar (Blaze) hanya untuk *mengaktifkan* Firebase Storage, sedangkan Google Drive API tidak punya syarat itu dan tetap 100% gratis (15GB).

**Cara kerja** *(menu Admin → "🗄️ Arsipkan Tahun Lama ke Google Drive")*:
1. Admin pilih tahun yang mau diarsipkan (disarankan tahun yang laporannya sudah selesai / jarang dibuka lagi).
2. Data tahun tersebut diambil dari Realtime Database, digabung jadi **satu file JSON**, lalu diunggah ke **Google Drive** milik admin yang login (butuh izin akses Drive sekali lewat popup, token di-cache ~55 menit).
3. Setelah upload **berhasil dan file ID-nya didapat**, barulah data tahun itu dihapus dari Realtime Database — kalau upload gagal di tengah jalan, data asli **tidak disentuh sama sekali** (aman dicoba ulang).
4. Tahun yang sudah diarsipkan muncul di daftar **"📦 Data Kontrol yang Sudah Diarsipkan"** dengan 3 aksi:
   - **👁️ Lihat** — unduh & tampilkan datanya langsung di app (tanpa ditulis balik ke database aktif).
   - **⬇️ Export Excel** — unduh sebagai file `.xlsx` lengkap.
   - **🗑️ Hapus** — hapus permanen dari Google Drive (perlu konfirmasi ketik "HAPUS", terpisah dari aksi arsip supaya tidak terhapus tidak sengaja).

Data yang diarsipkan **tidak pernah hilang** — hanya dipindah tempat penyimpanan, dan tetap bisa dilihat/diekspor kapan pun dibutuhkan untuk laporan atau audit tahun-tahun sebelumnya.

> ⚠️ **Syarat teknis**: fitur ini memakai Google Drive REST API langsung dari browser, jadi **"Google Drive API"** harus diaktifkan di Google Cloud Console untuk project Firebase Anda, dan scope `https://www.googleapis.com/auth/drive.file` harus tersedia di layar izin OAuth (OAuth consent screen). Tanpa ini, permintaan token akan gagal dengan error 403/insufficientScope. Ini adalah syarat yang sama dengan fitur "Upload ke Google Drive" pada menu Backup, yang memakai mekanisme login/token yang sama.

---

## 13. Instalasi & Menjalankan Secara Lokal

### Prasyarat
- **Node.js** versi 18 ke atas untuk menjalankan/build aplikasi ([nodejs.org](https://nodejs.org)); **Node 22** dibutuhkan untuk `npm test` (lihat [§20](#20-pengujian-otomatis-tests))
- **npm** (terpasang otomatis bersama Node.js)
- Akun Firebase (opsional, hanya jika ingin mode cloud)

### Langkah-langkah
```bash
# 1. Clone atau download repo ini, lalu masuk ke foldernya
cd Proyek-gwg-main

# 2. Salin template .env (file .env asli TIDAK di-commit ke repo — lihat §18)
cp .env.example .env
# lalu isi manual nilai VITE_FIREBASE_* di .env kalau mau coba Mode Cloud;
# boleh dibiarkan kosong untuk Mode Lokal

# 3. Install semua dependency
npm install

# 4. Jalankan development server
npm run dev
```
Aplikasi akan terbuka otomatis di `http://localhost:5173` (atau port lain jika 5173 terpakai). Perubahan kode langsung ter-reload otomatis (hot reload).

> 💡 Kalau kredensial Firebase di `.env` belum diisi (dan Setup Wizard belum dijalankan), aplikasi tetap bisa dijalankan & dicoba dalam **Mode Lokal** tanpa perlu setup Firebase dulu.
> ⚠️ File `.env` lokal Anda **jangan pernah** di-`git add`/commit — sudah masuk `.gitignore`, tapi tetap berhati-hati kalau menyalin/upload project secara manual.

---

## 14. Build Production & Deploy

### A. Build untuk production
```bash
npm run build
```
Perintah ini menghasilkan folder **`dist/`** berisi file statis (HTML/CSS/JS) yang sudah dioptimasi, termasuk `manifest.webmanifest` dan `sw.js` (service worker) yang di-generate otomatis oleh `vite-plugin-pwa`.

Untuk melihat hasil build secara lokal sebelum deploy:
```bash
npm run preview
```

### B. Deploy ke Netlify (direkomendasikan, sudah dikonfigurasi)
Project ini sudah menyertakan `netlify.toml` dengan konfigurasi build otomatis:
```toml
[build]
  command = "npm run build"
  publish = "dist"
```

**Opsi 1 — Auto-deploy via GitHub (disarankan):**
1. Push project ini ke repository GitHub.
2. Di [Netlify](https://app.netlify.com), klik **Add new site → Import an existing project**, hubungkan ke repo GitHub tersebut.
3. Netlify otomatis mendeteksi `netlify.toml` dan akan menjalankan `npm run build` setiap kali ada `git push` ke branch utama.

**Opsi 2 — Deploy manual:**
1. Jalankan `npm run build` di komputer sendiri.
2. Buka Netlify → drag & drop folder **`dist/`** (bukan folder project mentah) ke area deploy.

> ⚠️ Jangan drag folder source (`src/`, `public/`, dll) langsung ke Netlify — itu harus melalui proses build (`npm run build`) dulu agar service worker & manifest PWA-nya ter-generate.

### C. Deploy ke Vercel (alternatif)
Project ini juga menyertakan `vercel.json` sehingga bisa langsung di-import ke [Vercel](https://vercel.com) dengan cara yang sama (hubungkan repo GitHub, build command `npm run build`, output directory `dist`).

### D. Wajib: isi Environment Variables di dashboard Netlify/Vercel
Karena `.env` **tidak di-commit** ke repo (lihat [§18](#18-catatan-keamanan)), Netlify/Vercel tidak otomatis tahu kredensial Firebase & branding Anda — build akan tetap sukses tapi aplikasinya jadi Mode Lokal (Firebase kosong) kalau langkah ini dilewati.

1. Buka dashboard situs Anda → **Site settings → Environment variables** (Netlify) atau **Settings → Environment Variables** (Vercel).
2. Tambahkan ke-13 variabel yang sama seperti di `.env.example`: `VITE_APP_TITLE`, `VITE_APP_SHORT_NAME`, `VITE_APP_DESCRIPTION`, `VITE_APP_ID`, `VITE_THEME_COLOR`, `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_DATABASE_URL`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID`, `VITE_SUPER_ADMIN_EMAIL`.
3. Trigger ulang deploy (redeploy) supaya nilai barunya ikut ke-build.

> 💡 Kalau memang mau instance ini tetap Mode Lokal / biar Setup Wizard yang mengisi Firebase (skenario [§5.B](#5b-untuk-perusahaan-lain-setup-white-label-tanpa-edit-kode)), lewati langkah ini dengan sengaja — itu memang caranya.

---

## 15. Install sebagai Aplikasi (PWA) & Membuat APK Android

### A. Install langsung dari browser (tanpa APK)
Karena project ini sudah dikonfigurasi sebagai **PWA** lengkap (manifest + service worker + ikon), begitu sudah di-deploy:
- **Android (Chrome)** — buka situsnya, ketuk menu titik tiga → **"Install app"** / **"Add to Home screen"**.
- **Desktop (Chrome/Edge)** — ikon install akan muncul di address bar.
- **iOS (Safari)** — tombol Share → **"Add to Home Screen"**.

Setelah diinstall, aplikasi berjalan fullscreen tanpa address bar, punya ikon sendiri, dan tetap bisa dibuka offline (berkat service worker + cache yang sudah dijelaskan di [§11](#11-mode-offline--sinkronisasi-otomatis)).

### B. Membuat file .apk (otomatis lewat GitHub Actions)
Project ini sudah dikonfigurasi dengan **Capacitor** + 3 workflow GitHub Actions yang membungkus hasil build web jadi APK/AAB Android secara otomatis — **tidak perlu tools eksternal** seperti PWABuilder, dan tidak perlu Android Studio/terminal lokal.

**Prasyarat sekali di awal** — isi 13 Secrets `VITE_*` (branding + Firebase, lihat `.env.example`) di **Settings → Secrets and variables → Actions**. Tanpa ini, step "Buat file .env dari GitHub Secrets" di kedua workflow di bawah akan menghasilkan `.env` kosong dan APK-nya jadi Mode Lokal.

**B.1 — Build APK debug** (`android-build.yml`, untuk instalasi manual/internal testing)
1. **Push ke branch `main`** (atau buka tab **Actions** → pilih workflow **"Build Android APK"** → **Run workflow** untuk memicu manual).
2. Workflow otomatis: generate `.env` dari Secrets → terapkan branding (Package ID & nama) ke project Android → build web app → sync platform Android → **build APK debug** → jalankan sekali di emulator untuk cek ada crash atau tidak.
3. Setelah selesai (beberapa menit), buka run tersebut, scroll ke **Artifacts**, unduh **`gwg-superapp-debug-apk`** — file `.apk` siap diinstall langsung di HP Android (aktifkan dulu "Install dari sumber tidak dikenal" di pengaturan HP).
4. Artifact **`crash-log`**, **`network-log`**, dan **`full-log`** juga ikut diunggah — berguna untuk debug kalau APK-nya nge-hang/crash saat pertama dibuka.

**B.2 — Build APK/AAB release, sudah ditandatangani** (untuk rilis sungguhan / upload ke Play Store)
1. **Sekali saja** — buat dulu secret `SECRETS_WRITE_TOKEN` (fine-grained PAT dengan izin **Secrets: read/write** pada repo ini), lalu jalankan workflow **"Generate Release Keystore"** (tab Actions → Run workflow). Sejak audit keamanan 28 Sep 2026, workflow **tidak lagi mencetak password ke ringkasan atau mengunggah keystore sebagai artifact** (repo publik); kuncinya langsung disimpan sebagai 4 Secrets: `RELEASE_KEYSTORE_BASE64`, `RELEASE_KEYSTORE_PASSWORD`, `RELEASE_KEY_ALIAS`, `RELEASE_KEY_PASSWORD`. Workflow menolak menimpa keystore yang sudah ada. **Cadangkan keystore & password di tempat aman sendiri** — setelah tersimpan sebagai Secret, nilainya tidak bisa dibaca kembali dari GitHub. **Jangan jalankan ulang** kalau sudah pernah rilis ke pengguna — keystore baru = HP lama tidak bisa update, harus uninstall dulu.
2. Setelah 4 Secrets itu tersimpan, jalankan workflow **"Build Signed Release APK/AAB"** (`release-build.yml`) lewat tab Actions → Run workflow (bisa isi `versionName` opsional, mis. `1.1.0`).
3. Workflow otomatis cek kelengkapan 4 Secret keystore → generate `.env` dari Secrets → terapkan branding → build web → decode keystore → verifikasi password/alias cocok → **build APK + AAB signed**.
4. Unduh dari **Artifacts**: `gwg-superapp-release-apk` (siap install manual) dan `gwg-superapp-release-aab` (format yang diwajibkan Play Console untuk submit ke Play Store).

> 💡 Ingin Package ID/nama APK yang berbeda dari `com.gwg.superapp`? Isi Secrets `VITE_APP_ID` dan `VITE_APP_SHORT_NAME` — lihat [§5.B](#5b-untuk-perusahaan-lain-setup-white-label-tanpa-edit-kode) langkah 5.
>
> ⚠️ Kalau suatu saat perlu mengedit isi file `.github/workflows/*.yml` langsung lewat editor web GitHub (mis. dari HP), cek ulang indentasi sebelum commit — editor web kadang auto-indent baris yang di-paste, dan YAML sangat sensitif terhadap ini (lihat [§17](#17-tips--troubleshooting)).

---

## 16. Struktur Proyek

```
Proyek-gwg-main/
├── index.html                     # Entry point HTML (judul/theme-color dari .env saat build)
├── .env.example                    # Template 13 variabel yang dikenali (nilai asli TIDAK di-commit, lihat §18)
├── .gitignore                      # Mengecualikan .env, node_modules, build output, keystore dari git
├── package.json                    # Dependency & script (dev/build/preview)
├── vite.config.js                  # Konfigurasi Vite + vite-plugin-pwa (manifest, service worker)
├── netlify.toml                    # Konfigurasi build & redirect untuk Netlify
├── vercel.json                     # Konfigurasi alternatif untuk Vercel
├── capacitor.config.json           # Konfigurasi APK Android (di-generate ulang dari .env saat CI build)
├── firebase-rules/                 # Versi-versi Firebase Realtime Database Rules (lihat §21)
├── tests/                          # Tes otomatis Node (`npm test`, lihat §20)
├── tools/bench-kontrol/            # Skrip pengukur kinerja Tab Kontrol (butuh komputer + Node 20+, bukan untuk HP)
├── CHANGES-*.md, AUDIT-*.md, RANCANGAN-double-entry.md, ARSITEKTUR.md   # Catatan perubahan, audit & rancangan (lihat §21)
├── PANDUAN-PENGGUNAAN.md           # Panduan pakai aplikasi sehari-hari (setup awal + tiap fitur, non-teknis)
├── PANDUAN-SETUP-WHITE-LABEL.md    # Panduan lengkap + FAQ untuk perusahaan lain (pelengkap §5.B)
├── .github/workflows/
│   ├── android-build.yml           # CI: build APK Android debug otomatis (lihat §15.B.1)
│   ├── generate-keystore.yml       # CI: generate keystore signing release, jalankan sekali saja (§15.B.2)
│   ├── release-build.yml           # CI: build APK+AAB release yang sudah ditandatangani (§15.B.2)
│   └── tests.yml                   # CI: jalankan `npm test` (Node 22) tiap push ke main & pull request
├── src/
│   ├── main.jsx                    # Bootstrap React + registrasi service worker (registerSW)
│   ├── App.jsx                     # Layout utama, header, menu, routing antar tab
│   ├── config/
│   │   ├── appConfig.js            # Baca/tulis konfigurasi white label (localStorage)
│   │   ├── superAdmin.js           # Resolusi akun Super Admin (dari appConfig)
│   │   └── dbEmpty.js              # Skema database kosong (struktur awal Firebase)
│   ├── features/setup/
│   │   └── SetupWizard.jsx         # Wizard 4 langkah: Branding → Firebase → Super Admin → Selesai
│   ├── features/                   # Satu folder per tab/menu utama
│   │   ├── dashboard/  kontrol/  rekap/  toko/  rute/   # dashboard/PerhatianToko.jsx = kartu "Perlu Perhatian"; dashboard/TokoTerlewat.jsx = kartu "Toko Terlewat di Rute"
│   │   ├── wilayah/  produk/  pengguna/
│   │   ├── lisensi/PanelLisensi.jsx # Panel saklar lisensi (hanya Super Admin, §6.10)
│   │   └── bagihasil/
│   │       ├── TabBagiHasil.jsx     # Sub-nav + Bagi Hasil & Laporan Laba Rugi (SHU)
│   │       ├── NeracaKeuangan.jsx   # Ringkasan Rasio, Kas Opname, Stock Opname, Amortisasi Aset
│   │       └── LaporanPajak.jsx     # Simulasi pajak UMKM Non-PKP vs PKP (Coretax)
│   ├── hooks/
│   │   ├── useDB.js                # Sinkronisasi Firebase + cache lokal + antrean offline
│   │   ├── useAnalytics.js         # Kalkulasi revenue/rekap/statistik (dipakai Dashboard & Rekap)
│   │   ├── usePersistedState.js    # Filter/pencarian yang tersimpan otomatis lintas refresh
│   │   ├── useFirebaseConnected.js # Membaca status koneksi Firebase (`.info/connected`) untuk indikator sinkron
│   │   ├── usePresence.js          # Status pengguna Aktif/Diam (heartbeat saat tab terlihat & ada interaksi)
│   │   ├── useOnlineStatus.js      # Status jaringan perangkat
│   │   ├── useLisensi.js           # Membaca `_license` (tampilan banner & mode baca-saja; penegaknya Firebase Rules v32)
│   │   ├── useAppResumeReload.js   # Penyegaran saat aplikasi kembali ke latar depan
│   │   └── useAuth.js              # Login Google & penentuan role
│   ├── firebase/
│   │   ├── config.js               # Baca kredensial Firebase (dari appConfig/.env)
│   │   └── init.js                 # Inisialisasi Firebase App/Auth/Database
│   ├── lib/                        # Helper murni: format, export (Excel/PDF/JPG), import, dsb
│   │   ├── neracaHelpers.js        # Kalkulasi Neraca Keuangan: amortisasi, stok sistem, saldo kas, hutang/piutang, nilai persediaan, HPP, kunci periode
│   │   ├── akuntansiHelpers.js     # Inti pembukuan berpasangan: daftar akun, validasi jurnal (debit = kredit), entry & pembalik (§19)
│   │   ├── offlineStore.js         # Cache IndexedDB + antrean tulis offline (drainQueue jendela-paralel)
│   │   ├── syncStatus.js           # Logika murni status gabungan ikon sinkronisasi
│   │   ├── kontrolFilter.js        # Urutan & teks ternormalisasi Tab Kontrol (dihitung sekali per perubahan data)
│   │   ├── tagihanLamaHelpers.js   # Perhitungan tagihan lama
│   │   ├── analitikToko.js         # Peringatan Dashboard: toko terlambat dikontrol & perkiraan stok habis (fungsi murni)
│   │   ├── analitikConfig.js       # Baca/tulis ambang kartu "Perlu Perhatian" di Firebase (+ cache lokal)
│   │   ├── presenceHelpers.js      # Logika murni status Aktif/Diam
│   │   ├── tokoTerlewat.js         # Deteksi toko terlewat berbasis siklus wilayah (fungsi murni, §6.1)
│   │   ├── lisensi.js              # Logika murni status & penyusunan data lisensi (§6.10)
│   │   ├── sembunyikanSuperAdmin.js # Menyaring akun Super Admin dari daftar yang tampil (§6.9)
│   │   ├── remoteConfig.js         # Branding & email Super Admin tersentral lewat Firebase
│   │   └── backupRestore.js, googleDrive.js, exportUtils.js, importUtils.js, dataHelpers.js, tableUtils.js, format.js, fileSave.js, diagLog.js
│   ├── theme/
│   │   ├── tokens.js                # Palet warna (dari brand config, fallback hijau/emas GWG)
│   │   └── logo.js                  # Logo bawaan (base64, fallback kalau belum upload logo custom)
│   └── components/                 # Komponen UI reusable (Table, Modal, StatCard, FilterBar, SyncIndicator, ErrorBoundary, LoginPage, dst)
└── public/
    ├── logo.png                    # Logo default + ikon PWA (public/icons/*) — GANTI MANUAL untuk white-label, lihat §5.B Langkah 6
    ├── icons/                      # Ikon PWA (192px, 512px, apple-touch-icon) — GANTI MANUAL juga
    └── restore-tool.html           # Alat pemulihan darurat manual (di luar app utama, minta tempel config Firebase sendiri — white-label safe)
```

> Aplikasi disusun **modular per fitur** (satu folder per tab di `src/features/`) supaya mudah ditelusuri per area bisnis tanpa harus menggulir satu file raksasa. Logika sinkronisasi/state global dipusatkan di `src/hooks/useDB.js`, sementara identitas/branding dipisah total ke `src/config/appConfig.js` — inilah yang memungkinkan aplikasi yang sama dipakai banyak perusahaan tanpa fork kode (lihat [§5.B](#5b-untuk-perusahaan-lain-setup-white-label-tanpa-edit-kode)).

---

## 17. Tips & Troubleshooting

- **Dropdown Toko kosong saat isi Kontrol?** Pastikan toko berstatus **Aktif** atau **Baru** (toko Non-Aktif sengaja disembunyikan dari dropdown kontrol).
- **Stok toko terasa tidak sesuai?** Stok dihitung otomatis dari entri Kontrol **terakhir** + Penyesuaian Stok sesudahnya. Gunakan menu **Update Stok** di panel "Daftar Stok Produk per Toko" untuk koreksi manual (stok opname).
- **Sales tidak bisa lihat wilayah lain?** Itu memang disengaja — atur "Wilayah Tugas" di tab Pengguna jika ingin membuka akses ke wilayah lain, atau kosongkan untuk memberi akses semua wilayah.
- **Toko baru tidak kunjung jadi "Aktif"?** Status "Baru" otomatis berubah "Aktif" setelah **30 hari** sejak Tanggal Masuk — proses ini berjalan otomatis sekali saat aplikasi dimuat.
- **Muncul peringatan stok toko tidak dihitung ulang ("dilewati")?** Kontrol terakhir toko itu ada di tahun yang belum dimuat/terarsip, sehingga stok sengaja **tidak ditulis** agar tidak tertimpa 0. Buka **Cadangan/Admin → Muat Data Tahun Lama**, lalu ulangi aksinya (lihat `CHANGES-fix-stok-riwayat-kontrol.md`).
- **Ikon sinkron kuning/merah atau angka tidak turun?** Ketuk ikonnya — pesan di dalamnya menjelaskan status (offline, putus, macet, atau ditolak Rules). Untuk "macet", catat pesan "Kendala terakhir" sebelum melapor.
- **Muncul nama wilayah/rute/toko dobel di filter?** Lihat [Pencegahan Data Duplikat](#9-pencegahan-data-duplikat) — gunakan tombol "Gabungkan Duplikat" di tab Master Wilayah.
- **Tidak sengaja reset/hapus data penting?** Buka menu ☰ → **Backup & Restore**, pilih snapshot sebelum kejadian, klik Restore.
- **Butuh menaikkan role sendiri tapi tidak ada Admin lagi?** Sistem punya jalur darurat otomatis — login saja, Anda akan sementara diberi akses Admin untuk memperbaikinya.
- **Header menunjukkan "📴 Offline" terus padahal sinyal ada?** Cek indikator "N menunggu" — kalau angkanya tidak turun setelah beberapa menit, coba muat ulang halaman; antrean akan otomatis disapu ulang saat app dibuka.
- **PWABuilder menampilkan skor Service Worker rendah padahal sudah di-install di Chrome?** Itu biasanya cache/delay dari crawler PWABuilder, bukan masalah nyata — patokan paling akurat adalah apakah Chrome sungguhan menawarkan "Install app".
- **Deploy Netlify sukses tapi PWA tidak terdeteksi?** Cek **Deploy file browser** di dashboard Netlify — pastikan ada file `manifest.webmanifest` dan `sw.js`. Kalau tidak ada, berarti build tidak dijalankan lewat `npm run build` (misalnya karena drag-drop folder source mentah, bukan hasil `dist/`).
- **Build APK gagal / workflow "hilang" satu step setelah diedit lewat HP?** Editor web GitHub kadang auto-indent baris yang di-paste, dan file `.github/workflows/*.yml` sangat sensitif terhadap indentasi (YAML) — satu step bisa "tertelan" jadi bagian dari script step sebelumnya tanpa terlihat errornya langsung. Kalau baru saja edit file workflow manual, cek ulang indentasi `- name:` sejajar dengan step lain di sekitarnya sebelum commit.
- **APK/situs ter-build tapi login Firebase gagal / masuk Mode Lokal terus padahal harusnya Mode Cloud?** Berarti Secrets (GitHub Actions) atau Environment Variables (Netlify/Vercel) `VITE_FIREBASE_*` belum terisi di tempat build-nya — lihat [§14.D](#d-wajib-isi-environment-variables-di-dashboard-netlifyvercel) atau [§15.B](#b-membuat-file-apk-otomatis-lewat-github-actions).

---

## 18. Catatan Keamanan

- Semua fungsi tulis data (`addRecord`, `updateRecord`, `deleteRecord`, `save`, `resetDB`) diblokir secara terpusat untuk role **Viewer** — bukan hanya disembunyikan di tampilan, sehingga tidak bisa "ditembus" lewat tab mana pun.
- Akun **Super Admin** ditentukan lewat `VITE_SUPER_ADMIN_EMAIL` (Secrets/environment variable) atau Setup Wizard, **bukan** ditulis permanen di source code — ini yang memungkinkan tiap instance white-label punya Super Admin sendiri tanpa fork kode. Begitu ditentukan, email itu tidak bisa direbut, diubah, atau dihapus lewat antarmuka aplikasi oleh siapa pun.
- Sistem tidak akan pernah membiarkan jumlah Admin turun ke nol lewat tab Pengguna (baik lewat hapus maupun ubah role), untuk mencegah aplikasi terkunci total dari akses admin.
- **Kredensial Firebase & email Super Admin tidak di-commit ke repo** (file `.env` masuk `.gitignore`, hanya `.env.example` berisi template kosong yang di-commit). Untuk build otomatis (GitHub Actions), nilainya disimpan sebagai **GitHub Secrets** dan digenerate jadi `.env` sekali pakai di awal tiap run — lihat [§15.B](#b-membuat-file-apk-otomatis-lewat-github-actions). Untuk deploy Netlify/Vercel, nilainya diisi manual di Environment Variables dashboard masing-masing — lihat [§14.D](#d-wajib-isi-environment-variables-di-dashboard-netlifyvercel).
- Firebase Realtime Database Rules mensyaratkan `auth != null` + email terverifikasi + role tertentu (Admin/Manajer/Sales sesuai node) di **semua** path data — bukan cuma disembunyikan di tampilan aplikasi, jadi akses langsung ke database pun tetap tertolak tanpa login yang sesuai.
- Email yang dihapus Admin masuk daftar blokir sehingga tidak otomatis mendaftar ulang — mencegah akun bekas karyawan/mitra login kembali tanpa sepengetahuan Admin.
- Proses arsip ke Google Drive selalu **upload dulu → dapat file ID sukses → baru hapus dari database aktif**, sehingga tidak ada risiko kehilangan data walau koneksi terputus di tengah proses.
- Perubahan data offline disimpan di antrean lokal (IndexedDB) yang **tidak menumpuk versi lama** — hanya versi terakhir per data yang dikirim, mencegah data usang menimpa data terbaru saat kembali online.
- Data finansial di sub-tab **Neraca Keuangan** (`kasTransaksi`, `asetAmortisasi`, `stockOpname`, `hutangPiutang`, `distribusiLog`, `tutupBuku`, `gudangTransaksi`) memakai izin Firebase Rules yang **sama ketatnya dengan `bagiHasilConfig`** — hanya role Admin & Manajer yang bisa baca/tulis, Sales & Viewer tidak bisa mengaksesnya sama sekali (baik dari tampilan maupun langsung ke database).

- **Audit keamanan 28 Sep 2026** (`CHANGES-audit-keamanan-28sep2026.md`):
  - Semua teks yang masuk ke HTML cetak/ekspor di-escape (anti-XSS); ekspor CSV memberi awalan `'` pada teks bebas yang diawali `= + - @` (anti CSV injection).
  - Rules v13: Sales hanya boleh membuat entry `jurnalUmum` yang seimbang, 2–6 baris, dengan `createdBy` = emailnya sendiri, akun terbatas pada daftar putih, dan wilayah sesuai wilayah tugasnya. Klaim pertama `_config/superAdminEmail` dan Admin pertama hanya untuk email Super Admin.
  - **Keterbatasan yang diketahui:** Rules tidak bisa menghitung ulang nominal dari data produk, sehingga Sales masih bisa memposting entry yang *seimbang tetapi bernominal salah* untuk wilayahnya sendiri. Pencegah penuh butuh rekonsiliasi di sisi Admin atau Cloud Function.
  - **Instalasi BARU wajib** mengganti kedua placeholder `__SUPER_ADMIN_EMAIL__` di file Rules dengan email Super Admin sebelum Publish; jika lupa, bootstrap gagal tertutup (tidak ada yang bisa mengklaim). Database yang sudah berjalan tidak terpengaruh.

---

## 19. Akuntansi Jurnal (Double-Entry)

Selain perhitungan Neraca/Bagi Hasil yang lama, aplikasi memiliki lapisan **pembukuan berpasangan** yang dibangun bertahap (Fase 1–9, rincian di `CHANGES-fase*.md`, rancangan di `RANCANGAN-double-entry.md`, audit integrasi di `AUDIT-integrasi-neraca-bagihasil-pajak.md`).

- **Jurnal Umum** (`jurnalUmum`) + **Daftar Akun** (`daftarAkun`) + **Saldo Akun Bulanan** (`saldoAkunBulanan`). Setiap entry divalidasi: minimal 2 baris, tidak ada nilai negatif, dan **total debit = total kredit**; entry yang tidak seimbang ditolak.
- Entry **tidak dihapus** saat diedit/dibatalkan — dibuat entry pembalik (audit trail), sehingga jurnal tumbuh lebih cepat daripada jumlah transaksi.
- Titik yang memposting otomatis: Kas, Kontrol/Penjualan, Aset & Amortisasi, Hutang/Piutang, Dana Cadangan, serta pada **Tutup Buku**: akrual Beban Usaha dan pengakuan Kewajiban Bagi Hasil (Fase 9).
- **Status saat ini:** Laporan Neraca yang lama **masih menjadi sumber utama** (Laba Ditahan masih angka sisa, lihat [§6.8.2](#682-neraca-keuangan-lengkap)). Neraca versi Jurnal tampil sebagai kartu perbandingan (collapsed) di sub-tab Laporan Neraca untuk verifikasi. Selisih antara keduanya berarti ada yang perlu diperiksa sebelum migrasi penuh.
- Pendapatan memakai **historical cost**; kategori Kas "Biaya Operasional" melunasi `2140 Hutang Beban Usaha` (bukan mendebit beban langsung) agar tidak terhitung dua kali.
- **Ekspor Penuh** dari menu ☰ menyertakan semua tahun beserta jurnal.
- Backup harian menyimpan salinan penuh database (10 terakhir), sehingga pertumbuhan jurnal ikut terkalikan di kuota RTDB — lihat `CHANGES-optimasi-ukuran-rtdb.md`.

---

## 20. Pengujian Otomatis (Tests)

```bash
npm test      # node --import ./tests/register.mjs --test tests/*.test.mjs  (butuh Node 22)
```

- Tanpa dependensi tambahan. Dijalankan otomatis oleh GitHub Actions (`tests.yml`) tiap push ke `main` dan pull request.
- Cakupan di `tests/`: akuntansi/jurnal, Rules (sintaks, tutup buku, persetujuan, hapus kontrol, hapus penjualan luar, lisensi v32), lisensi, toko terlewat, penyembunyian Super Admin, antrean kirim offline, status sinkron, presence, stok riwayat, tagihan lama, filter Kontrol, urutan natural, utilitas tabel, ekspor.
- Tes Rules memeriksa logika terhadap file di `firebase-rules/`, **bukan** terhadap RTDB sungguhan; perilaku antrean/sinkron juga belum diuji di perangkat asli (lihat bagian "Belum diuji" di tiap `CHANGES-*.md`).

---

## 21. Firebase Rules & Dokumen Pendukung

**Firebase Rules** — folder `firebase-rules/` berisi versi bertahap (v10 → v14, v17, lalu v18). File terbaru di repo: `database_rules_v32_lisensi.json` (= v31 + saklar lisensi; **opsional**, lihat §6.10 dan `CHANGES-lisensi-sembunyi-superadmin-toko-terlewat.md`). Versi **wajib** terakhir untuk fitur lain tetap v31 (`database_rules_v31_izin_rusak_sales.json`); v32 hanya perlu dipublikasikan bila Saklar Lisensi dipakai. Kartu "Toko Terlewat" dan penyembunyian Super Admin **tidak** membutuhkan Rules baru. Seperti v31, ganti kedua placeholder `__SUPER_ADMIN_EMAIL__` sebelum Publish. Riwayat v18: `database_rules_v18_analitik_toko.json` (= v17 + node `_config/analitikToko`: baca semua pengguna login, tulis Admin/Manajer, nilai dibatasi). **Publikasikan v18 sebelum memakai pengaturan kartu "Perlu Perhatian"**; tanpa itu kartu tetap jalan dengan nilai bawaan, hanya penyimpanan pengaturannya yang ditolak. Rules aktif di Firebase Console **harus dicek manual** agar sesuai versi yang diharapkan kode; sebagian catatan perubahan mewajibkan publish Rules baru *sebelum* deploy kode.

**Dokumen pendukung:**

| Dokumen | Isi |
|---|---|
| `PANDUAN-PENGGUNAAN.md` | Panduan pakai harian (non-teknis) |
| `PANDUAN-SETUP-WHITE-LABEL.md` | Setup untuk perusahaan lain + FAQ |
| `SETUP-CAPACITOR.md` | Setup pembungkus Android |
| `ARSITEKTUR.md` | Gambaran arsitektur |
| `RANCANGAN-double-entry.md`, `AUDIT-integrasi-neraca-bagihasil-pajak.md` | Rancangan & audit pembukuan berpasangan |
| `CHANGES-*.md` | Catatan tiap perubahan (masalah, penyebab, perbaikan, yang belum teruji) |
| `RINGKASAN-PERUBAHAN.md` | Ringkasan optimasi awal (Agustus 2026) |

---

*Dokumen ini dibuat berdasarkan struktur & logika kode di `src/`. Jika ada fitur baru yang ditambahkan ke aplikasi, perbarui juga bagian terkait di README ini.*
