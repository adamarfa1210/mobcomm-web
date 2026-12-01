# Product Overview — ERP Mobcomm

**Updated:** 2026-12-01  
**Status:** V1 Live Deployed (`M0`–`M8` & `R0`–`R8` Selesai & Live di VM `112`; Profile CMS diarahkan ke `/coming-soon`)

## 1. Vision & Purpose
**ERP Mobcomm** adalah platform manajemen internal dan Headless CMS untuk **Lab Mobile Communication**, menggunakan arsitektur **1 Backend + 2 Frontend** (Portal ERP Internal sebagai fokus V1, serta Web Profil Publik Lab pada fase berikutnya). Deployment V1 berjalan berbasis Docker Compose (`postgres`, `api`, `erp`, `nginx`, `cloudflared` tunnel) dengan pembaruan antarmuka *realtime* melalui SSE (`/api/events`).

## 2. Target Users & Model Hak Akses (2 Lapisan + Master Divisi)
Sistem memisahkan struktur **Kepengurusan Lab** (`Master Jabatan` + `Master Divisi Kepengurusan`) dari **Kepanitiaan Proker** (`Role Proker`):
1. **Lapisan Kepengurusan (`Master Jabatan` & `Master Divisi`, CRUD di `/settings`):** Jabatan struktural lab dikelompokkan dalam 3 kategori (`INTI`, `KEPALA_DIVISI`, `STAFF_DIVISI`), dengan jabatan bawaan: `Admin`, `Koordinator Lab`, `Wakil Koordinator`, `Sekretaris Lab`, `Bendahara Lab`, `Kepala Divisi`, dan `Staff Divisi`. Tiap Jabatan dikonfigurasi hak aksesnya (`CRUD Penuh`, `View Only`, `Tidak Diizinkan / Sembunyikan Sidebar`, akses sidebar `/settings` via `settings.access`, serta izin `Manager` penyedia Proker). Kategori `KEPALA_DIVISI` dan `STAFF_DIVISI` terhubung dengan **`Master Divisi`** (`lab_divisions`: `Riset & Teknologi`, `Praktikum`, `Media & Publikasi`).
2. **Lapisan Kepanitiaan Proker (`Role Proker`):** Berlaku khusus di dalam setiap Program Kerja, terdiri dari `Penanggung Jawab` (Ketua Pelaksana), `Inti`, `Kepala Divisi`, dan `Staff Divisi`.

## 3. Core Scope (In-Scope V1)
- **Akun, Keamanan & Settings (`/settings`):**
  - Wajib login pada seluruh rute portal (`/login` via NIM + Password, `HttpOnly` Cookie + DB Session + Rate Limiter)
  - Import NIM massal (XLSX/CSV & Paste NIM) + pilih Jabatan Default & Divisi Default (opsional), Onboarding 3 tab (`/lengkapi-akun`), Profil Saya (`/profil`), Lupa Password & ACC Reset Password (`/reset-password`), serta **Settings Hak Akses** (`/settings` memakai Sidebar Internal tanpa navbar, subfeature `Akses Settings Sidebar`, `Melihat Status Admin` via `master.asisten_admin`, `Master Jabatan` dengan kategori + *drag-and-drop* `sort_order` + label pengecualian total asisten `exclude_from_count`, dan `Master Divisi` dengan *drag-and-drop* `sort_order`).
- **Operasional ERP:**
  - Dashboard Utama (`/`) — ringkasan eksekutif (total asisten mengecualikan jabatan berlabel `Admin`/`exclude_from_count`), progres proker aktif, dan metrik lab (*UI Kit V2* + `REVISION.md`).
  - Master Asisten (`/asisten`) — kelola asisten berbasis `Jabatan` & `Divisi` (dengan kolom `Divisi`, filter `Semua Divisi`, toggle **`Hide Admin`** default ON untuk role berizin `master.asisten_admin`, serta urutan dinamis mengikuti `sort_order` Jabatan & Divisi dengan `Onboarding` di bawah by `NIM`).
  - Pengajuan Keuangan (`/keuangan/pengajuan`) & Kas Asisten (`/keuangan` — 2 tab `Ringkasan & Arus Kas` dan `Transaksi & Persetujuan`).
  - Program Kerja (`/proker`) — Alur `Manager` (`+ Sediakan Proker`) → `Ketua Pelaksana` (`Lengkapi Proker`), papan Kanban 3 kolom (`Pending`, `On Progress`, `Done`) dengan penugasan task khusus ke **Divisi** (`target_division_id`), pengajuan perubahan status 2 tab (`Deskripsi Progres` + `Lampiran`), serta detail `Panitia | Progress | Calendar | Settings`.
  - Calendar Lab (`/kalender` via adapter kalender backend) & Berita Internal (`/berita`).
- **Konten, Utilitas & Konektor:**
  - Kelola Berita (`/berita/kelola`).
  - Profile CMS (`/cms` — frontend saat ini diarahkan ke `/coming-soon` per `ADR-015`, API `/api/cms` tersedia).
  - Agent MCP Connector (`/mcp` — 22 tools atomic Read + Write non-destruktif dengan Dual-Mode OAuth 2.1 + Personal Bearer Token, `M6`–`M7` selesai & disinkronkan dengan `M8`).
  - Halaman *Fallback Standalone* (`/coming-soon` tanpa sidebar & tanpa navbar) untuk rute/fitur yang masih dalam pengembangan atau ditunda.

## 4. Non-Goals (Out of Scope for V1)
- Leaderboard Poin Keaktifan (dihilangkan)
- Inventaris & Peminjaman Alat Lab (ditunda ke fase berikutnya)
- Jadwal Piket / Praktikum (ditunda ke fase berikutnya)
