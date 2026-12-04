# m19-calendar-qr-attendance-draft — Sistem Absensi QR Kalender, Geofencing Dinamis, Kamera Scanner & Draft Fleksibel

**Spec Reference:** `docs/decisions.md` (`ADR-005`, `ADR-009`, `ADR-013`, `ADR-016`, `ADR-018`, `ADR-022`, `ADR-024`, `ADR-025`, `ADR-029`), `docs/plan/m4-calendar-berita-cms.md`, `docs/plan/m14-calendar-categories-settings-rbac.md`  
**Status:** `in-progress` *(Backend `M19a`–`M19e` selesai & teruji real-DB; UI `M19f`–`M19g` ditunda ke fase pengembangan ke depan atas arahan user)*

---

## Konteks & Keputusan Desain Final (`2026-12-04`)

1. **Evaluasi Referensi (`ejaaaa12/mobapps`) vs Native ERP Mobcomm:**
   - Mengadopsi konsep fungsional dari `ejaaaa12/mobapps` (Scan QR → Geofencing Haversine → Foto Selfie, QR berbatas waktu, dan rekap kehadiran real-time), **tanpa** mengadopsi arsitektur Supabase client-direct (`app/page.js` monolitik, validasi client-side, dan bucket publik).
   - Seluruh validasi GPS Haversine, validasi masa berlaku & buka/tutup QR, penyimpanan selfie privat (`sharp`), RBAC 2-lapisan, dan sinkronisasi real-time SSE (`ADR-016`) dibangun secara *native* di atas arsitektur Contract-First `@mobcomm/shared`, `@mobcomm/api`, dan `@mobcomm/erp`.
2. **Trigger `Generate QR` di Modal Agenda `/kalender`:**
   - Penyelenggara rapat menambahkan agenda di `/kalender` dengan checkbox **`Generate QR`** (muncul sesuai izin RBAC `kalender.qr`).
   - Seluruh agenda tetap ditampilkan kepada semua pengguna di `/kalender` sebagai informasi (tidak di-hide meskipun bukan peserta rapat).
   - Kontrol QR (`Tampilkan QR`, `Buka / Tutup QR`, atur jam tutup) serta operasi **edit dan hapus agenda ber-QR** di `/kalender` dibatasi **hanya untuk Pembuat Rapat dan `Admin`**.
3. **4 Opsi Target Peserta Rapat (`Wajib` vs `Tambahan`):**
   - Saat `Generate QR` dicentang, pembuat rapat memilih salah satu dari 4 mode peserta wajib:
     1. **`Semua Asisten Aktif`**: seluruh asisten dengan `status = 'Aktif'` dan `profile_completed = true`, mengecualikan `Non-Aktif`, `Alumni`, dan jabatan bertanda `exclude_from_count = true` (seperti `Admin` sesuai `ADR-022`).
     2. **`Panitia Proker`**: mendukung **multi-select** lebih dari 1 proker; target diambil dari gabungan (*union*) anggota `proker_members` yang berstatus asisten aktif.
     3. **`Divisi`**: mendukung **multi-select** lebih dari 1 divisi dari `lab_divisions`; target diambil dari asisten aktif pada divisi terpilih.
     4. **`Isi Sendiri`**: pembuat rapat memilih asisten aktif secara manual.
   - Asisten yang masuk daftar target otomatis tercatat pada sesi rapat dengan label **`Wajib`** (status awal `TIDAK_HADIR`). Asisten aktif di luar daftar target yang melakukan scan tetap diterima oleh sistem dan tercatat dengan label **`Tambahan`**.
4. **Geofencing Fleksibel di `/settings` & Mode Online:**
   - Daftar titik koordinat dan radius dikelola dinamis di `/settings` melalui **Master Lokasi Geofencing** (`attendance_locations`: Nama, Latitude, Longitude, Radius meter, Status Aktif/Nonaktif, `sort_order`). Seed awal kosong-saja: `TULT` (`-6.969282`, `107.628157`, `100m`) dan `Universitas Telkom` (`-6.9734163`, `107.630406`, `500m`).
   - Saat membuat agenda ber-QR, tersedia checkbox **Aktifkan Geofencing + dropdown pilih lokasi**. Jika checkbox lokasi **tidak dicentang**, rapat otomatis berstatus **Online (Tanpa Geofencing)**.
   - Sesi rapat menyimpan *snapshot* `location_name`, `target_lat`, `target_lng`, dan `radius_meters` agar perubahan atau penonaktifan Master Lokasi tidak merusak histori rapat lama.
5. **Jam Tutup QR, Buka/Tutup Manual & Status Kehadiran:**
   - Pembuat rapat mengatur **jam & menit tutup QR** (`qr_expires_at`, berbasis tanggal mulai agenda dan batas waktu tepat waktu).
   - Pembuat rapat (+ `Admin`) memiliki tombol **Buka / Tutup QR** manual yang dapat diakses melalui detail agenda `/kalender` maupun di `/draft`.
   - Status kehadiran hanya 3: **`Hadir`** (scan saat QR buka & `now <= qr_expires_at`), **`Telat`** (scan saat QR dibuka kembali setelah melewati `qr_expires_at`), dan **`Tidak Hadir`**.
   - Pembuat rapat (+ `Admin` sesuai RBAC) **diperbolehkan mengubah status kehadiran peserta secara manual** di tabel rekap `Draft`, dengan pencatatan lengkap ke `audit_logs`.
6. **Kamera Scanner Langsung & Selfie Privat:**
   - Menu baru di sidebar: **`Kamera`** (`/kamera`) yang saat dibuka **langsung mengaktifkan scanner QR** (1 akses kamera serbaguna untuk membaca QR rapat manapun karena token QR membawa identitas sesi rapat).
   - Urutan wajib absensi: **Scan QR → Validasi Server (QR Open + Haversine Geofencing bila aktif) → Foto Selfie → Check-In**.
   - Foto selfie disimpan melalui pipeline WebP privat `/uploads/attendance-selfies/*` dan dilindungi otorisasi API + Nginx sesuai `ADR-024`.
7. **Menu Baru `Draft` Fleksibel & RBAC 2-Lapisan (`Jabatan` + `Peran Rapat`):**
   - Menu baru di sidebar: **`Draft`** (`/draft`) dirancang dengan model `draft_items` berkolom `draft_type` agar fleksibel menampung jenis arsip lain di masa depan, dengan tipe awal **`MEETING_ATTENDANCE`** untuk rekap kehadiran rapat.
   - **RBAC Berbasis Jabatan (`jabatan_permissions`):** `kalender.qr` (`ALLOWED` | `DENIED`), `absensi.scan` (`ALLOWED` | `HIDDEN`), `absensi.lokasi` (`ALLOWED` | `DENIED`), dan `draft.access` (`ALL` | `SCOPED` | `HIDDEN`).
   - **RBAC Berbasis Peran Rapat (`meeting_role_permissions` di `/settings`, analog `proker_role_permissions`):**
     - **`PEMBUAT_RAPAT`**: mengontrol QR (tampilkan QR, buka/tutup QR, atur jam tutup), melihat rekap penuh (`Wajib` + `Tambahan` + foto selfie), koreksi status manual, dan export CSV.
     - **`PESERTA_RAPAT`**: pada `Draft` dibatasi **`SELF_ONLY`** — hanya dapat melihat status kehadiran dirinya sendiri (tidak dapat melihat daftar atau foto selfie peserta lain).
8. **Pemisahan Fase Implementasi UI (`Deferred`):**
   - Sesuai arahan user, fase sekarang berfokus pada **dokumentasi lengkap, breakdown subtugas rinci, serta kesiapan desain kontrak/backend/E2E (`M19a`–`M19e`)**. Seluruh implementasi Frontend UI (`M19f`) dan Browser QA/Deploy terkait UI (`M19g`) ditandai **`deferred`** untuk fase pengembangan berikutnya.

---

## Acceptance Criteria
- [x] **Kontrak `@mobcomm/shared`, RBAC Rule Keys & Schema DB (`M19a`):**
  - `packages/shared/src/index.ts` mengekspor rule keys Jabatan (`kalender.qr`, `absensi.scan`, `absensi.lokasi`, `draft.access`), `MEETING_ROLES` (`PEMBUAT_RAPAT`, `PESERTA_RAPAT`), `MEETING_RULE_KEYS`, seluruh Zod DTO untuk lokasi geofencing, agenda ber-QR, scan/check-in, dan `Draft` fleksibel.
  - Tabel `attendance_locations`, `meeting_role_permissions`, `meeting_attendance_sessions`, `meeting_attendance_records`, `draft_items`, serta kolom `calendar_events.created_by` termigrasi idempoten via `applySchemaMigrations` dengan seed kosong-saja untuk lokasi awal (`TULT`, `Universitas Telkom`) dan backfill RBAC default.
- [x] **Backend Master Lokasi Geofencing, Settings RBAC & Proteksi Media Selfie (`M19b`):**
  - CRUD & reorder `/api/attendance/locations` dilindungi `absensi.lokasi = ALLOWED` (`401`/`403`), menolak penghapusan atau duplikasi nama tidak valid (`400`/`409`).
  - `/api/settings/rbac` mengelola rule Jabatan baru dan `meeting_role_permissions` dengan guard anti-escalation (`isAdminJabatan` sesuai `ADR-024`).
  - Folder `attendance-selfies` terdaftar pada `ALLOWED_MEDIA_FOLDERS`, `PRIVATE_MEDIA_FOLDERS`, guard otorisasi `GET /uploads/*` (hanya pemilik selfie, Pembuat Rapat, `draft.access = ALL`, atau `Admin`), dan blok `location ~ ^/uploads/(...|attendance-selfies)/` di `nginx/default.conf`.
- [x] **Kalender Ber-QR, Resolver 4 Opsi Peserta & Guard Creator+Admin (`M19c`):**
  - `POST /api/calendar` menerima konfigurasi opsional `qr_attendance`, menyelesaikan 4 opsi peserta menjadi daftar `WAJIB` (aktif, non-`exclude_from_count`, deduplikasi), membuat `meeting_attendance_sessions` dan entri `draft_items` secara atomik dalam transaksi DB.
  - `GET /api/calendar` tetap menampilkan seluruh agenda ke semua user yang berizin baca kalender tanpa membocorkan `qr_token` ke non-pengelola.
  - `PATCH /api/calendar/:eventId` dan `DELETE /api/calendar/:eventId` menolak non-creator non-Admin (`403`) apabila agenda memiliki sesi QR.
  - Endpoint `GET /api/attendance/sessions/:sessionId/qr` dan `PATCH /api/attendance/sessions/:sessionId/qr-state` mengatur tampilan QR dan Buka/Tutup QR manual oleh Pembuat Rapat / `Admin`.
- [x] **Scan QR, Haversine Server-Side, Selfie, Status `Telat` & API `Draft` Fleksibel (`M19d`):**
  - `POST /api/attendance/scan/verify` & `POST /api/attendance/check-in` memvalidasi QR aktif (`qr_is_open = true`), menghitung jarak Haversine di server bila `geofence_enabled = true` (skip bila mode Online), mewajibkan `selfie_url` valid dari `/uploads/attendance-selfies/...`, menentukan `HADIR` vs `TELAT` dari perbandingan waktu terhadap `qr_expires_at`, mengklasifikasikan `WAJIB` vs `TAMBAHAN`, mencegah check-in ganda (`409`), dan mencatat `audit_logs`.
  - `GET /api/drafts` & `GET /api/drafts/:id` memisahkan tampilan `ALL`/`PEMBUAT_RAPAT` (rekap lengkap + selfie) vs `PESERTA_RAPAT` (`SELF_ONLY`, hanya status diri sendiri tanpa data peserta lain).
  - `PATCH /api/drafts/:id/attendance/:recordId` mengizinkan Pembuat Rapat / `Admin` mengubah status (`HADIR` | `TELAT` | `TIDAK_HADIR`) secara manual dengan audit trail, dan `GET /api/drafts/:id/export` menghasilkan CSV rekap rapat.
  - SSE `RealtimeEventBus` menerbitkan topik `attendance`, `draft`, `calendar`, dan `settings` sesuai otorisasi user.
- [x] **Unit Test & Real-DB E2E (`M19e`):**
  - `tests/unit/attendance-geo.spec.ts` memverifikasi kalkulasi Haversine dan boundary `HADIR` vs `TELAT`.
  - `tests/e2e/m19-calendar-qr-attendance-draft.e2e-spec.ts` lulus seluruh skenario happy path, 4 opsi peserta, geofencing/online, re-open QR `TELAT`, `WAJIB`/`TAMBAHAN`, isolasi `SELF_ONLY`, guard creator+Admin, proteksi selfie privat, dan RBAC (`401`/`403`/`400`/`409`) terhadap PostgreSQL nyata.
- [ ] **[Deferred] Frontend UI (`M19f`) & Browser QA/Deploy (`M19g`):**
  - Implementasi UI `/settings`, `/kalender`, Sidebar `Kamera` & `Draft`, `/kamera`, dan `/draft`, diikuti Browser Visual QA (`1280x800` & `390x844`, `0 [OPEN]` di `docs/screens/problems.txt`) serta deploy live ke VM `112`.

---

## Gate
- [x] `lint` (`npx eslint packages apps tests/unit tests/e2e/m19-calendar-qr-attendance-draft.e2e-spec.ts` — catatan: file pre-existing `tests/e2e/m17-notifications.e2e-spec.ts` di luar scope memiliki 1 error unused var)
- [x] `typecheck` (`npm run typecheck`)
- [x] `unit` (`tests/unit/attendance-geo.spec.ts` + `tests/unit/finance-grouping.spec.ts` — 6/6 lulus)
- [x] `build` (`npm run build` — 4 workspace: `shared`, `api`, `mcp`, `erp`)
- [x] `e2e` (`tests/e2e/m19-calendar-qr-attendance-draft.e2e-spec.ts` + seluruh non-regresi `m0`–`m16` & `m18` pada PostgreSQL nyata — 19 files / 88 tests lulus)
- [ ] *(Deferred bersama `M19f`/`M19g`)* Browser Visual QA (`docs/screens/problems.txt` memiliki `0 [OPEN]`) & Deploy VM `112`

---

## Slices
| Slice | Scope | Status |
| :--- | :--- | :--- |
| `M19a` | **Kontrak `@mobcomm/shared`, RBAC Rule Keys (`Jabatan` + `Peran Rapat`), Schema DB & Auto-Migration** | `done` |
| `M19b` | **Backend Master Lokasi Geofencing, Settings RBAC (`Jabatan` & `Peran Rapat`) & Proteksi Storage `attendance-selfies`** | `done` |
| `M19c` | **Integrasi Calendar Event ↔ Generate QR, Resolver 4 Opsi Peserta, Guard Edit/Hapus Creator+Admin & Kontrol Buka/Tutup QR** | `done` |
| `M19d` | **Backend Scan QR (`verify` & `check-in` Haversine + Selfie), Status `Hadir`/`Telat`/`Tidak Hadir`, API `Draft` Fleksibel, Manual Override & SSE Topics** | `done` |
| `M19e` | **Unit Tests (Haversine & Status Boundary), Real-DB E2E Suite (`m19`) & Quality Gate Backend** | `done` |
| `M19f` | **[Deferred — Pengembangan Ke Depan] Frontend UI (`/settings`, `/kalender`, Sidebar `Kamera` & `Draft`, `/kamera`, `/draft`)** | `deferred` |
| `M19g` | **[Deferred — Pengembangan Ke Depan] Browser Visual QA Desktop/Mobile, Sync Handoff MCP & Deploy VM `112`** | `deferred` |

---

## Rincian Subtugas Detail Per Slice

### Slice `M19a` — Kontrak Shared, RBAC Rule Keys, Schema DB & Auto-Migration
- [x] **`M19a.1`** Perbarui `packages/shared/src/index.ts` untuk menambahkan rule key Jabatan baru pada `JABATAN_RULE_KEYS`: `'kalender.qr'`, `'absensi.scan'`, `'absensi.lokasi'`, dan `'draft.access'`, serta tambahkan level akses `'ALL'` dan `'SCOPED'` pada `JABATAN_ACCESS_LEVELS` (untuk `draft.access`).
- [x] **`M19a.2`** Definisikan kontrak Peran Rapat di `packages/shared/src/index.ts`: `MEETING_ROLES` (`'PEMBUAT_RAPAT'`, `'PESERTA_RAPAT'`), `MEETING_RULE_KEYS` (`'meeting.qr_control'`, `'meeting.draft_view'`, `'meeting.attendance_override'`, `'meeting.export'`), `MEETING_ACCESS_LEVELS` (`'FULL'`, `'SELF_ONLY'`, `'ALLOWED'`, `'DENIED'`), dan `MEETING_RULE_ALLOWED_LEVELS`.
- [x] **`M19a.3`** Tambahkan Zod schemas & TypeScript DTOs di `packages/shared/src/index.ts` untuk:
  - Lokasi Geofencing (`AttendanceLocationSchema`, `CreateAttendanceLocationInputSchema`, `UpdateAttendanceLocationInputSchema`)
  - Agenda Ber-QR & 4 Mode Peserta (`AttendanceParticipantModeSchema`, `CalendarQrAttendanceInputSchema` dengan jam/menit tutup QR + `geofence_enabled` + `location_id`, `UpdateQrSessionStateInputSchema`)
  - Scan & Check-In (`VerifyQrScanInputSchema`, `CheckInAttendanceInputSchema`, `AttendanceStatusSchema`: `'HADIR' | 'TELAT' | 'TIDAK_HADIR'`, `AttendanceTagSchema`: `'WAJIB' | 'TAMBAHAN'`)
  - Draft Fleksibel (`DraftTypeSchema`: `'MEETING_ATTENDANCE'`, `DraftSummaryDto`, `MeetingDraftDetailDto`, `UpdateAttendanceRecordStatusInputSchema`), lalu verifikasi build `@mobcomm/shared`.
- [x] **`M19a.4`** Tambahkan definisi tabel dan kolom baru di `apps/api/src/db/schema.ts`:
  - `attendanceLocations` (`attendance_locations`)
  - `meetingRolePermissions` (`meeting_role_permissions`)
  - Kolom `created_by` (`uuid`, nullable FK → `assistants.id` `ON DELETE SET NULL` untuk backward-compatibility agenda historis) pada `calendarEvents`
  - `meetingAttendanceSessions` (`meeting_attendance_sessions`)
  - `meetingAttendanceRecords` (`meeting_attendance_records`) dengan unique index `(session_id, assistant_id)`
  - `draftItems` (`draft_items`) dengan `draft_type`, `reference_id`, `owner_assistant_id`, dan `metadata_json`.
- [x] **`M19a.5`** Tambahkan DDL idempoten di `applySchemaMigrations` dan seed/backfill pada `apps/api/src/db/index.ts`:
  - `CREATE TABLE IF NOT EXISTS` untuk 5 tabel baru dan `ALTER TABLE calendar_events ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES assistants(id) ON DELETE SET NULL`.
  - Seed awal kosong-saja pada `attendance_locations`: `TULT` (`-6.969282`, `107.628157`, `100m`, `sort_order = 1`) dan `Universitas Telkom` (`-6.9734163`, `107.630406`, `500m`, `sort_order = 2`).
  - Backfill rule `jabatan_permissions` baru untuk jabatan eksisting dan seed default `meeting_role_permissions` (`PEMBUAT_RAPAT` penuh; `PESERTA_RAPAT` `meeting.draft_view = 'SELF_ONLY'`, lainnya `DENIED`).

### Slice `M19b` — Backend Master Lokasi Geofencing, Settings RBAC & Proteksi Storage
- [x] **`M19b.1`** Buat `apps/api/src/routes/attendance.routes.ts` untuk endpoint Master Lokasi (`/api/attendance/locations`):
  - `GET /api/attendance/locations` (diakses oleh pemegang `absensi.lokasi = ALLOWED`, `kalender.qr = ALLOWED`, atau `settings.access = ALLOWED`; filter `?activeOnly=true` untuk dropdown modal kalender).
  - `POST /api/attendance/locations`, `PATCH /api/attendance/locations/:id`, `PUT /api/attendance/locations/reorder`, dan `DELETE /api/attendance/locations/:id` (dilindungi `absensi.lokasi = ALLOWED`, validasi `lat` `-90..90`, `lng` `-180..180`, `radius_meters` `10..10000`, duplikat nama `409`, serta `audit_logs`).
- [x] **`M19b.2`** Perbarui `apps/api/src/routes/settings.routes.ts` untuk mengekspos dan memvalidasi rule Jabatan baru (`kalender.qr`, `absensi.scan`, `absensi.lokasi`, `draft.access`) dan menambahkan endpoint `GET /api/settings/rbac/meeting-roles` + `PUT /api/settings/rbac/meeting-role` (mengikuti pola `proker-role` dan menerapkan guard anti-escalation `isAdminJabatan` dari `ADR-024`).
- [x] **`M19b.3`** Tambahkan `'attendance-selfies'` ke `ALLOWED_MEDIA_FOLDERS` di `apps/api/src/services/storage.service.ts` agar `POST /api/media/upload` menerima upload foto selfie absensi dalam format `.webp` terkompresi `sharp` (maks 5 MB, batas piksel `25_000_000`).
- [x] **`M19b.4`** Daftarkan `'attendance-selfies'` ke `PRIVATE_MEDIA_FOLDERS` di `apps/api/src/app.ts` dan tambahkan guard kepemilikan pada handler `GET /uploads/*`: file di `/uploads/attendance-selfies/*` hanya dapat dibaca oleh **pemilik selfie**, **Pembuat Rapat** sesi terkait, user dengan `draft.access = ALL`, atau **`Admin`** (`403` jika peserta lain atau anonim).
- [x] **`M19b.5`** Perbarui `nginx/default.conf` pada blok `location ~ ^/uploads/(finance-proofs|proker-tasks|general)/` menjadi `location ~ ^/uploads/(finance-proofs|proker-tasks|general|attendance-selfies)/` agar di produksi Nginx meneruskan permintaan selfie privat ke API (tidak disajikan langsung sebagai static file).

### Slice `M19c` — Calendar Event ↔ Generate QR, Resolver 4 Opsi Peserta & Kontrol QR
- [x] **`M19c.1`** Buat `apps/api/src/services/attendance-participants.service.ts` untuk menyelesaikan 4 mode target peserta rapat menjadi daftar `assistant_id` unik yang memenuhi syarat (`status = 'Aktif'`, `profile_completed = true`, dan untuk mode `ALL_ACTIVE` mengecualikan jabatan dengan `exclude_from_count = true`):
  - `ALL_ACTIVE`
  - `PROKER_MEMBERS` (`proker_ids: string[]` minimal 1 UUID valid)
  - `LAB_DIVISIONS` (`division_ids: string[]` minimal 1 UUID valid)
  - `CUSTOM_LIST` (`assistant_ids: string[]` minimal 1 UUID valid).
- [x] **`M19c.2`** Perbarui `apps/api/src/services/calendar.service.ts` dan `apps/api/src/routes/calendar.routes.ts`:
  - Simpan `created_by = auth.assistant.id` saat `POST /api/calendar` membuat agenda.
  - Apabila `qr_attendance.enabled === true`, validasi izin `kalender.qr === 'ALLOWED'` (`403` jika tidak berizin), validasi `location_id` aktif saat `geofence_enabled === true` (snapshot `target_lat`, `target_lng`, `radius_meters`, `location_name`) atau tandai `geofence_enabled = false` untuk mode **Online**, buat `meeting_attendance_sessions` dengan `qr_token` kriptografis acak (`crypto.randomBytes(24).toString('base64url')`), sisipkan peserta target ke `meeting_attendance_records` (`participation_tag = 'WAJIB'`, `status = 'TIDAK_HADIR'`), dan buat entri `draft_items` (`draft_type = 'MEETING_ATTENDANCE'`).
- [x] **`M19c.3`** Enrich `GET /api/calendar` agar setiap event mengembalikan metadata ringkas aman (`created_by`, `has_qr`, `session_id`, `qr_is_open`, `geofence_enabled`, `location_name`, `can_manage_qr`) **tanpa** menyembunyikan agenda dari non-peserta dan **tanpa** mengekspos `qr_token` ke pengguna yang bukan Pembuat Rapat / `Admin`.
- [x] **`M19c.4`** Terapkan guard kepemilikan pada `PATCH /api/calendar/:eventId` dan `DELETE /api/calendar/:eventId`: bila agenda memiliki sesi QR (`meeting_attendance_sessions`), hanya **Pembuat Rapat (`created_by`)** atau **`Admin`** yang diizinkan mengubah atau menghapus agenda (`403` untuk pemegang `kalender.lab = CRUD` lainnya).
- [x] **`M19c.5`** Tambahkan endpoint kontrol QR di `apps/api/src/routes/attendance.routes.ts`:
  - `GET /api/attendance/sessions/:sessionId/qr` — mengembalikan `qr_token`, `qr_payload`, `qr_is_open`, `qr_expires_at`, mode lokasi, dan ringkasan hitungan peserta (khusus Pembuat Rapat, `Admin`, atau `draft.access = ALL`).
  - `PATCH /api/attendance/sessions/:sessionId/qr-state` — mengubah `qr_is_open` (tombol Buka / Tutup QR) dan/atau memperbarui jam/menit `qr_expires_at` (khusus Pembuat Rapat atau `Admin`), mencatat `audit_logs`.

### Slice `M19d` — Scan QR, Haversine Server-Side, Selfie, API `Draft` Fleksibel & SSE
- [x] **`M19d.1`** Buat pure helper `apps/api/src/lib/attendance-geo.ts`:
  - `calculateHaversineDistanceMeters(lat1, lng1, lat2, lng2)` (pembulatan meter konsisten)
  - `resolveAttendanceCheckInStatus(now, qrExpiresAt)` → mengembalikan `'HADIR'` bila `now <= qrExpiresAt` atau `'TELAT'` bila `now > qrExpiresAt`.
- [x] **`M19d.2`** Implementasikan `POST /api/attendance/scan/verify` di `apps/api/src/routes/attendance.routes.ts` (dilindungi `absensi.scan = ALLOWED`):
  - Memverifikasi `qr_token` valid, `qr_is_open === true` (tolak `409 QR_CLOSED` jika ditutup), belum pernah check-in pada sesi tersebut (`409 ALREADY_CHECKED_IN` jika status sudah `HADIR`/`TELAT`), dan memvalidasi jarak Haversine di server apabila `geofence_enabled === true` (tolak `400 OUTSIDE_GEOFENCE` dengan pesan jarak aktual vs radius). Mengembalikan ringkasan rapat, mode lokasi (`Online` vs nama lokasi), dan status prediksi (`HADIR` vs `TELAT`) agar UI dapat lanjut ke tahap Foto Selfie.
- [x] **`M19d.3`** Implementasikan `POST /api/attendance/check-in` di `apps/api/src/routes/attendance.routes.ts`:
  - Mengulang seluruh validasi server (`qr_token`, `qr_is_open`, duplicate check-in, Haversine geofence) secara atomik dalam transaksi DB (mencegah race condition atau bypass `verify`), mewajibkan `selfie_url` valid berawalan `/uploads/attendance-selfies/` (file benar-benar ada), menentukan `'HADIR'` vs `'TELAT'`, lalu melakukan `UPDATE` baris `WAJIB` yang sudah ada atau `INSERT` baris baru dengan `participation_tag = 'TAMBAHAN'`. Catat `audit_logs`.
- [x] **`M19d.4`** Buat `apps/api/src/routes/draft.routes.ts` untuk modul `Draft` yang extensible:
  - `GET /api/drafts?type=MEETING_ATTENDANCE` — memfilter daftar draft sesuai `draft.access` (`ALL` melihat semua; `SCOPED` melihat rapat di mana user menjadi `PEMBUAT_RAPAT` atau `PESERTA_RAPAT`; `HIDDEN` → `403`).
  - `GET /api/drafts/:id` — mengembalikan detail rekap rapat:
    - Bila user adalah `PEMBUAT_RAPAT`, `Admin`, atau `draft.access = ALL`: kembalikan seluruh baris peserta (`WAJIB` & `TAMBAHAN`), `selfie_url`, `distance_meters`, status, ringkasan agregat, dan kontrol QR/override sesuai `meeting_role_permissions`.
    - Bila user hanya `PESERTA_RAPAT` (`SELF_ONLY`): kembalikan **hanya 1 baris status kehadiran dirinya sendiri** tanpa daftar peserta lain dan tanpa total rekap orang lain.
  - `PATCH /api/drafts/:id/attendance/:recordId` — koreksi status manual (`HADIR` | `TELAT` | `TIDAK_HADIR`) dengan catatan alasan opsional oleh `PEMBUAT_RAPAT` (bila `meeting.attendance_override = ALLOWED`) atau `Admin`, tercatat di `audit_logs`.
  - `GET /api/drafts/:id/export` — export rekap CSV rapat untuk `PEMBUAT_RAPAT` / `Admin` / `draft.access = ALL`.
- [x] **`M19d.5`** Daftarkan route `/api/attendance` dan `/api/drafts` di `apps/api/src/app.ts`.
- [x] **`M19d.6`** Perbarui `apps/api/src/services/realtime.service.ts` dan `apps/api/src/routes/events.routes.ts` untuk menambahkan topik SSE `'attendance'` dan `'draft'` serta mapping `/api/attendance` → `['attendance', 'draft', 'calendar', 'settings']` dan `/api/drafts` → `['draft', 'attendance']`.

### Slice `M19e` — Unit Tests, Real-DB E2E & Quality Gate Backend
- [x] **`M19e.1`** Buat `tests/unit/attendance-geo.spec.ts` untuk menguji akurasi rumus Haversine (`TULT`, batas tepat `radius_meters`, di luar radius, koordinat ekstrem) dan batas waktu `HADIR` (`now === qrExpiresAt`) vs `TELAT` (`now > qrExpiresAt`).
- [x] **`M19e.2`** Buat `tests/e2e/m19-calendar-qr-attendance-draft.e2e-spec.ts` terhadap PostgreSQL nyata (mengikuti `ADR-004`, mencakup seluruh skenario happy path, 4 mode peserta, geofencing pass/fail, mode Online, re-open QR → `TELAT`, `WAJIB` vs `TAMBAHAN`, manual override, guard edit/hapus creator+Admin, isolasi `SELF_ONLY`, proteksi media `/uploads/attendance-selfies/*`, dan RBAC `401`/`403`/`400`/`409`).
- [x] **`M19e.3`** Jalankan gate kode: `npm run lint`, `npm run typecheck`, `npm run build` (4 workspace), unit test, dan full `npm run test:e2e` (`m0`–`m19`).
- [x] **`M19e.4`** Perbarui status slice `M19a`–`M19e` di dokumen ini setelah backend & E2E lulus.

### Slice `M19f` — `[Deferred — Pengembangan Ke Depan]` Frontend UI
- [ ] **`M19f.1`** Tambahkan metadata menu sidebar **`Kamera`** (`/kamera`, rule `'absensi.scan'`) dan **`Draft`** (`/draft`, rule `'draft.access'`) di `packages/shared` & komponen navigasi `apps/erp` (ikon Lucide sesuai UI Kit V2 `ADR-009`).
- [ ] **`M19f.2`** Tambahkan dependensi UI QR (`html5-qrcode` dan `qrcode.react`) di `apps/erp/package.json`.
- [ ] **`M19f.3`** Perbarui `apps/erp/src/app/(portal)/settings/page.tsx`:
  - Section **Absensi & Geofencing**: card **Master Lokasi Geofencing** (Tambah/Edit nama, lat, lng, radius, tombol *"Gunakan Lokasi Saat Ini"*, aktif/nonaktif, drag-and-drop `sort_order`, hapus).
  - Accordion RBAC Jabatan (`kalender.qr`, `absensi.scan`, `absensi.lokasi`, `draft.access`) dan section **Peran Rapat** (`Pembuat Rapat` & `Peserta Rapat`).
- [ ] **`M19f.4`** Perbarui `apps/erp/src/app/(portal)/kalender/page.tsx`:
  - Modal Tambah Agenda (`15U`): checkbox `Generate QR`, input jam & menit tutup QR, checkbox aktifkan lokasi + dropdown Master Lokasi (tidak dicentang = `Online`), dan selector 4 opsi peserta (`Semua Asisten Aktif`, `Panitia Proker` multi-select, `Divisi` multi-select, `Isi Sendiri`).
  - Modal Detail Agenda (`15V`): tetap tampil untuk semua asisten sebagai informasi; khusus Pembuat Rapat & `Admin` tampilkan QR Code (`qrcode.react`), tombol **Buka / Tutup QR**, atur jam tutup, serta sembunyikan tombol Edit/Hapus bagi non-creator non-Admin bila agenda ber-QR.
- [ ] **`M19f.5`** Buat halaman `apps/erp/src/app/(portal)/kamera/page.tsx`: langsung membuka kamera scanner (`html5-qrcode`) → ambil GPS browser → validasi `POST /api/attendance/scan/verify` → buka kamera depan ambil foto selfie → upload ke `/api/media/upload` (`folder: 'attendance-selfies'`) → submit `POST /api/attendance/check-in` dengan indikator status `Hadir` / `Telat`.
- [ ] **`M19f.6`** Buat halaman `apps/erp/src/app/(portal)/draft/page.tsx`: kerangka hub fleksibel dengan tab kategori tipe draft (tahap awal `Kehadiran Rapat`), tampilan rekap penuh + modal preview selfie + modal koreksi status manual + export CSV untuk Pembuat Rapat/`ALL`, dan tampilan ringkas `SELF_ONLY` untuk Peserta Rapat.

### Slice `M19g` — `[Deferred — Pengembangan Ke Depan]` Browser QA, Handoff MCP & Deploy
- [ ] **`M19g.1`** Jalankan Browser Visual & Interactive QA lokal (`1280x800` & `390x844`) pada `/settings`, `/kalender`, `/kamera`, dan `/draft`, memastikan `0` console errors dan `0 [OPEN]` di `docs/screens/problems.txt`.
- [ ] **`M19g.2`** Evaluasi kebutuhan sinkronisasi MCP tools (mis. `list_attendance_drafts` read-only bila diinginkan) di `docs/upcomming-progress/`.
- [ ] **`M19g.3`** Deploy ke VM `112` (termasuk sinkronisasi `nginx/default.conf` untuk proteksi `attendance-selfies`) dan verifikasi live di `https://erp.mobcommlab.my.id`.
- [ ] **`M19g.4`** Tutup status `M19` menjadi `done` di `docs/plan/m19-calendar-qr-attendance-draft.md`, `docs/roadmap.md`, dan `docs/decisions.md`.

---

## Schema

1. **`attendance_locations`:**
   - `id` (`UUID PK DEFAULT gen_random_uuid()`)
   - `name` (`TEXT NOT NULL UNIQUE`)
   - `latitude` (`DOUBLE PRECISION NOT NULL`)
   - `longitude` (`DOUBLE PRECISION NOT NULL`)
   - `radius_meters` (`INTEGER NOT NULL DEFAULT 100`)
   - `is_active` (`BOOLEAN NOT NULL DEFAULT TRUE`)
   - `sort_order` (`INTEGER NOT NULL DEFAULT 0`)
   - `created_at` (`TIMESTAMPTZ NOT NULL DEFAULT NOW()`)
   - `updated_at` (`TIMESTAMPTZ NOT NULL DEFAULT NOW()`)
2. **`meeting_role_permissions`:**
   - `id` (`UUID PK DEFAULT gen_random_uuid()`)
   - `meeting_role` (`TEXT NOT NULL`) — `'PEMBUAT_RAPAT' | 'PESERTA_RAPAT'`
   - `rule_key` (`TEXT NOT NULL`) — `'meeting.qr_control' | 'meeting.draft_view' | 'meeting.attendance_override' | 'meeting.export'`
   - `access_level` (`TEXT NOT NULL`) — `'ALLOWED' | 'DENIED' | 'FULL' | 'SELF_ONLY'`
   - `UNIQUE (meeting_role, rule_key)`
3. **`calendar_events` (alter):**
   - Tambahan `created_by` (`UUID NULL REFERENCES assistants(id) ON DELETE SET NULL`)
4. **`meeting_attendance_sessions`:**
   - `id` (`UUID PK DEFAULT gen_random_uuid()`)
   - `calendar_event_id` (`TEXT NOT NULL UNIQUE REFERENCES calendar_events(id) ON DELETE CASCADE`)
   - `created_by` (`UUID NOT NULL REFERENCES assistants(id) ON DELETE RESTRICT`)
   - `qr_token` (`TEXT NOT NULL UNIQUE`)
   - `qr_is_open` (`BOOLEAN NOT NULL DEFAULT TRUE`)
   - `qr_expires_at` (`TIMESTAMPTZ NOT NULL`)
   - `geofence_enabled` (`BOOLEAN NOT NULL DEFAULT TRUE`)
   - `location_id` (`UUID NULL REFERENCES attendance_locations(id) ON DELETE SET NULL`)
   - `location_name` (`TEXT NULL`)
   - `target_lat` (`DOUBLE PRECISION NULL`)
   - `target_lng` (`DOUBLE PRECISION NULL`)
   - `radius_meters` (`INTEGER NULL`)
   - `participant_mode` (`TEXT NOT NULL`) — `'ALL_ACTIVE' | 'PROKER_MEMBERS' | 'LAB_DIVISIONS' | 'CUSTOM_LIST'`
   - `participant_scope_ids` (`JSONB NOT NULL DEFAULT '[]'::jsonb`)
   - `created_at` (`TIMESTAMPTZ NOT NULL DEFAULT NOW()`)
   - `updated_at` (`TIMESTAMPTZ NOT NULL DEFAULT NOW()`)
5. **`meeting_attendance_records`:**
   - `id` (`UUID PK DEFAULT gen_random_uuid()`)
   - `session_id` (`UUID NOT NULL REFERENCES meeting_attendance_sessions(id) ON DELETE CASCADE`)
   - `assistant_id` (`UUID NOT NULL REFERENCES assistants(id) ON DELETE CASCADE`)
   - `participation_tag` (`TEXT NOT NULL`) — `'WAJIB' | 'TAMBAHAN'`
   - `status` (`TEXT NOT NULL DEFAULT 'TIDAK_HADIR'`) — `'HADIR' | 'TELAT' | 'TIDAK_HADIR'`
   - `checked_in_at` (`TIMESTAMPTZ NULL`)
   - `selfie_url` (`TEXT NULL`)
   - `checkin_lat` (`DOUBLE PRECISION NULL`)
   - `checkin_lng` (`DOUBLE PRECISION NULL`)
   - `distance_meters` (`INTEGER NULL`)
   - `is_manual_override` (`BOOLEAN NOT NULL DEFAULT FALSE`)
   - `override_by` (`UUID NULL REFERENCES assistants(id) ON DELETE SET NULL`)
   - `override_note` (`TEXT NULL`)
   - `created_at` (`TIMESTAMPTZ NOT NULL DEFAULT NOW()`)
   - `updated_at` (`TIMESTAMPTZ NOT NULL DEFAULT NOW()`)
   - `UNIQUE (session_id, assistant_id)`
6. **`draft_items`:**
   - `id` (`UUID PK DEFAULT gen_random_uuid()`)
   - `draft_type` (`TEXT NOT NULL`) — `'MEETING_ATTENDANCE'` *(extensible untuk tipe draft lain)*
   - `title` (`TEXT NOT NULL`)
   - `reference_id` (`TEXT NOT NULL`) — ID `meeting_attendance_sessions.id` untuk `MEETING_ATTENDANCE`
   - `owner_assistant_id` (`UUID NOT NULL REFERENCES assistants(id) ON DELETE RESTRICT`)
   - `status` (`TEXT NOT NULL DEFAULT 'ACTIVE'`)
   - `metadata_json` (`JSONB NOT NULL DEFAULT '{}'::jsonb`)
   - `created_at` (`TIMESTAMPTZ NOT NULL DEFAULT NOW()`)
   - `updated_at` (`TIMESTAMPTZ NOT NULL DEFAULT NOW()`)
   - `UNIQUE (draft_type, reference_id)`

---

## API & UI Scope

### Backend API (`apps/api`)
- **Master Lokasi Geofencing (`/api/attendance/locations`):**
  - `GET /api/attendance/locations` (`absensi.lokasi = ALLOWED` | `kalender.qr = ALLOWED` | `settings.access = ALLOWED`)
  - `POST /api/attendance/locations` (`absensi.lokasi = ALLOWED`)
  - `PUT /api/attendance/locations/reorder` (`absensi.lokasi = ALLOWED`)
  - `PATCH /api/attendance/locations/:id` (`absensi.lokasi = ALLOWED`)
  - `DELETE /api/attendance/locations/:id` (`absensi.lokasi = ALLOWED`)
- **Settings RBAC (`apps/api/src/routes/settings.routes.ts`):**
  - `GET /api/settings/rbac` & `PUT /api/settings/rbac/jabatan` (tambahan rule `kalender.qr`, `absensi.scan`, `absensi.lokasi`, `draft.access`)
  - `GET /api/settings/rbac/meeting-roles` & `PUT /api/settings/rbac/meeting-role` (`settings.access = ALLOWED` + anti-escalation `Admin`)
- **Kalender + Sesi QR (`apps/api/src/routes/calendar.routes.ts` & `attendance.routes.ts`):**
  - `GET /api/calendar` (tampilkan semua agenda + metadata QR aman)
  - `POST /api/calendar` (`kalender.lab = CRUD`; opsi `qr_attendance` membutuhkan `kalender.qr = ALLOWED`)
  - `PATCH /api/calendar/:eventId` & `DELETE /api/calendar/:eventId` (guard tambahan: bila ber-QR hanya Pembuat Rapat atau `Admin`)
  - `GET /api/attendance/sessions/:sessionId/qr` (Pembuat Rapat / `Admin` / `draft.access = ALL`)
  - `PATCH /api/attendance/sessions/:sessionId/qr-state` (Pembuat Rapat / `Admin` — Buka/Tutup QR & ubah `qr_expires_at`)
- **Scan Kamera & Selfie (`apps/api/src/routes/attendance.routes.ts` & `app.ts`):**
  - `POST /api/media/upload` (`folder = 'attendance-selfies'`)
  - `GET /uploads/attendance-selfies/*` (privat: pemilik selfie, Pembuat Rapat, `draft.access = ALL`, atau `Admin`)
  - `POST /api/attendance/scan/verify` (`absensi.scan = ALLOWED`)
  - `POST /api/attendance/check-in` (`absensi.scan = ALLOWED`)
- **Draft Fleksibel (`apps/api/src/routes/draft.routes.ts`):**
  - `GET /api/drafts` (`draft.access != HIDDEN`, terfilter per peran)
  - `GET /api/drafts/:id` (penuh untuk `PEMBUAT_RAPAT`/`ALL`/`Admin`; `SELF_ONLY` untuk `PESERTA_RAPAT`)
  - `PATCH /api/drafts/:id/attendance/:recordId` (koreksi status manual oleh `PEMBUAT_RAPAT` / `Admin`)
  - `GET /api/drafts/:id/export` (CSV export untuk `PEMBUAT_RAPAT` / `ALL` / `Admin`)

### Frontend UI (`apps/erp`) — `[Deferred — M19f]`
- `/settings` — Master Lokasi Geofencing + Accordion RBAC Jabatan & Peran Rapat
- `/kalender` — Modal Tambah/Edit Agenda (`Generate QR`, Jam/Menit Tutup, Geofencing/Online, 4 Opsi Peserta) & Modal Detail (`Tampilkan QR`, `Buka/Tutup QR`)
- Sidebar — Menu baru `Kamera` (`/kamera`) dan `Draft` (`/draft`)
- `/kamera` — Direct QR Scanner (`html5-qrcode`) → GPS → Selfie Capture → Check-In
- `/draft` — Hub Fleksibel (tab `Kehadiran Rapat`, rekap penuh + edit manual + export untuk Pembuat/`ALL`, tampilan `SELF_ONLY` untuk Peserta)

---

## E2E Scenarios (`tests/e2e/m19-calendar-qr-attendance-draft.e2e-spec.ts`)
1. **Master Lokasi Geofencing & RBAC Settings (`401`/`403`/`400`/`409`):** Jabatan tanpa `absensi.lokasi = ALLOWED` ditolak (`403`); jabatan berizin dapat membuat, mengedit, mengurutkan ulang, dan menonaktifkan lokasi; duplikat nama ditolak (`409`); koordinat/radius di luar batas ditolak (`400`); update `meeting_role_permissions` mematuhi anti-escalation.
2. **4 Mode Target Peserta Saat Buat Agenda + `Generate QR`:**
   - Mode `ALL_ACTIVE`: memasukkan asisten aktif saja (tidak mengikutkan `Non-Aktif`, `Alumni`, maupun jabatan `exclude_from_count` seperti `Admin`).
   - Mode `PROKER_MEMBERS` (multi-select >1 proker): melakukan union anggota aktif tanpa duplikasi.
   - Mode `LAB_DIVISIONS` (multi-select >1 divisi): mengambil asisten aktif pada divisi terpilih.
   - Mode `CUSTOM_LIST`: mengambil daftar asisten manual yang dipilih.
   - Seluruh agenda tetap muncul di `GET /api/calendar` untuk asisten non-peserta tanpa membocorkan `qr_token`.
3. **Check-In Geofencing Valid & Ditolak Di Luar Radius:** Asisten wajib scan QR dalam jarak `<= radius_meters` sebelum `qr_expires_at` + upload selfie → tercatat `HADIR` berlabel `WAJIB`; koordinat di luar radius ditolak `400 OUTSIDE_GEOFENCE` dan tidak membuat check-in.
4. **Mode Online (Checkbox Lokasi Tidak Dicentang):** Agenda tanpa geofencing mengizinkan check-in meski koordinat jauh/kosong selama QR aktif + selfie valid.
5. **Tutup QR, Buka Lagi Setelah Expired (`TELAT`), & Check-In Ganda (`409`):** Saat `qr_is_open = false`, scan ditolak `409 QR_CLOSED`; saat Pembuat Rapat membuka kembali QR setelah `qr_expires_at` lewat, check-in sukses tercatat **`TELAT`**; scan ulang oleh asisten yang sama ditolak `409 ALREADY_CHECKED_IN`.
6. **Peserta Non-Target (`Tambahan`):** Asisten aktif yang tidak masuk daftar target awal tetap bisa scan QR + selfie dan masuk tabel rekap berlabel **`TAMBAHAN`**.
7. **Guard Edit/Hapus Agenda Ber-QR:** Pemegang `kalender.lab = CRUD` lain selain Pembuat Rapat dan `Admin` ditolak `403` saat mencoba `PATCH` atau `DELETE` agenda yang memiliki sesi QR; Pembuat Rapat dan `Admin` berhasil.
8. **Isolasi `Draft` (`PEMBUAT_RAPAT` / `ALL` vs `PESERTA_RAPAT` `SELF_ONLY`):** Pembuat Rapat dan jabatan `draft.access = ALL` menerima daftar penuh peserta `WAJIB` + `TAMBAHAN` beserta `selfie_url`; peserta rapat berjabatan `SCOPED` hanya menerima status miliknya sendiri (data peserta lain tidak bocor di payload); asisten non-peserta tanpa `ALL` ditolak `403` pada detail draft.
9. **Koreksi Status Manual & Export CSV:** Pembuat Rapat (`meeting.attendance_override = ALLOWED`) dan `Admin` dapat mengubah status peserta dari `TIDAK_HADIR` menjadi `HADIR`/`TELAT` dan mengunduh CSV, tercatat di `audit_logs`; peserta biasa ditolak `403`.
10. **Proteksi Media Selfie Privat (`GET /uploads/attendance-selfies/*`):** Anonim ditolak (`401`), peserta lain ditolak (`403`), sedangkan pemilik selfie, Pembuat Rapat, `draft.access = ALL`, dan `Admin` mendapat `200`.
