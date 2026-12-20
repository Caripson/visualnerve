import { expect, it } from 'vitest';
import { decodeBitmapPng } from '../src/studio/bitmap';
import type { StudioAssetV1 } from '../src/studio/document';
import { decodeStudioGif } from '../src/studio/gif';
import { GifPalette, type IndexedGifFrame } from '../src/studio/gif-palette';
import { indexedPngColors, projectIndexedPng } from '../src/studio/indexed-png';

const word = (n: number) => [n & 255, n >> 8];
const table = (rgb: number[]) => rgb.flatMap((n) => [n >> 16, (n >> 8) & 255, n & 255]);
const flags = (rgb: number[]) => (rgb.length ? 0x80 | (Math.log2(rgb.length) - 1) : 0);
const global = [0x771100, 0x33ffee, 0x33ffee, 0x441144];
const local = [0x99aabb, 0x123456, 0x771100, 0xeeeeee];

function gif(width: number, height: number, rgb: number[], ...frames: number[][]) {
  return new Uint8Array([
    ...Buffer.from('GIF89a'),
    ...word(width),
    ...word(height),
    flags(rgb),
    Math.min(2, Math.max(0, rgb.length - 1)),
    0,
    ...table(rgb),
    ...frames.flat(),
    0x3b,
  ]);
}

function frame(
  slots: number[],
  {
    left = 0,
    height = 1,
    rgb = [] as number[],
    transparent = -1,
    disposal = 0,
    interlace = false,
  } = {},
) {
  // A clear before each literal keeps all LZW codes exactly nine bits wide.
  const bytes: number[] = [];
  let bits = 0,
    value = 0;
  for (const code of [...slots.flatMap((slot) => [256, slot]), 257]) {
    value |= code << bits;
    bits += 9;
    while (bits >= 8) {
      bytes.push(value & 255);
      value >>= 8;
      bits -= 8;
    }
  }
  if (bits) bytes.push(value);
  const result = [
    0x21,
    0xf9,
    4,
    disposal * 4 + Number(transparent >= 0),
    2,
    0,
    Math.max(transparent, 0),
    0,
    0x2c,
    ...word(left),
    0,
    0,
    ...word(slots.length / height),
    ...word(height),
    flags(rgb) | (interlace ? 0x40 : 0),
    ...table(rgb),
    8,
  ];
  for (let i = 0; i < bytes.length; i += 255) {
    const block = bytes.slice(i, i + 255);
    result.push(block.length, ...block);
  }
  return [...result, 0];
}

function asset({ bytes }: IndexedGifFrame, widthPx: number, heightPx: number): StudioAssetV1 {
  return {
    id: crypto.randomUUID(),
    formatVersion: 1,
    mime: 'image/png',
    encoding: 'base64',
    data: Buffer.from(bytes).toString('base64'),
    byteLength: bytes.length,
    widthPx,
    heightPx,
    sha256: '0'.repeat(64),
  };
}

async function checkFrames(input: Uint8Array) {
  const plain = await decodeStudioGif(input);
  const result = await decodeStudioGif(input, undefined, true);
  expect(plain).not.toHaveProperty('colors');
  const movieColors = Array.from({ length: 256 }, (_, i) => '#' + i.toString(16).padStart(6, '0'));
  const slots = result.frames.map(({ image, delayMs, indexed }, i) => {
    expect(plain.frames[i]).toEqual({ image, delayMs });
    expect(indexed).toBeDefined();
    const png = asset(indexed!, result.width, result.height);
    expect(indexedPngColors(png)).toEqual(indexed!.colors);
    expect(decodeBitmapPng(png)).toEqual(image);
    const mapped = projectIndexedPng(png, indexed!.indices, movieColors);
    const { data } = decodeBitmapPng(mapped);
    return Array.from({ length: data.length / 4 }, (_, j) =>
      data[j * 4 + 3] ? data[j * 4 + 2] : null,
    );
  });
  return { result, slots };
}

it('retains unused table colors, duplicate RGB slots, and conflicting local slot colors', async () => {
  const { result, slots } = await checkFrames(
    gif(
      4,
      1,
      global,
      frame([2, 1, 3, 2], { transparent: 3 }),
      frame([3, 1, 1], { left: 1, rgb: local, transparent: 3 }),
    ),
  );
  expect(result.colors).toEqual(['#771100', '#33ffee', '#441144', '#99aabb', '#123456', '#eeeeee']);
  expect(slots).toEqual([
    [2, 1, null, 2],
    [2, 1, 1, 1],
  ]);
  expect(result.frames[0].indexed!.indices).toContain(3);
  expect(result.frames[1].indexed!.colors).toEqual(['#33ffee', '#33ffee', '#123456']);
});

it('composes slots through background and consecutive restore-previous disposals', async () => {
  const { slots } = await checkFrames(
    gif(
      3,
      1,
      global,
      frame([1, 1], { disposal: 2, rgb: local }),
      frame([3], { disposal: 3 }),
      frame([0], { disposal: 3, left: 1 }),
      frame([0, 1], { disposal: 2, transparent: 0 }),
      frame([1], { left: 2 }),
    ),
  );
  expect(slots).toEqual([
    [1, 1, 2],
    [3, 2, 2],
    [2, 0, 2],
    [2, 1, 2],
    [null, null, 1],
  ]);
});

it('keeps opaque and transparent pixels distinct at the same black slot', async () => {
  const { slots, result } = await checkFrames(
    gif(2, 1, [0, 0xabcdef], frame([0], { transparent: 0 }), frame([0], { left: 1 })),
  );
  expect(result.frames[1].indexed!.indices).toEqual([0, 0]);
  expect(slots).toEqual([
    [null, null],
    [null, 0],
  ]);
});

it('supports interlaced frames without a global table', async () => {
  const { slots, result } = await checkFrames(
    gif(2, 5, [], frame([0, 1, 2, 3, 0], { rgb: local, height: 5, interlace: true })),
  );
  expect(result.colors).toEqual(['#99aabb', '#123456', '#771100', '#eeeeee']);
  expect(slots).toEqual([[0, null, 3, null, 2, null, 0, null, 1, null]]);
});

it('falls back to RGBA for an oversized composite without losing later source slots', async () => {
  const all = Array.from({ length: 256 }, (_, i) => i);
  const input = gif(
    257,
    1,
    all,
    frame([...all, 0]),
    frame([1], { left: 256, rgb: [0, 0xffffff] }),
    frame([1], { left: 256 }),
  );
  const result = await decodeStudioGif(input, undefined, true);
  expect(result.colors).toHaveLength(257);
  expect(result.frames[0].indexed!.indices).toEqual(all);
  expect(result.frames[1]).toEqual((await decodeStudioGif(input)).frames[1]);
  expect(result.frames[2].indexed!.indices).toEqual(all);
});

it('shares identical PNGs without discarding the slot mappings of later frames', async () => {
  const input = gif(1, 1, global, frame([1]));
  const { frames } = await decodeStudioGif(input, undefined, true);
  const palette = new GifPalette();
  const reader = { remaining: 100, pause: async () => {} };
  const pixels = new Uint32Array(frames[0].image.data.buffer);
  const index = (slot: number) => palette.indexFrame(reader, 1, 1, pixels, new Uint8Array([slot]));
  const first = await index(1);
  const second = await index(2);
  expect(second!.bytes).toBe(first!.bytes);
  expect(second!.indices).toEqual([2]);
  pixels[0] = 0;
  const last = await index(3);
  expect(last?.indices).toEqual([3]);
  expect(last?.bytes).not.toEqual(first?.bytes);
});

it('can select the last indexed frame after unselected frames exceed 8 MiB', async () => {
  // The compressed file fits. A small update over a noisy image creates
  // a different full-size PNG each time, so the complete set does not.
  let seed = 137;
  const noise = Array.from({ length: 512 * 512 }, () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed >>> 24;
  });
  const updates = Array.from({ length: 34 }, (_, i) => frame([i]));
  const input = gif(
    512,
    512,
    Array.from({ length: 256 }, (_, i) => i),
    frame(noise, { height: 512 }),
    ...updates,
  );
  const { frames } = await decodeStudioGif(input, undefined, true);
  expect(
    frames.slice(0, -1).reduce((size, f) => size + (f.indexed?.bytes.length ?? 0), 0),
  ).toBeGreaterThan(8 * 1024 * 1024);
  expect(frames.at(-1)?.indexed?.indices[0]).toBe(33);
}, 20000);

it('yields for cancellation while indexing a large transparent canvas', async () => {
  const input = gif(1024, 1024, global, frame([0], { transparent: 0 }));
  const controller = new AbortController();
  const pending = decodeStudioGif(input, controller.signal, true);
  setTimeout(() => controller.abort(), 0);
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
});
