import { withStudioProject } from './authoring';
import type { StudioVectorFill, StudioVectorPath } from './document';
import { interactiveExample } from './interactive-example';

const uuid = () => crypto.randomUUID();
const turn = Math.PI * 2;
const finish = 360;
const lights = [
  {
    name: 'Aurora',
    diameter: 12,
    radius: 128,
    arm: 72,
    turns: 2,
    phase: 0,
    colors: ['#5ef2f1', '#9284ff', '#67d5ff', '#37f4bc', '#5ef2f1'],
  },
  {
    name: 'Ember',
    diameter: 9,
    radius: 82,
    arm: 54,
    turns: 3,
    phase: Math.PI / 7,
    colors: ['#ffcc6a', '#ff7b5c', '#ff6f9e', '#ff9d57', '#ffcc6a'],
  },
];

// Two counter-rotating arms close after seven lobes. Round the control
// points so the first and last keys match exactly for continuous tweening.
function tip(light: (typeof lights)[number], frame: number) {
  const t = (turn * frame) / finish;
  const a = light.turns * t + light.phase;
  const b = a - 7 * t;
  return {
    x: Math.round(280 + light.radius * Math.sin(a) + light.arm * Math.sin(b)),
    y: Math.round(270 - light.radius * Math.cos(a) - light.arm * Math.cos(b)),
  };
}

function line(x: number, y: number, endX: number, endY: number): StudioVectorPath {
  return {
    closed: false,
    vertices: [
      { x, y },
      { x: endX, y: endY },
    ],
  };
}

function circle(x: number, y: number, radius: number): StudioVectorPath {
  const h = radius * 0.55228;
  return {
    closed: true,
    vertices: [
      { x, y: y - radius, in: { x: -h, y: 0 }, out: { x: h, y: 0 } },
      { x: x + radius, y, in: { x: 0, y: -h }, out: { x: 0, y: h } },
      { x, y: y + radius, in: { x: h, y: 0 }, out: { x: -h, y: 0 } },
      { x: x - radius, y, in: { x: 0, y: h }, out: { x: 0, y: -h } },
    ],
  };
}

export function createStudioLightTrailsExample(name: string) {
  const { graph, studio, add } = interactiveExample(name, 'Rosette', {
    widthPx: 960,
    heightPx: 540,
    background: '#071427',
  });
  graph.diagram.description =
    'Play to trace two interlocking paths. Drag Light pen to draw and Eraser to clear a strip.';

  function engraving(
    name: string,
    paths: StudioVectorPath[],
    stroke: string,
    fill: StudioVectorFill = { kind: 'none' },
  ) {
    add(
      name,
      {
        kind: 'vector',
        intrinsicSize: { widthPx: 960, heightPx: 540 },
        paths,
        stroke,
        strokeWidthPx: 1.5,
        fill,
      },
      0,
      0,
      960,
      540,
    );
  }
  engraving('Dial', [circle(280, 270, 236)], '#466780', {
    kind: 'radial',
    start: '#183759',
    end: '#091a31',
    angle: 0,
    cycles: 1,
    spread: 43,
    offsetX: -21,
    offsetY: 0,
  });
  engraving(
    'Dial scale',
    Array.from({ length: 60 }, (_, i) => {
      const angle = (turn * i) / 60;
      const radius = i % 5 === 0 ? 213 : 222;
      const x = Math.sin(angle),
        y = Math.cos(angle);
      return line(280 + radius * x, 270 + radius * y, 280 + 229 * x, 270 + 229 * y);
    }),
    '#86a4bd',
  );
  // The engraved paths are visible before Play and remain behind every stamp.
  engraving(
    'Guides',
    [
      circle(280, 270, 208),
      circle(280, 270, 11),
      ...lights.map((light) => ({
        closed: true,
        vertices: Array.from({ length: 180 }, (_, i) => tip(light, i * 2)),
      })),
    ],
    '#345779',
  );
  engraving(
    'Drawing grid',
    [
      ...Array.from({ length: 15 }, (_, i) => line(592 + i * 24, 150, 592 + i * 24, 342)),
      ...Array.from({ length: 9 }, (_, i) => line(592, 150 + i * 24, 928, 150 + i * 24)),
      circle(680, 410, 32),
      circle(840, 410, 32),
    ],
    '#223f5d',
  );
  engraving(
    'Brass fittings',
    [
      circle(280, 270, 5),
      ...[592, 928].flatMap((x) =>
        [150, 342].map((y) => ({
          closed: false,
          vertices: [
            { x: x + (x === 592 ? 15 : -15), y },
            { x, y },
            { x, y: y + (y === 150 ? 15 : -15) },
          ],
        })),
      ),
    ],
    '#f2ce86',
    { kind: 'solid', color: '#f2ce86' },
  );

  function label(
    name: string,
    text: string,
    center: number,
    top: number,
    width: number,
    size: number,
    color: string,
  ) {
    add(
      name,
      {
        kind: 'text',
        text,
        style: {
          background: 'transparent',
          textAlign: 'center',
          fontWeight: 'bold',
          fontSizePx: size,
          color,
        },
      },
      center - width / 2,
      top,
      width,
      size + 28,
    );
  }
  label('Title', 'Light trails', 760, 30, 368, 36, '#eff8ff');
  label('Hint', 'Drag a tool into the grid', 760, 88, 368, 18, '#aed0eb');
  label('Pen label', 'Light pen', 680, 446, 150, 18, '#b4ffa9');
  label('Eraser label', 'Eraser', 840, 446, 150, 18, '#ffd3cf');
  for (const sprite of studio.sprites) sprite.locked = true;

  studio.tracks = [];
  for (const light of lights) {
    const { name, diameter, colors } = light;
    const keyframes = Array.from({ length: 61 }, (_, i) => {
      const frame = i * 6;
      const { x, y } = tip(light, frame);
      return { id: uuid(), frame, value: { xPx: x - diameter / 2, yPx: y - diameter / 2 } };
    });
    const { xPx, yPx } = keyframes[0].value;
    add(
      name,
      { kind: 'shape', shape: 'ellipse', style: { fill: colors[0], strokeWidthPx: 0 } },
      xPx,
      yPx,
      diameter,
      diameter,
    );
    studio.sprites.at(-1)!.trails = true;
    const spanId = studio.spans.at(-1)!.id;
    studio.tracks.push(
      {
        id: uuid(),
        spanId,
        property: 'position',
        positionTween: { curvature: 1, continuous: true },
        keyframes,
      },
      {
        id: uuid(),
        spanId,
        property: 'color',
        keyframes: colors.map((value, i) => ({ id: uuid(), frame: i * 90, value })),
      },
    );
  }

  add(
    'Light pen',
    {
      kind: 'shape',
      shape: 'ellipse',
      style: { fill: '#97f985', stroke: '#e9ffe3', strokeWidthPx: 2 },
    },
    668,
    398,
    24,
    24,
  );
  studio.sprites.at(-1)!.trails = true;
  studio.spans.at(-1)!.moveable = true;
  add(
    'Eraser',
    {
      kind: 'shape',
      shape: 'rectangle',
      style: { fill: '#fcb7b7', stroke: '#fff0ea', strokeWidthPx: 2 },
    },
    818,
    395,
    44,
    30,
  );
  studio.spans.at(-1)!.moveable = true;

  // The remaining time in the one-minute scene stays available for drawing.
  const sceneId = studio.scenes[0].id;
  studio.markers = ['Start', 'Half turn', 'Free draw'].map((name, i) => ({
    id: uuid(),
    sceneId,
    name,
    frame: (i * finish) / 2,
  }));
  studio.cues = [
    { id: uuid(), sceneId, frame: finish, action: { kind: 'wait', signal: 'finish' } },
  ];
  return withStudioProject(graph, studio);
}
