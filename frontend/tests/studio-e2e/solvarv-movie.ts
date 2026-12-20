import type { StudioEnvelope, StudioVector } from '../../src/studio/document';
import { interactiveExample } from '../../src/studio/interactive-example';

// One moving cable car makes the difference between frame-based and timed fades visible.
export function solvarvMovie(): StudioEnvelope {
  const { graph, studio, add, block } = interactiveExample('Solvarv', 'Linbanan', {
    widthPx: 720,
    heightPx: 438,
    background: '#ffae79',
  });
  const id = () => crypto.randomUUID();
  const sceneId = studio.scenes[0].id;
  const dawn = [
    '#ffae79',
    '#fff3bd',
    '#ffd29a',
    '#cb6b65',
    '#ffe6c2',
    '#94485a',
    '#502d50',
    '#24213f',
    '#e64930',
    '#ffcf59',
    '#94caca',
  ];
  const day = [
    '#6dc6ed',
    '#ffffd7',
    '#bcf0f8',
    '#5391bb',
    '#f5fbff',
    '#326a93',
    '#174464',
    '#102a42',
    '#df392a',
    '#ffdf63',
    '#aeeafa',
  ];
  const night = [
    '#162341',
    '#fff0ad',
    '#2e4371',
    '#454984',
    '#9bb9ef',
    '#302962',
    '#181e42',
    '#0a1128',
    '#9d3e51',
    '#ffe389',
    '#fff6ae',
  ];
  const [sky, sun, mist, far, snow, slope, forest, ink, red, trim, glass] = dawn;
  const palettes = [dawn, day, night].map((colors, i) => {
    const castId = id();
    studio.cast.push({
      id: castId,
      name: ['Gryning', 'Dag', 'Natt'][i],
      content: { kind: 'palette', colors },
    });
    return castId;
  });
  studio.paletteCastId = palettes[0];
  studio.palettePoints = [
    { id: id(), sceneId, frame: 0, castId: palettes[0] },
    { id: id(), sceneId, frame: 24, castId: palettes[1], fadeFrames: 48, fadeVia: 'white' },
    { id: id(), sceneId, frame: 96, castId: palettes[2], betweenMs: 4000, fadeVia: 'black' },
    { id: id(), sceneId, frame: 156, castId: palettes[0], betweenMs: 3000 },
  ];
  studio.markers = [0, 24, 96, 156].map((frame, i) => ({
    id: id(),
    sceneId,
    frame,
    name: ['Start', 'Dag', 'Natt', 'Gryning'][i],
  }));
  studio.tempoPoints = [{ id: id(), sceneId, frame: 0, fps: 24 }];
  studio.cues = [
    {
      id: id(),
      sceneId,
      frame: 192,
      action: { kind: 'waitInput', markerId: studio.markers[0].id },
    },
  ];
  type Path = number[][];
  const rect = (x: number, y: number, w: number, h: number) => [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ];
  function art(
    name: string,
    color: string,
    paths: Path[],
    x = 0,
    y = 0,
    width = 720,
    height = 334,
  ) {
    const shape: StudioVector = {
      kind: 'vector',
      intrinsicSize: { widthPx: width, heightPx: height },
      stroke: color,
      strokeWidthPx: 0,
      fill: { kind: 'solid', color },
      paths: paths.map((points) => ({
        closed: true,
        vertices: points.map(([x, y]) => ({ x, y })),
      })),
    };
    add(name, shape, x, y, width, height);
  }
  block('Himmel', sky, 0, 0, 720, 334);
  add(
    'Solen',
    { kind: 'shape', shape: 'ellipse', style: { fill: sun, stroke: sun, strokeWidthPx: 0 } },
    469,
    42,
    128,
    128,
  );
  art('Dis', mist, [
    rect(116, 96, 86, 4),
    rect(184, 87, 54, 3),
    rect(383, 123, 118, 5),
    rect(415, 112, 38, 3),
    rect(562, 90, 94, 4),
    [
      [0, 139],
      [168, 147],
      [305, 146],
      [414, 159],
      [620, 141],
      [720, 142],
      [720, 334],
      [0, 334],
    ],
  ]);
  art('Fjäll', far, [
    [
      [0, 195],
      [124, 127],
      [156, 156],
      [205, 138],
      [306, 215],
      [415, 151],
      [453, 169],
      [541, 116],
      [561, 127],
      [619, 92],
      [720, 159],
      [720, 334],
      [0, 334],
    ],
  ]);
  art('Glaciär', snow, [
    [
      [67, 158],
      [124, 127],
      [156, 156],
      [205, 138],
      [252, 174],
      [201, 151],
      [211, 162],
      [169, 154],
      [150, 164],
      [116, 136],
    ],
    [
      [513, 133],
      [541, 116],
      [561, 127],
      [619, 92],
      [690, 139],
      [622, 109],
      [638, 134],
      [600, 115],
      [569, 135],
      [540, 126],
    ],
    [
      [366, 180],
      [415, 151],
      [453, 169],
      [417, 163],
      [410, 174],
      [401, 169],
    ],
  ]);
  art('Sluttning', slope, [
    [
      [0, 191],
      [104, 165],
      [225, 195],
      [306, 238],
      [504, 168],
      [575, 195],
      [679, 146],
      [720, 171],
      [720, 334],
      [0, 334],
    ],
  ]);
  // Trace the canopy as a single silhouette so overlapping trees don't
  // cut holes in one another under the vector editor's even-odd fill rule.
  function ridge(start: number, end: number, count: number, base: number, height: number) {
    const edge: Path = [];
    const step = (end - start) / count;
    for (let i = 0; i < count; i++) {
      const x = start + (i + 0.5) * step;
      const y = base - Math.abs(x - 345) * 0.19;
      const h = height * (0.45 + ((i * 7 + count) % 13) / 22);
      const r = step / 2;
      edge.push(
        [x - r, y],
        [x - r * 0.36, y - h * 0.39],
        [x - r * 0.76, y - h * 0.39],
        [x, y - h],
        [x + r * 0.76, y - h * 0.39],
        [x + r * 0.36, y - h * 0.39],
        [x + r, y - 3],
      );
    }
    return edge;
  }
  art('Tallskog', forest, [
    [
      ...ridge(0, 218, 10, 277, 59),
      [292, 286],
      ...ridge(439, 720, 13, 271, 61),
      [720, 334],
      [0, 334],
    ],
  ]);
  art('Ås', ink, [
    [
      ...ridge(0, 253, 7, 318, 80),
      [320, 319],
      [414, 309],
      ...ridge(504, 720, 6, 317, 100),
      [720, 334],
      [0, 334],
    ],
  ]);
  // Steel cable drops exactly 80 pixels over the 720 pixel Stage.
  art('Bärlina', ink, [
    [
      [0, 8],
      [720, 88],
      [720, 91],
      [0, 11],
    ],
    [
      [0, 14],
      [720, 94],
      [720, 95],
      [0, 15],
    ],
  ]);
  const first = studio.spans.length;
  const cabin = (name: string, color: string, paths: Path[]) =>
    art(name, color, paths, 48, 16, 96, 112);
  cabin('Upphängning', ink, [rect(29, 0, 38, 10), rect(45, 9, 6, 25), rect(17, 30, 62, 7)]);
  cabin('Gondol', red, [
    [
      [14, 36],
      [82, 36],
      [94, 55],
      [94, 94],
      [83, 108],
      [13, 108],
      [2, 94],
      [2, 55],
    ],
  ]);
  cabin('Fönster', ink, [
    [
      [15, 43],
      [81, 43],
      [89, 57],
      [89, 76],
      [7, 76],
      [7, 57],
    ],
  ]);
  cabin('Glas', glass, [
    [
      [18, 47],
      [28, 47],
      [28, 72],
      [11, 72],
      [11, 58],
    ],
    rect(33, 47, 30, 25),
    [
      [68, 47],
      [78, 47],
      [85, 58],
      [85, 72],
      [68, 72],
    ],
  ]);
  cabin('Dekor', trim, [rect(2, 84, 92, 5), rect(40, 96, 16, 4)]);
  for (const span of studio.spans.slice(first)) {
    (studio.tracks ??= []).push({
      id: id(),
      spanId: span.id,
      property: 'position',
      keyframes: [0, 192].map((frame, i) => ({
        id: id(),
        frame,
        value: { xPx: 48 + i * 540, yPx: 16 + i * 60 },
      })),
    });
  }
  art('Reglage', '#101928', [rect(0, 0, 720, 104)], 0, 334, 720, 104);
  add(
    'Rubrik',
    {
      kind: 'text',
      text: 'Solvarv',
      style: {
        fontSizePx: 26,
        fontWeight: 'bold',
        color: '#f5f2e8',
        background: 'transparent',
        textAlign: 'left',
      },
    },
    16,
    350,
    194,
    44,
  );
  add(
    'Plats',
    {
      kind: 'text',
      text: 'LINBANAN   /   24 FPS',
      style: { fontSizePx: 11, color: '#ffca85', background: 'transparent', textAlign: 'left' },
    },
    16,
    388,
    190,
    30,
  );
  studio.markers.forEach(({ name, id: markerId, frame }, i) => {
    const x = 217 + i * 122;
    add(name, { kind: 'button', text: name, action: { kind: 'goto', markerId } }, x, 359, 110, 44);
    block('Val ' + name, '#ffb570', x + 5, 412, 100, 4);
    const indicator = studio.spans.at(-1)!;
    indicator.firstFrame = frame;
    indicator.endFrame = studio.markers![i + 1]?.frame ?? 1800;
  });
  graph.diagram.settings.studio = studio;
  return { format: 'visual-nerve-studio', formatVersion: 1, graph };
}
