---
title: "Studio recipes for Score, Behaviors and physics"
summary: "Run a countdown, handle clicks, hold and loop Score, bind a queue readout and bounce a drawn ball."
weight: 3
---

These recipes use Studio project format 1. Start with a separate copy of the named example under **New diagram → Template collection → Studio examples**. Find workspace setup in the [Studio template guide](/help/studio-templates/). The Score and Inspector recipes use saved project settings. The code blocks require a Studio host that supports Visual Nerve Script version 4. A compatible [standalone Player](/help/presentations/) can play a reviewed package containing the relevant scene and attachments. Use Studio for the authoring steps. [Language versions and host support](/help/visual-nerve-script/#language-versions-and-host-support)

Play, Pause and Reset use the triangle, pause bars and circular arrow in Stage, Score and Explore. Hover over an icon for its label. Use Tab to move to a control and Enter to activate it.

In Studio's mode controls, the eye opens **Preview interactions** for Charts. In Score, the flag goes to the selected marker and the back arrow returns to the live playhead after previewing a frame.

## Count down on Stage

1. Open a copy of **Countdown** and show **Stage** and **Score** from the **Window** menu.
2. Choose **Play**. The scene uses 30 frames per second at normal tempo. Frames **30**, **60**, **90** and **120** show **3**, **2**, **1** and **Go!**, respectively. The **Countdown card** remains present throughout.
3. Choose **Pause**, enter `60` in **Preview frame** and choose **Preview**. Stage shows **2** at the inspected frame. Choose **Return to live Score** to return to the paused playhead.
4. Preview frame `60` again, then choose **Start from preview** and **Start new run**. Score starts at frame 60 and the simulation clock starts at zero. **Reset** returns to the start of this capture. With a run open, preview uses its captured scenes and frame ranges. To start from preview after a scene edit, stop the run and preview a frame in the saved Score.

If another tab restores a workspace backup, choose a frame again before using **Start from preview**. Score clears the old preview and closes the start dialog.

The numbers and card motion are authored illustrations. They describe the sequence you saved. For comparison, the [queue binding](#bind-a-sprite-to-a-model-value) below updates from values produced by a simulation. [Animate a sprite in Studio](/help/presentations/#animate-a-sprite-in-studio)

## Change state on click

Open a **Whiteboard walkthrough** copy. Open **Window → Score**, choose **Create Score**, then save a **Scene length in frames** of `600` under **Scene settings** to give yourself time for both activations. Select **Checkout sketch** from **Stage sprite** in Inspector. In **Sprite Behaviors**, choose the **New Behavior** icon (a document with a plus), name it `Toggle dimming`, paste the source and choose **Save source**. Select the saved Behavior, choose **Review saved source** and **Allow saved source**, then choose the chain-link icon (**Attach Behavior**). Check **Enabled** if needed.

<!-- vn-studio-script: toggle-dimming v4 -->
```text
property dimmed as boolean = false
on spriteActivated
  if dimmed then
    set dimmed to false
    set opacity of sprite to 100
  else
    set dimmed to true
    set opacity of sprite to 40
  end if
end
```

Choose **Preview Stage**. Click the sketch, tap it or focus **Activate Checkout sketch** and press Enter. It changes to 40% opacity on the first activation and returns to 100% on the next. **Reset** clears the run's `dimmed` state. If editing the source or attachment, use **Stop run** before starting again. [Stage events](/help/visual-nerve-script/#studio-events)

## Highlight an active sprite

Open **Script** on a sprite in Stage or Score, then choose **New Behavior**. Enter the following source, choose **Save and attach**, and review and enable the new attachment.

<!-- vn-studio-script: highlight-sprite v4 -->
```text
on spriteActivated
  highlight sprite with "#e59a28" for 1500 ticks
end
```

In **Preview Stage** or Player, activate the sprite to see the outline for half a second of simulation time. Its color, opacity, and animation continue to come from their existing sources. Global Pause freezes the highlight and Hold Score lets it expire while the Score playhead waits. [Language Reference](/help/visual-nerve-script/)

## Reuse a parameterized sprite Behavior

Create a fresh **Whiteboard walkthrough** copy and use **Draw rectangle** in Stage to add a second sprite. On **Checkout sketch**, use **New Behavior** to save this source as `Set opacity on click`. Review and attach it as above. Attach the same **Saved Behavior** to the new rectangle in its **Sprite Behaviors** panel.

<!-- vn-studio-script: instance-opacity v4 -->
```text
parameter amount as number = 40
on spriteActivated
  set opacity of sprite to amount
end
```

Set **Parameter amount** to `25` for the sketch and `70` for the rectangle. Enable both attachments and use **Preview Stage** to activate each sprite. They take on 25% and 70% opacity independently. **Reset** clears the run's opacity changes and keeps the saved parameters. The script uses whole percentages. Inspector's authored opacity and binding outputs use a 0–1 scale. [Studio properties and sources](/help/visual-nerve-script/#studio-property-ownership)

## Hold Score until a queue condition

1. Open a copy of **Checkout queue**. In Score choose **Score scenario → Rush hour** and choose **Play**. The saved frame 0 cue waits for `rush`. When the Work queue crosses above 20 waiting items, the model supplies `rush` and Score jumps to frame **30**. Stage shows **Rush hour**.
2. The frame 30 cue waits for `normal`. Follow **Queue length** on Work as the worker serves items. Score holds at frame 30 while the queue drains. Once the queue drops below 10, Score jumps back to frame **0** and Stage shows **Normal day**.
3. Try **Hold Score** while a run is playing. It holds automatic frame advancement while the model continues. Explicit jumps and matching signals can still move the playhead. Choose **Resume Score** to lift the manual hold. **Pause** freezes the whole run at a boundary, including the model and physics. Use **Reset** to repeat the captured scenario or **Stop run** to choose a different one.

To visit an adjacent frame immediately during a pause, choose **Step backward** or **Step forward** before queuing any commands. The frame's cues and scripts run, even when you step back. Use **Preview frame** for inspection without triggering events. [Loop selected frames and adjust master volume](/help/presentations/#step-through-a-movie-and-loop-selected-frames)

After pausing a running Score, use **Hold Score on Play**, **Resume Score on Play**, **Next frame on Play** or **Go to marker on Play** to queue the action. If Score is waiting, the paper-plane icon beside the wait queues its signal. Score shows the number of queued inputs. The wait and both clocks stay where they are until you choose **Play**. **Reset** clears the queue, including earlier clicks on Stage or Charts that were waiting to run. Wait for **Ready** before changing Explore values, activating a Stage or Chart object, or moving to a Continue step in Explain. **Stop run** ends playback and clears queued Stage and Charts clicks and Explore changes.

The queue and thresholds use waiting items, with one additional item already being served when the rush begins. The example uses a deterministic burst of 24 arrivals and one worker. **Preview frame** inspects authored content at a chosen frame. **Verify replay** runs the captured inputs through the same scheduler and compares the run at its current boundary. [Score, model time and replay](/help/visual-nerve-script/#studio-clocks-and-replay)

## Jump to a marker and loop

1. Open a copy of **Countdown**. In **Score controls → Markers and cues**, set **Marker name** to `Start countdown`, set **Marker frame** to `30` and choose **Add marker**.
2. On the **Countdown card** in Inspector, open **Sprite Behaviors → Activation preset**. Select **Start countdown** under **Activation marker** and choose **Add marker activation Behavior**. Review and allow the saved source and check **Enabled**. The preset supplies the selected marker to this source as a parameter.

<!-- vn-studio-script: marker-activation v4 -->
```text
parameter target as text

on spriteActivated
  go to marker target
end
```

3. Choose **Preview Stage** and activate **Countdown card**. The playhead goes to frame **30**. From Score you can also select **Start countdown** in **Score marker** and choose **Go to marker**.
4. Choose **Stop run**. Under **Scene settings** set **Scene length in frames** to `300`, then choose **Save scene** so a run has time for several jumps. Add a cue in **Markers and cues** at frame `120`, choose **Loop to marker** as **Cue action**, choose **Start countdown** as **Cue destination**, and select **Add cue**. Start a new run. Score revisits frame 30 whenever it reaches frame 120, so **3**, **2** and **1** repeat during the run. To restore the original countdown, stop the run, remove the loop cue, save a scene length of `150` and play again.

Choose an earlier, different frame to make a repeat take time. A cue chain that keeps jumping within one boundary hits the Score hop limit. [Read and recover from diagnostics](/help/visual-nerve-script/#studio-diagnostics-and-recovery)

In **Markers and cues**, use the pencil to edit a saved marker or cue and the trash can to remove it. During playback or pause, **Score marker** shows the names and frames captured when that run started. Stop the run and choose **Play** to use edits and new markers.

If you move the opening marker or change which scene comes first, **Reset** returns the run to **Ready** with **Captured start** selected. Choose the saved marker or **Scene start** before pressing **Play** to use the new opening with the same starting conditions.

Removing the last saved scene leaves the current run's Score controls available. **Reset** returns to the captured opening and **Play** uses the captured scenes. Choose **Stop run** to end that run. **Create Score** adds a scene to the saved project for a new run.

## Bind a sprite to a model value

1. Open a copy of **Checkout queue**. Add a rectangle on Stage, select it and choose **Property bindings → Add binding** in Inspector.
2. Set **Source value** to **Work · Queue length** and **Target property** to **Opacity**. Set **Source minimum** to `0`, **Source maximum** to `24`, **Output from** to `0.25` and **Output to** to `1`. Choose **Save binding**.
3. Choose **Rush hour** and **Play**. Watch **Current source value**, **Current output** and the **Binding** source under **Rendered properties**. At 12 waiting items the opacity is **62.5%**. When the queue is empty it is **25%**.

Pause and preview a different Score frame. The binding still reads the paused model's published value. Choose **Return to live Score** to resume inspection. Choose **Stop run** before using the pencil icon to change the range for the next run. To restore the ordinary property sources, use the trash icon on the saved opacity binding in **Property bindings**. Use a sprite with no opacity track for this recipe. [Studio properties and sources](/help/visual-nerve-script/#studio-property-ownership)

If a write fails, the editor keeps the form or saved binding available. Use **Save binding** again for an edit, or the retry icon for a removal. If another tab changes that binding in the meantime, dismiss the pending change and review the current values.

## Physics for drawn objects

1. Start with a blank diagram. Open **Stage** and **Inspector** from **Window**. Use **Draw circle** to draw a ball. Choose **Enable physics** in Inspector. Use **Dynamic** under **Body type** and **Circle** under **Collider shape**. Set **Mass (kg)** to `2.5` and **Restitution (bounce)** to `0.8`.
2. Use **Draw rectangle** to draw a floor under the ball. Enable physics and use a **Static** body and **Rectangle** collider. Leave space between the ball and floor. Choose **Show collider** to inspect the shape used for contact. **Fit Stage** includes the shown outline, including bodies without sprites and bodies outside the presentation frame.
3. In **Window → Score**, choose **Create Score** if needed and choose **Play**. The ball falls, makes contact and bounces. With **Hold Score**, the ball keeps moving. **Pause** freezes it and **Reset** returns it to its starting pose. Choose **Stop run** before editing. Set the ball's restitution to `0` and play again to compare.

**Dynamic** bodies respond to gravity, forces and collisions. A **Static** body gives the world a fixed surface. A **Kinematic** body follows its set velocity, useful for a moving platform. The collider is the circle or rectangle that participates in contact. World **gravity** is an acceleration in m/s². **Mass** changes how a dynamic body responds to a force or impulse. **Restitution** controls how bouncy a collision is. **Friction** resists sliding along contacts, and **damping** slows motion or spin over time. **Apply force** applies newtons for one simulation step. **Apply impulse** applies a change in momentum in newton-seconds at a step boundary. Try **Window → Physics examples → Open mass and impulse example** for the same 4 N·s impulse on bodies of 1 kg and 4 kg. Approve **Same impulse** and play to see 4 m/s and 1 m/s, respectively.

While Studio is playing, drag a dynamic sprite by its impulse handle and release to give it one push. Pausing, moving to another scene or leaving the sprite's current Score span cancels the gesture. Start a new drag to apply an impulse after playback resumes.

Enter a physics value and press **Enter** or leave the field to save it. If the save fails, use the retry icon or press **Enter** in the field again. Use the discard icon or **Escape** in the field to load the currently saved value. A body type, collider shape, preset or sensor change can also be retried from Inspector after a save fails.

**Reset** clears physics commands waiting in Inspector. Once Score shows **Ready**, you can send a new command for the next playthrough.

In Inspector, open **Physics world** and choose a **Physics body** to see its collider and live values. If you choose **Remove saved body** during playback, the body remains available under **Current run only** until that run ends. You can still add or remove it within the run. Retarget any attached Behavior command or event comparison that points to the saved body or collider before removing the body, or detach the Behavior.

To share one body across two sprites, select the second sprite and select the first sprite's body under **Linked physics body** in Inspector. Each sprite keeps its own position relative to the body, and both follow the body's motion. Choose **No body** to release that sprite's link and keep the body in the world.

**Enable physics** and **Linked physics body** apply after the save completes. If saving fails, use the retry icon or discard the draft. If another tab changed the link, choose a body again from the saved sprite.

### Compare starting bodies

In **Inspector → Physics world**, choose the plus icon (**Add physics scenario**), enter a name and check the bodies that should start active. An empty selection starts with all bodies absent. Save, then choose the new **Physics scenario** in Score and press **Play**. **Reset** restores that run's starting set. To start a different scenario in Studio, choose **Stop run** and change the selector. **All bodies** starts the complete saved world.

Use the pencil icon to edit the saved scenario and the trash icon to remove it. If saving fails, the name and selected bodies stay in the draft. Press **Save physics scenario** to try again, or **Escape** to discard it. If a starting body was removed while you were creating a scenario, clear its **Removed body** checkbox to save the remaining selection. If another tab saves changes to the same scenario or restores the project from a backup, reopen the saved scenario before editing.

When you export a Player package, choose **Start physics scenario** and select **Additional physics scenarios** for the audience. Review the included bodies and variants before sharing. Viewers can switch variants in **Free play** and reset from their own Player.

In **Explain**, choose a Score marker and **Reset to scenario** to start a fresh run at that step. Under **Physics scenario**, choose a saved variant, **All bodies** or **Use playback selection**. **Continue current run** goes to the marker in the same run and keeps the world's current bodies. An exported Explain step includes the variant it needs.

Choose **Stop run** to end the current Studio run. When Explain stays open, **Play** starts the selected step again with its saved settings. **Restart Explain** goes back to the first step.

### Add and remove a body with a Behavior

Open **Window → Physics examples → Open add and remove body example**. Select **Toggle ball** and review and allow its **Toggle ball membership** Behavior. Choose **Preview Stage** and **Play**, then activate **Toggle ball**. The first activation removes the ball at a physics step boundary. Activate it again to restore the ball to its captured starting position. **Reset** restores the ball and the Behavior state. The live world uses zero gravity. To share the same controls in Player, export with **Include saved model Behaviors** and review the script in the audience preview.

### Count and color the first floor contact

Open a separate **Bouncing ball** example. Its **Ball** has the **Floor contact** Behavior attached. Review and allow it. The example's collision filters pair the ball with the floor. The frame 0 Score cue waits for `floor-hit` and has **After the bounce** at frame 24 as its destination.

<!-- vn-studio-script: floor-contact v4 -->
```text
property hits as number = 0
on spriteContactBegin
  set hits to hits + 1
  set color of sprite to "#e05d32"
  if hits == 1 then
    signal score "floor-hit"
  end if
end
```

Choose **Play**. **Physics values** shows **Hits 1** at the first floor contact. The ball becomes orange and Score advances to **After the bounce** while the physics run continues. Later contacts still count. **Reset** restores the pose, the hit counter, and the wait at the start of the next playthrough. [Studio contact events and actions](/help/visual-nerve-script/#studio-events)
