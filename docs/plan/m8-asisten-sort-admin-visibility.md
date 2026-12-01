# m8-asisten-sort-admin-visibility — Dynamic Sort Order Master Asisten (Jabatan & Divisi), Admin Label Exclusion & Hide Admin RBAC

**Spec Reference:** `docs/build-spec.md` §1, §2.2, §2.6, `docs/decisions.md` (`ADR-011`, `ADR-017`, `ADR-018`, `ADR-019`, `ADR-021`, `ADR-022`)  
**Status:** `done` *(M8a–M8e selesai, lolos 46/46 real-DB E2E & Browser QA lokal, dan ter-deploy serta terverifikasi live di VM 112)*

---

## Acceptance Criteria
- [x] `jabatan_positions` memiliki `sort_order` (default: `Admin` di paling atas `1`, diikuti `Koordinator Lab` `2`, `Wakil Koordinator` `3`, `Sekretaris Lab` `4`, `Bendahara Lab` `5`, `Kepala Divisi` `6`, `Staff Divisi` `7`) dan `exclude_from_count` (label boolean; `true` untuk `Admin`).
- [x] `lab_divisions` memiliki `sort_order` (default: `Riset & Teknologi` `1`, `Praktikum` `2`, `Media & Publikasi` `3`, lainnya sesuai `created_at`).
- [x] Aturan RBAC baru `master.asisten_admin` (`ALLOWED` | `DENIED`) pada `jabatan_permissions` mengatur jabatan mana saja yang dapat melihat status/akun `Admin` di Master Asisten (dikonfigurasi di `/settings` pada bagian Master Asisten).
- [x] `GET /api/assistants` & halaman `/asisten` menyembunyikan akun dengan jabatan berlabel `exclude_from_count` (`Admin`) secara default (`Hide Admin = ON`). Jabatan dengan izin `master.asisten_admin = ALLOWED` mendapatkan toggle **Hide Admin** (default ON) di `/asisten`; jabatan dengan izin `DENIED` tidak dapat menampilkan akun `Admin` (`include_admin=true` diabaikan server-side). Saat `Admin` disembunyikan, opsi jabatan berlabel Admin juga disembunyikan dari dropdown filter `Semua Jabatan`.
- [x] Pengurutan dinamis pada `GET /api/assistants` & MCP `list_assistants`:
  1. Asisten yang sudah login / selesai onboarding (`profile_completed = true`) berada di bagian atas, diurutkan secara dinamis memakai `jabatan_positions.sort_order` dan `lab_divisions.sort_order`: kategori `INTI` mengikuti `jabatan.sort_order`, kategori divisi (`KEPALA_DIVISI` / `STAFF_DIVISI`) dikelompokkan per divisi berdasarkan `lab_divisions.sort_order` dan di dalam tiap divisi diurutkan berdasarkan `jabatan.sort_order` (`Kepala Divisi` → `Staff Divisi`, otomatis menyesuaikan jika diurutkan ulang di Settings), dengan tie-breaker `NIM` menaik (`ASC`).
  2. Asisten berstatus `Onboarding` (`profile_completed = false`) ditempatkan di bagian bawah, diurutkan berdasarkan `NIM` menaik (`ASC`).
- [x] KPI Dashboard (`GET /api/dashboard` `active_assistants_count`, `onboarding_assistants_count`) dan MCP `get_dashboard_summary` mengecualikan asisten yang jabatannya memiliki label `exclude_from_count = true`.
- [x] `/settings` (`Master Jabatan` & `Master Divisi`) mendukung pengaturan ulang urutan vertikal via *drag-and-drop* (`PUT /api/settings/jabatan/reorder`, `PUT /api/settings/divisions/reorder`), serta opsi label pengecualian total asisten (`exclude_from_count`) di modal Tambah/Edit Jabatan (`15AD`).
- [x] MCP tetap mempertahankan seluruh 22 tools yang ada (`M6` + `M7`) dengan sinkronisasi penyaringan/pengurutan pada `get_dashboard_summary`, `list_assistants`, `list_jabatan`, dan `list_lab_divisions`.
- [x] Real-DB E2E (`tests/e2e/m8-asisten-sort-admin-visibility.e2e-spec.ts`), seluruh suite E2E `m0`–`m7`, `lint`, `typecheck`, dan `build` lulus dengan `0` `[OPEN]` di `docs/screens/problems.txt`.

---

## Gate
- [x] `lint`
- [x] `typecheck`
- [x] `build`
- [x] `e2e` (real PostgreSQL — 9 file / 46 test `m0`–`m8` lulus)
- [x] Browser Visual & Interactive QA Desktop (`1280x800`) & Mobile (`390x844` / min-width `500px`) pada `/`, `/asisten`, `/settings` (toggle Hide Admin, pengecualian total asisten Admin, *drag-and-drop* reorder Master Jabatan & Master Divisi + persistensi reload) lulus dengan `0` JS console errors dan `0` `[OPEN]` items di `docs/screens/problems.txt`

---

## Slices
| Slice | Scope | Status |
| :--- | :--- | :--- |
| `M8a` | Shared Contracts (`packages/shared`), Schema (`jabatan_positions.sort_order`, `jabatan_positions.exclude_from_count`, `lab_divisions.sort_order`), Idempotent Migration & Seed | `done` |
| `M8b` | Shared Dynamic Sort Helper (`assistant-sort.ts`), Settings Reorder API, Assistants & Dashboard API, Realtime Topic Sync & MCP Read-Tools Sync (22 tools utuh) | `done` |
| `M8c` | Frontend UI: `/settings` (RBAC `master.asisten_admin`, drag-and-drop reorder `Master Jabatan` & `Master Divisi`, toggle label `exclude_from_count`) & `/asisten` (toggle `Hide Admin` default ON & filter dropdown sinkron) | `done` |
| `M8d` | Real-DB E2E (`tests/e2e/m8-asisten-sort-admin-visibility.e2e-spec.ts`), Full Gate Verification (`lint`, `typecheck`, `build`, `test:e2e`) & Sync Dokumentasi | `done` |
| `M8e` | Deploy VM `112 (Website)`, Migrasi DB Produksi & Live Browser QA (`101010`) | `done` |

---

## Schema
- `jabatan_positions`: tambah kolom `sort_order` (`INTEGER NOT NULL DEFAULT 0`) dan `exclude_from_count` (`BOOLEAN NOT NULL DEFAULT FALSE`).
- `lab_divisions`: tambah kolom `sort_order` (`INTEGER NOT NULL DEFAULT 0`).
- `jabatan_permissions`: tambah `rule_key` baru `'master.asisten_admin'` (`ALLOWED` | `DENIED`, default `'ALLOWED'` untuk `Admin` dan `Koordinator Lab`, `'DENIED'` untuk jabatan lainnya).

---

## API & UI Scope
- **Shared (`packages/shared/src/index.ts`):**
  - `JABATAN_RULE_KEYS` + `'master.asisten_admin'`
  - `CreateJabatanInputSchema` & `UpdateJabatanInputSchema` + `exclude_from_count?: boolean`
  - `ReorderItemsInputSchema` (`{ ordered_ids: uuid[] }`)
- **Backend API (`apps/api`):**
  - `GET /api/settings/jabatan`, `GET /api/settings/divisions`, `GET /api/settings/rbac` — diurutkan `sort_order ASC, created_at ASC`
  - `PUT /api/settings/jabatan/reorder` & `PUT /api/settings/divisions/reorder` (`master.jabatan = CRUD`) + `audit_logs`
  - `POST/PATCH /api/settings/jabatan` — mendukung `exclude_from_count` dan auto `sort_order`
  - `GET /api/assistants` — mendukung `?include_admin=true|false` (wajib izin `master.asisten_admin = ALLOWED`), filter `exclude_from_count`, dan urutan dinamis via `sortAssistantsByHierarchy`
  - `GET /api/dashboard` — mengecualikan jabatan `exclude_from_count = true` dari `active_assistants_count` & `onboarding_assistants_count`
  - MCP (`apps/api/src/mcp/read-tools.ts`) — sinkronisasi `get_dashboard_summary`, `list_assistants`, `list_jabatan`, `list_lab_divisions` tanpa mengubah jumlah 22 tools
- **Frontend (`apps/erp`):**
  - `/settings` (`apps/erp/src/app/(portal)/settings/page.tsx`) — aturan accordion `master.asisten_admin`, drag-and-drop vertikal pada daftar Master Jabatan & Master Divisi, badge & checkbox label `exclude_from_count` pada modal `15AD`
  - `/asisten` (`apps/erp/src/app/(portal)/asisten/page.tsx`) — tombol toggle `Hide Admin` (default ON, tampil hanya jika `master.asisten_admin === 'ALLOWED'`), sinkronisasi opsi dropdown jabatan & modal

---

## E2E Scenarios (`tests/e2e/m8-asisten-sort-admin-visibility.e2e-spec.ts`)
1. **Default Hierarchy & Opsi A Onboarding Split:** `GET /api/assistants` menyembunyikan `Admin` secara default, mengurutkan asisten yang sudah selesai onboarding (`Koordinator Lab` → `Wakil Koordinator` → `Sekretaris Lab` → `Bendahara Lab` → per divisi `Kepala Divisi` → `Staff Divisi` dengan tie-breaker `NIM ASC`), dan menempatkan seluruh akun `Onboarding` di bawah terurut `NIM ASC`. Dengan `?include_admin=true` untuk role berizin, `Admin` tampil di urutan paling atas.
2. **Hide Admin RBAC (`master.asisten_admin`) & Label Exclusion (`exclude_from_count`):** Role dengan `master.asisten_admin = DENIED` tidak dapat melihat `Admin` meski mengirim `?include_admin=true`; setelah diubah menjadi `ALLOWED` via `/api/settings/rbac/jabatan`, `?include_admin=true` langsung menampilkan `Admin`. Dashboard KPI mengecualikan akun `Admin` maupun jabatan custom berlabel `exclude_from_count: true`.
3. **Dynamic Reorder Jabatan & Divisi + Negative Tests:** `PUT /api/settings/jabatan/reorder` dan `PUT /api/settings/divisions/reorder` langsung mengubah urutan di `/api/settings/*` maupun `/api/assistants`; role tanpa `master.jabatan = CRUD` mendapat `403`, payload tidak valid/duplikat mendapat `400`.
4. **MCP Sync & Non-Regression:** `tools/list` mengembalikan tepat **22 tools**; `get_dashboard_summary`, `list_assistants`, `list_jabatan`, dan `list_lab_divisions` selaras dengan aturan `exclude_from_count`, `master.asisten_admin`, dan `sort_order`.

---

## Deployment & Live Verification Summary (VM 112)
- **Deploy Produksi (`192.168.10.124`, `/home/mobcomm/mobcomm-web`):**
  - 15 file `M8` disinkronkan dengan mempertahankan `.env` serta perubahan `M7` yang sudah berjalan, lalu container `api` dan `erp` dibangun ulang via `docker compose -f docker-compose.prod.yml --profile tunnel up -d --build api erp`.
  - `erp-mobcomm-api` dan `erp-mobcomm-erp` berstatus `healthy` (`Migrations applied successfully.`, `ERP Mobcomm API listening on http://localhost:4000`); `http://127.0.0.1/health` mengembalikan `{"status":"ok","db":"connected"}` dan `http://127.0.0.1/mcp` mengembalikan `HTTP/1.1 401 Unauthorized` JSON.
- **Migrasi Database Produksi (`erp_mobcomm`):**
  - `jabatan_positions`: `Admin` (`sort_order=1`, `exclude_from_count=t`), `Koordinator Lab` (`2`), `Wakil Koordinator` (`3`), `Sekretaris Lab` (`4`), `Bendahara Lab` (`5`), `Kepala Divisi` (`6`), `Staff Divisi` (`7`).
  - `lab_divisions`: `HRD` (`1`), `Logistik` (`2`), `Ceban` (`3`), `RnD CN` (`4`), `RnD IoT` (`5`), `Project Manager` (`6`).
- **Live Browser QA (`http://192.168.10.124` dengan akun `101010`):**
  - Dashboard (`/`): KPI menampilkan `28 Asisten` (`20 Onboarding`) — `Admin` (`101010`) dikecualikan dari total asisten.
  - Data Master Asisten (`/asisten`): toggle `Hide Admin` aktif secara default (`aria-pressed="true"`), menyembunyikan `101010` & opsi `Admin` di filter jabatan; baris terurut dinamis (`Koordinator Lab` → `Sekretaris Lab` → per divisi `Kepala Divisi` → `Staff Divisi`, tie-breaker NIM menaik) dengan `Onboarding` di bawah terurut NIM menaik; toggle `Hide Admin` OFF menampilkan `101010` di baris 1 lalu dikembalikan ON.
  - Settings & Hak Akses (`/settings`): accordion `master.asisten_admin`, badge `Label Admin · Non-Total`, dan daftar *drag-and-drop* Master Jabatan & Master Divisi tampil normal.
- **Local QA Hardening:** Penambahan `dataTransfer` (`effectAllowed`, `setData`, `dropEffect`, `getData`) pada handler *drag-and-drop* di `apps/erp/src/app/(portal)/settings/page.tsx` terverifikasi di browser lokal (`1280x800` & mobile sempit) sebelum deploy ke VM `112`.
