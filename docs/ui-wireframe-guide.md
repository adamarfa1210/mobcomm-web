# UI/UX Wireframe & Design System V2 Guide — ERP Mobcomm

**Updated:** 2026-11-30  
**Wireframe File:** [docs/screens/erp-mobcomm-wireframe.figcraft](./screens/erp-mobcomm-wireframe.figcraft)  
**Target Figcraft Page:** `desain frotnend` (id `4294968689`)  
**UI Kit Reference Page:** `UI Kit V2 — NeoDB Cansaas (Studio Grade)` (id `4294967613`)

---

## 1. Design System V2 Tokens (`UI Kit V2`)
* **Canvas & Surfaces:** Outer background `#ECEEF2`, App Shell `#F4F5F6`, Workspace & Card `#FFFFFF`, Subtle surface `#F8F9FA`.
* **Borders:** `#E5E7EB` (default), `#EAECF0` (row divider), `#D1D5DB` (input border).
* **Typography (`Inter`):** Primary `#111827`, Secondary `#4B5563`, Muted `#6B7280` / `#9CA3AF`.
* **Interactive & Accents:** Primary dark CTA `#1E242B`, Active focus/link blue `#2563EB` (`#EFF6FF` tint), Success `#15803D` (`#ECFDF5`), Warning `#B45309` (`#FEF3C7`), Danger `#DC2626` (`#FEF2F2`).
* **Modals (`SM_Grad` Soft-Header):** Top `148px` linear gradient `#E6E9F8 -> #EFF1FB -> #FAFBFD -> #FFFFFF`, `cornerRadius: 20`.
* **Iconography:** Ikon vektor Lucide stroke `1.5px–1.8px`. **Dilarang memakai emoji.**

## 2. Official Brand Assets (Transparent PNG)
* Logo Mobile Comm Lab: [docs/screens/assets/logo-mobcomm.png](./screens/assets/logo-mobcomm.png)
* Logo Telkom University: [docs/screens/assets/logo-telkom-university.png](./screens/assets/logo-telkom-university.png)

## 3. Susunan 13 Kolom Fitur (`desain frotnend`)
Aturan penataan kanvas Figcraft: **setiap fitur (Login + item Sidebar) disusun mendatar (`x = col * 1360`, lebar `1280px`)**, sedangkan **seluruh subfeature dan modal disusun menurun ke bawah** di dalam kolom fiturnya.

| Col | `x` | Fitur | Daftar Screen Menurun (Atas → Bawah) | Status Review |
| :---: | :---: | :--- | :--- | :--- |
| **01** | `0` | **Login & Onboarding** | `01. Login` (tanpa badge biru `Internal Portal`) → `02A. Lengkapi Akun — Data diri` → `02B. Kontak` → `02C. Ubah Password` (tab teks kontras tanpa cardbox, input 1 kolom, CTA rata kanan `Lanjut`/`Simpan`) → `15A. Modal Ajukan Reset Password` (NIM terdeteksi otomatis, hanya alasan reset) | **Selesai (Final)** |
| **02** | `1360` | **Dashboard** | `05. Dashboard Utama (/)` *(Progres Proker Aktif menyembunyikan proker status Paused; style direvisi sesuai `REVISION.md`)* | Style revised (Konten skip) |
| **03** | `2720` | **Data Asisten** | `06. Master Asisten (/asisten)` *(tanpa kolom Role & Divisi, filter Semua Jabatan)* → `15D-A. Modal Import File (XLSX/CSV) + Download Template` → `15D-B. Modal Paste NIM (Import {N} Akun)` → `15H. Modal Kelola Asisten (Dropdown Jabatan & Status + Hapus Akun)` → `15I. Modal Konfirmasi Hapus ("Yakin hapus akun ini?")` | **Selesai (Final, ADR-011)** |
| **04** | `4080` | **Program Kerja** | **Page → Pop-Ups:** `10A` → `15Q` (`Sediakan Proker [Manager]`) → `15C-A` → `15P` (`Tambah Divisi + Warna`) → `15C-B` (`Panitia Nama`) → `10B` → `15K` (`Tambah Task`) → `15G` (`Detail Task`) → `15B-A`/`15B-B` (`Ajukan Status`) → `15L` (`Hapus Task`) → `10C` → `15M`/`15N` (`Divisi Panitia`) → `10D` → `15C-R` (`Ringkasan Task`) → `10E` → `10F-A`/`10F-B` → `15O` (`Hapus Proker`) | **Selesai (Final, ADR-012 & ADR-013)** |
| **05** | `5440` | **Kas Asisten** | `09-A. Ringkasan & Arus Kas` → `09-B. Transaksi & Persetujuan` → `15R` (`+ Catat Kas`) → `15E-A`/`15E-B` (`Detail Transaksi & Bukti Nota`) | E2E Ready (`ADR-013`) |
| **06** | `6800` | **Pengajuan Kas** | `08. Riwayat Pengajuan Keuangan` → `15S` (`+ Ajukan Keuangan` 1-kolom) → `15T` (`Detail Pengajuan`) | E2E Ready (`ADR-013`) |
| **07** | `8160` | **Kalender Lab** | `11. Calendar Lab (/kalender)` → `15U` (`Tambah/Edit Agenda`) → `15V` (`Detail Agenda`) → `15W` (`Hapus Agenda`) | E2E Ready (`ADR-013`) |
| **08** | `9520` | **Berita Internal** | `12. Berita Internal (/berita)` → `15X` (`Baca Artikel Lengkap`) | E2E Ready (`ADR-013`) |
| **09** | `10880` | **Kelola Berita** | `13. Kelola Berita (/berita/kelola)` → `15Y-A`/`15Y-B` (`Tulis/Edit Berita` 2 Tab) → `15Z` (`Hapus Berita`) | E2E Ready (`ADR-013`) |
| **10** | `12240` | **Profile CMS** | `14. Profile CMS (/cms)` → `15F-Crop` (`WebP Cropper 16:9`) | Style revised (Konten skip) |
| **11** | `13600` | **Reset Password** | `04. ACC Reset Password (/reset-password)` *(kolom Jabatan)* → `15AA` (`Konfirmasi ACC Reset`) → `15AB` (`Tolak Pengajuan`) | E2E Ready (`ADR-013`) |
| **12** | `14960` | **Profil Saya** | `03-A. Profil Saya — Biodata` → `03-B. Keamanan & Password` → `15AC` (`Ubah Foto Profil`) | E2E Ready (`ADR-013`) |
| **13** | `16320` | **Settings & RBAC** | Sidebar Internal Tanpa Navbar: `07-A` (`Master Asisten`) → `07-B` (`Master Jabatan`) → `07-C` (`Proker: Manager`) → `07-D` (`Proker: Panitia & Kanban [Role Proker]`) → `07-E` (`Kas, Kalender, Berita`) → `07-F` (`Google Calendar & MCP`) → `15F-MCP` → `15AD` (`Tambah Jabatan`) → `15AE` (`Hapus Jabatan`) → `15AF` (`Revoke Token MCP`) | E2E Ready (`ADR-013`) |
| **14** | `17680` | **Fallback / Coming Soon** | `16. Fallback — Fitur Dalam Pengembangan (/coming-soon)` *(standalone tanpa sidebar & tanpa navbar untuk fitur belum dibuat/non-urgent)* | Selesai (Final) |

## 4. Panduan Melanjutkan di New Conversation
1. Buka file Figcraft [erp-mobcomm-wireframe.figcraft](./screens/erp-mobcomm-wireframe.figcraft) dan share collab bila perlu (`figcraft:open_file`).
2. Gunakan skill `frontend-ui-engineering` / UI/UX best practices dan standar **UI Kit V2** (`4294967613`) untuk setiap revisi layar.
3. Lanjutkan review & perombakan **end-to-end per fitur** mulai dari **Kolom 02 (`05. Dashboard Utama`)**, lalu berurutan hingga **Kolom 13 (`Settings & RBAC`)**, baru masuk implementasi `M0`–`M6`.
4. **Catatan Status Implementasi (`2026-11-30`):** Implementasi `M0`–`M5` dan `R0`–`R8` telah selesai (termasuk penambahan pasca-wireframe sesuai `ADR-017` & `ADR-018`: redirect `/cms` → `/coming-soon`, jabatan `Admin` & kontrol `Akses Settings Sidebar`, serta `Master Divisi` + kolom/filter `Divisi` di `/asisten`). `M6` (MCP Connector) berstatus *deferred*.
