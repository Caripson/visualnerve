import { expect, it, vi } from 'vitest';
import type { StudioRunCapture } from '../src/simulation/protocol';
import { createEmptySimulationModel } from '../src/simulation/starter';
import { StudioReplayHistory } from '../src/simulation/studio-replay';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import {
  captureStudioClock,
  isStudioClock,
  studioClockReader,
  type StudioClock,
} from '../src/studio/clock';
import { emptyStudioProject } from '../src/studio/document';
import { studioScoreTicksPerSecond } from '../src/studio/score-tempo';

const example: StudioClock = {
  epochMs: Date.UTC(1991, 8, 7, 13, 30, 24),
  locale: 'en-US',
  timeZone: 'UTC',
};

it('captures a serializable local origin and formats the Director MX date and time examples', () => {
  const local = captureStudioClock();
  const { locale, timeZone } = Intl.DateTimeFormat().resolvedOptions();
  expect(local).toMatchObject({ locale, timeZone });
  expect(isStudioClock(JSON.parse(JSON.stringify(local)))).toBe(true);
  const read = studioClockReader(example);
  expect(read(0, 'date', 'short')).toBe('9/7/91');
  expect(read(0, 'date', 'long')).toBe('Saturday, September 7, 1991');
  expect(read(0, 'date', 'abbreviated')).toBe('Sat, Sep 7, 1991');
  expect(read(0, 'time', 'short')).toBe('1:30 PM');
  expect(read(0, 'time', 'long')).toBe('1:30:24 PM');
  expect(read(0, 'time', 'abbreviated')).toBe('1:30 PM');
});

it('advances fractional ticks through the captured local daylight saving transition', () => {
  const read = studioClockReader({
    epochMs: Date.UTC(2026, 2, 29, 0, 59, 59, 999),
    locale: 'sv-SE',
    timeZone: 'Europe/Stockholm',
  });
  const oneMs = studioScoreTicksPerSecond / 1000;
  expect(read(oneMs - 1, 'time', 'long')).toBe('01:59:59');
  expect(read(oneMs, 'time', 'long')).toBe('03:00:00');
  expect(read(oneMs, 'date', 'short')).toBe('2026-03-29');
  expect(read(0, 'time', 'short')).toBe('01:59');
});

it('rejects invalid diagnostic origins without silently using the host locale or zone', () => {
  expect(isStudioClock(example)).toBe(true);
  const latest = { ...example, epochMs: 8_640_000_000_000_000 - 315_360_000_000 };
  expect(isStudioClock(latest, 315_360_000 * studioScoreTicksPerSecond)).toBe(true);
  expect(isStudioClock(latest, Number.MAX_SAFE_INTEGER)).toBe(false);
  for (const value of [
    null,
    [],
    {},
    Object.create(example),
    Object.defineProperty({ ...example }, 'locale', { enumerable: false }),
    { ...example, other: true },
    { ...example, epochMs: 1.5 },
    { ...example, epochMs: Infinity },
    { ...example, epochMs: 8_640_000_000_000_000 },
    { ...example, timeZone: '+01:00' },
    { ...example, timeZone: 'Unknown/Zone' },
    { ...example, timeZone: 'A'.repeat(65) },
    { ...example, locale: '' },
    { ...example, locale: 'en_US' },
    { ...example, locale: 'zz-ZZ' },
    { ...example, locale: 'en-x-' + 'abc-'.repeat(40) + 'def' },
    {
      ...example,
      get locale(): string {
        throw new Error('must not evaluate getters');
      },
    },
  ])
    expect(isStudioClock(value)).toBe(false);
});

function movie(): StudioRunCapture {
  const project = emptyStudioProject();
  project.scenes = [{ id: 'opening', name: 'Opening', frameCount: 150 }];
  project.movieBehaviors = [
    { id: 'instance', definitionId: 'movie', enabled: true, parameters: {} },
  ];
  return {
    project,
    model: createEmptySimulationModel(),
    options: { durationSeconds: 4, seed: 1, runId: 'clock' },
    behaviorSources: [
      {
        id: 'movie',
        name: 'Clock',
        version: 4,
        source: `on startMovie
  put the time
  put the date
  hold score
  start timer "tick" after 1000 ms
end
on timer
  put the long time
  put the abbreviated date
end`,
      },
    ],
  };
}

it('keeps the original instant private and advances on Hold, freezes on pause and reuses it on replay and reset', () => {
  const capture = movie();
  const saved = structuredClone(capture);
  const origin = { ...example, epochMs: Date.UTC(1991, 8, 7, 23, 59, 59) };
  const clock = { ...origin };
  const run = new StudioWorkerRun(capture, undefined, clock);
  clock.epochMs += 86_400_000;
  const history = new StudioReplayHistory();
  const messages = () => run.state().behaviors?.output?.map(({ text }) => text);
  history.apply(run, { kind: 'studio-play' });
  expect(run.advance(studioScoreTicksPerSecond - 1)).toBe(true);
  expect(messages()).toEqual(['11:59 PM', '9/7/91']);
  history.apply(run, { kind: 'studio-pause' });
  const paused = run.state();
  expect(run.advance(studioScoreTicksPerSecond * 2)).toBe(true);
  expect(run.state()).toEqual(paused);
  history.apply(run, { kind: 'studio-play' });
  expect(run.advance(studioScoreTicksPerSecond)).toBe(true);
  expect(run.state().score.held).toBe(true);
  expect(messages()).toEqual(['11:59 PM', '9/7/91', '12:00:00 AM', 'Sun, Sep 8, 1991']);
  history.apply(run, { kind: 'studio-pause' });
  const replay = history.prepare(run);
  let done = false;
  for (let i = 0; i < 100 && !done; i++) done = replay.advance();
  expect(done).toBe(true);
  const projection = run.replayProjection();
  expect(replay.candidate.replayProjection()).toEqual(projection);
  const { trace, ...rest } = projection.state.behaviors!;
  // A handler can produce several rows when it also applies effects.
  expect(new Set(trace.map((row) => row.event.kind))).toEqual(new Set(['movieStarted', 'timer']));
  for (const row of trace) expect(row.clock).toEqual(origin);
  expect(
    JSON.stringify({ ...projection, state: { ...projection.state, behaviors: rest } }),
  ).not.toContain('epochMs');
  run.reset();
  run.play();
  run.advance(0);
  expect(messages()).toEqual(['11:59 PM', '9/7/91']);
  expect(capture).toEqual(saved);
});

it('uses the captured systemDate at midnight across Hold, pause, replay and reset', () => {
  const capture = movie();
  capture.behaviorSources![0].source = `global opening as date = date(20000101)
on startMovie
  set opening to the systemDate
  put opening
  put opening.seconds
  hold score
  start timer "tick" after 1000 ms
end
on timer
  put the systemDate
  put the systemDate.seconds
  put the systemDate - opening
  put the frame
end`;
  const clock = {
    epochMs: Date.UTC(2024, 1, 28, 22, 59, 59),
    locale: 'sv-SE',
    timeZone: 'Europe/Stockholm',
  };
  const run = new StudioWorkerRun(capture, undefined, clock);
  const history = new StudioReplayHistory();
  const messages = () => run.state().behaviors?.output?.map(({ text }) => text);
  const opening = ['date( 2024, 2, 28 )', '86399'];
  history.apply(run, { kind: 'studio-play' });
  run.advance(2999);
  history.apply(run, { kind: 'studio-pause' });
  run.advance(6000);
  expect(messages()).toEqual(opening);
  history.apply(run, { kind: 'studio-play' });
  run.advance(3000);
  expect(messages()).toEqual([...opening, 'date( 2024, 2, 29 )', '0', '1', '0']);
  expect(run.state().score.held).toBe(true);
  for (const row of run.state().behaviors!.trace) expect(row.clock).toEqual(clock);
  history.apply(run, { kind: 'studio-pause' });
  const replay = history.prepare(run);
  let done = false;
  for (let i = 0; i < 100 && !done; i++) done = replay.advance();
  expect(done).toBe(true);
  expect(replay.candidate.replayProjection()).toEqual(run.replayProjection());
  replay.candidate.dispose();
  run.reset();
  run.play();
  run.advance(0);
  expect(messages()).toEqual(opening);
  run.dispose();
});

it('omits the local origin from traces that only read elapsed time', () => {
  const capture = movie();
  capture.behaviorSources![0].source = 'on startMovie\n  put the milliseconds\nend';
  const run = new StudioWorkerRun(capture, undefined, example);
  run.play();
  run.advance(0);
  expect(run.state().behaviors?.output?.[0].text).toBe('0');
  expect(run.state().behaviors?.trace).toHaveLength(1);
  expect(JSON.stringify(run.replayProjection())).not.toContain('epochMs');
});

it('samples the live wall clock once and does not resample it on replay or reset', () => {
  const now = vi.spyOn(Date, 'now').mockReturnValue(example.epochMs);
  try {
    const run = new StudioWorkerRun(movie());
    now.mockReturnValue(example.epochMs + 86_400_000);
    run.play();
    run.advance(0);
    const original = run.state().behaviors?.output;
    expect(original?.length).toBe(2);
    const replay = run.recreate();
    replay.play();
    replay.advance(0);
    expect(replay.state().behaviors?.output).toEqual(original);
    run.reset();
    run.play();
    run.advance(0);
    expect(run.state().behaviors?.output).toEqual(original);
    expect(now).toHaveBeenCalledTimes(1);
  } finally {
    now.mockRestore();
  }
});
