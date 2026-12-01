# m9-mcp-domain-migration — MCP Production Domain Migration (`erp.mobcommlab.my.id`), OAuth HTTPS Hardening & Connector Sync

**Spec Reference:** `docs/build-spec.md` §2.6, `docs/decisions.md` (`ADR-006`, `ADR-017`, `ADR-019`, `ADR-020`, `ADR-021`, `ADR-022`), `docs/cloudflare-tunnel-dns.md`, `docs/mcp-setup.md`, `docs/plan/m6-mcp-connector.md`, `docs/plan/m7-mcp-asisten-panitia.md`  
**Status:** `in-progress` *(M9a–M9c selesai & M9d ter-deploy di VM 112; menunggu verifikasi Browser Visual QA & reconnect konektor AI oleh user)*

---

## Ringkasan Audit Baseline (`2026-12-01`)

### Sudah Otomatis Bekerja pada `https://erp.mobcommlab.my.id` (Terverifikasi Live)
- `GET https://erp.mobcommlab.my.id/.well-known/oauth-protected-resource` → `200 OK` (`resource: "https://erp.mobcommlab.my.id/mcp"`, `authorization_servers: ["https://erp.mobcommlab.my.id"]`).
- `GET https://erp.mobcommlab.my.id/.well-known/oauth-authorization-server` → `200 OK` (`issuer: "https://erp.mobcommlab.my.id"`, seluruh endpoint `/oauth/*` memakai domain baru).
- `GET https://erp.mobcommlab.my.id/mcp` (tanpa token) → `401 Unauthorized` dengan header `WWW-Authenticate: Bearer resource_metadata="https://erp.mobcommlab.my.id/.well-known/oauth-protected-resource"`.
- UI `/profil` (`apps/erp/src/app/(portal)/profil/page.tsx`) sudah dinamis memakai `${window.location.origin}/mcp`.

### Celah yang Menjadi Ruang Lingkup `M9`
- `docs/mcp-setup.md` masih mencantumkan contoh domain fiktif `https://erp.mobcomm.id/mcp`, placeholder `https://DOMAIN-ERP-ANDA/mcp` & `https://DOMAIN-TETAP-ERP-ANDA/mcp`, serta referensi container `erp-mobcomm-cloudflared` (padahal produksi live berjalan lewat host systemd `cloudflared.service` — Tunnel `Platform-NearRT-RIC` ke `http://192.168.10.124:80`). Belum ada panduan migrasi/reconnect klien AI dari `*.trycloudflare.com` ke `https://erp.mobcommlab.my.id/mcp`.
- `docs/mcp-progress/README.md`, `docs/mcp-progress/06-gemini-account-linking-pending-token-exchange.md`, dan `docs/architecture.md` belum mencantumkan domain produksi resmi `https://erp.mobcommlab.my.id`.
- `docker-compose.prod.yml` dan `.env.prod.example` belum meneruskan/mendokumentasikan `PUBLIC_APP_URL` (`https://erp.mobcommlab.my.id`) dan `CORS_ALLOWED_ORIGINS` ke service `api` (dibaca oleh `buildAllowedCorsOrigins()` di `apps/api/src/app.ts`).
- `apps/api/src/routes/oauth.routes.ts` (`GET /oauth/authorize`): cookie `OAUTH_CSRF_COOKIE` belum menyetel atribut `secure` dinamis saat request datang via HTTPS (`X-Forwarded-Proto: https`), berbeda dari pola `shouldUseSecureCookie(c)` di `apps/api/src/routes/auth.routes.ts`.
- Respons live dari Nginx + Hono pada rute `/.well-known/*` menunjukkan duplikasi security header (`x-frame-options: DENY` vs `SAMEORIGIN`, `x-content-type-options: nosniff` 2x, `referrer-policy` 2x) yang perlu dirapikan agar konsisten.
- Operasional VM `112`: masih tercatat container tunnel lama (`erp-mobcomm-quick-tunnel` / `erp-mobcomm-cloudflared`) di samping host `cloudflared.service` (`docs/cloudflare-tunnel-dns.md` §4B), dan sesi OAuth 2.1 lama (`*.trycloudflare.com`) perlu di-audit/revoke serta konektor AI perlu di-reconnect ke `https://erp.mobcommlab.my.id/mcp`.

---

## Acceptance Criteria
- [x] `docker-compose.prod.yml` meneruskan `PUBLIC_APP_URL` dan `CORS_ALLOWED_ORIGINS` (opsional) ke container `api`, dan `.env.prod.example` mendokumentasikan `PUBLIC_APP_URL=https://erp.mobcommlab.my.id`.
- [x] `apps/api/src/routes/oauth.routes.ts` menyetel flag `secure` secara dinamis pada `OAUTH_CSRF_COOKIE` saat `X-Forwarded-Proto: https` atau URL `https://` (mengikuti pola `shouldUseSecureCookie` di `auth.routes.ts`, tetap kompatibel untuk HTTP lokal/E2E), serta memastikan `resolvePublicOrigin` menormalkan trailing slash dan mendukung fallback aman `PUBLIC_APP_URL`.
- [x] Header keamanan pada rute API/OAuth/MCP tidak lagi terduplikasi/bertentangan antara `nginx/default.conf` dan `apps/api/src/app.ts`.
- [x] Dokumentasi MCP diperbarui sepenuhnya ke domain tetap `https://erp.mobcommlab.my.id/mcp`:
  - `docs/mcp-setup.md` mengganti seluruh placeholder/`erp.mobcomm.id` ke `https://erp.mobcommlab.my.id/mcp`, menyelaraskan catatan infrastruktur ke host `cloudflared.service` (`Platform-NearRT-RIC`), dan menambahkan panduan langkah migrasi/reconnect untuk Gemini Connectors, ChatGPT Web, Claude Web, Antigravity/Claude Code/Codex JSON, serta local `stdio` wrapper (`@mobcomm/mcp` `MOBCOMM_MCP_URL`).
  - `docs/architecture.md`, `docs/mcp-progress/README.md`, dan `docs/mcp-progress/06-gemini-account-linking-pending-token-exchange.md` (serta log `09` di `docs/mcp-progress/`) disinkronkan dengan domain produksi tetap `https://erp.mobcommlab.my.id`.
- [x] Real-DB E2E test (`tests/e2e/m9-mcp-domain-migration.e2e-spec.ts`) lulus pada PostgreSQL nyata mencakup discovery metadata & `WWW-Authenticate` domain `https://erp.mobcommlab.my.id`, `Secure` cookie OAuth over HTTPS, CORS allowlist `PUBLIC_APP_URL`, full OAuth 2.1 PKCE `S256` + `POST /mcp` (`22` tools utuh), RBAC (`401`/`403`), dan validasi (`400`).
- [ ] Deploy ke VM `112`, hentikan/bersihkan container quick tunnel lama (`erp-mobcomm-quick-tunnel` / `erp-mobcomm-cloudflared`) agar hanya host `cloudflared.service` aktif, audit/revoke token OAuth lama (`*.trycloudflare.com`), dan verifikasi live end-to-end (browser `/profil` tab `Koneksi MCP` menampilkan `https://erp.mobcommlab.my.id/mcp`, `0` `[OPEN]` di `docs/screens/problems.txt`, serta reconnect nyata konektor AI di `https://erp.mobcommlab.my.id/mcp`).

---

## Gate
- [x] `lint`
- [x] `typecheck`
- [x] `build` (4 workspace: `shared`, `api`, `mcp`, `erp`)
- [x] `e2e` (`tests/e2e/m9-mcp-domain-migration.e2e-spec.ts` + seluruh suite `m0`–`m8` pada PostgreSQL nyata — *10/10 file, 51/51 tests lulus*)
- [ ] Browser Visual QA (`https://erp.mobcommlab.my.id/profil` tab `Koneksi MCP` & `/settings` monitoring MCP, `0` `[OPEN]` di `docs/screens/problems.txt`)
- [ ] Live AI Connector Verification (`https://erp.mobcommlab.my.id/mcp` — OAuth 2.1 Gemini Connectors & Bearer / `stdio` `@mobcomm/mcp`)

---

## Slices
| Slice | Scope | Status |
| :--- | :--- | :--- |
| `M9a` | **OAuth HTTPS Hardening, Env Produksi & Header Consistency:** Tambah `PUBLIC_APP_URL` / `CORS_ALLOWED_ORIGINS` di `docker-compose.prod.yml` & `.env.prod.example`; tambahkan flag `secure` dinamis pada `OAUTH_CSRF_COOKIE` dan normalisasi `resolvePublicOrigin` di `apps/api/src/routes/oauth.routes.ts`; rapikan duplikasi security header antara `nginx/default.conf` & `apps/api/src/app.ts`. | `done` |
| `M9b` | **Sinkronisasi Dokumentasi MCP & Panduan Migrasi Klien:** Perbarui `docs/mcp-setup.md` ke `https://erp.mobcommlab.my.id/mcp` (termasuk bagian migrasi/reconnect dari `*.trycloudflare.com` untuk Gemini, ChatGPT, Claude, Antigravity, Codex, & `@mobcomm/mcp`), serta sinkronkan `docs/architecture.md` dan `docs/mcp-progress/` (`README.md`, `06`, & catatan `09`). | `done` |
| `M9c` | **Real-DB E2E Test & Full Automated Gate:** Implementasi `tests/e2e/m9-mcp-domain-migration.e2e-spec.ts` (proxy origin `erp.mobcommlab.my.id`, `Secure` CSRF cookie, CORS `PUBLIC_APP_URL`, OAuth 2.1 PKCE + 22 tools `/mcp`, RBAC `401`/`403`, validasi `400`) dan lulus full gate (`lint`, `typecheck`, `build`, `test:e2e`). | `done` |
| `M9d` | **Deploy VM `112`, Cleanup Tunnel/Token Lama & Live QA Konektor AI:** Deploy dengan `PUBLIC_APP_URL=https://erp.mobcommlab.my.id`, bersihkan container tunnel lama (`erp-mobcomm-quick-tunnel` / `erp-mobcomm-cloudflared`), revoke token OAuth lama, verifikasi browser QA `https://erp.mobcommlab.my.id/profil` & `/settings`, dan uji reconnect nyata Gemini Web OAuth 2.1 + Bearer/`stdio`. | `planned` |

---

## Schema
- Tidak ada penambahan atau perubahan tabel/kolom PostgreSQL pada `M9`. Menggunakan tabel existing (`agent_tokens`, `oauth_clients`, `oauth_authorization_codes`, `audit_logs`).
- Operasional produksi (`M9d`): pembersihan/pencabutan (revoke) baris `agent_tokens` (`auth_type = 'oauth'`) yang dibuat saat menggunakan domain `*.trycloudflare.com` agar pengguna menyambungkan ulang ke issuer `https://erp.mobcommlab.my.id`.

---

## API & UI Scope
- **Backend (`apps/api`):**
  - `apps/api/src/routes/oauth.routes.ts` — `secure` cookie dinamis untuk `OAUTH_CSRF_COOKIE` & normalisasi `resolvePublicOrigin` (fallback aman `PUBLIC_APP_URL`).
  - `apps/api/src/app.ts` & `nginx/default.conf` — konsistensi security headers tanpa duplikasi pada rute API/OAuth/MCP.
- **Infra & Env:**
  - `docker-compose.prod.yml` — teruskan `PUBLIC_APP_URL` dan `CORS_ALLOWED_ORIGINS` ke service `api`.
  - `.env.prod.example` — dokumentasikan `PUBLIC_APP_URL=https://erp.mobcommlab.my.id`.
- **Frontend (`apps/erp`):**
  - Tidak ada perubahan kode wajib pada `/profil` karena `apps/erp/src/app/(portal)/profil/page.tsx` sudah menggunakan `${window.location.origin}/mcp`; dilakukan verifikasi visual QA pada `https://erp.mobcommlab.my.id/profil` (tab `Koneksi MCP`) dan `https://erp.mobcommlab.my.id/settings`.
- **Docs:**
  - `docs/mcp-setup.md`, `docs/architecture.md`, `docs/mcp-progress/README.md`, `docs/mcp-progress/06-gemini-account-linking-pending-token-exchange.md`, dan catatan progress `docs/mcp-progress/09-domain-migration-erp-mobcommlab.md`.

---

## E2E Scenarios (`tests/e2e/m9-mcp-domain-migration.e2e-spec.ts`)
1. **Discovery & `WWW-Authenticate` Domain Produksi:** Request dengan header proxy Cloudflare/Nginx (`Host: erp.mobcommlab.my.id`, `X-Forwarded-Proto: https`) pada `401 /mcp`, `GET /.well-known/oauth-protected-resource`, `GET /.well-known/oauth-protected-resource/mcp`, dan `GET /.well-known/oauth-authorization-server` mengembalikan origin kanonik `https://erp.mobcommlab.my.id` tanpa trailing slash ganda.
2. **HTTPS Secure CSRF Cookie pada OAuth Consent:** `GET /oauth/authorize` menyertakan atribut `Secure` pada `mobcomm_oauth_csrf` ketika `X-Forwarded-Proto: https`, dan tidak menyertakan `Secure` pada request HTTP lokal.
3. **CORS Allowlist `PUBLIC_APP_URL`:** Request `OPTIONS`/CORS dengan `Origin: https://erp.mobcommlab.my.id` diizinkan ketika `PUBLIC_APP_URL=https://erp.mobcommlab.my.id`, sementara `Origin: https://evil.example` ditolak (`Access-Control-Allow-Origin` null).
4. **Full OAuth 2.1 PKCE `S256` & 22 Tools `/mcp` Non-Regression:** Registrasi client (`POST /oauth/register`) → consent (`GET/POST /oauth/authorize`) → token exchange (`POST /oauth/token`) → `POST /mcp` (`tools/list` mengembalikan tepat `22` tools & `get_my_mcp_context` sukses) → refresh token & revoke (`POST /oauth/revoke` langsung memblokir `/mcp` dengan `401`).
5. **RBAC & Validation Negative Cases:** Akun dengan `mcp.access = DENIED` ditolak `403` / `access_denied`; `redirect_uri` tidak valid atau PKCE `code_verifier` salah ditolak `400`; token invalid/revoked ditolak `401` dengan `WWW-Authenticate` ber-origin `https://erp.mobcommlab.my.id`.

---

## Deployment & Live Verification Summary (VM 112)
- **Deploy Produksi (`192.168.10.124`, `/home/mobcomm/mobcomm-web`, commit `da62a1c`):**
  - `git pull origin main` fast-forward ke `da62a1c`, env aktif `.env` dilengkapi `PUBLIC_APP_URL=https://erp.mobcommlab.my.id`.
  - `erp-mobcomm-api` dibangun ulang dan berstatus `healthy`; `nginx -t` valid dan `erp-mobcomm-nginx` di-restart.
  - Container tunnel lama `erp-mobcomm-quick-tunnel` dan `erp-mobcomm-cloudflared` dihapus (`sudo docker rm -f`), menyisakan `erp-mobcomm-api`, `erp-mobcomm-erp`, `erp-mobcomm-nginx`, dan `erp-mobcomm-postgres` serta `cloudflared.service` (`active`).
- **Verifikasi Endpoint Publik Live (`https://erp.mobcommlab.my.id`):**
  - `GET /health` → `200 OK` (`{"status":"ok","db":"connected"}`) dengan security header tunggal (`x-content-type-options: nosniff`, `x-frame-options: DENY`, `referrer-policy: strict-origin-when-cross-origin`).
  - `GET /.well-known/oauth-protected-resource` → `200 OK` (`resource: "https://erp.mobcommlab.my.id/mcp"`), security header tunggal (duplikasi sebelumnya teratasi).
  - `GET /.well-known/oauth-authorization-server` → `200 OK` (`issuer: "https://erp.mobcommlab.my.id"`), security header tunggal.
  - `GET /mcp` (tanpa token) → `401 Unauthorized` + `www-authenticate: Bearer resource_metadata="https://erp.mobcommlab.my.id/.well-known/oauth-protected-resource"`.
  - `HEAD /login` → `200 OK` (`x-frame-options: SAMEORIGIN`).
- **Sesi OAuth Aktif di DB Produksi (perlu dicabut/disambung ulang oleh user bila berasal dari domain lama):**
  - `ChatGPT` (`id: cd0815a6-def9-4157-9cce-ba68f226859d`, dibuat `2026-12-01 06:25:11+00`)
  - `Google` (`id: c14e0f39-e041-4c55-9280-44eeade45605`, dibuat `2026-11-30 18:57:39+00`)
- **Sisa Langkah Sisi User:** Uji visual `/profil` (tab `Koneksi MCP`) & `/settings` di `https://erp.mobcommlab.my.id`, cabut token OAuth lama bila perlu, dan sambungkan ulang konektor AI (Gemini/ChatGPT/Claude/Antigravity) ke `https://erp.mobcommlab.my.id/mcp`.
