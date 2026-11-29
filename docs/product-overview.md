# Product Overview — ERP Mobcomm

**Updated:** 2026-11-29  
**Status:** Ready for Implementation (`M0` — Prototyping UI/UX Selesai)

## 1. Vision & Purpose
**ERP Mobcomm** adalah platform manajemen internal dan Headless CMS untuk **Lab Mobile Communication**, menggunakan arsitektur **1 Backend + 2 Frontend** (Portal ERP Internal sebagai fokus V1, serta Web Profil Publik Lab pada fase berikutnya).

## 2. Target Users & Model Hak Akses (2 Lapisan)
Sistem memisahkan struktur **Kepengurusan Lab** (`Master Jabatan`) dari **Kepanitiaan Proker** (`Role Proker`):
1. **Lapisan Kepengurusan (`Master Jabatan`, CRUD di `/settings`):** Jabatan struktural lab yang fleksibel (contoh bawaan: `Koordinator Lab`, `Wakil Koordinator`, `Sekretaris Lab`, `Bendahara Lab`, `Kepala Divisi`, `Asisten Divisi`). Tiap Jabatan dikonfigurasi hak aksesnya (`CRUD Penuh`, `View Only`, `Tidak Diizinkan / Sembunyikan Sidebar`, serta izin `Manager` penyedia Proker).
2. **Lapisan Kepanitiaan Proker (`Role Proker`):** Berlaku khusus di dalam setiap Program Kerja, terdiri dari `Penanggung Jawab` (Ketua Pelaksana), `Inti`, `Kepala Divisi`, dan `Staff Divisi`.

## 3. Core Scope (In-Scope V1)
- **Akun, Keamanan & Settings (`/settings`):**
  - Login berbasis NIM + Password (`HttpOnly` Cookie + DB Session + Rate Limiter)
  - Import NIM massal (XLSX/CSV & Paste NIM) + pilih Jabatan Default, Onboarding 3 tab (`/lengkapi-akun`), Profil Saya (`/profil`), Lupa Password & ACC Reset Password (`/reset-password`), serta **Settings Hak Akses** (`/settings` memakai Sidebar Internal tanpa navbar & aturan *accordion* → Jabatan/Role → Dropdown).
- **Operasional ERP:**
  - Dashboard Utama (`/`) — *style* final UI Kit V2, detail konten dikonfirmasi saat `M5`.
  - Master Asisten (`/asisten`) — kelola asisten berbasis Jabatan.
  - Pengajuan Keuangan (`/keuangan/pengajuan`) & Kas Asisten (`/keuangan` — 2 tab `Ringkasan & Arus Kas` dan `Transaksi & Persetujuan`).
  - Program Kerja (`/proker`) — Alur `Manager` (`+ Sediakan Proker`) → `Ketua Pelaksana` (`Lengkapi Proker`), papan Kanban 3 kolom (`Pending`, `On Progress`, `Done`) dengan penugasan task khusus ke **Divisi** (`target_division_id`), pengajuan perubahan status 2 tab (`Deskripsi Progres` + `Lampiran`), serta detail `Panitia | Progress | Calendar | Settings`.
  - Calendar Lab (`/kalender` via Google Calendar API) & Berita Internal (`/berita`).
- **Konten, Utilitas & Konektor:**
  - Profile CMS (`/cms`) & Kelola Berita (`/berita/kelola`).
  - Agent MCP Connector (`/mcp`).
  - Halaman *Fallback Standalone* (`/coming-soon` tanpa sidebar & tanpa navbar) untuk rute/fitur yang masih dalam pengembangan atau ditunda selama proses coding.

## 4. Non-Goals (Out of Scope for V1)
- Leaderboard Poin Keaktifan (dihilangkan)
- Inventaris & Peminjaman Alat Lab (ditunda ke fase berikutnya)
- Jadwal Piket / Praktikum (ditunda ke fase berikutnya)
