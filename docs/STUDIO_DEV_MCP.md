# Studio through MCP and REST

The [encrypted app](https://app.visualnerve.com/) offers Studio commands on releases built with `VITE_VISUAL_NERVE_STUDIO_RELEASE=1`. Studio uses your existing app vault. Opted-in loopback development and the [staging preview](https://visualnerve.caripson.com/app/?studio=1) use a separate encrypted preview vault. REST and MCP connect to the bridge on your computer. [Studio development contract](STUDIO_DEV_CONTRACT.md) · [Local bridge guide](MCP.md)

For a local checkout, start the frontend from `frontend` and the loopback bridge from `backend`. Generate OpenAPI from the same checkout so `visual_nerve_api_docs` can resolve its command schemas.

```bash
# frontend
VITE_VISUAL_NERVE_STUDIO_DEV=1 npm run dev -- --port 5183 --strictPort

# backend, separate terminal
go run ./cmd/openapi
go run ./cmd/visual-nerve --bridge --dev --static ../docs --addr 127.0.0.1:4317 \
  --allowed-origin http://127.0.0.1:5183
```

Open `http://127.0.0.1:5183/?studio=1` for the local frontend. Use `--allowed-origin https://visualnerve.caripson.com` for the staging preview or `--allowed-origin https://app.visualnerve.com` for the encrypted app.

Unlock the Studio workspace, accept local storage and give an explicit MCP grant in Settings. Choose **Read + write** for authoring and run control. Point the browser at its loopback bridge and the MCP client at that service’s `/mcp` endpoint, such as `http://127.0.0.1:4317/mcp` for the HTTP example. Use the configured bridge token if required. When multiple workspaces are connected, send the connected workspace ID in `workspaceId` for MCP or `X-Visual-Nerve-Workspace` for REST.

The OpenAPI reference marks operations that require Studio with `x-visual-nerve-studio-required`. Call `visual_nerve_api_docs` with `{"document":"endpoint","path":"/diagrams/{diagramId}/studio/commands","method":"POST"}` to read its exact schemas. Call `visual_nerve_request` for commands, passing the actual diagram/run IDs and omitting `/api/v1` in its `path` argument. The same paths use `/api/v1` under REST. [OpenAPI](openapi.yaml)

| Method and suffix under `/diagrams/{diagramId}` | Result |
| --- | --- |
| `GET /studio` | Current `baseVersion`, v1 project and v4 definitions. `capabilities` lists supported authoring actions, batch size, validation, `explainPlayback` and live activation controls including `chartActivation`. Assets expose their saved metadata and IDs. A diagram without Studio content returns `project: null`. `activeRunId` identifies the live Studio run if present. |
| `POST /studio/commands/validate` | Validate the same batch at the saved `baseVersion` and return `diagramId`, `baseVersion` and `actionCount`. The command runs without changing the saved project or undo history. Use the same `baseVersion` when submitting the batch. |
| `POST /studio/commands` | Apply an ordered 1–32 action batch at `baseVersion`. Returns the resulting `baseVersion` and ordered results with each action's `type` and `id`. Original import and replacement actions also return `assetId`. |
| `POST /studio/runs` | Start a paused run, pinned to saved inputs at `baseVersion`. Returns 201 with the run ID. |
| `GET /studio/runs/{runId}` | Read the worker's latest model, Score, traces, and any Behavior, physics or Explore projection. |
| `POST /studio/behavior-trials` | [Try a saved or captured handler](#try-a-studio-behavior-handler) under either read grant. |
| `POST /studio/runs/{runId}/controls` | Submit one live run control and return the latest available snapshot. Reset waits for the rebuilt run to be published. Poll the matching GET for later projections. Stop releases the worker and discards queued Stage and Chart activations and Explore changes for this project. Subsequent reads of that run return 404. |
| `POST /studio/player-packages/prepare` | Prepare a Player ZIP from the selected saved revision. Returns a package summary for review in the connected tab. |
| `POST /studio/frame-exports` | Start a Stage SVG or PNG export job from a saved Score position or a published run snapshot. Returns 201 with the job status. |
| `GET /studio/frame-exports/{jobId}` | Read a retained Stage frame export job's status, dimensions and outcome. |
| `DELETE /studio/frame-exports/{jobId}` | Cancel a Stage frame export job and discard its result. Returns the cancelled status. |
| `GET /studio/frame-exports/{jobId}/result` | Read one independently encoded base64 chunk from a successful job. |

GET and the exact Stage frame and native project export routes permit Read only or Read + write. Studio authoring, native project upload, run controls and Player package preparation require Read + write. The browser rechecks the grant, vault session and collaboration state. A malformed action, dangling reference or stale revision leaves the previous authored project intact. The Go bridge forwards commands to the enabled Studio workspace that owns the project and run. [Browser workflow](STUDIO_DEV_CONTRACT.md#commands-revisions-and-permissions)

## Go payload types

The backend package `visualnerve/internal/studiodto` contains generated request, result, and error types for the Studio endpoints and the presentation operations used for Explain playback. The same OpenAPI schema names appear in MCP endpoint discovery. Regenerate the types after a contract change by running `go generate -C backend ./internal/studiodto` from the repository root.

Use the Go type for the JSON body. A union has a `Value` field that accepts a pointer to one of its generated variants. For example, this encodes a signal for the observed Score wait.

```go
ordinal := int64(3)
signal := studiodto.StudioRunControl{
    Value: &studiodto.StudioRunControlSignal{
        Kind: "signal", Signal: "rush", ArrivalOrdinal: &ordinal,
    },
}
data, err := json.Marshal(signal)
```

Set a pointer to send an optional scalar, including `false` or zero. For an optional nullable field such as the Explain reset's `physicsScenarioId`, leave its zero value to omit it, use `NullableNull[string]()` to send JSON `null`, or use `NullableValue(id)` to specify a value. The connected browser validates the saved revision, references, permissions and values before applying commands. [Generated types](../backend/internal/studiodto/contract_gen.go) · [OpenAPI](openapi.yaml)

## Create a Studio template copy

In the connected Studio workspace, call `GET /templates` to find the same examples as **New diagram → Studio examples**. Use **Read + write** to create a named copy through `POST /diagrams`. Send this request through MCP to create a Checkout queue copy.

```json
{
  "method": "POST",
  "path": "/diagrams",
  "data": { "name": "My checkout comparison", "template": "studio-queue" }
}
```

`POST /diagrams` returns 422 if the body contains an explicit `settings.studio`, including `null`. The Studio template factory builds its own project from `name`, `template` and an optional matching `type`. Use the versioned Studio commands for subsequent authoring.

| Template key | Try it with the copied project |
| --- | --- |
| `studio-blank` | Read `GET /diagrams/{diagramId}/studio` for the initial Score scene. Create the first Cast member and place its sprite at a frame in this scene. |
| `studio-whiteboard` | Read `GET /diagrams/{diagramId}` for **Intake → Review** and `GET /diagrams/{diagramId}/studio` for the sketch. Add a scene and channel before creating timed spans. |
| `studio-queue` | Read the saved **Normal day** and **Rush hour** scenario IDs from the diagram's simulation model. Pass one ID to `POST /studio/runs` and compare the queue in `GET /studio/runs/{runId}` after sending Play. |
| `studio-countdown` | Start a run in the **Countdown** scene. Send Play and read the Score position. Use a frame preview to inspect the animation at a specific time. |
| `studio-quiz` | Review the three saved definitions in Studio. Play, activate **Answer 42** then **Answer 48** and inspect the **Result** attachment in `state.behaviors.instanceProperties[].values` for sorted scores `[0, 10]` and the two answers. |
| `studio-slider` | Allow the two scripts on **Handle** and **Sun**. [Try a constrained drag](#try-a-constrained-drag), inspect the live positions, then reset. |
| `studio-fields` | Allow **Digits only** on **Postal code**. [Try editable text](#try-editable-text) in the two fields. |
| `studio-headline` | Review **Swap word** on **Headline**. [Inspect a styled selection](#try-a-styled-selection) before and after pressing Enter. |
| `studio-proof` | Review **Proof controls** and [try the Proof sheet](#try-the-proof-sheet). Compare two fields sharing the same Cast member. |
| `studio-print-desk` | [Try Print desk](#try-print-desk). Edit **Draft** and compare independent HTML and RTF copies of the formatted text. |
| `studio-postcards` | [Try Coast postcards](#try-coast-postcards). Follow a Cast pointer release to a different scene and inspect the captured marker. |
| `studio-night-mix` | [Try Night mix](#try-night-mix). Crossfade two WAV loops and swap their stereo positions from six buttons. |
| `studio-keyboard` | [Try Color keys](#try-color-keys). Hear four audio formats in sequence, then play the notes with the keyboard or pointer. |
| `studio-sunrise` | Review **First light** and [draw on movie start](#draw-on-movie-start). Press on Stage to move the sun. |
| `studio-pinwheels` | [Try runtime sprite channels](#try-runtime-sprite-channels) and compare the live placements with their shared Cast artwork. |
| `studio-launch-clock` | [Inspect timer objects](#inspect-timer-objects) and change which handler fires during a countdown. |
| `studio-constellation` | [Try Constellation](#try-constellation). Connect six stars, then press **R** to draw again. |
| `studio-pixel-arcade` | [Try Pixel arcade](#try-pixel-arcade). Click Stage to repaint the eyes of both robots in one shared bitmap. |
| `studio-vector-wings` | [Try Vector wings](#try-vector-wings). Draw two butterfly wings from one script and reshape only the right wing. |
| `studio-handoff` | [Try Score handoff](#try-score-handoff). Keep the sun in place as Score crosses a gap, then release it to the current frame. |
| `studio-moveable` | [Try Parcel sorting](#try-parcel-sorting). Drag one parcel freely and keep another within a scripted boundary. |
| `studio-minimap` | [Try Map explorer](#try-map-explorer). Map points and rectangles between views. |
| `studio-matte` | [Try Matte lab](#try-matte-lab). Drag a disc across a notched tile. Its color shows whether it is clear, touching or fully inside the tile. |
| `studio-semaphore` | [Try Signal yard](#try-signal-yard). Two sizes of the same signal arm rotate around their hinges. |
| `studio-orbit-lights` | [Try Orbit lights](#try-orbit-lights). Watch three tinted copies of a white image combine and compare Add Pin with Add. |
| `studio-light-trails` | [Try Light trails](#try-light-trails). Watch two lights trace a pattern, then draw with Light pen and clear part of the drawing with Eraser. |
| `studio-redundancy` | Start a run and read the saved Explore controls. After Play, send an `explore-set` input against the **Primary route** control ID and inspect the reserve route in the run projection. |
| `studio-bouncing-ball` | Review **Floor contact** in the connected browser before starting the run. Play and look for the first contact in the physics projection. |
| `studio-mass-and-impulse` | Review **Same impulse** in the connected browser before starting the run. Play and compare the two balls' X velocities in `state.physics.bodies`. The 1 kg ball reaches 4 m/s and the 4 kg ball reaches 1 m/s. |

Use the copied project's IDs and current `baseVersion` from `GET /studio` for subsequent authoring or run commands. For the queue, set `scenarioId` with the selected scenario ID and `queueSignals` with `upper: 20`, `lower: 10`, `upSignal: "rush"` and `downSignal: "normal"` in the run request to move Score as the live queue crosses the thresholds. For a downloaded presentation, use **Review prepared Player package** in the connected browser after the [package preparation request](#prepare-a-player-package).

## Duplicate a saved diagram

Read `GET /diagrams/{diagramId}/studio` for `capabilities.duplicateProject` and the saved `baseVersion`. With **Read + write**, reserve an operation ID and send `POST /diagrams/{diagramId}/studio/duplicate` with the following body. REST uses the `X-Visual-Nerve-Operation-Id` header. MCP uses `visual_nerve_request` with that path, `method: "POST"`, the body as `data` and the ID as `operationId`.

```json
{"baseVersion":3,"name":"Checkout experiment"}
```

The browser saves a new diagram with the same Chart, Cast, Stage, Score and Behavior content as **Duplicate diagram** in Studio. The copy has fresh project object IDs and remapped saved references. Continue editing the source in the active tab. A copied Behavior source needs its own execution approval when used, and a run captures the copy separately.

The response is `201` with `{diagramId, baseVersion, name}` for the copy. Read its own Studio document before targeting copied objects. A missing `baseVersion` returns `428 VERSION_REQUIRED`. A stale revision returns `409 VERSION_CONFLICT`, including a source edit during copy preparation. Supply a nonblank name of up to 500 characters. An identical request with the same retained operation ID recovers the original copy. A fresh operation ID starts a new copy. [Operation receipts](../API.md#recover-writes-after-a-timeout)

## Reuse a Cast collection

Read `GET /diagrams/{diagramId}/studio` for `capabilities.castCollections`, the current `baseVersion` and the saved IDs. Use `GET /diagrams/{diagramId}/studio/cast-collections` with either read grant to list collection names and member and Behavior IDs from the encrypted workspace. The catalog contains metadata. Use the same path and JSON through REST or `visual_nerve_request`.

1. With **Read + write**, post `{baseVersion, name, memberIds, behaviorIds}` to `/diagrams/{sourceId}/studio/cast-collections` with a reserved operation ID. Choose at least one entry across the two arrays and use a unique collection name of up to 120 characters. The response is `201` with the new collection's `{id, name, members, behaviors}`.
2. Read the destination's saved Studio revision. With **Read + write**, post `{baseVersion, memberIds, behaviorIds}` to `/diagrams/{destinationId}/studio/cast-collections/{collectionId}/preview` and omit the operation ID. The response lists the proposed names after handling conflicts, the source marker on each linked button, the saved destination markers and references found in saved or draft Behavior source.
3. Post the same destination selection to `/diagrams/{destinationId}/studio/cast-collections/{collectionId}/import` with a new reserved operation ID. In `markerTargets`, map each selected button with a source Score marker from its collection Cast ID to the chosen destination Score marker ID. Omit mappings for unselected buttons, unlinked buttons and other Cast members. The `201` response contains the destination `diagramId`, its new `baseVersion` and the imported `memberIds` and `behaviorIds`.

Studio uses the same preview and import rules as **Cast → Collections**. Import gives members and definitions fresh IDs, reuses matching originals in the destination and retains the copied saved and draft source. Review copied Behavior source in the destination before allowing it to run. The open destination records the import as one Undo action.

A missing revision returns `428 VERSION_REQUIRED`, a stale revision returns `409 VERSION_CONFLICT` and a duplicate collection name returns `409`. Unknown selections or invalid destination marker mappings return `422`. An identical retry with the same retained operation ID recovers the original creation or import result. [Operation receipts](../API.md#recover-writes-after-a-timeout)

## Transfer a native Studio project

Read `GET /diagrams/{diagramId}/studio` for `capabilities.projectTransfers` and the saved `baseVersion`. The transferred file is UTF-8 JSON with `format: "visual-nerve-studio"`, `formatVersion: 1` and the native `graph`. It includes authored data and original media. Use the same paths and JSON through REST or `visual_nerve_request`.

To download using **Read only** or **Read + write**, post `{diagramId, baseVersion}` to `/studio/project-exports` and use the returned `id` and `bytes`. Request `GET /studio/project-exports/{transferId}?offset=0&limit=4194304` and advance to `nextOffset` until `complete` is true. Decode each independently padded `data` chunk and concatenate the bytes in order. A stale revision returns `409 VERSION_CONFLICT`. A missing revision returns `428 VERSION_REQUIRED`.

To upload with **Read + write**:

1. Post `{bytes}` to `/studio/project-imports` with the UTF-8 file size. The browser checks the workspace's saved import file limit and returns `{id, bytes, nextOffset, chunkBytes}`.
2. Put `{offset, data}` to `/studio/project-imports/{transferId}` with the returned offset and a nonempty chunk of up to 4 MiB encoded as independently padded standard base64. Resume after an interruption by reading `GET /studio/project-imports/{transferId}` for the accepted `nextOffset`. A mismatch returns 409. A chunk or file over its limit returns 413.
3. When `nextOffset` equals `bytes`, post `{}` to `/studio/project-imports/{transferId}/commit`. The browser verifies the envelope, references and original images, audio and video before saving a new diagram. It remaps colliding IDs and assigns fresh IDs to saved references to missing Chart nodes and connections. References to the same missing object keep sharing a target. The response is 201 with the saved `{diagramId, baseVersion, name}`. Open the imported project to review its copied Behavior source before authorizing execution.

Use the ordinary operation receipt for POST, PUT and DELETE. Retry the identical request with the same retained ID, especially when recovering an import commit. The bridge returns an operation ID when a Read only caller starts or releases an export. Each direction allows one transient transfer per connected browser, retained for ten minutes under its originating session and grant. Use DELETE on a transfer ID to free its bytes sooner. Wait for an active commit to finish before discarding its upload. The workspace import preference applies to the whole upload while the separate 32 MiB bridge limit applies to each request. The browser's encrypted workspace backup and restore remain available under Settings. [Operation receipts](../API.md#recover-writes-after-a-timeout)

## Save a shared module or parent script

Check `capabilities.studioSharedScripts` in the saved Studio projection. The following ordered actions can be sent together in a batch with the saved `baseVersion`. Use fresh IDs in a real project.

```json
[
  {
    "type": "behavior.definition.upsert",
    "scope": "module",
    "definition": {"id": "points-id", "name": "Points", "version": 4, "source": "module\nfunction points(n as number) as number\n  return n * 2\nend function"}
  },
  {
    "type": "behavior.definition.upsert",
    "scope": "parent",
    "definition": {"id": "counter-id", "name": "Counter", "version": 4, "source": "parent\nuse \"points-id\" as Points\nproperty total as number = 0\nfunction bump(n as number) as number\n  set total to total + Points.points(n)\n  return total\nend function"}
  },
  {
    "type": "behavior.definition.upsert",
    "scope": "movie",
    "definition": {"id": "movie-id", "name": "Start counters", "version": 4, "source": "instance left = new \"counter-id\"(total = 5)\ninstance right = new \"counter-id\"\nproperty combined as number = 0\non movieStarted\n  set combined to left.bump(1) + right.bump(2)\nend"}
  }
]
```

Attach only `movie-id` to `{"movie":true}` or run a saved handler trial for `movieStarted`. The resulting properties are `{"left.total":7,"right.total":4,"combined":11}`. Use `module` and `parent` only for definition authoring. Helpers cannot be trial targets. Trials resolve the saved or captured source set selected by the request. Before live playback, review each referenced source locally, including indirect imports. Remove references in saved sources and drafts before deleting a helper.

## Inherit a parent and share a score

Check both `capabilities.studioScriptInheritance` and `capabilities.studioGlobals`. With the two helpers above saved, upsert this source as a new v4 `parent` named Tracked with ID `score-counter-id`.

```text
parent extends "counter-id"
global score as number = 0
function bump(n as number) as number
  set score to score + n
  return ancestor.bump(n)
end function
```

Upsert a new `movie` definition with this source and run a saved `movieStarted` trial.

```text
instance left = new "score-counter-id"
instance right = new "score-counter-id"
on movieStarted
  call "bump", [left, right], 2
  callAncestor "bump", left, 1
end
```

Expect `result.initialGlobals` to equal `{"score":0}` and `result.globals` to equal `{"score":4}`. The second call skips the override. The base method doubles its input, leaving `left.total` at 6 and `right.total` at 4 in `result.properties`. A missing method on a single instance fails the trial. A list skips receivers that lack that method. Use `left.ancestor.bump(1)` when the caller needs the base method's return value.

For live playback, all scripts that read or write `score` must declare it with the same type and default. The run accepts 16 distinct global names across enabled attachments and dependencies. A conflict or excess name fails admission with `STUDIO_BEHAVIOR_INVALID_SOURCE`. Inspect `state.behaviors.globals` across scene changes. `clearGlobals` restores all initial global values, leaving instance properties intact. Reset reinitializes both. Other runs and isolated trials have their own values.

## Attach a movie or scene script

Check `capabilities.studioLifecycle`. Save a v4 definition with `behavior.definition.upsert` using scope `movie` and a handler such as `on movieStarted`. Use `behavior.binding.upsert` with target `{"movie":true}` and a fresh binding ID. For scene entry, save a `scene` definition with `on sceneEntered` and bind it with just `{"sceneId":"<saved scene UUID>"}`. Include `frame` only for a specific frame. Binding removal takes the same target and the binding ID.

Review all sources in the browser. The first live arrival runs movie and scene initialization before frame preparation and active sprite steps. Looping within a scene repeats frame events. A fresh run repeats initialization. Use the same scope in a saved-source trial and inspect trace events on a captured run. [Event order and available fields](../hugo/content/help/visual-nerve-script.md#studio-events)

### Draw on movie start

Create a freeform **Scripted sunrise** copy with `POST /diagrams` and `{"name":"Morning","template":"studio-sunrise"}`. Read `GET /diagrams/{diagramId}/studio` and check `capabilities.studioDrawings`. In Studio, open **Window → Code**, choose **Movie** and review **First light**. Allow execution and [start playback](#start-a-studio-run). The script draws the entire landscape on an empty Stage.

Read the published run and find `Sun` in `state.behaviors.drawings`. Its bounding box starts at (286, 87). Click the sky or [send a pointer down](#inspect-a-stage-pointer-event) with `button: "primary"`, an empty `spriteId` and coordinates (200, 90). After delivery, the same `Sun` starts at (136, 26). Its glow and reflection also move. The list still contains 24 drawings in the same order.

To draw your own scene, save a VNS 4 definition with scope `movie` and [bind it to the whole movie](#attach-a-movie-or-scene-script) with `{"movie":true}`. This example uses a 640 × 360 Stage.

```text
On startmovie
  draw rectangle "sea" at 0, 180 size 640, 180 color "#20678a"
  draw ellipse "sun" at 220, 60 size 100, 100 color "#ffbf44"
  draw line "ray" from 270, 20 to 270, 44 width 4 color "#ffbf44"
end startMovie

on moviePointer
  if event.phase == "down" then
    erase drawing "ray"
  end if
end
```

`on startMovie` is a case-insensitive alias for `on movieStarted`. Close with `end` or `end startMovie`. For a [saved handler trial](#try-a-studio-behavior-handler), use `scope: "movie"` and an event such as `{"kind":"movieStarted","sceneId":"opening","frame":0,"tick":0,"arrivalOrdinal":1}`. Expect `drawRectangle`, `drawEllipse` and `drawLine` in `result.effects`, each with the source line and column. The trial leaves the live Stage untouched.

In playback, the first press removes the ray. Repeated presses leave the other drawings intact. Any Studio event handler can update the same [named drawings](STUDIO_DEV_CONTRACT.md#scripted-stage-drawings). Use a run snapshot to [export the scene](#export-a-stage-frame).

### Try runtime sprite channels

Create a freeform **Pinwheels** copy with `POST /diagrams` and `{"name":"Wind","template":"studio-pinwheels"}`. Read `GET /diagrams/{diagramId}/studio` and check `capabilities.studioRuntimeSprites`. Review the scripts in Studio and allow execution. During playback read `state.behaviors.runtimeSprites`. Match each `castId` to `project.cast` and use the runtime `spriteId` for pointer events.

For a small example, create a text Cast member named **Badge** in a separate project. Save this VNS 4 script with [movie scope](#attach-a-movie-or-scene-script). The member name must be a quoted literal and match one unique Cast name. Choose text, a bitmap image, a vector, a shape or [an animated GIF](#place-an-animated-gif-from-a-movie-script). Only text members accept `set text`.

```text
on startMovie
  place sprite 1 from member "Badge" at 40, 50 size 60, 60
  set angle of sprite 1 to 45
  set layer of sprite 1 to 2
  set text of sprite 1 to "Hi"
end

on moviePointer
  if event.phase == "down" and event.spriteId != "" then
    if spriteChannel(event.spriteId) == 1 then
      set visible of sprite 1 to false
    end if
  end if
end

on movieStopped
  remove sprite 1
end
```

After Play, channel 1 shows **Hi** at 45 degrees on layer 2. [Send a pointer down](#inspect-a-stage-pointer-event) to that `spriteId` at (70, 80). Check that `visible` becomes false while the same ID stays in the list. Pause and [try the captured handler](#try-a-studio-behavior-handler). The `moviePointer` row records `channel: 1` in `spriteGeometry` and the trial proposes `setSpriteVisible`. An authored sprite and the Stage background both return channel zero, also the default when a sample omits it. The stop handler frees channel 1. [Channel limits and placement rules](STUDIO_DEV_CONTRACT.md#runtime-sprite-channels)

### Test a boolean expression on two channels

Check `capabilities.studioBooleanExpressions`, `capabilities.studioRuntimeSprites` and `capabilities.studioRuntimeBitmaps`. In a blank project, attach the [outer tiles script](../hugo/content/help/visual-nerve-script.md#turn-the-outer-tiles) to the movie. Review it, allow execution and start playback. Read the sprite IDs for channels 4, 5 and 6 from `state.behaviors.runtimeSprites`.

1. [Send a primary press](#inspect-a-stage-pointer-event) to channel 4 at (72, 72). Its angle becomes 45. Channel 5 at (172, 72) stays at zero when pressed. Press channel 6 at (272, 72) with `shift: true`. Its angle also stays at zero.
2. Pause and [try the captured handler](#try-a-studio-behavior-handler) on the last `moviePointer` press. Keep the recorded `spriteGeometry` and change `shift` to `false` in a complete event override. Expect `setSpriteAngle` with `channel: 6` and `angle: 45`. The live angle remains zero.

The script stores the press check in a boolean local. In `press and not event.shift and (channel == 4 or channel == 6)` the parentheses make both channels obey both checks. Without grouping, VNS 4 applies `and` and `or` in source order. [Evaluation rules](BEHAVIOR_LANGUAGE_CONTRACT.md#studio-version-4-boolean-expressions)

### Try Vector wings

Create a freeform copy with `POST /diagrams` and `{"name":"Butterfly","template":"studio-vector-wings"}`. Read `GET /diagrams/{diagramId}/studio` and check `capabilities.studioRuntimeVectors`. Choose **Window → Code**, select **Movie**, review **Butterfly wings**, allow the saved source and [start playback](#start-a-studio-run).

1. Read `state.behaviors.runtimeVectors` from the run. The temporary **Wing** has four paths. The wing sprites on channels 1 and 2 in `state.behaviors.runtimeSprites` share its `castId`. The timer moves two vertices on the first path.
2. Click the right wing or [send a primary pointer down](#inspect-a-stage-pointer-event) to the sprite ID on channel 2. That channel now uses **Solo**. The blue wing holds its new outline while the orange wing keeps moving. [Export the current frame](#export-a-stage-frame) with the latest run snapshot to inspect both paths in SVG.
3. Click the blue wing to reconnect it. When using the API, read channel 2 again for the current `spriteId`. A change of source creates a new placement identity. The unplaced **Solo** remains in the run until Reset.
4. Pause and [try the captured handler](#try-a-studio-behavior-handler) for `movieStarted`. The trial proposes the initial drawing commands. Trying the first click alone reports a missing vector because the trial starts without the earlier drawing.

To try a smaller example, attach this VNS 4 script at [movie scope](#attach-a-movie-or-scene-script) in a separate project.

```text
on startMovie
  create vector "Wing" size 60, 50
  add path to vector "Wing" from point(5,25) to point(45,8)
  add point to path 1 of vector "Wing" at point(38,42)
  set outHandle 1 of path 1 of vector "Wing" to point(6,-12)
  set inHandle 2 of path 1 of vector "Wing" to point(-8,0)
  set closed of path 1 of vector "Wing" to true
  set stroke of vector "Wing" to "#5522aA" width 2
  set fill of vector "Wing" to linear "#Ee2211", "#FFBB44", 30
  copy vector "Wing" to "Right"
  set point 2 of path 1 of vector "Right" to point(33,16)
  set fill of vector "Right" to radial "#27ccee", "#009977", 0
  place sprite 1 from vector "Wing" at 120, 100 size 60, 50
  place sprite 2 from vector "Right" at 210, 100 size 60, 50
end
```

In the handler, `vectorPoint("Wing", 1, 2)` returns `point(45,8)` and `vectorPoint("Right", 1, 2)` returns `point(33,16)`. Both keep the incoming handle relative to their own vertex. To link both sprites again, place channel 2 from `"Wing"` instead. [Runtime vector effects and limits](STUDIO_DEV_CONTRACT.md#runtime-vectors)

### Try Pixel arcade

Create a freeform **Pixel arcade** copy with `POST /diagrams` and `{"name":"Robots","template":"studio-pixel-arcade"}`. Read `GET /diagrams/{diagramId}/studio` and check `capabilities.studioRuntimeBitmaps`. Open **Window → Code**, choose **Movie** and review **Pulse twins**. Allow the saved source and [start playback](#start-a-studio-run).

1. Read `state.behaviors.runtimeBitmaps` from the run. Find **Scout** (24 × 24), **Visor** and **Mask**. Only **Scout** is on Stage. Its `castId` occurs twice in `state.behaviors.runtimeSprites`, on channels 2 and 3. Channels 1 and 4 use saved Cast members.
2. Click Stage or [send a primary pointer down](#inspect-a-stage-pointer-event). Both robots close their eyes. Compare the updated `pngBase64` of **Scout** with the previous snapshot. Its `castId` and both `spriteId` values stay the same. Press again to wake the robots.
3. Pause and [try the captured handler](#try-a-studio-behavior-handler) for `movieStarted`. The trial builds the images from scratch and reads the eye color with `getPixel`. Trying `moviePointer` alone reports a missing bitmap because an isolated trial begins empty.

To try a masked copy in a separate project, attach this VNS 4 script at [movie scope](#attach-a-movie-or-scene-script). The mask covers half the source image at half opacity. The sampled pixel is `#face0080`.

```text
property sampled as text = ""
on startMovie
  create bitmap "Lamp" size 4, 4
  draw rectangle on bitmap "Lamp" at 0, 0 size 4, 4 color "#Ee2211"
  fill ellipse on bitmap "Lamp" at 1, 1 size 2, 2 color "#4488CC"
  set pixel of bitmap "Lamp" at 1, 1 to "#FACE00"
  create bitmap "Mask" size 4, 4
  fill rectangle on bitmap "Mask" at -1, 0 size 3, 4 color "#00000080"
  create bitmap "Sign" size 4, 4
  copy pixels from bitmap "Lamp" to bitmap "Sign" at 0, 0 mask "Mask"
  set sampled to getPixel("Sign", 1, 1)
  place sprite 1 from bitmap "Sign" at 120, 100 size 50, 50
  place sprite 2 from bitmap "Sign" at 210, 100 size 50, 50
end
```

[Bitmap limits and trial effects](STUDIO_DEV_CONTRACT.md#runtime-bitmaps)

### Try Score handoff

Create a freeform **Score handoff** copy with `POST /diagrams` and `{"name":"Sun study","template":"studio-handoff"}`. Read `GET /diagrams/{diagramId}/studio` and check `capabilities.studioScorePuppets`. The sun has two animated placements on the first saved Score channel. Scrub to frame 60 to see the gap between them. Open **Window → Code**, choose **Movie**, review **Hold the sun**, allow execution and [start playback](#start-a-studio-run).

1. At **Hold** (frame 30), click Stage or [send a primary pointer down](#inspect-a-stage-pointer-event) to the background with an empty `spriteId`. The script pins the sun and advances Score across the gap.
2. At **Release**, read `GET /diagrams/{diagramId}/studio/runs/{runId}`. The entry for `scoreChannel: 1` in `state.behaviors.puppetChannels` still reports `frame: 30` while `state.score.position.frame` is 90. The pinned `spanId` and `spriteId` appear in `state.score.activeSpanIds` and `state.score.activeSpriteIds`.
3. Click Stage again. The sun follows the second span's animation to **Again** (frame 120). With no pins left, `state.behaviors` omits `puppetChannels`. Pause and [try the captured handler](#try-a-studio-behavior-handler) to inspect its proposed `puppetSprite` effect.

For your own scene, bind this VNS 4 movie script where saved channel 1 has a placement. Press on Stage to pin it and release the pointer to return control to Score.

```text
on moviePointer
  if event.phase == "down" then
    puppetSprite 1, true
  end if
  if event.phase == "up" then
    puppetSprite 1, false
  end if
end
```

In a sprite event, `set puppet of sprite to true` targets the event sprite's placement. Both forms return `kind: "puppetSprite"`, `enabled`, `line` and `column` in trials. Only the numbered form supplies `scoreChannel`. Runtime sprites use a separate `channel` field. [Pin lifetime, scene changes and scrubbing](STUDIO_DEV_CONTRACT.md#pinned-score-channels)

### Try Parcel sorting

Create a freeform **Parcel sorting** copy with `POST /diagrams` and `{"name":"Dispatch","template":"studio-moveable"}`. Read `GET /diagrams/{diagramId}/studio` and check `capabilities.studioMoveableSprites`. Find **Free parcel**, **Rail parcel** and **Rail** in `project.sprites`. The two parcels share a Cast member and each has a Score span with `moveable: true`. Review and allow **Confirm delivery** on **Rail parcel** and [start playback](#start-a-studio-run).

1. Read `GET /diagrams/{diagramId}/studio/runs/{runId}`. Both parcel IDs appear in `state.behaviors.moveableSprites`. In `state.behaviors.spritePosition`, the lower parcel's `constraintId` points to **Rail**.
2. [Send primary pointer observations](#inspect-a-stage-pointer-event) to **Free parcel** with `down` at (118, 126), then `drag` and `up` at (520, 126). Its top-left position becomes (472, 88) with `instanceId: ""`. This placement works without a script.
3. Use **Rail parcel** for `down` at (118, 262), then `drag` and `up` at (500, 262). On release, the script clears the constraint, centers the parcel at (520, 262) and draws a check mark. Its top-left position becomes (472, 224). Only the free parcel remains in `moveableSprites`.
4. Pause and [try the captured release](#try-a-studio-behavior-handler). The `spritePointer` row retains `moveable: true` and the rail's `constraintId` in `spriteGeometry` from before delivery. The trial proposes `setSpriteMoveable` with `enabled: false`. Replay restores the same result. Reset restores the two saved placements.

To let a viewer drag a sprite inside a different rectangle, bind this VNS 4 script to the sprite and set `rail` to the rectangle's sprite UUID.

```text
parameter rail as text
on spriteEntered
  set constraint of sprite to rail
  set moveableSprite of sprite to true
end
```

In another handler, use `moveableSprite(event.spriteId)` and `spriteConstraint(event.spriteId)` to inspect the effective setting and limit. Use `set moveableSprite of channel 2 to false` to disable dragging on the second saved Score channel. [Moveable sprites and position ownership](STUDIO_DEV_CONTRACT.md#moveable-sprites)

### Try Map explorer

Create a freeform **Map explorer** copy with `POST /diagrams` and `{"name":"Harbor","template":"studio-minimap"}`. Read `GET /diagrams/{diagramId}/studio` and check `capabilities.studioGeometryValues`. Find **Mini marker** and **Large marker** in `project.sprites`. They share a 24 × 24 starting size. Review and allow **Navigate** on the small marker and **Follow marker** on the large one, then [start playback](#start-a-studio-run).

1. Read `GET /diagrams/{diagramId}/studio/runs/{runId}`. In `state.behaviors.spritePosition`, the large marker starts at (336, 156) with `widthPx: 48` and `heightPx: 48`. The detail map is twice the size of the overview.
2. [Send primary pointer observations](#inspect-a-stage-pointer-event) to **Mini marker**. Use `down` at (82, 174), then `drag` and `up` at (142, 198). The small marker's top left moves to (130, 186). Its twin moves to (456, 204). Two red ticks mark the twin's center at (480, 228).
3. Pause and [try the last handled message](#try-a-studio-behavior-handler) for **Follow marker**. Its `spriteGeometry` includes the small marker and both maps. The proposed `setSpriteRect` effect has `left: 456`, `top: 204`, `right: 504` and `bottom: 252`. Two `drawLine` effects position the ticks.
4. Resume and [send an ArrowRight press and release](#try-simultaneous-keys) to **Mini marker**. The `set loc of sprite` command moves its registration point four pixels to the right. The large marker moves eight pixels and keeps its size.

The receiver uses one expression to convert between the two map frames. Bind `dot`, `mini` and `view` to the sprite UUIDs of **Mini marker**, **Small map** and **Large map**.

```text
parameter dot as text
parameter mini as text
parameter view as text
on spriteMessage
  if event.message == "sync" then
    set rect of sprite to map(spriteRect(dot), spriteRect(mini), spriteRect(view))
  end if
end
```

In the full example, `spriteLoc(dot) + point(12, 12)` gives the center of the small marker. Mapping that point positions the two ticks. [Geometry values and size limits](STUDIO_DEV_CONTRACT.md#points-and-rectangles)

### Try Matte lab

Create a freeform **Matte lab** copy with `POST /diagrams` and `{"name":"Fit test","template":"studio-matte"}`. Read `GET /diagrams/{diagramId}/studio` and check `capabilities.studioSpriteHits`. Find **Probe** and **Tile** in `project.sprites`. Both have `matte: true`. Review and allow **Check fit** on **Probe** and [start playback](#start-a-studio-run).

The 40 × 40 disc starts in a notch in the tile. [Send primary pointer observations](#inspect-a-stage-pointer-event) to **Probe** in this order on the 640 × 360 Stage. Read the run after each accepted tick.

| Phase | Stage point | Disc | `intersects` | `within` |
| --- | --- | --- | --- | --- |
| `down` | (360, 180) | Blue, clear of the tile | false | false |
| `drag` | (410, 180) | Orange, touching the tile | true | false |
| `drag`, then `up` | (470, 180) | Green, fully inside the tile | true | true |

Use the arrow keys to nudge the disc. A left press moves it 10 pixels. Pause and find a handled `spriteMessage` row for `"check"` in `state.behaviors.trace`. In its `spriteHits` entry, `firstId` identifies **Probe** and `secondId` identifies **Tile**. The blue position lies inside the tile's bounding box but outside its PNG mask. Disable Matte on **Tile** and start a fresh run to see the same starting position turn green. [Try a sprite hit test](#try-a-sprite-hit-test)

### Try Signal yard

Create a freeform **Signal yard** copy with `POST /diagrams` and `{"name":"Hinge test","template":"studio-semaphore"}`. Read `GET /diagrams/{diagramId}/studio` and check `capabilities.studioSpriteRegistration`. The **Signal arm** image in `project.cast` is 200 × 40 pixels. Its registration point `{"x":0.1,"y":0.5}` places the hinge at pixel (20, 20).

1. [Start playback](#start-a-studio-run). **West signal** (200 × 40 pixels) and **East signal** (156 × 31.2 pixels) rotate on separate Score channels. Their hinges stay fixed at Stage points (157, 139) and (434, 191). For a direct comparison, use the **Both clear** marker at frame 114 as the start of each run. Both arms are raised there. This example needs no scripts.
2. Stop the run. [Set the shared registration point](#set-a-registration-point) to the center by omitting `content.regPoint` from a full `cast.upsert` of **Signal arm**. Start a new run at the saved revision. Both arms now rotate around their centers.
3. Stop and restore `content.regPoint` to `{"x":0.1,"y":0.5}` with the latest `baseVersion`. Play a fresh run to see both arms swing from their hinges again.

In the Studio tab, select **Signal arm** in Cast and choose **Edit registration point**. Use **Reset registration point to center** for the second step. To restore the hinge, enter 20 for both X and Y in pixels and choose **Save registration point**. Inspector shows the same point as 10% and 50% on each sprite.

### Try Orbit lights

Create an editable freeform copy with `POST /diagrams` and `{"name":"Color study","template":"studio-orbit-lights"}`. Read `GET /diagrams/{diagramId}/studio` and check `capabilities.studioSpriteBackdropInk`. The project has no Chart nodes or scripts. Score position tracks move **Coral**, **Jade** and **Cobalt** across a 960 × 540 Stage. They all use the same white **Lens** PNG in Cast with different sprite tints. The locked **Observatory** sprite stays behind all three.

1. Choose **Preview Stage → Play**. Where the lights overlap, Add Pin combines the colors and caps each channel at 255. Scrub to **Overlap** (frame 0) or **Cross** (frame 120) to see the overlap. At **Separate** (frame 60) and **Separate again** (frame 180) the centers move apart.
2. [Export frame 120](#export-a-stage-frame) with animation enabled and the Stage background included. Stop playback. Find the **Cobalt** ID in `project.sprites`.
3. With the latest `baseVersion`, send a [sprite update](#combine-a-sprite-with-its-backdrop) for **Cobalt** with `"changes":{"ink":{"kind":"add"}}`. Export the same frame at the new revision. A channel that exceeded 255 now wraps around. The two other sprites keep Add Pin.
4. To restore the original appearance, change **Cobalt** back to `{"kind":"addPin"}`. In Studio, select **Cobalt** and choose **Inspector → Sprite appearance → Ink → Add Pin**.

### Try Light trails

Create an editable freeform copy with `POST /diagrams` and `{"name":"Drawing with light","template":"studio-light-trails"}`. Read `GET /diagrams/{diagramId}/studio` and check `capabilities.studioSpriteTrails`. The 960 × 540 Stage uses Score animation and Moveable sprites. The project needs no Chart nodes or scripts.

1. [Start playback](#start-a-studio-run) at frame 0 with `durationSeconds: 60`. **Aurora** and **Ember** draw a pattern on the left. After 12 seconds Score waits on frame 360. Keep playback running while it waits.
2. Find **Light pen** in `project.sprites`. Drag it from (680, 410) into the drawing area on the right or [send primary pointer observations](#inspect-a-stage-pointer-event) to its UUID. Send `down` at (680, 410), `drag` through several points on the path, then `up` at the last point. Drag **Eraser** from (840, 410) across part of the path. Both sprites are Moveable. Only the pen leaves marks.
3. Pause and [export the observed run snapshot](#export-a-stage-frame). Compare it with a saved frame at position 360. The run snapshot includes the paths. The saved frame shows the lights at their current positions.
4. Choose **Verify replay** to check the captured motion, then **Reset** to clear the marks. To change which sprites draw, stop and [edit the Trails setting](#leave-a-sprite-trail) before starting a new run.

## Start a Studio run

Before reserving a worker, `POST /diagrams/{diagramId}/studio/runs` checks the saved source, full parameter set and known physics and Explore arguments for each enabled Studio v4 attachment. The total is limited to 500 across movies, scenes, frames, sprites and spans. Disabled attachments and older versions saved on a Studio target use no runtime slots. Approved native model Behaviors remain subject to the model host's rules.

Preflight errors return HTTP 422 with an indexed issue path under `diagram.settings.studio` in `behaviorInstances`, `castBehaviors`, `frameBehaviors`, `movieBehaviors` or `sceneBehaviors`. `STUDIO_BEHAVIOR_INVALID_SOURCE` identifies an invalid source or handler scope. `STUDIO_BEHAVIOR_INVALID_PARAMETERS` identifies a missing required value, invalid parameter or invalid known host argument. A direct host parameter points to `parameters.<name>`. An invalid source expression points to `definitionId`. Both codes include the source line and column. `STUDIO_BEHAVIOR_BINDING_LIMIT` identifies the first attachment beyond the run limit. A rejected request creates no live run. Valid sources still require exact local approval.

Known physics commands use the captured body definitions, including bodies that start absent in the chosen physics scenario. Known Explore control IDs and values are checked against the captured controls and their allowed values. Arguments derived from an event, local or property are checked when the handler runs. An invalid runtime argument pauses the capture with its source location. Player preparation and package loading apply the same static checks to the retained attachments. [Behavior fault details](#inspect-a-behavior-fault)

Read `baseVersion` from `GET /studio` before submitting a start. A stale version returns `409 VERSION_CONFLICT`. Studio validates the saved project, model, participating Behavior configuration, project name and Chart labels linked to Stage artwork before publishing a new run. If any captured input changes during an ordinary start, the request returns the same conflict code before the worker starts. Viewport changes and edits to Chart-only notes preserve the admitted capture and its starting revision. A competing start or live run for the same diagram returns `409 STUDIO_RUN_ACTIVE`, including when another tab owns the run. Stop an existing run in its owning tab before starting elsewhere. Retrying the same start with its reserved operation ID recovers the original result. [Operation receipts](MCP.md)

To start at a saved Score position, pass `start: {sceneId, frame}` or `start: {markerId}`. Select the model and physics starting conditions with `scenarioId` and `physicsScenarioId` independently. The new capture starts paused at simulation tick zero. Play runs the destination arrival and its cues. Reset returns to that position and those starting conditions.

`play` returns after the Worker accepts the command. A completed or failed run returns 409 and keeps its published snapshot and replay. Send `reset` followed by `play` to repeat that capture from its original opening. Studio's Score Play after **Completed** performs these two controls in one action. During a Score preview Play also returns 409 and preserves the published preview and its snapshot ID. Send `leave-preview` before Play to resume the same capture. Missing Play confirmation returns 504 after 10 seconds, and playback may have started. Check the original operation receipt and the current run before issuing a fresh command.

`pause` waits for the current simulation boundary to settle and returns the published paused run and `snapshotId`. Both clocks are frozen. An already completed or failed run returns its terminal state. A newer Play, Pause, Explain or Reset can interrupt a pending Pause with 409. Confirmation times out after 10 seconds with 504. The same retained operation ID returns the original response through either transport.

### Read a run paused in the local debugger

The author can stop a Studio v4 script on a line in **Window → Message → Debug**. Breakpoints apply to runs started in the editor. Runs started through REST or MCP, isolated trials and exported Players ignore them.

While the author inspects a statement, `GET /studio/runs/{runId}` shows `paused` and the last published movie state. The script may be inspecting a later frame or a new value that has yet to reach Stage. The first breakpoint can even leave `state.score.started` false. The snapshot omits the debugger's pause reason, breakpoints, call stack, watch expressions and results. A breakpoint does not create `state.behaviorFault`.

Only the editor offers **Continue** and script stepping. `step-forward` and `step-backward` move the Score. During the stop, Play, live inputs, preview changes, run replacement and replay verification return 409. `pause` leaves the stop intact. Authorized `reset` and `stop` discard the unfinished work. Stop skips exit handlers at a breakpoint.

Read the latest snapshot after the author continues. A watch update can change `snapshotId` while the movie tick stays fixed. Use the new ID for a captured trial or frame export. To inspect variables in a separate evaluation, [run a trial with showLocals and showGlobals](#inspect-variables-in-a-trial).

### Replace a Score preview

Check `capabilities.replacePreview` in `GET /studio`. Use **Read + write** to send `preview` with a position in the captured Score through the active run's controls. The response includes the published `state.preview.position` and `snapshotId` after the active simulation boundary settles. To replace the run, the position must also exist in the saved Score. Use that response's run ID and snapshot ID and read the current saved `baseVersion` from `GET /studio`. Use them in **POST** `/diagrams/{diagramId}/studio/runs`. This body starts at frame 17 of the specified saved scene.

```json
{
  "baseVersion": 8,
  "start": { "sceneId": "00000000-0000-4000-8000-000000000033", "frame": 17 },
  "replacePreview": {
    "runId": "00000000-0000-4000-8000-000000000066",
    "snapshotId": 4
  }
}
```

The browser keeps the old preview and its ownership until the new worker confirms the starting frame and the requested revision and authority are rechecked. Success returns 201 with the new run ID, `paused` status and tick zero. The previous run ID then returns 404. Send `play` to the new run to dispatch the destination arrival. To retry the same replacement without starting again, use the same retained operation ID and identical body through either transport. [Operation receipts](MCP.md)

A missing `baseVersion` returns 428. An invalid replacement object or missing exact scene and frame returns 422. A stale revision, wrong or changed preview, or another pending start returns 409. Changes to saved Studio or Stage content also return 409. Stop the captured run and preview a saved frame to use those edits. The browser reports 504 if its candidate worker fails to confirm the starting state before its startup deadline. A rejected candidate keeps the existing preview, subject to that run's own authority. Revoking bridge access also ends an existing API-owned run. The same saved-source review and Read + write checks apply as for Play.

`leave-preview` returns the published projection with live Score restored. A newer preview change can interrupt a pending one with 409. Both preview controls allow 10 seconds for confirmation. After a 504, check the current run and the original operation receipt before sending a fresh operation.

### Replace a Ready Score run

Check `capabilities.replaceReady` in `GET /studio` and enable **Read + write** in the connected browser. The current run must be paused with `state.score.started` set to `false`, no active preview or fault, and `state.pendingInputs` equal to zero. Read its `id`, `snapshotId` and `resetRevision` from `GET /studio/runs/{runId}` or the confirmed Reset response. Use these values with the current saved `baseVersion` from `GET /studio` in **POST** `/diagrams/{diagramId}/studio/runs`.

```json
{
  "baseVersion": 8,
  "start": { "markerId": "00000000-0000-4000-8000-000000000033" },
  "replaceReady": {
    "runId": "00000000-0000-4000-8000-000000000066",
    "snapshotId": 4,
    "resetRevision": 1
  }
}
```

Omit `start` to begin at frame zero of the first saved scene, or pass `start: {sceneId, frame}` for an exact position. A marker start uses its position in the saved revision and preserves the marker ID in the arrival trace on Play. The replacement reuses the run's seed, duration, model and physics scenarios, queue signals and native Behavior setting. The only request fields are `baseVersion`, `replaceReady` and the optional `start`. A zero `resetRevision` is valid for a run that has yet to reset.

The browser keeps the Ready run until the candidate confirms its paused start and the saved revision, old run boundary and bridge authority have been checked again. Success returns 201 with a new run at tick zero. The old run ID then returns 404. Send `play` to dispatch the destination arrival. Use an identical body and the same retained operation ID to recover the original response through either transport. [Operation receipts](MCP.md)

A missing `baseVersion` returns 428 and invalid fields return 422. A stale revision or run token, a queued input, or an earlier command still waiting for the worker returns 409. A newer control can interrupt preparation with 409. Missing candidate confirmation returns 504. Until publication succeeds, the existing run remains under its original authority.

## Inspect a sprite message

Use `capabilities.studioFunctions` to detect typed functions and collections. Trial `initialProperties` and `properties` and run `state.behaviors.instanceProperties[].values` may contain lists and text-keyed maps of up to 64 scalars of one type. Preserve array order and text keys. Supply only scalars as attachment parameters. [Language and limits](BEHAVIOR_LANGUAGE_CONTRACT.md#studio-version-4-functions-and-collections)

`GET /studio` advertises `capabilities.studioMessages`. Save an exact v4 source with `send "show-result" to sprite recipient after 1500 ticks` in a Studio handler. Declare `parameter recipient as text` with no default and set `parameters: {recipient: "<saved sprite UUID>"}` in its `behavior.binding.upsert` action. Attach an `on spriteMessage` source to the recipient. Review both sources in the connected browser before starting the capture. [Complete sender and recipient sources](BEHAVIOR_LANGUAGE_CONTRACT.md#studio-version-4-sprite-messages)

With `capabilities.studioMessageGroups`, use `to sprites [left, right]` and bind each parameter in the sender's attachment. Each occurrence schedules one delivery in source order. The group limit is 16. With `capabilities.studioMessagePayloads`, add `with 2` before an optional delay. [Sender and counter examples](../hugo/content/help/visual-nerve-script.md#send-a-value-to-several-sprites)

To test the receiver, add `"payload":{"type":"number","value":2}` to a saved `spriteMessage` trial event. A captured trial uses the original value unless you provide a complete replacement event. A trial of the sender returns separate `spriteSend` effects with the same payload. Inspect `message.payload` on both trace rows and `event.payload` on delivery. A name-only message omits the field. Payload tags are `number`, `decimal`, `text` and `boolean`. An event with a mismatched tag and value is invalid. If a valid event reaches code reading the wrong typed field, the handler fails at the read.

Removing a referenced recipient returns `422 STUDIO_SPRITE_IN_USE`. Retarget or remove the sender attachment first, including disabled attachments with saved recipients. Copies remap the recipient ID.

Play the run and trigger the sender's authored event. If the sender uses `on spriteActivated`, `sprite-activate` supplies the ordinary Stage input. A message due on the simulation clock can arrive while Score is held. Inspect the same run with `GET /studio/runs/{runId}`. In `state.behaviors.trace`, an optional `message` object records the name, recipient sprite UUID, sender sprite and binding IDs, sequence, send tick, due tick and outcome. Match rows by sequence. `queued` acknowledges scheduling. Delivery reports `handled`, `inactive`, `unhandled` or `faulted`. `beyond-horizon` means the due tick exceeds the captured run duration. Receiver events expose the name and sender IDs as typed v4 fields. Reset releases pending messages, and replay verifies them at the captured boundary.

### Create a vector in Cast

Read `GET /diagrams/{diagramId}/studio` and check `capabilities.studioVectorShapes`. With **Read + write**, send this batch to `POST /diagrams/{diagramId}/studio/commands/validate`, then `POST /diagrams/{diagramId}/studio/commands`. Use the latest `baseVersion` and fresh UUIDs. The same paths and batch work over REST and MCP.

```json
{
  "baseVersion": 7,
  "actions": [
    {
      "type": "cast.upsert",
      "member": {
        "id": "00000000-0000-4000-8000-000000000101",
        "name": "Pennant",
        "content": {
          "kind": "vector",
          "intrinsicSize": { "widthPx": 80, "heightPx": 60 },
          "regPoint": { "x": 0.1, "y": 0.5 },
          "paths": [
            {
              "closed": true,
              "vertices": [
                { "x": 8, "y": 8, "out": { "x": 10, "y": -8 } },
                { "x": 68, "y": 16, "in": { "x": -16, "y": 6 } },
                { "x": 8, "y": 42 }
              ]
            },
            {
              "closed": false,
              "vertices": [{ "x": 8, "y": 4 }, { "x": 8, "y": 56 }]
            }
          ],
          "fill": {
            "kind": "linear", "start": "#0A79B3", "end": "#ffffff",
            "angle": 22.5, "cycles": 2, "spread": 90.5, "offsetX": 5, "offsetY": -10
          },
          "stroke": "#1e3344",
          "strokeWidthPx": 1.5
        }
      }
    },
    {
      "type": "sprite.place",
      "spriteId": "00000000-0000-4000-8000-000000000102",
      "castId": "00000000-0000-4000-8000-000000000101",
      "position": { "xPx": 10, "yPx": 60 }
    },
    {
      "type": "sprite.place",
      "spriteId": "00000000-0000-4000-8000-000000000103",
      "castId": "00000000-0000-4000-8000-000000000101",
      "position": { "xPx": 170, "yPx": 60, "widthPx": 40, "heightPx": 30 },
      "pivot": { "x": 0.5, "y": 0.5 }
    }
  ]
}
```

The closed path draws the flag. Its first segment has control points (18, 0) and (52, 22) because the handles are relative to the vertices. The open path draws the pole with a stroke only. The first sprite inherits the 80 × 60 size and turns around the pole. The second is half size and turns around its center. For a timed placement, use [`sprite.placeAtPlayhead`](#place-artwork-at-the-score-playhead) with the scene, frame and a fresh span ID.

To change both sprites, read the saved member, set `fill.kind` to `"radial"` and send a new `cast.upsert` with that complete member and its original ID. To edit only one sprite's artwork, save a copy under a new ID and point that sprite's `changes.castId` to the copy in the same batch. Read back `project.cast` for the editable paths and [export a Stage frame](#export-a-stage-frame) to check the result. In a Studio v4 movie handler, `place sprite 1 from member "Pennant" at 95, 10 size 80, 60` places a third copy when the member name is unique. [Vector path and gradient limits](STUDIO_DEV_CONTRACT.md#vector-artwork)

### Reflect and skew a sprite

Read `GET /diagrams/{diagramId}/studio` and check `capabilities.studioSpriteTransforms`. Choose a visual member from `project.cast` and a fresh sprite UUID. Replace the sample IDs and `baseVersion` below. Use the same sprite UUID in both actions. Send the batch to `POST /diagrams/{diagramId}/studio/commands/validate` to check both actions without saving. If validation succeeds, send the same batch to `POST /diagrams/{diagramId}/studio/commands` to save it.

```json
{
  "baseVersion": 12,
  "actions": [
    {
      "type": "sprite.place",
      "castId": "00000000-0000-4000-8000-000000000001",
      "spriteId": "00000000-0000-4000-8000-000000000002",
      "position": { "xPx": 170, "yPx": 90, "widthPx": 80, "heightPx": 40 }
    },
    {
      "type": "sprite.update",
      "spriteId": "00000000-0000-4000-8000-000000000002",
      "changes": { "transform": { "flipH": true, "skewDeg": 30 } }
    }
  ]
}
```

The new sprite faces the other way and its top edge leans right. Its Cast original stays unchanged. For a timed placement, follow `sprite.placeAtPlayhead` with the same update. For an existing sprite, send only the update. A locked sprite requires `"locked": false` alongside `transform` in `changes`.

To add a vertical flip, send `{"flipV":true}` as the next `changes.transform`. This leaves the horizontal flip and skew unchanged. To reset all three, send `{"flipH":false,"flipV":false,"skewDeg":0}`. Use finite degrees from −21474836.48 through 21474836.47 for `skewDeg` and radians for `rotationRad`. At 90° the artwork becomes invisible. Use the sprite ID from `project.sprites` to change its skew again.

For one Film Loop placement, update the outer sprite. For a layer shared by every placement, edit the local sprite's `transform` and provide the complete `changes.source` in [`filmLoop.update`](#update-or-restore-a-film-loop). [Transform order and limits](STUDIO_DEV_CONTRACT.md#sprite-flips-and-skew)

### Move a sprite corner

Read `GET /diagrams/{diagramId}/studio` and check `capabilities.studioSpriteQuad`. Choose an unlocked sprite from `project.sprites`. Replace the sample sprite ID and revision, then send the batch to `POST /diagrams/{diagramId}/studio/commands/validate` and `POST /diagrams/{diagramId}/studio/commands`.

```json
{
  "baseVersion": 13,
  "actions": [
    {
      "type": "sprite.update",
      "spriteId": "00000000-0000-4000-8000-000000000002",
      "changes": {
        "transform": {
          "quad": [
            { "x": 0.25, "y": 0.25 },
            { "x": 1, "y": 0 },
            { "x": 1, "y": 1 },
            { "x": 0, "y": 1 }
          ]
        }
      }
    }
  ]
}
```

On an unrotated 200 × 200 sprite at its default orientation and scale, the top left moves 50 pixels right and 50 down. The top right, bottom right and bottom left keep their initial positions. On an already distorted sprite, read the saved `transform.quad` first and replace only the desired point in that array. Send all four destinations together. Their [local coordinates and order](STUDIO_DEV_CONTRACT.md#sprite-perspective) stay the same even if you flip or rotate the sprite.

To restore the rectangle, send `{"quad":null}` as `changes.transform` with the latest revision. This preserves flips, skew, rotation and the Cast original. In a [complete Film Loop source](#update-or-restore-a-film-loop), remove `quad` from the saved layer's transform to clear perspective for every placement of the loop.

### Leave a sprite trail

Open **Orbit lights** and read `GET /diagrams/{diagramId}/studio`. Check `capabilities.studioSpriteTrails` and find **Cobalt** in `project.sprites`. Substitute its sprite UUID and the current revision. Send this batch to `POST /diagrams/{diagramId}/studio/commands/validate` and then to `POST /diagrams/{diagramId}/studio/commands`.

```json
{
  "baseVersion": 12,
  "actions": [
    {
      "type": "sprite.update",
      "spriteId": "00000000-0000-4000-8000-000000000002",
      "changes": { "trails": true }
    }
  ]
}
```

Start playback at frame 0, then pause as the lights separate. Cobalt leaves a trail and keeps its Add Pin effect. [Export a Stage frame](#export-a-stage-frame) with the observed run ID and snapshot ID to include the marks. Compare it with a saved frame at the same Score position. Only the run has the motion history.

Use `"changes":{"trails":false}` with the latest revision to turn Trails off for future runs. To enable Trails on a new sprite, pass `"trails":true` directly on `sprite.place` or `sprite.placeAtPlayhead`. [Supported sprites, clearing and limits](STUDIO_DEV_CONTRACT.md#sprite-trails)

### Apply sprite ink

Read `GET /diagrams/{diagramId}/studio` and check `capabilities.studioSpriteInk`. Choose an unlocked PNG sprite in `project.sprites` and a second PNG member in `project.cast`. Replace the IDs and revision below. The mask takes the Cast member ID, which is distinct from its image asset ID.

```json
{
  "baseVersion": 14,
  "actions": [
    {
      "type": "sprite.update",
      "spriteId": "00000000-0000-4000-8000-000000000002",
      "changes": {
        "ink": { "kind": "mask", "castId": "00000000-0000-4000-8000-000000000003" }
      }
    }
  ]
}
```

Send the batch to `POST /diagrams/{diagramId}/studio/commands/validate`, then to `POST /diagrams/{diagramId}/studio/commands`. Export a saved Stage frame at the new revision. Black in the mask reveals the original, gray makes it translucent and white hides it. Clicks pass through fully hidden pixels.

Use the same `ink` object directly on `sprite.place` or `sprite.placeAtPlayhead`. To switch effects, replace the whole object. Try `{"kind":"backgroundTransparent","color":"#00ff00"}` for a green screen, `{"kind":"notCopy"}` for a color negative or `{"kind":"blend"}` with `changes.opacity` set to `0.5` for half opacity. Only Blend accepts other Cast types. Keep all exposures on static PNGs for the other effects.

Send `"changes":{"ink":null}` to clear Ink while keeping opacity. Setting `matte` to `true` clears Ink. Choosing Ink clears active Matte. Sending both together fails validation. [Pixel and hit-test rules](STUDIO_DEV_CONTRACT.md#sprite-ink)

### Change Ink colors

Check `capabilities.studioSpriteColorInk` in `GET /diagrams/{diagramId}/studio`. Choose a PNG sprite with an opaque `#808080` area and no tint. Replace the ID and revision. Send this batch through the same [validation and command routes](#apply-sprite-ink).

```json
{
  "baseVersion": 16,
  "actions": [
    {
      "type": "sprite.update",
      "spriteId": "00000000-0000-4000-8000-000000000002",
      "changes": {
        "ink": { "kind": "darken", "foreground": "#102030", "background": "#e0c0a0" },
        "opacity": 1
      }
    }
  ]
}
```

[Export a frame](#export-a-stage-frame) at the new revision. Sample inside the gray patch. At full opacity the patch becomes `#787068`. Submit the complete object again with `kind` set to `lighten` and the latest revision. This time the patch becomes `#9fbfdf`. To restore neutral colors while keeping the effect, send `"foreground":"#000000"` and `"background":"#ffffff"` alongside the kind. Both fields are required.

For a colored mask, replace `changes.ink` with `{"kind":"mask","castId":"00000000-0000-4000-8000-000000000003","colorMode":"rgb"}`. Use the UUID of another PNG in Cast. Send the mask again with just `kind` and `castId` to turn off tinting. Alpha and click targets stay the same. In Studio, toggle **Tint with mask colors**. [Channel formulas and examples](STUDIO_DEV_CONTRACT.md#color-ink)

### Combine a sprite with its backdrop

Check `capabilities.studioSpriteBackdropInk` in `GET /diagrams/{diagramId}/studio`. Use a PNG foreground with an opaque `#3c3c3c` area over an opaque `#d2d2d2` background. Choose a frame where both colors overlap without any tint or opacity animation. Replace the ID and revision in this batch.

```json
{
  "baseVersion": 15,
  "actions": [
    {
      "type": "sprite.update",
      "spriteId": "00000000-0000-4000-8000-000000000002",
      "changes": { "ink": { "kind": "addPin" }, "opacity": 1 }
    }
  ]
}
```

Validate and apply the batch as in [Apply sprite ink](#apply-sprite-ink). [Export that frame](#export-a-stage-frame) with `transparentBackground: false`. Inside the overlap, `addPin` limits 210 + 60 to 255, giving white. Repeat with the latest revision and `{"kind":"add"}`. Each channel wraps to 14 and the result is `#0e0e0e`. Try `{"kind":"reverse"}` for `#111111`. Set `opacity` alongside `ink`. The object inside `ink` accepts only `kind` for these [twelve backdrop modes](STUDIO_DEV_CONTRACT.md#backdrop-ink).

### Set a registration point

Check `capabilities.studioSpriteRegistration` in `GET /diagrams/{diagramId}/studio`. Each point has two finite numbers, `x` and `y`, measured as fractions of the original width and height. The top left is `{"x":0,"y":0}`, the center is `{"x":0.5,"y":0.5}` and the bottom right is `{"x":1,"y":1}`. Values from −8 through 9 inclusive allow rotation around a point outside the artwork.

For an image or vector, copy the saved Cast member whose `content.kind` is `"asset"` or `"vector"` and set `content.regPoint`. To place two copies with different fixed points, send these actions to `POST /diagrams/{diagramId}/studio/commands` with the current `baseVersion`. Use the saved Cast member for `member` and fresh sprite UUIDs for `first` and `second`.

```js
const actions = [
  {
    type: 'cast.upsert',
    member: { ...member, content: { ...member.content, regPoint: { x: 0, y: 0 } } },
  },
  {
    type: 'sprite.place', spriteId: first, castId: member.id,
    position: { xPx: 80, yPx: 70, widthPx: 40, heightPx: 20 },
  },
  {
    type: 'sprite.place', spriteId: second, castId: member.id,
    position: { xPx: 200, yPx: 90, widthPx: 40, heightPx: 20 },
    pivot: { x: 1, y: 0.5 },
  },
];
```

As the copies rotate or scale, the first image's top left stays at (100, 80) and the second image's right edge midpoint stays at (220, 100). Those are the saved transform centers, which `spriteLoc` reports for images. The artwork shifts to align the chosen point with that center. Use `spriteRect` to read the resulting bounds.

A sprite's `pivot` overrides the shared point. Clear it with `{ type: 'sprite.update', spriteId: second, changes: { pivot: null } }` to use the current Cast setting. Omitting `regPoint` from a full `cast.upsert` resets the shared point to the center. Replacing the original via `cast.image.replace` preserves it.

Other visual sprites accept `pivot` directly. They flip, skew, rotate and scale around the corresponding point on the unrotated box, and `spriteLoc` reports that point. Without a pivot, they rotate and scale around the center and `spriteLoc` reports the transformed top-left corner.

### Try a sprite hit test

Check `capabilities.studioSpriteHits`. Place a 60 × 60 ellipse and a 6 × 6 rectangle at the same top-left position. Enable **Matte** on both with `sprite.update` and `changes.matte: true`. Attach this Studio v4 script to the rectangle and set `parameters.target` to the ellipse's sprite UUID.

```text
parameter target as text
property touches as boolean = false
property fits as boolean = false
on spriteActivated
  set touches to intersects(event.spriteId, target)
  set fits to within(event.spriteId, target)
end
```

1. Review the saved source, [start playback](#start-a-studio-run) and [activate the rectangle](#activate-a-stage-sprite). Pause and read its handled `spriteActivated` row in `state.behaviors.trace`. Both reads share one `spriteHits` entry. The rectangle sits in the empty corner of the ellipse's box, so `intersects` and `within` are both false.
2. To simulate a box comparison, POST the following to `/diagrams/{diagramId}/studio/behavior-trials`. Supply the run ID, paused snapshot ID and trace index. Replace the first UUID with the rectangle's ID and the second with the ellipse's ID.

```json
{
  "source": {"kind":"captured","runId":"RUN_ID","snapshotId":1,"traceIndex":0},
  "spriteHits": [
    {
      "firstId": "00000000-0000-4000-8000-000000000001",
      "secondId": "00000000-0000-4000-8000-000000000002",
      "intersects": true,
      "within": true,
      "matte": false
    }
  ]
}
```

3. Expect `result.properties` to contain `{"touches":true,"fits":true}`. The run remains unchanged. Omit `spriteHits` to repeat the original observation. To make the box comparison live, disable Matte on either sprite and start a fresh run.

A saved-source trial requires the observed pairs used by its handler. Both trial types take up to 32 distinct ordered pairs. Provide all five fields per entry. A reversed pair requires its own row. The trial reads the booleans directly. Supplying `spriteGeometry` alone cannot reproduce a hit test. [Mask rules and validation](STUDIO_DEV_CONTRACT.md#sprite-hit-tests)

### Try a constrained drag

Check `capabilities.studioSpriteMotion` and `capabilities.studioPointerEvents`. Create a `studio-slider` copy, review the [two saved definitions](../hugo/content/help/visual-nerve-script.md#move-a-sprite-along-a-rail) in Studio and read the new sprite IDs and bindings. Start a run and play it. The Score waits on frame 0.

1. Send the [pointer input below](#inspect-a-stage-pointer-event) with the **Handle** ID, `phase` set to `down` and coordinates (250, 266). Then send `drag` at (460, 266) and `upOutside` there. Use the primary button.
2. Pause and read `state.behaviors.spritePosition`. Expect **Handle** at (384, 250) and **Sun** at (208, 32). The handle’s center stops at X 400. Each entry has `spriteId`, `spanId`, `instanceId`, `xPx`, `yPx` and an optional `constraintId`. These offsets can be fractional. The original transforms remain saved.
3. Find the handled drag row in `state.behaviors.trace`. POST the following to `/diagrams/{diagramId}/studio/behavior-trials` with that snapshot and row index. The default trial repeats the handler with its captured geometry.

```json
{
  "source": {
    "kind": "captured",
    "runId": "RUN_ID",
    "snapshotId": 1,
    "traceIndex": 0
  }
}
```

To try a shorter rail, add the following field at the top level, replacing the UUID with **Rail**. This drag only reads the rail. The proposed `setSpritePosition` should now give X 284. The trial reports the message request without running its receiver.

```json
{
  "spriteGeometry": [
    { "spriteId": "00000000-0000-4000-8000-000000000001", "x": 100, "y": 263,
      "left": 100, "right": 300, "top": 263, "bottom": 269 }
  ]
}
```

A saved-source trial uses the same field together with its complete event and `parameters` mapping each sprite parameter to a UUID. An explicit array replaces the whole captured set. Geometry readers accept `event.spriteId` alongside the 16 bound parameters. Supply up to 17 unique sprite UUIDs with all six integer coordinates in ±1,000,000 Stage pixels. The optional `channel` is an integer from 0 to 128. For a background hit, `spriteChannel(event.spriteId)` returns zero without a geometry sample. Left must not exceed right, and top must not exceed bottom. Invalid entries produce a `parameters` trial failure. A missing target fails when read. A successful result returns only geometry the handler actually read. [Position and constraint rules](BEHAVIOR_LANGUAGE_CONTRACT.md#stage-sprite-motion)

### Try editable text

Create a `studio-fields` copy, review **Digits only** on **Postal code** and grant execution in Studio. Check `capabilities.studioEditableFields` and start playback. Find the Postal code sprite in the project. Substitute its ID for the example UUID in both requests. If you later cut a selection, include the last displayed `state.behaviors.fields.revision` as `observedRevision` on the cut. Refresh and reselect after a 409. Check the value after delivery in case a more recent edit or a handler canceled the removal. Use `visual_nerve_request` to POST each object separately to `/diagrams/{diagramId}/studio/runs/{runId}/controls`.

```json
{
  "kind": "stage-field", "action": "focus",
  "spriteId": "00000000-0000-4000-8000-000000000033", "start": 0, "end": 0
}
```

```json
{
  "kind": "stage-field", "action": "insert",
  "spriteId": "00000000-0000-4000-8000-000000000033", "input": "paste", "text": "12A3"
}
```

Read the run after the accepted tick. The Postal code entry in `state.behaviors.fields.values` has text `123` and both offsets equal to 3. Try `select` with start 1 and end 3, then insert `4`. Expect `14` and an unchanged City field. Use `blur` with both offsets at 2 to release focus. A [captured trial](../API.md) of the last `spriteKey` up event shows the accepted text. Pause and verify replay. Reset restores both empty fields. Text can appear in the run and its trace, so use sample data.

### Paste a formatted value

Check `capabilities.studioRichPaste`. Start the [Parcel label example](#try-editable-text) with **Digits only** approved. Focus the empty Postal code field. Replace the sample sprite ID below and POST this control to the running movie.

```json
{
  "kind": "stage-field", "action": "insert",
  "spriteId": "00000000-0000-4000-8000-000000000033", "input": "paste", "text": "12A3",
  "runs": [
    { "start": 0, "end": 1, "fontWeight": "bold" },
    { "start": 2, "end": 3, "fontStyle": "italic" },
    { "start": 3, "end": 4, "color": "#156655", "link": "Details" }
  ]
}
```

Read the field in `state.behaviors.fields.values` after delivery. **Digits only** rejects the italic `A`. You should see `123`, with the first digit bold, the second in the field’s base style and the third green with the internal link `Details`. The last range now starts at 2 and ends at 3. Paste `4` without `runs` to inherit the last digit’s color and link. Pause and replay to verify the result.

Only `insert` with `input: "paste"` accepts `runs`. Use 1–64 ordered, non-overlapping [text ranges](../API.md) within the pasted text. Count UTF-16 units from zero, exclude the end and keep surrogate pairs together. The paste limit is 64 units. Uncovered text uses the field’s base style without a link. Invalid ranges, raw HTML or RTF fields and a default rich paste exceeding 16,384 units or 128 ranges in the destination return 422. The script can still change the result during delivery.

### Control clipboard commands

Check `capabilities.studioEditShortCuts` on a fresh **Parcel label** copy. Add this movie script in Cast and approve it and **Digits only** before playing. Enter now switches cut, copy and paste on or off for both fields. Tab still moves focus.

```text
on primaryKey
  if event.phase == "down" and event.code == "Enter" then
    if editShortCutsEnabled() then
      set editShortCutsEnabled to false
    else
      set editShortCutsEnabled to true
    end if
  else
    pass
  end if
end
```

Send each control through `visual_nerve_request` to `POST /diagrams/{diagramId}/studio/runs/{runId}/controls`. Replace `<City ID>` with the City sprite UUID. Check the run after each accepted tick.

1. Confirm `state.behaviors.editShortCutsEnabled` is true. Use the [focus and paste controls](#try-editable-text) on City with `"input":"paste","text":"Oslo"`. Select the first two letters with `{"kind":"stage-field","action":"select","spriteId":"<City ID>","start":0,"end":2}`.
2. Send `{"kind":"stage-key","spriteId":"<City ID>","phase":"down","key":"Enter","code":"Enter","shift":false,"ctrl":false,"alt":false,"meta":false,"repeat":false}`, then repeat with `"phase":"up"`. Confirm the flag is false.
3. Repeat the paste and try `{"kind":"stage-field","action":"cut","spriteId":"<City ID>","start":0,"end":2}`. Both return 409. City still reads `Oslo` with the same selection. An `insert` with `"input":"composition","text":"Ö"` replaces the selection, giving `Ölo`. Ordinary typing and selection still work.
4. Send Enter down and up again. Paste and cut are available on both fields. Pause and try the second Enter down event in a captured trial. Its `result.editShortCutsEnabled` is false at handler entry and the proposed `setEditShortCutsEnabled` effect has `enabled: true`. Override the trial with top-level `editShortCutsEnabled: true` to reverse the decision without changing the run.
5. Verify replay, then reset. The switch starts enabled again. Neither replay nor the bridge reads or writes the system clipboard. Only send sample text, as permitted run readers can see it.

### Try a styled selection

When `capabilities.studioTextRuns` is true, create a `studio-headline` copy, review **Swap word** on **Headline**, allow execution and play it. Read the run through `visual_nerve_request`. In `state.behaviors.fields.values`, find the sprite whose text is `A quiet morning`. Its initial selection is 2–7. Read `style` for the base and `runs` for the selected word's color, weight and slant.

Send two `stage-key` observations to the run controls for that sprite. Use `key` and `code` both set to `Enter`, with `repeat`, `shift`, `ctrl`, `alt` and `meta` false. Send phase `down` then `up`. Read the run after delivery. Expect `A bright morning` with offsets 2–8. The final word's run now starts at 9. Pause and submit a captured trial of the `spriteKey` down handler. It proposes `setSelectedText` and `setFieldSelection`. The trial's sample still contains `quiet`. Override its start to zero and keep the original style and runs to check the mixed weight. The running film remains unchanged. Verify replay and reset.

### Inspect script tempo

Read `capabilities.studioScoreTransport` and try [Control the playhead from Cast](../hugo/content/help/visual-nerve-script.md#control-the-playhead-from-cast). With playback running, check `state.score.held` and `state.score.scriptTempoFps`. Activate **Next** and confirm one `step-forward` arrival while held. Activate **Play** and **Faster**. The first increase changes 12 fps to 18 fps. Activate **Score** and verify that the optional override disappears.

Pause, select the captured `spriteActivated` handler for **Faster** and run a behavior trial. Its `frameTempo` sample is 12. Override it with 7.5 to get a proposed `puppetTempo` effect with `fps` of 13.5. The live snapshot stays unchanged. Override `authoredFrameTempo` to simulate the result of reading the rate after `puppetTempo 0` in the same handler. Use `tempo.upsert` only for changes to saved points.

### Inspect scripted media

Read `capabilities.studioMediaTransport`. Use the [video and soundtrack example](../hugo/content/help/visual-nerve-script.md#play-a-video-and-queue-a-soundtrack) and allow its reviewed sources. During Play, look for a held Score at frame zero. Find the video by `spriteId` in `state.behaviors.media.videos`. A seek to 180 goes to three seconds even at 24 fps. Use `timeSeconds` for the fractional position.

Find channel 1 in `state.behaviors.media.sounds`. Match `castId` to **Theme** and the first queued ID to **Outro**. Pause with the scripted button. Read the same position again, then resume. Muting the channel changes its output while the logical position continues. Browser permission and monitor gain are local to the viewing device.

Pause the run before comparing snapshots. Select a handled activation and request a captured trial. Compare its typed effects with the handler source and confirm that the live position and queue remain unchanged. Replay reproduces the logical media state.

### Direct to Stage

**One vector placement.** Check `capabilities.studioVectorDirectToStage`. In a command batch with a fresh `baseVersion`, use `sprite.update` with the placement’s `spriteId` and `changes: {"directToStage":true}`. For `sprite.place` and `sprite.placeAtPlayhead`, supply `directToStage` directly on the action. Validate, apply and read back both sprites. The other placement and their shared Cast member should be unchanged. Set the value to false to restore normal compositing. Omit the field for non-vector sprites.

[During Play](../hugo/content/help/visual-nerve-script.md#bring-one-wing-to-the-front), look up `state.behaviors.spriteDirectToStage` by `spriteId`. Use the override’s boolean `enabled` if present, otherwise the saved flag or false. Live channels carry the current value in `state.behaviors.runtimeSprites[].directToStage` (absent means false). For a trial from a trace, the host supplies `spriteDirectToStageSamples`. A sampled channel includes the source member or script vector name so a replacement can be distinguished from a move. Trials leave the live run unchanged.

**All placements of a video or animated GIF.** Check `capabilities.studioDirectToStage` and the current `baseVersion` on a fresh Studio read. Use the complete saved member in a `cast.upsert` batch, changing only `member.content.directToStage` to `true`. Preserve its ID, original asset or GIF frames, cues, track choices and other fields. Validate at `POST /studio/commands/validate` before applying the same batch to `POST /studio/commands`. Read back the member. Use a boolean on a video or animated GIF only. Audio and other member types reject this property, including `false`.

[During Play](../hugo/content/help/visual-nerve-script.md#switch-a-movie-between-layers), a handler can change the layer for all placements of the named member. Read `state.behaviors.directToStage` by `castId`. Each override includes `enabled`, which can be false even when the saved choice is true. If absent, use the saved value or false. A captured trial uses the observed `directToStageSamples` from its trace. The host supplies these samples. Trials return proposed effects and leave the live picture unchanged. Verify replay after the switch.

### Switch video tracks

The editor can [extract embedded soundtracks and captions](../hugo/content/help/studio-templates.md#choose-audio-and-captions-for-a-video). A `cast.media.import` request saves the original video intact. Read the current Cast member before editing. Include any extracted tracks with their saved names, audio asset IDs and text cues. Select by Studio track number in saved order. Stream IDs in an MP4 or WebM do not identify Studio tracks.

Check `capabilities.studioVideoTracks` on a fresh `GET /studio` with **Read + write** access. [Import a video and a narration](#import-and-place-cast-audio-and-video). Use a video at least six seconds long. Read the Cast member IDs and the original asset IDs separately. The video member owns the selection. Its narration track references the audio **asset** ID.

1. For a new video without cue points or added tracks, substitute the saved IDs, name and current version in this batch. If the member already has `cuePoints` or `tracks`, include those too. Validate at `POST /studio/commands/validate`, then send the same batch to `POST /studio/commands`.

```json
{
  "baseVersion": 7,
  "actions": [
    {
      "type": "cast.upsert",
      "member": {
        "id": "<video Cast UUID>",
        "name": "Ferry",
        "content": {
          "kind": "media",
          "assetId": "<video asset UUID>",
          "tracks": [
            {"kind": "audio", "name": "Svenska", "assetId": "<audio asset UUID>"},
            {"kind": "text", "name": "English", "cues": [
              {"startMs": 0, "endMs": 2500, "text": "Leaving the harbor"},
              {"startMs": 2500, "endMs": 6000, "text": "Next stop\nThe lighthouse"}
            ]}
          ],
          "audioTrack": 2,
          "textTrack": 0
        }
      }
    }
  ]
}
```

2. Place the video on a Score channel for at least six seconds. Start and play a run. Use the new video **sprite** UUID for live controls. Send each of the following objects separately through `visual_nerve_request` to `POST /diagrams/{diagramId}/studio/runs/{runId}/controls`.

```json
{"kind":"stage-track","spriteId":"<video sprite UUID>","track":3,"enabled":true}
{"kind":"stage-track","spriteId":"<video sprite UUID>","track":4,"enabled":true}
```

3. Check `acceptedActivationTick` on the responses. Read `state.behaviors.media.tracks` on the run. The matching `spriteId` now has `audioTrack: 3` and `textTrack: 4`. Its source position continues to advance. Other placements keep their own selections. The second caption starts at exactly 2,500 ms. A shorter narration becomes silent at its end. A longer one stops with the video.
4. Send track 1 with `enabled: false` to freeze the picture. Read `frozenTimeMs`. Sound and captions follow the source clock. Enable track 1 to catch up. Enable 2 to restore the original soundtrack, including silence if the video has no embedded sound. Disable 4 to hide the captions. Pause and verify replay.
5. Try [a scripted switch](../hugo/content/help/visual-nerve-script.md#switch-narration-and-subtitles). Inspect `state.behaviors.trace[].mediaTrackSamples` at handler entry. A captured trial reads those samples. You cannot override them. Use `trackText(screen, 4)` to read the current caption even when hidden.

**Saved limits.** Added tracks occupy 3 through 18 in array order. Use distinct trimmed names up to 80 UTF-16 units. Each text track holds 1–1,000 non-overlapping plain text cues. Source times are whole milliseconds, with the start included and the end excluded. Use 1–512 UTF-16 units per cue and LF for line breaks. Keep every cue inside the video. A saved selection of 0 means off. To turn a track off during playback, send its actual number with `enabled: false`. Review every original and caption before exporting the member, including tracks that are off.

**Check errors.** An unknown track or a track on a non-video sprite returns 422. Switching requires a running, active placement. A paused or inactive video returns 409. Tracks 1 and 2 work even when the video has no attached tracks or scripts.

### Inspect media ranges

Read `capabilities.studioMediaRanges`. Use the [two-second video and sound example](../hugo/content/help/visual-nerve-script.md#play-part-of-a-recording). After reviewing and allowing the saved source, start playback and inspect `state.behaviors.media` while Score holds the first frame.

1. Match the video by `spriteId`. Expect `startTime` of 60 and `stopTime` of 180. During the first 4,500 ticks channel 1 has `startTimeMs` of 1000 and `endTimeMs` of 2500. Its `queue` contains the same Cast ID as the current sound. Its `queueRanges` is `[{"endTimeMs":500}]`.
2. At 4,500 ticks the same WAV restarts from zero. The channel revision changes, the queue empties and `queueRanges` disappears. The current `endTimeMs` is now 500. At 6,000 ticks both entries report `ended`. The video reads `timeSeconds` of 3 and the sound reads 0.5. Both positions refer to the original recording.
3. Pause and try the captured `movieStarted` handler. Check the `time` values on `setMovieStartTime` and `setMovieStopTime` and the millisecond endpoints on `playSound` and `queueSound`. Compare the [source ranges](STUDIO_DEV_CONTRACT.md#media-source-ranges) before and after replay.

### Wait for input or a timer

When a frame waits for a signal or Stage input with no timer or media deadline on that frame, the suggested run lasts at least 60 seconds. An explicit `durationSeconds` takes precedence, followed by the simulation model's default duration. Switching off the Cues track removes these waits from the calculation.

A title card can stay on screen until the viewer responds or five seconds pass. With `capabilities.studioInputWaits`, create two cues on the same frame. Give each a different UUID. Replace `baseVersion` and both copies of `sceneId` with values from `GET /diagrams/{diagramId}/studio`. Use a scene with at least two frames and an empty opening frame on the Cues track.

```json
{
  "baseVersion": 12,
  "actions": [
    {
      "type": "cue.upsert",
      "cue": {
        "id": "efae8b1c-dd91-44b5-b12a-9629f14386d3",
        "sceneId": "142bcdd2-91d2-406a-99db-9862ef4a6cd4",
        "frame": 0,
        "action": {"kind": "waitInput"}
      }
    },
    {
      "type": "cue.upsert",
      "cue": {
        "id": "0a174039-1b9f-45a9-a19b-0c5d8870d092",
        "sceneId": "142bcdd2-91d2-406a-99db-9862ef4a6cd4",
        "frame": 0,
        "action": {"kind": "waitTime", "durationMs": 5000}
      }
    }
  ]
}
```

1. Validate the batch at `POST /diagrams/{diagramId}/studio/commands/validate`, then send it to `POST /diagrams/{diagramId}/studio/commands`. Start a new run at the saved revision. Keep the **Cues** effect enabled and allow enough run time to reach the timeout.
2. Choose Play. Read `GET /diagrams/{diagramId}/studio/runs/{runId}`. Both `state.score.inputWait` and `state.score.timeWait` show the cue UUID, arrival ordinal, start tick and any destination marker. The timer's `untilTick` is 15,000 ticks after `fromTick` in this example. There are 3,000 run ticks per second.
3. Before the deadline, send `{"kind":"wait-input","device":"key","arrivalOrdinal":1,"resetRevision":0}` to `POST /diagrams/{diagramId}/studio/runs/{runId}/controls`. Replace the numbers with `state.score.inputWait.arrivalOrdinal` and the top-level `resetRevision` from the same response. Use `pointer` for a click. This command resolves a wait without sending a script keystroke or pointer event.
4. Inspect `state.trace` for a `waitInput` row with the device, `outcome: "matched"` and the input cue's UUID. Send `{"kind":"reset"}`, wait for the new `resetRevision`, then send `{"kind":"play"}` and let the scene run without responding. This time a `timeReady` row identifies the timer cue.

Omitting `device` in the saved `waitInput` cue accepts either input. Set it to `pointer` or `key` to restrict the cue. A timer requires an integer `durationMs` from 1 through 3,600,000. Add `markerId` to either action for an immediate jump on release. The trace then shows an arrival via `input` or `time`, with `cueId` and `markerId`. Without a destination, normal frame timing resumes after release and any pending [palette change](#time-a-palette-change-between-frames) unless Hold is active.

A frame can have one input wait, one timer, one [media wait](#wait-for-score-media) and [signal waits](#send-a-score-signal). The first release cancels the other cue waits on that visit. On the same tick, queued inputs run first, then media completion, then the timer. Hold lets the timer advance. Pause freezes it. The bridge can queue a response during Pause for processing after Play.

A missing guard, invalid device, invalid duration or duplicate wait of the same kind at that frame returns 422. A pending Reset or changed revision returns 409 before queuing. A valid input for a stale visit or a different device records `outcome: "ignored"` and leaves the current wait intact. The journal in `state.inputs` keeps the device and ordinal for replay. The reset revision is checked at dispatch only.

### Wait for Score media

Use `capabilities.studioMediaWaits` for a Score cue that holds the playhead while one placed sound or video continues at normal speed. It works without a script. For a sound played by a VNS command or custom handler effects, see [Inspect media cue points](#inspect-media-cue-points).

1. [Import and place a WAV](#import-and-place-cast-audio-and-video) in a scene of at least 90 frames. For this example use a four-second recording, `firstFrame: 0`, `endFrame: 90` and `offsetFrames: 15`. The placement starts 500 ms into the recording.
2. Use [`cast.upsert`](#inspect-media-cue-points) to save a cue point at 1200 ms in the original WAV. Read the updated `baseVersion` and the clip's `id` and `sceneId` from `GET /studio`.
3. Supply the actual revision and IDs in this batch. Use a fresh UUID for the new Score cue. Validate at `POST /studio/commands/validate` and commit to `POST /studio/commands` with a reserved operation ID.

```json
{
  "baseVersion": 8,
  "actions": [
    {
      "type": "cue.upsert",
      "cue": {
        "id": "72764516-f76e-42d7-81ca-ec6af39d0236",
        "sceneId": "254178ca-7c27-4403-a151-3a7be7459b0a",
        "frame": 0,
        "action": {
          "kind": "waitMedia",
          "target": "audio",
          "targetId": "9e41b120-1832-4414-9a5d-fad0392e844e",
          "cuePointMs": 1200
        }
      }
    }
  ]
}
```

For `target: "audio"`, choose the UUID of an entry in `project.audioClips`. For `target: "video"`, choose a video span's UUID in `project.spans`. The placement must be playing in the same scene at the cue frame. The first frame is inclusive and the end frame is exclusive. A frame accepts one media wait. Edit or remove the wait before removing its placement.

| Fields on the saved action | When Score continues |
| --- | --- |
| `cuePointMs` | At this saved Cast point, given in whole milliseconds from the start of the original recording. Choose a point at or after the frame's source position and before the trimmed end. |
| `nextCue: true` | At the first Cast point at or after the current source position, falling back to the trimmed end when none remains. |
| Neither field | At the trimmed end, limited by the duration of the original. |

Choose only one of `cuePointMs` and `nextCue` on a saved action. Omit `nextCue` when unused. Add a `markerId` for a jump when the media reaches its target. A separate [signal wait](#send-a-score-signal) on the same frame lets a viewer continue earlier. Whichever releases first clears the other cue waits for that visit.

Start a fresh run and inspect `state.score.mediaWait`. Identify this visit by `cueId` and `arrivalOrdinal`. The snapshot includes `target`, `targetId`, `castId` and any destination `markerId`. A resolved `nextCue: true` can appear alongside the chosen `cuePointMs`.

- `fromTick` and `untilTick` are the start and deadline on the run clock. `sourceTick` and `targetTick` are positions in the original recording. Both clocks count 3,000 ticks per second. In the example the source advances from 1,500 to 3,600 ticks. Score waits 2,100 ticks (700 ms). A point already reached releases on the next tick.
- At completion, `state.trace` records `kind: "mediaReady"` with `cueId`, `target`, `targetId`, `castId` and `timeMs` rounded to the nearest source millisecond. A cue point also supplies `cuePointMs`. A marker jump adds an arrival with `via: "media"`, `cueId` and `markerId`.
- During ordinary continuation, `state.score.mediaOffsets` records the accumulated `extraTicks` for each `target` and `targetId` so playback resumes without rewinding. Direct jumps clear the offsets. A VNS video command aimed at a span reserved for a Score media wait reports a conflict in the Behavior trace. Other spans and sound channels operate independently.

### Inspect media cue points

Read `GET /studio` and check `capabilities.studioMediaCues`. Start with a scene that lasts several seconds and [import a WAV](#import-and-place-cast-audio-and-video) longer than 1.2 seconds. Give it the unique Cast name **Theme**. Find the member in `project.cast` and its original in `project.mediaAssets` by `content.assetId`.

Use the current revision, member UUID and asset UUID in this batch. Validate it at `POST /studio/commands/validate` and commit it at `POST /studio/commands` with a reserved operation ID.

```json
{
  "baseVersion": 7,
  "actions": [
    {
      "type": "cast.upsert",
      "member": {
        "id": "6dd258e6-e5d7-4486-aac1-1b7a2787e9fd",
        "name": "Theme",
        "content": {
          "kind": "media",
          "assetId": "0cb33c81-b159-49ee-9cfc-2252b6765be0",
          "cuePoints": [
            {"name": "", "timeMs": 0},
            {"name": "Release", "timeMs": 1200}
          ]
        }
      }
    }
  ]
}
```

Each member can have up to 256 cue points. Both fields are required. Use whole source milliseconds from 0 through 604800000 in strictly increasing order, each less than the original's `durationMs`. Names can be empty or trimmed Unicode text up to 80 UTF-16 units. Exclude control characters and unpaired surrogates. Send the full list on each edit. An empty list clears the cues.

On the opening frame, use `cue.upsert` to save a Score cue with `action: {"kind":"wait","signal":"release"}`. Attach this [movie script](#attach-a-movie-or-scene-script).

```text
on movieStarted
  play sound 1 member "Theme"
end
```

Save a second VNS 4 definition with scope `cast` and use `behavior.binding.upsert` with `target: {"castId":"6dd258e6-e5d7-4486-aac1-1b7a2787e9fd"}`, substituting the WAV member's actual ID. The sound needs no sprite.

```text
on castCuePassed
  if event.cuePointName == "Release" then
    signal score "release"
  end if
end
```

Enable both bindings, review and allow their sources in Studio, and start a fresh run. The playhead waits while the sound plays. At the second cue, check `state.behaviors.trace[].event` for `cuePointNumber: 2`, `cuePointName: "Release"` and `timeMs: 1200`. The signal clears the matching entry in `state.score.waits`. Pause and [try the captured handler](#try-a-studio-behavior-handler). The trial proposes a `signalScore` effect with `signal: "release"` and leaves the live playhead alone.

Only playback under explicit VNS 4 media commands emits these events. An audio clip placed on Score or a video following its authored span alone emits none. Delivery visits the following scopes in order, skipping missing handlers. Use `pass` to forward a handled event or `stopEvent` to end delivery immediately.

| Scope | Cue reached | Playback ended |
| --- | --- | --- |
| Sprite or active span, video only | `spriteCuePassed` | `spriteMediaEnded` |
| Cast member | `castCuePassed` | `castMediaEnded` |
| Current frame | `frameCuePassed` | `frameMediaEnded` |
| Movie | `cuePassed` | `mediaEnded` |

Trace events and explicit trials carry `kind`, `sceneId`, `frame`, `tick`, `arrivalOrdinal`, `castId`, `mediaKind`, `channel`, `timeMs`, `spriteId`, `spanId` and `bodyId`.

- For `audio`, supply a sound channel from 1 through 8 and empty strings for `spriteId`, `spanId` and `bodyId`.
- For `video`, supply the sprite ID and the channel's one-based position in the scene, or zero for an untimed sprite. Use empty strings for an absent span or body.
- `timeMs` is the position in the original recording. Cue events alone also require `cuePointNumber` (one-based in the full list) and `cuePointName`, including `""` for unnamed cues.

Playback ranges include the start and exclude the end. Seeking past a cue skips it. A looping sound repeats the cues in its range without ending. When a queue advances, the outgoing sound's end precedes any cue at the next sound's starting position.

### Read Cast cues and playback positions

Check `capabilities.studioMediaCueReads` in `GET /studio`. The [Theme example](#inspect-media-cue-points) has an unnamed cue at 0 ms and a second cue named **Release** at 1200 ms. Replace its Cast handler with this VNS 4 script and start a fresh run.

```text
on castCuePassed
  local names as list of text = cuePointNames("Theme")
  local times as list of number = cuePointTimes("Theme")
  local current as number = mostRecentCuePoint(1)
  if current == cuePointCount("Theme") and isPastCuePoint(1, "Release") == 1 then
    if at(names, current) == "Release" and at(times, current) == 1200 then
      signal score "release"
    end if
  end if
end
```

- Use the exact unique Cast name as a text literal. `cuePointCount("Theme")` returns 2. `cuePointNames("Theme")` returns `["", "Release"]` and `cuePointTimes("Theme")` returns `[0, 1200]`. Each list holds up to 64 entries. Set an optional one-based first index, for example `cuePointTimes("Theme", 65)` for the second page. A page beyond the last point is empty.
- For a script sound channel from 1 through 8 or a video sprite UUID, `mostRecentCuePoint(target)` returns the one-based ordinal of the last cue at or before the source position, or zero. `isPastCuePoint(target, 2)` returns 1 when the second cue has been reached and 0 otherwise. A text argument counts all matching names through that position. Repeated names count separately. Seeking and looping change the position without accumulating visits.
- At **Release**, inspect the handler's row in `state.behaviors.trace`. Its `mediaCuePositions` contains the Cast ID, `channel: 1` and `timeMs: 1200`. A video sample has `spriteId` in place of `channel`. These are positions at handler entry for the targets the script queried. An empty array records that none of the queried targets had a position.
- [Try the captured handler](#try-a-studio-behavior-handler) after playback has advanced. The trial uses the recorded samples automatically. Leave `mediaCuePositions` out of the request. A fresh trial can read the position of its supplied media event. Other targets have no playback and return zero.

### Inspect a stereo fade

Read `capabilities.studioSoundMix`. Try [Pan and fade a sound](../hugo/content/help/visual-nerve-script.md#pan-and-fade-a-sound). Activate **Fade in** while Theme plays and find channel 1 in `state.behaviors.media.sounds`.

1. At the start, `pan` is −100 and `pendingPan` is 0. Read the channel by number, regardless of its array index.
2. After 3,000 ticks the volume is 0.4. At 6,000 ticks it reaches 0.8, the pan returns to the center and both `pendingPan` and `fade` disappear. If a sample lands between those points, interpolate using `state.tick` and the [fade endpoints](STUDIO_DEV_CONTRACT.md#channel-pan-and-fades).
3. Pause the run. A captured trial of **Fade in** returns `setSoundVolume`, `setSoundPan`, `fadeInSound` with `durationMs: 2000` and a second `setSoundPan`. It leaves the paused mix untouched. Replay restores the same positions and levels.

### Inspect a repeating frame

Read `capabilities.studioFrameNavigation`. Run the [title and animation example](../hugo/content/help/visual-nerve-script.md#wait-for-a-click-and-loop-an-animation). Check `state.trace` for repeated `frame` arrivals on 10 with increasing ticks. Activate the button and look for frame 15, then a `marker-loop` arrival back at 15 after frame 50. The marker ID identifies the loop point. If no earlier or current marker exists in the scene, expect frame 0 and no marker ID.

Pause and try a captured `frameExited` trace row. The trial reports `gotoScoreFrame` with `frame`, `loopScoreMarker` without a destination, or `gotoScoreMarker` with the bound marker ID. It leaves the live playhead alone. Use a single forward step on the paused title to reach frame 11.

### Inspect sequence playback

1. Read `capabilities.studioPlaySequences` from the Studio document. In Studio, review and allow the two sprite scripts in [Call a sequence and return](../hugo/content/help/visual-nerve-script.md#call-a-sequence-and-return). For a stable page, use a waiting cue at the destination.
2. Start the run, send the `play` transport control, then [activate the help sprite](#activate-a-stage-sprite). Check `state.trace` for an arrival with `via: "play"`, the destination marker ID and the accepted tick. Expect `state.score.sequenceDepth` to be 1.
3. Pause and submit a captured trial of that activation. The proposed effect is `playScoreMarker`. Verify replay and resume. Activate the return sprite. Expect an arrival with `via: "return"` and the original frame. With no remaining returns, `sequenceDepth` is absent. A captured trial of the Back button proposes `playDone`. Neither trial changes the live stack.

For a handler with more work after a call, check `capabilities.studioPlayContinuations` and use the [two-stop example](../hugo/content/help/visual-nerve-script.md#run-two-stops-from-one-button). The first Continue returns from the tower, draws one stamp and enters the lens scene. The pending depth remains 1. The next Continue returns to the opening scene with two stamps and no pending return. Verify replay at both stops.

When an entry in `state.behaviors.trace` has `resumedFromLine`, the line identifies the call that suspended this handler. Send a captured trial of that entry. Expect `source.resumedFromLine` and `result.suspendedAtLine` at the first call reached from handler entry. A trial uses fresh local values and cannot advance the live tour.

### Try Night mix

Create a freeform copy with `POST /diagrams` and `{"name":"Stereo session","template":"studio-night-mix"}`. Open **Cast → Behaviors** in the connected Studio workspace. Review **Tape start** and **Mix** and allow each saved source. Read the updated document and start a run with its current version.

1. Play the run. The two eight-second WAV originals loop while Score stays at frame 0. Read channels 1 and 2 in `state.behaviors.media.sounds`. Each has volume 0.6. Their initial pan positions are −100 and 100.
2. Find the sprite binding whose `choice` parameter is `Bells`. Send a `sprite-activate` control for that sprite. Activate **Swap** before the two-second crossfade finishes. Read `pendingPan` on each channel. After 6,000 ticks channel 1 has volume 0 on the right and channel 2 has volume 1 on the left.
3. Activate **Both** and listen for both instruments again. Pause and replay. Compare the mix and the script-created reel sprites. For shorter examples see [Inspect a stereo fade](#inspect-a-stereo-fade).

### Try Color keys

Create the freeform keyboard through `visual_nerve_request` with **Read + write**.

```json
{
  "method": "POST",
  "path": "/diagrams",
  "data": { "name": "My keyboard", "template": "studio-keyboard" }
}
```

1. Read `GET /diagrams/{diagramId}/studio`. Match each audio member’s `content.assetId` to `project.mediaAssets[].id`. Both Ogg recordings use the same MIME type.
2. In Studio, open **Window → Code**, choose **Movie** and select **Play keys** under **Saved Behavior**. Review and allow the script. Start playback with **Preview Stage → Play**. The `on startMovie` handler draws the keyboard and starts the four notes in the order shown below.
3. Focus Stage and press a number key or click the corresponding colored spot. Inspect `state.behaviors.media.sounds` to match the playing `castId` to its Cast member.

| Key | Note | Original | MIME |
| --- | --- | --- | --- |
| 1 | A4 | MP3 | `audio/mpeg` |
| 2 | C♯5 | Ogg Vorbis | `audio/ogg` |
| 3 | E5 | Ogg Opus | `audio/ogg` |
| 4 | A5 | FLAC | `audio/flac` |

For a [keyboard observation](#try-simultaneous-keys) during Play, check that `state.behaviors.keyTargets` includes the Stage background (`""`). Send the following body to `POST /diagrams/{diagramId}/studio/runs/{runId}/controls`. Send the same observation with `phase` set to `up` to release the key.

```json
{
  "kind": "stage-key", "spriteId": "",
  "phase": "down", "key": "3", "code": "Digit3", "repeat": false,
  "shift": false, "ctrl": false, "alt": false, "meta": false
}
```

### Try Coast postcards

Create a project with `POST /diagrams` and `{"name":"Two ports","template":"studio-postcards"}`. In Studio, review and allow **Turn card** under **Window → Code → Cast → Visit headland**. Both Cast attachments share this source. Their required text parameter `target` stores a distinct marker ID.

1. Read `GET /diagrams/{diagramId}/studio` and check `capabilities.studioPointerEvents`. Match the **Visit headland** sprite's `castId` to its entry in `project.castBehaviors`. Resolve `parameters.target` in `project.markers`.
2. Start a 60-second run with the saved revision and play it. Send the [pointer observation](#inspect-a-stage-pointer-event) for this sprite at (530, 340). Set `phase` to `upOutside` to stay in **Harbour**. Send a new observation with `phase` set to `up` and `button` set to `primary`. The caller supplies the hit outcome. Only the release input is needed for this script.
3. Find the `goto` arrival with that marker ID at `acceptedActivationTick` in `state.trace`. Use the **Visit harbour** sprite for the return. After pausing, a [captured trial](#try-a-studio-behavior-handler) of the handled `castPointer` event proposes the same `gotoScoreMarker` effect. The live Score stays put.

### Try Print desk

Send `POST /diagrams` with `{"name":"Print desk","template":"studio-print-desk"}`. The copy has type `freeform` and zero chart nodes. Read `GET /diagrams/{diagramId}/studio` and check `capabilities.studioFieldFormats`.

1. Open the copy in Studio. Review and allow **Masthead** in Movie Behaviors and **Print controls** on **HTML proof**. Both proofs share that sprite script. Choose **Preview Stage** and **Play**. The `on startMovie` handler draws a sun and waves beside the newspaper title.
2. Click **HTML proof**. The script uses `fieldHTML` to copy “A quiet harbour” from **Draft**, including the styled words and internal `Harbour` link.
3. Replace “quiet” with “busy” in **Draft** and click **RTF proof**. It receives the revised headline through `fieldRTF`. **HTML proof** still shows “A quiet harbour”. Both proofs are read-only. Click either one again to refresh it.
4. Match `state.behaviors.fields.values` in the run to the three sprite IDs. Compare `text`, `style` and `runs`. The two entries in `project.behaviorInstances` point to the same `parameters.draft` sprite ID. Only **RTF proof** has `parameters.useRTF` set to true.

### Try HTML and RTF in a field

Check `capabilities.studioFieldFormats` and save this VNS 4 sprite script on a field. An isolated trial lets you compare the three writes without changing the field.

```text
on spriteActivated
  set fieldHTML of sprite to "<b>Ready</b>"
  set fieldHTML of sprite to fieldHTML(event.spriteId)
  set fieldRTF of sprite to fieldRTF(event.spriteId)
end
```

POST this [saved trial](#try-a-studio-behavior-handler) to `/diagrams/{diagramId}/studio/behavior-trials`. Replace the version, definition ID, scene ID and both occurrences of the sprite ID.

```json
{
  "source": {
    "kind": "saved", "scope": "sprite", "baseVersion": 1,
    "definitionId": "00000000-0000-4000-8000-000000000011"
  },
  "event": {
    "kind": "spriteActivated", "input": "keyboard",
    "sceneId": "00000000-0000-4000-8000-000000000022",
    "spriteId": "00000000-0000-4000-8000-000000000033",
    "spanId": "", "frame": 0, "tick": 0, "arrivalOrdinal": 1
  },
  "fields": {
    "focus": "score",
    "values": [{
      "spriteId": "00000000-0000-4000-8000-000000000033",
      "text": "Go 🪐\n", "start": 0, "end": 2,
      "runs": [{ "start": 0, "end": 2, "fontWeight": "bold", "link": "Details" }]
    }]
  }
}
```

Inspect `result.effects`. The first `setFieldText` proposes `Ready` in bold over offsets 0–5. Both readers use the entire field at handler entry. Their two effects preserve the emoji, final line break and bold `Go` with its internal `Details` link. Plain replacements omit `runs`.

The readers include explicit base character styles in the exported ranges and round fractional font sizes to whole pixels. A formatted string can use up to 16,384 UTF-16 units, including markup and escapes. Too much data or an unrepresentable conversion gives a diagnostic. These script operations have no clipboard access. Use [structured paste](#paste-a-formatted-value) for live run controls.

### Probe a text link

In a trial, `charPosToLoc(id, n)` returns the rounded lower left corner of character `n` before scrolling. Compare it with the corresponding entry in `layout.glyphs`. For the opposite direction, `locToCharPos` looks for the nearest visible character inside the field.

Check `capabilities.studioTextPoints`. Attach the [fixed-point script](../hugo/content/help/visual-nerve-script.md#find-a-link-at-a-fixed-point) to a 160 × 40 text sprite at (40, 40) with the centered 20 px label **Go now**. Select the full label in Cast, enter `Details` in **Link name** and save. Ordinary text and editable fields both work. Review the script, allow it and choose **Play**.

1. Wait for `state.behaviors.fields.observeTextPoints` and `scrollMeasured: true` for this sprite. Read its [accepted layout](#scroll-a-stage-field). Ordinary text sprites measured for these queries appear in `fields.pointOnlyIds`. Each `layout.glyphs` group contains a zero-based UTF-16 offset and a rectangle in unscrolled local pixels. The edge order is left, top, right, bottom. Measure to 1/64 pixel, including padding. Supply `layout.box` with the border-box width and height followed by client left, top, width and height.
2. Send `{"kind":"sprite-activate","spriteId":"<sprite ID>"}` to the run controls. Pause and [try the captured handler](#try-a-studio-behavior-handler) on the handled `spriteActivated` row. Inspect the entry layout and `stageQuad` in `fields.values`. No pointer event is needed.
3. For a reproducible trial, pass the following `fields` object beside `source`, replacing the sprite ID. Here the local point (80, 20) and Stage point (120, 60) both hit **n**.

```json
{
  "focus": "score",
  "values": [{
    "spriteId": "00000000-0000-4000-8000-000000000033",
    "text": "Go now", "start": 0, "end": 0, "editable": false,
    "runs": [{"start": 0, "end": 6, "link": "Details"}],
    "scrollTop": 0,
    "layout": {
      "lineTops": [0], "height": 24, "maxTop": 0, "lastLineHeight": 24,
      "box": [160, 40, 0, 0, 160, 40],
      "glyphs": [
        0,50,8,60,32, 1,60,8,70,32, 2,70,8,78,32,
        3,78,8,88,32, 4,88,8,98,32, 5,98,8,110,32
      ]
    },
    "stageQuad": [40,40,200,40,200,80,40,80]
  }]
}
```

Expect `nearest: 4`, `hit: 4` and `target: "Details"` with a `highlightSprite` effect. Move the four Stage corners six pixels right by changing `stageQuad` to `[46,40,206,40,206,80,46,80]`. The Stage point now hits the linked space, so `hit` becomes −1 while `target` and `nearest` stay the same. Remove `runs` and the highlight disappears. The name has no automatic action.

### Try the Proof sheet

Create a freeform copy with `POST /diagrams` and `{"name":"Copy desk","template":"studio-proof"}`. Read `GET /diagrams/{diagramId}/studio` and check `capabilities.studioSpriteEditability`. Find **Draft** and **Proof** in `project.sprites`. They share the **Title** Cast member. Draft inherits `editable: true`, while Proof has a saved `editable: false` override. Review **Proof controls** in Studio, allow execution and start playback.

Use `visual_nerve_request` to POST each input to `/diagrams/{diagramId}/studio/runs/{runId}/controls`, substituting the saved sprite IDs. Read `state.behaviors.fields` after each accepted tick.

1. Both fields start with `Morning tide`. A `stage-field` focus request on Proof returns 409. Send `{"kind":"sprite-activate","spriteId":"<Proof ID>"}` to run the activation script. It enables Proof and focuses it. An omitted `editable` in a field value means true.
2. Send `{"kind":"stage-key","spriteId":"<Proof ID>","phase":"down","key":"Enter","code":"Enter","repeat":false,"shift":false,"ctrl":false,"alt":false,"meta":false}`. Proof becomes read-only, Draft stays editable and focus returns to `score`. Focus loss clears the held key.
3. Activate Proof again. Repeat the Enter request with `shift: true`. Both fields now have `editable: false`. Reset restores the two saved modes.

A captured trial of the first Enter handler proposes `setSpriteEditable`. Shift+Enter proposes `setMemberEditable`. Both effects identify the event sprite by `spriteId` and include `editable`, `line` and `column`. The latter resolves the shared member from that sprite. Use `fieldEditable(id)` to read the effective boolean at handler entry. [Field lifetime and replay](STUDIO_DEV_CONTRACT.md#editable-stage-fields) · [VNS commands](BEHAVIOR_LANGUAGE_CONTRACT.md#editable-text)

### Try simultaneous keys

Check `capabilities.studioKeyboardEvents`. Attach the [two-key script](../hugo/content/help/visual-nerve-script.md#use-the-keyboard-on-stage) to a rectangle, review it and enable it. Play the run, then read `state.behaviors.keyTargets`. Use an exact sprite ID in that list. An empty string represents the Stage background when it is listening.

Send this observation with `visual_nerve_request` and POST to `/diagrams/{diagramId}/studio/runs/{runId}/controls`. Replace the UUID with the rectangle's ID.

```json
{
  "kind": "stage-key", "spriteId": "00000000-0000-4000-8000-000000000033",
  "phase": "down", "key": "a", "code": "KeyA", "repeat": false,
  "shift": false, "ctrl": false, "alt": false, "meta": false
}
```

1. Check `acceptedActivationTick` and the matching entry in `state.inputs`. Send a second down with key `b` and code `KeyB`. Use a new operation ID for each distinct observation. Set `repeat` to true only for an additional down of a held code.
2. Release A by sending its original observation with `phase` set to `up`. Read `state.behaviors.keyboard`. Expect `{"heldCodes":["KeyB"],"lastKey":"b","lastCode":"KeyB"}` and 80% opacity. Release B to restore full opacity.
3. For focus loss during a press, use `phase: "cancel"` with empty strings for `spriteId`, `key` and `code` and false for each flag. Cancel releases every code. Only Stage-level handlers receive this event.
4. Pause and [try the captured release](#try-a-studio-behavior-handler) for A. The trace row retains its own `keyboard` snapshot. To simulate a B release before A, add `"keyboard": {"heldCodes":[],"lastKey":"b","lastCode":"KeyB"}` at the top level. Expect proposed opacity 100 instead of 80. The live run stays unchanged.

An explicit snapshot describes the state after the event. Give up to 32 unique physical codes and both last values, using empty strings before a press. A down must be held and match the last pair. A released code must be absent. A cancel leaves no held codes. A saved trial without a snapshot infers a standalone press or release from its key event and otherwise starts empty.

Malformed observations and unknown targets return 422. A paused run, a stale active target, a duplicate initial press, an orphan release or repeat, an empty cancellation or insufficient journal capacity returns 409. [Keyboard timing and privacy](STUDIO_DEV_CONTRACT.md#stage-keyboard-input)

### Try classic keyboard handlers

Check `capabilities.studioLingoKeyHandlers`, `capabilities.studioLingoKeys` and `capabilities.studioMessageOutput`. Save this Studio v4 movie script. Each press appends a D to the route. Each release appends a U.

```text
property route as text = ""
on keyDown
  route = route & "D"
  if the shiftDown then put "Shift"
  put the controlDown
  put the commandDown
  put the optionDown
  put the key
end keyDown
on keyUp
  route = route & "U"
  put "Released"
  put the shiftDown
end keyUp
```

In a [saved handler trial](#try-a-studio-behavior-handler) with `scope: "movie"`, add this event alongside `source`. Omit `keyboard` to use the standalone press.

```json
{
  "event": {
    "kind": "movieKey", "sceneId": "opening", "frame": 0, "arrivalOrdinal": 1, "tick": 60,
    "spriteId": "", "castId": "", "spanId": "", "bodyId": "",
    "phase": "down", "key": "A", "code": "KeyA", "repeat": false,
    "shift": true, "ctrl": false, "alt": false, "meta": false
  }
}
```

The `text` values in `result.output` are `Shift`, `false`, `false`, `false` and `A`. Change `event.phase` to `up` and expect `Released`, `true`. Each trial starts from the saved initial properties, so `result.properties.route` is `D` on the press and `U` on the release.

To compare platforms, restore `phase: "down"`, set both `event.ctrl` and `event.alt` to true and include this snapshot alongside `event`.

```json
{"keyboard":{"heldCodes":["KeyA"],"lastKey":"A","lastCode":"KeyA","commandModifier":"ctrl"}}
```

Expect `Shift`, `true`, `true`, `true`, `A`. Change only `keyboard.commandModifier` to `"meta"`. The third value becomes `false` because `event.meta` is false. Without an override, `the commandDown` reads Meta on Apple platforms and Control elsewhere. [Modifier rules](STUDIO_DEV_CONTRACT.md#stage-keyboard-input)

In a live run, allow the script and send [Stage key observations](#try-simultaneous-keys) to the background. Press A, repeat it once, release it and press it again. Send a global cancel. The movie's entry in `state.behaviors.instanceProperties` shows `DDUD` for `values.route`. Cancel clears the held keys without calling either handler.

### Compare a character with a physical key

Check `capabilities.studioLingoKeys`. Save this Studio v4 movie script. For a [saved handler trial](#try-a-studio-behavior-handler), include the event and keyboard snapshot below alongside the source selector. The second key delivers `q` at the physical position named `KeyA`.

```text
on movieKey
  put the key
  put the keyCode
  put keyPressed(0)
  put keyPressed("KeyA")
  put keyPressed("a")
  put keyPressed("b")
end
```

```json
{
  "event": {
    "kind": "movieKey", "sceneId": "opening", "frame": 0, "arrivalOrdinal": 2, "tick": 60,
    "spriteId": "", "castId": "", "spanId": "", "bodyId": "",
    "phase": "down", "key": "q", "code": "KeyA", "repeat": false,
    "shift": false, "ctrl": false, "alt": false, "meta": false
  },
  "keyboard": {
    "heldCodes": ["KeyB", "KeyA"], "heldKeys": ["b", "q"],
    "lastKey": "q", "lastCode": "KeyA"
  }
}
```

Expect `q`, `0`, `true`, `true`, `false` and `true` in order. Change `event.phase` to `up` and remove the second entry from both arrays. Leave `lastKey` and `lastCode` unchanged. The two physical checks now return `false`. The latest character and numeric code stay the same. `the keyPressed` and `keyPressed()` also return `q`.

The two arrays must agree in size and order when `heldKeys` is present. If `lastCode` is still held, its delivered value must equal `lastKey`. Try omitting `heldKeys` after the release. The physical code `KeyB` is still held, but the character test for `b` returns `false` because the snapshot only supplies the character for `KeyA`. Recheck on the next event to observe changes. A loop inside one handler always reads the same snapshot.

### Navigate with the arrow keys

Check `capabilities.studioKeyNavigation`, `capabilities.studioLingoKeys` and `capabilities.studioLingoBranches`. Save this Studio v4 movie script. Give the scene at least 31 frames and a marker at frame 30. Bind `target` to the marker UUID.

```text
parameter target as text
on movieKey
  if event.phase = "down" and not event.repeat then
    case (the keyCode) of
      123: go to frame 0
      124: go to frame 15
      125: go to the frame
      126: go loop
      36: go to marker target
    end case
  end if
end
```

In a [saved handler trial](#try-a-studio-behavior-handler) with `scope: "movie"`, add these fields alongside `source`. Replace the marker UUID with your own. The event describes the new press. The script reads `the keyCode` from the supplied keyboard snapshot.

```json
{
  "parameters": { "target": "00000000-0000-4000-8000-000000000030" },
  "event": {
    "kind": "movieKey", "sceneId": "opening", "frame": 7, "arrivalOrdinal": 2, "tick": 60,
    "spriteId": "", "castId": "", "spanId": "", "bodyId": "",
    "phase": "down", "key": "ArrowRight", "code": "ArrowRight", "repeat": false,
    "shift": false, "ctrl": false, "alt": false, "meta": false
  },
  "keyboard": { "heldCodes": ["ArrowRight"], "lastKey": "ArrowRight", "lastCode": "ArrowRight" }
}
```

Check `result.effects`. Replace every occurrence of `ArrowRight` with another key in the table for each trial. A repeated press or release produces no jump.

| Key | Director code | Trial effect |
| --- | --- | --- |
| `ArrowRight` | 124 | `gotoScoreFrame` with frame 15 |
| `ArrowLeft` | 123 | `gotoScoreFrame` with frame 0 |
| `ArrowDown` | 125 | `gotoScoreFrame` with frame 7 |
| `ArrowUp` | 126 | `loopScoreMarker` |
| `Enter` | 36 | `gotoScoreMarker` with the bound marker ID |

For live playback, set Score waits at frames 0, 15 and 30 and allow the script in Studio. During Play send [Stage key observations](#try-simultaneous-keys) with an empty `spriteId` for the Stage background. Press and release ArrowRight, then Enter. Look for a `frame` arrival at 15 and a `goto` arrival at 30 in `state.trace`. Pause and send `{"kind":"replay"}` to the run controls to verify the jumps.

### Inspect a Stage pointer event

1. Check `capabilities.studioPointerEvents`. Attach the [pointer release example](../hugo/content/help/visual-nerve-script.md#respond-to-a-pointer-on-stage) to a visible rectangle, review it and enable it.
2. Start playback. Read `state.behaviors.pointerTargets` and `state.behaviors.pointerPhases`. Replace the sample ID below with the captured sprite ID. A target list containing `""` also accepts the background, addressed with an empty `spriteId`.
3. Send this observation to `/diagrams/{diagramId}/studio/runs/{runId}/controls` with `visual_nerve_request` and POST. The coordinates represent a position on Stage. The caller supplies the target, as it would for a captured drag outside the sprite.

```json
{
  "kind": "stage-pointer",
  "spriteId": "00000000-0000-4000-8000-000000000033",
  "phase": "down",
  "pointerType": "mouse",
  "button": "primary",
  "x": 40,
  "y": 30,
  "shift": false,
  "ctrl": false,
  "alt": false,
  "meta": false
}
```

4. Match `acceptedActivationTick` with `state.inputs[].tick` and the handled `spritePointer` row in `state.behaviors.trace`. The opacity should be 55%. Change `phase` to `upOutside` and send a new operation with the same sprite ID. The rectangle turns orange and returns to 100% opacity. Reusing an operation ID only retries the original input.
5. Pause and use the handled trace index, run ID and current snapshot ID for a captured Behavior trial. Change the phase to `up` in the complete event to try the green release. The trial leaves the running project's colors unchanged.

A 409 can also indicate a [journal reservation](STUDIO_DEV_CONTRACT.md#stage-pointer-input). Check the recorded count and pending inputs before retrying. Movement sampling stops at 3,840 inputs. At 4,032 only release and cancellation phases remain. From 4,064 the remaining 32 slots are reserved for other controls.

For explicit trials include `sceneId`, `frame`, `arrivalOrdinal`, `tick`, the four IDs (`spriteId`, `castId`, `spanId`, `bodyId`) and all pointer fields. Use empty strings for inapplicable IDs and zeros for all three text indices when the pointer missed text. [Event order, positions and text hits](STUDIO_DEV_CONTRACT.md#stage-pointer-input)

### Scroll a Stage field

Check `capabilities.studioFieldScroll`. Create a text sprite with enough text to overflow and a long line that wraps. Attach this VNS 4 Behavior to the sprite, review it and enable it. Choose **Play**.

```text
property previous as number = 0
on spritePointer
  if event.phase == "up" then
    set previous to scrollTop(event.spriteId)
    if event.x == 25 then
      scrollByLine event.spriteId, 1
    end if
    if event.x == 50 then
      scrollByPage event.spriteId, 1
    end if
    if event.x == 75 then
      set scrollTop of event.spriteId to 7
    end if
  end if
end
```

1. Check `state.behaviors.observeFieldScroll` and find the sprite at index `i` in `state.behaviors.fields.values`. Wait for `scrollMeasured: true`. Read `state.behaviors.fields.scrollLayouts[i]` and find the `state.inputs` entry whose `sequence` matches that number. Inspect its `intent.layout`. This points to the accepted `stage-field-scroll` measurement even if a newer one is pending. The array appears after the first accepted layout and uses zero for unmeasured fields. The browser reports a position for each visual line, including soft wraps and blank lines. The `mouseLine()` reader counts hard lines.
2. Send the [Stage pointer control](#inspect-a-stage-pointer-event) with this sprite ID, `phase` set to `up` and `x` set to 25, 50 and 75 in successive operations. Read `scrollTop` after each release. The first moves one rendered line, the next moves a page and the last sets the offset to seven local CSS pixels. Try a negative line or page count to move back. All three commands stop at the field's edges.
3. To record a manual scroll, POST the following control to `/diagrams/{diagramId}/studio/runs/{runId}/controls` with `visual_nerve_request`. Replace the ID and copy `observedRevision` from `state.behaviors.fields.revision` and `scrollRevision` from the sprite's current field value. Pick a `top` no greater than the measured `maxTop`.

```json
{
  "kind": "stage-field-scroll",
  "spriteId": "00000000-0000-4000-8000-000000000033",
  "top": 20,
  "observedRevision": 3,
  "scrollRevision": 1
}
```

4. Pause and run a captured trial on the last handled release. The `previous` property holds the entry offset, and the proposed `setScrollTop` effect has `amount: 7`. To compare a different starting offset, supply a complete `fields` sample with `scrollTop` changed beside `source`. Replay uses the recorded measurements and offsets. Reset starts at zero.

For a controlled test, include `"layout":{"lineTops":[0,20,40,60,80,100,120],"height":60,"maxTop":80}` with `top: 0` for a seven-line field. One line then one page moves to 20 then 80. The browser normally supplies measurements on first display and after reflow. Commands issued before the first measurement wait for it. A new layout, invalidation or applied script command advances `scrollRevision`. A manual scroll keeps this revision and omits the line array.

Use integers from 0 through 8,000,000 for scroll offsets, line tops and heights, with a positive visible height. The line offsets start at zero, increase strictly and end below `maxTop + height`. Include at most the field's UTF-16 length plus one entry, up to 16,385. Invalid measurements return 422. If the field changed or the initial layout is missing, a 409 means you should reread the state and measure again. A run can record 2,097,152 numbers across `lineTops` and [`glyphs`](#probe-a-text-link) combined. Each glyph uses five slots. Reset to record more layouts after reaching this limit.

### Measure visual lines

Check `capabilities.studioFieldMetrics`. Attach this VNS 4 Behavior to a text sprite with several lines. Review it, enable it and choose **Play**. These readers enable `state.behaviors.observeFieldScroll` even when the script never scrolls.

```text
property rowsSeen as number = 0
property pagePixels as number = 0
property finalHeight as number = 0
property secondTop as number = 0
property rowAtTop as number = 0
on spritePointer
  if event.phase == "up" then
    set rowsSeen to lineCount(event.spriteId)
    set pagePixels to pageHeight(event.spriteId)
    set finalHeight to lineHeight(event.spriteId, rowsSeen)
    set secondTop to linePosToLocV(event.spriteId, 2)
    set rowAtTop to locVToLinePos(event.spriteId, secondTop)
  end if
end
```

1. Wait for the [accepted field layout](#scroll-a-stage-field). Send a [pointer release](#inspect-a-stage-pointer-event) with `phase: "up"` and the field sprite ID. Check `state.behaviors.instanceProperties`. The page height excludes padding. Lines start at one and include soft wraps. The second line starts at `lineTops[1]` and converting that position back gives 2, regardless of `scrollTop`.
2. Pause and run a captured trial on the handled `spritePointer` release. Compare `fields.values[].layout` in the trace and the trial result. Both describe the text at handler entry. The live field snapshot links to the accepted input through `scrollLayouts`.
3. For an explicit comparison, copy the trial's `fields` beside `source`, keep the same sprite ID and use `"layout":{"lineTops":[0,12,24],"height":20,"maxTop":22,"lastLineHeight":18}` with `scrollTop: 17`. Expect `rowsSeen` 3, `pagePixels` 20, `finalHeight` 18, `secondTop` 12 and `rowAtTop` 2. A layout with `scrollMeasured: false`, an offset above `maxTop` or more rows than the text's UTF-16 length plus one gives a `parameters` diagnostic at `fields`.

Line numbers and positions take integers from −8,000,000 through 8,000,000. Missing measurements or positions outside the text give −1 for `linePosToLocV` and zero for the other readers. Use a positive `lastLineHeight` up to 8,000,000. For an older layout without it, an overflowing field gives `height + maxTop` minus the last line top. A field with `maxTop: 0` leaves that height unknown, so `lineHeight` returns zero for its last row.

### Select field text under the pointer

Check `capabilities.studioTextHits`. Create two editable text sprites containing `A,red pen` and `B|blue ball`. Add this movie script in **Window > Code > Movie**, review it and allow execution. Choose **Play**.

```text
on moviePointer
  if event.phase == "down" and mouseChar() > 0 then
    select mouseItem
    if itemDelimiter() == "," then
      set itemDelimiter to "|"
    end if
  end if
end
```

1. Read `state.behaviors.fields`. Use the [Stage pointer control](#inspect-a-stage-pointer-event) above with the first sprite ID and the Stage coordinates of the **p** in **pen**. Add `"charIndex":7,"wordIndex":2,"lineIndex":1` and set `observedRevision` to the current `fields.revision`. On `down` the script selects **red pen** at offsets 2 through 9, end exclusive. It then changes `state.behaviors.itemDelimiter` from a comma to `|`. Send `up` at the same position.
2. Repeat on the **b** in **ball** in the second field using `"charIndex":8,"wordIndex":2,"lineIndex":1`. The selection covers **blue ball** at offsets 2 through 11. Inspect `state.behaviors.inputState` and the matching `fields.values` entry. If the field text changed since sampling, 409 means you need to read it and measure again. A mismatched index or a revision on a miss returns 422.
3. Pause and run a captured trial on the second handled `moviePointer` down event. Check the entry `itemDelimiter` and the proposed `setFieldSelection` effect. Repeat with `"itemDelimiter":","` beside `source`. The trial now selects the entire second field and proposes `setItemDelimiter` with `delimiter: "|"`. Replay uses the original hits and delimiter. Reset restores the comma.

For a different unit, try `select mouseChar`, `select mouseWord`, `select mouseLine`, `select mouseParagraph` or `select mouseField`. The readers `mouseChar()`, `mouseWord()`, `mouseLine()` and `mouseItem()` count from one and return zero on a miss. Count UTF-16 units from the start of the field for characters, whitespace-separated words for words and explicit breaks for lines. Omit the indices and revision when no character is hit. Use a single Unicode scalar for an item delimiter. Tab is the only allowed control character.

### Try Constellation

1. Create a freeform copy with `POST /diagrams` and `{"name":"My stars","template":"studio-constellation"}`. Read `GET /diagrams/{diagramId}/studio` and check `capabilities.studioPrimaryScripts`.
2. Review and approve **Starlight** in **Window > Code > Movie**. Choose **Play** in **Night sky**. The `startMovie` handler creates runtime sprites.
3. Inspect `state.behaviors.primaryScripts` for `mouseDownScript: "plot"`, `mouseUpScript: "light"` and `keyUpScript: "reset"`. Click six places on the sky. The stars stay connected and further clicks add no stars.
4. Click **Restart** or press **R**. The script clears the drawing, discards pending Stage input with `flushInputEvents()` and lets you draw again.

### Switch primary input scripts

Check `capabilities.studioPrimaryScripts`. Review and enable this movie Behavior before starting a run. It handles the first pointer press and first key release independently. Each callback disconnects itself and forwards its event.

```text
on startMovie
  set mouseDownScript to "first press"
  set keyUpScript to "first release"
end

on primaryPointer "first press"
  set mouseDownScript to ""
  pass
end

on primaryKey "first release"
  set keyUpScript to ""
  flushInputEvents()
  pass
end
```

1. Choose **Play** and inspect `state.behaviors.primaryScripts`. Look for `mouseDownScript: "first press"` and `keyUpScript: "first release"`. The two other slots keep the [default names](STUDIO_DEV_CONTRACT.md#primary-input-scripts).
2. Send a [pointer press](#inspect-a-stage-pointer-event) to the background using `spriteId: ""`. Send the matching release. Only `mouseDownScript` becomes empty.
3. Send [key down and up](#try-simultaneous-keys) using `spriteId: ""` for both. Pause. Now `keyUpScript` is also empty. A `flushed: true` journal row identifies an input already waiting when the handler ran. When sending one request at a time there may be no waiting inputs.
4. [Try the captured handler](#try-a-studio-behavior-handler) from the `primaryKey` row with `event.handler: "first release"`. Expect `setPrimaryScript` with `slot: "keyUpScript"` and `handler: ""`, then `flushInputEvents`. The trial leaves live assignments and input history untouched. Use **Verify replay** to compare the original run.

For a saved trial, supply `handler` in the event when selecting a named callback. For the default handler omit that field. Use the empty string in the assignment command to disconnect a slot.

### Compare the pointer hit and the press

Check `capabilities.studioInputState`. Place two rectangles A and B on Stage. Attach the following Behavior to A, review it and enable it. Start playback with **Hold Score**.

```text
property hit as text = ""
property eventAge as number = 0
on spritePointer
  if event.phase == "upOutside" then
    set hit to mouseSprite()
    set eventAge to lastEventTicks()
    if mouseUp() and clickOn() == event.spriteId and mouseInside() then
      set opacity of sprite to 79
    end if
  end if
end
```

1. Check that `state.behaviors.observePointer` and `observeKeyActivity` are true. Use the [pointer control](#inspect-a-stage-pointer-event) above with A's UUID as `spriteId`. Send `down` at A, then `drag` at B. Keep `button: "primary"` and A as the recipient throughout. Add `"inside":true` and `"hitSpriteId":"<B UUID>"` to the drag.
2. Send `{"kind":"stage-activity","input":"keyboard"}` to the same controls endpoint. Then repeat the drag control with phase `upOutside`. Use a fresh operation ID for each observation.
3. Pause. Inspect the handled release row in `state.behaviors.trace`. Its `event.spriteId` and `inputState.clickSpriteId` identify A. Its `inputState.spriteId` identifies B. The held button is now `none`. The three absolute ticks in `inputState` match the accepted press, drag and keyboard ticks. The script's `eventAge` is the release tick minus the keyboard tick.
4. [Try the captured row](#try-a-studio-behavior-handler) to reproduce the opacity change on A. Then send the same trial with a copy of the row's entire `inputState` beside `source`. Change `inside` to false and set `spriteId` and `castId` in that copy to empty strings. The trial now returns an empty `hit` and no opacity effect. It leaves the original press, recorded inputs and live Stage intact.

### Inspect a run clock

1. Check `capabilities.studioTimers`. Attach the [movie and sprite scripts](../hugo/content/help/visual-nerve-script.md#dim-a-sprite-after-a-delay). Set the movie binding's `parameters.artwork` to the captured sprite UUID. Review and enable the scripts in Studio.
2. Start playback. The script runs during **Hold Score**. Read the movie's `state.behaviors.timers` and `state.behaviors.inactivity`, or choose **Window → Behavior diagnostics → Timers**. The first `pulse` is due at tick 750. It changes its interval to 500 ms. The `dim` callback runs at tick 1500 and sets the recipient's opacity to 35 percent.
3. Post `{"kind":"stage-activity","input":"keyboard"}` or `{"kind":"stage-activity","input":"pointer"}` to the live run's controls while that input is tracked. For a ten-second timeout, the next idle deadline is `acceptedActivationTick + 30000`. Inspect the journal's `intent` to confirm the observation. This activity-only input carries no character or coordinates. Keyboard and pointer observations are separate. Transport Pause freezes the remaining time. Reset clears all timers.
4. Select the first handled `timer` row in the trace and try a captured handler trial. Its effect is `setTimerPeriod`. A `timerOutcome` row without a handler points to the scheduler and cannot be used as a receiver trial. For a saved trial use the corresponding source scope, `movie` for `timer` and `timeOut`, or `sprite` for `spriteTimer`.

The following saved movie trial event can be supplied under `event` along with the source selector and the binding parameters.

```json
{
  "kind": "timer",
  "sceneId": "test-scene",
  "frame": 0,
  "tick": 750,
  "arrivalOrdinal": 1,
  "timerName": "pulse",
  "periodMs": 250,
  "dueTick": 750,
  "iteration": 1,
  "repeating": true,
  "persistent": false,
  "senderBindingId": "movie-clocks",
  "senderSpriteId": ""
}
```

A trial can propose `startTimer`, `cancelTimer`, `setTimerPeriod`, `setTimerHandler`, `setTimeout`, `setTimeoutProperty` or `cancelTimeout` effects without changing playback. Read the live trace to verify capacity, replacement, cancellation and actual recipient availability.

### Run a timeout during a script pause

Check `capabilities.studioLingoTimeouts`. Attach this v4 movie script, review its source and play the movie.

```text
on startMovie
  set the timeoutLength to 120
  the timeoutLapsed = 60
  the timeoutMouse = FALSE
  the timeoutKeyDown = FALSE
  the timeoutPlay = TRUE
  set the timeoutScript to "wake"
  pause
end

on timeOut "wake"
  put event.handler
  put the pauseState
  set the timeoutScript to EMPTY
  cancel timeout
  continue
end
```

The script sets a two-second interval, then advances the elapsed time by one second. Each of the remaining 60 script ticks takes 50 run ticks. From a start at tick zero the callback is due at tick 3,000. Neither input resets the clock, so `state.behaviors.inactivity.activity` is `none`. Setting `timeoutPlay` to true keeps this clock running during the script's `pause`. The callback prints `wake` and `true`, clears the named handler, cancels the clock and resumes the Score.

For a [saved movie trial](#try-a-studio-behavior-handler), supply this event and entry state alongside `source`.

```json
{
  "event": {
    "kind": "timeOut", "sceneId": "first", "frame": 0, "tick": 3000,
    "arrivalOrdinal": 1, "handler": "wake", "periodMs": 2000, "dueTick": 3000,
    "iteration": 1, "activity": "none"
  },
  "timeoutState": {
    "timeoutLength": 120, "timeoutLapsed": 0, "timeoutMouse": false,
    "timeoutKeyDown": false, "timeoutPlay": true, "timeoutScript": "wake",
    "pauseState": true
  }
}
```

Check `result.output` and the three proposed effects in order. The first `setTimeoutProperty` clears `timeoutScript` to empty text. The next effect is `cancelTimeout`. The final `setTimeoutProperty` sets `pauseState` to false. Change only `pauseState` in the supplied state to false and repeat. The second printed value becomes `false`. A captured trial can reuse its recorded `timeoutState` or replace it with a complete sample.

The default interval is 10,800 ticks (three minutes), with zero elapsed, both reset flags true, an empty script name and both pause flags false. Use 1 through 5,184,000 whole ticks for the length and 0 through 5,184,000 for elapsed time. A nonempty `timeoutScript` must match exactly one enabled, reviewed movie handler by name. `EMPTY` restores ordinary `on timeOut` delivery. With `timeoutPlay` false, a script pause freezes inactivity. Score Hold alone lets the clock run. Transport Pause freezes the entire run in either case.

### Inspect timer objects

1. Create a freeform copy with `POST /diagrams` and `{"name":"Launch check","template":"studio-launch-clock"}`. Read `GET /diagrams/{diagramId}/studio` and check `capabilities.studioTimerObjects`. In Studio, review and allow **Flight control**. Start a run of at least 12 seconds and play it.
2. Before launch, pause and inspect `state.behaviors.timers`. The repeating **Display** timer calls `countdown` every 100 ms. **Ignition** fires once at tick 24,000. The live list uses deadline order. A handled `countdown` trace row has `timers` in registration order, **Ignition** first and **Display** second. The latter already points to its next firing.
3. Post a captured source selector to `/diagrams/{diagramId}/studio/behavior-trials` with that row's `traceIndex`, the run ID and the paused snapshot ID. Read the proposed `setSpriteText` on channel 21. Repeat with a copy of the row's `timers` array beside `source`. Change only the ignition deadline to `event.tick + 3000`. Verify that the proposed text now shows one second left. Check the original live deadlines again.
4. Resume. At launch the `timer` handler issues `setTimerHandler` for **Display** with `handler` set to `"climb"` and changes its period to 40 ms. **Ignition** has already left the list. After the rocket reaches orbit, **Display** cancels itself. **Restart** starts a fresh countdown.

A trial accepts up to 128 distinct timer names. Use `name`, `periodMs`, `dueTick`, `iteration`, `repeating`, `persistent`, `senderBindingId` and `senderSpriteId` per entry. The optional target is either `spriteId` for a sprite UUID or `instance` for a child alias. A child requires a `handler`. Other targets default to `"timer"` for the movie and `"spriteTimer"` for a sprite. An empty array starts the trial with no active timers. A trial result can return the original list at entry. For a timer started within the trial, `timerBindingId(name)` returns `"trial"` on a saved source or the captured binding ID on a trace row.

To try a [child method](../hugo/content/help/visual-nerve-script.md#call-a-child-object-on-a-timer), select the owning movie source. Supply `event.instance` and `event.handler` on a `timer` event. Lifecycle events with `instance` also use movie scope, including `framePrepared` and `frameExited`. The child’s local properties start fresh in each isolated trial.

### Follow a message through Cast

1. Check `capabilities.studioMessagePropagation`. Choose a sprite and read its `castId` in the current Studio project.
2. Save a version 4 `behavior.definition.upsert` with scope `cast` and the [member example](../hugo/content/help/visual-nerve-script.md#share-a-message-handler-across-placements). Attach it with `behavior.binding.upsert` and target `{"castId":"<member UUID>"}`. Read `project.castBehaviors` to confirm the binding. The member can be unplaced when you author its script.
3. Review the saved source in Code. Send `"hide"` and then `"flash"` to an active placement during playback. Find the member's handled rows in `state.behaviors.trace`. The first reports `propagation: "stopEvent"` and changes opacity. The second reports `propagation: "pass"` and can reach `on frameMessage` or `on movieMessage`.
4. Try a captured row with its run ID, snapshot ID and trace index. A saved trial of a forwarded handler requires the normal message fields and a nonempty `event.castId`. Inspect `result.propagation`. A trial evaluates just one binding.

### Try a broadcast

Check `capabilities.studioMessageBroadcast` and `capabilities.studioMessageArguments`. Save this v4 sprite definition and try `spriteActivated`.

```text
property heard as boolean = false
on spriteActivated
  send "paint" to all sprites with 48, "show", true, 1.0 after 150 ticks into heard
end
```

Include `"listenerSpriteIds":["11111111-2222-4333-8444-555555555555"]` next to `source` and `event` in the trial request. Check `result.properties.heard` and the `spriteBroadcast` effect's ordered `spriteIds`. Repeat with an empty list. The result changes from true to false. No live messages are sent. A captured trial defaults to the audience from the selected trace row.

Test a receiver with `"args":[{"type":"number","value":48},{"type":"text","value":"show"},{"type":"boolean","value":true},{"type":"decimal","value":1}]` on a `spriteMessage` event. Use `event.argumentCount` and `argumentType(2)` before reading `textArgument(2)`. Indices start at 1. The first value also populates the original scalar fields. Use `payload` for one argument, `args` for 2–16, or omit both. Combined text cannot exceed 16,384 UTF-16 units.

During playback the selected audience follows Score channel order, then untimed sprites in project order. Active sprites qualify through an enabled `on spriteMessage` on the sprite or matching span, or `on castMessage` on their Cast member. The optional `into` clause reports whether at least one recipient has such a handler at send time. A handler's own name or argument checks can still ignore the message. Inspect `state.behaviors.trace[].message` for the actual delivery outcome. No new listeners join a delayed broadcast. An empty audience records a detail and queues nothing.

## Inspect a Stage highlight

`GET /studio` advertises `capabilities.spriteHighlights`. Save and bind a v4 sprite source that uses `highlight sprite with "#e59a28" for 1500 ticks`. Review the saved source before activating the binding. While the outline is active, GET the run and read `state.behaviors.spriteHighlights` for the sprite, active span, attachment, color, and exclusive `untilTick`. A later highlight on that sprite replaces its earlier outline. The existing Behavior trace identifies the applied handler and source location. [Language and lifetime](BEHAVIOR_LANGUAGE_CONTRACT.md#highlight-the-event-sprite)

Hold Score allows the run to advance to the expiry tick. Global Pause freezes the deadline and Reset clears the active outlines. Use the published snapshot ID from the same run to export an active outline through Stage SVG or PNG. A saved-frame export samples the authored artwork.

## Inspect a Behavior fault

When `GET /studio` reports `capabilities.behaviorFaultPause`, a v4 runtime fault leaves the run `paused` with a structured `state.behaviorFault`. It includes `instanceId`, `definitionId`, `name`, the triggering `event`, `line`, `column` and `message`. The current tick and applied state remain available through `GET /studio/runs/{runId}`. When the fault passed through Score, the same object appears in `state.score.fault.behavior` and the corresponding Score trace row.

A contact-driven chain can add or remove bodies up to 16 times. If a handler attempts another body change in the chain, `message` identifies the triggering contact and both body IDs. Use `instanceId`, `line` and `column` to find the rejected command, and `state.physics.contacts` to inspect the solver events that led to it.

Play and live inputs issued against the fault pause return 409. An input already admitted before the fault can have a receipt even if dispatch never reached it. The input journal includes only commands reached by their phase, including the input that triggered the fault. Use read-only preview to inspect another frame, Reset to rebuild the original capture or Stop to release it. A successful Reset confirms that the rebuilt run has been published, so a client can send Play immediately after the response.

## Try a Studio Behavior handler

Read `capabilities.behaviorTrials` and the saved `baseVersion` from `GET /diagrams/{diagramId}/studio`. With **Read only** or **Read + write**, send either selector to `POST /diagrams/{diagramId}/studio/behavior-trials`. For MCP, the tool is `visual_nerve_request` and the request body goes in `data`. Omit the operation ID.

For saved source, send `source: {kind: "saved", baseVersion, definitionId, scope}` and a complete `event` matching the selected scope. Use `sprite` for sprites and spans, `cast` for members with `capabilities.studioMessagePropagation`, `frame` for a Score frame, or `movie` or `scene` when `capabilities.studioLifecycle` is available. The event can use test IDs. For example, a test activation can use `{kind: "spriteActivated", sceneId: "test-scene", spriteId: "test-sprite", spanId: "", frame: 0, tick: 0, arrivalOrdinal: 1, input: "keyboard"}`. Pass `parameters` for overrides of the declared defaults.

For captured source, pause the run and read `GET /studio/runs/{runId}`. Use `source: {kind: "captured", runId, snapshotId, traceIndex}` where `traceIndex` is the zero-based index in that response's `state.behaviors.trace`. Omit `event` and `parameters` to use the captured event and attachment overrides. A supplied object replaces its captured counterpart. Delivery rows marked `inactive` or `unhandled` identify the sender and are unavailable as handler trials.

For [sprite hit tests](#try-a-sprite-hit-test), use UUIDs for sprite IDs in the event and its parameters. In each `spriteHits` entry, match `firstId` and `secondId` to the corresponding arguments in the handler. A captured trial uses the original observations when `spriteHits` is omitted.

The response contains the selected source and a `result`. Each trial starts from the source's initial properties under the normal evaluator budgets. A successful result contains the event, resolved parameters, initial and resulting properties, handler position and ordered proposed effects. A language failure returns `ok: false`, a stage and a diagnostic with line and column. The live host applies effects only during an approved run.

With `capabilities.studioMessageOutput`, try a saved movie handler containing `put event.frame` on line 2 at column 3. At frame 17, the successful trial includes the following entry.

```json
{"output":[{"line":2,"column":3,"text":"17"}]}
```

Read `result.output` separately from `result.effects`. The field is absent when there are no printed values or traced statements. Each trial returns up to 32 printed values with 1,024 UTF-16 code units per entry and 4,096 in total. A clipped value ends with `…`. The optional `result.outputTruncated` flag is true if the trial clipped a value or dropped an entry. Reading a run or trying a captured event leaves the workspace's live Message history private.

A stale saved revision returns `409 VERSION_CONFLICT`. A stale snapshot returns `409 STUDIO_TRIAL_SNAPSHOT_CONFLICT`. Read the current revision or snapshot before choosing a new source selector. A missing saved revision returns `428 VERSION_REQUIRED`. A stopped run or missing definition returns 404. [Language diagnostics](BEHAVIOR_LANGUAGE_CONTRACT.md)

### Inspect variables in a trial

Check `capabilities.studioShowVariables`. Save the [Inspect globals and locals example](../hugo/content/help/visual-nerve-script.md#inspect-globals-and-locals) as a Studio v4 movie script. Read its definition ID and the current `baseVersion`. Send a [saved handler trial](#try-a-studio-behavior-handler) with `scope: "movie"` and this event.

```json
{"kind":"movieStarted","sceneId":"test-scene","frame":0,"tick":0,"arrivalOrdinal":1}
```

Inside `points`, `set answer to visit * 5` creates a local number just as `answer = visit * 5` would. The first `showLocals` prints the argument and this local. In the handler, `set total to score + points(3)` creates a separate local. The second `showLocals` prints only `total`. The global `score` still holds its original value. Look for these four entries in `result.output`.

```json
[
  {"line":5,"column":3,"functionName":"points","text":"visit = 3"},
  {"line":5,"column":3,"functionName":"points","text":"answer = 15"},
  {"line":11,"column":3,"text":"total = 20"},
  {"line":12,"column":3,"text":"score = 5"}
]
```

The result has no proposed effects. Each printed row shares the `put` budget and omits `category`. If statement tracing is on, the commands themselves also appear as `statement` entries. A captured trial uses the original event and starts with the selected script’s declared globals. The running movie and its local Message history remain unchanged.

### Trace one handler

Check `capabilities.studioScriptTrace`. Save this Studio v4 movie script and run a trial for `movieStarted`.

```text
on startMovie
  the traceLogFile = "Run.txt"
  the trace = TRUE
  put 7
  the trace = FALSE
  the traceLogFile = EMPTY
  the traceLoad = 2
end
```

The trial starts with `{"trace":false,"traceLoad":0,"traceLogFile":""}`. The three rows in `result.output` have `logFile` set to `Run.txt`.

| Line | Category | Text |
| --- | --- | --- |
| 4 | `statement` | `put 7` |
| 4 | omitted | `7` |
| 5 | `statement` | `the trace = FALSE` |

The interpreter traces a statement just before executing it. Line 5 switches tracing off. The remaining assignments close the log and set the next Cast load level. Check `result.nextTraceSettings` for `{"trace":false,"traceLoad":2,"traceLogFile":""}`. No host effects are proposed.

Use the same event in a captured trial. It inherits the entry settings. To trace the whole start of the handler, supply `"traceSettings":{"trace":true,"traceLoad":1,"traceLogFile":"Trial.txt"}` alongside `source`. The first statement now appears with the label `Trial.txt`. A supplied object needs all three fields. Use a boolean, a level of 0, 1 or 2 and a string of up to 128 UTF-16 code units without C0 controls. Neither operation changes the live movie.

A trial has no Cast placement history. The live Message panel additionally shows first placements at level 1 by name and at level 2 with frame and movie name. A script cannot initiate a download. In **Window → Message**, select a label and choose **Save trace log** to download the matching retained lines as a local text file.

### Track a player score

Check `capabilities.studioPropertyLists`. Create a read-only text sprite on a waiting Score. Save and approve this Studio v4 sprite script.

```text
property player as propList = [#name:"Johan", #score:0, #rounds:[1,"two"]]
on spriteActivated
  player.score = player.score + 5
  player.rounds[1] = player.score
  put player
end
```

Play and send two `sprite-activate` requests. Find this instance in `state.behaviors.instanceProperties[]`. Its `values.player` is a `propList` with three entries. Both the score and the first round change on each activation.

| Path from `values.player` | On Play | First click | Second click |
| --- | --- | --- | --- |
| `entries[1].item.value` | 0 | 5 | 10 |
| `entries[2].item.value.entries[0].item.value` | 1 | 5 | 10 |
| `entries[2].item.value.entries[1].item.value` | `"two"` | `"two"` | `"two"` |

JSON array indices start at zero. In the script, `player.rounds[1]` addresses the first round. Pause and submit the second captured activation to `behavior-trials`. Each trial starts from the declaration, so `result.output[0].text` is `[#name:"Johan",#score:5,#rounds:[5,"two"]]`. Check `result.properties.player` against the first click. The live score stays at 10. Verify replay to repeat both clicks.

### Try Director branches

Check `capabilities.studioLingoBranches` and `capabilities.studioMessageOutput`. Save this Studio v4 movie script. Lane 2 belongs to both groups. The first matching group awards 10 points and a bonus of 5.

```text
parameter lane as number = 2
on startMovie
  points = 0
  case lane of
    1, 2:
      points = 10
      if lane = 2 then points = points + 5
    2, 3: points = 5
    otherwise: put "Miss"
  end case
  if points = 15 then
    put "Bonus"
  else if points > 0 then
    put "Hit"
  else
    put "Try again"
  end if
  put points
end
```

Send a [saved handler trial](#try-a-studio-behavior-handler) with `scope: "movie"` and the following event.

```json
{"kind":"movieStarted","sceneId":"test-scene","frame":0,"tick":0,"arrivalOrdinal":1}
```

Read the `text` fields of `result.output` in order. Omit `parameters` for the first trial, then set `"parameters": {"lane": 1}` and change the lane for each subsequent trial.

| Lane | Output |
| --- | --- |
| 2 (default) | `Bonus`, `15` |
| 1 | `Hit`, `10` |
| 3 | `Hit`, `5` |
| 4 | `Miss`, `Try again`, `0` |

### Try Director loops

Check `capabilities.studioLingoLoops` and `capabilities.studioMessageOutput`. Save this Studio v4 movie script.

```text
parameter passes as number = 3
on startMovie
  repeat with i = 1 to 100
    if i == 3 then exit repeat
    put i
  end repeat
  repeat with i = 3 down to 1
    if i == 2 then next repeat
    put i
  end repeat
  total = 0
  repeat with n in [2, 4, 6]
    total = total + n
  end repeat
  repeat while total < 15
    total = total + 1
  end repeat
  put total
  lastIndex = 0
  repeat with i = 1 to passes
    lastIndex = i
  end repeat
  put lastIndex
end
```

Send a [saved handler trial](#try-a-studio-behavior-handler) with `scope: "movie"` and the following event.

```json
{"kind":"movieStarted","sceneId":"test-scene","frame":0,"tick":0,"arrivalOrdinal":1}
```

The `text` fields of `result.output` should read `1`, `2`, `3`, `1`, `15` and `3` in order. The first loop exits at 3 and the countdown skips 2. The list adds up to 12. The while loop checks the condition before each pass and increments the sum three times. The final loop records the last index.

Try `"parameters": {"passes": 32}` in the same trial request. The final loop takes exactly 32 passes and the last output changes to `32`. Set `passes` to 33 and expect `result.ok` to be false with a diagnostic on the loop. Keep the existing `repeat COUNT` form for a fixed number of passes.

### Sort a list of symbols

Check `capabilities.studioListCommands`. Add a text sprite with **Playback editing** set to **Read-only** on a waiting Score. Save and approve this Studio v4 sprite script.

```text
property words as list of symbol = []
on spriteActivated
  if count(words) == 0 then
    append words, #red
    words.addAt(1, #blue)
    sort words
  else
    add words, #green
  end if
  put words
end
```

Play and send two `sprite-activate` requests for this sprite. Read `state.behaviors.instanceProperties[].values.words` for its instance. Look at **Window → Message** for the printed list.

| Activation | JSON value | Message |
| --- | --- | --- |
| First | `{"sorted":["blue","red"]}` | `[#blue,#red]` |
| Second | `{"sorted":["blue","green","red"]}` | `[#blue,#green,#red]` |

Pause and try the second captured activation through `behavior-trials`. Each trial starts from the declaration, so `result.initialProperties.words` is `[]` and `result.properties.words` is the first row. The live list still has all three symbols. Verify replay to repeat both activations in order. For an empty list in ordered mode the value is `{"sorted":[]}`. A scalar map entry such as `{"sorted":"yes"}` still represents an ordinary map.

### Try text chunks

Check `capabilities.studioTextChunks`. Save this Studio v4 movie script and run a `movieStarted` trial with `"itemDelimiter": "|"` next to `source`.

```text
property label as text = ""
on startMovie
  put item 2 of "A|blue ball" into label
  put "box" into word 2 of label
  put "!" after label
  put the itemDelimiter & label
  put label.word.count
end
```

The two messages are `|blue box!` and `2`. The first three statements edit the property without printing. Check `result.initialProperties.label` for empty text and `result.properties.label` for `blue box!`. Repeat with a comma. The second item is now missing, so the first edit writes empty text.

For a Stage field, [capture a text hit](#select-field-text-under-the-pointer) and try the handler on the recorded event. An item read uses the captured delimiter unless you override it. Trial properties and globals start at their declared values. In a sprite handler, `put "!" after fieldText(event.spriteId)` proposes a whole-field text replacement. The trial leaves the live field unchanged.

### Edit linked text

Check `capabilities.studioRichTextChunks`. Set up a Stage text sprite with the text `Visit old map`. Give the word `map` the internal link name `Guide` and italic style. The corresponding run is `{"start":10,"end":13,"fontStyle":"italic","link":"Guide"}`. Bind and approve this Studio v4 sprite script.

```text
on spriteActivated
  delete word 99 of fieldText(event.spriteId)
  delete word 2 of fieldText(event.spriteId)
  put "guide" into fieldText(event.spriteId).word[2]
end
```

Play, activate the sprite once and pause. Run a captured Behavior trial for that activation. Inspect the two `setFieldText` entries in `result.effects`. Word 99 was missing, so that statement has no effect.

| Text | Run start | Run end | Style | Link |
| --- | --- | --- | --- | --- |
| Visit map | 6 | 9 | italic | Guide |
| Visit guide | 6 | 11 | italic | Guide |

The second edit uses the result of the first. A call to `fieldText(event.spriteId)` as a value still reads the original `Visit old map` in this handler. Replay checks both changes without rewriting the Cast member. To clear all local styles and links, replace the whole field with plain text.

### Evaluate text in a trial

Check `capabilities.studioValueExpressions` and `capabilities.studioDecimalState`. Save this Studio v4 movie script, set its text parameter `formula` to `3 + 2 * 4` and run a `movieStarted` trial.

```text
parameter formula as text
property rate as decimal = 0.125
global total as decimal = 0.0
on startMovie
  put value(formula)
  set rate to value("rate * 2")
  set total to total + rate
  put total
end
```

With the declared initial values and compact display, the messages are `11` and `0.25`. Set `formula` to `penny` and repeat from the same initial state. The messages become `VOID` and `0.25`. The second expression reads the script's own property. Both assignments produce finite decimals. A captured trial reuses observed event data and initializes properties and globals from the script's declarations. The running movie stays unchanged.

The input must contain one complete expression. It can read visible values and call supported built-ins. It cannot issue commands, invoke user handlers or read Stage fields directly. Read a field in the enclosing script with `value(fieldText(formula))` when `formula` holds the sprite ID. See [expression limits](BEHAVIOR_LANGUAGE_CONTRACT.md#studio-expressions-in-text).

### Compare decimal precision

Check `capabilities.studioFloatPrecision`. Use a saved Studio v4 movie handler with a `movieStarted` event or select its trace row.

```text
on startMovie
  local root as decimal = sqrt(3.0)
  put the floatPrecision
  put root
  set the floatPrecision to 8
  put string(root)
end
```

| Request field | Message text in order | Last effect |
| --- | --- | --- |
| Omitted on this saved script | `4`, `1.7321`, `1.73205081` | `setFloatPrecision` with `precision` 8 |
| `"floatPrecision": 0` | `0`, `2`, `1.73205081` | Same |
| `"floatPrecision": -2` | `-2`, `1.73`, `1.73205081` | Same |

Send `floatPrecision` alongside `source` in the request. Positive integers keep trailing zeros, zero rounds the display to a whole number and negative integers trim trailing zeros. The range is −15 through 15. `result.floatPrecision` records the entry value when supplied or observed. Copy `result.nextFloatPrecision` to the next trial to continue after an assignment. A trial leaves the live movie untouched.

A live movie starts with four places if any enabled script or one of its imports uses the property. Other movies keep compact formatting. A saved trial evaluates only the selected script and its imports. To match another script's earlier assignment, use the captured trace or supply the entry value.

### Repeat a random draw

Check `capabilities.studioRandom` and try this Studio v4 movie handler.

```text
on startMovie
  put the randomSeed
  put random(6)
  put the randomSeed
end
```

Set `randomSeed` to `42` alongside `source` and `event` in the trial request. The three entries in `result.output` print `42`, `4` and `2469239359`. The response records `result.randomSeed` as 42 and `result.nextRandomSeed` as 2469239359. Pass that last value as `randomSeed` in the next trial to roll a 3. Supplying 42 again repeats the first roll. The sequence is specific to Studio and Player. Director can produce different draws for the same seed.

A captured trial uses the trace row's entry seed when available. Without a recorded value or override, the trial starts at 1. Set `randomSeed` to `0` to start at zero. The first two rolls from zero are 1 and 4.

Inside the handler, `the randomSeed = 42` and `set the randomSeed to 42` both rewind the sequence and propose a `setRandomSeed` effect. The seed must be an integer from 0 through 4,294,967,295. Running a trial leaves the live movie untouched.

### Replay a clock reading

Check `capabilities.studioLingoClock`. Use a saved Studio v4 movie handler with `put the long time`, `put the date`, `put the ticks`, `put the timer`, `startTimer` and `put the timer` on separate lines. For a repeatable midnight crossing, include these fields alongside the saved source selector in the trial request.

```json
{
  "event": {"kind":"movieStarted","sceneId":"opening","frame":0,"arrivalOrdinal":1,"tick":3000},
  "clock": {"epochMs":1798757999000,"locale":"sv-SE","timeZone":"Europe/Stockholm"},
  "timerStartTick": 1500
}
```

The example starts one second before midnight in Stockholm. At tick 3000, the six statements produce five Message entries in order, `00:00:00`, `2027-01-01`, `60`, `30` and `0`. The proposed effect is `resetElapsedTimer`. The input `result.timerStartTick` remains 1500. A live handler would move the shared timer origin to 3000. No scheduled callbacks are cancelled.

A captured trial takes the clock and timer origin from the trace row when available. Change only `clock.timeZone` in a copy of the complete clock object to compare the same instant in another zone. A saved trial with no clock samples the browser's locale, time zone and current time at the first calendar read. For number conversion checks, look for `capabilities.studioNumericConversions` and try `put floatP(float("7"))` and `put integer(-2.5)`. Expect `true` and `-3`.

### Count calendar days

Check `capabilities.studioDateObjects`. Save this Studio v4 movie script. Use the event and Stockholm clock from [Replay a clock reading](#replay-a-clock-reading) for a saved trial.

```text
property opening as date = date(20261231)
global deadline as date = date("20270101")
on movieStarted
  set opening to the systemDate
  set deadline to opening + 90
  put opening.seconds
  put deadline - opening
  put date(2024, 3, 1) - date(20240228)
end
```

At tick 3000, `result.properties.opening` is `{"year":2027,"month":1,"day":1,"seconds":0}`. The deadline in `result.globals.deadline` is April 1 with the same seconds. The three output values are `0`, `90` and `2`. February 2024 has a leap day.

Repeat with `event.tick` and `timerStartTick` both set to zero. The same clock now gives December 31 with `seconds` equal to 86399. The interval stays at 90 days. Arithmetic and comparisons use Gregorian calendar days. A date constructed with `date()` has no assigned time. The `seconds` field is absent from both initial values.

## Prepare a Player package

Read `baseVersion` and `capabilities.preparePlayerPackage` through `GET /studio`. Reserve an operation ID and send this body to `POST /studio/player-packages/prepare`, with a scene ID from the saved project. The required selection arrays choose Score scenes, Explain steps and audience Explore controls. Use the same `options` validation as the export dialog, including the optional scenario, start marker or frame, queue signals and model Behaviors. [Package review](STUDIO_PLAYER_PACKAGE.md)

```json
{
  "baseVersion": 4,
  "selection": {
    "sceneIds": ["00000000-0000-4000-8000-000000000033"],
    "explainStepIds": [],
    "controlIds": []
  },
  "options": { "seed": 42, "durationSeconds": 8 }
}
```

Set optional `selection.nodeIds` or `selection.edgeIds` to distinct saved Chart IDs to include those objects alongside the selected scenes and steps. Connections include both endpoints. Chart actions and other required references follow the same projection rules as selections made in Studio. If an included step has a saved Chart view and the package would otherwise carry none of the project's Chart nodes, choose Chart objects before retrying the 422 response.

Set optional `selection.scenarioIds` to the distinct saved IDs for additional **Free play** model scenarios. Base and the named `options.scenarioId` are available automatically. Included Explain steps retain any model scenarios they need for Reset. To offer one of these scenarios in Free play as well, choose it as the start scenario or include it in `selection.scenarioIds`. Use `selection.physicsScenarioIds` for additional physics variants. [Audience scope and review](STUDIO_PLAYER_PACKAGE.md#review-and-download)

The result contains `id`, `diagramId`, `baseVersion`, `archiveBytes` and `runtimeId`. The workspace owner can choose **Download HTML** after review to embed the same content and Player in a single offline file. The receipt size always refers to the ZIP. The ZIP is held in the browser tab. `GET /studio` shows its summary as `preparedPlayerPackage` while it is available for that diagram. The workspace owner can open **Window → Review prepared Player package**, inspect the projected content, preview the audience view and download the same ZIP. The saved revision stays pinned if the project is edited after preparation. Preview and download are separate user actions.

With `options.queueSignals.closeReserveNodeId`, a playable package requires enabled native model Behaviors for Base and every published model scenario, including Explain Reset targets. Preparation returns 422 and names the scenario when this check fails.

The tab holds one prepared package. A successful later preparation replaces it, and an operation started while preparation is active returns `409 STUDIO_PLAYER_PREPARATION_BUSY`. A saved revision conflict returns `409 VERSION_CONFLICT`. Retry the identical request with the same operation ID to recover its original summary. Download or **Discard prepared package** consumes the pending review. Closing the dialog allows reopening it. Grant revocation or vault lock releases the ZIP. A retained receipt is historical, so use `GET /studio` to check the current pending review. [Receipts and limits](MCP.md)

## Export a Stage frame

Check `capabilities.stageFrameExport` in `GET /studio`. To render a frame from the saved project, send the following body to `POST /diagrams/{diagramId}/studio/frame-exports` using the current `baseVersion` and a saved Score position.

```json
{
  "format": "svg",
  "transparentBackground": true,
  "source": {
    "kind": "saved",
    "baseVersion": 12,
    "position": { "sceneId": "00000000-0000-4000-8000-000000000033", "frame": 30 }
  }
}
```

When `GET /studio` shows an empty `project.scenes` array, send `"source":{"kind":"saved","baseVersion":12}` to render the saved Stage artwork. A project with any Score scenes requires a valid `position`.

For the state observed in a Studio run, set `source` to `{"kind":"run","baseVersion":12,"runId":"00000000-0000-4000-8000-000000000044","snapshotId":7}`. Read the captured revision and snapshot ID from the same `GET /studio/runs/{runId}` response. The run can publish a newer snapshot before the export request arrives. Read again if the browser reports a conflict. For either source, use `format: "png"` for a raster image. Leaving `transparentBackground` off or setting it to false preserves the authored background.

Run snapshots include visible `state.behaviors.runtimeSprites` above the authored sprites and active `state.behaviors.drawings` above both in SVG and PNG. [Direct to Stage](#direct-to-stage) placements appear above those drawings. A saved frame renders the authored artwork without dispatching events. [Sprite trails](STUDIO_DEV_CONTRACT.md#sprite-trails) appear only on a run snapshot outside Score preview with animations enabled. Run responses omit the marks.

When using [backdrop Ink](STUDIO_DEV_CONTRACT.md#backdrop-ink), choose the export background before comparing pixels. A transparent background removes the Stage color from the calculation. Sprites behind the foreground still contribute. SVG embeds affected layers at Stage resolution. See the [rendering limits](STUDIO_DEV_CONTRACT.md#backdrop-ink) if a job reports that the layers exceed the Stage pixel budget.

When `capabilities.stageFrameExportAnimationToggle` is true, use `animationsEnabled: false` alongside `format` to match the editor's **Animate keyframes** checkbox when unchecked. Omit the option or set it to `true` to sample Score keyframes. This applies to PNG and SVG for either source. Both settings use the supplied frame's active spans, media and [transition](#combine-two-pictures-on-score), along with available run effects. The request makes its own choice independently of the editor checkbox. An animation value other than a boolean returns 422.

The start response is 201 with the job ID, source, format, dimensions, timestamps and status. Poll `GET /studio/frame-exports/{jobId}` until the job succeeds or reports a failure. A failed job's status includes `error.code` and `error.message`. Once the job succeeds, request `GET /studio/frame-exports/{jobId}/result?offset=0&limit=786432`. The offset is measured in raw bytes and defaults to zero. The limit accepts 1 through 786,432 raw bytes and defaults to 786,432. Decode each padded `data` chunk separately, append the decoded bytes, and follow `nextOffset` until `complete` is true. Use the returned `mimeType` for the file. The result is the only route that accepts query parameters.

These exact routes permit **Read only**. POST and DELETE use ordinary operation receipts. Under Read only, use the operation ID the bridge returns for the command. Pre-reserving an ID through `POST /operations` requires Read + write. Repeating an identical request with its retained operation ID recovers the original response. GET requests omit the operation ID. `DELETE /studio/frame-exports/{jobId}` discards the job and its result. The browser keeps jobs under their original unlocked vault session and grant. They expire after ten minutes, have a 90-second deadline, and use transient memory. At most two jobs can be active, with four completed jobs retained, 32 MiB per result and 64 MiB retained overall.

Missing `source.baseVersion` returns 428. A changed revision returns `409 VERSION_CONFLICT`, a changed snapshot returns `409 STAGE_EXPORT_SNAPSHOT_CONFLICT`, and requesting a result before success returns `409 STAGE_EXPORT_NOT_READY`. An invalid position, a position missing for a project with scenes, or an absent Stage frame returns 422. An unavailable run or job returns 404. Busy export slots return `429 STAGE_EXPORT_BUSY`. Export leaves the project and run intact. [OpenAPI](openapi.yaml)

## Edit saved Studio objects

Validate an ordered batch with `POST /studio/commands/validate` before committing it if you want to check its fields, references and saved revision. Validation uses the same rules as commit and returns the same indexed issues. It takes no operation ID and reserves no revision. The commit checks the revision again and returns `VERSION_CONFLICT` if the project changed in between.

Edit a placed sprite with `sprite.update`, its `spriteId`, and a `changes` object. `name`, `locked`, `opacity` and a partial `transform` are supported. `transform` accepts `xPx`, `yPx`, `widthPx`, `heightPx`, `rotationRad`, optional [`flipH`, `flipV`, `skewDeg`](#reflect-and-skew-a-sprite) and optional [`quad`](#move-a-sprite-corner). Set `locked` to `false` in the same action to change locked geometry. The edit applies the same physics pose and fitted collider rules as Inspector. Use `cast.remove` with `castId` to delete an unused Cast member. A member referenced by a sprite must stay in Cast.

For any visual sprite, pass `pivot` to `sprite.place` or `sprite.placeAtPlayhead`. Edit the point with `changes.pivot` and use `null` to clear it. Omission retains it even when switching Cast members. Changing a locked sprite's pivot requires `changes.locked: false`. [Set a registration point](#set-a-registration-point)

For a shape or PNG sprite, set `changes.matte` to `true` for the outline or `false` to disable Matte. Set `changes.ink` to `null` as well to restore the box if a mask or color key is active. Omit the field to retain its current value on compatible artwork. A change to an unsupported Cast type clears the flag. New placements accept `matte` directly on `sprite.place` and `sprite.placeAtPlayhead`. The default is off. Leave the field out for other Cast types. [Try a sprite hit test](#try-a-sprite-hit-test)

For a text sprite, use `changes.editable` to allow typing (`true`), prevent typing (`false`) or inherit from Cast (`null`). The saved override appears in `project.sprites[].editable`. Omit the change to retain it. Choosing a different Cast member clears the override unless the same patch supplies a new boolean. Changing the shared member's `editable` setting through `cast.upsert` clears every placement's override. Setting the flag on any one sprite makes all placements of that text member count toward the [64-field limit](STUDIO_DEV_CONTRACT.md#editable-stage-fields). Geometry locking stays independent.

Include `changes.castId` to choose another saved Cast member for this sprite. The sprite retains its ID, geometry, Score spans, tracks, bindings and Behavior attachments. The old and new members remain available in Cast. Audio belongs in Score. A Chart member requires the sprite to have a Chart link. A sprite with saved video volume requires video, and saved fill or tint, a color track, or a color binding requires a shape, image or video. Incompatible members return 422 `STUDIO_INVALID_ACTION` and the batch leaves the saved project intact.

Include `changes.nodeId` to link an existing sprite to a saved Chart node UUID in that diagram. The change retains the sprite, Cast source and its Score placements. Omit the field to retain its current link. Pass `null` to clear the link when the resulting Cast member is a shape, image, video, text or button. A Chart Cast member requires a node. Use both `castId` and `nodeId` in the same patch to change both sources atomically. Read the updated `project.sprites[].nodeId` in `GET /studio`. Existing runs retain their captured Chart links.

Set `changes.color` to a six-digit hex value for a shape sprite's fill or an image or video sprite's tint. Pass `null` to clear the saved value and omit `color` to preserve it. Read the saved fallback under `project.sprites[].color` in `GET /studio`. Animation, presentation bindings and eligible Behavior effects still control the displayed color in their scope. Changes affect one sprite. Malformed colors return `422 STUDIO_INVALID_INPUT` at `actions.N.changes.color`. Setting a color on unsupported Cast content returns `422 STUDIO_INVALID_ACTION` for that action.

Arrange sprites with `sprite.arrange`, an `operation` of `align-middle` or `distribute-centers`, and 2–256 distinct `spriteIds`. Distribution needs at least three. Pass `position: {sceneId, frame}` for timed sprites. With no position, the action can arrange untimed sprites. Set `animationsEnabled: false` to use authored bounds at the selected frame. Animation sampling defaults to on. The action uses the saved Stage projection, and callers supply which sprites to include. Locks, saved position bindings and position keys on an active span reject the complete change. Preflight and commit share this validation. The result gives the diagram ID. [Stage geometry](STUDIO_DEV_CONTRACT.md)

Manage personal Cast collections in **Cast → Collections** in the encrypted Studio workspace. Browser workspace backups include the collections. Once you import members and definitions, Studio's project routes expose the saved copies with their destination IDs. The destination's source review governs Behavior execution. [Reuse Cast in another project](STUDIO_DEV_DEMOS.md#återanvänd-cast-i-ett-annat-projekt)

Use `{"type":"stageLayerOrder.set","order":"score"}` to draw active timed sprites in Score channel order. Higher-numbered channels draw in front within the active timed sprites' saved slots, and untimed sprites keep their saved slots. Choose `"sprite"` to use the full saved back-to-front sprite order. New Studio projects use `"score"`. An older project with no `project.stageLayerOrder` uses `"sprite"`. The action returns the diagram UUID. Selecting the current effective order leaves the revision unchanged. Check `capabilities.authoringActions` for support.

Use `{"type":"sprite.reorder","spriteId":"<sprite UUID>","order":"forward"}` to move a saved sprite one layer toward the front in either Stage layer-order mode. Use `backward` for one layer toward the back and `front` or `back` for either end. Read the saved slots in `project.sprites` from back to front. A move at the requested boundary leaves the revision unchanged. An unknown sprite returns a 422 issue on `spriteId`. Stage, Stage export and Player apply the saved layer-order mode. Existing runs and prepared Player packages keep the order of their capture.

Use `channel.move {channelId, index}` to reorder a saved channel within its own scene. Read the scene's channel order from `project.channels` and supply the zero-based destination index within that scene. The action returns the channel UUID. The channel and its spans keep their IDs, and choosing its current index leaves the revision unchanged. An unknown channel or an index outside its scene returns 422. Simultaneous sprite entry and exit events in new runs follow the reordered channels. Active runs keep the order of their capture. For a drawing-only change, use `sprite.reorder` with `stageLayerOrder: "sprite"`.

Use `sprite.remove` with `spriteId` to delete the saved instance, its Score spans and keyframes, its Behavior attachments and its presentation property bindings. Cast, image originals, Behavior definitions, linked Chart nodes and physics bodies have their own saved identities. Use `span.remove` with `spanId` to delete a Score span, its keyframes and its scoped Behavior attachments. `channel.remove` with `channelId` deletes a channel and applies the same cleanup to all its spans. A sprite with no spans follows the ordinary untimed Stage behavior. Each removal returns the requested ID, including when that ID is already absent. A batch made up of such no-ops keeps its base revision.

Deleting a Chart node through `DELETE /nodes/{nodeId}` or graph replacement removes its own click action and keeps its Score marker. If a Stage sprite uses the node, both transports return `422 STUDIO_CHART_NODE_IN_USE` with the linked sprite path. Review its Stage and Score uses before removing the sprite separately. This edit affects the saved project. A running or replayed capture retains the Chart actions it recorded.

When a saved Behavior outside the removal compares an event identity with a sprite, span or sender attachment ID the edit removes, validation and commit return 422 `STUDIO_SPRITE_IN_USE`, `STUDIO_SPAN_IN_USE` or `STUDIO_CHANNEL_IN_USE` at the removed item's indexed path. A surviving Behavior that sends messages to the sprite also blocks `sprite.remove`. The message names the dependent Behavior. Disabled saved attachments are included. Retarget or detach the dependent Behavior before the removal, either in the same ordered batch or in a separate edit.

The same check applies when `behavior.binding.remove` or `behavior.definition.remove` would remove an attachment used in a surviving comparison of `event.senderBindingId`. The respective errors are `422 STUDIO_BEHAVIOR_BINDING_IN_USE` and `422 STUDIO_BEHAVIOR_DEFINITION_IN_USE`. Update the dependent attachment with `behavior.binding.upsert` before the removal in the same ordered batch, or detach the dependent attachment first.

Use `span.ranges.update` to move or trim saved spans with one validation and Undo step. Supply the scene UUID as `sceneId` and 1–256 `edits` objects. Each edit has `spanId`, destination `channelId`, inclusive `firstFrame` and exclusive `endFrame`. Both the span's current channel and the destination must belong to the named scene. Use each span ID once. The validator checks the resulting timeline together, so two spans can exchange occupied ranges. The final ranges still need to fit the scene and be free of conflicts in the same channel or for the same sprite.

The action returns the scene UUID as `id`. Span IDs, sprite links, relative keyframe offsets and Cast switches are preserved. A trim that leaves a keyframe or Cast switch outside its span returns 422 and rolls back the batch. An all-identical edit leaves the revision unchanged. Existing runs use their capture. Use `span.upsert` to create a span or to move a single existing span between scenes.

Use `span.ranges.scale` with the same fields to update span lengths and retime their keyframes together. Each key maps between the old and new first and last included frames. The browser rounds each new offset to the nearest whole frame with ties rounded up. For example, expanding an 11-frame span to 21 frames maps offsets 0, 5 and 10 to 0, 10 and 20. A key on a one-frame source span stays at offset zero. Track and keyframe IDs, values and easing stay intact. If two keys on the same track would share a frame, both validation and save return 422 `STUDIO_KEYFRAME_COLLISION` at `actions.N.edits.M`. The current revision is retained.

Cast switches mark the start of each held image. Scale these offsets by the ratio of new span length to old span length and round ties up. For example, doubling a ten-frame span moves switches at 2 and 7 to 4 and 14. If rounding would make any held image disappear, validation and commit return 422 `STUDIO_KEYFRAME_COLLISION`.

Use `span.copy {spanIds, sceneId, channelId, frame}` to copy 1–256 distinct saved spans from one source scene. The destination channel and zero-based frame align with the topmost source channel and earliest selected frame. Other spans keep their relative offsets, duration, keyframes and Cast switches. The destination may be in a different scene in the same project. An occupied range, insufficient channels or frames, or an unresolvable reference rejects the entire copy. `id` is the first new span and `spanIds` lists the new spans in frame and channel order. The browser generates these IDs at commit, and an identical retry with the retained operation ID returns the same IDs. Read the result before addressing the copies in another batch.

Typed attachment parameters that target copied objects follow the new IDs. `rewrittenBehaviorCount` reports how many separate definitions were needed to retarget IDs written directly in source. Their copied attachments start disabled for review. The original source and attachments stay as authored. An ambiguous reference returns 409 `STUDIO_BEHAVIOR_REFERENCE_AMBIGUOUS` without saving the copy.

Use `span.reverse {sceneId, spanIds}` to reverse 1–256 distinct spans in one scene. The earliest start and latest end define the reflection window. For example, ranges `[2, 6)` and `[9, 12)` become `[8, 12)` and `[2, 5)` on their existing channels. The images in a Cast sequence reverse with their original durations. The result must fit the limit of 256 entries. Keyframe offsets are reflected within each span, ease-in and ease-out exchange roles, and the original span, key and attachment IDs stay addressable. When present, `track.reversedSampling: true` makes the track hold its first key before that key and use the sprite's current authored value after its last key. A second reversal restores the first direction. Validate and save reject a range overlap as one atomic edit. `id` is the scene UUID. Captured runs retain their saved state and media clips play forward at their new placement.

Use `transition.upsert` with a complete `point` containing `id`, `sceneId`, zero-based `frame`, positive integer `durationFrames` and `kind`. A `fadeIn` or `fadeOut` changes the artwork's opacity over the Stage background and keeps the final opacity until another transition or scene. The finish at `frame + durationFrames` must be a frame of the scene. A second transition can start on that finish frame. An overlap returns 422 `STUDIO_TRANSITION_OVERLAP`. Use `transition.remove` with `pointId`. Read the track under `project.transitionPoints`.

### Save a Score tempo

Read `GET /diagrams/{diagramId}/studio` and check `capabilities.studioTempoFps` before using a custom frame rate. `capabilities.authoringActions` lists `tempo.upsert` and `tempo.remove`. Each saved point has a stable `id`, a `sceneId`, a zero-based `frame` and exactly one speed field.

| Field | Accepted values | Example |
| --- | --- | --- |
| `rate` | 0.25, 0.5, 1, 1.25, 2 or 4 times the base speed of 30 fps | `"rate": 0.5` sets 15 fps. |
| `fps` | A number from 1 through 3,000, including fractions | `"fps": 23.976` sets 23.976 frames per second. |

For a scene of at least 26 frames, try the following batch. Replace `baseVersion` and both copies of `sceneId` with values from the document. Use frames 0 and 24 with no existing tempo points between them. To replace an existing point, reuse its ID.

```json
{
  "baseVersion": 12,
  "actions": [
    {"type":"tempo.upsert","point":{
      "id":"a44322a2-6f99-4f5c-bde4-b565eebef38d","sceneId":"142bcdd2-91d2-406a-99db-9862ef4a6cd4",
      "frame":0,"fps":24
    }},
    {"type":"tempo.upsert","point":{
      "id":"da5cb175-2d13-4319-8210-2aabc8807ae4","sceneId":"142bcdd2-91d2-406a-99db-9862ef4a6cd4",
      "frame":24,"rate":0.5
    }}
  ]
}
```

Validate with `POST /diagrams/{diagramId}/studio/commands/validate`, then send the batch to `POST /diagrams/{diagramId}/studio/commands`. Read `project.tempoPoints` to verify both points. Start a new run at frame 0 with Tempo enabled and no waits, jumps or script overrides. At 3,000 ticks per second, a 24 fps interval takes 125 ticks. In `state.trace` the playhead reaches frame 24 at tick 3,000. The slower rate applies immediately to the next interval, so frame 25 arrives at tick 3,200. The model and physics clocks keep their own rates.

Use `tempo.upsert` with the same ID and only the new speed field to switch between preset and custom values. Use `tempo.remove` with `pointId` to delete a point. Missing or conflicting speed fields, invalid rates and out-of-range values return 422. A duplicate scene and frame returns 422 `STUDIO_TEMPO_FRAME_IN_USE`. An existing run keeps its captured points. `state.score.scriptTempoFps` only appears during a [script override](#inspect-script-tempo).

### Change colors on Score

Read `GET /diagrams/{diagramId}/studio` and check `capabilities.studioPalettes`. Try this on a scene with two shapes filled with `#006688` and `#FFAA00`. Substitute the current `baseVersion`, an existing scene UUID and fresh member and point UUIDs. The scene must include frame 24.

```json
{
  "baseVersion": 7,
  "actions": [
    {"type":"cast.upsert","member":{"id":"2239dca0-2069-414e-8a12-aa0922189d50","name":"Day","content":{"kind":"palette","colors":["#006688","#FFAA00"]}}},
    {"type":"cast.upsert","member":{"id":"81f30b82-9fb5-4148-9036-37577f361341","name":"Night","content":{"kind":"palette","colors":["#332266","#66DDFF"]}}},
    {"type":"palette.set","castId":"2239dca0-2069-414e-8a12-aa0922189d50"},
    {"type":"palette.upsert","point":{
      "id":"45fcda2d-c21e-4efb-abe9-4460e005ce8f","sceneId":"142bcdd2-91d2-406a-99db-9862ef4a6cd4",
      "frame":0,"castId":"81f30b82-9fb5-4148-9036-37577f361341","fadeFrames":12
    }},
    {"type":"palette.upsert","point":{
      "id":"43006aae-43db-4a05-8b05-ca81c58f55da","sceneId":"142bcdd2-91d2-406a-99db-9862ef4a6cd4",
      "frame":18,"castId":"81f30b82-9fb5-4148-9036-37577f361341",
      "cycle":{"first":0,"last":1,"intervalFrames":6}
    }}
  ]
}
```

Validate the batch at `POST /diagrams/{diagramId}/studio/commands/validate`, then apply it at `POST /diagrams/{diagramId}/studio/commands`. Check `project.paletteCastId` and `project.palettePoints`. The shapes start in Day colors, reach Night at frame 12 and first swap Night colors at frame 24. [Match colors by index](STUDIO_DEV_CONTRACT.md#cast-palettes).

- `palette.set` selects the base for all scenes and returns the diagram UUID. Omit `castId` to clear it after removing every palette point.
- `palette.upsert` replaces a complete point by ID. Supply at most one of `fadeFrames`, `betweenMs` and `cycle`. Omit all three and `fadeVia` for an immediate change. A positive integer `fadeFrames` must finish inside the scene and at or before the next point. A `cycle` rotates the inclusive, zero-based range `first` through `last` in the target palette. Require `first < last` and a positive integer `intervalFrames`. Use `reverse: true` for backward rotation.
- `palette.remove` takes `pointId`. Both point commands return the point UUID. To compare the original colors without removing points, add `palette` to the [disabled effects](#switch-score-effects).
- A duplicate scene and frame returns 422 `STUDIO_PALETTE_FRAME_IN_USE`. An invalid palette reference, invalid index range, overlapping or overlong fade, or clearing a required base returns 422 `STUDIO_INVALID`.

### Time a palette change between frames

Check `capabilities.studioPaletteTransitions` and enable the **Palette** effect. After the [Day and Night example](#change-colors-on-score), update the first point by ID. Replace `baseVersion` with the latest version and use your saved IDs. This gives a 1.5-second change through black on frame 0.

```json
{
  "baseVersion": 8,
  "actions": [
    {"type":"palette.upsert","point":{
      "id":"45fcda2d-c21e-4efb-abe9-4460e005ce8f","sceneId":"142bcdd2-91d2-406a-99db-9862ef4a6cd4",
      "frame":0,"castId":"81f30b82-9fb5-4148-9036-37577f361341","betweenMs":1500,"fadeVia":"black"
    }}
  ]
}
```

1. Validate and apply the batch. Start a fresh run at frame 0 with enough time for the change. Read `state.score.paletteWait` for the palette `pointId`, `arrivalOrdinal`, `fromTick` and `untilTick`. In this example the deadline is 4,500 ticks after entry.
2. The two shapes reach black after 2,250 ticks and Night after 4,500 ticks. Check `state.trace` for `paletteReady` with the same `pointId`. At 30 fps, with no other waits or holds, frame 1 starts 100 ticks later.
3. Try `"fadeVia":"white"`, or omit `fadeVia` to interpolate directly. To spread the change over the Score, replace `"betweenMs":1500` with `"fadeFrames":5`. With a black or white midpoint, the intermediate color appears at frame 3.

`betweenMs` accepts 1–3,600,000 whole milliseconds. A `fadeVia` value requires either `betweenMs` or at least two `fadeFrames`. A timed fade and the frame's cue waits run independently. Pause freezes both. Hold lets a timed fade finish. Leaving the frame cancels the transition and returning starts it again. [Palette timing and sampling](STUDIO_DEV_CONTRACT.md#cast-palettes)

### Combine two pictures on Score

Read `GET /diagrams/{diagramId}/studio` and check `capabilities.studioPictureTransitions`. The following action slides a new picture in from the right within the middle half of the Stage. Substitute an existing scene ID and a new transition UUID. Include the action in a batch with the current `baseVersion`.

```json
{
  "type": "transition.upsert",
  "point": {
    "id": "241baab8-d135-4329-b974-5f29a07a97f1",
    "sceneId": "142bcdd2-91d2-406a-99db-9862ef4a6cd4",
    "frame": 10,
    "durationFrames": 12,
    "kind": "push",
    "direction": "left",
    "area": { "x": 25, "y": 25, "width": 50, "height": 50 }
  }
}
```

Use an artwork change at frame 10 and a scene of at least 23 frames. Validate the batch at `POST /diagrams/{diagramId}/studio/commands/validate` and apply it at `POST /diagrams/{diagramId}/studio/commands`. Export frames 10, 16 and 22. Inside the rectangle expect the saved picture from frame 9, then half of each picture, then the current picture. Outside it the current picture appears immediately. Run the same check in Player. Score timing and physics keep their own clocks.

On a freely fitted Stage, picture transitions use a 1280 × 720 reference frame. Save a Stage frame with `stageFrame.set` before exporting. A reduced motion preference switches the picture on Stage and in Player at the finish. SVG and PNG still render the authored progress at the selected frame.

| Point field | Choices |
| --- | --- |
| `kind` | `dissolve` blends both pictures. `wipe` reveals the new picture over a stationary old picture. `push` slides both pictures. |
| `direction` | Wipe and push only. Travel `left` by default, or specify `right`, `up` or `down`. |
| `area` | All four numbers are percentages measured from the top left. Use nonnegative offsets, positive dimensions and keep `x + width` and `y + height` at or below 100. Omit for the entire Stage. |
| `from` | Use a saved position such as `{"sceneId":"d625f5a1-742a-488f-90ef-d0636a853a73","frame":0}`. Omission uses the preceding frame in the same scene, or an empty Stage when starting at frame zero. |

Omit all three optional fields for fades. An invalid source position or rectangle returns 422 `STUDIO_INVALID`. The outgoing picture uses the saved artwork without running its scripts or physics. When transitions are enabled, a source in another scene adds that **whole scene and its dependencies** to Player. Review its scripts and assets before publication. Change or remove the reference before shortening the source scene past that frame (`STUDIO_SCENE_TOO_SHORT`) or removing the scene (`STUDIO_SCENE_IN_USE`).

### Switch Score effects

On `GET /diagrams/{diagramId}/studio`, check `capabilities.studioScoreEffects` and `authoringActions`. Take the current `baseVersion` and the full `project.disabledScoreEffects` list, defaulting to `[]`. To play just the saved cues among the six effect channels, use this action in the command batch.

```json
{"type":"scoreEffects.set","disabled":["frameCode","tempo","palette","transition","audio"]}
```

Validate with `POST /diagrams/{diagramId}/studio/commands/validate`. Apply to `POST /diagrams/{diagramId}/studio/commands` and read the project again. The action replaces the complete list. Each of `cues`, `frameCode`, `tempo`, `palette`, `transition` and `audio` may appear once. The result ID is the diagram ID. To turn everything on, send `{"type":"scoreEffects.set","disabled":[]}` with the latest version. The saved field disappears.

The [effect switches](STUDIO_DEV_CONTRACT.md) apply to all scenes. Start a fresh run and check a known wait or fade before and after the edit. Switching off frame code excludes those handlers from execution. Switching off palette restores original RGB colors. Switching off audio suppresses Score clips and skips their media waits. Script sound channels and the soundtrack of a video remain independent. Hiding the effects rows in the workspace leaves these settings unchanged.

### Edit Score frames

Read `GET /diagrams/{diagramId}/studio` and check `capabilities.authoringActions`. All three actions take the source `sceneId`. Frame numbers start at zero. A range includes `firstFrame` and excludes `endFrame`.

| Action | Required fields besides `sceneId` | Effect |
|---|---|---|
| `frames.insert` | `frame`, `count` | Add a positive number of frames **after** the selected frame. Extend still sprites and their tweens. Move later material right. Audio, video, Film Loop and animated GIF spans crossing the insertion split around a gap and resume at the next source frame. |
| `frames.delete` | `firstFrame`, `endFrame` | Delete the interval and close the gap. Send `shift: false` to clear the interval and leave later content in place. |
| `frames.copy` | `firstFrame`, `endFrame`, `targetSceneId`, `targetFrame` | Copy the interval, including portions of spans, and insert it starting **at** the destination frame. Set `targetFrame` to the destination frame count to append. Use `shift: false` to overwrite an interval that fits the current scene or `truncate: true` to fill only the available gap. |

Omit both lane lists to edit **whole frames**, including markers, scripts and sounds. Whole-frame copies start on the first channel and add missing destination channels in source order. Inserting and deleting whole frames changes the scene length. Removing every frame leaves one empty frame.

An explicit transition source follows its frame when a whole-frame insert or delete shifts it. Change the transition before deleting a source frame that it still needs. A whole-frame copy containing both the source frame and the transition links the new transition to the copied source. Copying just the transition lane keeps the original source reference. With no explicit `from`, the transition always samples the preceding frame at its new position, or an empty Stage at frame zero.

To edit only part of the Score, supply either or both lists below. A supplied list must contain at least one entry with no duplicates. Shifting selected lanes keeps the scene length unless the edit needs extra space.

- `channelIds` selects consecutive sprite channels in source scene order. For `frames.copy` with this list, optional `targetChannelId` sets the first destination channel. The default is the corresponding channel position in the target scene.
- `effects` selects any of `markers`, `cue`, `frameCode`, `tempo`, `palette`, `transition` and `audio`. For example, `effects: ["audio"]` alone leaves every sprite in place.

With `truncate: true`, `frames.copy` starts at `targetFrame` and stops before the first occupied frame on **any** targeted lane or the end of the destination scene. Existing content stays in place. All lanes use the same length, including partial audio, video and animation. A transition or palette fade occupies its finishing frame. Omit `shift` or set it to false. An occupied first frame, no remaining space or both options set to true returns 422. Copied references follow the retained objects. If a required reference cannot be preserved, the batch fails without saving.

For example, to copy ten frames starting at frame 30 without moving later material, add `"truncate": true` to the action below. If a selected audio clip starts at frame 36 and all other targeted lanes stay free until then, only source frames 10–15 are copied into frames 30–35. The clip still starts at 36.

To repeat frames 10–19 at frame 30, substitute the saved scene ID and revision. Send this batch to `POST /diagrams/{diagramId}/studio/commands/validate` and then to `POST /diagrams/{diagramId}/studio/commands`.

```json
{
  "baseVersion": 7,
  "actions": [
    {
      "type": "frames.copy",
      "sceneId": "00000000-0000-4000-8000-000000000033",
      "firstFrame": 10,
      "endFrame": 20,
      "targetSceneId": "00000000-0000-4000-8000-000000000033",
      "targetFrame": 30
    }
  ]
}
```

In this example, the old frame 30 moves to 40. The action result returns the destination scene UUID as `id`. Read the saved project again before addressing new spans or attachments. Invalid ranges and unresolved references reject the entire batch. An edit that trims complex curves can create up to 20,000 sampled keyframes.

When a cut splits a video, Film Loop or animated GIF span, `span.sourceOffsetFrames` records how many Score frames of source time to skip. For example, starting a copy ten frames into a span with an offset of five gives the copy an offset of fifteen. This optional nonnegative integer defaults to zero. On `span.upsert`, omit it to keep a saved offset or send zero to clear it. Audio clips use `clip.offsetFrames`.

### Import and place Cast audio and video

Use `cast.media.import {castId, name, mime, data}` with a new Cast ID, or `cast.media.replace {castId, mime, data}` with an existing media member. Read `capabilities.studioAudioFormats` in `GET /studio` to discover recognized audio types. Older workspaces that omit this field accept WAV audio.

| File | Exact `mime` |
| --- | --- |
| WAV | `audio/wav` |
| MP3 (MPEG Layer III) | `audio/mpeg` |
| Ogg, one Vorbis or Opus stream | `audio/ogg` |
| Native FLAC | `audio/flac` |
| MP4 or WebM video | `video/mp4` or `video/webm` |

Send the exact file in `data` as canonical padded standard base64 without a data URL. Keep each file within 8 MiB, total project audio and video originals within 16 MiB and the complete batch within the 32 MiB transport envelope.

1. For an MP3, use `"mime":"audio/mpeg"`. Submit the batch to `POST /studio/commands/validate`. The browser checks the container against the declared type and decodes the recording locally. A recognized type can still fail if the browser lacks a decoder.
2. An oversized file returns 413 `STUDIO_MEDIA_TOO_LARGE`. A malformed encoding, unsupported file or MIME mismatch returns 422. Check `issues[].path` and the message. For example, submitting MP3 bytes as `audio/ogg` points to the action's `mime` field.
3. Save the verified batch with `POST /studio/commands`. Use the returned `{type,id,assetId}` to find the original under `project.mediaAssets` in `GET /studio`. Inspection returns `mime`, `byteLength`, `sha256` and whole milliseconds in `durationMs`. Original bytes stay private. Use the returned duration for Score placement even if the browser reports a slightly later end. For short Ogg or FLAC clips, Studio can confirm that end against the original sample count. If validation reports a duration mismatch, try a PCM WAV export.
4. You can replace an audio member with a recording in another supported audio format. Its placements, volume and existing cues remain. Keep the same media kind when replacing a file. To switch between video and audio, import a new Cast member instead. A replacement must cover every saved cue time. All media support manual Cast cue points. Only WAV imports read embedded markers.

With `capabilities.studioMediaCueReads`, check `project.cast[].content.cuePoints` after importing a WAV. Studio converts sample offsets in a single data chunk to the nearest millisecond. It keeps the first 256 valid, distinct cue IDs and times in file order, then sorts the points by time. It reads `LIST/adtl` labels by cue ID, falls back to notes and leaves unnamed points empty. Labels use UTF-8 with a Windows-1252 fallback. Control characters become spaces and names are trimmed and limited to 80 UTF-16 units. Each member has an editable copy independent of the original bytes. Replacement reads embedded cues only if the member has none. [Read these cues from VNS 4](#read-cast-cues-and-playback-positions).

Place video by its Cast ID using `sprite.place` or `sprite.placeAtPlayhead`. An omitted position dimension uses the video's saved original dimensions, scaled proportionally to fit within 480 × 480 pixels. An explicit width or height takes precedence on that axis. Use `span.upsert` to set `span.mediaVolume` from 0 to 1. A span defaults to volume 1 and retains its saved volume when later range changes omit the field. For audio use `audioClip.upsert` with `clip:{id,sceneId,castId,name,firstFrame,endFrame,volume}` and remove it with `audioClip.remove {clipId}`. Include an optional nonnegative integer `clip.offsetFrames` to skip that many audio source frames at 30 frames per second. The default is zero. Retain the saved offset when editing an existing clip to preserve its start in the recording. These ranges include the first frame and exclude the end frame. They must fit the scene. These authored clips follow Score until a video script takes control. See [scripted media](#inspect-scripted-media) for independent sound channels. Read-only seek samples video silently.

To reproduce a [Score source edit](../hugo/content/help/studio-templates.md#edit-on-score-stage-and-cast), use `clip.offsetFrames` for audio or `span.sourceOffsetFrames` for video. Each second of the original is 30 frames. Changing **Source in (frames)** keeps the same `firstFrame` and `endFrame`. For **Source out (exclusive)**, set `endFrame` to `firstFrame + (source out − source in)`. For example, a placement at frame 120 with an offset of 30 and an out point of 90 ends at frame 180.

Use `keyframe.remove` with `trackId` and `keyframeId` to delete a key. Removing the last key deletes its track.

`behavior.binding.upsert` takes a `binding` with `id`, `definitionId`, `enabled` and `parameters`. Use a `target` shaped as `{spriteId}` for the whole sprite, `{spanId}` for an individual Score span, or `{sceneId, frame}` for absolute frame code. With `capabilities.studioLifecycle`, use `{movie: true}` for the whole movie or `{sceneId}` for a scene. Include `frame: 0` to target the first frame specifically. For a shared Cast member, use `{castId}` with a `cast` definition. With `capabilities.studioMediaCues`, this includes [audio members without sprites](#inspect-media-cue-points). Check `capabilities.spanBehaviorBindings` to discover span support. A span binding derives its `spriteId` from the saved span and preserves both IDs when the span moves. Reusing an attachment ID on a different target returns 409. Use `behavior.binding.remove` with the exact `target` and `bindingId` to detach it. The saved definition remains available for reuse. Source approval stays in Studio or Player. [Studio parity matrix](STUDIO_PARITY.md)

To match a new attachment from Cast, submit a fresh binding ID with `enabled: false` and `parameters: {}` against the saved `baseVersion` you used to choose the source and target.

For a parameter change, fetch the current binding, preserve its remaining parameters and enabled state, and commit the full binding against that revision. To replace a stale request, fetch the project again and check the intended parameter and source before resubmitting. To match a new activation preset from Inspector, batch the new definition and its disabled binding together.

Use `behavior.definition.remove {definitionId}` to delete a Studio v4 definition with every saved sprite, span, Cast member, frame, scene, movie and native binding that refers to it. Find the action in `capabilities.authoringActions`. The response identifies the requested definition. An absent definition keeps the revision, and a native definition returns 422. The edit follows ordinary Studio batch Undo. Restoring the source requires review again. Use the ordinary `definition.remove` route for native definitions.

With `capabilities.decimalExploreValues`, use a Studio v4 `decimal` parameter for a fractional Explore value, for example `parameter rate as decimal = 1800.5`. Send an override under `binding.parameters` as a JSON number such as `{"rate":1800.25}`. The attachment uses the declared type, and playback checks the saved control's allowed range, increments or choices. A parameter declared as `number` requires a safe integer. [Explore script reference](BEHAVIOR_LANGUAGE_CONTRACT.md#studio-version-4-explore-input)

Use the existing UUID in `marker.upsert` or `cue.upsert` to edit a saved marker or cue in place. To remove an item, send `{"type":"marker.remove","markerId":"<marker UUID>"}` or `{"type":"cue.remove","cueId":"<cue UUID>"}`. In a single batch, remove or retarget references before removing their marker. `STUDIO_MARKER_IN_USE` identifies any Chart activations, Score cues, Cast buttons or Explain steps that still use it and the whole batch rolls back. A batch that only removes already absent UUIDs leaves the authored revision unchanged.

Use `scene.upsert` with the scene UUID to rename or resize it. Send `{"type":"scene.move","sceneId":"<scene UUID>","index":0}` to move a scene to the first position. Send `{"type":"scene.remove","sceneId":"<scene UUID>"}` to remove its channels, spans, keyframes, markers, cues, transitions, span-scoped Behaviors and frame Behaviors. Sprites and Cast members stay in the project. `STUDIO_SCENE_TOO_SHORT` reports the minimum length needed by saved timeline items, including transition source frames. `STUDIO_SCENE_IN_USE` identifies references to its markers, transitions in other scenes that use it as their source, or surviving Behavior comparisons that use the scene ID or an ID removed with it. Retarget those references before removing the scene.

For `keyframe.upsert`, `property: "rotation"` accepts a signed numeric value in radians. A keyframe can include `easing` with `linear`, `ease-in`, `ease-out` or `ease-in-out` to select the interpolation from that key to the next. New keys default to linear. An upsert without `easing` keeps the existing key’s curve. Use `"easing":"linear"` to reset it. A body-linked sprite can use color and opacity tracks. The physics body controls its position, scale and rotation.

For a position `keyframe.upsert`, an optional `keyframe.curvature` from 0 to 2 overrides the outgoing segment. Omit it to preserve the current override. Use [Sprite Tweening](#edit-position-curves) to clear it. A Stage motion path edits the same saved position keys. For an equivalent edit, keep the existing key `id` and span-relative `frame`, and supply the new `{xPx, yPx}` as `value`. The corresponding absolute Score frame is the span's `firstFrame` plus the key's relative frame.

Use `chartBinding.set` with `nodeId` and `markerId` to set the saved action a Chart node triggers in interactive Preview. Send `chartBinding.remove` with `nodeId` to clear it. A saved binding appears under `project.chartBindings` with the same ID when its destination changes. Inspector uses the same saved operations and displays the committed choice. On a revision conflict, read the current projection and review the action and its marker before resubmitting.

To match **Create marker at playhead…** in Inspector, send `marker.upsert` followed by `chartBinding.set` in one command batch. Use the same marker ID in both actions. This stores the new Score marker and the node's action on one saved revision with one Undo step.

Save an Explain step with `explainStep.upsert` and a `step` object containing `id`, `title`, `instruction`, `nodeIds`, `edgeIds` and `pauseForExperiment`. Pass empty `nodeIds` and `edgeIds` arrays for a Stage-only step. An optional `view` saves a 2D viewport or 3D camera. An optional `score` selects a saved `markerId` with `mode` set to `continue` or `reset`. A `reset` can carry `scenarioId` for a native model scenario and `physicsScenarioId` for a saved starting body set. Omit `scenarioId` for the default model. Omit `physicsScenarioId` for the current playback selection, or pass `null` to start **All bodies**. Reuse the step UUID to edit in place. Send `explainStep.move` with `stepId` and a zero-based `index` to change order, or `explainStep.remove` with `stepId` to remove it. `GET /studio` returns the authored sequence under `project.explainSteps`. These commands edit the saved sequence without starting playback.

Set `exploreControlIds` on the step to select its experiment controls in display order. Use up to 20,000 distinct saved Explore control UUIDs from this project. These IDs count toward the 100,000 total Explain references. An explicit `[]` shows no step controls. An omitted list gives Studio no selected controls and lets older steps in Player use the package’s reviewed audience controls. An explicit list in Player shows only entries also selected for export.

Commit against the `baseVersion` for the steps you reviewed. If the revision changed, read the current sequence before calculating a destination index or confirming a removal. Inspector stores the reviewed neighbor for a move and the reviewed step for removal.

Use the saved step IDs to [play and navigate Explain](#play-and-navigate-explain).

Save an Explore control with `exploreControl.upsert` and a `control` object containing `id`, `label`, `help`, `unit`, `target` and `input`. Use `{"kind":"edge-enabled","edgeId":"<edge UUID>"}` with `{"kind":"boolean","initial":true}` for a simulation connection. A `source-rate` or `work-capacity` target takes a canonical simulation `nodeId`. Its input can use `{"kind":"number","initial":1,"min":0,"max":5,"step":1}` or `{"kind":"choice","initial":1,"options":[{"label":"Single","value":1},{"label":"Double","value":2}]}`. Reuse the control UUID to edit in place and use `exploreControl.remove` with `controlId` to remove it. Read saved controls under `project.exploreControls`.

Removal returns `422 STUDIO_EXPLORE_CONTROL_IN_USE` when an Explain step or a known target in an attached Studio Behavior uses the control. The error names the references. Retarget or remove them first, then delete the control. These edits can be sent together in one ordered authoring batch.

Commit against the `baseVersion` returned with the control you reviewed. If the revision changed, read the current control and its references before submitting another edit. Inspector compares the reviewed control with the saved one and rechecks removal dependencies at commit.

Create an Explore run with the saved `baseVersion` at `POST /diagrams/{diagramId}/studio/runs`. A project with valid Explore controls can start without saved Score scenes. Change a live Explore value by sending `{"kind":"explore-set","controlId":"<control UUID>","value":false}` to the run's `/controls` endpoint. When `capabilities.exploreAdmission` is true, the worker returns `acceptedExploreTick` with the assigned model boundary. REST and MCP retries with the same reserved operation ID return the original result. A paused run processes the model boundary and pauses again. The physics clock, bodies and contacts stay frozen during the edit. For an authored Score, the cursor, cues, Hold and waits stay in place. The scheduled next frame, when present, moves by the elapsed model time, so Play resumes with the same time left on the current frame. An authored Score in Ready opens one tick after the last Ready Explore boundary, or at tick zero without a prior edit. Replay verification is available after Score starts. Read applied values under `state.explore.values`, queued values under `pendingValues` and actual connection states under `edgeEnabled`. The last 512 applied changes appear under `state.explore.changes`, with logical tick and source. Applied viewer inputs also appear in `state.inputs`. Invalid inputs return 422. A Score preview, terminal run, Behavior fault or unavailable model boundary returns 409. Reset restores the captured initial values and clears the change journal. When the worker publishes the reset state, the editor also clears any unsubmitted Explore proposals. An Explore run change leaves the authored diagram revision intact.

Use `cast.upsert` with the member UUID to edit shared content. Text content can include `style` with `color`, `fontSizePx`, `fontWeight`, `fontStyle` and `textAlign`. Shape content can include `style` with `fill`, `stroke` and `strokeWidthPx`. To create a button before wiring it, use `{"kind":"button","text":"Open details"}` as the member's `content`. Add `"action":{"kind":"goto","markerId":"<marker UUID>"}` to give its sprites a Score action. Save the target marker earlier in the batch or use a marker from `GET /studio`. Marker or scene removal reports any Cast buttons that still target its markers. Use `sprite.place` with this Cast UUID to add a first instance or reuse that content on Stage.

Shape, text and button content can carry `intrinsicSize` with positive `widthPx` and `heightPx`. [Vector content](#create-a-vector-in-cast) requires both dimensions. `sprite.place` and `sprite.placeAtPlayhead` use the saved Cast width or height for any dimension omitted from `position`. Updating a sprite's transform or removing all its placements leaves its Cast member's size intact. To retain the size when replacing Cast content with `cast.upsert`, include it in the replacement content. Older members without a saved size use the dimensions of an existing placement or the default size when there is no placement.

If `cast.upsert` changes which image or media original a Cast member references, the batch releases the superseded original from the saved revision when the final Cast has no remaining reference. To save an original under another Cast member while replacing or removing its earlier member, supply the existing `assetId` from `baseVersion` in a later `cast.upsert`. The original keeps its ID and bytes. Use `content: {kind: "asset", assetId}` for images and `content: {kind: "media", assetId}` for audio and video. Each action still checks the project size limits. To make room at the project limit, commit the edit releasing the old reference before importing a new file.

Use `sprite.group.update` with 2–256 distinct saved `spriteIds` and a `changes` object containing `opacity` from 0 to 1, `locked` as a boolean, or both. The saved sprite's base opacity can change when geometry is locked. If any selected sprite has a saved opacity binding or a Score opacity track, an opacity change returns `422 STUDIO_INVALID_ACTION` and names the sprite. A lock-only edit remains available. The action returns the diagram UUID. It applies the same edit as the group Inspector, preserves all geometry and attachments, and participates in the usual undoable batch. An unchanged value leaves the revision unchanged. Existing runs retain their captured values. Discover support in `capabilities.authoringActions`.

Send `{"type":"stageFrame.set","frame":{"widthPx":1280,"heightPx":720,"background":"#F5F5F5"}}` to set a Stage presentation frame. Dimensions are whole world pixels from 1 through 8192 measured from the top-left at `(0, 0)`. Use `"transparent"` or a six-digit hexadecimal background. The batch result identifies the diagram, and `GET /studio` shows the saved value under `project.stageFrame`. Send `{"type":"stageFrame.set","frame":null}` to return to a freely fitted Stage. Clearing an absent frame leaves the revision unchanged. Supply both dimensions explicitly, including when preserving the aspect ratio. Changing the frame keeps all sprite geometry and keyframes intact. Stage rulers, guides, grid snapping and the Inspector aspect ratio link are local editing aids. REST and MCP use the supplied coordinates.

### Capture and place a Film Loop

Read `GET /diagrams/{diagramId}/studio` and check `capabilities.authoringActions` for `filmLoop.capture`, `filmLoop.update`, `sprite.filmLoop` and `filmLoop.restore`. Use the saved `baseVersion` for each batch. Validate at `POST /diagrams/{diagramId}/studio/commands/validate` before committing at `POST /diagrams/{diagramId}/studio/commands` with **Read + write** and a reserved operation ID.

Suppose a sprite and a WAV clip run from scene frame 30 through 38. Add this action to a batch with the saved IDs. It captures frames 32 through 36, keeping the original scene intact.

```json
{
  "type": "filmLoop.capture",
  "name": "Fly by",
  "sceneId": "00000000-0000-4000-8000-000000000001",
  "spanIds": ["00000000-0000-4000-8000-000000000002"],
  "firstFrame": 32,
  "endFrame": 37,
  "audioClipIds": ["00000000-0000-4000-8000-000000000003"]
}
```

The first captured frame becomes local frame 0. If the clip started with `offsetFrames: 1`, the captured clip starts at source offset 3. Omit `audioClipIds` to capture visuals only. Capture defaults to `loop: true`, `audio: true` and `framing: "scale"`. Muting a loop keeps its captured clips. Select 1–256 visual spans and up to 256 audio clips from the same scene. Every selection must overlap the range. [Supported artwork and limits](STUDIO_DEV_CONTRACT.md#film-loops)

The result `id` is the new Cast member UUID. Use it as `castId` in a new batch with the latest revision. This example places the loop at frame 0, then starts this sprite on local frame 2 with audio muted. Choose fresh sprite and span UUIDs.

```json
[
  {
    "type": "sprite.placeAtPlayhead",
    "spriteId": "00000000-0000-4000-8000-000000000005",
    "spanId": "00000000-0000-4000-8000-000000000006",
    "castId": "00000000-0000-4000-8000-000000000004",
    "sceneId": "00000000-0000-4000-8000-000000000001",
    "frame": 0,
    "position": { "xPx": 5, "yPx": 90 }
  },
  {
    "type": "sprite.filmLoop",
    "spriteId": "00000000-0000-4000-8000-000000000005",
    "settings": { "startFrame": 2, "audio": false }
  }
]
```

The sprite inherits the Cast loop setting. When space allows, the new span lasts five frames. The sprite plays local frames 2, 3, 4, 0 and 1. Extend the span with `span.upsert` to repeat the animation. A second sprite can play the same member with different settings. Each `sprite.filmLoop` action replaces the complete settings for that sprite. Send `settings: null` to return to the shared defaults and opening frame. The result `id` is the sprite UUID.

### Update or restore a Film Loop

Use `filmLoop.update` with the Cast member's ID. The following action changes how all placements frame the animation and turns off repetition wherever a sprite inherits that setting.

```json
{
  "type": "filmLoop.update",
  "castId": "00000000-0000-4000-8000-000000000004",
  "changes": { "framing": "center", "loop": false }
}
```

Supply one or more of `name`, `loop`, `audio`, `framing`, `bounds` and `source`. Supply complete objects for `source` and `bounds`. Replacing the source recomputes the bounds unless the same action specifies them. The result `id` is the Cast member UUID. To copy a full Film Loop through `cast.upsert`, use the complete saved `content`, including its local Score. Every referenced Cast original must exist in the destination project.

Restore the five source frames at scene frames 80–84 with the next action. This creates editable spans on new channels and keeps the Film Loop and its placements.

```json
{
  "type": "filmLoop.restore",
  "castId": "00000000-0000-4000-8000-000000000004",
  "sceneId": "00000000-0000-4000-8000-000000000001",
  "firstFrame": 80
}
```

Studio extends the destination scene if needed. The result includes the first new span as `id`, all new `spanIds` and the restored `audioClipIds`. Read the updated project for generated sprite, channel, track and keyframe IDs. Reuse the same operation ID and identical batch when retrying to avoid duplicate copies.

### Record sprite motion

Read `GET /diagrams/{diagramId}/studio` for the saved revision and check `capabilities.authoringActions` for `span.recordMotion`. Choose a scene and one or more unlocked sprites active at the same frame. Use still artwork without a physics body or position binding. Record absolute Stage positions in pixels, one per frame for each sprite.

For example, choose a span starting at scene frame 30. Add the following action to the batch with the saved IDs. The nine positions run from frame 30 through frame 38.

```json
{
  "type": "span.recordMotion",
  "sceneId": "00000000-0000-4000-8000-000000000001",
  "firstFrame": 30,
  "keySpacing": 4,
  "takes": [
    {
      "spanId": "00000000-0000-4000-8000-000000000002",
      "positions": [
        { "xPx": 20, "yPx": 100 },
        { "xPx": 40, "yPx": 80 },
        { "xPx": 60, "yPx": 60 },
        { "xPx": 80, "yPx": 40 },
        { "xPx": 100, "yPx": 20 },
        { "xPx": 120, "yPx": 40 },
        { "xPx": 140, "yPx": 60 },
        { "xPx": 160, "yPx": 80 },
        { "xPx": 180, "yPx": 100 }
      ]
    }
  ]
}
```

With a fresh position track, this saves three keys at span offsets 0, 4 and 8. For synchronized motion, append a take for each additional span with the same number of samples. Supply 1–256 distinct spans and 1–3,600 frames each, up to 20,000 positions per action. The start must lie inside every span. Studio extends spans and the scene as needed. A conflict with another span on the channel or another placement of the sprite rejects the whole batch.

Use `keySpacing` from 1 to 3,600. The default 1 saves every sample. Studio always saves the last frame and updates any existing keys inside the recording, retaining their IDs, easing and curvature. Keys outside the recording stay intact.

Validate the batch through `POST /diagrams/{diagramId}/studio/commands/validate` without an operation ID. Commit at the same `baseVersion` through `POST /diagrams/{diagramId}/studio/commands` with a reserved operation ID and **Read + write**. The result `id` is the first span UUID in `takes`. Read `project.tracks` again for the saved position track and key IDs.

### Edit position curves

Check `capabilities.authoringActions` for `track.positionTween`. Use the saved track and middle key IDs from [the recording example](#record-sprite-motion). This action matches **Sprite Tweening** and leaves the second segment straight.

```json
{
  "type": "track.positionTween",
  "trackId": "00000000-0000-4000-8000-000000000003",
  "tween": { "curvature": 1, "continuous": false, "smoothChanges": true },
  "segments": [
    { "keyframeId": "00000000-0000-4000-8000-000000000004", "curvature": 0 }
  ]
}
```

The example keeps the three recorded keys in place. With linear easing, the sprite passes through y = 50 on frame 32 and y = 60 on frame 36. [Export a Stage frame](#export-a-stage-frame) at each frame to check the path. The result `id` is the position track UUID.

Curvature accepts fractions from 0 (straight) through 1 (normal) to 2 (extreme). Optional `continuous` joins the ends when the first and last positions coincide. Optional `smoothChanges` smooths the speed through unevenly spaced keys. Both default to false. The action replaces the track settings. To edit only individual segments, resend the current settings or use `tween: null` when the track has none.

Each optional segment edit applies from the named key to the next one. Use each key ID once. Omitted segments retain their overrides. Send `curvature: null` in a segment edit to restore the track setting for that segment. Send `tween: null` to remove the track defaults independently of segment overrides. [Sampling and recording rules](STUDIO_DEV_CONTRACT.md#position-curves-and-recorded-motion)

### Space to Time

Use `span.spaceToTime` to turn a row of still poses on Stage into one editable Score animation. Check `capabilities.authoringActions` in `GET /diagrams/{diagramId}/studio` and copy the saved `baseVersion`, scene ID and span IDs. Select one unlocked shape or image on each of 2–256 adjacent channels. Start all spans on the same frame, match Trails across poses and use each sprite only once. [Selection rules and dependency checks](STUDIO_DEV_CONTRACT.md#space-to-time)

In this example, the spans on channels 1, 2 and 3 have IDs ending in 001, 002 and 003. They start on frame 3. Add this action to a Studio command batch with the saved IDs. Score channel order determines playback even when the IDs appear in reverse order.

```json
{
  "type": "span.spaceToTime",
  "sceneId": "00000000-0000-4000-8000-000000000004",
  "spanIds": [
    "00000000-0000-4000-8000-000000000003",
    "00000000-0000-4000-8000-000000000002",
    "00000000-0000-4000-8000-000000000001"
  ],
  "separation": 2,
  "exposure": 4
}
```

The example holds each pose for four frames. Frames 3–6 show the first pose. Frames 7–8 move toward the second pose using the first artwork. The second pose appears on frames 9–12, followed by two more frames of motion. Frames 15–18 show the final pose. The result lasts 16 frames with an exclusive `endFrame` of 19. Set `separation` to zero for immediate switches. Omit `exposure` to preserve each source duration.

Validate the batch with `POST /diagrams/{diagramId}/studio/commands/validate` without an operation ID. Commit at the same revision through `POST /diagrams/{diagramId}/studio/commands` with a reserved operation ID and **Read + write**. The first span and its sprite keep their IDs. Studio removes the other selected spans and sprites, keeps all channels and Cast members and extends the scene as needed. The result `id` ends in 001 here. Read the saved project to get the generated track and keyframe IDs before editing them.

### Switch Cast images on Score

Read `GET /diagrams/{diagramId}/studio` and check `capabilities.studioCastFrames`. Choose a shape or image sprite. You can mix shapes and images within one sequence. Use [individual image imports](#import-and-replace-cast-images) for any missing PNG, JPEG or WebP originals. Use **Import image sequence** in the encrypted Studio workspace to select several still images or split an animated GIF into PNG frames. You can edit them in **Paint** and assign them with **Cast to Time**. To keep one reusable animation, use [cast.gif.import](#play-one-gif-on-two-sprites).

Suppose the base image is blue. Use this action inside a Studio command batch, replacing the example UUIDs with the saved span, channel, sprite and image member IDs. The first `castId` is amber and the second is the original blue. Copy each member ID from `project.cast`.

```json
{
  "type": "span.upsert",
  "span": {
    "id": "00000000-0000-4000-8000-000000000001",
    "channelId": "00000000-0000-4000-8000-000000000002",
    "spriteId": "00000000-0000-4000-8000-000000000003",
    "firstFrame": 3,
    "endFrame": 13,
    "castFrames": [
      {
        "frame": 2,
        "castId": "00000000-0000-4000-8000-000000000004",
        "widthScale": 0.5,
        "heightScale": 1.5
      },
      { "frame": 8, "castId": "00000000-0000-4000-8000-000000000005" }
    ]
  }
}
```

[Export a saved Stage frame](#export-a-stage-frame) at scene frames 3, 5, 10 and 11. The sprite is blue at 3–4, amber at 5–10 and blue at 11–12. The end frame 13 is excluded. The amber artwork has half the base width and 1.5 times the base height around the same center. Both multipliers return to 1 at the next switch. Omit custom dimensions on physics sprites. Disabling keyframe animation still shows the artwork selected by the Score frame.

Supply up to 256 strictly increasing whole offsets in the span. With a Matte setting, use only shapes and PNG images. All Ink effects except Blend require static PNGs on every frame. Using `cast.image.replace` to replace a referenced image with JPEG or WebP clears Matte on the affected sprites and preserves the switches. When updating an existing span, omit `castFrames` to preserve the list, send the complete new list to replace it, or send `[]` to clear it. To shorten the example to `endFrame: 8`, send just the amber switch in the same `span.upsert`. Retaining the second switch would put it out of range and reject the batch. Remove all references before deleting a Cast member. [Frame selection and limits](STUDIO_DEV_CONTRACT.md#cast-frames-on-score)

### Create and animate a Chart node

With **Read + write**, call `GET /diagrams/{diagramId}/studio` and check that `capabilities.authoringActions` includes `chartNode.create`. Use the returned `baseVersion` and fresh UUIDs. This JavaScript example prepares a JSON request for REST or the `data` field of `visual_nerve_request`. Only the resulting data goes to the bridge.

```js
const nodeId = crypto.randomUUID();
const sceneId = crypto.randomUUID();
const castId = crypto.randomUUID();
const spanId = crypto.randomUUID();
const batch = {
  baseVersion,
  actions: [
    { type: 'chartNode.create', nodeId, nodeType: 'process', title: 'Pack', x: -12.5, y: 0 },
    { type: 'scene.upsert', scene: { id: sceneId, name: 'Dispatch', frameCount: 60 } },
    {
      type: 'cast.upsert',
      member: { id: castId, name: 'Package', content: { kind: 'chartNode' } },
    },
    {
      type: 'sprite.placeAtPlayhead',
      spriteId: crypto.randomUUID(),
      castId,
      nodeId,
      position: { xPx: 20, yPx: 30 },
      sceneId,
      frame: 5,
      spanId,
      stillDurationFrames: 21,
    },
    {
      type: 'keyframe.upsert',
      spanId,
      property: 'position',
      keyframe: { id: crypto.randomUUID(), frame: 0, value: { xPx: 20, yPx: 30 } },
    },
    {
      type: 'keyframe.upsert',
      spanId,
      property: 'position',
      keyframe: { id: crypto.randomUUID(), frame: 20, value: { xPx: 220, yPx: 90 } },
    },
  ],
};
```

Send `batch` to `POST /diagrams/{diagramId}/studio/commands/validate` and expect `actionCount: 6`. Commit the same data to `POST /diagrams/{diagramId}/studio/commands` with a reserved operation ID. The first result returns the node UUID. The fourth identifies the sprite, span and assigned channel. The sprite moves from scene frame 5 to 25 because keyframe offsets start at the span’s first frame. The Chart node stays at (−12.5, 0). One **Undo** removes the entire edit.

An existing node UUID returns `409 STUDIO_ID_CONFLICT`. To animate a saved node, omit the creation action and pass its UUID directly to the placement. To retry a committed request after losing its response, reuse its exact body and operation ID.

### Place artwork at the Score playhead

Use `sprite.placeAtPlayhead` with fresh `spriteId` and `spanId`, an existing `castId`, a Stage `position`, and the saved `sceneId` and zero-based `frame` where the sprite should start. An earlier action in the same batch can create the Cast member or scene. `position` takes `xPx`, `yPx` and optional `widthPx` and `heightPx`. `name` and `nodeId` are optional sprite fields.

Studio uses `preferredChannelId` if that channel belongs to the scene and is free at the frame. An occupied channel falls back to the first free channel in the scene. When none are free, Studio creates a channel. Provide an optional fresh `newChannelId` to reference that channel deterministically when it is needed. The span ends before the next occupied range or at the scene end. `stillDurationFrames` optionally caps still artwork with a positive whole number. Video and Film Loop placements use their source duration. Animated GIFs use their own playback settings. Audio stays on the named audio track through `audioClip.upsert`.

The new sprite fits behind higher active Score channels in the saved back-to-front order, keeping the relative order of existing sprites. The result `id` is the sprite UUID and includes `spanId` and the actual `channelId`. A fresh ID conflict returns `409 STUDIO_ID_CONFLICT`. The command, any new channel and other actions in the batch save as one undoable edit. Preflight uses the same placement rules. Discover support in `capabilities.authoringActions`.

With `capabilities.studioMoveableSprites`, set `moveable: true` on either `sprite.placeAtPlayhead` or `sprite.scheduleAtPlayhead` to enable direct dragging for the new span. The default is false. When supplying an explicit range with `span.upsert`, put the flag inside `span`. Omit it to preserve the value on an existing span or pass `false` to disable dragging. [Try Parcel sorting](#try-parcel-sorting)

For **Add to Score** on a saved sprite, use `sprite.scheduleAtPlayhead` with `spriteId`, a fresh `spanId`, `sceneId` and `frame`. The same optional `preferredChannelId`, `newChannelId` and `stillDurationFrames` apply. With `capabilities.scheduleAdditionalSpan`, set `allowAdditionalSpan: true` to place a timed sprite again, including in another scene. Studio preserves its existing placements, layer order, Cast, transform and sprite attachments. An unknown sprite, a timed sprite without that opt-in or a frame already occupied by the same sprite in the selected scene returns 422. Additional still spans default to 30 frames and end at the next placement of the sprite or channel or at scene end, whichever comes first. Video keeps its source-duration cap. Use `span.upsert` for explicit ranges. The result identifies the saved sprite, the new span and the actual channel. Discover the action through `capabilities.authoringActions`.

## Play and navigate Explain

Read `GET /diagrams/{diagramId}/studio` for `capabilities.explainPlayback` and the saved IDs in `project.explainSteps`. Playback requires the opted-in, connected private Studio tab. For MCP, call `visual_nerve_request` with a reserved `operationId` and **Read + write**, for example with `path: "/presentation/open"`, `method: "POST"` and the following `data`.

```json
{
  "source": "explain",
  "stepId": "00000000-0000-4000-8000-000000000001"
}
```

Omit `stepId` to start at the first saved step. Omit `diagramId` to use the current diagram, or supply the diagram’s UUID. After opening Explain, use `POST /presentation/seek` with exactly `{"stepId":"<saved UUID>"}` or `{"index":0}`. Indexes are zero-based. Seek, Rewind and Forward enter the chosen step with the same camera and Score behavior as Studio. A Continue step can reuse the active captured run, a Reset step starts fresh with the authored scenario or the default model, and `pauseForExperiment` holds the step for interaction. Exact source review remains in the browser when the run uses Behaviors.

A step with selected Explore controls can play the model without a Score marker. With `pauseForExperiment: false`, entering it starts the model or resumes the existing paused run with its current values. Restart returns to the first step and applies its pause setting. When the first step has controls and no marker, Restart restores the opening Score position and the scenarios selected in the editor. It replaces a run started from different settings and can retain the run ID when the original capture matches. When the first step has neither a marker nor controls, Restart returns to the static view and ends the run. A paused experiment processes control changes at a model boundary and then pauses again.

Opening Explain exits Studio fullscreen and closes interaction previews so the player remains visible. Each step temporarily shows Charts for Chart objects or a saved camera and Stage for a Stage-only step. Closing Explain reapplies the workspace layout.

When a step needs a new Studio run, the current run keeps its identity until the Worker confirms the new run and enters the saved marker. Studio checks the active request, saved revision and browser authority before transferring ownership. If the new run fails to start or enter its marker, the presentation reports the error and the previous run stays available at `GET /studio`.

Saving a different `score.physicsScenarioId` on the current paused Reset step through `explainStep.upsert` keeps the existing capture until the next Play. Play enters the updated step and uses its saved physics selection. An omitted ID inherits the playback selection, while `null` starts all bodies.

To try a control in the same Explain experiment, read the current `explainStepId` from `GET /presentation` and the saved control IDs and `activeRunId` from `GET /diagrams/{diagramId}/studio`. With **Read + write**, send `{"kind":"explore-set","controlId":"<saved UUID>","value":false}` to that run’s `/controls` route using an ordinary operation receipt. Read the resulting value and input journal from the run. The same captured control rules apply in Studio and the bridge. A paused run processes the relevant model boundary and pauses again, and the current Explain step stays open.

If Pause takes effect while an Explain jump is queued, an Explore edit still applies at its model boundary. The jump and any requested experiment pause wait for Play. Read the actual execution tick on the jump's `state.inputs` row. The row carries the named jump's `explainMarkerOrdinal`, which stays the same when Explore defers the jump. Ordinals start at one and Reset starts the numbering over.

Use exact `{}` with `POST /presentation/play`, `/pause`, `/rewind`, `/forward`, `/restart` and `/close`. If Score completed, Play resets the same run to its captured opening and plays it again with the same scenario and selected Explain step. Read the Studio run for its completion status and `resetRevision`. Restart returns to the first step and starts its Score action fresh when present. Its Reset action uses the authored scenario when specified, and its Continue action starts from the default model. Each POST uses the ordinary operation receipt. Read `GET /presentation` with **Read only** to observe `source`, `explainStepId`, `index` and `status`. A transition that reaches the player and then fails returns playback state with `status: "error"` and a `message`. This includes a Continue marker missing from the captured run or a Continue jump requested while Score Reset awaits publication.

A Studio Stop cancels pending runtime work for the selected Explain experiment. While the experiment remains open, `GET /presentation` retains `explainStepId` and reports `paused`. The next Play with no active run creates a new run for that saved step. Read its new ID from `GET /studio`.

An invalid or unknown step ID or an empty Explain sequence returns **422**. Named seek or restart requires an active Explain player. An inactive player, an unavailable matching Studio host or interrupted navigation returns **409**. A workspace without Studio returns **404 STUDIO_COMMAND_UNAVAILABLE**, and active collaboration returns **403 STUDIO_SHARED_UNSUPPORTED**. A revoked grant returns **403** while the connection remains open. If the browser disconnects before acknowledging the command, the bridge returns **503 OPERATION_OUTCOME_UNKNOWN**. Inspect the current state after reconnecting with a fresh grant. A locked vault returns **423**. Numbered and storyboard playback continue to offer player options, explicit preload and video export.

## Bind a sprite property to a run value

Read `project.propertyBindings` and `capabilities.authoringActions` from `GET /diagrams/{diagramId}/studio`. Send `propertyBinding.upsert` with a `binding` containing `id`, `spriteId`, `source`, `min`, `max` and `target`. Use an existing binding UUID to edit it in place. The source must reference a saved Work node or physics body. Read Work IDs from `GET /diagrams/{diagramId}/simulation` and body IDs from `project.bodies` in the Studio projection.

| Source | Fields and metrics |
| --- | --- |
| `kind: "work"` | `nodeId` is the saved Work ID, a nonblank string up to 300 characters. `metric` is `queueLength`, `busy`, `capacity`, `utilization` or `completed`. Utilization is a fraction from 0 to 1. |
| `kind: "body"` | `bodyId` is the saved body UUID. `metric` is `xM`, `yM`, `rotationRad`, `xMps`, `yMps`, `angularRadps` or `speedMps`. Position and linear velocity use world axes with positive Y upwards. `speedMps` is the magnitude of linear velocity. |

`min` and `max` are finite numbers with `min < max`. The target includes a `kind` and the values `from` and `to`. Choose `position` with numeric `{xPx, yPx}` endpoints, `rotation` with numeric radians, `scale` with positive factors, `opacity` with numbers from 0 to 1, or `color` with `#RRGGBB` endpoints. Studio clamps the reading before linearly interpolating the display value.

This batch maps a Work queue of 0–24 items to opacity 0.25–1. Use the current `baseVersion` and replace the example sprite and Work IDs with saved IDs.

```json
{
  "baseVersion": 4,
  "actions": [
    {
      "type": "propertyBinding.upsert",
      "binding": {
        "id": "00000000-0000-4000-8000-000000000046",
        "spriteId": "00000000-0000-4000-8000-000000000031",
        "source": { "kind": "work", "nodeId": "checkout-work", "metric": "queueLength" },
        "min": 0,
        "max": 24,
        "target": { "kind": "opacity", "from": 0.25, "to": 1 }
      }
    }
  ]
}
```

Validate through `/studio/commands/validate` and commit through `/studio/commands` with **Read + write** at the same revision. The commit result `id` is the binding UUID. Send `propertyBinding.remove` with `bindingId` to remove it. Removing an absent binding is a no-op. A missing source returns `422 STUDIO_INVALID` at `actions.N.binding.source`. A second binding for the same sprite property or a conflict with physics-owned geometry or a Score animation track returns `422 STUDIO_PROPERTY_BINDING_CONFLICT` with an issue under `diagram.settings.studio.propertyBindings`. Reusing a binding UUID on a different sprite returns `409 STUDIO_ID_CONFLICT`.

In Inspector, the editor applies the same binding validation and updates the list after the local save succeeds. If the reviewed binding changes while an edit or removal is pending, reopen it to review the saved values. For REST and MCP revision conflicts, read the current projection and review it before resubmitting.

Saved changes apply to the next run. While a run exists, Stage, Stage frame export and Inspector use the captured binding and published source value. Score preview uses the same paused source snapshot. Missing source values fall back to the authored sprite value. The run projection continues to report its original source data under `state.model` and `state.physics`. A binding projects presentation artwork through those snapshots without creating a runtime input. [Property ownership](STUDIO_DEV_CONTRACT.md#presentation-property-bindings) · [Player dependencies](STUDIO_PLAYER_PACKAGE.md#review-and-download)

## Import a linked panorama

Open a project with **Read + write** access. Check `capabilities.studioPanoramas` on `GET /diagrams/{diagramId}/studio` and use the returned `baseVersion`. Here is a batch for the [two-node test movie](../frontend/tests/fixtures/studio/archipelago.mov).

```js
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

const castId = randomUUID();
const actions = [
  {
    type: 'cast.panorama.import', castId, name: 'Islands',
    data: readFileSync('frontend/tests/fixtures/studio/archipelago.mov').toString('base64'),
  },
  {
    type: 'sprite.place', castId, spriteId: randomUUID(),
    position: { xPx: 0, yPx: 0, widthPx: 640, heightPx: 360 },
  },
];
```

Validate `{baseVersion, actions}` at `/commands/validate`, then send the same batch to `/commands`. Read the project again. The panorama starts at node 1. Its lighthouse link leads to node 2, whose harbor link returns to node 1. The two assets appear as metadata. To start at the lighthouse, preserve the member and all nodes, set `member.content.startNodeId` to 2 and send `cast.upsert` at the new version. See [conversion limits](STUDIO_QTVR.md).

## Control a live panorama

Use the [Islands tour](#import-a-linked-panorama) at its original start node 1. Check `capabilities.studioPanoramaScripts`, start live Play and GET the run. Find the tour in `state.behaviors.panoramas`. Replace the placeholder with its sprite UUID and POST each line separately to `/diagrams/{diagramId}/studio/runs/{runId}/controls`.

```jsonl
{"kind":"stage-panorama","spriteId":"<sprite UUID>","nodeId":1,"action":"view","pan":2.5,"tilt":0,"fieldOfView":60}
{"kind":"stage-panorama","spriteId":"<sprite UUID>","nodeId":1,"action":"hover","hotspotId":1}
{"kind":"stage-panorama","spriteId":"<sprite UUID>","nodeId":1,"action":"click","hotspotId":1}
```

Wait for the `acceptedActivationTick` of each input and inspect the next published state. Hover 1 selects Lighthouse. Hover 0 clears the selection. Clicking 1 normally takes you to node 2, where link 2 returns to Harbor. Include the observed node ID on every request. An input queued for an old view cannot follow a link in the new one.

To try a scripted detour, attach this VNS 4 Behavior to the movie before starting a new run.

```text
on hotspotClick
  if event.targetNodeId == 2 then
    cancelNavigation
    set fieldOfView of sprite event.spriteId to 40
    enableHotspot sprite event.spriteId event.hotspotId false
  end if
end
```

Repeat the three inputs. The camera stays in Harbor, zooms to 40° and lists 1 in `disabledHotspots`. Use `enableHotspot sprite tour 1 true` to restore the link from another handler with a `tour` text parameter bound to the sprite UUID. Use `set panoramaNode of sprite tour to 2` to switch directly. Change `pan`, `tilt` and `fieldOfView` with the same setter syntax.

The sprite receives the event first. For example, use `on spriteHotspotClick` on the placement and `on hotspotClick` on the movie. Use `stopEvent` to stop propagation. Use `cancelNavigation` on a click or node exit to block the actual move. Inspect `event.panoramaNode`, `event.targetNodeId`, `event.hotspotId` and the camera angles on link entry, exit, click and node changes.

Read the camera at handler entry with `pan(tour)`, `tilt(tour)`, `fieldOfView(tour)` and `panoramaNode(tour)`. Use `ptToHotSpotID(tour, point(320,180))` for the enabled link under a Stage point or zero on a miss. `getHotSpotRect(tour,1)` returns Stage bounds even for a disabled link. A captured handler trial reuses the camera, disabled links and four projected corners in its trace row’s `panoramaSamples`. A fresh trial uses the saved layout and the supplied event angles for the target placement.

## Play one GIF on two sprites

Start with an unlocked Studio project and **Read + write**. Read `GET /diagrams/{diagramId}/studio` and check `capabilities.studioAnimatedGifs`. Set `STUDIO_BASE_VERSION` to its `baseVersion`. This example imports the three-color test file once, then places two copies on Stage. Save the generated batch so validation and commit use the same UUIDs.

```bash
node --input-type=module - "$STUDIO_BASE_VERSION" frontend/tests/fixtures/studio/three-colors.gif <<'JS'
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

const [version, path] = process.argv.slice(2);
const castId = randomUUID();
const actions = [
  { type: 'cast.gif.import', castId, name: 'Lights', data: readFileSync(path).toString('base64') },
  {
    type: 'sprite.place', spriteId: randomUUID(), castId, name: 'Left',
    position: { xPx: 40, yPx: 60, widthPx: 144, heightPx: 96 },
    gif: { mode: 'normal', loopCount: 0 },
  },
  {
    type: 'sprite.place', spriteId: randomUUID(), castId, name: 'Right',
    position: { xPx: 220, yPx: 60, widthPx: 144, heightPx: 96 },
    gif: { mode: 'fixed', fixedRate: 1, startFrame: 1, loopCount: 0 },
  },
];
console.log(JSON.stringify({ baseVersion: Number(version), actions }));
JS
```

Send the JSON as `data` to `visual_nerve_request` with method `POST`. Validate at `/diagrams/{diagramId}/studio/commands/validate` and commit at `/diagrams/{diagramId}/studio/commands`. Use an operation receipt for the commit. The import returns the member UUID in `id`. Refresh the project before [starting a run](#start-a-studio-run). The left copy starts red and changes every half second. The right starts green and changes once a second.

**Inspect playback.** Each entry in `state.score.gifFrames` contains `spriteId`, zero-based `frame` and `status` (`playing`, `paused` or `ended`). Match the frame index to `member.content.frames`. Each frame has a PNG `assetId` and `delayMs`. The browser stores composed PNGs and shares identical assets. The compressed GIF is only used during import.

| Placement setting | Effect |
| --- | --- |
| `mode: "normal"` | Use the file delays. This is the default. Zero delay uses 100 ms. |
| `mode: "fixed"` | Use `fixedRate`, an integer from 1 through 120 fps. Default 12. |
| `mode: "lockStep"` | Advance one image per Score frame. Only this mode stops during Score Hold or Wait. |
| `startFrame` | Start at a zero-based index in this member. Inspector displays the same index plus one. |
| `paused: true` | Hold the starting image until a script resumes playback. |
| `loopCount` | Override the file with 1 through 65,536 total plays, or 0 for continuous playback. A finite animation holds its last frame. |

Use `sprite.update` with `changes.gif` to replace the settings. Send `gif: null` to restore the member defaults. At the member level `content.loopCount` follows the source file. Omission plays once, zero repeats indefinitely and a positive value counts extra repeats after the initial play.

For scheduled sprites, supply `gif` on `sprite.placeAtPlayhead`. The playback settings determine initial span length. Continuous playback requests at least 90 frames. The next span and scene end can shorten the placement. In `lockStep`, `span.sourceOffsetFrames` skips that many source images. The other modes interpret the offset at 30 frames per second. A direct seek samples elapsed time from the start of the span, including authored tempo changes. Pausing the entire run freezes all three modes.

**Control a single placement in VNS 4.** Select **Left** in **GIF sprite · light** to bind the required text parameter `light`. Use `pause gif sprite light`, `set gifFrame of sprite light to 1`, `rewind gif sprite light` or `resume gif sprite light`. A trial shows `pauseGif`, `setGifFrame`, `rewindGif` or `resumeGif` with the resolved `spriteId`. [Try all four controls](../hugo/content/help/visual-nerve-script.md#control-two-copies-of-an-animated-gif).

**Limits.** Supply bare, padded standard base64 for one GIF87a or GIF89a of at most 8 MiB. The decoder accepts 1–256 frames with up to 4,096 pixels per side and a combined 16 million pixels. Each stored PNG must fit 2 MiB and the project's unique images must fit 8 MiB. With `cast.upsert`, `content.kind: "animatedGif"` accepts existing equal-size PNG references. Each `delayMs` must be a multiple of 10 in the range 0–655,350. Each GIF sprite supports its own pivot, opacity, transform and rectangular image collider. The member has no shared registration point. For Paint, per-image color changes, Matte, Trails or inclusion in a Film Loop, split the GIF into separate PNG members using **Import image sequence**.

### Place an animated GIF from a movie script

Read `GET /diagrams/{diagramId}/studio` and check `capabilities.studioRuntimeGifs`. In a blank Studio project, use just the `cast.gif.import` action from [the two-sprite example](#play-one-gif-on-two-sprites). Keep the unique member name **Lights**. Save this VNS 4 source with [movie scope](#attach-a-movie-or-scene-script).

```text
on startMovie
  place sprite 1 from member "Lights" at 40, 60 size 144, 96
  place sprite 2 from member "Lights" at 220, 60 size 144, 96
  pause gif sprite 1
  set gifFrame of sprite 1 to 2
end

on moviePointer
  if event.phase == "down" then
    resume gif sprite 1
    rewind gif sprite 2
  end if
end
```

1. Have the author review and allow the script in Studio. Start the run with the current `baseVersion` and send `{"kind":"play"}` to its `/controls` route.
2. Read `state.behaviors.runtimeSprites`. Match each `spriteId` with `state.score.gifFrames`. Both placements share one `castId`. Channel 1 holds the blue image at index 2 and channel 2 plays with the GIF's timing. Press the Stage to resume the left copy and rewind the right.
3. Pause the run and request a [captured trial](#try-a-studio-behavior-handler) of the pointer handler. The trace's read-only `runtimeGifSamples` identifies earlier GIF placements by `channel`, `spriteId` and `castId`. Leave these samples out of the request. The expected effects are `resumeChannelGif` for channel 1 and `rewindChannelGif` for channel 2. A fresh trial can target channels placed earlier in the same handler.
4. Reset the run and read the saved Studio project. The GIF remains in Cast. The two runtime sprites disappear and leave no saved Score channels.

### Use GIF palettes

Check `capabilities.studioGifPalettes` before sending `imageOptions` on `cast.gif.import`. In the [two-sprite example](#play-one-gif-on-two-sprites), insert these lines just before `console.log`. Both sprites will use the same new movie palette.

```js
actions[0].imageOptions = {
  mode: 'import', paletteId: randomUUID(), name: 'Light colors', useAsMovie: true,
};
```

Generate the action once so validation and commit refer to the same IDs. The result `id` identifies the GIF. Read the updated project to find the palette by `paletteId` and inspect the GIF's `content.frames[].paletteIndices`. Each array maps one composed PNG's color entries to zero-based movie slots. Retain the arrays when updating the animation with `cast.upsert`.

| `imageOptions` | What Studio saves |
| --- | --- |
| Omitted or `{"mode":"original"}` | Composed PNGs with their original colors. |
| `{"mode":"import","paletteId":"<new UUID>","name":"Light colors","useAsMovie":false}` | A new Cast palette alongside the original animation. Set `useAsMovie` to `true` to select that palette and map the frames. Use a fresh palette UUID different from `castId`. |
| `{"mode":"index"}` | Each pixel follows its original GIF table slot in the movie palette. Two equal colors in different slots can change independently. |
| `{"mode":"nearest"}` | Each source color follows the nearest movie color by squared RGB distance. The first slot wins a tie. |
| `{"mode":"convert","depth":4,"dither":true,"trimWhite":true}` | New PNGs at one [bitmap depth](#convert-a-bitmap) with a shared crop. Only outer rows and columns that are opaque white in every frame are removed. A fully white animation keeps its size. |

Import reads the global table and then local tables in file order. It retains each RGB value once, including unused colors, and needs 2–256 distinct colors. Index, nearest and indexed conversion need a movie palette. You can set it earlier in the same batch. For full color choose `"depth":"rgba"` and `"dither":false`. All choices preserve delays and repeat settings.

Each exact mapping needs at most 256 combinations of color, opacity and source slot in each composed frame. If they do not fit, use original colors or convert the animation. Switch off **Palette** to see the saved PNGs. For index and nearest this restores the source colors. For converted images it shows the colors saved during conversion.

[Try the same choices in Studio](../hugo/content/help/studio-templates.md#use-gif-palettes)

## Import and replace Cast images

The **Paint** window uses the same verified image storage. Saving the draft creates or replaces a PNG in a single undoable commit. A selection copied to a new Cast member can carry a translated `content.regPoint`. Read the saved revision for those values. Paint tools, temporary selections and onion skins stay outside the bridge and Player.

Send one of these actions through the Studio batch endpoint. The fields listed for each action are required and form its complete payload.

| Action `type` | Fields |
| --- | --- |
| `cast.image.import` | `castId` is a new UUID, `name` is the Cast display name, and `data` is the original image as base64. |
| `cast.image.replace` | `castId` is an existing image member's UUID and `data` is the replacement original as base64. The Cast name, registration point and existing sprite IDs are retained. Changing the original clears its palette mapping. |
| [`cast.image.convert`](#convert-a-bitmap) | Supply a new `castId`, `name`, `depth`, `dither`, `trimWhite` and exactly one of `sourceCastId` or `data`. |
| [`cast.image.palette`](#map-an-indexed-png) | `castId` is the image member's UUID and `choice` selects how to use the indexed PNG's palette. |

Encode PNG, JPEG or WebP originals as bare, canonical RFC 4648 base64 using the standard alphabet and required `=` padding. Use a single string without line breaks. The browser detects the format from the bytes and verifies PNG chunk checksums. It then decodes the image and derives its dimensions and SHA-256 digest. The decoded byte limit is 2 MiB per original and 8 MiB for distinct saved originals in the project. Images can be up to 4096 pixels per side and 16 million decoded pixels. The full encoded request must fit the bridge's 32 MiB transport limit. [Browser image preparation](../frontend/src/studio/images.ts) · [Bridge request limits](../API.md#crud-and-graph-operations)

Each committed image import, conversion or replacement returns `{type, id, assetId}`. The result's `id` is the supplied Cast UUID. The `assetId` identifies the saved original, which can be reused when the project already stores the same bytes. Replacement releases the previous original from the current revision when its last Cast reference is gone. Replacing with the same original keeps its `assetId` and leaves the revision unchanged if the batch makes no other edits. An ordered batch can import and place a sprite together using the new `castId`.

With **Read + write**, run the same batch through `POST /diagrams/{diagramId}/studio/commands/validate` to check the image bytes and references. Both validation and commit return 422 for invalid image data and 413 when an image or project exceeds its media limits. Successful validation returns only `{diagramId, baseVersion, actionCount}`. Commit through `POST /diagrams/{diagramId}/studio/commands` and reuse its reserved operation ID and identical batch for a retry.

Set `STUDIO_BASE_VERSION` from `GET /studio` and run this from the repository root to generate a batch using the example image. Save the output once because it contains newly generated UUIDs. Use that JSON as the MCP `data` argument or REST body.

```bash
node --input-type=module - "$STUDIO_BASE_VERSION" frontend/src/studio/template-fixtures/checkout-whiteboard.png <<'JS'
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

const [version, path] = process.argv.slice(2);
const castId = randomUUID();
const spriteId = randomUUID();
const data = readFileSync(path).toString('base64');
const actions = [
  { type: 'cast.image.import', castId, name: 'Checkout sketch', data },
  { type: 'sprite.place', spriteId, castId, position: { xPx: 40, yPx: 60 } },
];
console.log(JSON.stringify({ baseVersion: Number(version), actions }));
JS
```

### Convert a bitmap

Check `capabilities.studioBitmapConversion` in `GET /diagrams/{diagramId}/studio`. Use a test diagram because the sample selects a new movie palette. Substitute the current `baseVersion` and unused UUIDs. Validate at `POST /diagrams/{diagramId}/studio/commands/validate`, then send the identical batch to `POST /diagrams/{diagramId}/studio/commands`.

The file contains eight gray pixels inside a white border. The first conversion saves a full-color PNG. The second uses that new Cast member as its source and makes a one-bit copy.

```json
{
  "baseVersion": 1,
  "actions": [
    {
      "type": "cast.upsert",
      "member": {
        "id": "a2953d7c-59bf-4902-b0de-a832f4a2d950",
        "name": "Ink",
        "content": {
          "kind": "palette",
          "colors": [
            "#000000",
            "#ffffff"
          ]
        }
      }
    },
    {
      "type": "palette.set",
      "castId": "a2953d7c-59bf-4902-b0de-a832f4a2d950"
    },
    {
      "type": "cast.image.convert",
      "castId": "b84b554e-2c94-4021-a81d-c10f67ea2632",
      "name": "Gray with border",
      "data": "iVBORw0KGgoAAAANSUhEUgAAAAYAAAAECAYAAACtBE5DAAAAF0lEQVR4nGP4jwMwgIiGhgYUTFgCGwAAVVBTuXTcJoIAAAAASUVORK5CYII=",
      "depth": "rgba",
      "dither": false,
      "trimWhite": false
    },
    {
      "type": "cast.image.convert",
      "castId": "c8752f2c-2d46-48e2-ae3d-0561549f05df",
      "name": "Checkerboard",
      "sourceCastId": "b84b554e-2c94-4021-a81d-c10f67ea2632",
      "depth": 1,
      "dither": true,
      "trimWhite": true
    }
  ]
}
```

Read the project again. **Gray with border** is 6 × 4 pixels. **Checkerboard** is 4 × 2 pixels with `content.paletteIndices` equal to `[0,1]`. Place the two members side by side to compare them. With a fresh destination ID and `dither` set to `false`, the same gray maps to solid white because RGB 128 is slightly closer to 255 than to 0.

- **Source.** Supply the original PNG, JPEG or WebP as padded base64 `data` or pass a static image `sourceCastId`. The latter reads the saved file before any Cast palette mapping, sprite transform or tint. A direct upload saves only the converted PNG. Each conversion needs its own Cast UUID and name.
- **Several stills.** Repeat `cast.image.convert` in one batch with the same settings and distinct destination UUIDs. Each action trims its own image independently. For a common crop across a GIF, use [`cast.gif.import` with `imageOptions`](#use-gif-palettes).
- **Depth.** Integer `1`, `2`, `4` or `8` uses up to the first 2, 4, 16 or 256 colors of the current movie palette. `"rgba"` saves full color without a palette mapping and requires `dither: false`.
- **Options.** Send both booleans. `dither` distributes color error among nearby pixels. `trimWhite` removes outer rows and columns containing only opaque white before color conversion. An entirely white image retains its dimensions.
- **Limits.** Transparency is preserved. Different opacities of the same visible color require separate PNG slots. If the slots do not fit, choose a higher depth or full color. Each saved PNG must fit the 2 MiB image limit. The [project image limits](#import-and-replace-cast-images) also apply.

[Conversion rules](STUDIO_DEV_CONTRACT.md#bitmap-conversion) · [Try it in Cast](../hugo/content/help/studio-templates.md#convert-a-bitmap)

### Map an indexed PNG

Read `GET /diagrams/{diagramId}/studio` and check `capabilities.studioIndexedPng`. The sample imports a four-pixel indexed PNG and creates a Cast palette from the file's color table in one batch. Use the current `baseVersion` and two unused UUIDs. Set `useAsMovie` to `false` if you want to inspect the new palette before changing any colors in the movie.

```json
{
  "baseVersion": 7,
  "actions": [
    {
      "type": "cast.image.import",
      "castId": "f24a4237-2e5e-46ff-9d6c-588ac9b06ff4",
      "name": "Swatches",
      "data": "iVBORw0KGgoAAAANSUhEUgAAAAQAAAABCAMAAADO4v//AAAADFBMVEX/AAAA/wD/AAAAAP/sfQRUAAAABHRSTlP//4D/xY8jQAAAAA1JREFUeJxjYGBkYgYAAA8AB4SOmW0AAAAASUVORK5CYII="
    },
    {
      "type": "cast.image.palette",
      "castId": "f24a4237-2e5e-46ff-9d6c-588ac9b06ff4",
      "choice": {
        "mode": "import",
        "paletteId": "4cb52aa7-e21a-48a6-afd8-f6ac4a9fbef4",
        "name": "Swatch colors",
        "useAsMovie": true
      }
    }
  ]
}
```

Validate with `POST /diagrams/{diagramId}/studio/commands/validate`, then send the same batch to `POST /diagrams/{diagramId}/studio/commands`. Both result IDs identify **Swatches**. Only the image import returns an `assetId`. With `useAsMovie: true`, check that `project.paletteCastId` equals the new palette UUID. The source table contains red, green, red and blue. The Cast palette keeps the first occurrence of each RGB value. The image's `content.paletteIndices` is `[0,1,0,2]`. The two reds share slot 0 and keep different alpha values.

Reuse `cast.image.palette` with the image UUID and one complete `choice` object.

| Choice | Effect |
| --- | --- |
| `{"mode":"original"}` | Remove the image mapping. Keep the movie palette and the palette Cast member. |
| `{"mode":"index"}` | Use the original zero-based slot numbers. For this file the result is `[0,1,2,3]`. A missing movie slot leaves the source color unchanged. |
| `{"mode":"nearest"}` | For each source entry choose the movie slot with the smallest squared RGB distance. The first slot wins a tie. |
| `{"mode":"import","paletteId":"<new UUID>","name":"Swatch colors","useAsMovie":false}` | Create a palette in Cast. Keep the current movie palette and any mapping on the image. |

Only static indexed PNGs support this command. **Index** and **Nearest** require an existing movie palette. **Import** requires at least two distinct RGB entries. An existing `paletteId` returns 409 `STUDIO_ID_CONFLICT`. An unsupported image or missing movie palette for remapping returns 422. [Read the mapping rules](STUDIO_DEV_CONTRACT.md#indexed-png-colors).

## Create the checkout presentation through MCP

With **Read + write**, create an ordinary process simulator diagram using `POST /diagrams` with `{"name":"Checkout from MCP","type":"process-simulator"}`. The diagram starts with the simulator's starter model and an empty Studio document. Read the diagram version with `GET /diagrams/{diagramId}` and the empty Studio document with `GET /diagrams/{diagramId}/studio`.

From the repository root, use `DIAGRAM_VERSION` from the saved graph to prepare the synthetic checkout model. Send the JSON as MCP `data` or the REST body for `PUT /diagrams/{diagramId}/simulation`. This replaces the starter model. The diagram gets its own node and connection IDs, so you can repeat the recipe on another diagram in the same workspace.

```bash
node scripts/studio-checkout-batch.mjs --model "$DIAGRAM_VERSION"
```

Read `GET /diagrams/{diagramId}/studio` again and set `STUDIO_BASE_VERSION` to that response's `baseVersion`. Generate the authoring batch once for validation and commit.

```bash
node scripts/studio-checkout-batch.mjs "$STUDIO_BASE_VERSION" > checkout-studio-batch.json
```

Send the JSON object as `data` with `visual_nerve_request`, method `POST` and path `/diagrams/{diagramId}/studio/commands/validate`. Omit `operationId` for validation. Commit the same object with method `POST` and path `/diagrams/{diagramId}/studio/commands` at the validated revision. The ordered batch creates shared Cast members, independently configured checkout sprites, Score scenes and spans, markers, cues and v4 source attachments. [Checkout batch script](../scripts/studio-checkout-batch.mjs)

To reserve a receipt for a commit, run start or live run control, call `visual_nerve_request` with `{"path":"/operations","method":"POST","data":{}}` and use the returned `operationId` on that write. For REST, send the same JSON as the body at `/api/v1` and pass the reserved ID in `X-Visual-Nerve-Operation-Id` for those writes. On `OPERATION_OUTCOME_UNKNOWN`, inspect `GET /operations/{operationId}` or retry the exact original path, method and JSON with the same ID. Reusing the ID for a different request returns `OPERATION_CONFLICT`. A reload or revoked grant may remove receipt recovery. Read saved state before issuing fresh work. [Operation receipts](MCP.md)

Open the diagram in the browser. Select **Checkout staff A** on Stage. To check a round trip through the editor, change **Sprite name** in Inspector to **Lead checkout cashier**. Wait for **Saved** and read the updated sprite and revision through `GET /diagrams/{diagramId}/studio`.

With that sprite selected, choose **Checkout staff opacity** in **Saved Behavior** in Inspector. Open **Code** from **Window**, set **Frame for code** to 60 and choose **Present the rush** in **Saved Behavior**. Use **Review saved source** and **Allow saved source** for both definitions. The second staff sprite uses the reviewed source with its own parameter value. Execution requires this separate local source approval.

Call `POST /diagrams/{diagramId}/studio/runs` with the current version and the same playback inputs. Then call `POST /diagrams/{diagramId}/studio/runs/{runId}/controls` with `{"kind":"play"}`. The body below uses `4` as an example `baseVersion`. Replace it with the current value returned by `GET /studio`.

```json
{
  "baseVersion": 4,
  "seed": 42,
  "durationSeconds": 8,
  "queueSignals": {
    "upper": 20,
    "lower": 10,
    "upSignal": "rush",
    "downSignal": "normal"
  }
}
```

Run creation can include a saved simulation `scenarioId`. Omit it to use the default model. The run projection carries the selected ID when supplied. Poll the run until completed. Inspect `state.trace` for frame 0, the queue signal and arrival at frame 60, the frame source's `present-rush` signal and arrival at frame 30, then the lower crossing back to frame 0. `state.behaviors.trace` identifies the two sprite attachments and their distinct opacity proposals plus the frame source and code location. To compare a separate UI run, keep a copy of the first observation, then start the same scenario in the browser and read its `activeRunId` through `GET /studio`. Compare `baseVersion`, `seed`, `durationSeconds`, any `scenarioId`, `state.inputs`, `state.model` and the ordered traces at equal logical ticks. `state.inputs` retains the executed Score inputs with their assigned tick and sequence. `pendingInputs` counts accepted inputs awaiting execution. Reset clears the input journal and the controls leave the authored revision intact.

For a control comparison, queue `{"kind":"signal","signal":"checkout-parity-probe"}` while each run is paused at tick zero, then choose Play. In a UI-started run, use Score **Reset** before queuing the signal. The probe appears in the ordered input journal.

Pause a started run or wait for completion and close any Score preview. Choose **Verify replay** in Score or Explore, or send `{"kind":"replay"}` to `/controls`. Explore-only runs support verification without authored Score scenes. The browser rebuilds the original capture with the recorded commands and compares the model, Score, physics, Behavior state and pending inputs before the rebuilt runtime takes over. The original boundary and run ID remain available to **Play**. The control response and later GET include `lastReplay:{version,tick,commandCount,inputCount}`. A running or divergent run and overlapping verification return 409. Play and replay also return 409 while Reset awaits publication of the rebuilt run. A new live command interrupts the pending request with 409 and discards any late verification receipt. A visible tab returns 504 after 30 seconds without verification progress or a result. In Score or Explore, **Cancel replay** ends the request and keeps the current playback boundary. This history lives in the current browser session and holds up to 16,384 successful playback and control commands per reset. Reset or Stop releases it. The control requires the same write grant and captured source approvals as live playback.

For native shared-staff reinforcement, apply reviewed Work-node Behaviors through the ordinary versioned Behavior commands. Request `useModelBehaviors: true` to capture these bindings with the selected scenario's enabled flags and parameter overrides. Supply `queueSignals.closeReserveNodeId` using the canonical Work ID when the scenario should close that reserve at its lower crossing. Review each exact participating model source separately in the browser. [Behavior commands](BEHAVIOR_LANGUAGE_CONTRACT.md)

## Create markerless network redundancy through MCP

With **Read + write**, call `POST /diagrams` with `{"name":"Redundancy from MCP","type":"process-simulator"}`. Read the new diagram's version with `GET /diagrams/{diagramId}`. Use it as `DIAGRAM_VERSION` in the following command and submit the output to `PUT /diagrams/{diagramId}/simulation`. The two outgoing router connections use portable aliases in both the rule and fallback.

```bash
node --input-type=module - "$DIAGRAM_VERSION" <<'JS'
const work = (id, name) => ({
  id, name, type: 'work', work: { processingSeconds: 0.35, capacity: 1, queueDiscipline: 'fifo' },
});
const edges = [
  ['arrivals-router', 'arrivals', 'router'],
  ['primary-route', 'router', 'primary'],
  ['reserve-route', 'router', 'reserve'],
  ['primary-delivered', 'primary', 'delivered'],
  ['reserve-delivered', 'reserve', 'delivered'],
].map(([id, sourceNodeId, targetNodeId]) => ({
  id, sourceNodeId, targetNodeId, travelSeconds: 0.25,
}));
const model = {
  type: 'process-simulator', schemaVersion: 1, currency: 'SEK',
  description: 'One item arrives per second at the initial load. Connections take 0.25 seconds. The router tries the primary path, then the reserve. Arrivals fail at the router if both routes are closed.',
  particleTypes: [{ id: 'item', name: 'Item', color: '#2563eb', revenue: 0,
    complexity: { min: 1, max: 1 }, priority: 1 }],
  nodes: [
    { id: 'arrivals', name: 'Arrivals', type: 'source',
      source: { particleTypeId: 'item', ratePerHour: 3600, distribution: 'regular' } },
    { id: 'router', name: 'Route arrivals', type: 'router', router: {
      mode: 'first-match', rules: [{ edgeId: 'primary-route' }], fallbackEdgeId: 'reserve-route',
    } },
    work('primary', 'Primary path'), work('reserve', 'Reserve path'),
    { id: 'delivered', name: 'Delivered', type: 'outcome',
      outcome: { status: 'completed', revenue: false } },
  ],
  edges, resources: [], improvements: [], scenarios: [],
  defaults: { seed: 42, durationSeconds: 8 },
};
console.log(JSON.stringify({ baseVersion: Number(process.argv[2]), model }));
JS
```

Save the returned graph body as `redundancy-graph.json`. Its canvas nodes and edges carry both their `externalId` alias and canonical `id`. The saved simulation uses the canonical IDs, including inside the router. Read `GET /diagrams/{diagramId}/studio` and use its current `baseVersion` below. Run the command once so the controls retain the same UUIDs at validation, commit and retry.

```bash
node --input-type=module - "$STUDIO_BASE_VERSION" redundancy-graph.json > redundancy-studio-batch.json <<'JS'
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

const [version, path] = process.argv.slice(2);
const { nodes, edges } = JSON.parse(readFileSync(path, 'utf8'));
const route = (alias, label) => ({
  label, unit: '', target: { kind: 'edge-enabled', edgeId: edges.find(({ externalId }) => externalId === alias).id },
  input: { kind: 'boolean', initial: true },
});
const controls = [
  {
    label: 'Offered load', unit: 'items/hour',
    target: { kind: 'source-rate', nodeId: nodes.find(({ externalId }) => externalId === 'arrivals').id },
    input: { kind: 'number', initial: 3600, min: 0, max: 7200, step: 1800 },
  },
  route('primary-route', 'Primary route'), route('reserve-route', 'Reserve route'),
];
const actions = controls.map((control) => ({
  type: 'exploreControl.upsert', control: { id: randomUUID(), ...control },
}));
console.log(JSON.stringify({ baseVersion: Number(version), actions }));
JS
```

With the same write grant, send the generated batch as `data` to `POST /diagrams/{diagramId}/studio/commands/validate` and then to `POST /diagrams/{diagramId}/studio/commands`. Reserve an operation ID for the commit as in the checkout recipe. This markerless project contains native routing and typed Explore controls. Its playback requires no Behavior source approval.

Open the diagram in the browser and choose **Explore**. Under **Edit Explore controls**, rename **Offered load** to **Traffic demand** and save it. After **Saved**, read the revised control and version through `GET /studio`. During playback, let one item take **Primary route**, switch it off and watch subsequent items take **Reserve route**. Switch off the reserve until a new delivery fails, then reopen it and watch deliveries resume.

For an exact comparison across the editor, REST and MCP, stop that run first. For each API run, start paused with the current saved version, seed 42 and duration 8 seconds. Use `{"kind":"explore-set","controlId":"<saved UUID>","value":5400}` to set demand, then send the same kind of input to turn off primary, turn off reserve and reopen reserve. Send each input while paused and wait for it to be applied before the next. In the editor, apply those four changes before choosing **Play Explore**. Their input ticks are 0, 3, 6 and 9 (one millisecond apart). Play and compare the completed run at tick 24,000, including the input journal, model events and metrics. Route events use the reserve connection and the saved control definitions stay unchanged.

To try the same run in Player, choose **Window → Export Player package**, select all three viewer controls and review the package with seed 42 and duration 8 seconds. Open the audience preview and apply the same four inputs before choosing **Play**. The completed Charts readout shows the reserve as the last route and the same number of deliveries.

## Step and loop a live Score

Read `capabilities.scoreTransport` on the Studio projection. Use **Read + write** and a run with a captured scene of at least 18 frames. Send each payload to `POST /diagrams/{diagramId}/studio/runs/{runId}/controls` through REST or as `data` with `visual_nerve_request`.

1. On a Ready run, send `{"kind":"loop-range","sceneId":"<scene UUID>","firstFrame":12,"endFrame":18}`. The opening runs at frame 12 and pauses there. Check `state.score.loopRange`. The interval includes 12 through 17.
2. Send `{"kind":"step-backward"}`. The live Score wraps to frame 17. Send `{"kind":"step-forward"}` to return to 12. Confirm both visits in `state.trace` and both controls in `state.inputs`. Each step runs a new Score arrival at the next legal tick. It does not rewind the model or undo script effects.
3. Send `{"kind":"play"}`. Check the trace for a `range-loop` arrival after the last selected frame. Tempo, waits, Hold, frame scripts and the run duration still apply. Use a range without waits or jumps for this example.
4. Send `{"kind":"pause"}`, then `{"kind":"clear-loop"}`. The run remains paused. A loop change during playback applies on the next eligible boundary. Reset and a jump outside the selected interval also clear the loop. The controls leave the saved project unchanged.

Use whole frames within a single captured scene. Unknown scenes, empty or reversed intervals, out-of-bounds frames and extra fields return 422. Steps require a started, paused live Score. Stepping beyond the scene without a loop, clearing an absent loop, sending a command from preview or stepping or changing a loop while paused with queued user inputs returns 409. Use Play to apply earlier queued commands before pausing and trying again.

## Send a Score signal

Read `state.score.waits` and the top-level `resetRevision` from the same live run response. When `GET /studio` reports `capabilities.scoreSignalResetRevision: true`, send `{"kind":"signal","signal":"rush","arrivalOrdinal":3,"resetRevision":0}` to that run's `/controls` endpoint with **Read + write**. The revision is a nonnegative safe integer and requires a positive safe-integer ordinal. A mismatched revision returns 409 before queuing the guarded signal. An ordinal without the revision addresses an occurrence in the current playback. Omit both values to address any live wait with the exact signal name.

The bridge waits for the Worker to queue a `signal`, `hold`, `resume`, `next`, `goto` or [`wait-input`](#wait-for-input-or-a-timer) input before it returns success. A paused live run applies those inputs on an eligible boundary after Play. A Reset awaiting publication returns 409 before queuing any of these inputs. Read the rebuilt run and use a fresh operation ID for a new command. A pending or active Score preview rejects new live Score inputs with 409 and preserves the existing queue. Use `leave-preview` before sending a new input. A completed or failed run, a full input queue or an exhausted input boundary also returns 409. When confirmation is missing after 10 seconds, the request returns 504 and the input may have been accepted. Inspect the original operation receipt and the current run before issuing a fresh command.

In Studio, **Hold Score on Play**, **Resume Score on Play**, **Next frame on Play**, **Go to marker on Play** and **Send signal** queue their inputs during a global pause of a started Score. Hold and Resume remain independent choices until playback runs the queued commands. Score shows the number of inputs queued for Play regardless of which surface submitted them.

Live **Go to marker** uses the marker names and frames captured by the run. REST and MCP `goto` take a `markerId` from that capture and return 422 for an uncaptured marker before queuing. Start a new capture to use marker edits.

The worker checks the occurrence at the scheduled boundary. If the run has since left that occurrence, `state.trace` records a signal with `outcome: "ignored"`. A later wait for the same name stays active. The executed input journal keeps the signal and ordinal. Read the waits again after each Reset. An identical retry with the same retained operation ID uses the original receipt.

## Activate a Stage sprite

The Studio projection reports `capabilities.spriteActivation` on hosts that support ordered sprite inputs. Start a run with **Read + write** at the saved revision. Any enabled Behavior in the capture requires exact source review in the browser. Send `{"kind":"sprite-activate","spriteId":"<sprite UUID>"}` to the run's `/controls` endpoint via REST or MCP.

The worker returns `acceptedActivationTick`. A globally paused run queues the activation until Play. `state.inputs` records the executed input with `input: "api"` and its actual tick. The same journal uses `pointer`, `touch` and `keyboard` for direct Stage or Player interaction. A sprite that becomes inactive before the assigned boundary records an `inactive` Score trace. The worker applies this check to scripted artwork and Cast buttons that point to a marker. A handled script activation reports the receiving sprite, binding, input and source location in `state.behaviors.trace`.

A direct Stage or Chart activation in Studio can queue its input and start playback. If a later Pause arrives while the activation acknowledgement is pending, the run stays paused. An admitted input remains queued and runs once after Play. Reset clears admitted inputs and discards queued Stage and Chart activations from before publication of the rebuilt run.

An unknown sprite or a sprite without a captured activation returns 422. A terminal run or a seek preview returns 409. Use an ordinary reserved operation ID for retries, which recover the original acknowledgement. An activation changes the run and its journal. The authored revision and Undo history remain intact. [Stage activation language](BEHAVIOR_LANGUAGE_CONTRACT.md#studio-version-4-stage-activation)

## Activate a Chart node

When `GET /studio` reports `capabilities.chartActivation: true`, use **Read + write** to send `{"kind":"chart-activate","nodeId":"<saved UUID>"}` to the existing run's `/controls` endpoint. Use a Chart node with a binding saved when the run started. Read the current saved bindings in `project.chartBindings` to select a node for a new run. The worker uses the same captured binding as clicking the node in Studio's **Preview** mode. A later binding edit applies when you start a new capture.

The worker returns `acceptedActivationTick`, the scheduled Score boundary. A paused run queues the activation until Play. When the input executes, `state.inputs[].chartActivation` records the captured `nodeId`, `bindingId` and `markerId`. The Score arrival trace carries the binding and destination marker. An identical retry with the same reserved operation ID returns the original tick for the same queued input. The saved project and Undo history remain intact.

An invalid UUID, unknown node or node without a captured binding returns 422. A Score preview, terminal run or Behavior fault returns 409. The connected Studio browser checks the originating vault session and grant. [Run controls schema](openapi.yaml)

## Inspect and edit a physical sprite

Create an ellipse Cast member and place its sprite, or open a project with an existing placed ellipse. Use `physics.enable` with its sprite UUID. This creates or retains that sprite's linked circle body. Do the same for a rectangle sprite to create the static floor. Use `GET /studio` to inspect `project.physics`, the sprite's `bodyId` and the linked `project.bodies` records. The body ID and collider ID stay stable when material properties change.

When `capabilities.physicsEnableBodyId` is true, add a new UUID as `bodyId` to `physics.enable`. Use that ID in later `physics.body.update`, `physics.link` or `physics.scenario.upsert` actions in the same validated batch. The result `id` is the body's UUID. Omitting `bodyId` lets Studio allocate one for a sprite without physics and preserves the link of an already linked sprite. Supplying the already linked ID also preserves the link. Requesting an existing body ID for an unlinked sprite or a different body ID for a linked sprite returns `409 STUDIO_ID_CONFLICT` at the action's `bodyId`.

Use `{"type":"physics.link","spriteId":"<sprite UUID>","bodyId":"<saved body UUID>"}` to share a saved body with another Stage sprite. The sprite retains its visual transform as an offset from the body. An explicit `bodyId: null` detaches the sprite and keeps both records. Linking returns the sprite UUID and leaves the revision unchanged if the same link is already saved. An incompatible transform track or property binding prevents the edit. Existing runs retain their captured links. In Studio, make the same edit with the sprite's **Linked physics body** selector in Inspector.

Inspector uses the same body creation and link rules. It publishes these changes after the encrypted save and compares a retried choice with the current saved link.

Submit the following as `actions` in a batch at the current version, replacing the example UUID with the ellipse sprite's ID. Mass is measured in kilograms and gravity in metres per second squared. The linear damping field applies to dynamic bodies.

```json
[
  {
    "type": "physics.material.update",
    "spriteId": "00000000-0000-4000-8000-000000000033",
    "changes": {"massKg": 2, "restitution": 0.8, "friction": 0.3, "linearDamping": 0.1}
  },
  {"type": "physics.gravity.update", "gravityMps2": 9.81}
]
```

Use `physics.body.update` with `bodyId` and `changes` to set body type, collider geometry, collision flags, initial velocity or material. A kinematic body has initial velocity and accepts live velocity commands. For example, set `changes` to `{"type":"kinematic","collider":{"kind":"rectangle","widthM":2,"heightM":0.5},"velocity":{"xMps":1}}`. Use `physics.world.update` with `changes` to edit `gravityMps2` and `impactThresholdNs`.

The batch validates these fields with the same model as Inspector and checks the requested `baseVersion` when committing them. Inspector lets users retry an encrypted write using the reviewed field values.

The same body update accepts a nonempty partial `changes.pose` with `xM`, `yM` and `rotationRad`. For example, use `{"pose":{"xM":3,"rotationRad":1.5707963267948966}}` to change X and rotation while retaining the saved Y. World Y increases upward and positive rotation is counterclockwise. Each linked sprite follows the edit with its own offset. Inspector's **Physics world** exposes these fields for every saved body, including bodies without a sprite.

Use `{"type":"physics.body.remove","bodyId":"<body UUID>"}` in an authoring batch to remove a saved body and detach its sprites. Their artwork, transforms and Score placement are retained. The removal also updates its saved physics scenarios. Presentation bindings that read the body use authored sprite values in future runs. The action succeeds without changing the revision if the body is already absent. Validation returns `422 STUDIO_BODY_IN_USE` if an attached Studio Behavior targets the body in a command or compares an event identity with the body or collider ID. Retarget that reference or remove the attachment before deleting the body. An existing run stays bound to its capture.

## Choose a physics scenario

Send `physics.scenario.upsert` with `scenario: {id, name, initialBodyIds}` in a Studio authoring batch. Use a new UUID to create the scenario and reuse that ID to edit it. Each starting body UUID must appear once and belong to the same saved physics world. An empty list starts with all bodies absent. The document may contain up to 64 physics scenarios. Use `physics.scenario.remove` with `scenarioId` to remove one. A referencing Explain reset step returns `422 STUDIO_PHYSICS_SCENARIO_IN_USE`. Retarget or remove the step first, including earlier in the same batch if needed. Deleting a saved body removes its ID from saved scenarios in the same edit.

The batch checks `baseVersion` when committing and uses the same scenario validation as Inspector. Inspector keeps a failed draft available for retry and asks for a fresh review when the saved scenario changes.

Read `project.physicsScenarios` from `GET /studio` and send `physicsScenarioId` on `POST /studio/runs` to start the named variant. The run response reports its selected `physicsScenarioId`. An unknown ID returns 422. Omit the field for **All bodies**. The optional native `scenarioId` can be used in the same request. Reset and verified replay use the captured membership. Runtime `add` still accepts the ID of an initially absent body from the same capture.

To prepare a Player package use `options.physicsScenarioId` for the default and `selection.physicsScenarioIds` for additional variants that the audience may select. The named default is included automatically. The package can always start with **All bodies**. [Player scope and review](STUDIO_PLAYER_PACKAGE.md#review-and-download)

## Send live physics commands

Start a worker at the saved revision. Send `{"kind":"physics-command","command":{"kind":"impulse","bodyId":"00000000-0000-4000-8000-000000000033","x":4,"y":0}}` to the run's `/controls` endpoint with the saved **body** UUID. Use `force` for one solver step in newtons or `velocity` to set a kinematic body's speed in m/s. The latter also accepts `angularRadps`. Read elapsed solver ticks in `state.physics.tick` and body poses and velocities in `state.physics.bodies`. `state.physics.contacts` carries normalized begin, impact and end rows. `state.physics.commands` reports applied commands and source. These journals and `state.inputs` record the logical run tick. An Explore edit while paused advances the model and leaves the solver stopped until Play. Pause freezes the world. Queued commands apply on the next eligible step after Play. Hold keeps physics running while Score waits. Reset restores the captured pose, velocity, properties and journals. [Physics authoring and playback](STUDIO_DEV_CONTRACT.md#physics-units-and-lifecycle)

Reset clears physics input queued for the prior playback state. New physics commands return 409 while Reset awaits publication. Read the updated run and submit any intended input again with a fresh operation ID.

With `capabilities.decimalPhysicsVectors`, Studio v4 scripts accept decimal literals, parameters and locals for X, Y and optional angular velocity. For example, `apply impulse 0.75 -1.25 to body target` uses the same component limits as a live impulse command on that saved dynamic body. [Physics script reference](BEHAVIOR_LANGUAGE_CONTRACT.md)

Use `{"kind":"remove","bodyId":"<body UUID>"}` or `{"kind":"add","bodyId":"<body UUID>"}` as the nested physics command to change the membership of a body captured by the run. Add restores its saved initial state. For a held force, play the run and send `{"kind":"force-start","bodyId":"<body UUID>","forceId":"<gesture UUID>","x":60,"y":0}`. Send `force-stop` with the same body and gesture UUID to release it. Each gesture uses a fresh UUID. A release accepted before its start retires that token. Read current tokens under `state.physics.heldForces`.

A successful physics control includes `acceptedPhysicsTick`, the selected fixed solver tick. Paused Explore edits preserve that tick, while the actual logical application tick can move later on the run timeline. Concurrent REST and MCP retries with the same reserved operation ID submit one command and return the same acceptance tick. A malformed command returns 422. A state conflict returns 409 and the run can accept subsequent commands. After an interrupted reply, recover the original receipt before issuing a new operation. [OpenAPI](openapi.yaml)

Physics, Explore, activation and Reset requests return 504 when the browser receives no Worker confirmation within 10 seconds. Reset interrupts older live commands still awaiting dispatch or confirmation with 409. New Score, Explore, physics and Chart or Stage activation inputs return 409 until publication of the rebuilt run. An interrupted input may have affected playback before Reset. A Reset may have taken effect before its reply timed out. Recover the original receipt and inspect the current run state or input journal before submitting a fresh operation. Studio's local **Pause**, **Reset**, **Stop** and held-force release can proceed while an input is awaiting confirmation.
