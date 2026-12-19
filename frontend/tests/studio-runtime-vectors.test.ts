import { expect, it } from 'vitest';
import { getBehaviorLibrary } from '../src/behaviors/document';
import { createEmptySimulationModel } from '../src/simulation/starter';
import { StudioReplayHistory } from '../src/simulation/studio-replay';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import {
  defaultStudioBehaviorTrialEvent,
  evaluateStudioBehaviorTrial,
} from '../src/studio/behavior-diagnostics';
import { StudioBehaviorRuntime } from '../src/studio/behavior-runtime';
import { getStudioProject } from '../src/studio/document';
import { RuntimeVectors } from '../src/studio/runtime-vectors';
import { StudioScoreRuntime } from '../src/studio/score-runtime';
import { studioStageFrameSVG } from '../src/studio/stage-frame-export';
import {
  captureStudioStageFrameExport,
  projectStudioStageEffects,
} from '../src/studio/stage-projection';
import { createStudioSunriseExample } from '../src/studio/sunrise-example';

function movie(source: string) {
  const graph = createStudioSunriseExample('Vectors');
  const project = getStudioProject(graph)!;
  const [definition] = getBehaviorLibrary(graph).definitions;
  const run = new StudioWorkerRun({
    project,
    behaviorSources: [{ ...definition, source }],
    options: { durationSeconds: 30, seed: 1, runId: 'vector' },
    model: createEmptySimulationModel(),
  });
  const history = new StudioReplayHistory();
  const press = (spriteId = '') => {
    history.apply(run, {
      kind: 'studio-input',
      intent: {
        kind: 'stage-pointer',
        spriteId,
        phase: 'down',
        pointerType: 'mouse',
        button: 'primary',
        x: 54,
        y: 62,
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
      chart: { diagramName: 'Vectors', nodeTitles: new Map() },
      effects: projectStudioStageEffects(project, { live: run.state(), preview: false }),
    });
  history.apply(run, { kind: 'studio-play' });
  run.advance(0);
  return { project, run, history, press, frame };
}

const opening = `property contour as boolean = false
property points as number = 0
property channelNumber as number = 0
property tip as number = 0
property tangent as number = 0
on startMovie
  create vector "Wing" size 100, 60
  add path to vector "Wing" from point(2, 6) to point(64, 10)
  add point to path 1 of vector "Wing" at point(50, 50)
  set closed of path 1 of vector "Wing" to true
  set outHandle 1 of path 1 of vector "Wing" to point(5, 6)
  set inHandle 2 of path 1 of vector "Wing" to point(-5, 7)
  set point 2 of path 1 of vector "Wing" to point(94, 12)
  set stroke of vector "Wing" to "#eA52eF" width 2
  set fill of vector "Wing" to linear "#eeeeee", "#349aec", -30
  copy vector "Wing" to "Right"
  set inHandle 2 of path 1 of vector "Right" to point(0, 0)
  set fill of vector "Right" to radial "#123abc", "#ff8ee2", 0
  set contour to vectorClosed("Wing", 1)
  set points to vectorPointCount("Wing", vectorPathCount("Wing"))
  set tip to locH(vectorPoint("Wing", 1, 2))
  set tangent to locH(vectorInHandle("Wing", 1, 2)) + locV(vectorOutHandle("Wing", 1, 1)) + locH(vectorInHandle("Right", 1, 2))
  place sprite 1 from vector "Wing" at 10, 10 size 200, 120
  place sprite 2 from vector "Wing" at 200, 5 size 50, 30
  set angle of sprite 2 to 25
  place sprite 3 from vector "Right" at 300, 10 size 100, 60
  create bitmap "Wing" size 1, 1
  place sprite 4 from bitmap "Wing" at 300, 110 size 10, 10
end`;

it('shares live paths, keeps copied revisions independent, freezes SVG and replays pointer edits', () => {
  const { project, run, history, press, frame } = movie(
    opening +
      `
on moviePointer
  set channelNumber to spriteChannel(event.spriteId)
  set point 2 of path 1 of vector "Wing" to point(event.x, event.y)
  set fill of vector "Wing" to "#ff0123"
  set angle of sprite channelNumber to 45
end`,
  );
  expect(run.state().behaviorFault).toBeUndefined();
  const first = run.state().behaviors!;
  expect(first.instanceProperties[0].values).toMatchObject({
    contour: true,
    points: 3,
    tip: 94,
    tangent: 1,
  });
  const [wing, right] = first.runtimeVectors!;
  const [bitmap] = first.runtimeBitmaps!;
  expect(new Set([wing.castId, right.castId, bitmap.castId]).size).toBe(3);
  expect(first.runtimeSprites).toMatchObject([
    { channel: 1, castId: wing.castId, angle: 0, width: 200 },
    { channel: 2, castId: wing.castId, angle: 25, width: 50 },
    { channel: 3, castId: right.castId },
    { channel: 4, castId: bitmap.castId },
  ]);
  expect(wing.content).toMatchObject({
    intrinsicSize: { widthPx: 100, heightPx: 60 },
    stroke: '#eA52eF',
    strokeWidthPx: 2,
    fill: { kind: 'linear', angle: -30, cycles: 1, spread: 100, offsetX: 0, offsetY: 0 },
  });
  expect(wing.content.paths[0].vertices[1]).toEqual({ x: 94, y: 12, in: { x: -5, y: 7 } });
  expect(right.content.paths[0].vertices[1]).toEqual({ x: 94, y: 12 });
  const frozen = frame();
  press(first.runtimeSprites![1].spriteId);
  expect(run.state().behaviorFault).toBeUndefined();
  const second = run.state().behaviors!;
  expect(second.instanceProperties[0].values.channelNumber).toBe(2);
  expect(second.runtimeSprites![1].angle).toBe(45);
  expect(second.runtimeVectors![0].castId).toBe(wing.castId);
  expect(second.runtimeVectors![1]).toEqual(right);
  expect(second.runtimeVectors![0].content.paths[0].vertices[1]).toEqual({
    x: 54,
    y: 62,
    in: { x: -5, y: 7 },
  });
  const svg = studioStageFrameSVG(frozen);
  expect(svg).toContain('M2 6 C7 12 89 19 94 12 L50 50 Z');
  expect(svg.match(/<use href="#vector-0"/g)).toHaveLength(2);
  expect(svg).toContain('M2 6 C7 12 94 12 94 12 L50 50 Z');
  expect(svg).toContain('radialGradient');
  expect(svg).toContain('linearGradient');
  expect(studioStageFrameSVG(frame())).toContain('#ff0123');
  expect([project.cast, project.sprites, project.assets]).toEqual([[], [], []]);
  history.apply(run, { kind: 'studio-pause' });
  const replay = history.prepare(run);
  for (let i = 0; i < 100 && !replay.advance(); i++) {}
  expect(replay.candidate.replayProjection()).toEqual(run.replayProjection());
  run.reset();
  expect(run.state().behaviors?.runtimeVectors).toBeUndefined();
  run.play();
  run.advance(0);
  expect(run.state().behaviors?.runtimeVectors).toEqual(first.runtimeVectors);
});

it('preserves the target on same-name copy, rejects removed and empty targets and revives linked copies', () => {
  const { run, press, frame } = movie(
    opening +
      `
on moviePointer
  set channelNumber to spriteChannel(event.spriteId)
  if channelNumber == 3 then
    copy vector "Right" to "Wing"
    remove sprite 3
  else
    if channelNumber == 2 then
      create vector "Wing" size 50, 50
      set visible of sprite 1 to false
    else
      add path to vector "Wing" from point(10, 10) to point(40, 40)
    end if
  end if
end`,
  );
  const first = run.state().behaviors!;
  const [one, two, three] = first.runtimeSprites!;
  press(three.spriteId);
  expect(run.state().behaviorFault).toBeUndefined();
  const next = run.state().behaviors!;
  expect(next.instanceProperties[0].values.channelNumber).toBe(3);
  expect(next.runtimeVectors![0].castId).toBe(one.castId);
  expect(next.runtimeVectors![0].content).toEqual(first.runtimeVectors![1].content);
  expect(next.runtimeSprites!.slice(0, 2)).toEqual([one, two]);
  expect(() => press(three.spriteId)).toThrow(/left the Stage/);
  press(two.spriteId);
  expect(run.state().behaviorFault).toBeUndefined();
  expect(run.state().behaviors!.runtimeSprites!.slice(0, 2)).toMatchObject([
    { visible: false },
    { visible: false },
  ]);
  expect(studioStageFrameSVG(frame())).not.toContain('radialGradient');
  expect(() => press(two.spriteId)).toThrow(/left the Stage/);
  press();
  expect(run.state().behaviorFault).toBeUndefined();
  expect(run.state().behaviors!.runtimeSprites!.slice(0, 2)).toEqual([
    { ...one, visible: false },
    two,
  ]);
  expect(studioStageFrameSVG(frame())).toContain('M10 10 L40 40');
});

it('rejects tinting runtime vector art even if the host delivers a message to the live ID', () => {
  const graph = createStudioSunriseExample('Vectors');
  const project = getStudioProject(graph)!;
  const [definition] = getBehaviorLibrary(graph).definitions;
  const runtime = new StudioBehaviorRuntime(project, [
    {
      ...definition,
      source:
        opening +
        `
on movieMessage
  set color of sprite to "#ee5511"
end`,
    },
  ]);
  const score = new StudioScoreRuntime(project, {
    onArrival: (arrival, depth) => runtime.arrive(arrival, depth),
  });
  score.step(0);
  const initial = runtime.snapshot();
  const source = initial.trace[0];
  const result = runtime.deliverMessage(
    {
      source,
      depth: 1,
      message: {
        name: 'paint',
        recipientSpriteId: initial.runtimeSprites![2].spriteId,
        senderSpriteId: '',
        senderBindingId: source.instanceId,
        sequence: 1,
        sentTick: 0,
        dueTick: 1,
      },
    },
    1,
    score.snapshot(),
  );
  expect(result.fault).toBeUndefined();
  const next = runtime.snapshot();
  expect(next.runtimeVectors).toEqual(initial.runtimeVectors);
  expect(next.trace).toContainEqual(
    expect.objectContaining({
      outcome: 'conflict',
      detail: 'The Cast artwork controls color on this sprite.',
    }),
  );
});

it('discards a failed evaluation and applies only writes before a failing host effect', () => {
  const { run, press } = movie(
    opening +
      `
on moviePointer
  set fill of vector "Wing" to none
  delete point 2 of path 1 of vector "Wing"
end`,
  );
  const prior = run.state().behaviors!.runtimeVectors;
  press();
  expect(run.state().behaviorFault?.message).toMatch(/3 points/);
  expect(run.state().behaviors!.runtimeVectors).toEqual(prior);
  const partial = movie(`on startMovie
  create vector "A" size 10, 10
  add path to vector "A" from point(1, 1) to point(2, 3)
  place sprite 2 from vector "A" at 0, 0 size 40, 40
  set angle of sprite 3 to 90
  copy vector "A" to "B"
  set stroke of vector "A" to "#ffff00" width 0
end`).run.state();
  expect(partial.behaviorFault).toMatchObject({ line: 5 });
  expect(partial.behaviors!.runtimeVectors).toMatchObject([
    {
      castId: partial.behaviors!.runtimeSprites![0].castId,
      content: { stroke: '#000000', strokeWidthPx: 1, fill: { kind: 'none' } },
    },
  ]);
});

function trial(source: string) {
  return evaluateStudioBehaviorTrial({
    source: { source, version: 4 },
    scope: 'movie',
    event: defaultStudioBehaviorTrialEvent('movieStarted'),
  });
}

it('isolates trials, returns the readbacks and operations and checks path topology', () => {
  const result = trial(opening);
  expect(result).toMatchObject({
    ok: true,
    properties: { contour: true, points: 3, tip: 94, tangent: 1 },
  });
  expect(result.ok && result.effects).toContainEqual(
    expect.objectContaining({ kind: 'placeVector', channel: 3, vector: 'Right' }),
  );
  expect(result).not.toHaveProperty('runtimeVectors');
  expect(trial('on startMovie\n  copy vector "Wing" to "B"\nend')).toMatchObject({
    ok: false,
    stage: 'evaluate',
    diagnostic: { line: 2, message: expect.stringMatching(/Create vector/) },
  });
  expect(
    trial(`on startMovie
  create vector "A" size 5, 5
  add path to vector "A" from point(1, 2) to point(3, 4)
  add point to path 1 of vector "A" at point(4, 5)
  delete point 2 of path 1 of vector "A"
  set fill of vector "A" to none
end`),
  ).toMatchObject({ ok: true });
});

it.each([
  ['place sprite 1 from vector "B" at 1, 2 size 3, 4', /Add a path/],
  ['set closed of path 1 of vector "A" to true', /3 points/],
  ['delete point 2 of path 1 of vector "A"', /2 points/],
  ['add point to path 2 of vector "A" at point(0, 0)', /Path 2/],
  ['set point 3 of path 1 of vector "A" to point(0, 0)', /Point 3/],
  [
    Array.from({ length: 7 }, (_, i) => 'copy vector "A" to "Extra' + i + '"').join('\n  '),
    /8 runtime vectors/,
  ],
] as const)('reports out-of-range operations at the source: %s', (body, message) => {
  const result = trial(`on startMovie
  create vector "A" size 5, 5
  create vector "B" size 5, 5
  add path to vector "A" from point(1, 2) to point(3, 4)
  ${body}
end`);
  expect(result).toMatchObject({
    ok: false,
    stage: 'evaluate',
    diagnostic: { message: expect.stringMatching(message) },
  });
});

it('counts geometry across copies, skips authored IDs and shares the work budget across handlers', () => {
  const saved = '00000000-0000-4000-8002-000000000001';
  const bank = new RuntimeVectors({
    cast: [{ id: saved, name: 'A', content: { kind: 'shape', shape: 'rectangle' } }],
  });
  const location = { line: 1, column: 1, vector: 'A' };
  const create = { ...location, kind: 'createVector', width: 100, height: 100 } as const;
  const path = {
    ...location,
    kind: 'addVectorPath',
    start: { x: 1, y: 2 },
    end: { x: 3, y: 4 },
  } as const;
  const point = { ...location, kind: 'addVectorPoint', path: 1, value: { x: 5, y: 6 } } as const;
  const copy = { ...location, kind: 'copyVector', vector: 'B', source: 'A' } as const;
  const build = bank.begin(0);
  build.apply(create);
  for (let i = 0; i < 64; i++) build.apply(path);
  expect(() => build.apply(path)).toThrow(/64 paths/);
  for (let i = 128; i < 255; i++) build.apply(point);
  build.commit();
  const id = bank.snapshot()[0].castId;
  expect(id).not.toBe(saved);
  // 255 source points and one command unit per copy, across 256 handlers.
  for (let i = 0; i < 256; i++) {
    const handler = bank.begin(1);
    handler.apply(copy);
    handler.commit();
  }
  expect(() => bank.begin(1).apply({ kind: 'vectorPathCount', vector: 'A' })).toThrow(/65536/);
  const change = bank.begin(2);
  change.apply(point);
  expect(() => change.apply(point)).toThrow(/256 points/);
  for (const vector of ['B', 'C', 'D']) change.apply({ ...copy, vector });
  expect(() => change.apply({ ...copy, vector: 'E' })).toThrow(/1024 points/);
  change.apply(create);
  change.apply({ ...copy, vector: 'E', source: 'D' });
  change.commit();
  const originals = bank.snapshot();
  expect(originals[0].castId).toBe(id);
  expect(originals[0].content.paths).toEqual([]);
  expect(originals[4].content.paths).toHaveLength(64);
  originals[4].content.paths.length = 0;
  expect(bank.snapshot()[4].content.paths).toHaveLength(64);
});
