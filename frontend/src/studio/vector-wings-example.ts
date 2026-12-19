import { withStudioProject } from './authoring';
import type { StudioVector, StudioVectorFill, StudioVectorPath } from './document';
import { interactiveExample } from './interactive-example';

export const vectorWingsSource = `property step as number = 0
property paired as boolean = true
property attached as boolean = true

on startMovie
  create vector "Wing" size 220, 280
  add path to vector "Wing" from point(3, 140) to point(182, 12)
  add point to path 1 of vector "Wing" at point(148, 140)
  add point to path 1 of vector "Wing" at point(182, 268)
  set closed of path 1 of vector "Wing" to true
  set outHandle 1 of path 1 of vector "Wing" to point(36, -52)
  set inHandle 2 of path 1 of vector "Wing" to point(-60, 4)
  set outHandle 2 of path 1 of vector "Wing" to point(49, 0)
  set inHandle 3 of path 1 of vector "Wing" to point(54, -32)
  set outHandle 3 of path 1 of vector "Wing" to point(54, 32)
  set inHandle 4 of path 1 of vector "Wing" to point(49, 0)
  set outHandle 4 of path 1 of vector "Wing" to point(-60, -4)
  set inHandle 1 of path 1 of vector "Wing" to point(36, 52)

  add path to vector "Wing" from point(14, 140) to point(145, 57)
  set outHandle 1 of path 2 of vector "Wing" to point(92, -26)
  add path to vector "Wing" from point(14, 140) to point(145, 223)
  set outHandle 1 of path 3 of vector "Wing" to point(92, 26)
  add path to vector "Wing" from point(36, 140) to point(148, 140)
  set stroke of vector "Wing" to "#13334b" width 4
  set fill of vector "Wing" to linear "#fff0a1", "#fc6641", 0

  place sprite 1 from vector "Wing" at 140, 50 size 220, 280
  set angle of sprite 1 to 180
  place sprite 2 from vector "Wing" at 360, 50 size 220, 280
  place sprite 3 from member "Thorax" at 300, 64 size 120, 232
  place sprite 4 from member "Gold dust" at 300, 64 size 120, 232
  place sprite 5 from member "Hint" at 116, 363 size 320, 40
  place sprite 6 from member "Switch" at 444, 363 size 168, 40
  start timer "Flutter" every 70 ms
end

on timer
  set step to (step + 1) % 40
  local tip as number = 182 - step
  if step > 20 then
    set tip to 142 + step
  end if
  set point 2 of path 1 of vector "Wing" to point(tip, 12)
  set point 4 of path 1 of vector "Wing" to point(tip, 268)
end

on moviePointer
  if event.phase == "down" and event.button == "primary" then
    local channel as number = spriteChannel(event.spriteId)
    if channel == 2 and attached then
      if paired then
        copy vector "Wing" to "Solo"
        local tip as point = vectorPoint("Solo", 1, 2)
        local curve as point = vectorOutHandle("Solo", 1, 2)
        set point 2 of path 1 of vector "Solo" to point(locH(tip) - 48, 36)
        set outHandle 2 of path 1 of vector "Solo" to point(locH(curve) + 35, -24)
        set point 4 of path 1 of vector "Solo" to point(115, 244)
        set inHandle 4 of path 1 of vector "Solo" to point(84, 24)
        set fill of vector "Solo" to radial "#e4ffe5", "#13b9d1", 0
        place sprite 2 from vector "Solo" at 360, 50 size 220, 280
        set text of sprite 5 to "Click the blue wing to rejoin"
        set paired to false
      else
        place sprite 2 from vector "Wing" at 360, 50 size 220, 280
        set text of sprite 5 to "Click the right wing to reshape it"
        set paired to true
      end if
    end if
    if channel == 6 then
      if attached then
        remove sprite 2
        set text of sprite 5 to "The left wing is still moving"
        set text of sprite 6 to "Add right wing"
        set attached to false
      else
        place sprite 2 from vector "Wing" at 360, 50 size 220, 280
        set text of sprite 5 to "Click the right wing to reshape it"
        set text of sprite 6 to "Remove right wing"
        set paired to true
        set attached to true
      end if
    end if
  end if
end`;

type Vertex = [x: number, y: number, dx?: number, dy?: number];

function path(closed: boolean, ...points: Vertex[]): StudioVectorPath {
  return {
    closed,
    vertices: points.map(([x, y, dx = 0, dy = 0]) =>
      dx || dy ? { x, y, in: { x: -dx, y: -dy }, out: { x: dx, y: dy } } : { x, y },
    ),
  };
}
function oval(x: number, y: number, w: number, h = w) {
  return path(
    true,
    [x - w, y, 0, -0.552 * h],
    [x, y - h, 0.552 * w, 0],
    [x + w, y, 0, 0.552 * h],
    [x, y + h, -0.552 * w, 0],
  );
}
function artwork(
  paths: StudioVectorPath[],
  fill: StudioVectorFill | string,
  strokeWidthPx = 0,
  stroke = '#fff0a1',
  widthPx = 720,
  heightPx = 432,
): StudioVector {
  return {
    kind: 'vector',
    intrinsicSize: { widthPx, heightPx },
    paths,
    fill: typeof fill === 'string' ? { kind: 'solid', color: fill } : fill,
    stroke,
    strokeWidthPx,
  };
}

// Each layer stays editable in the Vector Shape window.
function nightGarden(add: ReturnType<typeof interactiveExample>['add']) {
  const layer = (name: string, art: StudioVector) => add(name, art, 0, 0, 720, 432);
  layer(
    'Twilight',
    artwork([path(true, [0, 0], [720, 0], [720, 432], [0, 432])], {
      kind: 'radial',
      start: '#266976',
      end: '#0a203b',
      angle: 0,
      cycles: 1,
      offsetX: 0,
      offsetY: -6,
      spread: 95,
    }),
  );
  layer(
    'Orbits',
    artwork(
      [oval(360, 190, 173), oval(360, 190, 166), oval(360, 190, 123)],
      { kind: 'none' },
      1,
      '#44858b',
    ),
  );
  const stars = Array.from({ length: 44 }, (_, i) => {
    const x = 17 + ((i * 137) % 680),
      y = 19 + ((i * 47) % 313);
    return i % 7
      ? oval(x, y, 1 + (i % 3) * 0.45)
      : path(
          true,
          [x, y - 8],
          [x + 2, y - 2],
          [x + 7, y],
          [x + 2, y + 2],
          [x, y + 8],
          [x - 2, y + 2],
          [x - 7, y],
          [x - 2, y - 2],
        );
  });
  layer('Fireflies', artwork(stars, '#ffecaa'));
  const leaves: StudioVectorPath[] = [],
    stems: StudioVectorPath[] = [];
  for (const sign of [-1, 1]) {
    const at = (x: number) => (sign < 0 ? x : 720 - x);
    stems.push(path(false, [at(70), 440], [at(56), 275, -sign * 6, -52], [at(98), 141]));
    for (let i = 0; i < 8; i++) {
      const y = 347 - 30 * i,
        x = 55 + Math.round(0.0018 * (y - 265) ** 2);
      const dx = i % 2 ? -67 : 70;
      leaves.push(
        path(
          true,
          [at(x), y + 18],
          [at(x + dx * 0.33), y - 13, sign * dx * 0.22, -13],
          [at(x + dx), y - 38],
          [at(x + dx * 0.65), y - 1, -sign * dx * 0.18, 12],
        ),
      );
    }
  }
  layer('Foliage', artwork(leaves, '#155468'));
  layer('Stems', artwork(stems, { kind: 'none' }, 3, '#358886'));
}
export function createStudioVectorWingsExample(name: string) {
  const { graph, studio, add } = interactiveExample(name, 'Night garden', {
    widthPx: 720,
    heightPx: 432,
    background: '#0a203b',
  });
  graph.diagram.description =
    'Click the right wing to change just that copy. Click again to reconnect it.';
  nightGarden(add);
  const body = artwork(
    [
      path(
        true,
        [60, 62, 11, 0],
        [76, 78, 0, 9],
        [68, 93],
        [74, 132, 0, 25],
        [60, 214],
        [46, 132, 0, -25],
        [52, 93],
        [44, 78, 0, -9],
      ),
      path(false, [53, 66], [39, 35, -12, -12], [15, 26]),
      path(false, [67, 66], [81, 35, 12, -12], [105, 26]),
    ],
    '#10223c',
    3,
    '#ffe5a0',
    120,
    232,
  );
  const gold = artwork(
    [
      oval(15, 26, 4),
      oval(105, 26, 4),
      oval(55, 76, 3),
      oval(65, 76, 3),
      oval(60, 119, 6, 18),
      oval(60, 152, 4),
      oval(60, 166, 3),
    ],
    '#ffda76',
    0,
    '#ffda76',
    120,
    232,
  );
  studio.cast.push(
    { id: crypto.randomUUID(), name: 'Thorax', content: body },
    { id: crypto.randomUUID(), name: 'Gold dust', content: gold },
    {
      id: crypto.randomUUID(),
      name: 'Hint',
      content: {
        kind: 'text',
        text: 'Click the right wing to reshape it',
        style: {
          color: '#fff8dc',
          fontWeight: 'bold',
          fontSizePx: 17,
          background: 'transparent',
          textAlign: 'center',
        },
      },
    },
    {
      id: crypto.randomUUID(),
      name: 'Switch',
      content: {
        kind: 'text',
        text: 'Remove right wing',
        style: {
          color: '#0a203b',
          background: '#ffda76',
          fontWeight: 'bold',
          fontSizePx: 15,
          textAlign: 'center',
        },
      },
    },
  );
  const id = crypto.randomUUID();
  graph.diagram.settings.behaviors = {
    definitions: [{ id, name: 'Butterfly wings', version: 4, source: vectorWingsSource }],
    bindings: [],
  };
  studio.movieBehaviors = [
    { id: crypto.randomUUID(), definitionId: id, enabled: true, parameters: {} },
  ];
  return withStudioProject(graph, studio);
}
