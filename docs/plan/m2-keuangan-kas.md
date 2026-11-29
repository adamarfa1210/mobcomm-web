# m2-keuangan-kas — Keuangan, Kas Asisten & Approval Workflow

**Spec Reference:** `docs/build-spec.md` §2.3, `docs/decisions.md` ADR-013  
**Status:** `done`

## Acceptance Criteria
- [x] Pemisahan ketat antara modul **Pengajuan Keuangan** (`/keuangan/pengajuan`) dan **Kas Asisten** (`/keuangan`).
- [x] `/keuangan` terbagi ke 2 tab teks underline (`Ringkasan & Arus Kas` `09-A` dan `Transaksi & Persetujuan` `09-B`), dilengkapi CTA `+ Catat Kas` (`15R`) serta modal 2 tab `Detail Transaksi & Bukti Nota` (`15E-A`/`15E-B`).
- [x] `/keuangan/pengajuan` (`08`) menampilkan filter teks underline (`Semua | Pending | Approved | Rejected`), CTA `+ Ajukan Keuangan` yang membuka modal 1-kolom vertikal (`15S`: Judul, Kategori, Nominal, `Terkait Proker (Opsional)`, Bukti Nota `.webp`), dan modal detail/ajukan ulang (`15T`).
- [x] Pengajuan transaksi baru selalu berstatus awal `Pending` dan mendukung kategori `Kas Asisten`; hanya Jabatan dengan izin `CRUD` pada `kas.asisten` yang dapat `Approve` atau `Reject` (dengan `rejection_note`).
- [x] Saldo Kas, Kas Asisten Terkumpul, dan Grafik Arus Kas hanya menghitung transaksi berstatus `Approved`.
- [x] Tanpa fitur Resi PDF otomatis maupun Export otomatis (sesuai scope V1).

## Gate
- [x] `lint` + `typecheck` + `build`
- [x] `e2e` (`tests/e2e/m2-keuangan-kas.e2e-spec.ts` pada PostgreSQL nyata)
- [x] Browser Visual QA Desktop & Mobile (`docs/screens/problems.txt` = 0 `[OPEN]`)

## Slices
| Slice | Scope | Status |
| :--- | :--- | :--- |
| `M2a` | Schema `finance_transactions`, endpoint pengajuan (`/keuangan/pengajuan`), catat kas langsung (`15R`), & summary/grafik `Approved-only` + E2E | `done` |
| `M2b` | Endpoint approval (`Approved`/`Rejected` + `rejection_note`), RBAC negatif (`403`), kategori Kas Asisten & opsional `proker_id` + E2E | `done` |
| `M2c` | UI `/keuangan/pengajuan` (`08`, `15S`, `15T`) & `/keuangan` (`09-A`, `09-B`, `15R`, `15E-A/B`) + Visual QA | `done` |

## Schema
- `finance_transactions`: `id`, `type` (`IN` | `OUT`), `category` (`Kas Asisten` | `Pemasukan` | `Pengeluaran Lab` | `Pengeluaran Proker`), `proker_id` (nullable uuid, referensi opsional ke Proker), `source_or_target`, `amount`, `description`, `proof_url` (`.webp`, nullable), `status` (`Pending` | `Approved` | `Rejected`), `rejection_note` (nullable), `requested_by`, `approved_by` (nullable), `approved_at`, `created_at`

## E2E Scenarios
1. Pengaju (`kas.pengajuan`) membuat transaksi `Kas Asisten` dengan lampiran `.webp` → status `Pending` → saldo pada `GET /api/finance/summary` belum berubah.
2. User tanpa izin `kas.asisten = CRUD` mencoba approve atau membuka `/keuangan` → `403 Forbidden`.
3. Bendahara/Koordinator melakukan `Approve` → saldo & grafik arus kas ter-update; melakukan `Reject` tanpa catatan ditolak (`400`); transaksi yang sudah final tidak bisa di-approve/reject ulang (`409 Conflict`).
