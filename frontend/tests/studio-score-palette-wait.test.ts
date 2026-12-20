import { expect, it } from 'vitest';
import { createEmptySimulationModel } from '../src/simulation/starter';
import { StudioReplayHistory } from '../src/simulation/studio-replay';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import { emptyStudioProject } from '../src/studio/document';
import { projectStudioMedia } from '../src/studio/media-projection';
import { suggestedStudioPlaybackSeconds } from '../src/studio/score-duration';
import {
  StudioScoreRuntime,
  studioScoreLimits,
  type StudioScoreCue,
} from '../src/studio/score-runtime';

const start = { sceneId: 'harbor', frame: 0 };
const point = { id: 'sunset', castId: 'red', ...start, betweenMs: 200 };
const wait = { pointId: point.id, arrivalOrdinal: 1, fromTick: 0, untilTick: 600 };

function movie(...actions: StudioScoreCue['action'][]) {
  const project = emptyStudioProject();
  project.scenes = [{ id: start.sceneId, name: 'Harbor', frameCount: 30 }];
  project.markers = [
    { id: 'start', name: 'Start', ...start },
    { id: 'skip', name: 'Skip', ...start, frame: 10 },
  ];
  project.cues = actions.map((action, i) => ({ id: 'cue' + i, ...start, action }));
  project.paletteCastId = 'blue';
  project.palettePoints = [{ ...point }];
  project.cast = [
    { id: 'blue', name: 'Day', content: { kind: 'palette', colors: ['#115599', '#2211aa'] } },
    { id: 'red', name: 'Night', content: { kind: 'palette', colors: ['#aa0022', '#ee8866'] } },
  ];
  return project;
}

it('guards the duration, overlapping effects and timer overflow before scheduling', () => {
  const project = movie();
  for (const bad of [
    ...[undefined, 0, -1, 0.1, NaN, studioScoreLimits.waitDurationMs + 1].map((betweenMs) => ({
      betweenMs,
    })),
    { fadeFrames: 5 },
    { cycle: { first: 0, last: 1, intervalFrames: 1 } },
  ]) {
    project.palettePoints = [{ ...point, ...bad }];
    expect(() => new StudioScoreRuntime(project)).toThrow(/palette change/);
  }
  project.palettePoints = [point, { ...point, id: 'other' }];
  expect(() => new StudioScoreRuntime(project)).toThrow(/one palette change/);
  const score = new StudioScoreRuntime(movie());
  score.deferForPausedExplore(0, Number.MAX_SAFE_INTEGER - 1);
  const { snapshot } = score.step(Number.MAX_SAFE_INTEGER);
  expect(snapshot.fault?.code).toBe('tick-overflow');
  expect(snapshot.paletteWait).toBeUndefined();
  expect(score.nextBoundaryTick()).toBeUndefined();
});

it('plays the whole palette transition before the first residence interval at script tempo', () => {
  const project = movie();
  project.tempoPoints = [{ id: 'slow', ...start, fps: 12 }];
  const score = new StudioScoreRuntime(project);
  project.palettePoints![0].betweenMs = 100;
  expect(score.step(0).snapshot).toMatchObject({ paletteWait: wait, nextBoundaryTick: 600 });
  expect(score.nextFrameTick()).toBeUndefined();
  expect(score.step(300, [], [{ kind: 'tempo', fps: 24 }]).snapshot.paletteWait).toEqual(wait);
  expect(() => score.step(601)).toThrow(/600/);
  expect(score.step(600).events).toMatchObject([
    { kind: 'paletteReady', tick: 600, pointId: 'sunset', arrivalOrdinal: 1 },
  ]);
  expect(score.snapshot()).not.toHaveProperty('paletteWait');
  expect(score.nextFrameTick()).toBe(725);
  expect(score.step(725).snapshot.position.frame).toBe(1);
});

it.each([50, 200, 300])(
  'runs a %i ms timeout and palette in parallel, releasing after both',
  (durationMs) => {
    const project = movie({ kind: 'waitTime', durationMs }, { kind: 'waitInput' });
    const score = new StudioScoreRuntime(project);
    const earlier = Math.min(durationMs, 200) * 3;
    const later = Math.max(durationMs, 200) * 3;
    expect(suggestedStudioPlaybackSeconds(project)).toBeCloseTo(1 + later / 3000);
    expect(score.step(0).snapshot.nextBoundaryTick).toBe(earlier);
    const { events, snapshot } = score.step(earlier);
    if (earlier === later) {
      expect(events.map((row) => row.kind)).toEqual(['timeReady', 'paletteReady']);
    } else {
      expect(snapshot.nextBoundaryTick).toBe(later);
      if (durationMs > 200) expect(snapshot.inputWait?.arrivalOrdinal).toBe(1);
      else expect(snapshot.paletteWait).toEqual(wait);
      score.step(later);
    }
    expect(score.snapshot()).toMatchObject({ position: start, nextBoundaryTick: later + 100 });
    expect(score.snapshot().inputWait).toBeUndefined();
    expect(score.step(later + 100).snapshot.position.frame).toBe(1);
  },
);

it('retires alternative cues independently and lets a marker jump interrupt the palette', () => {
  const project = movie(
    { kind: 'waitInput' },
    { kind: 'waitTime', durationMs: 10, markerId: 'skip' },
  );
  const score = new StudioScoreRuntime(project);
  score.step(0);
  expect(
    score.step(30, [{ kind: 'wait-input', device: 'key', arrivalOrdinal: 1 }]).snapshot,
  ).toMatchObject({ position: start, paletteWait: wait, nextBoundaryTick: 600 });
  expect(score.step(60, [{ kind: 'goto', markerId: 'start' }]).snapshot.paletteWait).toEqual({
    ...wait,
    fromTick: 60,
    untilTick: 660,
    arrivalOrdinal: 2,
  });
  const next = score.step(90, [{ kind: 'wait-input', device: 'key', arrivalOrdinal: 1 }]);
  expect(next.events).toMatchObject([
    { kind: 'waitInput', outcome: 'ignored' },
    { kind: 'timeReady' },
    { kind: 'arrival', via: 'time', markerId: 'skip' },
  ]);
  expect(next.snapshot.nextBoundaryTick).toBe(190);
  expect(next.snapshot.paletteWait).toBeUndefined();
});

it('keeps Hold separate from the palette, re-arms on a loop and clears it on a manual step or reset', () => {
  const score = new StudioScoreRuntime(movie(), { held: true });
  const loop = { kind: 'loop-range', sceneId: start.sceneId, firstFrame: 0, endFrame: 1 } as const;
  const first = score.step(0, [loop]).snapshot;
  score.deferForPausedExplore(120, 180);
  expect(first.paletteWait).toEqual(wait);
  expect(score.snapshot().paletteWait).toEqual({ ...wait, fromTick: 60, untilTick: 660 });
  expect(score.step(660).snapshot.held).toBe(true);
  expect(score.nextBoundaryTick()).toBeUndefined();
  expect(score.step(700, [{ kind: 'resume' }]).snapshot.nextBoundaryTick).toBe(800);
  expect(score.step(800).snapshot.paletteWait).toEqual({
    ...wait,
    arrivalOrdinal: 2,
    fromTick: 800,
    untilTick: 1400,
  });
  expect(
    score.step(801, [{ kind: 'clear-loop' }, { kind: 'step-forward' }]).snapshot.paletteWait,
  ).toBeUndefined();
  expect(score.step(802, [{ kind: 'step-backward' }]).snapshot.paletteWait?.untilTick).toBe(1402);
  expect(score.reset().paletteWait).toBeUndefined();
  expect(score.step(0, [loop]).snapshot).toEqual(first);
});

it('allows a media cue to advance then freezes the sound at the marker until the palette finishes', () => {
  const project = movie({ kind: 'waitMedia', target: 'audio', targetId: 'sound', cuePointMs: 80 });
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
  project.cast.push({
    id: 'bell',
    name: 'Bell',
    content: { kind: 'media', assetId: 'asset', cuePoints: [{ timeMs: 80, name: 'Ring' }] },
  });
  project.audioClips = [
    {
      id: 'sound',
      name: 'Bell',
      sceneId: start.sceneId,
      castId: 'bell',
      firstFrame: 0,
      endFrame: 30,
      volume: 1,
    },
  ];
  const score = new StudioScoreRuntime(project);
  const sample = (tick: number) =>
    projectStudioMedia(project, {
      position: start,
      state: { status: 'running', score: score.snapshot(), trace: score.trace(), tick },
    }).audio[0];
  expect(suggestedStudioPlaybackSeconds(project)).toBeCloseTo(1.2);
  expect(score.step(0).snapshot.nextBoundaryTick).toBe(240);
  expect(sample(150)).toMatchObject({ playing: true, timeSeconds: 0.05 });
  expect(score.step(240).snapshot.paletteWait).toEqual(wait);
  expect(sample(590)).toMatchObject({ playing: false, timeSeconds: 0.08 });
  expect(score.nextFrameTick()).toBeUndefined();
  score.step(600);
  expect(sample(650).timeSeconds).toBeCloseTo(0.08 + 0.5 / 30);
  expect(sample(650).playing).toBe(true);
});

it('respects disabled lanes and budgets a separate delay on the last frame', () => {
  const project = movie({ kind: 'waitTime', durationMs: 50 });
  project.palettePoints!.push({ ...point, id: 'end', frame: 29, betweenMs: 700 });
  expect(suggestedStudioPlaybackSeconds(project)).toBeCloseTo(1.9);
  project.disabledScoreEffects = ['cues'];
  expect(suggestedStudioPlaybackSeconds(project)).toBeCloseTo(1.9);
  const last = new StudioScoreRuntime(project, { start: { ...start, frame: 29 } });
  expect(last.step(0).snapshot.nextBoundaryTick).toBe(2100);
  expect(last.step(2100).events).toMatchObject([{ kind: 'paletteReady', pointId: 'end' }]);
  expect(last.nextBoundaryTick()).toBeUndefined();
  project.disabledScoreEffects = ['palette'];
  expect(suggestedStudioPlaybackSeconds(project)).toBeCloseTo(1.05);
  const disabled = new StudioScoreRuntime(project);
  expect(disabled.step(0).snapshot.nextBoundaryTick).toBe(150);
  expect(disabled.step(150).snapshot.nextBoundaryTick).toBe(250);
});

it('freezes the sample clock on pause, isolates preview and replays a partially completed delay', () => {
  const run = new StudioWorkerRun({
    project: movie(),
    model: createEmptySimulationModel(),
    options: { durationSeconds: 3, seed: 1, runId: 'palette' },
  });
  const history = new StudioReplayHistory();
  const verify = () => {
    const replay = history.prepare(run);
    let done = false;
    for (let i = 0; i < 30 && !done; i++) done = replay.advance();
    expect(done).toBe(true);
    expect(replay.candidate.replayProjection()).toEqual(run.replayProjection());
  };
  history.apply(run, { kind: 'studio-play' });
  run.advance(300);
  history.apply(run, { kind: 'studio-pause' });
  run.advance(1000);
  expect(run.state()).toMatchObject({ tick: 300, score: { paletteWait: wait, position: start } });
  history.apply(run, { kind: 'studio-preview', position: { ...start, frame: 8 } });
  expect(run.state().preview?.position.frame).toBe(8);
  history.apply(run, { kind: 'studio-leave-preview' });
  expect(run.state().score.paletteWait).toEqual(wait);
  verify();
  history.apply(run, { kind: 'studio-play' });
  run.advance(700);
  history.apply(run, { kind: 'studio-pause' });
  expect(run.state().score.position.frame).toBe(1);
  expect(run.state().trace.filter((row) => row.kind === 'paletteReady')).toHaveLength(1);
  verify();
});
