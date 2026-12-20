import { expect, it } from 'vitest';
import type { StudioRunCapture, StudioRuntimeIntent } from '../src/simulation/protocol';
import { createEmptySimulationModel } from '../src/simulation/starter';
import { StudioReplayHistory } from '../src/simulation/studio-replay';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import { emptyStudioProject } from '../src/studio/document';
import { studioScoreFrameTicks as frameTicks } from '../src/studio/score-runtime';

const open = '3c044158-a2c2-42de-9ae5-eacc86378c39';
const back = 'b63cd705-1331-477f-87fd-aa2f761b91b6';
const chapter = 'eebdab67-694b-4dbf-92e3-7ac1c2ba232d';
const detail = '1ca580b7-908d-4c12-900f-ffed12bf3e29';

function fixture(trigger: 'sprite' | 'cast' = 'sprite'): StudioRunCapture {
  const project = emptyStudioProject();
  project.scenes = [
    { id: 'index', name: 'Index', frameCount: 4 },
    { id: 'chapter', name: 'Chapter', frameCount: 3 },
    { id: 'detail', name: 'Detail', frameCount: 2 },
  ];
  project.markers = [
    { id: chapter, name: 'Chapter', sceneId: 'chapter', frame: 0 },
    { id: detail, name: 'Detail', sceneId: 'detail', frame: 0 },
  ];
  // Keep both controls live in every scene so an accidental second click would still navigate.
  project.cast = [
    {
      id: 'open',
      name: 'Open',
      content:
        trigger === 'cast'
          ? { kind: 'button', text: 'Open', action: { kind: 'goto', markerId: detail } }
          : { kind: 'text', text: 'Open' },
    },
    { id: 'back', name: 'Back', content: { kind: 'text', text: 'Back' } },
  ];
  project.sprites = [open, back].map((id, i) => ({
    id,
    name: project.cast[i].name,
    castId: project.cast[i].id,
    opacity: 1,
    transform: { xPx: i * 120, yPx: 0, widthPx: 100, heightPx: 40, rotationRad: 0 },
  }));
  const bind = (id: string, parameters: Record<string, string>) => ({
    id,
    definitionId: id,
    enabled: true,
    parameters,
  });
  project.behaviorInstances = [{ ...bind('return', {}), spriteId: back }];
  const start = bind('open', { target: chapter });
  if (trigger === 'cast') project.castBehaviors = [{ ...start, castId: 'open' }];
  else project.behaviorInstances.push({ ...start, spriteId: open });
  project.frameBehaviors = [
    { ...bind('inspect', { target: detail }), sceneId: 'chapter', frame: 1 },
  ];
  const script = (id: string, source: string) => ({ id, name: id, version: 4, source });
  return {
    project,
    behaviorSources: [
      script(
        'open',
        trigger === 'cast'
          ? `parameter target as text
on castPointer
  if event.phase == "up" and event.button == "primary" then
    play marker target
  end if
end`
          : 'parameter target as text\non spriteActivated\n  play marker target\nend',
      ),
      script('inspect', 'parameter target as text\non frameEntered\n  play marker target\nend'),
      script('return', 'on spriteActivated\n  play done\nend'),
    ],
    model: createEmptySimulationModel(),
    options: { durationSeconds: 2, seed: 1, runId: 'play-sequence' },
  };
}

function setup(capture = fixture()) {
  const run = new StudioWorkerRun(capture);
  const history = new StudioReplayHistory();
  history.apply(run, { kind: 'studio-play' });
  const advance = (tick: number) => {
    while (!run.advance(tick)) {}
    const state = run.state();
    expect(state.behaviorFault).toBeUndefined();
    expect(state.score.fault).toBeUndefined();
    return state.score;
  };
  const send = (intent: StudioRuntimeIntent) =>
    advance(history.apply(run, { kind: 'studio-input', intent }));
  const activate = (spriteId: string) => send({ kind: 'sprite-activate', spriteId, input: 'api' });
  const verify = () => {
    history.apply(run, { kind: 'studio-pause' });
    const replay = history.prepare(run);
    for (let i = 0; i < 100; i++) {
      if (replay.advance()) {
        expect(replay.candidate.replayProjection()).toEqual(run.replayProjection());
        return replay.candidate;
      }
    }
    throw new Error('Replay did not finish');
  };
  advance(frameTicks);
  return { run, advance, send, activate, verify };
}

it('returns from a nested frame call to the following frame, then to the original sprite frame', () => {
  const { run, activate, advance, verify } = setup();
  const opened = activate(open);
  expect(opened).toMatchObject({ sequenceDepth: 1, position: { sceneId: 'chapter', frame: 0 } });
  expect(advance(opened.tick + frameTicks)).toMatchObject({
    sequenceDepth: 2,
    position: { sceneId: 'detail', frame: 0 },
  });
  expect(activate(back)).toMatchObject({
    sequenceDepth: 1,
    position: { sceneId: 'chapter', frame: 2 },
  });
  const returned = activate(back);
  expect(returned.position).toEqual({ sceneId: 'index', frame: 1 });
  expect(returned).not.toHaveProperty('sequenceDepth');
  expect(
    run
      .state()
      .trace.filter((row) => row.kind === 'arrival')
      .map((row) => row.via),
  ).toEqual(['start', 'automatic', 'play', 'automatic', 'play', 'return', 'return']);
  verify();
});

it('ignores play done with no caller and keeps the original playback schedule', () => {
  const { run, activate, advance, verify } = setup();
  const { position, arrivalOrdinal, nextBoundaryTick } = run.state().score;
  const result = activate(back);
  expect(result).toMatchObject({ position, arrivalOrdinal, nextBoundaryTick });
  expect(result).not.toHaveProperty('sequenceDepth');
  expect(advance(2 * frameTicks).position).toEqual({ sceneId: 'index', frame: 2 });
  verify();
});

it('shows each last frame for its full duration and automatically returns through both callers', () => {
  const { activate, advance, verify } = setup();
  const nested = activate(open).tick + frameTicks;
  expect(advance(nested + 2 * frameTicks - 1)).toMatchObject({
    sequenceDepth: 2,
    position: { sceneId: 'detail', frame: 1 },
  });
  expect(advance(nested + 2 * frameTicks)).toMatchObject({
    sequenceDepth: 1,
    position: { sceneId: 'chapter', frame: 2 },
  });
  const returned = advance(nested + 3 * frameTicks);
  expect(returned.position).toEqual({ sceneId: 'index', frame: 1 });
  expect(returned).not.toHaveProperty('sequenceDepth');
  verify();
});

it.each(['hold', 'wait'])('defers the automatic return during a %s on the last frame', (mode) => {
  const capture = fixture();
  const position = { sceneId: 'detail', frame: 1 };
  if (mode === 'wait')
    capture.project.cues = [
      { id: 'wait', ...position, action: { kind: 'wait', signal: 'proceed' } },
    ];
  const { activate, advance, send, verify } = setup(capture);
  const last = activate(open).tick + 2 * frameTicks;
  expect(advance(last).position).toEqual(position);
  if (mode === 'hold') send({ kind: 'hold' });
  expect(advance(last + 3 * frameTicks)).toMatchObject({ sequenceDepth: 2, position });
  const resumed = send(
    mode === 'hold' ? { kind: 'resume' } : { kind: 'signal', signal: 'proceed' },
  );
  expect(advance(resumed.tick + frameTicks)).toMatchObject({
    sequenceDepth: 1,
    position: { sceneId: 'chapter', frame: 2 },
  });
  verify();
});

it('clears pending returns on reset while replay can still resume inside the nested sequence', () => {
  const { run, activate, advance, verify } = setup();
  const nested = advance(activate(open).tick + frameTicks);
  expect(nested).toMatchObject({ sequenceDepth: 2 });
  const replay = verify();
  run.reset();
  expect(run.state().score).not.toHaveProperty('sequenceDepth');
  run.play();
  run.advance(run.input({ kind: 'sprite-activate', spriteId: back, input: 'api' }));
  expect(run.state().score).toMatchObject({
    arrivalOrdinal: 1,
    position: { sceneId: 'index', frame: 0 },
  });
  replay.play();
  for (const [sceneId, frame] of [
    ['chapter', 2],
    ['index', 1],
  ] as const) {
    replay.advance(replay.input({ kind: 'sprite-activate', spriteId: back, input: 'api' }));
    expect(replay.state().score.position).toEqual({ sceneId, frame });
  }
});

it('continues once after each call with live globals, saved locals and the new tick', () => {
  const capture = fixture();
  const project = capture.project;
  project.behaviorInstances![1].parameters = { target: chapter, second: detail };
  capture.behaviorSources![0].source = `parameter target as text
parameter second as text
property entries as number = 0
global progress as number = 0
on spriteActivated
  set entries to entries + 1
  local firstFrame as number = event.frame
  local secret as text = "private-local"
  play marker target
  if secret == "private-local" then
    set progress to progress + firstFrame
    play marker second
  end if
  set entries to entries + progress
  set opacity of sprite to entries
end`;
  capture.behaviorSources![2].source = `global progress as number = 0
on spriteActivated
  set progress to progress + 10
  play done
end`;
  const { run, activate, verify } = setup(capture);
  const props = () =>
    run.state().behaviors?.instanceProperties.find(({ instanceId }) => instanceId === 'open')
      ?.values;
  const start = activate(open);
  expect(start).toMatchObject({ sequenceDepth: 1, position: { sceneId: 'chapter', frame: 0 } });
  expect(props()).toEqual({ entries: 1 });
  expect(run.state().behaviors?.globals).toEqual({ progress: 0 });
  expect(JSON.stringify(run.state())).not.toContain('private-local');
  expect(JSON.stringify(run.replayProjection().sequenceReturns)).toContain('private-local');
  const first = activate(back);
  expect(first).toMatchObject({ sequenceDepth: 1, position: { sceneId: 'detail', frame: 0 } });
  expect(run.state().behaviors?.globals).toEqual({ progress: 11 });
  expect(props()).toEqual({ entries: 1 });
  const result = activate(back);
  expect(result.position).toEqual({ sceneId: 'index', frame: 1 });
  expect(result).not.toHaveProperty('sequenceDepth');
  expect(run.state().behaviors?.globals).toEqual({ progress: 21 });
  expect(props()).toEqual({ entries: 22 });
  expect(run.state().behaviors?.spriteOpacity).toMatchObject([{ spriteId: open, percent: 22 }]);
  const trace = run
    .state()
    .behaviors!.trace.filter((row) => row.instanceId === 'open' && row.outcome === 'handled');
  expect(
    trace.map(({ event, resumedFromLine }) => [event.tick, event.frame, resumedFromLine]),
  ).toEqual([
    [start.tick, 1, undefined],
    [first.tick, 1, 9],
    [result.tick, 1, 12],
  ]);
  expect(JSON.stringify(run.state())).not.toContain('private-local');
  verify();
});

it('resumes frame code on the next frame and uses the original call frame for a second return', () => {
  const capture = fixture();
  capture.project.frameBehaviors![0].parameters = { target: detail, next: chapter };
  capture.behaviorSources![1].source = `parameter target as text
parameter next as text
global visits as number = 0
on frameEntered
  set visits to visits + 1
  play marker target
  set visits to visits + 1
  play marker next
  set visits to visits + 1
end`;
  const { run, activate, advance, verify } = setup(capture);
  const first = activate(open);
  const nested = advance(first.tick + frameTicks);
  expect(nested.sequenceDepth).toBe(2);
  expect(run.state().behaviors?.globals).toEqual({ visits: 1 });
  expect(activate(back)).toMatchObject({
    sequenceDepth: 2,
    position: { sceneId: 'chapter', frame: 0 },
  });
  expect(run.state().behaviors?.globals).toEqual({ visits: 2 });
  expect(activate(back)).toMatchObject({
    sequenceDepth: 1,
    position: { sceneId: 'chapter', frame: 2 },
  });
  expect(run.state().behaviors?.globals).toEqual({ visits: 3 });
  expect(activate(back).position).toEqual({ sceneId: 'index', frame: 1 });
  verify();
});

it.each([
  { command: 'play done', frameCount: 4, destination: 2, entries: 1 },
  { command: 'step score forward', frameCount: 3, destination: 2, entries: 1 },
  { command: 'step score forward', frameCount: 4, destination: 3, entries: 0 },
])('resumes $command on frame 2 of a $frameCount-frame scene', (scenario) => {
  const { command, frameCount, destination, entries } = scenario;
  const capture = fixture();
  capture.project.scenes[0].frameCount = frameCount;
  const frames = capture.project.frameBehaviors!;
  frames[0].sceneId = 'index';
  frames.push({
    id: 'arrived',
    sceneId: 'index',
    frame: 2,
    definitionId: 'arrived',
    enabled: true,
    parameters: {},
  });
  capture.project.scenes[2].frameCount = 1;
  capture.behaviorSources![1].source = `parameter target as text
on frameEntered
  play marker target
  ${command}
end`;
  capture.behaviorSources!.push({
    id: 'arrived',
    name: 'Arrival',
    version: 4,
    source: `global arrived as number = 0
on frameEntered
  set arrived to arrived + 1
end`,
  });
  const { run, activate, verify } = setup(capture);
  expect(run.state().score).toMatchObject({
    sequenceDepth: 1,
    position: { sceneId: 'detail', frame: 0 },
  });
  const returned = activate(back);
  expect(returned).not.toHaveProperty('sequenceDepth');
  expect(returned.position).toEqual({ sceneId: 'index', frame: destination });
  expect(run.state().behaviors?.globals).toEqual({ arrived: entries });
  verify();
});

it('finishes a suspended final frame once on automatic return and retains its outer caller', () => {
  const capture = fixture();
  capture.project.scenes[1].frameCount = 2;
  capture.behaviorSources![1].source = `parameter target as text
global visits as number = 0
on frameEntered
  play marker target
  set visits to visits + 1
end`;
  const { run, activate, advance, verify } = setup(capture);
  const first = activate(open);
  expect(advance(first.tick + frameTicks)).toMatchObject({
    sequenceDepth: 2,
    position: { sceneId: 'detail', frame: 0 },
  });
  expect(advance(first.tick + 3 * frameTicks)).toMatchObject({
    sequenceDepth: 1,
    position: { sceneId: 'chapter', frame: 1 },
  });
  expect(run.state().behaviors?.globals).toEqual({ visits: 1 });
  expect(advance(first.tick + 4 * frameTicks).position).toEqual({ sceneId: 'index', frame: 1 });
  verify();
});

it('restores a Cast pointer continuation inside a repeat without redelivering the press', () => {
  const capture = fixture('cast');
  capture.behaviorSources![0].source = `parameter target as text
global sum as number = 0
on castPointer
  if event.phase == "up" then
    local stamp as number = event.x
    repeat 2
      play marker target
      set sum to sum + stamp
      set stamp to stamp + 1
    end repeat
  end if
end`;
  const { run, send, activate, verify } = setup(capture);
  const first = send({
    kind: 'stage-pointer',
    spriteId: open,
    phase: 'up',
    button: 'primary',
    pointerType: 'mouse',
    x: 22,
    y: 7,
    shift: false,
    ctrl: false,
    meta: false,
    alt: false,
  });
  expect(first.sequenceDepth).toBe(1);
  expect(activate(back)).toMatchObject({
    sequenceDepth: 1,
    position: { sceneId: 'chapter', frame: 0 },
  });
  expect(run.state().behaviors?.globals).toEqual({ sum: 22 });
  expect(activate(back).position).toEqual({ sceneId: 'index', frame: 1 });
  expect(run.state().behaviors?.globals).toEqual({ sum: 45 });
  expect(run.state().inputs.filter(({ intent }) => intent.kind === 'stage-pointer')).toHaveLength(
    1,
  );
  verify();
});

it('uses a primary Cast release once even when the button has its own marker action', () => {
  const { run, send, activate, verify } = setup(fixture('cast'));
  const before = run.state().score;
  send({
    kind: 'stage-pointer',
    spriteId: open,
    phase: 'up',
    button: 'primary',
    pointerType: 'mouse',
    x: 25,
    y: 20,
    shift: false,
    alt: false,
    ctrl: false,
    meta: false,
  });
  expect(send({ kind: 'sprite-activate', spriteId: open, input: 'pointer' })).toMatchObject({
    arrivalOrdinal: before.arrivalOrdinal + 1,
    sequenceDepth: 1,
    position: { sceneId: 'chapter', frame: 0 },
  });
  expect(activate(back).position).toEqual(before.position);
  verify();
});
