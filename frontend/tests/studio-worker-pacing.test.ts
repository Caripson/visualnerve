// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import { createBasicModel } from '../src/simulation/examples';
import type {
  StudioRunCapture,
  StudioInputResult,
  StudioRunState,
  StudioWorkerCommand,
  StudioWorkerUpdate,
} from '../src/simulation/protocol';
import { emptyStudioProject } from '../src/studio/document';
import { studioScoreTicksPerSecond } from '../src/studio/score-runtime';

type Timer = { id: number; due: number; callback: () => void };
type Publication = { at: number; state: StudioRunState };

// Separate wall time from timer delivery so the same worker can experience delayed callbacks.
async function workerClock() {
  let now = 0;
  let lastId = 0;
  let pending: Timer | undefined;
  const states: Publication[] = [];
  const replies: StudioInputResult[] = [];
  const errors: string[] = [];
  const scope = {
    onmessage: undefined as ((event: MessageEvent<StudioWorkerCommand>) => void) | undefined,
    postMessage(update: StudioWorkerUpdate) {
      if (update.kind === 'error') errors.push(update.message);
      if ('requestId' in update && update.kind !== 'studio-replay-progress') replies.push(update);
      if (update.kind === 'studio-state')
        states.push({ at: now, state: structuredClone(update.state) });
    },
  };
  vi.resetModules();
  vi.stubGlobal('self', scope);
  await import('../src/simulation/worker');
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.stubGlobal('setTimeout', (callback: () => void, delay = 0) => {
    if (pending) throw new Error('The worker left a timer scheduled.');
    const timer = { id: ++lastId, due: now + delay, callback };
    pending = timer;
    return timer.id;
  });
  vi.stubGlobal('clearTimeout', (id: number) => {
    if (pending?.id === id) pending = undefined;
  });
  return {
    send(data: StudioWorkerCommand) {
      scope.onmessage!({ data } as MessageEvent<StudioWorkerCommand>);
    },
    advanceBy(milliseconds: number, lateness = 0) {
      const end = now + milliseconds;
      let sameTimeDeliveries = 0;
      while (pending) {
        const timer = pending;
        const arrival = Math.max(now, timer.due + lateness);
        if (arrival > end) break;
        sameTimeDeliveries = arrival === now ? sameTimeDeliveries + 1 : 0;
        if (sameTimeDeliveries > 100) throw new Error('The worker did not yield to the clock.');
        now = arrival;
        pending = undefined;
        timer.callback();
      }
      now = end;
      expect(errors).toEqual([]);
    },
    deliverOneAfter(milliseconds: number) {
      if (!pending) throw new Error('The worker did not schedule its next tick.');
      const timer = pending;
      pending = undefined;
      now = Math.max(now + milliseconds, timer.due);
      timer.callback();
      expect(errors).toEqual([]);
    },
    states,
    replies,
    state() {
      const published = states.at(-1);
      if (!published) throw new Error('The worker did not publish Studio state.');
      return published.state;
    },
  };
}

function capture(durationSeconds = 8): StudioRunCapture {
  const project = emptyStudioProject();
  project.scenes = [{ id: 'preview', name: 'Preview', frameCount: 241 }];
  return {
    project,
    model: createBasicModel({ particles: 12, processingSeconds: 0.137 }),
    options: { durationSeconds, seed: 42, runId: 'studio-pacing' },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.resetModules();
});

it('publishes the visible Score frames of a default-speed Studio run at its authored cadence', async () => {
  const worker = await workerClock();
  worker.send({ kind: 'studio-start', capture: capture() });
  worker.send({ kind: 'studio-play' });
  worker.advanceBy(1_000);

  const active = worker.states.filter(({ state }) => state.score.started);
  for (const { at, state } of active)
    expect(Math.abs(state.tick - (at * studioScoreTicksPerSecond) / 1_000)).toBeLessThanOrEqual(1);
  const frames = new Set(active.map(({ state }) => state.score.position.frame));
  expect(frames.size).toBeGreaterThanOrEqual(29);
  expect(active.length).toBeLessThanOrEqual(31);
  expect(worker.state().score.position.frame).toBeGreaterThanOrEqual(28);
  expect(worker.state().tick).toBeGreaterThanOrEqual(2_900);
  expect(worker.state().tick).toBeLessThanOrEqual(studioScoreTicksPerSecond);
});

it('uses late timer delivery to advance towards wall time without retiming the seeded model or cues', async () => {
  const worker = await workerClock();
  const run = capture(2);
  run.project.markers = [{ id: 'jump', name: 'Jump', sceneId: 'preview', frame: 15 }];
  run.project.cues = [
    { id: 'jump-cue', sceneId: 'preview', frame: 9, action: { kind: 'goto', markerId: 'jump' } },
  ];
  worker.send({ kind: 'studio-start', capture: run });
  worker.send({ kind: 'studio-play' });
  worker.advanceBy(2_100);
  const expected = worker.state();
  expect(expected).toMatchObject({
    status: 'completed',
    model: { metrics: { completed: 12 } },
  });
  expect(expected.trace).toContainEqual(
    expect.objectContaining({
      kind: 'arrival',
      tick: 900,
      position: { frame: 15, sceneId: 'preview' },
    }),
  );

  worker.send({ kind: 'studio-start', capture: run });
  worker.send({ kind: 'studio-play' });
  worker.deliverOneAfter(41);
  expect(worker.state().tick).toBe(123);
  worker.advanceBy(959, 30);
  expect(worker.state().tick).toBeGreaterThanOrEqual(2_700);
  expect(worker.state().tick).toBeLessThanOrEqual(studioScoreTicksPerSecond);
  worker.advanceBy(1_100, 30);
  expect(worker.state()).toEqual(expected);
});

it('keeps animated speed and accelerated playback on the same logical timeline', async () => {
  const worker = await workerClock();
  const run = capture(2);
  worker.send({ kind: 'studio-start', capture: run });
  worker.send({ kind: 'studio-play' });
  worker.advanceBy(2_100);
  const normal = worker.state();
  expect(normal.status).toBe('completed');

  worker.send({
    kind: 'studio-start',
    capture: { ...run, options: { ...run.options, speed: 10 } },
  });
  worker.send({ kind: 'studio-play' });
  worker.advanceBy(102);
  expect(worker.state().score.position.frame).toBe(30);
  worker.advanceBy(150);
  expect(worker.state()).toEqual(normal);

  worker.send({
    kind: 'studio-start',
    capture: { ...run, options: { ...run.options, animated: false } },
  });
  worker.send({ kind: 'studio-play' });
  worker.advanceBy(0);
  expect(worker.state()).toEqual(normal);
});

it('leaves time spent paused or scrubbing outside the resumed run clock', async () => {
  const worker = await workerClock();
  worker.send({ kind: 'studio-start', capture: capture() });
  worker.send({ kind: 'studio-play' });
  worker.advanceBy(250);
  worker.send({ kind: 'studio-pause' });
  const paused = worker.state();
  expect(paused.status).toBe('paused');
  worker.advanceBy(2_000);
  expect(worker.state()).toEqual(paused);

  worker.send({ kind: 'studio-preview', position: { sceneId: 'preview', frame: 125 } });
  worker.advanceBy(2_000);
  expect(worker.state()).toEqual({
    ...paused,
    preview: {
      position: { sceneId: 'preview', frame: 125 },
      activeSpriteIds: [],
      activeSpanIds: [],
    },
  });
  worker.send({ kind: 'studio-leave-preview' });
  expect(worker.state()).toEqual(paused);

  worker.send({ kind: 'studio-play' });
  worker.advanceBy(150);
  const resumed = worker.state();
  expect(resumed.status).toBe('running');
  expect(resumed.tick - paused.tick).toBeGreaterThanOrEqual(350);
  expect(resumed.tick - paused.tick).toBeLessThanOrEqual(450);
  expect(resumed.score.position.frame - paused.score.position.frame).toBeGreaterThanOrEqual(3);
});

it.each([{ kind: 'studio-play' }, { kind: 'studio-explain-marker', pause: false }] as const)(
  'starts the wall clock for $kind during sliced paused experiment edits',
  async (command) => {
    const worker = await workerClock();
    const run = capture();
    const controlId = 'c374dc91-a820-45e0-9468-78bc4e78fc19';
    run.model = createBasicModel({ particles: 1_200, processingSeconds: 0.137 });
    run.project.exploreControls = [
      {
        id: controlId,
        label: 'Arrival rate',
        help: '',
        unit: 'items per hour',
        target: { kind: 'source-rate', nodeId: 'source' },
        input: { kind: 'number', initial: 90_000, min: 0, max: 180_000, step: 90_000 },
      },
    ];
    worker.send({ kind: 'studio-start', capture: run });
    worker.send({
      kind: 'studio-explore-command',
      requestId: 'disable-arrivals',
      intent: { kind: 'explore-set', controlId, value: 0 },
    });
    worker.send({
      kind: 'studio-explore-command',
      requestId: 'restore-arrivals',
      intent: { kind: 'explore-set', controlId, value: 180_000 },
    });
    expect(worker.replies).toEqual([
      { kind: 'studio-explore-result', requestId: 'disable-arrivals', tick: 0 },
      { kind: 'studio-explore-result', requestId: 'restore-arrivals', tick: 3 },
    ]);
    // The pending native slice has not yet advanced the published paused state.
    expect(worker.state()).toMatchObject({ status: 'paused', model: { metrics: { created: 0 } } });

    worker.send(command);
    worker.advanceBy(0);
    expect(worker.state()).toMatchObject({
      status: 'running',
      tick: 3,
      model: { metrics: { created: 1_200 } },
      explore: {
        values: { [controlId]: 180_000 },
        pendingValues: {},
        changes: [
          { tick: 0, value: 0 },
          { tick: 3, value: 180_000 },
        ],
      },
    });
    worker.advanceBy(150);
    expect(worker.state().tick).toBeGreaterThanOrEqual(350);
    expect(worker.state().tick).toBeLessThanOrEqual(453);
  },
);

it('resumes progress after a hidden-tab-sized gap without draining the elapsed gap on wake', async () => {
  const worker = await workerClock();
  worker.send({ kind: 'studio-start', capture: capture() });
  worker.send({ kind: 'studio-play' });
  for (let frame = 0; frame < 4; frame++) worker.deliverOneAfter(34);
  const before = worker.state().tick;
  worker.deliverOneAfter(60_000);
  const awake = worker.state().tick;
  expect(awake).toBeGreaterThan(before);
  expect(awake - before).toBeLessThanOrEqual(studioScoreTicksPerSecond / 10);
  expect(worker.state().status).toBe('running');

  const publicationsOnWake = worker.states.length;
  worker.advanceBy(200);
  const progressed = worker.state();
  expect(worker.states.length - publicationsOnWake).toBeLessThanOrEqual(7);
  expect(progressed.status).toBe('running');
  expect(progressed.tick - awake).toBeGreaterThanOrEqual(500);
  expect(progressed.tick - awake).toBeLessThanOrEqual(650);
});

it('changes monitor speed mid-frame without jumping the clock or retiming the captured run', async () => {
  const worker = await workerClock();
  const run = capture(3);
  worker.send({ kind: 'studio-start', capture: run });
  worker.send({ kind: 'studio-monitor-rate', rate: 0.5 });
  worker.send({ kind: 'studio-play' });
  worker.advanceBy(1_015);
  expect(worker.state().tick).toBeGreaterThanOrEqual(1_450);
  expect(worker.state().tick).toBeLessThanOrEqual(1_522);
  worker.send({ kind: 'studio-monitor-rate', rate: 1.5 });
  worker.advanceBy(985);
  // 1015ms at half speed and 985ms at 1.5x are 1.985s of model time.
  const at = worker.states.at(-1)!.at;
  expect(worker.state().tick).toBe(Math.floor((1015 * 0.5 + (at - 1015) * 1.5) * 3));
  worker.advanceBy(800);
  const completed = worker.state();
  expect(completed.status).toBe('completed');
  worker.send({ kind: 'studio-start', capture: run });
  worker.send({ kind: 'studio-play' });
  worker.advanceBy(1_000);
  expect(worker.state().tick).toBeGreaterThanOrEqual(2_900);
  expect(worker.state().tick).toBeLessThanOrEqual(3_000);
  worker.advanceBy(2_100);
  expect(worker.state()).toEqual(completed);
});
