# m1-auth-asisten-rbac — Auth (Opsi 2), Master Asisten, Master Jabatan & Settings RBAC

**Spec Reference:** `docs/build-spec.md` §1, §2.1, §2.2, `docs/decisions.md` ADR-002, ADR-009, ADR-011, ADR-013  
**Status:** `done`

## Acceptance Criteria
- [x] Login NIM + Password memakai `HttpOnly` Cookie, tabel `sessions` (mendukung *revoke*/logout paksa), dan *rate limiting* di `/login` & `/forgot-password`.
- [x] Import massal NIM-only + **`Jabatan Default Akun Baru`** mendukung 2 tab teks tanpa kotak (`Upload File XLSX/CSV` + `Download Template` CTA `Import File`, serta `Paste NIM` CTA `Import {N} Akun`), menghasilkan akun dengan `Password = NIM` dan `profile_completed = false`.
- [x] Halaman Master Asisten (`/asisten`) menampilkan tabel tanpa kolom `Role & Divisi` (kepengurusan memakai `Jabatan` dari Master Jabatan; filter `Semua Jabatan` & `Status: Semua`), dilengkapi modal aksi baris (`15H` dropdown `Jabatan`, dropdown `Status`, & `Hapus Akun` → `15I`).
- [x] Saat `Password == NIM`, akses modul lain dikunci dan diarahkan ke `/lengkapi-akun` dengan 3 tab teks kontras (`Data diri` | `Kontak` | `Ubah Password`), input 1 kolom menurun (`NIM` & `Jabatan` *read-only*, dilengkapi `Nama Panggilan` & `Tanggal Lahir`), dan CTA rata kanan (`Lanjut` / `Simpan`).
- [x] Lupa Password (modal ringkas `15A` berisi alasan reset dengan NIM terdeteksi otomatis) & modul independen ACC Reset Password (`/reset-password` dengan kolom `Jabatan`, badge pending di sidebar, modal `15AA`/`15AB`) berjalan end-to-end.
- [x] Profil Saya (`/profil`) memiliki 2 tab teks underline (`Biodata Asisten` & `Keamanan & Password` tanpa `Role & Divisi`) serta modal `15AC` (`Ubah Foto Profil` `.webp` via `/api/media/upload`).
- [x] Halaman Settings & Hak Akses (`/settings`) menggunakan **Sidebar Internal tanpa navbar** (`Master Asisten`, `Master Jabatan`, `Program Kerja: Manager`, `Program Kerja: Panitia & Kanban`, `Kas Asisten`, `Kalender Lab`, `Berita Internal`, `Reset PW & CMS`, `Google Calendar & MCP`), aturan *accordion* (`rule_key → Jabatan/Role Proker → Dropdown hak akses`), termasuk **CRUD Master Jabatan** (`15AD`/`15AE`) dan opsi `Tidak Diizinkan (Sembunyikan)` yang otomatis menyembunyikan menu modul terkait dari sidebar akun pengguna.

## Gate
- [x] `lint` + `typecheck` + `build`
- [x] `e2e` (`tests/e2e/m1-auth-asisten-rbac.e2e-spec.ts` pada PostgreSQL nyata)
- [x] Browser Visual QA Desktop & Mobile (`docs/screens/problems.txt` = 0 `[OPEN]`)

## Slices
| Slice | Scope | Status |
| :--- | :--- | :--- |
| `M1a` | Schema `jabatan_positions` (Master Jabatan), `jabatan_permissions`, `proker_role_permissions`, `assistants`, `sessions`, `password_reset_requests` + seed Jabatan & izin default | `done` |
| `M1b` | Auth Opsi 2 (`/login`, `/logout`, `/me` + permissions & hidden menus, rate limit, `HttpOnly` cookie, `/complete-onboarding`, `/forgot-password`, endpoint upload `/api/media/upload`) + E2E | `done` |
| `M1c` | CRUD Master Asisten (`15D-A/B`, `15H`, `15I`), ACC Reset Password (`/reset-password`), Profil Saya (`/profil`), CRUD Master Jabatan & Settings RBAC (`jabatan_permissions` & `proker_role_permissions`) + E2E | `done` |
| `M1d` | UI `/login`, `/lengkapi-akun`, `/asisten`, `/reset-password`, `/profil`, `/settings` (`07-A`–`07-F`) + Visual QA | `done` |

## Schema
- `jabatan_positions` *(Master Jabatan)*: `id`, `name` (UNIQUE, cth: `Koordinator Lab`, `Wakil Koordinator`, `Sekretaris Lab`, `Bendahara Lab`, `Kepala Divisi`, `Asisten Divisi`), `description`, `is_system`, `created_at`
- `jabatan_permissions`: `id`, `jabatan_id` (FK -> `jabatan_positions`), `rule_key` (`master.asisten`, `master.jabatan`, `proker.manager`, `kas.asisten`, `kas.pengajuan`, `kalender.lab`, `berita.kelola`, `reset_pw.acc`, `cms.manage`, `settings.integrasi`), `access_level` (`CRUD` | `VIEW_ONLY` | `HIDDEN` | `ALLOWED` | `DENIED`)
- `proker_role_permissions`: `id`, `proker_role` (`PENANGGUNG_JAWAB` | `INTI` | `KEPALA_DIVISI` | `STAFF_DIVISI`), `rule_key` (`proker.panitia`, `proker.kanban`), `access_level` (`CRUD` | `VIEW_ONLY` | `CREATE_AND_APPROVE` | `MANAGE_DIVISION_TASKS` | `SUBMIT_PROGRESS`)
- `assistants`: `id`, `nim` (UNIQUE), `password_hash`, `full_name`, `nickname`, `birth_date`, `avatar_url`, `jabatan_id` (FK -> `jabatan_positions`), `prodi`, `angkatan`, `whatsapp_number`, `instagram`, `status` (`Aktif` | `Non-Aktif` | `Alumni`), `profile_completed`, `created_at`, `updated_at`
- `sessions`: `id`, `assistant_id`, `token_hash`, `expires_at`, `revoked_at`, `created_at`
- `password_reset_requests`: `id`, `assistant_id`, `reason`, `rejection_note`, `status` (`PENDING` | `APPROVED` | `REJECTED`), `reviewed_by`, `created_at`

## E2E Scenarios
1. Login valid/invalid, rate limiting, `HttpOnly` cookie session, logout/revoke session (`401` setelah revoke).
2. Import NIM-only + `jabatan_id` → login awal masuk `onboardingMode` → akses endpoint modul lain ditolak (`403`) hingga `/complete-onboarding` (3 tab + password `!== NIM`) selesai.
3. Lupa password (`15A`) → muncul di `/reset-password` → ACC mengembalikan password ke `NIM` dan memicu mode onboarding reset password.
4. Dynamic Settings RBAC: Jabatan tanpa izin modul ditolak (`403`) pada endpoint terkait & modul berstatus `HIDDEN` tidak dikembalikan di list menu `/me`, lalu langsung diizinkan (`200`) setelah `jabatan_permissions` diperbarui di `/settings`.
5. CRUD Master Jabatan: jabatan yang sedang dipakai asisten aktif ditolak hapus (`409` / wajib migrasi asisten terlebih dahulu).
