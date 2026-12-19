import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rasterDimensions } from '../src/collaboration/model/avatar';
import { crc32 } from '../src/model/crc32';
import { blankGraph } from '../src/model/types';
import { updateStudioSprite } from '../src/studio/authoring';
import {
  deleteStudioCastMember,
  renameStudioCastMember,
  updateStudioCastContent,
} from '../src/studio/cast-authoring';
import { emptyStudioProject, getStudioProject, studioAssetLimits } from '../src/studio/document';
import {
  importStudioImage,
  placeStudioImage,
  prepareStudioImage,
  replaceStudioCastImage,
  verifyStudioImageAssets,
  type PreparedStudioImage,
} from '../src/studio/images';

const png = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=',
  ),
  (byte) => byte.charCodeAt(0),
);
const jpeg = new Uint8Array([255, 216, 255, 192, 0, 8, 8, 0, 1, 0, 1, 1, 255, 217]);
const webp = new Uint8Array([
  82, 73, 70, 70, 18, 0, 0, 0, 87, 69, 66, 80, 86, 80, 56, 76, 5, 0, 0, 0, 47, 0, 0, 0, 0, 0,
]);

function file(bytes: Uint8Array, name: string, type = 'application/octet-stream') {
  const buffer = bytes.slice().buffer;
  const file = new File([buffer], name, { type });
  // jsdom provides File and Blob but omits their browser byte-reading methods.
  const read = vi.fn(async () => buffer);
  Object.defineProperty(file, 'arrayBuffer', { value: read });
  return { file, read };
}

function studioGraph() {
  const graph = blankGraph('Whiteboard');
  graph.diagram.settings.studio = emptyStudioProject();
  return graph;
}

const fakeBitmap = { width: 1, height: 1, close: vi.fn() };
const decode = vi.fn<(blob: Blob, options: ImageBitmapOptions) => Promise<typeof fakeBitmap>>();

beforeEach(() => {
  fakeBitmap.close.mockReset();
  decode.mockReset().mockResolvedValue(fakeBitmap);
  vi.stubGlobal('createImageBitmap', decode);
});

afterEach(() => vi.unstubAllGlobals());

describe('Studio image import', () => {
  it.each([
    [png, 'image/png'],
    [jpeg, 'image/jpeg'],
    [webp, 'image/webp'],
  ])('uses the original container and browser decode for %s', async (bytes, mime) => {
    const source = file(bytes, 'misleading.gif', 'image/gif');
    const image = await prepareStudioImage(source.file);
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    expect(image).toMatchObject({
      name: 'misleading.gif',
      mime,
      encoding: 'base64',
      formatVersion: 1,
      byteLength: bytes.length,
      widthPx: 1,
      heightPx: 1,
      data: btoa(String.fromCharCode(...bytes)),
      sha256: Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join(''),
    });
    expect(decode).toHaveBeenCalledWith(
      expect.objectContaining({ type: mime, size: bytes.length }),
      { imageOrientation: 'from-image' },
    );
    expect(fakeBitmap.close).toHaveBeenCalledOnce();
    expect(Object.isFrozen(image)).toBe(true);
  });

  it.each([
    ['IHDR checksum', 29],
    ['IDAT payload', 41],
    ['IEND checksum', png.length - 1],
  ])('rejects a damaged PNG %s before browser decode', async (_label, offset) => {
    const damaged = png.slice();
    damaged[offset] ^= 1;

    expect(rasterDimensions(damaged, 'png')).toEqual([1, 1]);
    await expect(prepareStudioImage(file(damaged, 'damaged.png').file)).rejects.toMatchObject({
      status: 422,
    });
    expect(decode).not.toHaveBeenCalled();
  });

  it('rejects spoofed, truncated, animated, over-budget and undecodable images', async () => {
    const spoof = file(new TextEncoder().encode('<svg>image</svg>'), 'fake.png', 'image/png');
    await expect(prepareStudioImage(spoof.file)).rejects.toMatchObject({ status: 422 });
    await expect(
      prepareStudioImage(file(png.slice(0, -4), 'truncated.png').file),
    ).rejects.toMatchObject({ status: 422 });
    const tooBig = file(new Uint8Array(studioAssetLimits.assetBytes + 1), 'too-large.png');
    await expect(prepareStudioImage(tooBig.file)).rejects.toMatchObject({ status: 413 });
    expect(tooBig.read).not.toHaveBeenCalled();
    const oversized = png.slice();
    const header = new DataView(oversized.buffer);
    header.setUint32(16, 5_000);
    header.setUint32(29, crc32(oversized.subarray(12, 29)));
    await expect(prepareStudioImage(file(oversized, 'too-wide.png').file)).rejects.toMatchObject({
      status: 413,
    });
    const animated = new Uint8Array(webp.length + 4);
    animated.set(webp.slice(0, 12));
    new DataView(animated.buffer).setUint32(4, animated.length - 8, true);
    animated.set(new TextEncoder().encode('VP8X'), 12);
    animated[20] = 2;
    await expect(prepareStudioImage(file(animated, 'animation.webp').file)).rejects.toMatchObject({
      status: 422,
    });
    expect(decode).not.toHaveBeenCalled();

    decode.mockRejectedValueOnce(new Error('Decode failed'));
    await expect(prepareStudioImage(file(png, 'undecodable.png').file)).rejects.toThrow(
      'could not decode',
    );
    decode.mockResolvedValueOnce({ ...fakeBitmap, width: 2 });
    await expect(prepareStudioImage(file(png, 'bad-dimensions.png').file)).rejects.toThrow(
      'do not match',
    );
    expect(fakeBitmap.close).toHaveBeenCalledOnce();
  });

  it('checks one copy of each original and rejects inconsistent transfer metadata', async () => {
    const image = await prepareStudioImage(file(png, 'Whiteboard.png').file);
    const graph = importStudioImage(studioGraph(), image).graph;
    const [original] = getStudioProject(graph)!.assets;
    const copy = { ...original, id: crypto.randomUUID(), sha256: original.sha256.toUpperCase() };
    const mismatch = { status: 422, message: 'A Studio image does not match its saved original.' };

    decode.mockClear();
    await verifyStudioImageAssets([original, copy]);
    expect(decode).toHaveBeenCalledOnce();
    await expect(
      verifyStudioImageAssets([{ ...original, sha256: '0'.repeat(64) }]),
    ).rejects.toMatchObject(mismatch);
    await expect(verifyStudioImageAssets([{ ...original, widthPx: 2 }])).rejects.toMatchObject(
      mismatch,
    );
    await expect(
      verifyStudioImageAssets([original, { ...copy, mime: 'image/webp' }]),
    ).rejects.toMatchObject(mismatch);
  });

  it('uses the displayed dimensions of a rotated camera image and rejects unexplained swaps', async () => {
    const landscape = jpeg.slice();
    landscape[8] = 5;
    landscape[10] = 9;
    const orientationSix = [
      0xff, 0xe1, 0, 0x22, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 1,
      0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0,
    ];
    const rotated = new Uint8Array([
      ...landscape.slice(0, 2),
      ...orientationSix,
      ...landscape.slice(2),
    ]);
    decode.mockResolvedValue({ ...fakeBitmap, width: 5, height: 9 });
    await expect(prepareStudioImage(file(rotated, 'Camera.jpeg').file)).resolves.toMatchObject({
      widthPx: 5,
      heightPx: 9,
      data: btoa(String.fromCharCode(...rotated)),
    });
    await expect(prepareStudioImage(file(landscape, 'Landscape.jpeg').file)).rejects.toThrow(
      'do not match',
    );
  });

  it('rejects promptly on cancellation and releases a late decoded bitmap', async () => {
    const controller = new AbortController();
    let finish!: (bitmap: typeof fakeBitmap) => void;
    decode.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const preparing = prepareStudioImage(file(png, 'delayed.png').file, controller.signal);
    const result = expect(preparing).rejects.toMatchObject({ name: 'AbortError' });
    await expect.poll(() => decode.mock.calls.length).toBe(1);
    controller.abort();
    await result;
    expect(fakeBitmap.close).not.toHaveBeenCalled();
    finish(fakeBitmap);
    await expect.poll(() => fakeBitmap.close.mock.calls.length).toBe(1);

    const unstarted = file(png, 'do-not-read.png');
    await expect(prepareStudioImage(unstarted.file, controller.signal)).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(unstarted.read).not.toHaveBeenCalled();
  });

  it('shares an immutable original across Cast imports and multiple independent Stage projections', async () => {
    const graph = studioGraph();
    const original = await prepareStudioImage(file(png, 'Sketch.png').file);
    const inserted = importStudioImage(graph, original);
    expect(inserted.spriteId).toBeUndefined();
    const placed = placeStudioImage(inserted.graph, inserted.castId, {
      xPx: 1,
      yPx: 2,
      widthPx: 75,
      heightPx: 40,
      locked: true,
    });
    const placedAgain = placeStudioImage(placed.graph, inserted.castId, { xPx: 6, yPx: 7 });
    const centered = placeStudioImage(placedAgain.graph, inserted.castId, {
      xPx: 60.5,
      yPx: 20,
      widthPx: 55,
      heightPx: 22,
      anchor: 'center',
    });
    const stageDrop = importStudioImage(
      centered.graph,
      await prepareStudioImage(file(png, 'Same bytes.png').file),
      {
        name: 'Second Cast label',
        position: { xPx: 3, yPx: 4 },
      },
    );
    const saved = getStudioProject(stageDrop.graph)!;
    expect(saved.assets).toHaveLength(1);
    expect(stageDrop.assetId).toBe(inserted.assetId);
    expect(stageDrop.castId).not.toBe(inserted.castId);
    expect(saved.cast).toMatchObject([
      { id: inserted.castId, name: 'Sketch.png', content: { assetId: inserted.assetId } },
      { id: stageDrop.castId, name: 'Second Cast label', content: { assetId: inserted.assetId } },
    ]);
    expect(saved.sprites).toMatchObject([
      {
        id: placed.spriteId,
        castId: inserted.castId,
        locked: true,
        transform: { xPx: 1, yPx: 2, widthPx: 75, heightPx: 40 },
      },
      {
        id: placedAgain.spriteId,
        castId: inserted.castId,
        transform: { xPx: 6, yPx: 7, widthPx: 1, heightPx: 1 },
      },
      {
        id: centered.spriteId,
        castId: inserted.castId,
        transform: { xPx: 33, yPx: 9, widthPx: 55, heightPx: 22 },
      },
      { id: stageDrop.spriteId, castId: stageDrop.castId, transform: { xPx: 3, yPx: 4 } },
    ]);
    expect(getStudioProject(graph)).toEqual(emptyStudioProject());
    expect(getStudioProject(inserted.graph)?.sprites).toEqual([]);
  });

  it('changes only the Cast reference on replacement and discards an unused original from that revision', async () => {
    const [image, replacement] = await Promise.all([
      prepareStudioImage(file(png, 'Whiteboard.png').file),
      prepareStudioImage(file(webp, 'New whiteboard.webp').file),
    ]);
    const first = importStudioImage(studioGraph(), image, {
      position: { xPx: 10, yPx: 22, locked: true },
    });
    const second = placeStudioImage(first.graph, first.castId, {
      xPx: 85,
      yPx: 45,
      widthPx: 30,
      heightPx: 21,
    });
    const before = getStudioProject(second.graph)!;
    const sceneId = crypto.randomUUID();
    const channelId = crypto.randomUUID();
    before.scenes.push({ id: sceneId, name: 'Intro', frameCount: 30 });
    before.channels.push({ id: channelId, sceneId, name: 'Whiteboard' });
    before.spans.push({
      id: crypto.randomUUID(),
      channelId,
      spriteId: first.spriteId!,
      firstFrame: 0,
      endFrame: 30,
    });
    const changed = replaceStudioCastImage(second.graph, first.castId, replacement);
    const after = getStudioProject(changed.graph)!;
    expect(after.cast).toEqual([
      { ...before.cast[0], content: { kind: 'asset', assetId: changed.assetId } },
    ]);
    expect(after.sprites).toEqual(before.sprites);
    expect(after.spans).toEqual(before.spans);
    expect(after.spans[0].spriteId).toBe(first.spriteId);
    expect(after.assets.map(({ id }) => id)).toEqual([changed.assetId]);
    expect(getStudioProject(second.graph)?.assets[0].id).toBe(first.assetId);
    const shared = importStudioImage(second.graph, image);
    const independent = getStudioProject(
      replaceStudioCastImage(shared.graph, first.castId, replacement).graph,
    )!;
    expect(independent.assets).toHaveLength(2);
    expect(independent.cast[1].content).toEqual({ kind: 'asset', assetId: first.assetId });
    expect(replaceStudioCastImage(changed.graph, first.castId, replacement).graph).toBe(
      changed.graph,
    );
  });

  it('retains shared registration and independent sprite pivots when replacing an image', async () => {
    const image = await prepareStudioImage(file(png, 'Whiteboard.png').file);
    const first = importStudioImage(studioGraph(), image, { position: { xPx: 15, yPx: 30 } });
    const regPoint = { x: 0.125, y: 1.5 };
    const pivot = { x: -0.5, y: 1 };
    const shared = updateStudioCastContent(first.graph, first.castId, {
      kind: 'asset',
      assetId: first.assetId,
      regPoint,
    });
    const second = placeStudioImage(shared, first.castId, { xPx: 75, yPx: 30 }, { pivot });
    const replacement = await prepareStudioImage(file(webp, 'New whiteboard.webp').file);
    const changed = replaceStudioCastImage(second.graph, first.castId, replacement);
    const after = getStudioProject(changed.graph)!;
    expect(after.cast[0].content).toEqual({ kind: 'asset', assetId: changed.assetId, regPoint });
    expect(after.sprites.map((sprite) => sprite.pivot)).toEqual([undefined, pivot]);
    expect(after.sprites).toEqual(getStudioProject(second.graph)?.sprites);
  });

  it('keeps Matte on the selected PNG placement and clears it on a JPEG replacement', async () => {
    const image = await prepareStudioImage(file(png, 'Whiteboard.png').file);
    const first = importStudioImage(studioGraph(), image, { position: { xPx: 15, yPx: 30 } });
    const second = placeStudioImage(
      first.graph,
      first.castId,
      { xPx: 75, yPx: 30 },
      { matte: true },
    );
    const before = getStudioProject(second.graph)!;
    expect(before.sprites.map((sprite) => sprite.matte)).toEqual([undefined, true]);
    const modified = updateStudioSprite(second.graph, first.spriteId!, { matte: false });
    const replacement = await prepareStudioImage(file(jpeg, 'Photo.jpg').file);
    const after = replaceStudioCastImage(modified, first.castId, replacement);
    for (const sprite of getStudioProject(after.graph)!.sprites) {
      expect(sprite).not.toHaveProperty('matte');
      expect(() => updateStudioSprite(after.graph, sprite.id, { matte: true })).toThrow(
        'Matte requires a shape or PNG',
      );
    }
    expect(before.sprites[1].matte).toBe(true);
  });

  it('renames one Cast member while keeping the original and its existing instances', async () => {
    const image = await prepareStudioImage(file(png, 'Whiteboard.png').file);
    const first = importStudioImage(studioGraph(), image, { position: { xPx: 15, yPx: 30 } });
    const second = placeStudioImage(first.graph, first.castId, { xPx: 75, yPx: 30 });
    const before = getStudioProject(second.graph)!;
    const renamed = renameStudioCastMember(second.graph, first.castId, '  Checkout sketch  ');
    const after = getStudioProject(renamed)!;

    expect(after.cast).toEqual([{ ...before.cast[0], name: 'Checkout sketch' }]);
    expect(after.assets).toBe(before.assets);
    expect(after.sprites).toBe(before.sprites);
    expect(before.cast[0].name).toBe('Whiteboard.png');
    expect(renameStudioCastMember(renamed, first.castId, 'Checkout sketch')).toBe(renamed);
    expect(() => renameStudioCastMember(renamed, first.castId, ' ')).toThrow(
      'Enter a Cast member name',
    );
  });

  it('blocks deletion of a referenced Cast member and releases only its last unshared original', async () => {
    const [image, otherImage] = await Promise.all([
      prepareStudioImage(file(png, 'Whiteboard.png').file),
      prepareStudioImage(file(webp, 'Sign.webp').file),
    ]);
    const first = importStudioImage(studioGraph(), image);
    const second = importStudioImage(first.graph, image, { name: 'Shared whiteboard' });
    const unrelated = importStudioImage(second.graph, otherImage);
    const placed = placeStudioImage(unrelated.graph, first.castId, { xPx: 7, yPx: 12 });
    const before = getStudioProject(unrelated.graph)!;

    expect(() => deleteStudioCastMember(placed.graph, first.castId)).toThrow('sprites that use');
    expect(getStudioProject(placed.graph)?.sprites.map(({ id }) => id)).toEqual([placed.spriteId]);

    const oneRemaining = deleteStudioCastMember(unrelated.graph, first.castId);
    const shared = getStudioProject(oneRemaining)!;
    expect(shared.cast.map(({ id }) => id)).toEqual([second.castId, unrelated.castId]);
    expect(shared.assets).toBe(before.assets);

    const noneRemaining = getStudioProject(deleteStudioCastMember(oneRemaining, second.castId))!;
    expect(noneRemaining.cast.map(({ id }) => id)).toEqual([unrelated.castId]);
    expect(noneRemaining.assets.map(({ id }) => id)).toEqual([unrelated.assetId]);
    expect(before.assets.map(({ id }) => id)).toEqual([first.assetId, unrelated.assetId]);
  });

  it('leaves the graph intact if placement is invalid, an image is unverified, or capacity is exhausted', async () => {
    const graph = studioGraph();
    const image = await prepareStudioImage(file(png, 'Original.png').file);
    expect(() =>
      importStudioImage(graph, image, { position: { xPx: 1, yPx: 1, widthPx: -1 } }),
    ).toThrow('dimensions must be positive');
    expect(() => importStudioImage(graph, { ...image } as PreparedStudioImage)).toThrow(
      'verify a local image',
    );
    const project = getStudioProject(graph)!;
    expect(project).toEqual(emptyStudioProject());

    const large = studioAssetLimits.assetBytes;
    project.assets = Array.from({ length: 4 }, (_, index) => ({
      id: crypto.randomUUID(),
      mime: 'image/png',
      encoding: 'base64',
      formatVersion: 1,
      byteLength: large,
      widthPx: 1,
      heightPx: 1,
      sha256: (index + 1).toString().repeat(64),
      data: String.fromCharCode(65 + index).repeat(4 * Math.ceil(large / 3) - 2) + 'A=',
    }));
    expect(() => importStudioImage(graph, image)).toThrow('8 MiB');
    expect(project.assets).toHaveLength(4);
    expect(project.cast).toHaveLength(0);
    expect(project.sprites).toHaveLength(0);
  });
});
