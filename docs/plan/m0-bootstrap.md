# m0-bootstrap — Bootstrap Monorepo, DB, Storage, UI Kit V2 & Fallback Route

**Spec Reference:** `docs/architecture.md`, `docs/build-spec.md` §2.7, `docs/decisions.md` ADR-009 & ADR-014  
**Status:** `done`

## Acceptance Criteria
- [x] Monorepo Node.js 22 (`apps/api`, `apps/erp`, `packages/shared`) diinisialisasi dengan TypeScript `strict`, ESLint, dan script root (`lint`, `typecheck`, `build`, `test:e2e`).
- [x] PostgreSQL 16 (`docker-compose.yml` untuk dev & test DB) + Drizzle ORM (`drizzle-kit`) terhubung dan migrasi awal berjalan bersih.
- [x] Endpoint `GET /health` mengembalikan `200 OK` beserta status koneksi database nyata (`{ status: "ok", db: "connected" }`).
- [x] `StorageAdapter` (disk lokal VPS `./uploads`) + pipeline Sharp `.webp` siap pakai dan teruji pada layanan internal (sebelum dibungkus middleware auth/RBAC di `M1`+).
- [x] Fondasi UI `apps/erp` (Next.js App Router + Tailwind v4 + `shadcn/ui` + token `UI Kit V2` + aset logo transparan + komponen `AppShell` + modal header `SM_Grad`) dan halaman *standalone* **`/coming-soon` (tanpa sidebar & tanpa navbar)** siap digunakan untuk rute yang ditunda/belum dibuat.
- [x] Vitest real-DB E2E harness terhubung ke PostgreSQL test nyata (`TEST_DATABASE_URL`).

## Gate
- [x] `lint`
- [x] `typecheck`
- [x] `build`
- [x] `e2e` (`tests/e2e/m0-bootstrap.e2e-spec.ts` pada PostgreSQL nyata)
- [x] Visual QA route `/coming-soon` (`docs/screens/problems.txt` = 0 `[OPEN]`)

## Slices
| Slice | Scope | Status |
| :--- | :--- | :--- |
| `M0a` | Inisialisasi monorepo (`apps/api`, `apps/erp`, `packages/shared` kontrak Zod/DTO dasar), `docker-compose.yml` PG16, Drizzle schema dasar (`audit_logs`) & `GET /health` | `done` |
| `M0b` | `StorageAdapter` lokal VPS + pipeline kompresi Sharp `.webp` + Vitest real-DB E2E test harness (`GET /health` & persistence `audit_logs`) | `done` |
| `M0c` | Fondasi UI Kit V2 di `apps/erp` (`AppShell`, Lucide icons, assets logo, modal pattern) & halaman standalone `/coming-soon` (tanpa sidebar/navbar) + Visual QA | `done` |

## Schema
- Ekstensi `pgcrypto` dan tabel `audit_logs` dasar (`id`, `entity_type`, `entity_id`, `action`, `performed_by`, `details`, `created_at`).

## API & UI Scope
- `apps/api`: `GET /health` → `{ status: "ok", db: "connected" }`, internal `MediaStorageService` (Sharp `.webp` converter ke lokal disk `./uploads`). *(Endpoint HTTP `/api/media/upload` berproteksi sesi/RBAC didaftarkan mulai `M1` setelah middleware auth tersedia agar tidak ada mock auth di `M0`.)*
- `apps/erp`: Route group `(standalone)/coming-soon` menampilkan UI Frame `16. Fitur Masih Dalam Pengembangan` tanpa sidebar dan tanpa navbar, dilengkapi flag/helper navigasi untuk fitur yang masih dikerjakan backend-nya atau tidak mendesak.
