# m12-proker-rbac-granular-all-divisions — Hardening RBAC Proker Granular (Panitia, Kanban, Progress 2-Lapisan, Calendar 2-Lapisan, Settings) & Opsi Default "Semua Divisi"

**Spec Reference:** `docs/build-spec.md` §2.4, §2.7; `docs/decisions.md` (`ADR-010`, `ADR-012`, `ADR-013`, `ADR-017`, `ADR-018`)  
**Status:** `done`  
**Created:** `2026-12-02`

---

## 1. Laporan Hasil QA Lokal (4 Akun & Proker Uji `Open Recruitment 2026 (QA)`)

Pengujian QA telah dijalankan secara lokal **tanpa mengubah kode aplikasi apa pun** terhadap stack lokal (`http://localhost:3000` Next.js, `http://localhost:4000` Hono API, dan PostgreSQL 18 lokal pada port `5433` dengan skema migrasi terkini) menggunakan salinan struktur **Open Recruitment 2026** dari production (`6` divisi: `Acara`, `Humas`, `Logistik`, `PDD`, `RnD CN`, `RnD IoT`; `28` anggota panitia; `5` task production + `2` task QA terarah pada divisi `RnD IoT` dan `Logistik` beserta `1` pengajuan progres `PENDING`).

### 1.1 Matriks Akun Uji & Baseline Konfigurasi RBAC Saat QA

| NIM | Nama | Jabatan Kepengurusan | `proker.manager` | `settings.access` | Role Proker (Oprec QA) | Divisi Proker |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `101010` | Admin | `Admin` | `ALLOWED` | `ALLOWED` | *(Bukan anggota panitia / `null`)* | `—` |
| `101012400063` | Adam Arfa | `Sekretaris Lab` | `ALLOWED` | `HIDDEN` | `Penanggung Jawab` *(via `lead_assistant_id`)* / `Inti` *(di `proker_members`)* | `—` |
| `101012400227` | Daffa Hilmi Al Ghazali Subrata | `Kepala Divisi` | **`ALLOWED`** | `HIDDEN` | `Kepala Divisi` | `RnD IoT` |
| `101012430032` | Fauzyyah Akifah Sofyan | `Staff Divisi` | `DENIED` | `HIDDEN` | `Staff Divisi` | `Logistik` |

Konfigurasi **`proker_role_permissions`** saat QA (sesuai tangkapan layar admin):
- `proker.panitia`: `PENANGGUNG_JAWAB = CRUD`, `INTI = CRUD`, `KEPALA_DIVISI = VIEW_ONLY`, `STAFF_DIVISI = VIEW_ONLY`
- `proker.kanban`: `PENANGGUNG_JAWAB = CREATE_AND_APPROVE`, `INTI = CREATE_AND_APPROVE`, `KEPALA_DIVISI = MANAGE_DIVISION_TASKS`, `STAFF_DIVISI = SUBMIT_PROGRESS`

### 1.2 Ringkasan Hasil Pengujian API & Browser per Akun

| Akun | `current_member_access` (API) | Task Terlihat di Kanban | `progress_by_division` | Temuan Utama di Browser & API |
| :--- | :--- | :--- | :--- | :--- |
| `101010` (`Admin`) | `proker_role: null`, semua `can_* = false`, kecuali `can_view_all_divisions: true` | `7/7` (5 divisi) | `6` divisi (`exposed_tasks_count` penuh) | `/settings` hanya punya 2 accordion (`Master Panitia` & `Task Kanban & ACC Progres`). Di Kanban tombol `+` tetap tampil (walau `can_create_task = false`), dan `PATCH /settings/info` mengembalikan **`200 OK`** via `proker.manager = ALLOWED`. |
| `101012400063` (`Inti / Lead`) | `proker_role: "Penanggung Jawab"`, semua `can_* = true` | `7/7` (5 divisi) | `6` divisi (`exposed_tasks_count` penuh) | Modal `15K` hanya menampilkan 6 divisi tanpa opsi bawaan **`Semua Divisi`**. Kartu berstatus `Menunggu ACC Progres` (`[QA] Cek Perlengkapan Ruangan & Konsumsi`) **kehilangan badge divisi `Logistik`** karena tertimpa pill merah. |
| `101012400227` (`Kepala Divisi · RnD IoT`) | `can_manage_panitia: false`, `can_create_task: true`, **`can_view_all_divisions: true`** | **`7/7` (bocor lintas 5 divisi!)** | `6` divisi (**semua `exposed_tasks_count` bocor penuh!**) | Melihat seluruh task divisi lain di Kanban & Calendar; `POST /progress-requests` ke task divisi `Acara` berhasil **`201 Created`**; modal `15K` menampilkan 6 divisi (baru ditolak `403` saat submit, banner error muncul di belakang modal); tombol `+ Tambah Panitia`, `Edit`, `Keluarkan` tetap muncul; tab `Settings` tampil & **`PATCH /settings/info` mengembalikan `200 OK`!** |
| `101012430032` (`Staff Divisi · Logistik`) | Semua `can_* = false` | `1/7` (`Logistik`) | `6` divisi (**semua card & `total_tasks` divisi lain bocor**, `2 / 7 Task Selesai`) | Tombol `+` pada **ketiga kolom Kanban** tetap tampil & membuka modal `15K` dengan 6 divisi (ditolak `403` saat submit, error di belakang modal); dropdown filter `"Semua Divisi"` tetap tampil di Kanban & Calendar; tombol `+ Tambah Panitia`, `Edit`, `Keluarkan` tetap tampil; tab `Settings` & tombol **`Delete Proker Permanen`** tetap tampil dan enabled; saat `STAFF_DIVISI` diubah ke `VIEW_ONLY`, `POST /progress-requests` tetap **`201 Created`**! |

### 1.3 Registri Bug Ditemukan (`BUG-M12-01` s/d `BUG-M12-11`)

| ID Bug | Severity | Akun Terdampak | Gejala di UI / Browser & Respons API Aktual | Root Cause (File & Baris) | Target Perbaikan (`M12`) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`BUG-M12-01`** | **High** | `Kepala Divisi`, `Staff Divisi` | Tombol `+ Tambah Panitia`, ikon `Edit` (Pencil), dan `Keluarkan` (UserX) pada `/proker/[id]/panitia` **tetap tampil dan dapat diklik** meskipun `proker.panitia = VIEW_ONLY` (`can_manage_panitia = false`). Modal `15M` terbuka; `POST /members` ditolak `403`. | `apps/erp/src/app/(portal)/proker/[id]/panitia/page.tsx` baris `345–352` (`+ Tambah Panitia` tidak memeriksa `canManagePanitia`) & baris `443–462` (kolom `Aksi` `Edit`/`Keluarkan` selalu dirender). | Sembunyikan tombol `+ Tambah Panitia` berdasarkan `can_add_panitia`, sembunyikan kolom/tombol `Edit` & `Keluarkan` jika `!can_manage_panitia`, dan pisahkan aturan `proker.panitia.add` vs `proker.panitia` di backend & UI. |
| **`BUG-M12-02`** | **Critical** | `Kepala Divisi` (`101012400227`) | Kadiv `RnD IoT` mendapat `can_view_all_divisions: true`, sehingga melihat **seluruh 7 task** lintas divisi (`Acara`, `Humas`, `PDD`, `Logistik`) di Kanban, Progress (`exposed_tasks_count` penuh), dan Calendar, bahkan berhasil **`201 Created`** saat `POST /progress-requests` pada task divisi `Acara`. | `apps/api/src/routes/prokers.routes.ts` baris `110–112`: `canViewAllDivisions = kanbanAccess === 'CREATE_AND_APPROVE' \|\| auth.permissions['proker.manager'] === 'ALLOWED'`. Karena Jabatan `Kepala Divisi` memiliki `proker.manager = ALLOWED`, izin penyediaan proker bocor menjadi izin lintas-divisi di dalam proker. | Hapus ketergantungan `proker.manager` dari `resolveMemberAccess` bagi anggota panitia! Ganti dengan rule eksplisit `proker.kanban.visibility`, `proker.progress.visibility`, dan `proker.calendar.visibility` (`ALL_DIVISIONS` vs `OWN_DIVISION` vs `HIDDEN`). |
| **`BUG-M12-03`** | **Medium** | `Kepala Divisi`, `Staff Divisi` | Saat `+` kolom diklik, modal `15K` (*Tambah Task Kanban*) menampilkan **seluruh 6 divisi** pada dropdown `Divisi *`. Ketika Kadiv mencoba submit ke `Acara`, API menolak `403 FORBIDDEN_DIVISION`, tetapi **modal tidak menampilkan error** — banner error merah muncul di belakang modal pada kanvas board. | `apps/erp/src/app/(portal)/proker/[id]/page.tsx` baris `825–836` merender seluruh `detail.divisions` tanpa filter; baris `276–279` menulis error ke state `feedback` di halaman belakang modal, bukan state error di dalam `SoftModal`. | Jika `can_create_task` terbatas ke divisi sendiri (`MANAGE_DIVISION_TASKS`), kunci/filter pilihan divisi pada `15K` ke divisi user (kecuali diberi izin `Semua Divisi`). Tampilkan banner error inline di dalam `SoftModal`. |
| **`BUG-M12-04`** | **High** | `Staff Divisi`, `Admin` (non-member) | Ikon `+` tambah task pada **ketiga header kolom Kanban** (`Pending`, `On Progress`, `Done`) tetap tampil dan membuka modal `15K` untuk `Staff Divisi` (`SUBMIT_PROGRESS` maupun `VIEW_ONLY`) serta `Admin` non-member (`can_create_task: false`). Submit ditolak `403`. | `apps/erp/src/app/(portal)/proker/[id]/page.tsx` baris `619–628`: kondisi render tombol `+` hanya memeriksa `{!isPaused ? ... : null}` tanpa memeriksa `detail?.current_member_access.can_create_task`. | Render tombol `+` header kolom **hanya jika** `!isPaused && detail?.current_member_access.can_create_task`. |
| **`BUG-M12-05`** | **Critical** | `Staff Divisi` (saat `VIEW_ONLY`) | Ketika `STAFF_DIVISI` diset `proker.kanban = VIEW_ONLY` di `/settings`, API `POST /:id/tasks/:taskId/progress-requests` **tetap mengembalikan `201 Created`**, dan tombol `Ajukan Status` di Modal `15G` tetap tampil. | `apps/api/src/routes/prokers.routes.ts` baris `1218–1226` hanya memeriksa `if (!access.effectiveDisplayRole)` dan tidak pernah memeriksa apakah `kanbanAccess !== 'VIEW_ONLY'`. `apps/erp/src/app/(portal)/proker/[id]/page.tsx` baris `948–961` merender tombol `Ajukan Status` tanpa memeriksa `can_submit_progress`. | Tambahkan flag `can_submit_progress` (`kanbanAccess !== 'VIEW_ONLY' && kanbanAccess !== null`) dan tegakkan `403 FORBIDDEN` di `POST /:id/tasks/:taskId/progress-requests` maupun di UI Modal `15G`. |
| **`BUG-M12-06`** | **Critical** | `Kepala Divisi`, `Staff Divisi` | Tab `Settings` tampil di `ProkerSubnav` dan halaman `/proker/[id]/settings` merender penuh form edit info, divisi, status, dan tombol **`Delete Proker Permanen`** untuk Kadiv dan Staff. Lebih fatal lagi, Kadiv mendapat **`200 OK`** saat memanggil `PATCH /api/prokers/:id/settings/info` (eskalasi hak akses mengubah/pause/delete proker!). | 1. `apps/erp/src/components/proker/proker-subnav.tsx` baris `85–95` selalu merender 4 tab tanpa RBAC.<br>2. `apps/erp/src/app/(portal)/proker/[id]/settings/page.tsx` tidak memproteksi form atau mode read-only.<br>3. `apps/api/src/routes/prokers.routes.ts` baris `1620–1623`, `1687–1690`, `1755–1758` mengizinkan mutasi settings bila `auth.permissions['proker.manager'] === 'ALLOWED'`. | Tambah rule `proker.settings` (`CRUD` / `VIEW_ONLY` / `HIDDEN`). Sembunyikan tab `Settings` jika `HIDDEN`, jadikan read-only jika `VIEW_ONLY`, dan hapus bypass `proker.manager` dari endpoint settings bagi anggota panitia di `prokers.routes.ts`. |
| **`BUG-M12-07`** | **Medium** | `Staff Divisi`, `Kepala Divisi` (saat `OWN_DIVISION`) | Dropdown filter **`Semua Divisi`** (`Filter Divisi Kanban` & `Filter Divisi Kalender`) tetap tampil meskipun akun dibatasi hanya melihat divisinya sendiri (`1` divisi). | `apps/erp/src/app/(portal)/proker/[id]/page.tsx` baris `499–511` & `apps/erp/src/app/(portal)/proker/[id]/calendar/page.tsx` baris `208–220` selalu merender `<select>` untuk semua role. | Sembunyikan dropdown filter divisi saat `visibility === 'OWN_DIVISION'` (kecuali terdapat task `"Semua Divisi"`, cukup tampilkan pill/filter ringkas `"Divisi Saya"` / `"Semua Divisi"` bila relevan — atau sembunyikan dropdown multi-divisi sepenuhnya sesuai rule visibilitas). |
| **`BUG-M12-08`** | **High** | `Staff Divisi`, `Kepala Divisi` (saat `OWN_DIVISION`) | Halaman `/proker/[id]/progress` menampilkan **seluruh 6 kartu ringkasan divisi** (`Acara`, `Humas`, `Logistik`, `PDD`, `RnD CN`, `RnD IoT`), jumlah task, persentase selesai, nama ketua divisi, jumlah pending ACC, dan total keseluruhan (`2 / 7 Task Selesai`) kepada Staff. | `apps/api/src/routes/prokers.routes.ts` baris `619–658` memetakan seluruh `divisions` ke `progress_by_division` dan hanya mengosongkan array `tasks` (`tasks: canSeeDivTasks ? ... : []`), tetap membocorkan metrik divisi lain ke API & UI `progress/page.tsx`. | Filter `progress_by_division` di backend berdasarkan `proker.progress.visibility` (`ALL_DIVISIONS` vs `OWN_DIVISION` vs `HIDDEN`), dan hitung ringkasan overall sesuai cakupan yang diizinkan. |
| **`BUG-M12-09`** | **Medium** | Semua role | Kartu Kanban yang memiliki pengajuan progres `PENDING` menampilkan pill merah **`Menunggu ACC Progres`** dengan **menghilangkan/menggantikan badge divisi** (contoh: badge `Logistik` hilang pada kartu `[QA] Cek Perlengkapan Ruangan & Konsumsi`). | `apps/erp/src/app/(portal)/proker/[id]/page.tsx` baris `671–686`: menggunakan ternary `hasPendingReq ? (<Menunggu ACC>) : task.division ? (<Badge Divisi>) : null`. | Selalu tampilkan **Badge Divisi** (termasuk badge **`Semua Divisi`**) pada kartu Kanban; letakkan pill `Menunggu ACC Progres` berdampingan (atau di baris badge terpisah) tanpa menimpa badge divisi. |
| **`BUG-M12-10`** | **Medium** | `Inti`, `Penanggung Jawab`, seluruh panitia | Belum ada opsi bawaan **`Semua Divisi`** saat input jobdesk di Modal `15K` (admin/inti terpaksa membuat divisi manual bernama `"Semua Divisi"` di Settings Proker). Belum ada mekanisme apakah jobdesk `"Semua Divisi"` bisa diajukan ACC atau bersifat *View Only* (reminder). | `apps/api/src/db/schema.ts` baris `278–280` mewajibkan `proker_tasks.target_division_id NOT NULL REFERENCES proker_divisions(id)`; `CreateProkerTaskInputSchema` mewajibkan UUID divisi. | Tambah kolom `is_all_divisions` (dan nullable `target_division_id`) di `proker_tasks`, sediakan opsi bawaan `Semua Divisi` di Modal `15K`, serta aturan `/settings` `proker.kanban.all_divisions_task`. |
| **`BUG-M12-11`** | **High** | `Admin` / konfigurasi `/settings` | Halaman `/settings` → `Panitia & Kanban` hanya memiliki 2 aturan (`proker.panitia` dan `proker.kanban`). Tidak ada aturan terpisah untuk `+ Tambah Panitia`, visibilitas Kanban, task `Semua Divisi`, `Progress` (2 lapisan), `Calendar` Proker (2 lapisan), maupun `Settings` Proker. Selain itu `/api/prokers/candidates` mengembalikan `200` ke Staff/Kadiv yang `proker.panitia = VIEW_ONLY` karena `master.asisten = VIEW_ONLY`. | `packages/shared/src/rbac.ts` (`PROKER_RULE_KEYS` hanya 2 key), `apps/erp/src/app/(portal)/settings/page.tsx` baris `1257–1393`, dan `apps/api/src/routes/prokers.routes.ts` baris `423–462`. | Perluas `PROKER_RULE_KEYS` menjadi **10 rule keys** dalam **5 kategori** dinamis di `/settings`, dan sinkronkan guard `/candidates`. |

---

## 2. Arsitektur Hak Akses Dinamis Proker di `/settings` (Zero Hardcoding)

Seluruh penentuan boleh/tidaknya suatu role mengakses fitur proker **tidak boleh di-hardcode** di komponen maupun handler. Semua aturan dikelola Admin melalui `/settings` (`Program Kerja` → `Panitia, Kanban & Fitur Proker`) yang tersimpan di tabel `proker_role_permissions`.

### 2.1 Pemisahan Tegas `Jabatan` (`proker.manager`) vs `Role Proker`
1. **Jabatan `proker.manager` (`ALLOWED` | `DENIED`)** hanya mengatur hak level-organisasi untuk:
   - Menyediakan slot proker baru (`POST /api/prokers/slots` — Modal `15Q`) dan menunjuk Ketua Pelaksana.
   - **Bukan** pengambilalihan otomatis izin di dalam sebuah proker bagi anggota panitia!
2. **Evaluasi Akses di Dalam Proker (`/proker/[id]/*`)**:
   - **Jika pengguna adalah anggota panitia** (`proker_members` atau `lead_assistant_id`): seluruh hak akses di dalam proker (`Panitia`, `Kanban`, `Progress`, `Calendar`, `Settings`) dievaluasi **100% dari `proker_role_permissions`** sesuai `Role Proker`-nya (`Penanggung Jawab` jika `lead_assistant_id` atau `proker_role = 'Penanggung Jawab'`, `Inti`, `Kepala Divisi`, atau `Staff Divisi`). Nilai `proker.manager` **tidak boleh** membocorkan visibilitas lintas divisi maupun mengeskalasi izin edit `Settings` Proker!
   - **Jika pengguna BUKAN anggota panitia** (`proker_role === null`, misalnya akun sistem `Admin` `101010`): akses bersifat **Read-Only Oversight** bila Jabatan memiliki `settings.access === 'ALLOWED'` atau `proker.manager === 'ALLOWED'` (dapat melihat Kanban/Progress/Calendar/Panitia secara *view-only*, tanpa tombol mutasi seperti `+ Tambah Task`, `+ Tambah Panitia`, atau mutasi destruktif, kecuali konfigurasi pengawasan admin eksplisit — di mana `Settings` Proker `DELETE`/`Edit` dapat dibatasi khusus `Admin` sistem/`settings.access = ALLOWED` atau `Penanggung Jawab` sesuai aturan). *Catatan implementasi:* untuk `Admin` sistem (`is_system = true` / `settings.access = 'ALLOWED'`), izinkan `Settings` Proker darurat (`CRUD`) jika tidak ada role panitia, sedangkan tombol `+` Kanban tetap tidak muncul bila tidak memiliki role di proker tersebut.

### 2.2 Daftar Lengkap 10 `PROKER_RULE_KEYS` (5 Kategori di `/settings`)

| Kategori UI di `/settings` | `rule_key` | Opsi `access_level` (Label UI Bahasa Indonesia) | Makna Penegakan (UI & Backend API) |
| :--- | :--- | :--- | :--- |
| **1. Panitia** (`/proker/[id]/panitia`) | `proker.panitia` | - `CRUD` — **CRUD Penuh (Edit & Keluarkan)**<br>- `VIEW_ONLY` — **Lihat Saja (View Only)**<br>- `HIDDEN` — **Tidak Diizinkan (Sembunyikan Tab)** | Mengontrol visibilitas tab `Panitia` di `ProkerSubnav`, akses `GET` daftar panitia (bila `HIDDEN` → redirect/403), serta tampil & aktifnya aksi `Edit` (`15M`) dan `Keluarkan` (`15N`) per baris. |
| **1. Panitia (Tombol Tambah)** | `proker.panitia.add` | - `ALLOWED` — **Diizinkan (+ Tambah Panitia)**<br>- `DENIED` — **Tidak Diizinkan** | Mengontrol khusus tombol **`+ Tambah Panitia`** di halaman `/panitia` dan endpoint `POST /api/prokers/:id/members` saat menambahkan anggota baru (atau seluruh upsert jika tidak memiliki `proker.panitia = CRUD`). |
| **2. Kanban — Visibilitas** (`/proker/[id]`) | `proker.kanban.visibility` | - `ALL_DIVISIONS` — **Lihat Semua Divisi**<br>- `OWN_DIVISION` — **Hanya Divisi Sendiri (+ Semua Divisi)**<br>- `HIDDEN` — **Tidak Diizinkan (Sembunyikan Board)** | Mengontrol task yang dikembalikan API pada `tasks` dan tampil/tidaknya dropdown filter **`Semua Divisi`** di Kanban. Bila `OWN_DIVISION`, API hanya mengirim task divisinya sendiri (+ task `is_all_divisions = true`) dan UI **menyembunyikan** dropdown filter divisi. |
| **2. Kanban — Aksi Task & ACC** | `proker.kanban` | - `CREATE_AND_APPROVE` — **Buat Task (Semua Divisi) & ACC Progres**<br>- `MANAGE_DIVISION_TASKS` — **Kelola Task Divisi Sendiri & ACC**<br>- `SUBMIT_PROGRESS` — **Ajukan Perubahan Status Saja**<br>- `VIEW_ONLY` — **Lihat Saja (Tanpa Aksi)** | Mengontrol: (a) tampil & izin tombol `+` tambah task di header kolom (`CREATE_AND_APPROVE` / `MANAGE_DIVISION_TASKS`), (b) pilihan target divisi pada Modal `15K` (semua divisi vs hanya divisi sendiri), (c) ubah status langsung & ACC progres, (d) `Hide` / `Delete` task, dan (e) tombol & endpoint `Ajukan Status` (`VIEW_ONLY` → **403** dan tombol disembunyikan!). |
| **2. Kanban — Jobdesk "Semua Divisi"** | `proker.kanban.all_divisions_task` | - `MANAGE_AND_ACC` — **Kelola & ACC Task Semua Divisi**<br>- `SUBMIT_PROGRESS` — **Bisa Ajukan Perubahan Status / ACC**<br>- `VIEW_ONLY` — **View Only (Reminder Saja)** | Mengatur perlakuan khusus terhadap task berstatus **`is_all_divisions = true`**: siapa yang berhak membuat/ACC/kelola langsung (`MANAGE_AND_ACC`), siapa yang boleh mengajukan perubahan status untuk meminta ACC (`SUBMIT_PROGRESS`), dan siapa yang hanya melihatnya sebagai **Reminder / View Only** (`VIEW_ONLY`). |
| **3. Progress Jobdesk — Lapisan 1 (Visibilitas)** | `proker.progress.visibility` | - `ALL_DIVISIONS` — **Lihat Semua Divisi**<br>- `OWN_DIVISION` — **Hanya Divisi Sendiri**<br>- `HIDDEN` — **Tidak Diizinkan (Sembunyikan Tab)** | Mengontrol visibilitas tab `Progress` di `ProkerSubnav` dan cakupan kartu divisi pada `progress_by_division`. Bila `OWN_DIVISION`, API hanya mengirim kartu divisi milik user (plus ringkasan `Semua Divisi` jika ada) dan menghitung total progres sesuai cakupan yang diizinkan, tanpa membocorkan statistik divisi lain! |
| **3. Progress Jobdesk — Lapisan 2 (Hak Kelola)** | `proker.progress.manage` | - `MANAGE` — **Kelola & ACC dari Ringkasan Progress**<br>- `VIEW_ONLY` — **Lihat Saja (View Only)** | Mengontrol apakah di dalam modal *Ringkasan Task Divisi* (`15C-R`) → *Detail Task* (`15G`) di halaman `/progress`, role tersebut dapat melakukan aksi kelola/ACC/ubah status langsung (`MANAGE`), atau hanya membaca detail progres (`VIEW_ONLY`). |
| **4. Calendar Proker — Lapisan 1 (Visibilitas)** | `proker.calendar.visibility` | - `ALL_DIVISIONS` — **Lihat Semua Divisi**<br>- `OWN_DIVISION` — **Hanya Divisi Sendiri (+ Semua Divisi)**<br>- `HIDDEN` — **Tidak Diizinkan (Sembunyikan Tab)** | Mengontrol visibilitas tab `Calendar` di `ProkerSubnav`, filter task agenda kalender proker yang dikirim API (`/prokers/:id/calendar` atau `calendar_tasks`), dan tampil/tidaknya dropdown filter **`Semua Divisi`** di halaman `/calendar`. |
| **4. Calendar Proker — Lapisan 2 (Hak Kelola)** | `proker.calendar.manage` | - `MANAGE` — **Kelola Agenda / Tenggat Task**<br>- `VIEW_ONLY` — **Lihat Saja (View Only)** | Mengontrol hak membuat/mengubah tenggat waktu (`due_date`) task langsung dari halaman `/proker/[id]/calendar` (`MANAGE` membuka tombol tambah/edit tenggat dalam lingkup divisinya sesuai `proker.kanban`, sedangkan `VIEW_ONLY` hanya melihat agenda). |
| **5. Settings Proker** (`/proker/[id]/settings`) | `proker.settings` | - `CRUD` — **Kelola Penuh (Info, Divisi, Status & Hapus)**<br>- `VIEW_ONLY` — **Lihat Saja (Read-Only)**<br>- `HIDDEN` — **Tidak Diizinkan (Sembunyikan Tab)** | Mengontrol visibilitas tab `Settings` di `ProkerSubnav`, akses halaman `/proker/[id]/settings` (bila `HIDDEN` → tampilkan state terlarang / redirect, bila `VIEW_ONLY` → seluruh input & tombol simpan/tambah divisi/hapus dinonaktifkan/disembunyikan), dan penegakan `403` pada `PATCH /settings/info`, `PATCH /settings/status`, `POST /divisions`, serta `DELETE /prokers/:id`. |

### 2.3 Matriks Default Seed (`DEFAULT_PROKER_ROLE_PERMISSIONS`)

Nilai awal berikut di-seed ke `proker_role_permissions` (sehingga langsung menyinkronkan konfigurasi existing sekaligus memperbaiki bug QA, dan **sepenuhnya dapat diubah kapan saja oleh Admin di `/settings`**):

| `rule_key` | `PENANGGUNG_JAWAB` | `INTI` | `KEPALA_DIVISI` | `STAFF_DIVISI` |
| :--- | :--- | :--- | :--- | :--- |
| `proker.panitia` | `CRUD` | `CRUD` | `VIEW_ONLY` | `VIEW_ONLY` |
| `proker.panitia.add` | `ALLOWED` | `ALLOWED` | `DENIED` | `DENIED` |
| `proker.kanban.visibility` | `ALL_DIVISIONS` | `ALL_DIVISIONS` | `OWN_DIVISION` | `OWN_DIVISION` |
| `proker.kanban` | `CREATE_AND_APPROVE` | `CREATE_AND_APPROVE` | `MANAGE_DIVISION_TASKS` | `SUBMIT_PROGRESS` |
| `proker.kanban.all_divisions_task` | `MANAGE_AND_ACC` | `MANAGE_AND_ACC` | `SUBMIT_PROGRESS` | `VIEW_ONLY` |
| `proker.progress.visibility` | `ALL_DIVISIONS` | `ALL_DIVISIONS` | `OWN_DIVISION` | `OWN_DIVISION` |
| `proker.progress.manage` | `MANAGE` | `MANAGE` | `MANAGE` | `VIEW_ONLY` |
| `proker.calendar.visibility` | `ALL_DIVISIONS` | `ALL_DIVISIONS` | `OWN_DIVISION` | `OWN_DIVISION` |
| `proker.calendar.manage` | `MANAGE` | `MANAGE` | `MANAGE` | `VIEW_ONLY` |
| `proker.settings` | `CRUD` | `CRUD` | `HIDDEN` | `HIDDEN` |

---

## 3. Desain Fitur Default `"Semua Divisi"` & Badge Divisi Persisten di Kanban

### 3.1 Skema Database (`proker_tasks`) — Tanpa Baris Palsu di `proker_divisions`
- Agar `"Semua Divisi"` tersedia otomatis (*by default*) di setiap proker tanpa mengharuskan Admin/Ketua menambahkan divisi manual bernama `"Semua Divisi"` di Settings Proker:
  - Tambahkan kolom `is_all_divisions BOOLEAN NOT NULL DEFAULT FALSE` pada tabel `proker_tasks`.
  - Ubah `proker_tasks.target_division_id` menjadi **nullable** (`DROP NOT NULL`), tetap mereferensikan `proker_divisions(id) ON DELETE CASCADE`.
  - Tambahkan constraint `CHECK`:
    ```sql
    (is_all_divisions = TRUE AND target_division_id IS NULL)
    OR
    (is_all_divisions = FALSE AND target_division_id IS NOT NULL)
    ```
- **Dampak pada `proker_divisions` & `proker_members`:** Tabel `proker_divisions` tetap bersih hanya berisi divisi kepanitiaan nyata (mis. `Acara`, `Humas`, `Logistik`, `PDD`, `RnD CN`, `RnD IoT`), dan daftar badge di `/proker/[id]/settings` maupun filter dropdown di `/panitia` tidak tercemar entri palsu `"Semua Divisi"`.

### 3.2 Perilaku API & UI untuk Task `"Semua Divisi"`
1. **Input Task di Modal `15K` (`Tambah Task Kanban`):**
   - Bagi role dengan hak membuat task lintas-divisi (`proker.kanban === 'CREATE_AND_APPROVE'`) atau yang berhak membuat task `"Semua Divisi"` (`proker.kanban.all_divisions_task === 'MANAGE_AND_ACC'`), opsi pertama pada dropdown `Divisi *` otomatis menampilkan **`Semua Divisi`** (`value="ALL_DIVISIONS"`), diikuti daftar `proker_divisions` proker tersebut.
   - Bagi role yang hanya mengelola divisi sendiri (`proker.kanban === 'MANAGE_DIVISION_TASKS'`) dan `all_divisions_task !== 'MANAGE_AND_ACC'`, dropdown `Divisi *` hanya menampilkan divisinya sendiri (atau auto-terkunci ke divisinya sendiri), sehingga tidak bisa membuat task untuk divisi lain maupun `"Semua Divisi"`.
   - `CreateProkerTaskInputSchema` menerima `target_division_id: z.string().uuid().nullable().optional()` dan `is_all_divisions: z.boolean().optional()` (atau sentinel `'ALL_DIVISIONS'` yang dinormalisasi menjadi `{ is_all_divisions: true, target_division_id: null }`).
2. **Badge / Label Divisi Persisten di Kartu Kanban (`10B`) & Modal Detail (`15G`):**
   - Setiap kartu Kanban **wajib selalu menampilkan badge divisi** (atau badge khusus **`Semua Divisi`** dengan warna netral slate/indigo yang kontras, mis. `#475569` / `#F1F5F9`).
   - Jika task memiliki pengajuan status `PENDING`, badge **`Menunggu ACC Progres`** ditampilkan **berdampingan** dengan badge divisi (tidak pernah menggantikan/menyembunyikan badge divisi!).
3. **Sifat Aksi Task `"Semua Divisi"` Berdasarkan `proker.kanban.all_divisions_task`:**
   - Jika `MANAGE_AND_ACC`: dapat mengubah status langsung, ACC progres, hide, dan delete task `"Semua Divisi"`.
   - Jika `SUBMIT_PROGRESS`: muncul tombol `Ajukan Status` (dapat meminta ACC tugas `"Semua Divisi"`).
   - Jika `VIEW_ONLY`: task `"Semua Divisi"` tetap tampil sebagai **Reminder / View Only** di Kanban & Calendar milik panitia; tombol `Ajukan Status`, `ACC ke Done`, `Hide`, dan `Delete` disembunyikan, dan di Modal `15G` tampil keterangan informatif *"Tugas Semua Divisi — Mode Reminder (View Only)"*, serta API menolak `POST /progress-requests` maupun mutasi status dengan `403 FORBIDDEN`.
4. **Representasi di Halaman `Progress` (`/proker/[id]/progress`) & `Calendar` (`/proker/[id]/calendar`):**
   - Di `/progress`, jika terdapat minimal 1 task `is_all_divisions = true` yang tidak di-hide, tampilkan 1 kartu ringkasan tambahan berlabel **`Semua Divisi (Lintas Panitia)`** (atau ikut terhitung pada bar *Progres Keseluruhan*, terpisah dari metrik divisi spesifik) agar persentase keseluruhan tetap konsisten.
   - Di `/calendar`, task `is_all_divisions = true` tampil pada tanggal tenggatnya dengan badge **`Semua Divisi`** untuk seluruh role yang `proker.calendar.visibility !== 'HIDDEN'`.
5. **UX Error Inline pada Modal (`15K`, `15M`, dll.):**
   - Semua error validasi/otorisasi saat submit di dalam `SoftModal` wajib ditampilkan sebagai alert merah **di dalam body modal**, bukan hanya di kanvas halaman belakang modal.

---

## 4. Acceptance Criteria, Vertical Slices (`M12a`–`M12e`), Schema, API & UI Scope, dan E2E

### 4.1 Acceptance Criteria
- [x] **Zero Hardcoded Proker Permissions:** Seluruh 10 aturan proker di `/settings` → `Program Kerja` → `Panitia & Kanban` (`proker.panitia`, `proker.panitia.add`, `proker.kanban.visibility`, `proker.kanban`, `proker.kanban.all_divisions_task`, `proker.progress.visibility`, `proker.progress.manage`, `proker.calendar.visibility`, `proker.calendar.manage`, `proker.settings`) dapat diubah secara dinamis oleh Admin dan langsung berlaku real-time (via PostgreSQL + `RealtimeEventBus`).
- [x] **Eliminasi Kebocoran `proker.manager`:** Jabatan `Kepala Divisi` yang memiliki `proker.manager = ALLOWED` tidak lagi membocorkan visibilitas jobdesk lintas divisi maupun izin mengubah/menghapus `Settings` Proker ketika berperan sebagai `Kepala Divisi` di dalam suatu proker.
- [x] **Penegakan Ketat UI & API pada 5 Halaman Proker:**
  - `Panitia`: `+ Tambah Panitia` mengikuti `proker.panitia.add`; aksi `Edit`/`Keluarkan` mengikuti `proker.panitia === 'CRUD'`; tab disembunyikan jika `HIDDEN`.
  - `Kanban`: `+` header kolom hanya muncul jika `can_create_task`; dropdown `"Semua Divisi"` filter disembunyikan jika `visibility === 'OWN_DIVISION'`; `VIEW_ONLY` menolak `POST /progress-requests` (`403`) dan menyembunyikan `Ajukan Status`.
  - `Progress`: 2 lapisan (Visibilitas `ALL_DIVISIONS`/`OWN_DIVISION`/`HIDDEN` + Hak Kelola `MANAGE`/`VIEW_ONLY`) ditegakkan baik pada payload API `progress_by_division` maupun UI.
  - `Calendar`: 2 lapisan (Visibilitas `ALL_DIVISIONS`/`OWN_DIVISION`/`HIDDEN` + Hak Kelola `MANAGE`/`VIEW_ONLY`) ditegakkan pada data agenda, filter divisi, dan aksi edit tenggat.
  - `Settings` Proker: Tab disembunyikan jika `HIDDEN`, read-only jika `VIEW_ONLY`, dan mutasi API menolak `403` jika bukan `CRUD`.
- [x] **Opsi Default `"Semua Divisi"` & Badge Divisi Persisten:** Setiap proker memiliki opsi `"Semua Divisi"` secara bawaan di Modal `15K`, kartu Kanban selalu menampilkan badge divisi meskipun berstatus `Menunggu ACC Progres`, dan mode `View Only (Reminder)` vs `Bisa Ajukan ACC` berfungsi sesuai konfigurasi `/settings`.
- [x] **Quality Gate & Real-DB QA:** `lint`, `typecheck`, `build`, `tests/e2e/m12-proker-rbac-granular-all-divisions.e2e-spec.ts` + seluruh suite E2E `m0`–`m10` lulus pada PostgreSQL nyata, dan Browser Visual QA menggunakan 4 akun uji (`101010`, `101012400063`, `101012400227`, `101012430032`) lulus tanpa `[OPEN]` di `docs/screens/problems.txt`.

### 4.2 Slices (`M12a`–`M12e`)

| Slice | Scope | Status |
| :--- | :--- | :--- |
| **`M12a`** | **Shared Contracts, Schema Migration & Settings RBAC Seed:** Perbarui `PROKER_RULE_KEYS` (10 keys) & `PROKER_ACCESS_LEVELS` di `packages/shared/src/rbac.ts` + `index.ts`; tambah `is_all_divisions` & nullable `target_division_id` + CHECK constraint pada `proker_tasks` (`schema.ts` & `db/index.ts`); backfill 10 default rules ke `proker_role_permissions` & validasi kombinasi `(rule_key, access_level)` pada `PUT /api/settings/rbac/proker-role`. | `done` |
| **`M12b`** | **Backend Proker RBAC Engine & `"Semua Divisi"` Enforcement:** Rewrite `resolveMemberAccess` di `apps/api/src/routes/prokers.routes.ts` (hapus leak `proker.manager`, pisahkan member vs non-member oversight, kembalikan `current_member_access` lengkap untuk 5 modul); terapkan guard server-side pada Panitia (`add` vs `CRUD`), Kanban (`visibility`, `create`, `progress-requests` `VIEW_ONLY` -> `403`, `all_divisions_task`), Progress (filter `progress_by_division`), Calendar (`calendar_tasks` + reschedule endpoint bila `calendar.manage = MANAGE`), Settings Proker, dan `/candidates`. | `done` |
| **`M12c`** | **Frontend `/settings` UI Upgrade (`07-D`):** Perbarui `apps/erp/src/app/(portal)/settings/page.tsx` bagian `Program Kerja — Role Proker` menjadi 5 kelompok / 10 accordion rule interaktif (Panitia + Tambah Panitia, Kanban Visibilitas + Aksi + Jobdesk Semua Divisi, Progress 2 Lapisan, Calendar 2 Lapisan, Settings Proker) dengan semantik warna label yang jelas. | `done` |
| **`M12d`** | **Frontend Proker UI Enforcement, `"Semua Divisi"` & Badge Divisi:** Perbarui `ProkerSubnav` (sembunyikan tab `HIDDEN`), `/proker/[id]` (sembunyikan `+` jika `!can_create_task`, sembunyikan dropdown `"Semua Divisi"` jika `OWN_DIVISION`, opsi bawaan `Semua Divisi` & filter target divisi di `15K`, badge divisi persisten di samping `Menunggu ACC Progres`, reminder state di `15G`, error inline di modal), `/panitia`, `/progress`, `/calendar` (2-layer + reschedule), dan `/settings` (read-only/hidden guard). | `done` |
| **`M12e`** | **Real-DB E2E Suite, 4-Account Browser QA & ADR Sync:** Buat `tests/e2e/m12-proker-rbac-granular-all-divisions.e2e-spec.ts`, jalankan penuh `lint` + `typecheck` + `build` + `test:e2e`, verifikasi browser dengan 4 akun uji di lokal, dan catat keputusan arsitektur (`ADR-023`) di `docs/decisions.md`. | `done` |

### 4.3 Schema Changes
- **`proker_tasks` (`apps/api/src/db/schema.ts` & `apps/api/src/db/index.ts`):**
  - `target_division_id`: `uuid('target_division_id').references(() => prokerDivisions.id, { onDelete: 'cascade' })` *(nullable)*
  - `is_all_divisions`: `boolean('is_all_divisions').default(false).notNull()`
  - `CHECK ((is_all_divisions = TRUE AND target_division_id IS NULL) OR (is_all_divisions = FALSE AND target_division_id IS NOT NULL))`
- **`proker_role_permissions` (`apps/api/src/db/index.ts`):**
  - Backfill idempoten (`ON CONFLICT DO NOTHING`) untuk 8 rule key baru pada 4 `ProkerRole` agar database existing langsung terisi tanpa menimpa pengaturan admin yang sudah ada pada `proker.panitia` dan `proker.kanban`.

### 4.4 API & UI Scope
- **Shared (`packages/shared`):**
  - `PROKER_RULE_KEYS` (10 keys), `PROKER_ACCESS_LEVELS`, peta validasi `PROKER_RULE_ALLOWED_LEVELS` per `rule_key`, `CreateProkerTaskInputSchema` (dukung `is_all_divisions` / `'ALL_DIVISIONS'`), serta `UpdateTaskDueDateInputSchema` untuk fitur kelola agenda di Calendar Proker (`proker.calendar.manage = MANAGE`).
- **API (`apps/api/src/routes/prokers.routes.ts`, `settings.routes.ts`, `dashboard.routes.ts`):**
  - `PUT /api/settings/rbac/proker-role`: validasi bahwa `access_level` sesuai `rule_key`-nya (`400` jika tidak cocok).
  - `GET /api/prokers/:id`: mengembalikan `tasks` (terfilter oleh `kanban.visibility`), `calendar_tasks` (terfilter oleh `calendar.visibility`), `progress_by_division` (terfilter oleh `progress.visibility` + ringkasan `Semua Divisi` jika ada), dan `current_member_access` lengkap (`can_view_panitia`, `can_manage_panitia`, `can_add_panitia`, `can_view_kanban`, `can_view_all_divisions_kanban`, `can_create_task`, `allowed_task_division_ids`, `can_create_all_divisions_task`, `can_submit_progress`, `can_submit_all_divisions_task`, `can_manage_all_divisions_task`, `can_view_progress`, `can_view_all_divisions_progress`, `can_manage_progress`, `can_view_calendar`, `can_view_all_divisions_calendar`, `can_manage_calendar`, `can_view_settings`, `can_manage_settings`).
  - `PATCH /api/prokers/:id/tasks/:taskId/due-date`: endpoint baru untuk `proker.calendar.manage = MANAGE` (tetap tunduk pada lingkup divisi & `PAUSED` guard).
  - `GET /api/prokers/candidates`: hanya diizinkan untuk `proker.manager === 'ALLOWED'` atau anggota proker yang memiliki `can_add_panitia` / `can_manage_panitia`.
- **UI (`apps/erp`):**
  - `/settings` (`07-D`)
  - `components/proker/proker-subnav.tsx`
  - `/proker/[id]` (Kanban + Modals `15K`, `15G`, `15B-A/B`, `15L`)
  - `/proker/[id]/panitia` (`10C`, `15M`, `15N`)
  - `/proker/[id]/progress` (`10D`, `15C-R`, `15G`)
  - `/proker/[id]/calendar` (`10E`, `15G` + kelola tenggat bila `MANAGE`)
  - `/proker/[id]/settings` (`10F-A`, `10F-B`, `15P`, `15O`)

### 4.5 E2E Scenarios (`tests/e2e/m12-proker-rbac-granular-all-divisions.e2e-spec.ts`)
1. **Validasi `/settings` Dinamis (10 Rules):** Admin memperbarui tiap rule baru (`proker.panitia.add`, `proker.kanban.visibility`, `proker.kanban.all_divisions_task`, `proker.progress.*`, `proker.calendar.*`, `proker.settings`); input `access_level` tidak cocok dengan `rule_key` ditolak `400`; non-admin ditolak `403`.
2. **Eliminasi Leak `proker.manager` untuk Kepala Divisi:** Kadiv berjabatan `proker.manager = ALLOWED` dengan `proker.kanban.visibility = OWN_DIVISION` hanya menerima task divisinya sendiri pada `GET /api/prokers/:id`, ditolak `403` saat `POST /tasks` ke divisi lain, ditolak `403` saat `POST /progress-requests` ke divisi lain, dan ditolak `403` pada `PATCH /settings/info`, `PATCH /settings/status`, serta `DELETE /prokers/:id` saat `proker.settings = HIDDEN`/`VIEW_ONLY`.
3. **Penegakan Granular Panitia (`proker.panitia` vs `proker.panitia.add`):** Role dengan `proker.panitia = VIEW_ONLY` dan `proker.panitia.add = DENIED` ditolak `403` saat tambah/edit/hapus anggota; saat Admin mengubah `proker.panitia.add = ALLOWED` secara dinamis, tambah anggota baru menjadi `201/200` sementara edit/hapus tetap `403` bila `proker.panitia = VIEW_ONLY`.
4. **Penegakan `VIEW_ONLY` Kanban & 2-Lapisan Progress/Calendar:** Staff dengan `proker.kanban = VIEW_ONLY` ditolak `403` pada `POST /progress-requests` dan `POST /tasks`; saat `proker.progress.visibility = OWN_DIVISION`, `progress_by_division` hanya memuat divisi milik user; saat `proker.calendar.manage = MANAGE` vs `VIEW_ONLY`, update tenggat via `PATCH /tasks/:taskId/due-date` diizinkan vs `403`.
5. **Alur Default `"Semua Divisi"`:** Ketua/Inti membuat task dengan `ALL_DIVISIONS` tanpa entri `"Semua Divisi"` di `proker_divisions` (`201`); ketika `proker.kanban.all_divisions_task = VIEW_ONLY` untuk Staff, Staff dapat melihat task tersebut sebagai reminder namun ditolak `403` saat mencoba `POST /progress-requests`; ketika diubah di `/settings` menjadi `SUBMIT_PROGRESS`, pengajuan Staff langsung berhasil (`201`) dan dapat di-ACC menjadi `Done`.

### 4.6 Gate
- [x] `lint` (`npm run lint`)
- [x] `typecheck` (`npm run typecheck`)
- [x] `build` (`npm run build`)
- [x] `e2e` (`npm run test:e2e` pada PostgreSQL nyata — mencakup `m12` dan seluruh suite `m0`–`m10`)
- [x] Browser Visual QA dengan 4 akun (`101010`, `101012400063`, `101012400227`, `101012430032`) dan `docs/screens/problems.txt` = `0` `[OPEN]`
