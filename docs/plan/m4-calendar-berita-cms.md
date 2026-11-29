# m4-calendar-berita-cms — Google Calendar, Berita & Profile CMS

**Spec Reference:** `docs/build-spec.md` §2.5, `docs/decisions.md` ADR-005  
**Status:** `done`

## Acceptance Criteria
- [x] Calendar Lab (`/kalender`, `11`) terhubung langsung ke **Google Calendar API** melalui backend (read + `15U` tambah/edit + `15V` detail + `15W` hapus sesuai izin `kalender.lab` pada `jabatan_permissions`, tanpa tabel calendar lokal).
- [x] Jabatan berizin `settings.integrasi` dapat mengganti akun/Calendar ID resmi Google Lab dari `/settings` (`07-F`, `system_settings` terenkripsi) tanpa mengubah kode saat pergantian periode.
- [x] Modul Berita (`/berita` `12` dengan filter teks `Semua | Featured | Internal | Publik` + `15X` Baca Artikel, dan `/berita/kelola` `13` dengan modal 2 tab `15Y-A/B` & konfirmasi `15Z`) mendukung target `INTERNAL` | `PUBLIC` | `BOTH`, *featured*, gambar `.webp`, serta urutan prioritas (`↑`/`↓`).
- [x] Profile CMS (`/cms`, `14`) menyediakan editor konten untuk Web Profil Publik Lab + *Image Cropper* `.webp` 16:9 (`15F-Crop`) + endpoint publik *read-only* (`/api/public/*`) + webhook revalidasi. *(Catatan: detail struktur konten `14` dikonfirmasi ulang tepat sebelum slice `M4d`; bagian yang belum aktif dapat menggunakan `/coming-soon`.)*

## Gate
- [x] `lint` + `typecheck` + `build`
- [x] `e2e` (`tests/e2e/m4-calendar-berita-cms.e2e-spec.ts` pada PostgreSQL nyata + Google Calendar adapter test)
- [x] Browser Visual QA (`docs/screens/problems.txt` = 0 `[OPEN]`)

## Slices
| Slice | Scope | Status |
| :--- | :--- | :--- |
| `M4a` | Google Calendar API service & endpoints (`/api/calendar`) + RBAC + E2E | `done` |
| `M4b` | Schema `news_articles`, CRUD `/api/news`, reorder (`↑`/`↓`), & `/api/public/news` + E2E | `done` |
| `M4c` | Schema `cms_sections`/`cms_items`, CRUD `/api/cms`, `/api/public/*`, & webhook revalidasi + E2E | `done` |
| `M4d` | UI `/kalender`, `/berita`, `/berita/kelola`, `/cms` + Visual QA | `done` |

## Schema
- `news_articles`: `id`, `title`, `slug`, `category`, `content`, `cover_url`, `target_audience` (`INTERNAL`|`PUBLIC`|`BOTH`), `is_featured`, `is_published`, `sort_order`, `created_by`, `created_at`
- `cms_sections` / `cms_items` / `system_settings`: struktur fleksibel section & item untuk konten Web Profil Publik Lab serta konfigurasi sistem terenkripsi.
- *(Calendar tidak memakai tabel PostgreSQL — langsung ke Google Calendar API.)*
