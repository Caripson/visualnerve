---
title: "Start from a Studio template"
summary: "Open an editable Studio example or turn a whiteboard sketch into an interactive Player package."
weight: 2
---

In Studio, choose **New diagram**, set **Template collection** to **Studio examples** and select a template. Enter a name, then choose **Create diagram**. This creates a separate project you can edit freely. Choose the **Template guide** book icon in the project toolbar to reopen its instructions.

Choose **Blank Studio** to start with Stage, Cast and Score in the default layout. On a narrow screen, Studio shows Stage first. Open **Score** or **Cast** from **Window** when you need either panel. Use the tools on the left edge of Stage to draw a rectangle or circle. Stage selects the sprite, Cast scrolls to its original and Score brings the selected span into view at the playhead. If a Cast filter hides the original, use the crosshair (**Show selection**) to reveal it and return focus to it.

To give existing untimed artwork a span, select its sprite on Stage and choose **Inspector → Add to Score**. Studio opens Score and selects the new span at the stopped playhead, or at the first frame if you have yet to move the playhead. To reuse a timed sprite in another scene, keep the sprite selected, choose a free visible channel and frame in that scene, then choose **Add to Score**. Both placements use the same sprite.

If the encrypted save fails, choose **Retry Score placement** to place that sprite at the original frame. Studio checks the saved timeline for an available channel and keeps the sprite's other placements. Use the **Cancel Score placement** icon to discard the request.

## Open Studio

On a release with Studio, open the [encrypted app](https://app.visualnerve.com/) and unlock your existing workspace. Open **Window** in a diagram to show Charts, Stage, Cast or Score.

After a Studio-enabled staging build is published, open the [staging preview](https://visualnerve.caripson.com/app/?studio=1). It uses a separate encrypted workspace in your browser. Open the regular staging editor to return to your ordinary staging workspace.

To run Studio from a local checkout:

```sh
cd frontend
npm ci
VITE_VISUAL_NERVE_STUDIO_DEV=1 npm run dev -- --port 5183 --strictPort
```

Open Studio, complete its encrypted workspace setup, and accept local storage. The Studio templates use synthetic examples. [Open local Studio](http://127.0.0.1:5183/?studio=1)

With Hugo 0.140 or later on your PATH, **Guide** in the local editor opens Help built from the same checkout.

## Arrange the workspace

Open the panels you need from **Window**. Drag a panel's title bar to a marked edge to dock it. Drop it where the outline appears to float it, including over **Score** or **Inspector**. To swap Stage and Charts, drop one on the other's docked title bar. Drag a floating window along an edge to move it. To dock it at that same edge, move the pointer away and back until the dock marker lights up. To group utility panels as tabs, drop one panel on another's title bar. Drag the free area of a grouped header to move the whole group, or use **Move tab group** in a wide touch workspace. The **Move panel** grip moves the active tab.

Press **Alt + W** (**Option + W** on Mac) from a canvas or panel header to open **Window**. Use **Tab** to move through the menu and **Enter** or **Space** to open a section. **Escape** closes the menu and returns focus to the control you came from when it is still visible.

Open **Window → New Score Window** to see two parts of one scene. **Score 2** opens as a floating panel. Move it by its title bar, resize it from the lower right, or dock it like any other panel. Scroll and zoom each timeline independently. To show more sprite rows, click the chevron beside **Channels** in either view. On a small screen, use **Window** to switch between **Score** and **Score 2**.

To play part of the movie, hold **Shift** and drag across the Score ruler. Choose **Loop selected frames** under **Frame action** and confirm. Pause and use the step buttons to check the first and last frame. [Step through a movie and loop selected frames](/help/presentations/#step-through-a-movie-and-loop-selected-frames)

Both views share the same playhead, selection and edits. When you select a Cast usage, Studio reveals it in the last Score you used if it is still visible. Closing one window keeps the other open. [Move sprites between Score windows](/help/presentations/#move-sprites-between-score-windows)

**Name a group of tabs.** Choose **Window → Arrange panels**. Select a member under **Panel to arrange**, enter a **Tab group name** and press **Enter** or **Save group name**. The name now appears in **Window**. Select it to close or reopen the group with the same tab order, active tab, size and position. You can rename the group in the same field.

**Make room for the movie.** Press **F4** or choose **Window → Hide Panels** to hide Inspector, Behavior diagnostics, Message, Control and the Stage toolbars. Charts, Stage, Cast, Score, Code, Paint and Vector Shape stay available. Use **F4** again or **Window → Show Panels** to restore your tools. On some Macs, hold **Fn** while pressing **F4**. Click outside text fields first. A movie with keyboard focus can handle the key itself.

**Play with Score closed.** Choose **Window → Control** to float or dock playback controls. Type a zero-based frame number and press **Enter**, step in either direction, play, pause, stop, rewind or loop the scene. The speed selector lets you review motion at half speed through double speed. **Window → Stage playback controls** adds a compact row below Stage. Both use the Score playhead and the same listening volume. Monitor speed and volume leave the movie tempo, saved clip levels and export unchanged.

Choose **Window → Paint** to open a floating bitmap editor. Drag its title bar to dock it beside Stage, or drop it on the **Code** title bar to switch between painting and scripting with tabs. You can hide Paint and reopen it in the same diagram without losing your draft. Choose **Update Cast image** to make the change visible on Stage.

Your panel arrangement is saved for the workspace. If you switch diagrams while it is saving, the new diagram uses the latest arrangement once the save finishes. If that save fails, choose **Retry save** in the settings message to recover the arrangement.

Focus a panel grip and press **Alt + an arrow key** to dock it or **Alt + F** to float it. On Mac, use **Option** for **Alt**. Add **Shift** to move the entire tab group. Use **Left** and **Right** on a side-docked panel grip to move its panel or group along the dock. Use the arrow icons in **Window → Arrange panels** to reorder panels sharing a dock. With focus on a tab, use **Shift + Left** or **Shift + Right** to reorder it within the group. Choose a panel's **Maximize** button for more room. Press **Escape** or choose **Restore** to return to the saved arrangement with focus on the **Maximize** button.

When you narrow Charts, the selection tools wrap to fit the panel. Scroll the color or icon picker to see more choices. Press **Escape** from inside the picker to close it and return focus to its tool.

Choose **Fit view** in Charts, or move the canvas, to save the view that opens next time.

Resize or maximize Score to see more tracks at a time. In a short Score panel, scroll past the timeline to reach the exact range fields and, during a run, **Behavior trace** and **Physics contacts** when available.

Open **Window → Export Player package** from a maximized panel to review a package. When you close the dialog, focus returns to **Window** in the same arrangement. Choose **Window → Layout sets → Apply layout** to switch to a different arrangement. In **Layout sets**, the disk icon opens **Save current layout** so you can name the arrangement.

If another tab renames or removes a saved layout while you are editing it, cancel and reopen the edit to review the saved layout. Your name draft stays in the field until you close it.

Choose **Window → Duplicate diagram**, enter a name and choose **Duplicate** to branch a saved diagram in your encrypted workspace. The copy has its own Chart objects, Stage sprites, Cast members and Score references. Numbered presentations, storyboard scenes and saved camera views open on the copy. Its playback starts in Ready. If saving fails, the dialog keeps the name so you can retry.

Open a panel from **Window** to show its contents again when its tab group is folded. Maximize a folded panel from its header to fill the workspace. Restoring it returns to the saved fold with the panel's draft intact.

Use the expand icon for **Workspace fullscreen** and the inward corners for **Exit fullscreen**. When Studio uses fullscreen inside the page, **Escape** closes the open dialog or menu first and returns focus to its control. Press **Escape** again to leave fullscreen and return to the control that opened it.

Use the plus icon (**Add scene**) next to **Scene to edit** in Score to create another scene.

With no active run, choose **Scene to edit** in Score to start at frame 0 of a different scene. Before you scrub, Stage shows that scene's artwork, including sprites that enter later, plus any untimed sprites. Choose a frame to see just the placements active there. You can still select a sprite from another scene and place it in this one.

Click an empty spot in a Score channel to choose the channel and first frame together, or move the playhead with the ruler. Draw a rectangle or circle on Stage to save a reusable Cast member, a sprite on Stage and a span in Score in one edit. Stage outlines the new sprite at the editing playhead. Adding text or a button and dragging an image file or a visual Cast member onto Stage also place a timed sprite. Studio places the sprite in the selected channel if it has room and its visibility is on. Otherwise Studio checks the solo channel and then the other channels before creating one. It skips channels you hid, even while you inspect them in solo. Placing a sprite outside the solo channel clears solo so you can see the new sprite. Still artwork continues to the next span on that channel or the end of the scene. Video also ends when its clip ends.

If the encrypted save fails after you drop an image file, choose **Retry Stage image import** to use the original drop position and Score frame. Use the **Cancel Stage image import** icon to discard the pending image.

If saving a rectangle or circle fails, the outline stays on Stage. Select the circular arrow (**Retry save**) or press **Enter** to save it at the original frame and size. If the selected channel has become occupied, Studio uses the usual placement rules to find a free one. Select the X (**Cancel drawing**) or press **Escape** to discard the draft.

In Score, **Alt-click** a channel's visibility control (**Option-click** on macOS) to solo it. Repeat to restore the previous channel visibility.

The Score transport uses icons for **Play**, **Pause**, **Reset**, **Stop run** and **Next frame**. In the timeline toolbar, the pencil opens **Edit Score**, the dashed selection icon switches on **Select multiple spans**, and the list with a plus adds a channel. The trash can in Cast deletes the selected unused member. Hover over an icon to see its name.

Use **Add text** or **Add button** on Stage, draw its area and type directly in it. Click elsewhere on Stage or use **Create content** to finish. Press **Enter** for a button or **Cmd/Ctrl + Enter** for multiline text. **Escape** cancels the draft. If the area fills most of Stage's height, the draft controls move to the tool strip on the left. Open **Content settings** for typography or to connect a button to a Score marker. You can also use **Edit content** in Cast or attach a **Behavior** to the sprite later.

When the draft controls move to the tool strip, press **Tab** from the text field to reach **Create content** and **Shift+Tab** to return. If the encrypted save fails, you can retry in the drawn area or in **Content settings**. The text, drawing bounds and original Score frame stay with the draft.

In Build, you can close Stage from **Window** while working in another panel. Reopen Stage to continue typing at the same caret or text selection. If a smaller Stage would crop the text or button while you type, the view adjusts to keep the draft visible. Keyboard focus follows a draft action as it moves between Stage and the tool strip. When you create the sprite, it keeps the position and Score placement you chose before drawing.

**Preview Stage**, **Explore** and Score playback show saved content while Studio keeps your draft in the editing session. Close the preview, return from Explore to **Build** or choose **Stop run** to resume the draft at its original placement.

Press **V** on Stage to switch to Select at the same frame. Select a timed sprite to highlight its current span in Score. Drag it or use the arrow keys to change its position. If a keyframe or property binding controls its position, edit that keyframe or binding. Use **Preview** in Score controls to see the audience frame.

**Preview Stage** shows the scrubbed or running Score frame. When you open it before scrubbing or playing, it shows frame 0 of the first scene. A timed sprite appears when the playhead is inside its span.

If the active span has position keyframes, the selected sprite shows its motion path on stopped Stage. Click or tap a key point to see its frame in Score. Drag it to change the sprite's position at that frame. Hold **Shift** to drag along one axis, or press **Escape** to cancel. With a point focused, the arrow keys move one pixel and **Shift** moves ten. The key stays on the same frame and keeps its easing. Locked geometry still lets you select points for inspection.

Drag the right or bottom handle of a selected, unlocked sprite to set its width or height. With a handle focused, use its arrow keys for one-pixel steps or hold **Shift** for ten pixels. Press **Escape** during a drag to cancel. Resize changes that sprite and keeps its Score timing. If a keyframe or binding controls its position, enter the dimensions in Inspector.

When another tab restores the project from a backup, Inspector shows the restored sprite and presentation frame values. Enter any changes you still want to make in the restored project.

Shapes, text and buttons drawn on Stage keep their original size in Cast. Resizing or deleting a sprite leaves that size available for new placements of the same Cast member. New video placements take their size from the video in Cast, scaled proportionally to fit within 480 × 480 pixels.

Use **Cast → Collections** to save selected artwork and Behaviors for another project in the same encrypted workspace. In the destination, preview the entries and choose a destination Score marker for each linked button before importing. If both projects have a member with the same name, the preview shows the name the imported member will receive.

Select a sprite and choose **Inspector → Sprite appearance → Cast member** to use a different saved original on that sprite. Its position, size, Score spans, animation and Behaviors stay with it. To change the original for all sprites that share it, edit or replace the member in Cast.

For shared shapes, text and buttons, select the member in Cast and choose the **Edit content** pencil icon. You can also select a sprite on Stage and choose the **Edit Cast content** pencil icon in Inspector. Choose **Save content** in Inspector to update all placements. If the save fails, Inspector keeps the draft so you can correct it or retry.

**Format part of a text member.** In **Cast → Edit content**, select a word in **Text**. Choose **Bold selection** or **Italic selection**, or use Ctrl+B and Ctrl+I (Cmd+B and Cmd+I on Mac). The color and size controls beside these icons apply to the selection. Check the preview and choose **Save content**. **Clear selection formatting** restores the base style for the highlighted characters. When drawing new text on Stage, open **Content settings** to use the same controls.

Select a linked sprite and choose **Locate node** in Inspector to open Charts at its node. Select a node and choose **Find sprite for node** in the Studio toolbar to open its sprite on Stage. When the node has several placements, choose by sprite, scene, channel and frame. If a placement falls outside the current run's frame or is hidden by a channel filter, its span opens in Score.

**Preview media** pauses when Cast is hidden. Reopen Cast and press Play to continue from the same position.

Select a sprite on Stage and open **Inspector → Sprite appearance**. Use **Sprite fill** for a shape or **Sprite tint** for an image or video. The color applies to the selected sprite. Choose **Use Cast color** to restore the Cast fill or the original media color. **Rendered properties** shows the current color and whether animation, a binding or a Behavior is driving it. A run uses the saved color from its starting revision whenever no driver supplies a color. To change several sprites together, [use the Palette track](#change-colors-on-score).

**Move the registration point of an image.** In Cast, select a PNG, JPEG or WebP and choose the crosshair **Edit registration point**. In Inspector, click the image where it should stay fixed as it turns or scales. Use the arrow keys to nudge the crosshair one pixel, or hold **Shift** to move ten. You can also enter X and Y in original image pixels, measured from the top left. Choose **Save point**. The chosen image point now sits at the center of each sprite’s saved box. The sprite’s saved X and Y stay the same. Use **Reset registration point to center** to restore the original alignment.

**Choose a different pivot for one sprite.** In **Sprite Inspector → Sprite appearance → Pivot**, choose one of the nine points or enter percentages. Choose **Save pivot**. The top left is 0%, 0% and the center is 50%, 50%. Values from −800% to 900% let you turn around a point outside the artwork. For example, to make the hand of a clock turn around its base, choose **Bottom center**. Unlock the sprite’s geometry before editing its pivot.

An image sprite with its own pivot ignores changes to the shared registration point until you choose **Use Cast registration point**. For other sprites, the chosen point on the unrotated box stays in place during rotation and scaling. Choose **Use default pivot** to return to the center.

**Mirror or tilt a sprite.** In **Inspector → Sprite appearance**, use the two mirror icons **Flip horizontal** and **Flip vertical**. Click an active icon again to undo that reflection. Use **Skew (°)** to tilt the top edge to the right for positive angles or to the left for negative angles. Enter 0 to straighten it. The original in Cast and other copies stay unchanged.

- The sprite flips around its registration point or pivot before Studio applies skew and rotation. An image or vector without a custom point turns around the center.
- The vertical sides keep their length as they tilt. At 90° the sprite turns edge-on and cannot receive pointer events. Select it from **Stage sprite** and change the angle to make it visible again. At 180° the image is upside down.
- The outline, Matte cutout and click target follow the sprite. A physics collider keeps its rigid shape. The two flip settings and skew apply across the sprite's spans, including when rotation follows keyframes.

Try **Signal yard** at frame 114. Select **East signal**. Click **Flip horizontal** and enter 30 in **Skew (°)**. The arm turns around the gold pin. The west arm still uses the original drawing. Preview the same frame and compare it with an exported PNG or SVG.

**Fit a picture to a screen in perspective.** Select an unlocked sprite on the stopped Stage. Choose the quadrilateral icon **Distort corners** in the vertical Stage tools. Drag a handle to move just that corner. For example, place a Film Loop over a drawing of a cinema screen. Match its four corners to the screen, then press **Play** to watch the movie inside it.

- Focus a corner and use an arrow key for 1 Stage pixel, or hold **Shift** for 10. **Escape** cancels a drag. **V** returns to **Select and move**.
- Keep the edges from crossing or folding inward. For a reflection, use the flip icons. For the original rectangle, choose **Inspector → Sprite appearance → Reset corners**. This keeps rotation, flips, skew and keyframes. Undo and redo also work.
- Corners follow the sprite through all its spans. Each placement of the Cast artwork keeps its own settings. The click target and Matte follow the picture. The pivot stays in the original box and the physics collider keeps its shape. To edit corners, select one visible sprite at a time without a rotation or scale binding.
- A downloaded SVG embeds layers that need perspective as PNG images at Stage resolution. Other vectors keep their paths.

### Stage guides and grid

Stop playback and choose **Build**. Drag down from the top Stage ruler for a horizontal guide, or right from the left ruler for a vertical one. Drag a free section of the line to reposition it. Drag it back to its ruler to remove it. To measure from another point, drag the corner where the rulers meet. Double-click the corner to restore zero.

- **Line up sprites.** In the Stage title bar, open the ruler icon, **Stage guides and grid**. Turn on **Snap to guides**. Move a sprite near a line to align its edge or registration point. Drag a resize handle to fit the artwork to a guide. When drawing a rectangle, start near one guide intersection and finish near another.
- **Space objects evenly.** Choose **Show grid**, set the cell width and height in Stage pixels, then choose **Snap to grid**. Pick lines or dots. A nearby guide takes priority. Hide a guide set or grid to stop snapping to it. **Lock guides** keeps the lines fixed while you work.
- **Make a temporary exception.** Hold **Alt** or **Option** to drag freely. While drawing, moving or resizing a sprite with the grid visible, hold **G** to reverse grid snapping until you release the key. **Escape** cancels a drag. A finished sprite move or resize takes one Undo.
- **Check the numbers.** The drag readout shows the visible bounds in Stage pixels. X and Y use the original Stage coordinates, even if you moved the ruler zero. You can move a sprite outside the presentation frame and use **Fit Stage** to find it again.
- **Use the keyboard.** With Stage focused, **Ctrl+R** or **Cmd+R** toggles its rulers independently of Charts. Focus a ruler and press **Enter** to add a centered guide. Focus a guide and use the arrow keys to move it one pixel, **Shift** with an arrow for ten, or **Delete** to remove it.

Studio remembers the guides and grid for this diagram in your local workspace. They stay aligned as you zoom and reopen it. Preview, Player, shared project files and exported artwork leave these aids out.

**Resize the presentation frame.** Open **Stage settings → Presentation frame**. By default you can change width and height independently. Choose **Lock frame aspect ratio** to keep the current proportions as you edit either dimension. Studio rounds the other dimension to a whole pixel. For example, changing a linked 1280 × 720 frame to 960 pixels wide gives a 960 × 540 frame. Saving changes the frame only. Sprites, keyframes, guides and physics stay at their original coordinates.

### Leave a trail as a sprite moves

Select the sprite and turn on **Inspector → Sprite appearance → Trails**. Choose **Preview Stage → Play** to see it leave its previous poses behind. For a pen you can drag, select the span in Score and turn on **Moveable** too. Try both in [Light trails](#light-trails).

- **Pause** keeps the drawing. A jump within a scene leaves a gap for the skipped positions. **Hold** stops the playhead while dragging and physics can still draw.
- Pass a moving sprite with Trails off across a mark to clear that area. The eraser uses the sprite’s transformed box. A transition, scene change, reset or **Stop run** clears the Stage history.
- To keep a picture, pause and export the live Stage as PNG or SVG. SVG stores trails as embedded bitmaps. Scrubbing shows a single pose. Return to the live Score to see the drawing again. Keep **Animate keyframes** on.

Trails work alongside Ink. Other placements of the same Cast member keep their own settings. A Film Loop leaves an imprint of the whole loop at its current frame. Video does not support Trails. Only the live sprite responds to clicks. Studio keeps the latest 4,096 imprints and erasures across all sprites in the run.

### Control which parts of a sprite show through

Select a sprite on Stage and open **Inspector → Sprite appearance → Ink**. The choice belongs to that placement. **Copy** shows the original artwork. **Blend** uses the existing **Opacity** value. Lower it to see the artwork behind the sprite. Changing Ink preserves Opacity.

**Paint a separate mask.** Place a PNG over a button. Import a second PNG into Cast or make one with **New bitmap in Paint**. Only the first image needs a sprite.

1. Select the first image on Stage and choose **Ink → Mask**. Studio suggests the next available PNG in Cast and wraps to the beginning if needed. Choose a different **Mask image** to change the pattern. Rearranging Cast keeps your selection.
2. Click the brush next to the mask to **Edit mask in Paint**. Paint black to show the original, white to hide it and gray to reveal some of the background. A fully transparent mask pixel hides the original too. Colored masks use brightness to control how much shows through. The mask stretches to fit the image.
3. Save the bitmap and try **Preview Stage**. Click a white area to reach the button behind it. Click a gray area where the sprite is still visible to hit the sprite. Editing the mask updates every placement that uses it. Switch back to **Copy** to remove the mask from one placement.

**Tint with mask colors.** Paint a red stripe across the mask and turn on **Tint with mask colors**. The stripe now acts as a red filter. Uncheck it to keep the same transparency without filtering the colors. Black, white and gray areas look the same either way. Each placement has its own setting.

**Recolor a PNG.** Choose **Ink → Darken** or **Lighten**. Use the swatches or enter six-digit hex values. Every Score exposure for this sprite must use a PNG.

- For a duotone, choose **Darken**. Set **Foreground** to `#14213d` for deep blue shadows and **Background** to `#ffb469` for warm highlights. This works particularly well on a grayscale picture.
- Switch to **Lighten** to reuse those colors. Darkening the background swatch brightens the sprite. Use the foreground swatch to add a tint.
- **Reset ink colors** restores the black foreground and white background. Both effects now show the original colors. Opacity, the rectangular click area and the Cast image stay the same.

These controls work on the sprite itself. **Lightest** and **Darkest** compare each channel with the artwork behind the sprite.

**Remove one color.** Choose **Background Transparent** and set **Transparent color** with the color picker or enter a six-digit hex color. Exact matches in the original become holes, even inside the picture. **Not Copy** inverts the colors and keeps the original alpha and rectangular click target. Mask, Background Transparent and Not Copy need PNG originals for every Score frame. A mask must be a separate Cast member from all those frames.

**Combine colors with layers behind a PNG.** Choose a mode under **Logical** or **Color arithmetic**. The backdrop is the Stage background plus visible artwork lower in the layer order. As a sprite moves, the same source pixel can produce a different color. A fully transparent backdrop shows the original color. Inside a Film Loop, the colors come from the loop's own lower layers.

| Choose | Result on an opaque background |
| --- | --- |
| Transparent | White leaves the background visible. Black stays black. Other colors combine channel by channel using a bitwise AND. |
| Reverse | Black inverts the background. White leaves it unchanged. |
| Ghost | Black turns the background white. White leaves it unchanged. |
| Not Transparent, Not Reverse, Not Ghost | Invert the sprite's colors first, then apply the corresponding mode. |
| Add Pin or Subtract Pin | Add the image color to the backdrop or subtract it. Stop at 255 or 0 in each color channel. |
| Add or Subtract | Wrap values beyond those limits. For example, adding 100 to 200 gives 44. |
| Lightest or Darkest | Keep the higher or lower value separately for red, green and blue. |

These modes sample a PNG at the center of each Stage pixel and keep the rectangular click area. Every Score exposure needs a PNG. To let clicks reach a sprite behind a hole, use Matte, Mask or Background Transparent. SVG frame exports embed the affected sprite or Film Loop as a PNG. Changing the background in Studio and exporting again recalculates the colors.

**Click through a cutout.** Place a PNG over a button, select the image on Stage and choose **Ink → Matte**. In Preview Stage, click a pure white or fully transparent part of the image to reach the button underneath. All other pixels count as artwork, including partially transparent colors. Studio uses the original PNG before tinting. The cutout follows the sprite when it rotates or changes size and appears in Player and Stage frame exports. If Studio asks for a simpler outline, try a smaller PNG or reduce the number of separate regions.

On a shape, **Matte** uses the ellipse or rectangle outline for clicks. For example, clicks near the corners of an ellipse can reach the artwork below. To compare the outlines of two sprites in a script, choose Matte, Mask or Background Transparent on each one. Other placements of the same Cast member keep their own settings. Changing to an unsupported original, such as a JPEG, clears Matte.

Stage shows your changes to a sprite's appearance after the encrypted save completes. If the save fails, Inspector shows the attempted value. Use the retry icon to save it again, or the X icon to discard it. If another tab saves the same property while you edit it, discard the older draft and edit the latest value.

A custom text color gets a contrasting background when the sprite uses its default fill. This keeps the caption readable in light and dark themes, in Player and in Stage exports.

On a stopped frame, drag a selected sprite or its resize handles. With focus on the sprite or a handle, use the arrow keys for one pixel or **Shift + arrow** for ten pixels. Stage shows the saved geometry after the encrypted save completes. If a save fails, return to the same sprite and stopped frame to use **Retry Stage geometry** or choose **Discard Stage geometry**. If the geometry changed in another tab, start a new move or resize.

On a stopped frame, **Shift-click** sprites in Stage or their spans in Score. With focus on a sprite, use **Shift + Enter** or **Shift + Space** to add it or remove it from the selection. For touch, choose **Window → Align → Select multiple sprites**, then tap the sprites. Under **Align**, use **Align vertical centers** for two or more sprites or **Distribute horizontal centers** for three or more sprites. Distribution keeps the two outer centers in place. Each operation saves one Undo step. Unlock a selected sprite or choose a sprite with a static position if its lock, position keys or a position binding blocks the edit.

Stage shows the new positions after the encrypted save completes. If the save fails, keep the same sprites, stopped frame and **Animate keyframes** setting to use **Retry Stage arrangement**, or choose **Discard Stage arrangement**. If the saved geometry or active spans have changed, select the sprites and choose an Align command again.

With several sprites selected, Inspector shows their shared opacity and geometry lock. **Mixed** means the saved values differ. Enter one opacity or change **Lock geometry** to save that value for the group in one Undo step. The group keeps its saved values until the encrypted save completes. After a save fails, use the retry icon or the X icon to discard the draft. If another tab saves the edited property on any selected sprite, discard the older draft and edit the latest values. If a selected sprite has opacity keyframes or an opacity binding, Inspector identifies it and keeps the group's current opacity values. You can still change the geometry lock.

In Cast, use **Place at Score frame** for keyboard or touch placement. **Automatic** follows the same channel and duration rules as dropping a Cast member on Stage. You can also choose a specific channel. Dropping Cast artwork onto Score or using **Place at Score frame** centers the new sprite in the Stage frame, including when the Stage panel is closed. With the run stopped, Studio moves the editing playhead to the drop frame so you can position the sprite immediately. Use **Place untimed on Stage** to center artwork such as a persistent background without creating a Score span. With Stage open and no saved frame, these placement controls use the center of the visible Stage. To see timed sprites when Score is closed, open **Window → Score**. **Stage fullscreen** keeps **Play**, **Pause** and **Reset** available for a project with a Score. It shows the opening frame when no run or explicit frame preview is active.

If the encrypted save fails while placing a Cast member, choose **Retry Cast placement** to use the original position and frame. Studio checks that the original Cast content and any explicitly chosen Score channel still match your request. The **Cancel Cast placement** icon discards the pending placement.

For a Chart Cast member, choose **Chart node** before placing or dragging it. If the member already has sprites, the chooser starts with the node used by its first sprite. Your choice applies to new placements, so you can also place a member after its last sprite was deleted or after importing it from a collection.

To rename a Cast member, select it and choose **Rename**. Use the **Save name** checkmark to apply the new name or the **Cancel** cross to discard it. Cast keeps the search and selection when the workspace changes size. A focused search stays open and ready for typing.

To change an existing sprite, select it on Stage or in Score and choose **Sprite Inspector → Shared Chart model → Linked Chart node**. The sprite keeps its Cast source, Score spans, keyframes and Behaviors. Choose **No linked Chart node** to clear an optional link. Chart artwork needs a node. An open run keeps the Chart link it captured. A new run uses the saved link.

Use **Edit Score → Placement Preferences** to set a duration in frames for new still artwork across this workspace. Studio stops the new span at the next occupied span or the end of the scene if either comes sooner. Clear the field and save to restore the usual placement lengths. Audio, video and Film Loops keep their source-duration rules.

When the workspace becomes compact, the panel or canvas you are using stays visible if it contains keyboard focus. When a panel shrinks, Studio scrolls the focused field into view with its draft intact. Use the connected nodes icon (**Charts**) or the clapperboard icon (**Stage**) to switch canvases. Keyboard focus stays on the switcher you chose. Widen the workspace to return to the saved arrangement. If you have focused the **Charts** or **Stage** switcher, focus moves to the corresponding panel's maximize button when the switcher disappears.

In **Window → Arrange panels**, keyboard focus moves to **Panel placement** after **Separate tab** or when grouping uses the last available target.

When the workspace changes between compact and desktop layouts, **Window** keeps focus on the current control while it is available. If the control disappears in the new layout, focus moves to the **Window** button. Press **Escape** to close the open menu.

If the workspace changes size while you are dragging a panel or divider, Studio cancels that drag and fits the saved arrangement to the new workspace size. Start another drag to move or resize in the new layout.

While a panel is maximized, use **Window** to switch to another panel. If the workspace becomes compact with **Window** open, the maximized panel stays visible. When you select another panel from the compact menu, that panel remains maximized on returning to the desktop layout. Choose **Stage** or **Charts** in **Window** to return to the docked workspace and show that canvas.

When floating windows overlap, choose **Window → Arrange surfaces → Bring Charts to front** or **Bring Stage to front** to save which one goes on top. Use **Arrange panels → Bring panel to front** to put a floating panel such as Inspector above those surfaces. To reuse the arrangement, choose **Window → Layout sets → Save current layout**. Applying it restores the window positions and your chosen foreground surface. Clicking or focusing a floating window raises it temporarily as you work. If a floating window covers a docked control, moving keyboard focus to the control brings it into view until focus leaves that panel.

## Convert a bitmap

Try a two-color version of a photograph alongside the original. Conversion creates a new PNG in Cast. The sprites you have already placed keep their original image.

1. Select the image in **Cast**. Open **Image options** beside **Add image** and choose **Convert selected image**. For a new PNG, JPEG or WebP file, choose **Import and convert**, or hold **Shift** while dropping one file on Cast or Stage.
2. In **Convert bitmap**, enter a **Cast name** and choose **Color depth**. **RGBA** keeps full color and transparency. To use fewer colors, first [set a movie palette](#change-colors-on-score). Choose **1-bit** for the first two colors, **2-bit** for up to four, **4-bit** for up to sixteen or **8-bit** for up to 256.
3. For an indexed depth, toggle **Dither** and compare the previews. Dithering mixes nearby pixels to suggest intermediate shades. Leave it off for crisp areas of solid color.
4. Choose **Trim white space** to remove opaque white margins. Transparent and off-white edges stay. An all-white image keeps its size.
5. Choose **Create copy** for an existing member or **Import image** for a file. Place the new member on Stage and compare it with the original. An indexed copy can change color with the movie's [Palette track](#change-colors-on-score).

If the preview reports too few color slots, try a higher depth or **RGBA**. Each opacity level of a visible color needs its own slot. To keep the original file in Cast as well as a copy, import it with **Add image** first, then use **Convert selected image**.

## Map an indexed PNG

An indexed PNG stores a table of colors. You can use those colors in Cast or let the same image change with the movie's [Palette track](#change-colors-on-score).

1. Choose **Cast → Add image** and open one indexed PNG, or drop it onto Stage. In **Bitmap palette**, choose **Keep original colors** to leave the artwork as drawn. You can return to this decision later.
2. To create a palette in Cast, choose **Import embedded palette** and enter a **Palette name**. The file needs at least two distinct colors. Repeated colors share one palette entry and keep their original transparency. Check **Use as movie palette** to connect this image to the new palette. Leave it off to add the palette without changing the movie.
3. Choose **Import image**. For an image already in Cast, select the image, choose **Bitmap palette** and confirm with **Apply**.
4. With a movie palette selected, try **Remap to nearest colors** to find similar colors. Choose **Use same indices** when the two palettes have matching slot order. If a slot is missing, its pixels keep their original color.
5. Turn off **Palette** in Score to compare the original colors. To remove the mapping from this image, choose **Restore original colors** in **Bitmap palette** and click **Apply**.

The mapping follows this Cast member wherever you place it. Updating the original in Paint or replacing it with a different image clears the mapping. For an animation or several files, choose [Image options during import](#use-gif-palettes).

## Paint a shared bitmap

Double-click an image in **Cast** or select it and choose **Edit image in Paint**. To start from scratch, choose **Window → Paint → New bitmap** and enter a name, width and height in pixels. The checkerboard shows transparency. The image stays local to the Paint window until you save it.

Try **Signal yard**. Open **Signal arm**, press **I** and sample a red pixel. Pick another foreground color, press **G** and click inside the red area. Use **E** to erase a small hole. Choose **Update Cast image** and preview frame 114. Both signals show the new color and hole, including the smaller rotated arm. The engine rebuilds their Matte outlines from the saved PNG.

| While Paint has focus | Action |
| --- | --- |
| **B**, **E**, **G**, **I** | Brush, eraser, contiguous fill or eyedropper. Hold **Alt** while clicking to sample temporarily. |
| **U**, **Shift+U** | Draw a rectangle or ellipse. Choose a filled shape or an outline. |
| **M**, **C** | Drag a rectangular selection. Choose **Crop selection** to keep only that area. **Esc** clears the selection. |
| **Shift+G** | Drag a gradient between the foreground and background colors. |
| **Ctrl/Cmd+A**, **Ctrl/Cmd+D** | Select all or deselect. |
| **Ctrl/Cmd+Z**, **Ctrl/Cmd+Shift+Z** | Undo or redo a Paint edit. |
| **Ctrl/Cmd+S** | Save to Cast. |

With the canvas focused, use the arrow keys to move by a pixel. Hold **Shift** to move ten. Use **Enter** to start and end a stroke or selection. **Esc** cancels a stroke in progress.

**Pattern** offers checker, stripe and dot fills. Use **Apply filter** to invert colors, convert to grayscale or flip the image. An active selection limits edits. **Onion skin** shows another Cast image over the canvas as a tracing guide. Sampling, saving and exports ignore the guide.

Choose **Copy selection to Cast** for a separate bitmap. An optional **Alpha mask** uses a Cast PNG the size of the selection or the full image. Half-transparent mask pixels halve the corresponding opacity. **Keep original registration point** measures the old anchor from the top left of the selection. Clear it to center the copy. A direct crop of the shared image keeps its relative registration point and the existing sprite boxes.

**Save to Cast** creates a PNG. Drag it to Stage or Score to place a sprite. **Update Cast image** saves a PNG in place of the selected PNG, JPEG or WebP. Close Paint and use the diagram’s **Undo** to restore the previous original for every placement. If another edit replaced the source while you painted, use **Save a copy** to keep both versions.

Each saved PNG can be up to 2 MiB, 4096 pixels per side and 16 million pixels in total. Paint keeps up to 32 draft edits, with fewer for large images. When you switch diagrams and come back, the unlocked tab keeps your latest unsaved bitmap and selection. Its draft undo history starts over. Save before locking, closing or reloading the workspace.

## Animate images on one sprite

When you import a single GIF, **Import as** offers two workflows. Choose **Animated GIF** to reuse one animation with independent playback on each sprite. Choose **PNG sequence** to edit individual images in Paint and exchange them on Score.

### Link two views in a panorama

Turn two 360° images into a tour. One Cast member holds all the views. Each sprite can look around independently.

1. In **Cast**, choose **Add panorama** (the compass). Select one or more full-sphere PNG or JPEG files. Each image must be twice as wide as it is high. You can also start from one supported local QuickTime VR movie.
2. Give the views names such as *Harbor* and *Lighthouse*. Choose **Harbor** as the **Start view**. In the **View** list, choose **Harbor**.
3. Choose **Add hotspot** and click the lighthouse on the map. Give the link a name and choose **Lighthouse** under **Destination**. Adjust the width and height in degrees. Use **Move hotspot** to reposition it. Clear **Enabled during playback** to keep a link in the editor while hiding it from visitors.
4. Go to the destination and add a return link on the harbor. Choose **Test links**. Drag to turn around, scroll to zoom, then click the arrow. **Use this camera** saves the current direction and zoom for that view. **Back to map** returns without changing the saved camera.
5. Choose **Save panorama**. Drag the member to Stage or choose **Place at Score frame**. In **Preview Stage**, move between the views. To edit them, double-click the member in Cast.

**Keyboard.** Focus the panorama. Arrow keys turn by 5°. Hold Shift for 30° steps. Use + or − to zoom and Home to restore the current view's camera. Tab reaches the visible links. Press Enter to open one.

**Give a script control.** Open **Window → Code**, choose **Movie** and try [Control a panorama tour](../visual-nerve-script/#control-a-panorama-tour). Bind the panorama sprite, review the script and choose **Preview Stage → Play**. The movie can point the camera at a destination, test which link is under the pointer or keep a doorway closed until the visitor has a key. Choose **Pause → Verify replay** to check the trip. **Test links** in Cast always uses the saved map without running scripts.

**Sharing.** Export Stage to save the current view as a still without the arrows or name badge. A Player package includes all views and links, even a view with no links leading to it. Review them before sharing.

**Import limits.** Use up to 32 views and 64 hotspots per view. A single image can take up to 2 MiB. All images in a project share 8 MiB. The QuickTime VR importer accepts a subset of self-contained cubic movies up to 8 MiB with six square JPEG or PNG faces per view and optional rectangular link masks. It converts the pictures and links into editable views. Keep the original movie separately. Older cylindrical panoramas, object movies and scripts need separate conversion.

### Play one GIF on several sprites

1. Choose **Cast → Add image**, select a GIF and set **Import as** to **Animated GIF**. Inspect the preview and pick the frames to keep.
2. Name the animation and set **GIF span (frames)**. Choose **Import animated GIF**. Clear **Place on Score** if you only want the Cast member. **Preview GIF** in Cast lets you play, pause, rewind and inspect that member.
3. Drag the same member to Stage again. Select a sprite. In **Inspector → GIF playback**, choose a timing mode, a first image and a play count. Choose **Apply GIF playback**. The other sprite keeps its own settings.
4. Choose **Preview Stage → Play**. For a side-by-side comparison, try **GIF delays** on the first sprite and **Fixed frame rate** at 2 fps on the second.

| GIF timing | What advances the animation |
| --- | --- |
| GIF delays | The time stored for each image. A missing or zero delay uses 100 ms. |
| Fixed frame rate | The selected speed from 1 to 120 fps. |
| One per Score frame | Each Score frame advances one image. Holding Score holds this sprite. |

**Pause** stops the whole run. During a Score hold or wait, the first two modes keep playing. Previewing a frame or jumping in Score samples the animation at the destination, including the saved tempo changes. A long animation may need a longer Score span.

**First GIF frame** counts from 1 in Inspector. **From file** respects the original repeats. **Set play count** specifies the total number of plays. A finite animation holds its last image until the sprite leaves Stage. Choose **Forever** to repeat or **Start paused** to wait on the chosen image. [Use a script to pause, continue, rewind or show a particular image](/help/visual-nerve-script/#control-two-copies-of-an-animated-gif). Script frame numbers start at 0.

Studio saves the composed PNG frames, delays and repeat count. The original GIF file is not retained. The same saved frames travel with every placement in the offline Player package.

**Place sprites from code.** To start with a GIF in Cast and an empty Stage, clear **Place on Score** in the import dialog. Open **Cast → New movie script** and use [this two-copy example](/help/visual-nerve-script/#place-an-animated-gif-from-a-movie-script). Each script channel has its own playback position.

### Use GIF palettes

To change the colors of an animation as it plays, import its palette and then add a [palette change on Score](#change-colors-on-score).

1. Choose **Cast → Add image** and open a GIF. Choose **Animated GIF** for one reusable animation or **PNG sequence** to select individual frames.
2. Under **Image options**, choose **Import embedded palette**. Enter a **Palette name**, check **Use as movie palette** and review the color swatches. Leave the box clear to add a palette without changing the movie colors.
3. Finish the import. In **Score**, switch **Palette** off and on to compare the saved colors with the current movie colors.

The palette includes each distinct color from the whole GIF, even an unused color or a color from a frame you skipped. Studio reads the global table first and then each frame's local table. A Cast palette needs 2–256 colors.

| If you want to… | Choose in **Image options** |
| --- | --- |
| Keep the colors as drawn | **Original colors** |
| Find similar colors in an existing movie palette | **Remap to nearest colors**. Studio finds the closest RGB color for each source color. |
| Follow the same slot numbers in an existing movie palette | **Use same indices**. Two equal colors in different slots can now change independently. A missing slot keeps its original color. |
| Save new pixels at a chosen depth | **Convert selected images**. Choose **Color depth** and optionally **Dither** for indexed colors. **RGBA** keeps full color. |

**Trim white space** in conversion removes only opaque white borders. Equal-sized frames share one crop so moving objects stay aligned. If an object moves from left to right, the crop leaves room for both positions. Different-sized images trim separately. Switching off **Palette** after conversion shows the colors saved at conversion time.

You can apply one choice to several stills. Select them together in **Cast → Add image**, then select the frames you want to keep. Palette import and mapping require indexed PNGs or a GIF. For a selection that includes JPEG, WebP or full-color PNG files, choose **Original colors** or **Convert selected images**. If a GIF frame needs more than 256 slots to keep its original colors, transparency and slot numbers, use one of those two choices as well.

### Edit a PNG sequence

1. Open **Blank Studio**. In **Cast**, choose **Add image** and select a GIF or several PNG, JPEG or WebP files. You can also drop the files on Cast. Numbered files start in natural order, so frame 2 precedes frame 10.
2. In **Import image sequence**, play the preview. Click a thumbnail to inspect it. Use **Only this frame** to extract one image or **Select range** to pick a run. Skip, move or reverse images before saving.
3. Choose **Timing**. Keep the GIF delays, set the number of Score frames per image or give a frame rate from 1 to 30. Studio rounds elapsed time to the 30 fps Score clock. Each image gets at least one frame. A missing or zero GIF delay uses 100 ms. Score tempo and holds affect playback.
4. Choose a scene and start frame, then **Cast to Time**. A new channel holds one sprite. The first image sets the display size. With a fixed Stage, Studio centres the sprite and scales it down to fit if needed. A new scene fits the sequence. An existing scene grows when needed. One Undo removes the import and placement together.

Clear **Place on Score** to save only the selected Cast originals. To animate images you already have, select the first image in Cast and click the filmstrip icon **Cast to Time**. The initial selection runs from that image forward in Cast order. You can reuse the same originals for another sprite.

Select the span in **Score** and choose **Exchange Cast Member**. Pick a Score frame and a Cast image or shape, then **Apply exchange**. The new artwork keeps the size at that frame and stays until the next change or the end of the span. Check **This frame only** for a single frame, such as a blink. **Remove exchange** deletes a change. The small ticks on the span show where images change. **Scale animation** adjusts their timing. **Reverse Sequence** reverses both the images and their durations.

To repaint a frame, stop on it and use **Edit current frame in Paint** in Inspector, or double-click the image in Cast. **Update Cast image** changes every use of that original. To change only one use, save a copy and exchange that frame. If the art jumps, check the registration points on the images. Use **Edit Cast content** for a shape. Matte accepts shapes and PNG images throughout the sequence.

In **PNG sequence** mode, GIF import creates separate PNG originals, including transparent areas. Score controls playback. Use a **Loop to marker** cue to repeat a sequence. GIF loop metadata does not create a Score loop.

**Limits for both workflows.** GIF plain text blocks and interactive waits are unsupported. Each import accepts up to 256 images, 8 MiB of source files and 16 million pixels across the full frames. Each saved image can use up to 2 MiB. The project can hold 8 MiB of distinct image data. Identical images can share the stored bytes while remaining separate Cast members.

## Turn Stage poses into motion with Space to Time

Use this when you have laid out the steps of a movement side by side. For example, draw three circles to plot the start, highest point and landing of a bounce.

1. Stop playback. Place each shape or image on its own adjacent Score channel, starting at the same frame. Order the channels from the first pose at the top to the last at the bottom.
2. Select the sprites on Stage with **Shift + click**. Right-click a selected sprite and choose **Space to Time…**. You can also select the spans in Score and choose **Edit Score → Space to Time…**.
3. For a continuous movement, set **Exposure** to **Fixed length**, **Frames per step** to `1` and **Separation (frames)** to `9`. Starting at frame 0, the three poses land on frames 0, 10 and 20. A separation of zero switches instantly. **Keep original lengths** holds each pose for its existing span duration before moving on.
4. Press **Play preview** or click a frame number to inspect a pose. Choose **Space to Time** to save. Drag the position keys on the stopped Stage to adjust the path. **Undo** restores the original sprites in one step.

The first channel keeps one animated sprite. Studio removes the other selected placements, keeps all Cast originals and channels, and extends the scene as needed. Its editable tracks can animate position, rotation, opacity, tint and proportional size. Different aspect ratios, custom pivots and outlined shapes use a size change at the start of each pose.

Choose 2–256 unlocked still placements. Each needs its own sprite with a single span. Physics bodies, property bindings, previous Cast changes and animation tracks prevent conversion. Match the chart link, Matte, Moveable, pivot, flip and skew settings. For different tints, give every pose a solid tint or fill. Studio checks for overlapping spans and script references before saving. Move any sprite or span scripts you want to keep to the first placement.

## Record sprite motion

To change **one position** at the playhead, stop playback and select the sprite on Stage. Open **Edit Stage keyframes**, choose **Position** and click **Record position on Stage**. Drag the sprite. Releasing it saves one position key at that frame. Choose **Finish recording position** to exit.

To record **a sequence of positions**, select one or more spans in Score. Place the playhead on a frame they share. Choose **Edit Score → Record motion…** or right-click a selected sprite on Stage and choose **Record motion…**. Use unlocked sprites without video, physics bodies or position bindings.

Check the starting frame. If the playhead falls outside the selection, Studio starts at the first shared frame. Optionally enter **Last frame (inclusive)** to limit the take. Choose a **Recording mode** before you begin.

- **Step recording** lets you place each sprite separately. Choose **Step forward** or press **Numpad 3** to copy the pose to the next frame. Drag a sprite or focus it and use the arrow keys to move one pixel. Hold **Shift** to move ten. Choose **Review take** when ready.
- **Real-time recording** starts when you drag any selected sprite. The group moves together. Release to review. Try **½×** or **¼×** recording speed for more time to draw the path. Playback follows the Score tempo.

In review, choose **Play take** or scrub the frame slider. Toggle **Show motion path** to see where each sprite travels. Use **Edit frames** to adjust individual poses or **Trim after current frame** to cut the end of the take.

**Key spacing (frames)** starts at 1, which saves every frame. Try 6 to leave room for curved motion between keys. A fresh take from frame 0 through 15 then saves keys at 0, 6, 12 and 15. The final pose is always included. For a loop of at least three frames, check **End at starting position** to copy each sprite’s first recorded position to its final frame. This makes the ends match exactly without a precise mouse drag. Existing keys within the take get new positions and keep their timing, easing and curvature.

The recorder previews Score animation without running scripts or physics. One take supports up to 256 spans, 3,600 frames and 20,000 recorded positions across the group. These limits apply before key spacing.

Choose **Save motion** to save the group in one Undo step. Studio can extend shorter spans and the scene. Recording stops before a conflicting placement. **Start over** clears the draft and **Cancel** leaves the saved project unchanged.

## Shape a path with Tweening

Select one span with position keys and choose **Edit Score → Tweening…**. You can also open **Tweening…** from the position keyframe editor. Try the three poses from the Space to Time example above. Two keys alone give a straight line.

1. Move **Curvature** from **Linear** (0) to **Normal** (1) to round the path through the middle pose. **Extreme** (2) bends it further. The keys stay in place.
2. Click part of the path or choose a **Segment** by frame range. Check **Override curvature** and adjust **Segment curvature** to change just that part. Uncheck it to follow the path setting again.
3. Use **Smooth changes** to even out speed when keys are unevenly spaced. If the first and last positions match, **Continuous at endpoints** joins the curve across the seam.
4. Choose **Play preview** or drag the slider. Diamonds mark keys. Dots mark equal frame intervals. At constant tempo, wider gaps indicate faster movement. Choose **Apply tweening** to save.

**Reset tweening** clears the path settings and segment overrides in the preview. Choose **Apply tweening** to keep the reset. The position keys and their easing stay intact.

## Draw a shared Vector Shape

Open **Window → Vector Shape** or choose the pen icon **New vector shape** in Cast. Name the artwork **Wing**. Draw it once, then use the same wing at different sizes and angles on Stage.

1. Choose **Pen** (P). Click for corners and drag for curves. Hold Shift to draw in 45° steps. Click the first point to close the wing. For an open line, press Enter after the last point. Draw another path inside the wing to add a vein or close the inner path to cut a hole.
2. Choose **Select points** (V). Drag a point, Shift-click several points or draw a selection box on the active path. Move them with the arrow keys or hold Shift to move ten pixels at a time. Backspace or Delete removes the selection.
3. Drag a handle to reshape a curve. Hold Ctrl or Cmd to move one handle independently. Alt-drag or Option-drag a corner to make it smooth. Alt-click or Option-click a point to remove its handles.
4. To insert a point with **Pen**, click a closed outline or Alt-click or Option-click an open line. To extend an open path, select either endpoint with V and continue with P.
5. Set the stroke color and width. A closed path can have no fill, a solid color or a linear or radial gradient. Try two colors and adjust the spread, cycles and offsets. Set the angle for a linear gradient. Use **Preview artwork** to hide the controls on the canvas.
6. Press R and click the base of the wing. This sets the registration point. Rotating a sprite now keeps the base in place. A sprite with its own pivot keeps that override.
7. Click **Save and place on Score**. Select **Wing** in Cast and choose **Place at Score frame** to add another sprite. Give the two sprites different angles.

Double-click **Wing** in Cast or select a sprite on Stage and choose **Edit vector shape in Cast** in Inspector. Move the tip and choose **Save to Cast** (Ctrl or Cmd + S). Both wings change. Open the editor from one unlocked sprite and choose **Save as separate copy** to change just that sprite. From Cast, the same command creates a new original and leaves existing sprites alone.

**Canvas shortcuts.** H or a held Space pans the view. Use Ctrl or Cmd with + or − to zoom and with 0 to fit. Ctrl or Cmd + Z undoes a drawing edit. Add Shift to redo. Save before closing the workspace. Closing the panel keeps its draft while the document stays open.

**Use code.** A movie script can [place a saved vector by name](/help/visual-nerve-script/#place-a-cast-member-from-a-script). Use Vector Shape to edit the original paths, stroke and fill. The sprite's physics collider is a rectangle around its canvas.

## Reuse an animation with a Film Loop

A Film Loop keeps several layers of animation and sound together in one Cast member. The main Score controls when its sprite appears and where it moves on Stage. The Film Loop has its own Score for the movement inside that sprite. For example, animate a bird's wings once, then place two birds on different flight paths.

### Capture the layers

1. Stop playback. In one Score scene, select the visual spans that make up the movement. Choose **Edit Score → Film Loop…** or right-click a selected span and choose **Film Loop…**. You can also click the **Create Film Loop** filmstrip in the Score toolbar or drag it to Cast.
2. Name the loop. Set **First frame** and **Last frame (inclusive)**. Frames 32 through 36 give you five local frames numbered 0 through 4. Each selected span must overlap the range.
3. Under **Include Score audio**, select any audio clips you want to keep. If a clip starts before the selection, Studio skips the corresponding part of the recording. Clear **Play audio** to mute the sound while keeping the clips.
4. Choose **Framing**. **Scale to sprite** fits the animation into the sprite's box. **Crop from top left** and **Crop from center** keep the original size and hide anything outside the box. Use **Play Film Loop** to check the movement.
5. Choose **Create Film Loop** to keep the original layers on the main Score. To turn the selection into a single sprite there, first check **Replace selection on Score**. This needs complete spans and sounds, unlocked sprites and room on one of the selected channels for the entire range.

If Cast already contains a Film Loop, **Save to** also lets you update an existing member. **Update Film Loop** changes the animation everywhere that member appears. Choose **New Cast member** to keep both versions.

### Give each sprite its own timing

Drag the member from Cast onto Stage or Score, or use **Place at Score frame**. The new span fits one cycle or the space left on that channel, whichever is shorter. Extend the span to repeat the animation. **Place untimed on Stage** starts the animation at the beginning of each scene.

Select one sprite. Open **Inspector → Film Loop playback**, change **Starting frame** and choose **Save playback**. Try starting one bird on frame 0 and the other on frame 2. **Cast default** follows the shared settings. **Loop** wraps to frame 0. **Play once** holds the last picture and stops the sound. You can mute either bird separately.

**Why does the picture stay still when I step through Score?** The stopped main Score shows each Film Loop at its starting pose. Press **Play** to see it move with the scene. To inspect the wing movement one frame at a time, double-click the loop in Cast and drag the **Film Loop frame** slider.

### Edit the original or restore its layers

Double-click the member in Cast, select **Edit Film Loop** in Cast or choose **Edit Film Loop in Cast** in Inspector. In the local Score, move or trim spans, edit keyframes, change **Layer original** or **Layer opacity (%)** and adjust each sound's volume. For an image sequence, use **Exchange Cast Member** on the span. **Undo Score edit** steps back through local edits. **Save Film Loop** updates every sprite using the member.

To get a separate set of editable tracks, save changes first. Open the member again and choose **Restore to Score…**. Pick the destination scene and first frame, then choose **Restore to Score**. Studio adds fresh channels for the saved layers, keys and audio, extending the scene if needed. The Film Loop and its placements stay in place. The restored sprites still share their artwork in Cast.

Player includes the artwork and sounds used by the loop. Saving a Film Loop in a Cast collection also includes its originals so you can reuse it in another project.

### What fits in a Film Loop?

Use shapes, vector artwork, images, static text and audio. Keep scripts, model bindings, physics, draggable layers, text fields, buttons, linked Chart nodes, video and other Film Loops outside the captured layers. Change colors inside the Film Loop.

Capture up to 256 spans, 256 sounds and 3,600 frames. The lengths of all captured spans together can total 20,000 frames. For example, two layers visible for 100 frames each count as 200. Across all Film Loop sprites, the project can play up to 4,096 internal sprites and sounds combined, including at most 256 sounds. Each copy counts separately.

## Edit on Score, Stage and Cast

To open a Score frame from a Chart node, select the node in Build and use **Inspector → Behaviors → On click**. Choose a saved marker or **Create marker at playhead…**. Name the marker and confirm its frame. **Add marker** saves the marker and links the node in one Undo step. Use **Preview interactions** and activate the node to try the jump.

Deleting a Chart node also removes its click action. **Undo** restores both, and the destination marker stays available in Score. When a Stage sprite uses the node, Studio names that sprite and keeps the project as saved. Relink it in Sprite Inspector or review its Score placements before removing it from Stage. If a separate Behavior targets the node, retarget or detach that Behavior before deleting the node.

After a workspace restore, Cast starts with the restored content. Studio discards unsaved member names, content edits and script drafts. Open a new dialog to attach or delete a Cast Behavior, or to confirm removal of a restored sprite or Score span. Score closes open timeline and keyframe dialogs and shows the restored span ranges at your current zoom. Stage ends position recording. Reopen **Markers and cues**, **Scene settings** or a keyframe to edit the restored values.

In Score, open the **Scene settings** sliders icon beside **Add scene** to change the scene name, length or order. In Code, the **Use playhead** crosshair sets **Frame for code** to the current Score frame.

**Import audio.** In **Cast → Add media**, choose a WAV, MP3, Ogg Vorbis, Ogg Opus or FLAC recording. Studio checks the file contents, including single-stream Ogg files with the extensions `.ogg`, `.oga` or `.opus`. Use up to 8 MiB per original and the combined audio and video within 16 MiB. You can replace a sound with another supported audio format and keep its placements. You can add cues to any recording. Only WAV imports embedded markers.

Try [Color keys](#color-keys) to hear the four compressed formats. The browser must support the recording on each device that opens the project or Player package. If the browser cannot play a file or Studio reports a duration mismatch, export the recording as PCM WAV and replace the sound in Cast. Studio uses the original stream length for compressed audio so the Score keeps the same timing when you reopen the project.

A new image, audio clip or video appears in Cast after its encrypted save. During replacement, Cast and Stage continue to show the last saved original. If the save fails, choose **Retry Cast asset save** to try the same file again, or use the **Cancel Cast asset save** icon. If another tab has replaced the same original, select the replacement file again.

- **Find where Cast artwork or audio is used.** Select the member in Cast and expand its usage list. Each timed placement opens its scene, channel and frame range in Score. An untimed sprite opens in Inspector. A member can be deleted after its sprites or audio clips are removed.
- **Place audio in Score.** Drag an audio member from Cast onto a frame in the **Audio** row. To use the playhead with the keyboard, select the member and choose **Place audio at Score frame** in Cast. If audio rows are hidden, choose **Edit Score → Show Effects Lanes**.
- **Edit an audio clip in Score.** Click or tap the clip, or focus it and press **Enter**. Adjust its name, timing, source range or volume and choose **Save audio clip**. The trash icon removes the clip from Score. **Escape** closes the editor and returns keyboard focus to the clip.
- **Edit a video in Score.** Select the video sprite's span. Adjust its source range or volume, then choose **Apply range**.

### Direct to Stage

**Vector artwork.** Place the same vector twice behind a title. Select the right copy on Stage, open **Inspector** and turn on **Direct to Stage** beside Ink. Only the right copy covers the title. Turn it off to restore its layer, Ink, Opacity and Trails. Editing the path or fill in Cast still updates both copies. For a captured layer, open its Film Loop Score. The setting affects the layers inside that loop. You can also [bring one wing to the front from a script](../visual-nerve-script/#bring-one-wing-to-the-front).

**Video and animated GIF.** Select the original in **Cast**. The **Direct to Stage** checkbox applies to every sprite that uses this Cast member.

- Leave it off to layer titles, illustrations and controls over the picture. Studio composites the picture in the usual Stage and Score order.
- Turn it on to show the picture above regular sprites and script drawings. Studio ignores sprite Ink and Opacity in this mode. If two direct members overlap, their usual order decides which appears on top. Captions stay with the video. A transition still fades the whole Stage.
- Move controls outside the picture if you need them during direct playback. Turn the option off to reveal the artwork behind the picture and restore each sprite’s settings.

Try putting a title halfway across a video, then switch the checkbox and export a Stage frame. The overlap in the PNG or SVG follows the same layer choice as the Player. You can also [switch layers from a movie script](../visual-nerve-script/#switch-a-movie-between-layers) while playback continues.

### Choose audio and captions for a video

1. Use **Cast → Add media** to import your video. Select the video, open **Preview media** and expand **Audio & captions**.
2. If the video contains several soundtracks or subtitles, choose **Read embedded tracks**. Select the languages you want and choose **Add selected tracks**. This appends the checked tracks in list order. It keeps existing track numbers and defaults. You can undo the whole selection at once.
3. For a separate soundtrack, import the recording with **Add media**, return to the video and choose **Audio**. Pick a **Cast audio** recording, give the track a distinctive name and choose **Save track**. It starts at the beginning of the original video. A short recording leaves silence at the end.
4. For a separate subtitle file choose **Captions**. Import a UTF-8 WebVTT or SRT file, or type the captions in **Timed captions**. Give the track a name such as **Svenska**. Choose **Save track**.
5. Choose the sound and text to preview and press Play. Select **Save as defaults** to apply that combination to new runs. Use the pencil to edit a track. Deleting a track renumbers the following tracks, so check scripts that refer to them by number.
6. Place the video on Stage and play the movie. While it plays, use the audio and captions menus to switch tracks. If two videos are active, select the sprite first. Each placement keeps its own selection. **Pause → Verify replay** checks the changes. Reset restores the saved defaults.

Use one blank line between captions. Times refer to the full video even if a Score span starts in the middle. At 2 seconds this example switches to the second subtitle.

```text
00:00.000 --> 00:02.000
The ferry leaves the harbour.

00:02.000 --> 00:04.000
Sunset over the strait.
```

Studio supports plain, non-overlapping cues in time order. It reads a [subset of WebVTT](https://www.w3.org/TR/webvtt1/) and numbered SRT with comma milliseconds. Position settings and styling are unsupported. Tags appear as plain text. Import up to 1 MiB per file, 1,000 cues per text track and 512 characters per cue. Each video accepts up to 16 added tracks.

**Reading embedded tracks.** Studio reads the saved file locally. Track 2 keeps the original sound the browser plays. When a file has several audio streams, you can also select individual recordings by name. Studio decodes supported mono or stereo streams to 16-bit WAV, keeping delayed starts silent. A copy can take more space than the compressed original. The limits are 8 MiB per recording and 16 MiB for all saved audio and video including the original. If a recording is unavailable, you can still select the captions.

Use plain WebVTT subtitles or captions inside WebM, or timed text (`tx3g`) or WebVTT (`wvtt`) in a self-contained, non-fragmented MP4. Protected tracks, styled subtitles, overlapping captions and complex timing edits may require a separate recording or plain subtitle file.

**Sharing.** The complete original video stays in the project and the Player, including any streams you left unchecked. To exclude a recording or translation from a shared file, remove it from the original before importing. The Player includes every attached soundtrack and caption, even when sound is muted or captions start off. Review them before sharing. A Stage still includes the displayed caption. For a script example see [Switch narration and subtitles](../visual-nerve-script/#switch-narration-and-subtitles).

**Import WAV cues.** Import your recording in Cast and expand **Preview media**. Studio reads embedded WAV markers and labels into an editable list. Select a cue to hear where it falls. A name can repeat and an unnamed point still has a number. The import notice reports any skipped entries or adjusted labels. When replacing a recording, Studio keeps existing Cast cues. Import the replacement as another member to compare its own markers. See [Count matching cues in a recording](/help/visual-nerve-script/#count-matching-cues-in-a-recording).

**Add a cue point.** Select an audio or video original in **Cast** and expand **Preview media**. Play the recording or drag the cue playhead to the sound or image you want. Choose **Add cue at playhead**, adjust **Cue time (ms)** and enter an optional **Cue name**. Choose **Save cue point**. Click a saved cue to return to it. The pencil opens its time and name, along with **Delete cue point**.

Cue times belong to the Cast member. Starting a clip partway through the original keeps those times and cue numbers. To continue a waiting Score, choose **Wait for media** in the timeline. For custom actions such as changing the text of a sprite, [use a script to play the recording and handle the cue](/help/visual-nerve-script/#wait-for-a-cue-point-and-the-end-of-a-sound).

**Wait for media without a script**

1. Place an audio clip or a video sprite in Score. Choose a frame inside that placement. For a first test, put a three-second recording on frames 0 through 89 and add a Cast point at 1000 ms.
2. Open that frame on the **Tempo** row and choose **Wait cue → Wait for media**. You can also use the **Cues** row and set **Cue action** to **Wait for media**.
3. In **Media source**, choose the placement that should keep playing. In **Wait until**, choose the point at 1000 ms. **Next cue point** finds the first remaining point during playback and uses the clip end if none remain. **End of clip** respects the out point even when the file is longer.
4. Choose **Continue in this scene** or select a marker under **Cue destination**, then click **Add cue**. In the example, use frame 0 and continue in this scene. Put a second wait at frame 1 on the same recording and choose **End of clip**.
5. Choose **Preview Stage → Play**. The first frame stays on screen for the opening second. The second frame stays until the recording ends. The sound carries on from its current position at each change. Pause and resume to check that the sound and the wait pause together.

One placement per frame can play through a media wait. It runs at normal speed while other Score clips stay still. Moving that placement with its full length moves the wait too. To remove its target or trim past the selected point, edit or remove the wait first. To use script control of video playback, choose a span without a media wait.

**Choose which part plays.** In either editor, **Source in (frames)** skips part of the recording while keeping the same length on Score. **Source out (exclusive)** sets the first source frame to leave out and moves the end on Score. Changing the length on Score also updates the out point.

Count 30 source frames per second. For example, set **Source in** to 30 and **Source out** to 90 to play two seconds starting one second into the original at normal tempo. A clip starting at Score frame 120 now ends at 180. The complete recording stays in Cast. You can also [choose a section in a script](/help/visual-nerve-script/#play-part-of-a-recording).

If an audio placement fails, use **Retry audio placement** to try again at the original frame. If an edit or removal fails, the clip editor keeps your draft open. When another tab has saved changes to the same clip, close the dialog and reopen the saved clip to edit it again.

- **Layer sprites by Score channel.** New Studio projects use **Inspector → Stage → Stage layer order mode → Score channels**. At the current frame, sprites in lower Score rows appear in front of sprites in higher rows. Move a span to another channel to change its depth. Untimed sprites keep their saved layer slots. Projects with no saved mode use **Saved sprite order**. You can choose either mode for a project. Stage export and Player use the same order as the captured project.
- **Let the audience drag a sprite.** Select one span in Score and check **Moveable** there or under **Sprite Inspector → Score playback**. A four-way arrow marks that span. Choose **Preview Stage → Play** and drag the sprite. Its other placements keep their own settings. [How Moveable works during playback](/help/presentations/#let-viewers-drag-a-sprite)
- **Adjust saved sprite order.** Under **Inspector → Stage layer order** for the selected sprite, use the arrows to move it one layer. The arrows with a bar bring the sprite to the front or send it to the back.
- **Recover a layer change.** Stage shows layer moves and changes to the order mode after the encrypted save. If the save fails, use **Retry Stage layer order** or **Discard Stage layer order**. If the layers involved in the move have changed, select the sprite and choose the move again.
- **Set the presentation frame.** Open **Stage settings** and enter the width, height and background in Inspector. Preview and export use the saved frame. Use the trash icon, **Remove frame**, to clear the frame settings and keep the sprites on Stage. If a save fails, your draft stays open so you can try again. When another tab has updated the saved frame, use the circular arrow, **Discard Stage frame draft**, to load the new values.
- **Remove a span or channel.** Select it in Score, then choose the trash icon in its controls and confirm the removal.
- **Move a channel.** Select the channel in Score, then choose **Edit → Move Channel Up** or **Move Channel Down**. Its spans move with it and keep their timing. In a new run, simultaneous sprite entry and exit events follow the new channel order.
- **Rename a channel.** Select the channel in Score, then choose **Edit → Rename Channel** and save its new name.
- **Recover a channel edit.** If the encrypted save fails, submit the name or removal confirmation again. Choose **Retry channel move** to repeat the same move. If somebody changes the channel or its spans before you confirm removal, reopen the confirmation to review the saved contents.
- **Switch a Score effect off.** Use the switch to the left of **Cues**, **Frame code**, **Tempo**, **Palette**, **Transitions** or **Audio**. This changes playback across all scenes. Stop and play again to compare a saved change with the previous run. Switching a channel back on restores its entries. You can also use Undo.
- **Listen to one channel or compare two versions.** Alt-click on Windows or Option-click on Mac on a switch that is **on**. Only this effect stays on. Use the same gesture on an **off** switch to enable the other five. The selected switch keeps its state. With keyboard focus on a switch, use **Alt+Enter** or **Option+Return** for the same action. Press **Space** to change just that switch.
- **Check what remains active.** With **Frame code** off, movie, scene, Cast and sprite scripts still run. With **Cues** off, the playhead passes saved cue waits and jumps. Markers still work. Turning off **Tempo** skips saved rate changes. Turning off **Palette** shows the original colors and skips timed palette changes. Turning off **Transitions** skips picture fades and shows each new picture immediately. **Audio** controls all Score audio clips together. A wait for a muted clip is skipped, including its destination. Videos, Film Loop sound and script sound channels keep their own controls.
- **Make room for sprite channels.** In Score, click the arrow beside **Channels** or choose **Edit → Hide Effects Lanes** to collapse Cues, Frame code, Tempo, Palette, Transitions and audio rows. The ruler, Markers and sprite channels stay visible. Your workspace remembers this view. Hiding or showing the rows leaves playback unchanged. Choose **Show Effects Lanes** to restore the rows. Opening an audio clip from Cast also reveals that clip's row.
- **Extend a sprite to the playhead.** Select one or more sprite spans in Score. Move the playhead to the last frame you want them visible and press **Ctrl+B** (**Cmd+B** on Mac) while Score has focus. You can also choose **Edit Score → Extend Sprite** or right-click a span and choose **Extend Sprite**. This can shorten some spans and extend others. Studio applies the whole edit in one Undo step if the ranges fit. For example, ending at frame 10 keeps the sprite visible through frame 10. The exclusive end in the span editor is 11.
- **Drag the last frame.** Grab the two vertical lines at the right edge of a sprite span. Drag right to extend the span or left to shorten it. The preview shows the last visible frame and the duration. Press **Escape** before releasing to cancel. With the span focused, press **Shift+Right** or **Shift+Left** for one frame at a time. The edge stops at the last keyframe, the next span on the channel, the sprite's next placement on another channel or the end of the scene. Dragging the right edge out spreads the keyframes and Cast changes across the longer span. To keep them on the same frames, hold **Alt/Option** or **Ctrl/Cmd** before starting the drag. Shortening a span, using **Shift+Left/Right** or choosing **Extend Sprite** also keeps those timings.
- **Delete a placement from Score.** Focus the span and press **Delete** or **Backspace**, or choose **Delete Placement** in its context menu. When it is the sprite's last span, the sprite also disappears from Stage. Its Cast member stays available. To keep the sprite on Stage as untimed artwork, use **Remove span** in the span editor.
- **Copy animated sprites.** Select one or more spans in Score. Choose **Edit → Copy Sprites**, then choose the destination channel and frame and select **Edit → Paste Sprites**. With focus in Score, use **Cmd/Ctrl + C** and **Cmd/Ctrl + V**. You can also use the span and cell context menus. The copies share the original Cast members and keep their animation, duration and spacing. Choose a destination with room for the entire selection. One Undo removes the group. If Studio creates a separate Behavior source to retarget IDs written in the script, review that source before enabling the copied attachment. Copy the spans again if you reopen the project or restore a workspace backup.
- **Reverse a sequence.** Select the span or group and choose **Edit → Reverse Sequence** or use a span's context menu. A single span stays in place and its animation runs in reverse. For a group, the spans also change order inside their shared time window. They keep their channels and durations. For an out-and-back motion, copy a span, paste it after the first one, then reverse the copy. The operation has one Undo step. Video continues playing forward within its span.

If the encrypted save fails, choose **Retry sprite paste** to reuse the original frame and channels, or **Retry sequence reversal** to retry the selected sequence. If another edit has changed those channels or the selected spans and tracks, review the saved timeline before trying again.

When you return to a tab, Score refreshes the saved span ranges and keeps your range draft open. If **Apply range** reports that another tab changed the span, use **Discard span draft** to load the latest range before editing it again.

- **Tempo.** Click or tap a frame on the **Tempo** track, or focus the track and choose a frame with the arrow keys and **Enter**. Use **+** beside the track to start at the playhead. Choose the frame and tempo rate in the dialog. Each preset shows the equivalent frames per second. For example, 1× is 30 fps and 1.25× is 37.5 fps. You can also [set a custom frame rate](#set-a-custom-frame-rate). To [wait for a click, key or timer](#wait-for-a-click-key-or-timer), use **Wait cue**. Click a saved point to edit it, or use the trash can in its dialog to remove it. Tempo changes the presentation rate and keeps simulation time independent.
- **Markers and cues.** Edit a point on the timeline or in **Score controls → Markers and cues**. A failed save keeps the draft open. If a move fails, choose **Retry move** to use the intended frame. If another tab has updated the same point, close the draft and reopen the saved point to edit it again.
- **Palette.** Click a frame to [switch, fade or cycle colors](#change-colors-on-score).
- **Transitions.** Click a frame or drag a range on the **Transitions** track. Choose **Fade in** or **Fade out** to change the artwork's opacity over the Stage background. To [combine two pictures](#combine-two-pictures), choose **Dissolve**, **Wipe** or **Push**. Click a saved point to edit it. Use the trash can to remove the point.

Tempo, palette and transition dialogs stay open if the save or removal fails. Use **Save** or the trash can again to retry. If another tab has changed the same point, close the dialog and reopen the saved point before editing it again.
- **Wait for a signal.** Choose **Wait for signal** when adding a Score cue. Use the same name in the cue and the script, including any leading or trailing spaces.
- **Movie and scene scripts.** Open **Window → Code**, set **Code scope** to **Movie** or **Scene** and choose **New Behavior**. Save and attach the script. Review its source, allow it and check **Enabled** on the attachment. Use `movieStarted` for one-time setup and `sceneEntered` for setup each time a scene becomes active. [See the order of events](/help/visual-nerve-script/#choose-when-a-script-runs)
- **Frame scripts.** Double-click a frame on **Frame code** to edit its existing script or start a draft. If the frame has several scripts, choose the one to edit. With a single click or the keyboard, select the frame. Use the document with a plus for **New Behavior** or the pencil for **Edit source**. Use **Save and attach** to attach a new script to that frame.
- **Object scripts.** Right-click a Stage sprite or a Score span and choose **Script**. Inspector opens the selected sprite's Behaviors or the exact span's Behaviors. With either item focused, **Shift + F10** opens the same menu.
- **Reusable scripts.** Open **Behaviors** in Cast and choose the document icon with a plus sign (**New Cast script**). Click a saved script's name to edit its source. Drag the chain-link icon to a sprite, span or frame. Choose the icon to open **Attach Behavior** and select a compatible target, including the movie or a scene.
- **Retry an attachment.** If the save fails, submit **Attach Behavior** again with your selection still in the picker. For a failed drop, the circular arrow (**Retry Behavior attachment**) uses the original drop target. If the saved script changed, start a new attachment from Cast.
- **Retry a Behavior edit.** In Inspector or Code, use the circular arrow (**Retry Behavior edit**) to retry a parameter change, enable, disable or removal. Use the cross (**Discard Behavior edit**) to return to the saved settings. If another tab changed the same parameter or edited the source, discard the older edit and check the saved settings before editing again.
- **Save a script.** Choose **Save source** to update the shared source. Use **Save and attach** in Inspector or Code to save a new script and its attachment together. If the save fails, the editor keeps the draft and shows the error. After you change the source, review the saved version before using it in a new run.

Review the exact saved source and allow it before enabling a new attachment. [Studio events in the Language Reference](/help/visual-nerve-script/#studio-events)

Use the trash icon in Sprite Inspector to open **Remove sprite**. If it reports a Behavior that still uses the sprite or an attachment removed with it, open the named Behavior and retarget the saved reference. You can also detach the Behavior before retrying the removal.

For a sprite, Score span or channel, saved body, or physics scenario, the confirmation stays open if the encrypted save fails. Choose the confirm button again to retry. If another tab changes the reviewed object or its affected contents, close the confirmation and open it again. When another placement was added to a sprite, choose **Delete Placement** again to review which placement will be removed.

If **Remove Behavior** or **Delete definition** reports that another Behavior still compares messages with that attachment's sender ID, retarget the receiving Behavior or remove its attachment first. The definition confirmation names the dependent Behavior before allowing deletion.

In **Cast → Behaviors**, use the arrow beside a script to go to its editor. If a script has several uses, expand the list of uses and choose the arrow beside the attachment you want to open. Use the trash icon (**Delete Behavior definition**) to remove a script. Confirm after reviewing which sprite, Score and diagram attachments will be removed. Undo restores the definition and its attachments. Review the saved source again before running it.

### Set a custom frame rate

For a 24 fps opening followed by slow motion, use two points on **Score → Tempo**. Start with a scene that lasts at least 49 frames.

1. Click frame 0 on **Tempo**. Under **Tempo rate**, choose **Custom fps**. Enter **24** in **Frames per second** and save the point.
2. Open frame 24 on the same row. Choose the **0.5×** preset (15 fps) and save.
3. Choose **Play**. Without waits or jumps, the playhead reaches frame 24 after one second. The next 24 frames take 1.6 seconds.
4. Stop the run and change the first point to **23.976** to try a fractional speed. You can also type **23,976** in the editor. Start a new run to use the edit.

A custom rate accepts 1 to 3,000 frames per second. This sets the playhead speed. Your screen may show fewer images per second. Each scene starts at 30 fps until its first point. A saved point stays in effect until the next one in that scene. The model and physics clocks keep their own rates.

### Wait for a click, key or timer

Keep a title card on screen until the viewer responds or five seconds pass. This works in Studio and the standalone Player without a script.

1. Choose a scene with at least two frames. Open frame 0 on the **Tempo** row. If you have changed **Tempo rate**, save it first and reopen the frame.
2. Choose **Wait cue → Wait for click or key**. Under **Input device**, keep **Click or key press** or choose **Click only** or **Key press only**. Leave **Cue destination** on **Continue in this scene**. Choose **Add cue**.
3. Open frame 0 on **Tempo** again. Choose **Wait cue → Wait for duration**. Enter **5** under **Wait duration (seconds)** and add the cue. For a shorter test, enter **1.25**. The allowed range is 0.001 to 3,600 seconds.
4. Choose **Preview Stage → Play**. Click or tap the Stage background, or tab to the Stage and press a letter. Try again without responding. After five seconds, the first frame resumes its usual timing. For an immediate jump, choose a marker under **Cue destination** on the cue that should trigger the jump.

For a game or presentation, you can leave out the timer. If a frame waits for a signal, click or key without a timer or media deadline, Studio suggests at least one minute for the whole run. A duration you set or one from a simulation model takes priority. For a longer session, increase the duration before exporting the Player.

The **Cues** row holds both waits. Edit a cue there or choose the same **Wait cue** on **Tempo** to reopen it. Each frame can have one input wait, one timer and one media wait alongside signal waits. The first release cancels the other cue waits for that visit. Switch off **Cues** to bypass them.

**Pause** freezes the countdown. **Hold Score** lets the timer advance and keeps ordinary frame progression on hold after the wait ends. A destination marker still takes effect. Use Play to test an input wait. Scrubbing shows the saved frame. While typing in a field or using a control, your input stays with that element.

### Change colors on Score

Try switching a scene from day to night. You can recolor several objects together and keep their original artwork.

1. Draw two shapes with different solid fills. In **Cast**, choose **New color palette**. Studio suggests colors from the artwork. Keep the two fills in slots 0 and 1, name the palette **Day** and choose **Save palette**.
2. Select **Day** in Cast and choose **Duplicate palette**. Name the copy **Night** and choose two new colors in the same slots. Save the copy.
3. In **Score**, click frame 0 on **Palette**. Choose **Day** as **Movie palette** and **Night** as **Palette**. Select **Fade** and enter 12 for **Fade duration (frames)**. Save the point.
4. Move the playhead from frame 0 to frame 12. The shapes change from Day to Night. The movie palette defines which original color each slot replaces across all scenes. Colors without a match stay as they were.
5. On the same row, click frame 18. Choose **Night** and **Cycle**. Set **First index** to 0, **Last index** to 1 and **Interval (frames)** to 6. Save and play. The two Night colors first trade places at frame 24. With three or more slots, try **Reverse** to see them move the other way.

To change colors immediately, choose **Switch**. Each point stays in effect until the next one or the end of the scene. The next scene starts with the original colors. Turn off the **Palette** switch to compare. For a new color scheme, double-click a palette in Cast. Every point using that palette follows your edits.

A palette can change the Stage background, shape fills and outlines, vectors, styled text, sprite tints and script drawings. Animated colors change only at frames where they match the movie palette. You can also [map the colors of an indexed PNG](#map-an-indexed-png). Other photos and videos keep their original pixels.

A palette has 2–256 distinct colors. Index 0 is the first color. A fade measured in frames needs room to finish within the scene and before or at the next point. To release the movie palette, remove its points in every scene, then click an empty Palette frame and choose **Clear movie palette**.

### Fade through black or white

Try the [Day and Night example](#change-colors-on-score). You can darken both shapes before their new colors appear, or flash to white between the two palettes.

1. Click the **Palette** point on frame 0. Keep **Fade** and its 12-frame duration. Under **Fade through**, choose **Black** and save. Scrub to frame 6 to see the shapes turn black. Frame 12 shows Night.
2. Reopen the point. Choose **Between frames**, set **Duration (seconds)** to **1.5** and choose **White** under **Fade through**. Save and choose **Return to live Score** if you are previewing a frame. Start playback at frame 0.
3. The playhead stays on frame 0 as the shapes change from Day to white and then to Night. The next frame follows at the usual tempo. Pause during the fade to inspect the colors. Scrubbing directly to frame 0 shows the finished colors.

Choose **Direct** to go straight from Day to Night. A fade through black or white takes at least two frames when measured in frames. With five frames it reaches black or white on the third. **Between frames** accepts 0.001 to 3,600 seconds at any tempo. **Hold Score** lets the fade finish. If the frame also waits for a click, automatic playback waits for both the click and the fade. Jumping to a different frame leaves the fade behind.

### Combine two pictures

Try a scene where one picture replaces another at frame 10. Let the new picture stay on Stage through frame 22.

1. In Score, drag from frame 10 to frame 22 on **Transitions**. The duration is 12 frames. Set **Kind** to **Wipe** and **Direction** to **Left**. Leave **Source scene** at **Previous frame** to use frame 9.
2. Choose **Custom** under **Transition area**. Set **Left** and **Top** to 25% and **Width** and **Height** to 50%. Save the point.
3. Drag the playhead to frames 10, 16 and 22. Inside the rectangle you see the old picture first, then the new picture on the right half, then the new picture throughout. Outside the rectangle you see the new picture immediately.
4. Click the point again. Try **Push** to slide both pictures together, then **Dissolve** to blend them. Choose **Whole Stage** to cover the entire picture.

To open a scene with a transition, click frame zero. The default source there is **Empty Stage**. Choose a **Source scene** and **Source frame** to transition from a specific picture instead. This uses the saved artwork without running that frame's scripts or physics again. If you choose another scene, Player includes that whole scene and its dependencies. Check its scripts and media before sharing.

Picture transitions use the saved Stage size or a 1280 × 720 rectangle on a freely fitted Stage. Save the frame in **Stage settings** before exporting an image. With reduced motion on, Stage and Player switch pictures at the finishing frame. An SVG or PNG still shows the transition at the frame you choose.

### Repeat part of an animation

In **Light trails**, choose **Edit Score → Edit Frames…**. Leave **Copy Frames** selected. Set **First frame** to 30 and **Last frame** to 59. Under **Selected rows**, choose **Aurora** through **Ember**. Check that the summary shows 30 frames and two rows, then copy.

Open **Edit Frames…** again and choose **Paste Frames**. Enter 150, choose **Aurora** as the first destination channel and clear **Shift later frames**. Paste and preview from frame 150. The lights repeat one second of motion while the dial, pen and markers keep their timing. **Undo** restores both channels together. [More ways to select and edit frames](/help/presentations/#edit-whole-frames-or-selected-rows)

## Pick an example

### Whiteboard walkthrough

Use the sketch in Stage as a reference for **Intake → Review** in Charts. Edit either title or connect **Review** back to **Intake** to show work returning for clarification. You can build and edit the diagram with Score and Code closed. Open Score when you're ready to make a presentation. See the [walkthrough below](#from-a-sketch-to-an-interactive-explanation).

### Checkout queue

Compare two workloads at a checkout that serves one item at a time in 0.2 seconds. With seed 42 and all arrivals at the start, **Normal day** brings six items and **Rush hour** brings 24. Choose a **Score scenario** and select **Play**. Five items wait initially on a normal day and 23 wait in a rush. The queue drains as work completes. Stage shows **Rush hour** when the queue crosses its upper threshold. Choose **Hold Score** to watch the queue while the presentation stays put. Choose **Stop run** before selecting the other scenario. **Reset** repeats the current scenario from the beginning. Edit service time or capacity through **Assumptions** in Charts.

### Countdown

Select **Play** in Score. The 30-frame-per-second scene counts **3**, **2**, **1**, **Go!** on Stage. Scrub the playhead to see the animated card's position, color, scale and opacity at a specific frame. Try editing a keyframe on one of the card's Score rows. Choose **Return to live Score** to leave the scrub preview and **Reset** to return the run to its start. [Edit keyframes on Score and Stage](/help/presentations/#animate-a-sprite-in-studio)

### Multiplication quiz

Select each of **Answer 42**, **Answer 48** and **Result**. Review its script and choose **Allow saved source**. Select **Preview Stage** and **Play**. Try **42** to earn ten points and turn the bar green. Try **48** to earn zero and turn it red. The eleventh answer starts a new round. Pause and choose **Verify replay** to check the run. **Reset** clears the answers and scores.

Open **Score answers** on **Result** and change the points awarded by the `points` function. Review the edited source before playing again. [Read the full quiz script](/help/visual-nerve-script/#studio-functions-and-collections)

### Daylight slider

Select **Handle**, review **Slide along the rail** and choose **Allow saved source**. Do the same for **Raise the sun** on **Sun**. Choose **Preview Stage** and **Play**. Drag the green handle towards **Low** or **High**, or focus it and press **Left** or **Right**. Hold **Shift** for smaller steps. **Enter** and **Space** advance in quarter steps. Watch the sun change color near the horizon. The Score waits on the first frame while the scripts run.

Pause and choose **Verify replay**. **Reset** returns the handle to the middle. To try a shorter journey, stop the run and resize **Rail** on Stage. The next run uses its new bounds. [See the two scripts and try a vertical slider](/help/visual-nerve-script/#move-a-sprite-along-a-rail)

### Parcel label

In Inspector, review **Digits only** on **Postal code** and choose **Allow saved source**. Select **Preview Stage → Play**. Type `12A3` in Postal code, press Tab or Enter and enter a city. Postal code keeps `123`. Shift+Tab goes back. Each field keeps its own value until Reset. Pause and choose **Verify replay** to check your edits.

For labels that sit over the scene without a box, use **Edit content → Text background → Transparent**. To make your own field, select text in Cast, choose **Edit content** and enable **Editable during playback**. Use **Tab moves to the next field** to follow Score channel order or turn it off to insert a tab. Scripts, replay and authorized readers can see what you type. Use sample data. [How the digit filter works](/help/visual-nerve-script/#validate-an-editable-field)

To [select an item with a click](/help/visual-nerve-script/#select-text-under-the-pointer), add the movie script from **Select text under the pointer**. Enter `Red|Blue sky|Green` in **City** and click a letter in **Blue**. The script selects **Blue sky**. Type a replacement and pause to verify replay. Long fields keep their scroll position when you resume.

To [scroll a long text field](/help/visual-nerve-script/#scroll-a-text-field), give **City** several lines of sample text and attach the example to the sprite. Click in the field and press **J** or **K** for a line, **F** or **B** for a page and **0** for the start. These keys come from the example script.

To control both fields together, [add a movie script that switches cut, copy and paste on and off](/help/visual-nerve-script/#control-cut-copy-and-paste). Press **Shift+Enter** in either field and check **Window → Behavior diagnostics → Trace**. Typing and selection stay available.

### Matte lab

Choose **Probe** and allow **Check fit**. Start **Preview Stage → Play**. Move the blue disc to the right by dragging it or pressing the arrow keys. It turns orange when it touches the tile and green when the tile contains the entire disc. The upper half of the notch is white in the PNG. The lower half has zero alpha. Matte treats both as empty.

Stop playback, select **Tile** and choose **Sprite appearance → Ink → Copy**. Play again. The disc starts green because the full rectangle now counts, including the notch. Rotate the tile to see the test follow its edges.

To inspect a result, pause and open **Window → Behavior diagnostics**. Expand **Sprite hits** on a handled **spriteMessage**, choose **Use event in trial**, change **Within** and select **Run isolated trial**. **Use saved positions** recomputes the pair from the original placements at their saved rotation and size. Animation, physics and script changes apply during playback.

### Orbit lights

Open **New diagram → Studio examples → Orbit lights** and choose **Preview Stage → Play**. Three moving lights use the same white **Lens** in Cast. Each has a different tint and its own position track. The locked **Observatory** image sits behind them.

1. Preview frames 0, 60 and 120 in Score. The center goes from bright to dark and back to bright as the lenses move.
2. Return to the live Score, stop playback and select **Cobalt** in **Stage sprite**. Under **Inspector → Sprite appearance → Ink**, switch from **Add Pin** to **Add**. Look for dark colors where two bright channels add up to more than 255.
3. Try **Reverse** or **Subtract Pin**. Use **Undo** to restore the previous effect. The other placements keep their own Ink settings.

### Light trails

1. Open **New diagram → Studio examples → Light trails**. For a larger Stage, choose **Window → Layout sets → Animation → Apply layout**.
2. Choose **Preview Stage → Play**. Two lights follow the curves on the dial. Drag the green **Light pen** across the grid, then drag the pink **Eraser** across part of your drawing.
3. At frame 360 the automatic pattern is complete. Score waits while you draw. Pause and choose **Verify replay** to check that the same moves produce the same result.
4. Choose **Stop run**, select **Aurora** in **Stage sprite** and clear **Trails**. Play again. Aurora moves without leaving a line. The other light still draws.

### Signal yard

Choose **Preview Stage → Play**. Two signals rise as the train approaches, then return to horizontal after it passes. Each signal has its own rotation keys in Score. Both use the same **Signal arm** in Cast.

1. In Score, preview frame **114**. The raised arms meet their masts at the round brass pins.
2. Select **Signal arm** in Cast. Choose the crosshair **Edit registration point**. The point at **X 20, Y 20** is the center of the pin in the 200 × 40 image. The smaller arm uses the same source pixel.
3. Choose **Reset registration point to center** and preview the same frame again. Both arms now turn around their centers. Choose **Undo** to restore the pins.
4. To change only the smaller arm, select **East signal**, choose **Sprite appearance → Pivot → Center**, then **Save pivot**. Choose **Use Cast registration point** to restore it.

[Paint the shared signal arm](#paint-a-shared-bitmap) to change both images at once.

[Place a third signal from a movie script](/help/visual-nerve-script/#place-a-cast-member-from-a-script) to compare a numbered runtime channel with the two saved Score channels.

### Map explorer

The two maps share the **Harbor** image in Cast. The two red dots share the **Marker** shape. Only the small dot has **Moveable** enabled.

1. Select **Mini marker** in the **Stage sprite** list. In Inspector, review **Navigate** and choose **Allow saved source**. Repeat for **Large marker** and **Follow marker**.
2. Select **Preview Stage → Play**. Drag the red dot on the small map to the lighthouse. The dot on the larger map travels twice as far. Two red ticks mark its center along the top and left edges.
3. Focus the small dot and use the arrow keys to move four pixels at a time. Try dragging beyond the harbor. **Marker bounds** keeps the dot inside the small map.
4. Choose **Pause → Verify replay**. Export the current frame as SVG or PNG, or download a Player package to try both maps offline.

Open **Follow marker** to see how one script maps two kinds of values. `map(spriteRect(dot), spriteRect(mini), spriteRect(view))` scales the whole marker from 24 to 48 pixels. Mapping its center as a point places the two ticks. To see the effect of a different scale, stop the run, resize **Large map** and play again.

### Parcel sorting

Two sprites share the **Parcel** Cast member. Both spans have [Moveable](/help/presentations/#let-viewers-drag-a-sprite) turned on. Only the bottom parcel has a script.

1. Choose **Rail parcel** in the Stage sprite selector. In Inspector, review **Confirm delivery** and choose **Allow saved source**. Select **Preview Stage → Play**.
2. Drag the top parcel by one corner. It follows the pointer without snapping its center to your hand. Try leaving it between the two belts.
3. Drag the lower parcel toward the green dock. Its center stays on the rail. Drop it in the dock to stamp the parcel and lock it. The upper parcel still moves freely.
4. Choose **Pause → Verify replay**, then **Reset** to put both parcels back.

To make only the lower copy move, stop the run, select the **Free parcel** span in Score and clear **Moveable**. [How to limit a drag and lock on release](/help/visual-nerve-script/#drag-a-card-and-lock-it-on-release)

### Score handoff

Choose **Window → Code**, set **Code scope** to **Movie** and select **Hold the sun** under **Saved Behavior**. Choose **Review saved source**, then **Allow saved source**. Select **Preview Stage → Play** and watch the green dot below the hills.

1. At **HOLD** (frame 30), click the sun. The script runs `puppetSprite 1, true` to hold the sun in place. The dot keeps moving on channel 2, even across the gap in the sun's channel.
2. At **RELEASE** (frame 90), click the sun again. With `puppetSprite 1, false`, the sun jumps to its current position in the second span and follows the rest of the curve.
3. At **AGAIN**, click once more to repeat. You can also press **Enter** with Stage focused at each stop. The run lasts one minute, including time spent waiting for input. Choose **Reset** and **Play** to start a fresh run.

Try **Pause → Verify replay** before releasing the sun. Export an SVG or PNG to capture the held pose, then choose **Play** to continue. **Reset** clears the hold. To see the original animation, choose **Stop run** and scrub the Score to frame 60. The sun has no span at frames 46–74, so only the orbit dots show its path there.

### Pinwheels

Choose **Window → Code**, set **Code scope** to **Movie** and choose **Breeze** under **Saved Behavior**. Review the script, choose **Allow saved source**, then **Preview Stage → Play**. The Stage starts empty. A single movie script places 17 sprites from 11 Cast members.

1. Click the left wheel to stop it. The right wheel keeps turning.
2. Choose **Remove right** and **Add right wheel**. Only the right wheel restarts.
3. Pause and open **Score → Script channels**. Channels 11 and 21 use the same **Blue vane** in Cast. Each has its own size, position, angle and click target.
4. Choose **Verify replay**. The left wheel should still be stopped. **Reset** clears all 17 placements. The original artwork stays in Cast.

To try this in your own movie, give a Cast shape the unique name **Coin**. You can reuse the original of a shape you drew on Stage. In **Cast → New movie script**, name your script and enter the following.

```text
on startMovie
  place sprite 1 from member "Coin" at 40, 60 size 72, 72
  place sprite 2 from member "Coin" at 180, 60 size 48, 48
  set angle of sprite 2 to 30
end
```

Choose **Save and attach → Review saved source → Allow saved source**, select **Enabled** and play the movie. Script channels last for the run. Any sprite already placed on Stage keeps its own saved Score span. [Respond to a click in a Cast script](/help/visual-nerve-script/#place-a-cast-member-from-a-script)

### Launch clock

1. Choose **Window → Layout sets → Movie scripting → Apply layout**. In **Code**, review **Flight control** and choose **Allow saved source**.
2. Select **Preview Stage** and press **Play**. The rocket lifts off after eight seconds. Click **Launch now** to skip the wait. Click **Restart** during flight or after the display reads **In orbit** to launch again.
3. Choose **Pause → Verify replay** during the countdown. Both the clock and the rocket should keep their positions. Resume playback and open **Window → Behavior diagnostics → Timers**. At lift-off, **Ignition** disappears and **Display** switches from **countdown** every 100 ms to **climb** every 40 ms.

**Try an edit.** Stop playback, open **Edit source** in **Code** and change the initial value of `delayMs` from `8000` to `12000`. Save, review the updated source and play it again. The display starts at **T − 12**. It reads the remaining time on **Ignition**. To see the same idea with two movie scripts, [watch a timer from a second script](/help/visual-nerve-script/#watch-a-timer-from-a-second-script).

The mountains, sun and launch pad have saved Score spans. The script places the rocket, clock and button from Cast during playback. Open **Script channels** in Score to see the moving parts.

### Constellation

1. Choose **Window → Layout sets → Movie scripting → Apply layout**. In **Code**, review **Starlight** and choose **Allow saved source**.
2. Choose **Preview Stage → Play**. Press in the sky to place a star. Release to light it. Each new star connects to the last one. After the sixth star, more clicks leave the picture intact.
3. Press **R** with Stage focused or click **Restart**. Try a new shape, then choose **Pause → Verify replay**.

Open **Score → Script channels** to find the counter, hint and restart control. The movie script places all three from Cast in `on startMovie`. The sky and title keep their saved Score spans. The script draws each star and line during playback, so you can clear the drawing without changing the saved sprites.

**Try an edit.** Stop playback and open **Edit source**. Find the line that draws a link and replace `#70dee0` with `#ff90b8`. Save, review the script again and draw two stars to see the pink line. [How to switch primary handlers during playback](/help/visual-nerve-script/#switch-primary-handlers-during-playback)

### Pixel arcade

Try a movie with two robots drawn by a script. They have no saved sprite spans. **Cast** holds the city, the caption and the **Pulse twins** movie script. The script creates the robot artwork each time you press Play.

1. Choose **Window → Layout sets**, select **Movie scripting** and click **Apply layout**. Stage takes the center, with Score below it and Code next to it. Switch between Code and Inspector using their tabs. **Window → Charts** brings the diagram back.
2. In **Code**, check **Movie** and **Pulse twins**. If you have an unfinished draft, Studio keeps it open. Choose **Review saved source**. Find `on startMovie`, the lines that draw Scout and the two `place sprite` commands that use it. Choose **Allow saved source**.
3. Choose **Preview Stage → Play**. Click anywhere on Stage. Both robots close their eyes and the smaller one straightens. Click again to wake them up. Pause and expand **Script channels** in Score. Channels 2 and 3 share **Scout**. Each has its own size and angle.
4. Choose **Verify replay**. The eyes and angle should match the moment you paused. Choose **Reset** to clear the script channels. The next play starts with both robots awake.

To change the eye color, edit the two small rectangles on **Visor**. Save, review the changed source and play it again. The script reads the eye pixel with `getPixel` and uses the alpha of **Mask** to copy just the face onto **Scout**. [Draw a smaller example from scratch](/help/visual-nerve-script/#draw-one-bitmap-and-place-it-twice).

### Vector wings

Open **Window → Layout sets**, choose **Movie scripting** and click **Apply layout**. In the **Code** panel, choose **Movie** and **Butterfly wings**. Review the saved source and allow it. Look for `on startMovie`, which draws one wing and places it on two channels. The left wing is turned 180°.

1. Choose **Preview Stage → Play**. The orange wings move together. The timer changes two points in the same vector every 70 milliseconds.
2. Click the right wing. The script copies the drawing to **Solo**, moves its tips and handles, then changes its gradient to blue. The orange wing keeps moving. Click the blue one to reconnect it.
3. Choose **Remove right wing**, then click the empty space. The removed wing no longer responds. Choose **Add right wing**. Pause and check **Score → Script channels**. The two sprites share **Wing** again.
4. Choose **Verify replay** and then **Reset**. The garden remains on Score. The movie creates fresh wings on the next play.

To change the background, double-click **Fireflies** in Cast and move a star with V. To change the wings, edit **Butterfly wings** in Code. [Draw a smaller wing from a movie script](/help/visual-nerve-script/#draw-a-vector-in-a-movie-script).

### Scripted sunrise

Choose **Window → Code** and set **Code scope** to **Movie**. Under **Saved Behavior**, choose **First light**. Review the source and choose **Allow saved source**. Select **Preview Stage → Play**. The movie draws the whole scene on an empty Stage. Click the sky or drag the sun. Its reflection follows along the water. Pause and choose **Export Stage** to save the current frame as SVG or PNG.

To write your own opening, create **Blank Studio**. Click **New movie script** in the Cast header, enter a name and replace the starter with this script.

```text
on startMovie
  draw ellipse "Sun" at 40, 30 size 90, 90 color "#ff6d35"
end
```

Choose **Save and attach → Review saved source → Allow saved source**. Select **Enabled**, then **Preview Stage → Play**. To edit the saved script, expand **Behaviors** in Cast. Drawings appear above sprites during playback. **Reset** clears them. To create a sprite with its own Score span, draw with the Stage tools. [Move and erase drawings in a script](/help/visual-nerve-script/#draw-on-stage-when-the-movie-starts)

### Night mix

Mix two instruments on an editable reel-to-reel player. The eight-second bass and bell loops are generated locally when you create the example. Headphones make it easier to follow each part.

1. Choose **New diagram → Studio examples → Night mix**. In **Cast → Behaviors**, open **Tape start** in Code. Review the saved source and allow it. Open **Mix** in Inspector, review it and allow it too.
2. Choose **Preview Stage → Play**. The bass starts on the left and the bells on the right. The reels turn while Score holds the first frame.
3. Try **Bass**, then **Bells**. Each button blends the tracks over two seconds. Press **Both** and immediately press **Swap**. The instruments switch sides when the fade finishes.
4. Choose **Fade out**. When the sound goes quiet, the reels keep moving. **Fade in** restores both tracks. Pause the run and choose **Verify replay**.

Open **Tape start** to see how `on startMovie` places the two reel sprites from the same Cast member. The timer rotates each one. The six buttons share **Mix**. Select a button in Inspector and look at the **choice** parameter. Try [changing the fade duration](/help/visual-nerve-script/#pan-and-fade-a-sound) in **Mix**, then review the saved edit and start a new run.

**Loop just two seconds.** Stop the run. In **Tape start**, replace `play sound 2 member "Bells"` with `play sound 2 member "Bells" from 2000 ms to 4000 ms`. Leave the two loop settings on. Save, review and allow the edit. Start a new run. Listen for the bell pattern to repeat four times over one eight-second bass phrase. [Queue two sections of one recording](/help/visual-nerve-script/#play-part-of-a-recording).

### Color keys

Play an A major arpeggio with four Cast sounds. A single movie script draws the keyboard and places the **Now playing** text sprite.

1. Choose **New diagram → Studio examples → Color keys**. In **Cast → Behaviors**, open **Play keys** in Code. Review the saved source and choose **Allow saved source**.
2. Choose **Preview Stage → Play**. Watch the colored dots as A4, C♯5, E5 and A5 play in order. The note and file format appear above the keyboard.
3. Click a colored dot or press **Tab** until Stage has focus, then press **1–4**. Your note takes over the sound channel. The Score stays on the first frame while the sounds play.
4. Stop the run. In `on startMovie`, swap the last two `queue sound` lines. Save, review and allow the change. Play again to hear the new order.

To play it outside Studio, choose **Window → Export Player package**, review the package and download it. In Player, open **Behavior sources → Play keys · v4**, review the code and choose **Allow Play keys**. Choose **Play**. Wait for **Ready to play**, then try a colored dot or a number key.

Open any of the four audio members in Cast. Its cue at zero milliseconds names the note and format. The `on cuePassed` handler uses that name to light the key. If you rename a cue, update the matching comparison in the script.

### Coast postcards

Use a single Cast script to switch between two scenes. Each button carries its own destination.

1. Choose **New diagram → Studio examples → Coast postcards**. In **Window → Code**, select **Cast** and **Visit headland**. Pick **Turn card** under **Saved Behavior**. Review the source and choose **Allow saved source**.
2. Compare **Score marker · target** for **Visit headland** and **Visit harbour**. They point to **Headland** and **Harbour** respectively. Both markers are at frame 0 in their own scenes.
3. Choose **Preview Stage → Play**. Press **Visit headland** and release outside the button. The harbour stays in view. Click or tap the button to see the lighthouse at dusk. Use **Visit harbour** to come back. Tab to either button and use Enter or Space to navigate with the keyboard.
4. Pause and choose **Verify replay**. In **Window → Behavior diagnostics**, look for the handled `castPointer` release and the marker it requested.

[Write your own release handler](/help/visual-nerve-script/#jump-to-a-marker-on-release). To try it on just one placement, open **Script** on its Score span and use `on spritePointer`.

### Print desk

On first use, freeform Studio examples without diagram nodes give Stage the main canvas. Your saved workspace layout takes priority. Choose **Window → Charts** to bring the diagram back.

Select **HTML proof** on Stage. Review and allow **Print controls** in Inspector. The other proof uses the same script. In **Window → Code**, select **Movie** and review and allow **Masthead**. Choose **Preview Stage → Play**. Click the HTML proof, replace *quiet* in Draft with *busy* and click the RTF proof. Compare the styles and the linked word in both versions. Activate either proof again to update just that one. Try **Pause → Verify replay** and **Reset**.

Stop the run. In Cast, choose **Draft → Edit content → Text file…** to export or replace the draft as HTML or RTF. [Copy a formatted headline](/help/visual-nerve-script/#copy-a-formatted-headline)

### Proof sheet

Select **Draft** on Stage. In Inspector, review **Proof controls** and choose **Allow saved source**. Choose **Preview Stage → Play**. Replace the first title, then click the second. Both start from **Title** in Cast and keep separate edits and selections. **Enter** locks the current title. **Shift+Enter** locks both. Click a locked title to reopen it. Pause and choose **Verify replay**. **Reset** restores both titles and their initial settings. [Read the script](/help/visual-nerve-script/#reopen-a-locked-title)

Stop the run. Select **Proof** and change **Playback editing** from **Read-only** to **Use Cast**. Play again. Both copies now accept typing. **Editable** forces editing for that sprite. The position lock is independent. Changing **Editable during playback** in Cast replaces the saved overrides for all placements of that text. Changes to the text or style keep the overrides.

### Headline editor

Select **Headline** in Inspector, review **Swap word** and allow the saved source. Choose **Preview Stage → Play**. The word *quiet* is selected. Press Enter to swap it for *bright*, then type another word. The replacement keeps the italic orange lettering. The final word stays green. Pause and choose **Verify replay**. **Reset** brings back the original. [Read the selection script](/help/visual-nerve-script/#select-and-replace-a-word)

### Network redundancy

Choose **Explain → Preview saved step** to start with both routes open. Use the next-step arrow to switch to the reserve and try a full outage. **Experiment results** shows the latest route and delivery counts as you make changes. Choose **Restart Explain** to return to the first step with the original load and both routes open. Include the steps and their controls when you [review a Player package](/help/presentations/#share-a-studio-presentation-with-player).

Open **Explore** and select **Play**. The abstract model offers one item per second at the start and sends each new item to the first open route. Turn off **Primary route** and look for **Last route: Reserve route** in the readout. Turn off the reserve too and watch **Failed deliveries** increase. Open either route to resume new deliveries. Change **Offered load** to test a different input rate. **Reset** clears the run, restores the original routes and input rate, and discards any Explore edits you have yet to apply.

Select **Pause**, then **Verify replay** to reproduce the current point using the recorded route and load changes. After verification, **Play** continues from that point.

If another tab restores the project from a backup, Explore shows the saved controls and their initial values. Studio clears unapplied values, control edits and removal confirmations. Choose **Play** again to start the restored project.

Open **Edit Explore controls** in Inspector to change what an audience can adjust. If a save fails, leave the form open and choose **Save control** again. The removal confirmation stays open after a failed write. If another tab changed the saved control, cancel your older edit or close the removal confirmation and review the current control.

If you share a route control, the readout can also show traffic using another connection from the same source. A connection without its own control is shown by the names of its endpoints.

### Bouncing ball

Select **Ball** and open **Sprite Behaviors** in Inspector. Select **Floor contact**, choose **Review saved source**, then **Allow saved source**. Play the example in Score. The ball falls under gravity of 9.81 m/s². Its mass is 1 kg and its restitution is 0.75. Its first floor contact changes its color, increments **Hits** and releases the Score wait. **Reset** restores the ball's pose and the counter.

To draw another ball, stop the run, select **Draw circle** in Stage and draw above the floor. Choose **Enable physics** in Inspector. Try **Mass (kg)** 2.5 and **Restitution (bounce)** 0.8. The saved floor is a static body. Play to compare the bounces. When you pause, both the model and Score stop. **Hold Score** keeps the physics running while Score is held.

### Mass and impulse

Select **Light ball** on Stage. Open **Sprite Behaviors** in Inspector, select **Same impulse**, then choose **Review saved source** and **Allow saved source**. Select **Play** in Score. Both balls receive 4 N·s to the right in a world with zero gravity and damping. **Physics values** shows 4.00 m/s for the 1 kg ball and 1.00 m/s for the 4 kg ball. Choose **Reset** to return both balls to rest. To compare a different mass, choose **Stop run**, edit **Mass (kg)** in Inspector, and play again.

## From a sketch to an interactive explanation

1. Create a **Whiteboard walkthrough**. In Charts, open **Connect nodes**, choose **Review** in **From** and **Intake** in **To**, then choose **Connect**. The new arrow documents work returning for clarification.
2. Open **Window → Cast**. Use the picture icon with a plus (**Add image**) to import your own PNG, JPEG or WebP sketch. Open **Window → Score** and choose **Create Score**. Select the new image in Cast and choose **Place at Score frame** with the playhead at frame `0`. The picture is now a sprite on a timed channel.
3. In **Score controls → Markers and cues**, add a marker named `Review step` at frame `24`. Add a **Wait for signal** cue at the same frame and enter `continue-review` as its signal. This keeps the example at the review frame until you continue or reset.
4. Select the imported picture from **Stage sprite**. In the **Keyframes** section of Inspector, choose **Opacity** under **Animated property**. Add offset `24` with opacity `0.6`. Use **Preview frame** `24` and **Preview** to check the dimmed sketch. Choose **Return to live Score** before testing the interaction.
5. In **Sprite Behaviors → Activation preset**, choose `Review step` under **Activation marker** and select **Add marker activation Behavior**. Choose **Review saved source** and **Allow saved source**, then enable the attachment. Select **Preview Stage** and activate the picture. Score jumps to frame `24` and the picture dims. Use the paper-plane icon on the wait row to send the signal, or choose **Reset** to start again.
6. To include the diagram in the explanation, open **Explain** and select the plus icon (**Add step**). In the step settings, write a title and instructions, select `Review step` as the **Score marker**, and choose **Intake**, **Review** and their link under **Chart objects**. Choose **Save step**.
7. Open **Window → Export Player package**, select the scene and your saved Explain step, and choose **Review package**. Choose **Open audience preview** to open the reviewed package in a separate Player tab. Open **Behavior sources** in Player and review and allow the included source for that session. Try the picture in **Free play** and choose **Explain** to see the saved step. Back in the editor, choose **Download Player package** to save the reviewed ZIP. [Player and publication guide](/help/presentations/)

Use the up and down arrows in Explain to reorder saved steps and the play icon (**Preview saved step**) to try the selected step. In a Player package, use the previous and next icons to move through the published steps. If another tab restores the project from a backup, Explain shows the saved steps from that backup and clears pending edits and removal confirmations.

If a step fails to save, choose **Save step** again with your draft still open. After a failed move, the circular arrow (**Retry step move**) uses the original neighboring step. If another tab changed the order, discard the move and pick a new one. The removal confirmation stays open after a failed write. Review the saved step again if another tab changed it.

To compare a fresh playthrough with the current one, pause it and choose **Verify replay**. Use **Reset** to return to the captured starting state. After editing a saved project, use **Stop run** and **Play** to start with the new revision. Scrubbing **Preview frame** lets you inspect the picture and animation while retaining the live run position.

When Score shows **Ready**, choose a **Score marker** or **Scene start** before pressing **Play** to change where the run starts. After **Pause**, **Play** continues from the paused position.

After **Completed**, press **Play** to replay the same run from its original opening. Choose **Reset** first to select a different opening, or **Stop run** to use the latest saved project.

Score, Stage playback and Explore show **Resetting…** while Studio rebuilds the run. Wait for Score to show **Ready** before pressing **Play** again. Start playback and pause it to verify the new run. To end the run during that wait, use **Stop run** in Score or **Stop Explore**.

Continue with [Studio recipes](/help/studio-recipes/) or the [Language Reference](/help/visual-nerve-script/#studio-events).

## Move an editable Studio project

Choose **Export → JSON** to save an editable project file with its Cast originals, sprites, Score and Behaviors. In another Studio workspace, choose **Import** and select that file. Open **Review saved source** in the imported project before you allow a Behavior to run. The local API reference describes the same project transfer under **Studio**.

An imported Explain step or Explore control can still report a missing Chart node or connection. Edit the step or control to choose its new target.
