// node scripts/studio-qtvr-fixture.mjs (requires the frontend Playwright Chromium)
// Original illustrated test world, with metadata per Apple QTFF (2001), pp. 159–185.
import { writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
const { chromium } = createRequire(new URL('../frontend/package.json', import.meta.url))(
  'playwright',
);

function paint(night) {
  const size = 512,
    width = 4 * size,
    height = 2 * size;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const c = canvas.getContext('2d', { alpha: false });
  let seed = 183;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const tau = Math.PI * 2;
  const gradient = (start, end, ...colors) => {
    const g = c.createLinearGradient(0, start, 0, end);
    colors.forEach((v, i) => g.addColorStop(i / (colors.length - 1), v));
    return g;
  };
  function rect(color, x, y, w, h) {
    c.fillStyle = color;
    c.fillRect(x, y, w, h);
  }
  function dot(color, x, y, r) {
    c.fillStyle = color;
    c.beginPath();
    c.arc(x, y, r, 0, tau);
    c.fill();
  }
  function shape(color, ...pts) {
    c.fillStyle = color;
    c.beginPath();
    for (const [x, y] of pts) c.lineTo(x, y);
    c.fill();
  }
  const cream = '#fff7d9',
    ink = night ? '#101931' : '#113747',
    sun = night ? '#e1faec' : '#fff8bd';
  rect(
    gradient(
      0,
      526,
      ...(night
        ? ['#091329', '#101936', '#194464', '#388a9c', '#ffbe95']
        : ['#165787', '#34a4be', '#8bdcd4', '#ffe6ab']),
    ),
    0,
    0,
    width,
    530,
  );
  if (night)
    for (let i = 0; i < 540; i++)
      dot('#fffde2bf', random() * width, 100 + random() * 343, random() ** 3 * 1.6);
  const sx = night ? 847 : 1195,
    sy = night ? 386 : 420;
  for (let i = 4; i > 0; i--) dot('#fff4c914', sx, sy, 19 + i * i * 3);
  dot(sun, sx, sy, night ? 21 : 34);
  for (let i = 0; i < 72; i++) {
    const x = 70 + random() * (width - 140),
      y = 270 + random() * 159,
      w = 10 + random() * 64;
    shape(
      night ? '#ffcfa12e' : '#fffbdd80',
      [x - w, y + 3],
      [x - w * 0.25, y - 3],
      [x - 3, y - 3],
      [x + 15, y - 11],
      [x + w * 0.57, y - 1],
      [x + w, y + 2],
    );
  }
  for (let j = 0; j < 3; j++) {
    const hills = [];
    for (let i = 0; i <= 128; i++) {
      const a = (i / 128) * tau;
      hills.push([
        (width * i) / 128,
        470 +
          14 * j +
          (27 - j * 6) *
            (Math.cos(5 * a + j + night * 4) + 0.48 * Math.sin(13 * a) + 0.24 * Math.cos(21 * a)),
      ]);
    }
    const colors = night ? ['#685973', '#46496a', '#253857'] : ['#87b6b7', '#5c919a', '#2a6372'];
    shape(colors[j], [0, 540], ...hills, [width, 540]);
  }
  rect(
    gradient(
      517,
      779,
      ...(night
        ? ['#457496', '#163b59', '#0e2443', '#0e233a']
        : ['#92d7cf', '#329baa', '#147c90', '#12546a']),
    ),
    0,
    517,
    width,
    510,
  );
  for (let i = 0; i < 3600; i++) {
    const x = random() * width,
      d = random() ** 1.7,
      y = 517 + 329 * d;
    const glow = Math.abs(x - sx) < 17 + d * 170 && random() < 0.7;
    rect(
      glow ? '#ffe9b680' : i % 3 === 0 ? '#ecfffa4d' : '#0913241b',
      x,
      y,
      (2 + random() * 24) * (d + 0.57),
      0.6 + 1.6 * d,
    );
  }
  function pine(x, y, h, color = ink) {
    rect(color, x - 1, y - h, 2, h);
    for (let i = 0; i < 3; i++)
      shape(
        color,
        [x, y - h + i * h * 0.19],
        [x - h * (0.12 + i * 0.046), y - h * 0.53 + i * h * 0.25],
        [x + h * (0.12 + i * 0.046), y - h * 0.53 + i * h * 0.25],
      );
  }
  function island(x, y, w, h) {
    const points = Array.from({ length: 26 }, (_, i) => [
      x + w * (i / 12.5 - 1),
      y - (0.9 + 0.3 * random()) * h * Math.sin((Math.PI * i) / 25),
    ]);
    shape(ink, ...points, [x - w * 0.81, y + 3]);
    for (const [x, y] of points.slice(3, 22)) pine(x, y + 5, 9 + random() * 27);
  }
  for (const x of [256, 499, 705, 1304, 1544, 1744])
    island(x, 532 + random() * 20, 74 + random() * 64, 17 + random() * 24);
  function house(x, y, w, h, color) {
    const roof = '#c14c3a';
    rect(color, x, y - h, w, h);
    rect('#0d1d3666', x, y - h, w * 0.32, h);
    shape(
      roof,
      [x - 4, y - h],
      [x + 6, y - h - w * 0.29],
      [x + w - 9, y - h - w * 0.29],
      [x + w + 3, y - h],
    );
    shape('#782f34', [x - 4, y - h], [x + 6, y - h - w * 0.29], [x + w * 0.34, y - h]);
    for (let i = 0; i < 3; i++)
      rect(night ? '#ffcd68' : ink, x + 4 + w * i * 0.32, y - h + 5, 4, 8);
    rect(ink, x + w * 0.55, y - 13, 6, 13);
    rect('#512b2e', x + w * 0.72, y - h - w * 0.31, 6, -6);
  }
  const lx = night ? 1640 : 1024,
    hx = night ? 1024 : 445;
  island(hx, 548, 144, 31);
  for (let i = 0; i < 6; i++)
    house(hx - 100 + i * 32, 530, 31, 20 + random() * 21, ['#e85f43', '#fff0bc', '#d57c40'][i % 3]);
  house(hx - 42, 542, 50, 37, '#bc4a43');
  house(hx + 12, 542, 62, 43, '#ffd7a0');
  for (let i = -6; i <= 6; i++) rect(ink, hx + 18 * i, 542, 3, 14);
  rect('#844e32', hx - 110, 541, 220, 4);
  island(lx, 560, 107, 28);
  c.save();
  c.translate(lx, 0);
  house(21, 539, 50, 28, '#ffdea6');
  shape(cream, [-22, 541], [-13, 431], [13, 431], [22, 541]);
  shape('#e75237', [-20, 511], [-18, 486], [18, 486], [20, 511]);
  shape('#e75237', [-16, 463], [-13, 438], [13, 438], [16, 463]);
  shape('#24384e3b', [-22, 541], [-13, 431], [1, 431], [-4, 541]);
  rect(ink, -20, 429, 40, 8);
  rect(ink, -14, 408, 28, 21);
  rect('#ffdb80', -11, 411, 22, 14);
  rect(ink, -2, 410, 3, 19);
  rect(ink, -1, 388, 2, 18);
  shape('#bc3b2e', [-19, 409], [0, 392], [19, 409]);
  dot(ink, 0, 394, 3);
  for (const y of [469, 492]) rect(ink, -3, y, 6, 10);
  rect(ink, -4, 524, 9, 16);
  c.restore();
  function sail(x, y, h) {
    rect(ink, x, y - h, 1.8, h);
    shape('#f9efce', [x - 2, y - h + 3], [x - h * 0.46, y - 10], [x - 2, y - 8]);
    shape('#e97742', [x + 3, y - h + 16], [x + 3, y - 6], [x + h * 0.32, y - 9]);
    shape(ink, [x - h * 0.48, y], [x + h * 0.36, y], [x + h * 0.26, y + 8], [x - h * 0.37, y + 8]);
    rect('#ffffff6e', x - h * 0.47, y + 12, h * 0.96, 1.5);
  }
  for (const [x, y, s] of [
    [134, 544, 56],
    [785, 589, 100],
    [1177, 582, 71],
    [1412, 571, 58],
    [1840, 624, 112],
  ])
    sail(x, y, s);
  for (let i = 0; i < 54; i++) {
    const x = random() * width,
      y = 330 + random() * 130,
      s = random() * 9 + 3;
    shape(ink, [x - s, y - s * 0.45], [x, y - 1], [x + s, y - s * 0.45], [x, y + s * 0.27]);
  }
  for (let i = 0; i < 17; i++) {
    const x = 42 + i * 121,
      y = 723 + 52 * Math.sin(i * 3.1) + 62 * random();
    shape(
      '#0b2739',
      [x - 79, height],
      [x - 58, y + 10],
      [x - 3, y - 25],
      [x + 66, y],
      [x + 83, height],
    );
    pine(x, y + 16, 70 + random() * 88);
  }
  // Resample the equirectangular drawing onto the six standard cube faces.
  const source = c.getImageData(0, 0, width, height).data;
  canvas.width = canvas.height = size;
  return Array.from({ length: 6 }, (_, face) => {
    const image = c.createImageData(size, size);
    for (let i = 0; i < size * size; i++) {
      const a = (((i % size) + 0.5) / size) * 2 - 1,
        b = ((Math.floor(i / size) + 0.5) / size) * 2 - 1;
      const [x, y, z] = [
        [a, -b, 1],
        [1, -b, -a],
        [-a, -b, -1],
        [-1, -b, a],
        [a, 1, b],
        [a, -1, -b],
      ][face];
      const u = Math.floor((0.5 + Math.atan2(x, z) / tau) * width) % width;
      const v = Math.floor((0.5 - Math.atan2(y, Math.hypot(x, z)) / Math.PI) * height);
      image.data.set(source.subarray((v * width + u) * 4, (v * width + u) * 4 + 4), i * 4);
    }
    c.putImageData(image, 0, 0);
    return canvas.toDataURL('image/jpeg', 0.965).split(',')[1];
  });
}

const bytes = (...args) =>
  Buffer.concat(args.map((v) => (typeof v === 'string' ? Buffer.from(v, 'latin1') : v)));
const zeros = (n) => Buffer.alloc(n);
function fields(size, method, vals) {
  const b = zeros(size * vals.length);
  vals.forEach((v, i) => b[method](v, i * size));
  return b;
}
const u16 = (...v) => fields(2, 'writeUInt16BE', v);
const u32 = (...v) => fields(4, 'writeUInt32BE', v);
const float = (...v) => fields(4, 'writeFloatBE', v);
function atom(type, ...parts) {
  const b = bytes(type, ...parts);
  return bytes(u32(4 + b.length), b);
}
const leaf = (type, ...data) => atom(type, u32(1, 0, 0), ...data);
const branch = (type, id, ...children) => atom(type, u32(id, children.length, 0), ...children);
const qt = (...children) => bytes(zeros(12), branch('sean', 1, ...children));
const version = u16(2, 0);
const string = (s) => leaf('vrsg', u16(0, s.length), s);
const nodes = ['Harbor', 'Lighthouse'];
const world = qt(
  leaf('vrsc', version, u32(1, 1, 0, 0, 0)),
  string('Archipelago'),
  branch(
    'vrnp',
    1,
    ...nodes.map((_, i) => branch('vrni', i + 1, leaf('nloc', version, 'pano', zeros(16)))),
  ),
);
const maskSide = 128;
function mask(id, face) {
  const indices = zeros(maskSide ** 2);
  if (face === 0)
    for (let y = 44; y < 84; y++) indices.fill(id, y * maskSide + 48, y * maskSide + 80);
  return indices;
}
function node(name, i) {
  const target = 2 - i;
  return qt(
    leaf('ndhd', version, 'pano', u32(i + 1, 1, 0, 0, 0)),
    string(name),
    branch(
      'hspa',
      1,
      branch(
        'hots',
        i + 1,
        leaf(
          'hsin',
          version,
          'link',
          u32(1, 0, 0, 0, 0),
          float(0, 0, 60, 0, 0),
          u16(176, 192, 336, 320),
          zeros(12),
        ),
        string(nodes[target - 1]),
        leaf('link', version, u32(target), zeros(64)),
      ),
    ),
  );
}
const panorama = qt(
  leaf(
    'pdat',
    version,
    u32(1, 1),
    float(0, 360, -45, 45, 5, 90, 0, 0, 60),
    u32(2048, 512),
    u16(4, 1),
    u32(maskSide * 4, maskSide),
    u16(4, 1),
    u32(1),
    'cube',
    u32(0),
  ),
  leaf('cuvw', float(0, 360, -90, 90, 20, 110, 0, 0, 60)),
);
const matrix = u32(65536, 0, 0, 0, 65536, 0, 0, 0, 1073741824);
const timeScale = 600,
  total = 1200;
const ftyp = atom('ftyp', 'qt  ', u32(0), 'qt  ');
const samples = [];
let next = ftyp.length + 8;
function video(type, side, depth) {
  return atom(
    type,
    zeros(6),
    u16(1, 0, 0),
    'appl',
    u32(0, 1024),
    u16(side, side),
    u32(72 << 16, 72 << 16, 0),
    u16(1),
    zeros(32),
    u16(depth, 65535),
  );
}
function track(id, type, description, frames, references) {
  const visual = type === 'vide',
    size = id === 3 ? 512 : maskSide;
  const w = visual ? size : 800,
    h = visual ? size : 480;
  const header = atom(
    'tkhd',
    u32(visual ? 0 : 3, 0, 0, id, 0, total),
    zeros(16),
    matrix,
    u32(w << 16, h << 16),
  );
  const media = atom('mdhd', u32(0, 0, 0, timeScale, total), u16(0, 0));
  const handler = atom('hdlr', u32(0), 'mhlr', type, 'appl', zeros(9));
  const info = visual ? atom('vmhd', u32(1), zeros(8)) : atom('gmhd', atom('gmin', zeros(16)));
  const data = atom('dinf', atom('dref', u32(0, 1), atom('alis', u32(1))));
  const table = atom(
    'stbl',
    atom('stsd', u32(0, 1), description),
    atom('stts', u32(0, 1, frames.length, total / frames.length)),
    atom('stsc', u32(0, 1, 1, frames.length, 1)),
    atom('stsz', u32(0, 0, frames.length, ...frames.map((f) => f.length))),
    atom('stco', u32(0, 1, next)),
  );
  for (const frame of frames) {
    samples.push(frame);
    next += frame.length;
  }
  const minf = atom(
    'minf',
    info,
    atom('hdlr', u32(0), 'dhlr', 'alis', 'appl', zeros(9)),
    data,
    table,
  );
  return atom('trak', header, references || zeros(0), atom('mdia', media, handler, minf));
}

const browser = await chromium.launch();
const panoramas = [];
try {
  const page = await browser.newPage();
  for (const night of [false, true])
    for (const face of await page.evaluate(paint, night))
      panoramas.push(Buffer.from(face, 'base64'));
} finally {
  await browser.close();
}
const movie = atom(
  'moov',
  atom(
    'mvhd',
    u32(0, 0, 0, timeScale, total, 65536),
    u16(256),
    zeros(10),
    matrix,
    zeros(24),
    u32(5),
  ),
  track(1, 'qtvr', atom('qtvr', zeros(8), world), nodes.map(node)),
  track(
    2,
    'pano',
    atom('pano', zeros(8)),
    [panorama, panorama],
    atom('tref', atom('imgt', u32(3)), atom('hott', u32(4))),
  ),
  track(3, 'vide', video('jpeg', 512, 24), panoramas),
  track(
    4,
    'vide',
    video('raw ', maskSide, 8),
    panoramas.map((_, i) => mask(i < 6 ? 1 : 2, i % 6)),
  ),
  atom('udta', atom('ctyp', 'qtvr')),
);
const output = bytes(ftyp, atom('mdat', ...samples), movie);
await writeFile(
  new URL('../frontend/tests/fixtures/studio/archipelago.mov', import.meta.url),
  output,
);
