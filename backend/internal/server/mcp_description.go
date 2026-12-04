package server

import "strings"

const mcpStudioCreationPolicy = "POST /diagrams accepts ordinary settings. Supplying settings.studio returns 422 before creation, including with null or a template. A connected, enabled loopback Studio development workspace creates Studio template copies from name and template with an optional matching type. Use Studio authoring commands to edit the saved Studio project."

const mcpImportPolicy = "Local imports use the connected browser's saved import-file-limit-mb setting: default 50 MiB, integer 50..1024 MiB (1 GiB). UI MB means MiB and UI 1 GB means 1024 MiB. GET /settings/import-file-limit-mb returns the effective integer limit, defaulting to 50 for an absent or invalid saved value; Read only is allowed. Settings or PUT /settings/import-file-limit-mb with {value:number} changes this browser-local limit; writes require Read + write and invalid values return 422. The setting is excluded from backups and ignored during restore. Only imports up to 50 MB are supported and guaranteed; larger imports are experimental and may be slow or fail because of browser memory or format limits. Code applies the selected limit both per file and to the total project (50 MiB each by default). Other count, structure and analysis deadline limits still apply. JSON and WebSocket transport envelopes remain 32 MiB and are not increased by Settings."

const mcpProjectFileLimitPolicy = "ZIP project source-file count is an independent browser-local preference: project-source-file-limit, default 500, integer 500..10000. GET /code/capabilities discovers independent byte, source-file, archive-entry and analysis limits; GET /settings/project-source-file-limit returns the effective integer (500 when missing or invalid) with Read only access. PUT /settings/project-source-file-limit with exact {value:number} requires Read + write and returns 422 for invalid values. Only ZIP projects with up to 500 analyzed source files are supported and guaranteed; larger projects are experimental and may be slow or fail. The browser captures the saved preference once per ZIP job; source payloads cannot override it. codeAnalysis.project.sourceFileLimit records the captured budget when available. Source-file and folder imports outside ZIP remain limited to 500 files. ZIP archives still allow only 10000 total entries including ignored files and directory records; 5000 diagram nodes, 10000 symbols/connections, line, byte and time limits remain unchanged. Use folders mode for larger projects. The preference is excluded from backups and ignored on restore; resetting it to 500 does not invalidate existing larger diagrams."

const mcpCodeDetailPolicy = "For POST /code/preview and /code/diagrams, omitted mode uses symbols for one file and files for multiple files. Explicit files or symbols choices are preserved. Preview and diagram.metadata.codeAnalysis.mode expose the resolved mode. Symbols shows recognized declarations and dependencies, such as COBOL paragraphs and file reads/writes; files shows a project overview. Existing saved diagrams retain their detail level; re-import original source to generate a different outline."

const mcpPresentationPolicy = "Presentations use the same native graph in 2D or 3D. GET /diagrams/{diagramId}/presentation returns {version:1,nodeIds:[],secondsPerNode:8,transitionMs:1200} when no sequence is saved. PUT the exact {baseVersion,presentation} to that endpoint to save an ordered unique sequence of up to 20,000 existing node UUIDs, secondsPerNode 2..600 and transitionMs 0..10000; stale versions return 409 and success returns Graph. GET /presentation reads transient playback state. For numbered and storyboard sequences, POST /presentation/open accepts optional diagramId and source:nodes|storyboard. POST /presentation/play, /pause, /rewind, /forward, /close and /preload take exact {}. PATCH /presentation accepts at least one of boolean audio, subtitles, preload and minimized, with no other fields. GET /presentation exposes minimized as the same transient panel state shown in the UI. Minimize or expand controls during playback without pausing; canvas captions stay independent of the panel and follow subtitles. Opening defaults to expanded on desktop and minimized in compact layouts; this state is not saved in the diagram. Runtime mutations require write access and accepted storage, including camera navigation and preloading. Audio and preload default false; subtitles default true. GET /presentation/voices discovers all 20 supported local neural models with language/locale, actual medium/high quality, fixed speaker, download size, license and source. GET/PUT /settings/presentation-voice selects any returned catalog id with exact {value:string}. Alan en_GB-alan-medium remains the default British male voice; existing IDs stay valid. Catalog languages include US/UK English, Swedish, French, Spanish, Portuguese, Norwegian, Danish, Finnish and German; voices do not translate text. Piper has no high+ tier. Speech generation runs locally; model assets may require a download when enabled. Preload state exposes progress 0..1 and a phase message with overall percentage, ready narration count and actual download/synthesis percentage; opaque initialization remains indeterminate. Explicit preload prepares every step, warming the engine when required, of the chosen numbered sequence or storyboard from the beginning, regardless of the current cursor. Progress 1 means every step is ready, never just the current node. Bounded RAM uses encrypted temporary local spill, capped at 1 GiB retained audio subject to browser quota. Clips are discarded on close/stop, voice/content changes or workspace lock and excluded from backups; errors never report full readiness. Playback state is transient and does not replace diagram nodes or the saved sequence."

const mcpExplainPlaybackPolicy = `When GET /diagrams/{diagramId}/studio advertises capabilities.explainPlayback, POST /presentation/open with {source:"explain",diagramId?,stepId?}. Omit the UUID stepId to enter the first saved step. Then POST /presentation/seek with exactly {index} or {stepId}. Explain uses the authored Score marker, Continue or Reset mode and experiment pause. Play, Pause, Rewind, Forward, Restart and Close use exact {}. Restart enters the first Explain step. GET /presentation reports source:"explain", explainStepId and playback status. Native transition failures report status:error and message. The private Studio development commands require Read + write and use ordinary operation receipts. Player options, explicit preload and video export apply to numbered and storyboard sequences.`

const mcpPresentationVideoPolicy = "GET /presentation/video reads transient video-export state {status,progress,nodeIndex,total,format,message,fileName}. POST /presentation/video accepts exact optional boolean audio and subtitles plus source:nodes|storyboard, including {}; omitted values use current player options and source. It starts asynchronous 1280x720 at 30 fps export of the whole selected numbered sequence or storyboard from its first step in the current 2D or 3D view. MP4 is preferred, with WebM fallback only when the requested video and optional audio codecs are supported; narration is never silently dropped. Completion downloads a file in the browser; REST/MCP returns state, never video bytes. DELETE /presentation/video takes exact {} to cancel. POST and DELETE require accepted storage and write access; GET permits read-only access. Keep the tab visible; manual camera interaction or diagram edits cancel export. Audio is synthesized locally and inserted offline without screen capture, screen selection or audible playback. Final output is limited to 256 MiB and the final timeline to 30 minutes; limits produce explicit errors without truncation. Video generation leaves the graph unchanged."

const mcpPresentationVideoLimits = "Closing the player or POST /presentation/close with exact {} cancels video export. Competing player commands and new exports return 409 while export or cancellation cleanup is active; GET state stays available. Completed files can be saved again through the browser's Save video again control. Long descriptions use subtitle pages with at least 3 seconds per page. Output is fixed at 1280x720. Native 2D video rendering supports at most 5,000 visible cards per frame and a 128 MiB card texture cache. 3D export requires a complete visible projection of at most 8,000 objects and 16,000 relationships; truncated projections and exceeded limits fail explicitly without omitting objects."

const mcpSVGExportPolicy = "POST /export accepts {diagramId,format:json|markdown|svg}; Read only is allowed. JSON returns Graph; Markdown and SVG return a JSON string. SVG is editable native vector XML of the canonical 2D diagram, including text, shapes, icons, connections, arrows and saved visible pen strokes; 3D camera positions never change it. SVG-only scope:complete|viewport|selected defaults to complete. Selected requires nodeIds containing unique existing node UUIDs (1..20000); nodeIds is rejected for other scopes. Set transparentBackground:true to omit the SVG canvas background while preserving node fills and export area. Omission or false uses the opaque background. JSON/Markdown reject this SVG-only boolean. Viewport uses the saved 2D pan/zoom and current browser canvas size, or fits the diagram when no usable saved crop exists. Rendering never opens or modifies the diagram. No images, scripts, external links or foreignObject are emitted. Fonts are referenced rather than embedded, and shadows/CSS decoration may be simplified. Save returned XML as an .svg file with MIME image/svg+xml. PNG/PDF downloads remain UI-only."

const mcpSVGExportLimits = "Synchronous POST /export SVG accepts source graphs of at most 100 nodes and 20000 cumulative title, description and serialized metadata characters before projection, including selected scope. Small legacy exports also keep 100000 rendered elements, 250000 source text characters and 16 MiB XML limits. Background-sized legacy requests return 409 SVG_BACKGROUND_REQUIRED: use POST /exports/svg {diagramId,scope?,nodeIds?,transparentBackground?} for a 201 job status immediately; GET /exports/svg/{jobId} polls progress 0..100 and phase. GET /exports/svg/{jobId}/result?offset=0&limit=1048576 returns {jobId,offset,nextOffset,totalCharacters,text,complete}; concatenate text and advance with nextOffset until complete, using UTF-16 code-unit offsets at Unicode character boundaries. DELETE /exports/svg/{jobId} with {} or no arguments returns cancelled status 200 and removes the job. Read-only permits these exact routes; they do not mutate models. GET /exports/capabilities exposes local Web Worker limits: 100000 source nodes, 500000 source edges, 20000 rendered nodes, 100000 rendered edges, 5000000 source text characters, 64 MiB XML, 16777216 coordinate/dimension units, 2 active jobs, 4 retained terminal jobs/128 MiB, 15-minute TTL from creation, 120-second deadline. Job authority retains the original vault session and MCP grant beyond the POST response. Lock, reload, stop, app-cache clearing or explicit grant changes erase jobs/results; later unlock/grants cannot revive them. Results are transient browser memory, not persisted to IndexedDB or bridge disk. Workers preserve canonical bounds/current appearance and clip visible card text with full descriptions in XML. Viewport crops the full projected scene without reducing node/text budgets; off-screen content can remain readable in XML. Use selection, semantic overview or separate diagrams to reduce oversized scenes. Illegal XML controls/lone surrogates become U+FFFD; review source before sharing. Limits fail explicitly without content omission."

var mcpInstructions = strings.Join([]string{
	"Visual Nerve supports native 2D diagrams and 3D views of the same graph objects and relationships.",
	"Use visual_nerve_api_docs first for the compact bundled API guide; request document=endpoint with an exact documented path template and uppercase method for one complete operation and its transitive schema dependencies, or document=openapi/document=all for the full contract. Discovery runs directly through MCP with no browser session or external documentation link.",
	"The same documents are resources visual-nerve://docs/guide and visual-nerve://docs/openapi.",
	"Bridge version 0.11.1 advertises operations-v1, endpoint-docs-v1, fork-join-v1, async-svg-export-v1, exchange-export-v1, collaboration-v1, collaboration-document-v1, analytics-v1, ibm-flowcharting-v1, standard-notations-v1 and infrastructure-resources-v1. Before a recoverable write, reserve an opaque operationId with POST /operations and exact {}; pass it as visual_nerve_request operationId or REST X-Visual-Nerve-Operation-Id. After OPERATION_OUTCOME_UNKNOWN inspect GET /operations/{operationId}; retry only the same method/path/data with the same ID, never blindly with a new ID. Recovery is bound to the original browser and grant; restart or expiry requires saved-model reconciliation. Successful write bodies are unchanged. Read the guide for bounded RAM retention and old-browser limitations.",
	mcpWorkspaceSecurityPolicy,
	mcpSimulationPolicy,
	mcpInfrastructurePolicy,
	mcpAnalyticsPolicy,
	mcpFlowchartPolicy,
	mcpNotationPolicy,
	mcpNodeAppearancePolicy,
	"Use 2D unless the user requests 3D. For a requested 3D diagram, use visual_nerve_request with POST /spatial-diagrams and {name,type?}, then add or edit graph nodes and edges using the documented commands.",
	"Keep each node's x/y/width/height as an independent readable 2D layout for PNG/PDF; spatial coordinates live in metadata.spatial.",
	"Workspace commands require an open Visual Nerve browser, explicit storage acceptance, and MCP access enabled in Settings. IndexedDB in that browser is authoritative and is the only database.",
	"Read only permits GET, exact POST /export, /exports/svg, /exports/diagrams or /diagrams/{diagramId}/studio/frame-exports, exact DELETE /exports/svg/{jobId}, /exports/diagrams/{jobId} or /diagrams/{diagramId}/studio/frame-exports/{jobId}, exact POST /sql/preview, /code/preview, /code/project/preview or /diagram-files/preview, exact diagram questions/build-brief previews or saved-run comparisons, and exact POST /diagrams/{diagramId}/notation/validate. Other mutations require Read + write. No application records are stored on this server.",
	"Import draw.io XML or base64 Visio .vsdx ZIP through POST /diagram-files/preview, review pages/warnings, then POST /import with the selected pageId to save a native editable diagram. Multipage imports require a page selection; .vsd and .vsdm are unsupported.",
	mcpImportPolicy,
	mcpProjectFileLimitPolicy,
	mcpCodeDetailPolicy,
	mcpSVGExportPolicy,
	mcpSVGExportLimits,
	mcpDiagramExportPolicy,
	mcpCollaborationPolicy,
	mcpCollaborationDocumentPolicy,
	mcpBehaviorPolicy,
	mcpStudioCreationPolicy,
	mcpPresentationPolicy,
	mcpExplainPlaybackPolicy,
	mcpPresentationVideoPolicy,
	mcpPresentationVideoLimits,
	mcpUnderstandingPolicy,
	mcpHistoryPolicy,
	mcpStoryboardPolicy,
	"visual_nerve_request paths are browser commands without /api/v1; do not use it to fetch /api/docs or /api/openapi.yaml.",
}, " ")

var mcpToolDescription = strings.Join([]string{
	"Read or edit native 2D diagrams and 3D views of the same graph in the open browser workspace using the Visual Nerve command contract.",
	"First call visual_nerve_api_docs for the compact guide, including 2D/3D workflows; use document=endpoint with an exact path template and uppercase method for a complete scoped command contract, or document=openapi/document=all for the full OpenAPI. Paths omit /api/v1. Documentation paths /api/docs and /api/openapi.yaml are not browser commands.",
	mcpWorkspaceSecurityPolicy,
	mcpSimulationPolicy,
	mcpInfrastructurePolicy,
	mcpAnalyticsPolicy,
	mcpFlowchartPolicy,
	mcpNotationPolicy,
	mcpNodeAppearancePolicy,
	"Use 2D unless the user requests 3D. IndexedDB in the connected browser is the only database; this server stores no workspace records. Workspace commands require storage acceptance and MCP access enabled in Settings.",
	"POST /sql/preview with {sql,name?} analyzes a SELECT/WITH query or DDL locally, returning graph/counts/warnings without saving; read-only access permits this exact endpoint.",
	"POST /sql/diagrams with the same payload saves and opens the resulting graph and requires write access.",
	"Query objects show scoped aliases, JOIN conditions, output expressions/lineage and clauses; they are logical structure, not an executed database query or physical query plan.",
	"No SQL connection or execution occurs.",
	"Query expressions can retain literal values.",
	"When the user requests 3D, POST /spatial-diagrams with {name,type?} creates and opens a 3D graph, returning the canonical graph; then populate nodes and edges with the standard graph commands.",
	"Nodes use metadata.spatial={version:1,position?:{x,y,z}}; diagram.settings.spatialView={version:1,mode:2d|3d,camera?}.",
	"Keep node x/y/width/height as an independent readable 2D layout for PNG/PDF.",
	"Create any subject as diagram nodes and relationships, such as a truck lifecycle mind map.",
	"Use versioned PATCH or bulk upsert for edits.",
	"Writes are committed in IndexedDB before responding.",
	"POST /code/project/preview accepts {name?,data:base64ZIP,mode?:files|symbols|folders,focus?,languages?:{relativePath:languageId}} to scan a project locally without saving; read-only access permits this exact endpoint. POST /code/project/diagrams saves and opens it with write access. ZIP projects can mix code and Markdown; local Markdown links connect files, folders aggregates directory relationships and occurrences, files/symbols retain existing detail levels. metadata.projectDirectory identifies semantic directory nodes, and codeAnalysis.project exposes scan counts and exclusions. Use languages overrides by exact retained file path for inconclusive detection, matching the UI. ZIP scan allows 120 seconds, followed by 30-second analysis; project bridge routes allow 165 seconds. ZIP/source is transient; the 32 MiB transport envelope and browser import limits apply. GET /code/languages lists 50 code languages plus Markdown and their structural capabilities. POST /code/preview accepts {name?,files:[{path,content,language?}],mode?:files|symbols|folders,focus?} and returns a local static dependency outline without saving; read-only access permits this exact endpoint.",
	mcpCodeDetailPolicy,
	mcpSVGExportPolicy,
	mcpSVGExportLimits,
	mcpDiagramExportPolicy,
	mcpCollaborationPolicy,
	mcpCollaborationDocumentPolicy,
	"POST /code/diagrams accepts the same input, saves and opens its graph and requires write access. Relations carry syntax, heuristic or unresolved confidence plus source file/line evidence. Code is never executed. Original code, comments and string literal values are discarded after analysis; names and import/file paths are retained.",
	"Use file overview for larger projects and symbols for declarations and calls. Focus is a case-insensitive path/name substring and includes immediate related objects. These are structural heuristics, not complete compiler semantic analysis; dynamic dispatch, overloads, macros and unavailable dependencies may be unresolved.",
	"POST /diagram-files/preview accepts {format:drawio|vsdx,data:string,name?} and returns {format,pages:[{id,name,graph,warnings}],warnings} without saving or opening a project; this exact endpoint permits Read only. Draw.io data is XML text and Visio .vsdx data is strict padded standard base64 ZIP bytes. POST /import with the same payload plus pageId? saves and opens only the selected native page and requires write access. Multipage input requires pageId from preview; missing/unknown selection returns 422 without partial writes.",
	"Diagram file import approximates native shapes, text, geometry, groups, connections and safe HTTP(S) links; advanced shapes, rotations and connector waypoints may be simplified with warnings. Original XML/ZIP and unselected pages are temporary. Images, macros, scripts and external content are never fetched or executed. Legacy .vsd and macro-enabled .vsdm are unsupported. Input uses the selected local import limit; expanded data is capped at min(1 GiB,max(100 MiB,2*selected file limit)), default 100 MiB. Other limits: 2,048 ZIP entries, 100 pages, 20,000 total objects, 40,000 total relationships, hierarchy depth 256 and 30-second worker deadline. JSON transport remains 32 MiB, so base64 integration files must be below roughly 24 MiB. Access revocation cancels analysis; consent/grants are rechecked before saving.",
	mcpImportPolicy,
	mcpProjectFileLimitPolicy,
	mcpStudioCreationPolicy,
	mcpPresentationPolicy,
	mcpExplainPlaybackPolicy,
	mcpPresentationVideoPolicy,
	mcpPresentationVideoLimits,
	mcpUnderstandingPolicy,
	mcpHistoryPolicy,
	mcpStoryboardPolicy,
}, " ")
