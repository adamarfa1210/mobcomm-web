# 07 — Gemini Nyangkut di *"Connecting to Erp Mobcomm Mcp"* & `GET /mcp` Mengembalikan `200 0`

**Status:** `FIXED` *(M7a — Perbaikan transport `/mcp` & dokumentasi akar masalah)*  
**Komponen:** `apps/api/src/routes/mcp.routes.ts`, `apps/api/src/mcp/context.ts`  
**Ditemukan Pada:** Uji input data panitia proker via Gemini Web Connectors (`2026-12-01` ~`11:50` WIB)

---

## Gejala
1. Di Gemini Web, setelah user mengirim prompt + gambar tabel panitia dan mengklik **`Selalu izinkan`** untuk tool `get my mcp context`, UI Gemini terus menampilkan status loading **`Connecting to Erp Mobcomm Mcp`**.
2. Di halaman **Profil Saya → Koneksi MCP**, token `Google · OAuth 2.1 · Aktif` (`mobcomm_mcp_6ec9dd...`) tercatat `Terakhir dipakai: 1 Des 2026, 11.50` secara real-time.
3. Selain itu, target tugas user (*input NIM baru & input daftar panitia proker beserta Role dan Divisi*) belum tersedia di daftar 15 tools `M6`.

---

## Fakta Log VM `112` (`erp-mobcomm-nginx`)
Pemeriksaan log akses Nginx pada `2026-12-01` (`04:38`–`04:52` UTC / `11:38`–`11:52` WIB) menunjukkan:
- Setiap sesi koneksi dari `UA: Google` mengirim urutan:
  - `POST /mcp` → `200 181` (`initialize`)
  - `POST /mcp` → `202 5` (`notifications/initialized`)
  - `GET /mcp` → **`200 0`** *(respons `text/event-stream` 0 byte yang langsung putus)*
  - `POST /mcp` → `200 7067` (`tools/list`), `200 2011` (`get_my_mcp_context`)
- Tepat pada pukul `04:50:47 +0000` (`11:50:47` WIB):
  - `POST /mcp` → `200 2011` (`UA: Google`) — pemanggilan tool berhasil sampai backend dan memperbarui `last_used_at` ke `11.50`, lalu tidak ada request lanjutan dari Gemini.

---

## Akar Masalah
1. **Stream `GET /mcp` Ditutup Paksa (`200 0` bytes):**
   Di `apps/api/src/routes/mcp.routes.ts`, `router.all('/')` meneruskan `GET /mcp` ke `WebStandardStreamableHTTPServerTransport` (yang membuat `ReadableStream` SSE `200`) lalu blok `finally { await server.close().catch(() => {}); }` langsung menutup controller stream seketika sebelum ada data terkirim (`200 0` di Nginx). Pada klien Streamable HTTP (`StreamableHTTPClientTransport`), `GET /mcp` yang langsung EOF memicu state/reconnect stream bermasalah, sedangkan jika server stateless mengembalikan **`405 Method Not Allowed`** (`Allow: POST`), klien langsung melewatinya secara bersih sesuai spesifikasi MCP Streamable HTTP.
2. **Audit `last_used_at` Ter-update Sebelum Metode Request Disaring:**
   `resolveMcpActor` memperbarui `agentTokens.last_used_at` untuk semua metode HTTP (`GET`/`HEAD`/`POST`), termasuk probe `HEAD`/`GET` non-RPC.
3. **Cakupan Tool Panitia & Import NIM Belum Ada:**
   Server MCP `M6` hanya memiliki 15 tools (`Read + Create Draft/Request` untuk task/progres/keuangan/kalender/berita) dan belum memiliki tool untuk import NIM asisten baru maupun mengatur divisi & kepanitiaan proker.

---

## Solusi (`M7a`–`M7d`)
1. **`M7a` (Transport Hardening):** Pada `apps/api/src/routes/mcp.routes.ts`, setelah autentikasi Bearer (`resolveMcpActor`), seluruh metode selain `POST` (`GET`, `HEAD`, `DELETE`, dll.) langsung mengembalikan **`405 Method Not Allowed`** dengan header `Allow: POST` (sesuai standar stateless Streamable HTTP sehingga tidak pernah menghasilkan SSE `200 0` yang terputus paksa), dan `last_used_at` hanya dicatat pada request `POST /mcp`.
2. **`M7b`–`M7d` (Atomic MCP Tools):** Menambahkan 7 tools kecil yang fleksibel (`list_jabatan`, `list_proker_candidates`, `list_proker_divisions`, `list_proker_members`, `import_assistant_nims`, `create_proker_division`, `upsert_proker_member`).

---

## Verifikasi Live VM `112`
- E2E `M7a` pada PostgreSQL nyata memverifikasi `GET /mcp` tanpa auth mengembalikan `401` + `WWW-Authenticate`, `GET`/`HEAD /mcp` ber-auth mengembalikan `405` (`Allow: POST`) tanpa mengubah `last_used_at`, dan `POST /mcp` mengembalikan `200` serta memperbarui `last_used_at`.
- Log `erp-mobcomm-nginx` VM `112` pasca-deploy (`2026-12-01` `05:44`–`06:00` UTC / `12:44`–`13:00` WIB) mengonfirmasi `UA: Google` menerima `405 125` pada `GET /mcp` lalu langsung melanjutkan `POST /mcp` (`200 10767` untuk `tools/list` 22 tools dan `200` untuk `tools/call`) tanpa error `499`/`500`/`502`/`504`.
