package server

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"unicode/utf8"
)

const (
	mcpGuideURI   = "visual-nerve://docs/guide"
	mcpOpenAPIURI = "visual-nerve://docs/openapi"
)

const mcpAPIGuide = `# Visual Nerve API guide

## Discover the contract through MCP

Start with visual_nerve_api_docs with {} (or omit arguments) for this compact guide. When detailed command fields or schemas are needed, request {"document":"endpoint","path":"/diagrams/{diagramId}/bulk","method":"POST"} for that exact operation and its complete transitive component dependencies, including shared path parameters and security schemes. Use documented path templates without /api/v1, actual IDs or query parameters, and uppercase GET/POST/PUT/PATCH/DELETE. path and method are required for endpoint and rejected for other selectors. Unknown operations or unresolved bundled references return an explicit tool error; no schema is truncated. Request {"document":"openapi"} for the complete bundled OpenAPI contract or {"document":"all"} for both documents. The same full documents are available through resources/read at visual-nerve://docs/guide and visual-nerve://docs/openapi. Documentation discovery is read-only, requires no connected browser, and never reads workspace records. The OpenAPI document is read from this server's bundled openapi.yaml; no external fetch is performed.

Call visual_nerve_request for workspace commands only. Paths omit /api/v1, for example {"path":"/diagrams","method":"GET"}. /api/docs and /api/openapi.yaml are HTTP documentation routes, not browser graph commands; do not send them to visual_nerve_request.

## Studio source development

Studio commands require a loopback development frontend started with VITE_VISUAL_NERVE_STUDIO_DEV=1, an open ?studio=1 tab, accepted storage, an unlocked private workspace and an active browser MCP grant. Discover the seven dev-only operations with visual_nerve_api_docs and the exact /diagrams/{diagramId}/studio path templates in OpenAPI. Use GET /diagrams/{diagramId}/studio for the current baseVersion, Studio v1 project without image bytes, activeRunId when a run exists, and preparedPlayerPackage when a package awaits review for this diagram. Its capabilities object lists the connected browser's authoringActions, maxBatchActions, validateBatch, preparePlayerPackage and spriteActivation support. With Read + write, POST /diagrams/{diagramId}/studio/commands/validate checks the same ordered batch as a commit and returns {diagramId,baseVersion,actionCount} without saving or creating a receipt. Omit operationId for validation. POST /diagrams/{diagramId}/studio/commands applies 1–32 ordered actions atomically with the ordinary operation receipt and checks baseVersion again. Read saved IDs before referencing them. A different payload requires a new operation after reconciling saved state. Creating or binding source leaves review to the human in Studio.

Use cast.image.import with castId, name and data to add an image Cast member, or cast.image.replace with castId and data to update an existing image. Send the original PNG, JPEG or WebP as canonical padded RFC 4648 standard base64, without a data URL. The browser detects MIME, checks image content and deduplicates identical originals. The committed result identifies the Cast member and its stored assetId. Malformed base64 (STUDIO_INVALID_INPUT) or invalid raster content (STUDIO_INVALID_ACTION) returns 422 at actions.N.data. A 413 identifies excess original image bytes (STUDIO_IMAGE_TOO_LARGE), image dimensions (STUDIO_INVALID_ACTION), or the project media budget (STUDIO_LIMIT). Each original is limited to 2 MiB decoded, and the separate 32 MiB transport envelope still applies.

Use sprite.reorder with spriteId and order to change saved back-to-front drawing order. Choose forward or backward to move one layer and front or back to move to an end. A boundary move is a no-op and still returns the sprite ID. An unknown sprite ID returns 422. The saved batch is undoable, and existing run captures retain their order.

Use span.ranges.update with sceneId and edits to replace 1–256 Score ranges together. Each edit supplies a distinct spanId, target channelId, inclusive firstFrame and exclusive endFrame. The spans and target channels must belong to the same scene. The browser validates the final ranges together and preserves span IDs and keyframe tracks. Unknown targets and invalid ranges return 422. Identical ranges are a no-op. The result ID is the scene UUID. Existing run captures retain their ranges.

Use span.ranges.scale with the same fields to change animation timing as well. Each track's key offsets are mapped proportionally between the old and new first and last included frames. The browser rounds to the nearest frame with ties rounded up. IDs, values and easing stay intact. If two keys on the same track map to one frame, 422 STUDIO_KEYFRAME_COLLISION identifies the span edit and the previous revision is retained.

Use tempo.upsert with point containing id, sceneId, frame and rate. Choose 0.25, 0.5, 1, 1.25, 2 or 4 times base Score speed. One tempo point is allowed per scene frame. It changes the interval after that frame and persists until the next point in the scene. The simulation and physics clocks keep their own rates. Use tempo.remove with pointId to remove a point. Existing captures retain their authored tempo.

Use transition.upsert with point containing id, sceneId, frame, durationFrames and kind fadeIn or fadeOut. The finish is frame + durationFrames and must be an included frame of that scene. Overlap returns 422 STUDIO_TRANSITION_OVERLAP. Score samples Stage artwork opacity at the displayed frame, over the existing Stage background, with no simulation or physics changes. Use transition.remove with pointId to remove a point.

When capabilities.spanBehaviorBindings is true, behavior.binding.upsert and behavior.binding.remove also accept a target with only spanId. The saved span supplies the receiving sprite. Each attachment keeps its own parameters, and a span-scoped binding follows its span on moves. Removing the span detaches its scoped bindings. Use spriteId for a sprite-wide attachment or sceneId and frame for frame code. Browser source review still controls execution.

Use physics.body.update with bodyId and changes.pose to move a saved body and all its linked sprite projections together, preserving their offsets. Pose fields are xM and yM in metres with positive Y upwards and rotationRad in counterclockwise radians. Each value may range from -10000 to 10000. Use physics.body.remove with bodyId to remove a saved body and detach its sprites while preserving the visual instances. An absent body is a no-op. Protected static references in attached Behaviors return 422 STUDIO_BODY_IN_USE. Existing run captures are preserved.

POST /diagrams/{diagramId}/studio/runs captures saved inputs and a seed and starts the browser worker paused. GET /diagrams/{diagramId}/studio/runs/{runId} reads the latest model, Score, Behavior and optional physics projections. POST /diagrams/{diagramId}/studio/runs/{runId}/controls sends a typed live command such as {"kind":"play"}, {"kind":"pause"} or {"kind":"reset"}. Starts and controls require Read + write and use ordinary operation receipts. An identical retry with the same retained operation ID returns the original run ID or control response, including acceptedPhysicsTick for a physics input when present. Enabled Studio scripts and explicitly selected model Behaviors require their exact saved source reviews. Controls change the run, with no authored revision write. The public browser app does not execute these development commands.

Run creation checks enabled Studio v4 sources in their attachment scope and validates their parameters before reserving a worker. Up to 500 sprite, span and frame attachments can participate in one capture. A 422 STUDIO_BEHAVIOR_INVALID_SOURCE, STUDIO_BEHAVIOR_INVALID_PARAMETERS or STUDIO_BEHAVIOR_BINDING_LIMIT identifies the saved attachment in the issue path. Source and parameter errors include the source line and column. Player preparation enforces the same executable limit on its published selection.

If capabilities.behaviorFaultPause is true, a v4 runtime Behavior fault freezes the live run with status paused and state.behaviorFault. Read the source definition, binding, event, line and column there. Play and live inputs return 409 once the fault is visible. Use Reset to rebuild the captured run, or Stop to release it. Read-only Score preview remains available.

A run control {"kind":"sprite-activate","spriteId":"<saved UUID>"} queues the captured Stage action and returns acceptedActivationTick. The worker records API activation with input api. Unknown sprites and sprites without a captured Stage action return 422. Score preview or a terminal run returns 409. A sprite that is inactive when its boundary arrives records an inactive outcome without applying the action. An identical retry with the same operation ID returns the original accepted tick.

With Read + write, POST /diagrams/{diagramId}/studio/player-packages/prepare takes {baseVersion,selection,options} and prepares a ZIP for human review in the connected Studio tab. It uses the ordinary operation receipt and returns only {id,diagramId,baseVersion,archiveBytes,runtimeId}. A stale revision or a distinct preparation in progress returns 409. A missing revision returns 428. A successful new preparation replaces the previous ZIP in that tab. In Studio, open Window, then Review prepared Player package for audience preview or download. Preparation does not save a revision or publish the package.

The production browser editor is at https://app.visualnerve.com/; https://www.visualnerve.com/ is the public product website. Keep the app open, human-unlocked, with required local storage accepted and MCP access enabled in Settings. The old website /app entry redirects to the app origin; /app is not an editor alias on the app origin. Origins have separate IndexedDB databases and no automatic transfer. Local source-development builds may retain a development-only /app editor. REST /api/v1 and MCP POST /mcp keep their existing endpoints; the public GET /mcp/ page is setup documentation, not the local MCP endpoint. Allowed origins omit all paths; production uses https://app.visualnerve.com.

## Local listeners and upgrades

The hosted /downloads/visual-nerve-bridge-setup.sh is the optional Linux/WSL/macOS installer referenced by Settings. Download and inspect it before running bash with --origin matching the exact browser origin and --addr matching the saved loopback listener. It installs a private pinned Go toolchain, checks the matching source ZIP checksum, extracts with a bounded path-checked ZIP reader, and builds the bridge and OpenAPI without Node, Hugo, Git or unzip. Missing downloader prerequisites require explicit --install-system-deps permission. --install-dir selects a dedicated user directory; --status and --stop control only the identity-verified managed process; --install-only builds without starting. Repeating the same setup reuses a healthy managed process. It does not manage unrelated listeners, browser passwords/grants, trusted TLS or Windows/WSL forwarding. There is no automatic operating-system startup service. An HTTPS bridge selected in Settings must retain its trusted TLS configuration instead of using this HTTP-only bootstrap.

Bridge 0.11.1 defaults to 127.0.0.1:47417. Starting --bridge without --addr and without a nonempty VISUAL_NERVE_ADDR also attempts an optional compatibility listener at 127.0.0.1:4317. Both listeners share one browser connection registry, authorization and operation receipts, and the same TLS certificate when configured. If 4317 is busy, the bridge reports this and continues on 47417; it does not contact or stop the existing process. Failure to bind the primary address stops startup. An explicit --addr or nonempty VISUAL_NERVE_ADDR disables the compatibility listener, even when set to the default address.

Existing saved browser and MCP client addresses are not rewritten. The stdio adapter defaults to http://127.0.0.1:47417/mcp; set --mcp-url to the exact MCP server URL shown in browser Settings when different. It does not scan ports or retry another address. Before supplying credentials, check that GET /api/v1/health on the chosen address returns Visual Nerve JSON with version and supported MCP tools. HTTP/0.9, binary or gRPC responses indicate a different service: never weaken protocol checks or send it the bridge token. Updating the website does not replace a local bridge binary; rebuild/update the bridge and reconnect the MCP client separately. Loopback addresses belong to the environment making the request, so Windows Chrome and a WSL client must both reach this same bridge.

## Encrypted workspace boundary

The app interface supports en (default), da, nb, sv, fi, de, es and fr. App language is a technical display preference chosen by the human in Settings or before unlocking. It does not change canonical API/MCP fields, enum values, errors, source data, narrator voice or deterministic simulation results. It is excluded from private settings, backups and transfers; no locale request unlocks or renews a workspace. Help and API documentation remain English.

GET /workspace/security returns safe versioned metadata from the connected browser: type:workspace-security, schemaVersion:1, mode:encrypted|legacy, state, logicalSchemaVersion, optional vaultSchemaVersion:1 and cipher:AES-256-GCM, requiresHumanUnlock, programmaticUnlock:false, programmaticLock, requestsRenewIdleTimeout:false and contentRequiresUnlock. It reads no private records and exposes no vault IDs, keys, salts, credentials, expiry timestamps or grants. Existing legacy browser workspaces are explicitly identified rather than silently claimed to be encrypted. Static bridge GET /api/v1/health reports connectivity; it cannot infer the browser lock state.

The dedicated encrypted app surface requires human password setup/unlock in the browser. The UI, API and MCP use the same revocable storage session. Connected locked content requests return 423 with code WORKSPACE_LOCKED; disconnected/unavailable workspaces return 503. Lock cancels jobs and invalidates originating requests, even after a later unlock. API/MCP requests do not renew idle timeout. After each encrypted-session unlock access starts Off; the human must choose a fresh Read only or Read + write grant in Settings before submitting a new request. No password, recovery, unlock or session-policy control endpoint is provided, and /settings/vault-* writes are rejected. Never send a password or recovery key to an agent. Documentation discovery remains available without a connected/unlocked browser; this safe status endpoint still needs a browser connection.

Only a previously authorized open socket is retained as restricted control when locked. A cold locked page never connects, connection loss remains503, and explicit Off closes the transport. POST /workspace/lock accepts an empty object or no arguments and requires a fresh Read + write grant while unlocked. It waits for pending saves and rechecks authorization before locking; failed saves are not silently discarded. A durable revision fence rejects concurrent grant or saved-data changes with 409 without invalidating local keys; inspect current state before a fresh request. It returns safe status after intentional revocation. Already-locked retained control returns idempotent local status without revoking again. After unlock, that old connection cannot lock or receive content until the human gives a fresh grant. The bridge prefers a content-enabled peer when tabs share a workspace, without retrying dispatched writes.

Encryption protects persisted records while locked, not content intentionally released to an authorized client. API/MCP reads, diagram exports and GET /workspace/export return readable semantic information. The browser's encrypted backup download is a separate user action; restore it through the browser, not a programmatic password endpoint. Changing the live workspace password does not update downloaded backup files: old copies retain their own password/recovery credentials. The local architecture has no mandatory backend or SSO, and makes no compliance/certification guarantee.

## Recoverable writes and bridge discovery

Bridge version 0.11.1 advertises operations-v1, endpoint-docs-v1, fork-join-v1, async-svg-export-v1, exchange-export-v1, collaboration-v1, collaboration-document-v1, analytics-v1, ibm-flowcharting-v1, standard-notations-v1 and infrastructure-resources-v1 with supported tool names in direct HTTP GET /api/v1/health (/health relative to the REST base) and the browser handshake. This identifies software support, not workspace content or authorization. visual_nerve_request with path:/health instead reads the connected browser's semantic IndexedDB health; it does not expose bridge-only tools or capabilities. Do not diagnose an old bridge from their absence in that browser response. Use a current bridge and refreshed browser tab; old tabs remain one-shot and cannot reserve/recover operation IDs.

Before a write, call POST /operations with exactly {} to reserve a server-issued opaque operationId. This requires an unlocked connected browser, accepted storage and Read + write. Pass that ID as the optional operationId argument of visual_nerve_request, or REST header X-Visual-Nerve-Operation-Id. Successful command bodies are unchanged; identity appears in MCP structuredContent.operationId or the REST response header. GET /operations/{operationId} returns the original browser receipt {operationId,state,resultAvailable,status?,result?}; states are reserved, running, succeeded, failed and unknown. Opaque operation tokens are not graph UUIDs.

Synchronous analytics reads and simulation comparisons use no operation receipt. Analytics job creation, cancellation and archival still use receipts. POST /workspace/import merges a workspace backup and returns status 200 with the restored graphs. POST /import returns status 201 with the imported diagram graph.

OPERATION_OUTCOME_UNKNOWN means a dispatched write may still commit. Inspect its receipt or retry only with the same operation ID and identical method/path/JSON data, including absent versus null. Never blindly repeat it with a new ID. Conflicting reuse returns 409 OPERATION_CONFLICT. Identity is bound to the original workspace, origin, browser instance and access grant; another tab or fresh grant cannot reroute it. A bridge restart returns 409 OPERATION_OUTCOME_UNKNOWN; receipt expiry returns 410 OPERATION_EXPIRED. When recovery is unavailable or resultAvailable is false, reconcile saved model state before fresh work. Browser receipts stay in RAM for up to 15 minutes, 256 entries and 8 MiB of readable results. The bridge retains only opaque routing/fingerprint metadata in RAM for up to 15 minutes and 1024 entries, never private bodies or disk data. Reload, lock and revocation discard recovery data; no integration traffic unlocks or renews the session.

Invalid browser acknowledgments after dispatch return 502 OPERATION_OUTCOME_UNKNOWN with the same recovery rules. Receipt state failed means the browser returned a command error; it does not prove that every multi-phase runtime side effect was rolled back. This provides at-most-once command execution within retained browser/grant scope, not exactly-once transactions across page or bridge lifetimes.

## Infrastructure capacity

Bridge/browser 0.11.1 requires infrastructure-resources-v1 for typed infrastructure simulation. Read GET /simulation/capabilities first: supportedModelSchemaVersions:[1,2] and infrastructure.requiredModelSchemaVersion:2 distinguish legacy version 1 from model version 2, whose infrastructure:{schemaVersion:1} is mandatory. Version 1 retains its earlier behavior and cannot contain typed infrastructure assumptions. Older engine clients reject version 2 instead of silently running a different model.

Keep the same semantic routes and tools. GET/PUT /diagrams/{diagramId}/simulation inspect or atomically replace the model at baseVersion. Existing nodes, edges, resources and scenarios CRUD expose infrastructure fields; entity PATCH recursively merges objects, preserves omitted fields, removes optional properties with null and replaces arrays. Scenarios retain nested null markers and validate their resolved model. Complete/new records reject null. Invalid dimensions, unknown fields/references and unsupported combinations return 422 SIMULATION_INFRASTRUCTURE_INVALID with paths and save nothing.

Resource.infrastructure selects cpu/cores, memory/MiB, bandwidth/Mbps or energy/kW; its unit must agree with Resource.unit. Work.infrastructure uses CPU coreSeconds/cores plus stage/case RAM leases, or energyKWh/powerKW. CPU reservations and new memory demands are acquired atomically at Work start; case memory already held remains occupied while waiting and in transit. CPU and energy activities are exclusive; energy Work has zero fixed processingSeconds. Typed pools cannot be duplicated in legacy resourceRequirements. Explicit case-memory release is forbidden inside fork/join regions.

Edge.infrastructure.transfer references a typed link and integer bytes; travelSeconds remains separate propagation delay. CPU/memory quotas support fractional capacity and scaling; bandwidth supports schedules but no scaling. Energy capacity is maximum delivered load power, separate from generation and bounded grid import. Explicit generation windows supply power, generation surplus may charge the bounded battery, and remaining surplus is curtailed; grid imports do not charge the battery in version 1.

Model2 Work and every resource pool use one aggregate logical card; visualCapacity.infrastructureWork is aggregate-in-flight-concurrency and infrastructureResources is aggregate-pools. Work slots are concurrency limits, not physical server replicas. Legacy model1 capacitybanks are unchanged.

Model2 bottlenecks optionally identify methodology:queue-history|blocked-admission|bandwidth-sharing|bandwidth-unavailable|energy-shortfall, distinguishing historical Work queues from current admission blockers, active shared transfers, unavailable bandwidth and unmet power. bandwidth-unavailable requires activeTransfers>0 and usedMbps===0, with dimensionless score activeTransfers; configured-zero or scheduled-off links can qualify, while no-demand and propagation-only states do not. Queue/wait fields remain actual observations, not manufactured pressure counts. Continuous totals are raw and compare within max(1e-9 canonical units,1e-9*magnitude); counts/order/event milliseconds/capacities remain exact.

Start the same seeded asynchronous runs, inspect state/result.infrastructure resource-keyed CPU, memory, bandwidth and energy metrics, and compare runs through existing simulation/compare. These are deterministic capacity assumptions, not a TCP/OS scheduler or AC electrical solver. A failureCode may identify SIMULATION_INFRASTRUCTURE_STALLED. Read only still permits inspection/comparison; starting or changing runs requires Read + write. Native records stay in the authoritative encrypted browser workspace; the Go bridge adds no execution or shadow state.

## Process Simulator

Process Simulator is its own document type, process-simulator, with graph.simulation={type:"process-simulator",schemaVersion:1,...} for legacy models or schemaVersion:2 plus infrastructure:{schemaVersion:1} for typed capacity models. GET /simulation/capabilities discovers model units, operations and retention limits. Create through POST /diagrams with {name,type:"process-simulator"}; GET /diagrams includes these documents. GET /diagrams/{diagramId}/simulation returns the complete semantic topology, particle types, resource requirements, queues, scaling, improvements, economics and scenarios. PUT the exact {baseVersion,model} replaces it atomically. Semantic CRUD for processes, nodes, edges, particle-types, resources, improvements and scenarios is under that same simulation route; POST/PATCH use {baseVersion,value}, and DELETE uses ?baseVersion=N. Node/edge changes update the native canvas in the same transaction. Read exact schemas before editing. No business semantics are inferred from canvas coordinates.

POST /spatial-diagrams with {name,type:"process-simulator"} creates a blank, semantically valid schema-version-1 simulation in a 3D view; configure its particles, sources, Work, outcomes and flow edges through versioned simulation commands before running. Ordinary POST /diagrams with that type retains the kiosk example. Both use the same engine, with full live capacity banks and particle traffic visualized in 2D.

GET /templates lists browser-local {id,name,builtin,graph} records; GET /templates/{id} reads one. The UI's Process Simulator template has id process-simulator-blank and a valid empty graph.simulation, ready for guided setup. Kiosk + package pickup has the preserved id process-simulator and explicit demo assumptions/scenarios. POST /diagrams with type:"process-simulator" retains the kiosk default for compatibility. To build from zero, create the document, then PUT its /simulation with current baseVersion and either the empty template's complete graph.simulation or your own full model. An empty model still requires type, schemaVersion, currency, defaults and all six arrays: nodes, edges, particleTypes, resources, improvements and scenarios. Add a particle type, Source, Work and Outcome plus flow edges before running. Alternatively, replace the entire connected model in one atomic PUT. Use canonical IDs returned by the save when editing persisted entries and the updated diagram.version for the next baseVersion; new readable node/edge IDs may be normalized to UUIDs with their aliases retained as externalId.

## Canvas rulers and guides

GET /diagrams/{diagramId} returns optional diagram.settings.canvasGuides, showRulers and rulerOrigin. canvasGuides holds at most 200 {id,axis,position} records with unique UUIDs, axis horizontal or vertical and finite diagram Y or X coordinates respectively. showRulers is a boolean defaulting to true. rulerOrigin stores finite {x,y} coordinates and defaults to {x:0,y:0}. Versioned PATCH /diagrams/{diagramId} with Read + write replaces the supplied settings object, so read the current graph and carry forward its other settings. Use canvasGuides:[] to remove guides. Native JSON and backups preserve the settings. Live collaboration keeps these editing aids local to each workspace, and visual exports omit them.

## Node names, icons and background colors

Ordinary and IBM nodes use the same editable title and icon metadata. Optional backgroundColor is a separate six-digit #RRGGBB fill, case-insensitive and preserved as supplied; node.color remains the accent. Omission keeps the current theme. Creates, children, graph replacement, JSON import and new bulk entries reject null, empty, shorthand, alpha, named, object or non-hex values with structured 422 INVALID_NODE_BACKGROUND_COLOR and issues, without partial writes. A versioned PATCH or existing external-ID bulk upsert preserves an omitted fill; backgroundColor:null removes only the fill. Native JSON, encryption, history, backups and collaborative edits retain it. Read only allows inspection/export and rejects mutations. Read NodeInput, NodePatch and BulkNode with endpoint discovery before editing.

## Classic Flowcharting

GET /flowchart/symbols discovers all 43 IBM catalog records through the connected browser with Read only. Records expose id,label,nodeType,physicalCutout,revisions,category:symbol|outline|arrowhead|legacy,construction:cutout|composite|drawn, normalized outline/detail point arrays, 0..100 SVG paths and normalized contentBox. The revised GX20-8020-1/-2 stencil's 26 physical cutouts include four arrowheads; 32 completed symbols plus two raw apertures and those four arrowheads make the 38-entry revised subset. Five legacy forms preserve original Input/Output, Predefined Process, Program Modification, Clerical Operation and Perforated Tape meanings. revisions lists GX20-8020|GX20-8020-1|GX20-8020-2 outline membership; historical names/functions may differ for shared outlines, and physicalCutout flags only the revised 26. GET /flowchart/stencils returns revision,label,physicalCutoutSymbolIds,symbolLabels? for exact original 25 and revised 26 cutout sets. For a selected revision use symbolLabels[catalogId] when present, otherwise the catalog label; original shared outlines retain their source names, including Offline Storage File and Online Keyboard.

GET /templates/ibm-flowcharting reads the complete Classic Flowcharting example (Based on the IBM GX20-8020 stencil). The template ID remains ibm-flowcharting and its diagram type remains flowchart. Symbol appearance is reusable across ordinary diagrams, including blank diagrams and mind maps; Process Simulator and Time Series & Signal Analysis retain their specialized UI tools. POST /diagrams with {name,template:"ibm-flowcharting",type?:"flowchart"} creates it and returns Diagram; read GET /diagrams/{diagramId} to get node IDs and versions. mode is rejected. New nodes can use flowchartSymbol:"ibm-predefined-process" while retaining nodeType:"process". Existing node PATCH takes {version,flowchartSymbol:"ibm-sort"}; omission preserves it, and flowchartSymbol:null removes it. Existing external-ID bulk upserts support the same clearing behavior. Complete/new records require omission or a valid catalog ID; empty, unknown or null values return 422 atomically. No new diagram/node type, storage migration or format version is introduced. IBM Parallel Mode is visual notation, while simulation fork/join remains a separate semantic capability.

Guided setup, UI connected-node additions and API/MCP changes use that same semantic document; no wizard-specific shadow model or run endpoint exists. To insert a step between existing nodes programmatically, update both the node and its redirected edges together through complete-model PUT. Shared-resource requirements belong to Work nodes; their dashed resource cards/connectors are derived from these references, not particle routes. The guided starter models five actual transfer seconds per flow connection and connected-node additions use three; choose travelSeconds explicitly for your business process. Zero means instant transfer, rather than a decorative animation delay.

POST /diagrams/{diagramId}/simulation/runs with {seed,durationSeconds,scenarioId?,demandMultiplier?,speed?:1|10|100|"max",animated?,behaviorsEnabled?} starts an asynchronous local worker run with immutable model/scenario inputs and returns an identifiable run ID. Poll GET .../runs/{runId}, /state, /result or /metrics. State contains real queues, utilization, capacity and aggregate economics. GET .../runs/{runId}/nodes/{nodeId}, /resources/{resourceId}, /bottlenecks and /events?offset=0&limit=100 exposes semantic details and bounded event pages. POST pause/resume/stop/reset uses exact {}; POST seek uses {timeSeconds} and reconstructs replay state from deterministic input, not saved animation frames. Exact POST /diagrams/{diagramId}/simulation/compare with {runIds:[...]} compares whole-system effects and incremental payback without changing Baseline. Repeated headless runs with demandMultiplier 1.0,1.1,... remain separately identifiable. Scenario overrides.behaviors stores optional enabled and typed parameters by binding ID. Omit behaviorsEnabled or pass false for an underlying-model run. See Behavior runs and replay below.

Live traffic is a read-only visualization of the run state: green means clear flow, yellow indicates high current occupancy or a building queue, and red marks actual congested queues, shared-resource blocking or failed processing. Ready models without a run are neutral. Incoming flow colors follow the target queue; labels and queue counts provide the same information without relying on color. Inspect node currentUtilization, queue.current, status and each resource's waitingNodeIds for the source values; utilization is the cumulative run average and may differ from present occupancy. Moving particles represent real transit between departedAtSeconds and arrivesAtSeconds on their semantic edgeId. Rendering samples/aggregates large populations, while metrics cover all work. Visual queue and capacity projections do not create extra persistent process nodes.

## Behavior runs and replay

GET /simulation/capabilities reports behaviors.enabled for this browser. POST a run with behaviorsEnabled:true to take part in the current private diagram's normal Behavior semantics. The browser resolves saved bindings and scenario overrides, checks review of every exact participating saved source and stores the immutable ordered capture in options.behaviors. Client-provided source and snapshots are rejected. Use ordinary run, metrics, and result reads and GET .../events?stream=behavior for the retained ordered trace. Persist scenario overrides using normal versioned scenario commands, then compare identified completed runs with the same model, seed and duration. Replay/reset runs the captured input under current write access and source approval. A same-session run started through the API retains its approved exact capture until revoked; otherwise an external replay needs current approval for those exact captured versions. An archive review for local UI replay stays in the UI. Inspection uses Read; starts and controls require write. Active collaboration blocks Behavior runs. A missing grant returns 403 SIMULATION_BEHAVIOR_NOT_APPROVED; invalid references return 422 SIMULATION_BEHAVIOR_INVALID with localized diagnostics.

The UI, REST and MCP use one simulation engine and one browser-local model, including shared resources used by competing Work nodes. All model changes and run controls require accepted storage and Read + write; GET and exact comparison permit Read only. Same input, seed, scenario and duration produce the same deterministic result at every playback speed. Headless/MAX runs require no selected diagram, visible canvas or animation loop, but the browser must stay connected for IndexedDB and Web Worker execution. Closing the browser returns 503; the Go server stores no application state and does not run a second simulation. Models/scenarios survive native JSON export and workspace backup. Completed work, event samples and replay checkpoints are retained with explicit bounds; population metrics cover every simulated particle.

Live 2D scaling displays separate full native capacity cards, such as Counter 1/2/3. GET /simulation/capabilities exposes visualCapacity.primaryEditable:true for the full flow's original primary card, additionalCardsReadOnly:true and compactHierarchyReadOnly:true for temporary projections, plus sharedLogicalModel, eight cards per bank and 256 additional cards across the view, with explicitly labelled aggregate overflow. The deprecated readOnly:true compatibility flag applies only to additional capacity cards and compact hierarchy projections. Moving, resizing or editing the original primary card updates the saved logical object. These anonymous units share one semantic Work/Resource ID; they are not persisted employee identities or independent simulation nodes. Actual aggregate busy capacity drives occupancy indicators, and each bank has one shared queue. Inspect/change the logical model and live metrics, rather than treating additional presentation card IDs as writable entities. 3D retains the logical model; the full live banks and particles are in 2D.

### Hierarchical processes and drilldown

Capabilities advertise hierarchical-processes and process-drilldown with hierarchy metadata: processes[].parentId and nodes[].processId. model.processes is optional in schemaVersion 1; omission means no hierarchy and preserves older documents. Each process is {id,name,description?,parentId?}; IDs are stable semantic strings and parentId references an existing process. Assign each real source/work/router/resource/outcome node to its direct scope with processId. Nested scopes aggregate their descendants without introducing a second engine, new workers, processing time or charges. Shared resources remain the same global pools across every process.

GET /diagrams/{diagramId}/simulation/processes reads scopes; POST /processes and PATCH /processes/{entityId} use {baseVersion,value}. GET /diagrams/{diagramId}/simulation/hierarchy returns {rootProcessIds,processes:[{id,name,parentId?,description?,childProcessIds,nodeIds,directNodeIds}]}. Children and directNodeIds are immediate; nodeIds includes all descendants and uses canonical semantic node IDs. This is the actual model hierarchy, not inferred canvas grouping. Process cards and folded boundary connectors are UI projections and must not be created as extra simulation nodes. DELETE /processes/{entityId}?baseVersion=N returns structured 422 with code SIMULATION_PROCESS_REFERENCED while nodes or children still reference the scope. Reparent children and reassign member nodes together through complete-model PUT, then remove the scope atomically. Cycles and dangling process references are rejected without partial writes. Scenario overrides.processes and node processId patches use the same validated JSON Merge Patch semantics, preserving Baseline.

GET .../simulation/runs/{runId}/processes returns the full process metrics map; /processes/{entityId} reads a single live scope. /queues includes node, resource and process maps. Each process includes actual recursive nodeIds, childProcessIds, resourceIds/resourceUsage, entered, completed, exited, terminalCompleted, inSystem, abandoned, failed, throughputPerHour, queue, utilization/currentUtilization, status, currentBottleneck, ranked bottlenecks and economic fields. completed counts successful scope visits, including exits and terminal outcomes; terminalCompleted counts final successful outcomes in this scope. Re-entry is a new visit. cycleTime uses scope-entry-to-successful-exit/outcome timestamps; scoped ttr uses scope-entry-to-revenue-producing terminal outcome timestamps. These differ deliberately from whole-system creation-to-completion metrics.

Parent and child rollups overlap: do not sum them. Queue/wait/processing/cycle/TTR distributions are computed from real scope observations, never by adding node quantiles. resourceCostAllocation is occupied-units: scopes receive only costs of shared units actually consumed by their Work nodes. Idle pool capacity, pool scaling and pool investment overhead remains in whole-system metrics; scoped economics need not sum to the global result. The whole-system metrics and final resource capacities remain authoritative for profitability and scenario comparison. The Delivery network example is discoverable through GET /templates; POST /diagrams preserves the kiosk default. Read its template graph.simulation and replace the created model atomically to reproduce its persisted nested assumptions.

## Present the diagram in numbered order

GET /diagrams/{diagramId}/presentation reads {version:1,nodeIds,secondsPerNode,transitionMs}; absent sequences return [] with 8 seconds per node and 1200 ms transitions. PUT this endpoint with exact {baseVersion,presentation} to save a sequence of unique existing node UUIDs (maximum 20,000), secondsPerNode 2..600 and transitionMs 0..10000. Success returns Graph; stale baseVersion returns 409. The canonical sequence lives in diagram.settings.presentation and survives export, backup and diagram duplication with remapped node IDs. Clipboard copies begin unnumbered.

GET /presentation reads the connected browser's transient playback state, even when closed. POST /presentation/open takes optional diagramId and source:"nodes"|"storyboard" (default "nodes"). POST /presentation/seek takes exact {index} to preview an existing zero-based step paused. POST /presentation/play, /pause, /rewind, /forward, /close and /preload take exact {}. PATCH /presentation accepts at least one of boolean audio, subtitles, preload and minimized, with no other fields. GET /presentation exposes minimized as the same transient panel state shown in the UI. Minimize or expand controls during playback without pausing; canvas captions stay independent of the panel and follow subtitles. Opening defaults to expanded on desktop and minimized in compact layouts; this state is not saved in the diagram. All runtime mutations, including camera navigation and preloading, require storage acceptance and Read + write. GET operations permit Read only. Playback follows the same native nodes in the current 2D or 3D view.

Audio and preload default false; subtitles default true. GET /presentation/voices lists all 20 catalog voice IDs with language/locale, actual medium/high quality tier, fixed speaker, model size, license and source. GET/PUT /settings/presentation-voice reads/selects any catalog ID; PUT uses exact {value:string}. Alan en_GB-alan-medium remains the default British male voice, and saved IDs remain valid. Voices include several US/UK options and Swedish, French, Spanish, Portuguese, Norwegian, Danish, Finnish and German. There is no high+ tier or automatic text translation. Speech is generated locally from the nodes; enabling it can download model assets. Preload state exposes progress 0..1 and a phase message with overall percentage, ready narration count and actual download/synthesis percentage; opaque initialization remains indeterminate. Explicit preload prepares all required narration for every step of the chosen numbered sequence or storyboard from the beginning, regardless of the cursor. Only complete readiness reaches progress 1. Bounded RAM and encrypted temporary local spill retain audio with a 1 GiB ciphertext ceiling including IV/tag overhead, subject to browser quota; failures are explicit. Closing, content/voice changes or workspace lock revoke the temporary key and remove clips. Runtime state and audio buffers are not canonical graph content.

GET /presentation/video reads transient export state {status,progress,nodeIndex,total,format,message,fileName}. POST /presentation/video takes optional boolean audio/subtitles and source:"nodes"|"storyboard"; {} uses current player options and source. It starts asynchronous 1280x720, 30 fps export of the entire selected numbered sequence or storyboard from its first step in the current 2D or 3D view. MP4 is preferred, with WebM fallback only when the required video and optional audio codecs are supported; audio is never silently dropped. REST/MCP returns state, not video bytes, and completion downloads the file in the browser. DELETE /presentation/video takes exact {} to cancel. POST and DELETE require storage acceptance and Read + write; GET permits Read only. Status is idle, preparing, exporting, complete, cancelled or error; progress is 0..1, nodeIndex is zero-based or -1 before an active node, and format/fileName may be null. Keep the tab visible; manual camera interaction or diagram edits cancel. Narration is generated locally and inserted offline without screen selection, audible playback or an audio user gesture. Final output is capped at 256 MiB and the final timeline at 30 minutes; errors are explicit, never truncation. The graph stays unchanged.

Closing the player or POST /presentation/close with exact {} cancels video export. Competing player controls and new exports return 409 during export or cancellation cleanup; GET state remains available. Use Save video again in the browser to repeat a completed download. Long descriptions use subtitle pages and extend dwell to at least 3 seconds per page. Output is fixed at 1280x720. Native 2D rendering supports at most 5,000 visible cards per frame and a 128 MiB card texture cache. 3D export requires a complete visible projection of at most 8,000 objects and 16,000 relationships; truncated projections and exceeded limits fail explicitly without omitting objects.

## Local storage and access

The open Visual Nerve browser's IndexedDB is authoritative and is the only database. The server forwards workspace commands and stores no application records. The browser must have accepted local storage and enabled MCP access in Settings. MCP access defaults to Off. Read only permits GET, POST /export and the exact POST /sql/preview, POST /code/preview, POST /code/project/preview and POST /diagram-files/preview endpoints plus exact POST /diagrams/{diagramId}/questions and /build-brief previews. Creating or changing diagrams, including POST /spatial-diagrams or POST /import, requires Read + write. Writes are committed in IndexedDB before the response. If multiple workspaces are connected, provide workspaceId in visual_nerve_request arguments.

All local imports use the connected browser's saved import-file-limit-mb setting: default 50 MiB, integer 50..1024 MiB (1 GiB). UI MB means MiB; UI 1 GB means 1024 MiB. GET /settings/import-file-limit-mb permits Read only and returns the effective integer limit (50 when the saved value is absent or invalid). Change it in Settings or through PUT /settings/import-file-limit-mb with {"value":100}; Read + write is required and invalid values return 422. It stays local, is excluded from backup, and is ignored during Merge/Replace so the destination retains its own limit. Only imports up to 50 MB are supported and guaranteed. Higher limits are experimental and may be slow or fail because of browser memory or format limits. Structural/count/deadline caps remain in force. JSON and WebSocket transport envelopes stay 32 MiB and are not increased by this setting. Source requests do not accept an import-limit override.

## Native 2D and requested 3D

Visual Nerve supports native 2D diagrams and 3D views of the same canonical graph. Use 2D unless the user requests 3D; discovering 3D support is not permission to switch the requested view. Diagrams use nodes for objects and edges for relationships. These can represent any subject, including mind maps, lifecycles, processes or dependencies.

For 2D, use POST /diagrams with {name,type?}, then populate the graph with the standard nodes/edges or bulk commands. For a requested 3D diagram, use visual_nerve_request with {"path":"/spatial-diagrams","method":"POST","data":{"name":"Requested 3D diagram","type":"mindmap"}}. This creates and opens a graph in 3D mode and returns its diagram, nodes and edges. Read the returned diagram.id and diagram.version before adding content.

Populate or edit that same graph through POST /diagrams/{diagramId}/bulk, node/edge commands, versioned PATCH, or PUT /diagrams/{diagramId}/graph. externalId is an ordinary stable integration string, such as truck or engineering, not a UUID. Bulk supports upsert with externalId, and edges can refer to nodes through sourceExternalId/targetExternalId. Bulk updates match externalId only; use versioned PATCH to edit an existing canonical UUID. An existing id without its matching externalId returns 409. Both identifiers must agree when supplied together; mismatches and duplicate explicit IDs/external IDs within a bulk collection return 422 without partial writes. New entities may supply an unused UUID. Supplied stale entity versions return 409, including owners; entity version and diagram baseVersion remain optional for external-ID bulk upserts. Consult the scoped endpoint or full OpenAPI schemas for fields and required versions. PATCH requires the entity's version; replacing a graph requires baseVersion. Use current response versions for subsequent edits.

Node metadata.spatial is {version:1,position?:{x,y,z}}. Diagram settings.spatialView is {version:1,mode:"2d"|"3d",camera?}. Keep each node's native x/y/width/height as an independent readable 2D layout for PNG/PDF. Do not replace the 2D layout with 3D coordinates. Explicit 3D changes leave that layout intact. Moving displayed 2D geometry shifts an existing explicit 3D X/Y by the corresponding movement, preserving Z and the placement offset; conversion uses the previous uniform relief scale. New explicit X/Y/Z in the same command takes precedence. Editor commands and repository API writes, including PATCH, bulk and graph replacement, share this behavior. Both views use the same nodes and relationships; switching modes does not require a second graph or schema change. Reserved fields and exchange format remain version 1. PNG/PDF export renders in the browser using the 2D layout.

Physical cards show the same native 2D capture on readable fronts and unmirrored backs. Detailed faces are bounded at 120 logical cards with shared front/back GPU resources. The UI's separate Move objects toggle drags the selection in world X/Y while retaining each object's Z; selected groups include nested descendants once. Release commits one undoable command; Escape cancels the whole gesture without partial writes. The Move, Rotate and Scale gizmo controls operate the camera.

## SQL and code analysis

POST /sql/preview with {sql,name?} analyzes SELECT/WITH or DDL locally and returns graph/counts/warnings without saving. POST /sql/diagrams with the same input saves and opens the graph and requires write access. Query diagrams retain scoped aliases, JOIN conditions, output expressions/lineage, clauses and potentially literal values. They describe logical structure; no SQL connection or execution occurs.

ZIP project source-file count is an independent browser-local preference: project-source-file-limit, default 500, integer 500..10000. GET /code/capabilities discovers independent byte, source-file, archive-entry and analysis limits; GET /settings/project-source-file-limit returns the effective integer (500 when missing or invalid) with Read only access. PUT /settings/project-source-file-limit with exact {value:number} requires Read + write and returns 422 for invalid values. Only ZIP projects with up to 500 analyzed source files are supported and guaranteed; larger projects are experimental and may be slow or fail. The browser captures the saved preference once per ZIP job; source payloads cannot override it. codeAnalysis.project.sourceFileLimit records the captured budget when available. Source-file and folder imports outside ZIP remain limited to 500 files. ZIP archives still allow only 10000 total entries including ignored files and directory records; 5000 diagram nodes, 10000 symbols/connections, line, byte and time limits remain unchanged. Use folders mode for larger projects. The preference is excluded from backups and ignored on restore; resetting it to 500 does not invalidate existing larger diagrams.

POST /code/project/preview accepts {name?,data:base64ZIP,mode?:files|symbols|folders,focus?,languages?:{relativePath:languageId}} to scan a project locally without saving; read-only access permits this exact endpoint. POST /code/project/diagrams saves and opens it with write access. ZIP projects can mix code and Markdown; local Markdown links connect files, folders aggregates directory relationships and occurrences, files/symbols retain existing detail levels. metadata.projectDirectory identifies semantic directory nodes, and codeAnalysis.project exposes scan counts and exclusions. Use languages overrides by exact retained file path for inconclusive detection, matching the UI. ZIP scan allows 120 seconds, followed by 30-second analysis; project bridge routes allow 165 seconds. ZIP/source is transient; the 32 MiB transport envelope and browser import limits apply. GET /code/languages lists 50 code languages plus Markdown and their structural capabilities. POST /code/preview with {name?,files:[{path,content,language?}],mode?:"files"|"symbols"|"folders",focus?} returns a local static dependency outline without saving. POST /code/diagrams with the same input saves and opens it and requires write access. Omitted mode uses symbols for one file and files for multiple files. Explicit files or symbols choices are preserved. Preview and diagram.metadata.codeAnalysis.mode expose the resolved mode. Use files for larger projects and symbols for declarations and calls, such as COBOL paragraphs and file reads/writes. Existing saved diagrams retain their detail level; re-import original source to generate a different outline. Relations include syntax, heuristic or unresolved confidence and source file/line evidence. Focus matches path/name substrings and includes immediate related objects. Code is never executed; original source, comments and nonstructural string values are discarded after analysis, while identifiers and paths are retained. Dynamic dispatch, overloads, macros and missing dependencies can remain unresolved.

SQL uses the selected decoded UTF-8 file limit. Code applies the selected limit to both each file and the total project (50 MiB each by default). Their existing structural limits and 30-second worker deadline are unchanged.

## Draw.io and Visio file import

POST /diagram-files/preview accepts {format:"drawio"|"vsdx",data:string,name?}; name is a nonempty string of at most 500 characters. Draw.io data is XML text. Visio .vsdx data is strict padded standard base64 of ZIP bytes, without whitespace or a data-URL prefix. Preview returns {format,pages:[{id,name,graph,warnings}],warnings} without saving or opening a project. Page IDs are source strings, not graph UUIDs. Review file-level and per-page warnings.

POST /import with the same input plus pageId? saves and opens only the selected native page, returning Graph. Multipage input must specify pageId from preview; missing selection or an unknown ID returns 422 without partial writes. One-page input can omit it. Creation requires Read + write; exact preview permits Read only. Existing JSON/Markdown/CSV imports retain their contract.

Imported pages are editable native approximations of text, geometry, groups, relationships, basic colors and safe HTTP(S) links. Advanced/custom shapes, rotations and connector waypoints may be simplified with warnings. Original XML/ZIP, embedded image bytes and unselected pages remain temporary. Images, macros, scripts and external content are never fetched or executed. Legacy .vsd and macro-enabled .vsdm are unsupported. Input uses the selected file limit, default 50 MiB, with a 1 GiB hard ceiling. Expanded data is capped at min(1 GiB,max(100 MiB,2*selected file limit)), default 100 MiB. Other limits: 2,048 ZIP entries, 100 pages, 20,000 total nodes, 40,000 total edges, hierarchy depth 256, 30-second worker deadline and 45-second preview/import transport. JSON envelopes remain 32 MiB, so base64 integration files must be below roughly 24 MiB and preview results must also fit. Revocation cancels analysis and grants/acceptance are rechecked before saving.

## Parallel work for one case

GET /simulation/capabilities exposes fork/join fields and limits. A fork {joinNodeId,branchEdgeIds} starts all outgoing mandatory tasks; the paired join {forkNodeId} waits for that same case's tasks before continuing. Configure complete pairs atomically in a versioned full-model PUT, never isolated unpaired nodes. Shared resources, per-branch queues/costs and single-counted case revenue use the same deterministic engine. State.parallel, token lineage, join node metrics and correlated semantic events expose actual synchronization; do not infer it from coordinates. Supported:2..64branches,16nestedpairs; cyclic/crossed/unpaired/foreign-entry regions are rejected. If a branch fails/abandons, its original case terminates once and sibling resources are released.

## Export SVG

POST /export accepts {diagramId,format:"json"|"markdown"|"svg"} with Read only access. JSON returns Graph; Markdown and SVG return a JSON string. Save SVG XML as an .svg file (image/svg+xml). SVG contains native vector text, shapes, icons, connections, arrows and visible saved pen marks from the canonical 2D diagram, even in 3D. SVG-only scope:"complete"|"viewport"|"selected" defaults to complete. Selected requires nodeIds:[UUID] with 1..20000 unique existing nodes; nodeIds is rejected for other scopes. Set transparentBackground:true to omit the SVG canvas background while preserving node fills and export area. Omission or false uses the opaque background. JSON/Markdown reject this SVG-only boolean. Viewport uses saved 2D pan/zoom and the current browser canvas size, or fits the diagram without a usable saved crop. It never opens or changes the diagram. Fonts are referenced rather than embedded; shadows and CSS decoration may be simplified. No images, foreignObject, scripts or active external links are emitted. PNG/PDF downloads remain UI-only.

Small legacy SVG responses retain 16 MiB, 100000-element and 250000-character limits. For a large SVG, use POST /exports/svg with {diagramId,scope?,nodeIds?,transparentBackground?} and poll GET /exports/svg/{jobId}. Retrieve GET /exports/svg/{jobId}/result?offset=0&limit=1048576, append text and use nextOffset until complete:true. DELETE the job to cancel/remove it. All exact routes permit Read only. GET /exports/capabilities discovers worker limits, including 100000 source nodes/500000 source edges, 20000 rendered nodes/100000 rendered edges, 5000000 source characters, 64 MiB XML, two active jobs, four retained terminal jobs/128 MiB, 120 seconds execution and 15 minutes TTL. Jobs are browser RAM, retain the original unlocked vault session/grant and disappear on lock, reload, stop, app-cache clear or an explicit MCP grant change. Large legacy POST /export SVG calls return 409 SVG_BACKGROUND_REQUIRED. Card text is clipped visually but complete descriptions may be readable in XML. Review before sharing. No model is changed.

## Export editable diagrams

POST /exports/diagrams with {diagramId,format:"drawio",scope?:"complete"|"selected",nodeIds?} returns 201 and a separate editable diagram job. GET /exports/capabilities preserves SVG fields and adds diagrams with the drawio format, limits, byte-offset chunks and validation metadata. This exact POST and DELETE /exports/diagrams/{jobId} cancellation permit Read only, as do status/result GETs. Poll GET /exports/diagrams/{jobId}; after succeeded, retrieve /result?offset=0&limit=786432. Each result has {jobId,format,mimeType,encoding:"base64",offset,nextOffset,totalBytes,data,complete,warnings}. Decode every padded base64 data chunk separately, concatenate decoded bytes and advance using nextOffset until complete. Never concatenate base64 strings. Save .drawio and review warnings.

Exports contain saved logical nodes, internal edges and canonical 2D geometry; 3D camera, live simulation capacity copies and folded views do not replace that model. Complete scope includes stored nodes hidden by temporary views. Selected requires 1..20000 unique existing UUIDs and exports only those nodes/internal edges; nodeIds is forbidden for complete. Deliberately visible titles, descriptions, owner/status labels and simple process values are readable document content. Raw datasets/source files, arbitrary metadata, simulation execution/results and vault data are excluded. Use native JSON or encrypted workspace backup for faithful model transfer.

Separate exchange ceilings are 100000 source nodes/500000 edges, 20000 scoped nodes/100000 internal edges, 5 million text characters, 64 MiB file, 16777216 coordinate units, two active/four retained jobs, 128 MiB retained bytes, 15 minutes from creation and 120 seconds execution. These are transient local worker jobs bound to the original session/grant; lock, grant change, cache clear, stop or reload erase them. Authorization applies before retrieval. DELETE returns 200 cancelled once then 404; failed status preserves structured errors, and result before success returns 409. No backend stores the exported file.

## Understand large systems

GET/PUT /diagrams/{diagramId}/overview controls view-only semantic zoom and grouping with {baseVersion,overview:{version:1,enabled,grouping:"auto"|"groups"|"tags"|"source",expanded:[]}}. GET /diagrams/{diagramId}/overview/projection?zoom=0.1 returns discovered summary IDs, source mappings, counts and typed/directed relation rollups. Never edit a summary ID as a canonical object. All original content stays intact; rendering is bounded at 2,000 cards.

POST /diagrams/{diagramId}/questions accepts {startId,kind:"downstream"|"upstream"|"path",targetId?,maxDepth?:16,edgeTypes?:[],includeHidden?:false,includeUncertain?:true,offset?:0,limit?:25}. It is read-only, handles cycles/direction/types over up to 64 steps and returns paged shortest modeled paths with file/line, SQL, CSV or manual evidence. Uncertain paths and depth limits are explicit. None-direction associations are excluded; paths are not proof of runtime impact. GET /diagrams/{diagramId}/evidence?nodeId=UUID reads source metadata; adding metricId and optional offset/disposition requests up to 100 original CSV measure-evidence rows.

GET/POST /diagrams/{diagramId}/history lists or saves named local versions with {baseVersion,name}. GET .../history/{snapshotId}/compare?to=current|snapshotUUID reviews changes and modeled affected dependencies. POST .../history/{snapshotId}/restore with {baseVersion} creates an atomic safety copy before restoring; shared owner profiles remain current. GET/DELETE .../history/{snapshotId} reads/removes a version. Up to 50 snapshots per diagram, 1,000 per workspace and 256 MiB shared archive content; rows are deduplicated. No automatic snapshot on every save. Full workspace backups include history.

GET/PUT /diagrams/{diagramId}/storyboard uses {baseVersion,storyboard:{version:1,scenes:[{id,name,nodeIds,edgeIds,narration,seconds,transitionMs,view?}]}}. Scenes preserve canonical objects and use independent narration, selected content and authored 2D viewport/3D camera (or auto-fit). Open with POST /presentation/open and {diagramId?,source:"storyboard"}; preview paused with POST /presentation/seek and {index}. POST /presentation/video accepts source:"storyboard" and existing audio/subtitle options. English is the default voice, Swedish is available. Limits: 1,000 scenes, 100,000 total references, 12,000 narration characters per scene; current video limits still apply.

GET/PUT /diagrams/{diagramId}/build-specification reads/saves reviewed additions and decision answers with {baseVersion,specification:{version:1,sections:{},answers:{}}}. POST /diagrams/{diagramId}/build-brief previews a complete Lovable brief with {scope?:"diagram"|"selected"|"csv-view",selectedIds?,instructions?}. Questions and brief previews are allowed with Read only. They do not save or send to an external service. Observed facts, proposed screens/read API contracts, acceptance criteria and unresolved decisions are labeled separately. Unknown source schemas and app behavior are not invented; narrow scope to review omitted decisions.

## Use the full OpenAPI document

The bundled contract contains all supported command paths, inputs, response schemas, graph metadata, import/export formats and validation errors. Read it through visual_nerve_api_docs or resources/read instead of inferring endpoints from the UI or fetching a separate web link.

## Optional realtime collaboration


` + "\n" + mcpCollaborationPolicy + "\n" + mcpCollaborationDocumentPolicy + mcpAnalyticsGuide + "\n\n## Standard notation collections\n\n" + mcpNotationPolicy + "\n\n## Visual Nerve Script Behaviors\n\n" + mcpBehaviorPolicy + "\n"

func mcpResources() []any {
	return []any{
		map[string]any{"uri": mcpGuideURI, "name": "api-guide", "title": "Visual Nerve API guide: 2D, 3D and local storage", "description": "Read-only command guide covering native 2D, requested 3D, export, browser storage and permissions. No browser connection required.", "mimeType": "text/markdown"},
		map[string]any{"uri": mcpOpenAPIURI, "name": "openapi", "title": "Visual Nerve complete bundled OpenAPI contract", "description": "Full openapi.yaml shipped with this server, including all command paths and schemas. No browser connection or external fetch required.", "mimeType": "application/yaml"},
	}
}

func (s *Server) mcpDocument(uri string) (map[string]string, error) {
	switch uri {
	case mcpGuideURI:
		return map[string]string{"uri": uri, "mimeType": "text/markdown", "text": mcpAPIGuide}, nil
	case mcpOpenAPIURI:
		if s.config.StaticDir != "" {
			data, err := os.ReadFile(filepath.Join(s.config.StaticDir, "openapi.yaml"))
			if err == nil && len(data) > 0 && utf8.Valid(data) {
				return map[string]string{"uri": uri, "mimeType": "application/yaml", "text": string(data)}, nil
			}
		}
		return nil, errors.New("bundled OpenAPI documentation is unavailable: openapi.yaml must be readable UTF-8 text in the configured static directory")
	default:
		return nil, errors.New("unknown documentation resource")
	}
}

func (s *Server) mcpReadResource(data json.RawMessage) (any, *mcpError) {
	params, err := mcpObject(data, false, "uri", "_meta")
	if err != nil {
		return nil, err
	}
	uri, err := mcpString(params, "uri", true)
	if err != nil {
		return nil, err
	}
	if uri != mcpGuideURI && uri != mcpOpenAPIURI {
		return nil, &mcpError{Code: -32002, Message: "resource not found"}
	}
	document, readError := s.mcpDocument(uri)
	if readError != nil {
		return nil, &mcpError{Code: -32603, Message: readError.Error()}
	}
	return map[string]any{"contents": []any{document}}, nil
}

func (s *Server) mcpDocsTool(data json.RawMessage) (any, *mcpError) {
	arguments, err := mcpObject(data, true, "document", "path", "method")
	if err != nil {
		return nil, err
	}
	selected, err := mcpString(arguments, "document", false)
	if err != nil {
		return nil, err
	}
	if _, provided := arguments["document"]; !provided {
		selected = "guide"
	}
	if selected == "endpoint" {
		path, err := mcpString(arguments, "path", true)
		if err != nil {
			return nil, err
		}
		method, err := mcpString(arguments, "method", true)
		if err != nil {
			return nil, err
		}
		if method != "GET" && method != "POST" && method != "PUT" && method != "PATCH" && method != "DELETE" {
			return nil, invalidMCPParams("endpoint method must be GET, POST, PUT, PATCH or DELETE")
		}
		document, readError := s.mcpDocument(mcpOpenAPIURI)
		if readError == nil {
			var scoped []byte
			scoped, readError = endpointOpenAPI([]byte(document["text"]), path, method)
			if readError == nil {
				return map[string]any{"isError": false, "content": []any{map[string]string{"type": "text", "text": string(scoped)}}}, nil
			}
		}
		return map[string]any{"isError": true, "content": []any{map[string]string{"type": "text", "text": readError.Error()}}}, nil
	}
	if arguments["path"] != nil || arguments["method"] != nil {
		return nil, invalidMCPParams("path and method are supported only with document endpoint")
	}
	var uris []string
	switch selected {
	case "all":
		uris = []string{mcpGuideURI, mcpOpenAPIURI}
	case "guide":
		uris = []string{mcpGuideURI}
	case "openapi":
		uris = []string{mcpOpenAPIURI}
	default:
		return nil, invalidMCPParams("document must be all, guide, openapi or endpoint")
	}
	content := make([]any, 0, len(uris))
	for _, uri := range uris {
		document, readError := s.mcpDocument(uri)
		if readError != nil {
			return map[string]any{"isError": true, "content": []any{map[string]string{"type": "text", "text": readError.Error()}}}, nil
		}
		// Text blocks work even in clients that do not support resource discovery.
		// Each block contains the entire document, without truncation or a URL hop.
		content = append(content, map[string]string{"type": "text", "text": document["text"]})
	}
	return map[string]any{"isError": false, "content": content}, nil
}
