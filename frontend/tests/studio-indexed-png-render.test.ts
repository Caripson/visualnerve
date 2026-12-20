import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { withStudioProject } from '../src/studio/authoring';
import type { StudioAssetV1, StudioProjectV1 } from '../src/studio/document';
import { indexedPngColors } from '../src/studio/indexed-png';
import { interactiveExample } from '../src/studio/interactive-example';
import { decodeRgbaPng } from '../src/studio/matte-png';
import { studioPaletteAt } from '../src/studio/score-palettes';
import { createSpriteHitTest } from '../src/studio/sprite-hits';
import { studioInkPixels, studioInkSurface, studioMatte } from '../src/studio/sprite-matte';
import { studioStageFrameSVG } from '../src/studio/stage-frame-export';
import { paletteProject } from '../src/studio/stage-palette';
import { stageFrameExportAt } from '../src/studio/stage-projection';

// 4 x 1, 2-bit indices 0,1,2,3. Two black slots carry different alpha.
const indexed =
  'iVBORw0KGgoAAAANSUhEUgAAAAQAAAABAgMAAACEUudeAAAADFBMVEUAAAD///8AAAD9gRRNher/AAAABHRSTlP//4AA6I3MzQAAAApJREFUeJxjkAYAAB0AHI709SEAAAAASUVORK5CYII=';

function png(data = indexed): StudioAssetV1 {
  const bytes = Buffer.from(data, 'base64');
  return {
    id: crypto.randomUUID(),
    formatVersion: 1,
    mime: 'image/png',
    encoding: 'base64',
    widthPx: 4,
    heightPx: 1,
    data,
    byteLength: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
}

function fixture() {
  const { graph, studio, add } = interactiveExample('Ink', 'Two palettes', {
    widthPx: 160,
    heightPx: 90,
    background: '#eeeeee',
  });
  const asset = png();
  studio.assets.push(asset);
  const source = { kind: 'asset' as const, assetId: asset.id };
  add('Mapped', { ...source, paletteIndices: [0, 1, 2, 255] }, 0, 0, 160, 40);
  add('Original', source, 0, 40, 160, 40);
  const base = crypto.randomUUID(),
    next = crypto.randomUUID();
  studio.cast.push(
    {
      id: base,
      name: 'Day',
      content: { kind: 'palette', colors: ['#FFFFFF', '#000000', '#771234'] },
    },
    {
      id: next,
      name: 'Night',
      content: { kind: 'palette', colors: ['#ab9adf', '#123abc', '#424242'] },
    },
  );
  const sceneId = studio.scenes[0].id;
  const at = (frame: number) => ({ sceneId, frame });
  studio.paletteCastId = base;
  studio.palettePoints = [{ id: crypto.randomUUID(), ...at(10), castId: next }];
  const view = (frame?: number) =>
    paletteProject(studio, studioPaletteAt(studio, frame === undefined ? undefined : at(frame)));
  return { graph, studio, asset, at, view };
}

function image(project: StudioProjectV1, member = 0) {
  const { content } = project.cast[member];
  if (content.kind !== 'asset') throw new Error('Missing image');
  return project.assets.find((asset) => asset.id === content.assetId)!;
}

it('validates indexed pixels, ignores truecolor suggested palettes and rechecks replaced bytes', () => {
  const asset = png();
  expect(indexedPngColors(asset)).toEqual(['#000000', '#ffffff', '#000000', '#fd8114']);
  const suggested = png(
    'iVBORw0KGgoAAAANSUhEUgAAAAQAAAABCAIAAAB2XpiaAAAADFBMVEUAAAD///8AAAD9gRRNher/AAAAC0lEQVR4nGNgQAIAAA0AATBGj/4AAAAASUVORK5CYII=',
  );
  expect(indexedPngColors(suggested)).toBeUndefined();
  const missingSlot = png(
    'iVBORw0KGgoAAAANSUhEUgAAAAQAAAABAgMAAACEUudeAAAACVBMVEUAAAD///8AAABzxoNxAAAACklEQVR4nGOQBgAAHQAcjvT1IQAAAABJRU5ErkJggg==',
  );
  expect(() => indexedPngColors(missingSlot)).toThrow(/palette index/);
  asset.data = asset.data.replace('her/', 'herA');
  expect(() => indexedPngColors(asset)).toThrow(/checksum/);
});

it('projects duplicate RGB slots independently and preserves unmapped slots, alpha and IDAT', () => {
  const { studio, asset, view } = fixture();
  const before = structuredClone(studio);
  const day = image(view());
  expect(image(view(3))).toBe(day);
  expect(image(view(3), 1)).toBe(asset);
  expect([...decodeRgbaPng(day)]).toEqual([
    255, 255, 255, 255, 0, 0, 0, 255, 119, 18, 52, 128, 253, 129, 20, 0,
  ]);
  const bytes = Buffer.from(asset.data, 'base64');
  const end = bytes.indexOf('PLTE') + 4 + 12 + 4;
  expect(Buffer.from(day.data, 'base64').subarray(end)).toEqual(bytes.subarray(end));
  expect(indexedPngColors(image(view(10)))).toEqual(['#ab9adf', '#123abc', '#424242', '#fd8114']);
  expect(studio).toEqual(before);
  studio.disabledScoreEffects = ['palette'];
  expect(image(view(10))).toBe(asset);
  delete studio.disabledScoreEffects;
  delete studio.paletteCastId;
  expect(image(view(10))).toBe(asset);
});

it('samples fades and cycles by slot even after a seek past the cached pictures', () => {
  const { studio, asset, at, view } = fixture();
  const [change] = studio.palettePoints!;
  studio.palettePoints = [
    { ...change, fadeFrames: 8, fadeVia: 'white' },
    {
      ...change,
      id: crypto.randomUUID(),
      ...at(20),
      cycle: { first: 0, last: 2, intervalFrames: 1 },
    },
  ];
  const initial = image(view(10));
  const white = image(view(14));
  expect(indexedPngColors(white)).toEqual(['#ffffff', '#ffffff', '#ffffff', '#fd8114']);
  expect(studioMatte(white)).toBe(studioMatte(asset));
  const slots = (frame: number) => indexedPngColors(image(view(frame)))!;
  expect(slots(20)[0]).toBe('#ab9adf');
  expect(slots(21)[0]).toBe('#424242');
  expect(slots(22)[0]).toBe('#123abc');
  expect(slots(23)[0]).toBe('#ab9adf');
  expect(image(view(10)).data).toBe(initial.data);
});

it('keeps both indexed palettes and the raw shared PNG in one SVG wipe', () => {
  const { graph, studio, asset, at, view } = fixture();
  studio.transitionPoints = [
    {
      id: crypto.randomUUID(),
      ...at(10),
      kind: 'wipe',
      direction: 'right',
      durationFrames: 8,
    },
  ];
  const source = stageFrameExportAt(withStudioProject(graph, studio), {
    kind: 'saved',
    position: at(14),
  });
  const svg = studioStageFrameSVG(source);
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  const urls = [...doc.querySelectorAll('image')].map((node) => node.getAttribute('href'));
  expect(new Set(urls)).toEqual(
    new Set(
      [asset, image(view(9)), image(view(14))].map(({ data }) => 'data:image/png;base64,' + data),
    ),
  );
});

it('preserves white-key Matte and hit contours while applying Ink to the projected colors', () => {
  const { studio, asset, view } = fixture();
  const [tile, probe] = studio.sprites;
  tile.matte = probe.matte = true;
  studio.cast[1].content = { kind: 'shape', shape: 'rectangle' };
  const projected = view(1);
  const day = image(projected);
  expect(studioMatte(day)).toBe(studioMatte(asset));
  const compare = createSpriteHitTest(projected);
  const hits = [15, 55, 95, 135].map(
    (xPx) =>
      compare(
        probe.id,
        { transform: { ...tile.transform, xPx, yPx: 12, widthPx: 6, heightPx: 6 }, scale: 1 },
        tile.id,
        { transform: tile.transform, scale: 1 },
      ).within,
  );
  expect(hits).toEqual([true, false, true, false]);
  const key = { kind: 'backgroundTransparent', color: '#FFFFFF' } as const;
  const keyed = studioInkPixels(day, key);
  expect([...keyed.subarray(0, 8)]).toEqual([255, 255, 255, 255, 0, 0, 0, 0]);
  expect(studioInkSurface(day, key).outline).toBe(studioInkSurface(asset, key).outline);
  const mask = { kind: 'mask', castId: tile.castId } as const;
  expect(studioInkPixels(day, mask, day)).toEqual(studioInkPixels(day, mask, asset));
  expect([...studioInkPixels(day, { kind: 'notCopy' }).subarray(0, 4)]).toEqual([0, 0, 0, 255]);
});
