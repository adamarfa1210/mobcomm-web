# Panduan Koneksi MCP Server ERP Mobcomm (`/mcp`)

Dokumen ini menjelaskan cara menghubungkan akun ERP Mobcomm pribadi Anda ke **Gemini, ChatGPT (GPT), Claude, Codex, dan Antigravity** melalui **Official MCP Server (`/mcp`)** (`ADR-019`, `ADR-020`).

---

## 1. Membuat Token MCP Pribadi
1. Login ke portal ERP Mobcomm dengan NIM & Password Anda.
2. Buka menu **Profil Saya (`/profil`)** lalu pilih tab **`Koneksi MCP`**.
   > *(Jika tab ini tidak muncul, berarti Admin membatasi aturan `mcp.access` untuk Jabatan Anda di `/settings`.)*
3. Klik **`+ Buat Token MCP`**, beri label klien (mis. `Gemini Personal`, `ChatGPT`, `Claude Desktop`), lalu salin **Bearer Token** (`mobcomm_mcp_...`) yang hanya ditampilkan **satu kali**.
4. Salin juga URL endpoint Remote MCP yang tampil di halaman tersebut (mis. `https://erp.mobcomm.id/mcp` untuk produksi atau `http://127.0.0.1:4000/mcp` untuk pengembangan lokal).

---

## 2. Koneksi Remote Streamable HTTP (Disarankan untuk Web & Desktop)

Gunakan konfigurasi ini bila klien AI Anda mendukung **Remote MCP (Streamable HTTP)** dengan header `Authorization: Bearer <TOKEN>`:

### Antigravity / Claude Code / Codex / MCP Client JSON
```json
{
  "mcpServers": {
    "erp-mobcomm": {
      "url": "https://DOMAIN-ERP-ANDA/mcp",
      "headers": {
        "Authorization": "Bearer mobcomm_mcp_GANTI_DENGAN_TOKEN_ANDA"
      }
    }
  }
}
```

### Gemini Connectors, ChatGPT Web & Claude Web (Standard OAuth 2.1)
- Klien web resmi (**Gemini**, **ChatGPT Web**, dan **Claude Web**) **mewajibkan Standard OAuth 2.1** (tidak menerima Bearer Token manual pada kolom URL).
- Cukup masukkan **MCP Server URL** `https://DOMAIN-TETAP-ERP-ANDA/mcp` (jangan menempelkan token `mobcomm_mcp_...` di kolom URL), klik **Next / Connect**, lalu login menggunakan NIM & Password ERP Anda pada layar persetujuan `/oauth/authorize` dan klik **Izinkan & Hubungkan**.
- Setelah terhubung, sesi OAuth Anda otomatis muncul di **Profil Saya → Koneksi MCP** dengan badge `OAuth 2.1` dan dapat dicabut kapan saja.

> **Catatan Infrastruktur Produksi:**
> - Pastikan container Nginx (`nginx/default.conf`) sudah me-reload blok `location /mcp`, `/.well-known/oauth-*`, dan `/oauth/` agar Streamable HTTP & OAuth 2.1 berjalan lancar.
> - Gunakan **domain tetap Cloudflare Tunnel** (`erp-mobcomm-cloudflared`), bukan quick tunnel sementara (`*.trycloudflare.com`) karena URL yang berubah-ubah saat restart akan memutus issuer/registrasi OAuth.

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
        "MOBCOMM_MCP_URL": "https://DOMAIN-ERP-ANDA/mcp",
        "MOBCOMM_MCP_TOKEN": "mobcomm_mcp_GANTI_DENGAN_TOKEN_ANDA"
      }
    }
  }
}
```

---

## 4. Daftar Tools & Batasan Keamanan (`ADR-019`, `ADR-021`)

Setiap pemanggilan tool dievaluasi *real-time* mengikuti status akun (`Aktif`), aturan `mcp.access`, `jabatan_permissions`, dan `proker_role_permissions` di `/settings`. Total tersedia **22 tools atomic** (14 Read + 8 Write non-destruktif).

### Read Tools (13 + Konteks)
- `get_my_mcp_context` — identitas akun, jabatan, dan matriks izin Anda saat ini
- `get_dashboard_summary` — KPI operasional (proker `PAUSED`/`DIBATALKAN` disembunyikan; data kas hanya untuk jabatan berizin `kas.asisten`)
- `list_assistants` — daftar asisten + `jabatan.category` + `division` *(wajib `master.asisten`)*
- `list_jabatan` — daftar Master Jabatan kepengurusan (`INTI` / `KEPALA_DIVISI` / `STAFF_DIVISI`)
- `list_lab_divisions` — daftar Master Divisi Kepengurusan (`lab_divisions`)
- `list_prokers` — daftar Program Kerja & ringkasan task
- `list_proker_candidates` — daftar kandidat asisten `Aktif` untuk kepanitiaan proker (mendukung filter `search` atau `nims[]` dengan hasil `missing_nims`) *(wajib `proker.manager`, `master.asisten`, atau Penanggung Jawab/Inti proker)*
- `list_proker_divisions` — daftar divisi pada satu Program Kerja (`id`, `name`, `color`)
- `list_proker_members` — daftar panitia proker (`proker_role`, `proker_division_id`) + `can_manage_panitia`
- `get_proker_tasks` — daftar divisi & task Kanban sesuai visibilitas Role Proker
- `list_finance_summary` & `list_finance_transactions` — ringkasan & daftar kas *(wajib `kas.asisten`)*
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

## 6. Catatan Operasional & Troubleshooting Gemini Web
- **Refresh / Reconnect setelah update server:** Apabila daftar atau skema tool MCP di server baru saja diperbarui, lakukan *Refresh* atau *Reconnect* konektor di `gemini.google.com/customize/connectors` agar cache tool Gemini menyinkronkan versi terbaru (22 tools + parameter batch).
- **Gunakan batch untuk daftar panitia besar:** Untuk >5 panitia, biarkan Gemini memanggil `create_proker_division(divisions[])` dan `upsert_proker_member(members[])` secara batch (sudah bawaan di deskripsi tool) agar tidak memicu jeda izin/turn berulang di UI Gemini.
- **Sesi multi-akun Google & Edge:** Jika muncul kendala saat *account linking* OAuth 2.1, gunakan profil Chrome dengan akun Google tunggal (tanpa `?pli=1`).
- **Referensi log lengkap:** Seluruh catatan investigasi dan perbaikan (`01`–`08`) terdokumentasi di [docs/mcp-progress/README.md](./mcp-progress/README.md).
