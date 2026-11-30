# 05 — Gemini Connectors Menolak Bearer Token Statis (*"Gemini requires standard OAuth"*)

**Status:** `FIXED`  
**Komponen:** `apps/api/src/routes/oauth.routes.ts`, `apps/api/src/routes/mcp.routes.ts`, `apps/api/src/db/schema.ts`, `nginx/default.conf`  
**Ditemukan Pada:** Uji koneksi pertama ke Gemini Connectors (`2026-12-01`)

---

## Gejala
1. Saat memasukkan URL `https://.../mcp` di modal **Gemini → Connectors → `+ Custom`**, muncul error:
   > *"This MCP server uses an authentication method that Gemini doesn't support. Gemini requires standard OAuth for server connections."*
2. Form *Custom Connector* di Gemini juga **tidak memiliki kolom input Bearer Token manual**, sehingga token `mobcomm_mcp_...` dari `/profil` tidak bisa ditempelkan di sana.

---

## Akar Masalah
- Pada tahap awal (`M6a`–`M6g`), endpoint `/mcp` hanya mengimplementasikan autentikasi **Personal Bearer Token** statis dan mengembalikan `401` tanpa header `WWW-Authenticate` maupun metadata discovery OAuth 2.1.
- Klien MCP web resmi seperti **Gemini Connectors** mewajibkan alur **Standard MCP OAuth 2.1**:
  1. Header `WWW-Authenticate: Bearer resource_metadata="..."` pada respons `401 /mcp`
  2. RFC 9728 (`GET /.well-known/oauth-protected-resource`)
  3. RFC 8414 (`GET /.well-known/oauth-authorization-server`)
  4. RFC 7591 Dynamic Client Registration (`POST /oauth/register`)
  5. Authorization Code + PKCE `S256` (`/oauth/authorize`, `/oauth/token` dengan `refresh_token`, `/oauth/revoke`).

---

## Solusi yang Diterapkan (`ADR-020` / `M6h`–`M6j`)
1. Menerapkan **Dual-Mode Auth** pada `/mcp` (Personal Bearer Token tetap didukung untuk Antigravity/Codex/Claude Desktop/`stdio`, ditambah Standard OAuth 2.1 untuk Web Connectors).
2. Menambahkan tabel `oauth_clients` dan `oauth_authorization_codes`, serta kolom OAuth di `agent_tokens` (`auth_type`, `oauth_client_id`, `refresh_token_hash`, `expires_at`).
3. Menambahkan consent screen UI Kit V2 di `/oauth/authorize` (mendukung session ERP maupun login NIM+Password langsung, tetap mengecek `mcp.access = ALLOWED`).
4. Menambahkan proxy Nginx untuk `/.well-known/oauth-protected-resource`, `/.well-known/oauth-authorization-server`, dan `/oauth/`, lalu deploy ke VM `112` (commit `ef930e0`).

---

## Verifikasi
- E2E `M6h` & `M6i` pada PostgreSQL nyata lulus (37/37 total test).
- Uji curl di VM `112` mengonfirmasi `401` + `WWW-Authenticate`, `200` pada kedua endpoint `/.well-known/*`, dan `400` pada `/oauth/authorize` kosong.
- Gemini Connectors berhenti memunculkan error *"Gemini requires standard OAuth"* dan berhasil masuk ke tahap registrasi DCR serta membuka layar `/oauth/authorize`.
