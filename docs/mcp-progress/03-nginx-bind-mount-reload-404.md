# 03 — Endpoint `/mcp` Mengembalikan `404` Next.js Setelah Deploy Docker Compose

**Status:** `FIXED`  
**Komponen:** `nginx/default.conf`, operasional Docker Compose di VM `112`  
**Ditemukan Pada:** Verifikasi deploy commit `b70a22a` di VM `112`

---

## Gejala
Setelah `git pull` dan `sudo docker compose -f docker-compose.prod.yml --profile tunnel up -d --build` selesai dan container `erp-mobcomm-api` serta `erp-mobcomm-erp` berstatus `healthy`:
- `curl -s http://127.0.0.1/health` mengembalikan `{"status":"ok","db":"connected"}`.
- Namun `curl -i -s http://127.0.0.1/mcp` mengembalikan HTTP **`404`** dengan header `X-Powered-By: Next.js` (`404: This page could not be found.`).

---

## Akar Masalah
1. Container `erp-mobcomm-nginx` me-mount file host secara bind-mount (`./nginx/default.conf:/etc/nginx/conf.d/default.conf:ro`). Karena image dan definisi service `nginx` tidak berubah, `docker compose up -d --build` tidak me-recreate container `erp-mobcomm-nginx` (tetap `Up 11 hours`).
2. Menjalankan `nginx -s reload` di dalam container tetap tidak memuat blok `location /mcp` terbaru karena perubahan `git pull` pada host dapat mengganti inode file bind-mount sehingga container masih membaca inode lama.

---

## Solusi & Prosedur Troubleshoot
Setiap kali `nginx/default.conf` diperbarui di server (seperti penambahan `/mcp`, `/.well-known/oauth-*`, dan `/oauth/`):
1. Validasi konfigurasi:
   ```bash
   sudo docker exec erp-mobcomm-nginx nginx -t
   ```
2. Restart container Nginx agar bind-mount mengambil inode file terbaru:
   ```bash
   sudo docker compose -f docker-compose.prod.yml --profile tunnel restart nginx
   ```

---

## Verifikasi
- Setelah `restart nginx`, `curl -i -s http://127.0.0.1/mcp` langsung diteruskan ke Hono API dan mengembalikan `HTTP/1.1 401 Unauthorized` JSON (`{"error":"UNAUTHORIZED",...}`), bukan `404` Next.js.
