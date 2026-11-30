# m6-mcp-connector — Official MCP Server & AI Connector

**Spec Reference:** `docs/build-spec.md` §2.6, `docs/decisions.md` (`ADR-006`, `ADR-010`, `ADR-012`, `ADR-013`, `ADR-015`, `ADR-016`, `ADR-017`, `ADR-018`, `ADR-019`)  
**Status:** `done`

## Acceptance Criteria
- [x] Kontrak shared (`packages/shared/src/index.ts`) menambahkan rule key `mcp.access` pada `JABATAN_RULE_KEYS` serta Zod DTO token MCP (`McpTokenDto`, `AdminMcpTokenDto`, `CreateMcpTokenInputSchema`, `CreateMcpTokenResponseSchema`).
- [x] Skema tabel `agent_tokens` di PostgreSQL terikat ke masing-masing akun (`assistant_id` FK → `assistants.id` `ON DELETE CASCADE`), menyimpan `token_hash` (SHA-256 UNIQUE), `token_prefix`, `name`, `is_active`, `last_used_at`, `revoked_at`, dan `created_at`.
- [x] Pengaturan Admin di `/settings` (`07-F2`):
  - Menyediakan accordion RBAC **`mcp.access`** (`ALLOWED` | `DENIED`, default `ALLOWED` untuk semua Jabatan kecuali dibatasi Admin).
  - Menyediakan daftar monitoring & tombol paksa `Revoke` (`15AF`) token milik asisten lintas akun untuk jabatan berizin `settings.integrasi = ALLOWED` (dan `settings.access = ALLOWED`), **tanpa form generate token di `/settings`**.
- [x] Manajemen token pribadi di `/profil`:
  - Menyediakan tab underline ke-3 **`Koneksi MCP`** (hanya tampil jika jabatan user memiliki `mcp.access = ALLOWED`).
  - Asisten `Aktif` dapat membuat token baru (raw Bearer token tampil **hanya sekali** untuk disalin), melihat URL endpoint `/mcp`, dan mencabut token pribadinya sendiri.
- [x] Official MCP Server (`@modelcontextprotocol/sdk`) di `apps/api` berjalan via **Remote Streamable HTTP (`ALL /mcp`)** dan mendukung **Local `stdio`** wrapper (`apps/mcp` / `@mobcomm/mcp`) untuk konektor **Gemini, ChatGPT (GPT), Claude, Codex, dan Antigravity**.
- [x] Setiap request `/mcp` memvalidasi Bearer token, mengecek status akun (`assistants.status === 'Aktif'`, `profile_completed === true`), `mcp.access === 'ALLOWED'`, `jabatan_permissions`, serta `proker_members`/`proker_role_permissions` secara **real-time** ke PostgreSQL (plus rate limiting per token).
- [x] Setiap pemanggilan tool MCP mencatat entri ke `audit_logs` (`performed_by = "mcp:<nim>:<token_name>"`), mengisi `created_by`/`requested_by` dari `assistant_id` pemilik token, dan memublikasikan topik invalidasi ke `RealtimeEventBus` (`ADR-016`) saat mutasi berhasil.
- [x] Batasan operasi fase ini adalah **Read + Create Draft/Request** (semua aktivitas normal diperbolehkan sesuai RBAC `/settings`; **tanpa** aksi ACC/Approve/Reject dan **tanpa** Delete via MCP):
  - **Read Tools (9):** `get_dashboard_summary` (mengecualikan proker `PAUSED`/`DIBATALKAN`), `list_assistants` (mendukung filter `division_id`, `jabatan_id`, `status` & mengembalikan `division` + `jabatan.category`), `list_lab_divisions`, `list_prokers`, `get_proker_tasks` (beserta `proker_divisions`), `list_finance_summary`, `list_finance_transactions`, `list_calendar_events`, `list_news`.
  - **Create Tools (5):** `create_proker_task` (wajib `target_division_id` di `proker_divisions`, ditolak jika proker `PAUSED`/`DIBATALKAN`/`PERLU_DILENGKAPI`, cek `proker.kanban`), `submit_task_progress` (`task_status_requests` status `PENDING`), `create_finance_request` (status awal `Pending`, cek `kas.pengajuan`), `create_calendar_event` (cek `kalender.lab = CRUD`), `create_news_draft` (`is_published: false`, cek `berita.kelola = CRUD`).
- [x] Konfigurasi `nginx/default.conf` (`ADR-017`) menambahkan `location /mcp` ke `http://api:4000/mcp` (`proxy_buffering off`, `proxy_cache off`, `X-Accel-Buffering no`), dan tersedia panduan koneksi `docs/mcp-setup.md` untuk **Gemini, ChatGPT (GPT), Claude, Codex, dan Antigravity**.

## Gate
- [x] `lint` + `typecheck` + `build`
- [x] `e2e` (`tests/e2e/m6-mcp-connector.e2e-spec.ts` pada PostgreSQL nyata)
- [x] Uji koneksi nyata dari MCP client (StreamableHTTPClientTransport & StdioClientTransport `apps/mcp`) & Browser Visual QA pada `/profil` dan `/settings` (`07-F2`, `15AF`) dengan `0` `[OPEN]` di `docs/screens/problems.txt`

## Slices (Breakdown 7 Tahap Granular)
| Slice | Scope | Status |
| :--- | :--- | :--- |
| `M6a` | **Kontrak Shared, Skema `agent_tokens` & RBAC `mcp.access`:** Tambah `mcp.access` di `JABATAN_RULE_KEYS` + Zod DTO token MCP di `packages/shared`, buat tabel `agent_tokens` (`assistant_id`) di `schema.ts`, migrasi & backfill `mcp.access = ALLOWED` untuk semua jabatan di `db/index.ts` & `settings.routes.ts` + E2E migrasi/seed. | `done` |
| `M6b` | **API Manajemen Token Pribadi & Monitoring Admin:** Endpoint `GET/POST/DELETE /api/profile/mcp-tokens` (guard `mcp.access = ALLOWED` + akun `Aktif`, raw token tampil sekali, SHA-256 hash) dan `GET/DELETE /api/settings/mcp-tokens` (guard `settings.integrasi = ALLOWED`, khusus monitoring & paksa revoke) + `audit_logs` + E2E RBAC & cross-user isolation. | `done` |
| `M6c` | **UI `/profil` (Tab Koneksi MCP) & `/settings` (RBAC `mcp.access` + Monitoring/Revoke):** Tambah tab underline ke-3 `Koneksi MCP` di `apps/erp/src/app/(portal)/profil/page.tsx`, hapus tombol/modal generate token dari `apps/erp/src/app/(portal)/settings/page.tsx` (`07-F2`) lalu ganti dengan accordion `mcp.access` + tabel monitoring/paksa revoke (`15AF`) + Browser Visual QA (`0 [OPEN]`). | `done` |
| `M6d` | **Fondasi Server MCP (`/mcp`), Auth Bearer Real-Time, Rate Limit & Audit Helper:** Install `@modelcontextprotocol/sdk`, mount Streamable HTTP `ALL /mcp` di `apps/api/src/app.ts`, resolver konteks akun real-time (`assistant`, `jabatan_permissions`, `proker_members`), rate limiter per token, helper `audit_logs` + `RealtimeEventBus` + E2E auth (`401`/`403`/revoked/non-aktif). | `done` |
| `M6e` | **MCP Read Tools (9 Tools) & RBAC Filtering:** Implementasi `get_dashboard_summary`, `list_assistants`, `list_lab_divisions`, `list_prokers`, `get_proker_tasks`, `list_finance_summary`, `list_finance_transactions`, `list_calendar_events`, `list_news` + E2E isolasi data antar jabatan (`Admin` vs `Staff Divisi` pada modul `HIDDEN`/`DENIED`). | `done` |
| `M6f` | **MCP Create Tools (5 Tools), Validasi Domain & Realtime SSE:** Implementasi `create_proker_task`, `submit_task_progress`, `create_finance_request`, `create_calendar_event`, `create_news_draft` dengan `created_by`/`requested_by` dari `assistant_id` token, `audit_logs`, & `RealtimeEventBus.publish` + E2E happy path, negative RBAC (`403`), proker `PAUSED`/`DIBATALKAN`, dan verifikasi tidak ada tool ACC/Delete. | `done` |
| `M6g` | **Nginx Proxy (`/mcp`), `stdio` Wrapper (`apps/mcp`) & Panduan `docs/mcp-setup.md`:** Tambah `location /mcp` (unbuffered) di `nginx/default.conf`, workspace `apps/mcp` (`@mobcomm/mcp`), panduan koneksi **Gemini, ChatGPT (GPT), Claude, Codex, dan Antigravity**, uji koneksi nyata via MCP client/Inspector, dan full gate (`lint`, `typecheck`, `build`, `test:e2e`, `0 [OPEN]`). | `done` |

## Schema
- `agent_tokens`:
  - `id` (`uuid` PK, `defaultRandom()`)
  - `assistant_id` (`uuid`, not null FK → `assistants.id` `ON DELETE CASCADE` — pemilik token sekaligus aktor `created_by`/`requested_by` pada setiap tool write dan sumber evaluasi RBAC real-time)
  - `name` (`text`, not null — label perangkat/klien, mis. `gemini-personal`, `chatgpt-desktop`, `claude-web`, `antigravity`)
  - `token_hash` (`text`, unique, not null — SHA-256 hash dari raw Bearer token)
  - `token_prefix` (`text`, not null — beberapa karakter awal untuk identifikasi di UI `/profil` & `/settings`)
  - `is_active` (`boolean`, default `true`, not null)
  - `last_used_at` (`timestamp with time zone`, nullable)
  - `revoked_at` (`timestamp with time zone`, nullable)
  - `created_at` (`timestamp with time zone`, defaultNow, not null)
- `jabatan_permissions`:
  - Rule key baru **`mcp.access`** (`ALLOWED` | `DENIED`, default `ALLOWED` untuk semua jabatan saat seed/migrasi maupun saat membuat jabatan baru).

## API & UI Scope
- **Backend (`apps/api`):**
  - `GET /api/profile/mcp-tokens` — daftar token milik user login (guard: `requireAuth`, `mcp.access = ALLOWED`, `status === 'Aktif'`)
  - `POST /api/profile/mcp-tokens` — generate token pribadi baru; mengembalikan raw Bearer token **hanya sekali** saat dibuat
  - `DELETE /api/profile/mcp-tokens/:id` — revoke token milik sendiri (`assistant_id === auth.assistant.id`)
  - `GET /api/settings/mcp-tokens` — daftar monitoring token aktif/revoked seluruh asisten untuk Admin (guard: `settings.integrasi = ALLOWED`)
  - `DELETE /api/settings/mcp-tokens/:id` — paksa revoke token asisten mana pun oleh Admin (guard: `settings.integrasi = ALLOWED`, tercatat di `audit_logs`)
  - `ALL /mcp` — Remote Streamable HTTP MCP endpoint dengan `Authorization: Bearer <token>` auth (tanpa cookie session)
- **Frontend (`apps/erp`):**
  - `apps/erp/src/app/(portal)/profil/page.tsx` — tab underline ke-3 `Koneksi AI (MCP)` untuk generate/copy/revoke token pribadi & melihat endpoint `/mcp` (tersembunyi/terblokir bila `mcp.access = DENIED`)
  - `apps/erp/src/app/(portal)/settings/page.tsx` — section `07-F2` menampilkan accordion RBAC `mcp.access` per Jabatan serta tabel monitoring & modal konfirmasi paksa revoke (`15AF`), tanpa form/tombol generate token
- **Infra (`nginx/default.conf` & `apps/mcp`):**
  - `nginx/default.conf`: `location /mcp` → `http://api:4000/mcp` dengan `proxy_buffering off`, `proxy_cache off`, `X-Accel-Buffering no`
  - `apps/mcp`: local `stdio` wrapper (`@mobcomm/mcp`) yang meneruskan call ke backend/DB dengan Bearer token akun

## E2E Scenarios (`tests/e2e/m6-mcp-connector.e2e-spec.ts`)
1. **Migrasi & Default `mcp.access` (`M6a`):** Seluruh jabatan bawaan (`Admin` s/d `Staff Divisi`) maupun jabatan baru memiliki default `mcp.access = ALLOWED` di `jabatan_permissions`.
2. **Isolasi Manajemen Token (`M6b`):** Asisten berizin `mcp.access = ALLOWED` dapat membuat & mencabut token miliknya di `/api/profile/mcp-tokens`; tidak bisa mencabut token milik asisten lain (`403`/`404`); jika `mcp.access = DENIED`, akses `/api/profile/mcp-tokens` ditolak `403 Forbidden`; Admin (`settings.integrasi = ALLOWED`) dapat memantau dan memaksa revoke via `/api/settings/mcp-tokens`, sedangkan non-admin ditolak `403`.
3. **Auth Real-Time `/mcp` (`M6d`):** Koneksi `/mcp` tanpa Bearer token, token salah, token yang sudah di-revoke, akun dengan `status !== 'Aktif'`, atau jabatan yang baru diubah menjadi `mcp.access = DENIED` → ditolak `401`/`403`.
4. **Isolasi Read RBAC (`M6e`):** Token milik `Staff Divisi` (dengan `kas.asisten = HIDDEN`) tidak bisa membaca data kas lewat `list_finance_summary`/`list_finance_transactions` (`403 Forbidden`), sedangkan token milik `Bendahara Lab`/`Admin` berhasil.
5. **Create Tools, Aktor DB, Guard Proker & Realtime SSE (`M6f`):**
   - `create_proker_task` (wajib `target_division_id` pada proker `BERJALAN`), `submit_task_progress`, `create_finance_request`, `create_calendar_event`, dan `create_news_draft` mengisi `created_by`/`requested_by` dengan `assistant_id` pemilik token, mencatat `audit_logs` (`performed_by = "mcp:<nim>:<token_name>"`), dan memublikasikan event `RealtimeEventBus`.
   - Token jabatan/role tanpa izin (mis. `kalender.lab = VIEW_ONLY`, `berita.kelola = DENIED`, atau `proker.kanban = SUBMIT_PROGRESS`) ditolak `403 Forbidden` saat memanggil tool create terkait.
   - `create_proker_task` pada proker berstatus `PAUSED` atau `DIBATALKAN` ditolak sesuai `ADR-010`/`ADR-012`.
   - Tidak ada tool ACC/Approve maupun Delete yang terekspos di daftar tool `/mcp`.
