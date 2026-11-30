# Progress Implementasi & Troubleshooting MCP (`M6a`–`M6j`)

**Updated:** 2026-12-01  
**Spec Reference:** [docs/plan/m6-mcp-connector.md](../plan/m6-mcp-connector.md) · [docs/decisions.md](../decisions.md) (`ADR-006`, `ADR-019`, `ADR-020`) · [docs/mcp-setup.md](../mcp-setup.md)

---

## 1. Status Progress Keseluruhan

Seluruh tahapan kode dan infrastruktur **Milestone 6 (`M6a`–`M6j`)** telah diimplementasikan, lolos gate otomatis lokal (`lint`, `typecheck`, `build` 4 workspace, dan **37/37 real-DB E2E tests** `m0`–`m6`), dan sudah di-deploy ke **VM `112 (Website)`** melalui commit `ef930e0` (serta sinkronisasi docs `927a6c8`).

| Tahap | Cakupan | Status | Bukti Verifikasi |
| :--- | :--- | :--- | :--- |
| **`M6a`–`M6c`** | Schema `agent_tokens`, rule `mcp.access`, API `/api/profile/mcp-tokens` & `/api/settings/mcp-tokens`, tab `Koneksi MCP` di `/profil`, monitoring/revoke di `/settings` | `done` | E2E `M6a`–`M6b` + Browser Visual QA (`0` `[OPEN]`) |
| **`M6d`–`M6f`** | Server MCP `/mcp` (`@modelcontextprotocol/sdk`), auth Bearer real-time, rate limit, 9 Read + 1 Context + 5 Create tools (`audit_logs` + `RealtimeEventBus`) | `done` | E2E `M6d`–`M6f` (isolasi RBAC, guard `PAUSED`, tanpa Delete/ACC) |
| **`M6g`** | Proxy Nginx `/mcp`, bridge `stdio` (`apps/mcp`), & panduan `docs/mcp-setup.md` | `done` | E2E `M6g` (`StreamableHTTPClientTransport` & `StdioClientTransport`) |
| **`M6h`–`M6j`** | Dual-Mode **OAuth 2.1** (PKCE `S256` + DCR), consent UI `/oauth/authorize`, `/oauth/token` + `/oauth/revoke`, Nginx `/.well-known/oauth-*` + `/oauth/`, deploy VM `112` | `done` | E2E `M6h`–`M6i` (37/37) + live Gemini Chrome sync (15 tools) & chat test |

---

## 2. Daftar Masalah & Troubleshoot (`docs/mcp-progress/`)

| No | Status | Dokumen Masalah & Troubleshoot | Ringkasan |
| :---: | :---: | :--- | :--- |
| `01` | `FIXED` | [01-windows-nextjs-build-oom.md](./01-windows-nextjs-build-oom.md) | `next build` OOM / `spawn UNKNOWN` di Windows 22-core saat commit virtual memory rendah → dibatasi `cpus: 2` khusus `win32`. |
| `02` | `FIXED` | [02-dockerfile-workspace-deps-npm-ci.md](./02-dockerfile-workspace-deps-npm-ci.md) | `Dockerfile` belum menyalin `apps/mcp/package.json` sebelum `npm ci` setelah penambahan workspace `@mobcomm/mcp`. |
| `03` | `FIXED` | [03-nginx-bind-mount-reload-404.md](./03-nginx-bind-mount-reload-404.md) | Endpoint `/mcp` mengembalikan `404` Next.js pasca-deploy karena container Nginx bind-mount belum di-restart. |
| `04` | `FIXED` | [04-ui-qa-profil-settings-polish.md](./04-ui-qa-profil-settings-polish.md) | 3 temuan visual QA di `/profil` dan `/settings` (subtitle modal terpotong, scrollbar tab mobile, backtick literal). |
| `05` | `FIXED` | [05-gemini-bearer-token-unsupported.md](./05-gemini-bearer-token-unsupported.md) | Gemini Connectors menolak Bearer Token statis (*"Gemini requires standard OAuth"*) → diatasi dengan Dual-Mode OAuth 2.1 (`M6h`–`M6j`). |
| `06` | `FIXED` | [06-gemini-account-linking-pending-token-exchange.md](./06-gemini-account-linking-pending-token-exchange.md) | Handoff `oauth-redirect.googleusercontent.com` sempat terhenti di Edge / sesi multi-akun (`pli=1`); di Google Chrome (`?hl=id`) OAuth 2.1 sukses sinkronisasi 15 tools dan lolos uji chat Gemini. |
