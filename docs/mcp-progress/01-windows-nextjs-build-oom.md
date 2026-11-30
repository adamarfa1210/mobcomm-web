# 01 — Out of Memory (`Zone Allocation failed` / `spawn UNKNOWN`) Saat Build `@mobcomm/erp` di Windows

**Status:** `FIXED`  
**Komponen:** `apps/erp/next.config.mjs`  
**Ditemukan Pada:** Gate build lokal `M6a`–`M6c`

---

## Gejala
Saat menjalankan `npm run build --workspace=@mobcomm/erp` di mesin Windows lokal, proses kompilasi TypeScript/Webpack berhasil, namun pada tahap `Generating static pages (0/18)` proses crash dengan salah satu error berikut:
- `Fatal process out of memory: Worklist::Segment::Create` (exit code `-2147483645`)
- `FATAL ERROR: Zone Allocation failed - process out of memory` (exit code `134`)
- `[Error: spawn UNKNOWN] { errno: -4094, code: 'UNKNOWN', syscall: 'spawn' }` meski `NODE_OPTIONS='--max-old-space-size=4096'` atau `512` sudah disetel.

---

## Akar Masalah
- Mesin pengembangan Windows memiliki **22 logical CPU** (`[Environment]::ProcessorCount = 22`).
- Secara default, `next build` men-spawn worker paralel sejumlah CPU core saat static page generation.
- Pada kondisi `FreePhysicalMemory ~13.6 GB` namun `FreeVirtualMemory` (sisa commit charge Windows) hanya sekitar **1.8–2.0 GB**, 22 worker Node yang masing-masing mereservasi memori virtual langsung menghabiskan sisa commit limit Windows sehingga terjadi kegagalan alokasi / spawn.

---

## Solusi yang Diterapkan
Membatasi jumlah worker build menjadi `2` khusus pada platform Windows (`win32`) di [apps/erp/next.config.mjs](../../apps/erp/next.config.mjs#L6-L8), tanpa mengubah perilaku build Linux di Docker produksi:

```js
...(globalThis.process?.platform === 'win32'
  ? { experimental: { cpus: 2 } }
  : {}),
```

---

## Verifikasi
- `npm run build` seluruh 4 workspace (`@mobcomm/shared`, `@mobcomm/api`, `@mobcomm/mcp`, `@mobcomm/erp`) selesai bersih dengan exit code `0` (`18/18` static pages).
