import { readFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { crc32 } from '../src/model/crc32';
import type { StudioAssetV1 } from '../src/studio/document';
import { decodeBitmapPng, encodeBitmapPng } from '../src/studio/bitmap';
import { decodeMattePng, decodeRgbaPng } from '../src/studio/matte-png';

const signature = Buffer.from('89504e470d0a1a0a', 'hex');
function u32(number: number) {
  const out = Buffer.alloc(4);
  out.writeUInt32BE(number);
  return out;
}

function chunk(name: string, payload: Uint8Array | number[] = []) {
  const data = Buffer.concat([Buffer.from(name), Buffer.from(payload)]);
  return Buffer.concat([u32(payload.length), data, u32(crc32(data))]);
}

function asset(bytes: Buffer): StudioAssetV1 {
  return {
    id: crypto.randomUUID(),
    formatVersion: 1,
    mime: 'image/png',
    encoding: 'base64',
    data: bytes.toString('base64'),
    byteLength: bytes.length,
    widthPx: bytes.readUInt32BE(16),
    heightPx: bytes.readUInt32BE(20),
    sha256: '0'.repeat(64),
  };
}

function image(
  width: number,
  height: number,
  depth: number,
  color: number,
  rows: number[],
  options: {
    interlace?: number;
    before?: Buffer[];
    compressed?: Buffer;
    between?: Buffer[];
    after?: Buffer[];
  } = {},
) {
  const header = Buffer.concat([
    u32(width),
    u32(height),
    Buffer.from([depth, color, 0, 0, options.interlace ?? 0]),
  ]);
  const data = options.compressed ?? deflateSync(Buffer.from(rows));
  return asset(
    Buffer.concat([
      signature,
      chunk('IHDR', header),
      ...(options.before ?? []),
      chunk('IDAT', data.subarray(0, 4)),
      ...(options.between ?? []),
      chunk('IDAT', data.subarray(4)),
      ...(options.after ?? []),
      chunk('IEND'),
    ]),
  );
}

it('agrees with independently decoded RGBA and indexed Studio PNG masks', () => {
  // Row-major masks generated separately from Pillow RGBA samples.
  for (const [file, count, checksum] of [
    ['parcel', 24218, 0xd6e7a5c7],
    ['harbor', 345600, 0x6076822f],
  ] as const) {
    const fixture = asset(readFileSync('src/studio/template-fixtures/' + file + '.png'));
    const mask = decodeMattePng(fixture);
    expect(mask.length).toBe(fixture.widthPx * fixture.heightPx);
    expect(mask.reduce((sum, n) => sum + n, 0)).toBe(count);
    expect(crc32(mask)).toBe(checksum);
  }
});

it.each([
  ['parcel', 0x6e37ae37],
  ['harbor', 0x4860f429],
] as const)(
  'round trips the original straight RGBA of %s through deterministic PNG',
  (file, checksum) => {
    const fixture = asset(readFileSync('src/studio/template-fixtures/' + file + '.png'));
    const bitmap = decodeBitmapPng(fixture);
    // Independent CRCs from FFmpeg's raw RGBA output for the stored PNGs.
    expect(crc32(new Uint8Array(bitmap.data.buffer))).toBe(checksum);
    const bytes = encodeBitmapPng(bitmap);
    expect(Buffer.from(encodeBitmapPng(bitmap)).equals(bytes)).toBe(true);
    const saved = asset(Buffer.from(bytes));
    expect(saved.widthPx).toBe(fixture.widthPx);
    expect(saved.heightPx).toBe(fixture.heightPx);
    expect(Buffer.from(decodeRgbaPng(saved)).equals(new Uint8Array(bitmap.data.buffer))).toBe(true);
    expect(Buffer.from(decodeMattePng(saved)).equals(decodeMattePng(fixture))).toBe(true);
  },
);

it.each([
  [1, '110/001'],
  [2, '011/100'],
  [3, '100/011'],
  [4, '001/110'],
  [5, '10/10/01'],
  [6, '01/01/10'],
  [7, '10/01/01'],
  [8, '01/10/10'],
  [9, '110/001'],
] as const)(
  'maps PNG eXIf orientation %i to the same display dimensions as Cast',
  (orientation, rows) => {
    for (const header of [
      '49492a000800000001001201030001000000',
      '4d4d002a0000000800010112000300000001',
    ]) {
      const tag = Buffer.alloc(8);
      if (header.startsWith('49')) tag.writeUInt16LE(orientation);
      else tag.writeUInt16BE(orientation);
      const exif = chunk('eXIf', Buffer.concat([Buffer.from(header, 'hex'), tag]));
      const expected = rows.split('/');
      const png = image(3, 2, 8, 0, [0, 0, 0, 255, 0, 255, 255, 0], { before: [exif] });
      if (expected.length === 3) expect(() => decodeMattePng(png)).toThrow('mismatched dimensions');
      const oriented = {
        ...png,
        widthPx: expected[0].length,
        heightPx: expected.length,
      };
      const mask = decodeMattePng(oriented);
      expect(mask.join('')).toEqual(expected.join(''));
      const painted = decodeBitmapPng(oriented);
      expect([...painted.data]).toEqual(
        [...mask].flatMap((ink) => (ink ? [0, 0, 0, 255] : [255, 255, 255, 255])),
      );
      expect(decodeBitmapPng(asset(Buffer.from(encodeBitmapPng(painted))))).toEqual(painted);
    }
  },
);

it('applies all five PNG filters and keeps scanlines in row order', () => {
  const rows = [
    0, 255, 0, 100, 255, 1, 0, 255, 0, 4, 2, 255, 0, 2, 252, 3, 129, 128, 128, 128, 4, 255, 1, 255,
    1,
  ];
  expect([...decodeMattePng(image(4, 5, 8, 0, rows))]).toEqual([
    0, 1, 1, 0, 1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 1, 0, 0, 1, 0, 1,
  ]);
});

it('tests exact white and nonzero alpha at the original 8- and 16-bit precision', () => {
  expect([
    ...decodeMattePng(
      image(4, 1, 8, 6, [0, 255, 255, 255, 255, 255, 254, 255, 1, 0, 0, 0, 0, 0, 0, 0, 1]),
    ),
  ]).toEqual([0, 1, 0, 1]);
  expect([
    ...decodeMattePng(
      image(
        3,
        1,
        16,
        6,
        [
          0, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 254, 0, 1, 0, 1, 0, 2,
          0, 3, 0, 0,
        ],
      ),
    ),
  ]).toEqual([0, 1, 0]);
  expect([...decodeMattePng(image(3, 1, 8, 4, [0, 255, 255, 0, 0, 2, 1]))]).toEqual([0, 0, 1]);
  expect([
    ...decodeMattePng(image(3, 1, 16, 4, [0, 255, 255, 0, 1, 255, 254, 0, 1, 0, 1, 0, 0])),
  ]).toEqual([0, 1, 0]);
});

it('preserves hidden RGB and straight alpha when unpacking palette, grayscale and high precision samples', () => {
  const palette = chunk('PLTE', [12, 14, 16, 30, 40, 50, 255, 255, 255, 100, 120, 255]);
  expect([
    ...decodeRgbaPng(image(4, 1, 2, 3, [0, 0x1b], { before: [palette, chunk('tRNS', [0, 1])] })),
  ]).toEqual([12, 14, 16, 0, 30, 40, 50, 1, 255, 255, 255, 255, 100, 120, 255, 255]);
  expect([
    ...decodeRgbaPng(image(4, 1, 2, 0, [0, 0x1b], { before: [chunk('tRNS', [0, 1])] })),
  ]).toEqual([0, 0, 0, 255, 85, 85, 85, 0, 170, 170, 170, 255, 255, 255, 255, 255]);
  expect([...decodeRgbaPng(image(2, 1, 8, 4, [0, 97, 0, 149, 82]))]).toEqual([
    97, 97, 97, 0, 149, 149, 149, 82,
  ]);
  expect([...decodeRgbaPng(image(1, 1, 16, 6, [0, 0, 0, 128, 128, 255, 255, 127, 127]))]).toEqual([
    0, 128, 255, 127,
  ]);
  // Compare tRNS before quantizing two similar 16-bit colors to the same RGB bytes.
  expect([
    ...decodeRgbaPng(
      image(2, 1, 16, 2, [0, 1, 2, 3, 4, 5, 6, 1, 2, 3, 4, 5, 7], {
        before: [chunk('tRNS', [1, 2, 3, 4, 5, 6])],
      }),
    ),
  ]).toEqual([1, 3, 5, 0, 1, 3, 5, 255]);
});

it('unpacks grayscale and palette pixels, honoring tRNS and default opaque entries', () => {
  expect([
    ...decodeMattePng(image(4, 1, 2, 0, [0, 0x1b], { before: [chunk('tRNS', [0, 1])] })),
  ]).toEqual([1, 0, 1, 0]);
  expect([...decodeMattePng(image(3, 1, 4, 0, [0, 0xf5, 0x0f]))]).toEqual([0, 1, 1]);
  expect([
    ...decodeMattePng(
      image(3, 1, 16, 0, [0, 1, 2, 1, 3, 255, 255], { before: [chunk('tRNS', [1, 2])] }),
    ),
  ]).toEqual([0, 1, 0]);
  const palette = chunk('PLTE', [0, 0, 0, 30, 40, 50, 255, 255, 255, 100, 120, 255]);
  expect([
    ...decodeMattePng(image(4, 1, 2, 3, [0, 0x1b], { before: [palette, chunk('tRNS', [0, 1])] })),
  ]).toEqual([0, 1, 0, 1]);
  expect([
    ...decodeMattePng(
      image(3, 1, 8, 2, [0, 10, 20, 30, 10, 20, 31, 255, 255, 255], {
        before: [chunk('tRNS', [0, 10, 0, 20, 0, 30])],
      }),
    ),
  ]).toEqual([0, 1, 0]);
  expect([
    ...decodeMattePng(
      image(2, 1, 16, 2, [0, 1, 2, 3, 4, 5, 6, 1, 2, 3, 4, 5, 7], {
        before: [chunk('tRNS', [1, 2, 3, 4, 5, 6])],
      }),
    ),
  ]).toEqual([0, 1]);
});

it('decodes all seven Adam7 passes independently and skips empty passes', () => {
  const passes = [
    [2, 0],
    [2, 0x80],
    [2, 0xc0],
    [2, 0x80, 0, 0],
    [2, 0],
    [2, 0x80, 0, 0x40, 0, 0xc0],
    [2, 0xc0, 0, 0xa0],
  ];
  const png = image(5, 5, 1, 0, passes.flat(), { interlace: 1 });
  const mask = decodeMattePng(png);
  expect([...mask]).toEqual([
    1, 0, 0, 1, 0, 0, 0, 1, 1, 1, 1, 1, 1, 0, 1, 0, 1, 0, 1, 1, 0, 0, 1, 0, 0,
  ]);
  expect([...decodeRgbaPng(png)]).toEqual(
    [...mask].flatMap((ink) => (ink ? [0, 0, 0, 255] : [255, 255, 255, 255])),
  );
  expect([...decodeMattePng(image(1, 1, 8, 2, [0, 0, 0, 0], { interlace: 1 }))]).toEqual([1]);
});

it('rejects invalid headers, incompatible images and metadata mismatches before inflating', () => {
  const good = image(1, 1, 8, 0, [0, 1]);
  for (const bad of [
    { ...good, mime: 'image/webp' as const },
    { ...good, widthPx: 2 },
    { ...good, heightPx: 0 },
    { ...good, widthPx: 1.5 },
    { ...good, widthPx: 4097 },
    { ...good, widthPx: 4096, heightPx: 4096 },
    { ...good, byteLength: 2 * 1024 * 1024 + 1 },
    { ...good, data: '!' + good.data.slice(1) },
    image(1, 1, 2, 2, [0, 1]),
    image(1, 1, 8, 5, [0, 1]),
    image(1, 1, 8, 0, [0, 1], { interlace: 2 }),
    image(1, 1, 8, 0, [0, 1], { before: [chunk('acTL', [0, 0, 0, 2, 0, 0, 0, 0])] }),
    image(1, 1, 8, 0, [0, 1], { after: [chunk('fdAT')] }),
    image(1, 1, 8, 0, [0, 1], { before: [chunk('XXXX')] }),
  ])
    expect(() => decodeMattePng(bad)).toThrow(/PNG/);
});

it('checks chunk structure, palette indexes, both checksums and exact bounded expansion', () => {
  const corrupt = deflateSync(Buffer.from([0, 2]));
  corrupt[corrupt.length - 1] ^= 1;
  const bytes = Buffer.from(image(1, 1, 8, 0, [0, 1]).data, 'base64');
  for (const index of [0, 24, bytes.length - 1]) {
    const damaged = Buffer.from(bytes);
    damaged[index] ^= 1;
    expect(() => decodeMattePng(asset(damaged))).toThrow(/PNG/);
  }
  for (const bad of [
    asset(bytes.subarray(0, -1)),
    asset(Buffer.concat([bytes, Buffer.from([0])])),
    image(1, 1, 8, 0, [5, 1]),
    image(1, 1, 8, 0, [0, 1], { between: [chunk('tEXt')] }),
    image(1, 1, 8, 0, [0, 1], { before: [chunk('IDAT'), chunk('tRNS', [0, 0])] }),
    image(1, 1, 8, 3, [0, 0]),
    image(1, 1, 8, 3, [0, 1], { before: [chunk('PLTE', [1, 2, 3])] }),
    image(1, 1, 8, 0, [0, 0], { before: [chunk('tRNS', [1, 0])] }),
    image(1, 1, 8, 4, [0, 0, 255], { before: [chunk('tRNS', [0, 1])] }),
    image(1, 1, 8, 0, [], { compressed: corrupt }),
    image(1, 1, 8, 0, [], { compressed: Buffer.alloc(16) }),
    image(1, 1, 8, 0, [0]),
    image(1, 1, 8, 0, [0, 1, 2]),
    image(1, 1, 8, 0, [], { compressed: deflateSync(Buffer.alloc(1024 * 1024)) }),
  ])
    expect(() => decodeMattePng(bad)).toThrow(/PNG/);
});
