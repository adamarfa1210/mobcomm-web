# 02 — Kesiapan `Dockerfile` untuk Workspace Baru `@mobcomm/mcp`

**Status:** `FIXED`  
**Komponen:** `Dockerfile`  
**Ditemukan Pada:** Persiapan deploy pertama `M6` ke VM `112`

---

## Gejala / Risiko
Saat menambahkan paket workspace baru `apps/mcp` (`@mobcomm/mcp`) ke monorepo dan memperbarui `package-lock.json`, stage `deps` pada `Dockerfile` sebelumnya hanya menyalin:
- `package.json`, `package-lock.json`
- `packages/shared/package.json`
- `apps/api/package.json`
- `apps/erp/package.json`

Jika `apps/mcp/package.json` tidak disalin sebelum `npm ci`, build Docker di server berisiko gagal atau tidak konsisten dengan `package-lock.json`.

---

## Solusi yang Diterapkan
Menambahkan `COPY apps/mcp/package.json apps/mcp/package.json` pada stage `deps` di [Dockerfile](../../Dockerfile#L9) sebelum perintah `RUN npm ci` (commit `b70a22a`).

---

## Verifikasi
- `sudo docker compose -f docker-compose.prod.yml --profile tunnel up -d --build` di VM `112` berjalan sukses membangun image `api` dan `erp` tanpa error `npm ci`.
