# Stempeed agent instructions

## Read before changing code
1. `docs/CONSTITUTION.md` and `docs/PRODUCT.md`
2. `docs/ARCHITECTURE.md` and `docs/API.md`
3. `docs/HANDOFF.md`, `docs/PROGRESS.md`, and relevant ADRs
4. Existing implementation and tests. Repository evidence outranks prior chat claims.

## Non-negotiable project constraints
- Independent TypeScript/browser-standard runtime. Do not add React, Vue, Effect or another UI runtime.
- Do not add runtime dependencies, a second store, a generic renderer, or a public API break without an approved ADR.
- Do not equate zero dependencies with production readiness. Keep compiler/test tooling separate from runtime dependencies.
- No `any`, `@ts-ignore`, `@ts-nocheck`, `eval`, runtime code generation or silent catch-and-ignore in runtime code.
- Do not weaken/delete tests or CI policy to obtain a green result. Report blockers honestly.
- Keep business state in Dataset. View-local focus/composition state is not a duplicate business store.
- Never copy proprietary Nexacro source or upload institutional data, credentials, internal endpoints or real personnel records.
- For copied/adapted open-source code, record exact provenance and preserve required notices before merging.
- No dependency on external AI, CDN or telemetry for ordinary runtime operation.
- Do not publish packages, promise certifications/LTS, or claim official eGovFrame adoption.

## Working protocol
Implement one bounded, testable slice tied to a PRODUCT.md requirement. Inspect all open PRs as well as the selected branch before changing code. Resume the designated continuation PR; do not create a parallel implementation after an interrupted response. Inspect git status and do not overwrite other work.
Run `npm run check` before committing; add a regression test for each fix.
For UI edits run the browser acceptance steps in `docs/VERIFICATION.md`; report actual platforms tested.
Update progress and handoff with exact commands/results, known limitations and the next smallest task.
Keep clean, small commits. Never force-push shared history.

## Definition of done
Code, tests, relevant API/ADR changes, and a truthful handoff are all required.
A scaffold, screenshot, compiled build or generated test is not proof of end-to-end integration.
Project instructions do not override platform safety/security rules.
