import { zlibSync } from 'fflate';
import { crc32 } from '../../src/model/crc32';
import { type StudioEnvelope } from '../../src/studio/document';
import { interactiveExample } from '../../src/studio/interactive-example';

// Keep source slot numbers, including duplicates. Canvas would encode RGBA.
export function indexedBytes(
  width: number,
  height: number,
  pixels: Uint8Array,
  colors: string[],
  alpha: number[] = [],
) {
  const u32 = (n: number) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  function chunk(name: string, bytes: number[] | Uint8Array) {
    const data = Uint8Array.from([...new TextEncoder().encode(name), ...bytes]);
    return [...u32(bytes.length), ...data, ...u32(crc32(data))];
  }
  const lines = new Uint8Array((width + 1) * height);
  for (let y = 0; y < height; y++)
    lines.set(pixels.subarray(y * width, (y + 1) * width), y * (width + 1) + 1);
  return Uint8Array.from([
    137,
    80,
    78,
    71,
    13,
    10,
    26,
    10,
    ...chunk('IHDR', [...u32(width), ...u32(height), 8, 3, 0, 0, 0]),
    ...chunk(
      'PLTE',
      colors.flatMap((rgb) => [1, 3, 5].map((i) => parseInt(rgb.slice(i, i + 2), 16))),
    ),
    ...(alpha.length ? chunk('tRNS', alpha) : []),
    ...chunk('IDAT', zlibSync(lines)),
    ...chunk('IEND', []),
  ]);
}

export const day = [
  '#52c3eb',
  '#87daf2',
  '#b3e8fa',
  '#fffadd',
  '#fff2ab',
  '#73afc5',
  '#36829b',
  '#12618a',
  '#2e98bc',
  '#6eced7',
  '#f7f4df',
  '#f04e34',
  '#92273d',
  '#184463',
  '#0c3049',
  '#2da890',
  '#177873',
  '#abe2ed',
  '#ffb43d',
];
const sunset = [
  '#7659a3',
  '#e58094',
  '#ffb47e',
  '#ffca96',
  '#fff9b8',
  '#a26186',
  '#744b7b',
  '#4a4885',
  '#99588f',
  '#ec8387',
  '#ffdbb0',
  '#d6454a',
  '#93264b',
  '#472953',
  '#281f41',
  '#735584',
  '#563663',
  '#ffe0c5',
  '#ffff9a',
];
const night = [
  '#091e43',
  '#153361',
  '#315485',
  '#385888',
  '#f6fbf7',
  '#1b3969',
  '#10264e',
  '#0f2244',
  '#174072',
  '#3277a2',
  '#83b2cc',
  '#b73f4e',
  '#62254b',
  '#13203e',
  '#080e25',
  '#12516a',
  '#112c48',
  '#fdf7d4',
  '#ffdc5f',
];
// Stars and windows are invisible by day in the original PNG.
export const embedded = [...day.slice(0, 17), day[0], day[10]];

export function islandPng() {
  const w = 160,
    h = 88,
    scale = 4;
  const art = new Uint8Array(w * h);
  function rect(x: number, y: number, width: number, height: number, c: number) {
    for (let j = Math.max(0, y); j < Math.min(h, y + height); j++)
      if (x < w && x + width > 0)
        art.fill(c, j * w + Math.max(0, x), j * w + Math.min(w, x + width));
  }
  rect(0, 23, w, 11, 1);
  rect(0, 34, w, 14, 2);
  for (const [x, y] of [
    [6, 17],
    [16, 8],
    [33, 12],
    [44, 6],
    [59, 18],
    [70, 10],
    [85, 15],
    [100, 5],
    [120, 11],
    [130, 20],
    [145, 6],
    [153, 14],
  ]) {
    rect(x, y, 1, 1, 17);
    if (x % 2 === 0 && x > 10) {
      rect(x - 1, y, 3, 1, 17);
      rect(x, y - 1, 1, 3, 17);
    }
  }
  for (let d = -11; d <= 11; d++) {
    const k = Math.floor(Math.sqrt(130 - d * d));
    rect(39 - k, 29 + d, k * 2 + 1, 1, 4);
  }
  for (const [x, y, l] of [
    [-5, 20, 22],
    [22, 31, 11],
    [52, 27, 19],
    [70, 35, 12],
    [115, 23, 21],
    [140, 28, 30],
    [2, 34, 21],
  ]) {
    rect(x, y, l, 1, 3);
    rect(x + 5, y - 1, l - 7, 1, 3);
    rect(x + 7, y - 2, 4, 1, 3);
  }
  for (const [x, y] of [
    [67, 20],
    [72, 16],
    [78, 19],
  ]) {
    rect(x - 2, y, 2, 1, 13);
    rect(x, y + 1, 1, 1, 13);
    rect(x + 1, y, 2, 1, 13);
  }
  for (const [x, y, l, c] of [
    [-8, 37, 42, 5],
    [65, 38, 19, 5],
    [82, 32, 28, 5],
    [143, 34, 23, 5],
    [158, 38, 29, 6],
    [78, 40, 18, 6],
    [-4, 40, 23, 6],
  ]) {
    for (let i = 0; i < 48 - y; i++)
      rect(x - Math.floor((i * l) / (48 - y)), y + i, 2 * Math.floor((i * l) / (48 - y)) + 1, 1, c);
  }
  rect(0, 48, w, 40, 7);
  rect(0, 48, w, 4, 9);
  rect(0, 52, w, 11, 8);
  for (let i = 0; i < 105; i++)
    rect(
      (i * 73 + Math.floor(i / 3) * 17) % w,
      49 + ((i * 29 + Math.floor(i / 2) * 11) % 39),
      1 + ((i * 7) % 10),
      1,
      i % 3 === 0 ? 9 : 8,
    );
  for (let j = 0; j < 39; j += 2) {
    const size = 2 + Math.floor((40 - j) / 3);
    rect(39 - size + ((j * 13) % 9) - 4, 48 + j, 2 * size, 1, j < 21 || j % 3 === 0 ? 4 : 9);
  }
  // Granite island, grass, pines and a keeper's cottage.
  for (const [x, y, l, c] of [
    [57, 66, 103, 14],
    [62, 63, 98, 13],
    [71, 59, 89, 13],
    [84, 55, 76, 15],
    [77, 58, 50, 16],
    [101, 62, 47, 14],
    [129, 54, 31, 16],
    [147, 50, 13, 15],
    [66, 66, 27, 14],
    [135, 67, 25, 14],
  ]) {
    rect(x, y, l, 4, c);
  }
  for (const [x, y, a] of [
    [85, 46, 3],
    [79, 52, 2],
    [134, 42, 4],
    [143, 31, 6],
    [153, 38, 4],
    [158, 26, 7],
  ]) {
    rect(x, y, 1, a * 4 + 2, 14);
    for (let i = 0; i < 3; i++)
      for (let j = 0; j <= a; j++) {
        const r = Math.floor((j * (i + 2)) / 4);
        rect(x - r, y + a * i + j, 2 * r + 1, 1, 13);
        rect(x, y + a * i + j, r + 1, 1, 14);
      }
  }
  rect(111, 47, 18, 10, 10);
  rect(124, 41, 2, 5, 14);
  for (let j = 0; j < 6; j++) rect(113 - j, 42 + j, 13 + j * 2, 1, j === 5 ? 12 : 11);
  rect(116, 50, 3, 7, 13);
  rect(122, 50, 4, 3, 18);
  for (let j = 0; j < 32; j++) {
    const r = 5 + Math.floor(j / 9);
    const red = (j >= 7 && j < 13) || (j >= 21 && j < 27);
    rect(102 - r, 25 + j, 2 * r + 1, 1, red ? 11 : 10);
    rect(102 + Math.floor(r / 3), 25 + j, r - Math.floor(r / 3) + 1, 1, red ? 12 : 5);
  }
  for (const y of [28, 42, 49]) rect(100, y, 2, y === 49 ? 8 : 3, 14);
  rect(95, 25, 15, 2, 13);
  rect(93, 23, 19, 2, 14);
  rect(93, 20, 19, 1, 14);
  for (const x of [93, 96, 108, 111]) rect(x, 20, 1, 4, 14);
  rect(97, 14, 11, 9, 14);
  rect(98, 16, 9, 7, 18);
  rect(100, 16, 1, 7, 13);
  rect(105, 16, 1, 7, 13);
  for (let j = 0; j < 5; j++) rect(100 - j, 10 + j, 5 + j * 2, 1, j === 4 ? 14 : 11);
  rect(102, 6, 1, 5, 14);
  rect(102, 6, 5, 2, 11);
  // A second island and rocks at the bottom of the frame.
  for (const [x, y, l] of [
    [0, 80, 15],
    [0, 83, 27],
    [0, 86, 33],
    [50, 84, 8],
    [52, 82, 4],
    [145, 80, 15],
    [138, 83, 22],
    [107, 77, 9],
    [80, 72, 5],
  ])
    rect(x, y, l, 3, 14);
  const scaled = Uint8Array.from(
    { length: w * h * scale * scale },
    (_, i) => art[Math.floor(i / (w * scale * scale)) * w + Math.floor((i % (w * scale)) / scale)],
  );
  return indexedBytes(w * scale, h * scale, scaled, embedded);
}

// A single indexed Cast image. Windows and stars share source RGB with
// the walls and sky, but have independent slot numbers throughout the movie.
export async function islandMovie(): Promise<StudioEnvelope> {
  const { studio, graph, add, place, block } = interactiveExample('Lotsudden', 'Skärgården', {
    widthPx: 640,
    heightPx: 448,
    background: '#11192c',
  });
  const id = () => crypto.randomUUID();
  const sceneId = studio.scenes[0].id;
  const palettes = [day, sunset, night].map((colors, i) => {
    const castId = id();
    studio.cast.push({
      id: castId,
      name: ['Dagsljus', 'Kvällsljus', 'Nattljus'][i],
      content: { kind: 'palette', colors: [...colors] },
    });
    return castId;
  });
  studio.paletteCastId = palettes[0];
  studio.palettePoints = [
    { id: id(), sceneId, frame: 48, castId: palettes[1], fadeFrames: 36 },
    { id: id(), sceneId, frame: 120, castId: palettes[2], fadeFrames: 36 },
  ];
  studio.markers = [0, 84, 156].map((frame, i) => ({
    id: id(),
    sceneId,
    name: ['Dag', 'Kväll', 'Natt'][i],
    frame,
  }));
  studio.tempoPoints = [{ id: id(), sceneId, frame: 0, fps: 24 }];
  studio.cues = [
    {
      id: id(),
      sceneId,
      frame: 240,
      action: { kind: 'waitInput', markerId: studio.markers[0].id },
    },
  ];
  const bytes = islandPng();
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const assetId = id(),
    castId = id();
  studio.assets.push({
    id: assetId,
    formatVersion: 1,
    mime: 'image/png',
    widthPx: 640,
    heightPx: 352,
    encoding: 'base64',
    data: btoa(String.fromCharCode(...bytes)),
    sha256: Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join(''),
    byteLength: bytes.length,
  });
  studio.cast.push({
    id: castId,
    name: 'Lotsudden.png',
    content: { kind: 'asset', assetId, paletteIndices: embedded.map((_, i) => i) },
  });
  place('Fyren', castId, 0, 0, 640, 352);
  add(
    'Titel',
    {
      kind: 'text',
      text: 'Lotsudden',
      style: {
        color: '#fffff0',
        background: 'transparent',
        textAlign: 'left',
        fontSizePx: 28,
        fontWeight: 'bold',
      },
    },
    16,
    361,
    186,
    46,
  );
  add(
    'Teknik',
    {
      kind: 'text',
      text: '19 FÄRGPLATSER   /   PNG',
      style: { color: '#97dcef', background: 'transparent', textAlign: 'left', fontSizePx: 11 },
    },
    16,
    401,
    207,
    30,
  );
  studio.markers.forEach(({ name, id: markerId, frame }, i) => {
    const x = 232 + 132 * i;
    add(name, { kind: 'button', text: name, action: { kind: 'goto', markerId } }, x, 375, 116, 44);
    block('Val ' + name, '#ffb566', x + 5, 425, 106, 4);
    const indicator = studio.spans.at(-1)!;
    indicator.firstFrame = frame;
    indicator.endFrame = studio.markers![i + 1]?.frame ?? 1800;
  });
  graph.diagram.settings.studio = studio;
  return { format: 'visual-nerve-studio', formatVersion: 1, graph };
}
