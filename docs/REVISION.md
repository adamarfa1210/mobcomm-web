# Design & UX Revision Playbook — ERP Mobcomm

**Created:** 2026-11-29  
**Updated:** 2026-12-04  
**Purpose:** Panduan wajib agar seluruh desain wireframe di Figcraft dan implementasi frontend selanjutnya (mulai Kolom `05`–`13` serta `02`) langsung memenuhi standar preferensi UX proyek tanpa mengulang revisi yang sama.

---

## 1. Prinsip Utama
1. **Ringkas & Bebas Noise Visual:** Setiap elemen teks, kotak, ikon, dan badge harus punya fungsi aksi/data nyata. Jika judul dan kontrol sudah jelas, jangan tambahkan teks penjelasan.
2. **Konsistensi Tab & Navigasi Tanpa Kotak:** Seluruh navbar tab (di halaman maupun di dalam pop-up), sub-navbar, sidebar internal, dan tombol *back* menggunakan kontras teks (`#111827` aktif vs `#6B7280` non-aktif) tanpa kotak/pill pembungkus.
3. **Alur End-to-End (E2E) Lengkap & Dekat Secara Spasial:** Di kanvas Figcraft, setiap halaman langsung diikuti oleh pop-up terkaitnya (**Page → Pop-Ups**). Setiap tombol aksi (Tambah, Edit, Hapus, Lampiran) wajib memiliki layar pop-up & konfirmasinya.

---

## 2. Daftar Aturan Desain (Checklist Anti-Pengulangan)

### A. Elemen yang Dilarang Ditambahkan Tanpa Diminta
- **Subjudul / Deskripsi Instruksi Halaman & Modal:** Jangan menaruh kalimat pengantar di bawah H1 atau judul modal (contoh yang pernah dihapus: *"Pilih program kerja..."*, *"Kelola database 9 kolom..."*, *"Perubahan detail proker otomatis tersinkron..."*, *"/proker · Foto Cover 16:9..."*).
- **Kotak Info / Peringatan Berwarna (Banner Kuning / Biru):** Jangan membuat alert box berisi aturan sistem atau pengingat (contoh yang pernah dihapus: kotak kuning *"Password awal = NIM..."*, *"Aturan Alur Progres"*, kotak info biru di modal Reset Password, kotak *"Mode Agenda Proker Terisolasi"*).
- **Badge / Teks Metadata Berlebihan:**
  - Hapus pill statistik pasif di bar filter (`42 Terdaftar...`, `4 Belum Selesai`, `Agenda Kanban... (18 Task)` → cukup teks netral `18 Task` tanpa kotak).
  - Hapus label sumber data (`Sumber: Master Asisten`, `Sumber: Task Kanban Proker`) dan catatan RBAC di bawah form (`RBAC: Hanya Role Inti...`).
  - Hapus kode ID internal di UI (`#PRK-14`).
  - Hapus teks footer jumlah baris tabel (`Menampilkan 1–6 dari 42...`, `Menampilkan 6 dari 8...`), cukup kontrol pagination.
- **Kartu Info di Bawah Sidebar Global:** Tidak ada kotak `ERP Mobcomm V1` maupun tombol `Kelola Token MCP` di sidebar.

### B. Gaya Navigasi, Tab & Tombol Kembali
- **Semua Navbar Halaman & Pop-Up Tanpa Kotak:** Baik tab filter (`10A`), sub-navbar detail (`10C`–`10F`), tab onboarding (`02A`–`02C`), **maupun seluruh navbar tab di dalam pop-up** (`15B`, `15C`, `15D`, `15C-R`, dll.) **tidak boleh memakai kotak abu-abu / pill putih**. Gunakan **teks kontras** (`#111827` SemiBold aktif + garis bawah `2px` `#111827` di atas garis tipis `#E5E7EB`, dan `#6B7280` Regular untuk non-aktif).
- **Semua Komponen Pop-Up Wajib Menurun (1 Kolom Vertikal):** Tidak boleh ada input atau komponen konten di dalam badan pop-up yang disusun menyamping (2 kolom horizontal, mis. `Rentang Waktu` sebelah `Daftar Divisi`, `Tenggat` sebelah `Lampiran`, atau avatar `Pengaju` sebelah `ACC`). Semua komponen form/konten di dalam pop-up harus tersusun **vertikal 1 kolom ke bawah** (hanya tombol footer modal `Batal` + `Simpan` yang sejajar di bawah).
- **Sidebar Internal Halaman (contoh `10F` Settings):** Teks saja tanpa kotak/background pill; status aktif dibedakan lewat kontras teks (`#111827` SemiBold vs `#6B7280` Regular).
- **Tombol Kembali (contoh `< Daftar Proker`):** Cukup ikon chevron + teks, tanpa border/kotak.
- **Tanpa Dropdown Switcher Duplikat:** Jangan menaruh dropdown pemilih konteks (`Proker: ...`) di kanan sub-navbar jika user sudah masuk ke halaman detail item tersebut.

### C. Kartu, Tabel, Progress & Tombol Aksi
- **Minimalisme Kartu (`10A`):** Prioritaskan ukuran foto cover lebih besar; hilangkan deskripsi singkat dan hilangkan kotak/garis progress dari kartu daftar. Status cukup ditunjukkan dengan **titik berwarna** di sisi kanan area putih kartu (`Hijau = Berjalan`, `Kuning = Paused`, `Merah = Dibatalkan`, `Abu-abu = Selesai`), dan teks CTA cukup **`Detail`**.
- **Minimalisme Progress Card (`10D`):** Hilangkan logo kotak di tiap card, hilangkan kotak pembungkus rasio (`14/18 Task`) dan pakai warna teks muted, hapus teks petunjuk klik (`Klik card untuk rincian`), pertahankan teks status informasi singkatnya, serta seragamkan seluruh garis progress menjadi **hijau**.
- **Satu Pintu Aksi (No Duplicate CTA):** Jangan menaruh dua tombol untuk aksi yang sama (contoh: di `06` hapus `+ Tambah Asisten` karena sudah ada `Import NIM`; di `10B` hapus tombol hitam `+ Tambah Task` dan teks `+ Tambah Task` bawah kolom karena cukup ikon `+` di header kolom Kanban).
- **Aksi Baris Tabel Berupa Ikon:** Gunakan ikon vektor Lucide ringkas (mis. Pensil untuk edit, Orang Dicoret / Trash untuk keluarkan/hapus) alih-alih teks `Edit · Hapus`.

### D. Layout Form, Urutan Konten & Pemisahan Modal
- **Layout 1 Kolom Menurun:** Pada form onboarding (`02A`–`02C`), pengaturan (`10F`), dan **seluruh pop-up modal**, susun komponen/input **vertikal 1 kolom ke bawah**, hindari input mendatar berdampingan serta garis-garis/kotak abu pemisah yang tidak perlu.
- **Urutan Konten Detail Item (`15G`):** Informasi utama (Judul & Deskripsi) → Lampiran (Gambar, File, Link) → Metadata pelaku (Nama pengaju & penyetuju) tersusun menurun di bagian paling bawah di atas tombol aksi.
- **Pemisahan Tab Upload File vs Paste & Tab Lampiran:**
  - Import massal (`15D`) dipisah menjadi tab Upload File (`.xlsx`/`.csv` + `Download Template` + tombol `Import File`) dan tab Paste NIM (`Import {N} Akun`).
  - Pengajuan progres (`15B`) dipisah menjadi tab `Deskripsi Progres` dan tab khusus `Lampiran` (upload gambar/file & tambah link).
- **Penamaan & Pemisahan Domain (`Jabatan` vs `Role & Divisi Proker`):**
  - **Kepengurusan Lab (`/asisten`)** memakai **`Jabatan`** (terhubung ke **Master Jabatan** & hak akses).
  - **Kepanitiaan Proker (`10C`, `15M`)** memakai **`Role Proker`** (`Penanggung Jawab`, `Inti`, `Kepala Divisi`, `Staff Divisi`) dan **`Divisi Proker`** (beserta pemilihan warna badge divisi saat menambah divisi baru), tanpa membawa `Jabatan` kepengurusan. Saat pembuatan proker (`15C-B`), panitia cukup dipilih **namanya saja** (berstatus awal `Belum Diatur`), lalu `Role` & `Divisi` diatur per orang di tab `Panitia` (`10C`).
  - **Penugasan Task / Jobdesk (`15K`, `10B`):** Tugas **hanya diberikan ke `Divisi`**, tidak ke `Role` (sehingga form tambah task hanya memiliki dropdown `Divisi *`).

### E. Penataan Kanvas Figcraft & Alur Pop-Up
- **Page → Pop-Ups Berpasangan:** Setiap frame halaman langsung diikuti di bawahnya oleh frame pop-up modal yang dipanggil dari halaman tersebut. Jangan menumpuk seluruh halaman di atas lalu seluruh pop-up di paling bawah.
- **Hindari Modal Duplikat:** Jika suatu pengelolaan sudah memiliki halaman penuh (`10C` & `10F`), jangan membuat pop-up duplikatnya (`15B` kiri dihapus).
- **Lengkapi Pop-Up Aksi & Konfirmasi Hapus:** Setiap tombol tambah/edit/hapus wajib memiliki desain pop-up dan dialog konfirmasi destruktif (*"Yakin hapus ...?"*).

### F. Pengecualian Terdaftar — Panel Samping Kalender Lab & Calendar Proker (`M18` / `ADR-028`)
Terkhusus panel samping **`Agenda Lab`** (`/kalender`) dan **`Detail Agenda Task Proker`** (`/proker/[id]/calendar`), elemen berikut **diperbolehkan** berdasarkan keputusan UX `M18`:
- **Filter Segmented `Semua | Minggu Ini` & Rentang `Sen–Min`:** Pada header panel `Agenda Lab`, kontrol toggle berkotak ringkas (`Semua` vs `Minggu Ini`) dan sub-label rentang tanggal `Sen–Min: ...` (saat `Minggu Ini` aktif) diizinkan agar rentang filter Senin–Minggu terlihat jelas.
- **Badge `Draft` pada Agenda/Task Lampau:** Item yang sudah lewat (`< hari ini`) tetap ditampilkan di bawah item hari ini/mendatang dengan gaya muted dan badge `Draft`.
- **Footer `<Pagination compact showPageLabel />` Kondisional:** Kontrol pagination panel samping (6 item/halaman di `/kalender`, 4 item/halaman di `/proker/[id]/calendar`) diizinkan memakai `showPageLabel` (`Halaman X / Y`) dan hanya dirender ketika `totalPages > 1`.
