# Progress Implementasi & Troubleshooting MCP (`M6a`–`M9`)

**Updated:** 2026-12-01  
**Spec Reference:** [docs/plan/m6-mcp-connector.md](../plan/m6-mcp-connector.md) · [docs/plan/m7-mcp-asisten-panitia.md](../plan/m7-mcp-asisten-panitia.md) · [docs/plan/m9-mcp-domain-migration.md](../plan/m9-mcp-domain-migration.md) · [docs/decisions.md](../decisions.md) (`ADR-006`, `ADR-019`, `ADR-020`, `ADR-021`) · [docs/mcp-setup.md](../mcp-setup.md)

---

## 1. Status Progress Keseluruhan

Seluruh tahapan **Milestone 6 (`M6a`–`M6j`)** dan **Milestone 7 (`M7a`–`M7e`)** — serta sinkronisasi **`M8`** pada read tools MCP — telah selesai dan ter-deploy ke **VM `112 (Website)`**. Untuk migrasi domain tetap **`https://erp.mobcommlab.my.id`**, **`M9a`–`M9c`** telah selesai dan teruji E2E lokal, serta deployment server pada **`M9d`** (commit `da62a1c`) telah terpasang dan terverifikasi live di **VM `112`**, menyisakan langkah pencabutan token OAuth lama & reconnect konektor AI oleh user.

| Tahap | Cakupan | Status | Bukti Verifikasi |
| :--- | :--- | :--- | :--- |
| **`M6a`–`M6c`** | Schema `agent_tokens`, rule `mcp.access`, API `/api/profile/mcp-tokens` & `/api/settings/mcp-tokens`, tab `Koneksi MCP` di `/profil`, monitoring/revoke di `/settings` | `done` | E2E `M6a`–`M6b` + Browser Visual QA (`0` `[OPEN]`) |
| **`M6d`–`M6f`** | Server MCP `/mcp` (`@modelcontextprotocol/sdk`), auth Bearer real-time, rate limit, 9 Read + 1 Context + 5 Create tools (`audit_logs` + `RealtimeEventBus`) | `done` | E2E `M6d`–`M6f` (isolasi RBAC, guard `PAUSED`, tanpa Delete/ACC) |
| **`M6g`** | Proxy Nginx `/mcp`, bridge `stdio` (`apps/mcp`), & panduan `docs/mcp-setup.md` | `done` | E2E `M6g` (`StreamableHTTPClientTransport` & `StdioClientTransport`) |
| **`M6h`–`M6j`** | Dual-Mode **OAuth 2.1** (PKCE `S256` + DCR), consent UI `/oauth/authorize`, `/oauth/token` + `/oauth/revoke`, Nginx `/.well-known/oauth-*` + `/oauth/`, deploy VM `112` | `done` | E2E `M6h`–`M6i` + live Gemini Chrome sync (15 tools) & chat test |
| **`M7a`–`M7e`** | Hardening transport `GET`/`HEAD` (`405 Allow: POST`), 7 atomic tools (`list_jabatan`, `list_proker_candidates`, `list_proker_divisions`, `list_proker_members`, `import_assistant_nims`, `create_proker_division`, `upsert_proker_member`) + optimasi batch (`nims[]`, `divisions[]`, `members[]`) | `done` | E2E `M7a`–`M7f` (`5/5`, total `46/46` `m0`–`m8`) + live Gemini Web batch QA (`3` divisi + `11` panitia dalam ~14 detik) |
| **`M9a`–`M9c`** | Hardening `OAUTH_CSRF_COOKIE` (`Secure`), `PUBLIC_APP_URL` fallback + CORS normalization, deduplikasi header Nginx/Hono, sinkronisasi `docs/mcp-setup.md`, & Real-DB E2E `m9` | `done` | E2E `m9-mcp-domain-migration.e2e-spec.ts` + full gate (`lint`, `typecheck`, `build`, `test:e2e`) |
| **`M9d`** | Deploy `M9` ke VM `112`, cleanup container tunnel lama (`erp-mobcomm-quick-tunnel`/`erp-mobcomm-cloudflared`), verifikasi publik `https://erp.mobcommlab.my.id`, & reconnect AI oleh user | `in-progress` | VM `112` (`da62a1c`) & endpoint publik `https://erp.mobcommlab.my.id` terverifikasi; menunggu revoke token lama & reconnect konektor AI di browser user |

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
| `07` | `FIXED` | [07-gemini-get-sse-200-empty-and-connecting-hang.md](./07-gemini-get-sse-200-empty-and-connecting-hang.md) | `GET /mcp` mengembalikan SSE `200 0` byte akibat `server.close()` di `finally` saat Gemini Web terhenti di *Connecting* (`11.50` WIB) → `M7a` mengembalikan `405 Allow: POST` untuk non-`POST` & membatasi `last_used_at` ke `POST`. |
| `08` | `FIXED` | [08-gemini-sequential-tool-calls-batch-optimization.md](./08-gemini-sequential-tool-calls-batch-optimization.md) | Gemini Web berhenti setelah 3 call satuan `upsert_proker_member` pada 28 panitia → ditambahkan dukungan batch `nims[]` (+ `missing_nims`), `divisions[]`, dan `members[]` (100 item + resolusi `nim` langsung dalam 1 transaksi ACID). |
| `09` | `IN_PROGRESS` | [09-domain-migration-erp-mobcommlab.md](./09-domain-migration-erp-mobcommlab.md) | Migrasi domain produksi MCP ke `https://erp.mobcommlab.my.id`, dynamic `Secure` CSRF cookie OAuth, env `PUBLIC_APP_URL`, deduplikasi header Nginx/Hono, & panduan reconnect klien AI. |
