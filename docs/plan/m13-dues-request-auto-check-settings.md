# m13-dues-request-auto-check-settings — Mekanisme Pengajuan Uang Kas Fixed/Kelipatan, Auto-Checklist ACC & Settings Nominal Iuran

**Spec Reference:** `docs/build-spec.md` §2.3, §2.6, `docs/decisions.md` (`ADR-013`, `ADR-016`, `ADR-017`, `ADR-022`), `docs/plan/m10-finance-cashbook-dues-matrix.md`  
**Status:** `done`

---

## Konteks & Akar Masalah (`2026-12-03`)
1. **Bug Sinkronisasi Dua Arah (`Pengajuan Kas` → `Iuran Uang Kas`):**
   - Pada `M10`, mencentang kotak di tab `Iuran Uang Kas` sudah otomatis mencatat transaksi `Approved` di `finance_transactions`.
   - Namun sebaliknya, saat asisten mengajukan pembayaran kategori **`Kas Asisten`** melalui `/keuangan/pengajuan` lalu di-**ACC** oleh Bendahara (`POST /api/finance/transactions/:id/approve`), saldo dan riwayat transaksi bertambah, tetapi checkbox pada tab `Iuran Uang Kas` milik pengaju tidak otomatis tercentang.
2. **Keputusan Desain yang Disepakati (`2026-12-03`):**
   - **Tarif Kas Fixed & Kelipatan hingga Bulan Terakhir:** Pengajuan kategori `Kas Asisten` (`IN`) wajib bernominal sama persis dengan `monthly_amount` aktif atau kelipatan bulatnya (`amount % monthly_amount === 0`), dengan batas maksimal sejumlah sisa bulan yang belum lunas dikurangi kuota pengajuan `Kas Asisten` yang masih `Pending` milik pengaju pada periode aktif. Kategori lain (`Pemasukan`, `Pengeluaran Lab`, `Pengeluaran Proker`) tetap bebas nominal.
   - **Auto-Checklist Sequential Paling Awal Saat ACC:** Ketika Bendahara menekan **Approve (ACC)** pada pengajuan `Kas Asisten` (`IN`), sistem dalam satu transaksi atomik mencentang `N = amount / monthly_amount` bulan paling awal yang belum lunas milik pengaju (urut kronologis `start_month` → bulan terakhir) dan menautkan `transaction_id`.
   - **Pengecualian Akun `Admin`:** Akun berjabatan `exclude_from_count = true` (`Admin`) ditolak (`400`) saat mengajukan kategori `Kas Asisten` di `/keuangan/pengajuan` karena tidak memiliki baris iuran pada matriks `Iuran Uang Kas`.
   - **Dropdown Cepat Jumlah Bulan di `/keuangan/pengajuan`:** Saat kategori `Kas Asisten` dipilih pada modal `Ajukan Keuangan Baru` (`15S`) dan `Ajukan Ulang` (`15T`), disediakan **dropdown pilih jumlah bulan** (`1 Bulan` s/d sisa bulan maksimal) agar ringkas dan tidak memakan tempat, menampilkan pratinjau bulan yang akan terisi.
   - **Settings Nominal Uang Kas Khusus `/settings` (`settings.access = ALLOWED`):** Pengaturan nominal iuran bulanan (`monthly_amount`) diletakkan khusus di halaman `/settings` (section `Kas Asisten`) dan dilindungi RBAC `settings.access = ALLOWED` (`Admin` & `Koordinator Lab`). Perubahan tarif hanya berlaku untuk pengajuan & checklist baru ke depan tanpa mengubah nominal centang historis yang sudah lunas.

---

## Acceptance Criteria
- [x] **Endpoint Status Kuota Pengaju & Konfigurasi Settings (`M13a`):**
  - `GET /api/finance/dues/my-status` (`kas.pengajuan = ALLOWED`) mengembalikan status kelayakan pengaju (`eligible`), info periode aktif (`monthly_amount`, `period_key`, `months`), daftar `unpaid_months`, jumlah slot tertahan `Pending` (`pending_months_count`), daftar `available_months`, serta `max_request_months` dan `max_request_amount`.
  - `GET /api/finance/dues/period` dan `PATCH /api/finance/dues/period` dilindungi `settings.access = ALLOWED` (`Admin` & `Koordinator Lab`; Bendahara tanpa `settings.access` mendapat `403`).
  - Perubahan `monthly_amount` tidak mengubah nominal baris `assistant_dues_payments` yang sudah `is_paid = true`; perhitungan `remaining_amount` menggunakan `unpaid_months_count * period.monthly_amount`.
- [x] **Validasi Pengajuan & Auto-Checklist Atomik Saat ACC (`M13b`):**
  - `POST /api/finance/requests`, `PATCH /api/finance/requests/:id/resubmit`, dan MCP tool `create_finance_request` memvalidasi pengajuan `Kas Asisten` (`IN`):
    - Menolak akun `exclude_from_count = true` (`Admin`) dengan `400`.
    - Menolak nominal bukan kelipatan bulat `monthly_amount` dengan `400`.
    - Menolak jumlah bulan melebihi `available_months` (sisa belum lunas dikurangi `Pending` aktif) dengan `400`.
  - `POST /api/finance/transactions/:id/approve` secara atomik mengisi `N = amount / monthly_amount` checkbox paling awal yang belum lunas milik `tx.requested_by` dan menautkan `transaction_id = tx.id`; mengembalikan `409` jika sisa bulan tidak cukup atau tarif sudah berubah (`TARIFF_MISMATCH`).
  - Saat uncheck 1 bulan pada transaksi multi-bulan (`PUT /api/finance/dues/toggle`), `applyDuesUpdates` mengurangi nominal transaksi tertaut sebesar nominal bulan tersebut (atau menghapusnya bila tersisa 0) agar saldo tetap sinkron.
- [x] **Frontend UI Settings Uang Kas & Dropdown Pengajuan (`M13c`):**
  - Halaman `/settings` (section `Kas Asisten`, `07-E1`) menampilkan kartu **Pengaturan Nominal Uang Kas** untuk mengubah `monthly_amount` periode aktif secara realtime dengan feedback simpan.
  - Halaman `/keuangan/pengajuan` (`15S` Ajukan Baru & `15T` Ajukan Ulang) saat kategori `Kas Asisten` dipilih menampilkan **dropdown jumlah bulan** (terbatas hingga `max_request_months`), nominal otomatis terkunci sesuai kelipatan, pratinjau bulan yang akan tercentang, serta pesan jelas bila akun `Admin` atau sudah lunas penuh.
- [x] **Quality Gate, Real-DB E2E & Browser QA (`M13d`):**
  - `tests/e2e/m13-dues-request-auto-check-settings.e2e-spec.ts` dan seluruh suite `m0`–`m10` + unit test lulus pada PostgreSQL nyata.
  - `lint`, `typecheck`, `build` (4 workspace), Browser Visual QA Desktop (`1280x800`) & Mobile (`390x844`), serta deploy VM `112` lulus tanpa error.

---

## Gate
- [x] `lint`
- [x] `typecheck`
- [x] `build` (4 workspace: `shared`, `api`, `mcp`, `erp`)
- [x] `unit` (`tests/unit/finance-grouping.spec.ts`)
- [x] `e2e` (`tests/e2e/m13-dues-request-auto-check-settings.e2e-spec.ts` + non-regresi `m0`–`m10` pada PostgreSQL nyata)
- [x] Browser Visual & Interactive QA Desktop (`1280x800`) & Mobile (`390x844`) pada `/settings` (`Kas Asisten`) & `/keuangan/pengajuan` (`15S`/`15T`) + `/keuangan` (`Iuran Uang Kas`) (`0` JS console errors & `0` `[OPEN]` di `docs/screens/problems.txt`)
- [x] Deploy VM `112` (`proxmox-access-rules.md`) & verifikasi live di `https://erp.mobcommlab.my.id`

---

## Slices
| Slice | Scope | Status |
| :--- | :--- | :--- |
| `M13a` | **Domain Helper Kuota & Tarif Mid-Period (`finance-dues.ts`), Endpoint `GET /dues/my-status` & RBAC `settings.access` pada `/dues/period`** | `done` |
| `M13b` | **Validasi Kelipatan/Kuota pada `POST /requests`, `PATCH /resubmit`, MCP `create_finance_request`, Auto-Checklist Atomik di `POST /approve`, & Multi-Month Uncheck Adjustment** | `done` |
| `M13c` | **UI Kartu Settings Nominal Uang Kas (`/settings`) & Dropdown Jumlah Bulan + Pratinjau Bulan di `/keuangan/pengajuan` (`15S`/`15T`)** | `done` |
| `M13d` | **Real-DB E2E (`m13` + sinkronisasi `m2`), Full Quality Gate, Browser Visual QA & Deploy VM `112`** | `done` |

---

## Rincian Subtugas Detail Per Slice

### Slice `M13a` — Domain Helper Kuota, Tarif Mid-Period & RBAC Settings Period
- [x] **`M13a.1`** Perbaiki perhitungan `remaining_amount` & `target_amount` di `apps/api/src/lib/finance-dues.ts` agar perubahan `monthly_amount` di tengah periode hanya berlaku untuk bulan yang belum lunas (`unpaidMonthsCount * period.monthly_amount`), sedangkan bulan historis yang sudah lunas mempertahankan `rec.amount`.
- [x] **`M13a.2`** Tambahkan helper domain `getAssistantDuesStatus`, `validateKasAsistenRequest`, dan `allocateDuesOnApproval` di `apps/api/src/lib/finance-dues.ts`.
- [x] **`M13a.3`** Tambahkan endpoint `GET /api/finance/dues/my-status` (`kas.pengajuan = ALLOWED`) dan `GET /api/finance/dues/period` (`settings.access = ALLOWED`), serta ubah guard `PATCH /api/finance/dues/period` ke `settings.access = ALLOWED`.

### Slice `M13b` — Validasi Pengajuan, Auto-Checklist ACC & Multi-Month Uncheck
- [x] **`M13b.1`** Terapkan `validateKasAsistenRequest` pada `POST /api/finance/requests`, `PATCH /api/finance/requests/:id/resubmit` (`apps/api/src/routes/finance.routes.ts`), dan `create_finance_request` (`apps/api/src/mcp/create-tools.ts`).
- [x] **`M13b.2`** Bungkus `POST /api/finance/transactions/:id/approve` dalam transaksi DB atomik: bila `category === 'Kas Asisten' && type === 'IN'`, panggil `allocateDuesOnApproval` untuk otomatis mencentang `N` checkbox paling awal yang kosong dan menautkan `transaction_id`.
- [x] **`M13b.3`** Perbarui logika uncheck (`is_paid: false`) di `applyDuesUpdates`: jika `transaction_id` dipakai oleh lebih dari 1 bulan lunas, kurangi `finance_transactions.amount` sebesar `prev.amount` (hapus hanya jika sisa `<= 0` atau hanya 1 bulan tertaut).

### Slice `M13c` — Frontend UI `/settings` & `/keuangan/pengajuan`
- [x] **`M13c.1`** Tambahkan kartu **Pengaturan Nominal Uang Kas** pada section `Kas Asisten` (`07-E1`) di `apps/erp/src/app/(portal)/settings/page.tsx` yang memuat `GET /api/finance/dues/period` dan menyimpan via `PATCH /api/finance/dues/period`.
- [x] **`M13c.2`** Perbarui `apps/erp/src/app/(portal)/keuangan/pengajuan/page.tsx` (`15S` & `15T`): muat `GET /api/finance/dues/my-status`, tampilkan **dropdown jumlah bulan** (`1 Bulan` s/d `max_request_months`) saat kategori `Kas Asisten` dipilih, kunci nominal sesuai kelipatan tarif aktif, tampilkan pratinjau bulan yang akan tercentang, dan tampilkan peringatan/disable bila akun `Admin` atau kuota habis.

### Slice `M13d` — E2E Tests, Quality Gate, Browser QA & Production Deploy
- [x] **`M13d.1`** Buat `tests/e2e/m13-dues-request-auto-check-settings.e2e-spec.ts` (happy path pengajuan 1 & multi-bulan → ACC auto-checklist berurutan dari bulan awal kosong, penolakan non-kelipatan / melebihi sisa / pending hold / Admin `400`, RBAC `settings.access` `403` untuk Bendahara, perubahan tarif mid-period tidak mengubah historis, multi-month uncheck) dan selaraskan nominal uji `Kas Asisten` di `tests/e2e/m2-keuangan-kas.e2e-spec.ts`.
- [x] **`M13d.2`** Jalankan `unit`, `lint`, `typecheck`, `build`, dan full `test:e2e` pada PostgreSQL nyata.
- [x] **`M13d.3`** Jalankan Browser Visual & Interactive QA lokal (Desktop `1280x800` & Mobile `390x844`) pada `/settings`, `/keuangan/pengajuan`, dan `/keuangan`.
- [x] **`M13d.4`** Commit, push ke `origin/main`, deploy `api` & `erp` ke VM `112` (`proxmox-access-rules.md`), dan sinkronkan status `done` pada dokumen milestone & roadmap.
- [x] **`M13d.5`** Bersihkan transaksi testing pra-M13 milik akun uji `konto` (`1010100`, `+Rp 15.000` Approved) serta transaksi `Rejected` milik `Daffa Hilmi` (`101012400227`, `+Rp 15.000` Rejected) di database produksi VM `112`, dan verifikasi rekonsiliasi saldo kembali ke `Rp 2.169.436`.

---

## Schema
Tidak memerlukan tabel atau kolom baru — menggunakan skema yang telah dimigrasi pada `M10` (`finance_dues_periods`, `assistant_dues_payments`, `finance_transactions`).

---

## API & UI Scope
### Backend API (`apps/api`)
- `GET /api/finance/dues/my-status` (`kas.pengajuan`: `ALLOWED`)
- `GET /api/finance/dues/period` (`settings.access`: `ALLOWED`)
- `PATCH /api/finance/dues/period` (`settings.access`: `ALLOWED`)
- `POST /api/finance/requests` & `PATCH /api/finance/requests/:id/resubmit` (validasi `Kas Asisten` fixed/kelipatan + kuota sisa bulan + tolak Admin)
- `POST /api/finance/transactions/:id/approve` (atomik ACC + auto-checklist `N` bulan paling awal yang belum lunas)
- `PUT /api/finance/dues/toggle` / `bulk` (dukungan partial amount reduction saat uncheck 1 bulan dari transaksi multi-bulan)
- MCP `create_finance_request` (konsisten dengan validasi `Kas Asisten`)

### Frontend UI (`apps/erp`)
- `apps/erp/src/app/(portal)/settings/page.tsx` — Kartu Pengaturan Nominal Uang Kas di section `Kas Asisten` (`07-E1`).
- `apps/erp/src/app/(portal)/keuangan/pengajuan/page.tsx` — Dropdown pilih jumlah bulan (terbatas hingga sisa bulan), nominal otomatis, pratinjau bulan yang akan terisi, dan state ineligible/lunas.
