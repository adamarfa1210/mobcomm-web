# r2-realtime-performance — Realtime SSE Sync, SSR Hydration & Smooth Navigation (R7)

**Spec Reference:** `docs/decisions.md` (`ADR-016`), `docs/architecture.md`  
**Status:** `done`

## Acceptance Criteria
- [x] Backend menyediakan endpoint SSE `GET /api/events` (`requireAuth`) dengan `RealtimeEventBus` yang memublikasikan topik invalidasi otomatis dari mutasi `POST`/`PATCH`/`PUT`/`DELETE` (`2xx`).
- [x] Next.js menyediakan streaming proxy `/api/events` tanpa buffering (`ReadableStream` reader pump, `X-Accel-Buffering: no`) serta SSR initial hydration pada `RootLayout` (`/api/auth/me`) dan Dashboard Utama (`/api/dashboard?range=MONTH`).
- [x] Client SWR cache (`apps/erp/src/lib/realtime-cache.ts`) menghilangkan duplikasi fetch 2x, mendukung `keepPreviousData`, `BroadcastChannel` lintas-tab, refcounting topik, hover/focus prefetch, idle warm-up, dan animasi transisi `.page-enter`.
- [x] Seluruh halaman portal (`12` rute + `Proker` sub-tabs) bermigrasi ke `useRealtimeQuery` tanpa flash skeleton/placeholder saat berpindah halaman.
- [x] Real-DB E2E (`m0`–`m5` + SSE Scenario 3), `lint`, `typecheck`, `build`, `vibecode check`, dan verifikasi live browser (termasuk sinkronisasi multi-tab `< 2s`) lulus 100%.

## Gate
- [x] `lint`
- [x] `typecheck`
- [x] `build`
- [x] `e2e` (real PostgreSQL — 6 file / 22 test lulus)
- [x] `npx vibecode check` (`0` missing files, `0` `[OPEN]` UI bugs)
- [x] Live Browser Re-Benchmark (`0` skeleton flash, `0` duplikasi 2x request, SSE flush `22ms`, multi-tab sync `601–644ms`)

## Slices
| Slice | Scope | Status |
| :--- | :--- | :--- |
| `R7` | Backend SSE Event Bus (`/api/events`), Next.js streaming proxy, SSR initial hydration, client SWR cache (`useRealtimeQuery`), hover/idle prefetching & `.page-enter` transitions | `done` |

## Scope & Ringkasan Implementasi
- **Backend (`apps/api`):**
  - `src/services/realtime.service.ts` — `RealtimeEventBus` + `resolveTopicsForPath()`
  - `src/routes/events.routes.ts` — `GET /api/events` SSE stream + 25s heartbeat
  - `src/app.ts` — middleware global mutasi `2xx` + mount `/api/events`
  - `src/db/index.ts` — loopback `127.0.0.1:5433` + pool `max: 15`
- **Frontend (`apps/erp`):**
  - `src/app/api/events/route.ts` — streaming proxy SSE eksplisit
  - `src/lib/server-api.ts` — `fetchServerJson()` untuk SSR hydration
  - `src/lib/realtime-cache.ts` — `useRealtimeQuery`, `invalidateTopics`, `prefetchRouteData`, `scheduleIdleWarmup`
  - `src/components/providers/auth-provider.tsx`, `src/app/layout.tsx`, `src/components/layout/app-shell.tsx`, `src/app/(portal)/page.tsx`, `src/components/dashboard/dashboard-client.tsx`, & seluruh halaman portal
- **E2E Verification (`tests/e2e/m5-dashboard-integration.e2e-spec.ts`):**
  - Scenario 3 memverifikasi `401` unauthenticated pada `GET /api/events` dan push event `invalidate` (`"news"`, `"dashboard"`) setelah mutasi PostgreSQL nyata.
