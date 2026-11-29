# m3-proker-jobdesk — Proker & Jobdesk Management (Jira-Style)

**Spec Reference:** `docs/build-spec.md` §2.4  
**Status:** `done`

## Acceptance Criteria
- [x] Alur **Manager (`15Q`) → Ketua Pelaksana (`15C-A/B`)**: Jabatan berizin `Manager` menyediakan slot proker (`PERLU_DILENGKAPI`) dan menunjuk Ketua Pelaksana, yang kemudian melengkapi detail, daftar divisi (`15P` + warna), dan panitia proker sebelum **Role Proker** aktif.
- [x] Daftar Proker (`/proker`) berlayout kartu 3-kolom dengan **foto cover 16:9** (opsional), indikator titik status berwarna (`Hijau = Berjalan`, `Biru = Perlu Dilengkapi`, `Kuning = Paused`, `Merah = Dibatalkan`, `Abu-abu = Selesai`), + tab underline (`Sedang Berjalan | Paused | Selesai | Dibatalkan | Semua`).
- [x] Sub-halaman Detail Proker (`/proker/[id]/*`) memiliki sub-navbar teks underline (`Panitia | Progress | Calendar | Settings`) sambil mempertahankan sidebar utama:
  - `Panitia`: daftar peserta non-NIM beserta **Role Proker** (`Penanggung Jawab | Inti | Kepala Divisi | Staff Divisi`) & **Divisi Proker** (tanpa `Jabatan` kepengurusan; status awal `Belum Diatur`) + modal tambah/edit per orang & konfirmasi keluarkan.
  - `Progress`: card per divisi dengan progress bar hijau (`Selesai/Total`), task hanya tampil setelah card diklik (*Ringkasan Task Divisi* → *Detail Task*).
  - `Calendar`: kalender bulanan khusus agenda task Kanban proker aktif.
  - `Settings`: sidebar teks internal (`Informasi` | `Status`) layout menurun 1 kolom — ubah info/cover/divisi (+ pilih warna), ubah status (`Berjalan | Paused | Selesai | Dibatalkan`, di mana `Paused` membuat Kanban *read-only* dan task/progres proker **hilang dari Dashboard Utama `/`**), serta **`Delete Proker Permanen`** dengan modal konfirmasi.
- [x] Pemilihan peserta Proker **hanya mengambil Nama dari Master Asisten** saat pembuatan proker (`15C-B`, berstatus awal `Belum Diatur`), lalu pembagian **`Role Proker`** (`Penanggung Jawab`, `Inti`, `Kepala Divisi`, `Staff Divisi`) & **`Divisi`** diatur per orang pada tab `Panitia` (`/proker/[id]/panitia`, tanpa membawa `Jabatan` kepengurusan).
- [x] Task memiliki `Nama Tugas`, **`Divisi`** (penugasan task hanya ke divisi proker, tidak ke `Role`), `Deskripsi` (teks + gambar + link eksternal), `Tenggat`, dan status (`Pending`, `On Progress`, `Done`).
- [x] Mekanisme ganda ganti status: role berhak bisa **ubah langsung**; role tanpa hak ubah langsung wajib mengisi **deskripsi progress** (teks + gambar + link eksternal) sebagai **pengajuan approval**.
- [x] Hak akses khusus proker ditegakkan di backend: tambah task, ubah status langsung vs ajukan progress, approve progress, hapus task, hide task, serta visibilitas (lihat semua task vs hanya task divisinya).

## Gate
- [x] `lint` + `typecheck` + `build`
- [x] `e2e` (`tests/e2e/m3-proker-jobdesk.e2e-spec.ts` pada PostgreSQL nyata)
- [x] Browser Visual QA (`docs/screens/problems.txt` = 0 `[OPEN]`)

## Slices
| Slice | Scope | Status |
| :--- | :--- | :--- |
| `M3a` | Schema `prokers`, `proker_divisions`, `proker_members`, `proker_tasks`, `task_status_requests` + Flow Manager (`POST /api/prokers/slots` → `PERLU_DILENGKAPI`) & Setup Ketua (`PATCH /api/prokers/:id/setup`) + E2E | `done` |
| `M3b` | CRUD Panitia (`proker.panitia`: 4 Role Proker + Divisi) & CRUD Task (`target_division_id` khusus Divisi, gambar `.webp`, link), hide/delete, filter visibilitas + E2E | `done` |
| `M3c` | Alur ganti status langsung vs pengajuan progress approval (`15B-A/B` 2 tab) + ACC/Reject approval + `Paused` Proker mode + E2E | `done` |
| `M3d` | UI `/proker` (`10A`, `15Q`, `15C-A/B`, `15P`), Kanban (`10B`, `15K`, `15G`, `15B-A/B`, `15L`), Detail (`10C`–`10F-B`, `15M`–`15O`, `15C-R`) + Visual QA | `done` |

## Schema
- `prokers`: `id`, `name`, `description`, `cover_image_url`, `status` (`PERLU_DILENGKAPI`|`BERJALAN`|`PAUSED`|`SELESAI`|`DIBATALKAN`), `lead_assistant_id` (FK ke `assistants`, Ketua Pelaksana yang ditunjuk Manager), `start_date`, `end_date`, `paused_at`, `created_by`, `created_at`
- `proker_divisions`: `id`, `proker_id`, `name`, `color`
- `proker_members`: `id`, `proker_id`, `assistant_id` (hanya referensi nama/identitas asisten), `proker_role` (`Penanggung Jawab`|`Inti`|`Kepala Divisi`|`Staff Divisi`, nullable = `Belum Diatur`), `proker_division_id` (nullable; wajib jika `Kepala Divisi`/`Staff Divisi`, NULL jika `Penanggung Jawab`/`Inti` atau `Belum Diatur`)
- `proker_tasks`: `id`, `proker_id`, `title`, `target_division_id` (FK ke `proker_divisions` — penugasan hanya ke divisi), `description`, `image_urls` (jsonb), `external_links` (jsonb), `due_date`, `status` (`Pending`|`On Progress`|`Done`), `is_hidden` (boolean), `created_by`, `created_at`, `updated_at`
- `task_status_requests`: `id`, `task_id`, `requested_by`, `target_status` (`Pending`|`On Progress`|`Done`), `progress_description`, `image_urls` (jsonb), `external_links` (jsonb), `approval_status` (`PENDING`|`APPROVED`|`REJECTED`), `reviewed_by`, `reviewed_at`, `created_at`

## E2E Scenarios
1. **Manager → Ketua Pelaksana (`15Q` → `15C-A/B`):** Jabatan non-Manager mencoba `POST /api/prokers/slots` → `403`; Manager menyediakan slot & menunjuk Ketua Pelaksana → status `PERLU_DILENGKAPI`; asisten lain mencoba `PATCH /api/prokers/:id/setup` → `403`; Ketua Pelaksana melengkapi detail + divisi + panitia → status menjadi `BERJALAN`.
2. **Panitia & Tugas Divisi:** `Penanggung Jawab`/`Inti` tanpa divisi; `Staff Divisi` wajib mengisi `proker_division_id` saat diatur di `10C` → `400` jika kosong. Penugasan task (`proker_tasks`) wajib menunjuk `target_division_id`.
3. **Visibilitas & Approval:** User divisi hanya menerima task divisinya + `is_hidden = true` tersembunyi dari non-privileged user. Staff mengajukan status via `15B-A/B` (`PENDING`) dan menjadi `Done` setelah di-ACC oleh `Penanggung Jawab`/`Inti`/`Kepala Divisi`; Proker berstatus `PAUSED` menolak mutasi task (`409`).
