# Aligno Lab Design System (Legacy Draft — Golden Yellow Edition)

> **Catatan Pembaruan (`ADR-009`, 2026-11-29):** Palet **Golden Yellow Edition** di dokumen lama ini telah **digantikan** oleh **Design System V2 (`UI Kit V2 — NeoDB Cansaas Studio Grade`)** sebagai standar resmi frontend dan wireframe ERP Mobcomm. Lihat [docs/ui-wireframe-guide.md](./docs/ui-wireframe-guide.md) dan [docs/decisions.md](./docs/decisions.md#adr-009-design-system-v2-neodb-cansaas--studio-grade-brand-assets--tabbed-onboarding).

Dokumen ini menetapkan standar visual, token warna spektrum **Golden Amber & Warm Sun Yellow**, tipografi, struktur navigasi, dan spesifikasi komponen untuk seluruh antarmuka **Aligno Lab Management System**. Setiap halaman dan komponen baru wajib mengikuti panduan ini agar konsisten secara visual maupun fungsional.

---

## 1. Color Tokens

### Surface & Neutral Palette (Base Layer)
Permukaan antarmuka mempertahankan warna netral bersih dengan kontras lembut agar aksen kuning keemasan tampil tajam dan nyaman dibaca.

| Token | Hex | Deskripsi Visual | Penggunaan |
| :--- | :--- | :--- | :--- |
| `--bg-canvas` | `#FFFFFF` | Pure White | Latar utama area konten (*workspace*) & permukaan kartu (*card surface*) |
| `--bg-sidebar` | `#F7F8FA` | Off-White / Alabaster | Latar panel navigasi kiri (*sidebar*) & input pencarian |
| `--bg-column` | `#F4F5F7` | Whisper Gray | Wadah kolom Kanban & permukaan sekunder (*subtle surface*) |
| `--bg-pill-neutral` | `#F1F2F6` | Soft Cool Gray | Badge netral (`No priority`), *hover state* menu non-aktif |
| `--border-subtle` | `#E8EAED` | Light Border Gray | Garis pemisah (*divider*), *border* kontainer, dan batas panel |
| `--border-card` | `#EBECEF` | Card Border Gray | Garis tepi kartu (*card border*) |

### Typography Colors

| Token | Hex | Deskripsi Visual | Penggunaan |
| :--- | :--- | :--- | :--- |
| `--text-primary` | `#111827` | Deep Charcoal | Judul halaman (`H1`), judul kartu (`H3`), teks aktif, logo *brand*, teks tombol primer kuning |
| `--text-secondary` | `#4B5563` | Slate Gray | Label navigasi, teks *breadcrumb*, sub-navigasi, *header* kolom (`#374151`) |
| `--text-muted` | `#8C93A0` | Muted Cool Gray | Deskripsi singkat, tanggal, metadata, *placeholder* input |

### Brand & Semantic Status Colors (Golden Yellow Spectrum)
Seluruh aksen warna utama dan indikator status menggunakan spektrum kuning keemasan (*Golden Amber*) dengan tingkat kontras tinggi (WCAG AA compliant).

| Token | Background Hex | Text / Accent Hex | Deskripsi Visual | Penggunaan |
| :--- | :--- | :--- | :--- | :--- |
| `--brand-primary` | `#F59E0B` | `#111827` | Golden Amber | Tombol aksi primer aktif (`Filter (1)`), logo *brand*, indikator *tab* aktif |
| `--brand-primary-hover` | `#D97706` | `#111827` | Deep Honey | *Hover state* tombol primer, teks tautan aktif, ikon menu terpilih |
| `--brand-tint` | `#FEF3C7` | `#B45309` | Soft Warm Amber | Latar sorotan *drag-and-drop*, *badge* organisasi, ring fokus |
| `--status-todo` | `#F1F2F6` | `#4B5563` | Neutral Gray | Status **To-do** (lingkaran garis putus-putus `#6B7280`) |
| `--status-completed` | `#FEF08A` | `#854D0E` | Bright Lemon / Bronze | Status **Completed** (titik emas tua `#CA8A04`) |
| `--status-progress` | `#FEF3C7` | `#B45309` | Butter Amber | Status **In progress** (ikon progres `#D97706`) |
| `--status-review` | `#FFEDD5` | `#9A3412` | Warm Apricot / Caramel | Status **In review** (titik oranye hangat `#EA580C`) |
| `--status-planning` | `#FEF9C3` | `#A16207` | Pale Cream / Olive Gold | Status **Planning** (lingkaran kuning cerah `#EAB308`) |

### Kanban Column Indicators (`10px x 10px`, `rounded-[3px]`)
* **General to-dos:** `#9CA3AF` (Cool Gray)
* **Strategy & Planning:** `#FACC15` (Sun Yellow)
* **Preparation & Design:** `#F59E0B` (Golden Amber)
* **Execution:** `#D97706` (Deep Honey)

---

## 2. Typography (`Inter`)

Seluruh antarmuka menggunakan jenis huruf **`Inter`** (`-apple-system, BlinkMacSystemFont, sans-serif`) dengan *anti-aliasing* aktif.

| Role | Size | Weight | Line Height | Letter Spacing | Color |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Page Title (`H1`)** | `22px` – `24px` | `700` (Bold) | `1.25` | `-0.02em` | `#111827` |
| **Brand Wordmark** | `17px` | `700` (Bold) | `1.2` | `-0.02em` | `#111827` |
| **Card Title (`H3`)** | `14px` | `600` (SemiBold) | `1.4` | `0` | `#111827` |
| **Column / Section Title** | `13px` | `600` (SemiBold) | `1.3` | `0` | `#374151` |
| **Nav & Tab Label** | `13px` | `500` / `600` (Active) | `1.4` | `0` | `#4B5563` / `#111827` |
| **Body & Description** | `12px` | `400` (Regular) | `1.5` | `0` | `#8C93A0` |
| **Metadata (Date/Subtask)** | `12px` | `500` (Medium) | `1.3` | `0` | `#8C93A0` |
| **Badge / Pill Text** | `11px` | `500` (Medium) | `1.2` | `0` | *Contextual* |
| **Sidebar Group Label** | `10px` | `700` (Bold) | `1.2` | `0.06em` (`uppercase`) | `#9CA3AF` |

---

## 3. Navigation & Information Architecture

### Sidebar Hierarchy (`240px` Fixed Width)
Panel navigasi kiri menggunakan latar `#F7F8FA` dengan batas kanan `1px solid #E8EAED`. Item aktif ditandai dengan kartu putih (`#FFFFFF`), *border* `#E8EAED`, teks `#111827` (`font-weight: 600`), dan ikon aksen `#D97706`.

1. **Dashboard** — Ringkasan KPI asisten, saldo kas, dan grafik aktivitas mingguan.
2. **Master** *(Expandable Group)*
   * **Asisten** — Direktori data asisten, divisi, angkatan, dan status keaktifan.
3. **Calendar** — Jadwal piket laboratorium, praktikum, dan tenggat program kerja.
4. **Keuangan** *(Expandable Group)*
   * **Kas Asisten** — Rekapitulasi iuran kas bulanan, pemasukan, dan pengeluaran operasional.
5. **Proker** — Manajemen program kerja berbasis papan Kanban, List View, dan Calendar.
6. **Berita** — Manajemen publikasi artikel, pengumuman praktikum, dan dokumentasi kegiatan.
7. **CMS** — Pengaturan konten halaman depan (*Hero Banner*, profil lab, dan informasi kontak).
8. **Settings** — Konfigurasi identitas organisasi, hak akses peran (*roles*), dan preferensi sistem.

---

## 4. Layout & Spacing Architecture

### App Shell Structure
1. **Left Sidebar (`240px`):**
   * **Top:** Logo kotak membulat `#F59E0B` dengan ikon bingkai gelap `#111827` + nama *workspace*.
   * **Middle:** Daftar menu utama dengan dukungan *accordion tree* (`border-l border-[#E8EAED]`).
   * **Bottom:** Kartu *Workspace / User Switcher* berlatar `#FFFFFF` dengan *badge* inisial `#FEF3C7` / `#B45309`.
   * **Responsive:** Berubah menjadi *slide-over drawer* dengan *backdrop* gelap pada layar `< 1024px`.
2. **Top Header Bar (`52px` height):**
   * **Kiri:** *Breadcrumb* hierarki navigasi (`Organisasi > Menu > Halaman Aktif`).
   * **Kanan:** *Avatar stack* anggota aktif, input pencarian cepat (`focus:border-[#F59E0B]`), dan tombol notifikasi dengan titik indikator `#F59E0B`.
3. **Sub-Header & View Toolbar:**
   * **Baris Atas:** Judul halaman (`H1`) dengan jarak atas `20px`.
   * **Baris Bawah:** *Underline tabs* di kiri dengan garis bawah aktif `2px solid #F59E0B`, serta tombol aksi di kanan (`Filter`, `+ Add`, `Customize`).

### Spacing Scale (`4px` Base Grid)
* `4px` (`gap-1`): Jarak antara ikon mikro dan teks di dalam *pill*.
* `8px` (`gap-2`): Jarak antar tombol di *toolbar* dan elemen metadata.
* `12px` (`space-y-3`): Jarak vertikal antar kartu di dalam kolom Kanban.
* `14px` – `16px` (`p-[14px]` / `gap-4`): *Padding* internal kartu dan jarak horizontal antar kolom.
* `24px` (`px-6`): *Padding* horizontal utama area konten.

---

## 5. Component Specifications

### Buttons
* **Height:** `32px` (`h-8 px-3`)
* **Border Radius:** `8px` (`rounded-lg`)
* **Font:** `12px`, `font-weight: 600` (Primary) / `500` (Secondary)
* **Primary Variant (Golden Amber):** `bg: #F59E0B`, `text: #111827`, `hover: #D97706`
* **Secondary / Outline Variant:** `bg: #FFFFFF`, `text: #111827` / `#4B5563`, `border: 1px solid #E8EAED`, `hover: #F7F8FA`

### Cards
* **Background:** `#FFFFFF`
* **Border:** `1px solid #EBECEF` (`hover: border-amber-300/80`)
* **Border Radius:** `10px` (`rounded-[10px]`)
* **Padding:** `14px` (`p-[14px]`)
* **Shadow Default:** `0 1px 2px rgba(16, 24, 40, 0.04), 0 1px 1px rgba(16, 24, 40, 0.02)`
* **Shadow Hover:** `0 4px 12px rgba(16, 24, 40, 0.07)`

### Form Inputs & Focus States
* **Background:** `#F7F8FA` (default) / `#FFFFFF` (active)
* **Border:** `1px solid #E8EAED`
* **Border Radius:** `8px` (`rounded-lg`)
* **Focus State:** `border-color: #F59E0B`, `box-shadow: 0 0 0 3px rgba(245, 158, 11, 0.2)`

### Status & Priority Pills
* **Border Radius:** `6px` (`rounded-[6px]`)
* **Padding:** `2px 8px` (`py-0.5 px-2`)
* **Font:** `11px`, `font-weight: 500`
* **Leading Indicator:** *Dot* lingkaran `6px` (`w-1.5 h-1.5`) atau ikon mikro `8px` di sebelah kiri label.

### Avatar Stack & Iconography
* **Avatar Size:** `20px` (kartu) dan `24px` (*top header*), `rounded-full`, `ring-[1.5px] ring-white`, *overlap* `-6px` (`-space-x-1.5`).
* **Icons:** Lucide Icons dengan *stroke width* `1.75px` (`w-3.5 h-3.5` untuk *toolbar*/kartu, `w-4 h-4` untuk navigasi *sidebar*).