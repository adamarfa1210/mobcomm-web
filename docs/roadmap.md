# Roadmap — ERP Mobcomm

**Updated:** 2026-12-04

## UI/UX Wireframe & Feature Status (Pre-M0 Selesai)
Prototyping UI/UX di [docs/screens/erp-mobcomm-wireframe.figcraft](./screens/erp-mobcomm-wireframe.figcraft) (page `desain frotnend`, standar `UI Kit V2 — NeoDB Cansaas`) **telah selesai** dengan **14 kolom** (`01`–`13` fitur ERP + `14` halaman *Fallback / Under Development*). Detail isi konten `02 · Dashboard Utama` dan `10 · Profile CMS` akan dikonfirmasi/difinalisasi kembali saat memasuki implementasi `M5` dan `M4d`.

| Kolom Fitur | Scope | Status | Detail |
| :--- | :--- | :--- | :--- |
| `01 · Login & Onboarding` | `/login`, `/lengkapi-akun` (3 tab), Modal Reset Password | `finalized` | Sesuai `ADR-009` (`01`, `02A`–`02C`, `15A`) |
| `02 · Dashboard Utama` | `/` (`05`) | `implemented (M5/R2)` | Diimplementasikan sesuai *style* `REVISION.md` dan UI Kit V2 (`ADR-015`) |
| `03 · Data Asisten` | `/asisten` (`06`), `15D-A`/`15D-B` Import NIM, `15H` Kelola Asisten, `15I` Konfirmasi Hapus | `finalized (ADR-011, ADR-018, ADR-022)` | Master Jabatan & Master Divisi Kepengurusan (`sort_order` dinamis, `Onboarding` di bawah by NIM, toggle `Hide Admin` default ON), 2-tab import, modal aksi & konfirmasi hapus |
| `04 · Program Kerja` | `/proker` (`10A`), `15Q`, `15C-A/B`, `15P`, `/proker/[id]` (`10B`–`10F-B`) + seluruh Pop-Ups | `finalized` | Selesai sesuai `ADR-010`, `ADR-012`, & `ADR-013` (termasuk `15Q` Manager → Ketua Pelaksana) |
| `05 · Kas Asisten` | `09-A`, `09-B`, `15R`, `15E-A`, `15E-B` | `e2e-designed` | 2 tab teks underline, Catat Kas modal, Detail & Bukti Nota modals (`ADR-013`) |
| `06 · Pengajuan Kas` | `08`, `15S`, `15T` | `e2e-designed` | Riwayat Pengajuan + Modal 1-kolom Ajukan & Detail (`ADR-013`) |
| `07 · Kalender Lab` | `11`, `15U`, `15V`, `15W` | `finalized (ADR-013, ADR-025)` | Kalender bersih + modal Tambah/Edit, Detail & Konfirmasi Hapus (`ADR-013`); kategori & warna badge dinamis dari `/settings` (`ADR-025`) |
| `08 · Berita Internal` | `12`, `15X` | `e2e-designed` | Filter teks underline + modal Baca Artikel Lengkap (`ADR-013`) |
| `09 · Kelola Berita` | `13`, `15Y-A/B`, `15Z` | `e2e-designed` | Daftar prioritas + modal Tulis/Edit 2 tab & Konfirmasi Hapus (`ADR-013`) |
| `10 · Profile CMS` | `14`, `15F-Crop` | `deferred (/coming-soon)` | Diarahkan ke `/coming-soon` atas arahan user karena web profil publik belum tersedia (`ADR-015`); backend `/api/cms` tetap utuh |
| `11 · Reset Password` | `04`, `15AA`, `15AB` | `e2e-designed` | Kolom `Jabatan` + filter teks underline + modal ACC & Tolak (`ADR-013`) |
| `12 · Profil Saya` | `03-A`, `03-B`, `15AC` + Tab `Koneksi MCP` (`M6c`) | `finalized (ADR-013, ADR-019)` | 2 tab teks underline (`Biodata` & `Keamanan`), modal Ubah Foto (`ADR-013`), & tab ke-3 `Koneksi MCP` untuk token MCP pribadi (`ADR-019`) |
| `13 · Settings & RBAC` | `07-A`–`07-F`, `15AD`, `15AE`, `15AF` | `finalized (ADR-013, ADR-017, ADR-018, ADR-019, ADR-022, ADR-025)` | Sidebar internal tanpa navbar, *accordion* aturan → Jabatan/Role → Dropdown (`master.asisten_admin`, `settings.access`, `mcp.access`, `kalender.kategori`), monitoring/revoke token (`15AF`), Master Jabatan, Master Divisi & Master Kategori Kalender CRUD + *drag-and-drop* `sort_order` + label `exclude_from_count` |
| `14 · Fallback / Coming Soon` | `16` (`/coming-soon`) | `finalized` | Halaman utilitas standalone tanpa sidebar & navbar untuk fitur belum dibuat/ditunda (`ADR-014`) |

Panduan lengkap token, aset logo transparan, dan peta koordinat 14 kolom Figcraft tersedia di [docs/ui-wireframe-guide.md](./ui-wireframe-guide.md).

## Engineering Milestones (Code Implementation — Opsi C: Contract-First Backend ↔ Frontend)
Setiap milestone dieksekusi dengan pola **Contract-First & Vertikal per Fitur** (`packages/shared` Zod DTO → Schema/API + UI paralel → Real-DB E2E & Browser Visual QA) sesuai [AGENTS.md](../AGENTS.md).

| Milestone | Title | Plan File | Status | Gate Passed |
| :--- | :--- | :--- | :--- | :--- |
| `M0` | Bootstrap, DB, Storage, UI Kit V2 & `/coming-soon` | [m0-bootstrap.md](./plan/m0-bootstrap.md) | `done` | `yes` |
| `M1` | Auth (Opsi 2), Master Asisten, Master Jabatan & Settings RBAC | [m1-auth-asisten-rbac.md](./plan/m1-auth-asisten-rbac.md) | `done` | `yes` |
| `M2` | Keuangan, Kas Asisten & Approval Workflow | [m2-keuangan-kas.md](./plan/m2-keuangan-kas.md) | `done` | `yes` |
| `M3` | Proker & Jobdesk Management (Jira-Style) | [m3-proker-jobdesk.md](./plan/m3-proker-jobdesk.md) | `done` | `yes` |
| `M4` | Google Calendar, Berita & Profile CMS | [m4-calendar-berita-cms.md](./plan/m4-calendar-berita-cms.md) | `done` | `yes` |
| `M5` | Dashboard Utama & Final Integration | [m5-dashboard-integration.md](./plan/m5-dashboard-integration.md) | `done` | `yes` |
| `M6` | Official MCP Server & AI Connector (`/mcp` — Dual-Mode OAuth 2.1 + Bearer Token) | [m6-mcp-connector.md](./plan/m6-mcp-connector.md) | `done` | `yes` |
| `M7` | Atomic MCP Tools: Import NIM, Divisi & Panitia Proker + Transport Stability | [m7-mcp-asisten-panitia.md](./plan/m7-mcp-asisten-panitia.md) | `done` | `yes` |
| `M8` | Dynamic Sort Order Master Asisten (Jabatan & Divisi), Admin Label Exclusion & Hide Admin RBAC | [m8-asisten-sort-admin-visibility.md](./plan/m8-asisten-sort-admin-visibility.md) | `done` | `yes` |
| `M9` | MCP Production Domain Migration (`erp.mobcommlab.my.id`), OAuth HTTPS Hardening & Connector Sync | [m9-mcp-domain-migration.md](./plan/m9-mcp-domain-migration.md) | `in-progress` | `no` |
| `M10` | Sinkronisasi Keuangan Bendahara (Tab `MASTER` & Matriks `UANG KAS` 12 Bulan) | [m10-finance-cashbook-dues-matrix.md](./plan/m10-finance-cashbook-dues-matrix.md) | `done` | `yes` |
| `M11` | Security Pentesting & Hardening (`erp.mobcommlab.my.id` — 2 Fase: Audit → Remediasi, Non-MCP) | [m11-security-pentest-hardening.md](./plan/m11-security-pentest-hardening.md) | `done` | `yes` |
| `M12` | Hardening RBAC Proker Granular (Panitia, Kanban, Progress 2-Lapisan, Calendar 2-Lapisan, Settings) & Opsi Default "Semua Divisi" | [m12-proker-rbac-granular-all-divisions.md](./plan/m12-proker-rbac-granular-all-divisions.md) | `done` | `yes` |
| `M13` | Mekanisme Pengajuan Uang Kas Fixed/Kelipatan, Auto-Checklist ACC & Settings Nominal Iuran | [m13-dues-request-auto-check-settings.md](./plan/m13-dues-request-auto-check-settings.md) | `done` | `yes` |
| `M14` | Manajemen Kategori Agenda Kalender Lab di Settings, Warna Per Kategori & RBAC `kalender.kategori` | [m14-calendar-categories-settings-rbac.md](./plan/m14-calendar-categories-settings-rbac.md) | `done` | `yes` |
| `M15` | Modal Password Sementara Satu Kali, Perbaikan Status Tabel & Generate Ulang (`/reset-password`) | [m15-reset-password-temp-modal-regenerate.md](./plan/m15-reset-password-temp-modal-regenerate.md) | `done` | `yes` |
| `M16` | Pemisahan Alur Ganti Password Sementara Pasca-Reset (`must_change_password`) vs Onboarding Akun Baru | [m16-password-reset-flow-separation.md](./plan/m16-password-reset-flow-separation.md) | `done` | `yes` |
| `M17` | Sistem Notifikasi Multi-Channel (In-App Realtime SSE + Web Push Gratis VAPID), Policy Per Jabatan & Role Proker, Preferensi Akun & RBAC Settings | [m17-notifications.md](./plan/m17-notifications.md) | `in-progress` | `no` |
| `M18` | Pagination Panel Detail Agenda (6 Lab / 4 Proker), Sorting Mulai Hari Ini + Draft Lampau & Filter Minggu Ini (Senin–Minggu) | [m18-calendar-agenda-pagination-sorting.md](./plan/m18-calendar-agenda-pagination-sorting.md) | `done` | `yes` |
| `M19` | Sistem Absensi QR Kalender, Geofencing Dinamis, Kamera Scanner & Draft Fleksibel *(Backend & UI Done; Browser QA & Deploy Pending)* | [m19-calendar-qr-attendance-draft.md](./plan/m19-calendar-qr-attendance-draft.md) | `in-progress` | `no` |

## Engineering UI Parity Milestones (Figcraft 1:1 — `ADR-015`)
| Slice | Title | Plan File | Status | Gate Passed |
| :--- | :--- | :--- | :--- | :--- |
| `R0` | UI Kit V2 Foundation, Shared Nav & Core Primitives (`/cms` → `/coming-soon`) | [r-figcraft-parity.md](./plan/r-figcraft-parity.md) | `done` | `yes` |
| `R1` | Kolom 01 & 14: Login Split-Card (`01`, `15A`), Onboarding (`02A–02C`) & Fallback (`16`) | [r-figcraft-parity.md](./plan/r-figcraft-parity.md) | `done` | `yes` |
| `R2` | Kolom 02 & 03: Dashboard Utama (`05`) & Data Asisten (`06`, `15D-A/B`, `15H`, `15I`) | [r-figcraft-parity.md](./plan/r-figcraft-parity.md) | `done` | `yes` |
| `R3` | Kolom 04: Program Kerja & Kanban E2E (`10A`–`10F-B` + 13 Modals) | [r-figcraft-parity.md](./plan/r-figcraft-parity.md) | `done` | `yes` |
| `R4` | Kolom 05 & 06: Kas Asisten (`09-A/B`, `15R`, `15E-A/B`) & Pengajuan Keuangan (`08`, `15S`, `15T`) | [r-figcraft-parity.md](./plan/r-figcraft-parity.md) | `done` | `yes` |
| `R5` | Kolom 07–09: Kalender Lab (`11`, `15U–W`), Berita Internal (`12`, `15X`) & Kelola Berita (`13`, `15Y–Z`) | [r-figcraft-parity.md](./plan/r-figcraft-parity.md) | `done` | `yes` |
| `R6` | Kolom 11–13: Reset Password (`04`, `15AA/AB`), Profil Saya (`03-A/B`, `15AC`) & Settings RBAC (`07-A..F`) | [r-figcraft-parity.md](./plan/r-figcraft-parity.md) | `done` | `yes` |
| `R7` | Realtime SSE Event Bus (`/api/events`), Client SWR Cache, SSR Hydration & Smooth Navigation (`ADR-016`) | [r2-realtime-performance.md](./plan/r2-realtime-performance.md) | `done` | `yes` |
| `R8` | Production Deploy, Auth Redirect, Portal Modal, `Admin` & Master Divisi Kepengurusan (`ADR-017`, `ADR-018`) | [r3-divisi-rbac-deploy.md](./plan/r3-divisi-rbac-deploy.md) | `done` | `yes` |
