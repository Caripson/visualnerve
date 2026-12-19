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
  measureStudioSprite,
  type StudioSpriteLayout,
} from '../src/studio/behavior-sprite-geometry';
import { getStudioProject, type CastContent } from '../src/studio/document';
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
