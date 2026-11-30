# Architecture Specification — ERP Mobcomm

**Updated:** 2026-11-30  
**Target Deployment:** Personal VPS (Node.js 22 LTS + PostgreSQL 16 + Caddy/Nginx)

## 1. System Topology
```text
Client (Browser)                     AI Agents (Gemini / ChatGPT / Claude / Codex / Antigravity)
   │                                    │
   ▼                                    ▼ (Streamable HTTP /mcp + Per-Account Bearer Token)
[ Caddy / Nginx (HTTPS Reverse Proxy) ]
   ├── erp.mobcomm...   ──▶ [ Next.js ERP Portal (:3000) ]
   │                          ├── (standalone) /login, /lengkapi-akun, /coming-soon (Tanpa Sidebar/Navbar)
   │                          ├── (portal)     /, /asisten, /proker/*, /keuangan/*, /kalender, /berita/*, /profil, /settings
   │                          └── /api/events  (Streaming SSE Proxy tanpa buffering -> Hono /api/events)
   ├── mobcomm...       ──▶ [ Next.js Web Profile (:3001) ] (Fase 2)
   ├── api.mobcomm...   ──▶ [ Hono Backend API (:4000) + MCP Server (/mcp) + RealtimeEventBus SSE ]
   └── /uploads/*       ──▶ [ Local Disk / StorageAdapter ]
                                    │
                                    ▼
                            [ PostgreSQL 16/18 (:5432/5433) ]
```

## 2. Complete Tech Stack
| Layer | Technology | Role |
| :--- | :--- | :--- |
| **Runtime** | Node.js 22 LTS + TypeScript (Strict) | Bahasa tunggal untuk API, Frontend ERP, dan E2E test |
| **Monorepo** | NPM Workspaces (`apps/api`, `apps/erp`, `apps/mcp`, `packages/shared`) | Kontrak tipe, Zod schema, stdio MCP wrapper & helper terbagi |
| **Backend Framework** | Hono (`@hono/node-server`) | Lightweight, fast REST API |
| **Database & ORM** | PostgreSQL 16 + Drizzle ORM (`drizzle-kit`) | ACID transactions, type-safe SQL, clean migrations (termasuk `jabatan_positions.category` & `lab_divisions`) |
| **Auth & Security** | `bcryptjs` + `HttpOnly` Cookie + DB `sessions` + Rate Limiter | NIM login, `/lengkapi-akun` lock, session revocation, Dynamic RBAC Jabatan (`settings.access`)/Proker |
| **Validation** | Zod (`@hono/zod-validator`) | Request & payload validation |
| **Media Processing** | Sharp + Local Disk `/uploads` (`StorageAdapter`) | Konversi `.webp` otomatis (nota kas, foto profil, cover proker/berita, banner CMS 16:9) |
| **Frontend Framework** | Next.js 15 (App Router + Turbopack) + Tailwind CSS v4 | ERP Portal UI Kit V2 dengan SSR hydration (`fetchServerJson`), portal `SoftModal` & animasi transisi `.page-enter` |
| **Realtime & State** | SSE (`/api/events`) + `useRealtimeQuery` SWR Cache + `BroadcastChannel` | Deduplikasi request in-flight, `keepPreviousData`, hover/idle prefetching, & sinkronisasi lintas-tab `<650ms` |
| **UI & Charts** | `GroupedBarChart` (SVG) + Kalender Bulanan Custom + `lucide-react` | Grafik Arus Kas, Kalender Lab & Proker, Kanban 3-kolom, ikon vektor `1.5px–1.8px` |
| **Testing (VibeCode Gate)** | Vitest + Fetch/Hono Test Client (Real PostgreSQL) | Mandatory `tests/e2e/mX-*.e2e-spec.ts` per milestone |
| **VPS Infra** | Docker Compose (`postgres:16-alpine`, `api`, `erp`, `nginx:1.27-alpine`, `cloudflared`) | Reverse proxy Nginx (`:80`, SSE unbuffered `/api/events`), static `/uploads`, & Cloudflare Tunnel |
