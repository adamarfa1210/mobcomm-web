# Architecture Specification — ERP Mobcomm

**Updated:** 2026-11-29  
**Target Deployment:** Personal VPS (Node.js 22 LTS + PostgreSQL 16 + Caddy/Nginx)

## 1. System Topology
```text
Client (Browser)                     AI Agents (Claude / Codex / Antigravity)
   │                                    │
   ▼                                    ▼ (Streamable HTTP /mcp + Bearer Token)
[ Caddy / Nginx (HTTPS Reverse Proxy) ]
   ├── erp.mobcomm...   ──▶ [ Next.js ERP Portal (:3000) ]
   │                          ├── (standalone) /login, /lengkapi-akun, /coming-soon (Tanpa Sidebar/Navbar)
   │                          └── (portal)     /, /asisten, /proker/*, /keuangan/*, /kalender, /berita/*, /cms, /profil, /settings
   ├── mobcomm...       ──▶ [ Next.js Web Profile (:3001) ] (Fase 2)
   ├── api.mobcomm...   ──▶ [ Hono Backend API (:4000) + /mcp ]
   └── /uploads/*       ──▶ [ Local Disk / StorageAdapter ]
                                    │
                                    ▼
                            [ PostgreSQL 16 (:5432) ]
```

## 2. Complete Tech Stack
| Layer | Technology | Role |
| :--- | :--- | :--- |
| **Runtime** | Node.js 22 LTS + TypeScript (Strict) | Bahasa tunggal untuk API, Frontend ERP, dan E2E test |
| **Monorepo** | NPM Workspaces (`apps/api`, `apps/erp`, `packages/shared`) | Kontrak tipe, Zod schema & helper terbagi |
| **Backend Framework** | Hono (`@hono/node-server`) | Lightweight, fast REST API |
| **Database & ORM** | PostgreSQL 16 + Drizzle ORM (`drizzle-kit`) | ACID transactions, type-safe SQL, clean migrations |
| **Auth & Security** | `bcryptjs` + `HttpOnly` Cookie + DB `sessions` + Rate Limiter | NIM login, `/lengkapi-akun` lock, session revocation, Dynamic RBAC Jabatan/Proker |
| **Validation** | Zod (`@hono/zod-validator`) | Request & payload validation |
| **Media Processing** | Sharp + Local Disk `/uploads` (`StorageAdapter`) | Konversi `.webp` otomatis (nota kas, foto profil, cover proker/berita, banner CMS 16:9) |
| **Frontend Framework** | Next.js (App Router) + Tailwind CSS v4 + `shadcn/ui` | ERP Portal UI Kit V2 (plus Web Profile di Fase 2) |
| **Data & State** | TanStack Table v8 + TanStack Query + Lucide Icons | Tabel Asisten/Kas/Reset PW, sinkronisasi state, ikon vektor `1.5px–1.8px` |
| **Charts, Calendar, DnD** | Recharts + Kalender Bulanan Custom/FullCalendar + `@dnd-kit` | Grafik Arus Kas, Kalender Lab & Proker, Kanban 3-kolom |
| **Testing (VibeCode Gate)** | Vitest + Fetch/Hono Test Client (Real PostgreSQL) | Mandatory `tests/e2e/mX-*.e2e-spec.ts` per milestone |
| **VPS Infra** | Docker Compose / PM2 + Caddy | PostgreSQL, reverse proxy, & auto-HTTPS |
