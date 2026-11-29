# r-figcraft-parity — Figcraft 1:1 E2E Frontend Parity (R0–R6)

**Spec Reference:** `docs/ui-wireframe-guide.md`, `docs/REVISION.md`, `docs/decisions.md` (`ADR-009`–`ADR-015`), `docs/screens/erp-mobcomm-wireframe.figcraft` (`desain frotnend`)  
**Status:** `done`

## Acceptance Criteria
- [x] Seluruh halaman & modal `apps/erp` (`R0`–`R6`) memenuhi tata letak, proporsi, komponen, warna token `UI Kit V2 — NeoDB Cansaas Studio Grade`, dan interaksi **1:1 dengan desain fixed/final Figcraft** serta aturan anti-noise `docs/REVISION.md`.
- [x] **Dashboard Utama (`/`)** dibangun mengikuti praktik terbaik `frontend-ui-engineering` (WCAG 2.1 AA, semantic tokens, skeleton loading, responsive desktop + mobile) dan desain `05. Dashboard Utama`.
- [x] **Profile CMS (`/cms`)** diarahkan ke halaman utilitas standalone **`/coming-soon`** (*"Fitur Masih Dalam Pengembangan"*, `ADR-014`) karena web profil publik lab belum tersedia; backend `/api/cms` dan E2E `m4` tetap dipertahankan.
- [x] **M6 (`Official MCP Server /mcp`)** ditunda (`deferred`) hingga aplikasi V1 teruji penuh end-to-end.
- [x] Seluruh real-DB E2E suites (`m0`–`m5`) tetap lulus 100% tanpa mock DB, dan Browser Visual QA (`1280×800` & `390×844`) menghasilkan `0 [OPEN]` pada `docs/screens/problems.txt`.

## Gate
- [x] `lint`
- [x] `typecheck`
- [x] `build`
- [x] `e2e` (real PostgreSQL — `m0`–`m5`)
- [x] Browser Visual QA Desktop `1280×800` & Mobile `390×844` (`docs/screens/problems.txt` = 0 `[OPEN]`)

## Slices
| Slice | Scope | Status |
| :--- | :--- | :--- |
| `R0` | UI Kit V2 Foundation (`AppShell`, `SoftModal`, `Pagination`, `Dropzone`, `GroupedBarChart`, `AvatarStack`), `cms.deferred = true` & `/cms` → `/coming-soon` | `done` |
| `R1` | Kolom 01 & 14: `/login` (split-card + `15A`), `/lengkapi-akun` (`02A–02C`), & `/coming-soon` (`16`) | `done` |
| `R2` | Kolom 02 & 03: Dashboard Utama (`05`) + additive `GET /api/dashboard` (`monthly_cashflow`, `surplus_amount`) & Data Asisten (`06`, `15D-A/B`, `15H`, `15I`) | `done` |
| `R3` | Kolom 04: Program Kerja & Kanban E2E (`10A`–`10F-B` + 13 Modals) & additive `member_previews` pada `GET /api/prokers` | `done` |
| `R4` | Kolom 05 & 06: Kas Asisten (`09-A/B`, `15R`, `15E-A/B`) & Pengajuan Keuangan (`08`, `15S`, `15T`) | `done` |
| `R5` | Kolom 07, 08, 09: Kalender Lab akurat (`11`, `15U–15W`), Berita Internal (`12`, `15X`) & Kelola Berita (`13`, `15Y-A/B`, `15Z`) | `done` |
| `R6` | Kolom 11, 12, 13: Reset Password (`04`, `15AA/AB`), Profil Saya (`03-A/B`, `15AC`) & Settings RBAC (`07-A..F`, `15AD/AE/F-MCP/AF`) | `done` |

## Schema
- Tidak ada perubahan tabel PostgreSQL; mempertahankan seluruh skema `M0`–`M5` di `apps/api/src/db/schema.ts`.

## API & UI Scope
- Additive API enrichments (backward-compatible):
  - `GET /api/dashboard`: tambah `monthly_cashflow`, `surplus_amount`, `jabatan_count`, serta `pending_progress_count` & `division_names` pada `active_prokers`.
  - `GET /api/prokers`: tambah `member_previews` (3 peserta pertama dengan inisial).
- UI Routes: `/login`, `/lengkapi-akun`, `/coming-soon`, `/`, `/asisten`, `/proker`, `/proker/[id]`, `/proker/[id]/panitia`, `/proker/[id]/progress`, `/proker/[id]/calendar`, `/proker/[id]/settings`, `/keuangan`, `/keuangan/pengajuan`, `/kalender`, `/berita`, `/berita/kelola`, `/cms` (redirect `/coming-soon`), `/reset-password`, `/profil`, `/settings`.

## E2E Scenarios
- Menggunakan full suite real-DB E2E `tests/e2e/m0-*.e2e-spec.ts` s/d `tests/e2e/m5-*.e2e-spec.ts` terhadap PostgreSQL nyata (`localhost:5433`) serta Browser Visual QA E2E di `1280×800` dan `390×844`.
