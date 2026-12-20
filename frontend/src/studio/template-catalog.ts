export interface StudioTemplateInfo {
  key: StudioTemplateKey;
  name: string;
  type: 'blank' | 'freeform' | 'flowchart' | 'process-simulator';
  nodes: number;
  summary: string;
  assumptions: string;
  steps: readonly string[];
  result: string;
  edit: string;
}

export type StudioTemplateKey =
  | 'studio-blank'
  | 'studio-whiteboard'
  | 'studio-queue'
  | 'studio-countdown'
  | 'studio-quiz'
  | 'studio-slider'
  | 'studio-fields'
  | 'studio-headline'
  | 'studio-proof'
  | 'studio-print-desk'
  | 'studio-postcards'
  | 'studio-night-mix'
  | 'studio-keyboard'
  | 'studio-sunrise'
  | 'studio-pinwheels'
  | 'studio-launch-clock'
  | 'studio-constellation'
  | 'studio-pixel-arcade'
  | 'studio-vector-wings'
  | 'studio-handoff'
  | 'studio-moveable'
  | 'studio-minimap'
  | 'studio-matte'
  | 'studio-semaphore'
  | 'studio-orbit-lights'
  | 'studio-light-trails'
  | 'studio-redundancy'
  | 'studio-bouncing-ball'
  | 'studio-mass-and-impulse';

export const studioTemplates: readonly StudioTemplateInfo[] = [
  {
    key: 'studio-blank',
    name: 'Blank Studio',
    type: 'blank',
    nodes: 0,
    summary: 'Start with Stage, Cast and Score ready for your artwork.',
    assumptions: 'Scene 1 is 120 frames long. The 1280 × 720 Stage frame is transparent.',
    steps: [
      'Choose Rectangle or Circle in the Stage tools and drag on the Stage.',
      'Select the new span in Score to change when the sprite appears.',
    ],
    result: 'The artwork appears on Stage and is available to reuse from Cast.',
    edit: 'Use Stage settings to change the frame size or background.',
  },
  {
    key: 'studio-whiteboard',
    name: 'Whiteboard walkthrough',
    type: 'flowchart',
    nodes: 2,
    summary: 'Turn a sketch into two connected Charts nodes.',
    assumptions: 'The checkout sketch shows a single handoff from Intake to Review.',
    steps: [
      'Use Build to edit the cards in Charts. Open Stage from Window to see the original sketch.',
      'Move a card or connect the cards using their handles. Choose Undo to reverse the last edit.',
    ],
    result: 'Charts starts with two editable cards and one directional connection.',
    edit: 'Rename a card, change the connection, or use Cast to add your own sketch.',
  },
  {
    key: 'studio-queue',
    name: 'Checkout queue',
    type: 'process-simulator',
    nodes: 3,
    summary: 'Compare Normal day and Rush hour at one checkout.',
    assumptions:
      'One worker handles an item every 0.2 seconds. With seed 42, Normal day starts with 6 arrivals and Rush hour starts with 24.',
    steps: [
      'Choose Normal day in the Score scenario selector, then choose Play.',
      'Choose Stop run, select Rush hour, and play again. Reset repeats the current scenario.',
    ],
    result: 'The initial queue has 5 waiting on Normal day and 23 waiting during Rush hour.',
    edit: 'Change the rush threshold in Score or adjust the worker capacity in the saved model.',
  },
  {
    key: 'studio-countdown',
    name: 'Countdown',
    type: 'freeform',
    nodes: 0,
    summary: 'Animate a Stage card with keyframes and a timed reveal.',
    assumptions: 'The presentation uses one 150-frame scene at 30 frames per second.',
    steps: [
      'Scrub the Score ruler and watch the card on Stage. Return to live Score before choosing Play.',
      'Play the scene, then choose Reset to return to the start.',
    ],
    result: 'The card animates through its saved keys and Go! appears near the end.',
    edit: 'Select the card’s span in Score. Open a keyframe to change its value or easing.',
  },
  {
    key: 'studio-quiz',
    name: 'Multiplication quiz',
    type: 'flowchart',
    nodes: 0,
    summary: 'Answer 6 × 7 and compare scores with a script.',
    assumptions: 'Each round keeps up to ten answers and a sorted list of scores.',
    steps: [
      'Review and allow the scripts on Answer 42, Answer 48 and Result.',
      'Choose Preview Stage, press Play and try both answers.',
    ],
    result: '42 earns ten points and turns the bar green. 48 earns zero and turns it red.',
    edit: 'Select Result and edit the points function in Score answers to change the scoring.',
  },
  {
    key: 'studio-slider',
    name: 'Daylight slider',
    type: 'freeform',
    nodes: 0,
    summary: 'Drag a handle on Stage to raise or lower the sun.',
    assumptions: 'The handle travels along a 300 px rail while Score waits on the opening frame.',
    steps: [
      'Review and allow the scripts on Handle and Sun in Inspector.',
      'Choose Preview Stage and Play. Drag the handle or focus it and use the arrow keys.',
    ],
    result: 'The handle stops at either end. The sun turns orange as it sinks below the horizon.',
    edit: 'Change the width of Rail. The handle reads the new limits from the sprite.',
  },
  {
    key: 'studio-fields',
    name: 'Parcel label',
    type: 'freeform',
    nodes: 0,
    summary: 'Filter keystrokes and move focus between two editable text sprites.',
    assumptions: 'Each field has its own value during playback. Reset restores both empty fields.',
    steps: [
      'Review and allow Digits only on Postal code in Inspector.',
      'Choose Preview Stage and Play. Type 12A3 in Postal code, then press Tab or Enter and enter a city.',
    ],
    result: 'Postal code reads 123. City accepts letters and spaces.',
    edit: 'Edit Digits only to change the accepted characters. Use Edit content in Cast to change Tab behavior.',
  },
  {
    key: 'studio-headline',
    name: 'Headline editor',
    type: 'freeform',
    nodes: 0,
    summary: 'Select and replace a word while preserving mixed styles in one text sprite.',
    assumptions:
      'The headline starts with quiet selected. The field keeps its own text during playback.',
    steps: [
      'Review and allow Swap word on Headline in Inspector.',
      'Choose Preview Stage and Play. Press Enter twice, then type a new word.',
    ],
    result: 'Enter switches between bright and quiet. The green final word keeps its style.',
    edit: 'In Cast, edit Headline and select a word to change its size, color, weight or slant.',
  },
  {
    key: 'studio-proof',
    name: 'Proof sheet',
    type: 'freeform',
    nodes: 0,
    summary: 'Edit two copies of one Cast title. Lock one copy or both during playback.',
    assumptions: 'Draft and Proof share a Cast member. Proof starts read-only.',
    steps: [
      'Review and allow Proof controls on Draft in Inspector.',
      'Choose Preview Stage and Play. Edit Draft and press Enter. Click Proof and press Shift+Enter.',
    ],
    result: 'Enter locks one title. Shift+Enter locks both. Click a locked title to reopen it.',
    edit: 'Select Proof on Stage and change Playback editing to Use Cast to start with both titles editable.',
  },
  {
    key: 'studio-print-desk',
    name: 'Print desk',
    type: 'freeform',
    nodes: 0,
    summary: 'Copy the styles and links of a live headline into two independent proofs.',
    assumptions: 'Draft accepts text. Each proof starts read-only and waits for a click.',
    steps: [
      'Review and allow Masthead in Movie Behaviors and Print controls on HTML proof.',
      'Choose Preview Stage and Play. Click HTML proof, edit Draft and click RTF proof.',
    ],
    result:
      'The first proof keeps the earlier headline. The second gets the revised text and styles.',
    edit: 'Change the wording or links in Cast. Inspect useRTF on each proof to switch its format.',
  },
  {
    key: 'studio-postcards',
    name: 'Coast postcards',
    type: 'freeform',
    nodes: 0,
    summary: 'Turn a postcard on release with one Cast script shared by two buttons.',
    assumptions:
      'Each button supplies a different destination marker. The two still scenes share a 60-second run.',
    steps: [
      'Open Window → Code and choose Cast. Select Visit headland, then Turn card under Saved Behavior. Review and allow the script.',
      'Choose Preview Stage and Play. Release outside Visit headland, then click it. Click Visit harbour to return.',
    ],
    result: 'Releasing outside keeps the harbour in view. Releasing inside changes scenes once.',
    edit: 'Compare the target markers on the two buttons in Code. Edit a sail or the lighthouse in Cast.',
  },
  {
    key: 'studio-night-mix',
    name: 'Night mix',
    type: 'freeform',
    nodes: 0,
    summary: 'Mix bass and bells on a reel-to-reel player with six scripted buttons.',
    assumptions:
      'Two eight-second WAV loops play on separate sound channels while Score holds. Headphones make the stereo effect easier to hear.',
    steps: [
      'Open Behaviors in Cast. Review and allow Tape start and Mix.',
      'Choose Preview Stage and Play. Press Bass, then Bells. Press Both and immediately press Swap.',
    ],
    result: 'The mix changes over two seconds. The instruments switch sides when the fade ends.',
    edit: 'In Cast, edit the pan values in Tape start or the fade durations in Mix.',
  },
  {
    key: 'studio-keyboard',
    name: 'Color keys',
    type: 'freeform',
    nodes: 0,
    summary: 'Play a piano with MP3, Ogg Vorbis, Opus and FLAC notes.',
    assumptions: 'Cast holds four sounds. Score waits for 60 seconds so you can play along.',
    steps: [
      'Open Window → Code and choose Movie. Under Saved Behavior, select Play keys, then review and allow it.',
      'Choose Preview Stage and Play. Listen to the four notes. Click a dot or tab to Stage and press 1–4.',
    ],
    result:
      'The keyboard appears and plays A4, C♯5, E5 and A5. Each note lights its dot and shows its format.',
    edit: 'Open Play keys in Cast. Change a color in on startMovie, then save and review the new source.',
  },
  {
    key: 'studio-sunrise',
    name: 'Scripted sunrise',
    type: 'freeform',
    nodes: 0,
    summary: 'Draw a landscape from a single movie script in Cast.',
    assumptions: 'The Stage starts empty. The movie creates every shape when you press Play.',
    steps: [
      'Open Window → Code and choose Movie. Under Saved Behavior, select First light, then review and allow it.',
      'Choose Preview Stage and Play. Click the sky or drag the sun across the water.',
    ],
    result: 'The sun and its reflection move together. Pause to export the current frame.',
    edit: 'In Cast, open Behaviors and edit First light. Change a color in on startMovie, then save and review the new source.',
  },
  {
    key: 'studio-pinwheels',
    name: 'Pinwheels',
    type: 'freeform',
    nodes: 0,
    summary: 'Place, animate and remove sprites from shared Cast members with one movie script.',
    assumptions: 'The movie uses its own channels. Reset clears them and leaves Cast unchanged.',
    steps: [
      'Open Window → Code and choose Movie. Under Saved Behavior, select Breeze, then review and allow it.',
      'Choose Preview Stage and Play. Click either wheel to stop or restart it. Remove the right wheel and add it again.',
    ],
    result:
      'Two copies of the same blades spin independently. Open Script channels in Score to inspect them.',
    edit: 'Edit Breeze in Cast. Change the step in the timer or the size of the first wheel.',
  },
  {
    key: 'studio-launch-clock',
    name: 'Launch clock',
    type: 'freeform',
    nodes: 0,
    summary: 'Launch a rocket with two timers in a movie script.',
    assumptions:
      'The clock and rocket use script channels. Timers keep running while the Score waits.',
    steps: [
      'Open Window → Layout sets and apply Movie scripting. Review and allow Flight control in Code.',
      'Choose Preview Stage and Play. Wait eight seconds or click Launch now.',
    ],
    result: 'The display counts down. At liftoff its timer switches to moving the rocket.',
    edit: 'Change the ignition delay in Flight control, or edit the rocket artwork in Cast.',
  },
  {
    key: 'studio-constellation',
    name: 'Constellation',
    type: 'freeform',
    nodes: 0,
    summary: 'Draw six connected stars with a movie script.',
    assumptions: 'The script places three Cast members and draws on Stage while the Score waits.',
    steps: [
      'Apply the Movie scripting layout. Review and allow Starlight in Code.',
      'Choose Preview Stage and Play. Click six points in the sky. Press R or click Restart.',
    ],
    result: 'Press to place a star and release to light it. Drawing stops after the sixth star.',
    edit: 'In Starlight, change the line color or the size of the stars.',
  },
  {
    key: 'studio-pixel-arcade',
    name: 'Pixel arcade',
    type: 'freeform',
    nodes: 0,
    summary: 'Draw a pixel robot in a movie script and share its bitmap between two sprites.',
    assumptions:
      'The script creates the robots at playback. Reset clears their pixels and leaves Cast unchanged.',
    steps: [
      'Choose Window → Layout sets → Movie scripting → Apply layout. Review and allow Pulse twins in Code.',
      'Choose Preview Stage and Play. Click anywhere to put both robots to sleep. Click again to wake them up.',
    ],
    result: 'Both robots change expression together at different sizes and angles.',
    edit: 'In Pulse twins, change both eye colors on Visor. The script reads the new color from Scout with getPixel.',
  },
  {
    key: 'studio-vector-wings',
    name: 'Vector wings',
    type: 'freeform',
    nodes: 0,
    summary:
      'Draw two butterfly wings with one script. Click the right wing to change just that copy.',
    assumptions:
      'The movie draws the wings on Play. The garden and butterfly body are editable Cast originals.',
    steps: [
      'Choose Window → Layout sets → Movie scripting → Apply layout. Review and allow Butterfly wings in Code.',
      'Choose Preview Stage and Play. Click the right wing to reshape it. Click it again to reconnect it.',
    ],
    result: 'The blue wing holds its new shape while the orange wing keeps moving.',
    edit: 'In Butterfly wings, change the control points in on startMovie. Double-click Fireflies in Cast to edit the stars.',
  },
  {
    key: 'studio-handoff',
    name: 'Score handoff',
    type: 'freeform',
    nodes: 0,
    summary: 'Pin the sun while Score advances, then give control back to its keyframes.',
    assumptions: 'The sun and the clock use separate Score channels. Only the sun has a gap.',
    steps: [
      'Open Window → Code, choose Movie and select Hold the sun. Review and allow the saved source.',
      'Choose Preview Stage and Play. Click the sun at Hold, Release and Again.',
    ],
    result: 'The cursor moves while the sun stays put. Release returns the sun to its path.',
    edit: 'Scrub to frame 60 to see the gap. Edit the position or color keys in the second Sun span.',
  },
  {
    key: 'studio-moveable',
    name: 'Parcel sorting',
    type: 'freeform',
    nodes: 0,
    summary: 'Drag two copies of a parcel. One follows a rail and locks on delivery.',
    assumptions: 'Both spans use Moveable. Only the lower parcel needs a script.',
    steps: [
      'Review and allow Confirm delivery on Rail parcel.',
      'Choose Preview Stage and Play. Drag each box to the green dock.',
    ],
    result:
      'The top parcel moves freely. The bottom parcel stays on its rail and earns a check mark when delivered.',
    edit: 'Select the Free parcel span in Score. Clear Moveable to prevent dragging that copy.',
  },
  {
    key: 'studio-minimap',
    name: 'Map explorer',
    type: 'freeform',
    nodes: 0,
    summary: 'Drag a marker around the harbor and follow its twin on a larger map.',
    assumptions: 'The two maps share one Cast image. The two markers share one shape.',
    steps: [
      'Review and allow Navigate on Mini marker and Follow marker on Large marker.',
      'Choose Preview Stage and Play. Drag the red dot on the small map or use the arrow keys.',
    ],
    result: 'The large marker doubles in size. Two red ticks track its center along the map edges.',
    edit: 'Move Large map on Stage and play again. The script reads its new bounds.',
  },
  {
    key: 'studio-matte',
    name: 'Matte lab',
    type: 'freeform',
    nodes: 0,
    summary:
      'Drag a disc across a notched tile. Its color shows whether it is clear, touching or fully inside the tile.',
    assumptions:
      'Both sprites have Matte enabled. A white patch and a transparent opening form the notch.',
    steps: [
      'Review and allow Check fit on Probe.',
      'Choose Preview Stage and Play. Drag the disc right or use the arrow keys.',
    ],
    result: 'The disc turns orange at the edge and green once it fits on the tile.',
    edit: 'Choose Ink → Copy on Tile. Play again to compare the rectangular bounds with the notch.',
  },
  {
    key: 'studio-semaphore',
    name: 'Signal yard',
    type: 'freeform',
    nodes: 0,
    summary: 'Follow a train through two signals that swing around a shared hinge.',
    assumptions:
      'The two arms use the same Cast image at different sizes on separate Score channels.',
    steps: [
      'Choose Preview Stage and Play, or scrub the Score to frame 114.',
      'Select Signal arm in Cast and choose Edit registration point.',
    ],
    result: 'Each red arm rotates around its brass pin as the train passes.',
    edit: 'Reset the point to center. Restore the hinge at X 20 and Y 20 pixels.',
  },
  {
    key: 'studio-orbit-lights',
    name: 'Orbit lights',
    type: 'freeform',
    nodes: 0,
    summary: 'Mix three moving lights using one shared Cast image.',
    assumptions:
      'Coral, Jade and Cobalt use Add Pin with different tints on separate Score channels.',
    steps: [
      'Choose Preview Stage and Play, or compare frames 0, 60 and 120.',
      'Stop playback. Select Cobalt and change Ink from Add Pin to Add.',
    ],
    result:
      'Overlaps brighten with Add Pin. Add wraps high color values back to the dark end of the scale.',
    edit: 'Try Subtract or Reverse on one lens. Use Undo to restore the previous effect.',
  },
  {
    key: 'studio-light-trails',
    name: 'Light trails',
    type: 'freeform',
    nodes: 0,
    summary: 'Watch two lights trace a rosette and draw your own pattern.',
    assumptions:
      'Aurora and Ember follow position and color keyframes. Light pen and Eraser are Moveable.',
    steps: [
      'Choose Preview Stage and Play. Drag Light pen across the grid.',
      'Drag Eraser over your drawing or the rosette. Choose Reset for a clean Stage.',
    ],
    result:
      'The two lights finish their paths in 12 seconds. Score waits at frame 360 while you keep drawing.',
    edit: 'Stop the run and turn off Trails on Ember. Play again to see just its moving tip.',
  },
  {
    key: 'studio-redundancy',
    name: 'Network redundancy',
    type: 'process-simulator',
    nodes: 5,
    summary: 'Close a route and watch traffic switch to the reserve.',
    assumptions:
      'One item arrives per second at the initial load. The router tries the primary path first and uses the reserve when the primary is closed.',
    steps: [
      'Open Explain and choose Preview saved step to follow the primary path, switch to the reserve and test an outage.',
      'Restart Explain to restore both routes. In Explore you can try the same controls without the guided steps.',
    ],
    result:
      'The reserve path handles new arrivals after the primary closes. New arrivals fail when both routes are closed.',
    edit: 'Change Offered load in Explore or adjust processing time on a saved Work node.',
  },
  {
    key: 'studio-bouncing-ball',
    name: 'Bouncing ball',
    type: 'blank',
    nodes: 0,
    summary: 'Drop a 1 kg ball onto a fixed floor and count contacts.',
    assumptions:
      'The ball starts at rest under 9.81 m/s² gravity. Its restitution is 0.75 and the floor is fixed.',
    steps: [
      'Select Ball on Stage and review its Floor contact Behavior in Inspector. Choose Play in Score.',
      'Watch for the first contact, then choose Reset. Use Stop run before editing the ball or drawing a new Circle.',
    ],
    result:
      'The ball bounces on the floor. The reviewed contact Behavior changes its color, counts hits and releases the Score wait.',
    edit: 'Select a circle in Stage, enable physics if needed, and change Mass or Bounce in Inspector.',
  },
  {
    key: 'studio-mass-and-impulse',
    name: 'Mass and impulse',
    type: 'blank',
    nodes: 0,
    summary: 'Give two balls the same impulse and compare their speeds.',
    assumptions:
      'Two equal-sized balls start at rest in separate lanes. Both receive a 4 N·s impulse with gravity, friction and damping set to zero.',
    steps: [
      'Select Light ball on Stage and review its Same impulse Behavior in Inspector. Choose Play in Score.',
      'Compare both speeds in Physics values, then choose Reset to return the balls to rest.',
    ],
    result: 'Light ball (1 kg) reaches 4.00 m/s. Heavy ball (4 kg) reaches 1.00 m/s.',
    edit: 'Choose Stop run, change either ball’s Mass (kg) in Inspector, and play again.',
  },
];

export function studioTemplateInfo(key: unknown): StudioTemplateInfo | undefined {
  return studioTemplates.find((entry) => entry.key === key);
}
