// Skymningspost. A three-second loop with two signals sharing one GIF slot.
// The 32nd global entry is padding. A local table supplies the last unique RGB.
const sunset = [
  '423164',
  '695087',
  '976397',
  'ca7294',
  'ec8584',
  'ff9a6b',
  'ffbc70',
  'ffda84',
  'ffeca9',
  'fff8cc',
  'ad6584',
  '805279',
  '59406a',
  '353059',
  '211f40',
  '121831',
  'bd7593',
  '945b87',
  '6d5287',
  '474273',
  '302f58',
  '6e2d4d',
  'ad3754',
  'eb4c4a',
  'ff7651',
  '824557',
  'c77447',
  'ee9e56',
  'ffe5aa',
  'fff4d8',
  'd73e42',
  'fff7ec',
];
export const skymningspostNight = [
  '0c142e',
  '142347',
  '1d3260',
  '244577',
  '2b5b89',
  '35729b',
  '54a3b2',
  '84c6c7',
  'bdede3',
  'e9fff7',
  '224a71',
  '173559',
  '15284b',
  '111d39',
  '0a1429',
  '060c1e',
  '255375',
  '204260',
  '193755',
  '122745',
  '101f39',
  '3e2045',
  '7b2555',
  'b93757',
  'ef696b',
  '624059',
  'a55851',
  'eda064',
  'ffcd80',
  'ffecc2',
  'fb765b',
  'fffbd9',
].map((rgb) => '#' + rgb);

const width = 320,
  height = 180;

function paint(frame: number) {
  const phase = (frame * Math.PI) / 18;
  const pixels = new Uint8Array(width * height);
  function stripe(x: number, y: number, w: number, color: number) {
    if (y < 0 || y >= height || x + w <= 0 || x >= width) return;
    pixels.fill(color, y * width + Math.max(x, 0), y * width + Math.min(width, x + w));
  }
  function box(x: number, y: number, w: number, h: number, color: number) {
    for (let i = 0; i < h; i++) stripe(x, y + i, w, color);
  }
  function line(x: number, y: number, u: number, v: number, color: number) {
    const n = Math.max(1, Math.abs(u - x), Math.abs(v - y));
    for (let i = 0; i <= n; i++)
      stripe(Math.round(x + ((u - x) * i) / n), Math.round(y + ((v - y) * i) / n), 1, color);
  }
  function oval(x: number, y: number, w: number, h: number, color: number) {
    for (let i = -h; i <= h; i++) {
      const r = Math.round(w * Math.sqrt(1 - (i / h) ** 2));
      stripe(x - r, y + i, r * 2 + 1, color);
    }
  }

  // Powdered bands of light, with sparse checkerboard transitions.
  for (let y = 0; y < 114; y++) {
    const tier = Math.floor(y / 15);
    stripe(0, y, width, tier);
    if (y % 15 > 11)
      for (let x = y % 2; x < width; x += 2)
        if ((x + 3 * y) % 7 <= ((y % 15) - 12) * 2) stripe(x, y, 1, tier + 1);
  }
  for (let i = 1; i < 38; i++) {
    const x = (19 * i * i + 37 * i) % width,
      y = ((17 * i) % 24) + 2;
    stripe(x, y, 1, i % 3 === 0 ? 8 : 3);
    if (i % 9 === 0) {
      stripe(x - 1, y, 3, 5);
      box(x, y - 1, 1, 3, 8);
    }
  }
  for (let i = 0; i < 4; i++) oval(239, 79, 32 - i * 4, 32 - i * 4, 6 + i);

  function cloud(x: number, y: number, w: number, c: number) {
    const drift = Math.round(3 * Math.sin(phase + x));
    for (let i = 0; i < w; i++) {
      const h = Math.round(
        Math.sin((Math.PI * i) / w) * (4 + 2 * Math.sin(i / 5) + Math.cos(i / 2)),
      );
      box(x + i + drift, y - h, 1, h, c);
    }
    stripe(x + drift - 4, y, w + 9, c + 1);
    stripe(x + drift + 5, y + 2, Math.floor(w / 2), 1 + c);
    stripe(x + drift - 16, y + 2, 9, c);
  }
  cloud(10, 25, 74, 2);
  cloud(209, 36, 43, 3);
  cloud(267, 45, 70, 3);
  cloud(-20, 53, 65, 4);
  cloud(34, 69, 53, 5);
  cloud(178, 86, 49, 7);
  stripe(244, 91, 61, 7);
  stripe(218, 94, 31, 7);

  // The distant islands fade into the sun. The water mirrors the sky.
  for (let k = 0; k < 3; k++) {
    for (let x = 0; x < width; x++) {
      const ridge = 6 * Math.sin(x / 25 + k * 3) + 3 * Math.cos(x / 9 + k) + Math.sin(x / 2);
      const y = Math.round(94 + k * 8 + ridge + 12 * Math.exp(-(((x - 239) / 35) ** 2)));
      if (y < 114) box(x, y, 1, 114 - y, 10 + k);
    }
  }
  for (let y = 114; y < height; y++) {
    const tier = Math.floor((y - 114) / 14);
    stripe(0, y, width, 16 + tier);
    for (let i = 1; i < 14; i++) {
      const x = (31 * y * y + 43 * i + y * i) % width;
      const drift = Math.round(3 * Math.sin(phase + x));
      stripe(
        x + drift,
        y,
        2 + ((y + i * 7) % 13),
        i % 3 === 1 ? 17 + Math.min(3, tier) : tier ? 15 + tier : 4,
      );
    }
    for (let i = 0; i < 4; i++) {
      const x = 239 + Math.round((15 + tier * 4) * Math.sin(y * 7 + i + phase));
      const size = 1 + Math.round((5 + 4 * Math.cos(y + phase * 2 + i)) * (1 - 0.13 * tier));
      stripe(x - size, y, size * 2, (i === 0 ? 8 : 6) - tier);
    }
  }

  function pine(x: number, y: number, h: number, c: number) {
    box(x, y - h, 1, h, c);
    for (let i = 2; i < h - 1; i++) {
      const radius = Math.max(0, Math.floor(0.21 * i + (i % 5) * 0.35 - 0.4));
      stripe(x - radius, y - h + i, radius * 2 + 1, c);
    }
  }
  oval(321, 114, 55, 10, 13);
  for (let i = 0; i < 14; i++) pine(272 + i * 4, 114 - (i % 6), 7 + ((i * 3) % 13), 13);
  for (let i = 0; i < 4; i++) {
    const x = 272 + i * 12,
      y = 113 - (i % 3);
    box(x, y, 7, 5, i % 2 ? 21 : 11);
    for (let j = 0; j < 3; j++) stripe(x + 2 - j, y - 2 + j, 3 + j * 2, 14);
    stripe(x + 1, y + 2, 2, 7);
    stripe(x + 5, y + 2, 1, 7);
    stripe(x - 2, 123 + i * 2, 8, 18);
  }
  stripe(266, 121, 54, 13);

  // The light and the mast beacon flash together in the local color table.
  oval(21, 131, 76, 11, 14);
  for (let x = -6; x < 42; x += 3) pine(x, 126, 16 + ((x * x) % 24), 14);
  for (let i = 0; i < 7; i++) {
    stripe(3 + 9 * i, 142 + i * 2, 73 - 10 * i, 19);
    stripe(47 + Math.round(3 * Math.sin(i + phase)), 142 + i * 2, 7 - i, i % 2 ? 22 : 4);
  }
  for (let i = 0; i < 31; i++) {
    const r = 3 + Math.floor(i / 9);
    stripe(49 - r, 92 + i, 2 * r + 1, 13);
    stripe(50 - r, 92 + i, 2 * r, i < 10 || i >= 20 ? 3 : 21);
    stripe(49, 92 + i, r + 1, i < 10 || i >= 20 ? 28 : 23);
    if (i % 10 < 3) stripe(50, 92 + i, 1, 14);
  }
  box(45, 82, 9, 9, 14);
  box(46, 84, 7, 5, 6);
  box(48, 85, 3, 3, 30);
  stripe(43, 90, 13, 14);
  stripe(44, 82, 11, 14);
  stripe(46, 81, 7, 22);
  stripe(48, 80, 3, 14);
  box(49, 76, 1, 4, 14);
  box(60, 115, 16, 8, 22);
  for (let i = 0; i < 5; i++) stripe(63 - i, 111 + i, 10 + 2 * i, 13);
  for (let x = 62; x < 75; x += 5) box(x, 118, 2, 3, 7);
  for (let i = 0; i < 4; i++) pine(76 + i * 4, 129, 8 + i * 2, 14);
  for (let i = 0; i < 26; i++) {
    const x = 210 + 5 * i;
    const y = 184 - Math.floor((i * i) / 13);
    box(x, y, 6, 48, 15);
    pine(x, y + 5, 7 + ((i * 7) % 19) + i, 15);
  }

  // The mail dirigible. Striped silk, curved ribs and a winged envelope badge.
  const x = 144 + Math.round(8 * Math.sin(phase));
  const y = 48 - Math.round(3 * Math.sin(phase * 2));
  for (const sign of [-1, 1]) {
    for (let i = 0; i < 18; i++) {
      const w = i < 6 ? 14 : 14 - Math.floor((i - 6) * 0.7);
      stripe(x - 49, y + sign * i, w, 14);
      if (i < 16) stripe(x - 48, y + sign * i, w - 2, i % 5 === 0 ? 6 : 22);
    }
  }
  for (let i = 0; i < 25; i++) {
    const v = y - 15 + Math.round(1.7 * Math.sin(i / 4 - 2 * phase));
    box(x - 49 - i, v, 1, i < 20 ? 3 : 1, i < 3 ? 14 : 23);
  }
  for (const n of [-1, 1]) {
    line(x + n * 34, y + 10, x + n * 14, y + 27, 14);
    line(x + n * 14, y + 13, x + n * 10, y + 27, 14);
  }
  const rotor = Math.round(5 * Math.cos(phase * 4));
  line(x - 24, y + 28 - rotor, x - 24, y + 28 + rotor, 13);
  box(x - 25, y + 27, 12, 3, 14);
  box(x - 18, y + 24, 36, 7, 15);
  stripe(x - 15, y + 31, 29, 15);
  stripe(x - 18, y + 25, 37, 26);
  stripe(x - 17, y + 30, 33, 22);
  for (let i = -14; i <= 14; i += 4) box(x + i, y + 26, 2, 3, i % 3 ? 7 : 29);
  box(x + 17, y + 25, 3, 4, 28);
  stripe(x - 1, y - 22, 3, 30);
  box(x, y - 21, 1, 5, 14);
  oval(x, y, 52, 18, 14);
  for (let i = -17; i <= 17; i++) {
    const r = Math.round(50 * Math.sqrt(1 - (i / 18) ** 2));
    const shade =
      i < -12 ? 7 : i < -6 ? 29 : i < -4 ? 28 : i <= 3 ? 23 : i < 6 ? 22 : i < 11 ? 27 : 25;
    stripe(x - r, y + i, r * 2 + 1, shade);
    for (const rib of [-0.88, -0.65, -0.35, 0.35, 0.65, 0.88]) {
      stripe(x + Math.round(r * rib), y + i, 1, i < -4 ? 27 : i <= 5 ? 21 : 26);
    }
  }
  stripe(x - 38, y + 12, 76, 21);
  stripe(x - 32, y + 13, 64, 26);
  for (let i = 0; i < 3; i++) stripe(x - 15 + i * 2, y - 3 + i * 2, 31 - i * 4, 7);
  oval(x, y - 1, 9, 8, 21);
  oval(x, y - 1, 8, 7, 6);
  oval(x, y - 1, 7, 6, 22);
  box(x - 5, y - 4, 11, 7, 29);
  line(x - 5, y - 4, x, y, 22);
  line(x + 5, y - 4, x, y, 22);
  return pixels;
}

export function skymningspostGif(): Uint8Array<ArrayBuffer> {
  const text = (value: string) => Array.from(value, (c) => c.charCodeAt(0));
  const word = (value: number) => [value & 255, value >> 8];
  function table(flash: boolean) {
    return sunset.flatMap((_, i) => {
      const rgb = parseInt(sunset[i === 31 ? 0 : flash && i === 30 ? 31 : i], 16);
      return [rgb >> 16, (rgb >> 8) & 255, rgb & 255];
    });
  }
  const header = [
    ...text('GIF89a'),
    ...word(width),
    ...word(height),
    0xf4,
    0,
    0,
    ...table(false),
    0x21,
    0xff,
    11,
    ...text('NETSCAPE2.0'),
    3,
    1,
    0,
    0,
    0,
  ];
  // Clear LZW every 30 pixels, keeping all codes six bits wide.
  const frames = 36;
  const bytes = new Uint8Array(1024 + width * height * frames);
  bytes.set(header);
  let at = header.length;
  for (let i = 0; i < frames; i++) {
    const flash = i % 12 === 2 || i % 12 === 3;
    const descriptor = [
      0x21,
      0xf9,
      4,
      4,
      i % 3 === 2 ? 9 : 8,
      0,
      0,
      0,
      0x2c,
      0,
      0,
      0,
      0,
      ...word(width),
      ...word(height),
      flash ? 0x84 : 0,
      ...(flash ? table(true) : []),
      5,
    ];
    bytes.set(descriptor, at);
    at += descriptor.length;
    let block = at++,
      value = 0,
      bits = 0;
    function write(code: number) {
      value |= code << bits;
      bits += 6;
      if (bits >= 8) {
        if (at - block === 256) {
          bytes[block] = 255;
          block = at++;
        }
        bytes[at++] = value & 255;
        value >>= 8;
        bits -= 8;
      }
    }
    const pixels = paint(i);
    for (let j = 0; j < pixels.length; j++) {
      if (!(j % 30)) write(32);
      write(pixels[j]);
    }
    write(33);
    if (bits) write(0);
    bytes[block] = at - block - 1;
    bytes[at++] = 0;
  }
  bytes[at++] = 0x3b;
  return bytes.slice(0, at);
}
