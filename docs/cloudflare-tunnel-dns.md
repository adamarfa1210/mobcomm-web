# Dokumentasi Progress & Operasional DNS / Cloudflare Tunnel (`erp.mobcommlab.my.id`)

**Tanggal:** 2026-12-01  
**Status:** `LIVE / VERIFIED`  
**Target Infrastruktur:** VM `112 (Website)` (`192.168.10.124`) — Stack Produksi `erp-mobcomm`  
**Referensi Terkait:** [docs/setup.md](./setup.md) · [docs/architecture.md](./architecture.md) · [docs/decisions.md](./decisions.md) (`ADR-017`, `ADR-020`) · [docs/mcp-setup.md](./mcp-setup.md) · [docs/saved-accounts-cloudflare-audit.md](./saved-accounts-cloudflare-audit.md)

---

## 1. Tujuan & Ringkasan Hasil
Menghubungkan domain produksi tetap **`https://erp.mobcommlab.my.id`** ke deployment Docker Compose **ERP Mobcomm** di **VM `112 (Website)`** melalui **Cloudflare Tunnel** (`Platform-NearRT-RIC`) agar portal web, API, SSE (`/api/events`), dan endpoint Remote MCP OAuth 2.1 (`/mcp`, `/oauth/*`, `/.well-known/*`) dapat diakses stabil dari publik tanpa bergantung pada URL sementara (`*.trycloudflare.com`).

### Hasil Akhir yang Terverifikasi
- **Tunnel Name:** `Platform-NearRT-RIC` (ID: `56c5d663-0916-40f1-9c7c-b93248e4537e`)
- **Status Tunnel:** `Healthy` (host `mobcomm`, IP `192.168.10.124`, `cloudflared` v`2026.11.2`)
- **Public Hostname Route:** `erp.mobcommlab.my.id` → `http://192.168.10.124:80`
- **Verifikasi Publik Live:**
  - `https://erp.mobcommlab.my.id/health` → `HTTP/1.1 200 OK` (`{"status":"ok","db":"connected"}`)
  - `https://erp.mobcommlab.my.id/login` → `HTTP/1.1 200 OK` (`text/html; charset=utf-8`)

---

## 2. Arsitektur Aliran Traffic Produksi
```text
Client / Browser / AI Connector (HTTPS)
  └─▶ Cloudflare Edge (erp.mobcommlab.my.id)
        └─▶ Cloudflare Tunnel: Platform-NearRT-RIC
              └─▶ cloudflared.service (systemd host VM 112)
                    └─▶ http://192.168.10.124:80 (docker-proxy 0.0.0.0:80 & [::]:80)
                          └─▶ erp-mobcomm-nginx (nginx:1.27-alpine, 172.18.0.5:80)
                                ├─ /health, /api/*, /mcp, /oauth/*, /.well-known/* ─▶ http://api:4000
                                ├─ /uploads/* ─▶ static volume (/app/uploads)
                                └─ / ─▶ http://erp:3000 (Next.js)
```

---

## 3. Kronologi Proses & Troubleshooting (2026-12-01)

### Tahap 1 — Audit Port `80` & Firewall di VM `112 (Website)`
Pemeriksaan dilakukan langsung pada VM `112` (`/home/mobcomm/mobcomm-web`) untuk memastikan reverse proxy Docker terbuka ke host/jaringan internal VM:
- **Socket Host (`sudo ss -tulpn | grep ':80'`):**
  - `0.0.0.0:80` dan `[::]:80` sudah aktif di-bind oleh `docker-proxy` menuju container `erp-mobcomm-nginx` (`172.18.0.5:80`).
- **Docker Compose & Nginx:**
  - `docker-compose.prod.yml` memetakan `"80:80"` pada service `nginx` (`0.0.0.0:80->80/tcp`, `[::]:80->80/tcp`).
  - `nginx/default.conf` menggunakan `listen 80;` dan `server_name _;`.
- **Firewall:**
  - OS VM: `ufw` berstatus `inactive`; `iptables` (`INPUT`/`OUTPUT`) berpolicy `ACCEPT` dengan chain `DOCKER` mengizinkan `tcp dpt:80` ke `172.18.0.5`.
  - Proxmox VM `112`: `Firewall: No` (nonaktif), tanpa rule pemblokiran.
- **Uji Koneksi Internal VM:**
  - `curl -sS -i http://127.0.0.1:80/health` → `HTTP/1.1 200 OK` (`{"status":"ok","db":"connected"}`)
  - `curl -sS -i http://192.168.10.124:80/health` → `HTTP/1.1 200 OK` (`{"status":"ok","db":"connected"}`)

### Tahap 2 — Instalasi `cloudflared.service` di Host VM `112`
`cloudflared` diinstal pada OS host VM `112` melalui repositori APT resmi Cloudflare dan didaftarkan sebagai systemd service (*remotely-managed tunnel*):
- Repo APT: `/etc/apt/sources.list.d/cloudflared.list` + GPG key `/usr/share/keyrings/cloudflare-main.gpg`.
- Service unit: `/etc/systemd/system/cloudflared.service` (`ExecStart=/usr/bin/cloudflared --no-autoupdate tunnel run --token ...`).
- Karena dikelola via `--token`, tidak ada `/etc/cloudflared/config.yml` lokal; aturan ingress/hostname didorong langsung dari Cloudflare One Dashboard.

### Tahap 3 — Investigasi Error Timeout (`192.169.10.124:80`)
- Pengujian awal `curl https://erp.mobcommlab.my.id/health` mengalami timeout (`Operation timed out after 10004 milliseconds`).
- Pemeriksaan `sudo journalctl -u cloudflared -n 25 --no-pager` menunjukkan tunnel **sudah terhubung** dan menerima trafik untuk `dest=https://erp.mobcommlab.my.id/`, namun konfigurasi remote yang didorong Cloudflare (`version=3`) mengandung **typo IP origin**:
  ```json
  {"hostname":"erp.mobcommlab.my.id","service":"http://192.169.10.124:80"}
  ```
- Akibat angka `.169.` (bukan `.168.`), setiap request gagal dengan log:
  `dial tcp 192.169.10.124:80: i/o timeout`.

### Tahap 4 — Pembaruan Route di Cloudflare One Dashboard
- Pada **Cloudflare One (`https://dash.cloudflare.com/`) → Networks → Connectors / Tunnels → `Platform-NearRT-RIC`**, rute Public Hostname `erp.mobcommlab.my.id` diubah:
  - **Sebelum:** `http://192.169.10.124:80`
  - **Sesudah:** `http://192.168.10.124:80` *(Type: `HTTP`, `Additional settings: Using defaults`)*
- Perubahan otomatis tersinkronisasi ke `cloudflared.service` tanpa perlu restart container Docker maupun VM.

### Tahap 5 — Verifikasi Live End-to-End
- `curl.exe -sS -i https://erp.mobcommlab.my.id/health` → `HTTP/1.1 200 OK`, body `{"status":"ok","db":"connected"}`, header `Server: cloudflare`.
- `curl.exe -sS -I https://erp.mobcommlab.my.id/login` → `HTTP/1.1 200 OK`, `Content-Type: text/html; charset=utf-8`.

---

## 4. Panduan Pengembangan & Maintenance ke Depan

### A. Menambah Subdomain / Service Baru
1. Pastikan service baru sudah di-proxy oleh `nginx/default.conf` (atau berjalan di port host yang diinginkan).
2. Tambahkan **Public Hostname** baru di **Cloudflare One Dashboard → Tunnel `Platform-NearRT-RIC`** tanpa perlu mengubah `/etc/systemd/system/cloudflared.service`.
3. Karena `nginx/default.conf` memakai `server_name _;`, jika nanti ada lebih dari satu domain pada VM yang sama dengan routing berbeda, pisahkan blok `server { server_name <domain>; ... }`.

### B. Catatan Penting `cloudflared` Host vs Docker Container
Saat verifikasi `2026-12-01`, di VM `112` tercatat ada 3 proses `cloudflared` yang aktif (`cloudflared.service` di host, container `erp-mobcomm-cloudflared`, dan container `erp-mobcomm-quick-tunnel`). Perhatikan hal berikut agar tidak terjadi konflik di masa depan:
- **Gunakan satu sumber tunnel aktif untuk produksi.** `erp.mobcommlab.my.id` saat ini dilayani oleh **host `cloudflared.service`** (`Platform-NearRT-RIC`).
- **Perbedaan alamat origin (`Service URL`):**
  - Jika `cloudflared` berjalan di **host VM (`cloudflared.service`)**, gunakan `http://192.168.10.124:80` atau `http://127.0.0.1:80`.
  - Jika `cloudflared` berjalan di **container Docker (`erp-mobcomm-cloudflared`)** pada bridge network Compose, gunakan **`http://nginx:80`** atau `http://192.168.10.124:80` — **jangan** gunakan `127.0.0.1:80` karena `127.0.0.1` di dalam container mengarah ke container `cloudflared` itu sendiri.
- **Jangan jalankan token yang sama di dua tempat sekaligus** (host systemd dan container Docker) karena dapat memicu koneksi ganda/tidak stabil.

### C. Pembaruan Konfigurasi Nginx (`nginx/default.conf`)
Container `erp-mobcomm-nginx` me-mount `./nginx/default.conf` sebagai bind-mount (`:ro`). Jika file ini berubah setelah `git pull`, `nginx -s reload` saja bisa tetap membaca inode lama (lihat [03-nginx-bind-mount-reload-404.md](./mcp-progress/03-nginx-bind-mount-reload-404.md)). Selalu jalankan:
```bash
sudo docker exec erp-mobcomm-nginx nginx -t
sudo docker compose -f docker-compose.prod.yml restart nginx
```

### D. Checklist Verifikasi Cepat Setelah Deploy / Perubahan DNS
```bash
# 1. Cek port 80 & kesehatan container di VM 112
sudo ss -tulpn | grep ':80'
sudo docker ps --format 'table {{.Names}}\t{{.Status}}\t{{.Ports}}'
curl -sS -i http://127.0.0.1:80/health
curl -sS -i http://192.168.10.124:80/health

# 2. Cek status & log cloudflared host
systemctl status cloudflared --no-pager
sudo journalctl -u cloudflared -n 30 --no-pager
```
Lalu uji dari jaringan publik:
```bash
curl -sS -i https://erp.mobcommlab.my.id/health
curl -sS -I https://erp.mobcommlab.my.id/login
curl -sS -i https://erp.mobcommlab.my.id/.well-known/oauth-protected-resource
```
*(Keamanan: jangan pernah menaruh token Cloudflare Tunnel, password VM/Proxmox, atau isi `.env` ke dalam repositori Git atau dokumentasi ini.)*
