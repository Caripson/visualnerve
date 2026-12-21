import { expect, it } from 'vitest';
import { compileStudioBehavior } from '../src/behaviors/language';
import type { StudioRunCapture } from '../src/simulation/protocol';
import { createEmptySimulationModel } from '../src/simulation/starter';
import { StudioReplayHistory } from '../src/simulation/studio-replay';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import { StudioBehaviorRuntime } from '../src/studio/behavior-runtime';
import { emptyStudioProject } from '../src/studio/document';

const spriteId = '20cd5e44-b4cb-4a51-8aae-f36145d473c8';

function capture(movie: string, extra: Record<string, string> = {}) {
  const project = emptyStudioProject();
  const binding = (id: string) => ({
    id: 'binding-' + id,
    definitionId: id,
    enabled: true,
    parameters: { recipient: spriteId },
  });
  project.scenes = [{ id: 'scene', name: 'Stage', frameCount: 90 }];
  project.movieBehaviors = [binding('movie')];
  if (extra.editor) project.movieBehaviors.push(binding('editor'));
  if (extra.frame) project.frameBehaviors = [{ ...binding('frame'), sceneId: 'scene', frame: 0 }];
  if (extra.sprite) {
    project.cast = [{ id: 'label', name: 'Label', content: { kind: 'text', text: 'Start' } }];
    project.sprites = [
      {
        id: spriteId,
        castId: 'label',
        name: 'Label',
        opacity: 1,
        transform: { xPx: 0, yPx: 0, widthPx: 40, heightPx: 10, rotationRad: 0 },
      },
    ];
    project.behaviorInstances = [{ ...binding('sprite'), spriteId }];
  }
  return {
    project,
    behaviorSources: Object.entries({ movie, ...extra }).map(([id, source]) => ({
      id,
      name: id,
      source,
      version: 4,
    })),
    model: createEmptySimulationModel(),
    options: { durationSeconds: 2, seed: 1, runId: 'timer-methods' },
  } satisfies StudioRunCapture;
}

it('only delivers the requested callback on the intended movie or sprite', () => {
  const run = new StudioWorkerRun(
    capture(
      `parameter recipient as text
global log as text = ""
on startMovie
  start timer "single" after 1 ms handler "flash"
  start timer "unknown" after 1 ms handler "Flash"
  start timer "default" after 1 ms handler "timer"
  start timer "other" after 1 ms to sprite recipient handler "flash"
  start timer "ordinary" after 1 ms to sprite recipient
end
on timer
  set log to concat(log, event.handler)
end
on timer "flash"
  set log to concat(log, "M")
end`,
      {
        sprite: `global log as text = ""
on spriteTimer "flash"
  set log to concat(log, "S")
end
on spriteTimer "spriteTimer"
  set log to concat(log, event.handler)
end`,
      },
    ),
  );
  run.play();
  run.advance(3);
  const state = run.state();
  expect(state.behaviorFault).toBeUndefined();
  expect(state.behaviors?.globals).toEqual({ log: 'MtimerSspriteTimer' });
  expect(state.behaviors?.trace.filter((row) => row.timerOutcome)).toMatchObject([
    { timerOutcome: 'unhandled', event: { timerName: 'unknown', handler: 'Flash' } },
  ]);
});

it.each([
  'on timer "same"\nend\non timer "same"\nend',
  'on timer\nend\non timer "timer"\nend',
  'on spriteTimer "spriteTimer"\nend\non spriteTimer\nend',
  'on timer ""\nend',
  'on timer callback\nend',
  'on timeOut "callback"\nend\non timeOut "callback"\nend',
  'on timeOut "timeOut"\nend',
])('rejects invalid timer handler declarations in %s', (source) => {
  expect(compileStudioBehavior(source, 4).ok).toBe(false);
});

it('routes retargeted timers to the original child and delivers subsequent lifecycle calls once in registration order', () => {
  const run = new StudioWorkerRun(
    capture(
      `instance firstClock = new "child"(label = "A")
instance secondClock = new "child"(label = "B")
global log as text = ""
on moviePrepared
  start timer "twice" after 10 ms to instance secondClock handler "inc"
  start timer "a" every 1000 ms to instance firstClock handler "inc"
  start timer "b" every 2000 ms to instance secondClock handler "inc"
end
on startMovie
  set log to concat(log, "M")
end
on timer "addTwo"
  set log to "wrong receiver"
end
on movieStopped
  set log to concat(log, "Z")
end`,
      {
        editor: `instance secondClock = new "child"(label = "other")
on movieStarted
  set handler of timer "twice" to "addTwo"
end`,
        base: `parent
property label as text = ""
property hits as number = 0
global log as text = ""
function prepareMovie() as number
  set log to "too early"
  return 0
end function
function startMovie() as number
  set log to concat(log, label)
  return 0
end function
function prepareFrame() as number
  set log to concat(log, "p")
  return 0
end function
function exitFrame() as number
  set log to concat(log, "x")
  return 0
end function
function stopMovie() as number
  set log to concat(log, "s")
  return 0
end function
function inc() as number
  set hits to hits + 1
  return hits
end function`,
        child: `parent extends "base"
global log as text = ""
function addTwo(name as text) as number
  set log to concat(log, name)
  return inc() + inc()
end function`,
        frame: `global log as text = ""
on framePrepared
  set log to concat(log, "F")
end
on frameExited
  set log to concat(log, "E")
end`,
      },
    ),
  );
  const history = new StudioReplayHistory();
  const before = run.state();
  history.apply(run, { kind: 'studio-play' });
  run.advance(100);
  history.apply(run, { kind: 'studio-pause' });
  history.apply(run, { kind: 'studio-finalize' });
  const state = run.state();
  expect(state.behaviorFault).toBeUndefined();
  expect(state.behaviors?.globals).toEqual({ log: 'BAMppFtwicexxEppxxssZ' });
  expect(state.behaviors?.instanceProperties).toMatchObject([
    { instanceId: 'binding-movie', values: { 'firstClock.hits': 0, 'secondClock.hits': 2 } },
    { instanceId: 'binding-editor', values: { 'secondClock.hits': 0 } },
  ]);
  const replay = history.prepare(run);
  for (let i = 0; i < 100; i++) if (replay.advance()) break;
  expect(replay.candidate.replayProjection()).toEqual(run.replayProjection());
  run.reset();
  expect(run.state()).toEqual(before);
});

it('calls prepareMovie only for children registered before the first arrival', () => {
  const { project, behaviorSources } = capture(
    `# A child without any private properties
instance clock = new "base"
on moviePrepared
end`,
    {
      base: `parent
global delay as number = 0
function prepareMovie() as number
  set delay to timerRemainingMs("beat")
  return delay
end function
function readBeat() as number
  set delay to timerIteration("beat")
  return delay
end function`,
    },
  );
  const runtime = new StudioBehaviorRuntime(project, behaviorSources);
  // Seed the scheduler directly. A script registering during moviePrepared is too late.
  runtime.timers.apply(
    {
      kind: 'startTimer',
      name: 'beat',
      periodMs: 10,
      repeating: true,
      persistent: false,
      instance: 'clock',
      handler: 'readBeat',
      line: 1,
      column: 1,
    },
    0,
    { instanceId: 'binding-movie', definitionId: 'movie', name: 'movie', line: 1, column: 1 },
    '',
  );
  const position = { sceneId: 'scene', frame: 0 };
  const opening = { position, tick: 0, arrivalOrdinal: 1, activeSpanIds: [] };
  expect(
    runtime.arrive(
      {
        ...opening,
        kind: 'arrival',
        sequence: 1,
        via: 'start',
        enteredSpanIds: [],
        exitedSpanIds: [],
      },
      0,
    ).fault,
  ).toBeUndefined();
  expect(runtime.snapshot().globals).toEqual({ delay: 10 });
  expect(runtime.snapshot().trace[0]).toMatchObject({
    line: 2,
    column: 10,
    event: { kind: 'moviePrepared', instance: 'clock' },
  });
  expect(
    runtime.deliverTimers(30, {
      ...opening,
      tick: 30,
      started: true,
      held: false,
      waits: [],
      activeSpriteIds: [],
    }).fault,
  ).toBeUndefined();
  expect(runtime.snapshot().globals).toEqual({ delay: 2 });
});

it('tracks keyboard and field readers only while the child needs them, including a one-shot after a handler change', () => {
  const run = new StudioWorkerRun(
    capture(
      `instance sink = new "base"
on movieStarted
  start timer "read" after 10 ms to instance sink handler "quiet"
end`,
      {
        editor: `on movieStarted
  set handler of timer "read" to "capture"
end`,
        base: `parent
property seen as text = ""
function quiet() as text
  return ""
end function
function capture() as text
  set seen to concat(lastKey(), fieldFocus())
  return seen
end function
function exitFrame() as text
  set seen to "expired"
  return seen
end function`,
      },
    ),
  );
  run.play();
  run.advance(0);
  expect(run.state().behaviors?.keyTargets).toEqual(['']);
  run.input({
    kind: 'stage-key',
    spriteId: '',
    phase: 'down',
    key: 'a',
    code: 'KeyA',
    shift: false,
    ctrl: false,
    alt: false,
    meta: false,
    repeat: false,
  });
  run.advance(100);
  const state = run.state();
  expect(state.behaviorFault).toBeUndefined();
  expect(state.behaviors?.keyTargets).toEqual([]);
  expect(state.behaviors?.instanceProperties[0].values).toEqual({ 'sink.seen': 'ascore' });
  expect(state.behaviors?.trace.find((row) => row.event.kind === 'timer')).toMatchObject({
    keyboard: { lastKey: 'a' },
    fields: { focus: 'score' },
    event: { instance: 'sink', handler: 'capture' },
  });
});

it.each([
  ['missing', 'Unknown method'],
  ['bad', 'Arguments do not match'],
  ['ancestor.trick', 'Unknown method'],
])('reports a child method error for %s at the time of invocation', (name, message) => {
  const run = new StudioWorkerRun(
    capture(
      `instance clock = new "base"
on movieStarted
  start timer "wake" after 1 ms to instance clock handler "${name}"
end`,
      {
        base: `parent
property n as number = 0
function bad(value as number) as number
  set n to value
  return n
end function`,
      },
    ),
  );
  run.play();
  run.advance(2);
  expect(run.state().behaviorFault).toBeUndefined();
  run.advance(3);
  const state = run.state();
  expect(state.behaviorFault).toMatchObject({
    event: { kind: 'timer', instance: 'clock', timerName: 'wake', tick: 3 },
    message: expect.stringContaining(message),
  });
  expect(state.behaviors?.instanceProperties[0].values).toEqual({ 'clock.n': 0 });
});
