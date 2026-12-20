import { expect, it } from 'vitest';
import { blankGraph } from '../src/model/types';
import { createEmptySimulationModel } from '../src/simulation/starter';
import { StudioReplayHistory } from '../src/simulation/studio-replay';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import { withStudioProject } from '../src/studio/authoring';
import { emptyStudioProject, getStudioProject } from '../src/studio/document';
import { projectStudioKeyframes } from '../src/studio/keyframes';
import { projectStudioMedia } from '../src/studio/media-projection';
import { motionTimes, planStudioMotion } from '../src/studio/motion-recording';
import { upsertStudioTempoPoint } from '../src/studio/score-authoring';
import { suggestedStudioPlaybackSeconds } from '../src/studio/score-duration';
import { StudioScoreRuntime } from '../src/studio/score-runtime';
import type { StudioTempoPoint } from '../src/studio/score-tempo';

const sceneId = crypto.randomUUID();
const first = { id: crypto.randomUUID(), sceneId, frame: 0 };
const transform = { xPx: 0, yPx: 0, widthPx: 40, heightPx: 30, rotationRad: 0 };

function movie(fps: number, frameCount = 301) {
  const project = emptyStudioProject();
  project.scenes = [{ id: sceneId, name: 'Opening', frameCount }];
  project.tempoPoints = [{ ...first, fps }];
  return project;
}

it('round trips a numeric point and replaces its value or preset at the same identity', () => {
  const graph = withStudioProject(blankGraph('Tempo'), movie(24));
  const point = { ...first, fps: 29.97 };
  const edited = upsertStudioTempoPoint(graph, point);
  expect(getStudioProject(JSON.parse(JSON.stringify(edited)))?.tempoPoints).toEqual([point]);
  expect(upsertStudioTempoPoint(edited, point)).toBe(edited);
  const preset = { ...first, rate: 1.25 } as const;
  expect(getStudioProject(upsertStudioTempoPoint(edited, preset))?.tempoPoints).toEqual([preset]);
  expect(() => upsertStudioTempoPoint(graph, { ...preset, id: crypto.randomUUID() })).toThrow(
    expect.objectContaining({ code: 'STUDIO_TEMPO_FRAME_IN_USE' }),
  );
});

it('rejects invalid, missing and ambiguous speeds in both the project and worker', () => {
  const project = movie(24);
  for (const speed of [
    {},
    { rate: 3 },
    { rate: 1, fps: 30 },
    { rate: 1, fps: undefined },
    ...[0, 0.999, 3000.01, Infinity, NaN, '24', null].map((fps) => ({ fps })),
  ]) {
    project.tempoPoints = [{ ...first, ...speed } as StudioTempoPoint];
    expect(() => withStudioProject(blankGraph('Invalid'), project)).toThrow(
      expect.objectContaining({ status: 422 }),
    );
    expect(() => new StudioScoreRuntime(project)).toThrow(/Score tempo/);
  }
});

it.each([1, 23.976, 24, 29.97, 31, 31.25, 3000])(
  'captures %s fps and rounds cumulative time without dropping an arrival',
  (fps) => {
    const project = movie(fps);
    const score = new StudioScoreRuntime(project);
    project.tempoPoints![0].fps = 2;
    expect(score.tempo).toEqual({ authoredFrameTempo: fps, frameTempo: fps });
    for (let frame = 0; frame <= 300; frame++) {
      const tick = Math.round((frame * 3000) / fps);
      if (score.nextBoundaryTick() !== tick)
        throw new Error('Unexpected arrival at frame ' + frame);
      score.step(tick);
    }
    expect(score.snapshot()).toMatchObject({ arrivalOrdinal: 301, position: { frame: 300 } });
    expect(score.nextBoundaryTick()).toBeUndefined();
  },
);

it('counts the last single-tick frame in the model horizon and honours lane switches', () => {
  const project = movie(3000, 3001);
  expect(suggestedStudioPlaybackSeconds(project)).toBe(1.001);
  project.cues = [{ ...first, id: 'wait', action: { kind: 'waitTime', durationMs: 25 } }];
  expect(suggestedStudioPlaybackSeconds(project)).toBeCloseTo(1.026, 10);
  project.disabledScoreEffects = ['cues', 'tempo'];
  expect(suggestedStudioPlaybackSeconds(project)).toBe(3001 / 30);
  expect(new StudioScoreRuntime(project).step(0).snapshot.nextBoundaryTick).toBe(100);
});

it('restores a saved point before its frame script and gives the override a full interval on replay', () => {
  const project = movie(24);
  project.tempoPoints!.push(
    { id: 'entry', sceneId, frame: 1, fps: 29.97 },
    { id: 'restore', sceneId, frame: 2, fps: 31.25 },
    { id: 'preset', sceneId, frame: 3, rate: 1.25 },
  );
  const bind = (id: string) => ({ id, definitionId: id, enabled: true, parameters: {} });
  project.movieBehaviors = [bind('opening')];
  project.frameBehaviors = [{ ...bind('read'), sceneId, frame: 1 }];
  const run = new StudioWorkerRun({
    project,
    model: createEmptySimulationModel(),
    options: { durationSeconds: 4, seed: 1, runId: 'tempo' },
    behaviorSources: [
      { id: 'opening', name: 'Opening', version: 4, source: 'on startMovie\n puppetTempo 12\nend' },
      {
        id: 'read',
        name: 'Read',
        version: 4,
        source: 'on frameEntered\n local seen as decimal = frameTempo()\n puppetTempo 1\nend',
      },
    ],
  });
  const history = new StudioReplayHistory();
  history.apply(run, { kind: 'studio-play' });
  run.advance(250);
  const early = run.state();
  expect(early.behaviorFault).toBeUndefined();
  expect(early.behaviors!.trace.find((row) => row.event.kind === 'frameEntered')).toMatchObject({
    frameTempo: 29.97,
    authoredFrameTempo: 29.97,
  });
  // The initial 100-tick delay was rounded down from 100.1001. The entry
  // script still gets the entire second at its new speed.
  expect(early.score).toMatchObject({ nextBoundaryTick: 3250, scriptTempoFps: 1 });
  run.advance(3250);
  expect(run.state().score.scriptTempoFps).toBeUndefined();
  expect(run.state().score.nextBoundaryTick).toBe(3346);
  run.advance(3346);
  expect(run.state().score.nextBoundaryTick).toBe(3426);
  history.apply(run, { kind: 'studio-pause' });
  const verify = history.prepare(run);
  let done = false;
  for (let i = 0; i < 30 && !done; i++) done = verify.advance();
  expect(done).toBe(true);
  expect(verify.candidate.replayProjection()).toEqual(run.replayProjection());
});

it('samples a late GIF placement at the same tick during playback, direct seek and scrub', () => {
  const project = movie(23.976, 50);
  const frames = [1460, 100].map((delayMs, i) => ({ delayMs, assetId: String(i) }));
  project.cast = [{ id: 'cast', name: 'Dial', content: { kind: 'animatedGif', frames } }];
  project.sprites = [{ id: 'dial', castId: 'cast', name: 'Dial', opacity: 1, transform }];
  project.channels = [{ id: 'channel', sceneId, name: 'Dial' }];
  project.spans = [
    { id: 'dialSpan', spriteId: 'dial', channelId: 'channel', firstFrame: 1, endFrame: 50 },
  ];
  // Arrival 36 rounds up and arrival 1 rounds down, giving 4380 ticks
  // instead of the 4379 obtained by rounding only the span length.
  const score = new StudioScoreRuntime(project);
  for (let i = 0; i <= 36; i++) score.step(score.nextBoundaryTick()!);
  const start = { sceneId, frame: 36 };
  expect(score.snapshot().gifFrames?.[0].frame).toBe(1);
  const seek = new StudioScoreRuntime(project, { start });
  expect(seek.step(0).snapshot.gifFrames).toEqual(score.snapshot().gifFrames);
  expect(projectStudioKeyframes(project, start).get('dial')?.gifFrame).toBe(1);
  const times = motionTimes(project, planStudioMotion(project, sceneId, 1, ['dialSpan']));
  expect(times[35]).toBe(Math.round((35 * 3000) / 23.976) / 3);
});

it('keeps the wait clock independent and samples audio on alternating one- and two-tick intervals', () => {
  const project = movie(2000, 5);
  project.cues = [{ ...first, id: 'wait', action: { kind: 'waitTime', durationMs: 10 } }];
  project.mediaAssets = [
    {
      id: 'asset',
      formatVersion: 1,
      kind: 'audio',
      encoding: 'base64',
      mime: 'audio/wav',
      sha256: '0'.repeat(64),
      byteLength: 1,
      data: 'AA==',
      durationMs: 1000,
    },
  ];
  project.cast = [{ id: 'cast', name: 'Bell', content: { kind: 'media', assetId: 'asset' } }];
  project.audioClips = [
    { id: 'sound', name: 'Bell', sceneId, castId: 'cast', firstFrame: 0, endFrame: 5, volume: 1 },
  ];
  const score = new StudioScoreRuntime(project);
  const sample = (tick: number) =>
    projectStudioMedia(project, {
      position: score.snapshot().position,
      state: { status: 'running', score: score.snapshot(), trace: score.trace(), tick },
    }).audio[0];
  expect(score.step(0).snapshot.nextBoundaryTick).toBe(30);
  expect(sample(29)).toMatchObject({ playing: false, timeSeconds: 0 });
  expect(score.step(30).snapshot.nextBoundaryTick).toBe(32);
  expect(sample(30)).toMatchObject({ playing: true, timeSeconds: 0, playbackRate: 2000 / 30 });
  expect(sample(31).timeSeconds).toBeCloseTo(0.5 / 30, 12);
  expect(score.step(32).snapshot.nextBoundaryTick).toBe(33);
  expect(sample(32).timeSeconds).toBeCloseTo(1 / 30, 12);
  expect(score.step(33).snapshot.nextBoundaryTick).toBe(35);
  expect(sample(33).timeSeconds).toBeCloseTo(2 / 30, 12);
});
