# Open Questions — ERP Mobcomm

**Updated:** 2026-12-01

## Open
*(Belum ada pertanyaan terbuka; seluruh cakupan V1, `M6`–`M8`, `M9`, dan keputusan migrasi `M10` telah disepakati.)*

## Resolved
- [x] **OQ-M10-1 (`M10` — `CADANGAN Rp634.350`):** `CADANGAN Rp634.350` ikut dimasukkan ke `finance_transactions` (`type = 'IN'`, `category = 'Pemasukan'`, `status = 'Approved'`) dengan keterangan baru **`Cadangan`** (`external_ref = 'sheet:master:2026-2027:cadangan'`), sehingga total saldo historis `MASTER` di ERP menjadi **`Rp2.169.436`** (`Rp1.535.086 + Rp634.350`).
- [x] **OQ-M10-2 (`M10` — Relasi Centang `UANG KAS` ke Transaksi Kas):** Untuk impor awal `M10e`, 202 centang historis tetap diimpor ke `assistant_dues_payments` (`transaction_id = NULL`) agar tidak menggandakan saldo `MASTER`. Untuk penggunaan ke depan di UI tab `Iuran Uang Kas`, saat Bendahara mencentang lunas (`is_paid = true`), sistem otomatis mencatat transaksi **`IN`** (`category = 'Kas Asisten'`, `status = 'Approved'`) ke `finance_transactions` yang tertaut via `transaction_id` (dan bila di-uncheck lagi untuk entri yang punya `transaction_id`, transaksi tertaut ikut dibersihkan agar saldo tetap sinkron).
- [x] **OQ-M10-3 (`M10` — Pre-fill Nama `Onboarding` & Bukti Nota):** `full_name` 17 akun `Onboarding` di-*pre-fill* dari `Daftar Asisten 26/27` dengan tetap menjaga `profile_completed = false`; 14 tautan Google Drive historis dicatat sebagai link eksternal pada `proof_url` (tombol buka tautan eksternal), sementara input & preview bukti nota berupa gambar (`.webp`) tetap dipertahankan untuk transaksi baru ke depannya.
- [x] **OQ-022:** Pengurutan dinamis Master Asisten (`Opsi A`: `profile_completed = true` di atas mengikuti `sort_order` Jabatan & Divisi dengan pola per-divisi `Kepala Divisi → Staff Divisi` & tie-breaker `NIM`, `Onboarding` di bawah by `NIM`), fitur *drag-and-drop* `sort_order` untuk `Master Jabatan` & `Master Divisi` di `/settings`, mekanisme label pengecualian total asisten (`exclude_from_count` untuk `Admin`), aturan RBAC `master.asisten_admin` + toggle `Hide Admin` (default ON), serta sinkronisasi 22 tools MCP (`M8`) disetujui, diuji, dan di-deploy live di VM `112` (`ADR-022`).
- [x] **OQ-018:** Penambahan Master Divisi Kepengurusan (`lab_divisions`), pengelompokan `jabatan_positions.category` (`INTI` / `KEPALA_DIVISI` / `STAFF_DIVISI`), pembaruan nama jabatan `Asisten Divisi` → `Staff Divisi`, serta kolom & filter `Divisi` di `/asisten` disetujui dan diimplementasikan (`ADR-018`).
- [x] **OQ-017:** Akses seluruh rute `(portal)` diwajibkan redirect ke `/login`, perbaikan portal modal `SoftModal` ke `document.body`, penambahan jabatan `Admin` + subfeature `Akses Settings Sidebar` (`settings.access`), dan deployment Docker Compose + Cloudflare Tunnel di VM `112` selesai (`ADR-017`).
- [x] **OQ-DASHBOARD-CMS-CONTENT:** Dikonfirmasi user (`2026-11-30`): Dashboard Utama (`05`) dibangun dengan UI/UX best practices (`frontend-ui-engineering`), Design System V2 Figcraft, dan `REVISION.md`; Profile CMS (`14`) diarahkan ke `/coming-soon` karena web profil publik belum ada; `M6` MCP ditunda sampai V1 teruji penuh (`ADR-015`).
- [x] **OQ-UI-REVIEW:** Prototyping UI/UX seluruh **14 kolom** di Figcraft selesai diverifikasi (`ADR-009` s/d `ADR-014`); proyek siap memasuki implementasi **`M0`**.
- [x] **OQ-MASTER-JABATAN:** Skema CRUD **Master Jabatan** (`07-B`, `15AD`, `15AE`) dan sistem *accordion* aturan → Jabatan/Role → Dropdown hak akses di `/settings` telah selesai dirancang (`ADR-013`).
- [x] **OQ-013:** Desain E2E Fitur `05`–`13`, revisi *style* Fitur `02` & `10`, serta alur **`Manager` (`15Q`) → `Ketua Pelaksana` (`15C-A/B`)** pada Fitur `04` disetujui dan terdokumentasi di `ADR-013`.
- [x] **OQ-012:** Feature 04 (`10A`–`10F-B` beserta seluruh pop-up E2E `15C-A/B`, `15K`, `15G`, `15B-A/B`, `15L`, `15M`, `15N`, `15C-R`, `15O`) disetujui final dengan tata letak Page → Pop-Ups (`ADR-012`).
- [x] **OQ-011:** Feature 03 (`06. Master Asisten`, `15D-A` Upload File + Download Template, `15D-B` Paste NIM, `15H` Kelola Asisten dropdown Master Jabatan & Status, dan `15I` Konfirmasi Hapus Akun) disetujui final (`ADR-011`).
- [x] **OQ-001:** Tech stack locked (`Node.js 22 + Hono + Drizzle ORM + PostgreSQL 16 + Next.js App Router + Tailwind CSS v4 + shadcn/ui + Vitest Real-DB E2E`, VPS-first).
- [x] **OQ-002:** Design system awal (`DESIGN-SYSTEM.md` Golden Yellow) disepakati lalu ditingkatkan ke **UI Kit V2 — NeoDB Cansaas (Studio Grade)** (`ADR-009`).
- [x] **OQ-007:** Logo resmi Mobcomm & Telkom University dikonversi berlatar transparan menjadi aset `docs/screens/assets/logo-mobcomm.png` & `logo-telkom-university.png`.
- [x] **OQ-008:** Alur Proker memakai 2 langkah (`/proker` 3-kolom foto cover -> `/proker/[id]` Kanban -> `/proker/[id]/*` sub-navbar `Panitia | Progress | Calendar | Settings`); status `Paused` menyembunyikan task proker dari Dashboard `/`.
- [x] **OQ-009:** Organisasi kanvas Figcraft (`desain frotnend`) memakai susunan **13 kolom fitur mendatar** (sesuai urutan Login + Sidebar) dengan **subfeature & pop-up modal disusun menurun** di bawah tiap fitur.
- [x] **OQ-010:** Feature 01 (`01. Login`, `02A–02C. Lengkapi Akun` 3 tab 1-kolom vertikal CTA rata kanan, dan `15A. Modal Reset Password` tanpa tab/NIM input/info biru) disetujui final.
- [x] **OQ-003:** Wireframe Login di Figcraft disesuaikan ke `ADR-002` & `build-spec.md` §2.1 (NIM + Password, Lupa Password, tanpa OAuth Google/Apple & tanpa Sign Up).
- [x] **OQ-004:** Sidebar & fitur wireframe disesuaikan ke scope V1 `build-spec.md` (tanpa Piket & Mata Praktikum; menyertakan `/reset-password` badge pending, `/keuangan/pengajuan`, `/berita/kelola`, `/profil`, `/settings`).
- [x] **OQ-005:** Screen 7 (`Dashboard`) dan Screen 9 (`SaaS Portal`) digabung menjadi 1 frame Dashboard Utama (`/`) yang terpadu.
- [x] **OQ-006:** Wireframe Figcraft dibuat bergaya **Mid-fi wireframe** (struktur komponen jelas, teks realistis, mengikuti layout shell & aksen minimal dari `DESIGN-SYSTEM.md`) dan mencakup halaman V1 tambahan (`/lengkapi-akun`, `/reset-password`, `/keuangan/pengajuan`, `/settings`, `/profil`, `/berita/kelola`).
- [x] **OQ-ROLE:** Awalnya 7 Roles (`ADR-007`), kemudian **digantikan oleh 2-Lapisan RBAC** (`Master Jabatan` untuk kepengurusan + 4 `Role Proker` untuk kepanitiaan proker) sesuai `ADR-011` & `ADR-013`.
- [x] **OQ-AUTH:** Login uses Opsi 2 (HIPMI NIM flow + `HttpOnly` Cookie + DB Session + Rate Limiter).
- [x] **OQ-PROKER:** Proker uses Jira-style jobdesk management; sub-feature permissions (including progress approval) configured in `/settings`; Leaderboard removed.
- [x] **OQ-CALENDAR:** Official Lab Google Calendar configured dynamically in `/settings` (replaceable per period without code changes).
