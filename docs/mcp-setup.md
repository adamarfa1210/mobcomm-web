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

## 4. Daftar Tools & Batasan Keamanan (`ADR-019`)

Setiap pemanggilan tool dievaluasi *real-time* mengikuti status akun (`Aktif`), aturan `mcp.access`, `jabatan_permissions`, dan `proker_role_permissions` di `/settings`.

### Read Tools (9 + Konteks)
- `get_my_mcp_context` — identitas akun, jabatan, dan matriks izin Anda saat ini
- `get_dashboard_summary` — KPI operasional (proker `PAUSED`/`DIBATALKAN` disembunyikan; data kas hanya untuk jabatan berizin `kas.asisten`)
- `list_assistants` — daftar asisten + `jabatan.category` + `division` *(wajib `master.asisten`)*
- `list_lab_divisions` — daftar Master Divisi Kepengurusan (`lab_divisions`)
- `list_prokers` — daftar Program Kerja & ringkasan task
- `get_proker_tasks` — daftar divisi & task Kanban sesuai visibilitas Role Proker
- `list_finance_summary` & `list_finance_transactions` — ringkasan & daftar kas *(wajib `kas.asisten`)*
- `list_calendar_events` — agenda Kalender Lab *(wajib `kalender.lab`)*
- `list_news` — berita internal/publik (draft hanya tampil untuk editor `berita.kelola = CRUD`)

### Create Tools (5 — Tanpa Delete & ACC/Approve)
- `create_proker_task` — tambah task Kanban pada divisi proker (`BERJALAN`) *(mengikuti `proker.kanban`)*
- `submit_task_progress` — ajukan perubahan status task (`PENDING` approval) sebagai panitia proker
- `create_finance_request` — ajukan permintaan kas baru berstatus `Pending` *(wajib `kas.pengajuan = ALLOWED`)*
- `create_calendar_event` — tambah agenda Kalender Lab *(wajib `kalender.lab = CRUD`)*
- `create_news_draft` — buat draft berita (`is_published = false`) *(wajib `berita.kelola = CRUD`)*

---

## 5. Kontrol Admin & Pencabutan Token
- Admin (`settings.integrasi = ALLOWED`) dapat membatasi jabatan mana yang boleh membuat token lewat **Settings & RBAC → Integrasi & Sistem → Google Calendar & MCP (`mcp.access`)**, serta memantau dan memaksa **Revoke** token asisten dari panel yang sama.
- Setiap mutasi melalui `/mcp` tercatat di `audit_logs` dengan `performed_by = "mcp:<nim>:<nama_token>"` dan langsung memicu update real-time SSE ke browser ERP.
