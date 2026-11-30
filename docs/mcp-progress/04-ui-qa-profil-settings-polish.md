# 04 — Temuan Browser Visual QA pada `/profil` & `/settings` (`M6c`)

**Status:** `FIXED`  
**Komponen:** `apps/erp/src/app/(portal)/profil/page.tsx`, `apps/erp/src/app/(portal)/settings/page.tsx`, `apps/erp/src/components/ui/underline-tabs.tsx`  
**Ditemukan Pada:** Browser Visual QA (Desktop `1280x800` & Mobile `390x844`)

---

## Gejala
Meskipun seluruh alur fungsional (`Buat Token MCP`, salin token sekali tampil, monitoring di `/settings`, `Paksa Revoke`, dan dropdown `mcp.access`) berjalan dengan HTTP `200` dan `0` console error, Browser Visual QA menemukan 3 masalah visual minor:
1. **Desktop `1280x800` (`/profil`):** Subtitle modal `Buat Token MCP Pribadi` terpotong elipsis (`Bearer Token untuk Gemini, ChatGPT, Claude, atau Antig...`).
2. **Mobile `390x844` (`/profil`):** Tab ke-3 pada `UnderlineTabs` (`Biodata Asisten`, `Keamanan & Password`, `Koneksi AI (MCP)`) memicu scrollbar horizontal yang terlihat di bawah tab bar.
3. **Desktop `1280x800` (`/settings`):** Teks deskripsi pada modal konfirmasi `Paksa Revoke` menampilkan karakter backtick markdown literal di sekitar `` `/mcp` ``.

---

## Solusi yang Diterapkan
1. Memendekkan subtitle modal menjadi `"Bearer Token Koneksi AI Pribadi"` dan label tab menjadi `"Koneksi MCP"` di [profil/page.tsx](../../apps/erp/src/app/(portal)/profil/page.tsx).
2. Menambahkan `[scrollbar-width:none] [&::-webkit-scrollbar]:hidden` pada container [underline-tabs.tsx](../../apps/erp/src/components/ui/underline-tabs.tsx#L22).
3. Mengganti backtick literal menjadi elemen `<code>/mcp</code>` di [settings/page.tsx](../../apps/erp/src/app/(portal)/settings/page.tsx).
4. Mencatat seluruh perbaikan sebagai `[FIXED]` di [docs/screens/problems.txt](../screens/problems.txt).

---

## Verifikasi
- `npm run lint`, `npm run typecheck`, `npm run build` (`18/18` halaman statis), dan `npm run test:e2e` lulus 100% setelah perbaikan diterapkan.
