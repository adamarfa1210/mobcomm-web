# m18-calendar-agenda-pagination-sorting — Pagination Panel Detail Agenda, Sorting Mulai Hari Ini & Filter Minggu Ini (Senin–Minggu) pada Kalender Lab & Calendar Proker

**Spec Reference:** `docs/build-spec.md` §2.3 & §2.5, `docs/decisions.md` (`ADR-005`, `ADR-010`, `ADR-012`, `ADR-013`, `ADR-016`, `ADR-023`, `ADR-025`, `ADR-028`), `docs/plan/m3-proker-jobdesk.md`, `docs/plan/m4-calendar-berita-cms.md`, `docs/plan/m14-calendar-categories-settings-rbac.md`  
**Status:** `done`  
**Created:** `2026-12-04`

---

## Konteks & Keputusan Desain (`2026-12-04`)

1. **Masalah Utama:**
   - Pada **Calendar Proker** (`/proker/[id]/calendar`), panel kanan **Detail Agenda Task Proker** merender seluruh task bulan aktif sekaligus tanpa batas halaman (`panelTasks.map(...)`), sehingga halaman memanjang terus ke bawah ketika jumlah task meningkat.
   - Pada **Kalender Lab** (`/kalender`), panel kanan saat ini masih berjudul **Agenda Minggu Ini**, memotong keras daftar dengan `events.slice(0, 6)` tanpa pagination (agenda ke-7 dst. tidak dapat diakses dari panel samping), dan mengurutkan dari tanggal paling awal sehingga agenda yang sudah lewat (misalnya `1 Des` saat hari ini `4 Des`) tetap tertahan di posisi paling atas meskipun hari berganti.
   - Belum ada tombol filter cepat untuk memfokuskan daftar agenda lab hanya pada minggu berjalan (**Senin s/d Minggu**) ketika banyak agenda masa depan jangka panjang sudah dicatat.
2. **Keputusan Desain Final (Disetujui User):**
   - **Kalender Lab (`/kalender`):**
     - Judul panel kanan diubah dari **`Agenda Minggu Ini`** menjadi **`Agenda Lab`**.
     - Menambahkan tombol filter/sorting **`Minggu Ini`** (toggle antara **`Semua`** [default] vs **`Minggu Ini`** dengan rentang tetap **Senin s/d Minggu** sesuai tanggal lokal hari ini; mendukung *overlap* agenda multi-hari `end_date >= weekStart && start_date <= weekEnd`, disertai label rentang tanggal ringkas saat mode `Minggu Ini` aktif).
     - **Pengurutan Mulai Hari Ini (`>= hari ini`) + Agenda Lewat sebagai Draft:** Agenda aktif/mendatang (`effectiveEndDate >= todayDateKey`, dengan `effectiveEndDate = end_date || start_date`) ditampilkan di posisi paling atas secara ascending (`start_date ASC`, `end_date ASC`, `title ASC`). Agenda yang sudah lewat (`effectiveEndDate < todayDateKey`) tetap ditampilkan di bawahnya sebagai **draft/lewat** (tampilan visual lebih lembut/muted dengan penanda/badge `Draft` / `Lewat`, tetap dapat diklik untuk membuka modal detail `15V`/edit/hapus, terurut dari yang paling baru lewat `start_date DESC`, `title ASC`).
     - **Pagination `6` agenda per halaman** (menghapus potongan keras `.slice(0, 6)`).
   - **Calendar Proker (`/proker/[id]/calendar`):**
     - **Pengurutan Mulai Hari Ini (`>= hari ini`) + Task Lewat sebagai Draft:** Task pada panel **Detail Agenda Task Proker** diurutkan agar task dengan `due_date >= todayDateKey` tampil di posisi paling atas (`due_date ASC`, tie-breaker non-`Done` sebelum `Done`, lalu `title ASC`), diikuti task yang sudah lewat (`due_date < todayDateKey`) di bawahnya sebagai **draft/lewat** (`due_date DESC`, `title ASC`), dan task tanpa tenggat (`due_date === null`, bila ada) di posisi paling akhir.
     - **Pagination `4` task per halaman** (disesuaikan dengan tinggi card task proker yang lebih besar dibanding card agenda lab).
   - **Tanpa Perubahan Skema DB & Non-Breaking API:** Tidak memerlukan migrasi tabel baru maupun perubahan kontrak breaking API (`GET /api/calendar` dan `GET /api/prokers/:id` tetap kompatibel penuh; RBAC existing tidak berubah). Logika kalender, rentang Senin–Minggu, sorting, dan pagination dipusatkan pada pure helper `apps/erp/src/lib/calendar-agenda.ts` dan komponen `apps/erp/src/components/ui/pagination.tsx`.

---

## Acceptance Criteria
- [x] **Pure Utility Kalender, Windowed `Pagination` & Unit Test (`M18a`):**
  - Pure helper `apps/erp/src/lib/calendar-agenda.ts` menangani penentuan `todayDateKey` lokal, kalkulasi rentang **Senin s/d Minggu** (termasuk hari Minggu, lintas bulan/tahun, dan tahun kabisat), pengecekan overlap rentang multi-hari, sorting mulai hari ini + draft lampau di bawah untuk Kalender Lab & Calendar Proker, serta `paginateItems` dengan clamping aman.
  - Komponen `apps/erp/src/components/ui/pagination.tsx` mendukung mode kompak/windowed (ellipsis `…` saat halaman banyak, prop `compact?: boolean`) agar muat di panel samping `lg:col-span-4` Desktop maupun Mobile `390px` tanpa merusak pemakaian existing.
  - Unit test `tests/unit/calendar-agenda.spec.ts` lulus untuk seluruh skenario batas.
- [x] **Frontend UI Kalender Lab (`/kalender`) (`M18b`):**
  - Judul panel kanan diubah dari `Agenda Minggu Ini` menjadi `Agenda Lab`.
  - Tersedia toggle filter `Semua` (default) vs `Minggu Ini` (rentang **Senin s/d Minggu** dengan label rentang tanggal ringkas saat aktif).
  - Daftar panel kanan diurutkan mulai hari ini (`>= todayDateKey`) di bagian atas dan agenda yang sudah lewat (`< todayDateKey`) di bagian bawah sebagai draft/lewat dengan tampilan muted + badge `Draft`, tetap dapat diklik untuk membuka modal detail `15V`.
  - Pagination menampilkan maksimal **6 agenda per halaman** (tanpa potongan keras `.slice(0, 6)`), otomatis reset ke halaman 1 saat filter berubah, melakukan clamp halaman saat data berubah via mutasi/SSE, serta menampilkan empty state kontekstual.
- [x] **Frontend UI Calendar Proker (`/proker/[id]/calendar`) (`M18c`):**
  - Panel `Detail Agenda Task Proker` diurutkan mulai hari ini (`>= todayDateKey`) di bagian atas, diikuti task yang sudah lewat (`< todayDateKey`) sebagai draft/lewat dengan tampilan muted + badge `Draft`, serta task tanpa tenggat di akhir.
  - Pagination menampilkan maksimal **4 task per halaman**, otomatis reset ke halaman 1 saat `divisionFilter`, bulan aktif, atau `selectedDateKey` berubah, dan melakukan clamp saat tenggat task diperbarui.
  - Seluruh aturan RBAC Calendar Proker (`ADR-023`: `canViewCalendar`, `canViewAllDivisionsCalendar`, `canManageCalendar`, `canManageAllDivisionsTask`, dan status `Paused`) tetap terjaga penuh.
- [x] **Quality Gate, Real-DB E2E, Browser QA & Docs Sync (`M18d`):**
  - `tests/e2e/m18-calendar-agenda-pagination-sorting.e2e-spec.ts` dan suite non-regresi (`18 passed | 1 skipped M17 todo`, `84` tests passed) + unit test (`9` passed) lulus pada PostgreSQL nyata.
  - ESLint file M18 (`0` error; `npm run lint` global hanya melaporkan 1 error pra-ada pada stub `tests/e2e/m17-notifications.e2e-spec.ts`), `typecheck`, `build` (4 workspace), Browser Visual & Interactive QA Desktop (`1280x800`) & Mobile (`390x844`), serta sinkronisasi docs (`roadmap.md`, `decisions.md`, `m18-*.md`) lulus.

---

## Gate
- [x] `lint` (ESLint file M18 lulus `0` error; global `npm run lint` tertahan 1 unused `expect` pada stub pra-ada `tests/e2e/m17-notifications.e2e-spec.ts`)
- [x] `typecheck` (`npm run typecheck` — 4 workspace + `tsconfig.e2e.json`)
- [x] `build` (`npm run build` — 4 workspace: `shared`, `api`, `mcp`, `erp`)
- [x] `unit` (`npx vitest run tests/unit` — 2 files / 9 tests passed)
- [x] `e2e` (`npm run test:e2e` — 18 files / 84 tests passed pada PostgreSQL nyata; `m17-notifications.e2e-spec.ts` 3 `todo`)
- [x] Browser Visual & Interactive QA Desktop (`1280x800`) & Mobile (`390x844`) pada `/kalender` dan `/proker/[id]/calendar` (`0` JS console errors & `0 [OPEN]` di `docs/screens/problems.txt`)
- [x] `vibecode check` (`8/8` required files, `0 [OPEN]` di `docs/screens/problems.txt`, `m18-*.md` bersih; 3 warning pra-ada pada `m12` & `r3`)

---

## Slices
| Slice | Scope | Status |
| :--- | :--- | :--- |
| `M18a` | **Pure Utility Kalender (`calendar-agenda.ts`), Windowed/Compact `Pagination` UI & Unit Tests** | `done` |
| `M18b` | **Update UI Kalender Lab (`/kalender`): Judul `Agenda Lab`, Filter `Minggu Ini` (Senin–Minggu), Sorting Mulai Hari Ini + Draft Lampau & Pagination 6 Item/Halaman** | `done` |
| `M18c` | **Update UI Calendar Proker (`/proker/[id]/calendar`): Sorting Mulai Hari Ini + Draft Lampau, Pagination 4 Item/Halaman & Sinkronisasi Reset Filter** | `done` |
| `M18d` | **Real-DB E2E (`m18`), Full Quality Gate (`lint`/`typecheck`/`build`/Unit/E2E), Browser Visual QA & Docs Sync** | `done` |

---

## Rincian Subtugas Detail Per Slice

### Slice `M18a` — Pure Utility Kalender, Windowed/Compact `Pagination` & Unit Tests
- [x] **`M18a.1`** Buat helper murni di `apps/erp/src/lib/calendar-agenda.ts`:
  - `getLocalTodayDateKey(now?: Date)`: menghasilkan string `YYYY-MM-DD` sesuai tanggal lokal perangkat.
  - `getMondayToSundayRange(referenceDate?: Date)`: menghitung `{ startDateKey, endDateKey }` dengan hari awal **Senin** dan hari akhir **Minggu** (menangani `getDay() === 0` [Minggu] mundur 6 hari ke Senin, perbatasan akhir bulan/tahun, dan tahun kabisat).
  - `isEventInDateRange(event, startDateKey, endDateKey)`: memeriksa apakah agenda 1 hari maupun multi-hari (`effectiveEnd = event.end_date || event.start_date`) beririsan dengan rentang `[startDateKey, endDateKey]` (`effectiveEnd >= startDateKey && event.start_date <= endDateKey`).
- [x] **`M18a.2`** Implementasikan fungsi sorting terstandar di `apps/erp/src/lib/calendar-agenda.ts`:
  - `sortCalendarEventsFromToday(events, todayDateKey)`: mengelompokkan agenda aktif/mendatang (`effectiveEnd >= todayDateKey`) di urutan atas terurut ascending (`start_date ASC`, `end_date ASC`, `title ASC`, dengan `isPast: false`), lalu agenda lampau (`effectiveEnd < todayDateKey`) di bawah sebagai draft terurut `start_date DESC`, `end_date DESC`, `title ASC` dengan `isPast: true`.
  - `sortProkerTasksFromToday(tasks, todayDateKey)`: mengelompokkan task aktif/mendatang (`due_date !== null && due_date >= todayDateKey`) di urutan atas terurut ascending (`due_date ASC`, non-`Done` sebelum `Done`, `title ASC`, dengan `isPast: false`), diikuti task lampau (`due_date !== null && due_date < todayDateKey`) di bawah sebagai draft terurut `due_date DESC`, `title ASC` dengan `isPast: true`, serta task tanpa tenggat (`due_date === null`) di posisi paling akhir (`isPast: false`).
- [x] **`M18a.3`** Implementasikan `paginateItems<T>(items, currentPage, pageSize)` di `apps/erp/src/lib/calendar-agenda.ts` yang mengembalikan `{ items, currentPage, totalPages, totalItems, startIndex, endIndex }` dengan clamping aman `1..totalPages` agar perubahan jumlah data (hapus/filter/update) tidak pernah menghasilkan halaman kosong.
- [x] **`M18a.4`** Tingkatkan `apps/erp/src/components/ui/pagination.tsx` dengan mode *windowed/compact* (menampilkan elipsis `…` saat `totalPages > 5` dan opsi prop `compact?: boolean`) tanpa mengubah perilaku default pemakaian existing, sehingga tetap muat dan terbaca jelas di panel kanan `lg:col-span-4` Desktop (`1280px`) maupun Mobile (`390px`).
- [x] **`M18a.5`** Buat unit test `tests/unit/calendar-agenda.spec.ts` yang menguji seluruh kasus batas: hari Minggu (`getDay() === 0`) menghasilkan Senin–Minggu yang tepat, transisi akhir bulan & akhir tahun, agenda multi-hari yang mulai sebelum hari ini dan berakhir hari ini/nanti, perubahan `todayDateKey` otomatis menurunkan agenda kemarin ke bagian draft di bawah, sorting `due_date === null` di Proker, serta `paginateItems` dengan `pageSize = 6` (Lab), `pageSize = 4` (Proker), dan clamping halaman melebihi batas.

### Slice `M18b` — Frontend UI Kalender Lab (`/kalender`)
- [x] **`M18b.1`** Ubah judul panel kanan di `apps/erp/src/app/(portal)/kalender/page.tsx` dari `Agenda Minggu Ini` menjadi **`Agenda Lab`**.
- [x] **`M18b.2`** Tambahkan kontrol filter mode (`'ALL' | 'THIS_WEEK'`, default `'ALL'`) pada header panel `Agenda Lab` berupa tombol toggle bergaya UI Kit V2 (**`Semua`** vs **`Minggu Ini`**) dan tampilkan rentang tanggal ringkas **Senin–Minggu** saat mode `Minggu Ini` aktif.
- [x] **`M18b.3`** Terapkan `isEventInDateRange` (saat mode `Minggu Ini` aktif) dan `sortCalendarEventsFromToday` pada daftar panel `Agenda Lab`, lalu tampilkan agenda yang sudah lewat (`isPast === true`) di bawah dengan gaya visual draft yang lebih redup serta badge/penanda `Draft` yang tetap interaktif (klik membuka modal Detail `15V` untuk lihat/edit/hapus).
- [x] **`M18b.4`** Ganti potongan keras `events.slice(0, 6)` dengan `paginateItems(..., agendaPage, 6)` dan render komponen `<Pagination compact showPageLabel />` di footer panel `Agenda Lab` (tampil saat `totalPages > 1` atau konsisten dengan indikator halaman yang rapi), lengkap dengan reset ke halaman `1` saat mode filter `Semua`/`Minggu Ini` diganti, clamp halaman aman saat agenda dihapus atau diperbarui lewat SSE, dan empty state kontekstual untuk `Minggu Ini` vs `Semua`.
- [x] **`M18b.5`** Pastikan tata letak panel kanan tetap seimbang secara vertikal (`flex flex-col`, tanpa mendorong tinggi halaman memanjang, responsif di `1280x800` & `390x844`) dan tidak menyebabkan regresi pada grid kalender kiri (`11`) maupun modal `15U`/`15V`/`15W`.

### Slice `M18c` — Frontend UI Calendar Proker (`/proker/[id]/calendar`)
- [x] **`M18c.1`** Tambahkan `todayDateKey` lokal dan terapkan `sortProkerTasksFromToday` pada `panelTasks` di `apps/erp/src/app/(portal)/proker/[id]/calendar/page.tsx` sehingga task mulai hari ini (`>= todayDateKey`) selalu muncul paling atas dan task yang sudah lewat tetap tampil di bawah sebagai draft/lewat.
- [x] **`M18c.2`** Terapkan pembeda visual lembut (background/teks muted + badge `Draft`) pada card task yang sudah lewat (`isPast === true`) tanpa menghilangkan badge divisi (termasuk task `Semua Divisi`), badge status (`Pending`/`On Progress`/`Done`), tanggal tenggat, dan tombol `Buka Detail Task`.
- [x] **`M18c.3`** Implementasikan pagination client-side dengan **`pageSize = 4`** (`paginateItems(..., taskPage, 4)`) dan komponen `<Pagination compact showPageLabel />` pada footer panel `Detail Agenda Task Proker`.
- [x] **`M18c.4`** Pastikan reset ke halaman `1` berjalan otomatis saat user mengganti `divisionFilter`, mengganti bulan (`handlePrevMonth`/`handleNextMonth`), atau mengklik/membatalkan tanggal di grid (`selectedDateKey`), serta lakukan clamping halaman yang aman saat tenggat waktu task diubah (`handleSaveDueDate`) atau data proker disegarkan via SSE.
- [x] **`M18c.5`** Verifikasi seluruh guard RBAC Calendar Proker (`ADR-023`: `canViewCalendar`, `canViewAllDivisionsCalendar`, `canManageCalendar`, `canManageAllDivisionsTask`, serta proker berstatus `Paused`) tetap berfungsi identik.

### Slice `M18d` — Real-DB E2E, Full Quality Gate, Browser Visual QA & Docs Sync
- [x] **`M18d.1`** Buat dan jalankan real-DB E2E test `tests/e2e/m18-calendar-agenda-pagination-sorting.e2e-spec.ts` pada PostgreSQL nyata (skenario dataset multi-tanggal Kalender Lab & Calendar Proker, RBAC `401`/`403`, validasi `400`, dan verifikasi payload mendukung kebutuhan sorting & pagination).
- [x] **`M18d.2`** Jalankan full quality gate lokal: ESLint file M18 (`0` error), `npm run typecheck`, `npm run build` (4 workspace: `shared`, `api`, `mcp`, `erp`), unit test (`tests/unit/calendar-agenda.spec.ts` + unit existing), dan `npm run test:e2e`.
- [x] **`M18d.3`** Lakukan Browser Visual & Interactive QA lokal pada `/kalender` dan `/proker/[id]/calendar` di Desktop (`1280x800`) dan Mobile (`390x844`): verifikasi batas 6 item/halaman (Lab) & 4 item/halaman (Proker), tombol `Minggu Ini` Senin–Minggu, posisi agenda/task mulai hari ini di atas & lampau sebagai draft di bawah, interaksi pagination & modal detail, serta pastikan `0` JS console errors dan `0 [OPEN]` di `docs/screens/problems.txt`.
- [x] **`M18d.4`** Jalankan `vibecode check` (`8/8` required files, `0 [OPEN]` di `docs/screens/problems.txt`, `m18-*.md` bersih).
- [x] **`M18d.5`** Sinkronkan status akhir di `docs/plan/m18-calendar-agenda-pagination-sorting.md`, `docs/roadmap.md`, dan catat keputusan arsitektur/UX pada `docs/decisions.md` (`ADR-028`).

---

## Schema
- Tidak ada perubahan skema PostgreSQL maupun migrasi database baru (`calendar_events`, `calendar_categories`, dan `proker_tasks` tetap menggunakan struktur existing).

---

## API & UI Scope

### Backend API (`apps/api`)
- Tidak ada perubahan breaking pada endpoint API:
  - `GET /api/calendar` — tetap mengembalikan `{ calendar_config, events, categories }` untuk Kalender Lab.
  - `GET /api/prokers/:id` — tetap mengembalikan `calendar_tasks` / `tasks` dengan RBAC & filter `ADR-023`.

### Frontend UI (`apps/erp`)
- `apps/erp/src/lib/calendar-agenda.ts` *(baru)* — pure utility kalkulasi rentang Senin–Minggu, sorting mulai hari ini + draft lampau, dan pagination clamping.
- `apps/erp/src/components/ui/pagination.tsx` — dukungan mode `compact` / *windowed* ellipsis untuk panel samping sempit (`lg:col-span-4`) & mobile.
- `apps/erp/src/app/(portal)/kalender/page.tsx` — judul `Agenda Lab`, tombol filter `Semua` vs `Minggu Ini` (Senin–Minggu), sorting mulai hari ini + draft lampau di bawah, dan pagination **6** agenda/halaman.
- `apps/erp/src/app/(portal)/proker/[id]/calendar/page.tsx` — sorting `Detail Agenda Task Proker` mulai hari ini + draft lampau di bawah, pagination **4** task/halaman, dan reset/clamp halaman saat filter berubah.

### Tests (`tests`)
- `tests/unit/calendar-agenda.spec.ts` *(baru)* — unit test pure helper sorting, Senin–Minggu, dan pagination.
- `tests/e2e/m18-calendar-agenda-pagination-sorting.e2e-spec.ts` *(baru)* — real-DB E2E test alur data kalender lab & calendar proker + RBAC + validasi.

---

## E2E Scenarios (`tests/e2e/m18-calendar-agenda-pagination-sorting.e2e-spec.ts`)
1. **Happy Path Kalender Lab (> 6 Agenda Lintas Waktu & Multi-Hari):** Membuat 8+ agenda nyata di PostgreSQL (terdiri dari agenda yang sudah lewat `< today`, agenda hari ini `= today`, agenda multi-hari yang melewati hari ini, agenda dalam minggu Senin–Minggu, dan agenda bulan/minggu masa depan jauh), memverifikasi `GET /api/calendar` mengembalikan seluruh agenda, serta memverifikasi output `sortCalendarEventsFromToday`, filter `Minggu Ini` (`getMondayToSundayRange`), dan `paginateItems(..., 6)` menempatkan agenda hari ini di halaman 1 posisi atas dan agenda lampau sebagai draft di bagian bawah.
2. **Happy Path Calendar Proker (> 4 Task Lintas Waktu & Filter Divisi):** Membuat 6+ task Kanban dengan tenggat bervariasi (`< today`, `= today`, `> today`, lintas divisi & `is_all_divisions = true`) pada sebuah proker, memverifikasi `GET /api/prokers/:id` mengembalikan `calendar_tasks` ter-filter divisi secara akurat, serta memverifikasi `sortProkerTasksFromToday` + `paginateItems(..., 4)` membagi daftar menjadi beberapa halaman dengan task hari ini di paling atas dan task lampau sebagai draft di bawah.
3. **RBAC Kalender Lab & Calendar Proker (`401`/`403`):** Memastikan request anonim ditolak `401`, jabatan dengan `kalender.lab = HIDDEN` ditolak `403` pada `/api/calendar`, dan anggota proker dengan `proker.calendar.visibility = HIDDEN` atau `OWN_DIVISION` hanya memperoleh scope yang diizinkan (`403` saat mutasi tenggat tanpa izin `proker.calendar.manage`).
4. **Validasi Input Kalender & Tenggat Task (`400`):** Memastikan `POST /api/calendar` menolak `end_date < start_date` / judul < 3 karakter (`400`), dan `PATCH /api/prokers/:id/tasks/:taskId/due-date` menolak format tanggal tidak valid (`400`).
