import type { StudioEnvelope, StudioVector } from '../../src/studio/document';
import { interactiveExample } from '../../src/studio/interactive-example';

// One set of artwork. The first six colors define the landscape and the last
// three travel through the windows and their reflections, one slot at a time.
export const harborColors = [
  [
    '#73d3ed',
    '#fffbcc',
    '#368caa',
    '#155476',
    '#103550',
    '#2285a3',
    '#ffe58c',
    '#ff8357',
    '#ffcf69',
  ],
  [
    '#f79578',
    '#fff1ad',
    '#b7556f',
    '#70395a',
    '#31294d',
    '#654168',
    '#ffcc7b',
    '#f75b6d',
    '#ffc8ab',
  ],
  [
    '#232657',
    '#e2f9ff',
    '#434191',
    '#302e6d',
    '#111537',
    '#171d46',
    '#2df9e7',
    '#f74698',
    '#ffca50',
  ],
];

export function harborMovie(holdSamples = false): StudioEnvelope {
  return harbor(holdSamples ? 'samples' : 'palette');
}

export function harborTempoMovie(): StudioEnvelope {
  return harbor('tempo');
}

function harbor(mode: 'samples' | 'palette' | 'tempo'): StudioEnvelope {
  const meter = mode === 'tempo';
  const title = meter ? 'Hamnpuls' : 'Neonhamnen';
  const { graph, studio, block, add } = interactiveExample(title, 'Hamnen', {
    widthPx: 640,
    heightPx: 400,
    background: harborColors[0][0],
  });
  const [sky, sun, haze, far, near, sea, ...lights] = harborColors[0];
  const id = () => crypto.randomUUID();
  const sceneId = studio.scenes[0].id;
  const palettes = harborColors.map((colors, i) => {
    const member = {
      id: id(),
      name: ['Dag', 'Skymning', 'Natt'][i],
      content: { kind: 'palette' as const, colors: [...colors] },
    };
    studio.cast.push(member);
    return member.id;
  });
  studio.paletteCastId = palettes[0];
  studio.palettePoints = [
    { id: id(), sceneId, frame: 0, castId: palettes[0] },
    { id: id(), sceneId, frame: 24, castId: palettes[1], fadeFrames: 48 },
    { id: id(), sceneId, frame: 96, castId: palettes[2] },
    {
      id: id(),
      sceneId,
      frame: 132,
      castId: palettes[2],
      cycle: { first: 6, last: 8, intervalFrames: 8 },
    },
  ];
  studio.transitionPoints = [
    {
      id: id(),
      sceneId,
      frame: 96,
      kind: 'wipe',
      direction: 'right',
      durationFrames: 24,
      area: { x: 0, y: 0, width: 100, height: 75 },
    },
  ];
  studio.markers = [0, 24, 96, 132].map((frame, i) => ({
    id: id(),
    sceneId,
    frame,
    name: ['Dag', 'Skymning', 'Natt', 'Neon'][i],
  }));
  studio.cues = (mode === 'samples' ? [48, 108, 140] : [251]).map((frame) => ({
    id: id(),
    sceneId,
    frame,
    action: { kind: 'wait', signal: 'next' },
  }));
  type Path = number[][];
  function art(name: string, color: string, paths: Path[]) {
    const content: StudioVector = {
      kind: 'vector',
      intrinsicSize: { widthPx: 640, heightPx: 300 },
      fill: { kind: 'solid', color },
      stroke: color,
      strokeWidthPx: 0,
      paths: paths.map((points) => ({
        closed: true,
        vertices: points.map(([x, y]) => ({ x, y })),
      })),
    };
    add(name, content, 0, 0, 640, 300);
  }
  const rect = (x: number, y: number, w: number, h: number) => [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ];
  // Flat sky across the upper corners makes both sides of the wipe easy to sample.
  block('Himmel', sky, 0, 0, 640, 300);
  add(
    'Solen',
    { kind: 'shape', shape: 'ellipse', style: { fill: sun, stroke: sun, strokeWidthPx: 0 } },
    373,
    30,
    112,
    112,
  );
  art('Dis', haze, [
    [
      [0, 94],
      [54, 112],
      [121, 89],
      [201, 125],
      [251, 117],
      [346, 153],
      [417, 124],
      [466, 139],
      [563, 85],
      [640, 95],
      [640, 224],
      [0, 224],
    ],
    rect(193, 42, 82, 3),
    rect(248, 34, 32, 3),
    rect(335, 79, 73, 3),
    rect(460, 63, 61, 3),
  ]);
  art('Öarna', far, [
    [
      [0, 175],
      [29, 154],
      [100, 164],
      [157, 142],
      [181, 144],
      [280, 175],
      [320, 171],
      [418, 192],
      [486, 159],
      [502, 162],
      [611, 120],
      [640, 126],
      [640, 229],
      [0, 229],
    ],
  ]);
  const blocks: Path[] = [rect(0, 193, 245, 21), rect(458, 192, 182, 22)];
  const windows: Path[][] = [[], [], []];
  for (const [x, y, w, cols] of [
    [0, 121, 45, 3],
    [50, 99, 36, 2],
    [92, 138, 29, 2],
    [127, 67, 48, 3],
    [182, 132, 34, 2],
    [473, 147, 32, 2],
    [511, 109, 47, 3],
    [564, 75, 36, 2],
    [606, 121, 34, 2],
  ]) {
    blocks.push(rect(x, y, w, 195 - y));
    for (let row = 0; row < Math.min(5, Math.floor((189 - y) / 15)); row++) {
      for (let col = 0; col < cols; col++) {
        if ((row * 3 + col + x) % 5 === 0) continue;
        windows[(row + col + Math.floor(x / 40)) % 3].push(
          rect(x + 7 + col * 12, y + 10 + row * 15, 6, 7),
        );
      }
    }
  }
  art('Kajen', near, [
    ...blocks,
    rect(140, 57, 23, 11),
    rect(150, 33, 3, 26),
    rect(580, 48, 3, 29),
  ]);
  block('Havet', sea, 0, 214, 640, 86);
  art('Speglingar', far, [
    rect(0, 214, 245, 6),
    rect(458, 214, 182, 6),
    rect(7, 226, 147, 4),
    rect(119, 242, 80, 5),
    rect(490, 230, 128, 4),
    rect(544, 246, 96, 4),
    rect(38, 265, 87, 3),
    rect(318, 259, 92, 3),
  ]);
  art('Solstrimma', sun, [
    rect(371, 218, 108, 3),
    rect(391, 226, 67, 3),
    rect(402, 234, 64, 3),
    rect(385, 243, 57, 3),
    rect(412, 252, 31, 3),
    rect(396, 269, 29, 3),
    rect(421, 285, 14, 2),
  ]);
  for (let i = 0; i < 3; i++) {
    const x = [54, 136, 189][i],
      r = [477, 525, 579][i];
    art('Ljus ' + (i + 1), lights[i], [
      ...windows[i],
      rect(x, 224 + i * 5, 24, 4),
      rect(x - 9, 242 + i * 5, 32, 4),
      rect(x + 5, 257 + i * 5, 17, 3),
      rect(r, 225 + i * 3, 40, 4),
      rect(r + 10, 244 + i * 5, 22, 3),
      rect(r + 4, 265 + i * 5, 18, 3),
    ]);
  }
  art('Segel', sun, [
    [
      [238, 211],
      [309, 109],
      [309, 211],
    ],
    [
      [317, 147],
      [361, 211],
      [317, 211],
    ],
  ]);
  art('Segelbåt', near, [
    [
      [226, 217],
      [375, 217],
      [342, 236],
      [260, 236],
    ],
    rect(311, 99, 4, 119),
    rect(271, 246, 64, 4),
  ]);
  art('Vimpel', lights[1], [
    [
      [315, 99],
      [350, 106],
      [315, 113],
    ],
  ]);
  block('Kontroller', '#0d172b', 0, 300, 640, 100);
  add(
    'Titel',
    {
      kind: 'text',
      text: title,
      style: {
        fontSizePx: 21,
        color: '#f9f8ed',
        fontWeight: 'bold',
        background: 'transparent',
        textAlign: 'left',
      },
    },
    14,
    meter ? 306 : 322,
    175,
    54,
  );
  studio.markers.forEach(({ name, id: markerId }, i) =>
    add(
      name,
      { kind: 'button', text: name, action: { kind: 'goto', markerId } },
      189 + i * 110,
      328,
      102,
      44,
    ),
  );
  // This member has no authored placement. Only the movie script puts it on the mast.
  studio.cast.push({
    id: id(),
    name: 'Lanterna',
    content: {
      kind: 'shape',
      shape: 'ellipse',
      style: { fill: lights[0], stroke: lights[0], strokeWidthPx: 0 },
    },
  });
  const placeMeter = meter
    ? '\n  place sprite 2 from member "Bildtakt" at 14, 346 size 165, 40'
    : '';
  const definition = {
    id: id(),
    name: 'Hamnsignaler',
    version: 4,
    source: `on startMovie
  place sprite 1 from member "Lanterna" at 306, 87 size 14, 14${placeMeter}
  draw ellipse "Västra fyren" at 145, 22 size 13, 13 color "#ffe58c"
  draw ellipse "Östra fyren" at 575, 37 size 13, 13 color "#ff8357"
  draw line "Våg" from 284, 258 to 311, 258 width 3 color "#ffcf69"
end`,
  };
  studio.movieBehaviors = [
    { id: id(), definitionId: definition.id, enabled: true, parameters: {} },
  ];
  const definitions = [definition];
  if (meter) {
    studio.tempoPoints = studio.markers.map(({ frame }, i) => ({
      id: id(),
      sceneId,
      frame,
      fps: [24, 29.97, 12, 48][i],
    }));
    studio.cues = [
      {
        id: id(),
        sceneId,
        frame: 251,
        action: { kind: 'waitInput', markerId: studio.markers[0].id },
      },
    ];
    studio.cast.push({
      id: id(),
      name: 'Bildtakt',
      content: {
        kind: 'text',
        text: 'fps',
        style: {
          fontSizePx: 17,
          fontWeight: 'bold',
          background: 'transparent',
          color: '#68efcd',
          textAlign: 'left',
        },
      },
    });
    const gauge = {
      id: id(),
      name: 'Taktmätare',
      version: 4,
      source: `parameter x as number
on frameEntered
  set text of sprite 2 to concat(asText(the frameTempo), " fps")
  draw rectangle "Aktiv del" at x, 380 size 94, 4 color "#68efcd"
end`,
    };
    definitions.push(gauge);
    studio.frameBehaviors = studio.markers.map(({ frame }, i) => ({
      id: id(),
      sceneId,
      frame,
      definitionId: gauge.id,
      enabled: true,
      parameters: { x: 193 + 110 * i },
    }));
  }
  graph.diagram.settings.behaviors = { definitions, bindings: [] };
  graph.diagram.settings.studio = studio;
  return { format: 'visual-nerve-studio', formatVersion: 1, graph };
}
