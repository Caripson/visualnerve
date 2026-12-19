import { expect, it } from 'vitest';
import { getBehaviorLibrary } from '../src/behaviors/document';
import { createEmptySimulationModel } from '../src/simulation/starter';
import { StudioReplayHistory } from '../src/simulation/studio-replay';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import {
  defaultStudioBehaviorTrialEvent,
  evaluateStudioBehaviorTrial,
} from '../src/studio/behavior-diagnostics';
import { decodeBitmapPng, getPixel } from '../src/studio/bitmap';
import { getStudioProject } from '../src/studio/document';
import { RuntimeBitmaps, type RuntimeBitmap } from '../src/studio/runtime-bitmaps';
import { withRuntimeSprites, runtimeSpritePng } from '../src/studio/runtime-sprites';
import { studioStageFrameSVG } from '../src/studio/stage-frame-export';
import {
  captureStudioStageFrameExport,
  projectStudioStageEffects,
} from '../src/studio/stage-projection';
import { createStudioSunriseExample } from '../src/studio/sunrise-example';

function movie(source: string) {
  const graph = createStudioSunriseExample('Bitmaps');
  const project = getStudioProject(graph)!;
  const [definition] = getBehaviorLibrary(graph).definitions;
  const run = new StudioWorkerRun({
    project,
    behaviorSources: [{ ...definition, source }],
    options: { durationSeconds: 30, seed: 1, runId: 'paint' },
    model: createEmptySimulationModel(),
  });
  const history = new StudioReplayHistory();
  const press = () => {
    history.apply(run, {
      kind: 'studio-input',
      intent: {
        kind: 'stage-pointer',
        spriteId: '',
        phase: 'down',
        pointerType: 'mouse',
        button: 'primary',
        x: 1,
        y: 1,
        ctrl: false,
        shift: false,
        meta: false,
        alt: false,
      },
    });
    run.advance(run.tick + 1);
  };
  const frame = () =>
    captureStudioStageFrameExport(project, {
      frame: project.stageFrame!,
      chart: { diagramName: 'Bitmaps', nodeTitles: new Map() },
      effects: projectStudioStageEffects(project, { live: run.state(), preview: false }),
    });
  history.apply(run, { kind: 'studio-play' });
  run.advance(0);
  return { project, run, history, press, frame };
}

const opening = `property readback as text = ""
on startMovie
  create bitmap "Panel" size 20, 10
  draw rectangle on bitmap "Panel" at 0, 0 size 20, 10 color "#123456"
  create bitmap "Lens" size 4, 4
  fill ellipse on bitmap "Lens" at 0, 0 size 4, 4 color "#f07040"
  create bitmap "Stencil" size 4, 4
  fill rectangle on bitmap "Stencil" at 0, 0 size 2, 4 color "#ffffff80"
  copy pixels from bitmap "Lens" to bitmap "Panel" at 2, 2 mask "Stencil"
  copy pixels from bitmap "Lens" to bitmap "Panel" at 8, 2
  set pixel of bitmap "Panel" at 8, 3 to "#ABCDEFE1"
  set readback to getPixel("Panel", 8, 3)
  place sprite 1 from bitmap "Panel" at 10, 10 size 200, 100
  place sprite 2 from bitmap "Panel" at 240, 150 size 60, 30
  set angle of sprite 2 to 25
end`;

function pixel({ width, height, castId, pngBase64 }: RuntimeBitmap, x: number, y: number) {
  const image = decodeBitmapPng({
    id: castId,
    formatVersion: 1,
    mime: 'image/png',
    encoding: 'base64',
    widthPx: width,
    heightPx: height,
    data: pngBase64,
    byteLength: atob(pngBase64).length,
    sha256: '',
  });
  return getPixel(image, { x, y });
}

it('shares a temporary original, copies with alpha, freezes the exported frame and replays without saved assets', () => {
  const { project, run, history, press, frame } = movie(
    opening +
      `

on moviePointer
  set pixel of bitmap "Panel" at 8, 3 to "#ffffff"
  set readback to getPixel("Panel", 8, 3)
end`,
  );
  expect(run.state().behaviorFault).toBeUndefined();
  const first = run.state().behaviors!;
  const [panel, lens, mask] = first.runtimeBitmaps!;
  expect(first.instanceProperties[0]).toMatchObject({ values: { readback: '#abcdefe1' } });
  expect(first.runtimeSprites).toMatchObject([
    { channel: 1, castId: panel.castId, x: 10, width: 200, angle: 0 },
    { channel: 2, castId: panel.castId, x: 240, width: 60, angle: 25 },
  ]);
  expect(pixel(panel, 0, 0)).toBe('#123456ff');
  expect(pixel(panel, 1, 1)).toBe('#00000000');
  expect(pixel(panel, 3, 3)).toBe('#f0704080');
  expect(pixel(panel, 4, 3)).toBe('#00000000');
  expect(pixel(panel, 9, 3)).toBe('#f07040ff');
  expect(pixel(panel, 8, 3)).toBe('#abcdefe1');
  expect(pixel(lens, 0, 1)).toBe('#f07040ff');
  const frozen = frame();
  press();
  expect(run.state().behaviorFault).toBeUndefined();
  const next = run.state().behaviors!;
  const after = next.runtimeBitmaps![0];
  expect(after.castId).toBe(panel.castId);
  expect(pixel(after, 8, 3)).toBe('#ffffffff');
  expect(next.runtimeSprites).toEqual(first.runtimeSprites);
  const projection = withRuntimeSprites(project, next.runtimeSprites, next.runtimeBitmaps);
  expect(projection.sprites.map(runtimeSpritePng)).toEqual([after.pngBase64, after.pngBase64]);
  const svg = studioStageFrameSVG(frozen);
  expect(svg.split(panel.pngBase64)).toHaveLength(2);
  expect(svg.match(/<use /g)).toHaveLength(2);
  expect(svg.match(/image-rendering="pixelated"/g)).toHaveLength(2);
  for (const other of [lens, mask, after]) expect(svg).not.toContain(other.pngBase64);
  expect(studioStageFrameSVG(frame())).toContain(after.pngBase64);
  expect([project.cast, project.assets, project.sprites]).toEqual([[], [], []]);
  history.apply(run, { kind: 'studio-pause' });
  const replay = history.prepare(run);
  for (let i = 0; i < 100 && !replay.advance(); i++) {}
  expect(replay.candidate.replayProjection()).toEqual(run.replayProjection());
  run.reset();
  expect(run.state().behaviors?.runtimeBitmaps).toBeUndefined();
  run.play();
  run.advance(0);
  expect(run.state().behaviors?.runtimeBitmaps).toEqual(first.runtimeBitmaps);
});

it('recreates a bitmap in place even across removal of a sprite', () => {
  const { run, press } = movie(
    opening +
      `

on moviePointer
  remove sprite 1
  create bitmap "Panel" size 1, 1
  set readback to getPixel("Panel", 0, 0)
end`,
  );
  const prior = run.state().behaviors!;
  press();
  expect(run.state().behaviorFault).toBeUndefined();
  const next = run.state().behaviors!;
  expect(next.runtimeSprites).toEqual([prior.runtimeSprites![1]]);
  expect(next.runtimeBitmaps![0]).toMatchObject({
    castId: prior.runtimeBitmaps![0].castId,
    width: 1,
    height: 1,
  });
  expect(pixel(next.runtimeBitmaps![0], 0, 0)).toBe('#00000000');
});

it('discards the handler draft when a later pixel access fails', () => {
  const { run, press } = movie(
    opening +
      `

on moviePointer
  set pixel of bitmap "Panel" at 2, 2 to "#ee5511"
  set readback to getPixel("Panel", 20, 10)
end`,
  );
  const saved = run.state().behaviors!.runtimeBitmaps;
  press();
  expect(run.state().behaviorFault).toMatchObject({
    line: opening.split('\n').length + 4,
    message: expect.stringMatching(/inside the image/),
  });
  expect(run.state().behaviors!.runtimeBitmaps).toEqual(saved);
});

it('publishes only the bitmap writes before a failing channel operation', () => {
  const { run } = movie(`on startMovie
  create bitmap "One" size 1, 1
  set pixel of bitmap "One" at 0, 0 to "#0055aa"
  place sprite 1 from bitmap "One" at 5, 6 size 50, 50
  set angle of sprite 3 to 90
  set pixel of bitmap "One" at 0, 0 to "#ff7700"
  create bitmap "Two" size 1, 1
end`);
  const state = run.state();
  expect(state.behaviorFault).toMatchObject({ line: 5 });
  const originals = state.behaviors!.runtimeBitmaps!;
  expect(originals).toHaveLength(1);
  expect(originals[0].castId).toBe(state.behaviors!.runtimeSprites![0].castId);
  expect(pixel(originals[0], 0, 0)).toBe('#0055aaff');
  const missing = movie(`on startMovie
  set angle of sprite 3 to 90
  create bitmap "Unreached" size 1, 1
end`).run.state();
  expect(missing.behaviorFault).toMatchObject({ line: 2 });
  expect(missing.behaviors!.runtimeBitmaps).toBeUndefined();
});

function trial(source: string) {
  return evaluateStudioBehaviorTrial({
    source: { source, version: 4 },
    scope: 'movie',
    event: defaultStudioBehaviorTrialEvent('movieStarted'),
  });
}

it('isolates single-handler trials and returns operations and pixel reads without PNGs', () => {
  const result = trial(opening);
  expect(result).toMatchObject({ ok: true, properties: { readback: '#abcdefe1' } });
  if (!result.ok) throw new Error('Invalid trial');
  expect(result.effects.map((e) => e.kind)).toEqual([
    'createBitmap',
    'paintBitmap',
    'createBitmap',
    'paintBitmap',
    'createBitmap',
    'paintBitmap',
    'copyPixels',
    'copyPixels',
    'setPixel',
    'placeBitmap',
    'placeBitmap',
    'setSpriteAngle',
  ]);
  expect(JSON.stringify(result)).not.toContain('pngBase64');
  expect(
    trial('on startMovie\n  place sprite 1 from bitmap "Panel" at 0, 0 size 2, 2\nend'),
  ).toMatchObject({
    ok: false,
    stage: 'evaluate',
    diagnostic: { line: 2, message: expect.stringMatching(/Create bitmap/) },
  });
});

it.each([
  ['set pixel of bitmap "A" at 2, 0 to "#abcdef"', /inside the image/],
  ['copy pixels from bitmap "A" to bitmap "A" at 0, 0 mask "B"', /same dimensions/],
  ['create bitmap "C" size 256, 256', /65536/],
  [
    Array.from({ length: 7 }, (_, i) => 'create bitmap "Extra' + i + '" size 1, 1').join('\n  '),
    /8 runtime bitmaps/,
  ],
  [
    'repeat 4\n    fill rectangle on bitmap "A" at 0, 0 size 256, 256 color "#ffffff"\n  end repeat',
    /262144/,
  ],
] as const)('reports out-of-range operations at evaluation: %s', (body, message) => {
  const result = trial(`on startMovie
  create bitmap "A" size 2, 2
  create bitmap "B" size 1, 1
  ${body}
end`);
  expect(result).toMatchObject({
    ok: false,
    stage: 'evaluate',
    diagnostic: { message: expect.stringMatching(message) },
  });
});

it('shares the pixel budget across handlers in a tick and skips existing Cast IDs', () => {
  const saved = '00000000-0000-4000-8001-000000000001';
  const bank = new RuntimeBitmaps({
    cast: [{ id: saved, name: 'A', content: { kind: 'shape', shape: 'rectangle' } }],
  });
  const create = {
    kind: 'createBitmap',
    bitmap: 'A',
    width: 256,
    height: 256,
    line: 1,
    column: 1,
  } as const;
  for (let i = 0; i < 4; i++) {
    const draft = bank.begin(7);
    draft.apply(create);
    draft.commit();
  }
  expect(bank.castId('A')).not.toBe(saved);
  const id = bank.castId('A');
  expect(() => bank.begin(7).apply(create)).toThrow(/262144/);
  const draft = bank.begin(8);
  draft.apply(create);
  draft.commit();
  expect(bank.castId('A')).toBe(id);
});
