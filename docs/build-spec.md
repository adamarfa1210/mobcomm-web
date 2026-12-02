# Master Build Specification — ERP Mobcomm

**Version:** 1.2  
**Updated:** 2026-12-01

---

## 1. Roles, Master Jabatan, Master Divisi & Dynamic RBAC Settings (`/settings`)
Sistem memisahkan pengaturan hak akses berdasarkan konteks modul melalui `/settings` (menggunakan **Sidebar Internal tanpa navbar** dengan aturan *accordion* **Klik Aturan → Jabatan/Role → Dropdown Hak Akses**):
1. **Akses Berbasis `Jabatan` Kepengurusan (Master Jabatan CRUD, Kategori, `sort_order` & Label Pengecualian):**
   - Jabatan struktural dibagi menjadi 3 kategori (`jabatan_positions.category`): `INTI`, `KEPALA_DIVISI`, dan `STAFF_DIVISI` (jabatan bawaan `Asisten Divisi` diperbarui menjadi `Staff Divisi`, serta tersedia jabatan `Admin` per `ADR-017` & `ADR-018`).
   - Master Jabatan memiliki `sort_order` (dapat diatur ulang secara *drag-and-drop* via `PUT /api/settings/jabatan/reorder`, default awal: `Admin` 1, `Koordinator Lab` 2, `Wakil Koordinator` 3, `Sekretaris Lab` 4, `Bendahara Lab` 5, `Kepala Divisi` 6, `Staff Divisi` 7) serta label `exclude_from_count` (`true` untuk `Admin`) agar akun dengan jabatan tersebut dikecualikan dari total asisten Dashboard (`ADR-022`).
   - Mengatur hak akses **Master Asisten**, **Melihat Status Admin di Master Asisten (`master.asisten_admin`: `ALLOWED` | `DENIED`)**, **Master Jabatan**, **Program Kerja: Manager (Penyedia Slot Proker)**, **Kas Asisten**, **Kalender**, **Berita**, **Akses Settings Sidebar (`settings.access`)** (mengontrol jabatan mana saja yang menampilkan tombol `Settings & RBAC` di sidebar serta dapat mengakses `/settings` & `GET /api/settings/rbac`), **Akses MCP (`mcp.access`)** (mengontrol jabatan mana saja yang boleh membuat token MCP pribadi di `/profil`), serta **Integrasi (Reset PW, CMS, Calendar API, Monitoring/Revoke Token MCP)**. Untuk modul rahasia/sensitif (mis. Kas Asisten, Master), tersedia opsi `Tidak Diizinkan (Sembunyikan dari Sidebar)`.
2. **Master Divisi Kepengurusan (`lab_divisions`):**
   - Dikelola oleh Admin melalui subfeature **`Master Divisi`** di `/settings` (CRUD + *drag-and-drop* `sort_order` via `PUT /api/settings/divisions/reorder` + guard `409 DIVISION_IN_USE` bila divisi masih digunakan oleh asisten).
   - Seed divisi awal: `Riset & Teknologi` (1), `Praktikum` (2), `Media & Publikasi` (3).
3. **Akses Berbasis `Role Proker` (Khusus Di Dalam Proker Aktif):** `Penanggung Jawab` (Ketua Pelaksana), `Inti`, `Kepala Divisi`, dan `Staff Divisi` mengatur izin CRUD **Master Panitia** dan operasional **Task Kanban & ACC Progres** per proker.

---

## 2. Spesifikasi Fungsional Per Modul

### §2.1 Auth, Onboarding & ACC Reset Password (Opsi 2)
- Login berbasis **NIM + Password** menggunakan **`HttpOnly` Cookie**, **Database Session** (mendukung *revoke*/logout paksa), dan **Rate Limiting** pada `/login` & `/forgot-password`.
- Seluruh rute `(portal)` wajib terautentikasi; akses tanpa sesi aktif otomatis diarahkan (SSR + client redirect) ke `/login` (`ADR-017`).
- Import massal **NIM-only + pilih `Jabatan Default`** menghasilkan `Password = NIM` dan `profile_completed = false`.
- Jika `Password == NIM`, akses modul lain dikunci dan pengguna diarahkan ke `/lengkapi-akun` (3 tab teks tanpa kotak: `Data diri`, `Kontak`, `Ubah Password`; `NIM` & `Jabatan` *read-only*, wajib mengisi biodata termasuk `Nama Panggilan` & `Tanggal Lahir`, lalu mengganti password baru `!== NIM`).
- Pengajuan Lupa Password memakai modal ringkas (NIM terdeteksi otomatis, hanya alasan reset) yang masuk ke `/reset-password` (kolom `Jabatan`, badge pending di sidebar, serta modal konfirmasi ACC & Tolak); saat di-ACC, password direset kembali ke `NIM`.

### §2.2 Master Asisten (`/asisten`)
- Memisahkan konteks **Kepengurusan Lab** (`Jabatan` dari **Master Jabatan** + `Divisi` dari **Master Divisi Kepengurusan** `lab_divisions`) dari **Kepanitiaan Proker** (`Role Proker` & `Divisi Proker` pada modul `/proker`).
- Penambahan akun asisten dilakukan terpusat melalui tombol **`Import NIM`** (tanpa tombol tambah manual satuan) dengan 2 tab teks tanpa kotak pada modal:
  1. **`Upload File (XLSX/CSV)`**: dropzone file `.xlsx`/`.csv`, tombol **`Download Template`**, dropdown `Jabatan Default Akun Baru`, dropdown **`Divisi Default (Opsional)`** (otomatis di-set `null` bila jabatan default berkategori `INTI`), dan CTA **`Import File`**.
  2. **`Paste NIM`**: textarea daftar NIM, dropdown `Jabatan Default Akun Baru`, dropdown **`Divisi Default (Opsional)`** (otomatis `null` untuk kategori `INTI`), dan CTA dinamis **`Import {jumlah} Akun`**.
- Filter halaman: Search (NIM/nama/prodi), dropdown **`Semua Jabatan`**, dropdown **`Semua Divisi`**, dropdown **`Status: Semua`**, dan tombol toggle **`Hide Admin`** (default **ON**; hanya tampil bila jabatan pengguna memiliki izin `master.asisten_admin = ALLOWED`, sementara jabatan `DENIED` selalu disembunyikan oleh server). Saat Admin disembunyikan, jabatan berlabel `exclude_from_count` juga otomatis disembunyikan dari dropdown filter `Semua Jabatan` (`ADR-022`).
- Pengurutan data (`/api/assistants`): kelompok akun yang sudah login/selesai onboarding (`profile_completed = true`) berada di atas, diurutkan secara dinamis berdasarkan `jabatan.sort_order` (kategori `INTI`) dan dikelompokkan per `division.sort_order` dengan urutan `jabatan.sort_order` di dalam tiap divisi (`Kepala Divisi` → `Staff Divisi`, tie-breaker `NIM` menaik); seluruh akun `Onboarding` (`profile_completed = false`) berada di bawah terurut `NIM` menaik (`ADR-022`).
- Kolom tabel `/asisten`: `NIM`, `Nama Lengkap`, `Jabatan`, `Divisi` (`—` untuk `INTI`), `Prodi`, `Angkatan`, `WA Aktif`, `IG`, `Status` (`Aktif`, `Non-Aktif`, `Alumni`, `Onboarding`), dan `Aksi` (`15H` Kelola Asisten dropdown `Jabatan`, `Divisi`, & `Status` + `15I` Konfirmasi Hapus Akun). Validasi backend mewajibkan `division_id` (`400 DIVISION_REQUIRED`) untuk jabatan berkategori `KEPALA_DIVISI` / `STAFF_DIVISI` dan otomatis mengosongkan (`null`) untuk kategori `INTI` (`ADR-018`).

### §2.3 Keuangan & Kas Asisten (`/keuangan/pengajuan` & `/keuangan`)
- Pemisahan modul **Pengajuan Keuangan** (`/keuangan/pengajuan`: `08` riwayat + modal `15S` 1-kolom vertikal dengan `Terkait Proker (Opsional)` & bukti nota + modal detail/ajukan ulang `15T`) dan **Kas Asisten** (`/keuangan`: 2 tab teks underline `Ringkasan & Arus Kas` `09-A` dan `Transaksi & Persetujuan` `09-B`, dilengkapi modal `+ Catat Kas` `15R` dan modal 2-tab `Detail Transaksi & Bukti Nota` `15E-A`/`15E-B`).
- Alur: Pengajuan masuk berstatus `Pending` → Jabatan berizin `Approve/CRUD` melakukan `Approve` atau `Reject` (wajib/dapat mengisi `rejection_note`).
- **Saldo Kas**, **Keuntungan**, dan **Grafik Arus Kas** hanya menghitung transaksi berstatus `Approved`.
- Mendukung kategori **Kas Asisten** (iuran/kas rutin asisten).
- *Catatan Scope V1:* Fitur generate Resi PDF otomatis dan Export otomatis **ditiadakan**.

### §2.4 Proker & Jobdesk Management — Jira-Style (`/proker`)
- **Alur Penyediaan Proker (`Manager` → `Ketua Pelaksana`) & Daftar Proker:**
  - Asisten dengan **Jabatan** berizin **`Manager`** (`/settings`) memakai **`+ Sediakan Proker`** (`15Q`) untuk membuat slot proker baru (`PERLU_DILENGKAPI`) beserta menunjuk **Ketua Pelaksana**.
  - Hanya Ketua Pelaksana terpilih (yang otomatis menjadi **`Penanggung Jawab`**) yang dapat mengklik `Lengkapi Proker →` pada `/proker` (`10A`) untuk mengisi detail, divisi, dan panitia melalui modal **`15C-A`/`15C-B`**, sehingga sistem **Role Proker** aktif pada proker tersebut.
  - Halaman `/proker` menampilkan kartu 3-kolom dengan tab status (`Sedang Berjalan | Paused | Selesai | Dibatalkan | Semua`), indikator titik status berwarna (`Hijau = Berjalan`, `Biru = Perlu Dilengkapi`, `Kuning = Paused`, `Merah = Dibatalkan`, `Abu-abu = Selesai`), serta tautan `Detail →` / `Lengkapi Proker →`.
  - Modal `+ Lengkapi Proker` memiliki 2 tab teks tanpa kotak:
    - `Details`: `Foto Cover` (opsional), `Nama Proker`, `Deskripsi Singkat`, `Rentang Waktu`, dan `Daftar Divisi` (mendukung pop-up tambah divisi baru + pilihan **warna badge divisi**).
    - `Panitia`: searchable dropdown `Nama Panitia` dari `Master Asisten` untuk memilih nama peserta saja (tanpa langsung mengatur `Role`/`Divisi`; status awal panitia `Belum Diatur`), lalu pembagian `Role` & `Divisi` per orang diatur di tab `Panitia` (`/proker/[id]/panitia`).
  - **Role & Divisi Panitia Proker:** Peserta proker menggunakan 4 **Role Proker** (`Penanggung Jawab`, `Inti`, `Kepala Divisi`, `Staff Divisi`) tanpa membawa `Jabatan` kepengurusan dari Master Asisten. `Kepala Divisi` dan `Staff Divisi` wajib memilih `Divisi` dari daftar divisi proker; `Penanggung Jawab` dan `Inti` tidak mengisi divisi.
- **Task / Jobdesk dalam Proker:**
  - Status task: `Pending`, `On Progress`, `Done`.
  - Field task: `Nama Tugas`, **`Divisi`** (penugasan task hanya diberikan ke `Divisi` proker, tidak ke `Role`), `Deskripsi Tugas` (teks + lampiran gambar/file + link eksternal), dan `Tenggat Tugas`. Tambah task di papan Kanban dilakukan lewat tombol `+` di masing-masing kolom.
- **Alur Pergantian Status & Approval:**
  - Pengguna dengan hak **ubah status langsung** dapat memindahkan status task secara langsung (`Pending` / `On Progress` / `Done`).
  - Pengguna **tanpa hak ubah langsung** wajib mengajukan perubahan status melalui modal 2 tab (`Deskripsi Progres` & `Lampiran` untuk gambar, file, dan link) sebagai **permintaan approval** ke role yang memiliki hak **Approve Progress**.
- **Hak Akses Khusus Modul Proker (diatur di RBAC):**
  1. Menambah task
  2. Mengganti status task secara langsung (vs wajib mengajukan progress approval)
  3. Memberikan approval pergantian status task
  4. Menghapus task
  5. Hide task
  6. Visibilitas task: melihat **semua task** vs hanya **task divisinya sendiri**

### §2.5 Calendar Lab, Berita & Profile CMS (Adaptasi HIPMI)
- **Calendar Lab (`/kalender`):** Menggunakan **Google Calendar API** melalui backend untuk menampilkan dan mengelola agenda kegiatan lab (`11`, dilengkapi modal `15U` Tambah/Edit Agenda, `15V` Detail Agenda, & `15W` Konfirmasi Hapus Agenda).
- **Berita (`/berita` & `/berita/kelola`):** Artikel berita dengan target `INTERNAL` | `PUBLIC` | `BOTH`, filter teks underline (`Semua | Featured | Internal | Publik`), modal baca artikel (`15X`), serta editor `/berita/kelola` (`13` + modal 2-tab `15Y-A/B` Konten & Publikasi/Prioritas + `15Z` Konfirmasi Hapus).
- **Profile CMS (`/cms` — *Deferred*):** Editor konten Web Profil Publik Lab + *Image Cropper* `.webp` 16:9 (`15F-Crop`) + webhook revalidasi ke frontend profil. *(Catatan status V1: rute frontend `/cms` saat ini diarahkan ke `/coming-soon` sesuai `ADR-015`, sementara endpoint backend `/api/cms` tetap tersedia.)*

### §2.6 Official MCP Server & AI Connector (`/mcp` — `M6` & `M7`)
- Menyediakan **Official MCP Server** berbasis `@modelcontextprotocol/sdk` sebagai *Custom Connector* agar asisten dapat terhubung lewat **Gemini, ChatGPT (GPT), Claude, Codex, dan Antigravity** sesuai hak akses akun ERP masing-masing (`ADR-019`, `ADR-020`, `ADR-021`).
- **Transport:** Mendukung **Remote Streamable HTTP (`POST /mcp` stateless, `405 Allow: POST` untuk `GET`/`HEAD`)** di server VPS (melalui proxy Nginx `/mcp` tanpa buffering) dan **Local `stdio`** wrapper (`apps/mcp`).
- **Keamanan, Dual-Mode Auth Per-Akun & Audit:**
  - **Mode 1 — Standard OAuth 2.1 (PKCE `S256` + Dynamic Client Registration):** Discovery metadata (`/.well-known/oauth-protected-resource`, `/.well-known/oauth-authorization-server`), `POST /oauth/register`, consent login NIM/session (`/oauth/authorize`), dan `/oauth/token` + `/oauth/revoke` untuk **Gemini, ChatGPT Web, dan Claude Web Connectors**.
  - **Mode 2 — Personal Bearer Token:** Asisten dengan jabatan berizin `mcp.access = ALLOWED` membuat dan mencabut token pribadinya di **Profil Saya (`/profil`)** tab `Koneksi MCP` untuk **Antigravity, Codex, Claude Desktop, dan `stdio` wrapper**.
  - Admin mengatur aturan `mcp.access` serta memantau/memaksa revoke seluruh token (baik `personal` maupun `oauth`) di `/settings` (`07-F2` & `15AF`).
  - Setiap request tool dievaluasi *real-time* terhadap `assistants.status === 'Aktif'`, `mcp.access === 'ALLOWED'`, `jabatan_permissions`, dan `proker_role_permissions`, mencatat `audit_logs` (`last_used_at` dicatat pada `POST /mcp`), dan memublikasikan topik invalidasi ke `RealtimeEventBus`.
- **Scope Tools (23 Atomic Tools — Tanpa Delete & ACC/Approve):**
  - **Read (15 tools: 1 konteks + 14 read):** `get_my_mcp_context`, `get_dashboard_summary` (mengecualikan jabatan `exclude_from_count` dari total asisten), `list_assistants` (mendukung `include_admin` sesuai `master.asisten_admin`, `sort_order` dinamis & `Onboarding` di bawah `ADR-022`), `list_jabatan` (terurut `sort_order` + `exclude_from_count`), `list_lab_divisions` (terurut `sort_order`), `list_prokers`, `list_proker_candidates` (mendukung `search` & `nims[]` + `missing_nims`), `list_proker_divisions`, `list_proker_members`, `get_proker_tasks`, `list_finance_summary`, `list_finance_transactions`, `list_assistant_dues`, `list_calendar_events`, `list_news`.
  - **Write Non-Destruktif (8 tools, mengikuti RBAC `/settings`):** `import_assistant_nims` (`1..100` NIM baru, idempoten), `create_proker_division` (satuan atau batch `divisions[]` `1..50`), `upsert_proker_member` (satuan atau batch `members[]` `1..100` dengan `assistant_id`/`nim`), `create_proker_task`, `submit_task_progress`, `create_finance_request`, `create_calendar_event`, `create_news_draft`.

### §2.7 Halaman Fallback Fitur Dalam Pengembangan (`/coming-soon`)
- Rute *standalone* **tanpa Sidebar dan tanpa Navbar** (`(standalone)` route group, sesuai Wireframe Kolom `14` / Frame `16`) menampilkan pesan *"Fitur Masih Dalam Pengembangan"* beserta tombol `Kembali` dan `← Kembali ke Dashboard`.
- Digunakan selama fase implementasi untuk menampung rute/fitur yang belum dibangun, masih dikerjakan di backend, atau sengaja ditunda (*non-urgent*).

---

## 3. Kebutuhan Non-Fungsional
- **Single Backend, 2 Frontends:** Backend API melayani Portal ERP Internal dan Web Profil Publik.
- **Real-DB E2E Gate:** Setiap milestone wajib memiliki `tests/e2e/mX-*.e2e-spec.ts` yang menguji database nyata, RBAC (`401`/`403`), dan validasi (`400`/`409`).
