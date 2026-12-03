# 03 — Sinkronisasi Kategori Agenda Kalender Lab Dinamis ke MCP Server

**Dibuat:** 2026-12-03  
**Terkait Milestone:** `M14` (`docs/plan/m14-calendar-categories-settings-rbac.md`)  
**Status:** `PENDING IMPLEMENTATION (M14 hanya mencakup ERP Web + API)`

---

## 1. Konteks
Pada milestone **`M14`**, daftar kategori agenda Kalender Lab diubah dari opsi *hardcoded* menjadi tabel master dinamis `calendar_categories` di PostgreSQL yang dikelola melalui `/settings` → `Kalender Lab` dengan izin RBAC `kalender.kategori` (`ALLOWED` | `DENIED`).

Sesuai arahan user pada `M14`, **kode MCP Server (`apps/api/src/mcp/*` dan `apps/mcp/*`) sengaja tidak dimodifikasi pada iterasi ini** karena fokus pembaruan/bug MCP dijadwalkan pada sesi terpisah. Dokumen ini mencatat kebutuhan teknis agar MCP tetap sinkron saat sesi MCP dikerjakan berikutnya.

---

## 2. Kondisi yang Sudah Tersedia Pasca-`M14`
1. **Tabel Database (`apps/api/src/db/schema.ts`):**
   - `calendar_categories` (`id`, `name`, `color`, `sort_order`, `created_at`, `updated_at`) dengan *seed* awal: `Rapat Internal`, `Tech Talk`, `Training`, `Maintenance`.
2. **Kontrak Shared (`packages/shared/src/index.ts`):**
   - `CalendarCategorySchema`, `CalendarCategoryDto`, `CALENDAR_CATEGORY_COLORS`, `JABATAN_RULE_KEYS` (termasuk `'kalender.kategori'`).
3. **REST API (`apps/api/src/routes/calendar.routes.ts`):**
   - `GET /api/calendar` sudah menyertakan array `categories` terurut `sort_order ASC, created_at ASC`.
   - `GET /api/calendar/categories` mengembalikan daftar kategori aktif dari database.

---

## 3. Kondisi MCP Saat Ini yang Perlu Disinkronkan
- **`apps/api/src/mcp/read-tools.ts`:**
  - Belum memiliki *tool* pembacaan daftar kategori Kalender Lab aktif (`list_calendar_categories`), sehingga klien AI (Gemini / Claude / Codex) belum bisa melihat kategori kustom yang ditambah/diubah admin di `/settings`.
- **`apps/api/src/mcp/create-tools.ts` (`create_calendar_event`):**
  - Masih menggunakan fallback hardcoded `category: category ?? 'Agenda Lab'` (baris ~463) tanpa membaca kategori aktif pertama di `calendar_categories` maupun memberi info kategori yang tersedia di deskripsi/validasi opsional.

---

## 4. Daftar Tugas Sinkronisasi MCP untuk Sesi Mendatang
1. **Tambah Read Tool `list_calendar_categories` (`apps/api/src/mcp/read-tools.ts`):**
   - Guard: `hasJabatanAccess(actor, 'kalender.lab', ['CRUD', 'VIEW_ONLY']) || hasJabatanAccess(actor, 'kalender.kategori', ['ALLOWED'])`.
   - Query `calendar_categories` terurut `sort_order ASC, created_at ASC` dan kembalikan `{ categories }`.
2. **Perbarui `create_calendar_event` (`apps/api/src/mcp/create-tools.ts`):**
   - Perjelas deskripsi parameter `category` agar AI disarankan memanggil `list_calendar_categories` terlebih dahulu untuk mengetahui kategori aktif.
   - Jika `category` tidak diisi, ambil kategori pertama (`sort_order` terkecil) dari `calendar_categories` sebelum fallback ke `'Agenda Lab'`.
   - *(Opsional sesuai kebijakan saat itu)* Tentukan apakah MCP boleh mengirim string kategori bebas atau wajib cocok (case-insensitive) dengan `calendar_categories` aktif dan mengembalikan daftar kategori yang valid saat mismatch.
3. **Verifikasi & Real-DB E2E:**
   - Tambahkan skenario uji di suite E2E MCP (`tests/e2e/m6-mcp-connector.e2e-spec.ts` atau milestone MCP terkait) untuk memastikan `list_calendar_categories` dan `create_calendar_event` membaca kategori dinamis dari `calendar_categories` serta mematuhi RBAC `kalender.lab` / `kalender.kategori`.
