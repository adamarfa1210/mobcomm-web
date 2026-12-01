# 01 — Debug Lanjutan: Gemini Connectors Menolak MCP Setelah Login / OAuth Consent (`M9d`)

**Status:** `OPEN — PERLU DEBUG`  
**Terkait:** [docs/mcp-progress/06-gemini-account-linking-pending-token-exchange.md](../mcp-progress/06-gemini-account-linking-pending-token-exchange.md) · [docs/plan/m9-mcp-domain-migration.md](../plan/m9-mcp-domain-migration.md)

---

## 1. Gejala yang Dilaporkan
Saat menyambungkan MCP **`https://erp.mobcommlab.my.id/mcp`** di **Gemini Connectors**, user sudah melewati discovery, Dynamic Client Registration, dan halaman consent `/oauth/authorize` sebagai **`101012400063` (Adam Arfa · Sekretaris Lab)**, namun setelah persetujuan di browser, Gemini menolak konektornya (gejala identik dengan insiden `#06` *Account linking is required*).

---

## 2. Fakta Log VM `112` & Screenshot yang Sudah Terkumpul (`2026-12-01`)

### A. Log `erp-mobcomm-api`
- Bersih tanpa error runtime (`Migrations applied successfully.`, `ERP Mobcomm API listening on http://localhost:4000`).

### B. Log `erp-mobcomm-nginx` & Tabel PostgreSQL (`oauth_clients`, `oauth_authorization_codes`, `audit_logs`)
1. **Percobaan `14:15:14`–`14:15:38 UTC` (`21:15` WIB):**
   - `HEAD /mcp` (`401`), `/.well-known/oauth-protected-resource` (`200`), `/.well-known/oauth-authorization-server` (`200`), `POST /mcp` (`401`), `POST /oauth/register` (`201`, `mcp_client_465f68848eb59646b2adf197`).
   - `GET /oauth/authorize` (`200`, `UA: Edg/158.0.0.0`) → `POST /oauth/authorize` (`302`), tidak tercatat `OAUTH_AUTHORIZE_GRANTED` di `audit_logs` maupun code di `oauth_authorization_codes` (terlihat logout `14:16:37` dan login baru `14:16:53`).
2. **Percobaan `14:17:30`–`14:17:51 UTC` (`21:17` WIB):**
   - `POST /oauth/register` → `201` (`mcp_client_af0b1551ea17e244be5ba509`, `client_name: Google`, `token_endpoint_auth_method: client_secret_post`).
   - `GET /oauth/authorize` → `200` (`UA: Edg/158.0.0.0`).
   - `POST /oauth/authorize` → `302` (`UA: Edg/158.0.0.0`).
   - DB `audit_logs`: `OAUTH_AUTHORIZE_GRANTED` (`101012400063`, `14:17:51.068849+00`).
   - DB `oauth_authorization_codes`: baris diterbitkan (`S256`, `redirect_uri: https://oauth-redirect.googleusercontent.com/r/user_bound_custom-mcp-c6c5320d6e316da1473fde3f`, `expires_at: 14:18:51`), **`used_at = NULL`**.
   - **Nol** request `POST /oauth/token` yang masuk ke Nginx.
3. **Percobaan `14:38:40`–`14:38:54 UTC` (`21:38` WIB):**
   - `POST /oauth/register` → `201` (`mcp_client_8c2fa4356cd4934fffe8bf78`).
   - `GET /oauth/authorize` (`200`) → `POST /oauth/authorize` (`302`, `UA: Edg/158.0.0.0`).
   - DB `oauth_authorization_codes`: baris diterbitkan (`used_at = NULL`), **nol** request `POST /oauth/token`.
4. **Percobaan `14:39:39`–`14:43:15 UTC` (`21:39`–`21:43` WIB):**
   - Klien `mcp_client_7150913c75453239e6dc1cfa` & `mcp_client_70783788646b0c3b49545dc7` baru mencatat `GET /oauth/authorize` (`200`) — pada screenshot yang dikirim user:
     - Screenshot ke-1 diambil di **Microsoft Edge** sebelum tombol `Izinkan & Hubungkan` ditekan (DevTools di tab Elements/Console memperlihatkan error ekstensi MetaMask `inpage.js` yang tidak terkait OAuth).
     - Screenshot ke-2 & ke-3 diambil di **Google Chrome** sebelum tombol `Izinkan & Hubungkan` ditekan, dengan kotak **`Keep log`** pada tab **Network** belum dicentang, serta tampak ekstensi pemblokir aktif yang memblokir `static.cloudflareinsights.com` (`(failed)`).

---

## 3. Apa yang Harus Di-Debug di Sesi Berikutnya

### Langkah 1 — Tangkap Jejak Redirect `oauth-redirect.googleusercontent.com` dengan `Keep log`
1. Pastikan seluruh token OAuth lama di **Profil Saya → Koneksi MCP** (atau `/settings`) sudah dicabut (`Revoke`), dan tidak ada konektor lama tersisa di `https://gemini.google.com/customize/connectors`.
2. Gunakan profil **Google Chrome** bersih (tanpa ekstensi adblocker/privacy blocker yang aktif, atau nonaktifkan sementara) dengan **1 akun Google tunggal** (URL bersih tanpa `?pli=1`).
3. Mulai flow **dari `https://gemini.google.com/customize/connectors` di Chrome tersebut** (jangan menyalin URL `/oauth/authorize` dari Edge).
4. Saat tab `/oauth/authorize` terbuka:
   - Buka DevTools (`F12`) → tab **Network**.
   - **Centang `Keep log`** (`Preserve log`) **sebelum** menekan tombol apa pun.
   - Baru klik **`Izinkan & Hubungkan`**.
5. Periksa seluruh baris setelah `POST /oauth/authorize` (`302`):
   - Cek header `Location` dari `POST /oauth/authorize` (apakah `code` dan `state` utuh tanpa perubahan).
   - Cek status HTTP dan query/body respons dari `https://oauth-redirect.googleusercontent.com/r/...` dan redirect balik ke `gemini.google.com/...`.

### Langkah 2 — Verifikasi Parameter & Perilaku Server Jika Google Masih Menolak Setelah Chrome Bersih
Jika pada Chrome bersih (1 akun, tanpa adblocker, `Keep log` aktif) `oauth-redirect.googleusercontent.com` tetap gagal memanggil `POST /oauth/token`, periksa hal berikut di `apps/api/src/routes/oauth.routes.ts` dan log VM `112`:
1. **Parameter `resource` (RFC 8707) & `scope`:** Log Nginx memperlihatkan Gemini mengirim `&scope=mcp:tools&resource=https://erp.mobcommlab.my.id/mcp` pada `GET /oauth/authorize`. Pastikan `oauth_authorization_codes` dan respons `/oauth/token` tidak ditolak oleh validasi sisi Google terkait `resource`/`scope` atau `issuer`.
2. **Periksa `client_secret_post` pada `/oauth/register`:** Pastikan `POST /oauth/register` (`client_id`, `client_secret`, `token_endpoint_auth_method: 'client_secret_post'`) tersimpan konsisten dan bila `POST /oauth/token` akhirnya masuk namun ditolak (`400`/`401`), catat body error exact di log API.
3. **Periksa header `Referer-Policy` / `X-Frame-Options` / `Set-Cookie` pada `POST /oauth/authorize`:** Uji apakah `POST /oauth/authorize` perlu menghapus atau menyesuaikan `mobcomm_oauth_csrf` atau header respons pada `/oauth/*`.
4. **Cek juga klien pembanding:** Uji sambungkan **ChatGPT Web** atau **Antigravity / Claude Code** ke `https://erp.mobcommlab.my.id/mcp` untuk memastikan apakah masalah hanya spesifik pada relay browser Gemini atau menyeluruh di domain baru.

---

## 4. File yang Harus Di-Commit Setelah Debug & Verifikasi Selesai
*(Daftar file untuk bug OAuth ini; sesuaikan dengan temuan perbaikan di sesi berikutnya)*

| File | Alasan Commit |
| :--- | :--- |
| `apps/api/src/routes/oauth.routes.ts` | *(Jika diperlukan perbaikan kode OAuth dari hasil temuan Langkah 1–2; saat ini file ini juga sudah memuat `<link rel="icon" ...>` yang belum di-commit).* |
| `tests/e2e/m9-mcp-domain-migration.e2e-spec.ts` | Tambahan skenario E2E regresi jika ada perbaikan logika OAuth pada `oauth.routes.ts`. |
| `docs/mcp-progress/06-gemini-account-linking-pending-token-exchange.md` | Pembaruan catatan bila ditemukan perilaku baru pada domain `erp.mobcommlab.my.id`. |
| `docs/mcp-progress/09-domain-migration-erp-mobcommlab.md` | Catatan hasil akhir debug & verifikasi live reconnect `M9d`. |
| `docs/mcp-progress/README.md` | Ubah status `M9d` dan log `09` dari `in-progress` menjadi `done` / `FIXED`. |
| `docs/plan/m9-mcp-domain-migration.md` | Centang Gate `Browser Visual QA` & `Live AI Connector Verification`, ubah status `M9` & `M9d` menjadi `done`. |
| `docs/roadmap.md` | Ubah baris `M9` menjadi `done` dengan `Gate Passed` = `yes`. |
