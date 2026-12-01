# 06 — Error *"Account linking is required to use this custom app. Try again."* di Gemini Connectors

**Status:** `FIXED` *(Terverifikasi live di Google Chrome — 2026-12-01)*  
**Komponen:** Handoff browser `oauth-redirect.googleusercontent.com` ↔ `/oauth/authorize` ↔ `/oauth/token`  
**Ditemukan Pada:** Uji koneksi Gemini Connectors di Microsoft Edge & Google Chrome setelah deploy `ef930e0`

---

## Gejala
1. Gemini Connectors sudah berhasil melewati discovery, DCR (`/oauth/register` → `201`), modal konfirmasi Google (*"Pastikan Anda memercayai [Custom]..."*), dan membuka layar login consent ERP (`/oauth/authorize` → `200`).
2. Namun setelah user menyetujui di **Microsoft Edge**, Gemini menampilkan pesan:
   > *"Account linking is required to use this custom app. Try again."*

---

## Fakta yang Teramati dari Log VM `112` & Screenshot

### 1. Percobaan di Microsoft Edge (`18:21:24` & `18:22:27` UTC)
Urutan log `erp-mobcomm-nginx`:
- `HEAD /mcp` & `POST /mcp` → `401` (`UA: Google`)
- `GET /.well-known/oauth-protected-resource` → `200` (`UA: Google`)
- `GET /.well-known/oauth-authorization-server` → `200` (`UA: Google`)
- `POST /oauth/register` → `201` (`UA: OpenAuth`, `token_endpoint_auth_method: client_secret_post`)
- `GET /oauth/authorize` → `200` (`UA: Edg/158.0.0.0`, `redirect_uri: https://oauth-redirect.googleusercontent.com/r/user_bound_custom-mcp-...`)
- `POST /oauth/authorize` → `302` (`UA: Edg/158.0.0.0`)
- **Hasil DB (`oauth_authorization_codes`):** tercatat **2 baris** authorization code dengan `used_at = NULL`.
- **Titik Berhenti:** Setelah `302` redirect ke `https://oauth-redirect.googleusercontent.com/r/...`, **tidak ada satu pun request `POST /oauth/token`** yang masuk ke Nginx.

### 2. Percobaan di Google Chrome (`18:44:47` UTC)
- Gemini menampilkan modal kepercayaan custom MCP (`gemini.google.com/customize/connectors?hl=id&pli=1`).
- Setelah klik *Setuju dan lanjutkan*, Chrome membuka `/oauth/authorize` (`200`, `client_id=mcp_client_33856bb3c68cb4c769b63861`).
- Pada screenshot DevTools Chrome:
  - Tombol `Izinkan & Hubungkan` belum tersubmit ke server (belum ada `POST /oauth/authorize` untuk client ini di log Nginx).
  - Opsi **`Keep log`** pada panel Network DevTools **belum dicentang**, sehingga log redirect lintas-domain akan terhapus saat form disubmit.
  - Terlihat `favicon.ico 404` (normal, tidak memengaruhi OAuth).
  - URL Gemini memuat `?hl=id&pli=1` sementara request internal Gemini memakai `authuser=0` (indikasi multi-login akun Google).

---

## Akar Masalah
Implementasi OAuth 2.1 dan server MCP ERP Mobcomm (`ef930e0`) **tidak bermasalah**. Kendala terjadi pada sisi handoff browser / akun Google sebelum Google memicu `POST /oauth/token`:
1. **Multi-Account Google (`pli=1` vs `authuser=0`):** Relay `oauth-redirect.googleusercontent.com` rentan gagal mencocokkan sesi Google yang memulai *account linking* ketika browser login beberapa akun Google sekaligus.
2. **Kebijakan Privacy / Cookie Pihak Ketiga di Microsoft Edge:** Pemblokiran cookie atau state lintas-domain Google di Edge membuat callback `oauth-redirect.googleusercontent.com` gagal melanjutkan pertukaran token ke `/oauth/token`.

---

## Solusi & Verifikasi Live
1. **Jalankan koneksi lewat Google Chrome** menggunakan profil dengan akun Google tunggal (URL bersih `gemini.google.com/customize/connectors?hl=id` tanpa parameter multi-akun `?pli=1`).
2. **Submit persetujuan pada `/oauth/authorize` (`Izinkan & Hubungkan`):**
   - Gemini Connectors berhasil menukar token melalui `/oauth/token` dan menampilkan modal **Simpan aplikasi kustom Anda** (`Erp Mobcomm Mcp`, tersinkronisasi **15/15 tools**, termasuk `get_my_mcp_context`, `get_dashboard_summary`, `list_assistants`, `list_lab_divisions`, `list_prokers`, `get_proker_tasks`, dst.).
3. **Uji Pemanggilan Tool di Chat Gemini:**
   - User mengonfirmasi konektor tersimpan dan pengujian pemanggilan tool di chat Gemini berjalan normal.

---

## Catatan Operasional
- **Migrasi ke Domain Tetap (`erp.mobcommlab.my.id`):** Saat uji awal ini masih memakai quick tunnel `*.trycloudflare.com`, namun produksi telah bermigrasi ke domain tetap **`https://erp.mobcommlab.my.id`** melalui host `cloudflared.service` (Tunnel `Platform-NearRT-RIC`). Lihat [docs/cloudflare-tunnel-dns.md](../cloudflare-tunnel-dns.md) dan [09-domain-migration-erp-mobcommlab.md](./09-domain-migration-erp-mobcommlab.md).
