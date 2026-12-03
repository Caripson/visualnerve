import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SimulationEngine } from '../src/simulation/engine';
import { createBasicModel } from '../src/simulation/examples';
import type {
  StudioRunCapture,
  StudioWorkerCommand,
  StudioWorkerUpdate,
} from '../src/simulation/protocol';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import { emptyStudioProject, type StudioChartBinding } from '../src/studio/document';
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

describe('Studio worker boundary adapter', () => {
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
      inputs: [{ tick: 77, sequence: 1, intent: { kind: 'goto', markerId: 'rush' } }],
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
      tick: 75,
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
        tick: 76,
        position: rush(4),
        kind: 'arrival',
        via: 'goto',
        chartActivation: { nodeId: binding.nodeId, bindingId: binding.id },
      }),
    );
    expect(state().inputs).toEqual([
      {
        tick: 76,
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
