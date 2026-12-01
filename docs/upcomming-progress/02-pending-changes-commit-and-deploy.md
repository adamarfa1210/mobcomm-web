# 02 — Perubahan Lokal Belum Di-Commit & Belum Di-Deploy ke VM `112`

**Status:** `PENDING COMMIT & DEPLOY` *(ditahan sesuai instruksi user "jangan commit dulu")*  
**Baseline Live di VM `112` Saat Ini:** Commit `da62a1c`

---

## 1. Perubahan Kode & Asset Aplikasi (Belum Commit & Belum Deploy)

Perubahan **favicon logo Mobcomm** pada browser tab sudah diterapkan dan terverifikasi lokal (`lint`, `typecheck`, `build` 4 workspace, `51/51` E2E, serta render HTML `next start` `/login` mengembalikan `<link rel="icon" href="/assets/logo-mobcomm.png"/>` dan HTTP `200` pada `/assets/logo-mobcomm.png`), **namun belum di-commit maupun di-deploy ke VM `112`**:

| File | Perubahan yang Ada di Working Tree | Wajib Deploy ke VM `112`? |
| :--- | :--- | :--- |
| `apps/erp/src/app/layout.tsx` | Menambahkan `metadata.icons` (`icon`, `shortcut`, `apple` → `/assets/logo-mobcomm.png`) agar seluruh halaman Next.js memakai logo Mobcomm di tab browser. | **Ya — rebuild `erp`** |
| `apps/api/src/routes/oauth.routes.ts` | Menambahkan `<link rel="icon" type="image/png" href="/assets/logo-mobcomm.png" />` di `<head>` fungsi `renderOAuthPage` untuk tab consent `/oauth/authorize`. | **Ya — rebuild `api`** |

---

## 2. Perubahan Dokumentasi Lokal (Belum Commit)

Seluruh perubahan dokumentasi berikut ada di working tree lokal dan belum di-commit ke `origin/main`:

### Kelompok A — Sync Deploy `M9d` & Handoff (Hasil Sesi `2026-12-01`)
| File | Ringkasan Perubahan |
| :--- | :--- |
| `docs/plan/m9-mcp-domain-migration.md` | Menambahkan `## Deployment & Live Verification Summary (VM 112)` untuk commit `da62a1c` & 2 sesi OAuth aktif yang teramati. |
| `docs/mcp-progress/09-domain-migration-erp-mobcommlab.md` | Mencatat hasil deploy `M9d` di VM `112` dan sisa langkah di sisi user. |
| `docs/mcp-progress/README.md` | Memperbarui baris status `M9d` menjadi `in-progress` pasca-deploy VM `112`. |
| `docs/upcomming-progress/*` | Folder handoff baru (`README.md`, `01-gemini-oauth-account-linking-debug.md`, `02-pending-changes-commit-and-deploy.md`). |

### Kelompok B — Dokumentasi Cloudflare Tunnel & Sinkronisasi Dokumen Umum
| File | Ringkasan Perubahan |
| :--- | :--- |
| `docs/cloudflare-tunnel-dns.md` | *(Baru / untracked)* Panduan operasional DNS & Cloudflare Tunnel `Platform-NearRT-RIC` untuk `erp.mobcommlab.my.id`. |
| `docs/saved-accounts-cloudflare-audit.md` | *(Baru / untracked)* Audit status sign-in browser untuk Cloudflare Dashboard & Proxmox VE (`2026-12-01`). **Review dulu sebelum commit** jika tidak ingin menyimpan email/account ID internal di repo publik/Git. |
| `docs/setup.md` | Menambahkan tautan ke `docs/cloudflare-tunnel-dns.md`. |
| `docs/build-spec.md` | Pembaruan spesifikasi sinkronisasi domain/fitur terkini di working tree. |
| `docs/product-overview.md` | Pembaruan ringkasan produk di working tree. |
| `docs/open-questions.md` | Pembaruan status OQ di working tree. |
| `docs/plan/m8-asisten-sort-admin-visibility.md` | Penambahan ringkasan deployment & live verification VM `112` untuk `M8`. |

---

## 3. File yang TIDAK Boleh Di-Commit
| File | Alasan |
| :--- | :--- |
| `=` | File untracked nyasar (`3068` bytes) di root repositori — jangan di-commit (sebaiknya diperiksa isinya lalu dihapus). |
| `apps/erp/tsconfig.tsbuildinfo` | Artefak build cache TypeScript lokal — jangan ikut di-commit. |

---

## 4. Checklist Commit, Push & Deploy Saat Siap di Sesi Berikutnya

### A. Commit Terpisah agar History Bersih
1. **Commit 1 — Favicon (+ perbaikan OAuth jika ada dari `01-gemini-oauth-account-linking-debug.md`):**
   ```powershell
   git add apps/erp/src/app/layout.tsx apps/api/src/routes/oauth.routes.ts
   git commit -m "feat(ui,oauth): set Mobcomm logo as browser tab favicon"
   ```
2. **Commit 2 — Dokumentasi & Milestone Sync:**
   ```powershell
   git add docs/cloudflare-tunnel-dns.md docs/setup.md docs/build-spec.md docs/product-overview.md docs/open-questions.md docs/plan/m8-asisten-sort-admin-visibility.md docs/plan/m9-mcp-domain-migration.md docs/mcp-progress/09-domain-migration-erp-mobcommlab.md docs/mcp-progress/README.md docs/upcomming-progress/
   # Opsional: sertakan docs/saved-accounts-cloudflare-audit.md hanya jika memang ingin di-track di Git
   git commit -m "docs: add tunnel ops guide, M8/M9 deploy notes, and upcomming-progress handoff"
   ```
3. **Push ke GitHub:**
   ```powershell
   git push origin main
   ```

### B. Deploy ke VM `112 (Website)` (Ikuti `proxmox-access-rules.md`)
Di konsol `112 (Website)` → `Console` (`/home/mobcomm/mobcomm-web`):
```bash
cd /home/mobcomm/mobcomm-web
git pull origin main
sudo docker compose -f docker-compose.prod.yml --env-file .env up -d --build api erp
sudo docker ps --format 'table {{.Names}}\t{{.Status}}\t{{.Ports}}'
```
Setelah rebuild selesai, verifikasi di browser pada `https://erp.mobcommlab.my.id/login` dan `https://erp.mobcommlab.my.id/oauth/authorize?...` bahwa ikon tab browser sudah berubah menjadi logo Mobcomm dan `/assets/logo-mobcomm.png` mengembalikan `200 OK`.
