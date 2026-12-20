import type { StudioEnvelope, StudioVector } from '../../src/studio/document';
import { interactiveExample } from '../../src/studio/interactive-example';

// No scripts or external clock. All decisions are visible on the Score.
export function nightTrainMovie(): StudioEnvelope {
  const { graph, studio, add, block } = interactiveExample('Nattåget', 'Perrongen', {
    widthPx: 680,
    heightPx: 398,
    background: '#101e32',
  });
  const id = () => crypto.randomUUID();
  const sceneId = studio.scenes[0].id;
  const ink = '#101e32',
    light = '#fff4d2',
    ice = '#6ce2dc',
    yellow = '#ffc051',
    red = '#ff7158';
  studio.markers = [0, 10, 30, 60, 120].map((frame, i) => ({
    id: id(),
    sceneId,
    frame,
    name: ['Ankomst', 'Ombord', 'Körsignal', 'Avgång', 'Nästa tåg'][i],
  }));
  const marker = (i: number) => studio.markers![i].id;
  studio.cues = [
    {
      id: id(),
      sceneId,
      frame: 0,
      action: { kind: 'waitInput', device: 'pointer', markerId: marker(1) },
    },
    {
      id: id(),
      sceneId,
      frame: 10,
      action: { kind: 'waitTime', durationMs: 1500, markerId: marker(2) },
    },
    {
      id: id(),
      sceneId,
      frame: 30,
      action: { kind: 'waitInput', device: 'key', markerId: marker(3) },
    },
    { id: id(), sceneId, frame: 120, action: { kind: 'waitInput', markerId: marker(0) } },
    {
      id: id(),
      sceneId,
      frame: 120,
      action: { kind: 'waitTime', durationMs: 8000, markerId: marker(0) },
    },
  ];
  studio.tempoPoints = [{ id: id(), sceneId, frame: 60, rate: 1.25 }];
  function text(value: string, x: number, y: number, w: number, size: number, color = light) {
    add(
      value,
      {
        kind: 'text',
        text: value,
        style: {
          fontSizePx: size,
          color,
          fontWeight: 'bold',
          background: 'transparent',
          textAlign: 'left',
        },
      },
      x,
      y,
      w,
      size + 32,
    );
  }
  function circle(name: string, color: string, x: number, y: number, d: number) {
    add(
      name,
      { kind: 'shape', shape: 'ellipse', style: { fill: color, stroke: color, strokeWidthPx: 0 } },
      x,
      y,
      d,
      d,
    );
  }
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
    width = 680,
    height = 300,
    x = 0,
    y = 0,
  ) {
    const vector: StudioVector = {
      kind: 'vector',
      intrinsicSize: { widthPx: width, heightPx: height },
      strokeWidthPx: 0,
      stroke: color,
      fill: { kind: 'solid', color },
      paths: paths.map((points) => ({
        closed: true,
        vertices: points.map(([x, y]) => ({ x, y })),
      })),
    };
    add(name, vector, x, y, width, height);
  }
  block('Himmel', '#243c64', 0, 0, 680, 282);
  circle('Måne', light, 444, 26, 88);
  const stars = [
    [28, 80],
    [77, 58],
    [112, 99],
    [145, 40],
    [182, 58],
    [224, 35],
    [298, 84],
    [359, 53],
    [385, 99],
    [414, 28],
    [565, 75],
    [629, 30],
    [657, 98],
  ];
  art(
    'Stjärnor',
    light,
    stars.map(([x, y]) => rect(x, y, 3, 3)),
  );
  art('Fjäll', '#435d7c', [
    [
      [0, 116],
      [63, 92],
      [128, 132],
      [230, 63],
      [288, 104],
      [306, 94],
      [379, 142],
      [465, 89],
      [538, 135],
      [597, 101],
      [680, 150],
      [680, 250],
      [0, 250],
    ],
  ]);
  art('Snö', '#c1dcda', [
    [
      [170, 104],
      [230, 63],
      [269, 91],
      [234, 80],
      [222, 91],
      [215, 83],
    ],
    [
      [416, 120],
      [465, 89],
      [523, 126],
      [471, 106],
      [459, 113],
      [444, 105],
    ],
  ]);
  art(
    'Skog',
    ink,
    Array.from({ length: 34 }, (_, i) => [
      [20 * i, 206],
      [20 * i + 10, 134 + ((i * 73) % 50)],
      [20 * i + 20, 206],
    ]),
  );
  block('Vall', ink, 0, 202, 680, 88);
  block('Perrong', '#3e5976', 0, 263, 680, 28);
  block('Kant', yellow, 0, 263, 680, 3);
  art(
    'Syllar',
    '#1d314d',
    Array.from({ length: 23 }, (_, i) => rect(i * 30, 275, 16, 5)),
  );
  block('Signalmast', ink, 592, 162, 9, 101);
  block('Signallåda', '#091525', 566, 70, 62, 132);
  for (let i = 0; i < 3; i++) circle('Släckt ' + i, '#213251', 580, 81 + 38 * i, 34);
  const firstPart = studio.spans.length;
  art(
    'Vagnar',
    light,
    [
      [
        [0, 0],
        [379, 0],
        [420, 39],
        [420, 64],
        [0, 64],
      ],
    ],
    420,
    64,
    78,
    185,
  );
  art('Lack', red, [rect(0, 0, 419, 10)], 420, 10, 78, 231);
  art(
    'Kupéfönster',
    ink,
    [
      ...Array.from({ length: 10 }, (_, i) => rect(i * 32, 0, 24, 22)),
      [
        [336, 0],
        [370, 0],
        [392, 22],
        [336, 22],
      ],
    ],
    395,
    22,
    93,
    196,
  );
  art(
    'Läslampor',
    yellow,
    [0, 3, 4, 7, 9].map((i) => rect(i * 32, 0, 18, 14)),
    312,
    14,
    96,
    200,
  );
  art('Hjul', '#607692', [rect(0, 0, 57, 11), rect(286, 0, 57, 11)], 343, 11, 113, 249);
  block('Strålkastare', yellow, 474, 232, 18, 7);
  for (const span of studio.spans.slice(firstPart)) {
    const { xPx, yPx } = studio.sprites.find(({ id }) => id === span.spriteId)!.transform;
    (studio.tracks ??= []).push({
      id: id(),
      spanId: span.id,
      property: 'position',
      keyframes: [0, 60, 84, 119].map((frame, i) => ({
        id: id(),
        frame,
        value: { xPx: xPx + [0, 0, 98, 666][i], yPx },
      })),
    });
  }
  const steps = [
    'Klicka på scenen',
    'Dörrarna stängs …',
    'Tryck på en tangent',
    'Mot norr',
    'Nytt tåg om 8 s',
  ];
  const notes = [
    'Tåget väntar på resenärer',
    '1,5 sekunders väntan',
    'Körsignalen är klar',
    '37,5 bilder per sekund',
    'Klicka eller tryck för att starta om direkt',
  ];
  text('NATTÅGET', 18, 12, 175, 17);
  add(
    'Börja om',
    { kind: 'button', text: 'Börja om', action: { kind: 'goto', markerId: marker(0) } },
    510,
    322,
    144,
    46,
  );
  for (const [i, { frame }] of studio.markers.entries()) {
    const start = studio.spans.length;
    const lamp = [0, 1, 2, 2, 0][i],
      color = [red, yellow, ice][lamp];
    circle('Signal ' + i, color, 580, 81 + 38 * lamp, 34);
    block('Steg ' + i, color, 25, 313, 5, 60);
    text(steps[i], 40, 296, 465, 25);
    text(notes[i], 40, 336, 466, 14, '#adc7dc');
    for (const span of studio.spans.slice(start)) {
      span.firstFrame = frame;
      span.endFrame = studio.markers[i + 1]?.frame ?? 1800;
    }
  }
  graph.diagram.settings.studio = studio;
  return { format: 'visual-nerve-studio', formatVersion: 1, graph };
}
