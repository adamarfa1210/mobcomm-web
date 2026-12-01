# 09 — Migrasi Domain Produksi MCP ke `https://erp.mobcommlab.my.id` (`M9`)

**Status:** `IN_PROGRESS` *(`M9a`–`M9c` selesai & teruji lokal; `M9d` siap dijalankan di VM `112`)*  
**Komponen:** `apps/api/src/routes/oauth.routes.ts`, `apps/api/src/routes/auth.routes.ts`, `apps/api/src/app.ts`, `nginx/default.conf`, `docker-compose.prod.yml`, `.env.prod.example`, `docs/mcp-setup.md`  
**Referensi:** [docs/plan/m9-mcp-domain-migration.md](../plan/m9-mcp-domain-migration.md) · [docs/cloudflare-tunnel-dns.md](../cloudflare-tunnel-dns.md)

---

## 1. Verifikasi Baseline Live (`https://erp.mobcommlab.my.id`)
Sebelum perubahan kode `M9`, pemeriksaan langsung terhadap domain baru mengonfirmasi routing OAuth & MCP dasar sudah berjalan dinamis via `X-Forwarded-Proto` + `Host`:
- `GET https://erp.mobcommlab.my.id/.well-known/oauth-protected-resource` → `200 OK` (`resource: "https://erp.mobcommlab.my.id/mcp"`, `authorization_servers: ["https://erp.mobcommlab.my.id"]`).
- `GET https://erp.mobcommlab.my.id/.well-known/oauth-authorization-server` → `200 OK` (`issuer: "https://erp.mobcommlab.my.id"`, seluruh endpoint `/oauth/*` memakai domain tetap).
- `GET https://erp.mobcommlab.my.id/mcp` (tanpa token) → `401 Unauthorized` + header `WWW-Authenticate: Bearer resource_metadata="https://erp.mobcommlab.my.id/.well-known/oauth-protected-resource"`.

---

## 2. Hardening & Sinkronisasi yang Diterapkan (`M9a`–`M9c`)
1. **Dynamic `Secure` Cookie pada `OAUTH_CSRF_COOKIE`:** `GET /oauth/authorize` di `apps/api/src/routes/oauth.routes.ts` kini memakai `shouldUseSecureCookie(c)` (diekspor dari `auth.routes.ts`) sehingga cookie CSRF otomatis berflag `Secure` di balik HTTPS Cloudflare/Nginx dan tetap kompatibel untuk HTTP lokal/E2E.
2. **Normalisasi Origin & Fallback `PUBLIC_APP_URL`:** `resolvePublicOrigin` menormalkan protokol ke lowercase, menghapus trailing slash, serta mendukung fallback `PUBLIC_APP_URL` bila header `Host`/`X-Forwarded-Host` tidak tersedia. `buildAllowedCorsOrigins` di `apps/api/src/app.ts` juga menormalkan trailing slash pada `PUBLIC_APP_URL` / `CORS_ALLOWED_ORIGINS`.
3. **Env Produksi (`docker-compose.prod.yml` & `.env.prod.example`):** Meneruskan `PUBLIC_APP_URL` (default `https://erp.mobcommlab.my.id`) dan `CORS_ALLOWED_ORIGINS` ke service `api`.
4. **Deduplikasi Security Headers (`nginx/default.conf`):** Memindahkan `X-Content-Type-Options`, `X-Frame-Options`, dan `Referrer-Policy` dari level `server {}` ke `location / {}` (Next.js) karena Hono (`apps/api/src/app.ts`) sudah mengirimkannya pada rute API/OAuth/MCP.
5. **Dokumentasi & Panduan Migrasi Klien:** Memperbarui `docs/mcp-setup.md`, `docs/architecture.md`, `docs/mcp-progress/06`, dan `docs/mcp-progress/README.md` ke `https://erp.mobcommlab.my.id/mcp`, lengkap dengan langkah reconnect untuk Gemini Connectors, ChatGPT Web, Claude Web, Antigravity/Claude Code/Codex, dan `@mobcomm/mcp`.

---

## 3. Checklist Deploy & Migrasi Produksi di VM `112` (`M9d`)
1. Tarik perubahan terbaru di `/home/mobcomm/mobcomm-web` dan pastikan `.env.prod` (atau `.env`) memiliki `PUBLIC_APP_URL=https://erp.mobcommlab.my.id`.
2. Rebuild container `api` dan restart `nginx` agar `nginx/default.conf` terbaru dimuat bersih:
   ```bash
   sudo docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build api
   sudo docker exec erp-mobcomm-nginx nginx -t
   sudo docker compose -f docker-compose.prod.yml restart nginx
   ```
3. Hentikan/hapus container tunnel lama (`erp-mobcomm-quick-tunnel` / `erp-mobcomm-cloudflared`) agar hanya host `cloudflared.service` (`Platform-NearRT-RIC`) yang aktif.
4. Cabut sesi OAuth lama (`*.trycloudflare.com`) lewat **Profil Saya → Koneksi MCP** (atau `/settings`) dan sambungkan ulang konektor AI ke `https://erp.mobcommlab.my.id/mcp`.
