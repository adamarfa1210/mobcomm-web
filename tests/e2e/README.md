# E2E Test Suite

Every milestone in `docs/plan/` must have a matching `*.e2e-spec.ts` file here.

## Rules
1. **Real Database:** Run against a dedicated PostgreSQL test database (never mock DB queries).
2. **Isolation:** Clean/truncate or wrap test data cleanly between suites.
3. **Minimum Coverage per Module:**
   - Happy path (create, read, update, delete / state transition)
   - RBAC enforcement (`401` unauthenticated, `403` forbidden role)
   - Input validation & business conflict rules (`400`, `409`)
