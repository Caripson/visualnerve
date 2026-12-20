import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { StorageError } from '../src/model/errors';
import { createBitmap, encodeBitmapPng } from '../src/studio/bitmap';
import { projectQtvrCube, readQtvr } from '../src/studio/qtvr';
import { qtvrWorld } from '../src/studio/qtvr-movie';

// Produced by scripts/studio-qtvr-fixture.mjs. The same bytes must also be
// readable as two JPEG cube maps and two indexed masks by FFmpeg.
const fixture = readFileSync('tests/fixtures/studio/archipelago.mov');
function changed(f: (copy: Buffer) => void) {
  const copy = Buffer.from(fixture);
  f(copy);
  return copy;
}
function masks(b: Buffer) {
  return b.readUInt32BE(b.lastIndexOf('stco') + 12);
}

describe('QuickTime VR', () => {
  it('resolves two QTVR nodes, twelve cube faces, and both links from indexed tracks', () => {
    const padded = Buffer.concat([Buffer.alloc(11), fixture, Buffer.alloc(5)]);
    const movie = qtvrWorld(padded.subarray(11, 11 + fixture.length));
    expect(movie).toMatchObject({ startNodeId: 1, side: 512, format: 'jpeg' });
    expect(movie.nodes).toHaveLength(2);
    for (const [i, n] of movie.nodes.entries()) {
      expect(n).toMatchObject({
        id: i + 1,
        name: i ? 'Lighthouse' : 'Harbor',
        pan: 0,
        tilt: 0,
        fieldOfView: 60,
      });
      expect(n.faces).toHaveLength(6);
      expect(n.faces.every((f) => f[0] === 0xff && f[1] === 0xd8)).toBe(true);
      expect(n.hotspots).toHaveLength(1);
      expect(n.hotspots[0]).toMatchObject({
        id: i + 1,
        name: i ? 'Harbor' : 'Lighthouse',
        pan: 0,
        tilt: 0,
        targetNodeId: 2 - i,
      });
      expect(n.hotspots[0].width).toBeCloseTo(28.07249, 4);
      expect(n.hotspots[0].height).toBeCloseTo(34.70805, 4);
    }
  });

  it('honors world start, left-positive pan, tilt, zoom and masks on non-front faces', () => {
    const movie = qtvrWorld(
      changed((b) => {
        b.writeUInt32BE(2, b.indexOf('vrsc') + 24);
        const view = b.lastIndexOf('cuvw') + 16;
        b.writeFloatBE(270, view + 24);
        b.writeFloatBE(-15, view + 28);
        b.writeFloatBE(45, view + 32);
        const start = masks(b) + 6 * 128 * 128;
        b.copyWithin(start + 128 * 128, start, start + 128 * 128);
        b.fill(0, start, start + 128 * 128);
      }),
    );
    expect(movie.startNodeId).toBe(2);
    expect(movie.nodes[1]).toMatchObject({
      pan: 90,
      tilt: -15,
      fieldOfView: 45,
      hotspots: [{ pan: 90, tilt: 0, targetNodeId: 1 }],
    });
  });

  it('measures a displaced hotspot from pixels rather than its old suggested view', () => {
    const node = qtvrWorld(
      changed((b) => {
        const start = masks(b);
        b.fill(0, start, start + 128 * 128);
        for (let y = 21; y < 36; y++) b.fill(1, start + y * 128 + 16, start + y * 128 + 40);
      }),
    ).nodes[0];
    const spot = node.hotspots[0];
    expect(spot.pan).toBeCloseTo(-28.71297, 3);
    expect(spot.width).toBeCloseTo(16.31385, 3);
    expect(spot.tilt).toBeGreaterThan(24);
    expect(spot.tilt).toBeLessThan(28);
  });

  it('accepts a cube with PNG samples, including a world without any link track', () => {
    const png = encodeBitmapPng(createBitmap(512, 512, '#a84422'));
    const bytes = changed((b) => {
      // Reuse the chunk, replacing only the sample extents. Its spare bytes
      // must be ignored and the following track must keep its own offset.
      const description = b.lastIndexOf('jpeg');
      const sizes = b.indexOf('stsz', description) + 16;
      const start = b.readUInt32BE(b.indexOf('stco', description) + 12);
      b.write('png ', description);
      for (let i = 0; i < 12; i++) {
        b.writeUInt32BE(png.length, sizes + 4 * i);
        b.set(png, start + png.length * i);
      }
      b.write('free', b.lastIndexOf('trak'));
      b.write('free', b.indexOf('hott'));
      for (let i = 0; i < 2; i++) {
        b.write('free', b.indexOf('hspa'));
        const pdat = i === 0 ? b.indexOf('pdat') : b.lastIndexOf('pdat');
        b.writeUInt32BE(0, pdat + 24);
        b.fill(0, pdat + 76, pdat + 88);
      }
    });
    const world = qtvrWorld(bytes);
    expect(world.format).toBe('png');
    expect(world.nodes.map((n) => n.hotspots)).toEqual([[], []]);
    bytes[world.nodes[0].faces[0].byteOffset - bytes.byteOffset + 40] ^= 1;
    expect(() => qtvrWorld(bytes)).toThrow(StorageError);
  });

  const unsupported: [string, (b: Buffer) => void][] = [
    ['external data reference', (b) => b.writeUInt32BE(0, b.lastIndexOf('alis') + 4)],
    [
      'overlapping tracks',
      (b) => b.writeUInt32BE(b.readUInt32BE(b.indexOf('stco') + 12), b.lastIndexOf('stco') + 12),
    ],
    ['out-of-file offset', (b) => b.writeUInt32BE(0xffffffff, b.indexOf('stco') + 12)],
    ['oversized count', (b) => b.writeUInt32BE(0xffffffff, b.indexOf('stsz') + 12)],
    ['corrupt nested atom', (b) => b.writeUInt32BE(0, b.indexOf('ndhd') - 4)],
    ['invalid child count', (b) => b.writeUInt16BE(0xffff, b.indexOf('sean') + 10)],
    ['fractional timing mismatch', (b) => b.writeUInt32BE(601, b.indexOf('mdhd') + 16)],
    ['external node location', (b) => b.writeUInt32BE(1, b.indexOf('nloc') + 24)],
    ['missing initial node', (b) => b.writeUInt32BE(9, b.indexOf('vrsc') + 24)],
    ['duplicate node', (b) => b.writeUInt32BE(1, b.lastIndexOf('vrni') + 4)],
    ['cylindrical panorama', (b) => b.write('hcyl', b.indexOf('pdat') + 92)],
    ['invalid camera latitude', (b) => b.writeFloatBE(NaN, b.indexOf('cuvw') + 44)],
    [
      'unsupported destination camera',
      (b) => b.writeUInt32BE(1, b.indexOf('link', b.indexOf('link') + 4) + 48),
    ],
    ['unresolved node', (b) => b.writeUInt32BE(999, b.indexOf('link', b.indexOf('link') + 4) + 20)],
    ['URL action', (b) => b.write('url ', b.indexOf('hsin') + 20)],
    ['undeclared hotspot', (b) => (b[masks(b)] = 3)],
    ['nonrectangular hotspot', (b) => (b[masks(b) + 64 * 128 + 64] = 0)],
    ['two faces for one hotspot', (b) => (b[masks(b) + 128 * 128] = 1)],
    ['malformed cube raster', (b) => (b[b.indexOf(Buffer.from([0xff, 0xd8, 0xff]))] = 0)],
  ];
  it.each(unsupported)('rejects %s before decoding', (_, mutate) => {
    expect(() => qtvrWorld(changed(mutate))).toThrow(StorageError);
  });

  it('rejects truncation, oversized files and cancellation before starting the decoder', async () => {
    for (const n of [0, 5, 12, 100, fixture.length - 1])
      expect(() => qtvrWorld(fixture.subarray(0, n))).toThrow(/QuickTime VR/);
    await expect(readQtvr(new Uint8Array(8 * 1024 * 1024 + 1))).rejects.toMatchObject({
      status: 413,
    });
    await expect(readQtvr(fixture, AbortSignal.abort())).rejects.toMatchObject({
      name: 'AbortError',
    });
  });

  it('cleans up the image bitmap and scratch canvas on cancellation during decoding', async () => {
    const controller = new AbortController();
    const close = vi.fn();
    const canvas = document.createElement('canvas');
    const create = vi.spyOn(document, 'createElement').mockReturnValue(canvas);
    const get = vi.spyOn(canvas, 'getContext').mockReturnValue({} as CanvasRenderingContext2D);
    vi.stubGlobal('createImageBitmap', async () => {
      controller.abort();
      return { close };
    });
    try {
      await expect(readQtvr(fixture, controller.signal)).rejects.toMatchObject({
        name: 'AbortError',
      });
      expect(close).toHaveBeenCalledOnce();
      expect(canvas.width).toBe(0);
    } finally {
      get.mockRestore();
      create.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('maps all six cube axes and keeps the back face continuous across the seam', () => {
    const side = 32;
    const faces = Array.from({ length: 6 }, (_, i) => {
      const pixels = new Uint8ClampedArray(side * side * 4);
      for (let p = 0; p < side * side; p++)
        pixels.set([i, p % side, Math.floor(p / side), 255], p * 4);
      return pixels;
    });
    const output = new Uint8ClampedArray(side * side * 32);
    projectQtvrCube(faces, side, output);
    const sample = (x: number, y: number) => {
      const offset = 4 * (y * side * 4 + x);
      return [...output.subarray(offset, offset + 4)];
    };
    expect(sample(0, 32)).toEqual([2, 16, 16, 255]);
    expect(sample(127, 32)).toEqual([2, 15, 16, 255]);
    expect(sample(64, 32)).toEqual([0, 16, 16, 255]);
    expect(sample(64, 0)).toEqual([4, 16, 16, 255]);
    expect(sample(64, 63)).toEqual([5, 16, 15, 255]);
    expect(sample(32, 32)[0]).toBe(3);
    expect(sample(96, 32)[0]).toBe(1);
    expect(sample(64, 8)[2]).toBeGreaterThan(sample(64, 0)[2]);
    expect(sample(64, 55)[2]).toBeLessThan(sample(64, 63)[2]);
  });
});
