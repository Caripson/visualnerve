import { inflateSync } from 'node:zlib';
import { expect, it } from 'vitest';
import {
  createBitmap,
  decodeBitmapPng,
  encodeIndexedBitmapPng,
  getPixel,
  setPixel,
  type StudioBitmap,
} from '../src/studio/bitmap';
import {
  convertBitmap,
  convertBitmapSequence,
  type BitmapConversion,
} from '../src/studio/bitmap-conversion';
import { indexedPngColors, projectIndexedPng } from '../src/studio/indexed-png';
import type { StudioAssetV1 } from '../src/studio/document';

const mono = ['#000000', '#ffffff'];
const oneBit = { depth: 1, dither: false, trimWhite: false } as const;
const rgba = { ...oneBit, depth: 'rgba', trimWhite: true } as const;
const dither = { ...oneBit, dither: true };

function asset({ width, height, bytes }: ReturnType<typeof convertBitmap>): StudioAssetV1 {
  return {
    id: crypto.randomUUID(),
    formatVersion: 1,
    mime: 'image/png',
    encoding: 'base64',
    widthPx: width,
    heightPx: height,
    byteLength: bytes.length,
    data: Buffer.from(bytes).toString('base64'),
    sha256: '0'.repeat(64),
  };
}
function readChunks(bytes: Uint8Array) {
  const view = Buffer.from(bytes);
  const chunks = new Map<string, Buffer>();
  for (let at = 8; at < view.length; ) {
    const length = view.readUInt32BE(at);
    const name = view.toString('ascii', at + 4, at + 8);
    chunks.set(name, view.subarray(at + 8, at + 8 + length));
    at += 12 + length;
  }
  return chunks;
}

it.each([
  { depth: 1, width: 9, packed: [0, 0x55, 0, 0, 0xaa, 0x80] },
  { depth: 2, width: 5, packed: [0, 0x1b, 0, 0, 0xe4, 0xc0] },
  { depth: 4, width: 5, packed: [0, 0x01, 0x23, 0, 0, 0x32, 0x10, 0x30] },
  { depth: 8, width: 5, packed: [0, 0, 1, 2, 3, 0, 0, 3, 2, 1, 0, 3] },
] as const)(
  'packs $depth bits per pixel with row padding and valid checksums',
  ({ depth, width, packed }) => {
    const colors = depth === 1 ? mono : [...mono, '#FF4400', '#8811ee'];
    const source = createBitmap(width, 2);
    for (let x = 0; x < width; x++) {
      setPixel(source, { x, y: 0 }, colors[x % colors.length]);
      setPixel(source, { x, y: 1 }, colors[colors.length - 1 - (x % colors.length)]);
    }
    const result = convertBitmap(source, { ...oneBit, depth }, colors);
    const chunks = readChunks(result.bytes);
    expect([...chunks.keys()]).toEqual(['IHDR', 'PLTE', 'IDAT', 'IEND']);
    expect([...chunks.get('IHDR')!.subarray(8)]).toEqual([depth, 3, 0, 0, 0]);
    expect([...inflateSync(chunks.get('IDAT')!)]).toEqual(packed);
    expect(indexedPngColors(asset(result))).toEqual(colors.map((c) => c.toLowerCase()));
    expect(result.paletteIndices).toEqual(colors.map((_, i) => i));
    expect(decodeBitmapPng(asset(result))).toEqual(source);
  },
);

it('uses the first eligible movie color in a tie and truncates the candidate list at the selected depth', () => {
  const colors = ['#020000', '#000000', '#010000', '#ffffff', '#00ff00'];
  const source = createBitmap(2, 1, colors[2]);
  setPixel(source, { x: 1, y: 0 }, colors[4]);
  const limited = convertBitmap(source, oneBit, colors);
  expect(limited.paletteIndices).toEqual([0, 1]);
  expect([...decodeBitmapPng(asset(limited)).data]).toEqual([2, 0, 0, 255, 0, 0, 0, 255]);
  const full = convertBitmap(source, { ...oneBit, depth: 8 }, colors);
  expect(full.paletteIndices).toEqual([2, 4]);
  expect(decodeBitmapPng(asset(full))).toEqual(source);
});

it('keeps exact Euclidean nearest colors across all cached RGB regions', () => {
  const image = createBitmap(64, 64);
  const rgb = Array.from({ length: 256 }, (_, i) => [i, (i * 37) & 255, (i * 67) & 255]);
  const palette = rgb.map((entry) => '#' + Buffer.from(entry).toString('hex'));
  const expected = createBitmap(image.width, image.height);
  for (let i = 0; i < 4096; i++) {
    const r = (i >> 8) * 16 + (i & 15),
      g = ((i >> 4) & 15) * 16 + (i % 11),
      b = (i & 15) * 16 + (i % 7);
    image.data.set([r, g, b, 255], i * 4);
    let minimum = Infinity;
    for (const [red, green, blue] of rgb) {
      const error = (r - red) ** 2 + (g - green) ** 2 + (b - blue) ** 2;
      if (error < minimum) {
        expected.data.set([red, green, blue, 255], i * 4);
        minimum = error;
      }
    }
  }
  const result = convertBitmap(image, { ...oneBit, depth: 8 }, palette);
  expect(decodeBitmapPng(asset(result))).toEqual(expected);
});

it('keeps the full 256-slot range, including the last movie and file index', () => {
  const colors = Array.from(
    { length: 256 },
    (_, i) => '#' + i.toString(16).padStart(2, '0').repeat(3),
  );
  const source = createBitmap(256, 1);
  colors.forEach((v, i) => setPixel(source, { x: 255 - i, y: 0 }, v));
  const result = convertBitmap(source, { ...dither, depth: 8 }, colors);
  expect(result.paletteIndices).toEqual(colors.map((_, i) => i));
  expect(decodeBitmapPng(asset(result))).toEqual(source);
});

it('stores alpha variants in movie order and shares one transparent slot across hidden colors', () => {
  const original = createBitmap(5, 1);
  ['#ffffff80', '#ffffff00', '#ff004400', '#ffffff01', '#ffffffff'].forEach((value, x) =>
    setPixel(original, { x, y: 0 }, value),
  );
  const result = convertBitmap(original, { ...oneBit, depth: 2 }, mono);
  expect(result.paletteIndices).toEqual([0, 1, 1, 1]);
  expect([...readChunks(result.bytes).get('tRNS')!]).toEqual([0, 255, 128, 1]);
  const changed = projectIndexedPng(asset(result), result.paletteIndices!, ['#112233', '#dd3355']);
  const recolored = decodeBitmapPng(changed);
  const actual = Array.from({ length: 5 }, (_, x) => getPixel(recolored, { x, y: 0 }));
  expect(actual).toEqual(['#dd335580', '#11223300', '#11223300', '#dd335501', '#dd3355ff']);
  expect(() => convertBitmap(original, oneBit, mono)).toThrow(/higher bit depth or RGBA/);
  const transparent = convertBitmap(createBitmap(1, 1), oneBit, mono);
  expect(transparent.paletteIndices).toEqual([0]);
  expect([...readChunks(transparent.bytes).get('tRNS')!]).toEqual([0]);
});

it('trims only opaque white borders before quantization and reports the offset', () => {
  const backing = new Uint8ClampedArray(8 * 7 * 4 + 1).fill(255);
  const source: StudioBitmap = { width: 8, height: 7, data: backing.subarray(1) };
  setPixel(source, { x: 4, y: 2 }, '#fefeff');
  setPixel(source, { x: 1, y: 3 }, '#ffffff00');
  setPixel(source, { x: 2, y: 5 }, '#fffffffe');
  const before = source.data.slice();
  const result = convertBitmap(source, rgba);
  expect(result).toMatchObject({ left: 1, top: 2, width: 4, height: 4 });
  expect(result.paletteIndices).toBeUndefined();
  const image = decodeBitmapPng(asset(result));
  expect(getPixel(image, { x: 3, y: 0 })).toBe('#fefeffff');
  expect(getPixel(image, { x: 0, y: 1 })).toBe('#ffffff00');
  expect(getPixel(image, { x: 1, y: 3 })).toBe('#fffffffe');
  expect(getPixel(image, { x: 2, y: 2 })).toBe('#ffffffff');
  const quantized = convertBitmap(source, { ...rgba, depth: 2 }, mono);
  expect(quantized).toMatchObject({ left: 1, top: 2, width: 4, height: 4 });
  expect(getPixel(decodeBitmapPng(asset(quantized)), { x: 3, y: 0 })).toBe('#ffffffff');
  expect(convertBitmap(source, { ...rgba, trimWhite: false })).toMatchObject({
    left: 0,
    top: 0,
    width: 8,
    height: 7,
  });
  expect(source.data).toEqual(before);
  const blank = createBitmap(16, 6, '#ffffff');
  expect(decodeBitmapPng(asset(convertBitmap(blank, rgba)))).toEqual(blank);
});

it('diffuses quantization error in alternating directions with deterministic output and precise midtones', () => {
  const source = createBitmap(8, 8, '#646464');
  const result = convertBitmap(source, dither, mono);
  const rows = inflateSync(readChunks(result.bytes).get('IDAT')!);
  expect(rows.filter((_, i) => i % 2 === 1)).toEqual(
    Buffer.from([0x49, 0x92, 0x55, 0xa4, 0x2a, 0x52, 0x49, 0x2a]),
  );
  expect(convertBitmap(source, dither, mono)).toEqual(result);
  expect(convertBitmap(source, oneBit, mono).paletteIndices).toEqual([0]);
  const block = createBitmap(128, 128, '#646464');
  const pixels = decodeBitmapPng(asset(convertBitmap(block, dither, mono))).data;
  const mean =
    pixels.reduce((sum, c, i) => sum + (i % 4 === 0 ? c : 0), 0) / (block.width * block.height);
  expect(Math.abs(mean - 100)).toBeLessThan(1);
});

it('attenuates error from translucent samples and keeps exact palette matches', () => {
  const source = createBitmap(2, 1, '#646464');
  setPixel(source, { x: 0, y: 0 }, '#64646410');
  const options = { ...dither, depth: 2 } as const;
  const decoded = decodeBitmapPng(asset(convertBitmap(source, options, mono)));
  expect([...decoded.data]).toEqual([0, 0, 0, 16, 0, 0, 0, 255]);
  setPixel(source, { x: 0, y: 0 }, '#646464');
  const opaque = decodeBitmapPng(asset(convertBitmap(source, options, mono)));
  expect([...opaque.data]).toEqual([0, 0, 0, 255, 255, 255, 255, 255]);
  setPixel(source, { x: 1, y: 0 }, '#171717');
  const exact = decodeBitmapPng(asset(convertBitmap(source, options, ['#171717', '#222222'])));
  expect(getPixel(exact, { x: 1, y: 0 })).toBe('#171717ff');
});

it('rejects invalid bitmap, palette and conversion settings before writing an image', () => {
  const source = createBitmap(1, 1);
  for (const palette of [
    undefined,
    [],
    ['#ffff00'],
    ['#ffffff', '#FFFFFF'],
    ['#000000', '#123'],
    Array(257).fill('#121212'),
  ]) {
    expect(() => convertBitmap(source, oneBit, palette)).toThrow(/palette/);
  }
  for (const overrides of [
    { depth: 3 },
    { depth: 'rgba', dither: true },
    { trimWhite: 1 },
    { dither: undefined },
  ]) {
    expect(() =>
      convertBitmap(source, { ...oneBit, ...overrides } as BitmapConversion, mono),
    ).toThrow();
  }
  expect(() => convertBitmap({ ...source, width: 4097 }, oneBit, mono)).toThrow(/pixels/);
  expect(() => convertBitmap({ ...source, width: 2 }, oneBit, mono)).toThrow(/RGBA/);
  const slot = new Uint8Array([0]),
    rgb = new Uint8Array(3);
  expect(() => encodeIndexedBitmapPng(1, 1, 1, slot, rgb, new Uint8Array(0))).toThrow(/palette/);
  expect(() => encodeIndexedBitmapPng(1, 1, 1, new Uint8Array([1]), rgb, slot)).toThrow(/index/);
});

it('emits interoperable DEFLATE data for white margins and repeating rows', () => {
  const source = createBitmap(6, 4, '#ffffff');
  for (let y = 1; y <= 2; y++) for (let x = 1; x <= 4; x++) setPixel(source, { x, y }, '#808080');
  for (const options of [{ ...rgba, trimWhite: false }, oneBit]) {
    const output = convertBitmap(source, options, ['#808080', '#ffffff']);
    const compressed = readChunks(output.bytes).get('IDAT')!;
    expect(inflateSync(compressed).length).toBe(options.depth === 1 ? 8 : 100);
    expect(decodeBitmapPng(asset(output))).toEqual(source);
  }
});

it('enforces the saved image limit for indexed output', () => {
  const indices = new Uint8Array(2048 * 1024);
  let seed = 5;
  for (let i = 0; i < indices.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    indices[i] = seed >>> 24;
  }
  expect(() =>
    encodeIndexedBitmapPng(2048, 1024, 8, indices, new Uint8Array(768), new Uint8Array(256)),
  ).toThrow(/2 MiB/);
});

it('crops equal-size animation frames once, preserving motion and blank exposures', () => {
  const frames = [0, 1, 2].map(() => createBitmap(10, 7, '#ffffff'));
  setPixel(frames[0], { x: 2, y: 4 }, '#000000');
  setPixel(frames[2], { x: 7, y: 1 }, '#fffffffe');
  const results = convertBitmapSequence(frames, rgba);
  for (const frame of results)
    expect(frame).toMatchObject({ left: 2, top: 1, width: 6, height: 4 });
  const [first, blank, last] = results.map((f) => decodeBitmapPng(asset(f)));
  expect(getPixel(first, { x: 0, y: 3 })).toBe('#000000ff');
  expect(getPixel(last, { x: 5, y: 0 })).toBe('#fffffffe');
  expect(blank.data.every((n) => n === 255)).toBe(true);
  expect(convertBitmapSequence([frames[1], frames[1]], rgba).map((f) => f.width)).toEqual([10, 10]);
  expect(convertBitmapSequence(frames, { ...oneBit, trimWhite: true }, mono)[1]).toMatchObject({
    width: 6,
    height: 4,
  });
  expect(convertBitmapSequence([frames[0], blank], rgba).map((f) => [f.width, f.height])).toEqual([
    [1, 1],
    [6, 4],
  ]);
});
