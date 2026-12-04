# m17-notifications — Sistem Notifikasi Multi-Channel (In-App Realtime SSE + Web Push Gratis VAPID), Policy Per Jabatan & Role Proker, Preferensi Per Akun & RBAC Settings

**Spec Reference:** `docs/build-spec.md` (§1, §2.1–§2.6), `docs/decisions.md` (`ADR-013`, `ADR-016`, `ADR-017`, `ADR-023`, `ADR-024`, `ADR-025`, `ADR-027`)  
**Status:** `in-progress`  
**Created:** `2026-12-04`

---

## Konteks & Keputusan Desain

1. **Multi-Channel 100% Gratis (In-App SSE + Web Push VAPID):**
   - **In-App Notification (Realtime SSE):** Memperluas `RealtimeEventBus` dan endpoint `GET /api/events` (`ADR-016`) dengan ikon lonceng + popover daftar notifikasi + badge *unread* di `AppShell` tanpa polling berulang.
   - **Web Push Notification Gratis (W3C Push API + VAPID):** Menggunakan library `web-push` di `apps/api` bersama Service Worker (`apps/erp/public/sw.js`) dan Web App Manifest (`apps/erp/public/manifest.webmanifest`). Sepasang kunci VAPID dibuat sekali dan disimpan terenkripsi **HKDF v2** (`ADR-024`) di `system_settings` (atau di-override via env `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`), tanpa layanan pihak ketiga berbayar.
2. **Arsitektur Kontrol 3-Lapisan Notifikasi:**
   - **Lapisan 1 — Policy Berbeda per `Master Jabatan` & per `Role Proker` (`notification_role_policies`):**
     - Event level kepengurusan/organisasi (`scope_type = 'JABATAN'`) dipetakan per `jabatan_id` dan dikonfigurasi dinamis di `/settings` → `Notifikasi`.
     - Event level kepanitiaan proker (`scope_type = 'PROKER_ROLE'`) dipetakan per `ProkerRole` (`PENANGGUNG_JAWAB`, `INTI`, `KEPALA_DIVISI`, `STAFF_DIVISI`) dan dikonfigurasi dinamis di `/settings` → `Notifikasi`. Penentuan penerima proker tetap menghormati scope divisi (`target_division_id` / `is_all_divisions`) dan izin RBAC aktual agar tidak pernah membocorkan task/progres lintas divisi atau lintas hak akses (`ADR-023`).
   - **Lapisan 2 — Preferensi / Filter Per Akun (`notification_user_preferences`):**
     - Setiap asisten dapat membatasi jenis event mana saja yang ingin ditampilkan (In-App) maupun dikirim (Web Push) melalui `/profil` → tab baru **`Notifikasi`**.
     - Daftar event yang tampil di preferensi akun otomatis tersaring agar hanya menampilkan event yang memang berlaku bagi Jabatan atau kepanitiaan Proker akun tersebut (asisten tidak dapat mengaktifkan event di luar kewenangan rolenya).
   - **Lapisan 3 — RBAC Pengubah Status Notifikasi Diri Sendiri di `/settings`:**
     - Menambahkan 2 rule key baru ke `JABATAN_RULE_KEYS` (`packages/shared/src/index.ts`):
       - `notifikasi.manage_self` (`ALLOWED` | `DENIED`): mengontrol **Jabatan mana saja yang berhak mengubah status/preferensi notifikasinya sendiri** (toggle In-App / Web Push per event). Bila Jabatan akun diset `DENIED`, API `PUT /api/notifications/preferences` menolak dengan `403 FORBIDDEN` dan UI di `/profil` → `Notifikasi` tampil terkunci (*read-only* dengan keterangan *"Pengaturan notifikasi dikunci oleh Admin"*), sehingga notifikasi wajib dari role tetap diterima.
       - `notifikasi.settings` (`ALLOWED` | `DENIED`): mengontrol Jabatan mana yang berhak mengelola matriks Policy Notifikasi per Jabatan & Role Proker di `/settings` (default `ALLOWED` untuk `Admin` dan `Koordinator Lab`, dilindungi aturan anti-eskalasi `Admin`).
3. **Targeted SSE (`RealtimeEventBus`):**
   - Memperluas `RealtimeEventPayload` dengan `targetAssistantIds?: string[]` dan topik baru `'notifications'`.
   - `apps/api/src/routes/events.routes.ts` memastikan sinyal invalidasi `'notifications'` hanya dikirim ke koneksi SSE milik `auth.assistant.id` yang termasuk dalam `targetAssistantIds` (tanpa broadcast ke akun lain).
4. **Keamanan, Anti-Kebocoran & Idempotensi:**
   - Sesuai `ADR-024`, *temporary password* (`Mob-...`) hasil ACC atau *regenerate* `/reset-password` **tidak pernah** disertakan dalam payload notifikasi In-App maupun Web Push.
   - Pengingat terjadwal (`1.7` Deadline Task & `4.2` Agenda Lab) menggunakan kolom `dedupe_key` unik pada tabel `notifications` sehingga tidak mengirim pengingat duplikat meskipun container/server di-restart.
   - Subscription Web Push yang sudah kedaluwarsa (`404` / `410 Gone` dari push service browser) otomatis dihapus dari `push_subscriptions`.

---

## Katalog Lengkap 17 Event Notifikasi

| Kode | `event_key` | Modul | Cakupan Policy | Pemicu | Target Penerima & Guard RBAC | Default In-App | Default Web Push |
| :--- | :--- | :--- | :--- | :--- | :--- | :---: | :---: |
| `1.1` | `proker.lead_assigned` | Program Kerja | `JABATAN` | Manager membuat slot proker (`+ Sediakan Proker`) | Asisten yang ditunjuk sebagai Ketua Pelaksana (`lead_assistant_id`), bila policy jabatannya aktif | Ya | Ya |
| `1.2` | `proker.member_assigned` | Program Kerja | `PROKER_ROLE` | Ditambahkan ke panitia atau Role & Divisi diubah (web / MCP) | Asisten terkait (sesuai `proker_role` & policy `PROKER_ROLE`) | Ya | Ya |
| `1.3` | `proker.task_created` | Program Kerja | `PROKER_ROLE` | Task Kanban baru dibuat (web / MCP) | Panitia proker pada divisi target (atau semua panitia jika `is_all_divisions = true`) yang policy `PROKER_ROLE` & visibilitas kanbannya mengizinkan, kecuali pembuat task | Ya | Ya |
| `1.4` | `proker.progress_submitted` | Program Kerja | `PROKER_ROLE` | Panitia mengajukan perubahan status task (`Menunggu ACC Progres`) | Panitia proker yang `Role Proker`-nya punya izin ACC progres untuk task/divisi tsb (`CREATE_AND_APPROVE` / `MANAGE_DIVISION_TASKS` / `MANAGE_AND_ACC`) & policy aktif | Ya | Ya |
| `1.5` | `proker.progress_reviewed` | Program Kerja | `PROKER_ROLE` | Progres task di-ACC ke `Done` atau ditolak/dikembalikan | Pengaju progres (`requested_by`) & panitia divisi target (sesuai policy `PROKER_ROLE`), kecuali reviewer sendiri | Ya | Ya |
| `1.6` | `proker.status_changed` | Program Kerja | `PROKER_ROLE` | Status proker berubah (`Berjalan`, `Paused`, `Selesai`, `Dibatalkan`) | Seluruh panitia proker sesuai policy `PROKER_ROLE`, kecuali pelaku perubahan | Ya | Tidak |
| `1.7` | `proker.task_deadline_reminder` | Program Kerja | `PROKER_ROLE` | Pengingat terjadwal H-1 tenggat task yang belum `Done` (proker aktif/non-paused) | Panitia divisi target (atau semua panitia jika `is_all_divisions = true`) sesuai policy `PROKER_ROLE` | Ya | Ya |
| `2.1` | `finance.request_created` | Keuangan | `JABATAN` | Pengajuan kas / pengajuan bayar iuran uang kas baru masuk (`Pending`) | Asisten `Aktif` dengan Jabatan berizin `kas.asisten = CRUD` dan policy `JABATAN` aktif, kecuali pengaju | Ya | Ya |
| `2.2` | `finance.request_approved` | Keuangan | `JABATAN` | Pengajuan kas disetujui (`Approved`) | Pengaju (`requested_by`) bila policy jabatannya aktif | Ya | Ya |
| `2.3` | `finance.request_rejected` | Keuangan | `JABATAN` | Pengajuan kas ditolak (`Rejected` + catatan penolakan) | Pengaju (`requested_by`) bila policy jabatannya aktif | Ya | Ya |
| `2.4` | `finance.dues_checked` | Keuangan | `JABATAN` | Iuran uang kas dicentang lunas langsung oleh Bendahara | Asisten terkait bila policy jabatannya aktif | Ya | Tidak |
| `3.1` | `reset_pw.request_created` | Reset Password | `JABATAN` | Pengajuan lupa password baru dikirim dari `/login` | Asisten `Aktif` dengan Jabatan berizin `reset_pw.acc = ALLOWED` dan policy `JABATAN` aktif *(tanpa info password)* | Ya | Ya |
| `4.1` | `calendar.event_changed` | Kalender Lab | `JABATAN` | Agenda lab baru ditambahkan atau jadwal diubah (web / MCP) | Seluruh asisten `Aktif` yang berizin `kalender.lab !== 'HIDDEN'` dan policy jabatannya aktif, kecuali pembuat/pengubah | Ya | Tidak |
| `4.2` | `calendar.event_reminder` | Kalender Lab | `JABATAN` | Pengingat terjadwal menjelang agenda lab (H-1 / 1 jam sebelum mulai) | Seluruh asisten `Aktif` yang berizin `kalender.lab !== 'HIDDEN'` dan policy jabatannya aktif | Ya | Ya |
| `5.1` | `news.internal_published` | Berita Internal | `JABATAN` | Berita berstatus publish (`INTERNAL` / `BOTH`) dipublikasikan | Seluruh asisten `Aktif` dengan policy jabatannya aktif, kecuali pembuat *(Web Push default aktif untuk berita `is_featured = true` atau sesuai policy)* | Ya | Ya *(Featured)* |
| `6.1` | `account.jabatan_changed` | Akun & Sistem | `JABATAN` | Jabatan atau Divisi kepengurusan asisten diubah oleh Admin | Asisten terkait bila policy jabatannya aktif | Ya | Tidak |
| `6.2` | `account.mcp_token_revoked` | Akun & Sistem | `JABATAN` | Token MCP pribadi dicabut paksa oleh Admin (`/settings`) | Pemilik token bila policy jabatannya aktif | Ya | Ya |

---

## Acceptance Criteria
- [x] **Kontrak `@mobcomm/shared`, Skema DB 4 Tabel & RBAC Baru (`M17a`):**
  - `packages/shared/src/index.ts` mengekspor `NOTIFICATION_EVENT_KEYS` (17 event), `NOTIFICATION_EVENT_CATALOG` (metadata modul, scope `JABATAN`/`PROKER_ROLE`, default channel), `JABATAN_RULE_KEYS` tambahan (`notifikasi.manage_self`, `notifikasi.settings`), dan seluruh Zod DTO input/output notifikasi, preferensi, policy, dan push subscription.
  - 4 tabel baru (`notifications`, `notification_role_policies`, `notification_user_preferences`, `push_subscriptions`) terdefinisi di `apps/api/src/db/schema.ts` dan termigrasi idempoten via `applySchemaMigrations` dengan seed default policy per Jabatan & Role Proker serta backfill `jabatan_permissions`.
- [x] **Engine 3-Lapisan & Targeted SSE (`M17b`):**
  - `NotificationService` menghitung penerima berdasarkan irisan 3 lapisan: (1) izin RBAC modul & scope divisi proker, (2) policy aktif `notification_role_policies` (`JABATAN` atau `PROKER_ROLE`), dan (3) preferensi akun `notification_user_preferences` (default mengikuti policy bila user belum override).
  - `RealtimeEventBus` dan `GET /api/events` mendukung `targetAssistantIds` serta topik `'notifications'` sehingga update badge & daftar notifikasi berjalan real-time hanya untuk akun penerima.
- [x] **Web Push Gratis VAPID & Endpoint API (`M17c`):**
  - `WebPushService` menghasilkan/menyimpan kunci VAPID terenkripsi HKDF v2 (gratis tanpa pihak ketiga), mengirim payload Web Push saat channel push aktif, dan otomatis membersihkan subscription `404`/`410`.
  - Endpoint `/api/notifications/*` (list, unread count, mark read, mark all read, get/put preferences, vapid public key, subscribe/unsubscribe push, send test push) dan `/api/settings/notifications/*` (list/update policy per Jabatan & Role Proker) menegakkan RBAC (`401`/`403`, termasuk penolakan `403` saat `notifikasi.manage_self = DENIED`).
- [x] **Integrasi 17 Event Mutasi + MCP + Scheduler Reminder (`M17d`):**
  - Seluruh 15 event mutasi pada 6 modul (termasuk mutasi via MCP `create-tools.ts`) memicu pembuatan notifikasi tanpa memblokir transaksi utama jika push gagal.
  - `NotificationSchedulerService` menjalankan pengecekan periodik idempoten untuk `1.7` (`proker.task_deadline_reminder`) dan `4.2` (`calendar.event_reminder`) menggunakan `dedupe_key` unik.
  - Tidak ada data sensitif/plaintext *temporary password* (`ADR-024`) dalam payload notifikasi apa pun.
- [x] **PWA Service Worker, Nginx & UI Bell Popover (`M17e`):**
  - `apps/erp/public/sw.js` dan `apps/erp/public/manifest.webmanifest` mendukung registrasi Service Worker, tampilan notifikasi OS (`push`), dan navigasi klik ke `action_url` (`notificationclick`).
  - `nginx/default.conf` mengizinkan `worker-src 'self'` pada CSP serta header non-cache/scope untuk `/sw.js`.
  - Header `AppShell` menampilkan ikon lonceng + badge unread real-time + popover daftar notifikasi dengan aksi tandai dibaca, tandai semua dibaca, dan navigasi ke halaman tujuan.
- [x] **UI Preferensi `/profil` & Matriks Policy `/settings` (`M17f`):**
  - `/profil` memiliki tab ke-4 `Notifikasi` untuk toggle Web Push perangkat, tombol `Kirim Tes Push`, filter per event (In-App & Web Push), serta indikator terkunci *read-only* ketika `notifikasi.manage_self = DENIED`.
  - `/settings` memiliki section `Notifikasi` berisi *accordion* RBAC (`notifikasi.manage_self`, `notifikasi.settings`) dan matriks konfigurasi per `Master Jabatan` serta per `Role Proker` (`Penanggung Jawab`, `Inti`, `Kepala Divisi`, `Staff Divisi`).
- [ ] **Testing 2 Fase Selesai (`M17g` & `M17h`):**
  - **Fase 1 (Testing Lokal Pra-Deploy):** `lint`, `typecheck`, `build` (4 workspace), `unit` test, `tests/e2e/m17-notifications.e2e-spec.ts` + seluruh regresi `m0`–`m19` pada PostgreSQL nyata, dan `vibecode check` telah lulus; tersisa Browser Visual & Interactive QA lokal (`1280x800` & `390x844`).
  - **Fase 2 (Testing Pasca-Deploy Production):** deploy ke VM `112`, verifikasi `/sw.js` & `/manifest.webmanifest` + CSP di `https://erp.mobcommlab.my.id`, verifikasi live Web Push (tab aktif & tab tertutup), live In-App SSE & RBAC lock `notifikasi.manage_self`, dan audit log container tanpa error.

---

## Gate (Testing 2 Fase)

### Fase 1 — Testing Lokal (Pra-Deploy)
- [x] `lint` (`npm run lint`)
- [x] `typecheck` (`npm run typecheck`)
- [x] `build` (`npm run build` — 4 workspace: `shared`, `api`, `mcp`, `erp`)
- [x] `unit` (`tests/unit/notification-policy.spec.ts` + unit test existing)
- [x] `e2e` (`tests/e2e/m17-notifications.e2e-spec.ts` + seluruh suite non-regresi `m0`–`m19` pada PostgreSQL nyata: `20` files / `96` tests)
- [ ] Browser Visual & Interactive QA Lokal (`http://localhost:3000`, Desktop `1280x800` & Mobile `390x844`) multi-akun (`Admin`, `Bendahara`/`Inti`, `Kepala Divisi`, `Staff Divisi`): lonceng + badge real-time SSE, `/profil` tab `Notifikasi` (`ALLOWED` vs terkunci `DENIED`), `/settings` section `Notifikasi` (matriks Jabatan & Role Proker), registrasi `/sw.js` & uji Web Push lokal (`0` JS console errors & `0 [OPEN]` di `docs/screens/problems.txt`)
- [x] `vibecode check` (`0` missing files & `0 [OPEN]` di `docs/screens/problems.txt`)

### Fase 2 — Testing Setelah Deploy Production (`https://erp.mobcommlab.my.id`)
- [ ] Deploy container `api`, `erp`, dan reload `nginx` di VM `112` (mengikuti aturan akses VM) beserta verifikasi migrasi DB & inisialisasi VAPID key
- [ ] Verifikasi aset PWA/SW di HTTPS production: `GET /sw.js` (`200`, `Cache-Control: no-cache`, `Service-Worker-Allowed: /`), `GET /manifest.webmanifest` (`200`), dan header CSP `worker-src 'self'`
- [ ] Verifikasi E2E Live Web Push di HTTPS (`https://erp.mobcommlab.my.id`): izin browser → subscribe perangkat → klik **Kirim Tes Push** → notifikasi OS muncul saat tab aktif maupun saat tab di-background/ditutup (Desktop & Mobile/Android, plus verifikasi manifest siap Add-to-Home-Screen iOS)
- [ ] Verifikasi Live In-App SSE & RBAC Lock (`notifikasi.manage_self` `ALLOWED` vs `DENIED`) serta pembedaan notifikasi antar Jabatan & Role Proker memakai akun/data uji aman lalu bersihkan sisa data uji
- [ ] Audit log container (`erp-mobcomm-api`, `erp-mobcomm-erp`, `erp-mobcomm-nginx`) bebas error 5xx, error VAPID, maupun pelanggaran CSP

---

## Slices

| Slice | Scope | Status |
| :--- | :--- | :--- |
| `M17a` | **Kontrak `@mobcomm/shared`, Skema DB Notifikasi (4 Tabel), Auto-Migration & Seed Policy + RBAC (`notifikasi.manage_self`, `notifikasi.settings`)** | `done` |
| `M17b` | **Core Notification Service, 3-Layer Target Resolver (`Jabatan` × `Role Proker` × `Divisi` × `Preferensi Akun`) & Targeted SSE (`RealtimeEventBus`)** | `done` |
| `M17c` | **Web Push Gratis (`web-push` + VAPID Terenkripsi HKDF v2) & Backend API `/api/notifications/*` + `/api/settings/notifications/*`** | `done` |
| `M17d` | **Integrasi Trigger 15 Event Mutasi pada 6 Modul (Termasuk Mutasi via MCP) & Scheduler Pengingat Idempoten (`1.7` Deadline Task & `4.2` Agenda Lab)** | `done` |
| `M17e` | **PWA/Service Worker (`public/sw.js`, `manifest.webmanifest`), Hardening `nginx/default.conf` & UI In-App Notification Bell Popover di `AppShell`** | `done` |
| `M17f` | **Frontend UI `/profil` Tab `Notifikasi` (Filter Per Event, Aktivasi/Tes Web Push, Lock State `notifikasi.manage_self`) & `/settings` Section `Notifikasi` (RBAC + Matriks Jabatan & Role Proker)** | `done` |
| `M17g` | **Fase 1 — Testing Lokal (Pra-Deploy): Real-DB E2E Suite, Unit Test, Full Quality Gate (`lint`/`typecheck`/`build`/Regresi `m0`–`m19`) & Multi-Account Browser QA Lokal** | `in-progress` |
| `M17h` | **Fase 2 — Production Deploy & Testing Pasca-Deploy (`https://erp.mobcommlab.my.id`), Audit Log & Docs Sync (`ADR-028`, `roadmap.md`)** | `planned` |

---

## Rincian Subtugas Detail Per Slice

### Slice `M17a` — Kontrak `@mobcomm/shared`, Skema DB, Auto-Migration & Seed Policy/RBAC
- [x] **`M17a.1`** Tambahkan `'notifikasi.manage_self'` dan `'notifikasi.settings'` ke `JABATAN_RULE_KEYS` di `packages/shared/src/index.ts`.
- [x] **`M17a.2`** Definisikan `NOTIFICATION_EVENT_KEYS` (17 key), `NOTIFICATION_EVENT_CATALOG` (modul, judul default, scope `JABATAN` vs `PROKER_ROLE`, default `in_app` & `web_push`), serta skema Zod DTO (`NotificationItemSchema`, `NotificationListResponseSchema`, `NotificationPreferenceItemSchema`, `UpdateNotificationPreferencesInputSchema`, `NotificationRolePolicySchema`, `UpdateNotificationRolePoliciesInputSchema`, `PushSubscriptionInputSchema`) di `packages/shared/src/index.ts`, lalu verifikasi build `@mobcomm/shared`.
- [x] **`M17a.3`** Tambahkan 4 tabel (`notifications`, `notificationRolePolicies`, `notificationUserPreferences`, `pushSubscriptions`) beserta relasi dan index di `apps/api/src/db/schema.ts`.
- [x] **`M17a.4`** Tambahkan DDL idempoten `CREATE TABLE IF NOT EXISTS`, index unik (`dedupe_key`, `(scope_type, scope_key, event_key)`, `(assistant_id, event_key)`, `endpoint`), seed awal `notification_role_policies` per `Jabatan` & per `ProkerRole` (hanya untuk kombinasi yang belum ada), serta backfill `jabatan_permissions` (`notifikasi.manage_self` & `notifikasi.settings`) di `apps/api/src/db/index.ts`.

### Slice `M17b` — Core Notification Service, 3-Layer Target Resolver & Targeted SSE
- [x] **`M17b.1`** Perluas `RealtimeTopic` dengan `'notifications'` serta `RealtimeEventPayload` dengan `targetAssistantIds?: string[]` di `apps/api/src/services/realtime.service.ts`.
- [x] **`M17b.2`** Perbarui `apps/api/src/routes/events.routes.ts` agar event `'notifications'` hanya dikirim ke koneksi SSE milik akun yang ada di `targetAssistantIds` (tanpa bocor ke akun lain).
- [x] **`M17b.3`** Implementasikan `apps/api/src/services/notification.service.ts` dengan resolver penerima 3-lapisan:
  - Lapisan 1: Filter kandidat berdasarkan RBAC modul (`jabatan_permissions` / `proker_role_permissions` & scope divisi `is_all_divisions` / `target_division_id`) + policy `notification_role_policies` (`JABATAN` / `PROKER_ROLE`).
  - Lapisan 2: Evaluasi preferensi akun `notification_user_preferences` (fallback ke nilai default policy bila user belum menyimpan override).
  - Lapisan 3: Persistensi bulk ke `notifications` (dengan dukungan `ON CONFLICT (dedupe_key) DO NOTHING`), kirim event `'notifications'` ke `RealtimeEventBus` dengan `targetAssistantIds`, dan delegasikan pengiriman Web Push secara non-blocking.
- [x] **`M17b.4`** Pastikan saat `Jabatan` atau `Role Proker` baru ditambahkan (`POST /api/settings/jabatan`), policy default notifikasi otomatis ter-seed bagi jabatan baru tersebut.

### Slice `M17c` — Web Push Gratis (`web-push` + VAPID HKDF v2) & Backend API
- [x] **`M17c.1`** Tambahkan dependency `web-push` (dan `@types/web-push`) di `apps/api/package.json`.
- [x] **`M17c.2`** Implementasikan `apps/api/src/services/web-push.service.ts` untuk inisialisasi/pembacaan pasangan kunci VAPID (env `VAPID_*` atau auto-generate lalu simpan terenkripsi HKDF v2 di `system_settings`), pengiriman payload push per subscription, serta auto-cleanup subscription yang mengembalikan status `404` / `410 Gone`.
- [x] **`M17c.3`** Buat `apps/api/src/routes/notifications.routes.ts` dan daftarkan di `apps/api/src/app.ts`:
  - `GET /api/notifications` (paginasi + filter unread/all + `unread_count`)
  - `GET /api/notifications/unread-count`
  - `PATCH /api/notifications/:id/read` & `PATCH /api/notifications/read-all`
  - `GET /api/notifications/preferences` (mengembalikan daftar event yang relevan bagi role user + flag `can_manage_self` dari `notifikasi.manage_self`)
  - `PUT /api/notifications/preferences` (ditegakkan oleh `notifikasi.manage_self === 'ALLOWED'`, menolak `403 FORBIDDEN` jika `DENIED`, dan menolak event di luar hak role)
  - `GET /api/notifications/push/vapid-key`, `POST /api/notifications/push/subscribe`, `DELETE /api/notifications/push/subscribe`, dan `POST /api/notifications/push/test`
- [x] **`M17c.4`** Tambahkan endpoint pengelolaan policy notifikasi di `apps/api/src/routes/settings.routes.ts` (dilindungi `notifikasi.settings === 'ALLOWED'`):
  - `GET /api/settings/notifications/policies` (matriks per `Jabatan` dan per `ProkerRole`)
  - `PUT /api/settings/notifications/policies` (validasi ketat `scope_type` + `event_key` + `audit_logs`)
  - Sinkronkan juga `canReadSettingsLookup` dan validasi anti-eskalasi `Admin` di `settings.routes.ts`.
- [x] **`M17c.5`** Perbarui `apps/api/src/routes/auth.routes.ts` (`/me`, `/login`) atau endpoint bootstrap agar frontend selalu memperoleh status izin `notifikasi.manage_self` & `notifikasi.settings` dalam `permissions`.

### Slice `M17d` — Integrasi Trigger 15 Event Mutasi, MCP & Scheduler Pengingat Idempoten
- [x] **`M17d.1`** Integrasikan event Proker (`1.1` `lead_assigned`, `1.2` `member_assigned`, `1.3` `task_created`, `1.4` `progress_submitted`, `1.5` `progress_reviewed`, `1.6` `status_changed`) di `apps/api/src/routes/prokers.routes.ts` dan `apps/api/src/mcp/create-tools.ts`.
- [x] **`M17d.2`** Integrasikan event Keuangan (`2.1` `request_created`, `2.2` `request_approved`, `2.3` `request_rejected`, `2.4` `dues_checked`) di `apps/api/src/routes/finance.routes.ts` dan `apps/api/src/mcp/create-tools.ts`.
- [x] **`M17d.3`** Integrasikan event Reset Password (`3.1` `reset_pw.request_created`) di `apps/api/src/routes/auth.routes.ts` (pastikan nol data sensitif/password) serta Kalender & Berita (`4.1` `calendar.event_changed`, `5.1` `news.internal_published`) di `calendar.routes.ts`, `news.routes.ts`, dan `apps/api/src/mcp/create-tools.ts`.
- [x] **`M17d.4`** Integrasikan event Akun & Keamanan (`6.1` `account.jabatan_changed` di `assistants.routes.ts`, `6.2` `account.mcp_token_revoked` di `settings.routes.ts`).
- [x] **`M17d.5`** Implementasikan `apps/api/src/services/notification-scheduler.service.ts` dan jalankan di `apps/api/src/index.ts` (dengan interval aman & guard `dedupe_key` unik) untuk `1.7` (`proker.task_deadline_reminder` H-1) dan `4.2` (`calendar.event_reminder` H-1 / menjelang agenda).

### Slice `M17e` — PWA/Service Worker, Nginx Hardening & UI In-App Notification Bell
- [x] **`M17e.1`** Buat `apps/erp/public/sw.js` (handler `push` menampilkan judul, isi, icon `/assets/logo-mobcomm.png`, data `action_url`; handler `notificationclick` memfokuskan/membuka tab ke `action_url`) dan `apps/erp/public/manifest.webmanifest` (mendukung Web Push & Add-to-Home-Screen iOS/Android), lalu tautkan manifest di `apps/erp/src/app/layout.tsx`.
- [x] **`M17e.2`** Perbarui `nginx/default.conf`: tambahkan `worker-src 'self'` pada CSP serta rule khusus `location = /sw.js` (`Cache-Control: no-cache, no-store, must-revalidate`, `Service-Worker-Allowed: /`).
- [x] **`M17e.3`** Buat helper client Web Push (`apps/erp/src/lib/web-push-client.ts`) untuk registrasi `/sw.js`, konversi `base64UrlToUint8Array`, subscribe/unsubscribe, dan deteksi status izin browser (`default` / `granted` / `denied` / `unsupported`).
- [x] **`M17e.4`** Buat komponen `apps/erp/src/components/layout/notification-bell.tsx` (ikon lonceng UI Kit V2 di header `AppShell`, badge merah/biru jumlah *unread*, popover daftar notifikasi dengan timestamp relatif, tandai dibaca per item, `Tandai semua dibaca`, navigasi klik ke `action_url`, serta tautan ke `/profil?tab=notifikasi`).
- [x] **`M17e.5`** Integrasikan `NotificationBell` ke `apps/erp/src/components/layout/app-shell.tsx` dan hubungkan invalidasi SSE topik `'notifications'` di `apps/erp/src/components/providers/portal-realtime-sync.tsx` & `apps/erp/src/lib/realtime-cache.ts`.

### Slice `M17f` — Frontend UI `/profil` (Tab Notifikasi) & `/settings` (Section Notifikasi)
- [x] **`M17f.1`** Tambahkan tab underline ke-4 **`Notifikasi`** pada `apps/erp/src/app/(portal)/profil/page.tsx`:
  - Kartu aktivasi Web Push perangkat ini (status izin, tombol `Aktifkan Web Push` / `Nonaktifkan di Perangkat Ini`, tombol `Kirim Tes Push`, panduan singkat iOS Add-to-Home-Screen bila perlu).
  - Daftar preferensi per event (dikelompokkan per modul) dengan switch **In-App** dan **Web Push**.
  - Penegakan lock state UI ketika `permissions['notifikasi.manage_self'] !== 'ALLOWED'`: seluruh toggle filter dinonaktifkan (*read-only*) dengan banner info bahwa pengaturan notifikasi akun dikunci oleh Admin melalui `/settings`.
- [x] **`M17f.2`** Tambahkan item sidebar internal & section **`Notifikasi`** di `apps/erp/src/app/(portal)/settings/page.tsx`:
  - Accordion RBAC `Jabatan` untuk **`notifikasi.manage_self`** (*Izinkan Ubah Setingan Notifikasi Sendiri*: `ALLOWED` | `DENIED`) dan **`notifikasi.settings`** (*Kelola Matriks Policy Notifikasi*: `ALLOWED` | `DENIED`).
  - Sub-tab **`Policy Per Jabatan`** (matriks event level Jabatan × daftar `Master Jabatan` dinamis, kontrol `In-App` & `Web Push`).
  - Sub-tab **`Policy Per Role Proker`** (matriks event level Proker × 4 `Role Proker`: `Penanggung Jawab`, `Inti`, `Kepala Divisi`, `Staff Divisi`, kontrol `In-App` & `Web Push`).

### Slice `M17g` — Fase 1: Testing Lokal (Pra-Deploy)
- [x] **`M17g.1`** Buat unit test `tests/unit/notification-policy.spec.ts` untuk memverifikasi resolver 3-lapisan (RBAC × Policy Jabatan/Role Proker × Preferensi Akun + `notifikasi.manage_self` lock) dan fungsi konversi/validasi `dedupe_key`.
- [x] **`M17g.2`** Implementasikan `tests/e2e/m17-notifications.e2e-spec.ts` pada PostgreSQL nyata (8 skenario penuh di bawah).
- [x] **`M17g.3`** Jalankan seluruh Quality Gate lokal: `npm run lint`, `npm run typecheck`, `npm run build` (4 workspace), unit tests, dan `npm run test:e2e` (seluruh suite `m0`–`m17` tanpa regresi).
- [ ] **`M17g.4`** Jalankan Browser Visual & Interactive QA lokal (`http://localhost:3000`, Desktop `1280x800` & Mobile `390x844`) dengan multi-akun (`Admin`, `Bendahara`/`Inti`, `Kepala Divisi`, `Staff Divisi`): verifikasi lonceng + SSE real-time, lock `notifikasi.manage_self`, matriks `/settings`, registrasi `/sw.js`, dan pastikan `0` console error serta `0 [OPEN]` di `docs/screens/problems.txt`.
- [x] **`M17g.5`** Jalankan `vibecode check` dan pastikan lulus bersih sebelum masuk Fase 2.

### Slice `M17h` — Fase 2: Production Deploy & Testing Pasca-Deploy (`https://erp.mobcommlab.my.id`)
- [ ] **`M17h.1`** Deploy update ke VM `112` (build ulang container `api`, `erp`, reload `nginx`) mengikuti prosedur deployment repo, lalu pastikan migrasi 4 tabel baru & inisialisasi kunci VAPID sukses di DB production.
- [ ] **`M17h.2`** Verifikasi endpoint PWA/SW di HTTPS production (`curl`/browser): `GET https://erp.mobcommlab.my.id/sw.js` (`200`, `Cache-Control: no-cache`, `Service-Worker-Allowed: /`), `GET /manifest.webmanifest` (`200`), dan header CSP memuat `worker-src 'self'`.
- [ ] **`M17h.3`** Uji E2E **Live Web Push** pada domain HTTPS `https://erp.mobcommlab.my.id`: izinkan notifikasi browser → subscribe → tekan **Kirim Tes Push** → konfirmasi notifikasi sistem OS tampil baik saat tab aktif maupun saat tab di-background/ditutup (Desktop & Mobile/Android).
- [ ] **`M17h.4`** Uji **Live In-App SSE & RBAC Lock** di production secara non-destruktif: verifikasi pembedaan notifikasi antar Jabatan & Role Proker, uji lock `notifikasi.manage_self`, dan bersihkan data uji bila ada.
- [ ] **`M17h.5`** Periksa log container (`erp-mobcomm-api`, `erp-mobcomm-erp`, `erp-mobcomm-nginx`) bebas error 5xx / VAPID / CSP, lalu sinkronkan `docs/plan/m17-notifications.md`, `docs/roadmap.md`, dan `docs/decisions.md` (`ADR-028`).

---

## Schema

1. **`notifications`:**
   - `id` (`UUID PK DEFAULT gen_random_uuid()`)
   - `assistant_id` (`UUID NOT NULL REFERENCES assistants(id) ON DELETE CASCADE`)
   - `event_key` (`TEXT NOT NULL`)
   - `module` (`TEXT NOT NULL`) — `'proker' | 'finance' | 'reset_password' | 'calendar' | 'news' | 'account'`
   - `title` (`TEXT NOT NULL`)
   - `body` (`TEXT NOT NULL`)
   - `action_url` (`TEXT`)
   - `entity_type` (`TEXT`)
   - `entity_id` (`TEXT`)
   - `metadata` (`JSONB NOT NULL DEFAULT '{}'`)
   - `dedupe_key` (`TEXT UNIQUE`) — nullable, mencegah duplikasi reminder terjadwal
   - `is_read` (`BOOLEAN NOT NULL DEFAULT FALSE`)
   - `read_at` (`TIMESTAMPTZ`)
   - `created_at` (`TIMESTAMPTZ NOT NULL DEFAULT NOW()`)
   - **Index:** `idx_notifications_assistant_read_created (assistant_id, is_read, created_at DESC)`.

2. **`notification_role_policies`:**
   - `id` (`UUID PK DEFAULT gen_random_uuid()`)
   - `scope_type` (`TEXT NOT NULL`) — `'JABATAN' | 'PROKER_ROLE'`
   - `scope_key` (`TEXT NOT NULL`) — `jabatan_positions.id` (UUID string) atau `ProkerRole` (`'PENANGGUNG_JAWAB' | 'INTI' | 'KEPALA_DIVISI' | 'STAFF_DIVISI'`)
   - `event_key` (`TEXT NOT NULL`)
   - `in_app_enabled` (`BOOLEAN NOT NULL DEFAULT TRUE`)
   - `push_enabled` (`BOOLEAN NOT NULL DEFAULT TRUE`)
   - `updated_at` (`TIMESTAMPTZ NOT NULL DEFAULT NOW()`)
   - **Unique:** `(scope_type, scope_key, event_key)`.

3. **`notification_user_preferences`:**
   - `id` (`UUID PK DEFAULT gen_random_uuid()`)
   - `assistant_id` (`UUID NOT NULL REFERENCES assistants(id) ON DELETE CASCADE`)
   - `event_key` (`TEXT NOT NULL`)
   - `in_app_enabled` (`BOOLEAN NOT NULL DEFAULT TRUE`)
   - `push_enabled` (`BOOLEAN NOT NULL DEFAULT TRUE`)
   - `updated_at` (`TIMESTAMPTZ NOT NULL DEFAULT NOW()`)
   - **Unique:** `(assistant_id, event_key)`.

4. **`push_subscriptions`:**
   - `id` (`UUID PK DEFAULT gen_random_uuid()`)
   - `assistant_id` (`UUID NOT NULL REFERENCES assistants(id) ON DELETE CASCADE`)
   - `endpoint` (`TEXT NOT NULL UNIQUE`)
   - `p256dh` (`TEXT NOT NULL`)
   - `auth` (`TEXT NOT NULL`)
   - `user_agent` (`TEXT`)
   - `last_used_at` (`TIMESTAMPTZ`)
   - `created_at` (`TIMESTAMPTZ NOT NULL DEFAULT NOW()`)
   - **Index:** `idx_push_subscriptions_assistant (assistant_id)`.

5. **`jabatan_permissions` (Rule Key Tambahan):**
   - `notifikasi.manage_self` (`'ALLOWED' | 'DENIED'`)
   - `notifikasi.settings` (`'ALLOWED' | 'DENIED'`)

---

## API & UI Scope

### Shared (`packages/shared`)
- `packages/shared/src/index.ts` — `JABATAN_RULE_KEYS`, `NOTIFICATION_EVENT_KEYS`, `NOTIFICATION_EVENT_CATALOG`, dan Zod schemas notifikasi/preferensi/policy/push.

### Backend API (`apps/api`)
- `apps/api/src/db/schema.ts`, `apps/api/src/db/index.ts`
- `apps/api/src/services/realtime.service.ts`, `apps/api/src/routes/events.routes.ts`
- `apps/api/src/services/notification.service.ts`
- `apps/api/src/services/web-push.service.ts`
- `apps/api/src/services/notification-scheduler.service.ts`
- `apps/api/src/routes/notifications.routes.ts` (`GET /api/notifications`, `GET /unread-count`, `PATCH /:id/read`, `PATCH /read-all`, `GET /preferences`, `PUT /preferences`, `GET /push/vapid-key`, `POST /push/subscribe`, `DELETE /push/subscribe`, `POST /push/test`)
- `apps/api/src/routes/settings.routes.ts` (`GET /api/settings/notifications/policies`, `PUT /api/settings/notifications/policies`)
- Trigger pada: `prokers.routes.ts`, `finance.routes.ts`, `auth.routes.ts`, `calendar.routes.ts`, `news.routes.ts`, `assistants.routes.ts`, `settings.routes.ts`, `apps/api/src/mcp/create-tools.ts`, `apps/api/src/app.ts`, `apps/api/src/index.ts`

### Infra & Frontend UI (`apps/erp` & `nginx`)
- `nginx/default.conf`
- `apps/erp/public/sw.js`, `apps/erp/public/manifest.webmanifest`
- `apps/erp/src/app/layout.tsx`
- `apps/erp/src/lib/web-push-client.ts`, `apps/erp/src/lib/realtime-cache.ts`
- `apps/erp/src/components/providers/portal-realtime-sync.tsx`
- `apps/erp/src/components/layout/notification-bell.tsx`, `apps/erp/src/components/layout/app-shell.tsx`
- `apps/erp/src/app/(portal)/profil/page.tsx` (Tab `Notifikasi`)
- `apps/erp/src/app/(portal)/settings/page.tsx` (Section `Notifikasi`: RBAC + Matriks Jabatan & Role Proker)

---

## E2E Scenarios (`tests/e2e/m17-notifications.e2e-spec.ts`)
1. **Happy Path In-App & Targeted SSE:** Mutasi (mis. pengajuan kas `2.1` dan pengajuan progres task `1.4`) membuat record `notifications` hanya untuk penerima berwenang, memperbarui `unread_count`, dan menandai terbaca (`PATCH /:id/read` & `PATCH /read-all`) tanpa membocorkan ke akun lain; `401` untuk anonim.
2. **Pembedaan Policy Per Jabatan (`notification_role_policies`):** Admin menonaktifkan `finance.request_created` untuk jabatan A namun tetap aktif untuk jabatan B → pengajuan baru hanya masuk ke jabatan B.
3. **Pembedaan Policy Per Role Proker & Isolasi Divisi:** Task baru pada divisi `RnD IoT` (`1.3`) tidak masuk ke `Staff Divisi` di divisi `Logistik`; penonaktifan event `1.4` khusus untuk `KEPALA_DIVISI` di `/settings` mencegah notif masuk ke Kadiv sementara `PENANGGUNG_JAWAB` tetap menerimanya; task `"Semua Divisi"` mengikuti rule proker aktual.
4. **Filter Preferensi Akun & Lock RBAC `notifikasi.manage_self`:**
   - Akun dengan `notifikasi.manage_self = ALLOWED` dapat mematikan `news.internal_published` lewat `PUT /api/notifications/preferences` → berita baru tidak lagi membuat notif untuk akun tsb, sementara akun lain tetap menerima.
   - Akun dengan `notifikasi.manage_self = DENIED` ditolak `403 FORBIDDEN` saat memanggil `PUT /api/notifications/preferences` untuk akunnya sendiri (UI tetap *read-only*).
5. **RBAC `/settings` Policy (`notifikasi.settings`):** Non-admin / jabatan dengan `notifikasi.settings = DENIED` ditolak `403` saat `GET`/`PUT /api/settings/notifications/policies`.
6. **Keamanan Reset Password (`ADR-024`):** Pengajuan reset password (`3.1`) mengirim notifikasi ke approver tanpa bocor ke non-approver, dan ACC/regenerate reset password tidak pernah menyimpan string password sementara (`Mob-...`) di tabel `notifications`.
7. **Idempotensi Reminder Terjadwal (`dedupe_key`):** Menjalankan scheduler `runDueReminders()` dua kali berturut-turut untuk deadline task H-1 (`1.7`) dan agenda lab (`4.2`) hanya menghasilkan tepat 1 notifikasi per target per periode.
8. **Push Subscription & Auto-Cleanup `410 Gone` + Validasi `400`:** Subscribe/unsubscribe Web Push milik sendiri berhasil (`DELETE` tidak boleh menghapus milik user lain → `403`/`404`), payload invalid ditolak `400`, dan pengiriman push ke endpoint simulasi `410 Gone` otomatis menghapus baris `push_subscriptions` basi dari PostgreSQL.
