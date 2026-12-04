# Architecture Decisions (ADR Log) — ERP Mobcomm

## ADR-001: Decoupled 1 Backend + 2 Frontend Architecture
- **Date:** 2026-11-28
- **Status:** Accepted
- **Decision:** Single Backend API + Headless CMS serving Portal ERP Internal (fokus V1) and Web Profil Publik Lab (fase berikutnya).

## ADR-002: Custom NIM Auth + HttpOnly Cookie + DB Session (Opsi 2)
- **Date:** 2026-11-28
- **Status:** Accepted
- **Decision:** Adopt HIPMI NIM-based auth flow (import NIM, forced `/lengkapi-akun` when password == NIM, independent `/reset-password` approval), upgraded with `HttpOnly` cookies, DB-backed session revocation, and login rate limiting.

## ADR-003: Jira-Style Proker & Jobdesk Management
- **Date:** 2026-11-28
- **Status:** Superseded by `ADR-010`, `ADR-012`, & `ADR-013` *(konsep Kanban dipertahankan, namun kolom diganti menjadi `Pending / On Progress / Done`, tanpa Milestone/sub-task/priority terpisah, dan penugasan hanya ke Divisi)*
- **Decision:** Replace HIPMI's Proker & Leaderboard scoring with a Jira-style hierarchy (Proker -> Milestone -> Task/Jobdesk with status workflow, priority, assignee, due date, and sub-tasks).

## ADR-004: Real-DB E2E Tests Per Milestone
- **Date:** 2026-11-28
- **Status:** Accepted
- **Decision:** Every milestone requires real-DB E2E tests (`tests/e2e/mX-*.e2e-spec.ts`) covering happy path, RBAC (`401`/`403`), and validation (`400`/`409`).

## ADR-005: Google Calendar API for Lab Calendar
- **Date:** 2026-11-28
- **Status:** Accepted
- **Decision:** Use the **Google Calendar API** directly via the backend for `/kalender` instead of storing calendar events in a local PostgreSQL table.

## ADR-006: Official MCP Server for AI Agents
- **Date:** 2026-11-28
- **Status:** Accepted *(Refined by `ADR-019`)*
- **Decision:** Expose an official **Model Context Protocol (MCP)** server supporting Remote Streamable HTTP (`/mcp`) and `stdio`, authenticated via scoped Bearer tokens with RBAC enforcement and full `audit_logs`.

## ADR-007: Dynamic Settings & Modular Sub-Feature RBAC
- **Date:** 2026-11-28
- **Status:** Superseded by `ADR-011` & `ADR-013` *(pengaturan RBAC tidak memakai matriks 7 role statis, melainkan Sidebar Internal + aturan accordion per `Master Jabatan` & `Role Proker`)*
- **Decision:** `/settings` houses modular sub-features (Dynamic RBAC Matrix including granular Proker permissions, Agent MCP Tokens, and dynamic Google Calendar configuration stored encrypted in `system_settings` so lab accounts can be swapped per period without code changes).

## ADR-008: Aligno Lab Design System (Golden Yellow Edition) & V1 Wireframe Baseline
- **Date:** 2026-11-28
- **Status:** Superseded by ADR-009 (untuk Design System V2 UI Kit; ruang lingkup V1 di `build-spec.md` tetap berlaku)
- **Decision:** Baseline awal wireframe menggunakan `DESIGN-SYSTEM.md` (Golden Yellow) dan 9 screen Stitch di [docs/screens/stitch/README.md](./screens/stitch/README.md) yang disesuaikan dengan `build-spec.md` V1 & `ADR-002`.

## ADR-009: Design System V2 (NeoDB Cansaas — Studio Grade), Brand Assets & Tabbed Onboarding
- **Date:** 2026-11-29
- **Status:** Accepted
- **Decision:**
  1. **Design System V2 (`UI Kit V2 — NeoDB Cansaas Studio Grade`):** Menggantikan palet Golden Yellow draft pada implementasi frontend/wireframe. Menggunakan canvas `#ECEEF2`, shell `#F4F5F6`, workspace/card `#FFFFFF`, subtle surface `#F8F9FA`, CTA gelap `#1E242B`, aksen `#2563EB`, header modal gradasi lembut (`#E6E9F8 -> #FFFFFF`), ikon vektor Lucide (`1.5px-1.8px`), dan **zero emoji**.
  2. **Brand Assets Transparan:** Menggunakan logo resmi tanpa background di [logo-mobcomm.png](./screens/assets/logo-mobcomm.png) dan [logo-telkom-university.png](./screens/assets/logo-telkom-university.png).
  3. **Auth (`/login`) & Modal Lupa Password (`15A`):** Badge biru `Internal Portal` dihilangkan dari `/login`. Modal *Ajukan Reset Password* hanya berisi alasan reset password (`Alasan Reset Password *`); NIM terdeteksi otomatis tanpa input NIM, tanpa tab switch, dan tanpa kotak info biru.
  4. **Onboarding `/lengkapi-akun` (`02A`, `02B`, `02C`):** Dipecah menjadi 3 tab teks kontras sederhana (**tanpa cardbox**): `Data diri` (`NIM` & `Jabatan` *read-only*, `Nama Lengkap`, `Nama Panggilan`, `Program Studi`, `Angkatan`, `Tanggal Lahir`), `Kontak` (`Nomor WA aktif`, `Instagram Aktif`), dan `Ubah Password` (`Password baru`, `Konfirmasi`). Seluruh input disusun **1 kolom menurun** tanpa badge/banner pengunci onboarding dengan CTA rata kanan (`Lanjut` / `Simpan`).

## ADR-010: Proker 2-Step Directory, Cover Photo & Isolated Detail Sub-Pages
- **Date:** 2026-11-29
- **Status:** Accepted
- **Decision:**
  1. **2-Step Navigation:** Halaman `/proker` menampilkan kartu 3-kolom horizontal dengan **foto cover 16:9** (`+ Tambah Proker` menyertakan upload foto cover) serta tab status `Sedang Berjalan | Paused | Selesai | Semua`. Mengklik salah satu proker membuka papan Kanban (`/proker/[id]`).
  2. **Sub-Navbar Khusus Detail Proker:** Tombol `Detail` pada Kanban membuka `/proker/[id]/*` sambil mempertahankan sidebar kiri ERP, dilengkapi sub-navbar horizontal:
     - `Panitia` (`/proker/[id]/panitia`): daftar peserta non-NIM dari Master Asisten + jabatan & divisi proker.
     - `Progress` (`/proker/[id]/progress`): hanya card ringkasan divisi (`Selesai / Total`). Detail task **tidak ditampilkan langsung**; klik card divisi → modal *Ringkasan Task Divisi* → klik task → modal *Detail Task Kanban*.
     - `Calendar` (`/proker/[id]/calendar`): agenda kalender bulanan khusus dari task Kanban proker terpilih (terpisah dari `/kalender` lab keseluruhan).
     - `Settings` (`/proker/[id]/settings`): ubah info dasar & foto cover, **`Pause Proker`**, serta **`Delete Proker Permanen`**.
  3. **Mekanisme `Paused` Proker:** Proker berstatus `Paused` tetap tampil di tab `Paused` pada `/proker` dan board Kanban menjadi *read-only*, sedangkan seluruh task dan progresnya **disembunyikan (tidak diinformasikan) di Dashboard Utama (`/`)**.

## ADR-011: Pemisahan Kepengurusan (Master Jabatan) vs Kepanitiaan Proker & Alur Data Asisten (`/asisten`)
- **Date:** 2026-11-29
- **Status:** Accepted
- **Decision:**
  1. **Pemisahan Kepengurusan vs Kepanitiaan:** Data kepengurusan lab pada Master Asisten menggunakan **`Jabatan`** (terhubung ke **Master Jabatan** yang kelak memetakan hak akses tertentu secara terstruktur, bukan ketik bebas manual), sedangkan **`Role` & `Divisi`** digunakan khusus untuk struktur kepanitiaan pada **Program Kerja** (`/proker`).
  2. **Tabel & Filter `/asisten` (`06`):** Kolom `Role & Divisi` dihapus dari tabel Master Asisten (tersisa: `NIM`, `Nama Lengkap`, `Jabatan`, `Prodi`, `Angkatan`, `WA Aktif`, `Instagram`, `Status`, `Aksi`). Dropdown filter `Semua Role` diganti menjadi **`Semua Jabatan`**; tombol `+ Tambah Asisten`, subtitle deskripsi, pill jumlah terdaftar, dan teks footer jumlah baris dihilangkan (penambahan akun terpusat melalui `Import NIM`).
  3. **Modal Import Massal NIM (`15D-A`, `15D-B`):** Kotak peringatan kuning dihilangkan. Tersedia 2 tab: `Upload File (XLSX/CSV)` (dilengkapi tombol `Download Template` & CTA `Import File`) dan `Paste NIM` (CTA dinamis `Import {jumlah akun} Akun`), dengan dropdown `Role Default Akun Baru *` tetap dipertahankan.
  4. **Modal Aksi & Konfirmasi Hapus (`15H`, `15I`):** Tombol `Aksi` pada tiap baris `/asisten` membuka modal *Kelola Asisten* berisi dropdown **`Jabatan`** (dari Master Jabatan), dropdown **`Status`** (`Aktif` | `Non-Aktif` | `Alumni`), serta tombol **`Hapus Akun`** yang memicu modal konfirmasi terpisah **`Yakin hapus akun ini?`**.

## ADR-012: Finalisasi UI/UX Program Kerja (`10A`–`10F`, Modals E2E) & Penataan Kanvas Page → Pop-Up
- **Date:** 2026-11-29
- **Status:** Accepted
- **Decision:**
  1. **Daftar Proker (`10A`) & Modal Tambah Proker (`15C-A`, `15C-B`):** Tab filter memakai gaya teks underline tanpa box (`Sedang Berjalan | Paused | Selesai | Dibatalkan | Semua`). Kartu proker menampilkan cover foto lebih besar (tanpa progress bar/deskripsi) dengan indikator **titik berwarna** di kanan area putih (`Hijau = Berjalan`, `Kuning = Paused`, `Merah = Dibatalkan`, `Abu-abu = Selesai`) dan tautan `Detail →`. Modal `+ Tambah Proker` dibagi menjadi 2 tab (`Details` dengan cover opsional + `Panitia` dengan searchable dropdown `Nama Panitia` yang memunculkan kotak daftar panitia terpilih).
  2. **Kanban & Aksi Task (`10B`, `15K`, `15G`, `15B-A`, `15B-B`, `15L`):** Tombol hitam `+ Tambah Task` dan footer kolom dihapus (tambah task via ikon `+` header kolom → `15K`). `< Daftar Proker` dibuat tanpa box. Modal `15B` kiri (*Detail/Kelola Proker* lama) dihapus karena sudah digantikan halaman `10C` & `10F` (**Opsi A**); `15B` fokus pada `Ajukan Perubahan Status` 2 tab (`Deskripsi Progres` | `Lampiran` untuk gambar, file & link). Modal `15G` (*Detail Task*) menempatkan lampiran di bawah deskripsi dan nama pengaju/ACC di paling bawah, dilengkapi tombol `Hide Task`, `Hapus Task` (`15L`), `Ajukan Status`, dan `ACC ke Done`.
  3. **Konsistensi Sub-Halaman Detail (`10C`–`10F`, `15M`–`15O`, `15C-R`):** Seluruh halaman detail memakai `< Daftar Proker` tanpa box, sub-navbar teks underline tanpa box (`Panitia | Progress | Calendar | Settings`), dan tanpa dropdown `Proker:` di kanan. `10C` menghapus kolom `TASK PROKER` & 4 kartu ringkasan serta memakai ikon Pensil (`15M`) & Orang Dicoret (`15N`). `10D` menyeragamkan seluruh garis progress berwarna hijau (`15C-R`). `10F` dipecah menjadi sidebar teks (`Informasi` | `Status`) dengan layout vertikal 1 kolom penuh (`10F-A` & `10F-B`, mendukung status `Berjalan | Paused | Selesai | Dibatalkan` + konfirmasi `Delete Proker Permanen` `15O`).
  4. **Penataan Kanvas Kolom 04:** Di Figcraft, setiap halaman langsung diikuti oleh pop-up modal terkaitnya (**Page → Pop-Ups**) agar alur E2E mudah ditelusuri.
  5. **Penyeragaman Navbar Pop-Up, Layout Menurun, Tambah Divisi + Warna & Pemisahan Panitia vs Penugasan:** Seluruh navbar pop-up (`15B`, `15C`, `15D`, `15C-R`, `15E`, `15Y`) memakai teks kontras tanpa kotak dengan semua komponen badan pop-up tersusun vertikal 1 kolom menurun. Penambahan divisi di `15C-A` / `10F-A` membuka modal **`15P`** untuk input nama & pilih warna badge divisi. Kepanitiaan proker (`10C`, `15M`) memiliki 4 **`Role Proker`** (`Penanggung Jawab`, `Inti`, `Kepala Divisi`, `Staff Divisi`) dan **`Divisi Proker`** (tanpa `Jabatan` kepengurusan; saat dibuat di `15C-B` hanya pilih nama asisten dengan status awal `Belum Diatur`), sedangkan penugasan task/jobdesk (`15K`, `proker_tasks`) **hanya diberikan ke `Divisi`**, tidak ke `Role`. Panduan pola revisi terdokumentasi di [REVISION.md](./REVISION.md).

## ADR-013: Alur Manager → Ketua Pelaksana Proker, Arsitektur Settings RBAC Accordion & E2E Fitur 05–13
- **Date:** 2026-11-29
- **Status:** Accepted
- **Decision:**
  1. **Alur Penyediaan Proker (`Manager` → `Ketua Pelaksana`):** Tidak semua asisten bebas membuat proker kosong langsung. Asisten yang memiliki **Jabatan** berizin **`Manager`** (`/settings/proker-manager`) mengakses tombol `+ Sediakan Proker` (`15Q`) untuk membuat slot proker (`PERLU_DILENGKAPI`) beserta menunjuk **Ketua Pelaksana** (`lead_assistant_id`). Barulah Ketua Pelaksana terpilih melengkapi detail, daftar divisi (`15P`), dan panitia (`15C-A`, `15C-B`), yang mengaktifkan sistem **Role Proker** (`Penanggung Jawab`, `Inti`, `Kepala Divisi`, `Staff Divisi`).
  2. **Arsitektur Settings & Hak Akses (`/settings`):** Halaman `/settings` **tidak menggunakan navbar atas**, melainkan langsung menggunakan **Sidebar Internal** dengan pengelompokan sub-konten:
     - `Master`: `Master Asisten` (CRUD/View/Sembunyikan dari Sidebar) dan `Master Jabatan` (CRUD daftar Jabatan via `15AD`/`15AE` + hak akses kelolanya).
     - `Program Kerja`: `Manager (Penyedia)` (pengaturan izin per **Jabatan** kepengurusan: `Diizinkan` vs `Tidak Diizinkan`) dan `Panitia & Kanban` (pengaturan izin per **Role Proker**: `Penanggung Jawab`, `Inti`, `Kepala Divisi`, `Staff Divisi`).
     - `Kas Asisten`, `Kalender Lab`, `Berita Internal`, & `Integrasi & Sistem` (`Reset PW & CMS`, `Google Calendar & Token MCP` via `15F-MCP`/`15AF`): seluruh baris aturan menggunakan pola *accordion* (diklik akan mengekspansi ke bawah berisi daftar Jabatan/Role di kiri dan **dropdown hak akses spesifik fitur** di kanan). Khusus modul sensitif (seperti Kas Asisten/Master), opsi `Tidak Diizinkan` juga menyembunyikan menu modul tersebut dari sidebar akun terkait.
  3. **Desain E2E Fitur `05`–`13` & Modifikasi Style `02`/`10`:**
     - **Kas Asisten (`05`, `/keuangan`):** Dipisah menjadi 2 tab teks underline (`Ringkasan & Arus Kas` `09-A` dan `Transaksi & Persetujuan` `09-B`), dilengkapi CTA `+ Catat Kas` (`15R`) dan modal detail transaksi (`15E-A`/`15E-B` dengan tab teks underline).
     - **Pengajuan Kas (`06`, `/keuangan/pengajuan`):** Halaman penuh riwayat pengajuan (`08`) dengan modal pengajuan 1 kolom (`15S`) dan modal detail/ajukan ulang (`15T`).
     - **Kalender (`07`), Berita (`08`–`09`), Reset Password (`11`), & Profil (`12`):** Dilengkapi seluruh pop-up E2E (`15U`–`15W`, `15X`, `15Y-A/B`, `15Z`, `15AA`/`15AB` memakai kolom `Jabatan`, dan `03-A`/`03-B` tab teks + `15AC`).
     - **Dashboard (`02`, `05`) & Profile CMS (`10`, `14`):** Direvisi dari sisi *style* sesuai [REVISION.md](./REVISION.md) (penghapusan subtitle/pill berlebihan, konversi ke tab teks underline, serta pemindahan `WebP Cropper 16:9` `15F-Crop` langsung di bawah `14`), sementara struktur konten utamanya dijadwalkan untuk review tahap akhir berikutnya.

## ADR-014: Standalone Fallback Page (`/coming-soon`) & Kesiapan Eksekusi Pengkodean (`M0`–`M6`)
- **Date:** 2026-11-29
- **Status:** Accepted
- **Decision:**
  1. **Halaman Standalone Dalam Pengembangan (`/coming-soon`):** Disediakan 1 halaman khusus tanpa Sidebar dan tanpa Top Navbar (`16. Fallback — Fitur Dalam Pengembangan`, Kolom `14` di Figcraft) di *route group* `(standalone)` Next.js untuk menampung rute atau fitur yang belum selesai / tidak mendesak / ditunda selama pengembangan backend dan frontend.
  2. **Sinkronisasi Milestone Sebelum Coding (`M0`–`M6`):** Prototyping UI/UX dinyatakan **selesai**. Sebelum eksekusi kode dimulai, seluruh milestone diselaraskan dengan arsitektur final (`Master Jabatan`, `Role Proker`, alur `Manager → Ketua Pelaksana`, tanpa `7 role` lama, serta pondasi UI Kit V2 + `/coming-soon` yang dibangun sejak `M0`).

## ADR-015: Figcraft 1:1 Frontend Parity (`R0`–`R6`), Profile CMS Deferred to `/coming-soon` & `M6` Deferred
- **Date:** 2026-11-30
- **Status:** Accepted
- **Decision:**
  1. **Desain Figcraft Fixed & Final (`R0`–`R6`):** Seluruh frontend `apps/erp` diselaraskan 1:1 dengan `docs/screens/erp-mobcomm-wireframe.figcraft` (page `desain frotnend`, 14 kolom / 61 layar) dan aturan `docs/REVISION.md`, dengan **Dashboard Utama (`/`)** mengikuti praktik terbaik `frontend-ui-engineering` serta Design System V2 (`05. Dashboard Utama`).
  2. **Profile CMS (`/cms`) → `/coming-soon`:** Karena web profil publik lab belum tersedia, item sidebar `Profile CMS` ditandai `deferred: true` dan rute `/cms` diarahkan ke `(standalone)/coming-soon` (`ADR-014`), sementara backend `/api/cms` dan E2E `m4` tetap dijaga.
  3. **Penundaan `M6` (MCP Server):** Implementasi `M6` (`/mcp`) ditunda (`deferred`) sampai seluruh portal V1 selesai diselaraskan dengan desain Figcraft dan teruji menyeluruh.

## ADR-016: Real-Time SSE Event Bus, Client SWR Cache, SSR Initial Hydration & Smooth Navigation
- **Date:** 2026-11-30
- **Status:** Accepted
- **Decision:**
  1. **Backend SSE Event Bus (`GET /api/events`):** Server Hono menyediakan stream Server-Sent Events (`event: connected`, `event: invalidate`, `event: ping`) yang dilindungi `requireAuth`. Middleware global pada `/api/*` memublikasikan topik invalidasi (`auth`, `dashboard`, `assistants`, `prokers`, `finance`, `calendar`, `news`, `reset-password`, `settings`, `profile`) secara otomatis setiap kali mutasi `POST`/`PATCH`/`PUT`/`DELETE` mengembalikan status `2xx`.
  2. **Streaming Proxy Next.js (`/api/events`):** Route handler App Router dengan `runtime = 'nodejs'` dan `force-dynamic` meneruskan stream SSE dari API backend secara langsung tanpa buffering (`X-Accel-Buffering: no`, `Cache-Control: no-cache, no-transform`).
  3. **Client SWR Cache & Request Deduplication:** `apps/erp/src/lib/realtime-cache.ts` mengelola cache berbasis `useSyncExternalStore`, deduplikasi request in-flight (menghapus ganda StrictMode), `keepPreviousData` (mencegah flash skeleton saat filter/tab berubah), sinkronisasi lintas-tab via `BroadcastChannel`, serta prefetch data otomatis saat hover/fokus link navigasi dan idle warm-up.
  4. **SSR Initial Hydration & Smooth Transitions:** `RootLayout` dan Dashboard Utama (`/`) melakukan SSR initial fetch (`fetchServerJson`) agar render frame-0 langsung menampilkan data nyata tanpa skeleton awal, disertai animasi transisi GPU `.page-enter` (`140ms`) dan indikator progres navigasi atas.

## ADR-017: Production Docker Compose + Nginx + Cloudflare Tunnel, Mandatory Login Guard, Portal Modal & `settings.access` RBAC
- **Date:** 2026-11-30
- **Status:** Accepted
- **Decision:**
  1. **Production Deployment Stack (`Dockerfile`, `docker-compose.prod.yml`, `nginx/default.conf`):** Aplikasi ERP Mobcomm di-deploy ke VM Ubuntu 22.04 menggunakan Docker Compose (`postgres:16-alpine`, `@mobcomm/api` pada `:4000`, `@mobcomm/erp` pada `:3000`, `nginx:1.27-alpine` pada `:80` dengan SSE unbuffered `/api/events`, dan profile `tunnel` untuk `cloudflare/cloudflared`).
  2. **Mandatory Portal Login Redirect:** `apps/erp/src/app/(portal)/layout.tsx` memeriksa session `/api/auth/me` di sisi server dan langsung me-redirect ke `/login` jika unauthenticated (atau `/lengkapi-akun` jika onboarding), didukung guard client-side di `AuthProvider`.
  3. **Portal `SoftModal` & `.page-enter` Transform Fix:** `SoftModal` dirender melalui `createPortal(..., document.body)` dengan scroll lock, dan `.page-enter` memakai `animation-fill-mode: backwards` dengan keyframe akhir `transform: none` agar `position: fixed` tidak terkurung di container `overflow-hidden`.
  4. **Jabatan `Admin` & Kontrol Visibilitas `settings.access`:** Menambahkan jabatan sistem `Admin` dengan akses penuh serta rule key `settings.access` (`ALLOWED` | `HIDDEN`) yang mengatur tampil/tidaknya tombol `Settings & RBAC` di sidebar dan akses halaman `/settings` maupun `GET /api/settings/rbac`.

## ADR-018: Master Divisi Kepengurusan (`lab_divisions`) & Kategori Jabatan (`INTI` / `KEPALA_DIVISI` / `STAFF_DIVISI`)
- **Date:** 2026-11-30
- **Status:** Accepted
- **Decision:**
  1. **Kategori Master Jabatan (`jabatan_positions.category`):** Setiap jabatan pada kepengurusan lab memiliki kategori terstruktur (`INTI`, `KEPALA_DIVISI`, atau `STAFF_DIVISI`). Jabatan spesifik yang ada (`Admin`, `Koordinator Lab`, `Wakil Koordinator`, `Sekretaris Lab`, `Bendahara Lab`) berkategori `INTI`; `Kepala Divisi` berkategori `KEPALA_DIVISI`; dan `Asisten Divisi` diubah namanya menjadi **`Staff Divisi`** berkategori `STAFF_DIVISI`.
  2. **Master Divisi Kepengurusan (`lab_divisions`):** Disediakan tabel master `lab_divisions` terpisah dari `proker_divisions` (dengan seed awal `Riset & Teknologi`, `Praktikum`, `Media & Publikasi`) yang dapat ditambah, diubah, dan dihapus melalui `/settings` (`Master → Master Divisi`, dilindungi izin `master.jabatan = CRUD` dan `409 DIVISION_IN_USE` bila masih dipakai asisten).
  3. **Relasi & Validasi Divisi pada Data Master Asisten (`/asisten`):**
     - Tabel `assistants` memiliki kolom opsional `division_id` (`REFERENCES lab_divisions(id) ON DELETE RESTRICT`) dan kolom `Divisi` ditampilkan tepat setelah `Jabatan` di `/asisten` (lengkap dengan filter `Semua Divisi`).
     - Pada **Import NIM (`POST /api/assistants/import`)**, `division_id` bersifat **opsional** (otomatis `null` jika jabatan berkategori `INTI`).
     - Pada **Kelola Asisten (`PATCH /api/assistants/:id`)**, `division_id` **wajib dipilih** (`400 DIVISION_REQUIRED`) jika jabatan berkategori `KEPALA_DIVISI` atau `STAFF_DIVISI`, dan otomatis dikosongkan (`null`, tampil `—`) apabila jabatan berkategori `INTI`.

## ADR-019: Per-Account Bearer Token MCP (`/profil`), Admin RBAC Gate (`mcp.access`) & Safe Read+Create Scope
- **Date:** 2026-11-30
- **Status:** Accepted *(Extended by `ADR-020` untuk OAuth 2.1 Web Connectors)*
- **Decision:**
  1. **Autentikasi Per-Akun di `/profil`:** Konektor AI pribadi (**Gemini, ChatGPT/GPT, Claude, Codex, Antigravity**) terhubung ke satu endpoint bersama `/mcp` menggunakan **Bearer Token per akun** (`agent_tokens.assistant_id` FK → `assistants.id`). Pembuatan dan pencabutan token pribadi dilakukan oleh masing-masing asisten di halaman **Profil Saya (`/profil`)** pada tab underline ke-3 **`Koneksi MCP`** (bukan di `/settings`).
  2. **Kontrol Admin & RBAC `mcp.access` di `/settings`:** Menambahkan rule key **`mcp.access`** (`ALLOWED` | `DENIED`, default `ALLOWED` untuk semua jabatan kecuali dibatasi Admin) pada `jabatan_permissions`. Di `/settings` (`07-F2`), jabatan berizin `settings.integrasi = ALLOWED` mengatur aturan `mcp.access` per Jabatan serta memantau dan dapat memaksa revoke (`15AF`) token milik asisten mana pun, tanpa form generate token di `/settings`.
  3. **Evaluasi RBAC Real-Time 2-Lapisan:** Setiap request `/mcp` mengevaluasi secara real-time ke PostgreSQL bahwa asisten berstatus `Aktif`, `profile_completed === true`, `mcp.access === 'ALLOWED'`, serta mematuhi `jabatan_permissions` dan `proker_members`/`proker_role_permissions` terkini.
  4. **Batasan Operasi Aman (`Read + Create Draft/Request`):** Seluruh aktivitas normal (9 Read tools + 5 Create tools: `create_proker_task`, `submit_task_progress`, `create_finance_request`, `create_calendar_event`, `create_news_draft`) diperbolehkan untuk semua jabatan kecuali yang dibatasi lewat RBAC `/settings`. Tidak ada tool destruktif (`Delete`) maupun `ACC/Approve/Reject` yang diekspos di MCP; setiap mutasi mengisi `created_by`/`requested_by` dari `assistant_id` token, mencatat `audit_logs`, dan memublikasikan topik ke `RealtimeEventBus` (`ADR-016`).

## ADR-020: Dual-Mode MCP Auth — Standard OAuth 2.1 (PKCE + DCR) untuk Web Connectors (Gemini/ChatGPT/Claude) + Personal Bearer Token
- **Date:** 2026-12-01
- **Status:** Accepted
- **Context:** Hasil uji koneksi nyata pada **Gemini Connectors** (`2026-12-01`) menunjukkan bahwa konektor MCP berbasis web (seperti Gemini, serta standar konektor web ChatGPT/Claude) menolak `401` polos untuk Bearer Token statis dengan pesan *"Gemini requires standard OAuth for server connections"* dan tidak menyediakan field input Bearer Token manual.
- **Decision:**
  1. **Dual-Mode Authentication pada `/mcp`:** Mempertahankan Personal Bearer Token dari `/profil` (untuk Antigravity, Codex, Claude Desktop, dan `stdio`) sekaligus menambahkan **Standard MCP OAuth 2.1** (RFC 9728 Protected Resource Metadata, RFC 8414 Authorization Server Metadata, RFC 7591 Dynamic Client Registration, Authorization Code + PKCE `S256`, & Refresh Token) sehingga konektor web (**Gemini, ChatGPT Web, Claude Web**) terhubung dengan 1 klik + login NIM ERP.
  2. **Discovery & `WWW-Authenticate`:** Respons `401 Unauthorized` pada `/mcp` menyertakan header `WWW-Authenticate: Bearer resource_metadata="https://<host>/.well-known/oauth-protected-resource"`, serta backend menyediakan `GET /.well-known/oauth-protected-resource`, `GET /.well-known/oauth-protected-resource/mcp`, dan `GET /.well-known/oauth-authorization-server` dengan deteksi origin dinamis dari `X-Forwarded-Proto` + `Host` (serta membutuhkan domain tetap Cloudflare Tunnel agar issuer/registrasi OAuth tidak putus).
  3. **Integrasi Penuh dengan `agent_tokens` & RBAC `mcp.access`:** Access token yang diterbitkan via `POST /oauth/token` disimpan ter-hash ke `agent_tokens` (dengan kolom tambahan `auth_type` `'personal' | 'oauth'`, `oauth_client_id`, `refresh_token_hash`, `expires_at`) dan melewati verifikasi real-time `assistants.status === 'Aktif'`, `profile_completed === true`, serta `mcp.access === 'ALLOWED'`. Sesi OAuth aktif otomatis tampil di `/profil` (`Koneksi MCP`) dan `/settings` (`Monitoring Token MCP`) agar dapat dipantau dan dicabut kapan saja.
  4. **Consent Flow Terpadu (`/oauth/authorize`):** Menggunakan sesi login ERP (`mobcomm_session`) atau form login NIM + Password langsung pada layar persetujuan OAuth (UI Kit V2, tanpa mengekspos kredensial ke pihak ketiga) sebelum menerbitkan single-use `authorization_code` (TTL 60 detik, terikat PKCE `code_challenge` + `redirect_uri`).

## ADR-021: Atomic Composable MCP Tools untuk Import NIM Asisten & Manajemen Kepanitiaan Proker + Hardening Transport `/mcp`
- **Date:** 2026-12-01
- **Status:** Accepted
- **Context:** Penggunaan nyata MCP di Gemini Connectors untuk membantu input daftar panitia proker (termasuk pengecekan serta import NIM asisten baru dan penyesuaian Role/Divisi Proker) belum didukung oleh 15 tools awal `M6`, serta ditemukan kasus koneksi Gemini terhenti pada status *"Connecting to Erp Mobcomm Mcp"* setelah persetujuan tool sementara `last_used_at` tercatat real-time di `agent_tokens`.
- **Decision:**
  1. **Atomic & Composable MCP Tools (7 Tools Baru, Tanpa Tool Monolitik):** Ekspansi kapabilitas dipecah menjadi 7 tools kecil berfokus tunggal agar fleksibel digunakan satuan maupun dirangkai oleh klien AI: `list_jabatan`, `list_proker_candidates`, `list_proker_divisions`, `list_proker_members` (Read), serta `import_assistant_nims`, `create_proker_division`, `upsert_proker_member` (Write non-destruktif).
  2. **Guardrail Keamanan Tetap Terjaga (`ADR-019`):** Tidak mengekspos tool hapus permanen (`delete_assistant`, `remove_proker_member`, `delete_proker_division`) maupun `ACC/Approve/Reject` di MCP. Setiap operasi tetap tunduk pada evaluasi RBAC real-time (`master.asisten = CRUD` untuk import NIM dan `proker.panitia = CRUD` untuk divisi/panitia proker), mencatat `audit_logs` (`performed_by = "mcp:<nim>:<token_name>"`), dan memublikasikan event `RealtimeEventBus`.
  3. **Hardening Transport `/mcp`:** Meninjau log live Nginx/API VM `112` dan memperbaiki lifecycle `WebStandardStreamableHTTPServerTransport` di `apps/api/src/routes/mcp.routes.ts` agar koneksi `GET /mcp` (SSE) tidak ditutup prematur oleh `server.close()` di blok `finally` serta menangani `HEAD /mcp` secara bersih (`405 Allow: POST` untuk metode non-`POST` setelah validasi auth, dan `last_used_at` hanya dicatat pada `POST`).
  4. **Optimasi Batch Komposabel untuk Chat AI (`M7f`):** Tetap mempertahankan 7 tool atomic per domain, namun menambahkan dukungan batch & lookup ringkas agar klien chat (seperti Gemini Web) tidak terputus akibat puluhan call berurutan: `list_proker_candidates` mendukung `nims[]` (mengembalikan `missing_nims`), `create_proker_division` mendukung `divisions[]` (1..50 dalam 1 transaksi), dan `upsert_proker_member` mendukung `members[]` (1..100 dalam 1 transaksi ACID) serta resolusi `nim` langsung selain `assistant_id`.

## ADR-022: Dynamic Sort Order Master Asisten (`sort_order` Jabatan & Divisi), Label Pengecualian Admin (`exclude_from_count`) & RBAC Hide Admin (`master.asisten_admin`)
- **Date:** 2026-12-01
- **Status:** Accepted
- **Decision:**
  1. **Sort Order Dinamis di `/settings` (`jabatan_positions.sort_order` & `lab_divisions.sort_order`):** Urutan Master Jabatan dan Master Divisi dapat diatur ulang secara *drag-and-drop* di `/settings` melalui endpoint `PUT /api/settings/jabatan/reorder` dan `PUT /api/settings/divisions/reorder` (izin `master.jabatan = CRUD`), tanpa urutan statis yang kaku di kode. Default awal: `Admin` (1), `Koordinator Lab` (2), `Wakil Koordinator` (3), `Sekretaris Lab` (4), `Bendahara Lab` (5), `Kepala Divisi` (6), `Staff Divisi` (7), dan divisi `Riset & Teknologi` (1), `Praktikum` (2), `Media & Publikasi` (3).
  2. **Pengurutan Master Asisten (`Opsi A` + `Kadiv-Staff` per Divisi):** Pada `GET /api/assistants` dan MCP `list_assistants`, asisten yang sudah login/selesai onboarding (`profile_completed = true`) ditampilkan di atas dengan urutan kategori `INTI` sesuai `jabatan.sort_order`, diikuti kelompok berbasis divisi (`KEPALA_DIVISI` / `STAFF_DIVISI`) yang dikelompokkan per `lab_divisions.sort_order` dan diurutkan di dalam tiap divisi sesuai `jabatan.sort_order` (mis. Kepala Divisi lalu Staff Divisi), dengan `NIM` menaik sebagai *tie-breaker*. Akun `Onboarding` (`profile_completed = false`) ditempatkan di bagian bawah terurut `NIM` menaik.
  3. **Mekanisme Label Pengecualian Total Asisten (`exclude_from_count`):** `jabatan_positions` memiliki label boolean `exclude_from_count` (default `true` untuk `Admin`). Seluruh asisten berjabatan dengan label ini tidak dihitung pada KPI total asisten (`GET /api/dashboard` dan MCP `get_dashboard_summary`).
  4. **RBAC Visibilitas Admin (`master.asisten_admin`) & Default `Hide Admin = ON`:** Aturan `master.asisten_admin` (`ALLOWED` | `DENIED`) pada `jabatan_permissions` menentukan jabatan mana yang boleh melihat akun `Admin` di `/asisten` dan MCP `list_assistants`. Secara default, `Admin` disembunyikan (`Hide Admin = ON`); pengguna berizin `ALLOWED` dapat menekan toggle *Hide Admin* di `/asisten`, sementara pengguna `DENIED` selalu disembunyikan oleh server.
  5. **Sinkronisasi MCP Tanpa Mengubah Fitur Existing:** Seluruh 22 tools MCP (`M6` + `M7`) dipertahankan utuh dengan menyinkronkan `get_dashboard_summary`, `list_assistants`, `list_jabatan`, dan `list_lab_divisions`.

## ADR-023: Granular 10-Rule Proker RBAC, Pemisahan `proker.manager`, & Built-In Jobdesk "Semua Divisi" (`M12`)
- **Date:** 2026-12-03
- **Status:** Accepted
- **Decision:**
  1. **10 Aturan Dinamis `PROKER_RULE_KEYS` (Zero Hardcode):** Pengaturan hak akses Role Proker (`/settings` -> `Program Kerja` -> `Panitia & Kanban`) diperluas dari 2 menjadi 10 rule dinamis di `proker_role_permissions`: `proker.panitia`, `proker.panitia.add`, `proker.kanban.visibility`, `proker.kanban`, `proker.kanban.all_divisions_task`, `proker.progress.visibility`, `proker.progress.manage`, `proker.calendar.visibility`, `proker.calendar.manage`, dan `proker.settings`, divalidasi ketat dengan `PROKER_RULE_ALLOWED_LEVELS` pada `PUT /api/settings/rbac/proker-role`.
  2. **Isolasi `proker.manager` dari Anggota Panitia:** Dalam `resolveProkerMemberAccess` (`apps/api/src/lib/proker-access.ts`), izin global `proker.manager = ALLOWED` tidak lagi membocorkan visibilitas lintas divisi maupun akses `Settings` Proker apabila user terdaftar sebagai anggota panitia di proker tersebut; hak akses anggota murni mengikuti matrix `proker_role_permissions` (sementara non-anggota dengan `proker.manager = ALLOWED` mempertahankan oversight read-only).
  3. **Opsi Bawaan `"Semua Divisi"` (`is_all_divisions`):** Tugas Kanban lintas panitia direpresentasikan langsung di `proker_tasks` (`is_all_divisions = true`, `target_division_id = null`, `CHECK constraint proker_tasks_division_scope_chk`, sentinel UI/DTO `'ALL_DIVISIONS'`) tanpa membuat baris divisi palsu di `proker_divisions`. Kartu Kanban mempertahankan badge divisi secara persisten di samping status `"Menunggu ACC Progres"`, mendukung kebijakan per-role `"View Only (Reminder)"` vs `"Ajukan Perubahan Status"` (`SUBMIT_PROGRESS`), serta membatasi tampilan filter dropdown `"Semua Divisi"` saat visibilitas bernilai `OWN_DIVISION`.

## ADR-024: Hardening Keamanan Non-MCP (`M11` — Temporary Reset Password Acak, Anti-Escalation, Proteksi Media & HKDF v2)
- **Date:** 2026-12-03
- **Status:** Accepted *(Amends `ADR-002` untuk mekanisme reset password & sesi)*
- **Decision:**
  1. **Reset Password via Temporary Password Acak (Mengubah `ADR-002`):** Persetujuan reset password (`POST /api/reset-password/:id/approve`) tidak lagi me-reset password asisten menjadi `NIM`, melainkan menghasilkan `temporary_password` acak (`Mob-...`) yang di-hash `bcrypt`, mencabut seluruh sesi lama pengguna, dan menampilkannya satu kali kepada approver di banner `/reset-password` agar disampaikan secara privat. Asisten tetap diarahkan ke onboarding (`/lengkapi-akun`) pada login berikutnya.
  2. **Otentikasi, Sesi & Anti-Escalation:** Login menyamakan waktu/respons error (`401 INVALID_CREDENTIALS`) memakai dummy hash `bcrypt`, menerapkan per-NIM rate limit bersama `cf-connecting-ip`/rightmost proxy IP, dan merotasi/merevoke sesi lain saat ubah password atau onboarding. Hanya jabatan `Admin` (`isAdminJabatan`) yang dapat mengelola akun/izin `Admin` atau menaikkan hak akses sensitif (`settings.access`, `master.asisten_admin`, `master.jabatan`).
  3. **CORS/CSRF, Validasi URL, Media Privat & Kripto:** `app.ts` menghapus refleksi `X-Forwarded-Host`, menambahkan guard CSRF berbasis `Origin`/`Referer`/`Sec-Fetch-Site`, mewajibkan `SafeUrlOrUploadSchema` (`https://`/`http://`/`/uploads/...`), melindungi direktori privat (`/uploads/finance-proofs/*`, `proker-tasks/*`, `general/*`) di API maupun Nginx, membatasi piksel `sharp` (`25_000_000`), membatasi koneksi SSE (5/user, topik terfilter), dan memakai `crypto.hkdfSync` berprefiks `v2:` pada `GoogleCalendarService` (tetap mendukung dekripsi format 3-bagian lama).

## ADR-025: Master Kategori Agenda Kalender Lab (`calendar_categories`), Warna Per Kategori & RBAC `kalender.kategori` (`M14`)
- **Date:** 2026-12-03
- **Status:** Accepted
- **Decision:**
  1. **Master Kategori Kalender (`calendar_categories`) & Seed Kosong-Saja:** Kategori agenda Kalender Lab dipindahkan dari opsi *hardcoded* UI ke tabel `calendar_categories` (`id`, `name`, `color`, `sort_order`, `created_at`, `updated_at`) dengan *seed* awal 4 kategori (`Rapat Internal`/`blue`, `Tech Talk`/`amber`, `Training`/`purple`, `Maintenance`/`green`) yang hanya disisipkan ketika tabel masih kosong agar penghapusan oleh admin di produksi bersifat permanen lintas restart.
  2. **RBAC `kalender.kategori` & Pengaturan Warna Terpusat di `/settings`:** Menambahkan rule key `kalender.kategori` (`ALLOWED` | `DENIED`, default `ALLOWED` untuk `Admin` & `Koordinator Lab`) pada `jabatan_permissions` untuk mengontrol CRUD dan *drag-and-drop* `sort_order` kategori melalui `/settings` → `Kalender Lab`. Pemilihan warna *chip* kalender (8 warna UI Kit V2) hanya diatur di `/settings`, sementara `/kalender` menampilkan dropdown, warna *chip*, dan *badge* detail secara dinamis tanpa opsi ubah warna.
  3. **Penghapusan Non-Destruktif (Opsi A) & Sinkronisasi Rename:** Menghapus kategori di `/settings` tidak menghapus atau memblokir agenda lama pada `calendar_events` (agenda historis tetap mempertahankan label kategorinya dengan warna *fallback* netral `slate` dan tetap dapat diedit). Perubahan nama kategori (`PATCH /api/calendar/categories/:id`) otomatis menyinkronkan `calendar_events.category` yang cocok. Kebutuhan sinkronisasi MCP didokumentasikan di [docs/upcomming-progress/03-mcp-calendar-categories-sync.md](./upcomming-progress/03-mcp-calendar-categories-sync.md) tanpa mengubah kode MCP pada `M14`.

## ADR-026: Modal Password Sementara Satu-Kali, Sinkronisasi Status Tabel & Generate Ulang (`/reset-password` — `M15`)
- **Date:** 2026-12-03
- **Status:** Accepted *(Extends `ADR-024` untuk UX & pemulihan password sementara `/reset-password`)*
- **Decision:**
  1. **Modal Password Sementara Satu-Kali (`SoftModal` + `preventBackdropClose`):** Persetujuan reset password (`POST /api/reset-password/:id/approve`) maupun penerbitan ulang (`POST /api/reset-password/:id/regenerate`) langsung membuka modal khusus (`Password Sementara`) dengan `preventBackdropClose`, menampilkan NIM, kode `Mob-...`, peringatan sekali-tampil, dan tombol `Salin` (`navigator.clipboard`). Banner halaman hanya menampilkan konfirmasi non-rahasia tanpa menyimpan plaintext password sementara.
  2. **Sinkronisasi Label Status Tabel `/reset-password`:** Seluruh teks usang `'Di-ACC (Password = NIM)'` dihapus dan diganti status akurat berdasarkan state terkini: `Menunggu Login` + tombol `Generate Ulang` (`can_regenerate === true`), `Di-ACC (Password Diganti)` (`assistant_profile_completed === true`), `Di-ACC (Akun Non-Aktif)`, atau `Di-ACC (Password Sementara)`.
  3. **Endpoint `POST /api/reset-password/:id/regenerate` & Guard Hierarki `Admin`:** Menambahkan aksi penerbitan ulang password sementara yang hanya berlaku pada entri `APPROVED` terbaru milik asisten `Aktif` yang belum menyelesaikan onboarding (`profile_completed === false`), dijalankan secara atomik (memperbarui `password_hash`, mencabut seluruh sesi aktif di `sessions`, dan mencatat `audit_logs` `REGENERATE_TEMPORARY_PASSWORD` tanpa plaintext password). Baik `approve` maupun `regenerate` melindungi akun berjabatan `Admin` (`isProtectedAdminJabatan`) agar hanya dapat diproses oleh `Admin`.

## ADR-027: Pemisahan Alur Ganti Password Sementara Pasca-Reset (`must_change_password`) vs Onboarding Akun Baru (`M16`)
- **Date:** 2026-12-04
- **Status:** Accepted *(Refines `ADR-002`, `ADR-024`, & `ADR-026`)*
- **Decision:**
  1. **Kolom `assistants.must_change_password` (`boolean NOT NULL DEFAULT false`):** Memisahkan status *belum onboarding biodata awal* (`profile_completed = false`) dari status *wajib ganti password sementara pasca-reset* (`must_change_password = true`). Persetujuan (`POST /api/reset-password/:id/approve`) maupun penerbitan ulang (`regenerate`) hanya menyetel `must_change_password = true` tanpa menurunkan `profile_completed`, sehingga asisten aktif eksisting tidak berubah menjadi `Onboarding` di `/asisten` dan tidak diblokir oleh validasi `assistant_code` (yang masih `NULL` sebelum pengisian server atau berstatus *view-only*).
  2. **Endpoint Terpisah `/api/auth/complete-password-reset` & Guard `/complete-onboarding`:** Asisten dengan `profile_completed === true && must_change_password === true` (`password_change_only = true`) diarahkan ke `/lengkapi-akun` dalam mode tunggal **Perbarui Password Akun** dan menyelesaikannya melalui `POST /api/auth/complete-password-reset` (tanpa mengubah biodata/`assistant_code`), sementara `POST /api/auth/complete-onboarding` khusus untuk `profile_completed === false` dan menolak akun yang sudah `profile_completed === true` (`409 ONBOARDING_ALREADY_COMPLETED`).
  3. **Backfill Idempoten & Penjagaan Akses:** `applySchemaMigrations` memulihkan akun mid-reset berbiodata lengkap (`profile_completed = false` + riwayat reset `APPROVED`) menjadi `profile_completed = true, must_change_password = true`. Seluruh guard (`requireAuth`, `/uploads/*` privat, MCP `resolveMcpActor`, OAuth `/oauth/*`, dan `can_regenerate`) tetap mengunci akses selama `must_change_password === true || !profile_completed`.

## ADR-028: Pagination Panel Detail Agenda (6 Lab / 4 Proker), Sorting Mulai Hari Ini + Draft Lampau & Filter Minggu Ini Senin–Minggu (`M18`)
- **Date:** 2026-12-04
- **Status:** Accepted *(Extends `ADR-010`, `ADR-013`, & `ADR-025` untuk UX panel samping Kalender Lab & Calendar Proker)*
- **Decision:**
  1. **Kalender Lab (`/kalender`) — Panel `Agenda Lab` + Filter `Minggu Ini` (Senin–Minggu) + Pagination 6/Halaman:** Mengubah judul panel kanan dari `Agenda Minggu Ini` menjadi `Agenda Lab`, mengganti pemotongan keras `.slice(0, 6)` dengan pagination penuh **6 agenda per halaman**, serta menambahkan tombol filter `Semua` (default) vs `Minggu Ini` berentang tetap **Senin s/d Minggu** (termasuk *overlap* agenda multi-hari).
  2. **Calendar Proker (`/proker/[id]/calendar`) — Pagination 4/Halaman:** Membatasi panel `Detail Agenda Task Proker` menjadi **4 task per halaman** menggunakan komponen `Pagination` (`compact` & *windowed* ellipsis) dengan auto-reset ke halaman 1 saat filter divisi, bulan aktif, atau tanggal terpilih berubah serta clamping aman saat data berubah.
  3. **Sorting Mulai Hari Ini (`>= hari ini`) + Agenda/Task Lampau sebagai Draft:** Baik Kalender Lab maupun Calendar Proker memprioritaskan item hari ini dan mendatang (`>= todayDateKey`) di urutan teratas secara ascending, sedangkan item yang sudah lewat (`< todayDateKey`) tetap ditampilkan di bagian bawah sebagai **draft** (tampilan muted + badge `Draft`, terurut terbaru dulu, tetap interaktif ke modal detail), ditangani lewat pure utility `apps/erp/src/lib/calendar-agenda.ts` tanpa perubahan skema PostgreSQL maupun breaking change API.

## ADR-029: Sistem Absensi QR Kalender, Geofencing Dinamis, Kamera Scanner & Draft Fleksibel (`M19`)
- **Date:** 2026-12-04
- **Status:** Accepted *(Planned — `M19`, UI ditunda ke fase pengembangan berikutnya)*
- **Context:** Evaluasi terhadap referensi `ejaaaa12/mobapps` menunjukkan konsep alur absensi MobileComm Lab (Scan QR → Geofencing Haversine → Foto Selfie, QR berbatas waktu, rekap real-time) sesuai dengan kebutuhan operasional lab, namun arsitekturnya (Supabase client-direct, validasi GPS/password di browser, bucket publik, dan `app/page.js` monolitik) tidak cocok dengan standar keamanan, RBAC, PostgreSQL, dan SSE Event Bus **ERP Mobcomm**.
- **Decision:**
  1. **Native ERP Architecture (Ambil Konsep, Tolak Arsitektur `mobapps`):** Seluruh logika absensi dibangun *native* di monorepo ERP (`@mobcomm/shared`, `@mobcomm/api` Hono + Drizzle + PostgreSQL 16, `@mobcomm/erp`, SSE `RealtimeEventBus`) tanpa dependensi Supabase.
  2. **Trigger `Generate QR` pada Agenda `/kalender` & 4 Mode Peserta (`Wajib` vs `Tambahan`):** Pembuat agenda dapat mencentang `Generate QR` (RBAC `kalender.qr`) dan memilih target peserta dari 4 opsi: `Semua Asisten Aktif` (tanpa Non-Aktif/Alumni/`exclude_from_count`), `Panitia Proker` (multi-select), `Divisi` (multi-select), atau `Isi Sendiri`. Agenda tetap tampil bagi seluruh user di `/kalender` sebagai informasi, namun kontrol QR dan edit/hapus agenda ber-QR dibatasi hanya untuk **Pembuat Rapat & `Admin`**. Peserta di luar target yang ikut scan tetap diterima dengan label `Tambahan`, sedangkan target awal berlabel `Wajib`.
  3. **Geofencing Dinamis di `/settings` & Mode Online:** Titik koordinat dan radius dikelola dinamis melalui Master Lokasi (`attendance_locations`, RBAC `absensi.lokasi`) dengan *snapshot* koordinat/radius di sesi rapat. Saat membuat agenda ber-QR, checkbox lokasi yang tidak dicentang menandakan rapat berstatus **Online (Tanpa Geofencing)**; bila dicentang, validasi jarak Haversine dijalankan di server.
  4. **Jam Tutup QR, Buka/Tutup Manual & Status (`Hadir` | `Telat` | `Tidak Hadir`):** Pembuat rapat mengatur jam & menit tutup QR (`qr_expires_at`) serta memiliki tombol Buka/Tutup QR manual. Scan saat QR aktif sebelum `qr_expires_at` tercatat `Hadir`; scan saat QR dibuka kembali setelah melewati `qr_expires_at` tercatat `Telat`. Pembuat Rapat dan `Admin` dapat mengubah status peserta secara manual di rekap dengan catatan `audit_logs`.
  5. **Scanner Kamera Langsung (`/kamera`) & Proteksi Selfie Privat:** Menu sidebar `Kamera` langsung mengaktifkan QR scanner serbaguna (1 scanner untuk semua QR rapat) dengan urutan **Scan QR → Validasi Server & Geofencing → Foto Selfie**, dan foto selfie disimpan terkompresi WebP di direktori privat `/uploads/attendance-selfies/*` (`ADR-024`).
  6. **Menu `Draft` Fleksibel & RBAC 2-Lapisan (`Jabatan` + `Peran Rapat`):** Menu sidebar `Draft` memakai tabel extensible `draft_items` (tahap awal `MEETING_ATTENDANCE`). RBAC memadukan aturan per Jabatan (`kalender.qr`, `absensi.scan`, `absensi.lokasi`, `draft.access`: `ALL | SCOPED | HIDDEN`) dan aturan Peran Rapat (`PEMBUAT_RAPAT` kelola penuh vs `PESERTA_RAPAT` yang hanya dapat melihat kehadiran **diri sendiri** / `SELF_ONLY`).
  7. **Pemisahan Tahap UI (`Deferred`):** Tahap `M19` saat ini mendokumentasikan spesifikasi arsitektur, kontrak, skema, API, dan E2E secara rinci (`M19a`–`M19e`), sementara implementasi UI (`M19f`–`M19g`) ditunda ke fase pengembangan berikutnya.
