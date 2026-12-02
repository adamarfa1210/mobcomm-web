# Panduan Koneksi MCP Server ERP Mobcomm (`/mcp`)

Dokumen ini menjelaskan cara menghubungkan akun ERP Mobcomm pribadi Anda ke **Gemini, ChatGPT (GPT), Claude, Codex, dan Antigravity** melalui **Official MCP Server (`/mcp`)** (`ADR-019`, `ADR-020`).

---

## 1. Membuat Token MCP Pribadi
1. Login ke portal ERP Mobcomm dengan NIM & Password Anda.
2. Buka menu **Profil Saya (`/profil`)** lalu pilih tab **`Koneksi MCP`**.
   > *(Jika tab ini tidak muncul, berarti Admin membatasi aturan `mcp.access` untuk Jabatan Anda di `/settings`.)*
3. Klik **`+ Buat Token MCP`**, beri label klien (mis. `Gemini Personal`, `ChatGPT`, `Claude Desktop`), lalu salin **Bearer Token** (`mobcomm_mcp_...`) yang hanya ditampilkan **satu kali**.
4. Salin juga URL endpoint Remote MCP yang tampil di halaman tersebut (`https://erp.mobcommlab.my.id/mcp` untuk produksi atau `http://127.0.0.1:4000/mcp` untuk pengembangan lokal).

---

## 2. Koneksi Remote Streamable HTTP (Disarankan untuk Web & Desktop)

Gunakan konfigurasi ini bila klien AI Anda mendukung **Remote MCP (Streamable HTTP)** dengan header `Authorization: Bearer <TOKEN>`:

### Antigravity / Claude Code / Codex / MCP Client JSON
```json
{
  "mcpServers": {
    "erp-mobcomm": {
      "url": "https://erp.mobcommlab.my.id/mcp",
      "headers": {
        "Authorization": "Bearer mobcomm_mcp_GANTI_DENGAN_TOKEN_ANDA"
      }
    }
  }
}
```

### Gemini Connectors, ChatGPT Web & Claude Web (Standard OAuth 2.1)
- Klien web resmi (**Gemini**, **ChatGPT Web**, dan **Claude Web**) **mewajibkan Standard OAuth 2.1** (tidak menerima Bearer Token manual pada kolom URL).
- Cukup masukkan **MCP Server URL** `https://erp.mobcommlab.my.id/mcp` (jangan menempelkan token `mobcomm_mcp_...` di kolom URL), klik **Next / Connect**, lalu login menggunakan NIM & Password ERP Anda pada layar persetujuan `/oauth/authorize` dan klik **Izinkan & Hubungkan**.
- Setelah terhubung, sesi OAuth Anda otomatis muncul di **Profil Saya → Koneksi MCP** dengan badge `OAuth 2.1` dan dapat dicabut kapan saja.

> **Catatan Infrastruktur Produksi:**
> - Pastikan container Nginx (`nginx/default.conf`) sudah di-restart agar blok `location /mcp`, `/.well-known/oauth-*`, dan `/oauth/` aktif tanpa buffering.
> - Produksi berjalan menggunakan **domain tetap Cloudflare Tunnel** **`https://erp.mobcommlab.my.id`** melalui host systemd `cloudflared.service` (Tunnel `Platform-NearRT-RIC` → `http://192.168.10.124:80` → `erp-mobcomm-nginx`), bukan quick tunnel sementara (`*.trycloudflare.com`). Lihat [docs/cloudflare-tunnel-dns.md](./cloudflare-tunnel-dns.md).

---

## 3. Koneksi Local `stdio` Wrapper (`@mobcomm/mcp`)

Jika klien AI desktop/CLI Anda (mis. **Claude Desktop** atau **Codex CLI** lokal) hanya menerima transport `stdio`, gunakan bridge `@mobcomm/mcp` (`apps/mcp/dist/index.js`):

```bash
# Build terlebih dahulu dari root monorepo
npm run build --workspace=@mobcomm/mcp
```

Lalu pasang di konfigurasi MCP client Anda:
```json
{
  "mcpServers": {
    "erp-mobcomm": {
      "command": "node",
      "args": [
        "C:/Users/Adam Arfa/Documents/Project/ERP Mobcomm/apps/mcp/dist/index.js"
      ],
      "env": {
        "MOBCOMM_MCP_URL": "https://erp.mobcommlab.my.id/mcp",
        "MOBCOMM_MCP_TOKEN": "mobcomm_mcp_GANTI_DENGAN_TOKEN_ANDA"
      }
    }
  }
}
```

---

## 4. Daftar Tools & Batasan Keamanan (`ADR-019`, `ADR-021`, `ADR-022`)

Setiap pemanggilan tool dievaluasi *real-time* mengikuti status akun (`Aktif`), aturan `mcp.access`, `jabatan_permissions`, dan `proker_role_permissions` di `/settings`. Total tersedia **23 tools atomic** (15 Read + 8 Write non-destruktif).

### Read Tools (13 + Konteks)
- `get_my_mcp_context` — identitas akun, jabatan, dan matriks izin Anda saat ini
- `get_dashboard_summary` — KPI operasional (proker `PAUSED`/`DIBATALKAN` disembunyikan; total asisten mengecualikan jabatan berlabel `exclude_from_count` seperti `Admin`; data kas hanya untuk jabatan berizin `kas.asisten`)
- `list_assistants` — daftar asisten + `jabatan` (`category`, `sort_order`, `exclude_from_count`) + `division` (`sort_order`), mendukung parameter `include_admin` sesuai izin `master.asisten_admin` (default `false`/tersembunyi) serta diurutkan dinamis (`profile_completed = true` mengikuti `sort_order` Jabatan & Divisi, `Onboarding` di bawah by `NIM`) *(wajib `master.asisten`)*
- `list_jabatan` — daftar Master Jabatan kepengurusan (`INTI` / `KEPALA_DIVISI` / `STAFF_DIVISI`) terurut `sort_order` beserta flag `exclude_from_count`
- `list_lab_divisions` — daftar Master Divisi Kepengurusan (`lab_divisions`) terurut `sort_order`
- `list_prokers` — daftar Program Kerja & ringkasan task
- `list_proker_candidates` — daftar kandidat asisten `Aktif` untuk kepanitiaan proker (mendukung filter `search` atau `nims[]` dengan hasil `missing_nims`) *(wajib `proker.manager`, `master.asisten`, atau Penanggung Jawab/Inti proker)*
- `list_proker_divisions` — daftar divisi pada satu Program Kerja (`id`, `name`, `color`)
- `list_proker_members` — daftar panitia proker (`proker_role`, `proker_division_id`) + `can_manage_panitia`
- `get_proker_tasks` — daftar divisi & task Kanban sesuai visibilitas Role Proker
- `list_finance_summary`, `list_finance_transactions`, & `list_assistant_dues` — ringkasan saldo, daftar transaksi kas (beserta `transaction_date` & `running_balance`), dan matriks iuran uang kas 12 bulan per asisten *(wajib `kas.asisten`)*
- `list_calendar_events` — agenda Kalender Lab *(wajib `kalender.lab`)*
- `list_news` — berita internal/publik (draft hanya tampil untuk editor `berita.kelola = CRUD`)

### Write Tools (8 — Tanpa Delete & ACC/Approve)
- `import_assistant_nims` — import 1..100 NIM asisten baru ke Master Asisten *(wajib `master.asisten = CRUD`; duplikat otomatis di-skip)*
- `create_proker_division` — tambah 1 (`name`) atau batch (`divisions[]`) divisi proker *(wajib `proker.panitia = CRUD`)*
- `upsert_proker_member` — tambah atau ubah `proker_role` & `proker_division_id` untuk 1 panitia atau batch hingga 100 panitia (`members[]`, mendukung `assistant_id` maupun `nim`) *(wajib `proker.panitia = CRUD`)*
- `create_proker_task` — tambah task Kanban pada divisi proker (`BERJALAN`) *(mengikuti `proker.kanban`)*
- `submit_task_progress` — ajukan perubahan status task (`PENDING` approval) sebagai panitia proker
- `create_finance_request` — ajukan permintaan kas baru berstatus `Pending` *(wajib `kas.pengajuan = ALLOWED`)*
- `create_calendar_event` — tambah agenda Kalender Lab *(wajib `kalender.lab = CRUD`)*
- `create_news_draft` — buat draft berita (`is_published = false`) *(wajib `berita.kelola = CRUD`)*

### Contoh Pola Komposisi Fleksibel
- **Cek panitia proker:** `list_prokers` → `list_proker_divisions` → `list_proker_members`
- **Import NIM asisten baru saja:** `list_jabatan` → `import_assistant_nims`
- **Input panitia & NIM baru secara batch (dioptimalkan ~5–6 call untuk Gemini/Chat AI):**
  1. `list_prokers` → temukan `proker_id`
  2. `list_proker_divisions` → cek divisi yang sudah ada
  3. `create_proker_division(proker_id, divisions[])` → buat semua divisi baru dalam 1 call *(bila ada)*
  4. `list_proker_candidates(nims[])` → cek sekaligus NIM yang terdaftar dan `missing_nims`
  5. `list_jabatan` → `import_assistant_nims` → import seluruh `missing_nims` dalam 1 call *(bila ada)*
  6. `upsert_proker_member(proker_id, members[])` → assign hingga 100 panitia sekaligus dalam 1 transaksi (mendukung `nim` langsung atau `assistant_id`)

---

## 5. Kontrol Admin & Pencabutan Token
- Admin (`settings.integrasi = ALLOWED`) dapat membatasi jabatan mana yang boleh membuat token lewat **Settings & RBAC → Integrasi & Sistem → Google Calendar & MCP (`mcp.access`)**, serta memantau dan memaksa **Revoke** token asisten dari panel yang sama.
- Setiap mutasi melalui `/mcp` tercatat di `audit_logs` dengan `performed_by = "mcp:<nim>:<nama_token>"` dan langsung memicu update real-time SSE ke browser ERP.

---

## 6. Migrasi & Reconnect dari Domain Lama (`*.trycloudflare.com`)
Apabila sebelumnya Anda terhubung menggunakan URL sementara `*.trycloudflare.com`, perbarui koneksi klien AI Anda ke domain tetap `https://erp.mobcommlab.my.id/mcp`:
- **Gemini Connectors / ChatGPT Web / Claude Web (OAuth 2.1):**
  1. Hapus/disconnect konektor lama yang mengarah ke `*.trycloudflare.com`.
  2. Cabut sesi token OAuth lama di **Profil Saya → Koneksi MCP** (atau `/settings` oleh Admin).
  3. Tambahkan ulang konektor menggunakan MCP Server URL **`https://erp.mobcommlab.my.id/mcp`**, lalu setujui ulang koneksi pada `/oauth/authorize`.
- **Antigravity / Claude Code / Codex (Remote JSON Bearer Token):**
  1. Ubah properti `"url"` pada konfigurasi JSON menjadi `"https://erp.mobcommlab.my.id/mcp"`.
  2. Personal Bearer Token (`mobcomm_mcp_...`) Anda tetap berlaku dan tidak perlu dibuat ulang.
- **Local `stdio` Wrapper (`@mobcomm/mcp`):**
  1. Ubah variabel lingkungan `"MOBCOMM_MCP_URL"` menjadi `"https://erp.mobcommlab.my.id/mcp"`.
  2. Restart klien AI agar konfigurasi `stdio` terbaru dimuat.

---

## 7. Catatan Operasional & Troubleshooting Gemini Web
- **Refresh / Reconnect setelah update server:** Apabila daftar atau skema tool MCP di server baru saja diperbarui, lakukan *Refresh* atau *Reconnect* konektor di `gemini.google.com/customize/connectors` agar cache tool Gemini menyinkronkan versi terbaru (22 tools + parameter batch).
- **Gunakan batch untuk daftar panitia besar:** Untuk >5 panitia, biarkan Gemini memanggil `create_proker_division(divisions[])` dan `upsert_proker_member(members[])` secara batch (sudah bawaan di deskripsi tool) agar tidak memicu jeda izin/turn berulang di UI Gemini.
- **Sesi multi-akun Google & Edge:** Jika muncul kendala saat *account linking* OAuth 2.1, gunakan profil Chrome dengan akun Google tunggal (tanpa `?pli=1`).
- **Referensi log lengkap:** Seluruh catatan investigasi dan perbaikan (`01`–`09`) terdokumentasi di [docs/mcp-progress/README.md](./mcp-progress/README.md).
