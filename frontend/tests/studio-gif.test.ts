import { expect, it } from 'vitest';
import { decodeStudioGif } from '../src/studio/gif';

const word = (n: number) => [n & 255, n >> 8];
const rgb = [0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255];
const header = (w = 1, h = 1, bg = 0, version = 'GIF89a') => [
  ...Buffer.from(version),
  ...word(w),
  ...word(h),
  0x81,
  bg,
  0,
  ...rgb,
];
const gif = (...blocks: number[][]) => new Uint8Array([...blocks.flat(), 0x3b]);
const control = (mode: number, delay = 0, transparent?: number) => [
  0x21,
  0xf9,
  4,
  mode * 4 + Number(transparent !== undefined),
  ...word(delay),
  transparent ?? 0,
  0,
];

// Pack explicit LZW codes with a 2-bit initial alphabet. Each non-clear
// code grows the code space by one after the first literal.
function pack(codes: number[]) {
  const bytes: number[] = [];
  let count = 0,
    value = 0,
    bits = 0;
  for (const code of codes) {
    value |= code << bits;
    bits += Math.min(12, Math.ceil(Math.log2(6 + count)));
    count = code === 4 ? 0 : count + 1;
    while (bits >= 8) {
      bytes.push(value & 255);
      value >>= 8;
      bits -= 8;
    }
  }
  if (bits) bytes.push(value);
  return bytes;
}

function frame(
  indices: number[],
  options: {
    left?: number;
    top?: number;
    width?: number;
    height?: number;
    local?: number[];
    interlace?: boolean;
    bytes?: number[];
    chunk?: number;
  } = {},
) {
  const {
    left = 0,
    top = 0,
    width = indices.length,
    height = 1,
    local,
    interlace,
    chunk = 255,
  } = options;
  const data = options.bytes ?? pack([4, ...indices, 5]);
  const result = [
    0x2c,
    ...word(left),
    ...word(top),
    ...word(width),
    ...word(height),
    (local ? 0x81 : 0) | (interlace ? 0x40 : 0),
    ...(local ?? []),
    2,
  ];
  for (let at = 0; at < data.length; at += chunk) {
    const block = data.slice(at, at + chunk);
    result.push(block.length, ...block);
  }
  return [...result, 0];
}

it('matches a three-frame FFmpeg animation with different cropped local-palette updates', async () => {
  // Original 16x10 moving orange disk encoded from RGB24 in FFmpeg 9.1
  // (-global_palette 0 -gifflags -transdiff) and decoded back to the same RGB24.
  const input = Buffer.from(
    'R0lGODlhEAAKAHD/ACH/C05FVFNDQVBFMi4wAwEDAAAh+QQFBQACACwAAAAAEAAKAIHhWhn7/O4A/wD///8IJgADCBxIsKDBgwgTKlw4EADDAAAiRlQosWLCihIRYrR4cKNDgwEBACH5BAQFAB8ALAEABAANAAYAgeFaGfv87gD/AP///wgeAAMIHCgQAMGDAQAoVIgw4cKFCB9CJCjx4cGKBgMCACH5BAQFAB8ALAUABAALAAYAgeFaGfv87gD/AP///wgaAAMIHCgQAEGCABImPKhQIcOGBgdCXIgQYkAAOw==',
    'base64',
  );
  const result = await decodeStudioGif(input);
  expect(result).toMatchObject({ width: 16, height: 10, loopCount: 3 });
  expect(result.frames.map((f) => f.delayMs)).toEqual([50, 50, 50]);
  for (const [i, { image }] of result.frames.entries()) {
    const expected = [];
    for (let y = 0; y < 10; y++)
      for (let x = 0; x < 16; x++)
        expected.push(
          ...((x - 5 - i * 4) ** 2 + (y - 8) ** 2 <= 16
            ? [225, 90, 25, 255]
            : [251, 252, 238, 255]),
        );
    expect(image).toEqual({ width: 16, height: 10, data: new Uint8ClampedArray(expected) });
  }
});

it('composites transparent deltas and consecutive restores without mutating earlier frames', async () => {
  const loop = [0x21, 0xff, 11, ...Buffer.from('ANIMEXTS1.0'), 3, 1, 0, 0, 0];
  const comment = [0x21, 0xfe, 2, 65, 66, 2, 67, 68, 0];
  const result = await decodeStudioGif(
    gif(
      header(3, 1, 2),
      loop,
      control(0, 1, 0),
      comment,
      frame([1, 1, 0]),
      control(1, 65535, 0),
      frame([0, 2], { left: 1 }),
      control(2, 7, 0),
      frame([3, 0]),
      control(3),
      frame([1], { left: 1 }),
      control(3),
      frame([3], { left: 2 }),
      frame([2]),
    ),
  );
  expect(result.loopCount).toBe(0);
  expect(result.frames.map((f) => f.delayMs)).toEqual([10, 655350, 70, 0, 0, 0]);
  const r = [255, 0, 0, 255],
    g = [0, 255, 0, 255],
    b = [0, 0, 255, 255],
    t = [0, 0, 0, 0];
  expect(result.frames.map((f) => [...f.image.data])).toEqual(
    [
      [r, r, t],
      [r, r, g],
      [b, r, g],
      [t, r, g],
      [t, t, b],
      [g, t, g],
    ].map((pixels) => pixels.flat()),
  );
});

it('restores opaque local-palette updates to the global background, including a first-frame restore', async () => {
  const result = await decodeStudioGif(
    gif(
      header(2, 1, 3),
      control(3),
      frame([1]),
      control(2),
      frame([3], { local: [...rgb.slice(0, 9), 255, 255, 0] }),
      frame([2], { left: 1 }),
    ),
  );
  expect(result.frames.map((f) => [...f.image.data])).toEqual([
    [255, 0, 0, 255, 0, 0, 255, 255],
    [255, 255, 0, 255, 0, 0, 255, 255],
    [0, 0, 255, 255, 0, 255, 0, 255],
  ]);
});

it.each([1, 2, 3, 4, 7, 10])(
  'deinterlaces %i rows of GIF87a across one-byte sub-blocks',
  async (height) => {
    const rows = [0, 8, 4, 2, 6, 1, 3, 5, 7, 9].filter((n) => n < height);
    const result = await decodeStudioGif(
      gif(
        header(2, height, 0, 'GIF87a'),
        frame(
          rows.flatMap((n) => [n >> 2, n % 4]),
          { width: 2, height, interlace: true, chunk: 1 },
        ),
      ),
    );
    expect(result.loopCount).toBeUndefined();
    const color = (i: number) => [...rgb.slice(i * 3, i * 3 + 3), 255];
    expect([...result.frames[0].image.data]).toEqual(
      Array.from({ length: height }, (_, i) => [...color(i >> 2), ...color(i % 4)]).flat(),
    );
  },
);

it('grows to 12 bits, freezes a full dictionary, reads an old code, then resets', async () => {
  const codes = [4, ...Array(4096).fill(1), 6, 4, 2, 3, 5];
  const result = await decodeStudioGif(
    gif(header(2050, 2), frame([], { width: 2050, height: 2, bytes: pack(codes) })),
  );
  const pixels = result.frames[0].image.data;
  expect([...pixels.slice(-16)]).toEqual([
    255, 0, 0, 255, 255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255,
  ]);
});

it('accepts one FFmpeg padding byte after a byte-aligned end code', async () => {
  const bytes = [...pack([4, 1, 4, 1, 4, 1, 4, 5]), 0];
  for (const chunk of [3, 4]) {
    const result = await decodeStudioGif(gif(header(3), frame([], { width: 3, bytes, chunk })));
    expect([...result.frames[0].image.data]).toEqual(Array(3).fill([255, 0, 0, 255]).flat());
  }
});

it.each([
  [gif(header()), /missing image/],
  [gif(header(), control(3)), /trailer/],
  [gif(header(), [0x21, 0x01]), /plain text/],
  [gif(header(), control(4), frame([1])), /disposal/],
  [gif(header(), control(1, 0, 7), frame([1])), /transparent/],
  [gif(header(), frame([1], { left: 1 })), /bounds/],
  [gif(header(), frame([], { width: 1, bytes: pack([4, 7, 5]) })), /LZW code/],
  [gif(header(), frame([], { width: 1, bytes: pack([4, 1]) })), /end code/],
  [gif(header(), frame([], { width: 1, bytes: pack([4, 1, 6, 5]) })), /exceed/],
  [gif(header(), frame([], { width: 1, bytes: pack([4, 5]) })), /Incomplete/],
  [gif(header(), [0x21, 0xfe, 255]), /Truncated/],
  [gif(header(0), frame([1])), /4096/],
  [gif(header(4097), frame([1])), /4096/],
  [gif(header(4096, 4096), frame([1])), /16 million/],
  [gif(header(4000, 2001), control(1, 0, 0), frame([1]), frame([2])), /16 million/],
  [gif(header(), ...Array(257).fill(frame([1]))), /256 frames/],
] as const)('rejects invalid or oversized GIF #%#', async (input, message) => {
  await expect(decodeStudioGif(input)).rejects.toThrow(message);
});

it('checks file size first, accepts 256 frames, and rejects every truncation of a valid stream', async () => {
  await expect(decodeStudioGif(new Uint8Array(8 * 1024 * 1024 + 1))).rejects.toThrow('8 MiB');
  expect(
    (await decodeStudioGif(gif(header(), ...Array(256).fill(frame([1]))))).frames,
  ).toHaveLength(256);
  const bytes = gif(header(), control(1, 5), frame([1]));
  for (let i = 0; i < bytes.length; i++)
    await expect(decodeStudioGif(bytes.subarray(0, i))).rejects.toThrow(/GIF/);
});

it('yields and honors cancellation inside a highly compressed frame, even before a second frame', async () => {
  const codes = [4, 1, ...Array.from({ length: 1023 }, (_, i) => i + 6), 5];
  const bytes = gif(
    header(512, 1025),
    control(1, 0, 0),
    frame([], { width: 512, height: 1025, bytes: pack(codes) }),
  );
  const controller = new AbortController();
  setTimeout(() => controller.abort(), 0);
  await expect(decodeStudioGif(bytes, controller.signal)).rejects.toMatchObject({
    name: 'AbortError',
  });
  await expect(decodeStudioGif(bytes, controller.signal)).rejects.toMatchObject({
    name: 'AbortError',
  });
  const { frames } = await decodeStudioGif(bytes);
  expect([...frames[0].image.data.slice(-4)]).toEqual([255, 0, 0, 255]);
});
