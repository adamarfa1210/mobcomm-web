# m7-mcp-asisten-panitia — Atomic MCP Tools (Import NIM, Divisi & Panitia Proker) & Transport Stability

**Spec Reference:** `docs/build-spec.md` §2.6, `docs/decisions.md` (`ADR-002`, `ADR-006`, `ADR-011`, `ADR-012`, `ADR-013`, `ADR-018`, `ADR-019`, `ADR-020`, `ADR-021`), `docs/plan/m6-mcp-connector.md`  
**Status:** `done` *(M7a–M7e selesai, lolos 46/46 E2E & terverifikasi live di Gemini Web Connectors)*

---

## Prinsip Desain (Atomic & Composable — Tanpa 1 Tool Monolitik)
- **Granular & Fleksibel:** Setiap tool hanya memiliki **1 tanggung jawab kecil & spesifik** sehingga klien AI (**Gemini, ChatGPT, Claude, Codex, Antigravity**) dapat memanggilnya berdiri sendiri maupun merangkainya secara fleksibel sesuai konteks permintaan (misalnya: sekadar cek daftar panitia, hanya import NIM baru, hanya tambah divisi proker, hanya atur role/divisi 1 orang, atau alur gabungan dari gambar daftar panitia).
- **Zero Destructive & Zero Approval (`ADR-019`):** Tetap mempertahankan guardrail keamanan bahwa MCP tidak mengekspos tool hapus permanen (`delete_assistant`, `remove_proker_member`, `delete_proker_division`) maupun tool `ACC/Approve/Reject`.
- **Zero Perubahan Skema DB:** Seluruh fitur menggunakan tabel PostgreSQL yang sudah ada (`jabatan_positions`, `lab_divisions`, `assistants`, `prokers`, `proker_divisions`, `proker_members`, `proker_role_permissions`, `audit_logs`).

---

## Acceptance Criteria
- [x] **Stabilitas Transport `/mcp`:** Audit log Nginx/API VM `112` atas kendala *"Connecting to Erp Mobcomm Mcp"* terdokumentasi di `docs/mcp-progress/07-gemini-get-sse-200-empty-and-connecting-hang.md`, dan lifecycle `apps/api/src/routes/mcp.routes.ts` diperbaiki (`GET`/`HEAD`/non-`POST` mengembalikan `405 Allow: POST` alih-alih menutup SSE `200 0` di `finally`, serta `last_used_at` hanya dicatat pada `POST`).
- [x] **Ekstensi RBAC Helper MCP (`apps/api/src/mcp/context.ts`):** `resolveProkerActorAccess` membaca izin `proker.panitia` dari `prokerRolePermissions` dan mengekspos `panitiaAccess` serta `canManagePanitia` (`proker.panitia === 'CRUD'`).
- [x] **4 Atomic Read Tools Baru (`apps/api/src/mcp/read-tools.ts`):**
  1. `list_jabatan` — mengembalikan daftar Master Jabatan (`id`, `name`, `category`, `is_system`) dari `jabatan_positions`, dengan filter opsional `category` (`INTI` | `KEPALA_DIVISI` | `STAFF_DIVISI`) dan guard akun aktif `mcp.access = ALLOWED`.
  2. `list_proker_candidates` — mengembalikan daftar kandidat asisten berstatus `Aktif` (`id`, `nim`, `full_name`, `jabatan`, `division`) dengan filter opsional `search` (nama/NIM), menerapkan RBAC yang sama dengan `GET /api/prokers/candidates` (`proker.manager === 'ALLOWED'`, `master.asisten` `CRUD`/`VIEW_ONLY`, menjadi `lead_assistant_id` di salah satu proker, atau memiliki `proker_role` `'Penanggung Jawab'`/`'Inti'` di salah satu proker; selain itu `403 FORBIDDEN`).
  3. `list_proker_divisions` — mengembalikan daftar divisi proker (`id`, `name`, `color`) untuk satu `proker_id` tanpa harus memuat seluruh task Kanban (`404 NOT_FOUND` jika proker tidak ada).
  4. `list_proker_members` — mengembalikan daftar panitia proker (`id`, `assistant_id`, `nim`, `full_name`, `proker_role`, `display_role`, `proker_division_id`, `division`) beserta `current_member_access` (`proker_role`, `can_manage_panitia`) untuk satu `proker_id`, dengan filter opsional `proker_division_id` dan `role` (`Penanggung Jawab` | `Inti` | `Kepala Divisi` | `Staff Divisi` | `BELUM_DIATUR`).
- [x] **3 Atomic Write Tools Baru (`apps/api/src/mcp/create-tools.ts`):**
  5. `import_assistant_nims` — mengimport 1..100 NIM numerik baru (`BulkImportNimInputSchema`: `nims`, `jabatan_id`, `division_id?`), guard `master.asisten === 'CRUD'` (`403 FORBIDDEN` bila `VIEW_ONLY`/`HIDDEN`), normalisasi `division_id = null` bila `jabatan.category === 'INTI'`, validasi `lab_divisions` (`400 INVALID_DIVISION`) bila non-INTI dan `division_id` diisi, skip NIM duplikat secara idempoten (`skipped_nims`), membuat akun dengan `password_hash = bcrypt(nim)`, `status = 'Aktif'`, `profile_completed = false` (`ADR-002`/`ADR-011`), mengembalikan `imported: [{ id, nim, jabatan_id, division_id }]`, mencatat `audit_logs` (`IMPORT_NIM_BULK`, `performed_by = "mcp:<nim>:<token_name>"`), dan memublikasikan `RealtimeEventBus` (`['assistants', 'dashboard']`).
  6. `create_proker_division` — menambah 1 divisi proker baru (`proker_id`, `name`, `color` default `#2563EB`), guard `canManagePanitia === true` (`proker.panitia === 'CRUD'`), menolak `404 NOT_FOUND` jika proker tidak ada, menolak `409 PROKER_LOCKED` jika `proker.status` adalah `PAUSED`, `DIBATALKAN`, atau `SELESAI`, menolak `409 DUPLICATE_DIVISION` jika nama divisi (trimmed, case-insensitive) sudah terdaftar pada proker tersebut, mencatat `audit_logs` (`CREATE_PROKER_DIVISION`), dan memublikasikan `RealtimeEventBus` (`['prokers', 'dashboard']`).
  7. `upsert_proker_member` — menambah 1 asisten ke kepanitiaan proker **atau** memperbarui `proker_role` dan `proker_division_id`-nya secara idempoten (`UpsertProkerMemberInputSchema`), guard `canManagePanitia === true` (`proker.panitia === 'CRUD'`), memvalidasi `proker_id` (`404`) dan `assistant_id` di `assistants` (`404`), menolak `409 PROKER_LOCKED` bila `proker.status` adalah `PAUSED`/`DIBATALKAN`/`SELESAI`, menolak `409 CANNOT_MODIFY_LEAD` bila mengubah role `lead_assistant_id` menjadi selain `'Penanggung Jawab'`, mewajibkan `proker_division_id` valid milik proker tersebut (`400 INVALID_DIVISION`) untuk `'Kepala Divisi'`/`'Staff Divisi'` serta menormalisasi `proker_division_id = null` untuk `'Penanggung Jawab'`/`'Inti'`/`null` (`Belum Diatur`), mencatat `audit_logs` (`UPSERT_PROKER_MEMBER`), dan memublikasikan `RealtimeEventBus` (`['prokers', 'dashboard']`).
- [x] **Total Tools & Guardrail:** Total tools server MCP menjadi **22 tools** (15 existing `M6` + 7 atomic tools `M7`), tetap tanpa tool Delete & ACC/Approve.
- [x] **Optimasi Batch Gemini Chat (`M7f`):** `list_proker_candidates` mendukung `nims[]` + `missing_nims`, `create_proker_division` mendukung `divisions[]`, dan `upsert_proker_member` mendukung `members[]` (hingga 100 item dalam 1 transaksi) serta resolusi `nim` langsung.
- [x] **Dokumentasi & Live QA:** Panduan `docs/mcp-setup.md` diperbarui dengan daftar 22 tools dan contoh pola komposisi fleksibel, ter-deploy di VM `112`, serta terverifikasi langsung di Gemini Web Connectors.

---

## Gate
- [x] `lint`
- [x] `typecheck`
- [x] `build`
- [x] `e2e` (`tests/e2e/m7-mcp-asisten-panitia.e2e-spec.ts` pada PostgreSQL nyata — *5/5 `M7` & 46/46 total `M0`–`M8` lulus*)
- [x] Live QA Gemini Connectors di VM `112` *(terkonfirmasi user tidak nyangkut & alur batch berjalan lancar)*
- [x] `docs/screens/problems.txt` memiliki `0` `[OPEN]` items

---

## Slices
| Slice | Scope | Status |
| :--- | :--- | :--- |
| `M7a` | **Investigasi Log VM 112 & Hardening Transport `/mcp`:** Audit access/error log Nginx & API untuk kasus `Connecting to Erp Mobcomm Mcp`, perbaiki lifecycle `GET`/`HEAD`/`POST` di `apps/api/src/routes/mcp.routes.ts`, catat troubleshooting `07` di `docs/mcp-progress/`, dan tambah E2E transport (`GET`/`HEAD`/`POST`). | `done` |
| `M7b` | **Ekstensi RBAC Helper MCP (`canManagePanitia`) & 4 Atomic Read Tools:** Perluas `resolveProkerActorAccess` di `apps/api/src/mcp/context.ts` untuk membaca `proker.panitia`; implementasikan `list_jabatan`, `list_proker_candidates`, `list_proker_divisions`, dan `list_proker_members` di `apps/api/src/mcp/read-tools.ts` + E2E real-DB. | `done` |
| `M7c` | **Atomic Write Tool Master Asisten (`import_assistant_nims`):** Implementasi `import_assistant_nims` dengan validasi `BulkImportNimInputSchema`, guard `master.asisten = CRUD`, idempotensi `skipped_nims`, `audit_logs`, dan `RealtimeEventBus` + E2E real-DB. | `done` |
| `M7d` | **Atomic Write Tools Divisi & Kepanitiaan Proker (`create_proker_division`, `upsert_proker_member`):** Implementasi keduanya dengan guard `proker.panitia = CRUD`, guard status proker (`PAUSED`/`DIBATALKAN`/`SELESAI`), anti-duplikat divisi, proteksi `lead_assistant_id`, `audit_logs`, dan `RealtimeEventBus` + E2E komposisi multi-tool & optimasi batch Gemini Chat (`divisions[]`, `members[]`, `nims[]`). | `done` |
| `M7e` | **Sinkronisasi Dokumentasi, Deploy VM 112 & Live QA Gemini Connectors:** Perbarui `docs/mcp-setup.md` (daftar 22 tools & contoh pola komposisi), deploy ke VM `112`, uji nyata di Gemini Connectors (terkonfirmasi lancar tanpa nyangkut), dan lolos full gate (`lint`, `typecheck`, `build`, `e2e`, `0 [OPEN]`). | `done` |

---

## Detail Kontrak 7 Atomic Tools & Pola Komposisi Fleksibel

### Ringkasan Kontrak Tools Baru
| Tool | Tipe | Input Utama | Guard RBAC | Side Effects |
| :--- | :--- | :--- | :--- | :--- |
| `list_jabatan` | Read | `category?` | Akun aktif + `mcp.access = ALLOWED` | — |
| `list_proker_candidates` | Read | `search?`, `nims[]?` | `proker.manager = ALLOWED` / `master.asisten` / PJ atau Inti proker | Mengembalikan `candidates` (+ `missing_nims` bila `nims[]` diisi) |
| `list_proker_divisions` | Read | `proker_id` | Akun aktif + `mcp.access = ALLOWED` | — |
| `list_proker_members` | Read | `proker_id`, `proker_division_id?`, `role?` | Akun aktif + `mcp.access = ALLOWED` | — |
| `import_assistant_nims` | Write | `nims[]`, `jabatan_id`, `division_id?` | `master.asisten = CRUD` | `audit_logs` + SSE `['assistants', 'dashboard']` |
| `create_proker_division` | Write | `proker_id`, `name`/`color?` **atau** `divisions[]` | `proker.panitia = CRUD` (`canManagePanitia`) | `audit_logs` + SSE `['prokers', 'dashboard']` |
| `upsert_proker_member` | Write | `proker_id`, (`assistant_id`/`nim`, `proker_role`, `proker_division_id?`) **atau** `members[]` | `proker.panitia = CRUD` (`canManagePanitia`) | `audit_logs` + SSE `['prokers', 'dashboard']` |

### Contoh Pola Komposisi oleh AI Client
1. **Hanya cek struktur & anggota panitia proker:**
   `list_prokers` → `list_proker_divisions` → `list_proker_members`.
2. **Hanya import NIM asisten baru tanpa proker:**
   `list_jabatan` (+ `list_lab_divisions` bila non-INTI) → `import_assistant_nims`.
3. **Tambah atau ubah Role/Divisi 1 orang panitia yang sudah punya akun:**
   `list_prokers` → `list_proker_candidates(search)` + `list_proker_divisions` → `upsert_proker_member`.
4. **Alur lengkap dari gambar daftar panitia (mis. *Open Recruitment 2026*, dioptimalkan ~5–6 call):**
   - `list_prokers` (temukan `proker_id`) & `list_proker_divisions` (cek divisi yang sudah ada).
   - Bila ada divisi baru dari gambar → `create_proker_division(proker_id, divisions[])` (1 batch call untuk semua divisi baru).
   - `list_proker_candidates(nims[])` untuk mengecek sekaligus NIM mana yang sudah ada dan mana yang masuk `missing_nims`.
   - Bila `missing_nims` tidak kosong → `list_jabatan` → `import_assistant_nims` (1 batch call untuk semua NIM baru).
   - Untuk seluruh panitia pada daftar → `upsert_proker_member(proker_id, members[])` (1 batch call transaksi ACID hingga 100 panitia memakai `nim` atau `assistant_id`).

---

## Schema
Tidak ada penambahan tabel atau kolom database baru pada `M7`. Seluruh operasi memakai skema PostgreSQL existing di `apps/api/src/db/schema.ts`:
- `jabatan_positions`, `lab_divisions`, `assistants`
- `prokers`, `proker_divisions`, `proker_members`, `proker_role_permissions`
- `agent_tokens`, `audit_logs`

---

## API & UI Scope
- **Backend (`apps/api`):**
  - `apps/api/src/routes/mcp.routes.ts` — hardening lifecycle `GET`/`HEAD`/`POST` `WebStandardStreamableHTTPServerTransport`.
  - `apps/api/src/mcp/context.ts` — perluasan `resolveProkerActorAccess` dengan `panitiaAccess` dan `canManagePanitia`.
  - `apps/api/src/mcp/read-tools.ts` — penambahan 4 atomic read tools (`list_jabatan`, `list_proker_candidates`, `list_proker_divisions`, `list_proker_members`).
  - `apps/api/src/mcp/create-tools.ts` — penambahan 3 atomic write tools (`import_assistant_nims`, `create_proker_division`, `upsert_proker_member`) beserta dukungan batch & resolusi `nim`.
- **Frontend (`apps/erp`):**
  - Tidak ada perubahan UI khusus; mutasi melalui MCP otomatis memicu `RealtimeEventBus` (`assistants`, `prokers`, `dashboard`) sehingga halaman `/asisten` dan `/proker/[id]/panitia` ter-update real-time di browser ERP, dan jejak audit tampil dengan `performed_by = "mcp:<nim>:<token_name>"`.
- **Docs:**
  - `docs/mcp-setup.md`, `docs/mcp-progress/07-gemini-get-sse-200-empty-and-connecting-hang.md`, dan `docs/mcp-progress/08-gemini-sequential-tool-calls-batch-optimization.md`.

---

## E2E Scenarios (`tests/e2e/m7-mcp-asisten-panitia.e2e-spec.ts`)
1. **Transport Stability (`M7a`):** `GET /mcp` (`Accept: text/event-stream`) tanpa auth tetap `401` + `WWW-Authenticate`; `GET`/`HEAD /mcp` ber-auth mengembalikan `405` (`Allow: POST`) tanpa memperbarui `last_used_at`; `POST /mcp` mengembalikan `200` dan memperbarui `last_used_at`.
2. **Atomic Read Tools & RBAC (`M7b`):**
   - `list_jabatan` mengembalikan master jabatan dan mendukung filter `category`.
   - `list_proker_candidates` mengizinkan `proker.manager = ALLOWED`, `master.asisten`, `lead_assistant_id`, atau `Penanggung Jawab`/`Inti`, serta menolak `403` untuk asisten tanpa kewenangan tersebut.
   - `list_proker_divisions` dan `list_proker_members` mengembalikan daftar divisi/panitia + `current_member_access.can_manage_panitia`, serta menolak `404` bila `proker_id` tidak ditemukan.
3. **Import NIM Asisten (`M7c`):**
   - Jabatan berizin `master.asisten = CRUD` berhasil mengimport NIM baru via `import_assistant_nims`, mengembalikan `imported[]` (`id`, `nim`, `jabatan_id`, `division_id`), meng-skip NIM duplikat pada `skipped_nims`, memaksa `division_id = null` bila `jabatan.category === 'INTI'`, mencatat `audit_logs`, dan memublikasikan topik `['assistants', 'dashboard']`.
   - Jabatan dengan `master.asisten = VIEW_ONLY` atau `HIDDEN` ditolak `403 FORBIDDEN`; `jabatan_id` atau `division_id` tidak valid ditolak `400`.
4. **Divisi & Panitia Proker + Komposisi End-to-End (`M7d`):**
   - `Penanggung Jawab`/`Inti` (`proker.panitia = CRUD`) berhasil membuat divisi (`create_proker_division`) dan menambah/memperbarui panitia (`upsert_proker_member`) beserta validasi wajib `proker_division_id` untuk `Kepala Divisi`/`Staff Divisi` serta normalisasi `null` untuk `Inti`/`Penanggung Jawab`/`null`.
   - `Staff Divisi` atau non-panitia ditolak `403 FORBIDDEN`; duplikat nama divisi ditolak `409 DUPLICATE_DIVISION`; perubahan pada proker `PAUSED`/`DIBATALKAN`/`SELESAI` ditolak `409 PROKER_LOCKED`; perubahan role `lead_assistant_id` ke non-`Penanggung Jawab` ditolak `409 CANNOT_MODIFY_LEAD`.
   - Simulasi alur komposisi penuh: `list_prokers` → `create_proker_division` → `list_jabatan` → `import_assistant_nims` → `upsert_proker_member`, memverifikasi data tersimpan nyata di PostgreSQL, `audit_logs`, dan `RealtimeEventBus`.
   - Verifikasi `tools/list` mengembalikan tepat **22 tools** dan tetap tidak mengekspos tool `Delete` maupun `ACC/Approve`.
5. **Optimasi Batch Gemini Chat (`M7f`):**
   - `list_proker_candidates(nims[])` mengembalikan `candidates` yang ditemukan beserta `missing_nims` dalam 1 call.
   - `create_proker_division(divisions[])` membuat beberapa divisi sekaligus dan melewati nama duplikat via `skipped_divisions`.
   - `upsert_proker_member(members[])` melakukan upsert atomik campuran `nim` dan `assistant_id` dalam 1 transaksi, serta melakukan rollback penuh bila 1 item pada batch tidak valid (`INVALID_DIVISION`).
