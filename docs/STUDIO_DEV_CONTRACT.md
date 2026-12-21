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

Studio saves the latest panel arrangement as a workspace preference. If you open another diagram while the preference is saving, Studio applies the arrangement after the encrypted write finishes. After a successful **Retry save**, a diagram still using the workspace arrangement reads the recovered layout. A locally adjusted layout shows **Layout saved** when the stored preference matches it.

**Window → New Score Window** adds a second view of the same scene. Window position and size use the workspace layout. Earlier layouts load with the second window closed. Each window scrolls and zooms independently and saves its own effect lane setting. Both share playhead, starting marker, channel and sprite selection, clipboard, channel visibility, solo, and one Undo history. Playback controls appear in the first visible Score window. A Stage or Cast reveal targets one Score window. The separate Film Loop editor does not participate.

A drag between Score windows uses the source frame under the pointer and the receiving channel's frame scale and scroll position. The result uses the same range validation and encrypted transaction as a move within one Score. Escape, a covered drop target, or closing a participating window cancels the cross-window move. No view geometry is added to the project, REST or MCP.

Shift-drag the ruler or choose **Edit Score → Edit Frames…**. **Loop selected frames** sends `loop-range` and starts playback if paused. The UI includes both endpoints. [Run controls](STUDIO_DEV_MCP.md#step-and-loop-a-live-score) use an exclusive `endFrame`. The selection covers all channels. The first arrival of a Ready run dispatches the movie opening at the selected frame once. Tempo, waits, Hold, cue jumps and the run horizon remain effective. A jump outside the range, Reset or **Clear loop** ends the loop. Clearing it preserves the time left in the current frame.

**Master volume** and **Mute** adjust the playback mix of Score audio, video and Film Loop media in the open Studio workspace. The initial level is 100%. The editor multiplies each clip's gain by the current level. Changes do not seek media, modify Cast audition levels or enter the project, replay journal, bridge or published Player.

In a short Score panel, the timeline has its own scroll area for channels and frames. At the bottom of the channel list, continuing to scroll down brings the exact range fields and available run diagnostics into view.

Stage has a vertical tool strip for selecting, drawing and placing text and buttons. In a short Stage, scroll the strip independently of the canvas or tab through its tools. With focus on Stage, **U** activates the last shape tool, initially rectangle. **Shift+U** switches between rectangle and circle. **T** selects text. Each successful shape draw keeps its tool active for another shape. **V** or **Escape** returns to **Select and move**. Stage drawing is available in Build with the run stopped. The editing playhead can be on a scrubbed frame.

Use the arrow keys to position a Stage outline, **Shift + arrows** to resize it and **Enter** to place it. Resizing the Stage panel keeps the outline visible while preserving its Stage coordinates. The placement uses the Score scene, channel choice and frame selected when the keyboard outline began.

Use **Zoom In**, **Zoom Out** and **Fit Stage** in the bottom-right corner by touch or keyboard. The controls form a horizontal row when the Stage viewport is short. Scroll the row or tab through its controls if a floating Stage is too narrow to show the full row.

In stopped Build, **Stage guides and grid** controls the Stage rulers, guide visibility, locking, colors and rectangular grid. Drag a ruler to add a guide, a free segment of a line to move it, or the shared corner to change the ruler origin. Double-click the corner to reset it. Ctrl/Cmd+R applies to the focused canvas. Stage stores these aids as an encrypted per-diagram workspace preference, separate from Charts, the authored revision and Undo. Preview, recording, Player, project transfer, collaboration and Stage exports omit the overlay. See [Stage guides and grid](../hugo/content/help/studio-templates.md#stage-guides-and-grid).

When moving a sprite, compare its transformed bounds and registration point against visible guides, then the visible grid, within six screen pixels per axis. The threshold stays constant across zoom levels. Resizing uses the moving edge and keeps the opposite edge fixed. Drawing can snap both ends of a drag. Alt/Option bypasses snapping. Holding G while drawing, moving or resizing temporarily reverses grid snapping. The grid and drag bounds use absolute Stage coordinates even outside the frame. Moving the ruler zero only changes the ruler and guide readings. Explicit coordinates from Inspector, keyboard steps, scripts, REST and MCP remain exact.

Choose **Stage layer order mode** in **Inspector → Stage**. New Studio projects use **Score channels**. At the displayed frame, active timed sprites are ordered back to front by their Score channels. A sprite can change depth when it starts a later span on another channel. Untimed sprites keep their positions among the saved layer slots. **Saved sprite order** uses the `sprites` collection from back to front and is the default for projects that have no saved order mode. Select a sprite and use **Stage layer order** in Inspector to move it one layer or to either end in the saved order. A layer move keeps the sprite ID, transform, geometry lock and Score references. Stage, PNG/SVG export and Player use the same layer projection. A run or prepared package uses the project and order mode it captured. [Batch fields](STUDIO_DEV_MCP.md#edit-saved-studio-objects)

Stage shows a layer move or order mode after the encrypted save completes. Inspector can retry a failed write from the same sprite. It checks the saved mode and the layer slots between the sprite and its destination before moving it. Newer edits outside those slots can stay in place. If the affected slots changed, choose the layer move again.

In **Inspector → Stage → Presentation frame**, create, resize or remove the frame for preview and export. Width and height start independent. **Lock frame aspect ratio** links the two inputs using the current ratio and rounds the calculated dimension to the nearest whole pixel. The link is an editing aid. Only the resulting frame is saved. Neither mode rescales sprites, guides, Cast content, keyframes or physics. The change appears after the encrypted save and adds one Undo step. A failed write keeps the editable draft and leaves Stage and export on the last saved frame. Retry the save or removal. If the saved frame changed, use **Discard Stage frame draft** to see its current values. [Stage frame commands](STUDIO_DEV_MCP.md#edit-saved-studio-objects)

Drawing a shape, creating text or a button, dropping an image file, or dragging visual Cast content onto Stage in Build saves its sprite and Score span in one edit. A new Cast member is saved in that same edit. At the stopped playhead, placement first tries the channel selected in Score if it is free and has not been explicitly hidden. Otherwise it tries a free solo channel, the selected sprite's free visible channel, and then the first free visible channel. It creates a channel when needed. If a placement falls outside the solo channel, Studio ends solo so the new sprite stays visible. Channels marked hidden retain that setting. The span ends where the next span begins on its channel or at the scene end. Video and Film Loop placements use up to their source duration. Dropped images retain the scene, channel choice and frame selected when the file was dropped while decoding runs. Initial placement puts the new sprite behind sprites active on higher channels while preserving the existing sprites' relative order. Placing visual Cast content directly in Score centers the new sprite in the saved Stage frame even while Stage is closed. An unframed Stage uses the visible view center when available and the world origin when closed.

Stage publishes a dropped image's original, Cast member, sprite and Score placement after a single encrypted transaction. One Undo reverses the complete edit. **Retry Stage image import** uses the verified bytes, captured Stage position, scene, frame and channel preferences. It checks channel availability against the saved timeline. Locking or replacing the workspace ends the pending import.

Inspector saves an individual sprite property before publishing it to Stage and adding it to Undo. A failed save keeps the proposed value and offers retry and discard. Retrying compares the original property value with the saved one and applies the change to the latest transform and linked physics body. A newer edit to that property, or a Cast source change during a color edit, requires a fresh draft.

A group opacity or geometry lock edit commits all selected sprites in one encrypted transaction and creates one Undo entry. Inspector reviews the edited property on each selected sprite, including mixed or inactive selections from Score. A newer value on any selected sprite requires a fresh draft for that property. An unrelated property edit can be preserved when a save is retried.

A rectangle or circle stays an outline until its encrypted save completes. After a write failure, **Retry save** or **Enter** uses the original bounds, scene, frame and channel choice. Studio checks channel availability against the saved project again before placement. **Escape** discards the failed drawing. Closing Stage within the same editing session keeps its outline available when you reopen the panel.

**Inspector → Add to Score** places the existing sprite at the displayed Score frame and prefers the free visible channel selected in Score. An untimed sprite follows the stopped Stage placement rules and opens Score if it was closed. With Score open, a timed sprite can be placed again in the same or another scene. Its original spans, Cast member, transform, attachments and saved layer order stay intact. Score selects the new span and adds one Undo entry after the encrypted transaction commits. **Retry Score placement** keeps the original sprite, scene, frame and channel preference and checks the current saved timeline. Any open run keeps its captured project. An additional still placement defaults to 30 frames unless a personal placement duration is set. It ends before the next occupied range on the channel or for that sprite in the scene. The edit is rejected if the sprite is already present at the chosen frame in that scene. REST and MCP use `sprite.scheduleAtPlayhead` and set `allowAdditionalSpan: true` when placing a timed sprite again. Use `span.upsert` for an explicit range. [Timed bridge placement](STUDIO_DEV_MCP.md#place-artwork-at-the-score-playhead)

Drawing a shape, text or button on Stage saves its original dimensions on the Cast member. Resize one sprite or remove the last placement and the next placement still uses the saved Cast dimensions. Explicit width and height override the Cast dimension on their corresponding axes. Studio retains the placement rules for older members without a saved size. [Cast content fields](STUDIO_DEV_MCP.md#edit-saved-studio-objects)

When you draw on Stage, an open Score panel scrolls to the selected placement and an open Cast panel scrolls to the selected original. Focus stays on Stage. Reopen either panel from **Window** if you need it. Cast keeps its search and type filters. Clear the filters or choose **Show selection** to find a hidden original.

Cast displays the saved name and keeps an unused member in the list until the encrypted rename or deletion completes. If a rename fails, the form keeps the draft for retry. If the saved name changes while the form is open, close it and reopen **Rename** to start from the newer version. A failed deletion keeps the selected member and reports the error in Cast. Each successful change is one Undo step.

When deleting a Studio Behavior from Cast or the Behavior library, review the saved definition and attachment counts. The confirmation stays open until the encrypted write completes. If the source or its attachments change while the confirmation is open, reopen it to review the new selection before deleting. A write failure keeps the saved definition and its attachments available for retry. Undo restores the authored definition and attachments and requires a new source approval before they can run.

Draw a text box or button on Stage and type in the new area. Click elsewhere on Stage or choose **Create content** to finish. For a button, **Enter** also finishes. For multiline text, use **Cmd/Ctrl + Enter**. **Escape** discards the placement before it changes the document. **Content settings** offers typography and an optional Score action before saving. Choose **Edit content** in Cast to change shared content after placement. The Director tutorial enters text on printed page 45 and creates a button on pages 49–50.

An unsaved Stage caption stays in its editing session while the author rearranges or closes Stage, switches to Explore, previews Stage or plays Score. The draft returns to Build with its original drawing bounds and Score placement. Locking or reopening the document clears the draft.

A newly drawn caption or button becomes a Cast member, sprite and Score span together when the encrypted save succeeds. If the save fails, the drawing and its original placement remain available for retry. The Content settings form also retains entered values such as the button’s Score marker when its save fails.

New Stage buttons start with **No Score action**, including when Score already has markers. Choose one under **Content settings** or later under **Edit content**, or attach a sprite activation Behavior. A button without either action is visible artwork in Preview and Player. The Director tutorial wires the buttons on page 70.

Select one or more spans, move the playhead to their last visible frame and choose **Edit Score → Extend Sprite**. The span context menu offers the same action. With focus in Score, press **Ctrl+B** (**Cmd+B** on Mac). The command can extend or shorten a span. It sets each exclusive end to the displayed frame plus one and validates the whole selection in one Undo step. The bridge can make the same edit with [`span.ranges.update`](STUDIO_DEV_MCP.md#edit-saved-studio-objects).

Drag the right grip to preview the last visible frame and duration, or press **Shift+Left** or **Shift+Right** on a focused span to adjust its end by one frame. These gestures move the selected ends by a common offset and stop the group at the first limit. Each span must keep at least one frame and all its keys, stay inside the scene and avoid the next span on its channel or for the same sprite. Dragging the right grip out retimes each span's keys and Cast switches to fit its new duration (`span.ranges.scale`). Hold **Alt/Option** or **Ctrl/Cmd** as you start dragging to preserve all offsets (`span.ranges.update`). Shortening, **Shift+Left/Right** and **Extend Sprite** also preserve offsets. Press **Escape** to cancel a drag.

**Edit Score → Placement Preferences** saves a personal workspace duration in whole frames for new still artwork placed from Cast, Stage or the Sprite Inspector. A new placement ends at the earlier of the requested duration, the next occupied range on its channel or the scene end. A blank value restores the existing placement rules, including a 30-frame default for direct Score placement and the available interval for Stage and automatic placement. Video, audio and Film Loops use their source duration. Saved spans, active runs and exact placement through REST or MCP use their authored values.

[Score effect switches](STUDIO_DEV_MCP.md#switch-score-effects) are part of the movie. Each of the six switches applies in every scene. The optional `disabledScoreEffects` array contains distinct names from `cues`, `frameCode`, `tempo`, `palette`, `transition` and `audio`. Omit the field for normal playback. Switching a channel off preserves the complete authored project and its references. The playback view omits that channel. Existing runs use their captured settings.

| Switch off | Playback result |
| --- | --- |
| Cues | Skip saved cue waits, jumps and loops. Marker navigation and script commands still work. |
| Frame code | Skip frame bindings, including their preparation and exit handlers. Other script scopes remain active. |
| Tempo | Ignore the saved tempo track, including on GIFs and synchronized media. A script can still set the playback rate. |
| Palette | Show original RGB colors in every scene and skip palette timing. Keep Cast palettes and the saved points available for editing. |
| Transitions | Skip fades, dissolves, wipes and pushes. The saved transitions have no effect on the picture, pointer input, trail clearing or exported frames. Player excludes scenes referenced only by these transitions. |
| Audio | Skip Score audio clips and any waits for their cue points or ends. Do not follow those waits’ destination markers. Keep video, Film Loop sound and script channels. |

The switch beside the row toggles one effect. Alt/Option-click or Alt+Enter on an enabled switch disables the other five. On a disabled switch the same gesture enables the others. Neither operation changes the selected switch. See *Getting Started with Director MX 2004*, p. 24.

Click the chevron beside **Channels** on the Score ruler or choose **Edit Score → Hide Effects Lanes** to give sprite channels more space. Markers stay visible for navigation. Cues, frame code, tempo, palettes, transitions and audio stay in the project and run as before. Opening an audio usage from Cast reveals its row. The encrypted workspace saves this view preference separately from the project. The Director tutorial describes hiding effects while editing sprite channels on printed pages 23–24.

**Edit Score → Edit Frames…** edits an inclusive, zero-based range in the UI. The bridge uses a half-open range. Whole frames cover every channel and effects lane, including hidden rows. A rectangle selects consecutive rows. The audio row covers every sound clip in the interval. Shifting whole frames changes the scene length with a minimum of one frame. Selected rows grow the scene only as needed. Clear and overwrite preserve later timing. Insert extends still artwork and its tweens after the chosen frame. Audio, video and Film Loop spans split around inserted time and resume at the next source frame. A pasted transition or palette fade requires room for a finishing frame.

With **Shift later frames** off, **Fit empty frames only** stops all included lanes at the first occupied frame or scene boundary. Transitions and palette fades occupy their finishing frame too. The start must be free on every selected row. A shortened copy cannot redirect a surviving cue or Behavior back to a target excluded by the shorter interval. Report the actual pasted length and keep the original clipboard.

Copy keeps a snapshot within the open project without a write. Cut replaces this clipboard only after saving. Each edit checks the revision from the opening dialog and commits in one Undo step. Pasted sprites, placements, keys, bindings, markers and frame scripts receive new IDs. Internal targets follow the copies. Stale dependencies and dangling references reject the edit. Cast originals stay shared. A partial cut can turn curved, eased or color motion into samples at whole frames, up to 20,000 generated keys per edit. The poses at those frames are preserved. Interpolation between samples can change. [Bridge fields and examples](STUDIO_DEV_MCP.md#edit-score-frames)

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

The workspace toolbar shows **Saving…** while a Studio graph edit is pending in the current document session. Failed edits keep their recovery controls in the relevant panel. When **Play** starts a fresh run, it waits for pending marker, cue, tempo, palette, transition and audio edits submitted through Score before capturing the project. An already started run uses its captured entries.

Create Score and Scene settings commit scene creation, name and length, order and removal in the encrypted project before updating the editor. Each change creates one Undo entry. Scene editors retain unsaved input or a removal review after a failed write. A pending removal covers the saved scene and the Score items it would remove. If those items change, reopen the confirmation. A scene move can be retried while the same neighboring scene is in its original direction. An active run keeps its captured scene order and lengths.

A selected sprite with position keys in its active span shows its saved motion path on stopped Stage. The small dots sample the existing Score easing at frame intervals. Choose a key point to select its absolute frame and corresponding key in Score. Drag a point to change its saved position. Hold **Shift** during the drag to lock the motion to one axis. A focused point moves one world pixel with the arrow keys or ten pixels with **Shift**. Each committed edit keeps the key's frame and easing and saves one Undo step. Escape cancels an active drag. A geometry-locked sprite's path is available for inspection. Studio uses a body's position or a saved position binding when it controls the sprite. See the Director tutorial on printed pages 54 and 56.

Select an unlocked sprite with a static position on stopped Stage. Drag the right edge to resize its width or the bottom edge to resize its height. The opposite edge stays in place at the current zoom, rotation and sampled scale. Release to save in one Undo step, or press Escape to cancel. A focused handle uses its corresponding arrow keys in one-pixel steps and Shift for ten pixels. Resize saves the selected sprite's geometry and retains its Cast member, Score spans and keyframes. A matched collider on a single sprite follows its saved geometry. Inspector provides numeric dimensions when the position is controlled by a keyframe or binding. The Director tutorial demonstrates sizing a Stage sprite from its right edge (printed pages 50 and 58).

On stopped Stage, moves and resizes use a gesture preview and publish the authored transform after the encrypted transaction completes. A failed write offers a retry from the original sprite and frame. Stage queues arrow steps while a write is in progress and saves each step in order. A newer transform, Cast source, body link or resize projection requires a new gesture.

Add sprites to the same selection from Stage and Score with Shift. Stage also supports **Shift + Enter**, **Shift + Space**, and the touch-friendly **Select multiple sprites** option under **Window → Align**. Only visible sprites at the stopped frame take part in the arrangement, including selected untimed artwork. **Align vertical centers** moves the center Y of each selected sprite to the midpoint of the group's rendered vertical bounds. **Distribute horizontal centers** spaces their center X values evenly between the outermost two centers. A selected lock, position track on the active span or saved position binding rejects the entire edit. Each action saves the authored positions in one Undo step and retains Cast, spans, animation, attachments and layer order. The Director tutorial demonstrates this workflow on printed page 63. [Bridge action](STUDIO_DEV_MCP.md#edit-saved-studio-objects)

Stage shows an arrangement after the encrypted transaction completes. A failed write offers a retry for the same selected sprites, spans and stopped frame. The transaction verifies visible bounds and sampled rotation and scale from the latest saved data. Stage requires a new arrangement if those values or the active spans have changed.

**Sprite group Inspector** shows shared opacity and geometry lock for a selection of distinct sprites. Score can select several placements of the same sprite. It appears once in the group and keeps its other placements and its Cast member. The panel shows mixed values when the selection differs. Each change is one Undo step. A saved opacity track or binding on any selected sprite prevents a group opacity change. Geometry lock remains available. A running presentation keeps its captured values. [Group edit over REST and MCP](STUDIO_DEV_MCP.md#edit-saved-studio-objects)

In **Build**, select a Chart node and choose a Score marker under **Inspector → Behaviors → On click**. Retargeting keeps the binding ID. The project saves the Chart node ID and marker ID, and validates both when saving, importing or copying. Removing a referenced marker reports which Chart nodes and cues use it. **Preview** gives bound nodes interactive activation by click, tap, Enter or Space. An activation uses the running capture or starts one on demand. The worker resolves the captured binding at an ordered Score boundary and records the event with the node, binding and marker IDs. The same `goto` path updates the Stage projection and preserves Score Hold. The journal and playhead belong to the run. The saved project and undo history own the binding edits.

The **Behaviors** section in Cast reads the canonical library. Drag a saved Studio definition to a Stage sprite, a Score span or a Score frame, or use **Attach Behavior** to choose the same target with keyboard or touch. Cast usage links open the exact existing attachment. New attachments start disabled so their own parameters can be set before execution. Source approval stays in the destination's explicit review flow. A workspace replacement closes Cast Behavior attachment and deletion dialogs and discards unsaved sprite and span script drafts, including when the restored project and definitions keep their IDs.

Cast opens the new attachment after encrypted storage commits one undoable edit. If saving fails, the picker keeps its selection. After a failed drop, the retry icon saves at the original target, even after the playhead moves. Retry keeps the attachment ID. If the saved source changed, choose it again from Cast.

Inspector and Code commit parameter changes, enabling, disabling and removal against the saved attachment. The retry icon keeps the original edit after a failed write. A change to another parameter can be saved independently. A newer value for the same parameter, a changed source, or a changed attachment under removal requires a fresh edit. Activation presets save a new definition and its disabled attachment in one Undo step.

Open **Window → Behavior diagnostics** to inspect the Studio trace independently of Score. Filter by source, target or event and open a row to see its captured project revision, exact source line and attachment. The trial evaluator can use that row's event and attachment parameters or accept an explicit test event. A trial starts with the source's initial properties and a fresh evaluation budget. Studio, REST and MCP return the same proposed effects from that evaluator. Live execution uses the approved sources and captured runtime state. [Language diagnostics](BEHAVIOR_LANGUAGE_CONTRACT.md) · [REST and MCP trials](STUDIO_DEV_MCP.md#try-a-studio-behavior-handler)

Studio v4 event handlers and functions can print a value with `put expression`. The evaluator returns ordered text entries with their one-based statement locations, independently of proposed effects. It retains up to 32 printed values and 4,096 UTF-16 code units per evaluation, with 1,024 per entry. After reaching a limit it still evaluates expressions and reports `outputTruncated`. The local run keeps its most recent 128 entries. REST and MCP expose only a requested trial’s own output through `capabilities.studioMessageOutput`. General bridge snapshots omit Message history.

[Message → Console](../hugo/content/help/visual-nerve-script.md#try-a-command-in-message) accepts a single Studio v4 expression or a block of movie-handler statements. The editor parses the submitted lines at their original positions. Only the current submission runs. A failed parse, evaluation, suspension or storage-limit check leaves the previous session intact. Root variables belong to the document session. They use Studio value types and are visible to `showGlobals`. `showLocals` in a handler or function prints its visible arguments and local values. See [the language contract](BEHAVIOR_LANGUAGE_CONTRACT.md#studio-version-4-message-output) and `capabilities.studioShowVariables`.

Each submission samples the latest published frame, visit, logical tick, clock, globals, field values and available input state. The private opening update provides the worker's clock origin. The local view holds the declarations from the same compiled source plan so whole-valued decimals keep their types. Without a run the console reads the current local date and time and measures elapsed time from the console session. Movie globals take precedence over names in the console and reject writes. A successful `clearGlobals` in the console clears only its own variables, including any hidden by the run.

Submissions have no worker command channel. A command may change the console's numeric or trace settings, random sequence, item delimiter, shortcut flag and elapsed timer. Other actions produce previews. The console stores the latest 50 entries for the current document, up to 4,096 UTF-16 code units of input each. Console values have a 16-variable, 64 KiB serialized budget. History, commands and results stay out of the replay journal, document, live run output, exported packages and remote interfaces.

[Message → Debug](../hugo/content/help/visual-nerve-script.md#step-through-a-script) registers up to 64 breakpoints and 16 watch expressions of up to 256 UTF-16 code units in the current editor session. Only runs started in the local UI accept these controls. Watches and stepping use a private worker channel keyed by run and pause. A stale response or command cannot step a later stop. Changing frames in the call stack changes the watch scope. The captured definition text is authoritative until this run ends.

A statement stop holds the worker before a write or host action. Stage and ordinary run reads show the last coherent publication with paused status. Only the local debugger sees the pending event, source location, call stack and scoped values. Continue reconstructs the preceding scheduler checkpoint from the original capture, clock and acknowledged command history. It repeats the incomplete operation up to the exact statement visit, then advances from there. No partial state, double output, new Studio input or debugger command enters replay. The 16,384-command replay limit applies. A run that exceeds it needs Reset to enable stepping again.

**Reset** can interrupt reconstruction. It discards the interrupted operation and keeps the configured breakpoints. **Cancel debugging** clears them and resumes the run. **Stop run** releases a suspended run without committing its unfinished handler or running its finalizers. A verification run ignores breakpoints. Debugger session data stays out of project files, REST, MCP and standalone Player exports.

With `studioScriptTrace`, [statement tracing](BEHAVIOR_LANGUAGE_CONTRACT.md#statement-and-cast-load-tracing) has a second budget equal to the one for printed values. The trial returns both in execution order, up to 64 combined entries. An imported function can print from a different source line or script than its caller. The local **Message** panel shows the Score visit number beside the frame, including when a script repeats a frame. A live Cast load is the first use of a saved Cast member in a run. At level 2 it includes the frame and the captured movie title. A paused or replayed view does not add entries.

When available, `state.behaviors.traceSettings` describes current settings and `state.behaviors.trace[].traceSettings` captures the settings at handler entry. The latter can seed [a captured trial](STUDIO_DEV_MCP.md#trace-one-handler). The `traceLogFile` string is a local grouping label. Its value can appear in settings and trials, so avoid sensitive names. The bridge omits the live messages themselves.

Studio v4 captures the playback origin, locale and time zone when it creates a run. Calendar reads follow elapsed simulation time, including during Hold Score. Pause freezes this time. Reset and replay reuse the origin. A new run samples a new origin. Only a handler reading the local date or time adds a `clock` observation to its diagnostic trace. The sample stays out of project files and Player exports. Published Players sample the viewer's clock when they create a run.

With `studioDateObjects`, [calendar dates](BEHAVIOR_LANGUAGE_CONTRACT.md#calendar-dates) in properties and globals use `{"year":2024,"month":2,"day":29}` with an optional integer `seconds` from 0 to 86399. The script declaration distinguishes the date from a numeric map with the same keys. In a mixed list the entry has type `date`. A fresh `the systemDate` read uses the captured event clock and records the same clock sample as `the date`. Arithmetic uses whole calendar days. [Compare two runs across midnight](STUDIO_DEV_MCP.md#count-calendar-days).

The reader `the frame` reports the zero-based playhead. `the ticks` counts whole sixtieths from the run origin and `the timer` counts them since `startTimer`. That command resets elapsed input ages but preserves the underlying input timestamps and named timer registrations. The diagnostic `timerStartTick` uses Studio ticks, 3,000 per second. Trial and trace samples refer to the handler's entry state. [Try a captured clock](STUDIO_DEV_MCP.md#replay-a-clock-reading).

Studio v4 scripts share a random sequence for the movie. Only handlers that use the sequence record its entry seed in the trace. In **Window → Behavior diagnostics**, edit **Random seed at handler entry** to try a different sequence. Use **Next random seed** from a successful draw or assignment to continue in a second trial. A trial leaves the running movie and project unchanged. [Repeat a random draw](STUDIO_DEV_MCP.md#repeat-a-random-draw)

A Studio v4 run uses four decimal places from the start when any enabled script or its imports refer to `the floatPrecision`. Movies without that property keep their existing compact output. An assignment changes the display within the handler and commits the shared value when the handler succeeds. Reset restores the initial format. In **Window → Behavior diagnostics**, change **Float precision at handler entry** to compare displays. [Try the same square root at two precisions](STUDIO_DEV_MCP.md#compare-decimal-precision)

The `studioTextChunks` capability enables one-based character, word, item and line expressions and text edits with `put`. A character is a Unicode code point. Field selection offsets and `length(text)` still count UTF-16 code units. A script that reads an item observes the run's current separator. Both `the itemDelimiter` and `itemDelimiter()` read the same value. A write to `fieldText(event.spriteId)` uses the existing `setFieldText` effect and access checks. A whole-field plain text replacement clears local styling and links.

With `studioRichTextChunks`, Studio v4 also accepts `delete` for text ranges. Deleting a missing range leaves the selection untouched and emits no effect. A targeted `put` or `delete` in a field preserves unaffected runs and shifts their half-open UTF-16 offsets. Replacements inherit the first replaced character's attributes. Insertions inherit the preceding character's attributes, or the first character's at offset zero. Each field effect carries the full new text and any remaining runs. Consecutive edits in a handler build on the proposed text and runs. Ordinary field reads use the entry snapshot.

With `studioLingoBranches`, Studio v4 scripts can use `case lane of` to select one branch. The interpreter reads the selector once and tests labels in source order until the first match. Group labels with commas. A label can have one command on the same line or several on the following lines. When no label matches, the optional final `otherwise` branch runs. Execution then continues after `end case`.

Use `if lane = 2 then put 15` for one command. For a sequence of conditions, use `else if` in a block with a single closing `end if`. [Try Director branches](STUDIO_DEV_MCP.md#try-director-branches)

With `studioLingoLoops`, a Studio v4 script can use `repeat with i = 1 to 3`, `repeat with i = 3 down to 1`, `repeat with n in [2, 4, 6]` or `repeat while total < 10`. Integer ranges include both ends. The interpreter reads the bounds or list once on entry. A property list yields its values in entry order. A while loop tests its condition before each pass.

A new loop variable stays in scope after `end repeat` until the surrounding block ends. A loop with zero passes leaves an existing variable unchanged. A new counter takes the first bound of an empty range, and a new variable for an empty list takes `VOID`. The innermost loop handles `next repeat` and `exit repeat`. Each loop can execute at most 32 iterations, subject to the handler's shared instruction budget. A suspended handler keeps its loop state in the worker. List snapshots from active loops count toward the 64 KiB budget for saved locals. [Try Director loops](STUDIO_DEV_MCP.md#try-director-loops)

The `studioListCommands` capability adds [symbols, one-based list access and commands](BEHAVIOR_LANGUAGE_CONTRACT.md#symbols-and-linear-list-commands) in Studio v4. In a property or global, a symbol is its name without the leading hash. A list uses an array of up to 64 scalars of one declared type. The command `sort` enables ordered insertion by `add`. While this mode is active, enclose the array in a single-member object such as `{"sorted":[3,7]}`. The wrapper survives deletion of the last entry. `append`, `setAt`, indexed assignment and `addAt` return the variable to ordinary array form. The existing functions `sorted(list)` and `append(list, item)` keep their original value semantics. A scalar under the map key `sorted` is still an ordinary map value. The script declaration determines which types can be restored. Captured trials start from declared values. Replay reconstructs the list from accepted events.

The `studioPropertyLists` capability adds [mixed and nested lists](BEHAVIOR_LANGUAGE_CONTRACT.md#property-lists-and-mixed-lists). Each explicit `list` or `propList` value has a `kind` matching its declaration, a boolean `ordered` for sorted insertion and an `entries` array. Use `[]` for an empty array of entries. Each entry has an `item` with `type` and `value`. A `propList` entry also has a `key` with `type` equal to `symbol` or `text` and a string `value`. Keep duplicate keys and original spellings. Positions in a script start at one.

A nested `item` carries a scalar, geometry, date, `{"type":"void","value":"VOID"}` or another complete list value with its own `kind`, `ordered` and `entries`. For example, `[#score:5]` is `{"kind":"propList","ordered":false,"entries":[{"key":{"type":"symbol","value":"score"},"item":{"type":"number","value":5}}]}`. The tree allows eight levels and 64 entries in total. Existing typed linear lists and maps retain their own representations. [Compare a live score with a trial](STUDIO_DEV_MCP.md#track-a-player-score).

A Studio v4 script can evaluate a field's text with `value(fieldText(formula))`. The field read occurs in the script. The text may contain one [bounded expression](BEHAVIOR_LANGUAGE_CONTRACT.md#studio-expressions-in-text). Invalid input returns `VOID`. Viewer input cannot invoke scripts or Stage commands. Studio and Player use the same evaluator for live playback, trials and replay.

A v4 property or global declared as `decimal` retains a finite number between events. The declaration supplies its type even when the serialized number is a whole number. Properties belong to individual instances, including Parent instances. Globals belong to the run. The bridge advertises `studioValueExpressions` and `studioDecimalState` separately.

Studio transfer uses the envelope below. Workspace backups containing Studio use `{format: "visual-nerve-studio-workspace", formatVersion: 1, backup: WorkspaceBackup}` inside the usual encrypted backup envelope. Historical clients reject the Studio transfer tag before reading or remapping Graphs. Ordinary Graph documents keep their existing transfer format. The Studio importer unwraps and validates the Graph before using the normal repository import and collision handling. Project import, backup restore and full workspace migration check each supported image original against its saved type, bytes, decoded dimensions and SHA-256 digest before writing. Workspace checks include templates, history and personal Cast collections. The browser applies the same image size limits and PNG chunk checksum validation as a direct Cast import.

Dropping a project or workspace backup file on Stage or Cast uses the workspace import flow. Encrypted backups open their credential prompt and restore review. Dropping artwork or media on the Studio surfaces uses their existing import and placement rules.

The connected Studio bridge can prepare the same native project envelope from a saved revision and transfer it in byte chunks. Import reads the completed UTF-8 envelope, verifies originals and uses the same repository transaction as file import in the editor. Temporary transfers belong to their original vault session and grant. [Native project transfer](STUDIO_DEV_MCP.md#transfer-a-native-studio-project)

Restoring a named history snapshot verifies its Studio image and media originals before saving the safety snapshot and restoring the graph in one transaction. A change to the live revision or the selected snapshot content requires a new review. A failed verification leaves the current graph and history intact. The 32 MiB structural limit for each snapshot excludes the base64 data of valid Studio originals. Their full encoded bytes count toward the 256 MiB workspace history allowance. [History restore](../frontend/src/history/store.ts)

```ts
interface StudioProjectFileV1 {
  format: 'visual-nerve-studio';
  formatVersion: 1;
  graph: Graph; // native v1, with diagram.settings.studio
}
```

Treat an unsupported `studio.schemaVersion` or unrecognized semantic fields as opaque JSON. Preserve them in lossless reads and compatible exports. Show a version diagnostic and protect the document from changes or remaps whose safety requires understanding its references. Generic diagram creation through `POST /diagrams` rejects an explicit `settings.studio` key with 422, including `null`. A workspace with Studio enabled creates a template copy from its template key. A generic graph replacement or settings patch that omits `studio` inherits the stored value. A generic patch that changes it is rejected and directed to the Studio command boundary. This also protects against clients shaped by the older API. Validate current-version Studio references on ordinary Graph writes. A deletion that would orphan references needs an explicit detach or cascade in the same transaction. Use an explicit Studio operation to remove the extension.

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

interface StudioRegistrationPoint {
  x: number;
  y: number;
}

type CastContent =
  | { kind: 'asset'; assetId: UUID; regPoint?: StudioRegistrationPoint }
  | { kind: 'media'; assetId: UUID }
  | StudioFilmLoop
  | StudioVector
  | { kind: 'shape'; shape: 'rectangle' | 'ellipse'; style?: StudioShapeStyle }
  | { kind: 'text'; text: string; style?: StudioTextStyle }
  | { kind: 'button'; text: string; action?: { kind: 'goto'; markerId: UUID } }
  | { kind: 'chartNode' };

interface StudioVectorPoint {
  x: number;
  y: number;
}

interface StudioVectorVertex extends StudioVectorPoint {
  in?: StudioVectorPoint;
  out?: StudioVectorPoint;
}

interface StudioVectorPath {
  closed: boolean;
  vertices: StudioVectorVertex[];
}

type StudioVectorFill =
  | { kind: 'none' }
  | { kind: 'solid'; color: string }
  | {
      kind: 'linear' | 'radial';
      start: string;
      end: string;
      angle: number;
      cycles: number;
      spread: number;
      offsetX: number;
      offsetY: number;
    };

interface StudioVector {
  kind: 'vector';
  intrinsicSize: { widthPx: number; heightPx: number };
  regPoint?: StudioRegistrationPoint;
  paths: StudioVectorPath[];
  fill: StudioVectorFill;
  stroke: string;
  strokeWidthPx: number;
}

interface StudioFilmLoop {
  kind: 'filmLoop';
  source: StudioFilmLoopSource;
  bounds: { xPx: number; yPx: number; widthPx: number; heightPx: number };
  loop: boolean;
  audio: boolean;
  framing: 'scale' | 'crop' | 'center';
}

interface StudioFilmLoopSource {
  scene: Scene;
  channels: ScoreChannel[];
  sprites: SpriteInstance[];
  spans: ScoreSpan[];
  tracks: StudioTrack[];
  audioClips: StudioAudioClip[];
  stageLayerOrder: 'sprite' | 'score';
}

interface StudioAudioClip {
  id: UUID;
  sceneId: UUID;
  castId: UUID;
  name: string;
  firstFrame: number;
  endFrame: number;
  offsetFrames?: number;
  volume: number;
}

interface CastMember {
  id: UUID;
  name: string;
  content: CastContent;
}

type StudioSpriteInk =
  | { kind: 'mask'; castId: UUID; colorMode?: 'rgb' }
  | { kind: 'lighten' | 'darken'; foreground: string; background: string }
  | { kind: 'backgroundTransparent'; color: string }
  | { kind: 'notCopy' }
  | { kind: 'transparent' | 'reverse' | 'ghost' | 'notTransparent' | 'notReverse' | 'notGhost' }
  | { kind: 'addPin' | 'add' | 'subtractPin' | 'subtract' | 'lightest' | 'darkest' }
  | { kind: 'blend' };

interface SpriteInstance {
  id: UUID;
  castId: UUID;
  name: string;
  nodeId?: string;
  bodyId?: UUID;
  locked?: boolean;
  matte?: boolean;
  ink?: StudioSpriteInk;
  pivot?: StudioRegistrationPoint;
  filmLoop?: { startFrame?: number; loop?: boolean; audio?: boolean };
  transform: {
    xPx: number;
    yPx: number;
    widthPx: number;
    heightPx: number;
    rotationRad: number;
    flipH?: boolean;
    flipV?: boolean;
    skewDeg?: number;
    quad?: [StudioVectorPoint, StudioVectorPoint, StudioVectorPoint, StudioVectorPoint];
  };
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
  sourceOffsetFrames?: number;
  mediaVolume?: number;
  moveable?: boolean;
  castFrames?: {
    frame: number;
    castId: UUID;
    widthScale?: number;
    heightScale?: number;
  }[];
}

interface StudioPositionTween {
  curvature: number;
  continuous?: boolean;
  smoothChanges?: boolean;
}

interface StudioKeyframe {
  id: UUID;
  frame: number;
  value: number | string | { xPx: number; yPx: number };
  easing?: 'linear' | 'ease-in' | 'ease-out' | 'ease-in-out';
  curvature?: number;
}

interface StudioTrack {
  id: UUID;
  spanId: UUID;
  property: 'position' | 'scale' | 'rotation' | 'color' | 'opacity';
  keyframes: StudioKeyframe[];
  reversedSampling?: true;
  positionTween?: StudioPositionTween;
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
  tracks?: StudioTrack[];
  audioClips?: StudioAudioClip[];
  behaviorInstances?: StudioBehaviorInstance[];
}
```

- The Cast owns reusable content. Its member list shows a preview, type and use count. The selected member lists each sprite's Score placements and any audio clips. Timed entries open the exact span or clip on its Score scene. Untimed sprites open in Inspector. Renaming a member preserves its ID and each sprite's name. Deleting a member requires zero sprite and audio clip references. Each Sprite owns authored position, dimensions, rotation, opacity and an optional editor lock. Validate finite transforms, positive dimensions and opacity in `[0, 1]`. The lock defaults to editable so a creator can keep a sketch in place on Stage. Replacing a Cast image changes only that Cast member's `assetId`. Instances keep their IDs, geometry, Score placement and Behavior parameters. An image's intrinsic dimensions are asset metadata.
- Replacing a Cast image or media file checks the original for that member before decoding and again in the save transaction. If another tab replaces that original, the newer file stays saved and the user can choose a replacement again. A rename or other edit that keeps the same original can be saved independently.
- **Edit content** in Cast saves shared shape, text and button changes before updating their Stage placements. It checks the destination workspace and document session in the save transaction. A rejected write leaves the Inspector draft available for retry. A successful write keeps the member and placement IDs and adds one Undo step.
- **Sprite appearance → Cast member** lets the creator use a different saved original on one sprite. The edit changes the sprite's Cast reference, keeping its geometry, Score timing, tracks, bindings and attachments. Use Cast content editing or image replacement to update all sprites using one shared member. [Bridge fields](STUDIO_DEV_MCP.md#edit-saved-studio-objects)
- Cast provides the shared text styling, shape fill and stroke, and original image or video colors. Text supports six-digit hexadecimal color, a solid or transparent background, font sizes from 6 to 192 pixels, weight, style and alignment. Shapes support hex or transparent fill and stroke, with stroke width from 0 to 64 pixels. A sprite can save a six-digit `color` for its own shape fill or image or video tint. Editing a Cast member updates shared artwork while sprites retain their authored color, geometry, spans and animation. A button label is nonblank. Its optional `goto` action refers to a saved marker UUID. Copies remap this reference along with the marker. Removing a referenced marker or its scene reports the affected Cast buttons.
- A Sprite may project a Chart node, a physics body, both or neither. A `chartNode` Cast representation requires `nodeId`. Decorative sprites require only visual content. Create a model entity through its own typed operation. Creating another sprite for a model entity adds a reference to the same state. Deleting a sprite removes its presentation relationships and leaves the referenced model entity available.
- The optional `stageFrame` saves the presentation bounds in Stage world pixels at top-left `(0, 0)`. It contains integer `widthPx` and `heightPx` from 1 through 8192 and `background` set to `transparent` or a six-digit hexadecimal color. Build can show and edit sprites outside the frame. The Stage camera and panel layout are view preferences. A project without `stageFrame` uses the freely fitted Stage.
- The optional `explainSteps` collection saves Explain order. Each step has a stable UUID, title, instruction, Chart node and edge IDs, and a `pauseForExperiment` choice. The two object lists may be empty for a Stage-only step. A step may save a 2D viewport or 3D camera under `view`. Deleted Chart objects leave their original references available for author repair. Copies remap live Chart objects, Score markers and step UUIDs alongside their project.
- An Explain step may point `score.markerId` at a saved Score marker. `continue` preserves the run. `reset` selects a fresh run. The optional `scenarioId` selects a saved simulation scenario, with omission selecting the default model. The optional `physicsScenarioId` selects a saved initial body set. Use `null` for **All bodies** or omit the field to use the playback selection. Retarget or remove Explain steps before deleting a referenced marker, scene, simulation scenario or physics scenario.
- `exploreControlIds` is an optional ordered list of up to 20,000 distinct Explore control UUIDs saved in the project. Count each entry in the existing 100,000 total Explain references. Copy and import remap these references alongside the controls. Retarget or remove references before deleting a control. An explicit empty list presents no controls. With omission, Studio has no selected experiment controls and older Player steps use the reviewed package selection.
- The optional `exploreControls` collection saves the audience inputs a creator exposes. Each control has its own UUID, label, help, unit, typed target and initial value. An `edge-enabled` target uses a boolean input on a canonical simulation connection. A `source-rate` or `work-capacity` target uses an inclusive numeric range with increments measured from its minimum, or a list of distinct numeric options. Arrival rates are finite and nonnegative. Work capacity is a nonnegative safe integer. Each typed model target can have one control. Copies remap connection, node and control IDs together. If a target is removed, its saved control remains available for author repair.
- Explore changes apply within one captured run. The same value rules apply to audience input, reviewed Behavior and development bridge controls. Live projections expose current and pending values, model connection states and ordered changes. When the run reports a completed Reset, Explore restores the captured initial values and clears unsubmitted proposals even if Reset came from Score or the bridge. Pause and ordinary model updates preserve unsubmitted proposals. Restoring a workspace backup clears proposals, control drafts and removal confirmations, and cancels queued Explore Play requests from the previous document session even when the project and controls keep their IDs. Changing a live control leaves the saved project revision and initial values intact.
- Explain commits edits to steps and their order before the editor or preview uses them. A failed write keeps the step draft, removal confirmation, or move available to retry. A move retries against its original neighboring step. A changed step or a changed pair in the sequence requires a new review. Each successful edit is one Undo step.
- Explore control removal checks saved Explain references and known script targets in attached Studio Behaviors. The removal dialog names the steps and Behaviors that need to be updated. The same check applies to authoring batch validation and commit.
- Inspector saves Explore controls before updating the audience controls. A failed write keeps the form or removal confirmation available to retry. Save and removal compare the reviewed control with the current saved control. A changed control needs a new review. A successful write is one Undo step, and Play waits for a control write already in progress before capturing the model.
- Before scrubbing, Stage and **Export Stage** show the editing scene's placements across its full duration and the project's untimed sprites. A shared sprite appears once in every scene where it has a span. The sprite picker still lists the entire project. Previewing a frame uses only its active spans and the untimed sprites.
- Score uses scene-local, zero-based integer frames at 30 logical frames per second in runtime version 1. Scene length is positive and scene-local frame and tick values must fit safe integers. Authoring sorts channel rows in stored channel order. Moving a row reorders channels within its scene and preserves channel IDs, spans and timing. New runs use the new order when delivering simultaneous sprite entries or exits. A span is visible on the half-open interval `[firstFrame, endFrame)`, with `0 <= firstFrame < endFrame <= scene.frameCount`. Consecutive spans can meet at the same frame. Reject overlap in the same channel and simultaneous spans for the same sprite in a scene. A sprite can return later in a scene or appear in another scene. Stage transforms and Score ranges are independent authored properties.
- Adding, renaming, reordering and removing a Score channel updates the editor after the encrypted transaction completes. A failed write retains the rename draft or removal confirmation. A channel move retries against its original neighbor. A removal review covers the channel and all spans, tracks and span Behavior attachments it would remove. Changed contents require a new review. The editor and bridge use the same channel validation and preserve sprite and Cast identities on channel removal.
- A group range edit changes selected spans in the same scene. Moving a group applies one frame and channel offset, preserving spacing. Trimming a group moves the same edge by a common frame offset. The reducer validates the complete resulting scene and stores it in one edit. Relative keyframe offsets and Cast switches stay with each span. A trim that makes a saved keyframe or Cast switch fall outside its span rejects the edit. The current run uses the captured version of the scene. [Group range action](STUDIO_DEV_MCP.md#edit-saved-studio-objects)
- The Score editor updates saved spans after the encrypted transaction completes. The range, group and animation forms keep their entered values after a failed save. A failed drag, keyboard move, keyboard trim or **Extend Sprite** can be retried at its original destination. Rapid arrow keys apply in order to the last saved ranges. One Undo restores the whole edit. A range draft protects newer edits to its selected spans, and an animation scale also checks the saved keyframes it would move. The UI and bridge share the same range and animation reducers.
- Score tracks support position, scale, rotation, color and opacity at span-relative frame offsets. Rotation values are signed radians. The sampler follows the authored angles, so a change from `0` to a full turn keeps that full turn. A keyframe’s optional easing applies to the segment from that keyframe to the next. Older projects and new keys without easing use linear progress. Position tracks can separately control [path curvature](#position-curves-and-recorded-motion). The named ease-in, ease-out and ease-in-out curves use quadratic frame progress. A forward track reads the static value before the first key and holds the final key through the span. Live playback, seek preview and replay use the same frame sample. Physics controls position, scale and rotation for body-linked sprites. Their color and opacity remain available to Score.
- Keyframe edits from Inspector, Score and Stage update the document and create one Undo entry after the encrypted save succeeds. An open editor retains its values and original keyframe after a write failure. A newer edit to that keyframe or span requires reopening the editor. **Retry keyframe edit** retains the exact position or frame requested by a Stage recording, motion path edit or Score move. A Stage retry rechecks the run state and geometry permissions at save time.
- **Reverse Sequence** mirrors the selected spans inside their combined time window and each keyframe within its owning span. Channels, span lengths, identities and links are retained. The reversed track holds its first key before it and falls back to the authored sprite value after its last key, so sparse animation mirrors its appearance without freezing the current Cast artwork. If a target overlaps another span the entire edit is rejected. Existing runs keep their captured project. Source video playback, absolute frame scripts, cue points and audio tracks keep their normal timing rules.
- Score paste and reversal use the same project operations as REST and MCP. The editor updates the timeline and adds one Undo entry after the encrypted transaction commits. A paste retry retains the copied group, destination frame and reviewed channel assignments. A reversal retry checks the saved spans and tracks against the reviewed selection. Both revalidate the destination against the saved timeline and reject outdated selections.
- Scale animation changes span ranges and key offsets atomically. It maps offsets between the first and last included frames, rounds to the nearest frame with ties upward, and keeps keys at offset zero for a one-frame source span. Values, easing, key identities and attachment IDs stay intact. Keys that collide on the same track reject the edit. Move and trim preserve the existing relative offsets, and saved edits take effect in the next capture.
- The optional `tempoPoints` collection stores one point per scene frame at most. Each point has a stable ID, scene ID, absolute frame and exactly one speed field. A preset `rate` of 0.25, 0.5, 1, 1.25, 2 or 4 multiplies 30 fps. A custom `fps` accepts 1 through 3,000, including fractions. The scene starts at 30 fps until the first point. See [the bridge example](STUDIO_DEV_MCP.md#save-a-score-tempo). Without a [live tempo override](#scripted-score-playback), each automatic scheduling boundary uses the latest point at or before the current frame. A full interval is `3000 / fps` ticks, or `100 / rate` ticks for presets. The worker carries fractional rounding across consecutive automatic intervals. Hold suspends automatic arrivals. Resume schedules a fresh interval at the held frame's rate. A jump schedules from its destination and read-only seek evaluates the requested frame. Native model events, physics steps and the order of queued inputs keep their existing clocks. Player includes the points of the scenes in its package. An existing capture keeps its original points.
- The optional `paletteCastId` references the movie palette. Scene changes, fades and cycles live in `palettePoints`. See [Cast palettes](#cast-palettes).
- The optional `transitionPoints` collection stores scene-scoped points with stable IDs, a start frame, a duration measured in frame intervals and a kind. The finish at `frame + durationFrames` must fit within the scene. The next transition can start on that finish frame. Earlier starts would overlap and are rejected. The displayed Score frame determines linear progress. Playback and read-only seek add no scheduler boundaries or authored writes. Stage, SVG, PNG and Player use the same timeline.
- A `fadeIn` or `fadeOut` changes the opacity of the artwork as a group. Its final opacity holds until another transition or scene. The Stage background and sprite property owners retain their values.
- A [dissolve, wipe or push](STUDIO_DEV_MCP.md#combine-two-pictures-on-score) combines a fixed outgoing picture with the current picture. The default source is the frame immediately before the point in the same scene, or an empty Stage at frame zero. Optional `from` supplies an explicit saved scene and frame. The source samples authored artwork directly, ignoring other transitions and live simulation state. It runs no scripts and processes no input. This keeps a reverse seek independent of the last scene visited.
- A dissolve blends the pictures. A wipe progressively reveals the new picture. A push moves the old and new pictures together. Only wipes and pushes accept `direction` and default to leftward travel. An optional `area` limits the effect to a rectangle in percentages of the Stage. Outside that rectangle the incoming picture appears at once. Player follows explicit source scene references and retains each entire referenced scene and its dependencies when transitions are enabled.
- Picture transitions use the saved Stage dimensions or a 1280 × 720 reference frame when `stageFrame` is absent. With reduced motion, Stage and Player hold the source picture within the transition area until the finishing frame. SVG and PNG exports require a saved Stage frame and use the authored progress regardless of the viewer's motion preference.
- Score's Tempo, Palette and Transitions dialogs publish one Undo edit after the encrypted transaction commits. A failed save or removal keeps the dialog and draft available for retry. The write checks the saved point against the version captured when the dialog opened. If another tab changed or removed that point, reopen the saved Score before editing again.
- Adding, editing, removing or moving a marker or cue waits for the encrypted write before updating the timeline and **Markers and cues** in Score controls. A failed edit keeps its fields, and **Retry move** retains the intended frame. Removal still checks the saved references. An older draft is rejected if the saved point has changed since it was opened. Existing runs retain their captured markers and cues.
- Optional `mediaAssets` store verified WAV, MP3, Ogg Vorbis, Ogg Opus and native FLAC audio and MP4/WebM video with stable IDs, original base64 bytes, MIME, length, SHA-256 digest and duration in milliseconds. Video also records display dimensions. Each original is limited to 8 MiB and the project can hold 16 MiB of audio and video originals. Media Cast members can share an original. Replacing an original preserves the Cast ID, its placements and their authored settings. Project import, restore and package execution verify the type, length, digest and decoded limits. WebM dimensions match exactly. MP4 display size allows a one-pixel difference on one dimension to account for browser rounding. Saved audio duration must match exactly. Video duration may differ from the reading browser by up to 50 ms because engines report different endpoints for the same encoded timeline. Transfer preserves the saved metadata and Stage and Score placements.
- `capabilities.studioAudioFormats` lists the recognized MIME types (`audio/wav`, `audio/mpeg`, `audio/ogg` and `audio/flac`). Cast inspects the original bytes and requires browser playback support. An audio member can switch audio formats on replacement. Changing between audio and video requires a separate member. Only WAV imports embedded markers. All formats accept manually authored cues.
- For compressed audio, the original stream defines the duration. Studio reads Layer III frames and any supported gapless trim, a single Vorbis or [Opus stream in Ogg](https://www.rfc-editor.org/rfc/rfc7845.html#section-4), or native FLAC sample counts. The browser duration check allows codec padding plus 1 ms for rounding. If an Ogg or FLAC element exceeds that allowance but ends at most 100 ms after the stream, Studio can check a copy with [Web Audio](https://developer.mozilla.org/en-US/docs/Web/API/BaseAudioContext/decodeAudioData) at the stream sample rate. The extra check requires at most 100 channel-seconds of reported playback and 4.8 million expected samples across all channels. The decoded sample count per channel, rate and channel count must all match the stream exactly. An unconfirmed discrepancy returns 422. Neither check changes the original, saved duration, Score boundaries or replay clock. After a seek, playback gives the decoder time to start before correcting small drifts. Pauses, jumps and clip boundaries still take effect immediately.
- Each `audioClips` entry owns its track name, scene ID, audio Cast ID, inclusive start, exclusive end and volume from 0 to 1. Video has an ordinary Stage sprite and plays over its Score span with optional `mediaVolume` in the same range, defaulting to 1. A new video placement uses the current original's saved dimensions, scaled proportionally to fit within 480 × 480 pixels. Explicit placement dimensions take precedence per axis.
- **Source in (frames)** is `offsetFrames` on an audio clip or `sourceOffsetFrames` on a video span. Both are nonnegative integers that default to zero. **Source out (exclusive)** is the offset plus `endFrame - firstFrame`, which must fit a safe integer. Score uses 30 source frames per second with the current interval's Tempo applied to playback. If a clip extends past the source, audio ends and video keeps its last frame. A video sprite without a span shows its first frame.
- Global Pause stops all media. Hold, a timed palette change and waits for a signal, input or timer freeze ordinary Score clips. A [media wait](#score-media-waits) advances its chosen placement. [Scripted media](#scripted-media-playback) can continue. Read-only seek previews the selected video frame without audio. Jumps use the destination frame, and Reset restores the captured starting position. The browser projects the run’s media positions. Decoding, browser autoplay and drift corrections do not change simulation events, the physics clock or input order. Player retains the audio clips and originals reachable from the selected scenes and their dependencies. Stage PNG and SVG use a still from the captured video position.
- Cast placement at the displayed Score frame creates a sprite and a span in the same authored edit. **Automatic** uses the Stage placement rules for channel, duration and initial layer order. Choosing a specific channel clips the default 30-frame span at the next occupied frame or scene end. An occupied starting frame on that channel is rejected. **Place untimed on Stage** creates a sprite for the whole scene without a Score span.
- The editor publishes a Cast placement and one Undo entry after the encrypted transaction commits. **Retry Cast placement** keeps the original position, frame and channel choice. It rechecks the saved Cast content and any selected Chart node or explicit channel. **Automatic** still picks an available channel on the requested frame from the saved timeline.
- Score channel Hide and Solo filter the editor's Stage projection for that scene. **Alt/Option-click** on Hide toggles Solo, following the Director shortcut on printed page 24. Solo shows the chosen channel even when its Hide control is active. Turning Solo off restores the Hide mask. The controls are local to the open workspace view. Canonical project data, authored visibility, run inputs, clocks, Stage export and audience playback retain their ordinary projections.
- CAR-313 adds local PNG, JPEG and WebP ingestion. Validate actual format and decoded dimensions, up to 2 MiB per asset, 8 MiB total original bytes per project, 4096 pixels per side and 16 million decoded pixels per image, within existing project and transport limits. One immutable asset holds the original once per project and repeated equal bytes reuse it. Validate SHA-256, byte length and MIME together. Cast drop inserts the original and Cast member together. Stage drop also adds its first sprite and Score span in the same operation. If a workspace restore takes place while **Add image**, **Add media** or **Replace** has a file picker open, open a fresh picker to apply the file to the restored project. Replacing or deleting the last Cast reference to an asset releases its bytes from the current revision in the same edit. Keep small dev payloads inline under the Graph transaction and normal encryption. Carry the original through save, undo and Studio transfer. The production storage work in CAR-343 owns any move to independently allocated encrypted asset records, including migration and retention by history, exports and captured runs. [History](../frontend/src/history/store.ts) · [Vault payload boundaries](../frontend/src/security/vault-workspace-fields.ts)

- Importing or replacing an image, audio original or video original in Cast updates the visible Cast member and its placements after the encrypted transaction commits. **Retry Cast asset save** retains the verified bytes and the original replacement target. The save checks the workspace identity, project revision and current Cast original. A newer replacement requires a fresh file selection.

Each saved instance refers to a sprite or a scene and frame, and an existing library definition. The source stays in the library. Parameter values and enabled state belong to the instance. Copies remap typed node parameters and recognized attachment parameters that target Explore controls. Unrelated text values are preserved.

### Cast palettes

A `palette` Cast member stores 2–256 ordered `#RRGGBB` colors, distinct ignoring case. Palette members belong on the Palette track. They cannot be placed as sprites or receive Cast events. The movie palette (`paletteCastId`) defines the original color at each index, starting at zero. Each scene uses the original colors until its first palette point. The last point reached applies until the next point or scene end. This follows the movie and Score palette workflow in *Getting Started with Director MX 2004*, p. 29.

Match the displayed RGB color against the original palette once. For a match, read the same index in the target. An unmatched color or missing target entry keeps its original RGB. Edits to the base apply across scenes. Changing a target affects every point that uses that member. The Stage background, shape fills and strokes, vector colors, text (including styled runs), sprite fills and tints, and script drawings can participate. An animated color must match a base entry at the sampled frame. A palette can change matching sprite tints. An [indexed PNG](#indexed-png-colors) can also follow the palette by slot. Other images and videos keep their underlying pixels.

- **Switch** applies the target on its first frame.
- **Fade** interpolates RGB channels from the previous colors to the target over `fadeFrames` intervals. A preceding cycle contributes its colors at the frame just before the fade. The finish is an included scene frame. A new point may begin on that frame.
- **Between frames** interpolates from the same starting colors while the playhead stays at the point. `betweenMs` accepts 1–3,600,000 whole milliseconds. Score reads the run clock at 3,000 ticks per second, independently of tempo. The active `score.paletteWait` contains the point UUID (`pointId`), `arrivalOrdinal`, `fromTick` and `untilTick`. A `paletteReady` trace row records the point UUID when the change finishes.
- **Fade through** affects either fade. Omit `fadeVia` for direct interpolation or use `black` or `white` for a two-part fade. A frame fade through a color requires at least two intervals. It reaches that color after `ceil(fadeFrames / 2)` intervals. A timed fade reaches it halfway through the run-clock duration.
- **Cycle** starts with the target palette in order. Every `intervalFrames`, the color at `first` moves to `first + 1` and the color at `last` wraps to `first`. Reverse moves colors in the opposite direction. Both endpoints belong to the target palette and the range includes both.

A point has at most one of `fadeFrames`, `betweenMs` and `cycle`. Scrubbing to a timed change shows its target colors. Playing through the same frame shows the interpolation. Pause freezes the live colors for inspection or Stage export. Hold lets the change finish while keeping the playhead still. Leaving the frame cancels a pending change. Returning to the point starts a fresh one. Turning off Palette skips both mapping and timing.

A [timed palette change](STUDIO_DEV_MCP.md#time-a-palette-change-between-frames) can share a frame with [cue waits](#score-input-and-timer-waits). The first cue release cancels only the other cue waits. Automatic playback starts the frame's normal duration once both the transition and the cue waits have finished, subject to Hold. A marker jump can leave the frame earlier. The suggested run duration includes the longer of a palette change and the earliest timed or media cue deadline on a frame. Explicit run durations still apply.

The palette controls follow [Using Director MX 2004, p. 150](https://www.manualslib.com/manual/389802/Macromedia-Director-Mx-2004-Using-Director.html?page=150). To clear the movie palette, first remove all points across all scenes. See [saved actions and an example](STUDIO_DEV_MCP.md#change-colors-on-score).

### Bitmap conversion

[Convert a bitmap](STUDIO_DEV_MCP.md#convert-a-bitmap) creates a PNG in a new Cast member. A static image source supplies its original, oriented pixels before any movie palette, sprite effects or placement transform. The copy has its own natural size and default registration point. Existing members, their sprite placements and their mappings remain unchanged. Identical encoded files can share the same stored asset.

- **Trim white space** crops to the bounding box of all pixels except opaque `#ffffff`, before reducing colors. Transparent and off-white pixels count as artwork. A white-only image keeps its dimensions.
- **RGBA** saves full color and alpha without dithering or a movie palette reference.
- **Indexed PNG** uses the first 2, 4, 16 or 256 available movie colors for a depth of 1, 2, 4 or 8 bits. Squared RGB distance determines the nearest color. Ties go to the lowest movie slot. **Dither** uses Floyd–Steinberg error diffusion in alternating row directions. Exact palette matches retain their colors.
- Each distinct pair of movie slot and nonzero opacity needs a PNG slot. Fully transparent pixels share one slot. If these exceed the selected depth's capacity, conversion fails before saving. `content.paletteIndices` maps the encoded entries to the movie slots so [Score palette changes](#indexed-png-colors) can animate the copy. Removing this mapping restores the colors encoded at conversion time.

The converted PNG uses the same asset size, dimensions and project budget as other Cast images. The editor previews the conversion before saving. REST and MCP use the same conversion rules for batch validation and commit.

### Indexed PNG colors

A static PNG with an indexed color table (`PLTE`) can use a movie palette directly. The image Cast member keeps `content.kind: "asset"` and the original `assetId`. Its optional `content.paletteIndices` stores one integer per source table entry, in file order. The array accepts 1–256 entries, each from 0 to 255. Repeated values let two source colors use the same movie slot. The mapping belongs to the Cast member, so other members sharing the same file can have different mappings.

- **Import embedded palette** creates a palette in Cast in the order each distinct RGB value first appears. It requires two or more distinct RGB values. **Use as movie palette** selects the new palette and maps the image's original slots to those colors. Leaving it off preserves the previous palette and mapping.
- **Use same indices** maps each source slot to the movie slot with the same number. **Remap to nearest colors** chooses the movie slot minimizing the sum of squared differences in the red, green and blue channels. An equal distance goes to the first slot. Both choices require a movie palette. Later changes to movie colors use these saved slots.
- With no mapping or no movie palette, the original colors appear. The same applies to a missing movie slot or when **Palette** is off. A mapped image uses the movie palette even before the first Score palette point. Points can then switch, fade or cycle those slots. A missing target entry keeps the movie slot's color.
- The original file and each source entry's alpha stay intact. **Restore original colors** removes the mapping. Saving a different original through Paint or image replacement clears it. An identical-byte replacement leaves the original and mapping intact.

[Try the indexed PNG batch](STUDIO_DEV_MCP.md#map-an-indexed-png). The import and nearest-color choices follow [Using Director MX 2004, p. 45](https://www.easymanua.ls/macromedia/director-mx-2004-using-director/manual?p=45).

### Explore runtime

Studio can capture a local model and its Explore controls without an authored Score scene. The capture applies each control's saved initial value after resolving the scenario. A paused viewer edit advances to the applicable model boundary and pauses again. Stage activations, Chart activations and other queued playback inputs wait for Play. If that model boundary reaches or passes an input's acknowledged admission tick, `state.inputs` records the later tick at which playback applies the input. Native routing checks connection state when a particle picks a route. Existing traversals continue. A rate change schedules future arrivals at the new rate. A controlled Work node uses the chosen capacity in place of its automatic scaling for the run, while existing processing can finish.

When a capture has an authored Score, paused Explore edits leave its cursor, cues, Hold and waits in place. With a started Score, each model boundary reached by a paused edit adds its elapsed time to the next scheduled frame tick. Play resumes with the previous frame interval remaining. With a Ready Score, Play opens at tick zero with no prior edit, or one tick after the last Ready Explore boundary. The worker retains up to 256 native queue signals for the first resumed Score boundary. These dispatch in the regular order of native queue observations, queued playback inputs and then Behavior signals. Replay verification becomes available after Score has started and reproduces the paused edits and resumed arrivals.

A paused Explore edit also defers a waiting Explain jump and its requested pause until playback resumes. The worker identifies each named Explain jump by an admission ordinal, restarting at one after Reset. The applied input row carries the same `explainMarkerOrdinal` and its actual execution tick. This lets Explain confirm the jump it requested when other inputs target the same marker.

The Explore readout follows traffic from a source with a route control across its enabled outgoing connections. A connection can appear in **Last route** even when it has no viewer control. For such a connection, the readout uses the source and destination names.

The browser, REST, MCP and version 4 Studio Behaviors use the same value validator. The runtime projects current and pending values and the last 512 applied changes. Accepted viewer inputs belong to the replay journal. Reviewed Behavior effects are reproduced from source. Reset re-creates the captured model, controls and execution history without a document edit.

### Studio Behavior source

Studio supports Visual Nerve Script version 4 in **Sprite Behaviors** in **Inspector** and for movie, scene, frame and Cast Behaviors in **Code**. Attach one saved definition to several sprites to reuse its source with different parameters. Frame code attaches to one scene and frame. Save a source, choose **Review saved source**, and allow that exact version and source for the open project. Imported definitions need the same local review before an enabled attachment can run. [Visual Nerve Script contract](BEHAVIOR_LANGUAGE_CONTRACT.md)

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

The optional collections `movieBehaviors`, `sceneBehaviors`, `frameBehaviors`, `castBehaviors` and `behaviorInstances` share a binding ID namespace. The active movie owns startup and cleanup. An entered scene owns scene handlers. A frame belongs to the exact scene and frame where it was authored. [Lifecycle order](BEHAVIOR_LANGUAGE_CONTRACT.md#studio-version-4-lifecycle)

All Studio handlers read `event.sceneId`, `event.frame`, `event.tick` and `event.arrivalOrdinal`. The frame, tick and arrival ordinal are exact integers. Sprite handlers also read `event.spriteId`, `event.spanId` and `event.bodyId`. An untimed sprite uses the empty string as its span ID. A sprite without physics uses the empty string as its body ID. Contact handlers also read `event.colliderId`, `event.otherBodyId` and `event.otherColliderId`. `spriteActivated` adds `event.input` for pointer, touch, keyboard and API activation. IDs are read-only text. Each enabled attachment owns its own scalar parameters and property state for the lifetime of the captured run. Property state includes [typed lists and text-keyed maps](BEHAVIOR_LANGUAGE_CONTRACT.md#studio-version-4-functions-and-collections). Snapshots copy those values so later writes cannot change captured history. Reset initializes the properties from source.

A sprite attachment can also store a `spanId` for one authored Score span of that sprite. A scoped attachment receives the entry, exit, contact, activation, timer and message events of that span. Each binding keeps its own parameters and properties across visits within the captured run. A sprite-wide binding can still react in all of that sprite's spans. Moving the span keeps its attachment. Removing the span, channel or scene removes its scoped attachments. Copies remap the span reference, and Player packages include a scoped binding when its span is published. [Binding targets](STUDIO_DEV_MCP.md#edit-saved-studio-objects)

An admitted `sprite-activate` input enters the same ordered Score boundary queue as Chart and viewer controls. Stage field input normally runs before Score handlers. If an activation is already queued for the same tick, the next field edit, selection or field key uses the following tick. This preserves the text the activation reads, including across paused Explore edits and replay. The boundary uses the Score position and body membership after preceding inputs. A timed sprite must have an active span. The Score trace records `handled` or `inactive` and the input type. Inactive sprites run no handlers. Active handlers apply their normal visual effects and their Score signal and marker proposals in order. A captured Cast button supplies its default marker when the handler issues no navigation command. Scripted jumps share the per-boundary cue jump limit. Activation works during Score Hold. A globally paused run queues the input until Play. Score seek preview blocks new activations. [Stage activation language](BEHAVIOR_LANGUAGE_CONTRACT.md#studio-version-4-stage-activation)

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

Studio v4 [shared scripts](BEHAVIOR_LANGUAGE_CONTRACT.md#studio-version-4-shared-scripts) live in Cast as ordinary versioned definitions. Each import pins the definition ID in the source. Editing the name leaves imports intact. Source review, capture, Player selection and replay include the reachable saved revisions. A Cast subset additionally follows complete imports in drafts and rewrites quoted import IDs on copy. Score clipboard entries retain the revisions of reachable helpers. Referenced helpers must be unlinked before removal.

**Base parent** saves a single `parent extends` dependency. The source review includes each ancestor. Inherited methods use the receiving instance's properties and the defining script's own imports. An override preserves argument and result types. A dynamic `call` starts with the receiver and `callAncestor` starts with its immediate base. Lists visit receivers in order, skipping missing methods. A single missing method or incompatible arguments fail the handler.

**Window → Behavior diagnostics → Globals** shows the shared values for the selected run. Up to 16 names are initialized once from enabled scripts and their imported parents. Each script declares the values it accesses. All declarations for a name must agree on type and default. A handler publishes shared and private changes only when its effects succeed. Scene changes preserve globals. Reset and `clearGlobals` restore global defaults. Trials start from their own defaults and display both initial and resulting globals. Global names stay unchanged on copy. Computed target IDs may require explicit retargeting.

### Copy, import and history

| Operation | Identity rule |
| --- | --- |
| Save, reopen, drag, reorder, undo, redo or asset replacement | Preserve IDs for surviving entities. Undo and redo restore the IDs and references of the corresponding authoring state. |
| Copy selected Score spans in one project | Allocate a fresh sprite ID for each distinct source sprite and fresh IDs for the copied spans, tracks, keys and bindings. Retain Cast, asset, Chart node and body references. Preserve the copied duration, relative frame and channel offsets, volume, pose and authored attachment values. One Undo removes the pasted group. |
| Lossless import into a project namespace without a collision | Preserve IDs of existing objects, validate the full reference graph, and give repairable missing Chart targets fresh IDs. |
| Clone, cross-project copy or import with an ID collision | Build a typed old-to-new map once for each copied collection and reuse the Graph identity maps. Deep graph copies allocate fresh Studio IDs and map each node, asset and body reference once, preserving shared targets. A selected cross-project copy includes the referenced dependency closure or rejects an incomplete copy. Missing external references require an explicit supported detachment. |
| Workspace backup with named history | Reuse native and Studio identity maps across the current diagram and its named snapshots. A missing physics body, Work node or Chart connection can still have a saved binding in the current diagram. Its restored object uses the same mapped ID wherever it appears in the backup. A merge assigns a fresh ID when the original native ID is used by another diagram. Keep this identity mapping separate from the digest of immutable asset bytes. |

Native import, templates and duplication, clipboard, workspace restore and named history restore remap defined references and typed Behavior parameters. A Studio project copy also updates known IDs in script operands for bodies and Explore controls, and in comparisons with Studio event identities. Unrelated text and display labels keep their authored values. If an ID flows through a value with conflicting uses that cannot be separated safely, the copy stops with `409 STUDIO_BEHAVIOR_REFERENCE_AMBIGUOUS` and identifies the source location. The existing source review applies in the destination. [Studio graph remapping](../frontend/src/studio/graph-remap.ts) · [Repository import](../frontend/src/storage/repository.ts) · [Templates](../frontend/src/templates/templates.ts) · [History restore](../frontend/src/history/backup.ts)

Standalone project imports and copies give repairable missing Chart nodes and connections fresh target IDs. Explain steps, Explore controls, and Work property bindings that refer to the same missing object still share a target. If a later edit reuses the source object's ID, the imported project continues to report its original target as missing.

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

Studio validates each enabled v4 attachment's source, scope and required parameter values before reserving a worker. Up to 500 enabled v4 attachments can run in a capture across sprites, spans, Cast members, frames, scenes and movies. Separate instances of the same source each use a slot. The document can retain disabled attachments and older source versions for editing and transfer. An older version attached to a Studio target is inert in the Studio editor capture. It can still participate through its ordinary Chart or simulation binding under that host's own rules. A failed preflight identifies the attachment, preserves the saved project and creates no runtime. Player applies the same instance limit to the published selection and requires valid Studio v4 sources for its active Studio attachments. [REST and MCP errors](STUDIO_DEV_MCP.md#start-a-studio-run)

Reentering a sprite span creates one new activation and reattaches subscriptions. Preserve the instance state and authored parameters for the life of that run. Leaving the span cancels its pending scope work and removes its active subscriptions. Deleting an authored instance takes effect in the next capture. A typed runtime removal takes effect at an ordered boundary and disposes that active instance. Reset and teardown release all handles, timers, subscriptions and contacts. Binding and cue traces record the target, binding or instance ID, logical time, event sequence and code position. [Behavior language](BEHAVIOR_LANGUAGE_CONTRACT.md) · [Existing host](../frontend/src/simulation/behaviors.ts)

A v4 evaluation fault, rejected host action or exhausted handler budget pauses Studio at the fault boundary. The live state includes `behaviorFault` with the exact source, instance, event and code position. The Score trace also carries that attribution when the fault came through Score. Applied earlier effects and the triggering input remain inspectable. Later Score inputs at that boundary and pending inputs are discarded, and held forces are released. Read-only Score preview remains available. Play, Explain continuation and live inputs require Reset or Stop. Reset rebuilds the same reviewed capture as a fresh paused run. Stop releases it. Native model and independent Score faults retain their existing handling. [Run fault response](STUDIO_DEV_MCP.md#inspect-a-behavior-fault)

### Property ownership

For each projected property, the authoring value supplies the static fallback. For color, the saved sprite fill or tint takes precedence over the shared Cast fill or original media colors. The document permits one presentation binding per sprite property and rejects a binding that conflicts with any animation track on that property or targets geometry owned by physics. An authored animation track reserves its property against Behavior effects for the life of its span. A presentation binding reserves its property across the sprite's spans, including when its source is unavailable. The worker traces attempted Behavior color or opacity writes to either reserved property as conflicts. A `set color of sprite` on a vector or Film Loop also records a conflict and execution continues. A sampled keyframe displays **Animation**. When animation returns to the authored color, the value again comes from the sprite, Cast or original artwork. A Behavior effect supplies **Behavior** when it belongs to the displayed span or to the unscheduled sprite.

The sprite Inspector shows **Rendered properties** for position, rotation, scale, fill or tint, and opacity. It reads the same projection as Stage, Stage frame export and Player. A live linked body supplies **Physics** for geometry. The **Source** column identifies the winning track, Behavior instance, body or presentation binding. Color keys, bindings and Behavior effects control fill on shapes and cards and tint on images and videos. Text foreground color remains a Cast text style. Selection, hover and scene-wide fades use their own rendering layers.

Stage sprites that display Chart node titles use the titles from the run's saved revision. Stage frame exports use the same titles and captured project name. The authoring Stage reads the current diagram when the run is stopped. A new run captures any titles saved since the previous start.

**Export Stage** uses the editor's **Animate keyframes** setting. REST and MCP can make the same choice for each saved-frame or run-snapshot export by passing `animationsEnabled`. These requests sample the keys by default. [Stage frame export options](STUDIO_DEV_MCP.md#export-a-stage-frame)

Physics owns a dynamic body's position and rotation, including when projected through multiple sprites. Score can drive visual properties such as color and opacity. Authoring scale changes the initial collider before the next start. Reject runtime scale tracks on a physical sprite and use a separate visual representation where visual scaling is needed. A kinematic-body controller writes an explicit target through the physics host.

### Presentation property bindings

Studio v1 stores optional `propertyBindings` on the project. Each binding has its own UUID, references one sprite UUID, and captures a typed Work or physics source and a typed destination. The source range uses two finite numbers with `min < max`. Each published reading is clamped to that range and mapped linearly between `target.from` and `target.to`. Position interpolates both world-pixel coordinates, color interpolates each RGB channel, and rotation, scale and opacity interpolate their numeric values. Copies remap the binding and both ends of its reference. [Saved fields and validation](STUDIO_DEV_MCP.md#bind-a-sprite-property-to-a-run-value)

The projection reads the worker's published model and physics snapshots. It leaves the model, contacts, clocks, input tape and Score events unchanged. While Score is held, the binding follows published changes as the model and physics advance. Read-only Score seek samples the requested authored frame and uses the active run's frozen binding values. Before a run publishes a snapshot or when a source value becomes unavailable, the sprite uses its authored value. Deleting a source preserves the binding for repair, and deleting the destination sprite removes its bindings. [Projection](../frontend/src/studio/property-bindings.ts)

The Inspector saves binding edits and removals in the same encrypted workspace transaction as other Studio authoring commands. Play and Explore wait for pending binding writes when starting a new run. Saving or removing a binding affects new captures. Reset rebuilds the current capture with its original bindings. Player retains the bindings of published sprites and the dependencies they need, including a physics world used solely as a binding source. Preparation rejects a retained binding whose source cannot be resolved. [Player scope](STUDIO_PLAYER_PACKAGE.md#review-and-download)

## Logical clocks and event order

The compiled editor loads the physics solver when a Studio run needs physics. The solver and the simulation Worker share their validation and storage error dependencies through a separate module. The build rejects any dependency that imports the Worker entry again, which could replace its active message handler in WebKit.

Run the Studio scheduler through the existing SimulationService and worker. Use an integer clock of 3,000 ticks per second for Studio ordering. A native simulator millisecond maps to 3 ticks, one physics step to 50 ticks and a 30 Hz Score frame interval to 100 ticks. Map legacy timestamps after the engine's existing millisecond rounding. Feed the delegate exact native boundaries rather than a fractional tick converted through `SimulationEngine.advance()` rounding. Keep its original queue, accounting, completion, tie-breaking and replay inputs. The Studio driver includes the next native event or replay boundary, fixed physics step, due sprite message, timer deadline, Score boundary and accepted input in the same earliest-boundary selection. Legacy-only simulations retain their current execution path. [Event queue](../frontend/src/simulation/event-queue.ts) · [Engine](../frontend/src/simulation/engine.ts) · [Worker](../frontend/src/simulation/worker.ts)

The simulation clock advances monotonically. Score has a separate scene/frame cursor derived from logical advancement and ordered Score transitions. Studio scenarios have a captured run horizon, allowing a Score or physics sequence to continue even when the delegated Charts simulation has completed. The selected horizon and a native simulation's default duration stay independent of presentation tempo. Studio suggests a tempo-aware duration for a project without a simulation model, including its final visible frame. An active signal or Stage input wait without a timer or media deadline on that frame raises the suggested run duration to a minimum of 60 seconds. A palette change cannot release that wait. Rendering samples the latest projection and may interpolate presentation. Tab visibility, update rate and visual effects do not change clock advancement order. Worker pacing and event budgets may yield between chunks. Carry the remaining horizon forward with bounded catch-up. If a budget cannot be honored, pause or terminate with a diagnostic and preserve the last completed boundary.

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
| 6 | Deliver due timers and the inactivity timeout against the current Score position. A callback can change another deadline before the worker takes the next one. |
| 7 | Dispatch accepted Stage pointer observations in input order. Resolve each target against the active spans and current body membership. Collect any resulting Score signals. |
| 8 | Resolve Score signals, hold/resume and jumps in acceptance or handler trace order. A directed transition supersedes an automatic frame at the same timestamp. Exit deactivated spans, enter newly active spans, then run destination cues in stored order. Distinct visits have distinct arrival ordinals. Any cue-driven transition appends to a bounded queue at this timestamp. Reject an unbounded same-timestamp loop with a trace. |
| 9 | Derive the new read-only Stage, Score, Charts and Player projections. |

A group send resolves 1–16 bound sprite parameters in source order and evaluates the payload and delay once. Each occurrence gets its own sequence and delivery outcome. Each queued message preserves its typed arguments in the trace and received event. A disabled or inactive receiver does not change delivery to its peers. Capture, replay, copies and Player packaging follow every recipient. Text values are data, and a computed ID carried between scripts can prevent safe retargeting.

Named delivery uses the recipient's active span, Cast member, scene and frame at the delivery tick. Sprite and matching span listeners run in binding order. The same delivery can continue to the Cast member, current frame and movie. Missing handlers fall through. Cast and frame handlers consume by default. A `pass` exits immediately, preserving sprite peers and advancing to the next location at Cast or frame scope. A `stopEvent` allows local completion and skips the remaining chain for that recipient and sequence. A forwarded handler shares the tick's invocation budget and the original message depth. The trace records explicit propagation only on the handling row. Replaying a captured trial uses the original handler scope and event.

A broadcast snapshots active sprite or matching span `spriteMessage` listeners and placements with `castMessage` once per handler evaluation. Eligible Score spans appear in channel order, followed by untimed sprites in authored order. Exclude absent bodies, disabled handlers and mismatched spans. A sprite addressed through several handlers appears once. Each active sprite binding still sees its delivery unless an earlier handler uses `stopEvent`. With `into`, a writable boolean records whether any addressed sprite listened at send time. Directed messages can still reach a sprite activated before delivery. A broadcast keeps its original audience, and every delivery rechecks eligibility.

Each broadcast occupies one action. Each recipient consumes a message slot, including for a delayed broadcast. The worker checks capacity for the entire broadcast before assigning sequence numbers. No audience means a false result, an empty recipient list and no queued messages. Snapshot rows that queried the audience retain the ordered IDs for captured trials. The trace also preserves `args` for 2–16 typed scalars. A handler cannot use a typed reader on an absent or differently typed argument.

The sprite message queue holds up to 256 pending messages and accepts up to 128 for the same delivery tick. A message due beyond the capture horizon is recorded and skipped. A recipient inactive at delivery or without an eligible handler receives no effect. Reset clears the queue. Replay compares pending messages, delivery sequence and the resulting state at the target boundary.

### Timers and Stage activity

The worker considers the earliest [timer or inactivity deadline](../frontend/src/studio/timers.ts) when choosing its next logical boundary. Each millisecond adds three ticks. At equal deadlines, registration order breaks ties across named timers and inactivity. Replacing a schedule assigns a new order. A period change keeps its order and sets a new deadline from the command tick. A repeating timer advances from its previous deadline before dispatch, so its handler can cancel or reschedule the next occurrence. A one-shot timer leaves the schedule before dispatch.

A run supports up to 128 named timers plus one inactivity timeout. The shared budget is 10,000 firings per run, including inactive and unhandled deliveries. Exceeding either limit pauses the run with a Behavior fault. The worker dispatches untargeted `timer` and `timeOut` events to movie attachments. A `spriteTimer` requires the addressed sprite to have its linked body present and, when scheduled in Score, an active span. The trace points to the scheduling attachment for `timerOutcome` values `inactive`, `unhandled` and `limit`. These rows support source inspection only. Delivered callbacks can seed an isolated trial. [Language and sample scripts](BEHAVIOR_LANGUAGE_CONTRACT.md#studio-version-4-timers)

With `capabilities.studioTimerObjects`, [timer readers](BEHAVIOR_LANGUAGE_CONTRACT.md#timer-objects-and-handlers) enumerate by registration order. A handler that reads the list retains `trace[].timers` in that order at entry. Reads also reflect earlier commands in the same handler. Changing a handler preserves the deadline, order and sender. The current delivery keeps its selected `handler`. Timers at the same tick are dispatched individually, so later callbacks can see a change made by an earlier one.

A child timer belongs to the reviewed movie binding with the matching alias. A different attachment can change its method by timer name while the owner stays the same. A child receives movie and frame lifecycle calls once per matching event in registration order, even with multiple timers. The runtime samples active targets before dispatching ordinary handlers. Child calls share the attachment's state and execution limits.

The `studioLingoTimeouts` capability adds [script pause and movie-wide inactivity settings](STUDIO_DEV_MCP.md#run-a-timeout-during-a-script-pause). For scripts using these properties the clock starts with 10,800 ticks at 60 Hz, both inputs enabled and `timeoutPlay` false. Each tick is exactly 50 run ticks. The millisecond form restarts the same clock, retaining exact milliseconds. When converting between units, period displays round up and elapsed readings round down. No rounding affects the scheduled interval. A script pause with `timeoutPlay` off suspends the deadline. The displayed due tick is the predicted deadline if resumed now. A script pause leaves named timers and input handlers available. Transport Pause prevents all advancement. Inspect `timeoutState` on a snapshot, on a captured handler or in a trial. A callback sees the new interval with zero elapsed.

A matching Stage pointer press or non-repeating key press restarts the inactivity interval. Touch activations count as pointer input. API sprite activation leaves the deadline unchanged. A matching input admitted for the due tick takes effect before timer delivery. The worker journals the activity type and tick for replay. A paused Explore edit shifts pending deadlines by the edit's elapsed ticks. Score Hold and scene changes keep timers running. Global Pause and seek preview freeze them.

**Window → Behavior diagnostics → Timers** reads the live or last captured snapshot. `state.behaviors.timers` lists named schedules by deadline, including the target, period, next iteration and persistence. `spriteId` selects a sprite, `instance` selects the named child of `senderBindingId`, and omitting both selects the movie. `state.behaviors.inactivity` reports its filter, period, due tick and next iteration. Both fields are optional. Normal completion and intentional Stop retain only persistent entries in the final snapshot. They cannot fire after completion or survive a fresh capture. Reset clears all schedules. Replay compares the scheduler's order, pending deadlines and firing count alongside the rest of the run.

### Stage keyboard input

During Play, including Score holds, the browser sends `stage-key` observations from a focused Stage target to the [keyboard chain](BEHAVIOR_LANGUAGE_CONTRACT.md#stage-keyboard-handlers). A fresh press requires an active entry in `state.behaviors.keyTargets`. The empty string is the Stage background. Target eligibility follows the current placement and frame. A Stage-level handler or a reachable keyboard read from another active handler can enable background input. Workspace controls and form fields outside Stage remain separate. Editable Stage text receives its own directed input. Browser commands, composition, Tab and Escape can bypass delivery.

The worker updates `state.behaviors.keyboard` for each input in order. A fresh down resets a matching inactivity deadline before callbacks. Repeats and releases leave the deadline alone. At a shared tick, due messages and timers run before key and pointer observations. Those observations run in admission order before the Score transition. The keyboard snapshot on a trace row reflects the current event. The journal includes characters, physical codes, repeat and modifier flags. Authorized readers of the run can access them. A run that only tracks inactivity or keyboard age records just the category and tick for a key press.

With `capabilities.studioLingoKeyHandlers`, a Studio v4 script may declare `on keyDown`, `on keyUp` or both. Close each handler with `end` or its own name after `end`. The two forms receive presses (including repeats) and releases respectively. Neither receives `cancel`. In one script, choose the phase handlers or the full handler for its scope. The phase handlers are available in sprite, Cast, frame and movie scripts. The primary input slots still use `primaryKey`. Scene scripts have no key handlers.

Trials and traces keep the existing event kind and phase. A movie trial uses `movieKey` with `phase: "down"` or `phase: "up"`. The same rule applies to `frameKey`, `castKey` and `spriteKey`. During Play, only editable text fields receive the classic sprite and Cast handlers. Use explicit `spriteKey` or `castKey` for focusable artwork. Use `movieKey` for cancellation on Stage.

In keyboard and pointer callbacks, `the controlDown`, `the shiftDown` and `the optionDown` read the observed `ctrl`, `shift` and `alt` flags. The flag for `the commandDown` defaults to `meta` on Apple platforms and `ctrl` elsewhere. Outside these callbacks the properties check held keys. A trial keyboard snapshot can supply `commandModifier` as `"ctrl"` or `"meta"`. Preserve the value if present in a captured trace. [Try classic keyboard handlers](STUDIO_DEV_MCP.md#try-classic-keyboard-handlers)

With `capabilities.studioLingoKeys`, the keyboard snapshot can include `heldKeys`, the delivered key values in `heldCodes` order. These arrays must have the same length. When the last pressed code is still held, its value must match `lastKey`. Runtime snapshots omit the array for an empty set or a single held `lastCode`. For older trials without the array, only a held `lastCode` has a known character. A repeat replaces the value for its code. Release removes that pair, preserving the last press. [Character and position example](STUDIO_DEV_MCP.md#compare-a-character-with-a-physical-key)

Up to 32 simultaneous physical codes are allowed. The worker reserves queue and journal space for releases. At 3,840 queued or recorded inputs the worker stops admitting repeats, and at 4,032 it stops new presses. Releases and a single global cancel can use reserved space within the 4,096-input journal. A device losing focus releases its held set via cancel. Pause clears held keys and prevents queued presses from leaving keys stuck on resume. Stop clears held keys. Reset also clears the last press. Replay uses recorded observations and the run clock. [REST and MCP walkthrough](STUDIO_DEV_MCP.md#try-simultaneous-keys)

### Editable Stage fields

With `capabilities.studioSpriteEditability`, setting `editable` to either boolean on a text Cast member or any of its sprites declares a field for **every** placement of that member. Each counts toward the 64-field limit. A sprite override takes precedence over the Cast default. If only one sprite declares a field, its siblings default to read-only. Text with no declaration stays a static label. Only members with `editable: true` accept `autoTab`, which defaults to true for navigation by active Score channel. False inserts a tab. [Authoring commands](STUDIO_DEV_MCP.md#edit-saved-studio-objects)

When removing a sprite, reassigning it or clearing its editing override, check the other placements too. Removing the last field declaration can break a script that reads or updates a sibling. Studio blocks that change until the affected references have been updated or removed. If you want all copies to stay scriptable while rejecting typing, set the Cast default to read-only.

Each field starts with a private copy of the shared Cast text in `state.behaviors.fields.values`. Field text allows up to 16,384 UTF-16 units with LF breaks. Reject unpaired surrogates and offsets inside a surrogate pair. Run values, captured trace samples and trial fields expose the effective `editable` boolean. Omission means true. A read-only field retains text, styles and selection. Scripts can still read, select and replace text.

In VNS 4, `fieldEditable(id)` reads the value at handler entry. In a sprite event, `set editable of sprite to enabled` lasts through the current span. For an untimed sprite it lasts until reset or another change. `set editable of member to enabled` updates all fields sharing the event sprite's Cast member and their defaults for later spans in this run. In `spriteExited`, a sprite override records a conflict because its span has ended. A member write still updates all copies. Making the focused field read-only releases focus to `score` and clears held keys. Pending typing is discarded even if the script immediately restores entry. Reset restores saved defaults, overrides and initial text. [Try the Proof sheet](STUDIO_DEV_MCP.md#try-the-proof-sheet) · [Script semantics](BEHAVIOR_LANGUAGE_CONTRACT.md#editable-text)

When `capabilities.studioTextRuns` is set, Cast content can include 1–128 non-overlapping styled intervals. Live values start with the authored character attributes in `style` and inline overrides in `runs`. The two are optional. A full script rewrite drops the overrides. Partial edits move or merge them and retain the base. [Field shape and example](../API.md#styled-cast-text-and-field-selections) · [Script semantics](BEHAVIOR_LANGUAGE_CONTRACT.md#editable-text)

Styled fields use a browser selection mapped to text offsets across spans. The worker remains authoritative. A formatted paste carries plain text and relative `runs`. Pasting into an unstyled textarea promotes it to a rich editing surface and preserves focus. The host builds text nodes and inline spans from confirmed values. It never inserts clipboard markup into the DOM. Inline styles, selection, text and focus are reconstructed from the same input journal and script effects during replay. Stage snapshots for SVG or PNG export use saved Cast text and formatting.

Field focus, blur, selection, cutting and insertion use `stage-field` controls during playback. Like keyboard observations they enter the input journal and run after due timers and messages, before the Score transition. Recheck the target at delivery. An earlier script can hide the field, change its contents or move focus. Focus loss clears held keys. A newly focused field can receive a new press of the same key. A late release for a cleared key can return 409. Use `state.behaviors.fields.revision` to compare changes within one run. Input values and rejected characters can appear in the journal and are available to permitted readers.

Regular typing uses `stage-key`. A user-initiated cut copies the selected text and sends a `stage-field` control with action `cut` and the matching nonempty range. Studio and Player include the observed `state.behaviors.fields.revision` as `observedRevision`. It is optional for bridge cuts and forbidden on other actions. The worker rejects future revisions and changes to the target text or formatting since observation with 409. A further change before delivery skips deletion even if the same offsets are selected again. Selection alone and changes to other fields leave the observed text valid. Worker validation runs a Delete down and up pair with physical code `Cut`. Scripts can prevent removal. Replay and bridge controls only run the field operation and never write to the system clipboard. Pasted or composed input is one journal item with `action: "insert"`, an `input` of `paste` or `composition`, and 1–64 UTF-16 units of printable text, LF or tab. Each Unicode scalar generates a down and up pair with code `Paste` or `Convert` through the same [validation chain](BEHAVIOR_LANGUAGE_CONTRACT.md#editable-text). This keeps validation and replay independent of browser timing. Normal handler budgets still apply. Use the [two-field example](STUDIO_DEV_MCP.md#try-editable-text) to check focus, selection and rejection.

### Formatted transfers

Copy and cut rebase only the selected UTF-16 ranges. The host writes plain text and offers HTML and RTF for formatted selections. Platform support varies. Studio uses a rich representation only if its visible text agrees with the plain alternative after LF normalization, or if no plain alternative exists. When neither rich format matches, the plain value inherits the destination formatting. Each rich character, including an unmarked gap, keeps its own source attributes through keyboard filtering. No raw markup enters the input journal. The 64-unit limit applies to visible text. The worker preflights every prefix against the projected destination and the 128-run limit. It rechecks each character after script handlers run.

The Cast editor imports UTF-8 HTML and text RTF files up to 1 MiB into a draft. The same text codecs back VNS 4, Cast, Stage and Player. They handle a text-only subset including paragraph breaks, tabs, bold, italic, RGB color, whole-pixel sizes and opaque link names. Local HTML anchors become internal names. External destinations, embedded content and unsupported layout instructions do not travel. Binary RTF is rejected. [Try the two proofs](../hugo/content/help/visual-nerve-script.md#copy-a-formatted-headline)

### Text under the pointer

With `capabilities.studioTextHits`, [Stage pointer controls](STUDIO_DEV_MCP.md#select-field-text-under-the-pointer) accept a positive one-based `charIndex`, `wordIndex` and `lineIndex` together for the target field. Count UTF-16 units from the beginning of the text, groups of non-whitespace characters and hard lines. Soft wrapping, style boundaries and the visible scroll position leave these numbers unchanged. A hit must start at a Unicode scalar. A blank, a margin or empty space gives zero. Where Director reports −1 outside a field, VNS uses 0 for no text hit. VNS also reports character, word and line numbers on static Cast text. Only live fields support [item lookup and selection](BEHAVIOR_LANGUAGE_CONTRACT.md#select-text-under-the-pointer).

The browser measures the displayed characters and sends indices without copying any text into the pointer control. For a positive field hit it sends `observedRevision` from `state.behaviors.fields.revision`. This optional guard rejects a changed field with 409. Edits to another field and caret movement are safe. Inconsistent field indices and revisions attached to misses return 422. If an earlier queued edit changes the text before delivery, the handler still receives its pointer event with zero indices. A later text change clears the sampled indices without changing the last press or earlier trace rows.

Native selection reaches the worker before a pointer release handler runs. A script can replace the selected range on release. The pointer sample remains stable within each handler. The movie-wide `state.behaviors.itemDelimiter` starts as a comma. A trial can override it with one Unicode scalar, including a tab. Trace samples preserve the value on entry when read. Pause preserves the reading position. Reset clears it. Replay uses recorded hits without measuring the viewport.

### Scroll a Stage field

With `capabilities.studioFieldScroll`, [try a script that scrolls one placement](STUDIO_DEV_MCP.md#scroll-a-stage-field). A line step follows the rendered rows, including soft wraps and hard breaks. A page moves by the whole rows that fit in the text area. A row taller than the viewport advances by one screen at a time. Pixel offsets use the unscaled field coordinate system. Selection and focus are independent of the reading position.

Manual scrolling stays local unless an enabled script uses field scrolling. In that case `state.behaviors.observeFieldScroll` turns on measurements during Play. Each visible field reports its visual line offsets in a `stage-field-scroll` input. A manual scroll on an unchanged layout reports only the new position and revision guards. A field can have its own reading position while locked. The first layout resolves up to 256 queued commands per field in order, including requests from `startMovie`. An absolute command replaces earlier pending requests. Replacing the text or its inline formatting invalidates the layout and pending requests.

After a measurement, `state.behaviors.fields.scrollLayouts` follows the order of `values`. A positive sequence identifies the accepted measurement in `state.inputs`. Zero means the field still needs measuring. Use this sequence because an earlier edit or command on the same tick can invalidate a queued measurement. A stale revision at admission returns 409. Invalid coordinates return 422. Replay uses recorded positions and layouts, including after a resize. A run allows up to 2,097,152 recorded row offsets and shares the 3,840 input sampling threshold with pointer movement.

### Read visual lines

With `capabilities.studioFieldMetrics`, [measure visual lines](STUDIO_DEV_MCP.md#measure-visual-lines) on a live field. VNS 4 reads the layout at handler entry. `lineCount(id)` counts the rows that all the text occupies at this width, including blank lines. `pageHeight(id)` reads the height available for text, excluding padding. `lineHeight(id, n)` gives the height of one row. An empty field has one empty row. A trailing newline adds another. The browser measures the last row separately so unused space below it does not count.

Line numbers start at 1. Pixel offsets start at 0. `linePosToLocV(id, n)` returns a row’s top, and `locVToLinePos(id, y)` finds the row containing a pixel. Both use the entire text from its beginning. Add `scrollTop(id)` to a vertical offset within the visible text before looking up its row. Until the first measurement arrives, or if the argument falls outside the text, the top lookup returns −1 and the other readers return 0.

Opening **Use event in trial** on a handler that read a measurement restores its entry layout for that placement. In **Text fields at handler entry**, expand the field and **Visual lines**. Try a page height of 30 and line heights of `21, 17`. The two rows begin at 0 and 21 and allow eight pixels of scrolling. Editing the trial text clears the sample. The live field keeps its own text and measurements.

### Movie clipboard commands

When `capabilities.studioEditShortCuts` is available, all editable Stage fields in one movie share `state.behaviors.editShortCutsEnabled`. Play starts with the switch on. Pause and resume preserve the value. Reset restores the default. Use `set editShortCutsEnabled to false` to block cut, copy and paste. The switch leaves focus, selection, ordinary typing and input method composition available. It does not affect the Code editor or Score commands.

Studio and Player use the latest displayed setting to handle native clipboard events. A disabled command is cancelled without reading or writing its contents. A shortcut can still deliver its key events to scripts. On hosts where Shift+Delete cuts text, the native cut event provides the selection. A raw Shift+Delete key does not delete it a second time. An enabled physical Cut or Paste key leaves the key pair to the native field operation. Sending a raw `stage-key` with code `Cut`, `Copy` or `Paste` can notify handlers but never edits text by default.

The worker rejects `cut` and `insert` with `input: "paste"` with 409 while disabled. It rechecks at delivery and before applying the default edit. If a handler disables the commands during a paste, the current key still gets its release. The remaining characters are skipped. A later script change cannot reverse a native clipboard write already made by an enabled cut. Clipboard controls govern editing and do not conceal text from scripts, the input journal or authorized readers.

**Behavior diagnostics → Trace** shows the current switch for a run with fields. A handler that reads the switch captures its entry value. Choose **Use event in trial** to compare both settings in isolation. [Try both fields through REST and MCP](STUDIO_DEV_MCP.md#control-clipboard-commands).

### Primary input scripts

With `capabilities.studioPrimaryScripts`, use a reviewed movie Behavior to handle an input before its sprite, Cast member, frame and movie. Each assignment affects subsequent deliveries in this run. The current callback keeps its recipient and can still use `pass` or `stopEvent`. For example, `set mouseDownScript to "gate"` selects `on primaryPointer "gate"` for the next press and later presses until changed.

| Slot in `state.behaviors.primaryScripts` | Stage phase | Name for the default handlers |
|---|---|---|
| `mouseDownScript` | Pointer `down` | `"primaryPointer"` |
| `mouseUpScript` | Pointer `up` and `upOutside` | `"primaryPointer"` |
| `keyDownScript` | Key `down`, including repeats | `"primaryKey"` |
| `keyUpScript` | Key `up` | `"primaryKey"` |

Other phases such as `cancel` keep their unnamed handlers. The snapshot can omit `primaryScripts` before an assignment. A reported selection has all four slots. An empty string skips only the primary tier for that slot. Use the default name to restore the unnamed handlers. Reset clears the assignments. A new playthrough runs the opening scripts again.

A custom name selects exactly one enabled movie binding in the reviewed capture. Names are case-sensitive and use the same bounds as timer handlers. A missing or ambiguous name faults at the assignment. Names select compiled handlers and never execute arbitrary code. Inside a primary handler, `event.handler` gives the selected name or the default name. A trace includes `handler` for a named callback. An explicit trial can supply that name or omit it to try the unnamed version.

`flushInputEvents()` discards waiting `stage-key`, `stage-pointer` and `stage-activity` observations and pending `stage-field` inserts and cuts. The current delivery can still propagate. Field focus, selection, blur, sprite activation and Score commands continue in order. Discarding a release still clears its held state. The flush does not reverse an inactivity reset that already took place before the callbacks.

An entry marked `flushed: true` in `state.inputs` still counts toward the journal limit. Authorized run readers can see its original input. Replay preserves input order and repeats the decision. [REST and MCP walkthrough](STUDIO_DEV_MCP.md#switch-primary-input-scripts)

### Scripted Score playback

A reviewed [VNS 4 transport script](BEHAVIOR_LANGUAGE_CONTRACT.md#scripted-transport-and-tempo) controls the playhead during a run. The bridge advertises `capabilities.studioScoreTransport`. Scripted steps share the existing frame and selection rules and run in the current Score boundary. The editor's manual step commands still require Pause. Hold stops automatic advances while input, timers, physics and the model clock continue. Play releases Hold and schedules a fresh interval unless a cue is waiting. Automatic exits can hold a visit. Resuming that visit avoids a duplicate exit. Outgoing signals survive a scripted Hold and reach the waits on the next visit exactly once. A step at a scene boundary with no destination leaves the current entry handlers enabled.

The optional `state.score.scriptTempoFps` overrides the captured rate until release, Reset or a visit to a saved tempo point. Exit handlers read the outgoing rate. On both a timed advance and a manual step, Score applies a saved point after the outgoing frame script and before the destination handlers run. A mid-frame rate change scales the remaining time. It cannot postpone an already due frame or clear a wait. A full interval lasts `3000 / fps` logical ticks. Consecutive automatic visits carry the rounding error so fractional periods stay in time. Replay checks that remainder. Every interval lasts at least one tick.

Look for `tempo` records in `state.trace` when a script changes the override. `fps: 0` releases it. Step arrivals use `step-forward` and `step-backward`. Behavior traces that read the rate preserve the effective `frameTempo` and the underlying `authoredFrameTempo` in fps at handler entry. Both trial inputs accept 1 through 3,000 including fractions. Missing samples default to 30. A trial proposes actions without scheduling them.

### Direct to Stage

`studioDirectToStage` enables [the Cast layer switch](../hugo/content/help/studio-templates.md#direct-to-stage). A video or animated GIF member owns the optional boolean `content.directToStage`. Omit it or use `false` for standard compositing. A direct member's placements appear above ordinary Stage artwork, including runtime sprites, trails and script drawings. Direct placements keep their relative order. Their source transparency and captions remain visible. The renderer bypasses sprite Ink and Opacity, preserves the saved values and still fades the Stage as a whole. A direct picture cannot supply a backdrop to a lower Ink layer or erase trails as it moves.

The editor, Player, Stage stills and recorded frames use this ordering. Changes take effect without restarting the decoder, replacing a sprite, or reordering Score channels. This implements the layer behavior in *Director MX Lingo Dictionary*, p. 194, for digital video and animated GIF members. It does not expose a hardware overlay or reproduce legacy redraw artifacts. 3D settings are separate from this Cast switch.

A VNS 4 [movie script](../hugo/content/help/visual-nerve-script.md#switch-a-movie-between-layers) can override the member for one run. A write to the saved value clears the override. Changes persist across scenes and the completed frame, while resetting the run restores the saved selection. [Inspect or change saved modes](STUDIO_DEV_MCP.md#direct-to-stage).

`studioVectorDirectToStage` enables the sprite form on p. 194. The optional boolean `sprite.directToStage` defaults to false. It applies to every span of this vector sprite. Two sprites sharing one vector may use different settings. The same foreground order applies, with Trails suspended on the direct sprite. A Film Loop keeps its own internal order. Replacing the original with another vector retains the setting. Changing to a different content type drops it. Supplying the flag on a non-vector sprite is invalid even when false.

[VNS 4](../hugo/content/help/visual-nerve-script.md#bring-one-wing-to-the-front) addresses a saved vector sprite by binding, a live channel by number or the current target by `event.spriteId`. An override ends with the saved sprite’s active span. Moving the same vector in the same live channel keeps its setting. A new occupant starts in the ordinary layer. Stopping playback leaves the saved project unchanged.

### Per-sprite audio, captions and picture

With `studioVideoTracks`, [an authored video](../hugo/content/help/studio-templates.md#choose-audio-and-captions-for-a-video) has two built-in track positions. Position 1 is the picture and 2 is the original soundtrack, including silence if the file lacks audio. The 16 optional `content.tracks` follow in array order. An audio entry points to an existing audio asset. A text entry stores plain cues with millisecond boundaries `[startMs, endMs)`. The member's `audioTrack` defaults to 2, `textTrack` to 0. Zero means off. Saving or copying the member keeps every referenced original and cue.

During playback the controls and [`stage-track`](STUDIO_DEV_MCP.md#switch-video-tracks) send the same journalled choice. A [VNS 4 handler](../hugo/content/help/visual-nerve-script.md#switch-narration-and-subtitles) can select a track or inspect its contents. `state.behaviors.media.tracks` lists overrides by sprite and Cast ID. Enabling one soundtrack or caption replaces the previous selection of that kind. Disabling an unselected track has no effect. Disabling track 1 captures the picture at `frozenTimeMs`. Source time still drives sound, text, media waits and cue notifications. Re-enabling the picture catches up to the source. The selection follows the placement lifetime and does not take over the clock. Replay retains the inputs. Recorded handler trials read captured `mediaTrackSamples` at entry.

Director MX Lingo Dictionary covers track changes on p. 597 and queries on pp. 677–681. Studio uses authored alternatives, one selected sound and one selected text per sprite. **Read embedded tracks** in Cast inspects a saved MP4 or WebM locally on request. Only the checked streams become additional Studio tracks. Original bytes, existing track numbers and defaults stay intact. The browser decodes mono or stereo audio onto the source clock and verifies each WAV before one encrypted save. Plain MP4 timed text or WebVTT and WebM WebVTT become ordinary cues. A failed track remains unavailable in the picker. The bridge and script runtime enumerate the saved tracks only. The time readers describe source bounds, in sixtieths of a second. Frame stepping within a source stream and keyframe/sample lookup are separate operations.

### Scripted media playback

When `capabilities.studioMediaTransport` is true, reviewed VNS 4 handlers can [control a video sprite or use a sound channel](BEHAVIOR_LANGUAGE_CONTRACT.md#video-sprites-and-sound-channels). These commands change the current run. They leave the saved media, Score spans and audio clips intact.

During scripted playback, Studio and Player prepare up to eight short WAV originals in project order. Each must be at most 250 ms and 256 KiB. A prepared decoder is silent until a channel uses it. Concurrent channels play independently. A failed preload is retried on use. Preparation adds no script events or entries to the captured media state.

Read the optional `state.behaviors.media` object once a script takes control. Both arrays are present, including when one is empty.

- `videos[]` identifies each active override by `spriteId`. `movieTime` gives the source position rounded down to whole sixtieths of a second. `movieRate` is the current speed multiplier, zero for paused or ended video. `status` is `playing`, `paused` or `ended`.
- `sounds[]` gives the script `channel` (1–8), optional current `castId`, up to 32 queued Cast IDs in `queue`, `status`, `volume`, `muted` and `loop`. A channel can be configured before it has a member. `stopped` keeps the member at its in point with an empty queue.
- Each entry includes fractional `timeSeconds` and a `revision` to distinguish a restart or seek from continuous playback. Match by sprite or channel. Output devices, permission and monitor volume do not affect these values. `playing` describes what happens while the run clock advances. Global Pause freezes that clock.

Each movie unit is 50 of the worker’s 3,000 ticks per second. A video takes over its current Score source position, including the saved offset, and leaves script control when its span ends. Score Hold, waits and later tempo changes leave independent playback running. Scene changes and Reset release every override. A trial returns proposed effects without consuming a queue or playing a sound. Replay verifies the logical state separately from browser decoding.

### Media source ranges

Check `capabilities.studioMediaRanges`. In `state.behaviors.media`, both endpoints and `timeSeconds` refer to the beginning of the original. The in point is inclusive and the out point exclusive. Missing endpoints default to zero and the source duration respectively.

- In `videos[]`, optional `startTime` and `stopTime` share the units of `movieTime`. For example, a range from 60 to 180 plays two seconds starting one second in. Setting `startTime` seeks there. Subsequent seeks stay within the range. At the out point the video reports `ended` and a rate of zero.
- In `sounds[]`, optional `startTimeMs` and `endTimeMs` describe the current section in whole milliseconds. Looping returns to this section's start. Otherwise the next queued section begins at its own in point.
- When a waiting sound specifies a range, `queueRanges` has one object per `queue` entry in the same order. For example, `[{},{"endTimeMs":500}]` plays a complete member followed by the first half second of the next. The IDs can be identical. An absent `queueRanges` means every waiting sound plays in full.

[Inspect the run and its captured trial](STUDIO_DEV_MCP.md#inspect-media-ranges). The trial proposes `setMovieStartTime` and `setMovieStopTime` with `spriteId` and `time`. The `playSound` and `queueSound` proposals carry the optional millisecond endpoints. See [VNS 4 ranges and limits](BEHAVIOR_LANGUAGE_CONTRACT.md#video-sprites-and-sound-channels).

### Score input and timer waits

**Tempo → Wait cue** and **Cues → Cue action** create the same saved cues. Turning off **Cues** bypasses these waits. Turning off **Tempo** leaves them active. The workflow follows [Using Director MX 2004, p. 158](https://www.manualslib.com/manual/389802/Macromedia-Director-Mx-2004-Using-Director.html?page=158). See [REST and MCP examples](STUDIO_DEV_MCP.md#wait-for-input-or-a-timer) for the `studioInputWaits` capability.

- A `waitInput` cue accepts a primary click or tap on Stage, or a fresh key press with Stage focus. Use a character, Enter or an arrow. Auto-repeat, text composition and keys combined with Alt, Ctrl or Cmd do not release the wait. Set `device` to `pointer` or `key` to limit the input. During Play, Stage controls and text fields keep their own interactions. An input targets one visit by arrival ordinal. Each visit opens a new wait.
- A `waitTime` cue adds 1–3,600,000 whole milliseconds to the current frame. The run clock uses three ticks per millisecond at every Score tempo. The worker publishes `score.timeWait.fromTick` and `untilTick`. Hold permits the timer to finish. Global Pause freezes it.
- A frame allows one input wait and one timer alongside signals and a [media wait](#score-media-waits). The first release cancels all remaining cue waits on that visit. Ordered inputs take priority over a due media wait, then a due timer. The winner's optional `markerId` jumps immediately even during Hold. Otherwise Score schedules a full frame interval after release and any [timed palette change](#cast-palettes), subject to Hold.
- `score.inputWait` and `score.timeWait` identify the active waits. The worker records input outcomes as `waitInput` with the device and `matched` or `ignored`. A timer release produces `timeReady`. Successful releases include the cue UUID. A jump records a separate arrival via `input` or `time`.

### Score media waits

A **Tempo → Wait cue → Wait for media** edit creates a cue on the **Cues** row. It preserves any saved tempo on the frame. Use [the bridge walkthrough](STUDIO_DEV_MCP.md#wait-for-score-media) for `cue.upsert` and `capabilities.studioMediaWaits`.

- `waitMedia` selects one audio clip or one video span active in the cue's scene and frame. Its `targetId` identifies the placement. Source offsets count 100 ticks per frame. An explicit `cuePointMs` refers to a saved Cast time, measured at 3 ticks per millisecond. It must fall at or after the sampled position and before the exclusive clip end. With `nextCue: true` the next eligible point is resolved against the actual source clock. With no remaining point or no selector the wait uses the earlier of the source end and the trimmed out point.
- The worker publishes `score.mediaWait` and considers its `untilTick` alongside any earlier timer or palette deadline for the next Score boundary. The selected placement runs at 1× even under Hold. Other Score placements stay still. A signal, input or timed wait can release first. Matching input, a signal or a jump at the deadline takes precedence over media completion. Manual Pause freezes both clocks. A point at or behind the actual source time releases on the next tick.
- `mediaReady` closes the cue waits for this visit. A destination marker jumps immediately with `via: "media"`. Otherwise normal frame timing resumes at the saved or scripted tempo after any pending palette change, subject to Hold. `score.mediaOffsets` retains the elapsed source ticks across consecutive automatic frames. Manual steps, direct navigation, range wraps and Reset sample the original placement anew.
- Score owns video spans with media waits. VNS movie controls on those spans report a conflict. The wait itself needs no VNS binding and produces no script event. A run with an explicit horizon keeps that horizon. Suggested durations include time for the authored waits in one forward pass.

### Media cue points

With `capabilities.studioMediaCueReads`, WAV import reads [RIFF/WAVE cue entries and associated labels](https://www.mmsp.ece.mcgill.ca/Documents/AudioFormats/WAVE/Docs/riffmci.pdf#page=62). A single `data` chunk and the sample rate determine source positions. Studio rounds sample offsets to the nearest millisecond, links `LIST/adtl` labels by ID and uses a note when the label is absent. It keeps the first 256 valid, distinct IDs and positions, sorted by time. Cues at or beyond the duration are skipped. Names use UTF-8 with Windows-1252 fallback and the Cast label limits. The file stays byte-for-byte intact. The UI reports skipped entries and adjusted labels. Existing Cast cues take precedence on replacement. Imported project documents use their saved lists and never re-extract deleted cues on open.

See [Inspect Cast and playback cues](BEHAVIOR_LANGUAGE_CONTRACT.md#inspect-cast-and-playback-cues) for the VNS 4 readers and captured trials.

Check `capabilities.studioMediaCues`. Cast content of kind `media` accepts an optional `cuePoints` array. Each entry has a trimmed `name` and an absolute integer `timeMs` before the original's duration. Use distinct positions in increasing order, at most 256 per member. Names may be empty or repeated. See the [event fields and routes](BEHAVIOR_LANGUAGE_CONTRACT.md#media-cue-points-and-playback-end) and [REST and MCP walkthrough](STUDIO_DEV_MCP.md#inspect-media-cue-points).

- In **Cast → Preview media**, seek and choose **Add cue at playhead**. Save, edit and delete all use the encrypted Cast content transaction. Replacing the media retains its cue positions and rejects a replacement too short for the final point. A full `cast.upsert` must supply the cue list to keep it.
- A script starts independent playback with `play sound` or takes control of a video sprite. Ordinary Score-following media stay tied to the Score frame. A waiting Score can receive `signal score` from the independent source's cue or end handler. A Hold can resume with `play score`.
- The worker schedules each crossing on the first run tick at or after its source time, with an explicit start cue deferred one tick. Global pause freezes playback. A seek skips intervening cues. Stopping, leaving the span, removing the physics body or switching scenes cancels the affected deadlines without synthesizing end events.
- At a shared tick, physics updates membership first. Media callbacks then run before contact handlers, queued messages, timers, Stage inputs and Score transitions. Simultaneous media crossings are collected before the first handler can replace a channel. End positions are rounded to the nearest millisecond. Full-speed and fast-forward replay use the same timeline regardless of the decoding or paint rate.

### Channel pan and fades

Start with the [Night mix](../hugo/content/help/studio-templates.md#night-mix) template. Its movie script places two animated reels and starts two sound loops. Six buttons share a single script with a different choice for each placement.

Look for `capabilities.studioSoundMix`. In `state.behaviors.media.sounds[]`, `pan` is a whole number from −100 (left) through 0 (center) to 100 (right). The initial position is 0. A pan instruction during a fade sets `pendingPan`. The last request takes effect when the fade ends, including when a new fade or a direct level change interrupts it.

While a fade is active, `fade` contains `from`, `to`, `startTick` and `endTick`. The channel’s `volume` is the instantaneous linear interpolation between the two levels before mute or master gain. The end tick is exclusive. A duration of 1,000 ms spans 3,000 ticks. With 0.6 as the level, a two-second fade out reaches 0.3 after one second and 0 after two. The channel keeps playing at zero.

Channel automation follows the run clock through clip changes, loops, pauses of individual sounds and Score waits. Global Pause freezes interpolation. A scene change or Reset clears it. Player and Studio use Web Audio for continuous ramps and stereo panning. A browser without that support still applies the projected volume at each update and reports centered playback for a requested nonzero pan. See [the script commands](BEHAVIOR_LANGUAGE_CONTRACT.md#video-sprites-and-sound-channels).

### Frame navigation

With `capabilities.studioFrameNavigation`, a [frame exit script](BEHAVIOR_LANGUAGE_CONTRACT.md#choose-the-next-frame) can choose the next visit. Score waits for the full frame interval, processes queued input and then asks the outgoing frame for a destination before changing spans or dispatching entry events. The exit runs once for that visit. Its signals reach waits at the actual destination after cue setup. Even a jump to the same frame has a new arrival ordinal and a new interval. Spans that remain active receive their next step.

An explicit step, sprite jump or cue destination wins over an exit command. Stop runs cleanup without following jumps. Hold and waiting cues postpone automatic navigation. At the final frame a conditional exit can fall through. Without another destination or a pending return, automatic playback then rests without a second exit on cleanup.

With `capabilities.studioKeyNavigation`, the Studio v4 keyboard handlers `primaryKey`, `spriteKey`, `castKey`, `frameKey` and `movieKey` can direct Score. Use `go to frame 15` for a zero-based frame in the same scene, `go to the frame` to revisit the event frame, `go loop` for the nearest marker at or before that frame or `go to marker target` for a bound marker UUID. Check `event.phase` and `event.repeat` to jump only on a fresh press. [Navigate with the arrow keys](STUDIO_DEV_MCP.md#navigate-with-the-arrow-keys)

Direct frame arrivals use `via: "frame"`. A marker loop uses `via: "marker-loop"` with the chosen `markerId` when available. Bound marker jumps keep `via: "goto"`. These jumps share the per-tick limit and preserve pending sequence returns.

### Sequence calls

The [sequence commands](BEHAVIOR_LANGUAGE_CONTRACT.md#play-a-sequence) run on the Score boundary. Frame scripts enqueue them in source order after authored cues. The return position comes from the calling event. On the last frame, a call with no further work transfers directly and retains the outer caller. If there is a continuation, it finishes on that frame without re-entering the calling script. Score displays the current **Sequence depth** only while return positions are pending.

- `play done` consumes the newest pending return. With no caller it leaves the position and schedule unchanged. Like other explicit navigation commands, it takes precedence over a button's default marker.
- Reaching the end of a scene with a caller automatically returns after the final frame's full tempo interval. Hold, a waiting cue or a local range loop can defer this return. The run duration remains an independent upper bound.
- Arrivals from calls and returns count toward the shared 64 jumps per tick. The 33rd pending return stops the run with `sequence-limit`. A missing marker cannot add a return. Reset clears all positions and their saved execution state. Replay compares the ordered return positions, suspended events, local values and execution counters.
- On return, Stage restores the active spans before running the [suspended binding](BEHAVIOR_LANGUAGE_CONTRACT.md#play-a-sequence). An immediate call to another sequence defers the regular frame entry handler. Each new segment counts toward the handler limit for its return tick. A failure identifies the failing source line. Earlier completed segments keep their effects.
- A `state.behaviors.trace` row can carry `resumedFromLine`. The row's line and column identify the executed statement for applied effects. A resumed handler entry points at the original call. Script locations are one-based. The private execution state never becomes a trace field or a run control.

### Stage pointer input

[Coast postcards](../hugo/content/help/studio-templates.md#coast-postcards) demonstrates a direct marker jump from a shared Cast attachment. Pointer handlers propose signals and jumps in source order. The worker applies them after admitted Score controls and before automatic advancement. They share the limit of 64 cue and script jumps per boundary. A fault during delivery discards that observation's proposals. Signals still address the arrival on which they were emitted.

A primary `up` and the matching pointer or touch activation can reach different ticks. The worker pairs them by input order, sprite ID and input type. An executed jump handles the following click once, including when a native marker points to the same frame and the sprite stays active. Without a jump, normal activation and the Cast button's marker remain available. A new press, cancellation, outside release or reset clears the pending match. Keyboard and API activations remain independent. Replay derives the same result from the journal.

Studio and Player expose the [pointer handler chain](BEHAVIOR_LANGUAGE_CONTRACT.md#stage-pointer-handlers) during live playback, including Score Hold. A paused run, seek preview or pending paused Explore edit rejects a new `stage-pointer` input. A `down` resets a matching inactivity deadline before timer delivery. The worker dispatches the pointer handlers after due timers and before Score transitions at that boundary. It supplies the current Score position, Cast member, active span and linked body. An inactive timed sprite or an absent linked body skips the entire chain.

`state.behaviors.pointerTargets` lists sprite IDs captured by enabled sprite, span and Cast handlers and sprites eligible for [direct dragging](#moveable-sprites). An empty string in the list enables any captured sprite and the Stage background for movie or frame handlers. `pointerPhases` reports the phases the browser observes. Simple top-level guards of the form `if event.phase == "down" then` can narrow that set. An unguarded statement or an `else` can require every phase. When a press can select a named `mouseUpScript`, both Studio and Player sample `up` and `upOutside` immediately so that a fast release can reach the new handler before the next browser update. This optimization concerns browser sampling. The worker still applies the full handler chain to each accepted input.

The browser uses the transformed Stage artwork and presentation clip for targeting. It samples movement, keeps a drag attached to the original target and flushes its last sample before release. It observes `within` periodically while the pointer remains over a target. Coordinates are rounded in Stage space. For text, the input can carry three positive glyph indices on a text sprite, three zeros or no indices. Missing indices become zero in the delivered event. The journal stores the admitted observations with coordinates, modifiers and indices. Replay uses those values without repeating browser hit tests. [Browser routing](../frontend/src/studio/stage-pointer.ts) · [Text hit testing](../frontend/src/studio/stage-pointer-hit.ts)

When an enabled Behavior uses pointer readers, `state.behaviors.observePointer` enables observation across the Stage, even without a pointer handler. Through drag and release, `spriteId` selects the original recipient. The browser also records `inside` and `hitSpriteId` in the control and journal. These two fields stay outside the script event. A background hit has `inside: true` and an empty hit ID. Outside Stage the hit ID is also empty. A caller omitting the pair gets the recipient as the default hit except on `leave`, `upOutside` and `cancel`, which default to outside. Cancellation always clears the hit.

The run publishes `state.behaviors.inputState` when a script needs pointer or keyboard activity. Each handler that reads it captures the sample on its trace row. During Score Hold, the run clock and input observations continue. Reset starts with no hit, no button, zero coordinates and zero timestamps.

| Snapshot fields | Script readers | Meaning |
| --- | --- | --- |
| `x`, `y`, `inside` | `mouseH()`, `mouseV()`, `mouseLoc()`, `mouseInside()` | Last observed Stage coordinates, including positions outside the frame, and whether the hit was inside. |
| `spriteId`, `castId` | `mouseSprite()`, `mouseMember()` | Sprite and Cast member under the pointer at the observation. |
| `charIndex`, `wordIndex`, `lineIndex` | `mouseChar()`, `mouseWord()`, `mouseLine()` | Present together on a text hit. On a field, `mouseItem()` also reads the text and the active delimiter. [Selection and replay](#text-under-the-pointer) |
| `button` | `mouseDown()`, `mouseUp()`, `mouseButton()` | Held button. A release or cancellation sets it to `none`. |
| `clickX`, `clickY`, `clickSpriteId`, `clickCastId` | `clickLoc()`, `clickOn()`, `clickMember()` | Last press origin and hit, retained after release. |
| `clickTick`, `rollTick`, `keyTick` | `lastClickTicks()`, `lastRollTicks()`, `lastKeyTicks()`, `lastEventTicks()` | Absolute run ticks of press, movement and keyboard activity. Readers subtract the corresponding tick from the handler tick. The last reader uses the most recent of the three. |

At 3,000 run ticks per second, an age of 750 means 250 ms. Before the first observation, elapsed time starts at tick zero. Movement includes `move`, `drag` and position changes on `enter` or `leave`. When `observeKeyActivity` is active, a `stage-activity` input of `keyboard` updates the key clock without collecting the character. It needs no inactivity timer. A non-repeating Stage key press also updates this clock.

[Try a captured row](STUDIO_DEV_MCP.md#compare-the-pointer-hit-and-the-press) to reuse its sample. A saved trial without an explicit sample starts from its event. To override either, supply a complete `inputState` beside `event`. Use integer coordinates from −1,000,000 to 1,000,000 and absolute ticks from zero through `event.tick`. Each sprite and Cast pair must be empty together or both nonblank, up to 200 characters each. Use empty current IDs outside Stage.

The browser samples `move` every 125 ms, `drag` every 40 ms and `within` every second. If a pressed pointer is interrupted by Pause or preview, the same session sends one `cancel` on resume when observed. Reset or replacement discards the interrupted press.

The run journal holds 4,096 inputs. The worker counts both recorded inputs and queued user inputs when reserving slots. Starting at 3,840 it rejects `move`, `drag` and `within`. At 4,032 only `up`, `upOutside` and `cancel` remain available to pointer scripts. At 4,064 it reserves the remaining slots for other controls. A reserved input returns 409. The published `pointerPhases` reflects the recorded count. Studio and Player show a notice when sampling stops. Reset clears the journal.

**Window → Behavior diagnostics → Trace** lists the captured pointer targets and phases under **Pointer input**. Each row identifies the handler location, the event recipient and explicit forwarding decisions. A recorded `inputState` identifies the observed hit separately. Trials require all event fields, including the four target ID fields and three indices. A background trial uses empty target IDs and zero indices.

### Scripted Stage drawings

When `capabilities.studioDrawings` is true, all Studio v4 event handlers in a run share one drawing layer above composited sprites and below [Direct to Stage](#direct-to-stage) placements. A movie handler can start with `On startmovie` and close with `end` or `end startMovie`. The alias is case-insensitive. Trials and traces use the canonical event kind `movieStarted`. [Draw on movie start](STUDIO_DEV_MCP.md#draw-on-movie-start)

Each command accepts typed expressions. Every proposed effect includes `kind`, `name`, `line` and `column`. Use a nonblank, case-sensitive text name of at most 80 UTF-16 units without control characters. Colors are six-digit hex strings such as `"#ffbf44"`. Coordinates are integer Stage pixels from −1,000,000 to 1,000,000.

| Effect | Additional fields | Meaning |
| --- | --- | --- |
| `drawRectangle`, `drawEllipse` | `x`, `y`, `width`, `height`, `color` | Fill the shape within the box starting at the top left. Both dimensions are integers from 1 to 100,000. |
| `drawLine` | `x`, `y`, `x2`, `y2`, `width`, `color` | Draw between the endpoints with an integer stroke width of 1–128 pixels. |
| `eraseDrawing` | None | Remove the drawing if present. An unknown name leaves the layer unchanged. |

`state.behaviors.drawings` contains the active draw actions in paint order, including their source locations. An empty layer omits the array. Reusing a name replaces the previous drawing in place. Erasing and then redrawing puts it on top. At 256 active names, a new name faults at its source line. Replacements and erasures remain available. Reset clears the layer. The next live start runs initialization again. Drawings leave Cast and Score unchanged. [SVG and PNG run exports](STUDIO_DEV_MCP.md#export-a-stage-frame) include the published layer.

### Pinned Score channels

With `capabilities.studioScorePuppets`, any Studio v4 handler can pin the active placement and sampled pose of a saved Score channel. Use `puppetSprite 1, true` for the first channel in the current scene and `puppetSprite 1, false` to release it. Pinning requires an occupied channel. Releasing an existing empty channel has no effect. In a sprite event, `set puppet of sprite to true` and `set puppet of sprite to false` use the event sprite's saved placement. [Try Score handoff](STUDIO_DEV_MCP.md#try-score-handoff)

| Field | Numbering | Scope |
| --- | --- | --- |
| `scoreChannel` | 1–1,000,000 | One-based position in the current scene's saved Score channel order. |
| `channel` | 1–128 | Independent [runtime sprite channels](#runtime-sprite-channels) shared by the run. |

Both command forms propose a `puppetSprite` effect with boolean `enabled`, `line` and `column`. The event sprite form omits `scoreChannel`. A live pin always records the resolved `scoreChannel`, `channelId`, `sceneId`, `spanId`, `spriteId` and zero-based sampled `frame`. Read these entries in `state.behaviors.puppetChannels`, sorted by ascending `scoreChannel`. An empty list is omitted.

The playhead can cross gaps and later spans while the pinned placement stays active. The live `state.score.activeSpanIds` and `state.score.activeSpriteIds` include the effective placement. Scrubbing reads the original Score in `state.preview` and leaves the live pin intact. Physics and property bindings retain ownership of the properties they control.

Release restores the current Score frame, including its active placement, keyframe values and default field editability. Text edits survive the release. Switching scenes or resetting the run clears its pins. Returning to the scene starts with the authored placements. A completed run retains its final pose for export and replay.

### Runtime vectors

With `capabilities.studioRuntimeVectors`, any Studio v4 handler can create and edit temporary vector artwork. Handlers in one run share these originals. Their names are independent of saved Cast members and runtime bitmaps. Use quoted literals for names in commands and text expressions in readers. Names are case-sensitive and use 1–80 UTF-16 units without leading or trailing whitespace or C0/C1 controls. The normal saved-source review applies. [Try Vector wings](STUDIO_DEV_MCP.md#try-vector-wings)

Every proposed write in a trial includes `kind`, `line`, `column` and `vector`. For copies, `vector` names the destination. All numeric arguments are integers. Paths and vertices are numbered from one. Points and relative Bézier handles use `{x,y}` coordinates in the range −32,768 to 32,768. Colors use `#RRGGBB` and retain the supplied case.

| Effect | Additional fields | Result |
| --- | --- | --- |
| `createVector` | `width`, `height` | Create or clear artwork with dimensions 1–4,096 pixels, no paths, no fill and a one-pixel black stroke. |
| `copyVector` | `source` | Copy the current geometry and appearance. Later edits to either original leave the other unchanged. |
| `addVectorPath` | `start`, `end` | Add an open path with these two points. |
| `addVectorPoint` | `path`, `value` | Append a vertex to this path. |
| `deleteVectorPoint` | `path`, `index` | Remove a vertex. Keep at least two on an open path and three on a closed path. |
| `setVectorPoint` | `path`, `index`, `value` | Move a vertex with its handles. |
| `setVectorHandle` | `path`, `index`, `side`, `value` | Use `in` or `out` for the side. An offset of `point(0,0)` clears the handle. |
| `setVectorClosed` | `path`, `closed` | Close or reopen a path. Only closed paths receive the shared even-odd fill. |
| `setVectorStroke` | `color`, `width` | Set the shared outline width from 0 to 64 pixels. Zero hides it. |
| `setVectorFill` | `fill` | Use `kind: "none"`, `kind: "solid"` with `color`, or `linear` or `radial` with `start`, `end` and `angle` from −360 to 360 degrees. |
| `placeVector` | `channel`, `x`, `y`, `width`, `height` | Place artwork with at least one path using [runtime sprite](#runtime-sprite-channels) limits. Every sprite with this source follows further edits. |

Use `vectorPathCount(name)`, `vectorPointCount(name, path)` and `vectorClosed(name, path)` to inspect the structure. Read a vertex or one of its handles with `vectorPoint(name, path, index)`, `vectorInHandle(name, path, index)` and `vectorOutHandle(name, path, index)`. Missing handles return `point(0,0)`. Readers see earlier edits in the handler and produce no trial effects. Each isolated trial starts empty, including trials of captured events.

A run supports eight vectors with up to 64 paths and 256 points each. All vectors combined can contain 1,024 points. Each tick allows 65,536 units of work across all handlers. Each operation costs one unit. An edit also costs one unit per existing point in the affected vector. A copy adds the source point count.

`state.behaviors.runtimeVectors` lists each temporary `castId` UUID, `name` and `content`, including unplaced artwork. Match the ID to `runtimeSprites`. The content follows the [vector artwork format](#vector-artwork) with integer coordinates and dimensions. Gradient snapshots add `cycles: 1`, `spread: 100` and zero offsets. Runtime vectors can have an empty `paths` array. Recreating or copying to an existing name preserves its ID. Empty artwork stays invisible until a path is added. The collection is omitted when empty. Reset clears it and replay rebuilds it from the script and inputs. The saved Cast stays unchanged.

### Runtime bitmaps

With `capabilities.studioRuntimeBitmaps`, every Studio v4 event handler can create and edit temporary RGBA images. Handlers in the same run see each other's edits. The usual saved-source review applies. These images never enter the saved Cast or the project's asset list. [Try Pixel arcade](STUDIO_DEV_MCP.md#try-pixel-arcade)

Commands take quoted, case-sensitive names of 1–80 UTF-16 units without leading or trailing whitespace or C0/C1 controls. Create the image before using it. Colors accept `#RRGGBB` or `#RRGGBBAA` in either case. Omitted alpha means opaque. The proposed effect keeps the supplied case. The expression `getPixel("Lamp", 5, 6)` takes a text expression for the name and returns lowercase `#rrggbbaa`. It sees earlier writes in the same handler.

Every trial effect below includes `kind`, `bitmap`, `line` and `column`. The `bitmap` field identifies the destination for a copy.

| Effect | Additional fields | Meaning |
| --- | --- | --- |
| `createBitmap` | `width`, `height` | Create a transparent image. Reusing the name clears and resizes it while keeping its `castId` and placements. |
| `paintBitmap` | `shape`, `filled`, `x`, `y`, `width`, `height`, `color` | Draw a `rectangle` or `ellipse`. `draw` gives a one-pixel outline and `filled: false`. `fill` gives a solid shape and `filled: true`. |
| `setPixel` | `x`, `y`, `color` | Set a single pixel inside the image. Both reading and writing require in-bounds coordinates. |
| `copyPixels` | `source`, `x`, `y`, optional `mask` | Copy the entire source. A mask must match the source dimensions. Its alpha controls replacement coverage from 0 (unchanged) to 255 (full replacement). |
| `placeBitmap` | `channel`, `x`, `y`, `width`, `height` | Place the image using the same Stage coordinates, size limits and channel rules as [runtime sprites](#runtime-sprite-channels). Every placement shows subsequent edits. |

Bitmap and shape dimensions are integers from 1 to 256. Local coordinates are zero-based, with the origin at top left. Shapes and copies accept integer offsets from −256 to 256 and clip to the destination. Each run can hold eight images and 65,536 pixels in total. A tick permits 262,144 pixels of work across all handlers. Each creation and shape costs its full area, a copy costs the source area, and a single read or write costs one pixel.

`state.behaviors.runtimeBitmaps` lists each image's temporary `castId` UUID, `name`, `width`, `height` and `pngBase64` (standard padded base64 PNG without a data URL prefix). Match by `castId` to find placements in `runtimeSprites`. Unplaced images remain available even after removing a sprite. An empty collection omits the array. Reset clears it. Replay recreates it from the script and recorded inputs. Each isolated trial starts empty, including trials of captured events. Reading an image created only in an earlier handler reports a binding diagnostic.

### Runtime sprite channels

With `capabilities.studioRuntimeSprites`, all Studio v4 event handlers in a run share 128 numbered channels. The `from member` form uses a quoted, nonblank literal matching exactly one Cast name, including case. Choose a shape, vector, bitmap image or text member. With `capabilities.studioRuntimeGifs`, you can also place an [animated GIF](#animated-gif-sprites). The entire source, including the name, must fit in 16,384 UTF-16 units. The literal lets Player packaging identify the required artwork. [Try Pinwheels](STUDIO_DEV_MCP.md#try-runtime-sprite-channels)

Every proposed effect contains `kind`, `channel`, `line` and `column`. Channels and layers are integers from 1 to 128.

| Effect | Additional fields | Meaning |
| --- | --- | --- |
| `placeSprite` | `member`, `x`, `y`, `width`, `height` | Place or resize the member. Use whole Stage pixels from −1,000,000 to 1,000,000 for coordinates and 1–100,000 for dimensions. |
| `placeBitmap` | `bitmap`, `x`, `y`, `width`, `height` | Place or resize a [temporary bitmap](#runtime-bitmaps) in the same Stage pixel ranges. |
| `placeVector` | `vector`, `x`, `y`, `width`, `height` | Place or resize a [temporary vector](#runtime-vectors) in the same Stage pixel ranges. |
| `removeSprite` | None | Free the channel. Removing an empty channel has no effect. |
| `setSpriteAngle` | `angle` | Set rotation in whole degrees from −360 to 360. |
| `setSpriteVisible` | `visible` | Show or hide the sprite with a boolean. Hiding keeps the channel occupied. |
| `setSpriteLayer` | `layer` | Change paint order while retaining the channel number. |
| `setSpriteText` | `text` | Override one text sprite with valid Unicode, LF line breaks and at most 16,384 UTF-16 units. An empty string clears its displayed text. |
| `pauseChannelGif` | None | Hold the current GIF image on this runtime channel. |
| `resumeChannelGif` | None | Continue at the following image when paused. |
| `rewindChannelGif` | None | Return to the first image, preserving the pause state. |
| `setChannelGifFrame` | `frame` | Choose an image (0–255) present in this GIF, preserving the pause state. |

Place a sprite before setting its properties. A new occupant starts with a fresh `spriteId` UUID, the `castId` UUID of its saved Cast member, temporary bitmap or temporary vector, angle zero, visibility on and layer equal to its channel. Placing the same member again replaces any earlier position override with the explicit box and preserves the ID, angle, visibility, layer and text. Replacing the member or placing it after removal starts a new occupant. Saved Cast content, sprites and Score channels stay unchanged.

`place sprite` requires integer coordinates. After `set position of sprite`, the published `x` and `y` describe the unrotated top-left transform. Rotation or a custom registration point can make these offsets fractional even when the registration point is at a whole pixel. The offsets and all edges of the rotated bounds must stay within ±1,000,000 Stage pixels. After [resizing](#points-and-rectangles), the published `width` and `height` can be fractional. Each must be positive and at most 2,000,000 pixels.

`state.behaviors.runtimeSprites` lists occupied channels by ascending layer, breaking ties by ascending channel. It omits the array when empty. In ordinary layers, visible placements appear above authored sprites and below script drawings, including in [run SVG and PNG exports](STUDIO_DEV_MCP.md#export-a-stage-frame). Reset clears the channels. The optional `channel` on each `spriteGeometry` sample supplies the result of `spriteChannel(id)` at handler entry. An omitted channel defaults to zero. Authored sprites and the Stage background both return zero. A background hit needs no geometry sample for `spriteChannel(event.spriteId)`.

### Panorama sprites

A [panorama](STUDIO_QTVR.md) keeps up to 32 linked views in a single Cast member. The world wraps horizontally. Each projected pixel and each pointer sample use the same camera ray. The angular hit test returns the first enabled link or 0. The projected bounds clip to the viewport, including the longitude seam. An offscreen or missing hotspot has empty bounds. The visible arrow is also a target. Every placement keeps its own transient camera. Entering a view resets to that node's authored direction and vertical field of view. A saved camera changes only through a Cast edit.

The canvas dispatches bubbling DOM events with prefix `vn-panorama:`. Each detail includes `spriteId`, `nodeId`, `pan`, `tilt` and `fieldOfView`. Pointer or keyboard focus emits `hotspot-enter` and `hotspot-exit` with `hotspotId`. Activating a link emits `trigger` with both `hotspotId` and `targetNodeId`, followed by `node-exit` with `targetNodeId`. A host can prevent either action with `preventDefault()`. A successful transition clears the old highlight and emits `node-enter` for the destination. Use the DOM events for the local viewer and link tester. VNS does not run inside a DOM listener.

**Live playback.** Each active placement has an independent camera, hovered link and per-node overrides for disabled links. A movie can set its opening camera during `on startMovie`. The first active view sends `nodeEnter`. For each hover or click, the sprite handler has first refusal and can use `pass` to deliver the matching movie handler. Clicking a link normally delivers `hotspotClick`, `nodeExit`, `hotspotExit` if highlighted, then `nodeEnter`. The click or exit handler can use `cancelNavigation` to stay in the current view. An explicit `set panoramaNode` skips the click. Handlers read the camera and Stage geometry at entry. Later handlers see applied changes.

**Replay.** The worker journals [camera, hover and click inputs](STUDIO_DEV_MCP.md#control-a-live-panorama) with the observed node ID. A late click cannot activate a link in another view. Replay reconstructs the camera and link overrides without re-dispatching DOM gestures. A paused run shows the captured view. The Cast editor's link test remains local and script-free. See [the language example](../hugo/content/help/visual-nerve-script.md#control-a-panorama-tour). See *Director MX Lingo Dictionary*, pp. 212, 231, 267, 293–294, 433–434, 458, 509, 666 and 687.

### Animated GIF sprites

* **Cast.** `cast.gif.import` turns a single GIF into one `animatedGif` member. Its ordered `frames` reference composited PNG assets with the same dimensions, plus each `delayMs`. Identical PNGs can be shared. Import saves the visual content and timing, without retaining source GIF bytes. The separate PNG sequence workflow still creates a Cast member per selected image.
* **GIF color tables.** With `studioGifPalettes`, [`imageOptions`](STUDIO_DEV_MCP.md#use-gif-palettes) can import a palette, map or convert the frames. Import collects the first occurrence of each RGB value from the global table then all local tables in file order, including unused entries. The palette requires 2–256 distinct colors. Selecting it as the movie palette also maps the frames. Otherwise the animation keeps its original colors and the existing movie palette stays selected.
* **Frame mappings.** Each composed PNG can have its own `frames[i].paletteIndices` with the [indexed PNG rules](#indexed-png-colors). Slot identity follows the pixel's source table through transparent overlays, background clears and restoration of earlier frames. A local table can reuse the same slot for a different RGB value. Different slots with the same RGB can follow different movie colors. Each composed frame needs one entry per distinct combination of source slot, color and alpha, up to 256 entries. When exact mapping cannot fit, keep the original colors or convert the frames. Disabling **Palette** shows the stored PNGs with their saved alpha.
* **Conversion.** [Bitmap conversion](#bitmap-conversion) keeps delays and loop metadata. A shared crop removes only outer rows and columns that stay opaque white in every selected frame. If all frames are white, keep their original dimensions. The stored indexed PNGs now contain the converted colors. Studio can apply the same options to a sequence of stills. Files of different sizes use individual crops.
* **Script placement.** With `studioRuntimeGifs`, [place an animated GIF by name](STUDIO_DEV_MCP.md#place-an-animated-gif-from-a-movie-script) on a numbered runtime channel. Its clock starts when placed and keeps the file delays and repeats across Score waits and scene changes. Moving, resizing, hiding or placing the same member on that channel preserves its clock. Removing or replacing it releases the clock. Each channel has its own `spriteId` for `state.score.gifFrames`. The GIF member's **Direct to Stage** setting applies to all its copies.
* **Trial targets.** Use a numeric channel expression for the four [channel effects](#runtime-sprite-channels). Existing text bindings and `event.spriteId` still use sprite IDs. A fresh trial starts with empty script channels. A captured trial can resolve earlier placements from read-only `state.behaviors.trace[].runtimeGifSamples`, each with `channel`, `spriteId` and `castId`. A handler's own placement and removal effects apply in source order.
* **Time.** `sprite.gif.mode` accepts `normal` (default), `fixed` and `lockStep`, as in *Director MX Lingo Dictionary*, pp. 4 and 481. The first uses per-image delays, with 100 ms for a zero delay. The second uses `fixedRate` (1–120 fps, default 12) with no cumulative rounding. Both sample logical run ticks during a Score hold or wait. The third advances with the playhead. Manual jumps, span entry and seeks sample at the destination using saved tempo points. A cut retains `sourceOffsetFrames` at the 30 fps source clock. A simulation pause freezes all clocks.
* **Repeats.** Omitted file `loopCount` plays once, zero repeats indefinitely and a positive file count gives additional repeats. An explicit sprite count gives total plays from 1 to 65536, or zero for unlimited playback. A partial first cycle from `startFrame` counts as one play. A completed animation retains the final image. The default span for unlimited playback covers at least one full cycle and three seconds. Adjust the span if changing timing later.
* **Transport.** The worker publishes `score.gifFrames` with the sprite ID, zero-based frame and status. Replays compare both current frames and clock state. Pausing retains the current image. Resuming a paused sprite starts the next image and preserves its remaining play count. Rewind and explicit seeks restart counting at the requested frame and keep the pause flag. See *Director MX Lingo Dictionary*, pp. 470, 551 and 553, and the [VNS example](../hugo/content/help/visual-nerve-script.md#control-two-copies-of-an-animated-gif).

### Film Loops

A `filmLoop` Cast member stores one editable local Score beginning at frame zero. Its IDs are local to the source except for Cast references. Artwork, Cast changes on spans and audio clips use originals in the parent project. The source keeps its own layer order. Cast collections include these dependencies and remap their references on import. Player includes the artwork and sound needed by a used loop.

- Choose 1–256 distinct visual spans and up to 256 distinct audio clips in the same scene. Every selection must overlap the capture interval. The local Score has 1–3,600 frames, 1–256 sprites and 1–256 channels. Each sprite and channel must occur in a span. The sum of the captured span lengths cannot exceed 20,000 frames.
- Use shapes, vectors, images and static text. Exclude editable or read-only fields, buttons, video, chart links, physics bodies, moveable spans and nested Film Loops. Capture rejects model bindings and scripts on the selected sprites, spans or referenced Cast members. Apply color to artwork inside the Film Loop. The outer sprite accepts no color override, color track or color binding.
- Across all Film Loop sprites, the expanded sources may contain up to 4,096 sprites and clips combined, including at most 256 clips. Each sprite using the same loop counts its source again.

`filmLoop.capture` keeps the original scene and saves the interval from `firstFrame` inclusive to `endFrame` exclusive. Omit `audioClipIds` for visuals only. Trimming a clip adds the skipped frames to its existing `offsetFrames`. Trimming a span keeps its active Cast frame at the cut. Tracks retain their curves when all keys fit. Where the cut excludes keys, Studio samples the retained motion at integer Score frames. The calculated bounds enclose the visible poses. A capture requires visible artwork. [Capture and place a Film Loop](STUDIO_DEV_MCP.md#capture-and-place-a-film-loop)

The shared capture defaults are `loop: true`, `audio: true` and `framing: "scale"`. The `scale` option fits the entire source rectangle to the sprite. Both `crop` and `center` keep its original size and clip it to the sprite, aligned at the top left or center respectively. Bounds use finite Stage pixel coordinates and positive finite dimensions.

Use `sprite.filmLoop` to replace one sprite's playback settings. Omitted `loop` and `audio` inherit the Cast values. Omitted `startFrame` defaults to zero. It must be an integer within the local scene. Send `settings: null` to clear all overrides. Playback starts at that local frame when the span begins, or at the scene start for an untimed sprite. Each host frame advances the local Score by one frame. At the end it wraps to frame zero or holds the last image with audio stopped. The stopped main Score shows the starting pose while editing. Use the local Score to inspect individual source frames.

`filmLoop.update` patches the shared member. Replacing the complete source recomputes the bounds unless the same update supplies them. A full `cast.upsert` must include the complete content. `filmLoop.restore` copies the saved local Score onto fresh channels in a destination scene, extending the scene when needed. It allocates fresh IDs for the restored items and retains the shared Cast references. It leaves the original member and its placements intact. [Update or restore a Film Loop](STUDIO_DEV_MCP.md#update-or-restore-a-film-loop)

### Position curves and recorded motion

Only position tracks accept `positionTween` and only position keys accept `curvature`. The outgoing key's override takes precedence over the track default. With neither setting, the segment is straight. A `keyframe.upsert` that omits curvature preserves an existing override. In `track.positionTween`, a null `tween` removes the track settings and a null entry curvature removes that individual override. Each segment edit must identify a distinct key on the selected track. The saved project omits cleared properties.

Curvature is finite and ranges from 0 to 2. At 0, the sprite follows a straight line. At 1, Catmull–Rom interpolation uses adjacent positions to curve the path. At 2, the deviation from the straight path doubles. Fractional values blend the effects. Two positions alone give a straight path. Equal adjacent positions hold still. `continuous` joins the ends only when the first and last positions coincide. `smoothChanges` accounts for frame spacing to smooth changes in speed, including on straight segments. Both flags default to false. Easing still controls progress in time. [Edit position curves](STUDIO_DEV_MCP.md#edit-position-curves)

A `span.recordMotion` action saves ordinary position keys on the selected spans. The editor and bridge use the same recording operation.

- Specify `sceneId` and a zero-based scene `firstFrame` inside every target span. Each of 1–256 `takes` supplies a distinct `spanId` and a list of absolute Stage positions in pixels. All lists have the same length of 1–3,600 frames. The action accepts up to 20,000 positions before applying `keySpacing`.
- Each sample is a finite `{xPx, yPx}` pair. Sample index `i` maps to span offset `firstFrame + i - span.firstFrame`. The optional integer `keySpacing` ranges from 1 to 3,600 and defaults to 1. Save a key when the index is a multiple of the spacing, at the last frame and wherever a position key already exists.
- Existing position keys in the take retain their IDs, easing and curvature. Their values come from the corresponding samples. The track keeps its settings. Keys outside the take and tracks for other properties stay intact. The saved keys determine playback between samples.
- The sprite must be unlocked and free of physics and position bindings. Video sprites cannot be recorded. A take can extend a span and its scene. A later placement of the same sprite or another span on the channel blocks any conflicting extension. An invalid take rejects the whole batch. A successful edit is one Undo step. [Record sprite motion](STUDIO_DEV_MCP.md#record-sprite-motion)

### Space to Time

When `capabilities.authoringActions` includes `span.spaceToTime`, submit a saved `sceneId`, 2–256 distinct `spanIds`, a nonnegative integer `separation` and an optional positive integer `exposure`. Timing uses whole frames. All input counts and the resulting end frame must be safe integers. [REST and MCP example](STUDIO_DEV_MCP.md#space-to-time)

- **Selection.** Use adjacent channels in one scene with one still pose per channel and a common start frame. Each sprite must have exactly one span. Select unlocked shapes or images without physics bodies, property bindings, animation tracks or previous Cast switches. Match the chart link, Matte, Ink, Trails, pivot and Moveable settings across poses. When sprite tints differ, supply a solid color on every pose through its tint or shape fill.
- **Timing.** Score channel order determines the sequence. Each pose lasts for its source span duration unless `exposure` sets a common duration. Insert `separation` frames of linear interpolation between consecutive poses. Switch the artwork at the start of the next pose. The last pose ends without a trailing gap.
- **Animation.** Studio generates an editable position track and adds rotation, opacity or color tracks when those values change. Proportional resizing uses an interpolated scale track when the sprites have no custom pivot or shape stroke. Other size changes use the discrete [Cast frame dimensions](#cast-frames-on-score) at each pose.
- **Identity.** The first channel retains its span, sprite and their attachments. The result `id` is the retained span UUID. The remaining selected spans and sprites are removed. Studio keeps the channels and Cast members and extends the scene as needed. Read the new project revision for generated track and keyframe IDs.
- **Conflicts.** Leave the destination range free on the first channel after the first pose. Move or detach Behaviors on later placements, retarget any message recipients that would disappear and update surviving event comparisons that reference removed IDs. An invalid selection or dependency conflict rejects the entire batch with 422. Validation leaves the project and undo history unchanged.

### Cast frames on Score

With `capabilities.studioCastFrames`, a Score span can display a sequence of shapes and images on one sprite. Each `castFrames` entry contains a zero-based integer `frame` relative to `firstFrame` and a `castId` UUID for a saved Cast member in this project. The offsets increase strictly and stay below `endFrame - firstFrame`. The limit is 256 entries per span. An oversized list returns 413 `STUDIO_LIMIT`. Invalid order, offsets or references return 422.

The base and replacements may mix shapes and images (`content.kind` is `shape` or `asset`). With any [Ink](#sprite-ink) other than Blend, every exposure must be a static PNG. If the sprite has a Matte setting, every image must be PNG. Using `cast.image.replace` to change any of the sources to JPEG or WebP clears that setting on all affected sprites. Until the first switch, the sprite uses its saved `castId`. At each frame the latest switch at or before that offset supplies the artwork. Each image uses its own [registration point](#cast-registration-and-sprite-pivots) unless a sprite pivot overrides it. The sprite ID stays the same through all switches. Score, preview, Stage export and Player sample the active artwork even when keyframe animation is disabled.

Each entry starts with the base sprite dimensions regardless of the native image size. Optional `widthScale` and `heightScale` multiply those dimensions around the same center. Multipliers and resulting dimensions must be finite and positive. The dimensions stay fixed until the next switch, where each omitted multiplier defaults to 1. Sprites with a physics body require both multipliers to be omitted or set to 1.

- `span.upsert` replaces the supplied range and Cast switches together. Omit the list when updating a span to preserve existing switches. An empty array clears them. An invalid replacement leaves the saved project unchanged.
- `span.ranges.update` preserves the offsets. `span.ranges.scale` multiplies each switch offset by the new duration divided by the original duration, rounding to the nearest frame with ties up. A switch that would hide the initial image, land on another switch or fall beyond the last visible frame rejects the whole edit with 422 `STUDIO_KEYFRAME_COLLISION`.
- `span.copy` keeps the shared Cast references. `span.reverse` mirrors each interval with its artwork and dimensions. Held base artwork may need an explicit switch after reversal. The resulting list must still fit 256 entries.
- `cast.remove` rejects a member referenced by a Cast switch. Replace or clear those switches first. A full project copy remaps their Cast member IDs.

[Try a sequence through REST or MCP](STUDIO_DEV_MCP.md#switch-cast-images-on-score)

### Vector artwork

With `capabilities.studioVectorShapes`, use `cast.upsert` to store the complete `vector` member. The member owns the paths, stroke, fill and original dimensions. All sprites using its ID share those edits. Each placement inherits any omitted width or height from `intrinsicSize`. Both intrinsic dimensions must be finite and positive. Resizing a sprite preserves the original coordinates. [Create a vector in Cast](STUDIO_DEV_MCP.md#create-a-vector-in-cast)

- Use 1–64 paths and at most 2,048 vertices in total. Each open path takes 2–1,024 vertices and each closed path takes 3–1,024. Positions are in pixels from the top left of the original artwork. Every coordinate and handle component is a finite number from −32,768 to 32,768.
- A cubic Bézier segment uses the first vertex's relative `out` handle and the next vertex's relative `in` handle. Missing handles have zero offset. A segment with neither handle is a straight line. The final segment of a closed path returns to the first vertex.
- Use `#RRGGBB` colors. The shared stroke runs along every path with round caps and joins. `strokeWidthPx` ranges from 0 to 64 and zero hides the stroke. Fill is required even for all-open artwork. Only closed paths receive the fill. The even-odd rule leaves holes where an even number of paths cover a point.

For `fill.kind` use `none`, `solid` with `color`, or a `linear` or `radial` gradient. Supply all gradient fields when choosing a gradient.

| Field | Values and effect |
| --- | --- |
| `start`, `end` | Six-digit hex colors at the two ends of each cycle. |
| `angle` | −360 to 360 degrees. A linear gradient runs left to right at 0 and top to bottom at 90. A radial gradient ignores the angle. |
| `cycles` | Whole number from 1 to 16. Each repetition restarts at the first color. |
| `spread` | 1–100 percent. At 100 a centered gradient covers the artwork to its edges, or to the corners for a radial gradient. The first and last colors extend beyond the gradient. |
| `offsetX`, `offsetY` | −100 to 100 percent of the original width and height, measured from the artwork center. |

Use vectors in [Film Loops](#film-loops) and on runtime sprite channels. Vector sprites use box hit tests. Keep Matte, `span.castFrames`, sprite color overrides, color tracks and color bindings off vector placements. Update the shared stroke and fill in Cast.

### Sprite flips and skew

`capabilities.studioSpriteTransforms` covers the optional fields on `sprite.transform` in the saved project and each Film Loop’s local Score. `flipH` and `flipV` default to `false`. `skewDeg` defaults to zero and accepts finite numbers from −21474836.48 to 21474836.47 degrees inclusive. A partial `sprite.update` preserves omitted fields. Reset the flips with `false` and the angle with `0`. [Place and transform a sprite in one batch](STUDIO_DEV_MCP.md#reflect-and-skew-a-sprite).

After any [perspective change](#sprite-perspective), Studio applies local flips, skew, rotation and scale in that order around the [registration point or pivot](#cast-registration-and-sprite-pivots). At skew angle θ, the local vertical unit projects to `(−sin θ, cos θ)`. Positive angles up to 90° move the top edge toward the right. At 90° or any odd multiple of 90°, the sprite turns edge-on, disappears and cannot be hit. At 180° it appears vertically inverted. `rotationRad` still uses radians. Compare *Director MX Lingo Dictionary*, pp. 243 and 605–606.

These settings affect artwork and hit tests. A physics collider stays rigid. Its body pose still uses `xM`, `yM` and `rotationRad`. An off-center registration point can shift the visible center and the dedicated body that follows it.

### Sprite perspective

With `capabilities.studioSpriteQuad`, use `sprite.transform.quad` to set the four corners of one sprite, including a layer in a Film Loop. The four destinations follow the original artwork clockwise from the top left. At the default settings they are (0, 0), (1, 0), (1, 1) and (0, 1). The x and y values are fractions of the original placement's width and height, measured from its top left with y increasing downward. Coordinates from −16 through 17 inclusive allow corners outside the rectangle.

Use a strictly convex outline with four distinct points. For each three consecutive points A, B and C, including the wraparound, `(Bx − Ax) × (Cy − Ay) − (By − Ay) × (Cx − Ax)` must be at least 0.0001. Crossed, folded and nearly flat corners fail validation.

Perspective acts on the artwork before flips, skew, rotation and scale. Moving one corner leaves the other three fixed. The original box and rigid physics collider stay in place. The visible bounds, pointer target, Matte and Ink follow the projected surface. For an image or vector, `spriteLoc` still reports the placement center. On other artwork `spriteLoc` reports the explicit pivot, or the projected first corner when no pivot is set. All placements using the same sprite ID share the corners, while other sprites using the same Cast member keep their own geometry.

A [`sprite.update` patch](STUDIO_DEV_MCP.md#move-a-sprite-corner) must supply all four points together in `changes.transform.quad`. Omit that field to keep the current corners, or send `null` to reset perspective. In a saved project or a complete Film Loop source, omit `quad` for the default rectangle. Compare *Director MX Lingo Dictionary*, pp. 517–518. Director uses Stage coordinates for `quad`. Studio stores local fractions so the projection follows the sprite when it moves or changes size.

### Cast registration and sprite pivots

With `capabilities.studioSpriteRegistration`, an image or vector in Cast can set `content.regPoint`. A visual sprite can set its own `pivot` to override the Cast setting. Both store fractions of local width and height from −8 to 9, inclusive. The top left is `{x:0,y:0}` and the center is `{x:0.5,y:0.5}`. Values outside the artwork allow rotation around an external point. The Cast image editor displays native pixels. Vector Shape and Sprite Inspector display percentages. [Edit a shared point via REST or MCP](STUDIO_DEV_MCP.md#set-a-registration-point).

- **Bitmaps and vectors.** The chosen point maps to the center of the placement box. Changing the shared point moves the artwork while preserving the saved transform, position keys and `spriteLoc`. An image’s Matte mask moves with it. Replacing image bytes retains the fractions. Omit `regPoint` on a full Cast replacement for the artwork center. Use `changes.pivot: null` on a sprite to inherit the current Cast setting. Runtime images and vectors placed with `from member` use the shared point. An image placed with `from bitmap` uses its center.
- **Other artwork.** A custom pivot fixes that point on the unrotated box through flips, skew, scaling and rotation. It also becomes the location read and written by scripts. With no override, rotation and scaling use the center and scripts retain the transformed top-left reference.
- **Geometry.** Position bindings and keyframes supply the unrotated placement box. The registered box center is the fixed Stage point plus the transformed vector from the selected local point to the original image center. A perspective edit can move the artwork inside or beyond that box. Inspector’s rendered position gives the translated box before applying the visual transform around its center. Alignment uses the centers of the projected bounds. Stage resize handles keep the opposite edge fixed. A dedicated physics body follows edits to its sprite. A body shared by multiple sprites keeps its own pose.

In **Signal yard**, the same 200 × 40 bitmap appears on two channels. Its pixel (20, 20) gives `{x:0.1,y:0.5}`. At frame 114 both arms are at −36° around Stage positions (157, 139) and (434, 191). Compare *Director MX Lingo Dictionary*, pp. 152, 349 and 539.

### Moveable sprites

With `capabilities.studioMoveableSprites`, the optional boolean `moveable` on each saved Score span controls whether a viewer can drag its sprite on Stage during playback. It defaults to false. Each placement of the same sprite can have a different setting. [Save a moveable span](STUDIO_DEV_MCP.md#place-artwork-at-the-score-playhead) or [try Parcel sorting](STUDIO_DEV_MCP.md#try-parcel-sorting).

A Studio v4 sprite handler can change the setting for its current placement with `set moveableSprite of sprite to true` or `false`. Use `set moveableSprite of channel 2 to true` for the active placement on the second saved Score channel in the current scene. The channel must be occupied. The number refers to the same saved channels as [puppetSprite](#pinned-score-channels). Runtime sprite channels have their own numbering. A trial proposes `setSpriteMoveable` with boolean `enabled`, `line` and `column`. Only the numbered form includes `scoreChannel` (1–1,000,000).

Read `state.behaviors.moveableSprites` for the active sprite UUIDs that can actually be dragged. The run omits the array when none qualify. Physics and model position bindings take priority. A position track takes priority unless the placement is pinned. An editable text field uses the pointer for text selection.

A primary [Stage pointer](#stage-pointer-input) `down` preserves the offset from the pointer to the sprite. Continue with `drag` and finish with `up` or `upOutside` using the same sprite and pointer type. A `cancel` restores the starting position. A script constraint clamps the registration point to the target bounds. The resulting `state.behaviors.spritePosition` entry keeps the script owner's `instanceId` when one exists. A direct drag without a script owner uses an empty string. Leaving the span or resetting the run clears its temporary changes. Replay uses the recorded pointer observations.

At handler entry, `moveableSprite(event.spriteId)` reads effective drag eligibility and `spriteConstraint(event.spriteId)` reads the target sprite UUID or an empty string. Trace and trial `spriteGeometry` samples supply the optional `moveable` and `constraintId` fields for those reads. Omission means false and no constraint respectively.

### Sprite trails

With `capabilities.studioSpriteTrails`, set `trails: true` on `sprite.place` or `sprite.placeAtPlayhead`. The setting belongs to one sprite across all its spans. Other placements of the same Cast member keep their own settings. Trails work independently of [Ink](#sprite-ink) and Matte on shapes, images, text, buttons, vectors, Chart sprites and Film Loops. A Film Loop leaves a mark of the whole placement at its current loop frame. Media such as video cannot leave trails. To switch a sprite with Trails on to a video, clear the flag before or alongside the Cast change.

New sprites default to Trails off. On `sprite.update`, `changes.trails: true` turns Trails on and `false` clears the flag. Omitting the field preserves the setting. Use a boolean. Null, strings and numbers fail validation. [Try Light trails](STUDIO_DEV_MCP.md#try-light-trails) · [Enable Trails on another sprite](STUDIO_DEV_MCP.md#leave-a-sprite-trail)

During live playback, a sprite leaves its previous appearance on Stage as it moves or changes. The marks have no click target or collision area. When a sprite with Trails off moves, Studio clears marks inside its old and new transformed quadrilaterals. Studio keeps up to 4,096 marks and erasures combined per run. New entries replace the oldest first.

- Dragging a **Moveable** sprite during **Hold** can leave marks. Pausing keeps the marks in place.
- Jumping within one scene keeps marks and skips intermediate positions. A scene change, a transition, Reset or stopping the run clears the history.
- Scrubbing the Score or previewing a position shows the current frame alone. Turning off **Animate keyframes** hides marks in Stage and frame export.

The project and Player package store the sprite setting. Each run builds its own history, which [replay verification](STUDIO_PLAYER_PACKAGE.md#play-and-inspect) checks. REST and MCP run responses omit the marks. To capture them, [export the observed run snapshot](STUDIO_DEV_MCP.md#export-a-stage-frame) with animations enabled. A saved frame has no playback history. SVG embeds each trail as a bitmap at Stage resolution, subject to the [shared pixel limit](#backdrop-ink).

### Sprite ink

With `capabilities.studioSpriteInk`, `ink` belongs to the sprite. Two placements of the same Cast image can use different effects. Each effect follows that placement across Score exposures, perspective transforms and Film Loop capture. The Cast originals remain unchanged. [Apply sprite ink](STUDIO_DEV_MCP.md#apply-sprite-ink)

| Value | Effect |
| --- | --- |
| `{"kind":"mask","castId":"<UUID>"}` | Select a separate static PNG Cast member in this project. Opaque black reveals the source. White or fully transparent pixels hide it. Gray produces partial opacity. |
| `{"kind":"mask","castId":"<UUID>","colorMode":"rgb"}` | Tint the image using the mask’s colors. Requires [color Ink](#color-ink). |
| `{"kind":"darken","foreground":"#102030","background":"#e0c0a0"}` | Map each source channel between two endpoints. Requires [color Ink](#color-ink). |
| `{"kind":"lighten","foreground":"#102030","background":"#e0c0a0"}` | Brighten each channel and add the foreground color. Requires [color Ink](#color-ink). |
| `{"kind":"backgroundTransparent","color":"#00ff00"}` | Set alpha to zero wherever the original RGB exactly matches the six-digit hexadecimal key, before tint. Other pixels keep their original alpha. |
| `{"kind":"notCopy"}` | Subtract each original RGB channel from 255. Preserve alpha and the default rectangular hit area. |
| `{"kind":"blend"}` | Use the sprite’s existing opacity and its normal animation. Blend has no separate amount and works on every sprite. |

All Ink effects except Blend require static PNGs for the base image and every `castFrames` entry. This includes the [effects that use the backdrop](#backdrop-ink). For Mask the mask UUID must differ from each foreground Cast UUID. A missing, incompatible or self-referencing mask invalidates the edit. The UUID survives Cast reordering. Clear or replace the reference before removing that member.

For each source pixel, Mask samples the nearest mask pixel at the corresponding pixel center, scaling each axis independently. For example, the horizontal index is `floor((x + 0.5) * maskWidth / sourceWidth)`. Given byte components, compute `Y = 0.2126 R + 0.7152 G + 0.0722 B` on the mask’s encoded sRGB channels. The output alpha is `round(sourceAlpha × (maskAlpha / 255) × (1 − Y / 255))`. Round once at the end. Mask and Background Transparent derive their contours from the resulting nonzero alpha. White source pixels can therefore remain visible. Both modes use the [same contour limits](#sprite-hit-tests) as Matte.

Pass `ink` directly to `sprite.place` or `sprite.placeAtPlayhead`. In `sprite.update`, replace `changes.ink` as a whole, omit it to preserve the effect or set it to `null` to remove it. Only an update accepts null. Setting an ink object clears active Matte. Setting `matte: true` clears Ink. Supplying both in one edit returns 422. With neither active, the sprite uses its original artwork and the normal box hit test.

#### Color ink

With `capabilities.studioSpriteColorInk`, Lighten, Darken and RGB masks change source colors before sprite tint and opacity. These effects use the PNG itself and the supplied controls. The following calculations document Studio’s interpretation of Director’s effects. They have not been compared pixel by pixel with the original Director runtime.

Lighten and Darken both require `foreground` and `background` in six-digit `#RRGGBB` format. Studio starts with black foreground and white background, which preserve the source colors. Both effects preserve PNG alpha and use the sprite box for clicks and overlap tests. For each channel, let `S` be the original byte, `F` the foreground byte and `B` the background byte.

| `kind` | Result per channel | Source `#808080`, foreground `#102030`, background `#e0c0a0` |
| --- | --- | --- |
| `darken` | `round(F + S × (B − F) / 255)` | `#787068` |
| `lighten` | `min(255, round(F + 255 − (255 − S) × B / 255))` | `#9fbfdf` |

For Mask, omit `colorMode` to preserve the original RGB. Set `colorMode` to `"rgb"` to tint it. In both cases the same [mask alpha](#sprite-ink) determines coverage and the hit contour. Set `peak` to the largest of the sampled mask’s three RGB bytes. For each matching mask channel `M`, the result is `round(S × (255 − peak + M) / 255)`. A gray mask leaves RGB untouched. A fully opaque red mask over opaque white gives red with alpha 201. A mask without `colorMode` gives white with the same alpha. [Try these values through REST or MCP](STUDIO_DEV_MCP.md#change-ink-colors)

#### Backdrop ink

With `capabilities.studioSpriteBackdropInk`, a PNG sprite can combine its colors with the pixels behind it. Pass only `kind` in the `ink` object, for example `{"kind":"addPin"}`. Extra fields, an unknown kind or an incompatible exposure reject the whole batch. These effects use the sprite’s normal box for clicks and overlap tests. In particular, `transparent` combines colors. To make a color a hole, use `backgroundTransparent`.

Studio samples the nearest source pixel at each Stage pixel center and applies the current tint before computing the effect. The backdrop consists of the Stage background and the lower layers in the displayed order. Outside the authored Stage frame the Build view begins with transparency. A Film Loop begins with a transparent surface and uses only its own lower layers for this calculation. Upper layers draw over the result.

The table gives Studio’s interpretation of the Director modes per red, green and blue channel. `S` is the source byte, `D` the backdrop byte, and `B` the result in their overlap. AND, XOR and OR operate on the eight bits of each byte. The Not variants of the three logical modes invert the source first.

| `kind` | `B` | Example with `S = 60`, `D = 210` |
| --- | --- | --- |
| `transparent` | `S AND D` | 16 |
| `reverse` | `(255 − S) XOR D` | 17 |
| `ghost` | `(255 − S) OR D` | 211 |
| `notTransparent` | `(255 − S) AND D` | 194 |
| `notReverse` | `S XOR D` | 238 |
| `notGhost` | `S OR D` | 254 |
| `addPin` | `min(255, D + S)` | 255 |
| `add` | `(D + S) mod 256` | 14 |
| `subtractPin` | `max(0, D − S)` | 150 |
| `subtract` | `(D − S + 256) mod 256` | 150 |
| `lightest` | `max(S, D)` | 210 |
| `darkest` | `min(S, D)` | 60 |

With `D = 20` and `S = 60`, `subtractPin` gives 0 and `subtract` wraps to 216. Lightest and Darkest choose each component independently. [Lighten and Darken](#color-ink) use two explicit color values.

For backdrop alpha byte `A`, use `round(((255 − A) × S + A × B) / 255)` as the straight source channel. Composite this color with ordinary source-over using the source alpha and sprite opacity once. A fully transparent backdrop therefore leaves the source untouched. With a fully opaque backdrop, a fully opaque source and sprite opacity 1, the result is exactly `B`. [Try Orbit lights](STUDIO_DEV_MCP.md#try-orbit-lights) · [Try an overlapping pair](STUDIO_DEV_MCP.md#combine-a-sprite-with-its-backdrop)

For each visible sprite with backdrop Ink, Studio keeps a bitmap of its transformed bounds cropped to the frame. A Film Loop with backdrop Ink counts once per placement using the clipped loop bounds. Each sprite trail counts once using the combined bounds of its recorded artwork clipped to the frame. The combined limit for these bitmaps in one render is 67,108,864 pixels (8,192 × 8,192). Overlapping areas count once for each placement. If the render exceeds this limit, reduce the frame size or the number of visible effects. A downloaded SVG embeds these layers as PNGs at Stage resolution. Changing the background after export cannot recalculate the effect. To use a different backdrop, export the project again with the desired background.

### Sprite hit tests

With `capabilities.studioSpriteHits`, a Studio v4 handler can ask whether two active sprites overlap or touch using `intersects(a, b)`. The call `within(a, b)` checks whether the entire first sprite fits inside the second. Contact with the boundary counts. Either argument can be `event.spriteId` or a required text parameter bound to a Stage sprite UUID. Each test uses the pose at handler entry. A later handler can observe a move made during this one. [Try Matte lab](STUDIO_DEV_MCP.md#try-matte-lab) · [Isolated trial](STUDIO_DEV_MCP.md#try-a-sprite-hit-test)

The default comparison uses each sprite’s corners after perspective, flips, skew, rotation and scale. When each sprite uses **Matte**, **Mask** or **Background Transparent**, the test compares their contours. Matte uses the shape outline or nonwhite PNG pixels with nonzero alpha. The two other modes use the [Ink result](#sprite-ink). Two placements of a shared Cast member can use different settings. Each placement's `matte` flag is independent of its Score spans.

Matte accepts shapes and static PNGs. Omit `matte` for other Cast types. A PNG must fit within 2 MiB, 4,096 pixels per side and 16 million pixels in total. The mask can contain up to 8,192 merged rectangles including holes. A single pair comparison stops with an error after 400,000 visits to nodes in the mask tree. Simplify the outline if enabling Matte or comparing two complex masks fails. An empty mask returns false for both tests.

An individual placement's mask also affects browser pointer targeting. A press through a cutout can reach artwork behind it. Stage SVG and PNG exports preserve the cutouts. A [bridge pointer observation](#stage-pointer-input) already carries the target ID selected by the caller.

| Field in `spriteHits[]` | Meaning |
| --- | --- |
| `firstId`, `secondId` | Sprite UUIDs in argument order. A sprite can be compared with itself. |
| `intersects` | Boolean result for contact or overlap. |
| `within` | Boolean result for containment of the first sprite by the second. |
| `matte` | True when the comparison used masks for both sprites. |

The first read of a pair records all five fields. Repeated reads in that order share one observation. Reversing the arguments uses a separate entry. Each handler can read up to 32 distinct ordered pairs. The handled trace row and a successful trial report only the pairs read by the handler. A captured trial can reuse the recorded pairs. Explicit `spriteHits` replaces the complete set. The separate `spriteGeometry` samples omit masks and rotation, so they cannot supply missing pairs.

Invalid UUIDs, repeated pairs, missing fields, invalid flag types or an oversized array cause a trial failure at `stage: "parameters"`. Reading an unavailable pair fails at `stage: "evaluate"` with a binding diagnostic. [Language rules](BEHAVIOR_LANGUAGE_CONTRACT.md#sprite-hit-tests)

### Points and rectangles

With `capabilities.studioGeometryValues`, Studio v4 properties and globals can hold points and rectangles. The run and isolated trials use the existing numeric map representation. Each coordinate is a safe integer from −9,007,199,254,740,991 to 9,007,199,254,740,991. [Try Map explorer](STUDIO_DEV_MCP.md#try-map-explorer)

| Value | VNS 4 example | JSON | Readers |
| --- | --- | --- | --- |
| Registration point | `point(15, 20)` | `{"x":15,"y":20}` | `locH`, `locV` |
| Bounds | `rect(15, 20, 107, 70)` | `{"left":15,"top":20,"right":107,"bottom":70}` | `left`, `top`, `right`, `bottom`, `width`, `height` |

You can also build a rectangle from two points in top-left, bottom-right order. Empty rectangles are valid for calculations. Reversed edges are invalid.

| Expression | Result |
| --- | --- |
| `inside(value, bounds)` | A point must be on or inside the left and top edges and strictly inside the right and bottom edges. A nonempty rectangle must fit entirely inside the bounds. |
| `intersect(a, b)` | The shared area or `rect(0, 0, 0, 0)` if there is no overlap. |
| `union(a, b)` | The smallest enclosing rectangle, ignoring empty inputs. |
| `offset(area, dx, dy)` | A rectangle translated by the given distances. |
| `map(value, source, target)` | A point or rectangle scaled from one coordinate system to the other. The source must have positive width and height. Coordinates round to the nearest integer with ties away from zero. |

`spriteLoc(event.spriteId)` reads the [registration point](#cast-registration-and-sprite-pivots). `spriteRect(event.spriteId)` reads the axis-aligned bounds of the four corners after perspective, flips, skew, rotation and scale. Both also accept a required text parameter bound to a sprite UUID. Reads of the same sprite share a single `spriteGeometry` sample at handler entry. Captured trials reuse the sample. Supply replacement samples to try different coordinates without changing playback.

In a sprite event, `set loc of sprite to p` proposes `setSpritePosition` with both `x` and `y`. The command `set rect of sprite to area` proposes `setSpriteRect` with `left`, `top`, `right` and `bottom`. Both include `spriteId`, `line` and `column`. Use integer Stage pixels from −1,000,000 to 1,000,000. The right edge must exceed the left edge and the bottom edge must exceed the top edge.

The live resize preserves the local corners, flips, skew, rotation and scale while fitting the requested outer bounds. A rectangle with no skew or perspective at 45 degrees needs square bounds and keeps its aspect ratio. A perspective transform can admit several fits. Studio favors the one closest to the original width-to-height ratio. Impossible fits and edge-on sprites fail. A position constraint then clamps the registration point to the limiting sprite. Physics and model bindings take precedence. A position, rotation or scale track blocks a resize unless the placement is [pinned](#pinned-score-channels).

After resizing, the sprite's `state.behaviors.spritePosition` entry carries both `widthPx` and `heightPx` with its transform offsets. Each dimension must be positive and at most 2,000,000 pixels. Moving the sprite preserves these dimensions. The saved transform stays unchanged.

### Scripted Stage positions

When `capabilities.studioSpriteMotion` is available, a live handler can [move the current sprite](BEHAVIOR_LANGUAGE_CONTRACT.md#stage-sprite-motion). Each applied move, resize or constraint stores a run-local `state.behaviors.spritePosition` entry for the sprite, active span and owning instance. Its `xPx` and `yPx` give the unrotated, unscaled top-left transform offsets. These can be fractional even when the registration point is integral. An optional `constraintId` identifies the limiting sprite. Span exit and Reset clear the temporary position. Editing, scrubbing and a fresh run retain the authored transform.

Physics, a model position binding, a position track on an unpinned span or an existing script owner prevents another script taking control. Delivery reports a conflict. An invalid target or out-of-range move faults without applying that move. Reads include current keyframes, projected model inputs, physics and already applied script positions. Hiding animations in the workspace changes the display only. Player and replay use the captured projection.

Geometry readers accept `event.spriteId` or a bound sprite parameter. A trace row or isolated trial can hold up to 17 distinct `spriteGeometry` samples for 16 parameters plus the event sprite. Successful reads appear on the trace row. **Use event in trial** loads those observations. **Load saved sprite** uses its saved transform at scale 1. Trials start from declared script defaults and return proposed effects. They do not enforce movement ownership or run receivers. [REST and MCP example](STUDIO_DEV_MCP.md#try-a-constrained-drag)

### Controls and lifetime

| Control or transition | Simulation and physics | Score and presentation |
| --- | --- | --- |
| Play | Start the selected capture or resume its paused live owner. | Continue the live cursor subject to its independent Hold flag. |
| Hold Score | Continue model events, messages, timers and physics. | Suspend automatic advancement at the current cursor. Explicit transitions and matching signals can still arrive. The Hold flag remains set unless an ordered Resume Score command clears it. |
| Resume Score | Continue the same run and model clock. | Schedule the next automatic advancement one logical frame interval after resume. |
| Global Pause | Finish the current ordered boundary, publish and freeze both model and physics clocks. | Freeze the live cursor and cue dispatch. Queue accepted semantic inputs for processing on Play. Preview navigation is available while paused. |
| Step backward or forward | A started, paused Score with no queued user input visits one real boundary and stays paused. Model time only advances. | Enter the adjacent frame, wrap within the current loop, dispatch events and log the input. Reject a step past the scene edge without a loop. While previewing, the editor moves only the preview. |
| Set or clear loop | Use the next eligible boundary. A paused run remains paused unless the editor also requests Play. Reject live transport changes while previewing or when user input is queued on pause. | Keep one range in the captured scene. At its exclusive end, reenter the first frame and resynchronize media. A single-frame loop reenters at each due tick. |
| Goto or automatic loop | Preserve the current model, seed, handlers and bodies. | Arrive at the destination once, including a deliberate reentry of the same frame. Visit skipped frames zero times. Keep the active span set in sync with the destination. |
| Seek preview | Pause the live owner and retain its runtime instance and both live clock values. | Use the captured scenes and frame ranges to derive a separate projection from frozen snapshots. Evaluate visibility and visual keyframes as reads. Skip all event dispatch and body or subscription lifecycle changes. Reject new live Score inputs while preview is pending or active. Keep previously queued inputs for live playback. |
| Exit preview | Keep the original runtime, model state and clocks paused. | Return to the live cursor and Hold state. Play explicitly resumes from there. |
| Start from preview | Choose the saved model and physics starting scenarios independently. Initialize a fresh capture at tick zero using the saved seed. Keep the current capture until the candidate is ready. | Start at the confirmed preview scene and frame. On Play, dispatch that arrival and its cues once. Reset returns to the same starting position. |
| Verify replay | Rebuild the current paused or completed boundary from the original capture and recorded commands. Publish the equivalent runtime after comparing its state and pending work. | Keep the run ID, Score cursor and recorded arrivals. A later Play on a paused run continues from the verified boundary. An exact Play on a completed or failed run returns 409. Reset reuses the capture. |
| Reset | Validate and stage the same captured scenario and seed before retiring the old epoch. Publish one fresh paused run. Reset queues, messages, state, pending inputs, physics bodies, contacts and subscriptions. | Return to the initial scene/frame, with default Hold and static/initial visual values. Refuse Play, Verify replay and live Score inputs until publication and require UI commands to match the observed generation. Standalone Player also discards audience actions until its restored state arrives and keeps Stop available. Dispatch the first arrival on Play. |
| Stop or revoke | Dispose the owned worker, subscriptions, pending inputs and physics world. | Retain only the permitted final display or explicitly saved run record. |

Score, Stage playback and Explore show **Resetting…** until Studio publishes the rebuilt run. Play, replay and live inputs become available for the new run as its published state allows. **Stop run** in Score and **Stop Explore** can end the run during the wait.

`SimulationService.seek` is the replay entry point for legacy simulations. Studio **Verify replay** runs an isolated candidate inside the same worker. It uses the original capture and reapplies external control commands in their recorded order, including their placement during a sliced native boundary. Behavior proposals and solver contacts are reproduced from source. The candidate must reproduce the published state, pending input queue and the driver's control state before it replaces the previous paused or completed runtime. **Cancel replay** in Score or Explore keeps the current boundary available. A new live command cancels pending verification before dispatch, and its previous reply can no longer publish a receipt. A visible tab cancels its wait after 30 seconds without progress or a result. The history is session-local and limited to 16,384 commands per reset. Score seek continues to sample view state without running cues. [Run ownership and replay](../frontend/src/simulation/service.ts)

**Start from preview** accepts a preview position in the saved Score and admits a new capture through the same saved-data and source-review checks as Play. The old run stays in place while the browser waits for the candidate's initial state. The browser checks the saved revision and preview again before exchanging the workers under the existing ownership lock. Cancel or a failed start leaves the previous preview available in the active document session. Restoring a workspace backup clears the editor preview, closes the confirmation and cancels any pending start from the previous session, including when the restored project and scene keep their IDs.

In **Ready**, choose a different **Score marker** or **Scene start** before Play to start a new capture. Studio retains the Ready run's seed, duration, simulation scenario and physics scenario. The old capture remains available until the new worker confirms its start. A control the old worker has yet to confirm, a changed Ready boundary or a queued input prevents replacement. A newer control can interrupt preparation. If the opening marker moved or the first saved scene changed, **Captured start** keeps the existing opening and selecting the saved position prepares a new capture. During a paused, already started run, Play resumes from the live boundary.

If the last authored scene is removed during a run, the Score panel still controls the captured scenes. Reset, Play, preview and live navigation continue to use that capture. The panel offers **Create Score** for the saved project and **Stop run** to end the capture.

After **Completed**, Score's **Play** resets and plays the same capture from its opening in one action. It keeps the run ID, captured start, seed, duration and scenarios. Choose **Reset** first to change the opening while Ready. Choose **Stop run** to start a capture from the latest saved data. A later Pause, Reset, preview or Stop can interrupt the automatic Play. REST and MCP use explicit `reset` followed by `play` to repeat the capture.

REST and MCP use the same exchange with `replacePreview` or `replaceReady` on run creation. The preview request names the exact published snapshot and preview position. The Ready request names the exact run, snapshot and reset generation, and uses its captured run settings. The original bridge grant is checked again after the candidate confirms its paused start and before the browser exchanges the workers. [Replace a Score preview](STUDIO_DEV_MCP.md#replace-a-score-preview) · [Replace a Ready Score run](STUDIO_DEV_MCP.md#replace-a-ready-score-run)

### Physics units and lifecycle

Inspector commits a numerical physics field on **Enter** or when the field loses focus. Changing a body type, collider shape, preset or sensor writes one undoable edit. Stage and saved body settings reflect the new values after the encrypted write. If a write fails, the draft remains available for retry. A newer edit to the reviewed value requires a fresh draft, while an independent field edit can be kept. **Escape** discards a numerical draft. A new Score run waits for a physics write already started in Inspector. [Physics authoring over REST and MCP](STUDIO_DEV_MCP.md#inspect-and-edit-a-physical-sprite)

**Enable physics** saves the world when needed, the new body and the sprite link in one encrypted transaction and one Undo step. **Linked physics body** shows the saved link until its change commits. If a write fails, Inspector keeps the requested action for retry. A newer link requires a fresh choice. When enabling, a change to the sprite geometry, Cast source or physics scale requires a new review so the starting body matches the sprite the creator selected.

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

Inspector saves a scenario's name and starting bodies together in one encrypted transaction and one Undo step. A failed save keeps the draft open. Save checks the reviewed scenario and physics world again, so a newer scenario edit requires reopening the scenario. If a body selected in a new draft was removed, its checkbox remains available under **Removed body** for an explicit choice.

Studio limits a contact-driven chain to 16 successive body additions or removals. Contact end from a removal and the first contact boundary after an addition carry the chain forward, including when a restored body takes time to reach another body. When a contact signal releases a Score wait, the cause follows the wait's marker jump or the single next automatic arrival, including immediate cue jumps. Later automatic arrivals start a fresh chain. Exceeding the limit pauses the run with the triggering contact, handler and source location. A viewer command or an independent contact starts a fresh chain. Replay reconstructs the same attribution and fault boundary from the capture.

The worker acknowledges the scheduled tick for accepted physics inputs and returns a conflict for impossible actions such as removing a body twice. The caller can inspect the ordered input tape and recent physics diagnostics. Replay reconstructs the world from start using the same engine, step configuration, definitions and executed body inputs. The comparison tests use an absolute tolerance of 10⁻⁸ m/s for the simple mass examples. [CAR-362](https://linear.app/caripson/issue/CAR-362)

## Commands, revisions and permissions

When `capabilities.authoringActions` includes `chartNode.create`, one ordered batch can create a Chart node and use it in Studio. The command requires a fresh `nodeId` UUID, a `nodeType` from the editor’s Node schema, a nonblank `title` up to 1,000 characters and finite `x` and `y` in [−100,000,000, 100,000,000]. The editor trims the title and supplies the usual defaults for the diagram type. The result `id` equals `nodeId`. A node already saved or created earlier in this batch returns `409 STUDIO_ID_CONFLICT` at the conflicting `nodeId` field.

For `chartNode` Cast content, put the node reference on the sprite. Its Stage position and span-relative position keys are independent of Chart coordinates. The node must exist when the sprite action runs. A failed action rolls back both Chart and Studio changes. The command takes typed data and grants no script execution authority. [Ordered REST and MCP example](STUDIO_DEV_MCP.md#create-and-animate-a-chart-node)

Use the same typed operation validators and reducers from the editor, Behavior host and existing browser-owned API/MCP bridge. Validate the post-image of a document batch with all references before committing. Preflight parsing, media decode or compilation outside the write transaction and recheck the document and permissions when committing. A saved batch uses one transaction with the graph and its assets or references, one expected `baseVersion` and one authoring undo delta. Use the existing structured errors for missing revision (`428 VERSION_REQUIRED`), stale revision (`409 VERSION_CONFLICT`), invalid values/references (`422`) and revoked authority (`403`, or the existing locked/unavailable codes). A failed validation, quota check, grant check or compare-and-swap leaves the last saved graph intact. [Repository write path](../frontend/src/storage/repository.ts) · [Graph undo](../frontend/src/state/history.ts)

Deleting a sprite removes its saved timeline spans, their tracks, its presentation property bindings and its Behavior attachments in the same edit. Deleting a Score channel removes its spans, their tracks and their scoped Behavior attachments. Deleting one span leaves the sprite and its other attachments available. Cast members, model nodes, physics bodies, and Behavior definitions are independent authored records. A sprite without spans uses the ordinary untimed Stage projection. A live run continues from its captured revision. [Sprite removal](../frontend/src/studio/authoring.ts) · [Score removal](../frontend/src/studio/score-authoring.ts)

Removal confirmations for sprites, Score spans and channels, saved bodies and physics scenarios update the editor after the encrypted transaction completes. A failed write keeps the confirmation open for retry. The saved target and the contents or links affected by the removal must still match the review. A new placement on a sprite invalidates an earlier confirmation to delete its last placement. An active physics run keeps its captured bodies and scenario. [Removal review](../frontend/src/studio/saved-removal.ts)

For run start, check the exact semantic revision at capture and again when committing the run record or publishing the Worker. Compare canonical simulation, scenario and Studio data, active source and parameters, the captured project name and Chart labels linked to Stage artwork. Viewport saves, Chart-only notes and storage timestamps are outside the ordinary start capture. A deliberate pin to a named historical capture uses that capture's identity. Ordinary authoring uses the stored Graph version. Serialize Studio run start and reset per workspace and project and bind subsequent controls to the current run ID and epoch. Retain the existing per-run ownership for independent legacy simulation runs. A duplicate start cannot bind a second Studio worker to the same project.

A competing Studio start or already owned run returns `409 STUDIO_RUN_ACTIVE` across tabs. A stale requested revision or changed capture returns `409 VERSION_CONFLICT`. Stop a live run in its owning tab to release the project for another start.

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
