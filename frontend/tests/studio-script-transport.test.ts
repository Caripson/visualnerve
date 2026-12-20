import { expect, it } from 'vitest';
import type { StudioRunCapture } from '../src/simulation/protocol';
import { createEmptySimulationModel } from '../src/simulation/starter';
import { StudioReplayHistory } from '../src/simulation/studio-replay';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import { emptyStudioProject } from '../src/studio/document';
import { StudioScoreRuntime } from '../src/studio/score-runtime';

function movie(
  opening: string,
  button = 'step score forward',
  frameScript?: string,
): StudioRunCapture {
  const project = emptyStudioProject();
  const sceneId = 'movie';
  project.scenes = [{ id: sceneId, name: 'Movie', frameCount: 300 }];
  project.cast = [{ id: 'cast', name: 'Control', content: { kind: 'text', text: 'Press' } }];
  project.sprites = [
    {
      id: 'button',
      castId: 'cast',
      name: 'Control',
      opacity: 1,
      transform: { xPx: 0, yPx: 0, widthPx: 40, heightPx: 10, rotationRad: 0 },
    },
  ];
  const bind = (id: string) => ({ id, definitionId: id, enabled: true, parameters: {} });
  const script = (id: string, source: string) => ({ id, source, name: id, version: 4 });
  project.movieBehaviors = [bind('open')];
  project.behaviorInstances = [{ ...bind('press'), spriteId: 'button' }];
  const behaviorSources = [
    script('open', opening),
    script('press', 'on spriteActivated\n' + button + '\nend'),
  ];
  if (frameScript) {
    project.frameBehaviors = [{ ...bind('frame'), frame: 0, sceneId }];
    behaviorSources.push(script('frame', frameScript));
  }
  return {
    project,
    behaviorSources,
    model: createEmptySimulationModel(),
    options: { durationSeconds: 12, seed: 1, runId: 'script-transport' },
  };
}

function start(capture: StudioRunCapture) {
  const run = new StudioWorkerRun(capture);
  const history = new StudioReplayHistory();
  history.apply(run, { kind: 'studio-play' });
  const advance = (tick: number) => {
    for (let i = 0; i < 200; i++) {
      if (run.advance(tick)) {
        const state = run.state();
        expect(state.behaviorFault).toBeUndefined();
        expect(state.score.fault).toBeUndefined();
        return state.score;
      }
    }
    throw new Error('Unfinished Score boundary');
  };
  const press = () =>
    advance(
      history.apply(run, {
        kind: 'studio-input',
        intent: { kind: 'sprite-activate', spriteId: 'button', input: 'api' },
      }),
    );
  const replay = () => {
    history.apply(run, { kind: 'studio-pause' });
    const verification = history.prepare(run);
    let done = false;
    for (let i = 0; i < 200 && !done; i++) done = verification.advance();
    expect(done).toBe(true);
    expect(verification.candidate.replayProjection()).toEqual(run.replayProjection());
  };
  advance(0);
  return { run, advance, press, replay };
}

it('keeps timers alive under Hold, orders steps and releases the authored lane without saving changes', () => {
  const capture = movie(
    `on startMovie
    puppetTempo 12
    hold score
    start timer "tick" after 40 ms
  end
  on timer
    step score forward
    step score forward
    step score backward
    puppetTempo the frameTempo + 3
  end`,
    'puppetTempo 0\nplay score',
  );
  capture.project.tempoPoints = [{ id: 'slow', sceneId: 'movie', frame: 0, rate: 0.25 }];
  const saved = structuredClone(capture);
  const { run, press, advance, replay } = start(capture);
  expect(advance(119)).toMatchObject({ position: { frame: 0 }, held: true, scriptTempoFps: 12 });
  expect(advance(120)).toMatchObject({ position: { frame: 1 }, held: true, scriptTempoFps: 15 });
  expect(run.state().score.nextBoundaryTick).toBeUndefined();
  expect(
    run
      .state()
      .trace.filter((row) => row.kind === 'arrival')
      .map((row) => row.via),
  ).toEqual(['start', 'step-forward', 'step-forward', 'step-backward']);
  expect(run.state().behaviors!.trace.find((row) => row.event.kind === 'timer')).toMatchObject({
    frameTempo: 12,
    authoredFrameTempo: 7.5,
  });
  const result = press();
  expect(result).toMatchObject({ held: false, nextBoundaryTick: 521 });
  expect(result.scriptTempoFps).toBeUndefined();
  expect(advance(521).position.frame).toBe(2);
  replay();
  run.reset();
  expect(run.state().score.scriptTempoFps).toBeUndefined();
  expect(run.state().score.held).toBe(false);
  expect(capture).toEqual(saved);
});

it('preserves fractional progress mid-frame and yields to a subsequent authored tempo point', () => {
  const capture = movie('on startMovie\n puppetTempo 12\nend', 'puppetTempo 24');
  capture.project.tempoPoints = [{ id: 'tempo', sceneId: 'movie', frame: 2, rate: 2 }];
  const { run, advance, press, replay } = start(capture);
  advance(99);
  // 100 of 250 ticks elapsed. The remaining 60% now takes 75 ticks.
  expect(press()).toMatchObject({ nextBoundaryTick: 175, scriptTempoFps: 24 });
  expect(press().nextBoundaryTick).toBe(175);
  expect(advance(175)).toMatchObject({ position: { frame: 1 }, nextBoundaryTick: 300 });
  expect(advance(300)).toMatchObject({ position: { frame: 2 }, nextBoundaryTick: 350 });
  expect(run.state().score.scriptTempoFps).toBeUndefined();
  expect(
    run
      .state()
      .trace.filter((row) => row.kind === 'tempo')
      .map((row) => row.fps),
  ).toEqual([12, 24]);
  replay();
});

it('does not defer a due frame for a same-tick tempo input', () => {
  const { press, advance } = start(movie('on startMovie\n puppetTempo 12\nend', 'puppetTempo 10'));
  advance(249);
  expect(press()).toMatchObject({ position: { frame: 1 }, nextBoundaryTick: 550 });
});

it('leaves a waiting cue in control even when resuming from script', () => {
  const capture = movie('on startMovie\n hold score\nend', 'play score\npuppetTempo 60');
  capture.project.cues = [
    { id: 'wait', sceneId: 'movie', frame: 0, action: { kind: 'wait', signal: 'ready' } },
  ];
  const { run, press, advance } = start(capture);
  expect(press()).toMatchObject({ held: false, waits: [{ signal: 'ready' }], scriptTempoFps: 60 });
  expect(advance(200).nextBoundaryTick).toBeUndefined();
  expect(advance(run.input({ kind: 'signal', signal: 'ready' })).nextBoundaryTick).toBe(251);
  expect(advance(251).position.frame).toBe(1);
});

it('can take control at the automatic exit without repeating the exit on play', () => {
  const capture = movie(
    'on startMovie\nend',
    'play score',
    'on exitFrame\n puppetTempo 10\n hold score\nend',
  );
  const { run, press, advance, replay } = start(capture);
  expect(advance(100)).toMatchObject({ held: true, position: { frame: 0 }, scriptTempoFps: 10 });
  expect(press().nextBoundaryTick).toBe(401);
  expect(advance(401)).toMatchObject({
    held: false,
    position: { frame: 1 },
    nextBoundaryTick: 701,
  });
  expect(
    run
      .state()
      .behaviors!.trace.filter(
        (row) => row.event.kind === 'frameExited' && row.outcome === 'handled',
      ),
  ).toHaveLength(1);
  replay();
});

it('preserves fractional periods across automatic exits and replay', () => {
  const { advance, run, replay } = start(
    movie(
      'on startMovie\n puppetTempo 29.97\nend',
      'step score backward',
      'on exitFrame\n go the frame\nend',
    ),
  );
  const score = advance(30000);
  expect(score.position.frame).toBe(0);
  expect(score.nextBoundaryTick).toBe(Math.round((300 * 3000) / 29.97));
  const arrivals = run.state().trace.filter((row) => row.kind === 'arrival');
  expect(arrivals).toHaveLength(300);
  for (const [index, row] of arrivals.entries())
    expect(row.tick).toBe(Math.round((index * 3000) / 29.97));
  replay();
});

it('bounds recursive frame scripts that step without consuming a tick', () => {
  const capture = movie(
    'on startMovie\nend',
    'step score forward',
    'on frameEntered\n step score forward\nend',
  );
  capture.project.frameBehaviors!.push({
    ...capture.project.frameBehaviors![0],
    id: 'back',
    definitionId: 'reverse',
    frame: 1,
  });
  capture.behaviorSources!.push({
    id: 'reverse',
    name: 'Reverse',
    version: 4,
    source: 'on frameEntered\n step score backward\nend',
  });
  const run = new StudioWorkerRun(capture);
  run.play();
  run.advance(0);
  expect(run.state().score.fault?.code).toMatch(/cue-hop-limit|behavior-limit/);
  expect(run.state().score.arrivalOrdinal).toBeLessThanOrEqual(65);
});

it('keeps a one-tick minimum at the maximum fps and clears tempo on reset', () => {
  const score = new StudioScoreRuntime({
    scenes: [{ id: 'scene', name: 'Scene', frameCount: 100 }],
  });
  expect(score.step(0, [], [{ kind: 'tempo', fps: 3000 }]).snapshot.nextBoundaryTick).toBe(1);
  expect(score.step(1).snapshot.nextBoundaryTick).toBe(2);
  score.reset();
  expect(score.step(0).snapshot.nextBoundaryTick).toBe(100);
});

it.each(['automatic', 'step'] as const)(
  'reads the outgoing tempo and gives the next saved point priority on %s',
  (mode) => {
    for (const extra of ['', 'puppetTempo 24']) {
      const capture = movie(
        'on startMovie\n puppetTempo 12\nend',
        'step score forward',
        'on exitFrame\n local observed as decimal = frameTempo()\n ' + extra + '\nend',
      );
      capture.project.tempoPoints = [{ id: 'faster', sceneId: 'movie', frame: 1, rate: 2 }];
      const { advance, run, press, replay } = start(capture);
      const score = mode === 'automatic' ? advance(250) : press();
      expect(
        run.state().behaviors!.trace.find((row) => row.event.kind === 'frameExited'),
      ).toMatchObject({
        frameTempo: 12,
        authoredFrameTempo: 30,
      });
      expect(score.scriptTempoFps).toBeUndefined();
      expect(score.nextBoundaryTick).toBe(score.tick + 50);
      replay();
    }
  },
);

it('carries an outgoing signal across a scripted hold to the next arrival exactly once', () => {
  const capture = movie(
    'on startMovie\nend',
    'play score',
    'on exitFrame\n signal score "ready"\n hold score\nend',
  );
  capture.project.cues = [1, 2].map((frame) => ({
    id: 'cue' + frame,
    sceneId: 'movie',
    frame,
    action: { kind: 'wait', signal: 'ready' },
  }));
  const { run, press, advance, replay } = start(capture);
  expect(advance(200).held).toBe(true);
  expect(run.state().trace.some((row) => row.kind === 'signal')).toBe(false);
  press();
  expect(advance(301)).toMatchObject({ position: { frame: 1 }, waits: [], nextBoundaryTick: 401 });
  expect(advance(401)).toMatchObject({ position: { frame: 2 }, waits: [{ cueId: 'cue2' }] });
  expect(run.state().trace.filter((row) => row.kind === 'signal')).toMatchObject([
    { outcome: 'matched', cueId: 'cue1', arrivalOrdinal: 2 },
  ]);
  replay();
});
