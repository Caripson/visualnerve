import { expect, it, vi } from 'vitest';
import type { StudioRunCapture } from '../src/simulation/protocol';
import { createEmptySimulationModel } from '../src/simulation/starter';
import { StudioReplayHistory } from '../src/simulation/studio-replay';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import { StudioBehaviorRuntime } from '../src/studio/behavior-runtime';
import { emptyStudioProject } from '../src/studio/document';

function lifecycleCapture() {
  const project = emptyStudioProject();
  const binding = (id: string, definitionId: string) => ({
    id,
    definitionId,
    enabled: true,
    parameters: {},
  });
  project.scenes = [
    { id: 'a', name: 'Opening', frameCount: 3 },
    { id: 'b', name: 'Closing', frameCount: 1 },
  ];
  project.markers = [
    { id: 'restart', name: 'Restart', sceneId: 'a', frame: 0 },
    { id: 'finish', name: 'Finish', sceneId: 'b', frame: 0 },
  ];
  project.cues = [
    { id: 'again', sceneId: 'a', frame: 2, action: { kind: 'loop', markerId: 'restart' } },
  ];
  project.cast = [{ id: 'cast', name: 'Label', content: { kind: 'text', text: 'Ready' } }];
  project.sprites = ['caption', 'back', 'front'].map((id) => ({
    id,
    name: id,
    castId: 'cast',
    opacity: 1,
    transform: { xPx: 0, yPx: 0, widthPx: 24, heightPx: 12, rotationRad: 0 },
  }));
  // Channel order deliberately differs from span order, binding order and first entry order.
  project.channels = ['first', 'second'].map((id) => ({ id, sceneId: 'a', name: id }));
  project.spans = [
    { id: 'long', spriteId: 'back', channelId: 'second', firstFrame: 0, endFrame: 3 },
    { id: 'short', spriteId: 'front', channelId: 'first', firstFrame: 1, endFrame: 2 },
  ];
  project.behaviorInstances = project.sprites.map(({ id }) => ({
    ...binding(id, 'sprite'),
    spriteId: id,
  }));
  project.movieBehaviors = [binding('film', 'movie')];
  project.sceneBehaviors = project.scenes.map(({ id }) => ({
    ...binding(id, 'scene'),
    sceneId: id,
  }));
  project.frameBehaviors = project.scenes.flatMap(({ id, frameCount }) =>
    Array.from({ length: frameCount }, (_, frame) => ({
      ...binding(`${id}${frame}`, 'frame'),
      sceneId: id,
      frame,
    })),
  );
  const script = (id: string, ...events: string[]) => ({
    id,
    name: id,
    version: 4,
    source: [
      'property calls as number = 0',
      ...events.map((kind) => `on ${kind}\n  set calls to calls + 1\nend`),
    ].join('\n'),
  });
  return {
    project,
    model: createEmptySimulationModel(),
    options: { runId: 'lifecycle', durationSeconds: 1, seed: 42 },
    behaviorSources: [
      script('movie', 'moviePrepared', 'movieStarted', 'movieStopped'),
      script('scene', 'scenePrepared', 'sceneEntered', 'sceneExited'),
      script('frame', 'framePrepared', 'frameEntered', 'frameExited'),
      script('sprite', 'spriteEntered', 'spriteStep', 'spriteExited'),
    ],
  } satisfies StudioRunCapture;
}

function phases(run: StudioWorkerRun, tick: number) {
  return run
    .state()
    .behaviors!.trace.filter((row) => row.event.tick === tick)
    .map((row) => `${row.instanceId}.${row.event.kind}`);
}

function expectReplay(history: StudioReplayHistory, run: StudioWorkerRun) {
  const replay = history.prepare(run);
  let verified = false;
  for (let i = 0; i < 100 && !verified; i++) verified = replay.advance();
  expect(verified).toBe(true);
  expect(replay.candidate.replayProjection()).toEqual(run.replayProjection());
}

it('orders visits, including a same-tick loop and a jump, identically on replay', () => {
  const run = new StudioWorkerRun(lifecycleCapture());
  const history = new StudioReplayHistory();
  const initial = run.state();
  history.apply(run, { kind: 'studio-play' });
  expect(run.state().behaviors).toEqual(initial.behaviors);
  run.advance(0);
  expect(phases(run, 0)).toEqual([
    'film.moviePrepared',
    'film.movieStarted',
    'a.scenePrepared',
    'a.sceneEntered',
    'a0.framePrepared',
    'back.spriteEntered',
    'back.spriteStep',
    'caption.spriteStep',
    'a0.frameEntered',
  ]);
  history.apply(run, { kind: 'studio-pause' });
  const before = run.state().behaviors;
  history.apply(run, { kind: 'studio-preview', position: { sceneId: 'b', frame: 0 } });
  history.apply(run, { kind: 'studio-leave-preview' });
  history.apply(run, { kind: 'studio-play' });
  run.advance(99);
  expect(run.state().behaviors).toEqual(before);
  run.advance(200);
  expect(phases(run, 100)).toEqual([
    'a0.frameExited',
    'a1.framePrepared',
    'front.spriteEntered',
    'front.spriteStep',
    'back.spriteStep',
    'caption.spriteStep',
    'a1.frameEntered',
  ]);
  expect(phases(run, 200)).toEqual([
    'a1.frameExited',
    'front.spriteExited',
    'a2.framePrepared',
    'back.spriteStep',
    'caption.spriteStep',
    'a2.frameEntered',
    'a2.frameExited',
    'a0.framePrepared',
    'back.spriteStep',
    'caption.spriteStep',
    'a0.frameEntered',
  ]);
  history.apply(run, { kind: 'studio-input', intent: { kind: 'goto', markerId: 'finish' } });
  run.advance(201);
  expect(phases(run, 201)).toEqual([
    'a0.frameExited',
    'back.spriteExited',
    'a.sceneExited',
    'b.scenePrepared',
    'b.sceneEntered',
    'b0.framePrepared',
    'caption.spriteStep',
    'b0.frameEntered',
  ]);
  expect(
    run
      .state()
      .behaviors!.trace.filter((row) => row.event.tick === 201)
      .slice(0, 3),
  ).toMatchObject([
    { event: { sceneId: 'a', frame: 0, arrivalOrdinal: 4 } },
    { event: { sceneId: 'b', frame: 0, arrivalOrdinal: 5 } },
    { event: { sceneId: 'a', frame: 0, arrivalOrdinal: 4 } },
  ]);
  run.advance(run.horizonTick);
  expect(phases(run, run.horizonTick)).toEqual([
    'b0.frameExited',
    'b.sceneExited',
    'film.movieStopped',
  ]);
  const final = run.replayProjection();
  run.finalize();
  expect(run.replayProjection()).toEqual(final);
  expectReplay(history, run);
  run.reset();
  expect(run.state()).toEqual(initial);
});

it('only finalizes intentional stops or resets of a live visit and discards undelivered sends', () => {
  const capture = lifecycleCapture();
  capture.behaviorSources[0].source = `parameter recipient as text
on movieStopped
  send "closing" to sprite recipient
end`;
  const recipient = crypto.randomUUID();
  capture.project.sprites[0].id = recipient;
  capture.project.behaviorInstances![0].spriteId = recipient;
  capture.project.movieBehaviors![0].parameters = { recipient };
  const run = new StudioWorkerRun(capture);
  const initial = run.state();
  const finalize = vi.spyOn(StudioBehaviorRuntime.prototype, 'finalize');
  try {
    run.play();
    run.advance(90);
    run.pause();
    run.reset();
    expect(finalize).toHaveBeenCalledTimes(1);
    expect(run.state()).toEqual(initial);
    run.play();
    run.advance(91);
    run.finalize();
    expect(run.state().behaviors!.trace.at(-1)).toMatchObject({
      message: { name: 'closing', outcome: 'queued' },
    });
    expect(run.replayProjection().spriteMessages).toEqual([]);
    run.finalize();
    run.reset();
    run.play();
    run.advance(10);
    run.dispose();
    expect(finalize).toHaveBeenCalledTimes(2);
  } finally {
    finalize.mockRestore();
  }
});

it('attributes a failing movie stop once and lets reset recover without running it again', () => {
  const capture = lifecycleCapture();
  capture.behaviorSources[0].source = `property value as number = 1
on movieStopped
  set value to value % event.frame
end`;
  const run = new StudioWorkerRun(capture);
  const initial = run.state();
  const history = new StudioReplayHistory();
  history.apply(run, { kind: 'studio-play' });
  run.advance(0);
  history.apply(run, { kind: 'studio-pause' });
  history.apply(run, { kind: 'studio-finalize' });
  const failed = run.state();
  expect(failed).toMatchObject({
    status: 'paused',
    behaviorFault: { instanceId: 'film', line: 3, event: { kind: 'movieStopped' } },
  });
  run.finalize();
  expect(run.state()).toEqual(failed);
  expectReplay(history, run);
  run.reset();
  expect(run.state()).toEqual(initial);
});

it('shares the per-tick handler limit across movie and scene preparation', () => {
  const capture = lifecycleCapture();
  const film = capture.project.movieBehaviors![0];
  capture.project.movieBehaviors = Array.from({ length: 128 }, (_, i) => ({
    ...film,
    id: `film-${i}`,
  }));
  const run = new StudioWorkerRun(capture);
  run.play();
  run.advance(0);
  expect(run.state().behaviorFault).toMatchObject({
    event: { kind: 'scenePrepared', tick: 0 },
    message: expect.stringContaining('256 Behavior handlers'),
  });
});

it('drops outgoing span state even when its frame exit faults before sprite dispatch', () => {
  const capture = lifecycleCapture();
  capture.project.behaviorInstances![1].spanId = 'long';
  capture.behaviorSources[2].source = `on frameExited
  local invalid as number = 1 % event.frame
end`;
  const run = new StudioWorkerRun(capture);
  run.play();
  run.advance(0);
  expect(run.state().behaviors!.instanceProperties.some((row) => row.spanId === 'long')).toBe(true);
  run.advance(run.input({ kind: 'goto', markerId: 'finish' }));
  const state = run.state();
  expect(state.score.position.sceneId).toBe('b');
  expect(state.behaviorFault?.event).toMatchObject({ kind: 'frameExited', sceneId: 'a', frame: 0 });
  expect(state.behaviors!.instanceProperties.some((row) => row.spanId === 'long')).toBe(false);
  expect(phases(run, 1)).toEqual(['a0.frameExited']);
});
