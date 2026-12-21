# Visual Nerve Studio Player packages

Studio can export a game or presentation as a single offline HTML file or a Player ZIP. Each contains the reviewed Studio content and the Player needed to run it. A viewer can open it in a browser with the author’s editor closed. Playback, scenario changes, and Explore experiments run locally in the viewer’s tab.

## Review and download

Package authoring is available in the local Studio development preview. Start the preview and open a saved Studio project. [Start Studio locally](STUDIO_DEV_DEMOS.md)

1. Open **Window → Export Player package**.
2. Select the Score scenes, Explain steps, and Explore controls to publish. Under **Score start**, choose the start of the selected scenes, a saved marker, or a scene and its zero-based **Start frame**. An explicit start includes its scene in the package. Choose the run seed, duration and optional scenario. Select **Include saved model Behaviors** if the model should run its scripts.
3. Choose **Review package**. Check the saved revision and starting Score scene, frame, and marker, when present. Review the included and referenced scenes, Explain steps, audience controls, media, physics, and exact versions and text of included Behavior sources. Use **Change selection** to revise the package before sharing it.
4. To try it first, choose **Open audience preview**. The tab receives the reviewed ZIP through a one-time local transfer and asks for its own script approval. Close it to return to the review.
5. Choose **Download HTML** for a single `<project>-player.html` file or **Download Player package** for `<project>-player.zip`.

Open the [single HTML file](../hugo/content/help/presentations.md#share-a-game-or-an-interactive-chart-as-one-html-file) directly in a desktop browser. For a scripted game, review each entry under **Behavior sources** and choose **Allow** for the scripts you trust. Choose **Play** to interact with Stage or **Explain** to follow a guided Chart. Both formats contain readable content. Keep the editable project separately.

Player validates the reviewed ZIP, and Studio confirms the review is still active before allowing the audience tab to open it. **Cancel** during validation ends the pending preview. Once authorized to open, the audience tab runs independently and keeps the reviewed revision until you close it or open a different package. If the audience tab rejects the archive, the review shows the reason and keeps the same ZIP available for another preview or download.

The export follows saved links from cues, buttons, Charts actions, and Explain steps to their target scenes. It includes the necessary Cast members and local images, referenced Chart objects, the native simulation topology and published scenarios, and the physics world when playback needs it.

Expand **Viewer controls** and **Internal controls** in the review to see which packaged connection, Source, or Work node each Explore control changes. The review shows the model target's name and ID, along with the control's starting value, help text, numeric range and increment, or choice labels and values. Viewer controls are available for the audience to change. Internal controls apply their saved values when a run starts and can be used by included scripts.

Expand **Model assumptions** in the review to read the model description included in the prepared revision before you open the audience preview or download the ZIP. The same description is available to the audience even when the package or current Explain step has no Explore controls.

Expand **Included model budget and costs** to read the saved budget cap and cost rates in the model's currency. The review shows Base values and the changes saved on each retained scenario, including when a scenario clears a value. A budget cap can end the audience run before the chosen duration.

Expand **Included Chart content** to see the diagram description and browse every Chart node and connection carried in the reviewed ZIP. Search either list by label, description or object ID. Connections with the same label and endpoints have distinct IDs. Long lists show up to 100 entries per page. Expand **Included model descriptions** to read retained subprocess, model node and scenario descriptions as well as scenario overrides.

Expand **Included model routing** to inspect the connections and routing rules carried in the ZIP. Use **Routing scenario** to see the Base settings or the effective settings of any packaged scenario, including those used only by Explain. Open a node to inspect the order of its rules, conditions, weights and fallback destination. The review also shows connection filters and travel times, accepted particle types and overflow destinations at work nodes, and the paths and paired join of parallel branches.

Expand **Included arrivals and capacity** to see the arrival, Work and resource settings in Base or any packaged scenario. Work entries show CPU pools and reserved cores, memory reserved for a stage or a case, case memory released on completion, and required energy and power. Open an energy resource to see its grid import limit, battery settings and generation windows. Bandwidth capacity appears on the resource, and transfers show their pool and byte count under **Included model routing**.

Expand **Included item types, outcomes and improvements** and choose a **Rules scenario**. Item types show their sources, appearance, priority, queue patience, complexity and revenue. Outcomes show how arrivals are counted and how completed items earn revenue. Improvements show whether they are enabled, what they target, and their saved effects and costs, including failure probability and destination.

Expand **Included particle attributes** to read the custom attribute values carried in the ZIP. Open the **Base scenario** or an included scenario override to see the particle type, its source nodes, and the saved values or removals. A routing rule can use these attributes to choose a different path in Player.

Use **Additional Chart content** in the package selection to include nodes and connections for an Explain step with a saved viewport or alongside other published content. Selecting a connection includes both endpoints. A Chart node's required parents and click destinations are also included. Open **Included Chart content** during review to see the exact projection. If a saved view would otherwise open with none of the project's Chart nodes, select the objects you want to share before building the ZIP.

Expand **Chart actions** to see the included nodes with click actions and the destination marker, Score scene and zero-based frame for each one.

Expand **Included Score scenes and timing** to see each published scene's zero-based frame range and the channels in Score order. The review shows how many placements each channel carries, including empty channels. Scenes included through references also appear here. For each scene, inspect its markers, waits, jumps, loops, tempo changes and transitions. The review shows each cue’s frame, the event or duration it waits for, and any destination marker, scene and frame. It lists the Score speed at each tempo point and the start frame, kind and duration of each transition. A published signal wait responds to a matching signal from the packaged model or Behaviors.

When an active frame waits for a signal or Stage input with no timer or media deadline on that frame, Studio suggests at least 60 seconds for the whole run. An explicit duration takes priority, followed by the simulation model's default. Check the duration before exporting. A saved HTML file or ZIP keeps the duration chosen at export.

[Input and timer waits](STUDIO_DEV_CONTRACT.md#score-input-and-timer-waits) work offline without scripts. During Play, click or tap the Stage background or tab to the Stage and press a plain key. The author can limit the wait to one device. Clicking a control or typing in a field keeps that interaction separate. With a timer on the same frame, either input or the timeout can advance playback. Pause freezes the countdown. **Verify replay** uses the recorded input device and visit.

**Review source scenes before sharing.** For dissolves, wipes and pushes, the review shows any explicit source scene and frame, custom rectangle and direction of travel. An enabled reference to another scene brings that entire scene into the package, including its scripts, media and further scene dependencies. For a private source, edit **Source scene** in Score or switch off **Transitions**. Check the selection again for other references to the same scene.

Expand **Included image originals** to inspect the exact images carried in the ZIP. Each original is listed once with its Cast names, format and dimensions. Image, audio and video originals carry the metadata embedded in their files.

Expand **Included Stage text** to read the exact Cast text, saved typography and button titles carried in the ZIP. Each item lists its Stage placements and retained Score spans, including text whose saved position is outside the Stage frame or that appears later in a scene. Button titles show their saved target marker.

Expand **Included Stage artwork** to inspect shapes, vector artwork, images, video sprites and Chart objects by Cast member. Review the saved position, rotation, flips, skew, size, opacity, fill or tint and outline on each placement. **Distorted corners** marks a sprite with a saved [perspective transform](STUDIO_DEV_CONTRACT.md#sprite-perspective). Its pointer target follows the projected artwork. A sprite skewed exactly to an edge-on angle stays in the package but has no painted area or pointer target. A placement at 0% opacity can still carry artwork in the ZIP. The review shows where a placement is scheduled or whether it is untimed, and flags saved positions outside the Stage frame.

**Referenced by a script · No saved Stage placement** marks a shape, vector, image or text member that a script can place during playback. For example, `place sprite 1 from member "Badge" at 40, 50 size 60, 60` includes the original named **Badge** even when it has no sprite in the selected scenes. The quoted name must match exactly one supported member in the full Cast, including capitalization. Package preparation stops if the name is missing, ambiguous or belongs to an unsupported type.

Review the original under **Included Stage artwork** or **Included Stage text**, the image bytes under **Included image originals** and the commands under **Included Behavior sources**. The exporter follows every placement in a published script, including conditional branches. It includes the member's enabled Cast scripts, their imports and any further originals they place. Each original is included once, even when two Cast scripts refer to one another. A reference to an original alone leaves its placements in unselected scenes private.

A placement linked to a Chart node shows its published title and node ID. Match that ID in **Included Chart content** to distinguish nodes with the same title or placements that share a Cast member.

Compare **Saved layer** numbers to see the order back to front in the reviewed package. When Stage uses **Score channels**, the review also lists each scheduled placement's **Score row** in its scene. Active sprites in lower Score rows appear in front of those in higher rows. Untimed sprites keep their saved layers.

Open **Animation tracks** under an included Stage placement to read its position, scale, rotation, color and opacity keyframes. The review shows each key at its zero-based Score frame, with its saved value and interpolation to the next key. Long tracks can be read one page at a time.

The review shows the included **Stage frame** dimensions and background, including a transparent background. The same frame appears in audience preview and the standalone Player, even when the package's selected scenes contain no sprites.

Player includes the ancestor chain of each retained parent. Review the base methods alongside each override. Scripts in one playback can share typed globals across scenes. Player creates a fresh set from the packaged scripts on start and Reset. The package does not store a live session's values. A handler can restore just the globals with `clearGlobals`.

A Studio v4 script may import modules and create parent instances. Check the source of every helper reached from a published attachment, including indirect imports. The package uses its own saved revisions and excludes unused scripts and drafts. Approve included helpers in Player along with the calling scripts. Reset recreates each attachment's parent instances with their original values.

Expand **Included Behavior sources**, then open a source and its assignments to inspect the published Stage sprites, Score spans and frames, or model nodes that use it. The review shows each assignment’s events, enabled state, saved parameter values and source defaults. For model Behaviors, review the enabled state of published scenario overrides and expand enabled overrides to see their effective values. The same disclosure is available for a package prepared through REST or MCP.

When a playable package uses queue-driven reserve closing, the Base scenario and every published model scenario need enabled native model Behaviors. This includes scenarios referenced by published Explain Reset steps. Package review and import identify the affected scenario if this check fails.

Expand **Included playback settings** to inspect the model Behavior option and any queue thresholds, the exact Score signals sent when they are crossed, and the Work node whose reserve closes when the queue falls below the lower threshold.

Expand **Explain steps and Explore controls** to read each published instruction, see whether the step pauses for an experiment, and check its Score marker, Continue or Reset action, and scenario choices. Open **Chart highlights** on a step to see the nodes and connections it highlights in Player. A highlighted connection also highlights both endpoint nodes. Player shows the controls selected on that step that you also selected for export. The review identifies controls retained only for internal use. An explicit empty step selection shows no controls. Older steps with no saved selection use all of the package’s reviewed viewer controls.

Choose **Start scenario** and check any other variants under **Additional model scenarios**. Free play offers Base, the named starting scenario and the checked alternatives. **Published model scenarios** in the review shows each included variant and how the audience can use it. A scenario labeled **Explain only** stays in the archive for the guided step that uses it. Older packages keep the Free play choices they were originally published with.

A published sprite carries its saved presentation property bindings. A Work metric reads the packaged simulation model, and a body binding keeps the physics world and its bodies even when no published sprite is linked to a body. A retained binding with a missing Work node or body stops package preparation. Retarget or remove that binding in Studio before reviewing the package. [Binding sources and fallback](STUDIO_DEV_CONTRACT.md#presentation-property-bindings)

Expand **Included property bindings** to see the sprite and property each binding drives, its Work metric or physics body, the source and output ranges, and the authored value shown before its source is available.

Expand **Included physics bodies** to see the solver, step size, scale, gravity and impact threshold. The review names the published sprites attached to each body and identifies any body without a published sprite. Open **Body settings** to inspect its saved pose, collider size, bounce, friction, collision filter and sensor state. Moving bodies show their initial velocity and dynamic bodies show their damping.

Expand **Included audio and video originals** to see each included original once with its Cast names, format and duration. Open a recording to play or seek through the full original carried in the reviewed ZIP. Its Score uses show each included audio clip or video span, the scene and frame range where it plays, and its volume in Player. The ZIP carries the original bytes, including any embedded audio and metadata.

Choose **Start physics scenario** and select additional variants under **Additional physics scenarios**. The default and variants referenced by published Explain steps are included automatically. **Published physics scenarios** in the review shows each included variant and its starting bodies. The package retains the body definitions so reviewed scripts can add initially absent bodies. In the audience Player, **Physics scenario** in **Free play** offers the package default, explicitly selected alternatives and **All bodies**. A Reset step can specify its own starting bodies or use that Free play choice. A Continue step preserves the current run. The simulation scenario has its own selector.

The archive contains readable project data and any included script source. Workspace keys, permissions, sessions, revision history, and other projects are excluded. New exports also omit the editor’s 3D view and timeline settings and Chart node status, dates, and collapsed state. Player retains the published Chart labels, descriptions, and layout. Saving the project, reviewing it, opening the audience preview, and downloading the ZIP all keep package content on the author’s device. A hosted URL exists once you publish the extracted files yourself.

An authorized local REST or MCP client can prepare a ZIP from the saved revision. Open **Window → Review prepared Player package** in the connected Studio tab to inspect that archive and use the same preview and download actions. Closing the review keeps it available for reopening. Download or **Discard prepared package** consumes it. [REST and MCP preparation](STUDIO_DEV_MCP.md#prepare-a-player-package)

## Open or publish

**Local ZIP import.** Open `/player-runtime/` on a host that provides the standalone Player. Use **Open Player package** to select the ZIP from your device. This route uses the Player already loaded in the browser and checks that its runtime identity matches the archive. If it reports a mismatch, host the extracted package with its bundled runtime. In the local Studio development preview, the installed Player is served on the same origin. [Local Player](http://127.0.0.1:5183/player-runtime/)

You can keep using the current presentation while Player checks another ZIP. If the check fails, the current run and its script approvals stay available. Opening a verified ZIP starts a fresh session, even when you reopen the same file. Selecting another ZIP during checking replaces the pending selection.

Once the Player finishes loading and checking the package, keep that tab open to continue playing offline. The package supplies the model, images, and runtime without external content requests during playback. Opening the hosted page in a new tab or reloading it requires access to the hosting origin.

Player shows the **Saved revision** of the loaded presentation. Open **Package details** to compare its **Content SHA-256** with the reviewed manifest. Different exports from one revision can have different hashes when they include different content or playback settings. An open tab keeps displaying the identity of its own package after a file at the hosted URL changes.

### Publish on a static HTTPS host

1. Choose a directory on a separate static HTTPS origin you control. For example, publish under `/workshops/queue/` at `https://examples.example.org/workshops/queue/`.
2. Extract the whole ZIP. Upload the extracted `index.html`, `runtime.json`, `manifest.json`, `content.json`, and `assets/` together at that directory. Serve JavaScript, CSS, and JSON with their usual MIME types. Publish only packages from a trusted source because the hosted page runs the Player bundled with the ZIP.
3. Open the directory URL with its trailing slash, or open its `index.html` directly, in a fresh browser profile. Compare the audience view with your review and confirm the **Saved revision** and the hash under **Package details**. Share the tested directory URL.

The saved project is your editable source. The downloaded ZIP is a snapshot of one reviewed revision. You can finish reviewing an older revision after further edits in that workspace. If another tab replaces the workspace from a backup, reopen **Export Player package** and review the restored project before starting another preview or download. A Player that has already opened its reviewed package can continue independently. The hosted directory serves the revision you explicitly place there. Visual Nerve’s app deployment serves the application files. The app has no user-content hosting or managed links.

### Replace or remove a publication

To replace a publication, review and download a new ZIP, extract it to a staging directory, and replace the whole hosted directory in one publication step if your host supports it. A host without directory switching can serve the complete replacement from a new versioned path such as `/workshops/queue-v2/`. If you reuse the existing URL, revalidate or invalidate any cached copies of that path on your host and CDN. Open the URL in a fresh profile and confirm the new package’s revision and hash in Player. Later edits to the Studio project take effect on the hosted URL only after another manual publication.

To remove a publication, delete its hosted directory, including its JSON files and assets. Purge cached responses for the directory and its files from any CDN you control. In a fresh profile, check that the page and its `manifest.json` and `content.json` return 404 or 410. Tabs that already loaded the presentation can keep playing. Downloaded ZIPs and copies cached outside your control remain available to their holders.

### Rehearse on loopback

For a local test on an origin separate from the Studio editor, extract the ZIP into `player-test/queue/`. From the directory containing `player-test/`, run:

```sh
python3 -m http.server 8765 --bind 127.0.0.1 --directory player-test
```

Open `http://127.0.0.1:8765/queue/` in a fresh browser profile. Keep the first view open while you replace the directory with a second extracted ZIP, then check the URL in a fresh profile. Move the hosted directory out of `player-test/` and check that a new visit returns 404. The first tab and its original ZIP remain usable.

The automated rehearsal exports two ZIPs through the editor, compares each download with its audience preview, and serves the extracted files on a separate HTTPS loopback origin. The test viewer contexts accept its temporary self-signed OpenSSL certificate. The test checks the hosted revision and file digests, replacement, removal, and continued playback in the previously opened tab and from the original ZIP. [Publication browser test](../frontend/tests/studio-e2e/player-publication.spec.ts)

## Play and inspect

Open **Behavior sources** when scripts are included. Expand a Behavior to inspect its exact source and version, then use its **Allow** button. When you approve with the keyboard, focus returns to the source disclosure. The final approval enables playback and returns focus to **Behavior sources**, followed by the playback controls in the tab order. Approval belongs to the currently opened package in that tab and is cleared by reopening the package or reloading the page. Studio’s authoring approval carries no execution authority into a package.

An active sprite with a saved activation can receive a click, tap, Enter or Space inside the presentation frame. At the activation boundary the worker checks that a timed sprite is still in its active span. This applies to Cast buttons that point to a marker and to scripted artwork. The package includes scenes reached through bound marker parameters on published Behaviors, including Cast, span, sprite, frame and movie pointer handlers. In **Coast postcards**, allow **Turn card** before playback. A primary release inside either button and its matching click produce a single jump. Enter and Space use the button's own marker. [Stage activation language](BEHAVIOR_LANGUAGE_CONTRACT.md#studio-version-4-stage-activation)

Try the [title and animation example](../hugo/content/help/visual-nerve-script.md#wait-for-a-click-and-loop-an-animation) offline. Review and allow the two frame scripts and button script before playback. The title revisits frame 10 until activation. The button jumps to 15 and the animation returns to its marker after 50. The package uses the captured frame scripts, tempo and markers for playback and replay.

Choose **Start scene** to set where a run begins. The live scene and frame follow the playhead. During a [sequence call](BEHAVIOR_LANGUAGE_CONTRACT.md#play-a-sequence), **Sequence depth** reports pending returns. The exported project includes the scenes referenced by bound `play marker` commands. **Reset** clears all return positions and suspended handlers. **Verify replay** reconstructs both offline. In the [two-stop tour](../hugo/content/help/visual-nerve-script.md#run-two-stops-from-one-button), verify replay after the first stamp, then continue. The second stamp uses the updated local coordinate.

The **Included Stage text** review shows editable fields, their Tab setting, the base style and any **Inline styles** with their saved text and UTF-16 ranges. In **Headline editor**, review and allow **Swap word** on **Headline**. Play and press Enter to replace the styled word. Replay preserves the edited appearance. The ZIP only carries the saved original. [Selection example](../hugo/content/help/visual-nerve-script.md#select-and-replace-a-word)

**Scripted sunrise** starts with an empty Stage. Review **First light**, allow it and press **Play**. The [movie script](BEHAVIOR_LANGUAGE_CONTRACT.md#drawing-on-stage-at-movie-start) draws the landscape. Drag the sun and observe its reflection, then pause and choose **Verify replay**. The package stores the source and its movie binding. Drawings are recreated on playback, and **Reset** clears them.

**Proof sheet** uses two placements of one text member. **Included Stage text** shows the shared default and any **Playback editing override** under each sprite. Allow **Proof controls** and play. Click the second title, then press **Shift+Enter** to lock both. Click the first to reopen just that one. Locking preserves each value, formatting and selection, and releases held keys when the focused field locks. If a private scene contains the only override on an otherwise unmarked text member, the exported siblings retain their read-only field default without including that scene. [Try the example](../hugo/content/help/studio-templates.md#proof-sheet)

Editable text members start with the authored value each time a fresh run starts. Playing **Parcel label** demonstrates a digits-only field and a second field that accepts ordinary text. Approve the bundled script to use the filter. An editable field without a script can accept text directly. Each sprite keeps its own value. Input history, field edits and caret positions stay in the current run. Reset restores the authored content. [Validation and focus](BEHAVIOR_LANGUAGE_CONTRACT.md#editable-text)

[Select text under the pointer](BEHAVIOR_LANGUAGE_CONTRACT.md#select-text-under-the-pointer) works in plain and formatted fields. For example, use `select mouseWord` on pointer release. The player remembers each field’s scroll position through Pause and Play. Reset returns to the first line. When a script [scrolls or reads a field](STUDIO_DEV_CONTRACT.md#scroll-a-stage-field), the offline Player also records line measurements and manual positions for **Verify replay**. Otherwise manual scrolling stays outside the input journal. The player measures each placement independently, so the same text may take more lines in a narrower box. Scripts can [read the visual rows](STUDIO_DEV_CONTRACT.md#read-visual-lines) in Player, including the final line height even when the field has no scrollbar. Replay reads the recorded measurements.

Editable fields in Player accept formatted paste with internal link names, colors, sizes, bold and italic. The browser may supply only plain text. The player records visible text and accepted input ranges for replay. It never injects markup. Try [Print desk](../hugo/content/help/visual-nerve-script.md#copy-a-formatted-headline) to copy a live field into two read-only proofs using VNS 4. Player runs these conversions offline.

Movie scripts can switch cut, copy and paste on or off for every editable field with `set editShortCutsEnabled to false` or `true`. With the commands off, the player cancels clipboard shortcuts and menu commands while keeping selection and typing available. The switch starts on for each new run. Replay uses recorded edits without accessing the system clipboard. [Test the switch in two fields](STUDIO_DEV_MCP.md#control-clipboard-commands)

A selection must retain editable fields referenced by the included scripts. A direct field reference can bring the target's scheduled scenes into the export. For computed field targets, explicitly select the scenes with editable field placements. Review which scenes will be included before downloading.

Reviewed [keyboard handlers](BEHAVIOR_LANGUAGE_CONTRACT.md#stage-keyboard-handlers) can listen to the focused Stage, a sprite, its Cast member or a Score frame. In **Daylight slider** focus **Handle** and try Left and Right, with Shift for a finer step. Tab to another control while holding a key. The key is released. The viewer’s journal includes characters and physical codes received by the film. Avoid typing private information on Stage. **Verify replay** works offline with the recorded key data.

During playback, reviewed [pointer handlers](BEHAVIOR_LANGUAGE_CONTRACT.md#stage-pointer-handlers) can respond to mouse, pen or touch on published artwork and the Stage background. Dragging outside the original target still sends it the release as `upOutside`. A text hit supplies the character, word and source line positions. Wrapping does not change the line number. Delivery continues while Score waits and pauses with the run. **Verify replay** uses recorded observations and text positions, even if the viewer has resized the presentation. Keep a `spriteActivated` handler or a Cast button for actions that should also respond to Enter or Space.

A reviewed movie script can switch [primary input handlers](STUDIO_DEV_CONTRACT.md#primary-input-scripts) separately for pointer and keyboard presses and releases. A name selects a handler from the approved movie scripts. An author can use `flushInputEvents()` to discard waiting Stage input while retaining Score commands. Reset clears the selections. Replay runs the script against the same recorded inputs.

A reviewed script can compare `clickOn()` and `mouseSprite()` to tell where a drag started and what it crossed. `mouseInside()` distinguishes the Stage background from the area outside the presentation. [Input readers](STUDIO_DEV_CONTRACT.md#stage-pointer-input) use the latest Stage observations. For example, `lastEventTicks()` reports elapsed playback ticks since the most recent press, movement or key activity, even during Score Hold. A script that needs only the key clock can observe activity without recording the key text.

To let viewers drag a sprite, turn on **Moveable** for its span in Score. The setting travels with the span in the package. Dragging alone needs no script permission. Try **Parcel sorting** to compare the two copies. Approve **Confirm delivery** for the lower parcel and choose **Play**. The upper parcel moves freely. The lower one stays on the rail and locks when released in the green dock. A cancelled drag returns to the previous drop. **Reset** restores both starting positions.

Open **Light trails** and press **Play**. **Aurora** and **Ember** trace a pattern on the left. Once Score waits, drag **Light pen** into the area on the right and draw a line. Move **Eraser** across part of the line. Pause to inspect the marks. **Verify replay** checks the motion history. **Reset** clears the marks. Each playback builds fresh [sprite trails](STUDIO_DEV_CONTRACT.md#sprite-trails) from the saved settings.

Open **Signal yard** and press **Play**. Both red arms turn around their brass pins as the train passes. The two Score channels use one Cast image with the same registration point at different sizes. A sprite can override that point. The package keeps both the shared point and each saved override.

Open **Matte lab**, review **Check fit** and press **Play**. Drag the blue disc right. It turns orange on contact with the tile and green when completely inside. At the starting position the notch is white above its center and transparent below. Both parts let a pointer reach artwork behind the tile. The package carries the original PNG and the Matte setting of each placement. The player reconstructs the same pixel mask for pointer routing, rotation and [script comparisons](BEHAVIOR_LANGUAGE_CONTRACT.md#sprite-hit-tests). Pausing and choosing **Verify replay** checks the recorded movement and its effects.

To check [sprite Ink](STUDIO_DEV_CONTRACT.md#sprite-ink), place a PNG over a button and choose a second PNG as its Mask. Publish the project. In Player, black mask pixels reveal the image and white pixels let the viewer click the button behind it. The package keeps the mask in Cast. Background Transparent also lets clicks through hidden pixels. Not Copy inverts the colors and keeps the normal rectangular target. Blend uses the saved sprite opacity.

To check [color Ink](STUDIO_DEV_CONTRACT.md#color-ink), choose **Darken** on an untinted PNG with a gray `#808080` patch at full opacity. Set **Foreground** to `#102030` and **Background** to `#e0c0a0`. Expect `#787068` in Player. With **Lighten** and those same colors the patch becomes `#9fbfdf`. For **Mask**, choose a colored mask and turn on **Tint with mask colors**. Publish again. The tint changes while the holes still pass clicks to the same places.

Open **Orbit lights** and press **Play**. Three colored sprites use the same white **Lens** PNG. Check that they mix where they overlap in front of the fixed **Observatory** artwork. Return to Studio, change **Cobalt** from **Add Pin** to **Add**, and publish a fresh package to see the overflow colors. This example uses Score tracks and needs no script approvals.

To check [backdrop Ink](STUDIO_DEV_CONTRACT.md#backdrop-ink), place two copies of an opaque gray PNG (`#3c3c3c`) over a lighter gray background (`#d2d2d2`) at full opacity. Choose **Ink → Add Pin** on the first and **Ink → Add** on the second. Keep them side by side. Expect white on the first and dark gray (`#0e0e0e`) on the second in both Stage and Player. A sprite inside a Film Loop combines with the layers behind it within that loop. Play through the frames with the most overlapping effects to check the [combined pixel limit](STUDIO_DEV_CONTRACT.md#backdrop-ink).

Open **Map explorer** and allow **Navigate** and **Follow marker**. Choose **Play** and drag the red dot on the small map. You can also focus **Mini marker** and use the arrow keys. The larger copy doubles in size and follows the same route. The two red ticks align with its center. Both copies use one Cast member. The player's [point and rectangle calculations](BEHAVIOR_LANGUAGE_CONTRACT.md#points-and-rectangles) use the film's Stage coordinates at every window size. Pause and choose **Verify replay**. **Reset** clears the temporary sizes and positions.

In **Score handoff**, allow **Hold the sun**, press **Play** and click the sun at **HOLD**. The script [takes control of channel 1](BEHAVIOR_LANGUAGE_CONTRACT.md#script-control-of-a-saved-score-channel) while the dot travels across the gap. Pause and verify replay at **RELEASE**. Press **Play** and click again to return control to the current Score frame. Channel numbers start at 1 in each scene. A held video stays on its sampled frame. Separate audio clips follow the playhead. Changing scenes or resetting the run clears script control.

The package follows sprite references in [geometry reads and movement constraints](BEHAVIOR_LANGUAGE_CONTRACT.md#stage-sprite-motion). A retained target still needs to be active at the time of the read. In **Daylight slider**, review both sources, play and drag the green handle past either end. The sun changes height and color. Choose **Pause → Verify replay** to check the movement, then **Reset** to return to the saved positions.

A span-scoped attachment travels with that exact retained span. A sprite reused in more than one scene can carry different Behavior parameters in each. The export includes marker dependencies for the scoped bindings that participate in the publication.

Enabled Cast bindings follow retained members into the package. Review their source under **Cast** alongside the other included scripts. Each binding shares property state across its placements. Effects still address the receiving sprite. The offline Player follows the [same forwarding rules](BEHAVIOR_LANGUAGE_CONTRACT.md#forwarding-named-messages) as Studio, including the frame that is current when the message arrives.

A broadcast targets active listeners within the published project. Selecting a scene does not add other scenes solely because they contain a possible broadcast listener. Check which spans are included before publishing. The offline Player preserves the order and types of all message arguments, including a decimal with an integer value.

For a group send, verify the bindings of every listed recipient. Player schedules one delivery per occurrence in the script and preserves the payload type, including whole-valued decimals, through pause and replay.

The export also retains recipients bound by enabled sprite message senders, including the authored scenes and spans that determine when the recipient is active. Check referenced scenes during package review. Player delivers pending messages on the simulation clock, including while Score waits. Exact source approval applies to the sender and any published receiving handler. [Sprite message example](BEHAVIOR_LANGUAGE_CONTRACT.md#studio-version-4-sprite-messages)

An enabled script with a **Timer target** also brings the selected sprite and its timed placements into the package. Review their referenced scenes before publishing. The offline Player runs [named timers and inactivity handlers](BEHAVIOR_LANGUAGE_CONTRACT.md#studio-version-4-timers) on the same simulation clock as Studio. Timers continue through a Score wait or scene change. A callback addressed to an inactive sprite skips that firing. [Timer objects](BEHAVIOR_LANGUAGE_CONTRACT.md#timer-objects-and-handlers) expose the next deadline during playback. A timer can select a named handler or a child instance of a reviewed movie attachment. Review the referenced parent script with the movie before starting the Player.

An author can use `on timeOut` to react when the audience leaves Stage idle. Pressing the Stage surface, activating a sprite or pressing a key with Stage focused restarts the interval if the input matches the script's filter. A tap counts as pointer input. Moving the pointer alone leaves the deadline unchanged. **Pause** freezes timers. **Verify replay** reuses recorded inputs. **Reset** starts with an empty schedule, including for timers marked `persistent`. Closing the package or choosing **Stop run** ends all callbacks.

The published selection supports up to 500 enabled Studio Behavior attachments across sprites, spans, Cast members, frames, scenes and movies. Package preparation and loading check the source, scope, required parameters and known physics and Explore arguments of each retained attachment. A referenced body can start absent when its definition is retained. The Player checks event-dependent arguments during playback and reports the binding and source location if they cause a fault.

Expand **Included Score scenes and timing** to see any channels that are off across all scenes. The package excludes disabled effects and dependencies that only those effects need. For example, a disabled frame script cannot bring a private script into the package, and a disabled cue cannot pull in a destination scene. A Cast member or script needed elsewhere can still be included. Turning off Score audio also skips media waits for those clips. Video and script sound channels keep working. To restore a channel, change the switch in Score and export a new package.

When Tempo is on, the package includes [preset speeds and custom frame rates](../hugo/content/help/studio-templates.md#set-a-custom-frame-rate) in the published scenes. Each scene uses 30 fps before its first Tempo point. Each point sets the timing of automatic advances until the next point in that scene. The selected run duration remains the shared horizon for the model and presentation.

Allow the reviewed [transport scripts](../hugo/content/help/visual-nerve-script.md#control-the-playhead-from-cast) in Player to try a different playback rate. **Script tempo** shows the live override in fps. The next visited tempo point, `puppetTempo 0` or Reset restores saved timing. Hold lets the audience use buttons to step frames. Pause suspends the entire run.

Score clips follow the live tempo relative to 30 fps. Some browsers mute audio at extreme rates. If the browser rejects or clamps a requested speed, Player pauses continuous playback and seeks the medium to the current Score position. It retries playback on a supported rate change.

A [panorama](STUDIO_QTVR.md) includes the complete node list and all referenced still images. Review every destination, including unreachable nodes, before sharing. Each placement can pan, zoom and follow links offline using the mouse, touch or keyboard. Before playback, camera movement stays local to the viewer. During Play, a trusted movie or sprite script can steer the view, change links or cancel a crossing. **Pause → Verify replay** checks the recorded camera and link inputs as well as script changes. These changes last for this run. They never rewrite the saved Cast member. Stage still export samples the visible camera and omits the navigation controls.

An [animated GIF](../hugo/content/help/studio-templates.md#play-one-gif-on-several-sprites) travels as one Cast member with composited PNG frames, delays and repeat metadata. Identical images share the same verified asset. Playback uses the run clock and the sprite’s own settings. File timing and fixed fps keep moving during a Score hold. Frame-locked sprites follow the playhead. Pausing the entire run freezes all three. Test each copy in the Player and run **Verify replay** after trying the [GIF commands](../hugo/content/help/visual-nerve-script.md#control-two-copies-of-an-animated-gif).

To use a GIF from Cast without a saved placement, [place it from a movie script](../hugo/content/help/visual-nerve-script.md#place-an-animated-gif-from-a-movie-script). Give the GIF a unique name. Player collects the referenced member and its frames when packaging the script. Review and allow the script in Player. Each copy uses the same source with an independent playback clock. **Reset** clears all script channels.

For a [GIF with mapped colors](../hugo/content/help/studio-templates.md#use-gif-palettes), try a palette change while the animation plays. Player follows the mapping saved on each frame, even when frames share a PNG. Preparing the package with **Palette** off shows the original colors for a mapped GIF and the saved conversion colors for a converted GIF.

**Direct to Stage.** For a shared vector, review each sprite in Inspector. A [scripted change](../hugo/content/help/visual-nerve-script.md#bring-one-wing-to-the-front) can bring a single copy in front of titles and controls. Review [the Cast setting](../hugo/content/help/studio-templates.md#direct-to-stage) for each placed video and animated GIF. A direct picture covers overlapping artwork, including drawn titles and buttons. Its own captions remain visible. Check your controls after any [scripted layer change](../hugo/content/help/visual-nerve-script.md#switch-a-movie-between-layers).

The package retains the complete original video. Leaving a stream unchecked in **Read embedded tracks** still leaves its bytes in the file. To exclude a private soundtrack or caption, remove it from the source before import and check the attached alternatives. The package contains **all** [attached audio and captions](../hugo/content/help/studio-templates.md#choose-audio-and-captions-for-a-video), including translations that start off and audio whose standalone Cast member was removed. Inspect the media review before sharing. During Play, select a video and change its sound or captions in the header. Each sprite follows its own clock. A frozen picture can still have live subtitles and sound. Verify replay after switching languages. Reset returns to the saved defaults.

A reviewed [video and soundtrack script](../hugo/content/help/visual-nerve-script.md#play-a-video-and-queue-a-soundtrack) can start a video and queue audio members during Score Hold. The eight script channels and controlled video sprites follow the run clock. Their positions stay fixed during global Pause. Leaving the scene releases them. A read-only seek previews the authored video silently.

Try [playing two sections of one WAV](../hugo/content/help/visual-nerve-script.md#play-part-of-a-recording) with a video excerpt. The script selects the parts to play. The ZIP still contains the full originals, including material outside those in and out points. Review **Included audio and video originals** before sharing. Each scheduled use lists the frames in Score, the volume and the first and last source frames played. Scripts can select other parts of the same original.

Player executes [Score media waits](STUDIO_DEV_CONTRACT.md#score-media-waits) without script approval. Review the selected clip, point or end, and optional destination in the playback summary. During a wait, Player shows the actual point or end. The selected clip advances at normal speed. Pause freezes its progress. A repeated placement of the same original keeps its own clock.

An included script that [reads a Cast cue list](BEHAVIOR_LANGUAGE_CONTRACT.md#inspect-cast-and-playback-cues) brings that sound or video into the package even without a Score placement. Review those originals before sharing. The Player reads the saved list including any author edits. Opening the package never scans the WAV again.

[Media cue points](../hugo/content/help/visual-nerve-script.md#wait-for-a-cue-point-and-the-end-of-a-sound) travel with their Cast originals. Player includes the attached scripts and their dependencies even when the audio is only played by name. Review the sources before allowing them. A script-controlled sound can release a Score wait, and a video can change a caption on each cue. These events follow the run clock and work offline. The cue at a range's start counts, and the out point is excluded. Looping repeats the cues without firing an end event.

Try the [stereo fade example](../hugo/content/help/visual-nerve-script.md#pan-and-fade-a-sound) with headphones. A pan change during a fade waits until the fade ends. The master control scales the result. If the browser suspends audio output, choose **Enable media playback**. Browsers without Web Audio keep the mix centered and apply volume at the run update rate.

The package includes WAV, MP3, Ogg Vorbis, Ogg Opus, FLAC and MP4/WebM originals referenced by retained clips, sprites and scripts. A sound played only by name needs no Score placement. Try [Color keys](../hugo/content/help/studio-templates.md#color-keys) to check all four compressed audio formats on a target device. Their checksummed bytes are local to the package. At load the browser checks the originals and shows a compatibility error if it cannot decode them. Play, Pause and Reset use the same Score transport as Studio. If the browser blocks audio playback, select **Enable media playback**. Video uses its authored span volume, and each named audio track uses its own saved volume and frame range.

If **Enable media playback** is focused when permission is confirmed, focus moves to **Playback**. Press Tab to reach the next available playback control.

Select **Verify replay** after pausing or finishing a run. Player reconstructs the current run from the exact in-memory capture and prior controls. It verifies the clocks, model, Score, physics, effects and pending work before replacing the runtime. In a paused run, **Play** continues at the verified boundary. A reset, new run or closed session releases the recorded history.

For [palette changes](../hugo/content/help/studio-templates.md#change-colors-on-score), check the movie palette and each published scene's palette points under **Included Score scenes and timing**. Player uses the movie palette and targets referenced by those points. A [fade through black or white](../hugo/content/help/studio-templates.md#fade-through-black-or-white) can span multiple frames or run for a fixed duration on one frame. Pause freezes the colors. Hold keeps the playhead still and lets the fade finish. Disabling **Palette** before preparing the package preserves the original colors and omits the palette track and its timing. For a [mapped indexed PNG](STUDIO_DEV_CONTRACT.md#indexed-png-colors), compare the same sprite with **Palette** on and off. The colors can change while the original transparency remains visible.

For a [converted bitmap](STUDIO_DEV_CONTRACT.md#bitmap-conversion), Player reads the saved PNG. A full-color copy has no palette mapping. When **Palette** is off, an indexed copy displays the colors saved at conversion time. To compare it with the original photograph in Player, place both members in the scenes you publish.

The package also retains Stage transitions in those scenes. Player samples fade opacity over the saved background. For a [dissolve, wipe or push](../hugo/content/help/studio-templates.md#combine-two-pictures), it combines the saved source picture with the current frame. The source picture does not run its scripts or receive input. Artwork entirely outside the Stage frame or at zero opacity is hidden from assistive technology. When a Behavior highlights visible artwork, Player also shows the sprite name below Stage and announces the change as a status update.

Player also uses the saved property bindings to sample current Work and body values from its run. A binding can change a sprite's position, rotation, scale, fill or tint, or opacity. Before a source publishes a value or if its captured body is absent during the run, Player uses the sprite's authored value.

Use **Play**, **Pause**, and **Reset** to control the run. Depending on the package, choose a **Start scene** or **Scenario** in **Free play**, follow the published **Explain** steps, or change the included **Explore** controls. Charts shows the published projection in 2D. Reset restores the authored starting state and control values for the active selection and clears any unsubmitted Explore edits. Open **Model assumptions** beside the experiment when the packaged model includes a description.

When you change an Explore control or apply a numeric proposal with the keyboard, focus stays on that control. Tab skips controls while their input is unavailable.

Open **Chart as text** in **Charts** to read the published descriptions, nodes, connections and their direction. The text identifies objects highlighted by the current Explain step, shows whether an Explore-controlled route is open or closed, and includes the live queue and in-service count for each published Work node.

Lists with more than 100 entries have their own search and page selector. Search by published title, description or ID. For connections, you can also search by the names of their endpoints.

Use **Activate** next to a node in **Chart as text** to run its published action with touch or keyboard. The button remains available when the drawn node is small, obscured, or outside the current Chart view. It follows the same playback and source approval requirements as activation directly on the Chart.

If the worker does not respond when opening a run, Player releases that worker. Choose **Play** again to start a fresh run.

If the worker does not confirm an Explore change or a Chart or sprite activation within 10 seconds, Player reports the unconfirmed input and continues processing queued controls. The worker may already have accepted the input. Play can apply a queued activation, and Reset restores the authored values.

**Pause** and **Reset** take effect while Player is waiting for an earlier interaction to be confirmed. They discard interactions that were still waiting to be sent. A late acknowledgment no longer resumes a paused presentation. Work the worker already accepted may still be reflected in the paused run. **Reset** waits for the rebuilt state and clears the previous run's inputs.

An **Explain** step with published experiment controls can run the model without a Score marker. **Pause for experiment** opens the step with the model paused. Choose **Play** to advance the model. Once playback finishes, **Play** starts the current run again from its captured opening and scenario and keeps the selected Explain step. **Reset** returns to the first step and restores its starting values and playback setting. With a markerless first step and experiment controls, this restores the package's opening Score position and scenario, including after a later step used another marker or scenario. If the markerless first step has no experiment controls, Reset returns to its static view.

When **Previous step** or **Next step** reaches the first or last step by keyboard, focus moves to the **Explain step** selector.

A Stage or Charts activation can resume the paused Explain step where it was selected. Changing steps applies the new step's playback settings immediately. A pending acknowledgement from the previous step leaves the new step's playback setting intact.

A published Chart node with a saved **Go to marker** action is a playback control. Click or tap the node, or focus it and press Enter or Space. Stage jumps to the marker in the captured run. In **Explain**, the current step stays selected. Player replay includes the Chart input.

When a Chart action starts the first run, keyboard focus stays on the action while Player opens the run.

If the Chart view changes and a focused action leaves the diagram, Player moves focus to the same action in an open **Chart as text**. Player opens the page containing the node and clears a node search that would hide the action. When the text view is closed or the action is unavailable, the **Chart as text** summary takes focus.

When you reach a Stage action with Tab, Player draws its focus outline in front of the artwork and shows its name below Stage. This also identifies an action covered by another sprite. Press Enter to activate it. When playback makes a focused Stage button invisible or moves it outside the presentation frame, keyboard focus moves to an available Stage action or to **Stage artwork**. When the artwork fades out entirely, the **Stage** region takes focus.

When the system requests reduced motion, fades switch between visible and hidden at their usual endpoints. Dissolves, wipes and pushes switch pictures at the finishing frame. Score and simulation keep their authored timing, and sprite keyframes and video play normally.

Player uses transport icons for **Play**, **Pause**, **Reset** and **Stop run**. Hover over an icon to see its name. On a paused or completed run, **Verify replay** reconstructs the captured run and compares its result with the displayed state. **Cancel replay** returns to the paused or completed state so you can continue. Player ends the verification after 30 seconds in the foreground without progress or a result. **Stop run** releases the worker and returns the presentation to Ready, including during verification.

While Player shows **Resetting…**, wait for the restored state before interacting with Stage, Charts, or the experiment controls. Inputs attempted during this interval are discarded. **Stop run** stays available and cancels the pending reset. If the restored state takes too long to arrive, Player shows an error and waits for it or for **Stop run**.

**Score waiting** lists the published signals that can release the current frame. The simulation clock can keep running while the Score waits. After a matching signal, automatic playback can resume once any palette change on this frame has finished and Hold is off. Screen readers can announce these changes without moving focus. The queue length remains available in **Live model values** for reading at any time during a run.

A version 4 Behavior fault pauses the current run. Player shows the Behavior name, attachment, triggering event, scene, frame and source location. Choose **Inspect fault source** to open the failing line in the package's copy of the script. Use **Reset** to rebuild the captured scene and scenario, or **Stop run** to end that run.

## Version and integrity

The manifest records the saved diagram revision, package, Studio schema and Player host versions, included language versions, and the identity and SHA-256 digests of the runtime, project content, and media. Packages with physics also pin the solver version and fixed step size. The Player checks compatibility, references, and assets before execution. Author edits and later app releases leave an existing ZIP unchanged. Export a new package to share an updated revision.
