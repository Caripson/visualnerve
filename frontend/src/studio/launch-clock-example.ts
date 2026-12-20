import { withStudioProject } from './authoring';
import type { CastContent, StudioVector } from './document';
import { artwork, oval, path } from './example-vector';
import { interactiveExample } from './interactive-example';

const rocket = `place sprite 11 from member "Fins" at 436, altitude size 124, 220
  place sprite 12 from member "Hull" at 436, altitude size 124, 220
  place sprite 13 from member "Stripe" at 436, altitude size 124, 220
  place sprite 14 from member "Porthole" at 436, altitude size 124, 220
  place sprite 15 from member "Reflection" at 436, altitude size 124, 220`;

const arm = `set altitude to 120
  set step to 0
  ${rocket}
  start timer "Ignition" after delayMs ms
  start timer "Display" every 100 ms handler "countdown"
  set text of sprite 21 to clockFace()
  set text of sprite 22 to "Launch now"`;

const source = `property delayMs as number = 8000
property altitude as number = 120
property step as number = 0

function clockFace() as text
  local seconds as number = round((timerRemainingMs("Ignition") + 499) / 1000)
  if seconds < 10 then
    return concat("T − 0", asText(seconds))
  end if
  return concat("T − ", asText(seconds))
end function

on startMovie
  place sprite 21 from member "Clock" at 36, 152 size 260, 94
  place sprite 22 from member "Control" at 66, 261 size 200, 46
  ${arm}
end

on timer "countdown"
  set text of sprite 21 to clockFace()
end

on timer
  if event.timerName == "Ignition" then
    set handler of timer "Display" to "climb"
    set period of timer "Display" to 40 ms
    set text of sprite 21 to "Lift-off"
    set text of sprite 22 to "Restart"
  end if
end

on timer "climb"
  set step to step + 1
  set altitude to 120 - round(step * step / 5)
  place sprite 10 from member "Exhaust" at 465, altitude + 195 size 66, 108 + (step % 3) * 9
  ${rocket}
  if altitude < -330 then
    cancel timer event.timerName
    remove sprite 10
    set text of sprite 21 to "In orbit"
  end if
end

on moviePointer
  if event.phase == "down" and event.button == "primary" and spriteChannel(event.spriteId) == 22 then
    if timerActive("Ignition") then
      set period of timer "Ignition" to 1 ms
    else
      if step > 0 and timerActive("Display") then
        remove sprite 10
      end if
      ${arm.replaceAll('\n', '\n    ')}
    end if
  end if
end`;

export function createStudioLaunchClockExample(name: string) {
  const { graph, studio, add } = interactiveExample(name, 'Launch pad', {
    widthPx: 720,
    heightPx: 432,
    background: '#14274c',
  });
  graph.diagram.description =
    'Click Launch now or watch the clock. Restart the countdown during flight or after reaching orbit.';
  const layer = (name: string, art: StudioVector) => add(name, art, 0, 0, 720, 432);
  const member = (name: string, content: CastContent) =>
    studio.cast.push({ id: crypto.randomUUID(), name, content });
  const label = (
    text: string,
    fontSizePx: number,
    color: string,
    background = 'transparent',
  ): CastContent => ({
    kind: 'text',
    text,
    style: { fontWeight: 'bold', textAlign: 'center', color, background, fontSizePx },
  });
  const navy = '#101e3d',
    ivory = '#fff6db',
    mint = '#73e6d3',
    coral = '#f84532';
  layer(
    'Dusk',
    artwork([path(true, [0, 0], [720, 0], [720, 432], [0, 432])], {
      kind: 'linear',
      start: '#0d1b3c',
      end: '#454784',
      angle: 90,
      cycles: 1,
      offsetX: 0,
      offsetY: 0,
      spread: 100,
    }),
  );
  layer(
    'Stars',
    artwork(
      Array.from({ length: 44 }, (_, i) => {
        const x = 16 + ((i * 283) % 688);
        const y = 16 + ((i * i * 31 + i * 79) % 298);
        return oval(x, x < 298 && y > 92 ? 16 + (y % 60) : y, 0.7 + (i % 4) * 0.36);
      }),
      '#fff5c3',
    ),
  );
  layer(
    'Flight path',
    artwork([oval(498, 215, 185), oval(498, 215, 193)], { kind: 'none' }, 1, '#7379a0'),
  );
  layer(
    'Sun',
    artwork([oval(498, 215, 156)], {
      kind: 'linear',
      start: '#ffea98',
      end: '#fd7256',
      angle: 90,
      cycles: 1,
      offsetX: 0,
      offsetY: 0,
      spread: 100,
    }),
  );
  layer(
    'Haze',
    artwork(
      [
        path(false, [320, 212], [412, 212]),
        path(false, [350, 224], [398, 224]),
        path(false, [554, 174], [668, 174]),
        path(false, [587, 185], [630, 185]),
      ],
      { kind: 'none' },
      4,
      '#ffe7a4',
    ),
  );
  layer(
    'Ridge',
    artwork(
      [
        path(
          true,
          [0, 330],
          [65, 313],
          [209, 344],
          [337, 264],
          [408, 314],
          [472, 290],
          [548, 324],
          [631, 260],
          [720, 309],
          [720, 432],
          [0, 432],
        ),
      ],
      '#56518a',
    ),
  );
  layer(
    'Foothills',
    artwork(
      [
        path(
          true,
          [0, 336],
          [133, 366],
          [284, 308],
          [361, 338],
          [425, 316],
          [536, 361],
          [666, 301],
          [720, 316],
          [720, 432],
          [0, 432],
        ),
      ],
      '#303567',
    ),
  );
  layer(
    'Launch pad',
    artwork(
      [
        path(
          true,
          [0, 376],
          [149, 353],
          [322, 376],
          [425, 344],
          [570, 344],
          [692, 364],
          [720, 358],
          [720, 432],
          [0, 432],
        ),
        path(true, [411, 330], [585, 330], [585, 344], [411, 344]),
      ],
      navy,
    ),
  );
  layer(
    'Pad lights',
    artwork(
      Array.from({ length: 10 }, (_, i) => oval(426 + i * 16, 338, 2)),
      mint,
    ),
  );
  layer(
    'Guides',
    artwork(
      [path(false, [67, 104], [265, 104]), path(false, [67, 158], [265, 158])],
      { kind: 'none' },
      1,
      '#7586ac',
    ),
  );
  add('Flight name', label('A U R O R A   /   0 1', 17, mint), 44, 107, 244, 48);
  member('Clock', label('T − 08', 55, ivory));
  member('Control', label('Launch now', 18, navy, mint));
  const part = (name: string, paths: StudioVector['paths'], color: string) =>
    member(name, artwork(paths, color, 0, navy, 124, 220));
  part(
    'Fins',
    [
      path(true, [40, 134], [22, 155], [10, 214], [33, 194], [45, 183]),
      path(true, [84, 134], [102, 155], [114, 214], [91, 194], [79, 183]),
      path(true, [46, 185], [78, 185], [84, 205], [40, 205]),
    ],
    coral,
  );
  part(
    'Hull',
    [path(true, [62, 4], [96, 108, 0, 40], [82, 191], [42, 191], [28, 108, 0, -40])],
    ivory,
  );
  part(
    'Stripe',
    [
      path(true, [62, 4], [81, 38], [43, 38]),
      path(true, [33, 144], [91, 144], [88, 161], [36, 161]),
      path(true, [58, 178], [62, 123], [66, 178], [62, 218]),
    ],
    coral,
  );
  part(
    'Porthole',
    [oval(62, 88, 23), path(true, [42, 191], [82, 191], [86, 201], [38, 201])],
    navy,
  );
  part('Reflection', [oval(62, 88, 16), oval(62, 174, 3)], mint);
  member(
    'Exhaust',
    artwork(
      [path(true, [12, 0], [54, 0], [63, 32], [33, 111], [3, 32])],
      {
        kind: 'linear',
        start: ivory,
        end: '#ff4921',
        angle: 90,
        cycles: 1,
        offsetX: 0,
        offsetY: 0,
        spread: 100,
      },
      2,
      '#ffc25e',
      66,
      112,
    ),
  );
  const id = crypto.randomUUID();
  graph.diagram.settings.behaviors = {
    definitions: [{ id, name: 'Flight control', version: 4, source }],
    bindings: [],
  };
  studio.movieBehaviors = [
    { id: crypto.randomUUID(), definitionId: id, enabled: true, parameters: {} },
  ];
  return withStudioProject(graph, studio);
}
