# m14-calendar-categories-settings-rbac — Manajemen Kategori Agenda Kalender Lab di Settings, Warna Per Kategori & RBAC `kalender.kategori`

**Spec Reference:** `docs/build-spec.md` §2.5, `docs/decisions.md` (`ADR-005`, `ADR-013`, `ADR-016`, `ADR-017`, `ADR-022`, `ADR-025`), `docs/plan/m4-calendar-berita-cms.md`  
**Status:** `done`

---

## Konteks & Keputusan Desain (`2026-12-03`)
1. **Masalah:** Opsi dropdown `Kategori` pada modal `Tambah Agenda Lab` / `Edit Agenda Lab` (`15U`) di `/kalender` masih *hardcoded* (`Rapat Internal`, `Tech Talk`, `Training`, `Maintenance`) dan warna *chip* kalender masih ditebak melalui pencocokan kata kunci statis (`getEventChipStyle`).
2. **Keputusan Desain Final (Disetujui User):**
   - **RBAC `kalender.kategori` (Opsi A):** Menambahkan rule key baru `kalender.kategori` (`ALLOWED` | `DENIED`) dalam format *accordion* per Jabatan pada section `Kalender Lab` (`07-E2`) di `/settings` untuk mengontrol siapa yang diizinkan menambah, mengedit, mengurutkan, dan menghapus kategori agenda.
   - **CRUD + Warna + Urutan di `/settings`:** Card **Daftar Kategori Agenda Kalender Lab** di `/settings` mendukung **Tambah**, **Edit** (nama & pilihan warna badge/chip), **Atur Urutan** (`sort_order` *drag-and-drop*), dan **Hapus**. Pengaturan warna hanya dilakukan di `/settings` (tidak ada pengaturan warna di halaman `/kalender`).
   - **Penghapusan Aman untuk Agenda Historis (Opsi A):** Menghapus kategori dari Settings selalu diizinkan meskipun masih digunakan oleh agenda lama di `calendar_events`. Agenda lama tetap mempertahankan label kategori historisnya dan memakai warna *fallback* netral jika kategorinya sudah dihapus.
   - **Seed Awal & Cakupan MCP:** Seed awal berisi 4 kategori (`Rapat Internal`, `Tech Talk`, `Training`, `Maintenance`). Perubahan kode MCP tidak dilakukan di `M14` dan didokumentasikan rinci di [docs/upcomming-progress/03-mcp-calendar-categories-sync.md](../upcomming-progress/03-mcp-calendar-categories-sync.md).

---

## Acceptance Criteria
- [x] **Kontrak Shared, Tabel `calendar_categories` & RBAC `kalender.kategori` (`M14a`):**
  - `JABATAN_RULE_KEYS` di `packages/shared` menyertakan `'kalender.kategori'`, beserta `CALENDAR_CATEGORY_COLORS`, `CalendarCategorySchema`, `CreateCalendarCategoryInputSchema`, dan `UpdateCalendarCategoryInputSchema`.
  - Tabel `calendar_categories` (`id`, `name`, `color`, `sort_order`, `created_at`, `updated_at`) termigrasi otomatis melalui `applySchemaMigrations`, serta men-*seed* 4 kategori awal **hanya jika tabel kosong** agar kategori yang dihapus admin tidak muncul kembali saat restart.
  - `jabatan_permissions` ter-backfill otomatis untuk `'kalender.kategori'` (`ALLOWED` untuk `Admin` dan `Koordinator Lab`, `DENIED` untuk jabatan lainnya).
- [x] **Backend API Kategori Kalender & Realtime Topics (`M14b`):**
  - `GET /api/calendar` mengembalikan `{ calendar_config, events, categories }` terurut `sort_order ASC, created_at ASC`.
  - `GET /api/calendar/categories` dapat diakses oleh user berizin `kalender.lab` (`CRUD`/`VIEW_ONLY`), `settings.access = ALLOWED`, atau `kalender.kategori = ALLOWED` (`403` jika tidak berizin).
  - `POST /api/calendar/categories`, `PATCH /api/calendar/categories/:id`, `PUT /api/calendar/categories/reorder`, dan `DELETE /api/calendar/categories/:id` dilindungi `kalender.kategori = ALLOWED` (`401`/`403`), memvalidasi input (`400`) & duplikasi nama case-insensitive (`409`), mengembalikan `404` bila ID tidak ditemukan, serta mencatat `audit_logs`.
  - `PATCH /api/calendar/categories/:id` ikut menyinkronkan `calendar_events.category` ketika nama kategori diubah.
  - `DELETE /api/calendar/categories/:id` tidak menghapus maupun mengubah `calendar_events` lama (Opsi A).
  - `resolveTopicsForPath` dan `filterTopicsForUser` menerbitkan serta meneruskan topik `calendar` dan `settings` untuk `/api/calendar/categories`.
- [x] **Frontend UI `/settings` & `/kalender` (`M14c`):**
  - `/settings` → `Kalender Lab` menampilkan card **Daftar Kategori Agenda Kalender Lab** (Tambah, Edit nama & warna, *drag-and-drop* `sort_order`, Hapus) dengan gate `kalender.kategori = ALLOWED`, modal Tambah/Edit Kategori + pemilih warna, modal Konfirmasi Hapus, serta *accordion* RBAC `kalender.lab` dan `kalender.kategori`.
  - `/kalender` mengambil daftar kategori & warna secara dinamis dari `/api/calendar` untuk dropdown modal `15U`, warna *chip* kalender, dan *badge* modal detail `15V` (tanpa kontrol atur warna/kategori di `/kalender`), serta tetap aman menampilkan/mengedit agenda dengan kategori historis terhapus.
- [x] **Quality Gate, Real-DB E2E, Browser QA & Deploy (`M14d`):**
  - `tests/e2e/m14-calendar-categories-settings-rbac.e2e-spec.ts` dan seluruh suite `m0`–`m13` + unit test lulus pada PostgreSQL nyata.
  - `lint`, `typecheck`, `build` (4 workspace), Browser Visual QA Desktop (`1280x800`) & Mobile (`390x844`), dokumentasi `docs/upcomming-progress/03-mcp-calendar-categories-sync.md`, sinkronisasi `roadmap.md` & `decisions.md`, serta deploy live VM `112` lulus tanpa error.

---

## Gate
- [x] `lint`
- [x] `typecheck`
- [x] `build` (4 workspace: `shared`, `api`, `mcp`, `erp`)
- [x] `unit` (`tests/unit/finance-grouping.spec.ts`)
- [x] `e2e` (`tests/e2e/m14-calendar-categories-settings-rbac.e2e-spec.ts` + non-regresi `m0`–`m13` pada PostgreSQL nyata)
- [x] Browser Visual & Interactive QA Desktop (`1280x800`) & Mobile (`390x844`) pada `/settings` (`Kalender Lab`) & `/kalender` (`0` JS console errors & `0` `[OPEN]` di `docs/screens/problems.txt`)
- [x] Deploy VM `112` (`proxmox-access-rules.md`) & verifikasi live di `https://erp.mobcommlab.my.id`

---

## Slices
| Slice | Scope | Status |
| :--- | :--- | :--- |
| `M14a` | **Kontrak `@mobcomm/shared`, Schema `calendar_categories`, Auto-Migration & Seed RBAC `kalender.kategori`** | `done` |
| `M14b` | **API CRUD/Reorder Kategori Kalender (`/api/calendar/categories*`), Sync Rename & Realtime Topics** | `done` |
| `M14c` | **Frontend UI Card Kategori & Accordion RBAC di `/settings` (`07-E2`) + Kategori Dinamis di `/kalender` (`11`, `15U`, `15V`)** | `done` |
| `M14d` | **Real-DB E2E (`m14`), Full Quality Gate, Browser Visual QA, Docs Sync & Deploy VM `112`** | `done` |

---

## Rincian Subtugas Detail Per Slice

### Slice `M14a` — Kontrak Shared, Schema DB, Auto-Migration & Seed RBAC
- [x] **`M14a.1`** Tambahkan `'kalender.kategori'` ke `JABATAN_RULE_KEYS` serta definisikan `CALENDAR_CATEGORY_COLORS`, `CalendarCategoryColorSchema`, `CalendarCategorySchema`, `CreateCalendarCategoryInputSchema`, dan `UpdateCalendarCategoryInputSchema` di `packages/shared/src/index.ts`, lalu build `@mobcomm/shared`.
- [x] **`M14a.2`** Tambahkan definisi tabel `calendarCategories` (`calendar_categories`) di `apps/api/src/db/schema.ts`.
- [x] **`M14a.3`** Tambahkan DDL `CREATE TABLE IF NOT EXISTS calendar_categories`, seed 4 kategori default (`Rapat Internal`, `Tech Talk`, `Training`, `Maintenance`) hanya saat tabel kosong, serta backfill rule `'kalender.kategori'` pada `applySchemaMigrations`, `DEFAULT_JABATAN_SEED`, dan `seedDefaultRbacAndUsers` di `apps/api/src/db/index.ts`.

### Slice `M14b` — Backend API Kategori Kalender & Realtime Topics
- [x] **`M14b.1`** Perbarui `GET /api/calendar` di `apps/api/src/routes/calendar.routes.ts` untuk menyertakan `categories` terurut `sort_order ASC, created_at ASC`.
- [x] **`M14b.2`** Daftarkan route `/categories`, `/categories/reorder`, dan `/categories/:id` **sebelum** route dinamis `/:eventId` di `apps/api/src/routes/calendar.routes.ts` (`GET`, `POST`, `PUT /reorder`, `PATCH /:id` dengan sinkronisasi rename pada `calendar_events`, dan `DELETE /:id` tanpa menghapus `calendar_events` historis).
- [x] **`M14b.3`** Tambahkan mapping topik `['/api/calendar/categories'] -> ['calendar', 'settings', 'dashboard']` di `apps/api/src/services/realtime.service.ts` dan izinkan topik `calendar` untuk pemegang `kalender.kategori = ALLOWED` di `apps/api/src/routes/events.routes.ts`.

### Slice `M14c` — Frontend UI `/settings` & `/kalender`
- [x] **`M14c.1`** Buat helper warna bersama `apps/erp/src/lib/calendar-categories.ts` untuk 8 warna UI Kit V2 dan fallback `slate` kategori historis.
- [x] **`M14c.2`** Perbarui section `kalender-lab` di `apps/erp/src/app/(portal)/settings/page.tsx`: card daftar kategori dengan drag-and-drop `sort_order`, tombol Tambah/Edit/Hapus yang digate `kalender.kategori = ALLOWED`, modal Tambah/Edit dengan pemilih 8 warna + preview chip, modal Konfirmasi Hapus, serta accordion RBAC `kalender.lab` dan `kalender.kategori`.
- [x] **`M14c.3`** Perbarui `apps/erp/src/app/(portal)/kalender/page.tsx`: dropdown kategori dinamis pada modal `15U` (menyertakan kategori historis tersimpan saat mengedit agenda lama jika kategorinya sudah dihapus), warna chip kalender & badge detail `15V` mengikuti warna dari Settings, tanpa opsi pengaturan warna/kategori di `/kalender`.

### Slice `M14d` — E2E Tests, Quality Gate, Browser QA, Docs & Production Deploy
- [x] **`M14d.1`** Buat dokumen handoff kebutuhan sinkronisasi MCP di `docs/upcomming-progress/03-mcp-calendar-categories-sync.md` dan perbarui `docs/upcomming-progress/README.md` tanpa menyentuh file kode MCP.
- [x] **`M14d.2`** Buat dan jalankan `tests/e2e/m14-calendar-categories-settings-rbac.e2e-spec.ts` pada PostgreSQL nyata (seed awal, `401`/`403` RBAC, perubahan izin `kalender.kategori` dinamis, validasi `400`/duplikat `409`/`404`, rename sinkron ke event, reorder, delete Opsi A non-destruktif terhadap event historis, dan idempotensi migrasi).
- [x] **`M14d.3`** Jalankan `lint`, `typecheck`, `build` (4 workspace), unit test, dan full `test:e2e` (`m0`–`m14`).
- [x] **`M14d.4`** Jalankan Browser Visual & Interactive QA lokal (Desktop `1280x800` & Mobile `390x844`) pada `/settings` (`Kalender Lab`) dan `/kalender`.
- [x] **`M14d.5`** Sinkronkan `docs/plan/m14-calendar-categories-settings-rbac.md`, `docs/roadmap.md`, dan `docs/decisions.md` (`ADR-025`), commit & push file M14 + `docs/upcomming-progress/*`, lalu deploy ke VM `112` mengikuti `proxmox-access-rules.md` dan verifikasi live di `https://erp.mobcommlab.my.id`.

---

## Schema
- `calendar_categories`:
  - `id` (`UUID PK DEFAULT gen_random_uuid()`)
  - `name` (`TEXT NOT NULL UNIQUE`)
  - `color` (`TEXT NOT NULL DEFAULT 'blue'`)
  - `sort_order` (`INTEGER NOT NULL DEFAULT 0`)
  - `created_at` (`TIMESTAMPTZ NOT NULL DEFAULT NOW()`)
  - `updated_at` (`TIMESTAMPTZ NOT NULL DEFAULT NOW()`)
- `jabatan_permissions`: penambahan `rule_key = 'kalender.kategori'` (`ALLOWED` | `DENIED`).

---

## API & UI Scope
### Backend API (`apps/api`)
- `GET /api/calendar` (tambahan payload `categories`)
- `GET /api/calendar/categories`
- `POST /api/calendar/categories` (`kalender.kategori = ALLOWED`)
- `PUT /api/calendar/categories/reorder` (`kalender.kategori = ALLOWED`)
- `PATCH /api/calendar/categories/:id` (`kalender.kategori = ALLOWED`)
- `DELETE /api/calendar/categories/:id` (`kalender.kategori = ALLOWED`)

### Frontend UI (`apps/erp`)
- `apps/erp/src/lib/calendar-categories.ts` — konstanta 8 warna kategori & resolver style chip/badge.
- `apps/erp/src/app/(portal)/settings/page.tsx` — Card Master Kategori Agenda Kalender Lab + modal Tambah/Edit & Hapus + accordion RBAC `kalender.kategori`.
- `apps/erp/src/app/(portal)/kalender/page.tsx` — Dropdown & warna chip kategori dinamis dari Settings.
