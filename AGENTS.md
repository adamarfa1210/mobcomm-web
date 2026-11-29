<!-- VibeCode Framework Contract -->
# AGENTS.md — ERP Mobcomm

This repository uses **VibeCode**, a **Spec-First, Slice-Based, E2E-Gated** engineering workflow for AI-assisted development.

## 1. Mandatory Context Loading (New Session Start)
Before writing or modifying any code, always read:
1. `docs/roadmap.md` — current milestone and active slice.
2. `docs/decisions.md` — locked architectural decisions (do not contradict).
3. `docs/open-questions.md` — if an unresolved blocker affects the task, ask the user first.
4. `docs/plan/<active-milestone>.md` — exact acceptance criteria, slices, schema, and E2E scenarios.

## 2. Standard AI Execution Loop
1. **Plan:** For any new module/feature, run `vibecode new-milestone mX-<slug>` to create `docs/plan/mX-<slug>.md` and `tests/e2e/mX-<slug>.e2e-spec.ts`. Fill in Acceptance Criteria, Slices (`Ma`, `Mb`, ...), Schema, and API/UI Scope before coding.
2. **Build One Slice at a Time:** Implement one vertical slice (`Ma` -> `Mb` -> `Mc`) completely (Schema -> Migration -> Service/API -> E2E Test -> UI) before starting the next.
3. **Verify All Gates (`No Gate, No Next Slice`):** A slice or milestone is **NOT done** until all gates pass:
   - `lint` + `typecheck` + `build`
   - `unit` tests (if applicable)
   - `e2e` tests against a **real database** (no mocked DB), covering happy path, RBAC (`401`/`403`), and validation/conflict errors (`400`/`409`).
   - `vibecode check` passes with `0` missing files and `0` `[OPEN]` items in `docs/screens/problems.txt`.
4. **Browser Visual QA:** Test UI changes in a real browser. Log any UI/layout/console bugs in `docs/screens/problems.txt` as `[OPEN] <route> | <viewport> | <description>` and fix them (`[FIXED]`) before marking the milestone `done`.
5. **Sync Docs:** Update `docs/plan/mX-*.md`, `docs/roadmap.md`, and `docs/decisions.md` immediately after passing gates.

## 3. Non-Negotiable Guardrails
- **No Spec, No Code:** Do not invent tables, endpoints, roles, or UI flows not specified in `docs/build-spec.md`, `docs/decisions.md`, or `docs/plan/mX-*.md`.
- **No Mocked DB in E2E:** E2E tests must hit a real database instance.
