# 08 — Gemini Web Terhenti Setelah 3 Input Panitia Satuan & Optimasi Batch (`M7f`)

**Status:** `FIXED` *(Terverifikasi live di Gemini Web Connectors — 2026-12-01)*  
**Komponen:** `apps/api/src/mcp/read-tools.ts`, `apps/api/src/mcp/create-tools.ts`  
**Ditemukan Pada:** Uji input 28 panitia proker *Open Recruitment 2026* di Gemini Web (`2026-12-01` ~`13:00` WIB)

---

## Gejala
1. Setelah `M7a`–`M7d` di-deploy, koneksi MCP Gemini Web sudah lancar (`tools/list` 22 tools `200 OK`, tanpa nyangkut di *Connecting*).
2. Namun saat user meminta Gemini memasukkan **28 panitia proker** *Open Recruitment 2026* dari 2 gambar tabel, di `audit_logs` VM `112` tercatat Gemini berhenti setelah mengeksekusi **3 kali `UPSERT_PROKER_MEMBER`** (`13:00:13`, `13:00:19`, `13:00:21` WIB), dan tampilan share chat Gemini berhenti di tengah setelah 2 kali prompt izin `"Selalu izinkan"`.

---

## Akar Masalah
1. **`upsert_proker_member` & `create_proker_division` Awal Hanya Menerima 1 Item per Call:**
   Memasukkan 28 panitia + 6 divisi memaksa klien AI melakukan hingga **34+ tool call berurutan** (masing-masing memicu roundtrip `initialize` → `notifications/initialized` → `GET /mcp` → `tools/call` serta potensi prompt izin di Gemini Web), sehingga rentan terhenti oleh batas turn atau jeda izin UI Gemini.
2. **Lookup Kandidat & Resolusi NIM Terpisah:**
   `list_proker_candidates` hanya mendukung 1 string `search`, dan `upsert_proker_member` hanya menerima `assistant_id` (UUID), sehingga agen harus menarik seluruh daftar asisten terlebih dahulu untuk memetakan NIM → UUID.

---

## Solusi yang Diterapkan (`M7f` / `ADR-021`)
Tetap mempertahankan pemisahan tool atomic per domain (bukan 1 tool monolitik), tetapi memperkaya parameter agar komposabel secara batch & ringkas:
1. **`list_proker_candidates`:** Menambahkan filter opsional `nims[]` (maks. 100) yang mengembalikan `candidates` cocok beserta daftar `missing_nims` dalam 1 call.
2. **`create_proker_division`:** Mendukung input satuan (`name`, `color?`) **dan** batch `divisions[]` (1..50 divisi sekaligus dalam 1 `db.transaction`, otomatis melewati nama divisi duplikat via `skipped_divisions`).
3. **`upsert_proker_member`:** Mendukung input satuan **dan** batch `members[]` (1..100 panitia sekaligus dalam 1 `db.transaction` ACID — jika 1 item tidak valid, seluruh batch dibatalkan sebelum menulis ke DB), serta mendukung **`nim`** langsung selain `assistant_id`.

---

## Verifikasi
- **E2E (`tests/e2e/m7-mcp-asisten-panitia.e2e-spec.ts` `M7f`):** Terverifikasi `list_proker_candidates(nims[])`, `create_proker_division(divisions[])`, rollback atomik transaksi saat ada item tidak valid, dan `upsert_proker_member(members[])` campuran `nim` + `assistant_id` (`46/46` total E2E lulus).
- **Live QA Gemini Web di VM `112` (`13:43` WIB):** Uji pembuatan divisi & input 11 anggota riil DB pada proker uji coba selesai bersih dalam **2 batch call (~14 detik)** di `audit_logs`:
  - `13:43:10` WIB: `CREATE_PROKER_DIVISION` (`created_count: 3`)
  - `13:43:24` WIB: `UPSERT_PROKER_MEMBER` (`upserted_count: 11`)
