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
  type StudioScoreWaitDevice,
} from '../src/studio/score-runtime';

const start = { sceneId: 'scene', frame: 0 };
const input = (device: StudioScoreWaitDevice = 'pointer', arrivalOrdinal = 1) =>
  ({ kind: 'wait-input', device, arrivalOrdinal }) as const;
const waitInput = { kind: 'waitInput' } as const;
const waitTime = { kind: 'waitTime', durationMs: 200 } as const;
const waitSignal = { kind: 'wait', signal: 'done' } as const;
const waitMedia = { kind: 'waitMedia', target: 'audio', targetId: 'sound' } as const;

function movie(...actions: StudioScoreCue['action'][]) {
  const project = emptyStudioProject();
  project.scenes = [{ id: start.sceneId, name: 'Opening', frameCount: 30 }];
  project.markers = [
    { id: 'again', name: 'Repeat', ...start },
    { id: 'out', name: 'Exit', sceneId: start.sceneId, frame: 22 },
  ];
  project.cues = actions.map((action, i) => ({ id: 'cue' + i, ...start, action }));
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
      durationMs: 200,
    },
  ];
  project.cast = [{ id: 'cast', name: 'Bell', content: { kind: 'media', assetId: 'asset' } }];
  project.audioClips = [
    {
      id: 'sound',
      name: 'Bell',
      sceneId: start.sceneId,
      castId: 'cast',
      firstFrame: 0,
      endFrame: 6,
      volume: 1,
    },
  ];
  return project;
}

it('guards the duration, device and one input and timed wait of each kind per frame', () => {
  for (const durationMs of [0, -1, 1.1, Number.NaN, studioScoreLimits.waitDurationMs + 1])
    expect(() => new StudioScoreRuntime(movie({ kind: 'waitTime', durationMs }))).toThrow(
      /milliseconds/,
    );
  expect(
    () => new StudioScoreRuntime(movie({ ...waitInput, device: 'any' as StudioScoreWaitDevice })),
  ).toThrow(/pointer/);
  expect(() => new StudioScoreRuntime(movie(waitInput, waitInput))).toThrow(/one input/);
  expect(() => new StudioScoreRuntime(movie(waitTime, waitTime))).toThrow(/one timed/);
  for (const durationMs of [1, studioScoreLimits.waitDurationMs]) {
    const score = new StudioScoreRuntime(movie({ kind: 'waitTime', durationMs }));
    expect(score.step(0).snapshot.nextBoundaryTick).toBe(durationMs * 3);
  }
});

it.each(['pointer', 'key'] as const)(
  'accepts %s once per visit and ignores late or duplicate inputs',
  (device) => {
    const project = movie({ ...waitInput, device, markerId: 'again' }, waitTime);
    const score = new StudioScoreRuntime(project);
    const first = score.step(0).snapshot;
    expect(first.inputWait).toEqual({
      device,
      markerId: 'again',
      arrivalOrdinal: 1,
      fromTick: 0,
      cueId: 'cue0',
    });
    expect(first.timeWait).toEqual({
      arrivalOrdinal: 1,
      fromTick: 0,
      untilTick: 600,
      cueId: 'cue1',
    });
    expect(score.step(1, [input(device === 'pointer' ? 'key' : 'pointer')]).events).toMatchObject([
      { kind: 'waitInput', outcome: 'ignored' },
    ]);
    const { events, snapshot } = score.step(30, [input(device), input(device)]);
    expect(events).toMatchObject([
      { kind: 'waitInput', device, outcome: 'matched', cueId: 'cue0', arrivalOrdinal: 1 },
      { kind: 'arrival', via: 'input', cueId: 'cue0', markerId: 'again', arrivalOrdinal: 2 },
      { kind: 'cue' },
      { kind: 'cue' },
      { kind: 'waitInput', device, outcome: 'ignored', arrivalOrdinal: 2 },
    ]);
    expect(snapshot.inputWait?.arrivalOrdinal).toBe(2);
    expect(snapshot.nextBoundaryTick).toBe(630);
    expect(score.step(600, [input(device)]).snapshot.inputWait?.arrivalOrdinal).toBe(2);
    expect(score.step(630, [input(device, 2)]).snapshot.inputWait?.arrivalOrdinal).toBe(3);
    expect(score.trace().some((row) => row.kind === 'timeReady')).toBe(false);
    expect(score.reset()).toMatchObject({ arrivalOrdinal: 0, nextBoundaryTick: 0 });
    expect(score.snapshot()).not.toHaveProperty('inputWait');
    expect(score.snapshot()).not.toHaveProperty('timeWait');
    expect(score.step(0).snapshot).toEqual(first);
  },
);

it('blocks scheduled sound until a timed wait finishes, then resumes at the active tempo', () => {
  const project = movie(waitTime);
  project.tempoPoints = [{ id: 'fast', rate: 2, ...start }];
  const score = new StudioScoreRuntime(project);
  const sample = (tick: number) =>
    projectStudioMedia(project, {
      position: start,
      state: { status: 'running', score: score.snapshot(), trace: score.trace(), tick },
    }).audio[0];
  expect(score.step(0).snapshot.nextBoundaryTick).toBe(600);
  expect(score.nextFrameTick()).toBeUndefined();
  expect(sample(599)).toMatchObject({ playing: false, timeSeconds: 0 });
  expect(() => score.step(601)).toThrow(/600/);
  expect(score.step(600).events).toMatchObject([{ kind: 'timeReady', cueId: 'cue0', tick: 600 }]);
  expect(score.nextFrameTick()).toBe(650);
  expect(sample(625)).toMatchObject({ playing: true, timeSeconds: 0.5 / 30, playbackRate: 2 });
  expect(score.step(650).snapshot.position.frame).toBe(1);
});

it('rearms both waits on a loop and uses script tempo only after the release', () => {
  const score = new StudioScoreRuntime(movie(waitInput, { ...waitTime, durationMs: 1 }));
  score.step(0, [{ kind: 'loop-range', sceneId: start.sceneId, firstFrame: 0, endFrame: 1 }]);
  const timed = score.step(1, [], [{ kind: 'tempo', fps: 24 }]).snapshot;
  expect(timed).toMatchObject({ nextBoundaryTick: 3, scriptTempoFps: 24 });
  expect(score.step(3).snapshot.nextBoundaryTick).toBe(128);
  expect(score.step(128).snapshot).toMatchObject({
    position: start,
    inputWait: { arrivalOrdinal: 2 },
    timeWait: { fromTick: 128, untilTick: 131 },
  });
  expect(score.step(129, [input('key', 1)]).snapshot.nextBoundaryTick).toBe(131);
  expect(score.step(130, [input('key', 2)]).snapshot.nextBoundaryTick).toBe(255);
  expect(score.step(131).events).toEqual([]);
});

it('reports clock overflow before publishing an unreachable timer deadline', () => {
  const score = new StudioScoreRuntime(movie(waitTime));
  score.deferForPausedExplore(0, Number.MAX_SAFE_INTEGER - 1);
  const { snapshot } = score.step(Number.MAX_SAFE_INTEGER);
  expect(snapshot.fault).toMatchObject({ code: 'tick-overflow', cueId: 'cue0' });
  expect(snapshot).not.toHaveProperty('timeWait');
  expect(score.nextBoundaryTick()).toBeUndefined();
});

it('keeps Hold independent of a timeout and moves its clock forward during paused Explore', () => {
  const score = new StudioScoreRuntime(movie(waitTime, waitInput), { held: true });
  const frozen = score.step(0).snapshot;
  score.deferForPausedExplore(150, 300);
  expect(frozen.timeWait?.untilTick).toBe(600);
  expect(score.snapshot()).toMatchObject({
    inputWait: { fromTick: 150 },
    timeWait: { fromTick: 150, untilTick: 750 },
    nextBoundaryTick: 750,
  });
  expect(score.step(750).snapshot).toMatchObject({ held: true, position: start });
  expect(score.nextBoundaryTick()).toBeUndefined();
  expect(score.step(751, [input()]).events).toMatchObject([
    { kind: 'waitInput', outcome: 'ignored' },
  ]);
  expect(score.step(800, [{ kind: 'resume' }]).snapshot.nextBoundaryTick).toBe(900);
});

it('clears deadlines on navigation and keeps a preview independent of the live wait', () => {
  const score = new StudioScoreRuntime(movie({ ...waitTime, markerId: 'out' }, waitInput));
  const before = score.step(0).snapshot;
  expect(score.seekPreview({ ...start, frame: 22 }).position.frame).toBe(22);
  expect(score.snapshot()).toEqual(before);
  expect(score.step(30, [{ kind: 'step-forward' }]).snapshot.nextBoundaryTick).toBe(130);
  expect(score.step(31, [input('key')]).events).toMatchObject([
    { kind: 'waitInput', outcome: 'ignored' },
  ]);
  expect(score.step(40, [{ kind: 'step-backward' }]).snapshot.nextBoundaryTick).toBe(640);
  expect(score.step(600).events).toEqual([]);
  expect(score.step(640).events).toMatchObject([
    { kind: 'timeReady', cueId: 'cue0' },
    { kind: 'arrival', via: 'time', markerId: 'out', cueId: 'cue0', position: { frame: 22 } },
  ]);
});

it('resolves simultaneous waits in accepted input order, then by media, then timeout', () => {
  const project = movie(waitTime, waitSignal, waitMedia, waitInput);
  const signal = { kind: 'signal', signal: 'done' } as const;
  for (const intents of [[], [input(), signal], [signal, input('key')]]) {
    const score = new StudioScoreRuntime(project);
    score.step(0);
    const { events, snapshot } = score.step(600, intents);
    expect(events[0]).toMatchObject(
      intents.length === 0
        ? { kind: 'mediaReady', cueId: 'cue2' }
        : intents[0].kind === 'signal'
          ? { kind: 'signal', outcome: 'matched' }
          : { kind: 'waitInput', outcome: 'matched' },
    );
    if (intents.length) expect(events[1]).toMatchObject({ outcome: 'ignored' });
    expect(events).toHaveLength(intents.length || 1);
    expect(snapshot).toMatchObject({
      waits: [],
      mediaOffsets: [{ targetId: 'sound', extraTicks: 600 }],
      nextBoundaryTick: 700,
    });
    for (const key of ['inputWait', 'timeWait', 'mediaWait'])
      expect(snapshot).not.toHaveProperty(key);
  }
});

it('allows time for interaction when a frame has no automatic release', () => {
  for (const wait of [waitSignal, waitInput]) {
    const project = movie(wait, waitTime);
    expect(suggestedStudioPlaybackSeconds(project)).toBeCloseTo(1.2);
    project.cues![1].frame = 1;
    expect(suggestedStudioPlaybackSeconds(project)).toBe(60);
    project.disabledScoreEffects = ['cues'];
    expect(suggestedStudioPlaybackSeconds(project)).toBe(1);
    project.disabledScoreEffects = [];
    project.scenes[0].frameCount = 3600;
    expect(suggestedStudioPlaybackSeconds(project)).toBeCloseTo(120.2);
  }
  expect(suggestedStudioPlaybackSeconds(movie(waitSignal, waitMedia))).toBeCloseTo(1.2);
});

it('preserves partial media progress on an earlier timeout and budgets only the first deadline', () => {
  const project = movie(waitInput, waitMedia, { kind: 'waitTime', durationMs: 90 });
  expect(suggestedStudioPlaybackSeconds(project)).toBeCloseTo(1.09);
  const score = new StudioScoreRuntime(project);
  expect(score.step(0).snapshot.nextBoundaryTick).toBe(270);
  expect(score.step(270).snapshot).toMatchObject({
    nextBoundaryTick: 370,
    mediaOffsets: [{ targetId: 'sound', extraTicks: 270 }],
  });
  expect(score.trace().at(-1)).toMatchObject({ kind: 'timeReady' });
  project.cues!.reverse();
  expect(suggestedStudioPlaybackSeconds(project)).toBeCloseTo(1.09);
  project.disabledScoreEffects = ['cues'];
  expect(suggestedStudioPlaybackSeconds(project)).toBe(1);
  expect(new StudioScoreRuntime(project).step(0).snapshot.nextBoundaryTick).toBe(100);
});

it('replays a timeout and an input release from the worker clock after pausing and resuming', () => {
  const project = movie({ kind: 'waitTime', durationMs: 5 });
  project.cues!.push({ id: 'next', ...start, frame: 1, action: waitInput });
  const run = new StudioWorkerRun({
    project,
    model: createEmptySimulationModel(),
    options: { durationSeconds: 5, seed: 1, runId: 'test' },
  });
  const history = new StudioReplayHistory();
  history.apply(run, { kind: 'studio-play' });
  run.advance(9);
  history.apply(run, { kind: 'studio-pause' });
  expect(run.state().score.timeWait?.untilTick).toBe(15);
  history.apply(run, { kind: 'studio-play' });
  run.advance(115);
  expect(run.state().score.inputWait?.arrivalOrdinal).toBe(2);
  const tick = history.apply(run, { kind: 'studio-input', intent: input('key', 2) });
  run.advance(tick + 100);
  history.apply(run, { kind: 'studio-pause' });
  expect(run.state().score.position.frame).toBe(2);
  const verify = history.prepare(run);
  let done = false;
  for (let i = 0; i < 30 && !done; i++) done = verify.advance();
  expect(done).toBe(true);
  expect(verify.candidate.replayProjection()).toEqual(run.replayProjection());
});
