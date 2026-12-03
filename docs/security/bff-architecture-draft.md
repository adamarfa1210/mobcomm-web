# Draft Arsitektur Keamanan: BFF & Next.js Server Actions (Opsi 2)

**Status:** `draft (reference for future platform development)`  
**Konteks:** Tindak lanjut dokumentasi pasca-hardening **`M11`** ([m11-pentest-report.md](./m11-pentest-report.md)) apabila pengembangan platform berikutnya membutuhkan penyembunyian total *path* dan struktur API backend dari domain publik serta bundle client browser.

---

## 1. Masalah yang Diselesaikan
Pada arsitektur SPA/Next.js standar yang memanggil REST API langsung dari browser (`/api/finance/*`, `/api/settings/*`, `/api/prokers/*`):
1. Meskipun seluruh endpoint internal sudah dikunci oleh `requireAuth` + RBAC (`401`/`403`), pengguna yang inspeksi JS bundle setelah login (atau lewat *Network tab*) tetap dapat melihat nama route, struktur modul, serta endpoint REST backend.
2. Permukaan serangan proxy publik (`Nginx` / `Ingress`) harus menangani CORS, CSRF, rate-limit, dan filtering rute `/api/*` secara terbuka untuk seluruh path domain.

Sementara pada ERP Mobcomm saat ini diterapkan **Opsi 1** (memisahkan chunk portal/SSE & peta prefetch keluar dari `/login` agar pengunjung anonim tidak melihat peta endpoint portal sebelum login). **Opsi 2** di bawah ini menjadi referensi arsitektur bila proyek baru menuntut **Zero Public API Exposure**.

---

## 2. Arsitektur Target: Internal-Only Backend + BFF Layer

```text
[ Browser ]
   │  HTTPS (Hanya akses halaman Next.js & Server Actions / POST BFF)
   ▼
[ Edge WAF / Reverse Proxy (Nginx) ]
   │  ✗ TIDAK mem-proxy /api/internal/* ke backend
   │  ✓ Hanya meneruskan ke Next.js BFF (port 3000) & gateway khusus (jika ada, mis. /mcp)
   ▼
[ Next.js BFF (Server Components + Server Actions / Route Handlers) ]
   │  Validasi sesi HTTP-Only, validasi DTO Zod, injeksi identitas terverifikasi
   │  Komunikasi Server-to-Server (Private Docker Network / Internal mTLS / Shared Secret)
   ▼
[ Backend Core API & Database (Tidak terekspos ke Internet/Nginx) ]
```

### Prinsip Desain Utama
1. **Private-Only Core API:** Service backend (`api:4000`) **tidak dipetakan port host** dan **tidak di-route oleh Nginx** ke publik. Hanya container BFF (`erp:3000`) di internal network yang dapat menghubunginya.
2. **Data Fetching di Server Component (`RSC`):** Pembacaan daftar data (Dashboard, Keuangan, Master Data, Proker) dilakukan di sisi server sebelum HTML/RSC stream dikirim ke browser sehingga URL backend seperti `/api/finance/summary` tidak pernah muncul di browser maupun tab *Network*.
3. **Mutasi via Next.js Server Actions:** Create/Update/Delete dikirim melalui Server Action (hanya ID action hash + payload tervalidasi Zod, tanpa mengekspose URL REST internal), dengan pengecekan `Origin` bawaan Next.js.
4. **Sesi & Kredensial Terisolasi di BFF:** Cookie browser hanya terikat ke sesi BFF; BFF meneruskan identitas user terverifikasi (*signed internal token* / *short-lived JWT*) ke core backend.
5. **Gateway Terpisah untuk Integrasi Pihak Ketiga:** Bila tetap membutuhkan API publik, webhook, atau konektor AI (`/mcp`, OAuth 2.1), pisahkan ke service/subdomain gateway terpisah agar aturan rate-limit, CORS, dan token scope tidak bercampur dengan portal internal.

---

## 3. Pertimbangan (*Trade-Offs*) Sebelum Mengadopsi Opsi 2
* **Kelebihan:** Permukaan enumerasi endpoint REST backend dari domain web utama praktis **nol**; aturan CORS di Core API hampir tidak diperlukan; validasi sesi dan *secret* lebih terkonsentrasi di layer server.
* **Konsekuensi Implementasi:**
  * Client caching/SWR, *optimistic UI*, dan streaming SSE perlu dibungkus lewat route BFF/Server Actions (tidak bisa langsung `fetch('/api/...')` dari browser).
  * Pengujian otomatis harus mencakup level BFF + Core API atau menggunakan Playwright E2E penuh.
  * Untuk sistem yang sudah berjalan seperti ERP Mobcomm (sudah memiliki 14+ suite E2E REST + MCP Server `/mcp`), **Opsi 1** ditambah proteksi `requireAuth` + RBAC ketat jauh lebih efisien dan minim risiko regresi; **Opsi 2** paling ideal diterapkan sejak *bootstrap* (`M0`) pada platform baru berikutnya.
