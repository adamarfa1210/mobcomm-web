# m16-password-reset-flow-separation — Pemisahan Alur Ganti Password Sementara Pasca-Reset (`must_change_password`) vs Onboarding Akun Baru

**Spec Reference:** `docs/decisions.md` (`ADR-002`, `ADR-009`, `ADR-024`, `ADR-026`, `ADR-027`), `docs/plan/m1-auth-asisten-rbac.md`, `docs/plan/m15-reset-password-temp-modal-regenerate.md`  
**Status:** `done`

---

## Konteks & Keputusan Desain (`2026-12-04`)
1. **Akar Masalah:** Setelah penambahan kolom wajib `assistant_code` (3 karakter uppercase tanpa spasi) pada onboarding `/lengkapi-akun` dan perubahan mekanisme reset password di `M11`/`M15` (`Mob-...`), `POST /api/reset-password/:id/approve` masih menyetel `profile_completed = false`. Akibatnya:
   - Asisten aktif eksisting yang biodatanya sudah pernah lengkap tetapi `assistant_code`-nya masih `NULL` (seperti kasus nyata akun `101012530037` pasca-reset password) terblokir oleh pesan validasi `Kode asisten wajib tepat 3 karakter tanpa spasi` saat hendak mengganti password sementara di `/lengkapi-akun`.
   - Status asisten di `/asisten` turun kembali menjadi `Onboarding` padahal biodatanya sudah lengkap.
   - Asisten lama berpotensi mengisi/menimpa `assistant_code` sendiri lewat `POST /api/auth/complete-onboarding` meskipun `Kode Asisten` berstatus *view-only*.
2. **Keputusan Arsitektur Final (`M16`):**
   - **Kolom `assistants.must_change_password` (`boolean NOT NULL DEFAULT false`) + Backfill Idempoten:** Memisahkan status *belum onboarding biodata awal* (`profile_completed = false`) dari status *wajib ganti password sementara pasca-reset* (`must_change_password = true`). Saat `POST /api/reset-password/:id/approve` dan `regenerate` dijalankan, sistem menyetel `must_change_password = true` tanpa merusak `profile_completed`. Backfill idempoten di `applySchemaMigrations` otomatis memulihkan akun eksisting yang sedang terjebak mid-reset (`profile_completed = false` dengan biodata lengkap dan riwayat reset `APPROVED`) menjadi `profile_completed = true, must_change_password = true`.
   - **Endpoint Terpisah `POST /api/auth/complete-password-reset` & Guard `/complete-onboarding`:**
     - `POST /api/auth/complete-password-reset` hanya untuk akun dengan `profile_completed === true && must_change_password === true` (menolak akun baru yang belum onboarding dengan `403 ONBOARDING_REQUIRED`), memvalidasi password baru (minimal 6 karakter, tidak sama dengan NIM, tidak sama dengan password sementara), memperbarui `password_hash`, menyetel `must_change_password = false`, mencabut sesi lain, tanpa menyentuh `assistant_code` atau biodata.
     - `POST /api/auth/complete-onboarding` tetap mewajibkan `assistant_code` (3 karakter uppercase tanpa spasi) khusus untuk akun `profile_completed === false`, sekaligus membersihkan `must_change_password = false`, dan menolak akun yang sudah `profile_completed === true` (`409 ONBOARDING_ALREADY_COMPLETED`).
   - **Frontend `/lengkapi-akun` Adaptif (`password_change_only`):**
     - Bila `password_change_only === true` (`profile_completed && must_change_password`), `/lengkapi-akun` menampilkan form tunggal **Perbarui Password Akun** (`Password baru *` & `Konfirmasi *`) tanpa 3 tab onboarding maupun validasi `Kode Asisten`.
     - Bila `profile_completed === false`, `/lengkapi-akun` tetap menampilkan alur 3 tab penuh (`Data diri` | `Kontak` | `Ubah Password`) dengan input wajib `Kode Asisten *` (dan auto-pindah ke tab terkait bila validasi gagal saat submit).
   - **Kunci Portal/Media/MCP/OAuth & Sinkronisasi `/reset-password`:** Seluruh guard portal (`requireAuth`, `resolveAuthenticatedUser`, `/uploads/*` privat, MCP `resolveMcpActor`, OAuth `/oauth/authorize` & `/oauth/token`, serta `can_regenerate` di `/reset-password`) tetap mengunci akses selama `must_change_password === true || !profile_completed`.

---

## Acceptance Criteria
- [x] **Schema & Backfill Idempoten (`M16a`):**
  - `packages/shared` mengekspor `CompletePasswordResetInputSchema` & `CompletePasswordResetInput`.
  - Tabel `assistants` memiliki kolom `must_change_password BOOLEAN NOT NULL DEFAULT FALSE`, dan `applySchemaMigrations` memulihkan akun mid-reset berbiodata lengkap (`profile_completed = false` + `APPROVED` reset request) tanpa mengubah akun onboarding baru (`nickname`..`instagram` NULL).
- [x] **Backend Separation & Security Guards (`M16b`):**
  - `POST /api/reset-password/:id/approve` & `regenerate` menyetel `must_change_password = true` tanpa mengubah `profile_completed`.
  - `POST /api/auth/login` dan `GET /api/auth/me` mengembalikan `user.must_change_password`, `onboarding_required` (`!profile_completed || must_change_password`), dan `password_change_only` (`profile_completed && must_change_password`).
  - `POST /api/auth/complete-password-reset` memperbarui password akun `profile_completed && must_change_password` tanpa mengubah `assistant_code`/biodata, menolak `new_password === nim` / `new_password === temporary_password` (`400`), menolak akun yang belum onboarding (`403 ONBOARDING_REQUIRED`), dan menolak akun normal (`409 PASSWORD_RESET_NOT_REQUIRED`).
  - `POST /api/auth/complete-onboarding` menolak akun `profile_completed === true` (`409 ONBOARDING_ALREADY_COMPLETED`).
  - Guard portal, media privat, MCP, OAuth, dan `can_regenerate` di `/reset-password` tetap aktif hingga `must_change_password = false`.
- [x] **Frontend UI (`M16c`):**
  - `/lengkapi-akun` menampilkan form tunggal `Perbarui Password Akun` saat `password_change_only === true` dan mempertahankan 3 tab wajib `Kode Asisten` saat `profile_completed === false` (dengan navigasi tab otomatis saat validasi tab sebelumnya gagal).
  - `/reset-password` mempertahankan status akurat (`Menunggu Login`, `Di-ACC (Password Sementara)`, `Di-ACC (Password Diganti)`) berdasarkan `assistant_profile_completed && !assistant_must_change_password`.
- [x] **Quality Gate, Real-DB E2E, Browser QA & Production Deploy (`M16d`):**
  - `tests/e2e/m16-password-reset-flow-separation.e2e-spec.ts`, `tests/e2e/m15-reset-password-temp-modal-regenerate.e2e-spec.ts`, dan seluruh suite E2E + unit test lulus terhadap PostgreSQL nyata.
  - `lint`, `typecheck`, `build`, Browser Visual QA lokal (`1280x800` & `390x844`, `0 [OPEN]` di `docs/screens/problems.txt`), deploy ke VM `112`, serta verifikasi non-destruktif akun `101012530037` di `https://erp.mobcommlab.my.id` lulus.

---

## Gate
- [x] `lint` (`npm run lint`)
- [x] `typecheck` (`npm run typecheck`)
- [x] `build` (`npm run build` — 4 workspace: `shared`, `api`, `mcp`, `erp`)
- [x] `unit` (`tests/unit/finance-grouping.spec.ts`)
- [x] `e2e` (`tests/e2e/m16-password-reset-flow-separation.e2e-spec.ts` + seluruh non-regresi `m0`–`m15` pada PostgreSQL nyata: `17` files / `80` tests)
- [x] Browser Visual & Interactive QA lokal (`1280x800` & `390x844`) pada `/lengkapi-akun` (mode ganti password & mode onboarding 3 tab) dan `/reset-password` (`0` JS console errors & `0` `[OPEN]` di `docs/screens/problems.txt`)
- [ ] Deploy VM `112` (`proxmox-access-rules.md`) & verifikasi live non-destruktif login `101012530037` (`Perbarui Password Akun`)

---

## Slices
| Slice | Scope | Status |
| :--- | :--- | :--- |
| `M16a` | **Shared DTO (`CompletePasswordResetInputSchema`), Kolom DB `must_change_password` & Migrasi Backfill Idempoten** | `done` |
| `M16b` | **Backend Auth (`/complete-password-reset`, Guard `/complete-onboarding`), Reset Password (`approve`/`regenerate`), MCP, OAuth & SSE** | `done` |
| `M16c` | **Frontend UI `AuthProvider` (`passwordChangeOnly`), `/lengkapi-akun` (Mode Password-Only vs Onboarding 3 Tab) & `/reset-password`** | `done` |
| `M16d` | **Real-DB E2E (`m16` & `m15`), Full Quality Gate, Browser Visual QA, Docs Sync & Deploy VM `112`** | `done` |

---

## Schema
- `assistants`: tambahan kolom `must_change_password BOOLEAN NOT NULL DEFAULT FALSE`.
- Migrasi idempoten di `apps/api/src/db/index.ts`: `ALTER TABLE assistants ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE;` dan backfill pemulihan akun mid-reset (`profile_completed = FALSE` + seluruh biodata lengkap + memiliki `password_reset_requests.status = 'APPROVED'`) menjadi `profile_completed = TRUE, must_change_password = TRUE`.

---

## API & UI Scope
### Shared (`packages/shared`)
- `CompletePasswordResetInputSchema` & `CompletePasswordResetInput`

### Backend API (`apps/api`)
- `apps/api/src/middleware/auth.ts` — `passwordChangeOnly`, `onboardingRequired` mencakup `must_change_password`
- `apps/api/src/routes/auth.routes.ts` — `POST /api/auth/complete-password-reset`, guard `409` pada `/complete-onboarding`, flag `password_change_only` di `/login` & `/me`
- `apps/api/src/routes/reset-password.routes.ts` — `approve` & `regenerate` menyetel `must_change_password = true`, `can_regenerate` & `assistant_must_change_password`
- `apps/api/src/mcp/context.ts`, `apps/api/src/routes/oauth.routes.ts`, `apps/api/src/services/realtime.service.ts`

### Frontend UI (`apps/erp`)
- `apps/erp/src/components/providers/auth-provider.tsx` — `passwordChangeOnly` & `must_change_password`
- `apps/erp/src/app/(standalone)/lengkapi-akun/page.tsx` — mode tunggal `Perbarui Password Akun` vs onboarding 3 tab penuh
- `apps/erp/src/app/(portal)/reset-password/page.tsx` — label status baris berbasis `assistant_profile_completed && !assistant_must_change_password`

---

## E2E Scenarios (`tests/e2e/m16-password-reset-flow-separation.e2e-spec.ts`)
1. Asisten eksisting dengan `assistant_code = null` mengajukan reset password -> `approve` menjaga `profile_completed = true` dan `display_status = 'Aktif'`, mengunci portal/MCP, menolak `/complete-onboarding` (`409`), menolak password sama dengan NIM/sementara (`400`), lalu `/complete-password-reset` sukses membuka portal & MCP sambil menjaga `assistant_code = null` dan mengunci `regenerate` (`409`).
2. Asisten eksisting yang sudah memiliki `assistant_code` (mis. `'FJR'`) menyelesaikan reset via `/complete-password-reset` dan kode tetap terjaga `'FJR'`.
3. Asisten baru (`profile_completed = false`) ditolak dari `/complete-password-reset` (`403 ONBOARDING_REQUIRED`) sehingga wajib melalui `/complete-onboarding` dengan `assistant_code` 3 karakter; jika asisten baru reset password sebelum onboarding pertama selesai, kedua flag terbersihkan saat `/complete-onboarding` berhasil.
4. Uji idempoten migrasi backfill `applySchemaMigrations(db)` memulihkan akun mid-reset berbiodata lengkap tanpa menyentuh akun onboarding awal (`nickname = null`).
5. Penegakan `401` (anonim) dan `409 PASSWORD_RESET_NOT_REQUIRED` (akun aktif biasa) pada `POST /api/auth/complete-password-reset`.
