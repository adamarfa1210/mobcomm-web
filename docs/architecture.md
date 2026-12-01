# Architecture Specification — ERP Mobcomm

**Updated:** 2026-12-01  
**Target Deployment:** Personal VPS (Node.js 22 LTS + PostgreSQL 16 + Nginx + Cloudflare Tunnel)

## 1. System Topology
```text
Client (Browser)                     AI Agents (Gemini / ChatGPT / Claude / Codex / Antigravity)
   │                                    │
   ▼                                    ▼ (Streamable HTTP /mcp · Dual-Mode OAuth 2.1 + Bearer Token)
[ Nginx (:80) + Cloudflare Tunnel (https://erp.mobcommlab.my.id) ]
   ├── /login, /lengkapi-akun, ...  ──▶ [ Next.js ERP Portal (:3000) ]
   │     ├── (standalone) /login, /lengkapi-akun, /coming-soon (Tanpa Sidebar/Navbar)
   │     ├── (portal)     /, /asisten, /proker/*, /keuangan/*, /kalender, /berita/*, /profil, /settings
   │     └── /api/events  (Streaming SSE Proxy tanpa buffering -> Hono /api/events)
   ├── /api/*, /health              ──▶ [ Hono Backend API (:4000) + RealtimeEventBus SSE ]
   ├── /.well-known/oauth-*, /oauth/* ▶ [ Hono OAuth 2.1 Server (PKCE S256 + DCR) ]
   ├── /mcp                         ──▶ [ Official MCP Server (22 Atomic Tools, POST stateless) ]
   └── /uploads/*                   ──▶ [ Local Disk / StorageAdapter ]
                                            │
                                            ▼
                                    [ PostgreSQL 16 (:5432/5433) ]
```

## 2. Complete Tech Stack
| Layer | Technology | Role |
| :--- | :--- | :--- |
| **Runtime** | Node.js 22 LTS + TypeScript (Strict) | Bahasa tunggal untuk API, Frontend ERP, MCP bridge, dan E2E test |
| **Monorepo** | NPM Workspaces (`apps/api`, `apps/erp`, `apps/mcp`, `packages/shared`) | Kontrak tipe, Zod schema, stdio MCP wrapper (`@mobcomm/mcp`), & helper terbagi |
| **Backend Framework** | Hono (`@hono/node-server`) | Lightweight, fast REST API, OAuth 2.1 endpoints, & Streamable HTTP MCP |
| **Database & ORM** | PostgreSQL 16 + Drizzle ORM (`drizzle-kit`) | ACID transactions, type-safe SQL, clean migrations (`jabatan_positions.category/sort_order/exclude_from_count`, `lab_divisions.sort_order`, `agent_tokens`, `oauth_*`) |
| **Auth & Security** | `bcryptjs` + `HttpOnly` Cookie + DB `sessions` + OAuth 2.1 PKCE `S256` | NIM login, `/lengkapi-akun` lock, session revocation, Dynamic RBAC (`settings.access`, `mcp.access`, `master.asisten_admin`), & Dual-Mode MCP Auth |
| **AI & MCP Connector** | `@modelcontextprotocol/sdk` (`WebStandardStreamableHTTPServerTransport`) | **22 Atomic Composable Tools** (14 Read + 8 Write non-destruktif, mendukung batch `nims[]`/`divisions[]`/`members[]`), RBAC real-time, `audit_logs`, & SSE invalidation |
| **Validation** | Zod (`@hono/zod-validator`) | Request & payload validation |
| **Media Processing** | Sharp + Local Disk `/uploads` (`StorageAdapter`) | Konversi `.webp` otomatis (nota kas, foto profil, cover proker/berita, banner CMS 16:9) |
| **Frontend Framework** | Next.js 15 (App Router + Turbopack) + Tailwind CSS v4 | ERP Portal UI Kit V2 dengan SSR hydration (`fetchServerJson`), portal `SoftModal` & animasi transisi `.page-enter` |
| **Realtime & State** | SSE (`/api/events`) + `useRealtimeQuery` SWR Cache + `BroadcastChannel` | Deduplikasi request in-flight, `keepPreviousData`, hover/idle prefetching, & sinkronisasi lintas-tab `<650ms` |
| **UI & Charts** | `GroupedBarChart` (SVG) + Kalender Bulanan Custom + `lucide-react` | Grafik Arus Kas, Kalender Lab & Proker, Kanban 3-kolom, ikon vektor `1.5px–1.8px` |
| **Testing (VibeCode Gate)** | Vitest + Fetch/Hono Test Client (Real PostgreSQL) | Mandatory `tests/e2e/mX-*.e2e-spec.ts` per milestone |
| **VPS Infra** | Docker Compose (`postgres:16-alpine`, `api`, `erp`, `nginx:1.27-alpine`) + host `cloudflared.service` | Reverse proxy Nginx (`:80`, SSE unbuffered `/api/events`), static `/uploads`, & domain tetap `erp.mobcommlab.my.id` via Tunnel `Platform-NearRT-RIC` |
