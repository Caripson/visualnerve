import { expect, it } from 'vitest';
import { blankGraph } from '../src/model/types';
import { studioBehaviorTrialCommand } from '../src/storage/studio-behavior-trial-command';
import type { StudioRunCapture, StudioRuntimeIntent } from '../src/simulation/protocol';
import { createEmptySimulationModel } from '../src/simulation/starter';
import { StudioReplayHistory } from '../src/simulation/studio-replay';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import {
  evaluateStudioBehaviorTrial,
  studioBehaviorTraceTrialSeed,
} from '../src/studio/behavior-diagnostics';
import { StudioBehaviorRuntime } from '../src/studio/behavior-runtime';
import { suggestedStudioPlaybackSeconds } from '../src/studio/score-duration';
import { StudioScoreRuntime } from '../src/studio/score-runtime';
import { emptyStudioProject } from '../src/studio/document';
import { projectStudioMedia } from '../src/studio/media-projection';
import { StudioMediaTransport } from '../src/studio/media-transport';

const screen = '55555555-5555-4555-8555-555555555555';

function film(opening: string, press = 'pause sound 1'): StudioRunCapture {
  const project = emptyStudioProject();
  project.scenes = [
    { id: 'a', name: 'Film', frameCount: 300 },
    { id: 'b', name: 'Credits', frameCount: 2 },
  ];
  project.markers = [
    { id: 'again', name: 'Again', sceneId: 'a', frame: 0 },
    { id: 'end', name: 'Credits', sceneId: 'b', frame: 0 },
  ];
  project.channels = [{ id: 'track', sceneId: 'a', name: 'Picture' }];
  const base = {
    formatVersion: 1,
    encoding: 'base64',
    data: 'AA==',
    byteLength: 1,
    sha256: '0'.repeat(64),
  } as const;
  project.mediaAssets = [
    {
      ...base,
      id: 'video',
      kind: 'video',
      mime: 'video/webm',
      widthPx: 30,
      heightPx: 30,
      durationMs: 6000,
    },
    { ...base, id: 'music', kind: 'audio', mime: 'audio/wav', durationMs: 2000 },
    { ...base, id: 'click', kind: 'audio', mime: 'audio/wav', durationMs: 150 },
  ];
  project.cast = project.mediaAssets.map(({ id }) => ({
    id,
    name: id,
    content: { kind: 'media', assetId: id },
  }));
  project.cast.push({ id: 'control', name: 'Button', content: { kind: 'text', text: 'Press' } });
  project.sprites = [screen, 'button'].map((id) => ({
    id,
    name: id,
    castId: id === screen ? 'video' : 'control',
    opacity: 1,
    transform: { xPx: 0, yPx: 0, widthPx: 30, heightPx: 30, rotationRad: 0 },
  }));
  project.spans = [
    {
      id: 'span',
      spriteId: screen,
      channelId: 'track',
      firstFrame: 0,
      endFrame: 300,
      mediaVolume: 0.6,
    },
  ];
  const binding = (id: string) => ({
    id,
    definitionId: id,
    enabled: true,
    parameters: { screen },
  });
  project.movieBehaviors = [binding('opening')];
  project.behaviorInstances = [{ ...binding('button'), spriteId: 'button' }];
  const script = (id: string, event: string, body: string) => ({
    id,
    name: id,
    version: 4,
    source: 'parameter screen as text\non ' + event + '\n' + body + '\nend',
  });
  return {
    project,
    behaviorSources: [
      script('opening', 'startMovie', opening),
      script('button', 'spriteActivated', press),
    ],
    model: createEmptySimulationModel(),
    options: { durationSeconds: 12, seed: 1, runId: 'cinema' },
  };
}

function play(capture: StudioRunCapture) {
  const run = new StudioWorkerRun(capture);
  const history = new StudioReplayHistory();
  history.apply(run, { kind: 'studio-play' });
  function advance(tick: number) {
    for (let i = 0; i < 200; i++) {
      if (!run.advance(tick)) continue;
      const state = run.state();
      expect(state.behaviorFault).toBeUndefined();
      expect(state.score.fault).toBeUndefined();
      return state.behaviors?.media;
    }
    throw new Error('Pending boundary');
  }
  const input = (intent: StudioRuntimeIntent) =>
    advance(history.apply(run, { kind: 'studio-input', intent }));
  const press = () => input({ kind: 'sprite-activate', spriteId: 'button', input: 'api' });
  const view = (preview = false) => {
    const state = run.state();
    return projectStudioMedia(capture.project, { position: state.score.position, state, preview });
  };
  function verify() {
    history.apply(run, { kind: 'studio-pause' });
    const verification = history.prepare(run);
    let done = false;
    for (let i = 0; i < 200 && !done; i++) done = verification.advance();
    expect(done).toBe(true);
    expect(verification.candidate.replayProjection()).toEqual(run.replayProjection());
  }
  advance(0);
  return { advance, run, view, input, press, verify };
}

const opening = 'hold score\nset movieRate of sprite screen to 1\nplay sound 1 member "music"';

it('keeps movieTime independent of Score, freezes on global pause and verifies a captured replay', () => {
  const capture = film(
    opening,
    'set movieRate of sprite screen to 0\nset movieTime of sprite screen to 180\npuppetTempo 24\npause sound 1\nplay sound 2 member "click"',
  );
  const { advance, run, press, view, verify } = play(capture);
  expect(advance(1499)?.videos[0].movieTime).toBe(29);
  expect(advance(1500)?.videos[0]).toMatchObject({ movieTime: 30, movieRate: 1, timeSeconds: 0.5 });
  expect(view().videos.get(screen)).toMatchObject({
    volume: 0.6,
    playing: true,
    timeSeconds: 0.5,
  });
  const paused = press()!;
  expect(run.state().score).toMatchObject({
    held: true,
    position: { frame: 0 },
    scriptTempoFps: 24,
  });
  expect(paused.videos[0]).toMatchObject({
    movieTime: 180,
    movieRate: 0,
    timeSeconds: 3,
    status: 'paused',
  });
  expect(view().audio).toMatchObject([
    { soundChannel: 1, playing: false },
    { soundChannel: 2, playing: true },
  ]);
  expect(view(true).audio).toEqual([]);
  expect(view(true).videos.get(screen)).toMatchObject({ timeSeconds: 0, playing: false });
  expect(advance(6000)).toMatchObject({
    videos: paused.videos,
    sounds: [paused.sounds[0], { status: 'ended', timeSeconds: 0.15 }],
  });
  const clicked = press()!;
  expect(clicked.sounds[1].revision).toBeGreaterThan(paused.sounds[1].revision);
  expect(clicked.sounds[1].timeSeconds).toBe(0);
  verify();
  expect(view().audio[1].playing).toBe(false);
  run.reset();
  expect(run.state().behaviors?.media).toBeUndefined();
});

it('plays independently through a waiting cue and releases the sprite when the scene closes', () => {
  const capture = film(opening.replace('hold score', 'puppetTempo 24'));
  capture.project.cues = [
    { id: 'wait', sceneId: 'a', frame: 0, action: { kind: 'wait', signal: 'ready' } },
  ];
  const { advance, run, view, input, verify } = play(capture);
  expect(advance(3000)).toMatchObject({
    videos: [{ movieTime: 60 }],
    sounds: [{ timeSeconds: 1 }],
  });
  expect(run.state().score.waits).toMatchObject([{ signal: 'ready' }]);
  expect(view().videos.get(screen)).toMatchObject({ playing: true, playbackRate: 1 });
  expect(view().audio[0].playing).toBe(true);
  input({ kind: 'signal', signal: 'ready' });
  expect(advance(4500)?.videos[0].movieTime).toBe(90);
  expect(input({ kind: 'goto', markerId: 'end' })).toBeUndefined();
  expect(input({ kind: 'goto', markerId: 'again' })).toBeUndefined();
  verify();
});

it('preserves fractional time at takeover and releases a video at span exit, then resets sound on scene change', () => {
  const capture = film('play sound 1 member "music"', 'set movieRate of sprite screen to 0');
  Object.assign(capture.project.spans[0], { sourceOffsetFrames: 30, endFrame: 3 });
  const { advance, press, run, input, verify } = play(capture);
  advance(145);
  const frozen = press()!.videos[0];
  expect(frozen.timeSeconds).toBeCloseTo(1 + run.tick / 3000, 10);
  expect(advance(299)?.videos[0]).toEqual(frozen);
  expect(advance(300)).toMatchObject({ videos: [], sounds: [{ status: 'playing' }] });
  expect(press()?.videos).toEqual([]);
  expect(input({ kind: 'goto', markerId: 'end' })).toBeUndefined();
  expect(input({ kind: 'goto', markerId: 'again' })).toBeUndefined();
  expect(press()?.videos[0].movieRate).toBe(0);
  verify();
});

it('clamps a seek at the end, requires a rewind and resumes at fractional speed in a fresh run', () => {
  const { advance, press, view } = play(
    film(
      'hold score\nset movieTime of sprite screen to 600\nset movieRate of sprite screen to 1',
      'set movieTime of sprite screen to 1\nset movieRate of sprite screen to 0.5',
    ),
  );
  expect(advance(100)?.videos[0]).toMatchObject({ status: 'ended', timeSeconds: 6, movieRate: 0 });
  press();
  expect(view().videos.get(screen)).toMatchObject({
    timeSeconds: 1 / 60,
    playing: true,
    playbackRate: 0.5,
  });
  expect(advance(200)?.videos[0].movieTime).toBe(1);
  expect(advance(201)?.videos[0].movieTime).toBe(2);
});

it('mixes Score and script audio separately and advances a muted queue across exact sample boundaries', () => {
  const capture = film(
    'hold score\nset volume of sound 8 to 0.4\nset mute of sound 8 to true\nqueue sound 8 member "click"\nqueue sound 8 member "music"\nqueue sound 8 member "click"',
    'set mute of sound 8 to false',
  );
  capture.project.audioClips = [
    {
      id: 'audio',
      castId: 'music',
      sceneId: 'a',
      name: 'Score',
      firstFrame: 0,
      endFrame: 30,
      volume: 0.2,
    },
  ];
  const { advance, press, view, verify } = play(capture);
  expect(view().audio).toMatchObject([
    { volume: 0.2, playing: false },
    { volume: 0, playing: true },
  ]);
  const start = advance(449)!.sounds[0];
  expect(start.queue).toEqual(['music', 'click']);
  start.queue.length = 0;
  expect(advance(450)?.sounds[0]).toMatchObject({
    castId: 'music',
    timeSeconds: 0,
    queue: ['click'],
  });
  press();
  expect(view().audio[1]).toMatchObject({ volume: 0.4, playing: true });
  expect(advance(6600)?.sounds[0]).toMatchObject({ castId: 'click', timeSeconds: 0.05, queue: [] });
  expect(advance(6900)?.sounds[0].status).toBe('ended');
  verify();
});

it('accounts for multiple loops in one observation, pauses the queue, then stops and restarts the current sound', () => {
  const transport = new StudioMediaTransport(film(opening).project);
  const where = { channel: 1, line: 1, column: 1 };
  transport.sound({ ...where, kind: 'playSound', member: 'click' }, 0);
  transport.sound({ ...where, kind: 'setSoundLoop', enabled: true }, 0);
  transport.sound({ ...where, kind: 'queueSound', member: 'music' }, 0);
  const at = (tick: number) => transport.snapshot(tick)!.sounds[0];
  expect(at(4500000300)).toMatchObject({ castId: 'click', timeSeconds: 0.1, queue: ['music'] });
  expect(at(0).timeSeconds).toBe(0);
  transport.sound({ ...where, kind: 'pauseSound' }, 750);
  transport.sound({ ...where, kind: 'setSoundLoop', enabled: false }, 770);
  expect(at(1200)).toMatchObject({ status: 'paused', timeSeconds: 0.1, queue: ['music'] });
  transport.sound({ ...where, kind: 'resumeSound' }, 1200);
  expect(at(1350)).toMatchObject({ castId: 'music', timeSeconds: 0 });
  transport.sound({ ...where, kind: 'queueSound', member: 'click' }, 1360);
  transport.sound({ ...where, kind: 'stopSound' }, 1370);
  expect(at(1400)).toMatchObject({ status: 'stopped', timeSeconds: 0, queue: [] });
  transport.sound({ ...where, kind: 'resumeSound' }, 1400);
  expect(at(1700)).toMatchObject({ castId: 'music', timeSeconds: 0.1, status: 'playing' });
});

it('bounds each of eight queues and replaces the playing member without retaining stale entries', () => {
  const transport = new StudioMediaTransport(film(opening).project);
  for (let channel = 1; channel <= 8; channel++) {
    const queue = { channel, line: 1, column: 1, kind: 'queueSound', member: 'click' } as const;
    for (let i = 0; i <= 32; i++) transport.sound(queue, 0);
    expect(() => transport.sound(queue, 0)).toThrow('32');
    transport.sound({ ...queue, kind: 'playSound', member: 'music' }, 20);
  }
  const snapshot = transport.snapshot(20)!;
  expect(snapshot.sounds).toHaveLength(8);
  expect(snapshot.sounds.every((s) => s.queue.length === 0 && s.castId === 'music')).toBe(true);
});

it('fades from zero at the channel level and defers only the last pan while Score is held', () => {
  const capture = film(
    `hold score
    set volume of sound 1 to 0.8
    set pan of sound 1 to -100
    play sound 1 member "click"
    queue sound 1 member "music"
    fade in sound 1
    set pan of sound 1 to 91
    set pan of sound 1 to 0
    play sound 8 member "music"
    set pan of sound 8 to 100
    fade out sound 8 over 2000 ms`,
  );
  const { advance, view, run, verify } = play(capture);
  const started = advance(0)!;
  expect(started.sounds).toMatchObject([
    {
      channel: 1,
      pan: -100,
      volume: 0,
      pendingPan: 0,
      fade: { from: 0, to: 0.8, startTick: 0, endTick: 3000 },
    },
    { channel: 8, pan: 100, volume: 1, fade: { from: 1, to: 0, startTick: 0, endTick: 6000 } },
  ]);
  started.sounds[0].fade!.to = 1;
  expect(advance(1500)?.sounds).toMatchObject([
    { channel: 1, castId: 'music', pan: -100, volume: 0.4, pendingPan: 0 },
    { channel: 8, pan: 100, volume: 0.75 },
  ]);
  expect(view().audio).toMatchObject([
    { pan: -100, volume: 0.4, fade: { to: 0.8, remainingSeconds: 0.5 } },
    { pan: 100, volume: 0.75, fade: { to: 0, remainingSeconds: 1.5 } },
  ]);
  expect(advance(2999)?.sounds[0].pan).toBe(-100);
  const first = advance(3000)!.sounds[0];
  expect(first).toMatchObject({ pan: 0, volume: 0.8 });
  expect(first).not.toHaveProperty('pendingPan');
  expect(first).not.toHaveProperty('fade');
  expect(run.state().score.held).toBe(true);
  verify();
  expect(view().audio[1]).toMatchObject({ volume: 0.5, playing: false });
  expect(view().audio[1]).not.toHaveProperty('fade');
  expect(run.state().behaviors?.media?.sounds[1].fade?.endTick).toBe(6000);
});

it('keeps the channel envelope running through mute, pause, loops and stop without restarting the source', () => {
  const transport = new StudioMediaTransport(film(opening).project);
  const where = { channel: 1, line: 1, column: 1 };
  const at = (tick: number) => transport.snapshot(tick)!.sounds[0];
  transport.sound({ ...where, kind: 'playSound', member: 'click' }, 0);
  transport.sound({ ...where, kind: 'setSoundLoop', enabled: true }, 0);
  transport.sound({ ...where, kind: 'fadeOutSound', durationMs: 1000 }, 0);
  transport.sound({ ...where, kind: 'setSoundMute', enabled: true }, 120);
  transport.sound({ ...where, kind: 'pauseSound' }, 600);
  expect(at(1500)).toMatchObject({ volume: 0.5, muted: true, status: 'paused', timeSeconds: 0.05 });
  transport.sound({ ...where, kind: 'setSoundMute', enabled: false }, 1500);
  transport.sound({ ...where, kind: 'resumeSound' }, 1500);
  expect(at(1800)).toMatchObject({ volume: 0.4, timeSeconds: 0, muted: false });
  transport.sound({ ...where, kind: 'stopSound' }, 1800);
  expect(at(3000)).toMatchObject({ volume: 0, timeSeconds: 0, status: 'stopped' });
  expect(at(3000)).not.toHaveProperty('fade');
  transport.sound({ ...where, kind: 'setSoundVolume', volume: 0.75 }, 3001);
  transport.sound({ ...where, kind: 'fadeInSound', durationMs: 2000 }, 3001);
  transport.sound({ ...where, kind: 'playSound', member: 'music' }, 6001);
  expect(at(6001)).toMatchObject({ volume: 0.375, castId: 'music' });
  expect(at(9001).volume).toBe(0.75);
});

it('interrupts a fade at the exact current level and publishes pending pan before the replacement', () => {
  const transport = new StudioMediaTransport(film(opening).project);
  const where = { channel: 2, line: 1, column: 1 };
  const at = (tick: number) => transport.snapshot(tick)!.sounds[0];
  transport.sound({ ...where, kind: 'fadeOutSound', durationMs: 1000 }, 12);
  transport.sound({ ...where, kind: 'setSoundPan', pan: -30 }, 13);
  transport.sound({ ...where, kind: 'fadeSoundTo', durationMs: 3000, volume: 0.25 }, 762);
  expect(at(762)).toMatchObject({
    pan: -30,
    volume: 0.75,
    fade: { startTick: 762, endTick: 9762, from: 0.75, to: 0.25 },
  });
  expect(at(5262).volume).toBe(0.5);
  transport.sound({ ...where, kind: 'setSoundPan', pan: 45 }, 5262);
  transport.sound({ ...where, kind: 'setSoundVolume', volume: 0.6 }, 6000);
  const settled = at(10000);
  expect(settled).toMatchObject({ volume: 0.6, pan: 45 });
  expect(settled).not.toHaveProperty('pendingPan');
  expect(settled).not.toHaveProperty('fade');
});

it('clears active fades and deferred pan on scene change, and isolates live playback from scrub preview', () => {
  const { advance, input, view, verify } = play(
    film(`hold score
  play sound 4 member "music"
  fade sound 4 to 0.25 over 2000 ms
  set mute of sound 4 to true
  set pan of sound 4 to 75`),
  );
  expect(advance(3000)?.sounds[0]).toMatchObject({ volume: 0.625, pan: 0, pendingPan: 75 });
  expect(view().audio[0]).toMatchObject({ volume: 0, playing: true });
  expect(view().audio[0]).not.toHaveProperty('fade');
  expect(view(true).audio).toEqual([]);
  expect(input({ kind: 'goto', markerId: 'end' })).toBeUndefined();
  expect(input({ kind: 'goto', markerId: 'again' })).toBeUndefined();
  verify();
});

it('uses absolute source ranges through Hold, seeks, half-speed playback and replay', () => {
  const { advance, view, press, verify } = play(
    film(
      `hold score
      set startTime of sprite screen to 60
      set stopTime of sprite screen to 180
      set movieTime of sprite screen to 0
      set movieRate of sprite screen to 0.5
      play sound 1 member "music" from 1000 ms to 1750 ms
      queue sound 1 member "music" to 250 ms
      queue sound 1 member "click"
      queue sound 1 member "music" from 1500 ms`,
      `set movieTime of sprite screen to 600
      set movieRate of sprite screen to 1`,
    ),
  );
  expect(advance(0)?.videos[0]).toMatchObject({
    startTime: 60,
    stopTime: 180,
    movieTime: 60,
    movieRate: 0.5,
    timeSeconds: 1,
  });
  expect(view().videos.get(screen)).toMatchObject({ endTimeSeconds: 3, playing: true });
  const first = advance(0)!.sounds[0];
  expect(first).toMatchObject({
    castId: 'music',
    startTimeMs: 1000,
    endTimeMs: 1750,
    timeSeconds: 1,
    queue: ['music', 'click', 'music'],
    queueRanges: [{ endTimeMs: 250 }, {}, { startTimeMs: 1500 }],
  });
  first.queueRanges![0].endTimeMs = 1;
  expect(view().audio[0]).toMatchObject({ timeSeconds: 1, endTimeSeconds: 1.75, playing: true });
  const key = view().audio[0].seekKey;
  expect(advance(2249)?.sounds[0].timeSeconds).toBeCloseTo(1.75 - 1 / 3000, 8);
  const second = advance(2250)!.sounds[0];
  expect(second).toMatchObject({
    timeSeconds: 0,
    endTimeMs: 250,
    queueRanges: [{}, { startTimeMs: 1500 }],
  });
  expect(second).not.toHaveProperty('startTimeMs');
  expect(view().audio[0].seekKey).not.toBe(key);
  expect(advance(3000)?.sounds[0]).toMatchObject({ castId: 'click', timeSeconds: 0 });
  expect(view().audio[0]).not.toHaveProperty('endTimeSeconds');
  expect(advance(3450)?.sounds[0]).toMatchObject({ castId: 'music', timeSeconds: 1.5, queue: [] });
  expect(advance(4949)?.sounds[0]).not.toHaveProperty('queueRanges');
  expect(advance(4950)?.sounds[0]).toMatchObject({ status: 'ended', timeSeconds: 2 });
  expect(advance(11999)?.videos[0]).toMatchObject({ status: 'playing', movieTime: 179 });
  expect(advance(12000)?.videos[0]).toMatchObject({
    movieTime: 180,
    movieRate: 0,
    status: 'ended',
    timeSeconds: 3,
  });
  expect(view().videos.get(screen)).toMatchObject({ playing: false, timeSeconds: 2.999 });
  expect(press()?.videos[0]).toMatchObject({ status: 'ended', timeSeconds: 3 });
  verify();
});

it('limits loops and rewinds to the chosen sound instead of the full Cast member', () => {
  const transport = new StudioMediaTransport(film(opening).project);
  const where = { channel: 1, line: 1, column: 1 };
  const at = (tick: number) => transport.snapshot(tick)!.sounds[0];
  transport.sound(
    { ...where, kind: 'queueSound', member: 'music', startTimeMs: 900, endTimeMs: 1000 },
    0,
  );
  transport.sound({ ...where, kind: 'queueSound', member: 'music', startTimeMs: 500 }, 0);
  transport.sound({ ...where, kind: 'setSoundLoop', enabled: true }, 0);
  const revision = at(0).revision;
  expect(at(3000000150)).toMatchObject({ timeSeconds: 0.95, revision: revision + 10000000 });
  expect(at(600).timeSeconds).toBe(0.9);
  transport.sound({ ...where, kind: 'pauseSound' }, 750);
  transport.sound({ ...where, kind: 'setSoundLoop', enabled: false }, 790);
  expect(at(1100)).toMatchObject({ timeSeconds: 0.95, status: 'paused', queue: ['music'] });
  transport.sound({ ...where, kind: 'stopSound' }, 1200);
  expect(at(1200)).toMatchObject({ timeSeconds: 0.9, status: 'stopped', queue: [] });
  transport.sound({ ...where, kind: 'resumeSound' }, 1400);
  expect(at(1700)).toMatchObject({ timeSeconds: 1, status: 'ended' });
  transport.sound({ ...where, kind: 'playSound', member: 'music' }, 1701);
  expect(at(1701)).not.toHaveProperty('startTimeMs');
  expect(at(1701)).not.toHaveProperty('endTimeMs');
  expect(at(1701).timeSeconds).toBe(0);
});

it('handles a shorter stop, a rewind and invalid edits without losing the previous range', () => {
  const transport = new StudioMediaTransport(film(opening).project);
  const where = { spriteId: screen, line: 1, column: 1 };
  const movie = (kind: 'setMovieStartTime' | 'setMovieStopTime', time: number) =>
    transport.video({ ...where, kind, time }, 50, 'video', () => ({ frame: 90, rate: 1 }));
  movie('setMovieStopTime', 120);
  expect(transport.snapshot(50)?.videos[0]).toMatchObject({ status: 'ended', timeSeconds: 2 });
  movie('setMovieStartTime', 60);
  expect(transport.snapshot(50)?.videos[0]).toMatchObject({ status: 'paused', timeSeconds: 1 });
  for (const invalid of [120, 361])
    expect(() => movie('setMovieStartTime', invalid)).toThrow('startTime');
  for (const invalid of [60, 361])
    expect(() => movie('setMovieStopTime', invalid)).toThrow('stopTime');
  expect(transport.snapshot(50)?.videos[0]).toMatchObject({ startTime: 60, stopTime: 120 });
  const sound = { channel: 1, line: 1, column: 1, member: 'music' };
  transport.sound({ ...sound, kind: 'playSound', startTimeMs: 50 }, 50);
  expect(() => transport.sound({ ...sound, kind: 'queueSound', endTimeMs: 2001 }, 50)).toThrow(
    '2000 ms',
  );
  expect(() => transport.sound({ ...sound, kind: 'playSound', startTimeMs: 2000 }, 50)).toThrow(
    '2000 ms',
  );
  expect(transport.snapshot(50)?.sounds[0]).toMatchObject({ timeSeconds: 0.05, queue: [] });
});

it('prevents a completed excerpt from reusing a seek key in the next scene', () => {
  const transport = new StudioMediaTransport(film(opening).project);
  const clip = {
    channel: 1,
    line: 1,
    column: 1,
    member: 'music',
    startTimeMs: 200,
    endTimeMs: 250,
  };
  transport.sound({ ...clip, kind: 'playSound' }, 0);
  transport.sound({ ...clip, kind: 'queueSound' }, 0);
  const finished = transport.snapshot(300)!.sounds[0];
  expect(finished.status).toBe('ended');
  transport.clear(300);
  transport.sound({ ...clip, kind: 'playSound' }, 300);
  expect(transport.snapshot(300)!.sounds[0].revision).toBeGreaterThan(finished.revision);
});
const actionLocation = { line: 1, column: 1 };

function mark(capture: StudioRunCapture, castId: string, ...times: number[]) {
  const { content } = capture.project.cast.find(({ id }) => id === castId)!;
  if (content.kind !== 'media') throw new Error('Expected media');
  content.cuePoints = times.map((timeMs, i) => ({ timeMs, name: i === 0 ? '' : 'crossing' }));
}

it('releases real Score waits on a cue and the end of a trimmed sound, including in verified replay', () => {
  const capture = film('play sound 1 member "music" from 300 ms to 700 ms');
  mark(capture, 'music', 0, 400, 700, 1000);
  capture.project.cues = [
    { id: 'first', sceneId: 'a', frame: 0, action: { kind: 'wait', signal: 'crossing' } },
    {
      id: 'second',
      sceneId: 'a',
      frame: 1,
      action: { kind: 'wait', signal: 'quiet', markerId: 'end' },
    },
  ];
  capture.behaviorSources![0].source += `
on cuePassed
  if event.cuePointName == "crossing" then
    signal score "crossing"
  end if
end
on mediaEnded
  signal score "quiet"
end`;
  const { advance, run, verify } = play(capture);
  advance(299);
  expect(run.state().score.waits).toMatchObject([{ signal: 'crossing' }]);
  advance(300);
  expect(run.state().score.waits).toEqual([]);
  advance(1199);
  expect(run.state().score.waits).toMatchObject([{ signal: 'quiet' }]);
  advance(1200);
  expect(run.state().score.position.sceneId).toBe('b');
  const events = run
    .state()
    .behaviors!.trace.filter((row) => row.outcome === 'applied' && 'mediaKind' in row.event)
    .map((row) => row.event);
  expect(events).toMatchObject([
    {
      kind: 'cuePassed',
      channel: 1,
      tick: 300,
      timeMs: 400,
      cuePointNumber: 2,
      cuePointName: 'crossing',
      castId: 'music',
      mediaKind: 'audio',
      spriteId: '',
      spanId: '',
      bodyId: '',
    },
    {
      kind: 'mediaEnded',
      tick: 1200,
      channel: 1,
      timeMs: 700,
      castId: 'music',
      mediaKind: 'audio',
    },
  ]);
  verify();
});

it('passes video cues through sprite, Cast, current frame and movie before resuming the held Score', () => {
  const capture = film('hold score\nset movieRate of sprite screen to 0.5');
  mark(capture, 'video', 50);
  function binding(kind: string) {
    capture.behaviorSources!.push({
      id: kind,
      name: kind,
      version: 4,
      source: 'on ' + kind + 'CuePassed\npass\nend',
    });
    return { id: kind, definitionId: kind, enabled: true, parameters: {} };
  }
  capture.project.behaviorInstances!.push({ ...binding('sprite'), spriteId: screen });
  capture.project.castBehaviors = [{ ...binding('cast'), castId: 'video' }];
  capture.project.frameBehaviors = [{ ...binding('frame'), sceneId: 'a', frame: 0 }];
  capture.behaviorSources![0].source += '\non cuePassed\nplay score\nend';
  const { advance, run, verify } = play(capture);
  advance(299);
  expect(run.state().score.position.frame).toBe(0);
  advance(400);
  const events = run
    .state()
    .behaviors!.trace.filter((row) => row.outcome === 'handled' && 'mediaKind' in row.event)
    .map((row) => row.event);
  expect(events).toMatchObject(
    ['spriteCuePassed', 'castCuePassed', 'frameCuePassed', 'cuePassed'].map((kind) => ({
      kind,
      tick: 300,
      channel: 1,
      mediaKind: 'video',
      timeMs: 50,
      cuePointName: '',
      cuePointNumber: 1,
      castId: 'video',
      spriteId: screen,
      spanId: 'span',
      bodyId: '',
    })),
  );
  expect(run.state().score.position.frame).toBe(1);
  verify();
});

it('starts exactly once, freezes deadlines on pause and delivers the outgoing end before queued cues', () => {
  const capture = film(opening);
  mark(capture, 'music', 0, 200, 201, 300);
  mark(capture, 'click', 0, 50);
  const media = new StudioMediaTransport(capture.project);
  const channel = 2;
  media.sound(
    {
      ...actionLocation,
      channel,
      kind: 'playSound',
      member: 'music',
      startTimeMs: 200,
      endTimeMs: 300,
    },
    0,
  );
  media.sound({ ...actionLocation, channel, kind: 'queueSound', member: 'click' }, 0);
  media.sound({ ...actionLocation, channel, kind: 'setSoundVolume', volume: 0.6 }, 0);
  media.sound({ ...actionLocation, channel, kind: 'pauseSound' }, 0);
  expect(media.nextTick()).toBe(Infinity);
  media.sound({ ...actionLocation, channel, kind: 'resumeSound' }, 4);
  expect(media.takeDue(5)).toEqual([
    {
      source: channel,
      castId: 'music',
      timeMs: 200,
      cue: { cuePointName: 'crossing', cuePointNumber: 2 },
    },
  ]);
  expect(media.takeDue(7)).toMatchObject([{ timeMs: 201 }]);
  media.sound({ ...actionLocation, channel, kind: 'pauseSound' }, 7);
  media.sound({ ...actionLocation, channel, kind: 'resumeSound' }, 50);
  expect(media.nextTick()).toBe(347);
  media.defer(13);
  expect(media.nextTick()).toBe(360);
  expect(media.takeDue(360)).toEqual([
    { source: channel, castId: 'music', timeMs: 300 },
    { source: channel, castId: 'click', timeMs: 0, cue: { cuePointName: '', cuePointNumber: 1 } },
  ]);
  expect(media.nextTick()).toBe(510);
  media.sound({ ...actionLocation, channel, kind: 'stopSound' }, 420);
  expect(media.nextTick()).toBe(Infinity);
});

it('repeats loop points without ending, including the first point on the wrap boundary', () => {
  const capture = film(opening);
  mark(capture, 'click', 0, 50, 100);
  const media = new StudioMediaTransport(capture.project);
  const channel = 1;
  media.sound(
    { ...actionLocation, channel, kind: 'playSound', member: 'click', endTimeMs: 100 },
    0,
  );
  media.sound({ ...actionLocation, channel, kind: 'setSoundLoop', enabled: true }, 0);
  for (const [tick, timeMs] of [
    [1, 0],
    [150, 50],
    [300, 0],
    [450, 50],
    [600, 0],
  ]) {
    expect(media.nextTick()).toBe(tick);
    expect(media.takeDue(tick)).toMatchObject([
      { timeMs, cue: { cuePointNumber: timeMs ? 2 : 1 } },
    ]);
  }
  media.clear(602);
  expect(media.nextTick()).toBe(Infinity);
});

it('batches fast video crossings, skips jumps and cancels the pending end at span exit', () => {
  const capture = film(opening);
  mark(capture, 'video', 0, 100, 101, 102, 103, 104, 105, 106, 200);
  const media = new StudioMediaTransport(capture.project);
  const spriteId = screen;
  const initial = () => ({ frame: 0, rate: 1 });
  media.video({ ...actionLocation, kind: 'setMovieTime', spriteId, time: 6 }, 0, 'video', initial);
  media.video({ ...actionLocation, kind: 'setMovieRate', spriteId, rate: 16 }, 0, 'video', initial);
  media.video(
    { ...actionLocation, kind: 'setMovieStopTime', spriteId, time: 12 },
    0,
    'video',
    initial,
  );
  expect(media.takeDue(1).map((point) => point.timeMs)).toEqual([100, 101, 102, 103, 104, 105]);
  expect(media.takeDue(2)).toMatchObject([{ timeMs: 106 }]);
  expect(media.takeDue(19)).toEqual([{ castId: 'video', source: screen, timeMs: 200 }]);
  media.video({ ...actionLocation, kind: 'setMovieTime', spriteId, time: 4 }, 20, 'video', initial);
  media.video(
    { ...actionLocation, kind: 'setMovieRate', spriteId, rate: 0.5 },
    20,
    'video',
    initial,
  );
  expect(media.nextTick()).toBe(220);
  media.release(spriteId);
  expect(media.nextTick()).toBe(Infinity);
});
it('removes pending video crossings with their physics body and rejects playback until it returns', () => {
  const script = 'set movieRate of sprite screen to 1';
  const capture = film(script, script);
  capture.project.sprites[0].bodyId = 'body';
  mark(capture, 'video', 10);
  capture.behaviorSources![0].source += '\non cuePassed\nhold score\nend';
  const runtime = new StudioBehaviorRuntime(capture.project, capture.behaviorSources!);
  const score = new StudioScoreRuntime(capture.project, {
    onArrival: (arrival, depth) => runtime.arrive(arrival, depth),
  });
  score.step(0);
  expect(runtime.nextMediaTick()).toBe(30);
  runtime.bodyRemoved('body');
  expect(runtime.nextMediaTick()).toBe(Infinity);
  runtime.activate('button', 'api', 30, score.snapshot());
  expect(runtime.nextMediaTick()).toBe(Infinity);
  expect(runtime.snapshot().trace.at(-1)).toMatchObject({ outcome: 'conflict' });
  runtime.bodyAdded('body');
  runtime.activate('button', 'api', 31, score.snapshot());
  expect(runtime.nextMediaTick()).toBe(61);
});
it('accepts controls for the embedded soundtrack of a plain video and keeps the transport idle', () => {
  const { run, input, verify } = play(waitFilm());
  expect(run.state().behaviors).toBeUndefined();
  input({ kind: 'stage-track', spriteId: screen, track: 2, enabled: false });
  expect(run.state().behaviors?.media).toMatchObject({
    tracks: [{ audioTrack: 0, textTrack: 0 }],
    videos: [],
  });
  verify();
});

function multilingual(capture: StudioRunCapture) {
  const video = capture.project.cast[0].content;
  if (video.kind !== 'media') throw new Error('Expected video');
  video.tracks = [
    { kind: 'audio', name: 'Piano', assetId: 'music' },
    {
      kind: 'text',
      name: 'Svenska',
      cues: [
        { startMs: 0, endMs: 500, text: 'Hamnen' },
        { startMs: 500, endMs: 2000, text: 'Fyren' },
      ],
    },
    { kind: 'text', name: 'English', cues: [{ startMs: 0, endMs: 2000, text: 'Island' }] },
  ];
  video.textTrack = 4;
  return capture;
}

it('switches tracks on the live source clock while a video wait owns Score and replays without a script', () => {
  const capture = multilingual(waitFilm());
  capture.project.spans[0].sourceOffsetFrames = 0;
  capture.project.cues = [
    {
      id: 'delay',
      sceneId: 'a',
      frame: 0,
      action: { kind: 'waitMedia', target: 'video', targetId: 'span', cuePointMs: 700 },
    },
  ];
  const { advance, run, input, view, verify } = play(capture);
  const track = (n: number, enabled = true) =>
    input({ kind: 'stage-track', spriteId: screen, track: n, enabled });
  advance(720);
  expect(view().videos.get(screen)).toMatchObject({ caption: 'Hamnen' });
  track(3);
  track(5);
  expect(run.state().score.mediaWait).toMatchObject({ targetId: 'span' });
  expect(view().videos.get(screen)).toMatchObject({
    caption: 'Island',
    detachedAudio: { asset: { id: 'music' } },
  });
  track(1, false);
  const frozen = run.state().behaviors!.media!.tracks![0].frozenTimeMs!;
  expect(frozen).toBeGreaterThanOrEqual(240);
  advance(1620);
  track(4);
  expect(view().videos.get(screen)).toMatchObject({ caption: 'Fyren', frozenTimeMs: frozen });
  expect(view().videos.get(screen)?.detachedAudio?.timeSeconds).toBeGreaterThan(0.53);
  track(3, false);
  track(1);
  expect(view().videos.get(screen)?.detachedAudio).toBeUndefined();
  expect(view().videos.get(screen)?.timeSeconds).toBeGreaterThan(0.53);
  expect(run.state().behaviors?.media?.videos).toEqual([]);
  advance(2100);
  expect(run.state().score.mediaWait).toBeUndefined();
  expect(() => track(6)).toThrow(/existing track/);
  verify();
});

it('samples subtitles and track choices at handler entry and reproduces them in captured diagnostics', () => {
  const capture = multilingual(
    film(
      `hold score
set movieTime of sprite screen to 30
setTrackEnabled sprite screen 3 true`,
      `if trackCount(screen) == 5 and trackType(screen, 3) == "sound" and trackEnabled(screen, 3) and trackText(screen, 4) == "Fyren" then
  setTrackEnabled sprite screen 5 true
  set movieTime of sprite screen to 0
  setTrackEnabled sprite screen 2 true
end if`,
    ),
  );
  const { run, view, press, verify } = play(capture);
  expect(view().videos.get(screen)).toMatchObject({ caption: 'Fyren' });
  press();
  expect(view().videos.get(screen)).toMatchObject({ caption: 'Island', audioTrack: 2 });
  const row = run
    .state()
    .behaviors!.trace.filter((r) => r.instanceId === 'button')
    .at(-1)!;
  expect(row.mediaTrackSamples).toEqual([
    { spriteId: screen, castId: 'video', timeMs: 500, audioTrack: 3, textTrack: 4 },
  ]);
  const seed = studioBehaviorTraceTrialSeed(
    row,
    capture.behaviorSources![1],
    1,
    { screen },
    capture.behaviorSources,
    capture.project,
  );
  expect(evaluateStudioBehaviorTrial(seed)).toMatchObject({
    ok: true,
    effects: [
      { kind: 'setTrackEnabled', track: 5 },
      { kind: 'setMovieTime', time: 0 },
      { kind: 'setTrackEnabled', track: 2 },
    ],
  });
  expect(evaluateStudioBehaviorTrial({ ...seed, mediaTrackSamples: [] })).toMatchObject({
    ok: false,
    stage: 'evaluate',
  });
  verify();
});

it('keeps Direct to Stage on the shared member through scene changes, replay and reset', () => {
  const toggle = `set directToStage of member "video" to not directToStage("video")
set directToStage of member "Signal" to not directToStage("video")`;
  const capture = film('hold score\n' + toggle, toggle);
  capture.project.cast.push({
    id: 'gif',
    name: 'Signal',
    content: {
      kind: 'animatedGif',
      frames: [{ assetId: 'light', delayMs: 200 }],
      directToStage: true,
    },
  });
  const saved = structuredClone(capture.project.cast);
  const { run, input, press, verify } = play(capture);
  const overrides = [
    { castId: 'video', enabled: true },
    { castId: 'gif', enabled: false },
  ];
  expect(run.state().behaviors?.directToStage).toEqual(overrides);
  const first = run.state().behaviors!.directToStage!;
  first[0].enabled = false;
  expect(run.state().behaviors?.directToStage).toEqual(overrides);
  input({ kind: 'goto', markerId: 'end' });
  expect(run.state().score.position.sceneId).toBe('b');
  expect(run.state().behaviors?.directToStage).toEqual(overrides);
  input({ kind: 'goto', markerId: 'again' });
  press();
  expect(run.state().behaviors?.directToStage).toBeUndefined();
  const row = run
    .state()
    .behaviors!.trace.filter((r) => r.instanceId === 'button')
    .at(-1)!;
  expect(row.directToStageSamples).toEqual(overrides);
  const seed = studioBehaviorTraceTrialSeed(
    row,
    capture.behaviorSources![1],
    1,
    { screen },
    capture.behaviorSources,
    capture.project,
  );
  expect(evaluateStudioBehaviorTrial(seed)).toMatchObject({
    ok: true,
    effects: [
      { kind: 'setDirectToStage', member: 'video', enabled: false },
      { kind: 'setDirectToStage', member: 'Signal', enabled: true },
    ],
  });
  expect(evaluateStudioBehaviorTrial({ ...seed, directToStageSamples: undefined })).toMatchObject({
    ok: true,
    effects: [{ enabled: true }, { enabled: false }],
  });
  expect(evaluateStudioBehaviorTrial({ ...seed, directToStageSamples: [] })).toMatchObject({
    ok: false,
    stage: 'evaluate',
  });
  expect(() =>
    studioBehaviorTrialCommand(
      blankGraph('Film'),
      {
        source: { kind: 'captured', runId: crypto.randomUUID(), snapshotId: 1, traceIndex: 0 },
        directToStageSamples: overrides,
      },
      () => undefined,
    ),
  ).toThrow('Supply a valid trial object.');
  press();
  expect(run.state().behaviors?.directToStage).toEqual(overrides);
  verify();
  run.finalize();
  expect(run.state().behaviors?.directToStage).toEqual(overrides);
  run.reset();
  expect(run.state().behaviors?.directToStage).toBeUndefined();
  expect(capture.project.cast).toEqual(saved);
});

it.each(['set opacity of sprite to event.tick + 101', 'go to marker screen'])(
  'discards queued member mode changes when a later command fails (%s)',
  (statement) => {
    const capture = film('hold score', 'set directToStage of member "video" to true\n' + statement);
    const run = new StudioWorkerRun(capture);
    run.play();
    run.advance(0);
    run.advance(run.input({ kind: 'sprite-activate', spriteId: 'button', input: 'api' }));
    const state = run.state();
    expect(state.behaviorFault).toMatchObject({ instanceId: 'button', line: 4 });
    expect(state.behaviors?.directToStage).toBeUndefined();
    expect(state.behaviors?.trace.at(-1)?.directToStageSamples).toEqual([
      { castId: 'video', enabled: false },
    ]);
  },
);

it.each(['music', 'Button', 'missing', 'video'])(
  'rejects missing, unsuitable and ambiguous Direct to Stage members at admission (%s)',
  (name) => {
    const capture = film(`set directToStage of member "${name}" to true`);
    if (name === 'video')
      capture.project.cast.push({ id: 'second', name, content: { kind: 'text', text: '' } });
    expect(() => new StudioWorkerRun(capture)).toThrow(/video or animated GIF/);
  },
);

function waitFilm() {
  const capture = film('');
  const { project } = capture;
  delete project.movieBehaviors;
  delete project.behaviorInstances;
  delete capture.behaviorSources;
  project.audioClips = [
    {
      id: 'tune',
      castId: 'music',
      name: 'Theme',
      sceneId: 'a',
      firstFrame: 0,
      endFrame: 30,
      offsetFrames: 3,
      volume: 0.5,
    },
    {
      id: 'other',
      castId: 'music',
      name: 'Other',
      sceneId: 'a',
      firstFrame: 0,
      endFrame: 30,
      volume: 0.7,
    },
  ];
  mark(capture, 'music', 50, 400, 500, 800, 1100);
  mark(capture, 'video', 0, 500, 700, 4000);
  project.cues = [
    {
      id: 'intro',
      sceneId: 'a',
      frame: 0,
      action: { kind: 'waitMedia', target: 'audio', targetId: 'tune', nextCue: true },
    },
    {
      id: 'again',
      sceneId: 'a',
      frame: 4,
      action: { kind: 'waitMedia', target: 'audio', targetId: 'tune', nextCue: true },
    },
    {
      id: 'outro',
      sceneId: 'a',
      frame: 6,
      action: { kind: 'waitMedia', target: 'audio', targetId: 'tune', markerId: 'end' },
    },
  ];
  return capture;
}

it('skips muted audio waits and jumps, keeps scripted sound and video running, and still waits on video', () => {
  const capture = waitFilm();
  const { project } = capture;
  const scripted = film('play sound 1 member "music"');
  capture.behaviorSources = scripted.behaviorSources;
  project.movieBehaviors = scripted.project.movieBehaviors;
  project.disabledScoreEffects = ['audio'];
  project.cues!.push({
    id: 'videoWait',
    sceneId: 'a',
    frame: 9,
    action: { kind: 'waitMedia', target: 'video', targetId: 'span', cuePointMs: 500 },
  });
  const original = structuredClone(project);
  const { run, advance, view, verify } = play(capture);
  expect(view().audio).toMatchObject([{ id: 'sound:1', playing: true }]);
  expect(view().videos.get(screen)).toMatchObject({ playing: true, volume: 0.6 });
  advance(900);
  expect(run.state().score.mediaWait).toMatchObject({ cueId: 'videoWait', target: 'video' });
  expect(run.state().score.position).toEqual({ sceneId: 'a', frame: 9 });
  expect(suggestedStudioPlaybackSeconds(project)).toBeCloseTo(302 / 30 + 0.2);
  verify();
  expect(project).toEqual(original);
});

it('allows video and tempo scripts to take control while their authored cue and tempo points are muted', () => {
  const capture = film('set movieRate of sprite screen to 0.5\npuppetTempo the frameTempo / 2');
  capture.project.tempoPoints = [{ id: 'fast', sceneId: 'a', frame: 0, rate: 2 }];
  capture.project.cues = [
    {
      id: 'watch',
      sceneId: 'a',
      frame: 0,
      action: { kind: 'waitMedia', target: 'video', targetId: 'span' },
    },
  ];
  capture.project.disabledScoreEffects = ['cues', 'tempo'];
  const { run, advance, view, verify } = play(capture);
  advance(200);
  expect(run.state().score.mediaWait).toBeUndefined();
  expect(run.state().score.scriptTempoFps).toBe(15);
  expect(run.state().score.position.frame).toBe(1);
  expect(run.state().behaviors?.media?.videos).toMatchObject([
    { spriteId: screen, movieRate: 0.5 },
  ]);
  expect(view().videos.get(screen)).toMatchObject({ playing: true, playbackRate: 0.5 });
  verify();
});

it('mutes media cues independently of Score audio and tempo, including duration and preview timing', () => {
  const capture = waitFilm();
  const { project } = capture;
  project.disabledScoreEffects = ['cues'];
  project.tempoPoints = [{ id: 'fast', sceneId: 'a', frame: 0, rate: 2 }];
  const fast = play(capture);
  fast.advance(100);
  expect(fast.run.state().score.position.frame).toBe(2);
  expect(fast.view().audio).toMatchObject([
    { id: 'tune', playing: true, playbackRate: 2 },
    { id: 'other', playing: true },
  ]);
  expect(suggestedStudioPlaybackSeconds(project)).toBeCloseTo(152 / 30);
  project.disabledScoreEffects = ['cues', 'tempo'];
  const normal = play(capture);
  normal.advance(100);
  expect(normal.run.state().score.position.frame).toBe(1);
  expect(normal.view().audio[0]).toMatchObject({ playing: true, playbackRate: 1 });
  expect(normal.view(true).videos.get(screen)).toMatchObject({ playing: false, playbackRate: 1 });
  expect(suggestedStudioPlaybackSeconds(project)).toBeCloseTo(302 / 30);
  normal.verify();
});

it('waits for the next remaining Cast point, preserving native clip progress until end and replaying without scripts', () => {
  const { advance, run, view, verify } = play(waitFilm());
  expect(run.state().behaviors).toBeUndefined();
  expect(run.state().score.mediaWait).toEqual({
    cueId: 'intro',
    target: 'audio',
    targetId: 'tune',
    castId: 'music',
    arrivalOrdinal: 1,
    sourceTick: 300,
    fromTick: 0,
    untilTick: 900,
    targetTick: 1200,
    nextCue: true,
    cuePointMs: 400,
  });
  advance(450);
  expect(view().audio).toMatchObject([
    {
      id: 'tune',
      playing: true,
      timeSeconds: 0.25,
      playbackRate: 1,
      volume: 0.5,
      endTimeSeconds: 0.4,
    },
    { id: 'other', playing: false, timeSeconds: 0 },
  ]);
  expect(view().videos.get(screen)).toMatchObject({ playing: false, timeSeconds: 0 });
  expect(view(true).audio).toEqual([]);
  advance(899);
  expect(run.state().score.position.frame).toBe(0);
  advance(900);
  expect(run.state().score.mediaWait).toBeUndefined();
  expect(run.state().score.mediaOffsets).toEqual([
    { target: 'audio', targetId: 'tune', extraTicks: 900 },
  ]);
  expect(view().audio[0]).toMatchObject({ playing: true, timeSeconds: 0.4, endTimeSeconds: 1.1 });
  advance(1300);
  expect(run.state().score.mediaWait).toMatchObject({
    sourceTick: 1600,
    targetTick: 2400,
    cuePointMs: 800,
    fromTick: 1300,
    untilTick: 2100,
  });
  advance(2300);
  expect(run.state().score.mediaWait).toMatchObject({ targetTick: 3300, untilTick: 3000 });
  advance(2999);
  expect(run.state().score.position).toEqual({ sceneId: 'a', frame: 6 });
  advance(3000);
  expect(run.state().score.position).toEqual({ sceneId: 'b', frame: 0 });
  expect(run.state().score.mediaOffsets).toBeUndefined();
  expect(view().audio).toEqual([]);
  expect(run.state().trace.filter((e) => e.kind === 'mediaReady')).toMatchObject([
    { cueId: 'intro', timeMs: 400, tick: 900 },
    { cueId: 'again', timeMs: 800, tick: 2100 },
    { cueId: 'outro', timeMs: 1100, tick: 3000 },
  ]);
  expect(run.state().trace.at(-1)).toMatchObject({
    kind: 'arrival',
    via: 'media',
    markerId: 'end',
    cueId: 'outro',
  });
  verify();
});

it('keeps only the selected video running, freezes with global pause and rejoins a faster Score at the trimmed end', () => {
  const capture = waitFilm();
  const project = capture.project;
  project.tempoPoints = [{ id: 'fast', sceneId: 'a', frame: 0, rate: 2 }];
  project.spans[0].endFrame = 24;
  project.cues = [
    {
      id: 'middle',
      sceneId: 'a',
      frame: 3,
      action: { kind: 'waitMedia', target: 'video', targetId: 'span', cuePointMs: 500 },
    },
    {
      id: 'finish',
      sceneId: 'a',
      frame: 10,
      action: { kind: 'waitMedia', target: 'video', targetId: 'span', nextCue: true },
    },
  ];
  const { advance, run, view, input } = play(capture);
  advance(149);
  expect(view().videos.get(screen)).toMatchObject({ playing: true, playbackRate: 2 });
  advance(750);
  expect(run.state().score.mediaWait).toMatchObject({
    fromTick: 150,
    sourceTick: 300,
    targetTick: 1500,
    untilTick: 1350,
  });
  expect(view().videos.get(screen)).toMatchObject({
    playing: true,
    playbackRate: 1,
    timeSeconds: 0.3,
    endTimeSeconds: 0.5,
  });
  expect(view().audio[1]).toMatchObject({ playing: false, timeSeconds: 0.1 });
  run.pause();
  expect(view().videos.get(screen)).toMatchObject({ playing: false, timeSeconds: 0.3 });
  run.play();
  advance(1350);
  expect(view().videos.get(screen)).toMatchObject({
    playing: true,
    playbackRate: 2,
    timeSeconds: 0.5,
  });
  advance(1700);
  // Both remaining points are outside the remaining section. Next means end.
  expect(run.state().score.mediaWait).toMatchObject({
    nextCue: true,
    sourceTick: 2200,
    targetTick: 2400,
    untilTick: 1900,
  });
  expect(run.state().score.mediaWait).not.toHaveProperty('cuePointMs');
  advance(1900);
  expect(view().videos.get(screen)).toMatchObject({ playing: false, timeSeconds: 0.799 });
  advance(2010);
  expect(view().videos.get(screen)).toMatchObject({ playing: false, timeSeconds: 0.799 });
  input({ kind: 'goto', markerId: 'again' });
  expect(run.state().score.mediaOffsets).toBeUndefined();
  expect(view().videos.get(screen)).toMatchObject({ timeSeconds: 0, playing: true });
});

it('lets the first matching signal win, preserves partial progress and cancels abandoned deadlines', () => {
  const capture = waitFilm();
  capture.project.cues = [
    capture.project.cues![0],
    { id: 'skip', sceneId: 'a', frame: 0, action: { kind: 'wait', signal: 'skip' } },
  ];
  const score = new StudioScoreRuntime(capture.project);
  score.step(0);
  expect(score.nextBoundaryTick()).toBe(900);
  score.deferForPausedExplore(150, 250);
  expect(score.nextBoundaryTick()).toBe(1000);
  const first = score.step(400, [{ kind: 'signal', signal: 'skip' }]).snapshot;
  expect(first.mediaWait).toBeUndefined();
  expect(first.mediaOffsets).toEqual([{ target: 'audio', targetId: 'tune', extraTicks: 300 }]);
  score.step(500, [{ kind: 'goto', markerId: 'again' }]);
  expect(score.snapshot().mediaOffsets).toBeUndefined();
  expect(score.nextBoundaryTick()).toBe(1400);
  score.step(1000);
  expect(score.trace().some((item) => item.kind === 'mediaReady')).toBe(false);
  const result = score.step(1400).snapshot;
  expect(result.waits).toEqual([]);
  expect(result.mediaWait).toBeUndefined();
  expect(score.reset().mediaOffsets).toBeUndefined();
});

it('holds the Score independently of media, and handles a point exactly at the source in point', () => {
  const capture = waitFilm();
  capture.project.cues = [
    {
      id: 'zero',
      sceneId: 'a',
      frame: 0,
      action: { kind: 'waitMedia', target: 'video', targetId: 'span', cuePointMs: 0 },
    },
  ];
  const score = new StudioScoreRuntime(capture.project, { held: true });
  expect(score.step(0).snapshot.nextBoundaryTick).toBe(1);
  expect(score.step(1).events).toMatchObject([{ kind: 'mediaReady', cueId: 'zero', timeMs: 0 }]);
  expect(score.snapshot().held).toBe(true);
  expect(score.nextBoundaryTick()).toBeUndefined();
  expect(score.step(500, [{ kind: 'resume' }]).snapshot.nextBoundaryTick).toBe(600);
});

it('does not let a scripted video clock override the same span as a media wait', () => {
  const capture = film('set movieRate of sprite screen to 0');
  mark(capture, 'video', 100);
  capture.project.cues = [
    {
      id: 'intro',
      sceneId: 'a',
      frame: 0,
      action: { kind: 'waitMedia', target: 'video', targetId: 'span', nextCue: true },
    },
  ];
  const { advance, run, verify, view } = play(capture);
  advance(150);
  expect(view().videos.get(screen)).toMatchObject({ playing: true, timeSeconds: 0.05 });
  expect(run.state().behaviors!.trace.at(-1)).toMatchObject({ outcome: 'conflict' });
  advance(400);
  expect(run.state().score.position.frame).toBe(1);
  verify();
});
it('reserves playback time for media waits even on a short, fast Score', () => {
  const { project } = waitFilm();
  project.scenes = [{ id: 'a', name: 'Film', frameCount: 30 }];
  project.spans[0].endFrame = 30;
  project.cues = [
    {
      id: 'one',
      sceneId: 'a',
      frame: 0,
      action: { kind: 'waitMedia', target: 'audio', targetId: 'tune', cuePointMs: 800 },
    },
  ];
  expect(suggestedStudioPlaybackSeconds(project)).toBeCloseTo(1.7);
  project.cues = [
    {
      id: 'first',
      sceneId: 'a',
      frame: 0,
      action: { kind: 'waitMedia', target: 'audio', targetId: 'tune', nextCue: true },
    },
  ];
  expect(suggestedStudioPlaybackSeconds(project)).toBeGreaterThanOrEqual(1.3);
  delete project.cues;
  expect(suggestedStudioPlaybackSeconds(project)).toBe(1);
});

function cueProbe(capture: StudioRunCapture) {
  capture.behaviorSources![1].source = `parameter screen as text
property latest as number = 0
property named as number = 0
property third as number = 0
property unnamed as number = 0
property video as number = 0
on spriteActivated
  set latest to mostRecentCuePoint(1)
  set named to isPastCuePoint(1, "crossing")
  set third to isPastCuePoint(1,3)
  set unnamed to isPastCuePoint(1,"")
  set video to mostRecentCuePoint(screen)
end`;
  const { advance, run, press, verify } = play(capture);
  function at(tick: number) {
    advance(tick - 1);
    press();
    expect(run.state().behaviors!.trace.at(-1)?.event.tick).toBe(tick);
    return run.state().behaviors!.instanceProperties.find((entry) => entry.instanceId === 'button')!
      .values;
  }
  return { at, run, verify };
}

it('reads absolute positions after trim, wrap and seek and reuses live samples in isolated trace trials', () => {
  const capture = film(`play sound 1 member "music" from 300 ms to 700 ms
set loop of sound 1 to true
set movieTime of sprite screen to 120
set movieRate of sprite screen to 0`);
  mark(capture, 'music', 50, 400, 600, 800);
  mark(capture, 'video', 0, 2000, 3100);
  const { at, run, verify } = cueProbe(capture);
  expect(at(30)).toEqual({ latest: 1, named: 0, third: 0, unnamed: 1, video: 2 });
  const seen = at(960);
  expect(seen).toEqual({ latest: 3, named: 2, third: 1, unnamed: 1, video: 2 });
  const row = run
    .state()
    .behaviors!.trace.filter((r) => r.instanceId === 'button')
    .at(-1)!;
  expect(row.mediaCuePositions).toEqual([
    { channel: 1, castId: 'music', timeMs: 620 },
    { spriteId: screen, castId: 'video', timeMs: 2000 },
  ]);
  expect(at(1220)).toEqual({ latest: 1, named: 0, third: 0, unnamed: 1, video: 2 });
  const seed = studioBehaviorTraceTrialSeed(
    row,
    capture.behaviorSources![1],
    1,
    { screen },
    capture.behaviorSources,
    capture.project,
  );
  expect(evaluateStudioBehaviorTrial(seed)).toMatchObject({ ok: true, properties: seen });
  verify();
});

it('switches to the current queued original, including the zero-time cue, and follows video during a Score wait', () => {
  const capture = film(`play sound 1 member "click"
queue sound 1 member "music"`);
  mark(capture, 'click', 5, 50, 100);
  mark(capture, 'music', 0, 100, 1000);
  mark(capture, 'video', 0, 100, 250, 450, 600);
  capture.project.cues = [
    {
      id: 'wait',
      sceneId: 'a',
      frame: 0,
      action: { kind: 'waitMedia', target: 'video', targetId: 'span', cuePointMs: 450 },
    },
  ];
  const { at, verify } = cueProbe(capture);
  expect(at(360)).toMatchObject({ latest: 3, video: 2 });
  expect(at(450)).toMatchObject({ latest: 1, video: 2 });
  expect(at(900)).toMatchObject({ latest: 2, video: 3 });
  expect(at(1600)).toMatchObject({ latest: 2, video: 4 });
  expect(at(2100)).toMatchObject({ latest: 2, video: 5 });
  verify();
});

it('sees a Score video cue on its exact millisecond during a partial frame', () => {
  const capture = film('');
  mark(capture, 'video', 3, 10, 30);
  const { at, verify } = cueProbe(capture);
  expect(at(8)).toMatchObject({ video: 0 });
  expect(at(9)).toMatchObject({ video: 1 });
  expect(at(30)).toMatchObject({ video: 2 });
  expect(at(90)).toMatchObject({ video: 3 });
  verify();
});
