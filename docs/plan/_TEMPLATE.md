# {{MILESTONE_SLUG}} — {{MILESTONE_TITLE}}

**Spec Reference:** `docs/build-spec.md` §...  
**Status:** `planned`

## Acceptance Criteria
- [ ] Core CRUD / workflow implemented end-to-end.
- [ ] Server-side RBAC enforced on all protected routes.
- [ ] Real-DB E2E tests pass (`tests/e2e/{{MILESTONE_SLUG}}.e2e-spec.ts`).

## Gate
- [ ] `lint`
- [ ] `typecheck`
- [ ] `unit`
- [ ] `build`
- [ ] `e2e` (real PostgreSQL)
- [ ] Browser Visual QA (`docs/screens/problems.txt` has 0 `[OPEN]` items for this milestone)

## Slices
| Slice | Scope | Status |
| :--- | :--- | :--- |
| `Ma` | Schema, migration, core service & read/create endpoints + E2E | `planned` |
| `Mb` | Update/delete/approval rules, RBAC negative tests + E2E | `planned` |
| `Mc` | Frontend UI integration + browser QA | `planned` |

## Schema
- `table_name`: `id` (uuid PK), `created_at`, `updated_at`, ...

## API & UI Scope
- `GET /api/...`
- `POST /api/...`
- UI Route: `/...`

## E2E Scenarios (`tests/e2e/{{MILESTONE_SLUG}}.e2e-spec.ts`)
1. Happy path: create, list, update, verify persisted DB state.
2. RBAC: unauthorized role receives `403 Forbidden`.
3. Validation/Conflict: invalid payload (`400`) and duplicate/conflict (`409`).
