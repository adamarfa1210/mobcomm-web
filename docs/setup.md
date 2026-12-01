# Local Setup & Verification — ERP Mobcomm

**Updated:** 2026-12-01

## 1. Prerequisites
- Node.js >= 22 LTS (`node -v`)
- PostgreSQL 16 (lokal atau via `docker compose up -d postgres`)
- Docker & Docker Compose v2 (untuk deployment produksi)

## 2. Environment Setup (Local Development)
1. Salin `.env.example` ke `.env` dan isi `DATABASE_URL`, `TEST_DATABASE_URL` (untuk E2E database nyata), `SESSION_SECRET`, serta `STORAGE_LOCAL_DIR=./uploads`.
2. Build shared package terlebih dahulu (diperlukan oleh `@mobcomm/api` dan `@mobcomm/erp`):
   ```bash
   npm run build --workspace=@mobcomm/shared
   ```
3. Jalankan migrasi & seed database:
   ```bash
   npm run db:migrate
   npm run db:seed
   ```

## 3. Standard Quality Gate Commands
```bash
npm run build --workspace=@mobcomm/shared
npm run lint
npm run typecheck
npm run build
npm run test:e2e
```
*(Catatan: pastikan `docs/screens/problems.txt` berstatus 0 `[OPEN]` setelah Visual QA browser pada tiap slice/milestone UI.)*

## 4. Production Deployment (Docker Compose + Nginx + Cloudflare Tunnel)
1. Salin `.env.prod.example` ke `.env.prod`, lalu isi `POSTGRES_PASSWORD`, `SESSION_SECRET`, serta opsional `CLOUDFLARE_TUNNEL_TOKEN`.
2. Jalankan stack produksi (`postgres`, `api`, `erp`, `nginx`):
   ```bash
   docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
   ```
   Bila menggunakan Cloudflare Tunnel terkelola (Named Tunnel), tambahkan `--profile tunnel`:
   ```bash
   docker compose -f docker-compose.prod.yml --env-file .env.prod --profile tunnel up -d --build
   ```
3. Container `api` otomatis menjalankan migrasi SQL saat startup (`apps/api/dist/db/migrate.js`). Jika database baru kosong dan membutuhkan akun serta master awal, jalankan seed:
   ```bash
   docker compose -f docker-compose.prod.yml exec api node apps/api/dist/db/seed.js
   ```
4. Untuk detail topologi, konfigurasi DNS `erp.mobcommlab.my.id`, operasional `cloudflared.service` di VM `112`, dan panduan troubleshooting tunnel, lihat [docs/cloudflare-tunnel-dns.md](./cloudflare-tunnel-dns.md).
