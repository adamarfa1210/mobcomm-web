# Extending ERP Mobcomm — Adding a New Module

Follow this exact sequence for every new feature or module:

1. **Specify:** Add functional rules to `docs/build-spec.md` and lock any new choices in `docs/decisions.md`.
2. **Plan:** Run `vibecode new-milestone mX-<slug>` to generate `docs/plan/mX-<slug>.md` and `tests/e2e/mX-<slug>.e2e-spec.ts`.
3. **Slice:** Break the milestone into small vertical slices (`Ma`, `Mb`, `Mc`).
4. **Build 1 Slice:** Schema -> Migration -> Service & Validation -> Route & RBAC Middleware -> UI.
5. **Verify Gate:** Run `lint`, `typecheck`, `build`, and real-DB `e2e` tests.
6. **Visual QA:** Test in a real browser; log any UI bugs in `docs/screens/problems.txt` and fix them before marking the slice `done`.
