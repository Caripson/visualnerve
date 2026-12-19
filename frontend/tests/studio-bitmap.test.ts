import { inflateSync } from 'node:zlib';
import { expect, it } from 'vitest';
import {
  createBitmap,
  cloneBitmap,
  encodeBitmapPng,
  decodeBitmapPng,
  setPixel,
  getPixel,
  paintLine,
  floodFill,
  fillGradient,
  fillPattern,
  paintShape,
  filterBitmap,
  copyBitmap,
  cropBitmap,
  type StudioBitmap,
} from '../src/studio/bitmap';
import { studioAssetLimits } from '../src/studio/document';
import { pngLimits } from '../src/studio/matte-png';

const point = (x: number, y = 0) => ({ x, y });
const rect = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });
const read = (image: StudioBitmap, y = 0) =>
  Array.from({ length: image.width }, (_, x) => getPixel(image, point(x, y)));
const clear = '#00000000',
  red = '#ff0000ff',
  green = '#00ff00ff',
  blue = '#0000ffff';

it('round trips straight alpha and hidden RGB without a browser canvas', () => {
  const image = createBitmap(3, 1);
  image.data.set([10, 20, 30, 0, 15, 25, 35, 1, 25, 35, 45, 128]);
  const encoded = encodeBitmapPng(image);
  const bytes = Buffer.from(encoded);
  expect([...bytes.subarray(24, 29)]).toEqual([8, 6, 0, 0, 0]);
  const row = inflateSync(bytes.subarray(41, 41 + bytes.readUInt32BE(33)));
  // Independently undo the horizontal PNG Sub filter.
  expect(row[0]).toBe(1);
  for (let i = 5; i < row.length; i++) row[i] += row[i - 4];
  expect([...row.subarray(1)]).toEqual([...image.data]);
  const decoded = decodeBitmapPng({
    id: crypto.randomUUID(),
    formatVersion: 1,
    mime: 'image/png',
    encoding: 'base64',
    widthPx: 3,
    heightPx: 1,
    data: bytes.toString('base64'),
    sha256: '0'.repeat(64),
    byteLength: bytes.length,
  });
  expect(decoded).toEqual(image);
  expect(read(decoded)).toEqual(['#0a141e00', '#0f192301', '#19232d80']);
});

it('bounds allocations and encoding to the saved Cast image limits', () => {
  expect(studioAssetLimits).toMatchObject(pngLimits);
  for (const [w, h] of [
    [0, 1],
    [1, -1],
    [2, 1.5],
    [1, 4097],
    [4096, 4096],
    [Infinity, 1],
    [1, NaN],
  ])
    expect(() => createBitmap(w, h)).toThrow(/pixel/);
  const image = createBitmap(1024, 640);
  // Fixed, high-entropy pixels must fail even when no individual row is large.
  let seed = 5;
  for (let i = 0; i < image.data.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    image.data[i] = seed >>> 24;
  }
  expect(() => encodeBitmapPng(image)).toThrow(/2 MiB/);
  expect(() => encodeBitmapPng({ ...image, width: 1 })).toThrow(/RGBA/);
});

it('writes and samples complete colors in an unaligned buffer and validates before editing', () => {
  const data = new Uint8ClampedArray(14).fill(55);
  const image = { width: 3, height: 1, data: data.subarray(1, 13) };
  expect(setPixel(image, point(1), '#aABbCC')).toBe(true);
  expect(getPixel(image, point(1))).toBe('#aabbccff');
  expect(setPixel(image, point(1), '#aabbccff')).toBe(false);
  expect(setPixel(image, point(2), red, rect(1, 0, 1, 1))).toBe(false);
  expect(setPixel(image, point(-1), red)).toBe(false);
  const initial = cloneBitmap(image);
  expect(() => getPixel(image, point(-1))).toThrow(/inside/);
  expect(() => setPixel(image, point(3.1), green)).toThrow(/whole pixel/);
  expect(() => paintLine(image, point(0), point(1_000_001), green)).toThrow(/coordinates/);
  expect(() => paintLine(image, point(0), point(1), blue, 257)).toThrow(/size/);
  expect(() => setPixel(image, point(0), '#ffffffZ0')).toThrow(/color/);
  expect(() => filterBitmap(image, 'invert', rect(0, 0, 0, 1))).toThrow(/positive/);
  expect(image).toEqual(initial);
  expect([data[0], data[13]]).toEqual([55, 55]);
});

it('interpolates continuous round strokes in either direction and clips erasing to a selection', () => {
  const image = createBitmap(9, 8);
  const start = point(0, 1),
    end = point(8, 5);
  expect(paintLine(image, start, end, '#f0a00080', 1)).toBe(true);
  for (let x = 0; x < 9; x++)
    expect(getPixel(image, point(x, 1 + Math.round(x / 2)))).toBe('#f0a00080');
  expect(paintLine(image, end, start, '#f0a00080', 1)).toBe(false);
  paintLine(image, point(4, 4), point(4, 4), green, 5);
  expect(read(image, 4).slice(2, 7)).toEqual(Array(5).fill(green));
  expect(getPixel(image, point(2, 6))).toBe(clear);
  expect(getPixel(image, point(4, 6))).toBe(green);
  expect(paintLine(image, point(4, -1000000), point(4, 1000000), clear, 2, rect(3, 3, 2, 3))).toBe(
    true,
  );
  expect(read(image, 4).slice(2, 7)).toEqual([green, green, clear, green, green]);
  expect(getPixel(image, point(4, 6))).toBe(green);
  expect(paintLine(image, point(-1, -1), point(-200, -200), blue)).toBe(false);
  const oddSlope = createBitmap(23, 16);
  paintLine(oddSlope, point(0), point(22, 15), blue);
  expect(getPixel(oddSlope, point(11, 8))).toBe(blue);
});

it('floods four-connected runs of identical RGBA without crossing a diagonal, alpha boundary or selection', () => {
  const image = createBitmap(7, 5, blue);
  for (const p of [point(3, 0), point(3, 1), point(4, 2), point(4, 3), point(4, 4)])
    setPixel(image, p, red);
  setPixel(image, point(1, 2), '#0000fffe');
  const box = rect(1, 1, 6, 3);
  expect(floodFill(image, point(2, 2), green, box)).toBe(true);
  expect(read(image, 0)).toEqual([blue, blue, blue, red, blue, blue, blue]);
  expect(read(image, 1)).toEqual([blue, green, green, red, blue, blue, blue]);
  expect(read(image, 2)).toEqual([blue, '#0000fffe', green, green, red, blue, blue]);
  expect(read(image, 3)).toEqual([blue, green, green, green, red, blue, blue]);
  expect(floodFill(image, point(2, 2), green, box)).toBe(false);
  expect(floodFill(image, point(0, 0), green, box)).toBe(false);
});

it('interpolates straight RGBA along the gesture and aligns repeated patterns to image coordinates', () => {
  const image = createBitmap(5, 2);
  const box = rect(1, 0, 3, 1);
  fillGradient(image, point(3), point(1), '#ff000000', blue, box);
  expect(read(image)).toEqual([clear, blue, '#80008080', '#ff000000', clear]);
  fillGradient(image, point(0), point(0), red, blue, rect(0, 1, 5, 1));
  expect(read(image, 1)).toEqual(Array(5).fill(red));
  for (const pattern of ['checker', 'stripes', 'dots'] as const) {
    const whole = createBitmap(9, 4),
      partial = cloneBitmap(whole);
    const selection = rect(2, 1, 6, 2);
    expect(fillPattern(whole, pattern, red, blue, 2)).toBe(true);
    expect(fillPattern(partial, pattern, red, blue, 2, selection)).toBe(true);
    expect(fillPattern(partial, pattern, red, blue, 2, selection)).toBe(false);
    expect(cropBitmap(partial, selection)).toEqual(cropBitmap(whole, selection));
    expect(getPixel(partial, point(1, 1))).toBe(clear);
    expect(new Set(read(whole, 1))).toEqual(new Set([red, blue]));
  }
});

it('paints shapes with inset outlines and clips without inventing borders at the selection edge', () => {
  const image = createBitmap(9, 9);
  paintShape(image, 'rectangle', rect(0, 0, 9, 9), green, false, 2, rect(0, 0, 5, 9));
  expect(read(image, 4)).toEqual([green, green, clear, clear, clear, clear, clear, clear, clear]);
  paintShape(image, 'ellipse', rect(1, 1, 7, 7), blue, false, 1);
  expect(read(image, 4).slice(1)).toEqual([blue, clear, clear, clear, clear, clear, blue, clear]);
  expect(getPixel(image, point(7, 1))).toEqual(clear);
  paintShape(image, 'ellipse', rect(1, 1, 7, 7), red, true);
  expect(read(image, 4)).toEqual([green, ...Array(7).fill(red), clear]);
  paintShape(image, 'rectangle', rect(-4, 7, 6, 3), clear, true);
  expect(read(image, 8).slice(0, 3)).toEqual([clear, clear, green]);
});

it('transforms only selected pixels in place and retains alpha and transparent colors', () => {
  const image = createBitmap(4, 3, blue);
  const box = rect(1, 0, 2, 3);
  setPixel(image, point(1, 0), '#ff000033');
  setPixel(image, point(2, 0), '#00ff0000');
  expect(filterBitmap(image, 'flip-horizontal', box)).toBe(true);
  expect(read(image)).toEqual([blue, '#00ff0000', '#ff000033', blue]);
  expect(filterBitmap(image, 'flip-vertical', box)).toBe(true);
  expect(read(image, 2)).toEqual([blue, '#00ff0000', '#ff000033', blue]);
  expect(filterBitmap(image, 'grayscale', box)).toBe(true);
  expect(filterBitmap(image, 'grayscale', box)).toBe(false);
  expect(read(image, 2)).toEqual([blue, '#96969600', '#4c4c4c33', blue]);
  expect(filterBitmap(image, 'invert', box)).toBe(true);
  expect(read(image, 2)).toEqual([blue, '#69696900', '#b3b3b333', blue]);
});

it('crops independently and snapshots an overlapping, partially clipped copy', () => {
  const image = createBitmap(4, 1, blue);
  setPixel(image, point(0), red);
  setPixel(image, point(1), green);
  const cropped = cropBitmap(image, rect(0, 0, 2, 1));
  expect(copyBitmap(image, image, point(1))).toBe(true);
  expect(read(image)).toEqual([red, red, green, blue]);
  expect(read(cropped)).toEqual([red, green]);
  expect(copyBitmap(image, cropped, point(-1))).toBe(true);
  expect(read(image)).toEqual([green, red, green, blue]);
  expect(() => cropBitmap(image, rect(1, 0, 4, 1))).toThrow(/within/);
});

it('masks replacement with premultiplied samples and preserves exact transparent RGB at either endpoint', () => {
  const source = createBitmap(6, 1, '#ffeeccff');
  const target = createBitmap(6, 1, '#11223300');
  const mask = createBitmap(6, 1, '#00000080');
  setPixel(source, point(1), '#ff000080');
  setPixel(target, point(1), blue);
  setPixel(source, point(2), '#00000000');
  setPixel(target, point(2), green);
  setPixel(mask, point(3), '#ffffff00');
  setPixel(source, point(4), '#aa016600');
  setPixel(mask, point(4), '#000000ff');
  expect(copyBitmap(target, source, point(0), mask, rect(0, 0, 5, 1))).toBe(true);
  expect(read(target)).toEqual([
    '#ffeecc80',
    '#5600a9bf',
    '#00ff007f',
    '#11223300',
    '#aa016600',
    '#11223300',
  ]);
  expect(() => copyBitmap(target, source, point(0), createBitmap(2, 2))).toThrow(/dimensions/);
});
