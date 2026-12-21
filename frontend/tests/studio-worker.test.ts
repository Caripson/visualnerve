import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SimulationEngine } from '../src/simulation/engine';
import { createBasicModel } from '../src/simulation/examples';
import type {
  StudioRunCapture,
  StudioWorkerCommand,
  StudioWorkerUpdate,
} from '../src/simulation/protocol';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import { StudioReplayHistory } from '../src/simulation/studio-replay';
import {
  emptyStudioProject,
  type StudioChartBinding,
  type StudioExploreControl,
} from '../src/studio/document';
import type { StudioScoreCue } from '../src/studio/score-runtime';
import { parallelModel } from './helpers/parallel-model';

const normal = (frame: number) => ({ sceneId: 'normal', frame });
const rush = (frame: number) => ({ sceneId: 'rush', frame });
const queueSignals = { upper: 2, lower: 1, upSignal: 'busy', downSignal: 'quiet' };

function capture(cues: StudioScoreCue[] = [], startSeconds = 0.067): StudioRunCapture {
  const project = emptyStudioProject();
  project.scenes = [
    { id: 'normal', name: 'Normaldag', frameCount: 20 },
    { id: 'rush', name: 'Rusning', frameCount: 20 },
  ];
  project.markers = [
    { ...normal(0), id: 'normal', name: 'Normaldag' },
    { ...rush(4), id: 'rush', name: 'Rusning' },
  ];
  project.cues = cues;
  const model = createBasicModel({ particles: 4, processingSeconds: 0.01 });
  const source = model.nodes[0];
  if (source.type !== 'source') throw new Error('Missing fixture source');
  source.source.startSeconds = startSeconds;
  return { project, model, options: { durationSeconds: 0.2, seed: 42, runId: 'studio-score' } };
}

const cueAtNormal = (frame: number): StudioScoreCue => ({
  ...normal(frame),
  id: 'arm',
  action: { kind: 'wait', signal: 'busy', markerId: 'rush' },
});

function bindChart(value: StudioRunCapture): StudioChartBinding {
  const binding: StudioChartBinding = {
    id: 'checkout-activation',
    nodeId: value.model.nodes.find(({ type }) => type === 'work')!.id,
    trigger: 'activate',
    action: { kind: 'goto', markerId: 'rush' },
  };
  value.project.chartBindings = [binding];
  return binding;
}

const edgeControl = {
  id: '98cb0c37-32df-4777-a2d0-41d92ec693da',
  label: 'Preferred route',
  help: '',
  unit: '',
  target: { kind: 'edge-enabled', edgeId: 'preferred' },
  input: { kind: 'boolean', initial: true },
} satisfies StudioExploreControl;

const rateControl = {
  id: '7df80beb-6337-4916-ad5d-96c038b3e446',
  label: 'Demand',
  help: '',
  unit: 'items per hour',
  target: { kind: 'source-rate', nodeId: 'source' },
  input: { kind: 'number', initial: 90_000, min: 0, max: 180_000, step: 90_000 },
} satisfies StudioExploreControl;

function exploreCapture(): StudioRunCapture {
  const value = capture([], 0);
  const source = value.model.nodes[0];
  if (source.type !== 'source') throw new Error('Missing fixture source');
  source.source = { particleTypeId: source.source.particleTypeId, ratePerHour: 1 };
  value.model.nodes.push({
    id: 'router',
    name: 'Router',
    type: 'router',
    router: { mode: 'first-match', rules: [{ edgeId: 'preferred' }], fallbackEdgeId: 'fallback' },
  });
  value.model.edges = [
    { id: 'arrive', sourceNodeId: 'source', targetNodeId: 'router' },
    { id: 'preferred', sourceNodeId: 'router', targetNodeId: 'work', travelSeconds: 0.06 },
    { id: 'fallback', sourceNodeId: 'router', targetNodeId: 'outcome' },
    ...value.model.edges.filter(({ id }) => id === 'work-outcome'),
  ];
  value.project.exploreControls = [edgeControl, rateControl];
  return value;
}

describe('Live Score transport', () => {
  it('steps through real frame arrivals in both directions while the engine stays paused', () => {
    const run = new StudioWorkerRun(capture([cueAtNormal(1)]));
    const history = new StudioReplayHistory();
    const step = (kind: 'step-forward' | 'step-backward') =>
      history.apply(run, { kind: 'studio-input', intent: { kind } });
    expect(() => step('step-forward')).toThrow('Pause a live Score');
    history.apply(run, { kind: 'studio-play' });
    run.advance(99);
    expect(() => step('step-forward')).toThrow('Pause a live Score');
    history.apply(run, { kind: 'studio-pause' });
    expect(() => step('step-backward')).toThrow('no adjacent frame');
    // Exactly on a due automatic boundary, only one arrival runs.
    expect(step('step-forward')).toBe(100);
    expect(run.state()).toMatchObject({
      status: 'paused',
      tick: 100,
      pendingInputs: 0,
      score: { position: normal(1), arrivalOrdinal: 2, waits: [{ cueId: 'arm' }] },
    });
    expect(step('step-backward')).toBe(101);
    expect(run.state()).toMatchObject({
      status: 'paused',
      tick: 101,
      score: { position: normal(0), arrivalOrdinal: 3, waits: [], nextBoundaryTick: 201 },
    });
    expect(step('step-forward')).toBe(102);
    expect(step('step-forward')).toBe(103);
    expect(run.state().score).toMatchObject({
      position: normal(2),
      waits: [],
      nextBoundaryTick: 203,
    });
    expect(
      run
        .state()
        .trace.filter((e) => e.kind === 'arrival')
        .map((e) => e.via),
    ).toEqual(['start', 'step-forward', 'step-backward', 'step-forward', 'step-forward']);
    const replay = history.prepare(run);
    let verified = false;
    for (let i = 0; i < 30 && !verified; i++) verified = replay.advance();
    expect(verified).toBe(true);
    expect(replay.candidate.replayProjection()).toEqual(run.replayProjection());
  });

  it('honors Play arriving while the selected opening still drains a large model boundary', () => {
    const config = capture([], 0);
    config.model = createBasicModel({ particles: 1600, processingSeconds: 0.01 });
    const run = new StudioWorkerRun(config);
    const history = new StudioReplayHistory();
    history.apply(run, {
      kind: 'studio-input',
      intent: { kind: 'loop-range', sceneId: 'normal', firstFrame: 3, endFrame: 5 },
    });
    expect(run.canPublish).toBe(false);
    history.apply(run, { kind: 'studio-play' });
    while (!run.advance(100)) {}
    expect(run.state()).toMatchObject({
      status: 'running',
      tick: 100,
      score: { position: normal(4) },
    });
    history.apply(run, { kind: 'studio-pause' });
    const replay = history.prepare(run);
    let verified = false;
    for (let i = 0; i < 60 && !verified; i++) verified = replay.advance();
    expect(verified).toBe(true);
    expect(replay.candidate.replayProjection()).toEqual(run.replayProjection());
  });

  it('starts on the selected frame, follows tempo, wraps at scene end and preserves frame dwell when cleared', () => {
    const data = capture([cueAtNormal(0)]);
    data.project.tempoPoints = [{ id: 'twice', ...normal(19), rate: 2 }];
    const run = new StudioWorkerRun(data);
    const loopRange = { sceneId: 'normal', firstFrame: 18, endFrame: 20 };
    expect(run.input({ kind: 'loop-range', ...loopRange })).toBe(0);
    expect(run.state()).toMatchObject({
      tick: 0,
      status: 'paused',
      pendingInputs: 0,
      score: { loopRange, position: normal(18), arrivalOrdinal: 1, nextBoundaryTick: 100 },
      trace: [{ kind: 'arrival', via: 'start', position: normal(18) }],
    });
    run.play();
    run.advance(150);
    expect(run.state().score).toMatchObject({ position: normal(18), nextBoundaryTick: 250 });
    expect(run.state().trace.at(-1)).toMatchObject({
      kind: 'arrival',
      via: 'range-loop',
      tick: 150,
    });
    run.pause();
    run.input({ kind: 'step-backward' });
    expect(run.state().score.position).toEqual(normal(19));
    run.input({ kind: 'step-forward' });
    expect(run.state().score.position).toEqual(normal(18));
    run.input({ kind: 'clear-loop' });
    expect(run.state().score.loopRange).toBeUndefined();
    expect(run.state().score.nextBoundaryTick).toBe(252);
    run.play();
    run.advance(400);
    run.pause();
    expect(run.state().score.position).toEqual(normal(19));
    expect(() => run.input({ kind: 'step-forward' })).toThrow('no adjacent frame');
    run.input({ kind: 'loop-range', ...loopRange, firstFrame: 19 });
    run.input({ kind: 'clear-loop' });
    expect(run.state().score.nextBoundaryTick).toBeUndefined();
    run.play();
    run.advance(500);
    expect(run.state().score.position).toEqual(normal(19));
  });

  it('honors waits in the loop, drops the range on an authored exit and resets it with the run', () => {
    const run = new StudioWorkerRun(capture([cueAtNormal(1)]));
    const loop = { kind: 'loop-range' as const, sceneId: 'normal', firstFrame: 0, endFrame: 2 };
    run.input(loop);
    run.play();
    run.advance(300);
    expect(run.state().score).toMatchObject({ position: normal(1), waits: [{ cueId: 'arm' }] });
    run.input({ kind: 'signal', signal: 'busy' });
    run.advance(301);
    expect(run.state().score.position).toEqual(rush(4));
    expect(run.state().score.loopRange).toBeUndefined();
    run.input(loop);
    run.advance(302);
    expect(run.state().score.loopRange?.firstFrame).toBe(0);
    run.reset();
    expect(run.state().score.loopRange).toBeUndefined();
  });

  it('rejects invalid ranges, preview changes and play-queued input conflicts without advancing', () => {
    const run = new StudioWorkerRun(capture());
    const loop = { kind: 'loop-range' as const, sceneId: 'normal', firstFrame: 1, endFrame: 4 };
    const initial = run.replayProjection();
    for (const delta of [
      { sceneId: 'missing' },
      { firstFrame: -1 },
      { firstFrame: 0.25 },
      { endFrame: 21 },
      { endFrame: 1 },
      { endFrame: NaN },
    ])
      expect(() => run.input({ ...loop, ...delta })).toThrow('nonempty loop');
    expect(() => run.input({ kind: 'clear-loop' })).toThrow('no active Score loop');
    expect(run.replayProjection()).toEqual(initial);
    run.play();
    run.advance(1);
    run.seekPreview(normal(10));
    expect(() => run.input(loop)).toThrow('Return to live Score');
    run.leavePreview();
    run.input({ kind: 'next' });
    const before = run.replayProjection();
    expect(() => run.input(loop)).toThrow('Play the queued inputs');
    expect(() => run.input({ kind: 'step-forward' })).toThrow('Play the queued inputs');
    expect(run.replayProjection()).toEqual(before);
    run.play();
    run.advance(2);
    expect(run.state().score.position).toEqual(normal(1));
  });
});

describe('Studio worker boundary adapter', () => {
  it('replays a deferred authored Score opening when Play arrives during a sliced Explore edit', () => {
    const config = capture([cueAtNormal(0)], 0);
    config.model = createBasicModel({ particles: 800, processingSeconds: 0.01 });
    config.project.exploreControls = [rateControl];
    config.queueSignals = queueSignals;
    const original = new StudioWorkerRun(config);
    const history = new StudioReplayHistory();
    expect(() => history.prepare(original)).toThrow('after the Studio run has started');

    expect(
      history.apply(original, {
        kind: 'studio-input',
        intent: { kind: 'explore-set', controlId: rateControl.id, value: 0 },
      }),
    ).toBe(0);
    expect(original.replayCheckpoint()).toEqual({
      through: -1,
      boundary: { tick: 0, nativeSlices: 1 },
    });
    history.apply(original, { kind: 'studio-play' });
    while (!original.advance(0)) {}
    expect(original.state()).toMatchObject({
      tick: 0,
      score: { started: false, position: normal(0), nextBoundaryTick: 1 },
      trace: [],
      explore: { values: { [rateControl.id]: 0 } },
    });

    expect(original.advance(1)).toBe(true);
    history.apply(original, { kind: 'studio-pause' });
    const played = original.state();
    expect(played).toMatchObject({
      status: 'paused',
      tick: 1,
      score: { started: true, position: rush(4) },
      inputs: [{ tick: 0, intent: { kind: 'explore-set', controlId: rateControl.id, value: 0 } }],
    });
    expect(played.trace).toContainEqual(
      expect.objectContaining({ kind: 'arrival', tick: 1, via: 'start' }),
    );
    expect(played.trace).toContainEqual(
      expect.objectContaining({ kind: 'arrival', tick: 1, via: 'signal' }),
    );
    const replay = history.prepare(original);
    let verified = false;
    for (let index = 0; index < 40 && !verified; index++) verified = replay.advance();
    expect(verified).toBe(true);
    expect(replay.verification).toEqual({ version: 1, tick: 1, commandCount: 3, inputCount: 1 });
    expect(replay.candidate.replayProjection()).toEqual(original.replayProjection());

    original.reset();
    expect(original.state()).toMatchObject({
      score: { started: false, nextBoundaryTick: 0 },
      trace: [],
      inputs: [],
    });
    original.play();
    while (!original.advance(0)) {}
    expect(original.state().trace[0]).toMatchObject({ kind: 'arrival', tick: 0, via: 'start' });
  });

  it('keeps Explain and newly accepted Score inputs behind all admitted Ready Explore edits', () => {
    const config = capture([cueAtNormal(0)], 0);
    config.model = createBasicModel({ particles: 800, processingSeconds: 0.01 });
    config.project.exploreControls = [rateControl];
    const run = new StudioWorkerRun(config);
    const edit = (value: number) =>
      run.input({ kind: 'explore-set', controlId: rateControl.id, value });
    expect(edit(0)).toBe(0);
    expect(edit(180_000)).toBe(3);
    expect(run.replayCheckpoint()).toMatchObject({ boundary: { tick: 0 } });
    expect(run.enterExplainMarker(undefined, true)).toEqual({ tick: 4 });
    expect(run.input({ kind: 'hold' })).toBe(4);
    while (!run.advance(4)) {}
    expect(run.state()).toMatchObject({
      status: 'paused',
      tick: 4,
      score: { started: true, position: normal(0), held: true },
      inputs: [
        { tick: 0, intent: { kind: 'explore-set', value: 0 } },
        { tick: 3, intent: { kind: 'explore-set', value: 180_000 } },
        { tick: 4, intent: { kind: 'hold' } },
      ],
    });
    expect(run.state().trace[0]).toMatchObject({ kind: 'arrival', tick: 4, via: 'start' });
  });

  it('resumes the remaining Score frame interval after paused Explore advances the model', () => {
    const config = capture([cueAtNormal(1)]);
    config.project.exploreControls = [rateControl];
    const run = new StudioWorkerRun(config);
    const history = new StudioReplayHistory();
    history.apply(run, { kind: 'studio-play' });
    expect(run.advance(90)).toBe(true);
    history.apply(run, { kind: 'studio-pause' });
    const initial = run.state();
    expect(initial.score).toMatchObject({ position: normal(0), nextBoundaryTick: 100 });
    for (const [index, value] of [180_000, 90_000, 180_000, 90_000].entries()) {
      expect(
        history.apply(run, {
          kind: 'studio-input',
          intent: { kind: 'explore-set', controlId: rateControl.id, value },
        }),
      ).toBe(93 + index * 3);
    }
    const paused = run.state();
    expect(paused).toMatchObject({
      status: 'paused',
      tick: 102,
      score: { ...initial.score, nextBoundaryTick: 112 },
      trace: initial.trace,
    });
    expect(paused.score).toEqual({ ...initial.score, nextBoundaryTick: 112 });

    const replay = history.prepare(run);
    let verified = false;
    for (let index = 0; index < 40 && !verified; index++) verified = replay.advance();
    expect(verified).toBe(true);
    expect(replay.candidate.replayProjection()).toEqual(run.replayProjection());

    for (const resumed of [run, replay.candidate]) {
      resumed.play();
      expect(resumed.advance(111)).toBe(true);
      expect(resumed.state().score).toEqual(paused.score);
      expect(resumed.advance(112)).toBe(true);
      expect(resumed.state().trace.slice(initial.trace.length)).toMatchObject([
        { kind: 'arrival', via: 'automatic', tick: 112, position: normal(1) },
        { kind: 'cue', cueId: 'arm', tick: 112 },
      ]);
    }
    expect(replay.candidate.state()).toEqual(run.state());
  });

  it('replays commands admitted during sliced native work and preserves the paused input queue', () => {
    const config = capture();
    config.project.scenes[0].frameCount = 2;
    config.model = createBasicModel({ particles: 1200, processingSeconds: 0.01 });
    const source = config.model.nodes[0];
    if (source.type !== 'source') throw new Error('Missing fixture source');
    source.source.startSeconds = 0.067;
    const original = new StudioWorkerRun(config);
    const history = new StudioReplayHistory();
    history.apply(original, { kind: 'studio-play' });
    expect(original.advance(151)).toBe(true);
    expect(original.advance(201)).toBe(false);
    expect(original.replayCheckpoint()).toEqual({
      through: 151,
      boundary: { tick: 201, nativeSlices: 1 },
    });
    history.apply(original, { kind: 'studio-input', intent: { kind: 'hold' } });
    expect(original.advance(201)).toBe(false);
    history.apply(original, { kind: 'studio-input', intent: { kind: 'goto', markerId: 'rush' } });
    history.apply(original, { kind: 'studio-pause' });
    while (!original.advance(201)) {}
    expect(original.state()).toMatchObject({ status: 'paused', tick: 201, pendingInputs: 2 });
    const replay = history.prepare(original);
    let verified = false;
    for (let index = 0; index < 40 && !verified; index++) verified = replay.advance();
    expect(verified).toBe(true);
    expect(replay.verification).toEqual({ version: 1, tick: 201, commandCount: 4, inputCount: 0 });
    expect(replay.candidate.replayProjection()).toEqual(original.replayProjection());
    original.play();
    replay.candidate.play();
    while (!original.advance(350)) {}
    while (!replay.candidate.advance(350)) {}
    expect(replay.candidate.state()).toEqual(original.state());
    expect(replay.candidate.state().score).toMatchObject({ held: true, position: rush(4) });
  });

  it('keeps the original runtime when a command was not recorded', () => {
    const original = new StudioWorkerRun(capture());
    const history = new StudioReplayHistory();
    history.apply(original, { kind: 'studio-play' });
    original.advance(100);
    original.input({ kind: 'goto', markerId: 'rush' });
    original.advance(102);
    expect(() => history.prepare(original)).toThrow('Pause the Studio run');
    history.apply(original, { kind: 'studio-pause' });
    const before = original.replayProjection();
    const replay = history.prepare(original);
    expect(() => {
      while (!replay.advance()) {}
    }).toThrow('did not reproduce');
    expect(original.replayProjection()).toEqual(before);
  });

  it('delivers a delayed native Behavior message while Score is held', () => {
    const value = capture([], 0.1);
    const work = value.model.nodes.find((node) => node.type === 'work');
    if (work?.type !== 'work') throw new Error('Missing fixture work node');
    work.work.processingSeconds = 2;
    work.work.resourceRequirements = [{ resourceId: 'staff', units: 1 }];
    value.model.resources = [{ id: 'staff', name: 'Checkout staff', capacity: 2, unit: 'person' }];
    value.options.durationSeconds = 2;
    value.options.behaviors = {
      definitions: [
        {
          id: 'queue-notice',
          name: 'Watch checkout queue',
          version: 2,
          source: `parameter recipient as node
on queueChanged
  if queue.previousLength == 0 and queue.length == 1 then
    send "add staff" to node recipient after 1
  end if
end`,
        },
        {
          id: 'open-reserve',
          name: 'Open reserve checkout',
          version: 2,
          source: `parameter staff as resource
on "add staff"
  open reserve slot using resource staff
end`,
        },
      ],
      bindings: [
        {
          id: 'queue-watcher',
          definitionId: 'queue-notice',
          nodeId: work.id,
          parameters: { recipient: work.id },
        },
        {
          id: 'reserve-operator',
          definitionId: 'open-reserve',
          nodeId: work.id,
          parameters: { staff: 'staff' },
        },
      ],
    };

    const run = new StudioWorkerRun(value);
    run.play();
    expect(run.advance(200)).toBe(true);
    expect(run.input({ kind: 'hold' })).toBe(201);
    expect(run.advance(3299)).toBe(true);
    const before = run.state();
    expect(before.score).toMatchObject({ held: true, position: normal(2), arrivalOrdinal: 3 });
    expect(before.score.nextBoundaryTick).toBeUndefined();
    expect(before.model.reserveSlots?.[work.id]).toBeUndefined();
    expect(before.model.behaviorTrace?.filter(({ kind }) => kind === 'message')).toEqual([]);
    const queued = before.model.behaviorTrace?.find(({ kind }) => kind === 'send');
    expect(queued).toMatchObject({
      message: 'add staff',
      bindingId: 'queue-watcher',
      decision: 'queued',
      sentAtSeconds: 0.1,
      dueAtSeconds: 1.1,
    });

    expect(run.advance(3300)).toBe(true);
    const after = run.state();
    expect(after).toMatchObject({
      status: 'running',
      tick: 3300,
      model: { timeSeconds: 1.1, reserveSlots: { [work.id]: { status: 'open' } } },
    });
    expect(after.model.timeSeconds).toBeGreaterThan(before.model.timeSeconds);
    expect(after.model.behaviorTrace?.filter(({ kind }) => kind === 'message')).toMatchObject([
      {
        message: 'add staff',
        messageId: queued?.messageId,
        bindingId: 'reserve-operator',
        definitionId: 'open-reserve',
        sourceNodeId: work.id,
        nodeId: work.id,
        timeSeconds: 1.1,
        decision: 'handled',
      },
    ]);
    expect(after.score).toEqual(before.score);
    expect(after.trace).toEqual(before.trace);
  });

  it('replays a Stage activation at its assigned boundary and skips a sprite that has left the scene', () => {
    const config = capture();
    const spriteId = crypto.randomUUID();
    const markerId = crypto.randomUUID();
    const castId = crypto.randomUUID();
    const channelId = crypto.randomUUID();
    const spanId = crypto.randomUUID();
    const definitionId = 'activation-demo';
    const { project } = config;
    project.cast = [{ id: castId, name: 'Tile', content: { kind: 'shape', shape: 'rectangle' } }];
    project.sprites = [
      {
        id: spriteId,
        castId,
        name: 'Tile',
        opacity: 1,
        transform: { xPx: 0, yPx: 0, widthPx: 32, heightPx: 32, rotationRad: 0 },
      },
    ];
    project.markers = [{ ...rush(4), id: markerId, name: 'Detail' }];
    project.channels = [{ id: channelId, sceneId: 'normal', name: 'Stage' }];
    project.spans = [{ id: spanId, channelId, spriteId, firstFrame: 0, endFrame: 10 }];
    project.behaviorInstances = [
      {
        id: crypto.randomUUID(),
        spriteId,
        definitionId,
        enabled: true,
        parameters: { target: markerId },
      },
    ];
    config.behaviorSources = [
      {
        id: definitionId,
        version: 4,
        name: 'Tile shortcut',
        source:
          'parameter target as text\non spriteActivated\n  set color of sprite to "#fedcba"\n  go to marker target\nend',
      },
    ];
    const run = new StudioWorkerRun(config);
    const keyboard = { kind: 'sprite-activate', spriteId, input: 'keyboard' } as const;
    const touch = { ...keyboard, input: 'touch' } as const;
    expect(() => run.input({ ...keyboard, spriteId: 'missing' })).toThrow(
      expect.objectContaining({ status: 422 }),
    );
    expect(run.input({ kind: 'hold' })).toBe(0);
    expect(run.input(keyboard)).toBe(0);
    expect(run.input(touch)).toBe(0);
    expect(run.state().inputs).toEqual([]);
    run.play();
    run.advance(50);
    const observed = run.state();
    expect(observed.score).toMatchObject({ held: true, position: rush(4) });
    expect(observed.trace.filter(({ kind }) => kind === 'spriteActivation')).toMatchObject([
      { tick: 0, spriteId, input: 'keyboard', outcome: 'handled', position: normal(0) },
      { tick: 0, spriteId, input: 'touch', outcome: 'inactive', position: rush(4) },
    ]);
    expect(observed.behaviors?.trace.filter(({ outcome }) => outcome === 'handled')).toMatchObject([
      { event: { kind: 'spriteActivated', input: 'keyboard', spriteId, spanId, tick: 0 } },
    ]);
    const replay = new StudioWorkerRun(config);
    for (const { intent } of observed.inputs) replay.input(intent);
    replay.play();
    replay.advance(50);
    expect(replay.state()).toEqual(observed);

    run.reset();
    expect(run.state().inputs).toEqual([]);
    run.seekPreview(normal(3));
    expect(() => run.input(keyboard)).toThrow(expect.objectContaining({ status: 409 }));

    const nativeMarker = { ...normal(2), id: crypto.randomUUID(), name: 'Button default' };
    project.markers.push(nativeMarker);
    project.cast[0].content = {
      kind: 'button',
      text: 'Tile',
      action: { kind: 'goto', markerId: nativeMarker.id },
    };
    const mixed = new StudioWorkerRun(config);
    mixed.input(keyboard);
    mixed.play();
    mixed.advance(50);
    expect(mixed.state().score.position).toEqual(rush(4));
    expect(mixed.state().trace.filter(({ kind }) => kind === 'arrival')).toHaveLength(2);
    const native = new StudioWorkerRun({ ...config, behaviorSources: undefined });
    native.input(keyboard);
    native.play();
    native.advance(50);
    expect(native.state().score.position).toEqual(normal(2));
  });

  it('uses eligible native routes, retains in-flight work, and replays committed input order', () => {
    const value = exploreCapture();
    const run = new StudioWorkerRun(value);
    run.play();
    run.advance(28);
    const close = { kind: 'explore-set', controlId: edgeControl.id, value: false } as const;
    expect(run.input(close)).toBe(30);
    expect(run.state().explore).toMatchObject({
      values: { [edgeControl.id]: true },
      pendingValues: { [edgeControl.id]: false },
    });
    const hold = { kind: 'hold' } as const;
    expect(run.input(hold)).toBe(30);
    run.advance(190);
    const opened = { ...close, value: true } as const;
    expect(run.input(opened)).toBe(192);
    run.advance(300);
    const state = run.state();
    expect(
      state.model.events.filter(
        ({ nodeId, type }) => nodeId === 'router' && type === 'PARTICLE_ROUTED',
      ),
    ).toMatchObject([
      { edgeId: 'preferred', timeSeconds: 0, particleId: 1 },
      { edgeId: 'fallback', timeSeconds: 0.04, particleId: 2 },
      { edgeId: 'preferred', timeSeconds: 0.08, particleId: 3 },
    ]);
    expect(state.model.nodes.work.completed).toBe(1);
    expect(state.inputs).toEqual([
      { tick: 30, sequence: 1, intent: close },
      { tick: 30, sequence: 2, intent: hold },
      { tick: 192, sequence: 3, intent: opened },
    ]);
    expect(state.explore).toEqual({
      values: { [edgeControl.id]: true, [rateControl.id]: 90_000 },
      pendingValues: {},
      edgeEnabled: { preferred: true },
      changes: [
        { tick: 30, sequence: 1, controlId: edgeControl.id, value: false, source: 'user' },
        { tick: 192, sequence: 2, controlId: edgeControl.id, value: true, source: 'user' },
      ],
    });
    const replay = new StudioWorkerRun(value);
    replay.play();
    replay.advance(29);
    replay.input(close);
    replay.input(hold);
    replay.advance(191);
    replay.input(opened);
    replay.advance(300);
    expect(replay.state()).toEqual(state);
  });

  it('changes capacity without interrupting occupied slots or losing queued work', () => {
    const value = capture([], 0);
    const work = value.model.nodes.find((node) => node.type === 'work')!;
    if (work.type !== 'work') throw new Error('Missing fixture work');
    work.work.scaling = { maxCapacity: 7, queueAbove: 0, cooldownSeconds: 0 };
    const control: StudioExploreControl = {
      id: rateControl.id,
      label: 'Staff',
      help: '',
      unit: 'slots',
      target: { kind: 'work-capacity', nodeId: work.id },
      input: {
        kind: 'choice',
        initial: 2,
        options: [
          { label: 'Closed', value: 0 },
          { label: 'One', value: 1 },
          { label: 'Two', value: 2 },
        ],
      },
    };
    value.project.exploreControls = [control];
    const run = new StudioWorkerRun(value);
    run.play();
    run.advance(3);
    run.pause();
    expect(run.state().model.nodes.work).toMatchObject({ capacity: 2, busy: 2, started: 2 });
    run.input({ kind: 'explore-set', controlId: control.id, value: 0 });
    expect(run.state()).toMatchObject({
      status: 'paused',
      tick: 6,
      model: { nodes: { work: { capacity: 0, busy: 2 } } },
      explore: { values: { [control.id]: 0 } },
    });
    run.play();
    run.advance(60);
    run.pause();
    expect(run.state().model.nodes.work).toMatchObject({
      capacity: 0,
      busy: 0,
      completed: 2,
      started: 2,
    });
    run.input({ kind: 'explore-set', controlId: control.id, value: 1 });
    expect(run.state().model.nodes.work).toMatchObject({ capacity: 1, busy: 1, started: 3 });
    run.play();
    run.advance(180);
    expect(run.state().model.nodes.work).toMatchObject({ capacity: 1, busy: 0, completed: 4 });
    expect(work.work.capacity).toBe(1);
  });

  it('schedules a deterministic Behavior control on the native boundary without duplicating user input', () => {
    const value = exploreCapture();
    value.project.frameBehaviors = [
      { id: 'close', ...normal(1), definitionId: 'close', enabled: true, parameters: {} },
    ];
    value.behaviorSources = [
      {
        id: 'close',
        name: 'Close preferred route',
        version: 4,
        source: `on frameEntered\n  set control "${edgeControl.id}" to false\nend`,
      },
    ];
    const run = new StudioWorkerRun(value);
    run.play();
    run.advance(100);
    expect(run.state()).toMatchObject({
      status: 'running',
      inputs: [],
      explore: { values: { [edgeControl.id]: true }, pendingValues: { [edgeControl.id]: false } },
    });
    run.advance(120);
    expect(run.state()).toMatchObject({
      inputs: [],
      explore: {
        edgeEnabled: { preferred: false },
        changes: [
          { tick: 102, sequence: 1, controlId: edgeControl.id, value: false, source: 'behavior' },
        ],
      },
    });
    expect(
      run
        .state()
        .model.events.filter(
          ({ nodeId, type }) => nodeId === 'router' && type === 'PARTICLE_ROUTED',
        ),
    ).toMatchObject([{ edgeId: 'preferred' }, { edgeId: 'fallback' }]);
  });

  it('enters an Explain marker and pauses the same model at the exact input boundary', () => {
    const run = new StudioWorkerRun(capture([], 0.1));
    run.play();
    run.advance(76);
    run.pause();
    const before = run.state();

    run.enterExplainMarker('rush', true);
    expect(run.advance(240)).toBe(true);
    const entered = run.state();
    expect(entered).toMatchObject({
      status: 'paused',
      tick: 77,
      model: before.model,
      score: { position: rush(4), started: true },
      inputs: [
        {
          tick: 77,
          sequence: 1,
          intent: { kind: 'goto', markerId: 'rush' },
          explainMarkerOrdinal: 1,
        },
      ],
      pendingInputs: 0,
    });
    expect(entered.trace.filter((row) => row.tick === 77)).toMatchObject([
      { kind: 'arrival', via: 'goto', position: rush(4) },
    ]);
    run.play();
    run.advance(80);
    expect(run.state().trace.filter((row) => row.tick === 77)).toEqual(
      entered.trace.filter((row) => row.tick === 77),
    );
  });

  it.each([
    { step: 'named', markerId: 'rush', position: rush(4), pendingInputs: 1 },
    { step: 'markerless', markerId: undefined, position: normal(0), pendingInputs: 0 },
  ])(
    'defers a $step Explain pause past repeated paused Explore edits and replays both boundaries',
    ({ markerId, position, pendingInputs }) => {
      const config = capture();
      const staff: StudioExploreControl = {
        id: 'staff',
        label: 'Staffing',
        help: '',
        unit: 'slots',
        target: { kind: 'work-capacity', nodeId: 'work' },
        input: { kind: 'number', initial: 1, min: 1, max: 4, step: 1 },
      };
      config.project.exploreControls = [staff];
      const run = new StudioWorkerRun(config);
      const history = new StudioReplayHistory();
      history.apply(run, { kind: 'studio-play' });
      expect(run.advance(0)).toBe(true);
      history.apply(run, { kind: 'studio-pause' });
      const opening = run.state();

      expect(history.apply(run, { kind: 'studio-explain-marker', markerId, pause: true })).toEqual(
        markerId ? { tick: 1, explainMarkerOrdinal: 1 } : { tick: 1 },
      );
      history.apply(run, { kind: 'studio-pause' });
      for (const [index, value] of [2, 3].entries()) {
        const tick = (index + 1) * 3;
        expect(
          history.apply(run, {
            kind: 'studio-input',
            intent: { kind: 'explore-set', controlId: staff.id, value },
          }),
        ).toBe(tick);
        expect(run.state()).toMatchObject({
          status: 'paused',
          tick,
          score: { ...opening.score, nextBoundaryTick: opening.score.nextBoundaryTick! + tick },
          trace: opening.trace,
          model: { nodes: { work: { capacity: value } } },
          explore: { values: { [staff.id]: value }, pendingValues: {} },
          pendingInputs,
        });
      }

      const verifyReplay = (tick: number, commandCount: number, inputCount: number) => {
        const replay = history.prepare(run);
        let verified = false;
        for (let index = 0; index < 40 && !verified; index++) verified = replay.advance();
        expect(verified).toBe(true);
        expect(replay.verification).toEqual({ version: 1, tick, commandCount, inputCount });
        expect(replay.candidate.replayProjection()).toEqual(run.replayProjection());
      };
      verifyReplay(6, 6, 2);

      history.apply(run, { kind: 'studio-play' });
      expect(run.advance(100)).toBe(true);
      const entered = run.state();
      expect(entered).toMatchObject({
        status: 'paused',
        tick: 7,
        score: { position },
        pendingInputs: 0,
      });
      expect(entered.inputs).toMatchObject([
        { tick: 3, sequence: 1, intent: { kind: 'explore-set', controlId: staff.id, value: 2 } },
        { tick: 6, sequence: 2, intent: { kind: 'explore-set', controlId: staff.id, value: 3 } },
        ...(markerId
          ? [{ tick: 7, sequence: 3, intent: { kind: 'goto', markerId }, explainMarkerOrdinal: 1 }]
          : []),
      ]);
      expect(entered.trace.slice(opening.trace.length)).toMatchObject(
        markerId ? [{ kind: 'arrival', tick: 7, via: 'goto', markerId, position }] : [],
      );
      verifyReplay(7, 7, 2 + pendingInputs);

      run.play();
      expect(run.advance(8)).toBe(true);
      expect(run.state()).toMatchObject({
        status: 'running',
        inputs: entered.inputs,
        trace: entered.trace,
      });
    },
  );

  it('initializes an Explain reset at its authored marker exactly once before pausing', () => {
    const run = new StudioWorkerRun({ ...capture(), start: { markerId: 'rush' } });
    run.enterExplainMarker(undefined, true);
    expect(run.advance(240)).toBe(true);
    expect(run.state()).toMatchObject({
      status: 'paused',
      tick: 0,
      score: { position: rush(4), started: true },
      inputs: [],
      trace: [{ tick: 0, kind: 'arrival', via: 'start', markerId: 'rush' }],
    });
  });

  it('keeps fractional Score deadlines separate from the next native millisecond', () => {
    const run = new StudioWorkerRun({ ...capture([cueAtNormal(2)]), queueSignals });
    run.play();
    expect(run.advance(200)).toBe(true);
    expect(run.state()).toMatchObject({
      tick: 200,
      model: { timeSeconds: 0, metrics: { created: 0 } },
      score: { position: normal(2) },
    });
    expect(run.advance(201)).toBe(true);
    const state = run.state();
    expect(state.tick).toBe(201);
    expect(state.model.metrics.created).toBe(4);
    expect(state.score.position).toEqual(rush(4));
    expect(state.trace.slice(-2)).toMatchObject([
      { tick: 201, kind: 'signal', signal: 'busy', outcome: 'matched' },
      { tick: 201, kind: 'arrival', via: 'signal', position: rush(4) },
    ]);
  });

  it('lets an accepted jump supersede an automatic frame at a shared native deadline', () => {
    const run = new StudioWorkerRun(capture([], 0.1));
    run.play();
    run.advance(299);
    expect(run.state().model.metrics.created).toBe(0);
    run.input({ kind: 'goto', markerId: 'rush' });
    run.advance(300);
    expect(run.state()).toMatchObject({
      tick: 300,
      model: { timeSeconds: 0.1, metrics: { created: 4 } },
      score: { position: rush(4), nextBoundaryTick: 400 },
      pendingInputs: 0,
    });
    expect(run.state().trace.filter((row) => row.tick === 300)).toMatchObject([
      { kind: 'arrival', via: 'goto', position: rush(4) },
    ]);
  });

  it('orders Chart activation with ordinary inputs and runs the destination handler once under Hold', () => {
    const value = capture([], 0.1);
    const binding = bindChart(value);
    value.project.frameBehaviors = [
      {
        id: 'rush-frame',
        ...rush(4),
        definitionId: 'announce',
        enabled: true,
        parameters: {},
      },
    ];
    value.behaviorSources = [
      {
        id: 'announce',
        name: 'Announce rush',
        version: 4,
        source: 'on frameEntered\n  signal score "rush-appeared"\nend',
      },
    ];
    const replayCapture = structuredClone(value);
    const run = new StudioWorkerRun(value);
    binding.action.markerId = 'normal';
    run.play();
    run.advance(299);
    const before = run.state();
    expect(() => run.input({ kind: 'chart-activate', nodeId: 'unbound-node' })).toThrow(
      'no Score activation binding in the captured run',
    );
    expect(run.state()).toEqual(before);

    const activation = { kind: 'chart-activate', nodeId: binding.nodeId } as const;
    const origin = { nodeId: binding.nodeId, bindingId: binding.id };
    run.input({ kind: 'hold' });
    run.input(activation);
    run.input({ kind: 'next' });
    run.advance(300);
    const reached = run.state();

    expect(reached.score).toMatchObject({ held: true, position: rush(5) });
    expect(reached.score.nextBoundaryTick).toBeUndefined();
    expect(reached.trace.filter(({ tick }) => tick === 300)).toMatchObject([
      { kind: 'control', control: 'hold' },
      {
        kind: 'arrival',
        via: 'goto',
        markerId: 'rush',
        position: rush(4),
        chartActivation: origin,
      },
      { kind: 'arrival', via: 'next', position: rush(5) },
      { kind: 'signal', signal: 'rush-appeared', outcome: 'ignored' },
    ]);
    expect(reached.inputs).toEqual([
      { tick: 300, sequence: 1, intent: { kind: 'hold' } },
      {
        tick: 300,
        sequence: 2,
        intent: activation,
        chartActivation: { ...origin, markerId: 'rush' },
      },
      { tick: 300, sequence: 3, intent: { kind: 'next' } },
    ]);
    expect(reached.behaviors?.trace.filter(({ outcome }) => outcome === 'handled')).toMatchObject([
      { instanceId: 'rush-frame', event: { kind: 'frameEntered', frame: 4, tick: 300 } },
    ]);
    expect(run.state()).toEqual(reached);
    run.advance(500);
    expect(run.state().score.position).toEqual(rush(5));
    expect(run.state().behaviors).toEqual(reached.behaviors);

    const replay = new StudioWorkerRun(replayCapture);
    replay.play();
    replay.advance(299);
    for (const { intent } of reached.inputs) replay.input(intent);
    replay.advance(300);
    expect(replay.state()).toEqual(reached);
  });

  it('keeps both hysteresis crossings when one native timestamp ends with an empty queue', () => {
    const value = capture([
      cueAtNormal(0),
      {
        ...rush(4),
        id: 'arm-quiet',
        action: { kind: 'wait', signal: 'quiet', markerId: 'normal' },
      },
    ]);
    value.model = parallelModel({ durations: [0.1, 0.1, 0.1, 0.1] });
    value.model.retention = { events: 0 };
    const run = new StudioWorkerRun({ ...value, queueSignals });
    run.play();
    run.advance(300);
    const { trace, model, score } = run.state();
    expect(model).toMatchObject({ events: [], metrics: { queue: { current: 0, maximum: 4 } } });
    expect(score.position).toEqual(normal(0));
    expect(trace.filter((row) => row.kind === 'signal')).toMatchObject([
      { tick: 300, signal: 'busy', outcome: 'matched' },
      { tick: 300, signal: 'quiet', outcome: 'matched' },
    ]);
  });

  it('settles a budget-sliced native timestamp before publishing pause and preview', () => {
    const value = capture([cueAtNormal(0)], 0);
    value.model = createBasicModel({ particles: 700, processingSeconds: 0.01 });
    value.model.retention = { events: 0 };
    const run = new StudioWorkerRun({ ...value, queueSignals });
    value.model.nodes.length = 0;
    run.play();
    expect(run.advance(0)).toBe(false);
    expect(run.canPublish).toBe(false);
    run.seekPreview(normal(10));
    run.input({ kind: 'next' });
    while (!run.advance(0)) {}
    expect(run.state()).toMatchObject({
      status: 'paused',
      tick: 0,
      preview: { position: normal(10) },
      model: { metrics: { created: 700 }, events: [] },
      score: { position: rush(4) },
      pendingInputs: 1,
    });
    expect(run.state().trace.filter((row) => row.kind === 'signal')).toMatchObject([
      { signal: 'busy', outcome: 'matched' },
    ]);
    run.leavePreview();
    run.play();
    run.advance(1);
    expect(run.state().score.position).toEqual(rush(5));
    run.reset();
    expect(run.state()).toMatchObject({ status: 'paused', tick: 0, pendingInputs: 0, trace: [] });
    expect(run.state().model.metrics.created).toBe(0);
  });

  it('continues Score to the captured horizon after early model completion', () => {
    const value = capture();
    value.options.untilComplete = true;
    const run = new StudioWorkerRun(value);
    run.play();
    run.advance(400);
    expect(run.state()).toMatchObject({
      status: 'running',
      model: { status: 'completed', timeSeconds: 0.107 },
    });
    run.advance(600);
    expect(run.state()).toMatchObject({
      status: 'completed',
      tick: 600,
      score: { position: normal(6) },
    });
  });

  it('ends an unfinished native drain at the captured Studio horizon', () => {
    const value = capture([], 0);
    value.options = { ...value.options, durationSeconds: 0.005, untilComplete: true };
    const run = new StudioWorkerRun(value);
    run.play();
    run.advance(1000);
    expect(run.state()).toMatchObject({
      status: 'completed',
      tick: 15,
      horizonTick: 15,
      model: { timeSeconds: 0.005, status: 'stopped', metrics: { created: 4, completed: 0 } },
    });
  });
});

let messages: StudioWorkerUpdate[];
let testWorker: {
  postMessage: (value: StudioWorkerUpdate) => void;
  onmessage?: (event: MessageEvent<StudioWorkerCommand>) => void;
};

describe('Studio mode on the actual simulation worker protocol', () => {
  beforeEach(async () => {
    vi.useFakeTimers();
    vi.resetModules();
    messages = [];
    testWorker = { postMessage: (value) => messages.push(structuredClone(value)) };
    vi.stubGlobal('self', testWorker);
    await import('../src/simulation/worker');
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  const send = (data: StudioWorkerCommand) =>
    testWorker.onmessage!({ data } as MessageEvent<StudioWorkerCommand>);
  const state = () => {
    const update = [...messages].reverse().find(({ kind }) => kind === 'studio-state');
    if (update?.kind !== 'studio-state') throw new Error('The Studio worker did not publish state');
    return update.state;
  };

  const debugDefinition = (id: string, source: string) => ({ id, name: id, source, version: 4 });
  const movieDebug = debugDefinition(
    'Movie',
    `use "Measure" as Calc
global score as number = 1
on startMovie
  set laps to 3
  set score to Calc.twice(laps)
  put score
end`,
  );
  const frameDebug = debugDefinition(
    'Frame',
    `use "Measure" as Calc
global score as number = 1
on frameEntered
  set total to Calc.twice(score)
  put total
end`,
  );
  const sharedDebug = debugDefinition(
    'Measure',
    `module
function twice(n as number) as number
  set doubled to n + n
  return doubled
end function`,
  );
  const point = (definition: typeof movieDebug, line: number) => ({
    sourceId: definition.id,
    source: definition.source,
    line,
  });
  const startDebug = (...breakpoints: ReturnType<typeof point>[]) => {
    const config = capture();
    config.options.durationSeconds = 3;
    config.behaviorSources = [movieDebug, frameDebug, sharedDebug];
    config.project.movieBehaviors = [
      { id: 'm', definitionId: 'Movie', enabled: true, parameters: {} },
    ];
    config.project.frameBehaviors = [
      { id: 'f', definitionId: 'Frame', enabled: true, parameters: {}, ...normal(1) },
    ];
    send({ kind: 'studio-start', capture: config });
    send({ kind: 'studio-debug-config', breakpoints });
    send({ kind: 'studio-play' });
  };
  const lastDebug = () =>
    [...messages].reverse().find((update) => update.kind === 'studio-state')?.debugPause;
  const stepDebug = async (action: 'into' | 'over' | 'out' | 'cancel' | 'continue', ms = 2) => {
    const pause = lastDebug();
    if (!pause) throw Error(JSON.stringify(messages.filter((m) => m.kind === 'error')));
    send({ kind: 'studio-debug-control', pauseId: pause.pauseId, action });
    await vi.advanceTimersByTimeAsync(ms);
    expect(messages.filter((m) => m.kind === 'error')).toEqual([]);
  };

  it('halts before shared calls, inspects caller and callee, then resumes without replaying visible writes', async () => {
    startDebug(point(movieDebug, 5), point(frameDebug, 4));
    await vi.advanceTimersByTimeAsync(50);
    expect(lastDebug()).toMatchObject({
      reason: 'breakpoint',
      instanceId: 'm',
      definitionId: 'Movie',
      event: 'movieStarted',
      frame: 0,
      frames: [
        {
          line: 5,
          locals: [{ name: 'laps', value: '3' }],
          globals: [{ name: 'score', value: '1' }],
        },
      ],
    });
    expect(state().status).toBe('paused');
    expect(state().behaviors?.output ?? []).toEqual([]);
    expect(state()).not.toHaveProperty('debugPause');
    const before = messages.length;
    await vi.advanceTimersByTimeAsync(20_000);
    expect(messages).toHaveLength(before);
    await stepDebug('into');
    expect(lastDebug()).toMatchObject({
      reason: 'step',
      frames: [
        {
          line: 3,
          sourceId: 'Measure',
          functionName: 'twice',
          locals: [{ name: 'n', value: '3' }],
        },
        { line: 5 },
      ],
    });
    const pauseId = lastDebug()!.pauseId;
    const watch = (frameIndex: number, expressions: string[]) =>
      send({ kind: 'studio-debug-watches', pauseId, frameIndex, expressions });
    watch(0, ['n + 11', 'put n', '1 / 0']);
    expect(lastDebug()?.watches).toMatchObject({
      frameIndex: 0,
      values: [{ type: 'number', value: '14' }, { type: 'error' }, { type: 'error' }],
    });
    watch(1, ['laps + score + event.frame']);
    expect(lastDebug()?.watches).toMatchObject({ frameIndex: 1, values: [{ value: '4' }] });
    const seen = messages.length;
    watch(2, ['n']);
    watch(1, ['x'.repeat(257)]);
    watch(0, Array(17).fill('n'));
    expect(messages).toHaveLength(seen);
    await stepDebug('over');
    watch(0, ['n']);
    expect(lastDebug()?.watches).toBeUndefined();
    expect(lastDebug()?.frames[0]).toMatchObject({
      line: 4,
      locals: [
        { name: 'n', value: '3' },
        { name: 'doubled', value: '6' },
      ],
    });
    await stepDebug('out');
    expect(lastDebug()).toMatchObject({
      frames: [{ line: 6, globals: [{ name: 'score', value: '6' }] }],
    });
    expect(state().behaviors?.output ?? []).toEqual([]);
    await stepDebug('continue', 60);
    expect(lastDebug()).toMatchObject({
      reason: 'breakpoint',
      instanceId: 'f',
      definitionId: 'Frame',
      event: 'frameEntered',
      frame: 1,
      frames: [{ line: 4 }],
    });
    expect(state().behaviors?.output?.map((row) => row.text)).toEqual(['6']);
    await stepDebug('over');
    expect(lastDebug()).toMatchObject({
      frames: [{ line: 5, locals: [{ name: 'total', value: '12' }] }],
    });
    await stepDebug('continue', 40);
    send({ kind: 'studio-pause' });
    expect(lastDebug()).toBeUndefined();
    expect(state().behaviors?.output?.map((row) => row.text)).toEqual(['6', '12']);
    send({ kind: 'studio-replay', requestId: 'verify' });
    await vi.advanceTimersByTimeAsync(50);
    expect(messages.at(-1)).toMatchObject({
      kind: 'studio-replay-result',
      verification: { commandCount: 2 },
    });
    expect(lastDebug()).toBeUndefined();
    expect(state().behaviors?.output?.map((row) => row.text)).toEqual(['6', '12']);
  });

  it('matches exact captured sources, resets partial handlers and ignores obsolete resume commands', async () => {
    startDebug({ ...point(movieDebug, 4), source: 'changed draft' }, point(sharedDebug, 4));
    await vi.advanceTimersByTimeAsync(1);
    const old = lastDebug()!;
    expect(old.frames[0]).toMatchObject({ sourceId: 'Measure', line: 4 });
    send({ kind: 'studio-play-command', requestId: 'refused' });
    expect(messages.at(-1)).toMatchObject({ kind: 'studio-play-result', error: { status: 409 } });
    send({ kind: 'studio-replay', requestId: 'busy' });
    expect(messages.at(-1)).toMatchObject({ kind: 'studio-replay-result', error: { status: 409 } });
    send({ kind: 'studio-reset', resetRevision: 1 });
    expect(lastDebug()).toBeUndefined();
    expect(state().score.started).toBe(false);
    expect(state().behaviors?.output ?? []).toEqual([]);
    send({ kind: 'studio-play' });
    await vi.advanceTimersByTimeAsync(1);
    const current = lastDebug()!;
    expect(current.pauseId).toBeGreaterThan(old.pauseId);
    send({ kind: 'studio-debug-control', action: 'continue', pauseId: old.pauseId });
    await vi.advanceTimersByTimeAsync(100);
    expect(lastDebug()).toEqual(current);
    await stepDebug('cancel', 80);
    expect(lastDebug()).toBeUndefined();
    expect(state().behaviors?.output?.map((row) => row.text)).toEqual(['6', '12']);
  });

  it('acknowledges and records a paused Score step once when it stops inside an imported function', async () => {
    startDebug(point(frameDebug, 4));
    await vi.advanceTimersByTimeAsync(1);
    send({ kind: 'studio-pause' });
    expect(state().score.position.frame).toBe(0);
    send({ kind: 'studio-score-command', requestId: 'step', intent: { kind: 'step-forward' } });
    expect(messages.at(-1)).toMatchObject({
      kind: 'studio-score-result',
      requestId: 'step',
      tick: 1,
    });
    expect(lastDebug()).toMatchObject({ frame: 1, definitionId: 'Frame' });
    await stepDebug('into');
    expect(lastDebug()?.frames[0].sourceId).toBe('Measure');
    await stepDebug('continue', 25);
    expect(state().status).toBe('paused');
    expect(state().inputs).toHaveLength(1);
    expect(messages.filter((m) => 'requestId' in m && m.requestId === 'step')).toHaveLength(1);
    send({ kind: 'studio-replay', requestId: 'verify' });
    await vi.advanceTimersByTimeAsync(50);
    expect(messages.at(-1)).toMatchObject({
      kind: 'studio-replay-result',
      verification: { commandCount: 3, inputCount: 1 },
    });
  });

  it('distinguishes repeated stops on one line and resumes after a sliced native boundary', async () => {
    const movie = debugDefinition(
      'Repeat',
      `on startMovie
  set visits to 0
  repeat 3
    set visits to visits + 1
    put visits
  end repeat
end`,
    );
    const config = capture([], 0);
    config.model = createBasicModel({ particles: 1600, processingSeconds: 0.01 });
    config.behaviorSources = [movie];
    config.project.movieBehaviors = [
      { id: 'm', definitionId: movie.id, enabled: true, parameters: {} },
    ];
    send({ kind: 'studio-start', capture: config });
    send({ kind: 'studio-debug-config', breakpoints: [point(movie, 5)] });
    send({ kind: 'studio-play' });
    await vi.advanceTimersByTimeAsync(20);
    for (const n of [1, 2, 3]) {
      expect(lastDebug()).toMatchObject({
        reason: 'breakpoint',
        pauseId: n,
        frames: [{ line: 5, locals: [{ name: 'visits', value: String(n) }] }],
      });
      expect(state().behaviors?.output ?? []).toEqual([]);
      await stepDebug('continue', 5);
    }
    send({ kind: 'studio-pause' });
    expect(state().behaviors?.output?.map((row) => row.text)).toEqual(['1', '2', '3']);
    send({ kind: 'studio-replay', requestId: 'loop-replay' });
    await vi.advanceTimersByTimeAsync(50);
    expect(messages.at(-1)).toMatchObject({
      kind: 'studio-replay-result',
      verification: { commandCount: 2 },
    });
  });

  it('lets reset cancel a long resume even when a step and an input are queued', async () => {
    startDebug(point(frameDebug, 4));
    await vi.advanceTimersByTimeAsync(1);
    // Each pause/play pair is a journal entry even though time does not advance.
    for (let n = 0; n < 40; n++) {
      send({ kind: 'studio-pause' });
      send({ kind: 'studio-play' });
    }
    await vi.advanceTimersByTimeAsync(60);
    const pauseId = lastDebug()!.pauseId;
    send({ kind: 'studio-debug-control', pauseId, action: 'into' });
    send({ kind: 'studio-debug-control', pauseId, action: 'continue' });
    send({ kind: 'studio-score-command', intent: { kind: 'step-forward' }, requestId: 'blocked' });
    expect(messages.at(-1)).toMatchObject({ kind: 'studio-score-result', error: { status: 409 } });
    send({ kind: 'studio-reset', resetRevision: 4 });
    await vi.advanceTimersByTimeAsync(150);
    expect(messages.at(-1)).toMatchObject({
      kind: 'studio-state',
      resetRevision: 4,
      state: { status: 'paused', inputs: [], score: { started: false } },
    });
    expect(lastDebug()).toBeUndefined();
    expect(state().behaviors?.output ?? []).toEqual([]);
  });

  it('sends the clock origin once to Message, outside the public run state and saved capture', () => {
    const config = capture();
    const before = structuredClone(config);
    const epochMs = Date.UTC(2026, 1, 1, 10, 35);
    vi.setSystemTime(epochMs);
    send({ kind: 'studio-start', capture: config });
    const first = messages.find((message) => message.kind === 'studio-state');
    expect(first).toMatchObject({ openingClock: { epochMs } });
    expect(state()).not.toHaveProperty('openingClock');
    send({ kind: 'studio-play' });
    send({ kind: 'studio-pause' });
    expect(messages.filter((message) => 'openingClock' in message)).toEqual([first]);
    expect(config).toEqual(before);
  });

  it('finishes a sliced loop opening while paused and can replay it', async () => {
    const config = capture([], 0);
    config.model = createBasicModel({ particles: 1600, processingSeconds: 0.01 });
    send({ kind: 'studio-start', capture: config });
    send({
      kind: 'studio-score-command',
      requestId: 'range',
      intent: { kind: 'loop-range', sceneId: 'normal', firstFrame: 3, endFrame: 5 },
    });
    await vi.advanceTimersByTimeAsync(15);
    expect(state()).toMatchObject({
      status: 'paused',
      tick: 0,
      score: { position: normal(3), arrivalOrdinal: 1 },
    });
    send({ kind: 'studio-replay', requestId: 'loop-replay' });
    await vi.advanceTimersByTimeAsync(50);
    expect(messages.at(-1)).toMatchObject({
      kind: 'studio-replay-result',
      requestId: 'loop-replay',
      verification: { commandCount: 1, tick: 0 },
    });
  });

  it('acknowledges pointer motion without publishing the full journal twice per frame', async () => {
    const config = capture([], 1);
    config.project.movieBehaviors = [{ id: 'p', definitionId: 'p', enabled: true, parameters: {} }];
    config.behaviorSources = [
      { id: 'p', name: 'Mouse', version: 4, source: 'on moviePointer\n  stopEvent\nend' },
    ];
    send({ kind: 'studio-start', capture: config });
    send({ kind: 'studio-play' });
    await vi.advanceTimersByTimeAsync(1);
    const before = messages.length;
    const intent = {
      kind: 'stage-pointer',
      spriteId: '',
      phase: 'move',
      pointerType: 'mouse',
      button: 'none',
      x: 10,
      y: 15,
      shift: false,
      ctrl: false,
      alt: false,
      meta: false,
    } as const;
    send({ kind: 'studio-activation-command', requestId: 'sample', intent });
    expect(messages.slice(before)).toEqual([
      { kind: 'studio-activation-result', requestId: 'sample', tick: 1 },
    ]);
    await vi.advanceTimersByTimeAsync(50);
    expect(state().inputs[0].intent).toEqual(intent);
  });

  it('reports a Play rejection without publishing an error for the Score preview', () => {
    send({ kind: 'studio-start', capture: capture() });
    send({ kind: 'studio-preview', position: normal(5) });
    const preview = state();
    expect(preview.preview?.position).toEqual(normal(5));
    const before = messages.length;
    send({ kind: 'studio-play-command', requestId: 'play-in-preview' });
    expect(messages.slice(before)).toEqual([
      {
        kind: 'studio-play-result',
        requestId: 'play-in-preview',
        error: { status: 409, message: 'Leave Studio preview before playing.' },
      },
    ]);
    expect(state()).toEqual(preview);

    send({ kind: 'studio-leave-preview' });
    send({ kind: 'studio-play-command', requestId: 'play-live' });
    expect(messages.at(-1)).toEqual({ kind: 'studio-play-result', requestId: 'play-live' });
    expect(state().status).toBe('running');
    expect(state().preview).toBeUndefined();
  });

  it('keeps new live Score commands out of a published preview and preserves existing inputs', async () => {
    const config = capture();
    config.options.animated = false;
    send({ kind: 'studio-start', capture: config });
    const admitted = { kind: 'signal', signal: 'already queued' } as const;
    send({ kind: 'studio-score-command', requestId: 'live-signal', intent: admitted });
    const live = state();
    expect(live.pendingInputs).toBe(1);

    send({ kind: 'studio-preview', position: normal(5) });
    const preview = state();
    expect(preview.preview?.position).toEqual(normal(5));
    const intents = [
      { kind: 'hold' },
      { kind: 'resume' },
      { kind: 'next' },
      { kind: 'goto', markerId: 'rush' },
      { kind: 'signal', signal: 'busy' },
    ] as const;
    const before = messages.length;
    for (const intent of intents)
      send({ kind: 'studio-score-command', requestId: intent.kind, intent });
    expect(messages.slice(before).map(({ kind }) => kind)).toEqual(
      intents.map(() => 'studio-score-result'),
    );
    expect(messages.slice(before)).toEqual(
      intents.map(({ kind }) => ({
        kind: 'studio-score-result',
        requestId: kind,
        error: {
          status: 409,
          message: 'Leave the Score preview before sending live Score commands.',
        },
      })),
    );
    expect(state()).toEqual(preview);

    send({ kind: 'studio-leave-preview' });
    expect(state()).toEqual(live);
    send({ kind: 'studio-play' });
    await vi.runAllTimersAsync();
    expect(state().score.position.sceneId).toBe('normal');
    expect(state().inputs).toEqual([{ tick: 0, sequence: 1, intent: admitted }]);
  });

  it('lets explicit Explain navigation leave preview and enter its marker', async () => {
    send({ kind: 'studio-start', capture: capture() });
    send({ kind: 'studio-preview', position: normal(5) });
    expect(state().preview?.position).toEqual(normal(5));

    send({ kind: 'studio-explain-command', requestId: 'explain', markerId: 'rush', pause: true });
    expect(messages.at(-1)).toEqual({
      kind: 'studio-explain-result',
      requestId: 'explain',
      tick: 0,
      explainMarkerOrdinal: 1,
    });
    await vi.runAllTimersAsync();
    expect(state().preview).toBeUndefined();
    expect(state()).toMatchObject({
      status: 'paused',
      score: { position: rush(4) },
      inputs: [
        {
          tick: 0,
          sequence: 1,
          intent: { kind: 'goto', markerId: 'rush' },
          explainMarkerOrdinal: 1,
        },
      ],
    });
  });

  it('attributes the deferred Explain goto even when an ordinary goto to the same marker runs first', async () => {
    send({ kind: 'studio-start', capture: exploreCapture() });
    const opening = state();
    send({ kind: 'studio-play' });
    await vi.advanceTimersByTimeAsync(1);
    send({ kind: 'studio-pause' });
    const jump = { kind: 'goto', markerId: 'rush' } as const;
    const edit = { kind: 'explore-set', controlId: edgeControl.id, value: false } as const;
    send({ kind: 'studio-score-command', requestId: 'jump', intent: jump });
    send({ kind: 'studio-explain-command', requestId: 'explain', markerId: 'rush', pause: true });
    expect(messages.at(-1)).toEqual({
      kind: 'studio-explain-result',
      requestId: 'explain',
      tick: 1,
      explainMarkerOrdinal: 1,
    });
    send({ kind: 'studio-pause' });
    send({ kind: 'studio-explore-command', requestId: 'edit', intent: edit });
    expect(messages.at(-1)).toEqual({ kind: 'studio-explore-result', requestId: 'edit', tick: 3 });
    expect(state()).toMatchObject({
      status: 'paused',
      tick: 3,
      pendingInputs: 2,
      score: { position: normal(0) },
      inputs: [{ tick: 3, sequence: 1, intent: edit }],
    });

    send({ kind: 'studio-play' });
    await vi.runAllTimersAsync();
    expect(state()).toMatchObject({ status: 'paused', tick: 4, score: { position: rush(4) } });
    expect(state().inputs).toEqual([
      { tick: 3, sequence: 1, intent: edit },
      { tick: 4, sequence: 2, intent: jump },
      { tick: 4, sequence: 3, intent: jump, explainMarkerOrdinal: 1 },
    ]);
    send({ kind: 'studio-reset' });
    expect(state()).toEqual(opening);
    send({ kind: 'studio-explain-command', requestId: 'fresh', markerId: 'rush', pause: true });
    expect(messages.at(-1)).toEqual({
      kind: 'studio-explain-result',
      requestId: 'fresh',
      tick: 0,
      explainMarkerOrdinal: 1,
    });
  });

  it('confirms only the preview published after a sliced boundary settles', async () => {
    const config = capture([cueAtNormal(0)], 0);
    config.model = createBasicModel({ particles: 700, processingSeconds: 0.01 });
    config.options.animated = false;
    send({ kind: 'studio-start', capture: config });
    send({ kind: 'studio-play' });
    await vi.advanceTimersToNextTimerAsync();
    expect(state()).toMatchObject({ status: 'running', model: { metrics: { created: 0 } } });

    const before = messages.length;
    send({
      kind: 'studio-projection-command',
      requestId: 'earlier',
      control: { kind: 'studio-preview', position: normal(5) },
    });
    expect(messages.slice(before)).toEqual([]);
    send({
      kind: 'studio-score-command',
      requestId: 'during-pending-preview',
      intent: { kind: 'goto', markerId: 'rush' },
    });
    expect(messages.slice(before)).toEqual([
      {
        kind: 'studio-score-result',
        requestId: 'during-pending-preview',
        error: {
          status: 409,
          message: 'Leave the Score preview before sending live Score commands.',
        },
      },
    ]);
    const beforeLatest = messages.length;
    send({
      kind: 'studio-projection-command',
      requestId: 'latest',
      control: { kind: 'studio-preview', position: rush(12) },
    });
    expect(messages.slice(beforeLatest)).toEqual([
      {
        kind: 'studio-projection-result',
        requestId: 'earlier',
        error: { status: 409, message: 'A newer Studio preview command replaced this one.' },
      },
    ]);
    await vi.runAllTimersAsync();
    expect(messages.slice(beforeLatest + 1)).toMatchObject([
      {
        kind: 'studio-state',
        state: {
          status: 'paused',
          tick: 0,
          preview: { position: rush(12) },
          model: { metrics: { created: 700 } },
          score: { position: normal(0) },
          pendingInputs: 0,
        },
      },
      { kind: 'studio-projection-result', requestId: 'latest' },
    ]);
    expect(messages.at(-2)).not.toHaveProperty('periodic');

    const published = state();
    send({
      kind: 'studio-projection-command',
      requestId: 'leave',
      control: { kind: 'studio-leave-preview' },
    });
    expect(messages.at(-1)).toEqual({ kind: 'studio-projection-result', requestId: 'leave' });
    const { preview, ...live } = published;
    expect(preview?.position).toEqual(rush(12));
    expect(state()).toEqual(live);
  });

  it('confirms Pause and preview at the same completed boundary and reports an interrupted Pause', async () => {
    const config = capture([cueAtNormal(0)], 0);
    config.model = createBasicModel({ particles: 700, processingSeconds: 0.01 });
    config.options.animated = false;
    send({ kind: 'studio-start', capture: config });
    send({ kind: 'studio-play' });
    await vi.advanceTimersToNextTimerAsync();
    expect(state()).toMatchObject({ status: 'running', model: { metrics: { created: 0 } } });

    const before = messages.length;
    send({
      kind: 'studio-projection-command',
      requestId: 'interrupted',
      control: { kind: 'studio-pause' },
    });
    expect(messages.slice(before)).toEqual([]);
    send({ kind: 'studio-play' });
    expect(messages.slice(before)).toEqual([
      {
        kind: 'studio-projection-result',
        requestId: 'interrupted',
        error: { status: 409, message: 'Studio Play interrupted this pause.' },
      },
    ]);
    send({
      kind: 'studio-projection-command',
      requestId: 'pause',
      control: { kind: 'studio-pause' },
    });
    send({
      kind: 'studio-projection-command',
      requestId: 'preview',
      control: { kind: 'studio-preview', position: rush(12) },
    });
    expect(messages.slice(before + 1)).toEqual([]);
    await vi.runAllTimersAsync();
    expect(messages.slice(before + 1)).toMatchObject([
      {
        kind: 'studio-state',
        state: {
          status: 'paused',
          tick: 0,
          preview: { position: rush(12) },
          model: { metrics: { created: 700 } },
          score: { position: normal(0) },
        },
      },
      { kind: 'studio-projection-result', requestId: 'pause' },
      { kind: 'studio-projection-result', requestId: 'preview' },
    ]);
    const paused = state();
    await vi.advanceTimersByTimeAsync(500);
    expect(state()).toBe(paused);
  });

  it('confirms ordered Score inputs and leaves a completed run replayable after rejecting more inputs', async () => {
    const config = capture();
    config.options.animated = false;
    send({ kind: 'studio-start', capture: config });
    const intents = [
      { kind: 'hold' },
      { kind: 'resume' },
      { kind: 'next' },
      { kind: 'goto', markerId: 'rush' },
      { kind: 'signal', signal: 'busy' },
    ] as const;
    for (const [index, intent] of intents.entries()) {
      const requestId = `queued-${intent.kind}`;
      send({ kind: 'studio-score-command', requestId, intent });
      expect(messages.at(-1)).toEqual({ kind: 'studio-score-result', requestId, tick: 0 });
      expect(state().pendingInputs).toBe(index + 1);
    }

    send({ kind: 'studio-play' });
    await vi.runAllTimersAsync();
    const completed = state();
    expect(completed.status).toBe('completed');
    expect(completed.inputs).toEqual(
      intents.map((intent, index) => ({ tick: 0, sequence: index + 1, intent })),
    );
    const firstRejection = messages.length;
    for (const intent of intents) {
      const requestId = `late-${intent.kind}`;
      send({ kind: 'studio-score-command', requestId, intent });
      expect(messages.at(-1)).toEqual({
        kind: 'studio-score-result',
        requestId,
        error: { status: 409, message: 'Reset this Studio run before sending more inputs.' },
      });
    }
    expect(messages.slice(firstRejection)).toHaveLength(intents.length);
    expect(state()).toEqual(completed);

    send({ kind: 'studio-replay', requestId: 'still-replayable' });
    const afterReplayRequest = messages.length;
    send({ kind: 'studio-play-command', requestId: 'play-after-completion' });
    send({ kind: 'studio-play' });
    expect(messages.slice(afterReplayRequest)).toEqual([
      {
        kind: 'studio-play-result',
        requestId: 'play-after-completion',
        error: { status: 409, message: 'Reset this Studio run or start a new one before playing.' },
      },
    ]);
    await vi.runAllTimersAsync();
    expect(messages.at(-1)).toMatchObject({
      kind: 'studio-replay-result',
      requestId: 'still-replayable',
      verification: {
        version: 1,
        tick: completed.tick,
        inputCount: intents.length,
        commandCount: intents.length + 1,
      },
    });
    expect(state()).toEqual(completed);
  });

  it('identifies completed Resets even when the previous and current states are both at tick zero', async () => {
    send({ kind: 'studio-start', capture: capture() });
    await vi.waitFor(() => expect(messages).not.toHaveLength(0));
    expect(messages.at(-1)).toMatchObject({ kind: 'studio-state', resetRevision: 0 });
    const initial = state();
    send({ kind: 'studio-pause' });
    expect(messages.at(-1)).toMatchObject({ kind: 'studio-state', resetRevision: 0 });
    send({ kind: 'studio-reset' });
    expect(messages.at(-1)).toMatchObject({ kind: 'studio-state', resetRevision: 1 });
    expect(state()).toEqual(initial);
    send({ kind: 'studio-pause' });
    expect(messages.at(-1)).toMatchObject({ kind: 'studio-state', resetRevision: 1 });
    send({ kind: 'studio-reset' });
    expect(messages.at(-1)).toMatchObject({ kind: 'studio-state', resetRevision: 2 });
    expect(state()).toEqual(initial);
    send({ kind: 'studio-start', capture: capture() });
    expect(messages.at(-1)).toMatchObject({ kind: 'studio-state', resetRevision: 0 });
  });

  it('starts on an exact Score frame with an explicitly empty saved physics scenario', async () => {
    const config = capture([cueAtNormal(0), { ...cueAtNormal(5), id: 'target' }]);
    config.start = normal(5);
    config.project.physics = { id: 'world', pixelsPerMetre: 100, gravityMps2: 0 };
    config.project.bodies = [];
    config.initialBodyIds = [];
    send({ kind: 'studio-start', capture: config });
    await vi.waitFor(() => expect(messages).not.toHaveLength(0));
    expect(messages.at(-1)).toMatchObject({ kind: 'studio-state' });
    expect(state()).toMatchObject({
      status: 'paused',
      tick: 0,
      trace: [],
      score: { position: normal(5), started: false },
      physics: { tick: 0, bodies: [] },
    });

    send({ kind: 'studio-play' });
    await vi.runAllTimersAsync();
    expect(state().trace.filter(({ kind }) => kind === 'arrival' || kind === 'cue')).toMatchObject([
      { kind: 'arrival', tick: 0, position: normal(5), via: 'start' },
      { kind: 'cue', tick: 0, cueId: 'target' },
    ]);

    send({ kind: 'studio-reset' });
    expect(state()).toMatchObject({
      status: 'paused',
      tick: 0,
      trace: [],
      score: { position: normal(5), started: false },
      physics: { tick: 0, bodies: [] },
    });
  });

  it('commits paused experiment edits without authored Score, rejecting invalid values and restoring defaults', async () => {
    const value = exploreCapture();
    value.project.scenes = [];
    value.project.markers = [];
    value.project.exploreControls = [
      { ...rateControl, input: { ...rateControl.input, initial: 0 } },
    ];
    value.options.untilComplete = true;
    send({ kind: 'studio-start', capture: value });
    const initial = state();
    expect(initial.explore?.values[rateControl.id]).toBe(0);
    const edit = (value: number) =>
      send({
        kind: 'studio-input',
        intent: { kind: 'explore-set', controlId: rateControl.id, value },
      });
    edit(1);
    expect(messages.at(-1)).toMatchObject({
      kind: 'error',
      message: expect.stringContaining('increments'),
    });
    expect(state()).toEqual(initial);
    edit(90_000);
    expect(state()).toMatchObject({
      status: 'paused',
      tick: 0,
      model: { metrics: { created: 1 } },
      explore: { values: { [rateControl.id]: 90_000 }, pendingValues: {} },
    });
    edit(0);
    const paused = state();
    await vi.advanceTimersByTimeAsync(500);
    expect(state()).toEqual(paused);
    expect(paused).toMatchObject({ status: 'paused', tick: 3, model: { metrics: { created: 1 } } });
    send({ kind: 'studio-play' });
    await vi.runAllTimersAsync();
    expect(state()).toMatchObject({
      status: 'completed',
      model: { metrics: { created: 1, completed: 1 } },
    });
    send({ kind: 'studio-reset' });
    expect(state()).toEqual(initial);
    expect(value.project.scenes).toEqual([]);
  });

  it('drains queued paused experiments across a sliced native boundary and stops at the last edit', async () => {
    const value = capture([], 0);
    value.model = createBasicModel({ particles: 800, processingSeconds: 0.01 });
    value.project.exploreControls = [rateControl];
    const nodeId = bindChart(value).nodeId;
    send({ kind: 'studio-start', capture: value });
    for (const value of [0, 180_000]) {
      send({
        kind: 'studio-input',
        intent: { kind: 'explore-set', controlId: rateControl.id, value },
      });
    }
    expect(state()).toMatchObject({ status: 'paused', model: { metrics: { created: 0 } } });
    send({
      kind: 'studio-activation-command',
      requestId: 'chart',
      intent: { kind: 'chart-activate', nodeId },
    });
    expect(messages.at(-1)).toEqual({
      kind: 'studio-activation-result',
      requestId: 'chart',
      tick: 4,
    });
    await vi.runAllTimersAsync();
    expect(state()).toMatchObject({
      status: 'paused',
      tick: 3,
      pendingInputs: 1,
      model: { timeSeconds: 0.001, metrics: { created: 800 } },
      inputs: [{ intent: { kind: 'explore-set' } }, { intent: { kind: 'explore-set' } }],
      explore: {
        values: { [rateControl.id]: 180_000 },
        changes: [
          { tick: 0, value: 0 },
          { tick: 3, value: 180_000 },
        ],
      },
    });
    send({ kind: 'studio-play' });
    await vi.runAllTimersAsync();
    expect(state().inputs.at(-1)).toMatchObject({
      tick: 4,
      intent: { kind: 'chart-activate', nodeId },
    });
  });

  it('keeps Stage and Chart activations paused while Explore applies a model edit', async () => {
    const config = exploreCapture();
    const chart = { kind: 'chart-activate', nodeId: bindChart(config).nodeId } as const;
    const stage = { kind: 'sprite-activate', spriteId: 'shortcut', input: 'keyboard' } as const;
    config.project.markers!.push({ ...normal(5), id: 'detail', name: 'Detail' });
    config.project.cast = [
      {
        id: 'button',
        name: 'Detail shortcut',
        content: { kind: 'button', text: 'Detail', action: { kind: 'goto', markerId: 'detail' } },
      },
    ];
    config.project.sprites = [
      {
        id: stage.spriteId,
        castId: 'button',
        name: 'Detail shortcut',
        opacity: 1,
        transform: { xPx: 0, yPx: 0, widthPx: 32, heightPx: 32, rotationRad: 0 },
      },
    ];
    const edit = { kind: 'explore-set', controlId: edgeControl.id, value: false } as const;
    send({ kind: 'studio-start', capture: config });
    const initial = state();
    send({ kind: 'studio-play' });
    await vi.advanceTimersByTimeAsync(1);
    send({ kind: 'studio-pause' });
    const paused = state();

    send({ kind: 'studio-activation-command', requestId: 'stage', intent: stage });
    send({ kind: 'studio-activation-command', requestId: 'chart', intent: chart });
    send({ kind: 'studio-explore-command', requestId: 'explore', intent: edit });
    expect(messages.filter(({ kind }) => kind.endsWith('-result'))).toEqual([
      { kind: 'studio-activation-result', requestId: 'stage', tick: 1 },
      { kind: 'studio-activation-result', requestId: 'chart', tick: 1 },
      { kind: 'studio-explore-result', requestId: 'explore', tick: 3 },
    ]);
    const edited = state();
    expect(edited).toMatchObject({
      status: 'paused',
      tick: 3,
      score: { ...paused.score, nextBoundaryTick: paused.score.nextBoundaryTick! + 3 },
      trace: paused.trace,
      pendingInputs: 2,
      inputs: [{ tick: 3, sequence: 1, intent: edit }],
      explore: { edgeEnabled: { preferred: false } },
    });

    send({ kind: 'studio-replay', requestId: 'replay' });
    await vi.runAllTimersAsync();
    expect(messages.at(-1)).toEqual({
      kind: 'studio-replay-result',
      requestId: 'replay',
      verification: { version: 1, tick: 3, commandCount: 5, inputCount: 1 },
    });
    expect(state()).toEqual(edited);

    send({ kind: 'studio-play' });
    await vi.runAllTimersAsync();
    expect(state().inputs).toEqual([
      { tick: 3, sequence: 1, intent: edit },
      { tick: 4, sequence: 2, intent: stage },
      {
        tick: 4,
        sequence: 3,
        intent: chart,
        chartActivation: {
          nodeId: chart.nodeId,
          bindingId: 'checkout-activation',
          markerId: 'rush',
        },
      },
    ]);
    expect(state().trace.filter(({ tick }) => tick === 4)).toMatchObject([
      { kind: 'spriteActivation', outcome: 'handled', spriteId: stage.spriteId },
      { kind: 'arrival', position: normal(5), markerId: 'detail' },
      { kind: 'arrival', position: rush(4), markerId: 'rush' },
    ]);
    send({ kind: 'studio-reset' });
    expect(state()).toEqual(initial);
  });

  it('keeps Chart activation queued in a paused scrub preview while applying an experiment', async () => {
    const value = exploreCapture();
    const binding = bindChart(value);
    send({ kind: 'studio-start', capture: value });
    send({ kind: 'studio-preview', position: normal(5) });
    send({ kind: 'studio-input', intent: { kind: 'chart-activate', nodeId: binding.nodeId } });
    send({
      kind: 'studio-input',
      intent: { kind: 'explore-set', controlId: edgeControl.id, value: false },
    });
    expect(state()).toMatchObject({
      status: 'paused',
      pendingInputs: 1,
      preview: { position: normal(5) },
      score: { position: normal(0) },
      inputs: [{ intent: { kind: 'explore-set' } }],
    });
    send({ kind: 'studio-leave-preview' });
    send({ kind: 'studio-play' });
    await vi.runAllTimersAsync();
    expect(state().inputs).toMatchObject([
      { tick: 0, intent: { kind: 'explore-set' } },
      { tick: 1, intent: { kind: 'chart-activate' } },
    ]);
  });

  it('starts paused, keeps model and Score frozen during preview, and queues Chart activation for Play', async () => {
    const value = capture();
    const binding = bindChart(value);
    send({ kind: 'studio-start', capture: value });
    const initial = state();
    await vi.advanceTimersByTimeAsync(500);
    expect(state()).toEqual(initial);
    expect(initial).toMatchObject({ status: 'paused', trace: [], score: { started: false } });

    send({ kind: 'studio-play' });
    await vi.advanceTimersByTimeAsync(1);
    send({ kind: 'studio-pause' });
    const paused = state();
    expect(paused).toMatchObject({
      status: 'paused',
      tick: 0,
      score: { position: normal(0), started: true },
    });
    send({ kind: 'studio-preview', position: rush(8) });
    expect(state().preview?.position).toEqual(rush(8));
    expect(state().score).toEqual(paused.score);
    expect(state().model).toEqual(paused.model);
    expect(state().trace).toEqual(paused.trace);
    const intent = { kind: 'chart-activate', nodeId: binding.nodeId } as const;
    send({ kind: 'studio-input', intent });
    await vi.advanceTimersByTimeAsync(500);
    expect(state().pendingInputs).toBe(1);
    expect(state().inputs).toEqual([]);
    send({ kind: 'studio-leave-preview' });
    expect(state()).toEqual({ ...paused, pendingInputs: 1 });
    send({ kind: 'studio-play' });
    await vi.runAllTimersAsync();
    expect(state().status).toBe('completed');
    expect(state().trace).toContainEqual(
      expect.objectContaining({
        tick: paused.tick + 1,
        position: rush(4),
        kind: 'arrival',
        via: 'goto',
        chartActivation: { nodeId: binding.nodeId, bindingId: binding.id },
      }),
    );
    expect(state().inputs).toEqual([
      {
        tick: paused.tick + 1,
        sequence: 1,
        intent,
        chartActivation: { nodeId: binding.nodeId, bindingId: binding.id, markerId: 'rush' },
      },
    ]);
    send({ kind: 'studio-reset' });
    expect(state()).toEqual(initial);
  });

  it('preserves ordered queue crossings, Hold and exact native results at Play and MAX', async () => {
    const value = capture([
      cueAtNormal(0),
      {
        ...rush(4),
        id: 'arm-quiet',
        action: { kind: 'wait', signal: 'quiet', markerId: 'normal' },
      },
    ]);
    value.model.retention = { events: 0 };
    value.queueSignals = queueSignals;
    const results = [];
    for (const speed of [1, 100, 'max'] as const) {
      send({ kind: 'studio-start', capture: { ...value, options: { ...value.options, speed } } });
      send({ kind: 'studio-input', intent: { kind: 'hold' } });
      send({ kind: 'studio-play' });
      await vi.runAllTimersAsync();
      results.push(state());
    }
    expect(messages.some(({ kind }) => kind === 'error')).toBe(false);
    expect(results[0]).toEqual(results[1]);
    expect(results[0]).toEqual(results[2]);
    const final = results[0];
    expect(final).toMatchObject({
      status: 'completed',
      tick: 600,
      score: { held: true, position: normal(0) },
    });
    expect(final.trace.filter((row) => row.kind === 'signal')).toMatchObject([
      { tick: 201, kind: 'signal', signal: 'busy', outcome: 'matched' },
      { tick: 291, kind: 'signal', signal: 'quiet', outcome: 'matched' },
    ]);

    const native = new SimulationEngine(value.model, value.options);
    native.advance(value.options.durationSeconds);
    expect(final.model).toEqual(native.state());
  });

  it('cancels a replay when a new live command arrives and leaves the original owner usable', async () => {
    send({ kind: 'studio-start', capture: capture() });
    send({ kind: 'studio-reset' });
    send({ kind: 'studio-play' });
    await vi.advanceTimersByTimeAsync(1);
    send({ kind: 'studio-pause' });
    const before = state();
    send({ kind: 'studio-replay', requestId: 'original' });
    send({ kind: 'studio-replay', requestId: 'contender' });
    expect(messages.at(-1)).toMatchObject({
      kind: 'studio-replay-result',
      requestId: 'contender',
      error: { status: 409 },
    });
    send({ kind: 'studio-input', intent: { kind: 'hold' } });
    expect(messages).toContainEqual({
      kind: 'studio-replay-result',
      requestId: 'original',
      error: { status: 409, message: 'The Studio run changed while replay was being verified.' },
    });
    await vi.runAllTimersAsync();
    expect(state()).toEqual({ ...before, pendingInputs: 1 });
    send({ kind: 'studio-replay', requestId: 'after-change' });
    await vi.runAllTimersAsync();
    expect(messages.at(-1)).toMatchObject({
      kind: 'studio-replay-result',
      requestId: 'after-change',
      verification: { version: 1, tick: before.tick, inputCount: 0 },
    });
    expect(messages.at(-2)).toMatchObject({ kind: 'studio-state', resetRevision: 1 });
    expect(state()).toEqual({ ...before, pendingInputs: 1 });
    send({ kind: 'studio-play' });
    await vi.runAllTimersAsync();
    expect(state().inputs).toEqual([
      { tick: before.tick + 1, sequence: 1, intent: { kind: 'hold' } },
    ]);
  });

  it('rejects malformed queue thresholds before replacing the current capture', async () => {
    const value = capture();
    send({ kind: 'studio-start', capture: value });
    send({
      kind: 'studio-start',
      capture: { ...value, queueSignals: { ...queueSignals, upper: 1 } },
    });
    expect(messages.at(-1)).toMatchObject({
      kind: 'error',
      message: expect.stringContaining('thresholds'),
    });
    send({ kind: 'studio-play' });
    await vi.runAllTimersAsync();
    expect(state()).toMatchObject({ status: 'completed', model: { metrics: { completed: 4 } } });
  });
});
