# m15-reset-password-temp-modal-regenerate — Modal Password Sementara Satu Kali, Perbaikan Status Tabel & Generate Ulang (`/reset-password`)

**Spec Reference:** `docs/decisions.md` (`ADR-002`, `ADR-013`, `ADR-016`, `ADR-024`, `ADR-026`), `docs/plan/m1-auth-asisten-rbac.md`, `docs/plan/m11-security-pentest-hardening.md`  
**Status:** `done`

---

## Konteks & Keputusan Desain (`2026-12-03`)
1. **Masalah:** Pasca hardening pentest `M11` (`PT-AUTH-03` / `ADR-024`), persetujuan reset password di `/reset-password` menghasilkan password sementara acak (`Mob-...`) dan hanya menampilkannya sebagai banner teks sementara di atas tabel. Selain mudah terlewat/hilang saat halaman di-refresh, kolom status pada tab `Semua` / `Selesai` di `/reset-password` masih menampilkan teks usang `Di-ACC (Password = NIM)`, dan admin belum memiliki aksi untuk menerbitkan ulang password sementara jika hilang sebelum asisten sempat login.
2. **Keputusan Desain Final:**
   - **Modal Hasil Satu-Kali + Tombol Salin (`M15b`):** Setelah klik `Ya, Reset Password` (atau `Ya, Generate Ulang`), sistem menampilkan modal khusus (`SoftModal` dengan `preventBackdropClose`) berisi NIM, kode password sementara acak (`Mob-...`), tombol **Salin / Tersalin**, dan peringatan bahwa password hanya ditampilkan satu kali. Banner halaman tidak menyimpan plaintext password sementara.
   - **Perbaikan Label Status Tabel (`M15b`):** Menghapus seluruh teks usang `Di-ACC (Password = NIM)` pada tabel `/reset-password` dan menggantinya dengan status akurat (`Menunggu Login`, `Di-ACC (Password Diganti)`, `Di-ACC (Akun Non-Aktif)`, atau `Di-ACC (Password Sementara)`).
   - **Endpoint & Aksi `Generate Ulang` Terproteksi (`M15a`):** Menambahkan `POST /api/reset-password/:id/regenerate` (hanya untuk baris `APPROVED` terbaru milik asisten berstatus `Aktif` dengan `profile_completed === false`, dilindungi RBAC `reset_pw.acc = ALLOWED`, serta proteksi hierarki `Admin` di `approve` dan `regenerate`). Tidak diperlukan migrasi skema database baru.

---

## Acceptance Criteria
- [x] **Backend API & Proteksi Hierarki (`M15a`):**
  - `GET /api/reset-password` menyertakan `assistant_profile_completed`, `assistant_status`, dan `can_regenerate` (dihitung sebelum filter status pada seluruh riwayat terurut `created_at DESC`, bernilai `true` hanya untuk entri `APPROVED` terbaru milik asisten `Aktif` yang belum onboarding dan mematuhi hierarki `Admin`).
  - `POST /api/reset-password/:id/approve` memblokir aktor non-`Admin` yang mencoba menyetujui reset password akun `Admin` (`403 FORBIDDEN`).
  - `POST /api/reset-password/:id/regenerate` memvalidasi UUID (`400`), eksistensi (`404`), hierarki `Admin` (`403`), status `APPROVED` (`409 INVALID_STATUS`), status `Aktif` (`409 ACCOUNT_INACTIVE`), dan `profile_completed === false` (`409 ALREADY_COMPLETED`), memperbarui `password_hash` secara atomik, mencabut seluruh sesi aktif (`revoked_at`), mencatat `audit_logs` `REGENERATE_TEMPORARY_PASSWORD` tanpa plaintext password, dan mengembalikan `{ request, temporary_password }`.
- [x] **Frontend UI `/reset-password` & `SoftModal` (`M15b`):**
  - `SoftModal` mendukung prop opsional `preventBackdropClose`.
  - `/reset-password` menampilkan modal hasil satu kali berisi `temporary_password` dan tombol `Salin` setelah `ACC Reset` maupun `Generate Ulang`, serta tidak menyisakan teks `'Di-ACC (Password = NIM)'`.
  - Tombol `Generate Ulang` hanya muncul saat `item.can_regenerate === true` dan membuka modal konfirmasi sebelum menerbitkan password sementara baru.
- [x] **Quality Gate, Real-DB E2E & Browser QA (`M15c`):**
  - `tests/e2e/m15-reset-password-temp-modal-regenerate.e2e-spec.ts` dan seluruh suite non-regresi lulus terhadap PostgreSQL nyata (`16` files / `75` tests).
  - `lint`, `typecheck`, `build`, Browser Visual & Interactive QA (`1280x800` & `390x844`, `0 [OPEN]` di `docs/screens/problems.txt`), serta sinkronisasi `roadmap.md` & `decisions.md` (`ADR-026`) selesai.

---

## Gate
- [x] `lint`
- [x] `typecheck`
- [x] `build` (4 workspace: `shared`, `api`, `mcp`, `erp`)
- [x] `unit` (`tests/unit/finance-grouping.spec.ts` — 3/3 passed)
- [x] `e2e` (`tests/e2e/m15-reset-password-temp-modal-regenerate.e2e-spec.ts` + seluruh non-regresi `m0`–`m14`: 16 files / 75 tests pada PostgreSQL nyata)
- [x] Browser Visual & Interactive QA Desktop (`1280x800`) & Mobile (`390x844`) pada `/reset-password` (`0` JS console errors & `0` `[OPEN]` di `docs/screens/problems.txt`)

---

## Slices
| Slice | Scope | Status |
| :--- | :--- | :--- |
| `M15a` | **Backend API `/api/reset-password` (`can_regenerate`, `POST /:id/regenerate`, Guard Hierarki `Admin`)** | `done` |
| `M15b` | **Frontend UI `SoftModal` (`preventBackdropClose`), Modal Hasil Satu-Kali + Copy, Label Tabel & Konfirmasi `Generate Ulang`** | `done` |
| `M15c` | **Real-DB E2E (`m15`), Full Quality Gate, Browser Visual QA & Docs Sync** | `done` |

---

## Rincian Subtugas Detail Per Slice

### Slice `M15a` — Backend API `/api/reset-password`
- [x] **`M15a.1`** Ekstrak helper `generateTemporaryPassword()` dan terapkan pada `POST /:id/approve` serta `POST /:id/regenerate` di `apps/api/src/routes/reset-password.routes.ts`.
- [x] **`M15a.2`** Perbarui `GET /api/reset-password` untuk mengembalikan `assistant_profile_completed`, `assistant_status`, dan `can_regenerate` (terhitung sebelum filter status) serta proteksi hierarki `Admin`.
- [x] **`M15a.3`** Tambahkan guard hierarki `Admin` pada `POST /:id/approve` dan implementasikan `POST /:id/regenerate` dengan transaksi atomik, pencabutan sesi aktif, dan `audit_logs` tanpa plaintext password.

### Slice `M15b` — Frontend UI `/reset-password` & `SoftModal`
- [x] **`M15b.1`** Tambahkan prop `preventBackdropClose?: boolean` pada `apps/erp/src/components/ui/soft-modal.tsx`.
- [x] **`M15b.2`** Perbarui `apps/erp/src/app/(portal)/reset-password/page.tsx`: modal hasil satu kali + tombol `Salin`, penghapusan `'Di-ACC (Password = NIM)'`, status baris akurat, serta alur konfirmasi `Generate Ulang`.

### Slice `M15c` — Real-DB E2E, Quality Gate, Browser QA & Docs Sync
- [x] **`M15c.1`** Buat dan jalankan `tests/e2e/m15-reset-password-temp-modal-regenerate.e2e-spec.ts` pada PostgreSQL nyata (happy path approve -> regenerate -> login -> onboarding -> lock regenerate, multi-approved history & session revocation, RBAC `401`/`403` & Admin hierarchy, serta validasi `400`/`404`/`409`).
- [x] **`M15c.2`** Jalankan `lint`, `typecheck`, `build`, unit test, dan full `test:e2e`.
- [x] **`M15c.3`** Jalankan Browser Visual & Interactive QA Desktop (`1280x800`) & Mobile (`390x844`) pada `/reset-password`.
- [x] **`M15c.4`** Sinkronkan `docs/plan/m15-reset-password-temp-modal-regenerate.md`, `docs/roadmap.md`, dan `docs/decisions.md` (`ADR-026`).

---

## Schema
*(Tidak ada perubahan skema atau migrasi tabel database; memanfaatkan `password_reset_requests`, `assistants`, `jabatan_positions`, `sessions`, dan `audit_logs` yang sudah ada.)*

---

## API & UI Scope
### Backend API (`apps/api`)
- `GET /api/reset-password` (tambahan field per item: `assistant_profile_completed`, `assistant_status`, `can_regenerate`)
- `POST /api/reset-password/:id/approve` (tambahan guard hierarki `Admin`)
- `POST /api/reset-password/:id/regenerate` (`reset_pw.acc = ALLOWED`, guard `APPROVED` + `Aktif` + `profile_completed = false` + hierarki `Admin`)

### Frontend UI (`apps/erp`)
- `apps/erp/src/components/ui/soft-modal.tsx` — dukungan `preventBackdropClose`.
- `apps/erp/src/app/(portal)/reset-password/page.tsx` — Modal hasil password sementara satu kali + tombol `Salin`, label status tabel akurat, dan modal konfirmasi + tombol `Generate Ulang`.

---

## E2E Scenarios
1. Happy path `forgot-password` -> `approve` (`tempPw1`) -> `GET` (`can_regenerate: true`) -> `regenerate` (`tempPw2 !== tempPw1`) -> audit log aman -> `nim/nim` (`401`), `nim/tempPw1` (`401`), `nim/tempPw2` (`200`) -> `complete-onboarding` -> `GET` (`can_regenerate: false`) -> `regenerate` (`409 ALREADY_COMPLETED`).
2. Riwayat multi-`APPROVED` saat `profile_completed = false` (`can_regenerate` hanya `true` pada yang terbaru) dan pencabutan sesi aktif lama saat `regenerate` (`401` di `/api/auth/me`).
3. RBAC `401` (anonim), `403` (tanpa `reset_pw.acc = ALLOWED`), serta proteksi hierarki `Admin` (`Koordinator Lab` ditolak `403` untuk `approve`/`regenerate` akun `Admin`; `Admin` diizinkan `200`).
4. Validasi & konflik: UUID tidak valid (`400`), ID tidak ada (`404`), status `PENDING`/`REJECTED` (`409 INVALID_STATUS`), akun `Non-Aktif` (`409 ACCOUNT_INACTIVE`).
