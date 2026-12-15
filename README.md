# Visual Nerve

[![CI](https://github.com/Caripson/visualnerve/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Caripson/visualnerve/actions/workflows/ci.yml)

A local-first visual workspace for understanding what connects ideas, data, code and processes. Build a diagram, explore it in 2D or 3D, annotate the relationships and turn it into a narrated walkthrough or a reviewed app brief.

[Open Visual Nerve](https://app.visualnerve.com/) · [Developer site](https://caripson.github.io/visualnerve/) · [User guide](https://www.visualnerve.com/help/) · [Website](https://www.visualnerve.com/) · [API reference](https://www.visualnerve.com/api/docs/)

The [source repository](https://github.com/Caripson/visualnerve) and [issue forms](https://github.com/Caripson/visualnerve/issues/new/choose) are public. [Staging](https://visualnerve.caripson.com/) remains a separate review environment with its own browser workspace.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="hugo/static/site/images/desktop-dark.webp">
  <source media="(prefers-color-scheme: light)" srcset="hugo/static/site/images/desktop.webp">
  <img alt="Visual Nerve's customer delivery flowchart with colored symbols, labelled decision paths and editable object properties." src="hugo/static/site/images/desktop.webp">
</picture>

The screenshot shows an editable customer delivery flowchart in the actual desktop workspace, with illustrative data and saved object backgrounds. Light and dark versions follow your viewing preference.

## What you can do

Optional [realtime collaboration](https://www.visualnerve.com/help/collaboration/) shares one diagram with owner-approved devices when a Cloudflare relay is configured. Shared messages use MLS encryption; local room/CRDT records remain in the encrypted vault and are excluded from backups/exports. The integration is not independently audited. Room creation, disclosure choices and device approval remain human actions; API/MCP can inspect presence and edit through the existing graph commands when both membership and the local grant permit it. Live private MLS keys are not restored after reload; fresh admission is required, and owner reload requires a new room.

The Collaboration panel also supports local document profiles with distinct colors and optional small photos, comment threads, node tasks and a bounded activity feed without a relay. Native JSON and backups preserve this work. Profiles are unverified labels, and activity is editable information with logical ordering and writer-clock display values. Approved live editors remain trusted to edit shared content. UI and API/MCP use the same versioned actions and ownership checks.

| Workflow                 | Capabilities                                                                                                                             |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Map a system             | Mind maps, flowcharts, timelines, groups, directed relationships, owners, status and a saved pen layer.                                  |
| Inspect large diagrams   | Semantic overview, relationship questions, source evidence, saved analysis views and named local history.                                |
| Explore data             | Worker-based CSV cleanup, filters, grouping and aggregates; connect and refresh sources while retaining annotations.                     |
| Understand code          | Visualize SQL SELECT/WITH and DDL, analyze 50 code languages plus Markdown, or inspect a ZIP project by file, declaration or folder.     |
| Import existing diagrams | Preview and convert a selected draw.io or Visio `.vsdx` page into editable native objects.                                               |
| Rotate the same diagram  | Styled 3D card relief with readable front/back text and editable placement; return to the canonical 2D layout.                           |
| Explain and share        | Walkthroughs, local Piper narration, video, PNG/PDF/SVG, Markdown, lossless JSON, editable draw.io export.                               |
| Simulate a process       | Seeded worker runs with queues, shared resources, nested processes, scenarios, metrics, economics and bounded replay archives.           |
| Plan infrastructure      | API/CPU/RAM/database pools, multi-site bandwidth, generation/battery energy and a combined datacenter example with explicit assumptions. |
| Connect other tools      | Optional local REST/MCP for the same validated model; review a workflow brief before opening it in Lovable.                              |

Code/SQL imports analyze structure without executing the source. Import previews report unsupported or uncertain constructs. File imports default to 50 MiB; larger configured imports are experimental. ZIP projects default to 500 analyzed source files, with a separate browser-local setting up to 10,000. See the [import guides](docs/CODE_IMPORT.md) for the byte, count and time limits.

The [infrastructure templates](hugo/content/help/infrastructure-capacity.md) extend the same Process Simulator with model schema 2 and typed resource semantics. They support local UI, REST and MCP execution; live collaboration currently rejects these models. They model capacity assumptions, not OS scheduling, TCP packets or electrical load flow.

## Local storage and deliberate sharing

The editor stores diagrams, CSV sources, saved history and simulation archives in IndexedDB. No account or cloud database is required. Accept local browser storage and offline app caching before opening the workspace. After an initial accepted online visit, the cached editor can reload and save offline.

The app checks for updates in the background and displays **An update is ready** without requiring a manual reload. **Later** keeps the current code running; **Update now** checks for in-progress tasks, finishes pending local saves, verifies saved simulation archives, activates the prepared update and reloads this tab. Active and paused simulations must finish or be stopped first to save their results. Failed local saves block the restart. Saved diagrams, source data, history, simulation results and settings stay in IndexedDB. Unlock the encrypted workspace with the same password and grant an agent fresh access after the reload; neither cache clearing nor backup reimport is an ordinary update step. See the [user update guide](https://www.visualnerve.com/help/settings/#apply-an-app-update-when-you-are-ready) and [deployment/update protocol](docs/DEPLOYMENT.md#origin-identity-and-offline-updates).

Each browser profile and exact origin owns a separate workspace: `localhost` and `127.0.0.1`, or staging and another host, do not share data. Clearing or losing browser storage can remove your work. Use **Settings → Data & Privacy → Export all data** regularly and before changing browser, device or origin; restore that backup at the destination. Per-diagram JSON is lossless for the current graph, while full backups also retain saved history and simulation archives.

Storage consent, MCP grants, credentials, private collaboration state and the two browser-local import limits are excluded from backups. Sharing an export, an MCP response with an AI client, or a reviewed Lovable brief is an explicit action that can disclose its contents. See [privacy](docs/PRIVACY.md), [storage](docs/STORAGE.md) and [security](SECURITY.md).

## Run locally

Install **Go 1.26+**, **Node.js 22.12+**, **npm** and **Hugo 0.140+** (standard or extended). The scripts support Linux, WSL and macOS. Initial dependency installation needs internet access; cached dependencies permit subsequent offline builds.

```sh
git clone https://github.com/Caripson/visualnerve.git
cd visualnerve
./dev.sh
```

Open [http://localhost:47417/app/](http://localhost:47417/app/). The command installs missing frontend dependencies, builds React/Hugo, compiles the optional Go server and starts it. For frontend hot reload, use `./dev.sh --watch` and open [http://localhost:5173](http://localhost:5173). These addresses have separate browser workspaces.

Changing the local development listener also changes its browser origin. Existing work at `http://localhost:4317` or `http://127.0.0.1:4317` stays at that exact origin. Keep using the old explicit `--addr 127.0.0.1:4317` if available, or export there and import at the new origin. Do not clear its storage. The hosted `https://app.visualnerve.com` origin does not change when its local bridge port changes, so those workspace records remain in place.

For a static build:

```sh
./build.sh
./bin/visual-nerve --static ./public
```

`public/` is the deployable static site. Any suitable HTTPS static host can serve it; no Node, Hugo or Go toolchain is needed at runtime. The binary provides convenient local serving and an optional integration bridge. See [deployment](docs/DEPLOYMENT.md). S3/CloudFront publishing is manual through the deployment workflows; a push does not deploy the site.

## Connect REST or MCP

For a new hosted connection, copy the short instructions in **Settings → MCP / API integration**. They point to the setup script published with that app release. Download and inspect the script before running it; it installs a private, checksum-pinned Go toolchain, verifies the matching source ZIP, builds the native bridge and API contract, and starts the selected loopback listener. Go, git, Node and unzip do not need to be preinstalled. An HTTPS downloader and trusted CA certificates are required; system prerequisite installation is an explicit choice. See [setup, upgrades and safe removal](docs/BRIDGE_INSTALLER.md). Copying the prompt itself neither runs a script nor grants workspace access.

For a manual source build, use **Go 1.26+** and a confirmed checkout:

```sh
./scripts/build-bridge.sh
./bin/visual-nerve --static ./bin/bridge-docs --bridge \
  --addr 127.0.0.1:47417 --allowed-origin https://app.visualnerve.com
```

The script produces `bin/visual-nerve` and `bin/bridge-docs/openapi.yaml`; Node, npm and Hugo are not needed for this bridge-only build. Initial Go dependency/toolchain download may need internet. Run commands from the actual checkout; do not assume a binary exists in a guessed home directory. To serve a local development editor as well, use `./dev.sh --bridge` instead.

Keep the intended browser workspace open and select **Settings → MCP / API integration → Read only** or **Read + write**; access defaults to Off. A local client uses `http://localhost:47417/mcp` or REST under `http://localhost:47417/api/v1`. The separate browser connection uses `/bridge` over WebSocket. The Go process forwards commands to the browser and stores no workspace data.

For MCP, call `visual_nerve_api_docs` before `visual_nerve_request`; the guide and OpenAPI contract are bundled. A separately hosted app may need an exact allowed origin, trusted local TLS and browser local-network permission. Read [connection setup](docs/MCP.md) and the [API contract](API.md) before configuring that connection.

**Classic Flowcharting** provides an editable starting set based on the IBM GX20-8020 stencil. The same symbols can be added to blank diagrams or ordinary templates, including Mind Map and Timeline. Process Simulator and Time Series & Signal Analysis retain their own tools. The 43-form catalog contains 38 revised symbols/outlines/arrowheads and five original meanings. Revision memberships and exact original 25 versus revised 26 cutout sets are explicitly discoverable. API/MCP can discover the complete catalog through `GET /flowchart/symbols` and create the template with the stable `ibm-flowcharting` ID using ordinary graph records. All nodes support an optional background fill separately from the accent, with the same saved value available through API/MCP. See [notation, source revisions and API usage](docs/IBM_FLOWCHARTING.md). IBM is a trademark of International Business Machines Corporation; the historical attribution does not imply endorsement.

**Notation collections** adds HIPO, both classic DFD dialects, all fourteen UML diagram families and four BPMN views to ordinary diagrams. The 21 editable examples contain the relevant sections, ports, relationship ends and participant structures. Native notation values are preserved through storage and JSON; graphical modeling does not imply UML XMI/BPMN XML interchange or process execution. See [implemented notation coverage and sources](docs/NOTATION_COLLECTIONS.md) and the [user guide](hugo/content/help/notation-collections.md).

Check bridge health and the client's discovered tools before workspace commands. Version 0.11.0 advertises `operations-v1`, `endpoint-docs-v1`, `fork-join-v1`, `async-svg-export-v1`, `exchange-export-v1`, `collaboration-v1`, `collaboration-document-v1`, `analytics-v1`, `ibm-flowcharting-v1`, `standard-notations-v1` and `infrastructure-resources-v1`; updating the website does not replace a running local binary. The documentation tool accepts `document: "endpoint"`, an exact OpenAPI template `path` and HTTP `method` for a compact complete contract. For retry-safe writes, reserve an opaque ID with `POST /operations`, use it on the write and inspect `GET /operations/{operationId}` after an uncertain response. A timeout may occur after a commit; never repeat a creation under a new ID without reconciling saved state. See [operation recovery](hugo/content/help/api-mcp.md#recover-an-uncertain-write-without-creating-it-twice).

The integration follows standard MCP rather than a Codex-specific protocol. Codex, Cursor, Claude Code and Gemini CLI can use the HTTP endpoint. A local stdio adapter supports clients such as Claude Desktop: configure an absolute path to `visual-nerve` with `args: ["--mcp-stdio", "--mcp-url", "http://127.0.0.1:47417/mcp"]` while the shared bridge is already running. Replace that URL with the exact MCP URL saved in Settings, including an existing 4317 port or HTTPS choice. Cloud connectors cannot reach a laptop's loopback address. See the [client configuration guide](hugo/content/help/api-mcp.md) for complete examples.

Port **47417** is Visual Nerve's product default for `/mcp`, `/bridge` and local REST, not an official MCP or RFC-assigned port. Port 4317 is registered for OpenTelemetry and may already run its gRPC service. Neither port is guaranteed free. Verify `/api/v1/health` returns HTTP 200 JSON with `status: "ok"`, `storage: "indexeddb"`, `bridge: true`, a version and both MCP tool names before sending commands or tokens. An empty response, HTTP/0.9 error or binary response fails this check. Identify a conflicting process instead of killing it or enabling HTTP/0.9. See [host, WSL and port diagnostics](hugo/content/help/api-mcp.md#verify-the-listener-before-connecting).

Bridge **0.11.1** introduces compatibility startup: with `--bridge`, no explicit `--addr` and no nonempty `VISUAL_NERVE_ADDR`, it starts the primary listener at `127.0.0.1:47417` and also tries `127.0.0.1:4317`. Both use the same bridge state and access checks. A busy legacy port is skipped with a warning; a busy primary port stops startup. An explicit flag or address environment variable starts only that selected listener. There is no port scan or fallback. The setup command above deliberately selects one port.

Existing browser addresses stay unchanged. Keep a working 4317 setup, or follow **Settings → MCP / API integration → Use port 47417** after starting and verifying that listener. This action revokes access, clears the session token, preserves the hostname/TLS choice and leaves MCP Off. Update the client's URL, re-enter any required token and grant access again. The hosted workspace stays at the same origin, so no backup reimport or cache clearing is needed. [Safe upgrade steps](hugo/content/help/api-mcp.md#upgrade-an-existing-4317-connection).

In the **0.11.1** browser update, an optional session token is bound to the exact saved connection URL. Re-enter an older unbound token once if your bridge requires one. Manually changing the connection also requires a fresh grant; an address saved by another tab cannot silently receive the grant you reviewed for the old address. No diagram deletion or cache clearing is needed.

### Encrypted app release under review

The production workspace at `app.visualnerve.com` uses a browser-only password, AES-256-GCM encrypted IndexedDB and one revocable UI/API/MCP storage boundary. Automatic session timers are enabled by default; a human can turn them off at startup or in Settings, while reload, manual lock and cross-tab revocation still require unlock. It has no programmatic unlock or mandatory backend. The old public `/app` entry redirects to the app root, and the app origin does not serve a duplicate `/app` editor. Routing changes do not delete or move origin-bound browser records. Restore an existing backup or encrypted transfer explicitly; if an older browser profile has unexported work, keep it intact and contact `hello@visualnerve.com` before clearing site data. See the [release plan](docs/ENCRYPTED_WORKSPACE_PLAN.md), [storage/session schema](docs/ENCRYPTED_WORKSPACE_SCHEMA.md) and [app-origin deployment review](docs/APP_ORIGIN_DEPLOYMENT.md).

Changing a password cannot revoke old backups. Normal password changes preserve the content key; a separate human-only incident flow rotates that key for current records. Older copies keep their original credentials. [Backup and incident procedures](hugo/content/help/settings.md).

The isolated app permits only explicitly approved loopback WebSocket ports. This release prepares **47417** for new setups and retains **4317** for existing connections. Both the app package and its HTTP response policy must allow a port; changing Settings alone cannot override CSP. An older live release may still allow only 4317 until the coordinated manual app/policy deployment. Existing saved addresses are preserved; switch the listener, browser connection and client together only after that rollout.

## Test and contribute

```sh
./scripts/test.sh
# Install Chromium once before running the full browser suite:
(cd frontend && npx playwright install --with-deps chromium)
./scripts/test.sh --e2e
```

The first command runs Go tests/race checks/vet, frontend unit tests and formatting checks. The full suite also builds the application and runs isolated browser acceptance tests. It does not use a personal browser profile. [Development](DEVELOPMENT.md) explains focused checks, browser diagnostics, schema migrations and environment settings.

See [CONTRIBUTING.md](CONTRIBUTING.md) for the contribution workflow, [SUPPORT.md](SUPPORT.md) for questions and bug reports, [SECURITY.md](SECURITY.md) for the security boundary and reporting, and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) for community expectations. Repository work follows [AGENTS.md](AGENTS.md).

For ordinary questions or private inquiries, contact [hello@visualnerve.com](mailto:hello@visualnerve.com). Use [GitHub Issues](https://github.com/Caripson/visualnerve/issues/new/choose) for public product bugs and [private vulnerability reporting](SECURITY.md#reporting-a-vulnerability) for security findings.

## Documentation

The [documentation index](docs/README.md) groups all guides and implementation
contracts. [Repository launch and maintenance](docs/REPOSITORY_READINESS.md) records the
public reporting routes and release checks.

| Start here                    | Reference                                                                                                                                                                          |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Use the workspace             | [Task-oriented user help](https://www.visualnerve.com/help/) and [help maintenance](docs/HELP.md)                                                                                  |
| Understand the implementation | [Architecture](ARCHITECTURE.md), [data model](DATA_MODEL.md), [storage](docs/STORAGE.md), [development](DEVELOPMENT.md)                                                            |
| Integrate a client            | [REST API](API.md), [MCP](docs/MCP.md), [OpenAPI](docs/openapi.yaml)                                                                                                               |
| Analyze sources               | [CSV](docs/CSV_EXPLORER.md), [connected analysis](docs/ANALYSIS_WORKFLOWS.md), [SQL](docs/SQL_IMPORT.md), [code/ZIP](docs/CODE_IMPORT.md), [draw.io/Visio](docs/DIAGRAM_IMPORT.md) |
| Explore and explain           | [Understanding/history](docs/UNDERSTANDING.md), [3D](docs/SPATIAL_DIAGRAMS.md), [drawing](docs/DRAWING.md), [presentations](docs/PRESENTATION.md), [speech](docs/SPEECH.md)        |
| Simulate and share            | [Process Simulator](docs/PROCESS_SIMULATOR.md), [export formats](EXPORT_FORMAT.md), [Lovable handoff](docs/LOVABLE.md)                                                             |
| Operate and verify            | [Deployment](docs/DEPLOYMENT.md), [website configuration](docs/WEBSITE.md), [requirements](docs/REQUIREMENTS.md), [acceptance](docs/ACCEPTANCE.md)                                 |

## License

Created by **Johan Caripson**. Original project source and documentation use [Mozilla Public License 2.0](LICENSE); see [NOTICE](NOTICE). Third-party libraries, speech runtimes and voice models retain their own terms. [DEPENDENCIES.md](DEPENDENCIES.md) lists them; [licensing and source distribution](docs/LICENSING.md) explains distribution obligations and earlier versions.

## Time Series & Signal Analysis

Choose the dedicated template to import CSV/XLSX/JSON, measure changes, inspect causal signal rules, replay historical results and compare explicit Growth & Churn assumptions. The illustrative example has five years of reconciled business history and genuine intraperiod observations. The same local numerical engine is available through the existing API/MCP, with current browser permissions. See [the guide](https://www.visualnerve.com/help/time-series-analysis/) and [technical architecture](docs/TIME_SERIES_ANALYSIS.md).
