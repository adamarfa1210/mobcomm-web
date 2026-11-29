# Local Setup & Verification — ERP Mobcomm

**Updated:** 2026-11-29

## 1. Prerequisites
- Node.js >= 22 LTS (`node -v`)
- PostgreSQL 16 (lokal atau via `docker compose up -d postgres`)

## 2. Environment Setup
1. Salin `.env.example` ke `.env` dan isi `DATABASE_URL`, `TEST_DATABASE_URL` (untuk E2E database nyata), `SESSION_SECRET`, serta `STORAGE_LOCAL_DIR=./uploads`.
2. Jalankan migrasi & seed database:
   ```bash
   npm run db:migrate
   npm run db:seed
   ```

## 3. Standard Quality Gate Commands
```bash
npm run lint
npm run typecheck
npm run build
npm run test:e2e
```
*(Catatan: pastikan `docs/screens/problems.txt` berstatus 0 `[OPEN]` setelah Visual QA browser pada tiap slice/milestone UI.)*
