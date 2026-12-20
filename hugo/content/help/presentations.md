---
title: "Present a diagram as a walkthrough"
summary: "Build an ordered explanation with smooth camera movement, local narration, subtitles and downloadable video."
weight: 11
---

The diagram player guides an audience through your existing diagram. It moves between numbered objects or storyboard scenes in 2D or 3D, while narration and subtitles explain what they are seeing. You keep the editable diagram and can export a film of the same walkthrough.

Open **Player** on desktop. On a phone, use **Diagram actions → Diagram player**.

## Choose numbered nodes or storyboard scenes

| Source                | Best for                                            | Text used for narration   |
| --------------------- | --------------------------------------------------- | ------------------------- |
| **Numbered nodes**    | Explain one object at a time                        | Each node's description   |
| **Storyboard scenes** | Explain a group of objects and connections together | The scene's own narration |

The two sources coexist. Numbering does not become a storyboard until you explicitly add numbered nodes as scenes. Switching sources does not move or duplicate diagram objects.

## Make your first numbered walkthrough

1. Write a useful **Description** for each object you want to explain. For example: `The package counter shares one employee with normal store sales. At high demand, both queues compete for that employee.`
2. Open Player and choose **Numbered nodes**.
3. Choose **Number all nodes**, or select the desired objects first and choose **Number selection**.
4. Open **Order** and arrange the steps. Automatic numbering uses the diagram's object order; review it rather than treating it as a guaranteed process sequence.
5. Enable subtitles if you want the descriptions visible, then choose **Play**.

Number all nodes and Number selection replace the numbered sequence with the chosen set. To insert one object into an existing sequence, select it and set **Presentation number** in Properties. Enter `1` for the first step or the next available slot to append it. Inserting a number shifts the other steps and keeps the sequence contiguous. Clear the field to remove that object from the walkthrough.

![Expanded diagram player with numbering, order, narration and video controls.](/help/images/player.webp "Review the order and descriptions before playing the numbered explanation.")

Numbering and timing save with the diagram and support undo. JSON and backups preserve them. Duplicating a diagram remaps its order to the new objects; copied and pasted objects start unnumbered. Deleting an object removes it from the sequence.

Make hidden or collapsed numbered objects visible before playing. A node without a description can still be framed, but it has no description to read aloud or display as subtitles.

## Control the walkthrough

| Control                  | What it does                                                            |
| ------------------------ | ----------------------------------------------------------------------- |
| **Play / Pause**         | Advance through the sequence, or freeze the current step                |
| **Rewind**               | Go to the previous object or scene                                      |
| **Forward**              | Go to the next object or scene                                          |
| **Audio**                | Read the current description or scene narration with the selected voice |
| **Subtitles**            | Show that text without requiring audio                                  |
| **Preload**              | Prepare the selected voice and every step in the chosen walkthrough     |
| **Order**                | Edit the sequence and timing                                            |
| **Close diagram player** | End the presentation and return to ordinary editing                     |

Numbered nodes default to **8 seconds per node** and **1200 ms camera movement**. In Order, **Seconds per node** accepts 2–600 seconds; **Camera movement (ms)** accepts 0–10,000. Spoken narration finishes before the player advances, even if it is longer than the minimum dwell time.

Camera movements use the current 2D or 3D diagram. In 3D, transitions route around diagram cards rather than treating them as empty space. Taking over the camera manually pauses live playback; choose Play to continue. Playback also pauses when the browser tab is hidden.

## Minimize the player for a clearer presentation

Choose **Minimize player** to keep the diagram visible while playback continues. Play/Pause, previous/next, audio and subtitles remain available. **Expand player** brings back Order, Preload, source selection and video export.

![Compact player below a diagram with separate video-style subtitle captions.](/help/images/player-compact.webp "Minimized controls leave the canvas visible while captions remain above the control bar.")

Desktop opens the player expanded. Phones and short landscape screens open it compact. Minimize/expand preserves playback, audio and subtitle options; the panel's temporary size is not part of the saved diagram.

With subtitles on, compact playback shows separate video-style captions in both 2D and 3D. Long text uses short two-line pages. Pause freezes the current caption page. Expand the player to read the complete description, or turn subtitles off to clear the captions.

Captions follow the configured step duration and any longer narration duration. They are paged narration text, not word-level speech timing or a transcription of microphone audio.

## Choose a narration voice {#choose-a-local-english-or-swedish-voice}

This section also covers the additional local narration languages.

Open **Settings → Presentation voice**, choose **Narration voice**, then **Save voice**. **Alan**, a British male Piper voice, is the default; English is the default language. The catalog contains 20 choices: several US/UK voices, plus Swedish, French, Spanish, Portuguese (Portugal and Brazil), Norwegian, Danish, Finnish and German. Medium/high labels reflect Piper’s actual tiers; there is no high+ tier. High options include US LJ Speech and LibriTTS, UK Cori, and German Thorsten. LibriTTS currently uses fixed speaker 0. Existing explicit saved choices stay selected.

Use **Preview voice** to hear a sample and **Cancel voice preview** to stop its preparation or playback. Choose a voice matching the narration language. A French voice reads French text; selecting it does not translate an English description.

Speech is generated locally in your browser. Descriptions are not sent to a speech service. On first explicit audio playback, Preload, voice preview, or video export with audio, the selected model may download from the fixed model host. Voice assets are approximately **60–131 MiB per voice**. They use a separate browser cache; cached voices can work offline. **Clear downloaded voices** removes these model assets without deleting the diagram.

Generated narration clips remain temporary and are excluded from JSON and backups. Large preloads use encrypted temporary local storage beyond the 32 MiB prepared-clip RAM cache, with a 1 GiB ciphertext ceiling (including IV/tag overhead) and browser-quota limits. One clip during synthesis/decryption can temporarily add up to 32 MiB; this does not bound total browser or inference memory. The temporary key stays in RAM; closing the tour, changing its voice/content, or locking removes the clips. After a crash, Clear app cache can remove unusable ciphertext remnants. Each description or scene narration supports up to **12,000 characters**; longer text produces an explicit error rather than silent truncation.

## Use Preload and read its progress

Audio and Preload start off; subtitles start on. Enable **Preload** before a narrated presentation to prepare narration for **every step in the selected numbered sequence or storyboard**, starting at its beginning even if you are currently viewing a later step.

The preparation area reports overall percentage, ready narration count and download or synthesis progress. Engine initialization is labelled separately because it does not always expose a measurable percentage. **100%** means all required narration in this walkthrough is ready. Blank descriptions need no audio; already prepared clips can be reused without warming the voice engine again. The displayed ready/total count includes the whole sequence; repeated narration can share one audio clip. An error or storage-limit failure never reports a completed preload.

If first preparation takes time, keep the tab open and watch the phase message. Repeated use should benefit from cached models. If a download failed or a voice cannot initialize, cancel preparation, check the connection and browser storage, then try Preview voice or Preload again. Clearing downloaded voices forces a fresh download. Shorter narration also reduces synthesis work.

## Build a storyboard scene

Use scenes when one camera stop should explain several related objects—for example, a work node, its shared staff resource and the connection between them.

1. Select the objects and optionally the relationships on the canvas.
2. Open **Player → Storyboard scenes → Order**.
3. Choose **New scene from selection**, or **Add numbered nodes as scenes** to start from your existing sequence.
4. Set **Scene name** and **Scene narration**. Narration is independent of node descriptions.
5. Set **Seconds** and **Transition (ms)**. The same 2–600 second and 0–10,000 ms ranges apply.
6. Use **Use current selection** or **Choose scene objects** to adjust the nodes and links. Referenced connection endpoints are included in framing.
7. Choose a captured view or Auto-fit, then **Save scene**.
8. Choose **Preview saved scene**. Save draft edits before previewing; the preview uses the saved scene.

![Storyboard editor showing scene order, selected objects, scene name and narration.](/help/images/storyboard.webp "A scene combines related objects and its own explanation without changing their diagram positions.")

Reorder scenes with their earlier/later controls, or delete a scene from the sequence. Saved scene edits support undo. A storyboard supports up to 1,000 scenes, with bounded object/link references and 12,000 narration characters per scene.

## Captured views versus Auto-fit

**Capture current view** saves the current 2D viewport or 3D camera for precise framing. It requires **Details**, with semantic overview off. Playing or exporting that scene requires the same 2D/3D mode used for capture.

**Auto-fit objects** removes the captured view and frames the scene's objects in the current mode. Use it when a scene should work in either 2D or 3D, or in semantic Overview. If the player says **Choose Details or use Auto-fit objects**, return to Details and the matching mode, or edit the scene to use Auto-fit.

Scene playback highlights its selected content and temporarily reveals content needed for presentation. Closing the player, switching sources or finishing film export restores the prior selection and overview navigation. A completed live walkthrough keeps its final scene visible until you close the player or switch sources. None of these actions changes the original layout.

## Export a film

1. Choose Numbered nodes or Storyboard scenes and review the saved order.
2. Set Audio and Subtitles as desired.
3. Choose **Export video**. Export begins at the first step of the selected sequence, using the current 2D or 3D view.
4. Keep the tab visible while preparation and recording finish. Narration is synthesized and inserted locally without playing through your speakers or asking for screen-recording access.
5. Save the downloaded file. **Save video again** downloads another copy after completion.

Output is **1280 × 720 at 30 fps**. MP4 is preferred; a supported WebM format is used when needed. The compact/expanded live-player setting does not change the exported film. Long subtitles use pages with at least three seconds per page, and narration can extend the timeline.

Use **Cancel video** to stop export. Manual camera movement, diagram edits or closing the player also cancel it. Other player controls stay unavailable until export cleanup finishes.

| Limit                                                         | Behavior                                                                               |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| 30-minute final timeline, including transitions and narration | Longer films fail explicitly; shorten or split the walkthrough.                        |
| 256 MiB encoded file                                          | Oversized output fails rather than dropping content.                                   |
| 5,000 visible 2D cards per frame; 128 MiB card texture cache  | Use a narrower view or filters if the rendering limit is reached.                      |
| Complete 3D view up to 8,000 objects / 16,000 relationships   | A truncated projection cannot export as a complete film.                               |
| 120 detailed logical 3D card appearances                      | The normal face-detail limit remains; storyboard export prepares resident appearances. |
| Unsupported video/audio codec                                 | An explicit error is shown; requested narration is not silently omitted.               |

The file downloads in the connected browser. API/MCP can start, inspect and cancel export but receives state rather than video bytes. Temporary frames, audio and encoded buffers are not saved in IndexedDB or backups. The editable diagram and saved sequence remain intact.

## Reuse Cast in another Studio project

After **Rename** or **Delete** in Cast, the member list updates when the encrypted save completes. If saving fails, the member stays available and any entered name remains in the form. Reopen **Rename** if another edit saved a newer name while the form was open.

In Studio, choose **Collections → Save selection** in Cast. Name the collection, select the Cast members and Behavior definitions you want, then choose **Save collection**. The encrypted workspace stores the selection for reuse in its Studio projects.

Open the destination project and choose **Collections → Import from collection**. Select the collection, then select an item to preview its contents and references. Check the entries to import. If a selected button has a Score target, pick its destination marker. Choose **Import selected** to copy the entries in one undoable edit. Each copy has its own identity in the destination, and conflicting names get a suffix.

If the encrypted save fails, the dialog stays open with your selection and the error. After resolving the issue, choose **Import selected** again to save a single copy of each entry.

If the proposed names or references change during an import, review the updated preview and choose **Import selected** again.

**References to review** lists known IDs used in physics and Explore commands and in Behavior event comparisons. **Missing in destination** marks an ID the destination project does not have. Set reference parameters when attaching the copy and update IDs written in the source in **Code** before approving and enabling the Behavior. The project export includes copied image originals and exact Behavior sources.

If another tab replaces the workspace from a backup while **Collections** is open, close and reopen it to use the restored collection catalog.

## Animate a sprite in Studio

In Studio, open **Score** and **Stage** from **Window**. Select the sprite's span in Score. Each animated property has its own row. Select a keyframe to edit its value, **Frame offset**, or **Easing to next keyframe**. The ruler displays scene frames. The frame offset is counted from the start of the selected span.

Drag a keyframe or focus it and press Left or Right Arrow to move it by one frame. Hold Shift with an arrow key to move it by ten frames. To add a key, move the playhead within the span and choose **Score keyframe property**. Select the diamond with a plus for **Add keyframe at frame**, choose the value and save the key. If the property already has a key at that frame, the plain diamond opens it for editing.

To edit at the current playhead from Stage, select **Edit Stage keyframes** in the Stage title bar. Before playing or with playback paused, choose **Record position on Stage** and drag the sprite. Before the first preview, recording opens at the start of the selected span. Releasing the sprite saves a position keyframe at the editing playhead. Dragging again at the same frame updates that key. If a new key is saved at that frame during your drag, review it and begin a new drag. Choose the **Finish recording position** checkmark to exit recording. A regular drag in **Build** edits the sprite's base position. Keyframe edits are undoable and apply to the next run you start.

In Inspector, the diamond with a plus adds a keyframe and the trash icon removes the selected keyframe. Score, Stage and Inspector show saved changes once the encrypted write completes. If a form fails to save, your entered values stay available for another attempt. After a failed move or Stage recording, choose **Retry keyframe edit** to save the same move, or use the × icon to dismiss it. Reopen the keyframe editor if another tab changed the saved keyframe while you were editing it.

## Let viewers drag a sprite

1. Select one sprite span in **Score**. If your artwork has no span, select it on Stage and choose **Inspector → Add to Score**.
2. Check **Moveable** in the span editor or under **Sprite Inspector → Score playback**. Apply any pending range changes first. The setting saves immediately. A four-way arrow marks the span in Score.
3. Choose **Preview Stage → Play**. Drag the sprite while its span is active. The viewer can do the same in an exported Player. No script is required.

Moveable starts off for each new placement. Copies keep the setting. You can enable it for one appearance of a sprite and leave the others fixed. Changes made during a run apply to the next run. Dragging during playback keeps the saved artwork and keyframes intact. Choose **Reset** to return to the captured starting position.

**Lock geometry** protects the sprite while you edit. **Moveable** controls dragging during playback. Physics, a position binding or position keyframes can control the position instead. To let the viewer drag a keyframed sprite temporarily, a script can [hold its Score channel](/help/visual-nerve-script/#hold-a-sprite-while-the-score-advances) and release it afterwards. For text, select **Playback editing → Read-only** if you want dragging to move the text instead of selecting characters.

## Step through a movie and loop selected frames

1. Open **Light trails**. In Score, hold **Shift** and drag across frames 30 to 59 on the ruler. You can also choose **Edit Score → Edit Frames…** and enter both frame numbers.
2. Choose **Loop selected frames** under **Frame action** and confirm. Playback starts at 30 and returns to 30 after 59. Both Score windows highlight the same range. All channels play together.
3. Choose **Pause**, then **Step backward** or **Step forward**. Each step visits a live frame, including its scripts and cues. A step back from 30 wraps to 59. The model and physics keep their current state and time moves forward.
4. Choose **Clear loop** to continue past 59. If paused, press **Play** to resume. **Reset** clears the loop and returns to the original opening frame.

A loop follows the movie's tempo, waits, holds and run duration. A jump outside the range clears it. If an action is queued for Play, play it before stepping or changing the loop. Choose **Preview frame** to inspect frames without running their scripts. The step buttons then move only the preview. Choose **Return to live Score** to resume live stepping.

Use the speaker icon (**Master volume**) to adjust all Score audio and video together. Use the arrow keys to fine-tune the level, **Mute** to silence playback and **Escape** to close the slider. Both Score windows use the same level. Clip settings, exported media and Player packages retain their original levels.

## Move sprites between Score windows

1. Open a scene and choose **Window → New Score Window**. Leave **Score** at the start of the scene. In **Score 2**, scroll to a later part and set **Score zoom** to 200%.
2. Drag the middle of a sprite span from one window to a free channel in the other. The grabbed frame stays under the pointer. For instance, if you grab the third frame of a six-frame span and drop it on frame 70, the sprite now occupies 68–73. Drag a selected group to move its spans together.
3. Check the preview and release to move the selection, or press **Escape** to cancel. A single **Undo** restores the whole move in both windows. To keep the original instead, copy the span with **Ctrl+C** or **Cmd+C**, click an empty cell in the other view and paste with **Ctrl+V** or **Cmd+V**.

Both views edit the same scene. Channel visibility, solo, playback and edits apply to both. Each view has its own zoom, scroll position and **Show Effects Lanes** setting. When both timelines are visible, use the playback controls in **Score**. They appear in **Score 2** when it is the only visible timeline. A Film Loop's internal Score remains a separate editor.

## Edit whole frames or selected rows

Stop playback and open **Edit Score → Edit Frames…**. You can also focus the Score ruler and press **Enter**, or open **Edit Frames…** from a sprite span's menu. The first frame is 0. Both **First frame** and **Last frame** are included. For example, 30 through 59 selects 30 frames.

- **Whole frames** includes every sprite channel, even hidden ones, plus markers, cues, frame code, tempo, palette changes, transitions and sound. Double-click the ruler and drag on the second click, or hold **Shift** and drag along the ruler.
- **Selected rows** limits the edit to the rows from **First row** through **Last row**. Hold **Shift** and drag from an empty Score cell across the desired rows. Release to check the frame and row counts. Press **Escape** during a drag to cancel.

Choose **Insert Frames** to add time after a frame. A still sprite visible there extends through the new frames, and its later keys move with it. Audio, video and Film Loops leave a gap and resume at the next source frame.

**Cut Frames** and **Delete Frames** close the gap. Turn off **Shift later frames** to clear the cells and keep later timing. **Copy Frames** and **Cut Frames** keep the selection available while this project is open. To repeat it, reopen **Edit Frames…** and choose **Paste Frames**. Select the destination frame and, for selected sprite rows, the first destination channel. Leave **Shift later frames** on to make room. Turn it off to overwrite the same number of frames, including blank cells in the copy. A transition or palette fade needs at least one frame after its start. If you change the movie palette, copy the palette points again before pasting.

To use only a gap, turn off **Shift later frames** and check **Fit empty frames only**. All selected rows stop together before the first occupied frame or at the end of the scene. For example, if the next sprite starts at 12 and you paste at 7, only frames 7–11 are available. The original copy stays on the clipboard. If the starting frame is occupied or a copied script would lose its target, choose another position or make room by shifting.

Editing whole frames with shifting changes the scene length. Editing selected rows keeps other rows in place and lengthens the scene only when needed. If a surviving script or cue still needs a marker or sprite you want to delete, change its target first. **Undo** reverses each saved edit in one step.

## Move and trim spans in Score

Drag a span to move it in time or to another channel. With the span focused, use Left or Right Arrow to move one frame and Up or Down Arrow to move between channels. Drag the left edge to change the first frame. Drag the right edge out to stretch the animation. Score retimes keyframes and Cast changes for each selected span. Hold **Alt/Option** or **Ctrl/Cmd** before you drag to keep them in place. Press **Shift+Left** or **Shift+Right** to adjust the last visible frame without retiming. The right edge stops before a collision or a lost keyframe.

To edit several spans together, turn on **Select multiple spans** and select them. To give them the same last frame, move the playhead there and choose **Edit Score → Extend Sprite** or press **Ctrl+B** (**Cmd+B** on Mac) with focus in Score. Enter exact values under **Selected Score spans**. **Apply trim** keeps keyframe offsets and **Apply scale** fits the animation to the changed duration.

A failed save leaves the saved spans in place. Submit the same form again or choose **Retry span move**, **Retry span trim** or **Retry span scale**. The × icon discards a failed draft. If a newer edit changed a selected span or the keys being scaled, discard the draft to edit the saved values.

## Edit Score markers and cues

Under **Scene settings** in Score, use the up and down arrows to change the order of the selected scene. The trash icon opens the removal confirmation. Scene changes appear after the encrypted save completes. If saving fails, the name, length and removal confirmation stay available for another attempt. Use **Retry scene move** after a failed move. If another tab changed the scene, reopen **Scene settings** or review the removal again before saving.

Click or tap an empty frame on the **Markers** or **Cues** track to open its dialog at that frame. The plus icon opens the dialog at the playhead. Select a saved marker or cue to preview its frame and open the dialog for edits. Use the trash icon to remove it. To delete a marker that another item uses, update or remove that reference first.

The toolbar shows **Saving…** while Studio saves the edit. If you choose **Play** to start a new run during a Score save, playback waits for the saved version. An edit that fails stays available for retry in Score.

To inspect a frame, enter its number in **Preview frame** and choose the eye icon. To play from that frame, use the play icon next to it, labeled **Start from preview**. Select **Model scenario** and **Physics scenario** when available, then choose **Start new run**. The simulation starts at tick zero and Score starts at the displayed frame. **Reset** restores those starting conditions. Cancel closes the dialog and keeps the previous preview.

Drag a saved marker or cue along its track, or focus it and press Left or Right Arrow. Hold Shift with an arrow key to move ten frames. One **Undo** restores the previous frame. Start a new run to play the saved timing. Select a point on the frame code track to open that frame in **Code**.

On the **Markers**, **Cues**, **Transitions** or **Frame code** track, focus the timeline control and use Left or Right Arrow to choose a frame. **Home** and **End** jump to the first or last available frame. Score keeps the selected frame in view while you resize the panel. Press **Enter** to open the editor for that frame. Use **Escape** to close a marker or cue dialog and return focus to the track.

## Add an experiment to an Explain step

Use the camera icon to capture the current Chart view for the step. The × icon beside the saved view clears it. Save the step to apply the change.

When a step has Explore controls, **Experiment results** shows the live model values below the instruction. A route experiment shows the latest route, completed deliveries and failures as the model advances.

When you preview an Explain step in Studio, a step with Chart objects or a saved camera view shows Charts. A Stage-only step shows Stage. Explain opens the view temporarily if you closed it. Close Explain to return to your workspace layout.

A step set to **Reset to scenario** starts a fresh Score run. Studio keeps the current run while the new one starts and enters its marker. If the step fails to start, Explain shows the error and the earlier run is still available in Score.

When Score finishes, choose **Replay** to start the current run again from its captured opening and scenario and keep the selected Explain step. Choose **Restart Explain** to return to the first step.

In Studio, create the controls you need under **Edit Explore controls** and select them in the Explain step settings. A step with controls can play the model without a Score marker. Select **Pause for experiment** to hold playback while you try a control. Clear it to start or resume playback when entering the step. Changes apply to the captured run and leave the saved starting values intact.

You can apply Explore values while an authored Score is **Ready** or paused. The frame, cues and physical sprites stay in place until you choose **Play**. A queued Explain jump and its experiment pause also wait for **Play**. A paused Score continues with the remaining time on its current frame.

Include those controls when exporting the Player package. An experiment step can run without a Score marker. If **Pause for experiment** is set, choose **Play** to advance the model. After the run finishes, **Play** starts that run again with the same opening position and scenario and keeps the selected Explain step. **Reset** returns to the first step with its saved starting values and playback setting and clears any Explore edits you have yet to apply. Open **Model assumptions** by the experiment to read the description included with the model.

## Link a Chart node to a Score marker

In Studio, select a Chart node, then choose a saved marker under **Inspector → Behaviors → On click**. Test the link in **Preview**. If the Player package includes the node, it also includes the target scene. In Player, click or tap the node, or focus it and press Enter or Space, to jump Stage to that marker. If you're in Explain, the selected step stays open.

The menu shows the saved action. Choose **No action** to clear it. If saving fails, use the retry icon or discard the pending choice. If another tab changes that action or moves its destination marker before retry, discard the pending choice and review the current marker.

The Player transport uses icons for **Play**, **Pause**, **Reset** and **Stop run**. Pause the run and choose **Verify replay** to check that the same actions reproduce its current state. **Cancel replay** leaves the run where you paused it. **Stop run** returns to Ready and clears the current run.

Use **Pause** or **Reset** while a Chart, Stage or Explore action is waiting for confirmation. Player stops waiting for that action and discards older actions it has yet to send. **Reset** restores the starting state.

## Share a Studio presentation with Player

1. In Studio, save the project. Open **Window → Export Player package**, choose which Score scenes, Explain steps and Explore controls to publish, and select **Review package**.
2. Check the revision, settings, included originals, exact script versions and the controls available on each Explain step. Open **Included Chart content**, **Included model descriptions** and **Included image originals** when present to inspect the selected content. Open **Included Stage artwork** and **Included Stage text** to inspect saved positions, opacity and layer order, including transparent placements and artwork outside the Stage frame or on later Score frames. **Model assumptions** shows the published model description. Use **Included physics bodies → Body settings** to inspect the saved colliders and their physics values, including bodies without a published sprite. Player shows a step’s selected controls when they were also selected for export. Choose **Open audience preview** and try the presentation in the separate Player tab. Use **Behavior sources** to approve each included script for that tab.
3. Choose **Download HTML** for a single file or **Download Player package** for the ZIP. Both use the revision you just reviewed.

### Share a game or an interactive Chart as one HTML file

Save the downloaded `.html` file and open it directly in a modern desktop browser. It contains the Player, the selected scenes and Chart content, scripts and media. You can move the file to another computer and play offline. Open it in the browser itself if a mail or cloud preview blocks scripts. For a movie with scripts, open **Behavior sources**, review the source of each script and choose **Allow** for the scripts you trust. Choose **Play**, interact with Stage or select a linked Chart node. For a guided presentation, choose **Explain**.

Share the HTML file only with people who may read its contents. Like a Player ZIP, it contains the reviewed data in readable form. Your encrypted workspace and approvals stay in Studio. Keep your editable project separately.

For static HTTPS hosting with separate assets, extract and upload the complete ZIP into one directory. Test the address in a fresh browser session before sharing it.

Player shows the **Saved revision** of the presentation currently open in that tab. Open **Package details** to compare its content hash with the reviewed manifest.

In **Score start**, choose a saved marker or choose a scene and enter its **Start frame**, starting at zero. The initial scene and frame appear in the review and the audience preview.

Open **Included Score scenes and timing** to check each published scene's frame range, channel order and placement counts. The same list includes empty channels and scenes brought in by references. If you use [palette changes](/help/studio-templates/#change-colors-on-score), check the movie palette and the name, frame and effect of each change.

Use **Additional Chart content** to choose nodes and connections for a saved Explain viewport or to include them alongside the selected scenes and steps. Player includes the endpoints of selected connections. Check the final list under **Included Chart content** before downloading.

Search the included nodes or connections by label, description or ID. Use the page selectors to browse long lists. If a Stage placement links to a Chart node, its review shows the node's title and ID. Search for that ID when several nodes share a title.

Expand **Chart actions** to review the marker, scene and zero-based frame reached by each published Chart click. In Player, search large node and connection lists under **Chart as text** by name, description or ID. Use **Activate** in the text view when a node is covered or too small to tap on the diagram.

If a focused Chart action leaves the diagram when the view changes, an open **Chart as text** moves to the page with that action and focuses it. Player clears a node search that would hide the action. When the text view is closed or the action is unavailable, its summary takes focus and you can open it with Enter.

When you use Tab to reach a Stage action, Player shows its outline and displays the action name below Stage, even when another sprite covers it. Press Enter to activate the focused action.

Open **Animation tracks** under an included Stage placement to review its published keyframes, values and easing at their Score frames.

Expand **Viewer controls** and **Internal controls** to read the Explore help text, starting values, numeric limits and increments, and choice labels and values carried in the ZIP.

Expand **Included particle attributes** to see the Base values and scenario overrides carried in the ZIP, along with the source nodes that emit each particle type.

Expand **Included arrivals and capacity** to compare arrival rates, queue limits, work capacity and shared resources across the packaged scenarios. Open each source, work node or resource for its saved schedule. **Explore starting rate** and **Explore starting capacity** show the controls that set these values when Player starts a run, including retained internal controls.

For an infrastructure model, open a Work entry to see its CPU, memory and energy requirements. Open a resource for its capacity or, for an energy resource, its grid import limit, battery settings and generation windows.

Expand **Included model routing** to see the rules in the ZIP. Choose a **Routing scenario** and open a node to inspect its rules and reserve destination, or check which particle types can use a connection, how long it takes to travel, and its bandwidth pool and transfer size when present.

Expand **Included item types, outcomes and improvements** to compare Base and the scenarios included in the ZIP. Check item priority and queue patience, which outcomes count as completed or rejected, and which improvements change capacity, costs, revenue or failure routing.

Expand **Included model budget and costs** to read the Base budget cap and cost rates in the saved currency, as well as included scenario overrides. A budget cap can end the run before the selected duration.

Use **Start scenario** and **Additional model scenarios** to choose which model variants the audience can select in Free play. The audience can also run the Base scenario. Expand **Published model scenarios** to check those choices and see which variants the ZIP keeps for Explain steps.

If the audience preview cannot open the reviewed ZIP, Studio shows the reason and keeps that ZIP available to retry or download. **Cancel** during validation ends the pending preview. An audience tab that has opened successfully keeps playing the reviewed version independently.

Expand **Included audio and video originals** to play or seek through the complete recordings in the reviewed ZIP. Open an original to see the included Score clips or video spans that use it, with their scene, frames and playback volume. The packaged originals include their embedded audio and metadata.

If a Studio Behavior stops the run, Player shows the script, attachment, event, frame and code location. Choose **Inspect fault source** to open the failing line or **Reset** to return to the authored starting state.

While Score waits, Player shows which signals can continue the presentation. The simulation can keep running while the displayed frame stays in place. The Score status updates when a matching signal arrives and leaves keyboard focus on your control.

Wait for **Resetting…** to clear before trying a new experiment or using a playback action. **Stop run** stays available during recovery.

If the package automatically closes a staffing reserve when a queue drains, review checks the active model Behaviors in every playable scenario. This includes Base and the scenarios used by the published Explain steps. A review error names the scenario to fix.

The ZIP contains a copy of the saved presentation, its included assets and its matching Player runtime. Changes in Studio apply to a new export. If an installed Player reports an unsupported runtime, open the extract with the runtime bundled in the ZIP and keep the manifest, content and files from that export together.

Continue with [3D diagrams](/help/3d/), [sharing and exports](/help/sharing/) or [API/MCP presentation control](/help/api-mcp/).
