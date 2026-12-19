import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { getBehaviorLibrary } from '../src/behaviors/document';
import { createEmptySimulationModel } from '../src/simulation/starter';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import {
  evaluateStudioBehaviorTrial,
  studioBehaviorTraceTrialSeed,
} from '../src/studio/behavior-diagnostics';
import {
  fitStudioSpriteRect,
  measureStudioSprite,
  type StudioSpriteLayout,
} from '../src/studio/behavior-sprite-geometry';
import { createBitmap, encodeBitmapPng, setPixel } from '../src/studio/bitmap';
import { getStudioProject, type CastContent, type SpriteQuad } from '../src/studio/document';
import { createSpriteHitTest } from '../src/studio/sprite-hits';
import { studioMatte, studioMatteError, studioMattePath } from '../src/studio/sprite-matte';
import { createStudioMatteExample } from '../src/studio/matte-example';

function layout(
  x: number,
  y: number,
  widthPx: number,
  heightPx = widthPx,
  rotationRad = 0,
  scale = 1,
): StudioSpriteLayout {
  return {
    transform: { xPx: x - widthPx / 2, yPx: y - heightPx / 2, widthPx, heightPx, rotationRad },
    scale,
  };
}
const disc: CastContent = { kind: 'shape', shape: 'ellipse' };
const block: CastContent = { kind: 'shape', shape: 'rectangle' };
const fixture = getStudioProject(createStudioMatteExample('Fit'))!;
const [tile, probe] = fixture.sprites.slice(-2);
const png = fixture.cast.find((c) => c.id === tile.castId)!.content;
const tileLayout = { transform: tile.transform, scale: 1 };
function compare(first: CastContent, second: CastContent, enableA = true, enableB = true) {
  const hit = createSpriteHitTest({
    assets: fixture.assets,
    cast: [
      { id: probe.castId, name: 'First', content: first },
      { id: tile.castId, name: 'Second', content: second },
    ],
    sprites: [
      { ...probe, matte: enableA },
      { ...tile, matte: enableB },
    ],
  });
  return (a: StudioSpriteLayout, b: StudioSpriteLayout) => hit(probe.id, a, tile.id, b);
}
const clear = { intersects: false, within: false };
const edge = { intersects: true, within: false };
const inside = { intersects: true, within: true };

// Under this perspective y' = y / (2 - y), so the halfway scanline
// lands at 40 instead of 60. The side edges are x=30-y/4 and x=90+y/4.
const perspective: SpriteQuad = [
  { x: 0.25, y: 0 },
  { x: 0.75, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];
function trapezoid(x = 60) {
  const shape = layout(x, 60, 120);
  shape.transform.quad = perspective;
  return shape;
}

it('distinguishes a clipped corner, exact edge contact and containment in a projected sprite', () => {
  const rect = compare(block, block, false, false);
  for (const flipH of [false, true]) {
    const shape = trapezoid();
    shape.transform.flipH = flipH;
    for (const [x, expected] of [
      [18.749, clear],
      [18.75, edge],
      [21.249, edge],
      [21.25, inside],
    ] as const) {
      const marker = layout(x, 40, 2);
      expect(rect(marker, shape)).toMatchObject(expected);
      expect(rect(shape, marker).intersects).toBe(expected.intersects);
    }
    expect(rect(trapezoid(), shape)).toMatchObject(inside);
    expect(rect(trapezoid(180), shape)).toMatchObject(edge);
    expect(rect(trapezoid(180.001), shape)).toMatchObject(clear);
  }
});

it('keeps projected Matte ellipses tangent to a neighboring disk, box and sloped outline', () => {
  const shape = trapezoid();
  // The projected circle has center (60,60) and radii (30√2,60).
  const radius = 30 * Math.SQRT2;
  const pair = compare(disc, disc);
  expect(pair(shape, trapezoid(60 + 2 * radius))).toMatchObject(edge);
  expect(pair(shape, trapezoid(60 + 2 * radius + 0.001))).toMatchObject(clear);
  expect(pair(shape, layout(60, 60, 2 * radius, 120))).toMatchObject(inside);
  expect(pair(layout(60, 60, 2 * radius, 120), shape)).toMatchObject(inside);
  const discRect = compare(disc, block);
  expect(discRect(shape, shape)).toMatchObject(inside);
  expect(discRect(shape, trapezoid(60.001))).toMatchObject(edge);
  expect(discRect(shape, layout(60, 60, 2 * radius, 120))).toMatchObject(inside);
  expect(discRect(shape, layout(61 + radius, 60, 2))).toMatchObject(edge);
  expect(discRect(shape, layout(61.001 + radius, 60, 2))).toMatchObject(clear);
  expect(compare(block, disc)(trapezoid(), shape)).toMatchObject(edge);
});

it('maps PNG ink runs and holes through perspective with closed ink edges', () => {
  const image = createBitmap(2, 2);
  setPixel(image, { x: 0, y: 0 }, '#154251');
  setPixel(image, { x: 1, y: 0 }, '#154251');
  const bytes = encodeBitmapPng(image);
  const asset = {
    ...fixture.assets[0],
    widthPx: 2,
    heightPx: 2,
    data: Buffer.from(bytes).toString('base64'),
    byteLength: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
  const hit = createSpriteHitTest({
    assets: [asset],
    cast: [
      { id: tile.castId, name: 'Tile', content: { kind: 'asset', assetId: asset.id } },
      { id: probe.castId, name: 'Probe', content: disc },
    ],
    sprites: [
      { ...probe, matte: true },
      { ...tile, matte: true },
    ],
  });
  const mask = trapezoid();
  for (const [y, expected] of [
    [39, inside],
    [39.001, edge],
    [41, edge],
    [41.001, clear],
  ] as const) {
    const marker = layout(60, y, 2);
    expect(hit(probe.id, marker, tile.id, mask)).toMatchObject({ ...expected, matte: true });
    expect(hit(tile.id, mask, probe.id, marker).intersects).toBe(expected.intersects);
  }
  expect(hit(tile.id, mask, tile.id, mask)).toMatchObject(inside);
  mask.transform.rotationRad = Math.PI / 2;
  mask.transform.flipV = true;
  expect(hit(probe.id, layout(39, 60, 2), tile.id, mask)).toMatchObject(inside);
  expect(hit(probe.id, layout(41.001, 60, 2), tile.id, mask)).toMatchObject(clear);
});

it('fits four warped corners through rotation, skew, reflection, zoom and a displaced pin', () => {
  const saved = trapezoid();
  saved.transform.rotationRad = Math.PI / 2;
  saved.transform.skewDeg = (-Math.atan2(3, 4) * 180) / Math.PI;
  saved.transform.flipH = true;
  saved.pivot = { x: -0.25, y: 0.125 };
  saved.scale = 2;
  // Width 80 and height 50 give X extent 2·0.8·50 and Y extent
  // 2·(0.75·80+0.6·50), with extrema at different pairs of corners.
  const rect = { left: 30, top: 15, right: 110, bottom: 195 };
  const result = fitStudioSpriteRect(saved, true, rect);
  expect(result.layout.transform.widthPx).toBeCloseTo(80);
  expect(result.layout.transform.heightPx).toBeCloseTo(50);
  expect(result.current.geometry).toMatchObject(rect);
  expect(result.layout.transform.quad).toEqual(perspective);
  expect(() => fitStudioSpriteRect(saved, true, { ...rect, bottom: 40 })).toThrow(/four corners/);
});

it('measures flipped artwork about its center or an explicit off-canvas registration point', () => {
  const saved = layout(16, 23, 12, 6, Math.PI / 2, 2);
  Object.assign(saved.transform, { flipH: true, flipV: true, skewDeg: 180 });
  // The local axes become (0,-2) and (-2,0) after the combined turn.
  expect(measureStudioSprite(saved, false)?.geometry).toEqual({
    x: 22,
    y: 35,
    left: 10,
    top: 11,
    right: 22,
    bottom: 35,
  });
  const pinned = { ...saved, pivot: { x: -0.25, y: 1.5 } };
  expect(measureStudioSprite(pinned, false)?.geometry).toEqual({
    x: 7,
    y: 29,
    left: 13,
    top: -1,
    right: 25,
    bottom: 23,
  });
  expect(measureStudioSprite(pinned, true)?.geometry).toEqual({
    x: 16,
    y: 23,
    left: 22,
    top: -7,
    right: 34,
    bottom: 17,
  });
});

it('fits a non-square rect when the two unsigned axis projections coincide', () => {
  const angle = Math.atan2(3, 4);
  const saved = layout(40, 30, 30, 20, angle, 2);
  // Axis vectors (0.8,0.6) and (-0.8,0.6) allow any 4:3 bounding box.
  saved.transform.skewDeg = 90 - (2 * angle * 180) / Math.PI;
  const rect = { left: 0, top: 0, right: 160, bottom: 120 };
  const fit = fitStudioSpriteRect(saved, false, rect);
  expect(fit.layout.transform.widthPx).toBeCloseTo(60);
  expect(fit.layout.transform.heightPx).toBeCloseTo(40);
  expect(fit.current.geometry).toMatchObject(rect);
  expect(() => fitStudioSpriteRect(saved, false, { ...rect, right: 120 })).toThrow(/skew/);
});

// Positive local Y maps to (0.6,0.8), so x - 0.75*y measures local X.
const tilt = (-Math.atan2(3, 4) * 180) / Math.PI;
function skew(x: number, y: number, size: number) {
  const box = layout(x, y, size);
  box.transform.skewDeg = tilt;
  return box;
}

it('compares projected edges of skewed boxes in both directions, including exact contact', () => {
  const frame = skew(0, 0, 20);
  const hit = compare(block, block, false, false);
  for (const [x, expected] of [
    [8.25, inside],
    [8.26, edge],
    [11.75, edge],
    [11.76, clear],
  ] as const) {
    const marker = layout(x, 0, 2);
    expect(hit(marker, frame)).toMatchObject(expected);
    expect(hit(frame, marker).intersects).toBe(expected.intersects);
  }
  expect(hit(frame, frame)).toMatchObject(inside);
});

it('keeps tangencies and containment exact for Matte ellipses under skew and reflection', () => {
  const frame = skew(0, 0, 20);
  frame.transform.flipV = true;
  const both = compare(disc, disc);
  expect(both(skew(20, 0, 20), frame)).toMatchObject(edge);
  expect(both(skew(20.001, 0, 20), frame)).toMatchObject(clear);
  expect(both(skew(3, 4, 10), frame)).toMatchObject(inside);
  expect(both(skew(3, 4.001, 10), frame)).toMatchObject(edge);
  // The square's top edge is tangent to the ellipse at (6,8).
  expect(compare(block, disc)(layout(6, 9, 2), frame)).toMatchObject(edge);
  expect(compare(block, disc)(layout(6, 9.001, 2), frame)).toMatchObject(clear);
  expect(compare(disc, block)(frame, layout(0, 0, 30, 16))).toMatchObject(inside);
  expect(compare(disc, block)(frame, layout(0, 0, 30, 15.99))).toMatchObject(edge);
});

it('preserves narrow contact on either side of an edge-on tilt and at both skew limits', () => {
  const discs = compare(disc, disc);
  const boxes = compare(block, block);
  for (const skewDeg of [-21474836.48, -90.01, 89.99, 90.01, 21474836.47]) {
    const rotated = (distance: number) => {
      const item = layout(
        40 + distance * Math.cos(0.5),
        20 + distance * Math.sin(0.5),
        20,
        10,
        0.5,
        1.5,
      );
      item.transform.skewDeg = skewDeg;
      return item;
    };
    const a = rotated(0);
    for (const hit of [discs, boxes]) {
      expect(hit(a, a)).toMatchObject(inside);
      expect(hit(a, rotated(30))).toMatchObject(edge);
      expect(hit(a, rotated(30.01))).toMatchObject(clear);
    }
  }
});

it('maps Matte PNG ink and transparent holes through both flips, skew, rotation and scale', () => {
  const image = createBitmap(2, 2);
  setPixel(image, { x: 0, y: 0 }, '#cc4400');
  const bytes = encodeBitmapPng(image);
  const asset = {
    ...fixture.assets[0],
    widthPx: 2,
    heightPx: 2,
    data: Buffer.from(bytes).toString('base64'),
    byteLength: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
  const hit = createSpriteHitTest({
    assets: [asset],
    cast: [
      { id: probe.castId, name: 'Disc', content: disc },
      { id: tile.castId, name: 'Tile', content: { kind: 'asset', assetId: asset.id } },
    ],
    sprites: [
      { ...probe, matte: true },
      { ...tile, matte: true },
    ],
  });
  const mask = layout(100, 100, 20, 20, Math.PI / 2, 2);
  Object.assign(mask.transform, { flipH: true, flipV: true, skewDeg: tilt });
  // The single ink pixel's center (-5,-5) lands at (-8,+16) in Stage coordinates.
  for (const [x, y, expected] of [
    [92, 116, inside],
    [100, 100, edge],
    [108, 84, clear],
    [108, 104, clear],
    [92, 96, clear],
  ] as const) {
    const marker = layout(x, y, 2);
    expect(hit(probe.id, marker, tile.id, mask)).toMatchObject({ ...expected, matte: true });
    expect(hit(tile.id, mask, probe.id, marker).intersects).toBe(expected.intersects);
  }
});

it('treats a sprite seen edge-on as empty even when its projected bounds span both axes', () => {
  const flat = layout(0, 0, 40, 40, Math.PI / 4);
  for (const skewDeg of [-450, 90, 270]) {
    flat.transform.skewDeg = skewDeg;
    expect(measureStudioSprite(flat, false)?.geometry).toMatchObject({
      left: -28,
      right: 28,
      top: -28,
      bottom: 28,
    });
    expect(compare(disc, png)(flat, tileLayout)).toMatchObject({ ...clear, matte: true });
    expect(compare(block, block, false, false)(layout(0, 0, 100), flat)).toMatchObject(clear);
    expect(compare(disc, disc)(flat, flat)).toMatchObject(clear);
    expect(() =>
      fitStudioSpriteRect(flat, false, { left: 0, top: 0, right: 80, bottom: 80 }),
    ).toThrow(/edge-on/);
  }
});
it('separates slivers even when the rounded bounding boxes overlap, detects exact contact and measures full containment', () => {
  const hit = compare(block, block, false, false);
  const a = layout(0, 0, 120, 4, Math.PI / 4);
  const parallel = (n: number) => layout(n * Math.SQRT1_2, -n * Math.SQRT1_2, 120, 4, Math.PI / 4);
  const b = parallel(4.01);
  expect(measureStudioSprite(a, false)?.geometry.right).toBeGreaterThan(
    measureStudioSprite(b, false)!.geometry.left,
  );
  expect(hit(a, b)).toMatchObject({ ...clear, matte: false });
  expect(hit(a, parallel(4))).toMatchObject(edge);
  expect(hit(a, parallel(3))).toMatchObject(edge);
  expect(hit(layout(0, 0, 240, 8, Math.PI / 4, 0.5), a)).toMatchObject(inside);
  expect(hit(layout(0, 0, 2, 2, Math.PI / 6), a)).toMatchObject(inside);
  expect(hit(layout(0, 0, 30, 4, -Math.PI / 4), a)).toMatchObject(edge);
  expect(hit(a, layout(0, 0, 2, 2))).toMatchObject(edge);
});

it.each([
  [false, false],
  [false, true],
  [true, false],
  [true, true],
])('tests the white and transparent halves of the notch with Matte %s, %s', (a, b) => {
  const hit = compare(disc, png, a, b);
  for (const y of [145, 210]) {
    expect(hit(layout(360, y, 8), tileLayout)).toMatchObject({
      ...(a && b ? clear : inside),
      matte: a && b,
    });
  }
  expect(hit(layout(400, 180, 40), tileLayout)).toMatchObject(a && b ? edge : inside);
  expect(hit(layout(440, 180, 40), tileLayout)).toMatchObject(inside);
  expect(hit(layout(410, 180, 40), tileLayout)).toMatchObject(a && b ? edge : inside);
  expect(hit(layout(470, 180, 40), tileLayout)).toMatchObject(inside);
});

it('carries a cutout through rotation, translation and non-unit scale and compares the holes of two different placements', () => {
  // Rotate around (430,180) and double the artwork. Local (-70,0) goes to (0,-140).
  const turned = layout(430, 180, 300, 240, Math.PI / 2, 2);
  const hit = compare(block, png);
  expect(hit(layout(430, 40, 30, 30, Math.PI / 5), turned)).toMatchObject(clear);
  expect(hit(layout(430, 160, 20), turned)).toMatchObject(edge);
  expect(hit(layout(430, 180, 20), turned)).toMatchObject(inside);
  const pair = compare(png, png);
  expect(pair(turned, turned)).toMatchObject(inside);
  expect(pair(layout(430, 40, 20, 20), turned)).toMatchObject(clear);
  expect(pair(layout(430, 180, 300, 240, -Math.PI / 2, 2), turned)).toMatchObject(edge);
  expect(pair(layout(430, 250, 10, 10), turned)).toMatchObject(inside);
});

it('counts tangency between ellipses and rotated edges without treating their corners as ink', () => {
  const circle = layout(0, 0, 20);
  expect(compare(disc, block)(circle, layout(11, 11, 4))).toMatchObject(clear);
  expect(compare(block, disc)(layout(11, 11, 4), circle)).toMatchObject(clear);
  expect(compare(disc, block)(circle, layout(12, 0, 4))).toMatchObject(edge);
  expect(compare(block, disc)(layout(0, 0, 12, 16, 0.6), circle)).toMatchObject(inside);
  expect(compare(disc, block)(circle, layout(0, 0, 20, 20, 1.3))).toMatchObject(inside);
  const both = compare(disc, disc);
  expect(both(circle, layout(12, 16, 20))).toMatchObject(edge);
  expect(both(circle, layout(12, 16.001, 20))).toMatchObject(clear);
  expect(both(layout(-3, 4, 10), circle)).toMatchObject(inside);
  expect(both(layout(-3, 4.1, 10), circle)).toMatchObject(edge);
  const r = 0.728;
  const long = layout(55, 40, 120, 8, r);
  const adjacent = (distance: number) =>
    layout(55 - Math.sin(r) * distance, 40 + Math.cos(r) * distance, 120, 8, r);
  expect(both(long, adjacent(8))).toMatchObject(edge);
  expect(both(long, adjacent(8.001))).toMatchObject(clear);
  expect(both(long, long)).toMatchObject(inside);
  expect(both(layout(55, 40, 120, 8, -r), long)).toMatchObject(edge);
  expect(both(layout(55, 40, 8), long)).toMatchObject(inside);
});

it('caches a bounded mask and rescales its clip path without reusing stale data', () => {
  const asset = { ...fixture.assets[0] };
  expect(createHash('sha256').update(Buffer.from(asset.data, 'base64')).digest('hex')).toBe(
    asset.sha256,
  );
  const mask = studioMatte(asset);
  expect(studioMatte(asset)).toBe(mask);
  expect(mask.holes).toContainEqual({ left: 0, top: 72, right: 140, bottom: 168 });
  const first = studioMattePath(asset, 300, 240);
  expect(first).toContain('M140 72H300V168H140Z');
  expect(studioMattePath(asset, 150, 120)).toContain('M70 36H150V84H70Z');
  asset.byteLength++;
  expect(studioMatteError(asset)).toMatch(/PNG|base64/);
  expect(studioMattePath(asset, 40, 40)).toBe('M0 0Z');
});

it('reads the new pose after movement, captures each ordered pair only once and can try another answer without touching the live run', () => {
  const graph = createStudioMatteExample('Fit');
  const project = getStudioProject(graph)!;
  const [tile, probe] = project.sprites.slice(-2);
  const [source] = getBehaviorLibrary(graph).definitions;
  const run = new StudioWorkerRun({
    project,
    model: createEmptySimulationModel(),
    behaviorSources: [source],
    options: { durationSeconds: 60, seed: 1, runId: 'probe' },
  });
  const observe = (color: string, hit: typeof clear) => {
    while (!run.advance(run.tick + 100)) {}
    const state = run.state();
    expect(state.behaviorFault).toBeUndefined();
    expect(state.behaviors?.spriteColor).toMatchObject([{ spriteId: probe.id, color }]);
    const entry = state
      .behaviors!.trace.filter((row) => row.spriteHits && row.outcome === 'handled')
      .at(-1)!;
    expect(entry.spriteHits).toEqual([
      { firstId: probe.id, secondId: tile.id, matte: true, ...hit },
    ]);
    return entry;
  };
  run.play();
  observe('#2764d7', clear);
  const pointer = {
    kind: 'stage-pointer',
    spriteId: probe.id,
    button: 'primary',
    pointerType: 'mouse',
    shift: false,
    ctrl: false,
    alt: false,
    meta: false,
    y: 180,
  } as const;
  run.input({ ...pointer, phase: 'down', x: 360 });
  observe('#2764d7', clear);
  run.input({ ...pointer, phase: 'drag', x: 410 });
  const touched = observe('#f38a27', edge);
  const seed = studioBehaviorTraceTrialSeed(
    touched,
    source,
    1,
    project.behaviorInstances![0].parameters,
  );
  expect(evaluateStudioBehaviorTrial(seed)).toMatchObject({
    ok: true,
    spriteHits: seed.spriteHits,
    effects: [{ color: '#f38a27' }],
  });
  const override = { ...seed.spriteHits![0], ...inside };
  expect(evaluateStudioBehaviorTrial({ ...seed, spriteHits: [override] })).toMatchObject({
    ok: true,
    effects: [{ color: '#11a673' }],
  });
  expect(evaluateStudioBehaviorTrial({ ...seed, spriteHits: [] })).toMatchObject({
    ok: false,
    stage: 'evaluate',
  });
  expect(evaluateStudioBehaviorTrial({ ...seed, spriteHits: [override, override] })).toMatchObject({
    ok: false,
    path: 'spriteHits.1',
  });
  expect(run.state().behaviors?.spriteColor?.[0].color).toBe('#f38a27');
  run.input({ ...pointer, phase: 'up', x: 470 });
  observe('#11a673', inside);
  expect(project.sprites.at(-1)?.transform).toEqual(probe.transform);
});
