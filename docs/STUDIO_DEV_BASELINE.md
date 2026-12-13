# Visual Nerve Studio development baseline

The Studio sprint starts from `b1b1c21b64e357222ff97caea360b6483d92f343`. The current application already supports editable 2D and 3D diagrams, deterministic chart and process calculations, reviewed Behaviors, storyboard playback, video export and a local bridge. Studio adds a Cast, sprites, Score and physics through the existing owners below. [CAR-341](https://linear.app/caripson/issue/CAR-341) · [Studio milestone plan](https://linear.app/caripson/document/visual-nerve-studio-detaljerad-genomforandeplan-c216d20fac08)

## Environment and capabilities

Verified on 3 December 2026 against remote `main`, completed deployment runs and live HTTPS responses. The OpenAPI document on all three deployed origins matched the tracked document byte for byte.

| Surface | Revision evidence | Editor capabilities |
| --- | --- | --- |
| Local development | `git rev-parse HEAD` and remote Git ref both returned `b1b1c21` | Vite enables Behavior development with `?behaviors=1`. The preview flag also gates the sample graphs. Charts, Process Simulator and presentation are available through existing views. |
| Staging at `visualnerve.caripson.com/app/` | [Deploy S3](https://github.com/Caripson/visualnerve/actions/runs/46912642657) and live bridge manifest report `b1b1c21` | A fresh Chrome workspace showed the library only with `?behaviors=1`. |
| Production website at `www.visualnerve.com` | [Deploy production](https://github.com/Caripson/visualnerve/actions/runs/46913878335) and live bridge manifest report `b1b1c21` | The site links to the encrypted editor origin. |
| Production editor at `app.visualnerve.com` | [Deploy isolated app](https://github.com/Caripson/visualnerve/actions/runs/46913877800) and live bridge manifest report `b1b1c21` | Fresh encrypted workspace showed **Behavior library** and **New behavior** in a local 2D diagram on the normal URL. The production flag is scoped to the encrypted editor. |

No Studio feature flag, Cast/Score editor or Studio API was present at this revision. Existing per-tab source review, vault unlock and collaboration permissions determine whether a Behavior can run. The older CAR-197 release record precedes the production Behavior library change. [Behavior flag](../frontend/src/behaviors/feature.ts) · [Exact CI run](https://github.com/Caripson/visualnerve/actions/runs/46903706441)

| Contract | Version at baseline |
| --- | --- |
| Native graph envelope | `formatVersion: 1` |
| Workspace and encrypted vault | 8 logical schema generations, 14 logical stores and physical vault format 1 |
| Analytics | Extension schema 1 and calculation engine 1.0.0 |
| Process Simulator | Model versions 1 and 2, infrastructure descriptor 1 on model version 2 |
| Behavior language | 1, 2 and 3, with manual editor workflows in version 3 |
| Walkthrough and Storyboard | Separate version-1 definitions |
| REST/API and optional local bridge | 0.11.1, OpenAPI 3.0.3 |
| MCP protocol | Negotiation for 2025-03-26, 2025-06-18 and 2025-11-25 |

[Data model](../DATA_MODEL.md) · [Vault schema](ENCRYPTED_WORKSPACE_SCHEMA.md) · [Analytics](TIME_SERIES_ANALYSIS.md) · [Simulator](PROCESS_SIMULATOR.md) · [Behavior language](BEHAVIOR_LANGUAGE_CONTRACT.md) · [OpenAPI](openapi.yaml) · [MCP](MCP.md)

## Integration owners

| Area | Authority at baseline | Studio integration |
| --- | --- | --- |
| Document, transactions and sessions | Graph and diagram settings carry semantic data. Workspace queues edits, Repository validates and commits, and VaultSession governs access and cancellation. | Extend the document and process changes through the same revision check, undo and storage paths. Use existing compatibility, backup and reference-remapping paths. |
| Stage and Charts | The 2D Canvas projects canonical graph data with React Flow. SpatialCanvas projects the same document. ChartView uses the analytics worker and vector exporter. | Render sprites and shared selection as projections. Connect a sprite to a model object by ID and reuse graph/analytics values. Keep decoration out of the model. |
| Events and replay | SimulationService owns start, stop, access and archives. The worker drives the deterministic SimulationEngine and its event queue. | Schedule Score, sprite events and fixed-step physics through this owner. Retain the existing process event order and replay preparation. |
| Behaviors | The language module compiles and interprets typed sources. The editor, workflow runner and simulator host apply allowed actions. | Extend typed inputs and actions through those hosts. Retain per-instance state and exact-source review. |
| Presentation, render and video | PresentationPlayer and the step sequence own walkthrough playback. The canonical renderers export diagram scenes. VideoExporter captures and encodes a scoped scene and owns cleanup. | Project Score and finalized Studio scenes to the existing playback and export owners. Preserve both the live runtime and render-only preview semantics. |
| Integration | The Go bridge authorizes loopback connections and forwards REST and MCP requests to the active browser. | Route Studio commands through browser validation and transactions with the existing grant and operation receipt. |

[Architecture and ownership](../ARCHITECTURE.md) · [Workspace](../frontend/src/storage/workspace.ts) · [Repository](../frontend/src/storage/repository.ts) · [SimulationService](../frontend/src/simulation/service.ts) · [PresentationPlayer](../frontend/src/presentation/runtime.ts) · [VideoExporter](../frontend/src/presentation/video-runtime.ts)

## Fixture inputs and expected results

The four JSON files are native `formatVersion: 1` exports with synthetic data. Import them through the app or run the fixture tests. Imported Behavior sources need local review.

| Fixture | Expected result |
| --- | --- |
| [Charts](../frontend/tests/fixtures/studio-baseline/charts.json) | Intake and Review retain their 2D identities and directed Next connection. |
| [Queue](../frontend/tests/fixtures/studio-baseline/queue.json) | Four arrivals, one FIFO Work slot, 30 seconds per item. At seed 42 and 95 simulated seconds three items finish and the maximum queue length is three. Incremental advancement produces the same event sequence and metrics as running to completion of the selected horizon. |
| [Behaviors](../frontend/tests/fixtures/studio-baseline/behavior.json) | All three language versions compile. A reviewed connection renames Review to Quality check and sets In progress. One undo restores both fields and removes the connection. The third definition is a manual workflow that creates a Studio follow-up note. |
| [Presentation](../frontend/tests/fixtures/studio-baseline/presentation.json) | Storyboard plays Intake for 2 seconds and Review for 3 seconds with 200 ms transitions, saved camera views and the cited edge in Review. Browser MP4 encoding is covered by the existing video suite. |
| [Large diagram generator](../frontend/tests/overview-fixture.ts) | `overviewFixture(5_000)` generates a repeatable native graph with 5,000 nodes and 15,000 valid edges. The existing editor performance fixture independently verifies browser edits with 5,000 nodes and 6,000 edges. |

`frontend/tests/studio-baseline.test.ts` checks the stored inputs, repository reopen, the projections, seeded results and Behavior undo. The CI and browser-surface checks also exercise the actual encrypted adapter and loopback bridge.

## Verification

The exact baseline passed the complete CI workflow, including a clean Linux bridge installation and the encrypted production-style app. The local Go suites and TypeScript build check also passed. [CI](https://github.com/Caripson/visualnerve/actions/runs/46903706441)

The local staging-style build passed 47 targeted Playwright tests with no retries or failures. Coverage included 15 Charts tests, 15 Behavior language/library/workflow tests, eight simulation and replay tests, eight Player and media tests, and one large-diagram editor test. Chrome on an arm64 Mac opened the browser's 5,000-node and 6,000-edge fixture in 1.70 seconds and edited and saved it in 1.78 seconds. These sample timings describe the test machine.

Use Node 22, GNU Bash 5, Go 1.26 and Hugo 0.148.2 for the local CI commands. The first run with the Mac system Bash 3.2 failed 14 deployment shell fixture checks at empty-array expansion. With the CI toolchain, all 4,899 Vitest cases passed, including the nine new fixture cases and all 43 simulation runtime checks.

```sh
./scripts/test.sh --e2e
cd frontend
npm test -- tests/studio-baseline.test.ts tests/simulation-runtime.test.ts
```

## Known baseline race

A live staging smoke run at `d505f40` returned REST 201 and then MCP 409 `VERSION_CONFLICT` for the same reviewed Behavior scenario. The guard treated every change to the diagram version as a change to the simulation inputs. The surviving original log identifies the rejected MCP call. Its before-and-after diagram is unavailable. [Staging deployment](https://github.com/Caripson/visualnerve/actions/runs/46865699104) · [Guard at `d505f40`](https://github.com/Caripson/visualnerve/blob/d505f40a3d7837d9eb7ad356b459fd2981f178c8/frontend/src/storage/simulation-commands.ts#L446)

On 13 December 2026, the clean archive build of `d505f40` reproduced the same REST 201 followed by MCP 409 in three of 15 runs of the original checkout flow. Chromium 158.0.8127.18 used a fresh workspace each time, with the archived staging assets and the real Go bridge over local TLS. The browser recorded IndexedDB diagram writes during the MCP request. In all three failures, the only diagram setting changed by those writes was `viewport`. The test issued no camera input. The table gives offsets from the start of the MCP request.

| Attempt | Diagram versions written during the request | MCP response |
| --- | --- | --- |
| 7 | 5 at 26.5 ms, 6 at 31.1 ms, 7 at 42.3 ms | 409 at 46.7 ms |
| 11 | 5 at 10.4 ms, 6 at 30.5 ms, 7 at 40.2 ms | 409 at 45.3 ms |
| 12 | 5 at 18.4 ms, 6 at 33.5 ms | 409 at 41.2 ms |

The fix in `0ec47044` allows view changes when the captured simulation inputs remain unchanged. The clean `5ab9b3ce` build passed all 15 repetitions while continuing to save view changes. The test waited for the selected replay ID before reading its result, after both start requests had resolved. The deterministic admission regression also passed three times. A saved zoom during REST admission started one Worker and produced the expected checkout result and Behavior trace. An actual model change during MCP admission returned `409 VERSION_CONFLICT` before recording a run or starting a Worker. Focused runtime tests also cover changes to Behavior bindings. [Fix](https://github.com/Caripson/visualnerve/commit/0ec47044c632973723d14c3bc48f8bba01a456ad) · [Bridge test](../frontend/tests/e2e/behaviors-simulation.spec.ts) · [Studio concurrency QA](https://linear.app/caripson/issue/CAR-354)

## Dev sprint order and estimate

Allow 10–18 focused engineering days including integration and regression, subject to the asset and physics adapter prototypes. Freeze identity, undo, clock and host contracts first. Spend 2–4 days on the model, Cast import and common Stage/Score/Inspector edits. After that, panel work and Score/script cues can progress in parallel. Budget 3–6 days for those paths and animation, 2–4 days for the physics/Behavior integration, then 2–3 days for bridge parity, the four demos and regressions. Reserve review time for CAR-320 separately. [CAR-342 model contract](https://linear.app/caripson/issue/CAR-342) · [CAR-320 dev acceptance](https://linear.app/caripson/issue/CAR-320)

## 5 December 2026 staging verification

The live bridge release manifests returned a clean source revision on each origin. The exact CI and the manual staging deployment for `874ee6b604d0357f1ef54bf2b23ca8a6960ed41a` passed. [CI](https://github.com/Caripson/visualnerve/actions/runs/47345894604) · [Deploy S3](https://github.com/Caripson/visualnerve/actions/runs/47512348348)

| Surface | Live revision | Editor configuration |
| --- | --- | --- |
| [Staging](https://visualnerve.caripson.com/app/?behaviors=1) | `874ee6b604d0357f1ef54bf2b23ca8a6960ed41a` | `VITE_VISUAL_NERVE_BEHAVIORS_PREVIEW=1` with `?behaviors=1` |
| [Production website](https://www.visualnerve.com/) | `b1b1c21b64e357222ff97caea360b6483d92f343` | Application entry links to the isolated editor |
| [Production editor](https://app.visualnerve.com/) | `b1b1c21b64e357222ff97caea360b6483d92f343` | `VITE_VISUAL_NERVE_BEHAVIORS=1` on the encrypted app origin |

A fresh Chrome profile opened a staging diagram and its Behavior library. All six desktop site links stayed visible in the upper-right navigation. The home page, Studio recipes, language reference, API reference, privacy and license pages returned HTTP 200. The browser displayed all five Studio recipes.

The loopback Studio editor uses the separate encrypted vault and requires `VITE_VISUAL_NERVE_STUDIO_DEV=1` plus `?studio=1`. Its source at the staged revision records Studio runtime version 1 and physics adapter `planck@1.4.2`. Full Studio release verification is tracked in [CAR-363](https://linear.app/caripson/issue/CAR-363). [Studio dev contract](STUDIO_DEV_CONTRACT.md) · [Physics adapter](../frontend/src/studio/physics-definition.ts)
