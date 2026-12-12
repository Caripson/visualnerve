# Visual Nerve Studio development contract

Charts, Stage, Score and Player are views of one editable project. The saved project owns definitions and stable references. A run owns a capture of those definitions and the state produced by executing them. Each view reads a projection. The existing charts, simulation engine and Visual Nerve Script hosts remain the authorities for their respective model values, event order and source execution. [CAR-342](https://linear.app/caripson/issue/CAR-342) · [Development baseline](STUDIO_DEV_BASELINE.md)

## Project and compatibility

Use the native Graph envelope `format: "visual-nerve", formatVersion: 1` internally. Studio occupies the reserved optional field `diagram.settings.studio` with `schemaVersion: 1`. An absent field means Studio is disabled. A legacy diagram opens with Score closed, uses its existing graph, simulator, Behaviors and presentation, and saves without creating Studio data. Enabling Studio is an explicit authoring operation. It can start with empty collections and an empty scene. Panel positions, visibility, camera and playhead selection are local view preferences.

For development, run `VITE_VISUAL_NERVE_STUDIO_DEV=1 npm run dev -- --port 5183 --strictPort` from `frontend`. Open the loopback origin with `?studio=1` to select the dedicated encrypted workspace. Its IndexedDB database is `visual-nerve-studio-dev-vault`. Import a copy of an existing project using the existing native format.

A staging build with `VITE_VISUAL_NERVE_STUDIO_PREVIEW=1` offers the same Studio workspace at [the staging preview](https://visualnerve.caripson.com/app/?studio=1). The flag accepts only the staging HTTPS origin and its app route. The explicit `studio=1` entry opens a separate encrypted Studio vault in that browser. The ordinary staging workspace has its own storage. Connecting a local bridge still requires an origin allowlist and an explicit grant in the open workspace.

In Studio, **New diagram → Studio examples → Blank Studio** starts a project with an empty Cast, a Stage frame and one Score scene with a sprite channel. Stage, Cast and Score open in the default desktop layout. On narrow screens the template starts on Stage and offers the standard surface and panel switches. A named or personal layout can arrange them differently. The ordinary **Blank** diagram keeps the standard Charts workflow. [Create via REST or MCP](STUDIO_DEV_MCP.md#create-a-studio-template-copy)

### Development workspace controls

**Charts** edits the native diagram and shows Process Simulator results. **Stage** displays and edits sprites in a separate viewport with its own zoom and **Fit Stage** control. On narrow layouts, use the **Charts** and **Stage** buttons to switch canvases. Use **Window** in the top menu bar to show or hide **Charts**, **Stage**, **Cast**, **Inspector**, **Score** and **Code** while the live run continues. **Code** is an independent panel for frame Behaviors. Choose **Frame for code** or use **Use playhead** to open the current scene and frame. The **Window** menu also offers **Reset panels**. **Workspace fullscreen** keeps the editor surfaces and panels available. **Stage fullscreen** shows the presentation below the site navigation and offers **Play**, **Pause** and **Reset** for a project with a Score. The site links stay available in both fullscreen modes. On narrow screens, open **⋯** in the top right for the remaining site links.

The explicit **Bring Charts to front** and **Bring Stage to front** actions save the foreground surface in the personal layout. A named layout restores this choice with the floating rectangles. Pointer and keyboard focus can raise a window during the current session. Project revisions, run captures and bridge operations are independent of these preferences.

Stage has a vertical tool strip for selecting, drawing and placing text and buttons. In a short Stage, scroll the strip independently of the canvas or tab through its tools. With focus on Stage, **U** activates the last shape tool, initially rectangle. **Shift+U** switches between rectangle and circle. **T** selects text. Each successful shape draw keeps its tool active for another shape. **V** or **Escape** returns to **Select and move**. Stage drawing is available in Build with the run stopped. The editing playhead can be on a scrubbed frame.

Use the arrow keys to position a Stage outline, **Shift + arrows** to resize it and **Enter** to place it. Resizing the Stage panel keeps the outline visible while preserving its Stage coordinates. The placement uses the Score scene, channel choice and frame selected when the keyboard outline began.

Use **Zoom In**, **Zoom Out** and **Fit Stage** in the bottom-right corner by touch or keyboard. The controls form a horizontal row when the Stage viewport is short. Scroll the row or tab through its controls if a floating Stage is too narrow to show the full row.

Choose **Stage layer order mode** in **Inspector → Stage**. New Studio projects use **Score channels**. At the displayed frame, active timed sprites are ordered back to front by their Score channels. A sprite can change depth when it starts a later span on another channel. Untimed sprites keep their positions among the saved layer slots. **Saved sprite order** uses the `sprites` collection from back to front and is the default for projects that have no saved order mode. Select a sprite and use **Stage layer order** in Inspector to move it one layer or to either end in the saved order. A layer move keeps the sprite ID, transform, geometry lock and Score references. Stage, PNG/SVG export and Player use the same layer projection. A run or prepared package uses the project and order mode it captured. [Batch fields](STUDIO_DEV_MCP.md#edit-saved-studio-objects)

Drawing a shape, creating text or a button, dropping an image file, or dragging visual Cast content onto Stage in Build saves its sprite and Score span in one edit. A new Cast member is saved in that same edit. At the stopped playhead, placement first tries the channel selected in Score if it is free and has not been explicitly hidden. Otherwise it tries a free solo channel, the selected sprite's free visible channel, and then the first free visible channel. It creates a channel when needed. If a placement falls outside the solo channel, Studio ends solo so the new sprite stays visible. Channels marked hidden retain that setting. The span ends where the next span begins on its channel or at the scene end. Video uses up to its source duration. Dropped images retain the scene, channel choice and frame selected when the file was dropped while decoding runs. Initial placement puts the new sprite behind sprites active on higher channels while preserving the existing sprites' relative order. Placing visual Cast content directly in Score centers the new sprite in the saved Stage frame even while Stage is closed. An unframed Stage uses the visible view center when available and the world origin when closed.

A rectangle or circle stays an outline until its encrypted save completes. After a write failure, **Retry save** or **Enter** uses the original bounds, scene, frame and channel choice. Studio checks channel availability against the saved project again before placement. **Escape** discards the failed drawing. Closing Stage within the same editing session keeps its outline available when you reopen the panel.

**Inspector → Add to Score** places the existing sprite at the displayed Score frame and prefers the free visible channel selected in Score. An untimed sprite follows the stopped Stage placement rules and opens Score if it was closed. With Score open, a timed sprite can be placed again in the same or another scene. Its original spans, Cast member, transform, attachments and saved layer order stay intact. The new span is selected and any open run keeps its captured project. An additional still placement defaults to 30 frames unless a personal placement duration is set. It ends before the next occupied range on the channel or for that sprite in the scene. The edit is rejected if the sprite is already present at the chosen frame in that scene. REST and MCP use `sprite.scheduleAtPlayhead` for untimed sprites and `span.upsert` to create an explicit additional span. [Timed bridge placement](STUDIO_DEV_MCP.md#place-artwork-at-the-score-playhead)

Drawing a shape, text or button on Stage saves its original dimensions on the Cast member. Resize one sprite or remove the last placement and the next placement still uses the saved Cast dimensions. Explicit width and height override the Cast dimension on their corresponding axes. Studio retains the placement rules for older members without a saved size. [Cast content fields](STUDIO_DEV_MCP.md#edit-saved-studio-objects)

When you draw on Stage, an open Score panel scrolls to the selected placement and an open Cast panel scrolls to the selected original. Focus stays on Stage. Reopen either panel from **Window** if you need it. Cast keeps its search and type filters. Clear the filters or choose **Show selection** to find a hidden original.

Cast displays the saved name and keeps an unused member in the list until the encrypted rename or deletion completes. If a rename fails, the form keeps the draft for retry. If the saved name changes while the form is open, close it and reopen **Rename** to start from the newer version. A failed deletion keeps the selected member and reports the error in Cast. Each successful change is one Undo step.

When deleting a Studio Behavior from Cast or the Behavior library, review the saved definition and attachment counts. The confirmation stays open until the encrypted write completes. If the source or its attachments change while the confirmation is open, reopen it to review the new selection before deleting. A write failure keeps the saved definition and its attachments available for retry. Undo restores the authored definition and attachments and requires a new source approval before they can run.

Draw a text box or button on Stage and type in the new area. Click elsewhere on Stage or choose **Create content** to finish. For a button, **Enter** also finishes. For multiline text, use **Cmd/Ctrl + Enter**. **Escape** discards the placement before it changes the document. **Content settings** offers typography and an optional Score action before saving. Choose **Edit content** in Cast to change shared content after placement. The Director tutorial enters text on printed page 45 and creates a button on pages 49–50.

An unsaved Stage caption stays in its editing session while the author rearranges or closes Stage, switches to Explore, previews Stage or plays Score. The draft returns to Build with its original drawing bounds and Score placement. Locking or reopening the document clears the draft.

A newly drawn caption or button becomes a Cast member, sprite and Score span together when the encrypted save succeeds. If the save fails, the drawing and its original placement remain available for retry. The Content settings form also retains entered values such as the button’s Score marker when its save fails.

New Stage buttons start with **No Score action**, including when Score already has markers. Choose one under **Content settings** or later under **Edit content**, or attach a sprite activation Behavior. A button without either action is visible artwork in Preview and Player. The Director tutorial wires the buttons on page 70.

Select the spans and choose **Edit Score → Set End to Playhead** to make them visible through the current Score frame. The span context menu offers the same action. It changes each exclusive end to the displayed frame plus one and validates the whole selection in one Undo step. The bridge can make the same edit with [`span.ranges.update`](STUDIO_DEV_MCP.md#edit-saved-studio-objects).

**Edit Score → Placement Preferences** saves a personal workspace duration in whole frames for new still artwork placed from Cast, Stage or the Sprite Inspector. A new placement ends at the earlier of the requested duration, the next occupied range on its channel or the scene end. A blank value restores the existing placement rules, including a 30-frame default for direct Score placement and the available interval for Stage and automatic placement. Video and audio use their existing source-duration rules. Saved spans, active runs and exact placement through REST or MCP use their authored values.

**Edit Score → Hide Effects Lanes** gives sprite channels more space. Markers stay visible for navigation. Cues, frame code, tempo, transitions and audio stay in the project and run as before. Opening an audio usage from Cast reveals its row. The encrypted workspace saves this view preference separately from the project. The Director tutorial describes hiding effects while editing sprite channels on printed pages 23–24.

With effects lanes visible in stopped Build, drag an audio member from Cast onto a frame in the **Audio** row. The clip begins at that frame and uses its source duration up to the end of the scene. The Cast action **Place audio at Score frame** still uses the playhead. Audio clips live only in Score. The Director tutorial places a sound from Cast on printed pages 64–65.

Audio placement waits for the encrypted write before showing a Score clip. If the write fails, **Retry audio placement** uses the original Cast member, scene and frame. Editing or removing an existing clip keeps the dialog open until the write commits. The save compares the clip with the saved version captured when the dialog opened. Each successful placement, edit or removal is one Undo step.

**Delete Placement**, **Backspace** and **Delete** on a Score span remove the placement. If it is the sprite's final placement, this uses `sprite.remove` and preserves the Cast member. For sprites used in other spans it uses `span.remove`. The span editor's **Remove span** action keeps the sprite, including when that makes it untimed.

The workflow reference is *Getting Started with Director MX 2004*, printed pages 22–27, 48–54 and 65–66. Verify the three views together. Draw on Stage and check the original in Cast, the selected sprite on Stage and its selected placement in open Score. Drop a Cast original on a later Score frame and position its new sprite directly on Stage. Reuse an existing sprite in a second scene by choosing its channel and first frame in Score. Validate saved identities, timing and one-step Undo for each placement.

With no active run, selecting a different scene in Score clears the old scene's scrub position. The new scene opens at frame 0, and a Stage drawing creates its Score span there. With an active run, selecting a scene to edit keeps the run's playhead at its own position.

Moving the stopped Score playhead leaves Stage editable at the displayed frame. Select a timed sprite on Stage to select its active span in Score. Drag it or use the arrow keys to change its saved position. If the displayed position is controlled by a keyframe or a binding, use the keyframe or binding controls to edit it. The separate **Preview** action in Score controls displays the audience frame without sprite editing controls. The Director tutorial illustrates selecting and positioning a sprite on Stage after placing it at a specific Score frame (printed pages 46–47 and 54).

Drop a visual Cast member onto a Score channel to place it at the indicated frame. In stopped Build, the playhead moves to that frame and the selected sprite is ready to position on Stage. The Director tutorial uses this sequence on printed pages 53–54.

**Preview Stage** shows the current Score frame after a scrub or during a run. At rest without a scrub position it shows frame 0 of the first scene, which is also the starting frame for Play. Timed sprites appear only inside their spans. Untimed artwork stays visible. The Director manual describes how Stage displays the Score's selected frame on printed page 22.

When a tab adopts a replaced workspace, it stops an old Stage run and closes pending Studio removal confirmations even if the restored project and objects have the same IDs. The next Play starts with the restored project.

After a workspace replacement, Score closes pending timeline and keyframe dialogs and reloads unsaved span fields from the restored project. Stage ends position recording. The timeline keeps its current zoom and accepts new edits immediately.

Create Score and Scene settings commit scene creation, name and length, order and removal in the encrypted project before updating the editor. Each change creates one Undo entry. Scene editors retain unsaved input or a removal review after a failed write. A pending removal covers the saved scene and the Score items it would remove. If those items change, reopen the confirmation. A scene move can be retried while the same neighboring scene is in its original direction. An active run keeps its captured scene order and lengths.

A selected sprite with position keys in its active span shows its saved motion path on stopped Stage. The small dots sample the existing Score easing at frame intervals. Choose a key point to select its absolute frame and corresponding key in Score. Drag a point to change its saved position. Hold **Shift** during the drag to lock the motion to one axis. A focused point moves one world pixel with the arrow keys or ten pixels with **Shift**. Each committed edit keeps the key's frame and easing and saves one Undo step. Escape cancels an active drag. A geometry-locked sprite's path is available for inspection. Studio uses a body's position or a saved position binding when it controls the sprite. See the Director tutorial on printed pages 54 and 56.

Select an unlocked sprite with a static position on stopped Stage. Drag the right edge to resize its width or the bottom edge to resize its height. The opposite edge stays in place at the current zoom, rotation and sampled scale. Release to save in one Undo step, or press Escape to cancel. A focused handle uses its corresponding arrow keys in one-pixel steps and Shift for ten pixels. Resize saves the selected sprite's geometry and retains its Cast member, Score spans and keyframes. A matched collider on a single sprite follows its saved geometry. Inspector provides numeric dimensions when the position is controlled by a keyframe or binding. The Director tutorial demonstrates sizing a Stage sprite from its right edge (printed pages 50 and 58).

Add sprites to the same selection from Stage and Score with Shift. Stage also supports **Shift + Enter**, **Shift + Space**, and the touch-friendly **Select multiple sprites** option under **Window → Align**. Only visible sprites at the stopped frame take part in the arrangement, including selected untimed artwork. **Align vertical centers** moves the center Y of each selected sprite to the midpoint of the group's rendered vertical bounds. **Distribute horizontal centers** spaces their center X values evenly between the outermost two centers. A selected lock, position track on the active span or saved position binding rejects the entire edit. Each action saves the authored positions in one Undo step and retains Cast, spans, animation, attachments and layer order. The Director tutorial demonstrates this workflow on printed page 63. [Bridge action](STUDIO_DEV_MCP.md#edit-saved-studio-objects)

**Sprite group Inspector** shows shared opacity and geometry lock for a selection of distinct sprites. Score can select several placements of the same sprite. It appears once in the group and keeps its other placements and its Cast member. The panel shows mixed values when the selection differs. Each change is one Undo step. A saved opacity track or binding on any selected sprite prevents a group opacity change. Geometry lock remains available. A running presentation keeps its captured values. [Group edit over REST and MCP](STUDIO_DEV_MCP.md#edit-saved-studio-objects)

In **Build**, select a Chart node and choose a Score marker under **Inspector → Behaviors → On click**. Retargeting keeps the binding ID. The project saves the Chart node ID and marker ID, and validates both when saving, importing or copying. Removing a referenced marker reports which Chart nodes and cues use it. **Preview** gives bound nodes interactive activation by click, tap, Enter or Space. An activation uses the running capture or starts one on demand. The worker resolves the captured binding at an ordered Score boundary and records the event with the node, binding and marker IDs. The same `goto` path updates the Stage projection and preserves Score Hold. The journal and playhead belong to the run. The saved project and undo history own the binding edits.

The **Behaviors** section in Cast reads the canonical library. Drag a saved Studio definition to a Stage sprite, a Score span or a Score frame, or use **Attach Behavior** to choose the same target with keyboard or touch. Cast usage links open the exact existing attachment. New attachments start disabled so their own parameters can be set before execution. Source approval stays in the destination's explicit review flow. A workspace replacement closes Cast Behavior attachment and deletion dialogs and discards unsaved sprite and span script drafts, including when the restored project and definitions keep their IDs.

Open **Window → Behavior diagnostics** to inspect the Studio trace independently of Score. Filter by source, target or event and open a row to see its captured project revision, exact source line and attachment. The trial evaluator can use that row's event and attachment parameters or accept an explicit test event. A trial starts with the source's initial properties and a fresh evaluation budget. It returns values and proposed effects within the diagnostics panel. The running model, input journal, authored project, Undo history and execution approvals are unaffected. This is a local editor workflow. [Language diagnostics](BEHAVIOR_LANGUAGE_CONTRACT.md)

Studio transfer uses the envelope below. Workspace backups containing Studio use `{format: "visual-nerve-studio-workspace", formatVersion: 1, backup: WorkspaceBackup}` inside the usual encrypted backup envelope. Historical clients reject the Studio transfer tag before reading or remapping Graphs. Ordinary Graph documents keep their existing transfer format. The Studio importer unwraps and validates the Graph before using the normal repository import and collision handling. Project import, backup restore and full workspace migration check each supported image original against its saved type, bytes, decoded dimensions and SHA-256 digest before writing. Workspace checks include templates, history and personal Cast collections. The browser applies the same image size limits and PNG chunk checksum validation as a direct Cast import.

Dropping a project or workspace backup file on Stage or Cast uses the workspace import flow. Encrypted backups open their credential prompt and restore review. Dropping artwork or media on the Studio surfaces uses their existing import and placement rules.

Restoring a named history snapshot verifies its Studio image and media originals before saving the safety snapshot and restoring the graph in one transaction. A change to the live revision or the selected snapshot content requires a new review. A failed verification leaves the current graph and history intact. The 32 MiB structural limit for each snapshot excludes the base64 data of valid Studio originals. Their full encoded bytes count toward the 256 MiB workspace history allowance. [History restore](../frontend/src/history/store.ts)

```ts
interface StudioProjectFileV1 {
  format: 'visual-nerve-studio';
  formatVersion: 1;
  graph: Graph; // native v1, with diagram.settings.studio
}
```

Treat an unsupported `studio.schemaVersion` or unrecognized semantic fields as opaque JSON. Preserve them in lossless reads and compatible exports. Show a version diagnostic and protect the document from changes or remaps whose safety requires understanding its references. Generic diagram creation through `POST /diagrams` rejects an explicit `settings.studio` key with 422, including `null`. An enabled Studio development workspace creates a template copy from its template key. A generic graph replacement or settings patch that omits `studio` inherits the stored value. A generic patch that changes it is rejected and directed to the Studio command boundary. This also protects against clients shaped by the older API. Validate current-version Studio references on ordinary Graph writes. A deletion that would orphan references needs an explicit detach or cascade in the same transaction. Use an explicit Studio operation to remove the extension.

| Version | Meaning |
| --- | --- |
| Graph `formatVersion` 1 | Existing graph and simulator envelope. |
| `studio.schemaVersion` 1 | Studio project entities, references and authored values. |
| Studio file `formatVersion` 1 | Studio-aware transfer envelope. |
| `asset.formatVersion` 1 | Immutable original bytes and metadata. |
| `runtimeVersion` 1 | Studio capture, ordering, controls and replay rules. The capture records the simulator and physics adapter identity separately. |
| Behavior definition `version` | Existing Visual Nerve Script language version. Versions 1–3 keep their current hosts and semantics. Add a language version when Studio-specific source syntax, events or host actions are implemented. |

## Saved identities and the first model slice

Assign every new saved Studio entity a UUID. The collection defines its identity namespace. Use a typed reference such as `{ kind: 'body', id }` where several target kinds are allowed. Validate uniqueness in each collection, expected target kinds, ownership by the project and all cross-references. Names, file names, frame numbers, channel positions and engine handles are display or runtime values. Existing Chart node, edge, simulator scenario and Behavior definition IDs retain their current formats.

The following is the first saved slice for CAR-312. Later slices add validated optional collections to the schema. `bodyId` is reserved for the physics slice. Accept it only once the physics catalog and target body are available.

```ts
type UUID = string;

interface StudioAssetV1 {
  id: UUID;
  formatVersion: 1;
  mime: 'image/png' | 'image/jpeg' | 'image/webp';
  encoding: 'base64';
  data: string;
  byteLength: number;
  widthPx: number;
  heightPx: number;
  sha256: string;
}

interface StudioTextStyle {
  color?: string;
  fontSizePx?: number;
  fontWeight?: 'normal' | 'bold';
  fontStyle?: 'normal' | 'italic';
  textAlign?: 'left' | 'center' | 'right';
}

interface StudioShapeStyle {
  fill?: string;
  stroke?: string;
  strokeWidthPx?: number;
}

type CastContent =
  | { kind: 'asset'; assetId: UUID }
  | { kind: 'media'; assetId: UUID }
  | { kind: 'shape'; shape: 'rectangle' | 'ellipse'; style?: StudioShapeStyle }
  | { kind: 'text'; text: string; style?: StudioTextStyle }
  | { kind: 'button'; text: string; action?: { kind: 'goto'; markerId: UUID } }
  | { kind: 'chartNode' };

interface CastMember {
  id: UUID;
  name: string;
  content: CastContent;
}

interface SpriteInstance {
  id: UUID;
  castId: UUID;
  name: string;
  nodeId?: string;
  bodyId?: UUID;
  locked?: boolean;
  transform: { xPx: number; yPx: number; widthPx: number; heightPx: number; rotationRad: number };
  opacity: number;
}

interface Scene {
  id: UUID;
  name: string;
  frameCount: number;
}

interface ScoreChannel {
  id: UUID;
  sceneId: UUID;
  name: string;
}

interface ScoreSpan {
  id: UUID;
  channelId: UUID;
  spriteId: UUID;
  firstFrame: number;
  endFrame: number;
}

interface StudioBehaviorInstance {
  id: UUID;
  spriteId: UUID;
  definitionId: string;
  enabled: boolean;
  parameters: BehaviorParameters; // existing Visual Nerve Script parameter values
}

interface StudioProjectV1 {
  schemaVersion: 1;
  assets: StudioAssetV1[];
  cast: CastMember[];
  sprites: SpriteInstance[];
  scenes: Scene[];
  channels: ScoreChannel[];
  spans: ScoreSpan[];
  behaviorInstances?: StudioBehaviorInstance[];
}
```

- The Cast owns reusable content. Its member list shows a preview, type and use count. The selected member lists each sprite's Score placements and any audio clips. Timed entries open the exact span or clip on its Score scene. Untimed sprites open in Inspector. Renaming a member preserves its ID and each sprite's name. Deleting a member requires zero sprite and audio clip references. Each Sprite owns authored position, dimensions, rotation, opacity and an optional editor lock. Validate finite transforms, positive dimensions and opacity in `[0, 1]`. The lock defaults to editable so a creator can keep a sketch in place on Stage. Replacing a Cast image changes only that Cast member's `assetId`. Instances keep their IDs, geometry, Score placement and Behavior parameters. An image's intrinsic dimensions are asset metadata.
- Replacing a Cast image or media file checks the original for that member before decoding and again in the save transaction. If another tab replaces that original, the newer file stays saved and the user can choose a replacement again. A rename or other edit that keeps the same original can be saved independently.
- **Edit content** in Cast saves shared shape, text and button changes before updating their Stage placements. It checks the destination workspace and document session in the save transaction. A rejected write leaves the Inspector draft available for retry. A successful write keeps the member and placement IDs and adds one Undo step.
- **Sprite appearance → Cast member** lets the creator use a different saved original on one sprite. The edit changes the sprite's Cast reference, keeping its geometry, Score timing, tracks, bindings and attachments. Use Cast content editing or image replacement to update all sprites using one shared member. [Bridge fields](STUDIO_DEV_MCP.md#edit-saved-studio-objects)
- Cast provides the shared text styling, shape fill and stroke, and original image or video colors. Text supports six-digit hexadecimal color, font sizes from 6 to 192 pixels, weight, style and alignment. Shapes support hex or transparent fill and stroke, with stroke width from 0 to 64 pixels. A sprite can save a six-digit `color` for its own shape fill or image or video tint. Editing a Cast member updates shared artwork while sprites retain their authored color, geometry, spans and animation. A button label is nonblank. Its optional `goto` action refers to a saved marker UUID. Copies remap this reference along with the marker. Removing a referenced marker or its scene reports the affected Cast buttons.
- A Sprite may project a Chart node, a physics body, both or neither. A `chartNode` Cast representation requires `nodeId`. Decorative sprites require only visual content. Create a model entity through its own typed operation. Creating another sprite for a model entity adds a reference to the same state. Deleting a sprite removes its presentation relationships and leaves the referenced model entity available.
- The optional `stageFrame` saves the presentation bounds in Stage world pixels at top-left `(0, 0)`. It contains integer `widthPx` and `heightPx` from 1 through 8192 and `background` set to `transparent` or a six-digit hexadecimal color. Build can show and edit sprites outside the frame. The Stage camera and panel layout are view preferences. A project without `stageFrame` uses the freely fitted Stage.
- The optional `explainSteps` collection saves Explain order. Each step has a stable UUID, title, instruction, Chart node and edge IDs, and a `pauseForExperiment` choice. The two object lists may be empty for a Stage-only step. A step may save a 2D viewport or 3D camera under `view`. Deleted Chart objects leave their original references available for author repair. Copies remap live Chart objects, Score markers and step UUIDs alongside their project.
- An Explain step may point `score.markerId` at a saved Score marker. `continue` preserves the run. `reset` selects a fresh run. The optional `scenarioId` selects a saved simulation scenario, with omission selecting the default model. The optional `physicsScenarioId` selects a saved initial body set. Use `null` for **All bodies** or omit the field to use the playback selection. Retarget or remove Explain steps before deleting a referenced marker, scene, simulation scenario or physics scenario.
- `exploreControlIds` is an optional ordered list of up to 20,000 distinct Explore control UUIDs saved in the project. Count each entry in the existing 100,000 total Explain references. Copy and import remap these references alongside the controls. Retarget or remove references before deleting a control. An explicit empty list presents no controls. With omission, Studio has no selected experiment controls and older Player steps use the reviewed package selection.
- The optional `exploreControls` collection saves the audience inputs a creator exposes. Each control has its own UUID, label, help, unit, typed target and initial value. An `edge-enabled` target uses a boolean input on a canonical simulation connection. A `source-rate` or `work-capacity` target uses an inclusive numeric range with increments measured from its minimum, or a list of distinct numeric options. Arrival rates are finite and nonnegative. Work capacity is a nonnegative safe integer. Each typed model target can have one control. Copies remap connection, node and control IDs together. If a target is removed, its saved control remains available for author repair.
- Explore changes apply within one captured run. The same value rules apply to audience input, reviewed Behavior and development bridge controls. Live projections expose current and pending values, model connection states and ordered changes. When the run reports a completed Reset, Explore restores the captured initial values and clears unsubmitted proposals even if Reset came from Score or the bridge. Pause and ordinary model updates preserve unsubmitted proposals. Restoring a workspace backup clears proposals, control drafts and removal confirmations, and cancels queued Explore Play requests from the previous document session even when the project and controls keep their IDs. Changing a live control leaves the saved project revision and initial values intact.
- Explore control removal checks saved Explain references and known script targets in attached Studio Behaviors. The removal dialog names the steps and Behaviors that need to be updated. The same check applies to authoring batch validation and commit.
- Score uses scene-local, zero-based integer frames at 30 logical frames per second in runtime version 1. Scene length is positive and scene-local frame and tick values must fit safe integers. Authoring sorts channel rows in stored channel order. Moving a row reorders channels within its scene and preserves channel IDs, spans and timing. New runs use the new order when delivering simultaneous sprite entries or exits. A span is visible on the half-open interval `[firstFrame, endFrame)`, with `0 <= firstFrame < endFrame <= scene.frameCount`. Consecutive spans can meet at the same frame. Reject overlap in the same channel and simultaneous spans for the same sprite in a scene. A sprite can return later in a scene or appear in another scene. Stage transforms and Score ranges are independent authored properties.
- A group range edit changes selected spans in the same scene. Moving a group applies one frame and channel offset, preserving spacing. Trimming a group moves the same edge by a common frame offset. The reducer validates the complete resulting scene and stores it in one edit. Relative keyframe offsets stay with each span. A trim that makes any saved keyframe fall outside its span rejects the edit. The current run uses the captured version of the scene. [Group range action](STUDIO_DEV_MCP.md#edit-saved-studio-objects)
- Score tracks support position, scale, rotation, color and opacity at span-relative frame offsets. Rotation values are signed radians. The sampler follows the authored angles, so a change from `0` to a full turn keeps that full turn. A keyframe’s optional easing applies to the segment from that keyframe to the next. Older projects and new keys without a curve use linear interpolation. The named ease-in, ease-out and ease-in-out curves use quadratic frame progress. A forward track reads the static value before the first key and holds the final key through the span. Live playback, seek preview and replay use the same frame sample. Physics controls position, scale and rotation for body-linked sprites. Their color and opacity remain available to Score.
- Keyframe edits from Inspector, Score and Stage update the document and create one Undo entry after the encrypted save succeeds. An open editor retains its values and original keyframe after a write failure. A newer edit to that keyframe or span requires reopening the editor. **Retry keyframe edit** retains the exact position or frame requested by a Stage recording, motion path edit or Score move. A Stage retry rechecks the run state and geometry permissions at save time.
- **Reverse Sequence** mirrors the selected spans inside their combined time window and each keyframe within its owning span. Channels, span lengths, identities and links are retained. The reversed track holds its first key before it and falls back to the authored sprite value after its last key, so sparse animation mirrors its appearance without freezing the current Cast artwork. If a target overlaps another span the entire edit is rejected. Existing runs keep their captured project. Source video playback, absolute frame scripts, cue points and audio tracks keep their normal timing rules.
- Scale animation changes span ranges and key offsets atomically. It maps offsets between the first and last included frames, rounds to the nearest frame with ties upward, and keeps keys at offset zero for a one-frame source span. Values, easing, key identities and attachment IDs stay intact. Keys that collide on the same track reject the edit. Move and trim preserve the existing relative offsets, and saved edits take effect in the next capture.
- The optional `tempoPoints` collection stores the Tempo track as scene-scoped points with stable IDs, an absolute frame and a rate of 0.25, 0.5, 1, 1.25, 2 or 4. A scene permits one point per frame and uses rate 1 before its first point. At each automatic scheduling boundary Score uses the latest point at or before the current frame. The interval is `100 / rate` integer ticks. Hold suspends automatic arrivals. Resume schedules a fresh interval at the held frame's rate. A jump schedules from its destination and read-only seek evaluates the requested frame. Native model events, physics steps and the order of queued inputs keep their existing clocks. Player includes the points of the scenes in its package. An existing capture keeps its original points.
- The optional `transitionPoints` collection stores Stage fades as scene-scoped points with stable IDs, a start frame, a duration measured in frame intervals and the kind `fadeIn` or `fadeOut`. The point finishes at `frame + durationFrames` and must fit within its scene. Points cannot overlap, and neighboring transitions can meet on their shared end and start frame. The most recent point in the displayed scene determines the artwork layer's opacity. Progress is linear from start to finish, and the final opacity holds until the next point or scene. Before a scene's first point the artwork is fully visible. Stage background and sprite property owners retain their values. Playback and read-only seek sample the same frame and add no scheduler boundaries or authored writes. Stage SVG and PNG apply the opacity to the artwork as a group. Player retains the track for included scenes.
- Score's Tempo and Transitions dialogs publish one Undo edit after the encrypted transaction commits. A failed save or removal keeps the dialog and draft available for retry. The write checks the saved point against the version captured when the dialog opened. If another tab changed or removed that point, reopen the saved Score before editing again.
- Adding, editing, removing or moving a marker or cue waits for the encrypted write before updating the timeline and **Markers and cues** in Score controls. A failed edit keeps its fields, and **Retry move** retains the intended frame. Removal still checks the saved references. An older draft is rejected if the saved point has changed since it was opened. Existing runs retain their captured markers and cues.
- Optional `mediaAssets` store verified WAV audio and MP4/WebM video with stable IDs, original base64 bytes, MIME, length, SHA-256 digest and duration in milliseconds. Video also records display dimensions. Each original is limited to 8 MiB and the project can hold 16 MiB of audio and video originals. Media Cast members can share an original. Replacing an original preserves the Cast ID, its placements and their authored settings. Project import, restore and package execution verify the type, length, digest and decoded limits. WebM dimensions match exactly. MP4 display size allows a one-pixel difference on one dimension to account for browser rounding. WAV duration must match exactly. Video duration may differ from the reading browser by up to 50 ms because engines report different endpoints for the same encoded timeline. Transfer preserves the saved metadata and Stage and Score placements.
- Each `audioClips` entry owns its track name, scene ID, audio Cast ID, inclusive start, exclusive end and volume from 0 to 1. Video has an ordinary Stage sprite and plays over its Score span with optional `mediaVolume` in the same range, defaulting to 1. A new video placement uses the current original's saved dimensions, scaled proportionally to fit within 480 × 480 pixels. Explicit placement dimensions take precedence per axis. Both media types start at source time zero. Score offsets use 30 source frames per second with the current interval's Tempo applied to playback. If a clip extends past the source, audio ends and video keeps its last frame. A video sprite without a span shows its first frame.
- Global Pause, Hold and waits stop media. Read-only seek previews the selected video frame without audio. Jumps use the destination frame, and Reset restores the captured starting position. Media is a browser projection of Score. Decoding, browser autoplay and drift corrections do not change simulation events, the physics clock or input order. Player retains the audio clips and originals reachable from the selected scenes and their dependencies. Stage PNG and SVG use a still from the captured video position.
- Cast placement at the displayed Score frame creates a sprite and a span in the same authored edit. **Automatic** uses the Stage placement rules for channel, duration and initial layer order. Choosing a specific channel clips the default 30-frame span at the next occupied frame or scene end. An occupied starting frame on that channel is rejected. **Place untimed on Stage** creates a sprite for the whole scene without a Score span.
- Score channel Hide and Solo filter the editor's Stage projection for that scene. **Alt/Option-click** on Hide toggles Solo, following the Director shortcut on printed page 24. Solo shows the chosen channel even when its Hide control is active. Turning Solo off restores the Hide mask. The controls are local to the open workspace view. Canonical project data, authored visibility, run inputs, clocks, Stage export and audience playback retain their ordinary projections.
- CAR-313 adds local PNG, JPEG and WebP ingestion. Validate actual format and decoded dimensions, up to 2 MiB per asset, 8 MiB total original bytes per project, 4096 pixels per side and 16 million decoded pixels per image, within existing project and transport limits. One immutable asset holds the original once per project and repeated equal bytes reuse it. Validate SHA-256, byte length and MIME together. Cast drop inserts the original and Cast member together. Stage drop also adds its first sprite and Score span in the same operation. If a workspace restore takes place while **Add image**, **Add media** or **Replace** has a file picker open, open a fresh picker to apply the file to the restored project. Replacing or deleting the last Cast reference to an asset releases its bytes from the current revision in the same edit. Keep small dev payloads inline under the Graph transaction and normal encryption. Carry the original through save, undo and Studio transfer. The production storage work in CAR-343 owns any move to independently allocated encrypted asset records, including migration and retention by history, exports and captured runs. [History](../frontend/src/history/store.ts) · [Vault payload boundaries](../frontend/src/security/vault-workspace-fields.ts)

Each saved instance refers to a sprite or a scene and frame, and an existing library definition. The source stays in the library. Parameter values and enabled state belong to the instance. Copies remap typed node parameters and recognized attachment parameters that target Explore controls. Unrelated text values are preserved.

### Explore runtime

Studio can capture a local model and its Explore controls without an authored Score scene. The capture applies each control's saved initial value after resolving the scenario. A paused viewer edit advances to the applicable model boundary and pauses again. Stage activations, Chart activations and other queued playback inputs wait for Play. If that model boundary reaches or passes an input's acknowledged admission tick, `state.inputs` records the later tick at which playback applies the input. Native routing checks connection state when a particle picks a route. Existing traversals continue. A rate change schedules future arrivals at the new rate. A controlled Work node uses the chosen capacity in place of its automatic scaling for the run, while existing processing can finish.

When a capture has an authored Score, paused Explore edits leave its cursor, cues, Hold and waits in place. With a started Score, each model boundary reached by a paused edit adds its elapsed time to the next scheduled frame tick. Play resumes with the previous frame interval remaining. With a Ready Score, Play opens at tick zero with no prior edit, or one tick after the last Ready Explore boundary. The worker retains up to 256 native queue signals for the first resumed Score boundary. These dispatch in the regular order of native queue observations, queued playback inputs and then Behavior signals. Replay verification becomes available after Score has started and reproduces the paused edits and resumed arrivals.

A paused Explore edit also defers a waiting Explain jump and its requested pause until playback resumes. The worker identifies each named Explain jump by an admission ordinal, restarting at one after Reset. The applied input row carries the same `explainMarkerOrdinal` and its actual execution tick. This lets Explain confirm the jump it requested when other inputs target the same marker.

The Explore readout follows traffic from a source with a route control across its enabled outgoing connections. A connection can appear in **Last route** even when it has no viewer control. For such a connection, the readout uses the source and destination names.

The browser, REST, MCP and version 4 Studio Behaviors use the same value validator. The runtime projects current and pending values and the last 512 applied changes. Accepted viewer inputs belong to the replay journal. Reviewed Behavior effects are reproduced from source. Reset re-creates the captured model, controls and execution history without a document edit.

### Studio Behavior source

Studio development builds admit Visual Nerve Script version 4 in **Sprite Behaviors** in **Inspector** and for frame Behaviors in **Code**. Attach one saved definition to several sprites to reuse its source with different parameters. Frame code attaches to one scene and frame. Save a source, choose **Review saved source**, and allow that exact version and source for the open project. Imported definitions need the same local review before an enabled attachment can run. [Visual Nerve Script contract](BEHAVIOR_LANGUAGE_CONTRACT.md)

**Save source** in Cast, Inspector and Code publishes the definition after the encrypted transaction completes. **Save and attach** writes the new definition and its disabled attachment in the same transaction and one Undo step. A write error keeps the draft available for retry. An editor opened on an older definition requires a fresh edit if its saved source or name changed while the draft was open. The new source needs review for the next run. Other reviewed definitions keep their approvals in the current tab.

Double-click a frame in the **Frame code** lane to open its source in **Code**. An empty frame opens a draft with an `on frameEntered` handler. A frame with one attachment opens its existing source. When the frame has multiple attachments, choose which Behavior to edit. Each frame keeps its unsaved draft while you switch frames in the same editing session. Use **Save and attach** to save a new definition to the frame, or **Cancel editing** to discard that draft. Locking the workspace or reopening the document clears unsaved drafts. The Director tutorial opens the script from its Score frame on printed page 69.

A temporary highlight is an outline drawn above the current sprite artwork. It follows the resolved geometry while color, opacity, and their driver identities retain their normal projection. The run reports the active outline with an exclusive logical deadline. Hold leaves the clock advancing and Pause freezes it. A span exit, removal of the sprite's physical body, or Reset clears the outline. A live Stage snapshot and Player use the same scope and timing. [Stage highlight guide](STUDIO_DEV_MCP.md#inspect-a-stage-highlight)

Studio and Player validate known physics and Explore arguments in enabled attachments before playback. The checks resolve literals and bound parameters against the captured definitions. A body can be defined in the capture and start absent from the physics scenario. Its current membership and values supplied by the live event or state are checked at execution. Invalid host arguments report the saved attachment and source position. [Run start diagnostics](STUDIO_DEV_MCP.md#start-a-studio-run)

```text
parameter opacity as number = 75
property visits as number = 0
on spriteEntered
  set visits to visits + 1
  set opacity of sprite to opacity
end
```

```text
parameter presentation as text = "present-rush"
on frameEntered
  signal score presentation
end
```

All Studio handlers read `event.sceneId`, `event.frame`, `event.tick` and `event.arrivalOrdinal`. The frame, tick and arrival ordinal are exact integers. Sprite handlers also read `event.spriteId`, `event.spanId` and `event.bodyId`. An untimed sprite uses the empty string as its span ID. A sprite without physics uses the empty string as its body ID. Contact handlers also read `event.colliderId`, `event.otherBodyId` and `event.otherColliderId`. `spriteActivated` adds `event.input` for pointer, touch, keyboard and API activation. IDs are read-only text. Each enabled attachment owns its own scalar parameters and property state for the lifetime of the captured run. Reset initializes the properties from source.

A sprite attachment can also store a `spanId` for one authored Score span of that sprite. A scoped attachment receives the entry, exit, contact, activation and message events of that span. Each binding keeps its own parameters and properties across visits within the captured run. A sprite-wide binding can still react in all of that sprite's spans. Moving the span keeps its attachment. Removing the span, channel or scene removes its scoped attachments. Copies remap the span reference, and Player packages include a scoped binding when its span is published. [Binding targets](STUDIO_DEV_MCP.md#edit-saved-studio-objects)

An admitted `sprite-activate` input enters the same ordered Score boundary queue as Chart and viewer controls. The boundary uses the Score position and body membership after preceding inputs. A timed sprite must have an active span. The Score trace records `handled` or `inactive` and the input type. Inactive sprites run no handlers. Active handlers apply their normal visual effects and their Score signal and marker proposals in order. A captured Cast button supplies its default marker when the handler returns no marker jump. Scripted jumps share the per-boundary cue jump limit. Activation works during Score Hold. A globally paused run queues the input until Play. Score seek preview blocks new activations. [Stage activation language](BEHAVIOR_LANGUAGE_CONTRACT.md#studio-version-4-stage-activation)

```text
property bounces as number = 0
on spriteContact
  set bounces to bounces + 1
  set opacity of sprite to 75
end
```

The physics host dispatches typed contacts to active sprite attachments at a fixed simulation boundary. A handler can update its properties, publish sprite paint, signal Score, or propose a validated physics command for the next step. Rendering samples the same canonical body and instance state at any refresh rate.

`set opacity of sprite to` proposes a whole percent from 0 through 100 for the attached sprite. The current span owns an accepted override until exit. A Score opacity track takes precedence, and subsequent Behavior instances requesting an already leased property receive a conflict trace. `signal score` queues a printable text name for a matching Score wait in the same logical boundary. A handler can produce 32 actions. Script signals and sprite sends share budgets of 128 per tick, 4,096 per run and a causal depth of 16. Trace entries carry the source location, object, attachment ID and outcome. [Sprite message example](BEHAVIOR_LANGUAGE_CONTRACT.md#studio-version-4-sprite-messages)

In the Checkout Behavior fixture, the upper queue crossing first moves Score to frame 60. The reviewed frame handler emits `present-rush`, which advances Score to Rush at frame 30. Two Checkout staff sprites share a Cast member and one source. Their distinct opacity values take effect on entry. The lower crossing returns Score to Normalday at frame 0, and the staff sprite spans release their opacity overrides. [Fixture](../frontend/tests/fixtures/studio/queue-behaviors.json)

The Score cue form stores a wait's printable signal name exactly as entered. Score matches the full name, including spaces, from a script or through the bridge.

### Copy, import and history

| Operation | Identity rule |
| --- | --- |
| Save, reopen, drag, reorder, undo, redo or asset replacement | Preserve IDs for surviving entities. Undo and redo restore the IDs and references of the corresponding authoring state. |
| Copy selected Score spans in one project | Allocate a fresh sprite ID for each distinct source sprite and fresh IDs for the copied spans, tracks, keys and bindings. Retain Cast, asset, Chart node and body references. Preserve the copied duration, relative frame and channel offsets, volume, pose and authored attachment values. One Undo removes the pasted group. |
| Lossless import into a project namespace without a collision | Preserve IDs and validate the full reference graph. |
| Clone, cross-project copy or import with an ID collision | Build a typed old-to-new map once for each copied collection and reuse the Graph identity maps. Deep graph copies allocate fresh Studio IDs and map each node, asset and body reference once, preserving shared targets. A selected cross-project copy includes the referenced dependency closure or rejects an incomplete copy. Missing external references require an explicit supported detachment. |
| Workspace backup with named history | Reuse native and Studio identity maps across the current diagram and its named snapshots. A missing physics body, Work node or Chart connection can still have a saved binding in the current diagram. Its restored object uses the same mapped ID wherever it appears in the backup. A merge assigns a fresh ID when the original native ID is used by another diagram. Keep this identity mapping separate from the digest of immutable asset bytes. |

Native import, templates and duplication, clipboard, workspace restore and named history restore remap defined references and typed Behavior parameters. A Studio project copy also updates known IDs in script operands for bodies and Explore controls, and in comparisons with Studio event identities. Unrelated text and display labels keep their authored values. If an ID flows through a value with conflicting uses that cannot be separated safely, the copy stops with `409 STUDIO_BEHAVIOR_REFERENCE_AMBIGUOUS` and identifies the source location. The existing source review applies in the destination. [Studio graph remapping](../frontend/src/studio/graph-remap.ts) · [Repository import](../frontend/src/storage/repository.ts) · [Templates](../frontend/src/templates/templates.ts) · [History restore](../frontend/src/history/backup.ts)

A copy made from a saved template gives missing Chart node and connection targets fresh IDs. The copied Explain steps and Explore controls keep their shared references and continue to report missing targets if a later edit reuses a Chart ID from the source project.

Score copies share unchanged Behavior definitions. When a source refers directly to a copied ID, the new bindings use a separate definition containing the remapped source and start disabled for review. The original definition and attachments keep their IDs and source. Frame-wide scripts and timing tracks outside the copied spans stay at their original timeline positions.

Reopening the project or restoring a workspace backup clears copied Score spans from the previous editing session. Copy the spans again from the restored project before pasting.

Use a dedicated text parameter for a saved target and a separate parameter for an ordinary value such as a Score signal. When both parameters carry the same initial string, the copy remaps the target and preserves the signal. If a single bound parameter serves both purposes and its target ID changes, the copy reports the binding and script location before saving anything.

An event comparison can read an ID through a local or persistent value that also holds ordinary text. The copy updates its target when the known event IDs agree on the replacement and the text values keep the same comparison result. A project clone can also use its complete identity maps to distinguish body IDs from collider IDs. If the copy cannot preserve the comparison, its diagnostic names the saved source or draft and identifies where to separate the event ID from the other values.

## Planned entities and runtime ownership

| Entity | Saved reference and runtime owner |
| --- | --- |
| Marker and Cue | A marker has a stable ID and names one frame in its scene. A cue has a stable ID and targets a typed marker ID or scene/frame. Cues at one arrival use authored order with stable IDs breaking ties. An editable name is a label, while runtime jumps resolve the ID. |
| Binding | A stable ID names a Work metric or physics body value and a sprite property. The binding samples the published run state and projects a visual value. |
| Scenario | A Studio run can select an initial scene or marker, seed, duration, a native simulation scenario and a saved physics scenario. Native scenarios use the simulator's override resolver. A physics scenario selects the initial body membership. Plain visual and physical scenarios can use the empty engine model. |
| Behavior instance | A stable instance ID references an existing Behavior definition, typed scope (sprite or Score cue), enabled state and authored parameter values. Capture the effective approved source, language version, typed parameter mapping and declared initial state. Each attachment gets its own runtime state. |
| Physics world and body | The project owns stable world, body and collider IDs, initial pose and velocity, material, collision filter and configured units. One runtime owns one world and at most one solver body per body definition ID. Node and sprite views reference that state. |

Start a run from a validated, immutable capture containing the effective scenario, seed, authored project revision and digest, simulator model, initial state, selected assets and exact active Behavior sources. Draft source, camera, layout, transient selection and archive listing changes are excluded from the semantic revision. A capture pins the bytes it needs for its lifetime. A saved replay or portable snapshot must retain the inputs it needs, including the versioned config and retained assets. Keep the run's logical clocks, queue, body state, Behavior state and ordered input journal distinct from the project. Compare the canonical model state and model event trace independently of view projections and per-run identifiers. Animations can be hidden without changing them.

Studio validates each enabled v4 attachment's source, scope and required parameter values before reserving a worker. Up to 500 enabled v4 attachments can run in a capture across sprites, spans and frames. Separate instances of the same source each use a slot. The document can retain disabled attachments and older source versions for editing and transfer. An older version attached to a Studio target is inert in the Studio editor capture. It can still participate through its ordinary Chart or simulation binding under that host's own rules. A failed preflight identifies the attachment, preserves the saved project and creates no runtime. Player applies the same instance limit to the published selection and requires valid Studio v4 sources for its active Studio attachments. [REST and MCP errors](STUDIO_DEV_MCP.md#start-a-studio-run)

Reentering a sprite span creates one new activation and reattaches subscriptions. Preserve the instance state and authored parameters for the life of that run. Leaving the span cancels its pending scope work and removes its active subscriptions. Deleting an authored instance takes effect in the next capture. A typed runtime removal takes effect at an ordered boundary and disposes that active instance. Reset and teardown release all handles, timers, subscriptions and contacts. Binding and cue traces record the target, binding or instance ID, logical time, event sequence and code position. [Behavior language](BEHAVIOR_LANGUAGE_CONTRACT.md) · [Existing host](../frontend/src/simulation/behaviors.ts)

A v4 evaluation fault, rejected host action or exhausted handler budget pauses Studio at the fault boundary. The live state includes `behaviorFault` with the exact source, instance, event and code position. The Score trace also carries that attribution when the fault came through Score. Applied earlier effects and the triggering input remain inspectable. Later Score inputs at that boundary and pending inputs are discarded, and held forces are released. Read-only Score preview remains available. Play, Explain continuation and live inputs require Reset or Stop. Reset rebuilds the same reviewed capture as a fresh paused run. Stop releases it. Native model and independent Score faults retain their existing handling. [Run fault response](STUDIO_DEV_MCP.md#inspect-a-behavior-fault)

### Property ownership

For each projected property, the authoring value supplies the static fallback. For color, the saved sprite fill or tint takes precedence over the shared Cast fill or original media colors. The document permits one presentation binding per sprite property and rejects a binding that conflicts with any animation track on that property or targets geometry owned by physics. An authored animation track reserves its property against Behavior effects for the life of its span. A presentation binding reserves its property across the sprite's spans, including when its source is unavailable. The worker traces attempted Behavior color or opacity writes to either reserved property as conflicts. A sampled keyframe displays **Animation**. When animation returns to the authored color, the value again comes from the sprite, Cast or original artwork. A Behavior effect supplies **Behavior** when it belongs to the displayed span or to the unscheduled sprite.

The sprite Inspector shows **Rendered properties** for position, rotation, scale, fill or tint, and opacity. It reads the same projection as Stage, Stage frame export and Player. A live linked body supplies **Physics** for geometry. The **Source** column identifies the winning track, Behavior instance, body or presentation binding. Color keys, bindings and Behavior effects control fill on shapes and cards and tint on images and videos. Text foreground color remains a Cast text style. Selection, hover and scene-wide fades use their own rendering layers.

Stage sprites that display Chart node titles use the titles from the run's saved revision. Stage frame exports use the same titles and captured project name. The authoring Stage reads the current diagram when the run is stopped. A new run captures any titles saved since the previous start.

**Export Stage** uses the editor's **Animate keyframes** setting. REST and MCP can make the same choice for each saved-frame or run-snapshot export by passing `animationsEnabled`. These requests sample the keys by default. [Stage frame export options](STUDIO_DEV_MCP.md#export-a-stage-frame)

Physics owns a dynamic body's position and rotation, including when projected through multiple sprites. Score can drive visual properties such as color and opacity. Authoring scale changes the initial collider before the next start. Reject runtime scale tracks on a physical sprite and use a separate visual representation where visual scaling is needed. A kinematic-body controller writes an explicit target through the physics host.

### Presentation property bindings

Studio v1 stores optional `propertyBindings` on the project. Each binding has its own UUID, references one sprite UUID, and captures a typed Work or physics source and a typed destination. The source range uses two finite numbers with `min < max`. Each published reading is clamped to that range and mapped linearly between `target.from` and `target.to`. Position interpolates both world-pixel coordinates, color interpolates each RGB channel, and rotation, scale and opacity interpolate their numeric values. Copies remap the binding and both ends of its reference. [Saved fields and validation](STUDIO_DEV_MCP.md#bind-a-sprite-property-to-a-run-value)

The projection reads the worker's published model and physics snapshots. It leaves the model, contacts, clocks, input tape and Score events unchanged. While Score is held, the binding follows published changes as the model and physics advance. Read-only Score seek samples the requested authored frame and uses the active run's frozen binding values. Before a run publishes a snapshot or when a source value becomes unavailable, the sprite uses its authored value. Deleting a source preserves the binding for repair, and deleting the destination sprite removes its bindings. [Projection](../frontend/src/studio/property-bindings.ts)

Saving or removing a binding affects new captures. Reset rebuilds the current capture with its original bindings. Player retains the bindings of published sprites and the dependencies they need, including a physics world used solely as a binding source. Preparation rejects a retained binding whose source cannot be resolved. [Player scope](STUDIO_PLAYER_PACKAGE.md#review-and-download)

## Logical clocks and event order

The compiled editor loads the physics solver when a Studio run needs physics. The solver and the simulation Worker share their validation and storage error dependencies through a separate module. The build rejects any dependency that imports the Worker entry again, which could replace its active message handler in WebKit.

Run the Studio scheduler through the existing SimulationService and worker. Use an integer clock of 3,000 ticks per second for Studio ordering. A native simulator millisecond maps to 3 ticks, one physics step to 50 ticks and a 30 Hz Score frame interval to 100 ticks. Map legacy timestamps after the engine's existing millisecond rounding. Feed the delegate exact native boundaries rather than a fractional tick converted through `SimulationEngine.advance()` rounding. Keep its original queue, accounting, completion, tie-breaking and replay inputs. The Studio driver includes the next native event or replay boundary, fixed physics step, due sprite message, Score boundary and accepted input in the same earliest-boundary selection. Legacy-only simulations retain their current execution path. [Event queue](../frontend/src/simulation/event-queue.ts) · [Engine](../frontend/src/simulation/engine.ts) · [Worker](../frontend/src/simulation/worker.ts)

The simulation clock advances monotonically. Score has a separate scene/frame cursor derived from logical advancement and ordered Score transitions. Studio scenarios have a captured run horizon, allowing a Score or physics sequence to continue even when the delegated Charts simulation has completed. The selected horizon and a native simulation's default duration stay independent of presentation tempo. Studio suggests a tempo-aware duration for a project without a simulation model, including its final visible frame. Rendering samples the latest projection and may interpolate presentation. Tab visibility, update rate and visual effects do not change clock advancement order. Worker pacing and event budgets may yield between chunks. Carry the remaining horizon forward with bounded catch-up. If a budget cannot be honored, pause or terminate with a diagnostic and preserve the last completed boundary.

Animated playback anchors logical advancement to the worker's monotonic clock when playback starts or resumes. The worker aims to publish at the base Score cadence of 30 Hz. A delayed wake normally makes up the elapsed time. After a gap longer than 100 ms it advances at most the equivalent of 100 ms of elapsed time in that wake, measured at the requested speed, and continues from there. The scheduler still processes each due model event, physics step and Score boundary in order. Accelerated playback still advances by bounded slices toward the horizon. Transport commands and terminal states publish immediately at a completed boundary.

The Studio editor samples the latest periodic state on a browser animation frame. When several updates queue up between slow paints, the editor temporarily leaves more time between projections for input and painting. It retries the normal cadence during playback. A timer delivers updates when animation frames are suspended. Control responses, execution errors and terminal states supersede queued periodic views. The standalone Player receives worker publications directly.

The model and process projections rank bottlenecks by descending score. Equal scores use the stable ID's ordinal order across browser locales.

At one logical timestamp, use this order. A boundary is published after all of its due phases complete.

| Order | Work |
| --- | --- |
| 1 | Let the legacy delegate process due work in its existing order, including its queue and message phases 0–5. Preserve the recorded `(timeSeconds, processedEvents)` placement of legacy reserve-close input and its phase 6 trace. Collect any signals for Studio without altering existing recipients. |
| 2 | Apply accepted Studio model input in recorded acceptance order. Authoritative input identifies the first unprocessed timestamp and stable sequence. Collect validated physics commands for their fixed-step boundary and collect Score intents. |
| 3 | At a due fixed step, apply pending body additions, removals, controls and forces in order, then step the solver. Use the resulting canonical body snapshot for readers. |
| 4 | Normalize contact events by stable body/collider pair and `begin`, `impact`, `end` order. For each side of a contact, dispatch to eligible projections by stable sprite ID and use stored binding order within each sprite. A physical action from these handlers is eligible at the following fixed step. A command into the legacy scheduler enters at the first whole millisecond strictly after this Studio boundary, so it cannot reopen a drained legacy phase. |
| 5 | Deliver due Studio sprite messages in send order. Match the saved recipient and its active span at this boundary, then dispatch to its eligible attachments in binding order. A response can propose a Score signal for this boundary or schedule another message for a future tick. |
| 6 | Resolve Score signals, hold/resume and jumps in acceptance or handler trace order. A directed transition supersedes an automatic frame at the same timestamp. Exit deactivated spans, enter newly active spans, then run destination cues in stored order. Distinct visits have distinct arrival ordinals. Any cue-driven transition appends to a bounded queue at this timestamp. Reject an unbounded same-timestamp loop with a trace. |
| 7 | Derive the new read-only Stage, Score, Charts and Player projections. |

The sprite message queue holds up to 256 pending messages and accepts up to 128 for the same delivery tick. A message due beyond the capture horizon is recorded and skipped. A recipient inactive at delivery or without an eligible handler receives no effect. Reset clears the queue. Replay compares pending messages, delivery sequence and the resulting state at the target boundary.

### Controls and lifetime

| Control or transition | Simulation and physics | Score and presentation |
| --- | --- | --- |
| Play | Start the selected capture or resume its paused live owner. | Continue the live cursor subject to its independent Hold flag. |
| Hold Score | Continue model events, messages and physics. | Suspend automatic advancement at the current cursor. Explicit transitions and matching signals can still arrive. The Hold flag remains set unless an ordered Resume Score command clears it. |
| Resume Score | Continue the same run and model clock. | Schedule the next automatic advancement one logical frame interval after resume. |
| Global Pause | Finish the current ordered boundary, publish and freeze both model and physics clocks. | Freeze the live cursor and cue dispatch. Queue accepted semantic inputs for processing on Play. Preview navigation is available while paused. |
| Goto or automatic loop | Preserve the current model, seed, handlers and bodies. | Arrive at the destination once, including a deliberate reentry of the same frame. Visit skipped frames zero times. Keep the active span set in sync with the destination. |
| Seek preview | Pause the live owner and retain its runtime instance and both live clock values. | Use the captured scenes and frame ranges to derive a separate projection from frozen snapshots. Evaluate visibility and visual keyframes as reads. Skip all event dispatch and body or subscription lifecycle changes. Reject new live Score inputs while preview is pending or active. Keep previously queued inputs for live playback. |
| Exit preview | Keep the original runtime, model state and clocks paused. | Return to the live cursor and Hold state. Play explicitly resumes from there. |
| Start from preview | Choose the saved model and physics starting scenarios independently. Initialize a fresh capture at tick zero using the saved seed. Keep the current capture until the candidate is ready. | Start at the confirmed preview scene and frame. On Play, dispatch that arrival and its cues once. Reset returns to the same starting position. |
| Verify replay | Rebuild the current paused or completed boundary from the original capture and recorded commands. Publish the equivalent runtime after comparing its state and pending work. | Keep the run ID, Score cursor and recorded arrivals. A later Play on a paused run continues from the verified boundary. An exact Play on a completed or failed run returns 409. Reset reuses the capture. |
| Reset | Validate and stage the same captured scenario and seed before retiring the old epoch. Publish one fresh paused run. Reset queues, messages, state, pending inputs, physics bodies, contacts and subscriptions. | Return to the initial scene/frame, with default Hold and static/initial visual values. Refuse live Score inputs until publication and require UI commands to match the observed generation. Standalone Player also discards audience actions until its restored state arrives and keeps Stop available. Dispatch the first arrival on Play. |
| Stop or revoke | Dispose the owned worker, subscriptions, pending inputs and physics world. | Retain only the permitted final display or explicitly saved run record. |

`SimulationService.seek` is the replay entry point for legacy simulations. Studio **Verify replay** runs an isolated candidate inside the same worker. It uses the original capture and reapplies external control commands in their recorded order, including their placement during a sliced native boundary. Behavior proposals and solver contacts are reproduced from source. The candidate must reproduce the published state, pending input queue and the driver's control state before it replaces the previous paused or completed runtime. **Cancel replay** in Score or Explore keeps the current boundary available. A new live command cancels pending verification before dispatch, and its previous reply can no longer publish a receipt. A visible tab cancels its wait after 30 seconds without progress or a result. The history is session-local and limited to 16,384 commands per reset. Score seek continues to sample view state without running cues. [Run ownership and replay](../frontend/src/simulation/service.ts)

**Start from preview** accepts a preview position in the saved Score and admits a new capture through the same saved-data and source-review checks as Play. The old run stays in place while the browser waits for the candidate's initial state. The browser checks the saved revision and preview again before exchanging the workers under the existing ownership lock. Cancel or a failed start leaves the previous preview available in the active document session. Restoring a workspace backup clears the editor preview, closes the confirmation and cancels any pending start from the previous session, including when the restored project and scene keep their IDs.

In **Ready**, choose a different **Score marker** or **Scene start** before Play to start a new capture. Studio retains the Ready run's seed, duration, simulation scenario and physics scenario. The old capture remains available until the new worker confirms its start. A control the old worker has yet to confirm, a changed Ready boundary or a queued input prevents replacement. A newer control can interrupt preparation. If the opening marker moved or the first saved scene changed, **Captured start** keeps the existing opening and selecting the saved position prepares a new capture. During a paused, already started run, Play resumes from the live boundary.

If the last authored scene is removed during a run, the Score panel still controls the captured scenes. Reset, Play, preview and live navigation continue to use that capture. The panel offers **Create Score** for the saved project and **Stop run** to end the capture.

After **Completed**, Score's **Play** resets and plays the same capture from its opening in one action. It keeps the run ID, captured start, seed, duration and scenarios. Choose **Reset** first to change the opening while Ready. Choose **Stop run** to start a capture from the latest saved data. A later Pause, Reset, preview or Stop can interrupt the automatic Play. REST and MCP use explicit `reset` followed by `play` to repeat the capture.

REST and MCP use the same exchange with `replacePreview` or `replaceReady` on run creation. The preview request names the exact published snapshot and preview position. The Ready request names the exact run, snapshot and reset generation, and uses its captured run settings. The original bridge grant is checked again after the candidate confirms its paused start and before the browser exchanges the workers. [Replace a Score preview](STUDIO_DEV_MCP.md#replace-a-score-preview) · [Replace a Ready Score run](STUDIO_DEV_MCP.md#replace-a-ready-score-run)

### Physics units and lifecycle

Physics version 1 uses metres, kilograms, seconds and radians, with positive Y upwards. Store a positive project `pixelsPerMetre` scale, initially 100 in dev. Stage coordinates use `(originX + x * scale, originY - y * scale)` and invert rotation when converting handedness. A world records gravity, timestep, adapter version and solver configuration. Choose and pin the adapter as part of the CAR-359 ball demonstration. [CAR-359](https://linear.app/caripson/issue/CAR-359) · [CAR-360](https://linear.app/caripson/issue/CAR-360) · [Fixed-step and contact reference](https://box2d.org/documentation/md_simulation.html)

The local Studio worker uses Planck 1.4.2 (MIT). Its unused testbed peer, Stage.js 1.0.0-alpha.12, is pinned for the Node 22 toolchain. The adapter runs 60 fixed steps per simulation second with eight velocity and three position iterations, at most 64 bodies and continuous collision detection. Density is mass divided by collider area. The saved world can bind `engine`, `stepTicks` and `impactThresholdNs`. Older projects use `planck@1.4.2`, 50 ticks and a 0.1 N·s impact threshold. The live projection identifies these values alongside the latest 512 contacts and 512 executed physics commands. [Planck World API](https://piqnt.com/planck.js/docs/api/classes/World.html) · [Dependencies and notices](../DEPENDENCIES.md) · [Demo instructions](STUDIO_DEV_DEMOS.md)

Dynamic, static and kinematic bodies each support circle and rectangle colliders. Collision category and mask bits filter pairs. A sensor reports overlap transitions, and solid colliders also participate in the solver response. Several sprites may reference one body and keep their own visual dimensions and offset. Each eligible sprite receives its own event and independent Behavior state. Unscheduled sprites can receive contacts throughout a run and use the empty string as their span ID. Scheduled sprites receive contacts during active spans. The physics body owns position, scale and rotation. An active Score color or opacity track takes precedence over the corresponding Behavior effect.

The saved physics world may include bodies independent of sprite artwork. Inspector's **Physics world** can select a body by ID, show its collider in Stage and edit a saved initial pose. **Fit Stage** includes the shown outline along with the authored frame and artwork. During a run the fit and the outline use the same captured collider and current body pose. A pose edit projects each linked sprite using its existing offset and preserves its dimensions and collider identity. Removing a saved body detaches its Stage projections and keeps their authored transform, Cast and Score placement. An attached Studio Behavior with a known command target on the body or an event comparison with the body or collider ID blocks removal with `STUDIO_BODY_IN_USE`. Disabled attachments retain these references. Saved pose and membership changes take effect in the next capture. Inspector lists a captured body removed from the saved model under **Current run only** and continues to offer live inspection and commands for that capture. [Authoring batch examples](STUDIO_DEV_MCP.md#inspect-and-edit-a-physical-sprite)

The worker applies `impulse` in N·s and `force` in N for a single step to dynamic bodies. Both act at the centre of mass. `velocity` sets the speed of a kinematic body in m/s and can supply angular velocity in rad/s. Omitting angular velocity preserves its live value. Inspector, REST, MCP and Script accept the same finite component ranges, including fractional values. A viewer command queued while paused takes effect on Play. Stage drag submits one impulse on release at 2 N·s per metre dragged, with Y converted to world coordinates. A drag belongs to the running capture, scene and active sprite span. Pause, a change to that scope, or cancellation clears the gesture. Behavior proposals enter the same ordered queue and replay reproduces those proposals from the captured source.

When a paused Explore edit advances the model, the solver, body poses and contacts remain paused. Play resumes with the same time left until the next fixed step. `state.physics.tick` and `acceptedPhysicsTick` are solver ticks. Applied commands, contact events and the run input journal use logical run ticks, including the time spent advancing the model alone. Reset restores both clocks and their original fixed-step alignment. It discards physics actions waiting in Inspector for an earlier confirmation. The bridge returns 409 for physics commands while Reset awaits publication.

`force-start` acquires one held force per dynamic body using a gesture UUID. The solver applies it at each fixed step until the matching `force-stop`. A stale token leaves the current gesture intact. Press and release before the same step applies zero held-force steps. Studio sends a release while the start confirmation is still pending. Pointer cancellation, focus loss and leaving the Inspector release its gesture. Global Pause and a Score scene change clear held forces and discard forces pending from the previous playing interval. An explicit one-step force can be queued after pausing. Score Hold keeps physics and its held forces advancing. The worker records an automatic pause release as an ordered stop at the first resumed step for playback from the input tape.

The worker normalizes identities by collider pair and records transitions in begin, impact, end order within each pair and tick. It retains at most one qualifying impact sample per pair per step. Legacy `spriteContact` fires on begin. Typed handlers can choose `spriteContactBegin`, `spriteContactImpact` or `spriteContactEnd`.

The capture holds the authored definitions. `remove` destroys the active body outside the solver at the assigned step. The surviving side can receive one contact end, while removed sprite projections and their Behavior effects are cleared. `add` re-creates an absent captured body at its authored pose and velocity with the same IDs and fresh sprite properties. A body can change membership once per step. Stage and Stage exports omit every projection of an absent body. A separate Score preview reads authored positions and visual tracks without stepping physics. Reset restores the captured membership.

Studio v1 can store named `physicsScenarios` with stable IDs and an `initialBodyIds` subset of the saved physics body IDs. A named empty subset starts with all bodies absent. With no physics scenario selected, all saved bodies start active. The worker captures a resolved initial set and the complete body registry. Initially absent sprites receive their first eligible events after a body is added, and each reset or replay recreates the selected starting set. Copies remap scenario IDs and their body references. Deleting a saved body removes its ID from saved scenarios while any live capture keeps its own configuration. [Author and start a scenario](STUDIO_DEV_MCP.md#choose-a-physics-scenario)

Studio limits a contact-driven chain to 16 successive body additions or removals. Contact end from a removal and the first contact boundary after an addition carry the chain forward, including when a restored body takes time to reach another body. When a contact signal releases a Score wait, the cause follows the wait's marker jump or the single next automatic arrival, including immediate cue jumps. Later automatic arrivals start a fresh chain. Exceeding the limit pauses the run with the triggering contact, handler and source location. A viewer command or an independent contact starts a fresh chain. Replay reconstructs the same attribution and fault boundary from the capture.

The worker acknowledges the scheduled tick for accepted physics inputs and returns a conflict for impossible actions such as removing a body twice. The caller can inspect the ordered input tape and recent physics diagnostics. Replay reconstructs the world from start using the same engine, step configuration, definitions and executed body inputs. The comparison tests use an absolute tolerance of 10⁻⁸ m/s for the simple mass examples. [CAR-362](https://linear.app/caripson/issue/CAR-362)

## Commands, revisions and permissions

Use the same typed operation validators and reducers from the editor, Behavior host and existing browser-owned API/MCP bridge. Validate the post-image of a document batch with all references before committing. Preflight parsing, media decode or compilation outside the write transaction and recheck the document and permissions when committing. A saved batch uses one transaction with the graph and its assets or references, one expected `baseVersion` and one authoring undo delta. Use the existing structured errors for missing revision (`428 VERSION_REQUIRED`), stale revision (`409 VERSION_CONFLICT`), invalid values/references (`422`) and revoked authority (`403`, or the existing locked/unavailable codes). A failed validation, quota check, grant check or compare-and-swap leaves the last saved graph intact. [Repository write path](../frontend/src/storage/repository.ts) · [Graph undo](../frontend/src/state/history.ts)

Deleting a sprite removes its saved timeline spans, their tracks, its presentation property bindings and its Behavior attachments in the same edit. Deleting a Score channel removes its spans, their tracks and their scoped Behavior attachments. Deleting one span leaves the sprite and its other attachments available. Cast members, model nodes, physics bodies, and Behavior definitions are independent authored records. A sprite without spans uses the ordinary untimed Stage projection. A live run continues from its captured revision. [Sprite removal](../frontend/src/studio/authoring.ts) · [Score removal](../frontend/src/studio/score-authoring.ts)

For run start, check the exact semantic revision at capture and again when committing the run record or publishing the Worker. Compare canonical simulation, scenario and Studio data, active source and parameters, the captured project name and Chart labels linked to Stage artwork. Viewport saves, Chart-only notes and storage timestamps are outside the ordinary start capture. A deliberate pin to a named historical capture uses that capture's identity. Ordinary authoring uses the stored Graph version. Serialize Studio run start and reset per workspace and project and bind subsequent controls to the current run ID and epoch. Retain the existing per-run ownership for independent legacy simulation runs. A duplicate start cannot bind a second Studio worker to the same project.

Runtime inputs use the live owner and captured revision and enter the ordered journal with the assigned logical tick and stable sequence. Retrying an accepted input returns the same acceptance/result. A safe pause can interrupt pacing, while only accepted commands reach the model. Runtime inputs and replay remain separate from Undo and Redo. Import, save/load, applying an undo delta, captured replay and consuming projections use explicit origins. Existing manual Chart editing events retain their own origin rules. Studio source commands propose typed operations through the same validators, within the handler's execution scope.

| Boundary | Required authority |
| --- | --- |
| Read project and projections | Existing open workspace and storage consent. Bridge callers also require active Read only or Read + write. Limit exposure to the caller's document and permitted inspection scope. |
| Save authoring batch or control run | Existing write authority and matching project or run revision. Bridge requires a live Read + write grant. Check consent, vault/session and grant again in the committing scope and enforce them at worker dispatch. |
| Execute or replay Behavior source | Exact source/version reviewed for the current document or captured replay under existing human approval rules. Source import and MCP writes do not grant approval. |
| Active collaboration room | Keep Studio data and bytes outside room projection. Reject Studio authoring and execution in an active room and reject attaching a Studio project to a live room. An explicit ordinary Chart export can be shared on its own. |

Reuse the existing bridge operation ID and receipt logic for retries. Same operation ID and identical input within the original page/grant scope execute at most once. Conflicting reuse returns `409 OPERATION_CONFLICT`. A lost acknowledgement follows the existing outcome-unknown and receipt recovery rules. A fresh grant, reload or expired receipt requires inspecting persisted or live state before issuing a new operation. Keep receipts small, for example committed revision and IDs. Stop or abandon pending operations on lock, revoked grant or workspace closure using existing scope cancellation. [Bridge receipts](MCP.md) · [Browser authority](../frontend/src/storage/workspace.ts) · [Source review](../frontend/src/behaviors/trust.ts)

## Reference sequences

Use these as the compatibility checks for CAR-312–320. Compare deterministic simulation/model state and event traces against the [baseline](STUDIO_DEV_BASELINE.md). Run storage, editor and integration checks in the dedicated dev workspace.

| Case | Expected result |
| --- | --- |
| Legacy diagram | Open and save a pre-Studio Chart, then run a seeded Chart with Score closed. No Studio field is allocated. Existing events and model results match the baseline. |
| Shared Cast and model | Place sprites `S1` and `S2` from Cast `C` and asset `A`. Give them distinct transforms and instance parameters. Point both at node `N` or body `B`. Move and rescore `S1`, then replace `C`'s asset with `A2`. Both projections use `A2`, their transforms and parameters and `S2`'s range remain intact, and there is still one `N` or `B`. Undo, reopen and clone. Identities survive reopen. The clone remaps each shared target exactly once. |
| Driver conflict | Bind `S1.opacity` to a Chart value and add an opacity track over that binding. Validation identifies the destination, binding and track. Move the track to a free property and verify Inspector provenance. Apply a temporary highlight and confirm its overlay leaves sources and values intact. |
| Hold, messages and physics | Reach frame 5, Hold, then advance model ticks through a queue threshold and a collision. Record the queue and contact trace while the cursor stays at 5. A configured signal can send it directly to frame 12 once and keep it held. Resume Score explicitly. |
| Goto and loop | Jump from frame 5 to frame 12. Count zero cue arrivals at frames 6–11 and one at frame 12. Loop back to frame 5 and observe a new arrival while model time, queue, body state and instance counters continue. Repeated same-tick cue jumps hit the defined budget. |
| Seek across scene boundaries | Pause at a live nonzero tick with an active body/contact. Preview frames across multiple scene and span boundaries. The original runtime, clocks, traces, bodies, contacts and subscriptions remain byte-equivalent at the model boundary. Exit and observe the original cursor, paused. Play resumes there. Explicit Start from frame succeeds through a selected scenario or a verified replay point. |
| Pause, reset and rendering independence | Play ball/floor and queue fixtures with the same seed/input at 15, 30, 60 and 120 rendered FPS. At a shared boundary verify legacy events, input, physics, contacts and Score in the declared order. Pause, measure unchanged clocks, reset, then compare the fresh run with a fresh start. Repeat start/pause/reset 100 times for the integrated regression, with no duplicate active handles. |
| Older formats and concurrency | Import a Studio envelope in a legacy reader and verify it rejects the outer tag. On the current API submit an older-shaped document write that omits `studio` and check its data survives. An unsupported Studio schema is preserved and blocks unsafe remap. A stale/conflicting batch, expired grant or failed asset write leaves prior data intact. Retry a successful placement and an impulse with the same receipt and verify single effects. |
| Capture race | Start from a read revision while another action updates the viewport, local panel layout or a Chart-only note. The capture starts with the same inputs. Repeat while changing the simulator model, an active Behavior source or a Chart label used on Stage. The stale start returns 409 before a runtime publishes. Two concurrent starts leave one active owner. |
