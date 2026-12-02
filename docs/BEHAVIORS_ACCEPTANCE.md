# Behaviors acceptance coverage

This records evidence for [CAR-196](https://linear.app/caripson/issue/CAR-196). Extend the matrix as the source editor, reserve-slot lifecycle, and REST/MCP integration land. The release rehearsal in [CAR-197](https://linear.app/caripson/issue/CAR-197) needs one exact revision with green CI and published staging.

## Verified through 8f94c1c

| Area | Evidence | Result |
| --- | --- | --- |
| Canvas and dialog connections | `frontend/tests/e2e/behaviors.spec.ts`, `frontend/tests/behavior-editor.test.ts` | Native handle and dialog connections apply approved v2 title and status changes. One undo restores both fields and removes the edge. Redo restores the same edge ID. Duplicate, invalid, conflicting, and external edits have tested outcomes. |
| Portable documents and old versions | `frontend/tests/behavior-storage.test.ts`, `frontend/tests/behavior-version-boundaries.test.tsx` | Legacy and encrypted storage preserve definitions, binding order and parameters. Reference IDs are remapped on transfer. Unknown language versions remain inspectable. |
| Trust and recovery | `frontend/tests/behavior-workspace-trust.test.ts`, `frontend/tests/simulation-runtime.test.ts` | Restore and same-ID replacement end the old approval. An autosave queued against old state cannot write into the replacement. Revoking source approval ends active execution. Role tests cover owner, editor and viewer in live rooms. |
| Templates | `frontend/tests/behavior-templates.test.tsx` | An older user template revision remains available after legacy or encrypted reopen. Applying a built-in revision makes an editable draft. Two independently configured bindings can use one definition. |
| Worker, scenarios and archive | `frontend/tests/simulation-behaviors.test.ts`, `frontend/tests/e2e/behaviors-simulation.spec.ts` | Play, MAX and replay agree for captured inputs. Tests cover equivalent old v1 output, v2 state and timing, phase ordering, horizon, draining, cancellation, delivery budgets, scenario overrides and backup remapping. The browser case reopens a saved run and approves replay of its captured source after the active definition changed. |
| Reference, Help and offline shell | `frontend/tests/behavior-language-reference.test.ts`, `frontend/tests/e2e/help.spec.ts` | Six public examples compile and execute with their declared language versions. The reference is included in local search, mobile layouts and the offline Help shell. |

Remaining release coverage includes keyboard and touch source editing, replay navigation to the captured source position, offline editor execution, full reserve-slot retirement, the REST/MCP run and model paths, and recovery using the release's runtime switch. Each result should be recorded against the revision tested.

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
