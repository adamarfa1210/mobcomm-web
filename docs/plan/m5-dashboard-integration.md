# m5-dashboard-integration — Dashboard Utama & Final Integration

**Spec Reference:** `docs/product-overview.md` §3  
**Status:** `done`

## Acceptance Criteria
- [x] Dashboard Utama (`/`, Frame `05`) menampilkan ringkasan real-time sesuai filter (`Bulan Ini | Semester | Semua`) dan periode aktif: Total Asisten Aktif, Saldo Kas (`Approved`) & Antrean Pending (`Kas | Reset PW | Proker`), Progres Proker Aktif (**menyembunyikan proker berstatus `Paused`**), Agenda terdekat (Google Calendar API), dan Berita terbaru. *(Detail akhir widget `05` dikonfirmasi ulang tepat sebelum slice `M5b`; sub-bagian non-urgent dapat diarahkan sementara ke `/coming-soon`.)*
- [x] Seluruh menu di sidebar (`AppShell`) muncul dinamis sesuai `jabatan_permissions` user yang login (modul dengan `access_level = HIDDEN` dihapus dari sidebar).
- [x] Rute yang belum dibangun / non-urgent secara bersih diarahkan ke `(standalone)/coming-soon`.
- [x] Seluruh E2E suite (`M0`–`M5`) lulus di PostgreSQL nyata dan `docs/screens/problems.txt` = 0 `[OPEN]`.

## Gate
- [x] `lint` + `typecheck` + `build`
- [x] `e2e` (Full suite `M0`–`M5` pada PostgreSQL nyata)
- [x] Browser Visual QA Desktop & Mobile (`docs/screens/problems.txt` = 0 `[OPEN]`)
- [x] `vibecode check`

## Slices
| Slice | Scope | Status |
| :--- | :--- | :--- |
| `M5a` | Endpoint agregasi `GET /api/dashboard` + E2E | `done` |
| `M5b` | UI Dashboard Utama (`/`) + integrasi penuh navigasi sidebar + Visual QA | `done` |
