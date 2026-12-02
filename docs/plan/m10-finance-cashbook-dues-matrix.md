# m10-finance-cashbook-dues-matrix — Sinkronisasi Keuangan Bendahara (Tab `MASTER` & Matriks `UANG KAS` 12 Bulan)

**Spec Reference:** `docs/build-spec.md` §2.3, §2.6, `docs/decisions.md` (`ADR-013`, `ADR-016`, `ADR-018`, `ADR-019`, `ADR-022`), `docs/plan/m2-keuangan-kas.md`  
**Sumber Data Referensi:**
- Cashflow Bendahara (`CASHFLOW MOBILECOMM LAB 2026/2027` — tab `MASTER` & `UANG KAS`): `https://docs.google.com/spreadsheets/d/1fA2UGWvwDRERHL_hL8BB2cwFMyFcFbpVxmdu7Kj8Rvc/edit?usp=sharing`
- Daftar Asisten (`Daftar Asisten Mobilecomm Laboratory 26/27` — tab `Daftar Asisten` & `Tanpa Divisi dan Angkatan`): `https://docs.google.com/spreadsheets/d/1gC1w7aNKcX0hF_GD5qhZURPg4WJSsfP_95hYf9o0tx4/edit?usp=drive_link`

**Status:** `in_progress`

---

## Konteks & Baseline Audit (`2026-12-01`)
1. **Kondisi Database Produksi VM `112` Saat Ini:**
   - Tabel `finance_transactions` saat ini berisi **`0` baris**.
   - Tabel `assistants` berisi **`29` baris** (`1` akun sistem `101010` / `Admin` + **`28` asisten aktif**; `11` sudah menyelesaikan onboarding & `17` masih berstatus `Onboarding` dengan `full_name = NULL`).
   - Tabel `prokers` berisi **`1` baris** (`Open Recruitment 2026`).
2. **Keputusan Pengecualian Anggota Keluar:**
   - **`Rafif Raissa Widyanto` (`NIM: 101012300291`, baris `27` pada tab `UANG KAS`, `0` bulan terbayar)** **dilewatkan** atas arahan user karena sudah bukan anggota Mobcomm.
   - Dengan pengecualian tersebut, subjek tab `UANG KAS` berjumlah tepat **`28` asisten aktif** yang cocok **100% (28/28)** dengan 28 NIM non-Admin yang sudah terdaftar di PostgreSQL VM `112`.
3. **Baseline Angka Sumber (Terverifikasi dari CSV Spreadsheet `2026-12-01`):**
   - **Tab `MASTER` (`LAPORAN KAS MASUK DAN KELUAR`):**
     - **54 transaksi bernominal** (`NO 1`–`54`, rentang tanggal `04/06/2026` s/d `28/11/2026`; baris `55` `30/11/2026 Uang Kas` belum bernominal dan baris `56` kosong):
       - **31 Pemasukan (`IN`):** total **`Rp6.978.684`** (termasuk baris `"Uang Kas"` = `Rp2.630.000` dan `"Uang Kas Lama"` = `Rp428.684`).
       - **23 Pengeluaran (`OUT`):** total **`Rp5.443.598`**.
       - **Saldo Akhir (`TOTAL`):** **`Rp1.535.086`**.
       - Sebaran bulan transaksi: `2026-06` (`11`), `2026-08` (`2`), `2026-09` (`18`), `2026-10` (`14`), `2026-11` (`9`).
       - **14 transaksi** memiliki tautan bukti nota Google Drive pada kolom `KET/BUKTI`.
     - Catatan kotak kanan `MASTER`: `CADANGAN = Rp634.350`, `TOTAL KESELURUHAN = Rp2.169.436`.
   - **Tab `UANG KAS` (`UANG KAS MOBCOMM 2026/2027` — 28 Asisten Aktif, tanpa Rafif):**
     - Periode 12 bulan: **`2026-06` (`JUNI`) s/d `2027-05` (`MEI`)**, tarif **`Rp15.000/bulan`** (target **`Rp180.000/asisten/tahun`**).
     - Total target 28 asisten: **`Rp5.040.000`**.
     - Total bulan terbayar (`TRUE`): **`202` centang** = **`Rp3.030.000`**.
     - Total sisa pembayaran 28 asisten: **`Rp2.010.000`**.
4. **Keputusan Desain yang Telah Disepakati (`2026-12-02`):**
   - **`OQ-M10-1` (`CADANGAN Rp634.350`):** `CADANGAN Rp634.350` ikut dimasukkan ke `finance_transactions` (`type = 'IN'`, `category = 'Pemasukan'`, `status = 'Approved'`) dengan keterangan **`Cadangan`** (`external_ref = 'sheet:master:2026-2027:cadangan'`). Total impor `MASTER` menjadi **55 transaksi** (`32` `IN` = **`Rp7.613.034`**, `23` `OUT` = **`Rp5.443.598`**, Saldo Akhir = **`Rp2.169.436`**).
   - **`OQ-M10-2` (Relasi `UANG KAS` vs `MASTER` & Auto-Ledger `IN`):** Impor historis `M10e` (`202` centang `TRUE`) tetap terpisah (`transaction_id = NULL`) agar tidak menggandakan saldo `MASTER`. Namun untuk penggunaan selanjutnya di UI tab `Iuran Uang Kas`, saat Bendahara mencentang lunas (`is_paid = true`), sistem otomatis mencatat transaksi kas **`IN`** (`category = 'Kas Asisten'`, `status = 'Approved'`) ke `finance_transactions` dan menautkannya via `assistant_dues_payments.transaction_id` (dan jika entri bertautan di-uncheck kembali, transaksi tertaut ikut dihapus agar saldo tetap akurat).
   - **`OQ-M10-3` (Pre-fill Nama `Onboarding` & Bukti Nota):** `full_name` 17 akun `Onboarding` di-*pre-fill* dari `Daftar Asisten 26/27` dengan tetap menjaga `profile_completed = false`. 14 tautan Google Drive historis disimpan sebagai link eksternal pada `proof_url` (ditampilkan sebagai tombol buka link di modal `15E-B`), sementara fitur upload & preview bukti nota gambar (`.webp`) tetap dipertahankan untuk transaksi baru ke depan.

---

## Acceptance Criteria
- [ ] **Tanggal Transaksi & Running Balance (`MASTER` Parity):**
  - Tabel `finance_transactions` memiliki kolom `transaction_date` (`text`, format `YYYY-MM-DD`, NOT NULL, backfill idempoten dari `created_at` untuk data existing) dan opsional `external_ref` (`text`, UNIQUE nullable) untuk menjamin idempotensi import historis.
  - `GET /api/finance/summary` mengelompokkan grafik arus kas bulanan (`cashflow_series`) berdasarkan `transaction_date`, sehingga transaksi historis `Jun–Nov 2026` terpetakan ke bulan sebenarnya.
  - `GET /api/finance/transactions` mengurutkan transaksi berdasarkan `transaction_date DESC, created_at DESC` dan menyertakan `running_balance` kumulatif untuk transaksi `Approved`.
  - Form `+ Catat Kas` (`15R`) dan `+ Ajukan Keuangan` (`15S`) mendukung input `Tanggal Transaksi` (default hari ini), dan tabel `Transaksi & Persetujuan` (`09-B`) menampilkan kolom `Tanggal` serta `Saldo` (`running_balance`).
- [ ] **Dukungan Bukti Nota Eksternal (Google Drive) & Upload `.webp`:**
  - Modal `Detail Transaksi & Bukti Nota` (`15E-B`) menampilkan preview `<img>` untuk file gambar lokal (`/uploads/...` / ekstensi gambar), serta tombol aksi **`Buka Bukti Eksternal ↗`** yang aman (`target="_blank" rel="noopener noreferrer"`) bila `proof_url` berupa tautan Google Drive atau URL dokumen eksternal.
- [ ] **Skema, API & UI Matriks Iuran `UANG KAS` (12 Bulan per Asisten):**
  - Tersedia tabel `finance_dues_periods` (metadata periode `2026/2027`, bulan awal `2026-06`, durasi `12` bulan, tarif `15000`) dan `assistant_dues_payments` (`assistant_id` FK → `assistants.id`, `period_key`, `month_key` `YYYY-MM`, `is_paid`, `amount`, `paid_at`, `updated_by`, `transaction_id` nullable).
  - Endpoint `GET /api/finance/dues` (`kas.asisten` `CRUD` | `VIEW_ONLY`) mengembalikan daftar seluruh asisten aktif non-`exclude_from_count` (mengecualikan `Admin` sesuai `ADR-022`), terurut konsisten, lengkap dengan status 12 bulan (`2026-06`..`2027-05`), `paid_months_count`, `paid_amount`, `remaining_amount`, dan ringkasan total (`total_target`, `total_collected`, `total_remaining`).
  - Endpoint `PUT /api/finance/dues/toggle` dan `PUT /api/finance/dues/bulk` (`kas.asisten = CRUD`) mengubah status pembayaran bulanan secara atomik, mencatat `audit_logs`, dan memublikasikan topik invalidasi `RealtimeEventBus` (`['finance', 'dashboard']`).
  - Halaman `/keuangan` memiliki tab underline ke-3 **`Iuran Uang Kas`** (selaras UI Kit V2 NeoDB Cansaas) dengan matriks checklist 12 bulan (`JUNI`–`MEI`), kolom `Sisa Pembayaran`, pencarian nama/NIM, filter status (`Semua | Lunas | Belum Lunas`), dan kontrol edit hanya untuk jabatan berizin `kas.asisten = CRUD`.
- [ ] **Sinkronisasi MCP Server (`ADR-019`, `ADR-021`, `ADR-022`):**
  - `list_finance_summary` & `list_finance_transactions` menyertakan `transaction_date` dan ringkasan iuran kas.
  - Tersedia atomic read tool baru `list_assistant_dues` (`kas.asisten` `CRUD` | `VIEW_ONLY`) untuk memeriksa status iuran & tunggakan per asisten/bulan melalui konektor AI (tanpa melanggar guardrail zero-delete & zero-ACC).
- [ ] **Migrasi Data Historis Bendahara Idempoten (`28` Asisten Aktif & `54` Transaksi `MASTER`):**
  - Tersedia skrip import idempoten yang memuat `54` transaksi bernominal `MASTER` + `1` entri `Cadangan` (`55` total baris: `IN = Rp7.613.034`, `OUT = Rp5.443.598`, `Saldo = Rp2.169.436`, 14 link bukti Drive, aktor `Dyza Azalia` / `101012400041` Bendahara Lab) dan `202` centang `TRUE` pada `28` asisten aktif (melewati `Rafif Raissa Widyanto` / `101012300291`), serta lolos verifikasi rekonsiliasi saldo.
- [ ] **Quality Gate & Real-DB E2E:**
  - `tests/e2e/m10-finance-cashbook-dues-matrix.e2e-spec.ts` dan seluruh suite `m0`–`m9` lulus pada PostgreSQL nyata, `lint` + `typecheck` + `build` lulus, dan Browser Visual QA menghasilkan `0` `[OPEN]` di `docs/screens/problems.txt`.

---

## Gate
- [x] `lint`
- [x] `typecheck`
- [x] `build` (4 workspace: `shared`, `api`, `mcp`, `erp`)
- [x] `e2e` (`tests/e2e/m10-finance-cashbook-dues-matrix.e2e-spec.ts` + non-regresi `m0`–`m9` pada PostgreSQL nyata)
- [x] Browser Visual & Interactive QA Desktop (`1280x800`) & Mobile (`390x844`) pada `/keuangan` (3 tab) & `/keuangan/pengajuan` (`0` JS console errors & `0` `[OPEN]` di `docs/screens/problems.txt`)
- [ ] Deploy VM `112` (`proxmox-access-rules.md`), eksekusi migrasi & import idempoten data Bendahara, serta verifikasi live rekonsiliasi angka di `https://erp.mobcommlab.my.id/keuangan`

---

## Slices
| Slice | Scope | Status |
| :--- | :--- | :--- |
| `M10a` | **Kontrak Shared, Skema DB (`transaction_date`, `finance_dues_periods`, `assistant_dues_payments`) & Migrasi Idempoten** | `done` |
| `M10b` | **Backend API Keuangan (`transaction_date`, Running Balance `Approved`, & CRUD Matriks Iuran `UANG KAS`)** | `done` |
| `M10c` | **Frontend UI `/keuangan` & `/keuangan/pengajuan` (Tab `Iuran Uang Kas` 12 Bulan, Kolom Tanggal/Saldo, External Proof Viewer)** | `done` |
| `M10d` | **Sinkronisasi MCP Server (`transaction_date` + Atomic Read Tool `list_assistant_dues`) & Update `docs/mcp-setup.md`** | `done` |
| `M10e` | **Skrip Import Idempoten Data Bendahara (`54` Transaksi `MASTER` & `28` Asisten / `202` Centang `UANG KAS`, Skip Rafif)** | `done` |
| `M10f` | **Real-DB E2E Tests, Full Automated Gate, Browser Visual QA & Deploy Produksi VM `112`** | `in_progress` |

---

## Rincian Subtugas Detail Per Slice

### Slice `M10a` — Kontrak Shared, Skema DB & Migrasi Idempoten
- [ ] **`M10a.1` Kontrak Shared (`packages/shared/src/index.ts`):**
  - Tambahkan field opsional `transaction_date` (validasi `YYYY-MM-DD`) pada `CreateFinanceRequestInputSchema` dan `CreateDirectCashTransactionInputSchema`.
  - Tambahkan Zod schema untuk matriks iuran kas: `DuesPeriodKeySchema` (`YYYY/YYYY`), `DuesMonthKeySchema` (`YYYY-MM`), `ToggleAssistantDuesInputSchema` (`assistant_id`, `period_key`, `month_key`, `is_paid`, opsional `sync_to_cashbook?: boolean`), `BulkUpdateAssistantDuesInputSchema` (`period_key`, `updates: Array<{ assistant_id, month_key, is_paid }>` maks. `400` item), dan `UpdateDuesPeriodInputSchema`.
- [ ] **`M10a.2` Skema Drizzle (`apps/api/src/db/schema.ts`):**
  - Perluas `financeTransactions` dengan `transaction_date: text('transaction_date').notNull()` (default diisi tanggal hari ini saat insert bila tidak dikirim) dan `external_ref: text('external_ref').unique()` (nullable, khusus anti-duplikat import).
  - Tambahkan tabel `financeDuesPeriods` (`period_key` PK, `label`, `start_month`, `months_count`, `monthly_amount`, `is_active`, `created_at`, `updated_at`).
  - Tambahkan tabel `assistantDuesPayments` (`id` uuid PK, `assistant_id` FK → `assistants.id` `ON DELETE CASCADE`, `period_key` FK → `finance_dues_periods.period_key` `ON DELETE CASCADE`, `month_key` `YYYY-MM`, `is_paid` boolean, `amount` integer, `paid_at` timestamptz nullable, `transaction_id` uuid nullable FK → `finance_transactions.id` `ON DELETE SET NULL`, `updated_by` uuid nullable FK → `assistants.id` `ON DELETE SET NULL`, `updated_at` timestamptz) dengan `UNIQUE(assistant_id, period_key, month_key)`.
- [ ] **`M10a.3` Migrasi SQL Idempoten & Seed Default (`apps/api/src/db/index.ts`):**
  - Tambahkan `ALTER TABLE finance_transactions ADD COLUMN IF NOT EXISTS transaction_date TEXT;` diikuti backfill `UPDATE finance_transactions SET transaction_date = to_char(created_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD') WHERE transaction_date IS NULL;` lalu `ALTER COLUMN transaction_date SET NOT NULL`.
  - Tambahkan `ALTER TABLE finance_transactions ADD COLUMN IF NOT EXISTS external_ref TEXT;` + `CREATE UNIQUE INDEX IF NOT EXISTS finance_transactions_external_ref_idx ON finance_transactions(external_ref) WHERE external_ref IS NOT NULL;`.
  - Tambahkan `CREATE TABLE IF NOT EXISTS finance_dues_periods (...)` dan `CREATE TABLE IF NOT EXISTS assistant_dues_payments (...)` + seed idempoten periode aktif `'2026/2027'` (`start_month = '2026-06'`, `months_count = 12`, `monthly_amount = 15000`, `is_active = true`).
- [ ] **`M10a.4` Build Shared Check:**
  - Jalankan `npm run build --workspace=@mobcomm/shared` dan pastikan `typecheck` tidak pecah pada consumer `api`/`erp`.

### Slice `M10b` — Backend API Keuangan & Matriks Iuran `UANG KAS`
- [ ] **`M10b.1` Perbarui Agregasi Grafik & Summary (`GET /api/finance/summary` di `apps/api/src/routes/finance.routes.ts`):**
  - Kelompokkan `cashflow_series` berdasarkan `tx.transaction_date.slice(0, 7)` (`YYYY-MM`), bukan `created_at` UTC, agar transaksi historis tampil di bulan aslinya.
  - Tambahkan ringkasan iuran kas periode aktif pada payload `summary` (`dues_period_key`, `dues_collected`, `dues_target`, `dues_remaining`) agar KPI ringkasan dan tab `UANG KAS` selaras.
- [ ] **`M10b.2` Perbarui List & Create Transaksi (`GET/POST /api/finance/transactions`, `POST /api/finance/requests`, `PATCH /api/finance/requests/:id/resubmit`):**
  - Terima `transaction_date` (default tanggal lokal `Asia/Jakarta` hari ini `YYYY-MM-DD`), simpan ke `finance_transactions`.
  - Pada `GET /api/finance/transactions`, hitung `running_balance` kumulatif untuk transaksi berstatus `Approved` (diurut kronologis naik `transaction_date ASC, created_at ASC`, lalu dikembalikan terurut terbaru di atas `transaction_date DESC, created_at DESC`), serta dukung filter opsional `?month=YYYY-MM`.
- [ ] **`M10b.3` Endpoint Read Matriks Iuran (`GET /api/finance/dues`):**
  - Guard `requireJabatanPermission('kas.asisten', ['CRUD', 'VIEW_ONLY'])`.
  - Terima query opsional `?period=2026/2027` (default periode `is_active = true`), `?search=` (nama/NIM), dan `?payment_status=ALL|LUNAS|BELUM_LUNAS`.
  - Ambil seluruh asisten berstatus `Aktif` dengan `jabatan.exclude_from_count = false` (otomatis mengecualikan `Admin` sesuai `ADR-022`), susun urutan konsisten (abjad `full_name`/`nim` atau opsi `sort=name|hierarchy`), gabungkan dengan `assistant_dues_payments` untuk 12 bulan (`2026-06`..`2027-05`), lalu kembalikan `period`, `months[]`, `summary` (`assistant_count`, `paid_slots`, `total_target`, `total_collected`, `total_remaining`), dan `rows[]` (`assistant_id`, `nim`, `full_name`, `profile_completed`, `jabatan_name`, `division_name`, `payments` per `month_key`, `paid_months_count`, `paid_amount`, `remaining_amount`).
- [ ] **`M10b.4` Endpoint Write Matriks Iuran (`PUT /api/finance/dues/toggle` & `PUT /api/finance/dues/bulk`):**
  - Guard `requireJabatanPermission('kas.asisten', ['CRUD'])`.
  - Validasi bahwa `period_key` terdaftar di `finance_dues_periods`, `month_key` termasuk dalam 12 bulan periode tersebut (`400 INVALID_DUES_MONTH`), dan `assistant_id` valid & bukan jabatan `exclude_from_count` (`404`/`400`).
  - Lakukan upsert atomik (`onConflictDoUpdate`) pada `assistant_dues_payments` dalam `db.transaction` (untuk bulk); saat `is_paid` berubah menjadi `true` lewat UI/API, otomatis buat transaksi `IN` (`category = 'Kas Asisten'`, `status = 'Approved'`, `amount = monthly_amount`) di `finance_transactions` dan tautkan via `transaction_id` (serta hapus/batalkan transaksi tertaut tersebut bila `is_paid` di-uncheck kembali), catat `audit_logs` (`TOGGLE_ASSISTANT_DUES` / `BULK_UPDATE_ASSISTANT_DUES`), dan publikasikan `RealtimeEventBus` topik `['finance', 'dashboard']`.
- [ ] **`M10b.5` Endpoint Pengaturan Periode Iuran (`PATCH /api/finance/dues/period` — Opsional/CRUD):**
  - Guard `kas.asisten = CRUD` untuk mengubah `monthly_amount` / membuat periode kepengurusan baru (`2027/2028`) di masa depan tanpa ubah kode.

### Slice `M10c` — Frontend UI `/keuangan` & `/keuangan/pengajuan`
- [ ] **`M10c.1` Tab Underline ke-3 `Iuran Uang Kas` di `apps/erp/src/app/(portal)/keuangan/page.tsx`:**
  - Tambahkan `{ id: 'iuran', label: 'Iuran Uang Kas' }` pada `KEUANGAN_PAGE_TABS` (`Ringkasan & Arus Kas` | `Transaksi & Persetujuan` | `Iuran Uang Kas`).
  - Tampilkan 3 kartu ringkasan periode aktif (`Target Iuran`, `Total Terkumpul`, `Sisa Pembayaran`) + toolbar pencarian (Nama/NIM) dan filter underline (`Semua | Lunas | Belum Lunas`).
  - Render tabel matriks responsif (`overflow-x-auto` di dalam container `min-w-0` agar tidak overflow pada mobile `390px`):
    - Kolom sticky kiri: `No`, `Nama Asisten` (tampilkan `NIM` sebagai subtext; bila `full_name` kosong tampilkan `NIM` + badge `Onboarding`), `Divisi`.
    - 12 kolom bulan (`Jun`, `Jul`, `Agt`, `Sep`, `Okt`, `Nov`, `Des`, `Jan`, `Feb`, `Mar`, `Apr`, `Mei`) berisi checkbox interaktif (untuk `kas.asisten = CRUD`) atau indikator centang read-only (untuk `VIEW_ONLY`), dengan optimistic/loading state per sel.
    - Kolom kanan: `Sisa` (`Rp0` dengan pill hijau `Lunas`, atau nominal sisa merah lembut bila belum lunas).
- [ ] **`M10c.2` Upgrade Tabel `Transaksi & Persetujuan` (`09-B`):**
  - Tambahkan kolom `Tanggal` (format `dd MMM yyyy` dari `transaction_date`) dan `Saldo` (`running_balance` untuk transaksi `Approved`, `—` untuk `Pending`/`Rejected`).
  - Tambahkan filter opsional bulan/kategori yang ringan tanpa memecah layout toolbar.
- [ ] **`M10c.3` Input `Tanggal Transaksi` pada Modal `+ Catat Kas` (`15R`) & `+ Ajukan Keuangan` (`15S`):**
  - Tambahkan input `<input type="date" />` (`Tanggal Transaksi *`, default hari ini) pada `apps/erp/src/app/(portal)/keuangan/page.tsx` (`15R`) dan `apps/erp/src/app/(portal)/keuangan/pengajuan/page.tsx` (`15S` & `15T`).
- [ ] **`M10c.4` External Proof Viewer pada Modal `Detail Transaksi & Bukti Nota` (`15E-B`):**
  - Buat helper deteksi `isImageProofUrl(url)` (`/uploads/` atau ekstensi `.webp`/`.png`/`.jpg`/`.jpeg`).
  - Jika gambar: tampilkan `<img src={url} ... />` seperti sekarang.
  - Jika tautan eksternal (mis. `https://drive.google.com/file/d/...`): tampilkan kartu dokumen bersih + tombol **`Buka Bukti di Google Drive / Tab Baru ↗`** (`target="_blank" rel="noopener noreferrer"`) serta URL singkat agar tidak pernah muncul *broken image*.
- [ ] **`M10c.5` Sinkronisasi Realtime SWR Cache:**
  - Gunakan `useRealtimeQuery('/api/finance/dues', { topics: ['finance'] })` sehingga perubahan centang iuran langsung menyinkronkan tab lain via SSE + `BroadcastChannel` (`ADR-016`).

### Slice `M10d` — Sinkronisasi MCP Server
- [ ] **`M10d.1` Sinkronisasi Tool Read Existing (`apps/api/src/mcp/read-tools.ts`):**
  - Perbarui `list_finance_summary` untuk menyertakan `dues_summary` periode aktif dan menggunakan `transaction_date` pada ringkasan.
  - Perbarui `list_finance_transactions` untuk mengembalikan `transaction_date` dan `running_balance`.
- [ ] **`M10d.2` Tambah Atomic Read Tool `list_assistant_dues` (`apps/api/src/mcp/read-tools.ts`):**
  - Guard `kas.asisten` (`CRUD` | `VIEW_ONLY`), filter opsional `period_key`, `search`, `payment_status` (`ALL` | `LUNAS` | `BELUM_LUNAS`), mengembalikan ringkasan total + daftar asisten (`nim`, `full_name`, `paid_months_count`, `paid_amount`, `remaining_amount`, `unpaid_months[]`).
  - Tetap tidak mengekspos mutasi destruktif maupun ACC/Approve di MCP (`ADR-019`).
- [ ] **`M10d.3` Sinkronisasi Dokumentasi & Test MCP:**
  - Perbarui daftar jumlah tools (`22` → `23` tools) di `docs/mcp-setup.md`, `docs/build-spec.md` §2.6, dan assertion `tools/list` pada suite E2E `m7`/`m8`/`m9` bila perlu (atau buat konstanta tunggal di shared/test agar tidak rapuh).

### Slice `M10e` — Skrip Import Idempoten Data Bendahara (`MASTER` & `UANG KAS`)
- [ ] **`M10e.1` Dataset Terstruktur & Pemetaan 28 Asisten Aktif:**
  - Buat skrip import terpisah (mis. `apps/api/src/db/import-bendahara-2026.ts`, dapat dijalankan lewat `tsx` / `node dist/...`, mendukung flag `--dry-run` dan `--apply`).
  - Cocokkan 28 nama dari tab `UANG KAS` → NIM melalui `Daftar Asisten 26/27` (`Tanpa Divisi dan Angkatan`), **mengecualikan `Rafif Raissa Widyanto` (`101012300291`)**.
  - Validasi bahwa seluruh 28 NIM ditemukan pada tabel `assistants` (gagal cepat bila ada NIM yang tidak ada di DB).
  - Lakukan backfill `full_name` HANYA untuk akun yang `full_name IS NULL` (17 akun `Onboarding`), tanpa mengubah `profile_completed` maupun nama akun yang sudah onboarding (`Jodi Rizky`, `DAFFA HILMI AL GHAZALI SUBRATA`).
- [ ] **`M10e.2` Pemetaan & Import 54 Transaksi `MASTER`:**
  - Gunakan `external_ref = "sheet:master:2026-2027:row:<NO>"` (`NO 1`..`54`) agar `INSERT ... ON CONFLICT (external_ref) DO NOTHING` 100% idempoten.
  - Tetapkan aktor `requested_by` & `approved_by` = `assistants.id` milik `Dyza Azalia` (`NIM: 101012400041`, `Bendahara Lab`), `status = 'Approved'`, `approved_at = transaction_date`.
  - Pemetaan kategori:
    - `Uang Kas` & `Uang Kas Lama` → `type = 'IN'`, `category = 'Kas Asisten'`
    - `Uang dari bendahara lama (Sertijab)`, `Uang Jaket`, `Uang Denda (...)`, `Share Profit Sertifikasi BNSP`, `Dana Instalasi Atoll (Pak Danar Alumni)` → `type = 'IN'`, `category = 'Pemasukan'`
    - `Sertijab Resmi (Tumpeng)`, `DP Jaket`, `Pelunasan Jaket`, `Pengeluaran Open Lab`, `Pengeluaran Study Group` → `type = 'OUT'`, `category = 'Pengeluaran Proker'`
    - Pengeluaran operasional harian (`Tissue Paseo`, `Lap`, `Kebutuhan IoT`, `Dispenser Air`, `Galon`, `Map Bening + Print`, `Canva Pro 1 Tahun`, `Alat Pembersih`, `Galon Isi Ulang + Galon`, `Bunga Wisuda`, `Isi Galon`, `Tissue Jolly`, `Isi Galon + Tissue Momo`, `Print Modul Tekran ZTE DEE`) → `type = 'OUT'`, `category = 'Pengeluaran Lab'`
  - Lewati baris `55` (`30/11/2026 Uang Kas` tanpa nominal) dan baris `56` (kosong).
  - Tambahkan `1` entri `Cadangan` (`external_ref = "sheet:master:2026-2027:cadangan"`, `type = 'IN'`, `category = 'Pemasukan'`, `source_or_target = 'Cadangan'`, `description = 'Cadangan'`, `amount = 634350`, `transaction_date = '2026-06-04'`, `status = 'Approved'`).
- [ ] **`M10e.3` Import 28 Asisten × 12 Bulan Matriks `UANG KAS`:**
  - Upsert `28 × 12 = 336` baris pada `assistant_dues_payments` untuk periode `'2026/2027'` (`202` baris `is_paid = true`, `134` baris `is_paid = false`), dengan `updated_by` = `Dyza Azalia` (`101012400041`).
- [ ] **`M10e.4` Verifikasi Rekonsiliasi Otomatis di Akhir Skrip:**
  - Skrip wajib mencetak dan memverifikasi assertion:
    - Total `IN` dari `MASTER` + `Cadangan` == `Rp7.613.034` (`32` baris)
    - Total `OUT` dari `MASTER` == `Rp5.443.598` (`23` baris)
    - Saldo akhir ERP == `Rp2.169.436` (`Rp1.535.086 + Rp634.350`)
    - Total `assistant_dues_payments` `is_paid = true` == `202` slot (`Rp3.030.000`), sisa 28 asisten == `Rp2.010.000`, dan `101012300291` tidak ada.
  - Jalankan skrip 2 kali berturut-turut pada DB lokal/test untuk membuktikan idempotensi (`0` duplikat).

### Slice `M10f` — Real-DB E2E Tests, Full Gate, Browser Visual QA & Deploy VM `112`
- [ ] **`M10f.1` Real-DB E2E Suite (`tests/e2e/m10-finance-cashbook-dues-matrix.e2e-spec.ts`):**
  - Implementasikan seluruh skenario E2E di bawah terhadap PostgreSQL nyata (`TEST_DATABASE_URL`), termasuk uji non-regresi `m0`–`m9`.
- [ ] **`M10f.2` Full Automated Quality Gate:**
  - `npm run build --workspace=@mobcomm/shared && npm run lint && npm run typecheck && npm run build && npm run test:e2e`.
- [ ] **`M10f.3` Browser Visual & Interactive QA (Desktop `1280x800` & Mobile `390x844`):**
  - Verifikasi `/keuangan` (3 tab: `Ringkasan & Arus Kas`, `Transaksi & Persetujuan` dengan kolom tanggal & saldo + modal bukti Drive, dan `Iuran Uang Kas` matriks 12 bulan dengan toggle checkbox & reload persistensi) serta `/keuangan/pengajuan`.
  - Catat & perbaiki seluruh temuan hingga `0` `[OPEN]` di `docs/screens/problems.txt` dan `0` JS console error.
- [ ] **`M10f.4` Deploy VM `112` & Verifikasi Produksi:**
  - Commit & push ke `origin/main`, deploy `api` & `erp` di VM `112` mengikuti `proxmox-access-rules.md` (`112 (Website)` → `Console`).
  - Jalankan `--dry-run` lalu `--apply` skrip import Bendahara di container `erp-mobcomm-api` (backup DB `pg_dump` terlebih dahulu sebelum `--apply`!).
  - Verifikasi live di `https://erp.mobcommlab.my.id/keuangan` dan sinkronkan status `done` di `docs/plan/m10-finance-cashbook-dues-matrix.md` & `docs/roadmap.md`.

---

## Schema

### 1. Ekstensi Tabel `finance_transactions`
- `transaction_date`: `text`, NOT NULL — format ISO `YYYY-MM-DD` (tanggal transaksi riil; backfill dari `created_at` untuk data existing).
- `external_ref`: `text`, UNIQUE nullable — kunci idempotensi import historis (mis. `sheet:master:2026-2027:row:1`).

### 2. Tabel Baru `finance_dues_periods`
- `period_key`: `text` PK (mis. `'2026/2027'`)
- `label`: `text` NOT NULL (mis. `'Uang Kas Mobcomm 2026/2027'`)
- `start_month`: `text` NOT NULL (mis. `'2026-06'`)
- `months_count`: `integer` NOT NULL DEFAULT `12`
- `monthly_amount`: `integer` NOT NULL DEFAULT `15000`
- `is_active`: `boolean` NOT NULL DEFAULT `true`
- `created_at`: `timestamp with time zone` DEFAULT NOW() NOT NULL
- `updated_at`: `timestamp with time zone` DEFAULT NOW() NOT NULL

### 3. Tabel Baru `assistant_dues_payments`
- `id`: `uuid` PK `defaultRandom()`
- `assistant_id`: `uuid` NOT NULL FK → `assistants.id` `ON DELETE CASCADE`
- `period_key`: `text` NOT NULL FK → `finance_dues_periods.period_key` `ON DELETE CASCADE`
- `month_key`: `text` NOT NULL (`'YYYY-MM'`, mis. `'2026-06'` s/d `'2027-05'`)
- `is_paid`: `boolean` NOT NULL DEFAULT `false`
- `amount`: `integer` NOT NULL DEFAULT `15000`
- `paid_at`: `timestamp with time zone` nullable
- `transaction_id`: `uuid` nullable FK → `finance_transactions.id` `ON DELETE SET NULL`
- `updated_by`: `uuid` nullable FK → `assistants.id` `ON DELETE SET NULL`
- `updated_at`: `timestamp with time zone` DEFAULT NOW() NOT NULL
- **Unique Index:** `assistant_dues_payments_unique_idx` pada `(assistant_id, period_key, month_key)`.

---

## API & UI Scope

### Backend API (`apps/api`)
- `GET /api/finance/summary` — agregasi grafik berdasarkan `transaction_date` + sertakan ringkasan `dues` periode aktif (`kas.asisten`: `CRUD` | `VIEW_ONLY`).
- `GET /api/finance/transactions` — tambah `transaction_date`, `running_balance`, dan filter opsional `?month=YYYY-MM` (`kas.asisten`: `CRUD` | `VIEW_ONLY`).
- `POST /api/finance/transactions` & `POST /api/finance/requests` & `PATCH /api/finance/requests/:id/resubmit` — dukung `transaction_date` opsional (`YYYY-MM-DD`).
- `GET /api/finance/dues` — matriks 12 bulan iuran kas per asisten aktif non-Admin + ringkasan target/terkumpul/sisa (`kas.asisten`: `CRUD` | `VIEW_ONLY`).
- `PUT /api/finance/dues/toggle` — ubah status bayar 1 sel `(assistant_id, period_key, month_key)` (`kas.asisten`: `CRUD`) + `audit_logs` + SSE `['finance', 'dashboard']`.
- `PUT /api/finance/dues/bulk` — update massal hingga 400 sel dalam 1 transaksi ACID (`kas.asisten`: `CRUD`) + `audit_logs` + SSE.
- `PATCH /api/finance/dues/period` — konfigurasi periode/tarif iuran (`kas.asisten`: `CRUD`).
- MCP (`apps/api/src/mcp/read-tools.ts`) — sinkronkan `list_finance_summary`, `list_finance_transactions`, dan tambah `list_assistant_dues`.

### Frontend UI (`apps/erp`)
- `apps/erp/src/app/(portal)/keuangan/page.tsx`:
  - Tab ke-3 **`Iuran Uang Kas`** (matriks `28` asisten × `12` bulan `JUNI`–`MEI`, kolom `Sisa Pembayaran`, pencarian & filter status, checkbox CRUD vs read-only).
  - Tab `Transaksi & Persetujuan` (`09-B`): tambah kolom `Tanggal` & `Saldo` (`running_balance`).
  - Modal `+ Catat Kas` (`15R`): tambah input `Tanggal Transaksi`.
  - Modal `Detail Transaksi & Bukti Nota` (`15E-B`): dukungan link bukti eksternal (Google Drive) selain gambar `.webp`.
- `apps/erp/src/app/(portal)/keuangan/pengajuan/page.tsx`:
  - Modal `+ Ajukan Keuangan` (`15S`) & `Detail/Ajukan Ulang` (`15T`): tambah input `Tanggal Transaksi` & tampilan bukti eksternal.

### Referensi Pemetaan 28 Asisten Aktif (Tanpa `Rafif Raissa Widyanto` / `101012300291`)
| No | NIM | Nama (Sheet `Daftar Asisten` / `UANG KAS`) | Status DB VM `112` (`2026-12-01`) | Bulan Lunas | Sisa Bayar |
| :---: | :--- | :--- | :--- | :---: | ---: |
| 1 | `101012400063` | Adam Arfa | `Aktif` (`Adam Arfa`) | 12/12 | Rp0 |
| 2 | `101012300214` | Ajeng Putri Zalianty | `Aktif` (`Ajeng Putri Zalianty`) | 10/12 | Rp30.000 |
| 3 | `101012330149` | Alifia Anjelita | `Onboarding` (`full_name = NULL`) | 6/12 | Rp90.000 |
| 4 | `101012330157` | Anindya Utari | `Onboarding` (`full_name = NULL`) | 6/12 | Rp90.000 |
| 5 | `101012330263` | Annisa Meilia Saraswati | `Aktif` (`Annisa Meilia Saraswati`) | 6/12 | Rp90.000 |
| 6 | `101012530006` | Arel Nathan Fulvian | `Onboarding` (`full_name = NULL`) | 7/12 | Rp75.000 |
| 7 | `101012400081` | Aulya Putri Ramadhani | `Onboarding` (`full_name = NULL`) | 6/12 | Rp90.000 |
| 8 | `101012400227` | Daffa Hilmi Al Ghazali | `Aktif` (`DAFFA HILMI AL GHAZALI SUBRATA`) | 7/12 | Rp75.000 |
| 9 | `101012300108` | Dimas Reza Maulana | `Onboarding` (`full_name = NULL`) | 6/12 | Rp90.000 |
| 10 | `101012300402` | Dimas Rozi Santoso | `Aktif` (`Dimas Rozi Santoso`) | 5/12 | Rp105.000 |
| 11 | `101012400041` | Dyza Azalia | `Aktif` (`Dyza Azalia` · `Bendahara Lab`) | 5/12 | Rp105.000 |
| 12 | `101012400375` | Edric Wijaya | `Onboarding` (`full_name = NULL`) | 4/12 | Rp120.000 |
| 13 | `101012400278` | Exshya Riandika | `Onboarding` (`full_name = NULL`) | 12/12 | Rp0 |
| 14 | `101012400295` | Fadhel Ahmad Mudzakky | `Onboarding` (`full_name = NULL`) | 12/12 | Rp0 |
| 15 | `101052300066` | Fadhil Alman Ramadhan | `Aktif` (`Fadhil Alman Ramadhan`) | 6/12 | Rp90.000 |
| 16 | `101012430032` | Fauzyyah Akifah Sofyan | `Aktif` (`Fauzyyah Akifah Sofyan`) | 7/12 | Rp75.000 |
| 17 | `101022300270` | Gerald Olan V. M. | `Onboarding` (`full_name = NULL`) | 4/12 | Rp120.000 |
| 18 | `101012330062` | Guntur Wahyu Laksono | `Onboarding` (`full_name = NULL`) | 4/12 | Rp120.000 |
| 19 | `101012330057` | Hamzah Haki Triadi | `Onboarding` (`full_name = NULL`) | 5/12 | Rp105.000 |
| 20 | `101012300183` | I Made Arya Ardi Nugraha | `Onboarding` (`full_name = NULL`) | 5/12 | Rp105.000 |
| 21 | `101012400328` | Iqbal Choirul Rasyid | `Aktif` (`Iqbal Choirul Rasyid`) | 4/12 | Rp120.000 |
| 22 | `101012400087` | Jericko Denovan Hutahaean | `Aktif` (`Jericko Denovan Hutahaean`) | 12/12 | Rp0 |
| 23 | `101012400189` | Jodi Rizky Abdullah | `Aktif` (`Jodi Rizky`) | 9/12 | Rp45.000 |
| 24 | `101012530037` | Mochamad Fatur Priramadhany | `Aktif` (`Mochamad Fatur Priramadhany`) | 11/12 | Rp15.000 |
| 25 | `101012300217` | Naila Bening Nurani | `Onboarding` (`full_name = NULL`) | 6/12 | Rp90.000 |
| 26 | `101012400112` | Radithya Rizky Eldifitriano | `Aktif` (`Radithya Rizky Eldifitriano`) | 12/12 | Rp0 |
| 27 | `101022300280` | Royal Ramli Wisjtra | `Onboarding` (`full_name = NULL`) | 7/12 | Rp75.000 |
| 28 | `101012300192` | Zahra Talitha Putri | `Onboarding` (`full_name = NULL`) | 6/12 | Rp90.000 |
| **Total** | **28 Asisten Aktif** | *(Rafif `101012300291` dikecualikan)* | **28/28 NIM Cocok** | **202/336** (`Rp3.030.000`) | **Rp2.010.000** |

---

## E2E Scenarios (`tests/e2e/m10-finance-cashbook-dues-matrix.e2e-spec.ts`)
1. **`transaction_date` & Running Balance (`M10a`/`M10b`):** Membuat transaksi `IN` dan `OUT` lintas bulan (`2026-06`, `2026-09`, `2026-11`) memetakan `cashflow_series` pada `GET /api/finance/summary` tepat ke bulan `transaction_date` (bukan bulan `created_at`), menghitung `running_balance` kumulatif hanya pada transaksi `Approved`, dan mempertahankan link eksternal pada `proof_url`.
2. **Matriks Iuran `UANG KAS` Happy Path & Pengecualian `Admin` (`M10b`):** `GET /api/finance/dues` mengembalikan 12 bulan periode `2026/2027` hanya untuk asisten non-`exclude_from_count` (`Admin` dikecualikan); `PUT /api/finance/dues/toggle` dan `PUT /api/finance/dues/bulk` memperbarui `paid_months_count`, `paid_amount`, `remaining_amount`, mencatat `audit_logs`, dan memublikasikan event `RealtimeEventBus`.
3. **RBAC Enforcement (`401`/`403`):** Request tanpa sesi mendapat `401`; jabatan dengan `kas.asisten = HIDDEN` mendapat `403` pada `GET /api/finance/dues`; jabatan dengan `kas.asisten = VIEW_ONLY` dapat membaca `GET /api/finance/dues` (`200`) namun ditolak `403` saat memanggil `PUT /api/finance/dues/toggle` atau `PUT /api/finance/dues/bulk`.
4. **Validation & Conflict Negative Cases (`400`/`409`):** `transaction_date` berformat tidak valid (`'31-12-2026'`) ditolak `400`; `month_key` di luar rentang 12 bulan periode aktif (`'2025-01'`) ditolak `400`; `assistant_id` bukan UUID atau tidak ditemukan ditolak `400`/`404`; duplikat `external_ref` pada import ditangani idempoten tanpa menggandakan nominal saldo.
5. **Idempotensi Import Data Bendahara (`M10e`):** Menjalankan fungsi import 2 kali berturut-turut pada DB test menghasilkan tepat `54` transaksi `MASTER` (`IN = 6.978.684`, `OUT = 5.443.598`, saldo `1.535.086`) dan `202` slot `is_paid = true` (`Rp3.030.000`) untuk 28 asisten aktif (tanpa `Rafif Raissa Widyanto`).
6. **MCP Sync & Guardrail (`M10d`):** Tool `list_assistant_dues` mengikuti RBAC `kas.asisten` (`403` untuk jabatan `HIDDEN`, `200` untuk `Bendahara Lab`/`Admin`), `list_finance_transactions` menyertakan `transaction_date`, dan daftar tool MCP tetap tanpa tool `Delete` maupun `ACC/Approve`.
