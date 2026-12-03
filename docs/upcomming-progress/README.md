# Upcomming Progress & Handoff Sesi Berikutnya

**Dibuat:** 2026-12-01 21:55 WIB  
**Commit Terakhir di `origin/main` & Live di VM `112`:** `da62a1c` (`feat(mcp): migrate MCP production domain to erp.mobcommlab.my.id and harden OAuth HTTPS (M9a-M9c)`)  
**Aturan Akses VM `112`:** `c:\Users\Adam Arfa\Documents\Proxmox\Website\proxmox-access-rules.md` (`112 (Website)` → `Console` saja)

---

## Ringkasan Kondisi Saat Ini
1. **Domain Produksi Tetap (`https://erp.mobcommlab.my.id`):** Sudah aktif melalui host `cloudflared.service` (Tunnel `Platform-NearRT-RIC`) dan server `M9a`–`M9c` (`da62a1c`) sudah ter-deploy di VM `112`. Endpoint `/health`, `/.well-known/oauth-protected-resource`, `/.well-known/oauth-authorization-server`, `401 /mcp`, dan `/login` sudah terverifikasi live dengan security header tunggal.
2. **Masalah Terbuka (Perlu Debug):** Koneksi **Gemini Connectors** lewat OAuth 2.1 masih menolak setelah tahap `/oauth/authorize` (authorization code diterbitkan dengan `used_at = NULL`, namun `POST /oauth/token` tidak pernah dikirim oleh Google).
3. **Perubahan Lokal Belum Di-commit & Belum Di-deploy:** Pembaruan **favicon logo Mobcomm** pada browser tab (`apps/erp/src/app/layout.tsx` & `apps/api/src/routes/oauth.routes.ts`) serta sinkronisasi beberapa dokumentasi belum di-commit maupun di-deploy ke VM `112` atas arahan user (*"jangan commit dulu"*).

---

## Daftar Dokumen di Folder Ini

| No | Dokumen | Fokus Utama |
| :---: | :--- | :--- |
| `01` | [01-gemini-oauth-account-linking-debug.md](./01-gemini-oauth-account-linking-debug.md) | Rincian gejala, bukti log Nginx/API/DB VM `112`, hipotesis akar masalah, langkah debug terstruktur pada sesi berikutnya, serta daftar file yang berpotensi disentuh & di-commit setelah bug OAuth tuntas. |
| `02` | [02-pending-changes-commit-and-deploy.md](./02-pending-changes-commit-and-deploy.md) | Daftar lengkap perubahan lokal yang belum di-commit (`favicon` logo Mobcomm & sinkronisasi docs), file yang harus diabaikan (`=`, `apps/erp/tsconfig.tsbuildinfo`), serta runbook commit, push, dan deploy `api` + `erp` di VM `112`. |
| `03` | [03-mcp-calendar-categories-sync.md](./03-mcp-calendar-categories-sync.md) | Kebutuhan sinkronisasi kategori agenda Kalender Lab dinamis (`calendar_categories` dari `M14`) ke MCP tools (`list_calendar_categories` & `create_calendar_event`) untuk sesi update MCP berikutnya. |

---

## Urutan Kerja yang Disarankan di Sesi Berikutnya
1. **Debug & Selesaikan Gemini OAuth Account Linking** mengikuti langkah di [01-gemini-oauth-account-linking-debug.md](./01-gemini-oauth-account-linking-debug.md).
2. **Commit & Push** seluruh perubahan yang siap (favicon + fix OAuth jika ada + docs) mengikuti daftar tepat di masing-masing dokumen (jangan ikutkan file `=` atau `apps/erp/tsconfig.tsbuildinfo`).
3. **Deploy ke VM `112`** (`api` + `erp`) dan verifikasi live QA (`/profil`, `/settings`, `favicon`, dan reconnect Gemini Connectors) lalu tutup **`M9d`** menjadi `done` di `docs/plan/m9-mcp-domain-migration.md` dan `docs/roadmap.md`.
