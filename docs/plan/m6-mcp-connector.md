# m6-mcp-connector — Official MCP Server & AI Connector

**Spec Reference:** `docs/build-spec.md` §2.6, `docs/decisions.md` ADR-006  
**Status:** `planned`

## Acceptance Criteria
- [ ] Official MCP server (`@modelcontextprotocol/sdk`) berjalan via **Remote Streamable HTTP (`/mcp`)** di backend dan **Local `stdio`** wrapper (`apps/mcp`).
- [ ] Jabatan berizin `settings.integrasi` dapat membuat (`15F-MCP`), mengatur scope izin RBAC, dan mencabut (`15AF`) **Agent API Token** dari `/settings`.
- [ ] Seluruh pemanggilan tool MCP melewati validasi token + scope izin (`jabatan_permissions` / `scopes`) dan tercatat ke `audit_logs`.
- [ ] Minimal tools aktif & teruji E2E: `get_dashboard_summary`, `list_assistants`, `list_prokers`, `get_proker_tasks`, `create_proker_task`, `submit_task_progress`, `list_finance_summary`, `list_finance_transactions`, `create_finance_request`, `list_calendar_events`, `create_calendar_event`, `list_news`, `create_news_draft`.
- [ ] Tersedia panduan koneksi (`docs/mcp-setup.md`) untuk **Claude Cowork**, **Codex**, dan **Antigravity**.

## Gate
- [ ] `lint` + `typecheck` + `build`
- [ ] `e2e` (`tests/e2e/m6-mcp-connector.e2e-spec.ts` pada PostgreSQL nyata)
- [ ] Uji koneksi nyata dari MCP client (Antigravity / Claude / Inspector)

## Slices
| Slice | Scope | Status |
| :--- | :--- | :--- |
| `M6a` | Schema `agent_tokens`, manajemen token di `/settings`, auth middleware `/mcp`, & audit logging + E2E | `planned` |
| `M6b` | Implementasi MCP Tools (Dashboard, Asisten, Proker/Task, Keuangan, Calendar, Berita) + Streamable HTTP `/mcp` + E2E | `planned` |
| `M6c` | `stdio` wrapper (`apps/mcp`) + `docs/mcp-setup.md` (konfigurasi JSON Claude Cowork, Codex, Antigravity) | `planned` |

## Schema
- `agent_tokens`: `id`, `name` (mis. `claude-cowork`, `antigravity`), `token_hash` (UNIQUE), `jabatan_id` (nullable FK ke `jabatan_positions`) atau `scopes` (jsonb custom permission scope), `is_active`, `last_used_at`, `created_by`, `created_at`

## E2E Scenarios
1. Koneksi `/mcp` tanpa token atau dengan token yang sudah di-revoke → `401 Unauthorized`.
2. Tool `create_proker_task` & `create_finance_request` berhasil membuat data di PostgreSQL dan menulis entri ke `audit_logs` dengan `performed_by = "mcp:<name>"`.
3. Token dengan scope read-only mencoba memanggil tool write (`create_proker_task`) → ditolak `403 Forbidden`.
