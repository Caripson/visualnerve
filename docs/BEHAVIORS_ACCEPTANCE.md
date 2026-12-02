# Behaviors acceptance coverage

This records evidence for [CAR-196](https://linear.app/caripson/issue/CAR-196). The release rehearsal in [CAR-197](https://linear.app/caripson/issue/CAR-197) needs one exact revision with green CI and reviewed staging.

## Revision and release evidence

| Scope | Evidence as of 2026-12-02 |
| --- | --- |
| Candidate `8f94c1c` | `8f94c1cf45541e8be6ee31e91c82731f2c4bff2f` passed [CI](https://github.com/Caripson/visualnerve/actions/runs/46846817068), including the bridge installation job, and [browser cryptography](https://github.com/Caripson/visualnerve/actions/runs/46846817066). |
| Public staging `8f94c1c` | [Deploy S3](https://github.com/Caripson/visualnerve/actions/runs/46853167638) completed for this SHA. Nine Chrome tests passed on public staging for editor approval and changes, old-source handling, simulated reserve allocation, scenarios and replay. The 430px touch-emulated screen also passed Help layout, storage consent and access to the Behavior menu. The public home, Help, API reference and OpenAPI routes responded successfully. |
| Live production `8f94c1c` | [Website release](https://github.com/Caripson/visualnerve/actions/runs/46853854324) and [isolated app release](https://github.com/Caripson/visualnerve/actions/runs/46853854266) completed after review. Live Chrome followed the website redirect, created a disposable encrypted workspace, saved a diagram and unlocked it after reload. The served entry SHA-256 matched the reviewed isolated package. All nine production headers and the Help and API routes matched the release checks. |
| Prepublication package `8f94c1c` | A private `git archive` build and isolated package audit passed with Node 22.23.5, Go 1.26.9, and checksum-verified Hugo 0.148.2. The local HTTPS fixture served the same editor entry as the candidate package under all nine matching production response headers. Seventeen Chrome tests passed, including an ordinary 1280×720, 4.5-second MP4. The first run reached the fixture before HTTPS startup. The rerun waited for that listener and passed in full. |
| Local development | `e7c220b` adds this matrix and the benchmark. Source editing, reserve closure, REST/MCP, v3 workflows and offline recovery evidence below comes from subsequent local working-tree code. The combined local static preview passed 20 Chrome cases. The focused run through the Go bridge and browser Worker also passed. Repeat the checks together for the exact release SHA. |

The isolated production workspace enables Behaviors by default. Staging and development use `?behaviors=1`. The tests for switching the preview off cover the staging and development behavior.

## Coverage through `8f94c1c`

| Area | Evidence | Result |
| --- | --- | --- |
| Canvas and dialog connections | `frontend/tests/e2e/behaviors.spec.ts`, `frontend/tests/behavior-editor.test.ts` | Native handle and dialog connections apply approved v2 title and status changes. One undo restores both fields and removes the edge. Redo restores the same edge ID. Duplicate, invalid, conflicting, and external edits have tested outcomes. |
| Portable documents and old versions | `frontend/tests/behavior-storage.test.ts`, `frontend/tests/behavior-version-boundaries.test.tsx` | Legacy and encrypted storage preserve definitions, binding order and parameters. Reference IDs are remapped on transfer. Unknown language versions remain inspectable. |
| Trust and recovery | `frontend/tests/behavior-workspace-trust.test.ts`, `frontend/tests/simulation-runtime.test.ts` | Restore and same-ID replacement end the old approval. An autosave queued against old state cannot write into the replacement. Revoking source approval ends active execution. Role tests cover owner, editor and viewer in live rooms. |
| Templates | `frontend/tests/behavior-templates.test.tsx` | An older user template revision remains available after legacy or encrypted reopen. Applying a built-in revision makes an editable draft. Two independently configured bindings can use one definition. |
| Worker, scenarios and archive | `frontend/tests/simulation-behaviors.test.ts`, `frontend/tests/e2e/behaviors-simulation.spec.ts` | Play, MAX and replay agree for captured inputs. Tests cover equivalent old v1 output, v2 state and timing, phase ordering, horizon, draining, cancellation, delivery budgets, scenario overrides and backup remapping. The browser case reopens a saved run and approves replay of its captured source after the active definition changed. |
| Reference, Help and offline shell | `frontend/tests/behavior-language-reference.test.ts`, `frontend/tests/e2e/help.spec.ts` | Six public examples compile and execute with their declared language versions. The reference is included in local search, mobile layouts and the offline Help shell. |
| Language budgets and invalid source | `frontend/tests/behavior-language.test.ts`, `frontend/tests/behavior-language-v2.test.ts`, `frontend/tests/behavior-language-delay.test.ts`, `frontend/tests/behavior-language-state.test.ts` | Tests reject malformed and oversized source, enforce declaration and nesting bounds, and exercise instruction and action exhaustion. Directed cycles hit the causal depth limit. Send and delivery limits apply per time and per run. Interpreter failure discards staged state and proposals. |
| Identity and archive recovery | `frontend/tests/behavior-clipboard.test.ts`, `frontend/tests/behavior-history-identity.test.ts`, `frontend/tests/simulation-runtime.test.ts` | Clipboard tests remap known references and preserve opaque future data. History, runs and checkpoints share restored IDs for removed entities. Replay preserves captured inputs and cancels on revocation. A failed result save blocks app update until the retained archive can be saved. |
| Collaboration boundary | `frontend/tests/behavior-workspace-trust.test.ts`, `frontend/tests/simulation-runtime.test.ts` | Live rooms block Behavior execution for owners, editors and viewers. Entering the room terminates the local Behavior worker. Opening or replacing a document requires source review before execution. |
| Exact isolated package | `frontend/tests/e2e/encrypted-workspace.spec.ts`, `encrypted-capabilities.spec.ts`, `infrastructure-vault.spec.ts`, `app-language-vault.spec.ts`, plus a disposable ordinary video smoke test | Chrome verified vault save, reload, lock, recovery, old backup credentials, transfer preserving IDs and source records, offline reload, local bridge grants, CSV and actual simulation workers, 2D/3D graphics, PNG/PDF/SVG, and Piper WASM. The video smoke decoded the downloaded MP4 with zero CSP violations. |

## Verified local development

| Area | Tested behavior | Result |
| --- | --- | --- |
| Source editor, keyboard and accessibility | `frontend/tests/e2e/behavior-source-editor.spec.ts` and `frontend/tests/behavior-source-tools.test.ts` | Tab reaches Suggestions. Ctrl+Space, arrow keys and Enter select the typed field through labeled listbox options with `aria-selected`. The caret remains at the inserted text or diagnostic position. An invalid saved draft stays separate from active source. An imported unknown version exposes plain text and a diagnostic, with activation disabled. Closing the captured source restores focus to its trace control. |
| Phone and touch | `taps a suggestion and a diagnostic on a phone viewport` in `behavior-source-editor.spec.ts` | Passed in Chrome touch emulation at 430×900. Tapping the suggestion inserts the field. Tapping the diagnostic focuses the editor. |
| Trace source navigation | `editor trace opens the evaluated source revision after reactivation` and `saved simulation trace opens captured source independently of replay approval` in `behavior-source-editor.spec.ts` | Passed in Chrome. The editor trace opens the old evaluated source and line. The saved simulation trace opens the captured version after reload and later source edits. Replay still uses its separate approval. CAR-191 verification reported 5 source-editor and 10 adjacent Chrome cases plus 99 focused Vitest tests. |
| Reserve closing | `frontend/tests/simulation-behaviors.test.ts`, `simulation-runtime.test.ts`, and `closing a live reserve lets its item finish and the saved run replays both decisions` in `behaviors-simulation.spec.ts` | Passed 117 focused Vitest tests and the Chrome case. Closing drains the occupied reserve while base capacity keeps working. Staffing releases once, and reserve cost ends on the reserved item's completion. Tested idle close, a new threshold crossing, closed schedules, empty queue, pool-side scaling, and simultaneous shared staff claims. Work-side autoscaling is unsupported. Saved close history remaps on restore and replays at the same event boundary across Play and MAX, including after reload. |
| Behavior configuration REST/MCP | `frontend/tests/behavior-api.test.ts`, `behavior-workspace-trust.test.ts`, `optional-command-permissions.test.ts`, `workspace-api-camera-race.test.ts`, and Go `TestBehaviorRESTAndMCPForwardSameCommandsAndDiagnostics` | Passed 46 focused frontend tests and `go test ./...` in `backend`. REST and MCP forward the same versioned configuration commands and diagnostics. Browser writes preserve portable Behavior data. Execution requires separate browser approval. |
| Behavior runs, scenarios and replay over REST/MCP | `frontend/tests/simulation-runtime.test.ts`, `simulation-api.test.ts`, `simulation-process-api.test.ts`, `simulation-behaviors.test.ts`, `behavior-api.test.ts`, `behavior-workspace-trust.test.ts`, `e2e/behaviors-simulation.spec.ts`, and Go `TestSimulationBehaviorRESTAndMCPForwardCaptureTraceAndDenials` | Passed 115 focused frontend tests, TypeScript, and `go test ./...` in `backend`. Chrome through the Go bridge and real Worker returned the same ordered Behavior trace and metrics through REST and MCP and displayed the captured result in the UI. The opted-in scenario completed two items compared to one with execution off. Both transports required in-browser source approval and write permission for start and replay. The in-process tests also cover v1 replay after a newer v2 definition, stale references, shared rooms and grant revocation. |
| Manual v3 graph workflow | `frontend/tests/behavior-workflow.test.ts` and `a v3 workflow saves settings, a connected card and exportable drawing with one undo step` in `behavior-workflow.spec.ts` | The Chrome case passed on the local static snapshot. Grid, snap, rulers, connected card and drawing save together. The drawing appears in PNG and SVG. Undo and redo retain identity, and reload restores the saved edits. |
| Manual v3 video lifecycle | `frontend/tests/e2e/behavior-workflow-video.spec.ts`, `behavior-workflow.test.ts`, `behavior-source-tools.test.ts`, `storyboard-video-service.test.ts`, and `video-cleanup-lifecycle.test.tsx` | Both Chrome cases passed. A reviewed `on run` workflow changed grid settings, created a card, saved its drawing, and downloaded a decoded 1280×720 MP4. Cancelling an active export produced no download and preserved the already-saved card through reload. Twenty unit tests covered the workflow and video runtime, including save conflicts, a busy exporter, hidden tab, lock, diagram switch and read-only access. |
| Offline execution and preview-switch recovery | `a saved v1 Behavior runs offline after review and survives disabling the preview` in `frontend/tests/e2e/behaviors.spec.ts` | Passed against the built static preview. A saved v1 source reopens offline, requires review, then runs on an ordinary connection. Switching preview off leaves the saved source, version and enabled binding available when preview returns. An ordinary edge created while preview is off has no script effect. |
| Product recipes and Help links | `frontend/tests/behavior-recipes.test.ts`, `behavior-templates.test.tsx`, `behavior-language-reference.test.ts`, and the recipe and Help search cases in `behavior-source-editor.spec.ts` and `help.spec.ts` | Passed 27 recipe tests, 49 static publication and routing tests, and both Chrome cases. The tests execute documented versions, exercise seeded checkout variants, and verify that an editable copied template updates a card. The Help search case opens the guide from a recipe term and verifies its Language Reference link. |

## Pending checks

- Run the browser, REST and MCP checks together on the final staging build. The local execution evidence combines Chrome, the real engine in a worker harness, and Go transport tests.
- Repeat the release matrix and benchmark on the exact staging revision. Check the original v1 recipe, v2 scenarios and replay, v3 workflow, and the inspect-only path for unknown versions. Include offline recovery and the published Help links.

The mobile result comes from Chrome touch emulation. The accessibility result covers keyboard, focus and accessibility semantics in Chrome. Physical-device and screen-reader testing are outside this evidence.

## Reproduce the checks

Run the frontend suites from `frontend`. The recorded CAR-193 verification used `NODE_OPTIONS=--no-experimental-webstorage`.

```sh
npm test -- tests/behavior-source-tools.test.ts tests/behavior-editor.test.ts \
  tests/behavior-language.test.ts tests/behavior-language-compatibility.test.ts \
  tests/behavior-language-conformance.test.ts tests/behavior-language-reference.test.ts \
  tests/behavior-templates.test.tsx tests/behavior-version-boundaries.test.tsx

npm test -- tests/behavior-language.test.ts tests/behavior-language-v2.test.ts \
  tests/behavior-language-delay.test.ts tests/behavior-language-state.test.ts

npm test -- tests/simulation-behaviors.test.ts tests/simulation-runtime.test.ts \
  tests/behavior-language-compatibility.test.ts tests/behavior-history-identity.test.ts \
  tests/simulation-api.test.ts tests/simulation-ui-session.test.tsx

npm test -- tests/behavior-api.test.ts tests/behavior-workspace-trust.test.ts \
  tests/optional-command-permissions.test.ts tests/workspace-api-camera-race.test.ts

npm test -- tests/simulation-runtime.test.ts tests/simulation-api.test.ts \
  tests/simulation-process-api.test.ts tests/simulation-behaviors.test.ts \
  tests/behavior-api.test.ts tests/behavior-workspace-trust.test.ts

npm test -- tests/behavior-recipes.test.ts tests/behavior-templates.test.tsx \
  tests/behavior-language-reference.test.ts

NODE_OPTIONS=--no-experimental-webstorage npm test -- tests/behavior-workflow.test.ts \
  tests/behavior-source-tools.test.ts tests/storyboard-video-service.test.ts \
  tests/video-cleanup-lifecycle.test.tsx
```

From `backend`, run the versioned Behavior transport and OpenAPI checks with the Go suite.

```sh
go test ./...
```

For the browser suite, build with `VITE_VISUAL_NERVE_BEHAVIORS_PREVIEW=1 ./build.sh` from the repository root, then run the test selection from `frontend`. The initial source-editor, reserve and video Chrome checks used temporary Vite fixtures. The four graph, video and offline Chrome results also passed against the built local static preview.

```sh
VITE_VISUAL_NERVE_BEHAVIORS_PREVIEW=1 npm run test:e2e -- \
  behavior-source-editor.spec.ts behaviors.spec.ts behaviors-simulation.spec.ts \
  behavior-workflow.spec.ts behavior-workflow-video.spec.ts

npm run test:e2e -- help.spec.ts --grep 'Behaviors guide is searchable'
```

Serve the built isolated package in the HTTPS fixture with its generated response policy. The candidate check used a disposable TLS bridge on the production policy's legacy port `4317` and waited for the isolated listener before launching Chrome. [Isolated app build and audit procedure](APP_ORIGIN_DEPLOYMENT.md#manual-release-prerequisites)

```sh
npm run test:e2e -- encrypted-workspace.spec.ts encrypted-capabilities.spec.ts \
  infrastructure-vault.spec.ts app-language-vault.spec.ts
```

## Seeded simulator benchmark

From `frontend`, run `npm test -- --disableConsoleIntercept tests/behavior-benchmark.test.ts`. The test uses seed 42, warms each configuration once and measures the median of three executions. Each repeated run must reproduce its entire result. The sample Behavior increments its own queue counter, sends one delayed message per Work node, and records receipt. The benchmark compares business metrics, ordinary events and capacity against the equivalent script-free run.

Observed locally on 2026-12-02 with Node 26 on arm64 macOS and the simulator from `8f94c1c`. Times are diagnostic. Sizes are UTF-8 bytes of the input and result JSON.

| Work nodes | Items | Mode | Median | Input | Result | Ordinary events retained | Behavior rows retained |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 2 | 34 | Script free | 1 ms | 1,216 | 58,334 | 269 | 0 |
| 2 | 34 | Behaviors v2 | 1 ms | 1,854 | 72,671 | 269 | 68 |
| 40 | 4,000 | Script free | 21 ms | 14,525 | 495,249 | 2,000 | 0 |
| 40 | 4,000 | Behaviors v2 | 27 ms | 18,863 | 598,775 | 2,000 | 500 |

Both fixture sizes completed every item with identical ordinary event order and business results across modes. The large fixture reached the trace retention cap. The extra result bytes include the retained Behavior trace.
