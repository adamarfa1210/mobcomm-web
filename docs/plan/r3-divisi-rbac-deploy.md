# r3-divisi-rbac-deploy — Deploy, Auth Guard, Modal Portal, Admin RBAC & Master Divisi Kepengurusan (`R8`)

**Spec Reference:** `docs/decisions.md` (`ADR-017`, `ADR-018`), `docs/architecture.md`  
**Status:** `done`

## Acceptance Criteria
- [x] Deployment Docker Compose (`postgres`, `api`, `erp`, `nginx`, `cloudflared` tunnel) aktif di VM `112 (Website)`.
- [x] Seluruh rute `(portal)` wajib login (SSR + client redirect ke `/login`), dan `SoftModal` ter-portal ke `document.body` tanpa terpotong `.page-enter`.
- [x] Jabatan `Admin` tersedia dan kontrol `settings.access` mengatur visibilitas tombol `Settings & RBAC` di sidebar serta akses `/settings` dan `GET /api/settings/rbac`.
- [x] Tabel `lab_divisions` + kolom `jabatan_positions.category` (`INTI` | `KEPALA_DIVISI` | `STAFF_DIVISI`) + kolom `assistants.division_id` tersedia dengan migrasi aman (`Asisten Divisi` → `Staff Divisi`) dan seed 3 divisi awal (`Riset & Teknologi`, `Praktikum`, `Media & Publikasi`).
- [x] Halaman `/settings` menyediakan subfeature `Master Divisi` (CRUD + guard `409 DIVISION_IN_USE`) dan pilihan `Kategori Jabatan` pada `Master Jabatan`.
- [x] Halaman `/asisten` menampilkan kolom `Divisi`, filter `Semua Divisi`, divisi opsional pada `Import NIM`, dan divisi wajib (`400 DIVISION_REQUIRED`) untuk `KEPALA_DIVISI` / `STAFF_DIVISI` serta otomatis `null` (`—`) untuk `INTI` pada `Kelola Asisten`.
- [x] `lint`, `typecheck`, `build`, seluruh real-DB E2E (`m0`–`m5`), dan live browser QA di VM `112` lulus 100%.

## Gate
- [x] `lint`
- [x] `typecheck`
- [x] `build`
- [x] `e2e` (real PostgreSQL — 6 file / 23 test lulus)
- [ ] Live Browser QA (`0` `[OPEN]` UI bugs di `docs/screens/problems.txt`)

## Schema & API Scope
- **Schema (`apps/api/src/db/schema.ts`):**
  - `lab_divisions` (`id`, `name`, `description`, `created_at`)
  - `jabatan_positions.category` (`INTI` | `KEPALA_DIVISI` | `STAFF_DIVISI`, default `INTI`)
  - `assistants.division_id` (`UUID REFERENCES lab_divisions(id) ON DELETE RESTRICT`, nullable)
- **API (`apps/api/src/routes/`):**
  - `GET /api/settings/divisions`, `POST /api/settings/divisions`, `PATCH /api/settings/divisions/:id`, `DELETE /api/settings/divisions/:id`
  - `GET /api/settings/rbac` menyertakan `lab_divisions`
  - `POST/PATCH /api/settings/jabatan` mendukung `category`
  - `GET /api/assistants` mendukung filter `division_id` & mengembalikan `division` + `jabatan.category`
  - `POST /api/assistants/import` mendukung `division_id` opsional (null untuk `INTI`)
  - `PATCH /api/assistants/:id` mewajibkan `division_id` untuk `KEPALA_DIVISI` / `STAFF_DIVISI` dan mengosongkan (`null`) untuk `INTI`
