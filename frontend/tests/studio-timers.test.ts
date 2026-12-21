import { expect, it } from 'vitest';
import { BEHAVIOR_LIMITS } from '../src/behaviors/language-contract';
import { createBasicModel } from '../src/simulation/examples';
import type { StudioRunCapture } from '../src/simulation/protocol';
import { createEmptySimulationModel } from '../src/simulation/starter';
import { StudioReplayHistory } from '../src/simulation/studio-replay';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import { emptyStudioProject } from '../src/studio/document';

const spriteId = '20cd5e44-b4cb-4a51-8aae-f36145d473c8';
const script = (id: string, source: string) => ({ id, source, name: id, version: 4 });
const binding = (id: string) => ({
  id,
  definitionId: id,
  enabled: true,
  parameters: { recipient: spriteId },
});

function fixture(movie: string, sprite?: string) {
  const project = emptyStudioProject();
  project.scenes = [{ id: 'stage', name: 'Stage', frameCount: 900 }];
  project.movieBehaviors = [binding('movie')];
  const behaviorSources = [script('movie', movie)];
  if (sprite) {
    project.cast = [{ id: 'cast', name: 'Button', content: { kind: 'text', text: 'Press' } }];
    project.sprites = [
      {
        id: spriteId,
        castId: 'cast',
        name: 'Start',
        opacity: 1,
        transform: { xPx: 0, yPx: 0, widthPx: 40, heightPx: 10, rotationRad: 0 },
      },
    ];
    project.behaviorInstances = [{ ...binding('button'), spriteId }];
    behaviorSources.push(script('button', sprite));
  }
  return {
    project,
    behaviorSources,
    model: createEmptySimulationModel(),
    options: { durationSeconds: 12, seed: 1, runId: 'timers' },
  } satisfies StudioRunCapture;
}

function advance(run: StudioWorkerRun, through: number) {
  for (let i = 0; i < 200; i++) if (run.advance(through)) return run.state();
  throw new Error('Studio did not finish in the expected number of slices.');
}

function verify(history: StudioReplayHistory, run: StudioWorkerRun) {
  const replay = history.prepare(run);
  let done = false;
  for (let i = 0; i < 100 && !done; i++) done = replay.advance();
  expect(done).toBe(true);
  expect(replay.candidate.replayProjection()).toEqual(run.replayProjection());
}

it('runs a movie timeout during a scripted pause, independent of transport pause and replay', () => {
  const run = new StudioWorkerRun(
    fixture(`on startMovie
  set the timeoutLength to 120
  the timeoutLapsed = 60
  the timeoutMouse = FALSE
  the timeoutKeyDown = FALSE
  the timeoutPlay = TRUE
  set the timeoutScript to "wake"
  pause
end

on timeOut "wake"
  put event.handler
  put the pauseState
  set the timeoutScript to EMPTY
  cancel timeout
  continue
end`),
  );
  const history = new StudioReplayHistory();
  history.apply(run, { kind: 'studio-play' });
  const state = advance(run, 1750);
  expect(state.behaviorFault).toBeUndefined();
  expect(state.score.held).toBe(true);
  expect(state.score.position.frame).toBe(0);
  expect(state.behaviors?.timeoutState).toEqual({
    timeoutLength: 120,
    timeoutLapsed: 95,
    timeoutMouse: false,
    timeoutKeyDown: false,
    timeoutPlay: true,
    timeoutScript: 'wake',
    pauseState: true,
  });
  expect(state.behaviors?.inactivity).toMatchObject({ dueTick: 3000, activity: 'none' });
  for (const input of ['keyboard', 'pointer'] as const) {
    expect(() => run.input({ kind: 'stage-activity', input })).toThrow(/tracking inactivity/);
  }
  history.apply(run, { kind: 'studio-pause' });
  const paused = run.state();
  expect(advance(run, 5000)).toEqual(paused);
  verify(history, run);
  history.apply(run, { kind: 'studio-play' });
  const next = advance(run, 3000);
  expect(next.behaviorFault).toBeUndefined();
  expect(next.score.held).toBe(false);
  expect(next.behaviors?.inactivity).toBeUndefined();
  expect(next.behaviors?.timeoutState).toMatchObject({
    timeoutScript: '',
    pauseState: false,
    timeoutLapsed: 0,
  });
  expect(next.behaviors?.output?.map((row) => row.text)).toEqual(['wake', 'true']);
  expect(
    next.behaviors?.trace.find((row) => row.event.kind === 'timeOut' && row.outcome === 'handled'),
  ).toMatchObject({
    event: { handler: 'wake', activity: 'none', dueTick: 3000, periodMs: 2000 },
    timeoutState: { timeoutScript: 'wake', timeoutLapsed: 0, pauseState: true },
  });
  expect(advance(run, 3200).score.position.frame).toBeGreaterThan(0);
  history.apply(run, { kind: 'studio-pause' });
  verify(history, run);
  run.reset();
  expect(run.state().behaviors?.timeoutState).toMatchObject({
    timeoutLength: 10800,
    timeoutKeyDown: true,
    timeoutMouse: true,
    timeoutPlay: false,
    pauseState: false,
  });
});

it('freezes inactivity during pause and preserves fractional ticks across continue, Hold and handler changes', () => {
  const run = new StudioWorkerRun(
    fixture(`on startMovie
  the timeoutLength = 2
  start timer "freeze" after 25 ms
  start timer "thaw" after 100 ms
  start timer "edit" after 65 ms handler "later"
end
on timer "later"
  the timeoutMouse = FALSE
  the timeoutKeyDown = FALSE
  the timeoutScript = "first"
end
on timer
  if event.timerName == "freeze" then
    pause
  else
    put the timeoutLapsed
    continue
    hold score
    the timeoutScript = "first"
  end if
end
on timeOut "first"
  put event.handler
  the timeoutScript = EMPTY
end
on timeOut
  put event.handler
  cancel timeout
end`),
  );
  run.play();
  expect(advance(run, 74).behaviors?.timeoutState?.timeoutLapsed).toBe(1);
  const frozen = advance(run, 299);
  expect(frozen.behaviors?.timeoutState).toMatchObject({ timeoutLapsed: 1, pauseState: true });
  expect(frozen.behaviors?.inactivity).toMatchObject({ activity: 'none', dueTick: 324 });
  const resumed = advance(run, 300);
  expect(resumed.behaviors?.timeoutState).toMatchObject({
    timeoutLapsed: 1,
    pauseState: false,
    timeoutScript: 'first',
  });
  expect(resumed.behaviors?.inactivity?.dueTick).toBe(325);
  expect(advance(run, 324).behaviors?.output?.map((row) => row.text)).toEqual(['1']);
  expect(advance(run, 325).behaviors?.output?.map((row) => row.text)).toEqual(['1', 'first']);
  const result = advance(run, 425);
  expect(result.score.held).toBe(true);
  expect(result.behaviors?.output?.map((row) => row.text)).toEqual(['1', 'first', 'timeOut']);
});

it.each(['play score', 'resume score', 'control'])(
  'releases a script pause with %s and restores the deadline',
  (mode) => {
    const run = new StudioWorkerRun(
      fixture(`on startMovie
  the timeoutLength = 1
  pause
  start timer "play" after 100 ms
end
on timer
  ${mode === 'control' ? 'put "control"' : mode}
  put the pauseState
end
on timeOut
  put event.tick
end`),
    );
    run.play();
    expect(advance(run, 299).behaviors?.timeoutState?.pauseState).toBe(true);
    if (mode === 'control') expect(run.input({ kind: 'resume' })).toBe(300);
    const resumed = advance(run, 300);
    expect(resumed.behaviors?.timeoutState?.pauseState).toBe(false);
    expect(resumed.score.held).toBe(false);
    if (mode !== 'control') expect(resumed.behaviors?.output?.at(-1)?.text).toBe('false');
    expect(advance(run, 350).behaviors?.output?.at(-1)?.text).toBe('350');
  },
);

it('also projects a legacy timeout for the Message console without adding a deadline before it starts', () => {
  const run = new StudioWorkerRun(
    fixture('on startMovie\n  set timeout to 1000 ms using keyboard\nend'),
  );
  expect(run.state().behaviors?.inactivity).toBeUndefined();
  run.play();
  expect(advance(run, 500).behaviors?.timeoutState).toMatchObject({
    timeoutLength: 60,
    timeoutLapsed: 10,
    timeoutMouse: false,
    timeoutKeyDown: true,
  });
});

it('keeps 60 exact 1/60 s intervals per second and rechecks input at a deadline', () => {
  const run = new StudioWorkerRun(
    fixture(`property n as number = 0
on startMovie
  the timeoutLength = 1
  the timeoutKeyDown = FALSE
end
on timeOut
  n = n + 1
end`),
  );
  run.play();
  expect(advance(run, 3000).behaviors?.instanceProperties[0].values.n).toBe(60);
  advance(run, 3049);
  expect(() => run.input({ kind: 'stage-activity', input: 'keyboard' })).toThrow(
    /tracking inactivity/,
  );
  expect(run.input({ kind: 'stage-activity', input: 'pointer' })).toBe(3050);
  const deferred = advance(run, 3050);
  expect(deferred.behaviors?.inactivity).toMatchObject({
    activity: 'pointer',
    periodMs: 17,
    dueTick: 3100,
  });
  expect(deferred.behaviors?.instanceProperties[0].values.n).toBe(60);
  expect(advance(run, 3100).behaviors?.instanceProperties[0].values.n).toBe(61);
});

it('keeps classic properties coherent with millisecond schedules and re-arms a cancelled timer', () => {
  const run = new StudioWorkerRun(
    fixture(`on startMovie
  set timeout to 101 ms using keyboard
  put the timeoutLength
  put the timeoutMouse
  put the timeoutKeyDown
end
on timeOut
  put event.tick
  if event.iteration == 1 and the timeoutLength == 7 then
    cancel timeout
    set the timeoutLength to 5
    set the timeoutLapsed to 5
    put the timeoutLapsed
  else
    cancel timeout
  end if
end`),
  );
  run.play();
  expect(advance(run, 302).behaviors?.timeoutState).toMatchObject({
    timeoutLength: 7,
    timeoutLapsed: 6,
    timeoutMouse: false,
  });
  expect(advance(run, 303).behaviors?.inactivity?.dueTick).toBe(304);
  const state = advance(run, 304);
  expect(state.behaviors?.output?.map((row) => row.text)).toEqual([
    '7',
    'false',
    'true',
    '303',
    '5',
    '304',
  ]);
  expect(state.behaviors?.inactivity).toBeUndefined();
});

it('requires a single enabled timeoutScript binding and treats strings solely as handler labels', () => {
  for (const count of [0, 1, 2]) {
    const capture = fixture(`on startMovie
  the timeoutLength = 1
  the timeoutScript = "wake"
end`);
    for (let i = 0; i < count; i++) {
      const id = 'handler-' + i;
      capture.project.movieBehaviors!.push(binding(id));
      capture.behaviorSources.push(script(id, 'on timeOut "wake"\n  put "awake"\nend'));
    }
    const run = new StudioWorkerRun(capture);
    run.play();
    if (count === 1)
      expect(advance(run, 50).behaviors?.output?.map((row) => row.text)).toEqual(['awake']);
    else {
      run.advance(0);
      expect(run.state().behaviorFault?.message).toContain('exactly one enabled movie script');
    }
  }
});

it('reschedules from now, rechecks same-tick cancellations and replacements, and runs on Hold but not pause', () => {
  const run = new StudioWorkerRun(
    fixture(`property order as text = ""
on movieStarted
  start timer "A" every 3 ms
  set timeout to 3 ms
  start timer "B" after 3 ms
  start timer "C" after 3 ms
  start timer "D" after 3 ms
end
on timer
  set order to concat(order, event.timerName)
  if event.timerName == "A" then
    if event.iteration == 1 then
      cancel timer "B"
      start timer "C" after 6 ms
      set period of timer event.timerName to 5 ms
    else
      cancel timer event.timerName
    end if
  end if
end
on timeOut
  set order to concat(order, "T")
  if event.iteration == 2 then
    cancel timeout
  end if
end`),
  );
  const history = new StudioReplayHistory();
  history.apply(run, { kind: 'studio-play' });
  history.apply(run, { kind: 'studio-input', intent: { kind: 'hold' } });
  const first = advance(run, 9);
  expect(first.behaviors).toMatchObject({
    instanceProperties: [{ values: { order: 'ATD' } }],
    timers: [
      { name: 'A', iteration: 2, periodMs: 5, dueTick: 24, repeating: true },
      { name: 'C', iteration: 1, periodMs: 6, dueTick: 27, repeating: false },
    ],
    inactivity: { periodMs: 3, iteration: 2, dueTick: 18, activity: 'both' },
  });
  history.apply(run, { kind: 'studio-pause' });
  const paused = run.state();
  expect(advance(run, 27)).toEqual(paused);
  verify(history, run);
  history.apply(run, { kind: 'studio-play' });
  const final = advance(run, 27);
  expect(final.score.held).toBe(true);
  expect(final.behaviors?.instanceProperties[0].values).toEqual({ order: 'ATDTAC' });
  expect(final.behaviors).not.toHaveProperty('timers');
  expect(final.behaviors).not.toHaveProperty('inactivity');
  history.apply(run, { kind: 'studio-pause' });
  verify(history, run);
});

it('runs callbacks after sprite messages and before the Score, keeping timers live across scenes', () => {
  const capture = fixture(
    `parameter recipient as text
on movieStarted
  send "cancel" to sprite recipient after 3 ticks
  start timer "remove" after 1 ms
  start timer "open" after 1 ms
  start timer "later" after 2 ms
end
on timer
  signal score event.timerName
end`,
    `on spriteMessage
  cancel timer "remove"
end`,
  );
  capture.project.scenes.push({ id: 'next', name: 'Next', frameCount: 10 });
  capture.project.markers = [{ id: 'destination', name: 'Next', sceneId: 'next', frame: 0 }];
  capture.project.cues = [
    {
      id: 'wait',
      sceneId: 'stage',
      frame: 0,
      action: { kind: 'wait', signal: 'open', markerId: 'destination' },
    },
  ];
  const run = new StudioWorkerRun(capture);
  run.play();
  const state = advance(run, 6);
  expect(state.score.position).toEqual({ sceneId: 'next', frame: 0 });
  const callbacks = state.behaviors!.trace.filter(
    (row) => row.outcome === 'handled' && row.event.kind === 'timer',
  );
  expect(callbacks.map((row) => row.event)).toMatchObject([
    { timerName: 'open', sceneId: 'stage', tick: 3, dueTick: 3 },
    { timerName: 'later', sceneId: 'next', tick: 6, dueTick: 6 },
  ]);
});

it('checks current sprite placement at each callback and preserves the timer sender', () => {
  const capture = fixture(
    `parameter recipient as text
on movieStarted
  start timer "pulse" every 20 ms to sprite recipient persistent
end`,
    `on spriteTimer
  set opacity of sprite to event.iteration * 10
end`,
  );
  capture.project.channels = [{ id: 'lane', name: 'Lane', sceneId: 'stage' }];
  capture.project.spans = [
    { id: 'visible', channelId: 'lane', spriteId, firstFrame: 1, endFrame: 2 },
    { id: 'later', channelId: 'lane', spriteId, firstFrame: 2, endFrame: 4 },
  ];
  capture.project.behaviorInstances![0].spanId = 'visible';
  const run = new StudioWorkerRun(capture);
  run.play();
  const state = advance(run, 120);
  expect(state.behaviors?.spriteOpacity).toMatchObject([{ spriteId, percent: 20 }]);
  expect(state.behaviors?.trace.at(-2)).toMatchObject({
    instanceId: 'button',
    event: {
      kind: 'spriteTimer',
      timerName: 'pulse',
      tick: 120,
      dueTick: 120,
      iteration: 2,
      periodMs: 20,
      persistent: true,
      repeating: true,
      senderBindingId: 'movie',
      senderSpriteId: '',
      spriteId,
      spanId: 'visible',
    },
  });
  const missed = advance(run, 240).behaviors!.trace.filter((row) => row.timerOutcome);
  expect(missed).toMatchObject([
    { instanceId: 'movie', timerOutcome: 'inactive', event: { tick: 60 } },
    { instanceId: 'movie', timerOutcome: 'unhandled', event: { tick: 240 } },
  ]);
});

it('treats a timer as an independent input after a full-depth message chain', () => {
  const capture = fixture(
    `parameter recipient as text
on movieStarted
  send "relay" to sprite recipient
end`,
    `parameter recipient as text
property received as number = 0
on spriteMessage
  set received to received + 1
  if received < ${BEHAVIOR_LIMITS.messageDepth} then
    send "relay" to sprite recipient
  end if
  if received == ${BEHAVIOR_LIMITS.messageDepth} then
    start timer "restart" after 1 ms to sprite recipient
  end if
end
on spriteTimer
  send "last" to sprite recipient
end`,
  );
  const run = new StudioWorkerRun(capture);
  run.play();
  const state = advance(run, BEHAVIOR_LIMITS.messageDepth + 4);
  expect(state.behaviorFault).toBeUndefined();
  expect(state.behaviors?.instanceProperties[0].values).toEqual({
    received: BEHAVIOR_LIMITS.messageDepth + 1,
  });
  expect(
    state.behaviors?.trace.find((row) => row.event.kind === 'spriteTimer')?.event,
  ).toMatchObject({
    senderSpriteId: spriteId,
    senderBindingId: 'button',
    timerName: 'restart',
  });
});

it.each(['keyboard', 'pointer'] as const)(
  'postpones only inactivity on %s input, including a deadline tie, and replays it',
  (input) => {
    const run = new StudioWorkerRun(
      fixture(
        `property expired as number = 0
on movieStarted
  set timeout to 10 ms using ${input}
  start timer "normal" after 10 ms
end
on timeOut
  set expired to expired + 1
end`,
        `on spriteActivated
  set opacity of sprite to 40
end`,
      ),
    );
    const history = new StudioReplayHistory();
    const activity = { kind: 'stage-activity', input } as const;
    const mismatch = input === 'keyboard' ? 'pointer' : 'keyboard';
    history.apply(run, { kind: 'studio-play' });
    advance(run, 29);
    expect(() => run.input({ kind: 'stage-activity', input: mismatch })).toThrow(
      /tracking inactivity/,
    );
    expect(history.apply(run, { kind: 'studio-input', intent: activity })).toBe(30);
    expect(() => run.input(activity)).toThrow(/already queued/);
    const state = advance(run, 30);
    expect(state.behaviors?.timers).toBeUndefined();
    expect(state.behaviors?.inactivity).toEqual({
      periodMs: 10,
      iteration: 1,
      dueTick: 60,
      activity: input,
    });
    expect(state.behaviors?.trace.at(-1)).toMatchObject({
      timerOutcome: 'unhandled',
      event: { kind: 'timer', timerName: 'normal', tick: 30 },
    });
    const activate = (type: 'pointer' | 'keyboard' | 'touch' | 'api') =>
      history.apply(run, {
        kind: 'studio-input',
        intent: { kind: 'sprite-activate', spriteId, input: type },
      });
    activate(mismatch);
    activate('api');
    expect(advance(run, 58).behaviors?.inactivity?.dueTick).toBe(60);
    activate(input === 'pointer' ? 'touch' : input);
    expect(advance(run, 60).behaviors?.inactivity?.dueTick).toBe(89);
    const expired = advance(run, 89);
    expect(expired.behaviors?.inactivity).toMatchObject({ iteration: 2, dueTick: 119 });
    expect(expired.behaviors?.instanceProperties[0].values).toEqual({ expired: 1 });
    history.apply(run, { kind: 'studio-pause' });
    expect(() => run.input(activity)).toThrow(/tracking inactivity/);
    verify(history, run);
  },
);

it('freezes remaining time across a paused Explore edit, including on replay', () => {
  const capture: StudioRunCapture = fixture(`on movieStarted
  start timer "once" after 1 ms
  set timeout to 1 ms
end`);
  capture.model = createBasicModel({ particles: 1 });
  capture.project.exploreControls = [
    {
      id: 'route',
      label: 'Route',
      unit: '',
      help: '',
      target: { kind: 'edge-enabled', edgeId: 'source-work' },
      input: { kind: 'boolean', initial: true },
    },
  ];
  const run = new StudioWorkerRun(capture);
  const history = new StudioReplayHistory();
  history.apply(run, { kind: 'studio-play' });
  advance(run, 0);
  history.apply(run, { kind: 'studio-pause' });
  expect(
    history.apply(run, {
      kind: 'studio-input',
      intent: { kind: 'explore-set', controlId: 'route', value: false },
    }),
  ).toBe(3);
  expect(run.state()).toMatchObject({
    status: 'paused',
    tick: 3,
    behaviors: { timers: [{ dueTick: 6 }], inactivity: { dueTick: 6 } },
  });
  verify(history, run);
  history.apply(run, { kind: 'studio-play' });
  expect(advance(run, 5).behaviors?.timers?.[0].dueTick).toBe(6);
  expect(
    advance(run, 6)
      .behaviors?.trace.slice(-2)
      .map((row) => row.event),
  ).toMatchObject([
    { kind: 'timer', dueTick: 6, tick: 6 },
    { kind: 'timeOut', dueTick: 6, tick: 6 },
  ]);
  history.apply(run, { kind: 'studio-pause' });
  verify(history, run);
});

it.each(['explicit', 'natural'])(
  'retains only persistent timers on %s stop and clears them on Reset',
  (kind) => {
    const run = new StudioWorkerRun(
      fixture(`on movieStarted
  start timer "keep" every 30000 ms persistent
  start timer "drop" after 30000 ms
  set timeout to 30000 ms
end
on movieStopped
  start timer "cleanup" after 30000 ms
end`),
    );
    const initial = run.state();
    const history = new StudioReplayHistory();
    history.apply(run, { kind: 'studio-play' });
    if (kind === 'explicit') {
      advance(run, 2);
      history.apply(run, { kind: 'studio-pause' });
      history.apply(run, { kind: 'studio-finalize' });
    } else advance(run, run.horizonTick);
    const stopped = run.state();
    expect(stopped).toMatchObject({
      status: 'completed',
      behaviors: { timers: [{ name: 'keep', dueTick: 90000, persistent: true }] },
    });
    expect(stopped.behaviors?.inactivity).toBeUndefined();
    expect(advance(run, run.horizonTick)).toEqual(stopped);
    verify(history, run);
    run.reset();
    expect(run.state()).toEqual(initial);
  },
);

it('allows cancelling missing timers and locates a missing period edit inside the callback', () => {
  const run = new StudioWorkerRun(
    fixture(`on movieStarted
  cancel timer "lost"
  start timer "once" after 1 ms
end
on timer
  set period of timer event.timerName to 3 ms
end`),
  );
  const history = new StudioReplayHistory();
  history.apply(run, { kind: 'studio-play' });
  const state = advance(run, 9);
  expect(state.behaviorFault).toMatchObject({
    instanceId: 'movie',
    line: 6,
    column: 3,
    event: { kind: 'timer', timerName: 'once', iteration: 1, dueTick: 3, tick: 3 },
    message: expect.stringMatching(/not active/),
  });
  expect(state.behaviors?.trace.at(-1)).toMatchObject({ outcome: 'error', line: 6 });
  verify(history, run);
});

it('admits replacements at capacity and faults at the statement creating timer 129', () => {
  const batch = (offset: number) =>
    [
      'on movieStarted',
      ...Array.from({ length: 32 }, (_, i) => `  start timer "t${offset + i}" after 100 ms`),
      'end',
    ].join('\n');
  const capture = fixture(batch(0));
  for (const offset of [32, 64, 96]) {
    const id = `batch-${offset}`;
    capture.project.movieBehaviors!.push(binding(id));
    capture.behaviorSources.push(script(id, batch(offset)));
  }
  capture.project.movieBehaviors!.push(binding('extra'));
  capture.behaviorSources.push(
    script(
      'extra',
      `on movieStarted
  start timer "t0" after 20 ms
  start timer "other" after 10 ms
end`,
    ),
  );
  const run = new StudioWorkerRun(capture);
  run.play();
  const state = advance(run, 0);
  expect(state.behaviors?.timers).toHaveLength(BEHAVIOR_LIMITS.studioTimers);
  expect(state.behaviors?.timers?.[0]).toMatchObject({ name: 't0', periodMs: 20 });
  expect(state.behaviorFault).toMatchObject({
    instanceId: 'extra',
    line: 3,
    column: 3,
    message: expect.stringMatching(/128 active named timers/),
  });
});

it('bounds missed callbacks and trace size, attributing exhaustion to the originating statement', () => {
  const run = new StudioWorkerRun(
    fixture(`on movieStarted
  start timer "spin" every 1 ms
end`),
  );
  run.play();
  const state = advance(run, run.horizonTick);
  const iteration = BEHAVIOR_LIMITS.studioTimerFirings + 1;
  expect(state.behaviorFault).toMatchObject({
    instanceId: 'movie',
    line: 2,
    column: 3,
    event: { kind: 'timer', timerName: 'spin', iteration, dueTick: iteration * 3 },
  });
  expect(state.behaviors!.trace.length).toBeLessThanOrEqual(1024);
  expect(state.behaviors?.trace.at(-1)).toMatchObject({ outcome: 'error', timerOutcome: 'limit' });
  run.reset();
  run.play();
  expect(advance(run, 3).behaviors?.timers?.[0].iteration).toBe(2);
});

it('lets another movie list, inspect, reschedule and redirect timers without stealing their ownership', () => {
  const capture = fixture(
    `parameter recipient as text
property called as text = ""
on startMovie
  start timer "watch" every 10 ms persistent
  start timer "old" after 1 ms
  start timer "dimmer" every 3 ms to sprite recipient
end
on timer "update"
  set called to concat(event.handler, asText(timerIteration(event.timerName)))
  cancel timer event.timerName
end`,
    `on spriteTimer
  set opacity of sprite to 30
end`,
  );
  capture.project.movieBehaviors!.push(binding('inspector'));
  capture.behaviorSources.push(
    script(
      'inspector',
      `property register as text = ""
property owner as text = ""
property result as text = ""
property target as text = ""
property next as number = 0
property active as boolean = false
function countdown(name as text) as number
  return timerRemainingMs(name)
end function
on startMovie
  set register to concat(timerName(1), concat(timerName(2), timerName(3)))
  set result to concat(timerTargetKind("watch"), timerHandler("watch"))
  set target to timerTarget("dimmer")
  cancel timer timerName(2)
  set handler of timer timerName(1) to concat("up", "date")
  set period of timer "watch" to 4 ms
  set next to timerDueTick("watch")
  set active to timerActive("watch")
  if timerPersistent("watch") and timerRepeating("watch") and timerCount() == 2 then
    set owner to timerBindingId("watch")
  end if
  if timerHandler("watch") == "update" and timerPeriodMs("watch") == 4 then
    set result to concat(result, asText(countdown("watch")))
  end if
end`,
    ),
  );
  const history = new StudioReplayHistory();
  const run = new StudioWorkerRun(capture);
  history.apply(run, { kind: 'studio-play' });
  const first = advance(run, 0);
  expect(first.behaviorFault).toBeUndefined();
  expect(
    first.behaviors?.instanceProperties.find((row) => row.instanceId === 'inspector')?.values,
  ).toEqual({
    register: 'watcholddimmer',
    owner: 'movie',
    result: 'movietimer4',
    target: spriteId,
    next: 12,
    active: true,
  });
  // Trace is in registration order. Diagnostics keep their existing deadline order.
  const row = first.behaviors!.trace.find((row) => row.instanceId === 'inspector')!;
  expect(row.timers?.map((t) => t.name)).toEqual(['watch', 'old', 'dimmer']);
  expect(row.timers?.[0]).toMatchObject({ periodMs: 10, dueTick: 30 });
  expect(first.behaviors?.timers?.map((t) => t.name)).toEqual(['dimmer', 'watch']);
  const final = advance(run, 12);
  expect(final.behaviorFault).toBeUndefined();
  expect(final.behaviors?.instanceProperties[0].values).toEqual({ called: 'update2' });
  expect(final.behaviors?.timers).toMatchObject([{ name: 'dimmer' }]);
  history.apply(run, { kind: 'studio-pause' });
  verify(history, run);
});

it('reads the clock between milliseconds, before same-tick dispatch and after replacing a timer', () => {
  const capture = fixture(`property seen as number = -1
property first as text = ""
on startMovie
  start timer "work" after 10 ms
  start timer "probe" after 4 ms
  start timer "work" every 4 ms
  set first to timerName(1)
end
on timer
  if event.timerName == "probe" then
    set seen to timerRemainingMs("work")
    if timerActive("probe") then
      set seen to -1
    end if
  end if
end`);
  capture.project.frameBehaviors = [{ ...binding('frame'), sceneId: 'stage', frame: 1 }];
  capture.behaviorSources.push(
    script(
      'frame',
      `property remaining as number = 0
on framePrepared
  set remaining to timerRemainingMs("work")
end`,
    ),
  );
  const run = new StudioWorkerRun(capture);
  run.play();
  const state = advance(run, 100);
  expect(state.behaviorFault).toBeUndefined();
  expect(
    state.behaviors?.instanceProperties.find((row) => row.instanceId === 'movie')?.values,
  ).toMatchObject({ seen: 0, first: 'probe' });
  expect(
    state.behaviors?.instanceProperties.find((row) => row.instanceId === 'frame')?.values,
  ).toEqual({ remaining: 3 });
  expect(state.behaviors?.timers).toMatchObject([{ name: 'work', dueTick: 108 }]);
});
