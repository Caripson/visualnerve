import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { World } from 'planck';
import { blankGraph } from '../src/model/types';
import { SimulationEngine } from '../src/simulation/engine';
import { createBasicModel } from '../src/simulation/examples';
import type { StudioRunCapture, StudioRunState } from '../src/simulation/protocol';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import { StudioBehaviorRuntime } from '../src/studio/behavior-runtime';
import { emptyStudioProject, validateStudioGraph } from '../src/studio/document';
import {
  studioPhysicsBodyLimit,
  studioPhysicsStepTicks,
  type StudioPhysicsCommand,
} from '../src/studio/physics-definition';
import { StudioPhysicsRuntime } from '../src/studio/physics-runtime';
import {
  studioScoreFrameTicks,
  studioScoreLimits,
  studioScoreTicksPerSecond,
} from '../src/studio/score-runtime';
import {
  createPhysicsLoad,
  physicsLoadId as id,
  physicsLoadMaxCircles as maxCircles,
  physicsLoadObstacleCount as obstacleCount,
} from './physics-load';

const seed = 42;
const physicsSeconds = 20;
const repetitions = 5;
const lifecycleCycles = 100;
const soakSeconds = 30 * 60;
const ticks = (seconds: number) => seconds * studioScoreTicksPerSecond;
const round = (number: number) => Number(number.toFixed(3));

function capture(circles: number, durationSeconds: number, loop = false): StudioRunCapture {
  const project = emptyStudioProject();
  const sceneId = id(2);
  project.scenes = [{ id: sceneId, name: 'Runtime timing', frameCount: 60 }];
  project.physics = { id: id(1), pixelsPerMetre: 100, gravityMps2: 9.81 };
  project.bodies = createPhysicsLoad(circles, seed);
  const behaviorSources: StudioRunCapture['behaviorSources'] = [];
  if (loop) {
    const markerId = id(3);
    const definitionId = id(5);
    project.markers = [{ id: markerId, name: 'Loop start', sceneId, frame: 0 }];
    project.cues = [{ id: id(4), sceneId, frame: 30, action: { kind: 'loop', markerId } }];
    behaviorSources.push({
      id: definitionId,
      version: 4,
      name: 'Count Score visits',
      source: 'property visits as number = 0\non frameEntered\n  set visits to visits + 1\nend',
    });
    project.frameBehaviors = [
      { id: id(6), definitionId, sceneId, frame: 0, enabled: true, parameters: {} },
    ];
  }
  const model = createBasicModel({ capacity: 2, processingSeconds: 0.4 });
  const source = model.nodes[0];
  assert(source.type === 'source');
  source.source = {
    particleTypeId: source.source.particleTypeId,
    ratePerHour: 3600,
    distribution: 'regular',
  };
  return {
    project,
    model,
    options: { durationSeconds, seed, runId: 'studio-runtime-baseline' },
    behaviorSources,
  };
}

function addContactBehaviors(config: StudioRunCapture) {
  const { project } = config;
  const castId = id(7);
  const definitionId = id(8);
  // Keep the sprites active through the entire fixed physics horizon.
  project.scenes[0].frameCount = ticks(physicsSeconds) / studioScoreFrameTicks + 1;
  project.cast = [{ id: castId, name: 'Ball', content: { kind: 'shape', shape: 'ellipse' } }];
  project.sprites = project
    .bodies!.filter(({ type }) => type === 'dynamic')
    .map(({ id: bodyId }, index) => ({
      id: id(3000 + index),
      castId,
      bodyId,
      name: `Ball ${index + 1}`,
      opacity: 1,
      transform: { xPx: 0, yPx: 0, widthPx: 50, heightPx: 50, rotationRad: 0 },
    }));
  project.behaviorInstances = project.sprites.map(({ id: spriteId }, index) => ({
    id: id(4000 + index),
    spriteId,
    definitionId,
    enabled: true,
    parameters: {},
  }));
  config.behaviorSources = [
    {
      id: definitionId,
      version: 4,
      name: 'Count collisions',
      source: 'property hits as number = 0\non spriteContactBegin\n  set hits to hits + 1\nend',
    },
  ];
}

class StepTimings {
  steps = 0;
  contactRows = 0;
  solverMs = 0;
  physicsMs = 0;
  solverSamples: number[] = [];
  contactDispatchSamples: number[] = [];

  constructor(readonly sampleSteps: boolean) {}
}

let timing: StepTimings | undefined;

/** Time the normal adapter, including contact normalization, without changing its inputs. */
class TimedPhysics extends StudioPhysicsRuntime {
  override step(tick: number, commands?: readonly StudioPhysicsCommand[]) {
    const start = performance.now();
    const contacts = super.step(tick, commands);
    if (timing) {
      timing.physicsMs += performance.now() - start;
      timing.steps++;
      timing.contactRows += contacts.length;
    }
    return contacts;
  }
}

function p95(samples: readonly number[]) {
  const ordered = [...samples].sort((a, b) => a - b);
  return round(ordered[Math.ceil(0.95 * ordered.length) - 1]);
}

function advance(run: StudioWorkerRun, through: number, slices?: number[]) {
  let reached: boolean;
  do {
    const start = slices ? performance.now() : 0;
    reached = run.advance(through);
    slices?.push(performance.now() - start);
  } while (!reached);
  if (run.tick !== through) assert.equal(run.tick, through, run.state().message);
}

function memory() {
  globalThis.gc?.();
  const { heapUsed, rss } = process.memoryUsage();
  return { heapBytes: heapUsed, rssBytes: rss };
}

function fingerprint(state: StudioRunState) {
  return createHash('sha256').update(JSON.stringify(state)).digest('hex');
}

function fixedSteps(seconds: number, measured: StepTimings, state: StudioRunState) {
  assert.equal(state.physics?.stepTicks, studioPhysicsStepTicks);
  assert.equal(state.physics.tick, ticks(seconds));
  assert.equal(measured.steps, ticks(seconds) / studioPhysicsStepTicks);
}

function physicsSample(config: StudioRunCapture) {
  const run = new StudioWorkerRun(config, TimedPhysics);
  timing = new StepTimings(true);
  try {
    run.play();
    const schedulerSlices: number[] = [];
    const start = performance.now();
    advance(run, ticks(physicsSeconds), schedulerSlices);
    const workerMs = performance.now() - start;
    const state = run.state();
    fixedSteps(physicsSeconds, timing, state);
    assert.equal(state.status, 'completed');
    assert(timing.contactRows > 0);
    if (config.project.behaviorInstances?.length) {
      assert(timing.contactDispatchSamples.length > 0);
      assert(
        state.behaviors?.trace.some(
          ({ event, outcome }) => event.kind === 'spriteContactBegin' && outcome === 'handled',
        ),
      );
    }
    return {
      schedulerSlices: schedulerSlices.length,
      workerP95SliceMs: p95(schedulerSlices),
      workerAdvanceMs: round(workerMs),
      solverMs: round(timing.solverMs),
      solverP95StepMs: p95(timing.solverSamples),
      physicsAdapterMs: round(timing.physicsMs - timing.solverMs),
      workerOutsidePhysicsMs: round(workerMs - timing.physicsMs),
      contactDispatchBatches: timing.contactDispatchSamples.length,
      contactDispatchMs: round(timing.contactDispatchSamples.reduce((sum, time) => sum + time, 0)),
      contactDispatchP95BatchMs: timing.contactDispatchSamples.length
        ? p95(timing.contactDispatchSamples)
        : null,
      contactRows: timing.contactRows,
      finalPhysicsSha256: createHash('sha256').update(JSON.stringify(state.physics)).digest('hex'),
      finalStateSha256: fingerprint(state),
    };
  } finally {
    timing = undefined;
    run.dispose();
  }
}

function physicsCurve(circles: number, withContactBehaviors = false) {
  const config = capture(circles, physicsSeconds);
  if (withContactBehaviors) addContactBehaviors(config);
  const graph = blankGraph('Runtime load');
  graph.diagram.settings.studio = config.project;
  if (config.behaviorSources?.length)
    graph.diagram.settings.behaviors = { definitions: config.behaviorSources, bindings: [] };
  validateStudioGraph(graph);
  physicsSample(config);
  const samples = Array.from({ length: repetitions }, () => physicsSample(config));
  assert.equal(new Set(samples.map((sample) => sample.finalStateSha256)).size, 1);
  return { circles, staticObstacles: obstacleCount, totalBodies: circles + obstacleCount, samples };
}

function rejectPhysicsLoad(circles: number) {
  const config = capture(circles, physicsSeconds);
  const graph = blankGraph('Over the physics body limit');
  graph.diagram.settings.studio = config.project;
  assert.throws(() => validateStudioGraph(graph), { status: 413, code: 'STUDIO_LIMIT' });
  assert.throws(() => new StudioWorkerRun(config, StudioPhysicsRuntime), {
    name: 'RangeError',
    message: `A Studio physics run supports up to ${studioPhysicsBodyLimit} bodies.`,
  });
  return { circles, totalBodies: circles + obstacleCount, documentStatus: 413 };
}

function lifecycle() {
  const config = capture(10, 5, true);
  const initialRun = new StudioWorkerRun(config, StudioPhysicsRuntime);
  const initial = initialRun.state();
  initialRun.dispose();
  const samples = [];
  const heap = [{ cycles: 0, ...memory() }];
  let expectedPause: StudioRunState | undefined;
  for (let cycle = 1; cycle <= lifecycleCycles; cycle++) {
    const start = performance.now();
    const run = new StudioWorkerRun(config, StudioPhysicsRuntime);
    try {
      run.play();
      run.input({
        kind: 'physics-command',
        command: { kind: 'force-start', bodyId: id(1003), forceId: id(7), x: 2, y: 1 },
      });
      advance(run, ticks(1.5));
      assert.equal(run.state().physics?.heldForces.length, 1);
      run.pause();
      const paused = run.state();
      assert.equal(paused.status, 'paused');
      assert.equal(paused.physics?.heldForces.length, 0);
      assert.equal(paused.pendingInputs, 1);
      assert(paused.physics?.contacts.some(({ kind }) => kind === 'begin'));
      expectedPause ??= paused;
      assert.deepEqual(paused, expectedPause);
      run.advance(ticks(2));
      assert.equal(run.tick, paused.tick);
      run.reset();
      assert.deepEqual(run.state(), initial);
    } finally {
      run.dispose();
    }
    samples.push(performance.now() - start);
    if (cycle % 20 === 0) heap.push({ cycles: cycle, ...memory() });
  }
  return { cycles: lifecycleCycles, cycleP95Ms: p95(samples), heap };
}

function soakCheckpoint(run: StudioWorkerRun, second: number, measured: StepTimings) {
  const state = run.state();
  assert.equal(state.status, second === soakSeconds ? 'completed' : 'paused');
  assert.equal(state.pendingInputs, 0);
  assert.equal(state.physics?.bodies.length, studioPhysicsBodyLimit);
  fixedSteps(second, measured, state);
  assert(state.trace.length <= studioScoreLimits.traceRows);
  assert((state.behaviors?.trace.length ?? 0) <= 1024);
  assert(state.physics.contacts.length <= 512);
  assert(state.physics.commands.length <= 512);
  return {
    logicalSeconds: second,
    modelEventsRetained: state.model.retained.events,
    modelEventsDropped: state.model.retained.droppedEvents,
    scoreArrivals: state.score.arrivalOrdinal,
    scoreTraceRows: state.trace.length,
    behaviorTraceRows: state.behaviors?.trace.length,
    behaviorVisits: state.behaviors?.instanceProperties[0]?.values.visits,
    physicsContactRows: state.physics.contacts.length,
    physicsCommandRows: state.physics.commands.length,
    pendingInputs: state.pendingInputs,
  };
}

function verifySoakResult(run: StudioWorkerRun, config: StudioRunCapture) {
  const final = run.state();
  assert.equal(final.status, 'completed');
  assert(final.score.arrivalOrdinal > studioScoreLimits.traceRows);
  assert(Number(final.behaviors?.instanceProperties[0]?.values.visits) > 1024);
  assert(final.model.retained.droppedEvents > 0);
  const native = new SimulationEngine(config.model, config.options);
  while (!native.advance(soakSeconds)) {}
  const state = native.state();
  assert.equal(final.model.timeSeconds, state.timeSeconds);
  assert.deepEqual(final.model.metrics, state.metrics);
  assert.deepEqual(final.model.nodes, state.nodes);
  assert.deepEqual(final.model.particleTypes, state.particleTypes);
  assert.deepEqual(final.model.events, state.events);
  return fingerprint(final);
}

function soak() {
  const config = capture(maxCircles, soakSeconds, true);
  const run = new StudioWorkerRun(config, TimedPhysics);
  const initial = run.state();
  const baseline = memory();
  timing = new StepTimings(false);
  const measured = timing;
  const checkpoints = [];
  let workerAdvanceMs = 0;
  const start = performance.now();
  try {
    run.play();
    for (let second = 15; second <= soakSeconds; second += 15) {
      run.input({
        kind: 'physics-command',
        command: {
          kind: 'impulse',
          bodyId: id(1003 + ((second / 15) % maxCircles)),
          x: second % 30 ? -0.35 : 0.35,
          y: 1.8,
        },
      });
      const advanceStart = performance.now();
      advance(run, ticks(second));
      workerAdvanceMs += performance.now() - advanceStart;
      if (second % (5 * 60) !== 0) continue;

      if (second < soakSeconds) run.pause();
      checkpoints.push({
        ...soakCheckpoint(run, second, measured),
        ...memory(),
      });
      if (second < soakSeconds) {
        run.advance(ticks(second + 1));
        assert.equal(run.tick, ticks(second));
        run.play();
      }
    }
    const wallMs = round(performance.now() - start);
    const finalStateSha256 = verifySoakResult(run, config);
    run.reset();
    assert.deepEqual(run.state(), initial);
    return {
      baseline,
      checkpoints,
      logicalSeconds: soakSeconds,
      wallMs,
      workerAdvanceMs: round(workerAdvanceMs),
      solverMs: round(measured.solverMs),
      physicsAdapterMs: round(measured.physicsMs - measured.solverMs),
      workerOutsidePhysicsMs: round(workerAdvanceMs - measured.physicsMs),
      fixedSteps: measured.steps,
      contactRowsProduced: measured.contactRows,
      afterReset: memory(),
      finalStateSha256,
    };
  } finally {
    timing = undefined;
    run.dispose();
  }
}

export function measureStudioRuntime() {
  const originalStep = World.prototype.step;
  const originalContacts = StudioBehaviorRuntime.prototype.contacts;
  World.prototype.step = function (...args: Parameters<World['step']>) {
    const start = performance.now();
    originalStep.apply(this, args);
    if (!timing) return;
    const elapsed = performance.now() - start;
    timing.solverMs += elapsed;
    if (timing.sampleSteps) timing.solverSamples.push(elapsed);
  };
  StudioBehaviorRuntime.prototype.contacts = function (
    ...args: Parameters<StudioBehaviorRuntime['contacts']>
  ) {
    const start = performance.now();
    const effects = originalContacts.apply(this, args);
    if (timing?.sampleSteps) timing.contactDispatchSamples.push(performance.now() - start);
    return effects;
  };
  try {
    const loads = [10, 32, maxCircles];
    const physics = loads.map((circles) => physicsCurve(circles));
    const physicsWithContactBehaviors = loads.map((circles, index) => {
      const withHandlers = physicsCurve(circles, true);
      for (const sample of withHandlers.samples)
        assert.equal(sample.finalPhysicsSha256, physics[index].samples[0].finalPhysicsSha256);
      return withHandlers;
    });
    const rejected = [maxCircles + 1, 100].map(rejectPhysicsLoad);
    const cycles = lifecycle();
    const endurance = soak();
    return {
      seed,
      physicsLogicalSecondsPerSample: physicsSeconds,
      physicsBodyLimit: studioPhysicsBodyLimit,
      physics,
      physicsWithContactBehaviors,
      rejected,
      lifecycle: cycles,
      soak: { ...endurance, afterDispose: memory() },
    };
  } finally {
    World.prototype.step = originalStep;
    StudioBehaviorRuntime.prototype.contacts = originalContacts;
  }
}
