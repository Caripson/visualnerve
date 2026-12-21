import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { StudioSimulationView } from '../src/simulation/service';
import { createEmptySimulationModel } from '../src/simulation/starter';
import { StudioReplayHistory } from '../src/simulation/studio-replay';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import {
  defaultStudioBehaviorTrialEvent,
  evaluateStudioBehaviorTrial,
} from '../src/studio/behavior-diagnostics';
import { emptyStudioProject } from '../src/studio/document';
import { studioScoreFrameTicks } from '../src/studio/score-tempo';
import { StudioBehaviorDiagnostics } from '../src/studio/StudioBehaviorDiagnostics';

const movie = {
  id: 'm',
  name: 'Display totals',
  version: 4,
  source: `on startMovie
  put the floatPrecision
  put 2.5
  set the floatPrecision to 0
  put 2.56
end`,
};
const score = {
  id: 's',
  name: 'Measure',
  version: 4,
  source: `on frameEntered
  put the floatPrecision
  put 3.125
  put string(3.50)
  if event.frame == 0 then
    the floatPrecision = -2
  end if
end`,
};
const opening = ['4', '2.5000', '3'];
const whole = ['0', '3', '4'];
const trimmed = ['-2', '3.13', '3.5'];

function setup(frameScript = score, movieScript = movie, framesEnabled = true) {
  const project = emptyStudioProject();
  project.scenes = [{ id: 'scene', name: 'Scene', frameCount: 60 }];
  project.movieBehaviors = [
    { id: 'movie', definitionId: movieScript.id, enabled: true, parameters: {} },
  ];
  project.frameBehaviors = [0, 1].map((frame) => ({
    id: 'frame' + frame,
    frame,
    sceneId: 'scene',
    definitionId: frameScript.id,
    enabled: framesEnabled,
    parameters: {},
  }));
  const capture = {
    project,
    behaviorSources: [movieScript, frameScript],
    options: { durationSeconds: 2, seed: 1, runId: crypto.randomUUID() },
    model: createEmptySimulationModel(),
  };
  return { run: new StudioWorkerRun(capture), capture };
}

it.each([false, true])(
  'chooses the initial movie format with precision script enabled = %s',
  (enabled) => {
    const { run } = setup(
      { ...score, source: 'on frameEntered\n  set the floatPrecision to 2\nend' },
      { ...movie, source: 'on startMovie\n  put 2.5\n  put string(7.0)\nend' },
      enabled,
    );
    expect(run.state().behaviors?.floatPrecision).toBe(enabled ? 4 : undefined);
    run.play();
    run.advance(studioScoreFrameTicks - 1);
    const state = run.state().behaviors!;
    expect(state.output?.map(({ text }) => text)).toEqual(
      enabled ? ['2.5000', '7.0000'] : ['2.5', '7'],
    );
    expect(state.floatPrecision).toBe(enabled ? 2 : undefined);
    expect(state.trace.find((row) => row.instanceId === 'movie')?.floatPrecision).toBe(
      enabled ? 4 : undefined,
    );
    run.dispose();
  },
);

it('carries zero and negative precision from Movie through Score, pause, replay and reset', () => {
  const { run } = setup();
  const history = new StudioReplayHistory();
  const messages = () => run.state().behaviors?.output?.map(({ text }) => text);
  history.apply(run, { kind: 'studio-play' });
  run.advance(studioScoreFrameTicks - 1);
  history.apply(run, { kind: 'studio-pause' });
  const paused = run.state();
  expect(paused.behaviorFault).toBeUndefined();
  expect(paused.behaviors?.floatPrecision).toBe(-2);
  expect(messages()).toEqual([...opening, ...whole]);
  run.advance(studioScoreFrameTicks);
  expect(run.state()).toEqual(paused);
  history.apply(run, { kind: 'studio-play' });
  run.advance(studioScoreFrameTicks);
  history.apply(run, { kind: 'studio-pause' });
  const state = run.state().behaviors!;
  expect(messages()).toEqual([...opening, ...whole, ...trimmed]);
  for (const [instanceId, floatPrecision] of [
    ['movie', 4],
    ['frame0', 0],
    ['frame1', -2],
  ] as const) {
    expect(state.trace.find((row) => row.instanceId === instanceId)).toMatchObject({
      floatPrecision,
    });
  }
  const replay = history.prepare(run);
  let verified = false;
  for (let i = 0; i < 100 && !verified; i++) verified = replay.advance();
  expect(verified).toBe(true);
  expect(replay.candidate.replayProjection()).toEqual(run.replayProjection());
  replay.candidate.dispose();
  run.reset();
  expect(run.state().behaviors?.floatPrecision).toBe(4);
  expect(messages() ?? []).toEqual([]);
  run.play();
  run.advance(studioScoreFrameTicks);
  run.pause();
  expect(run.state().behaviors).toEqual(state);
  run.dispose();
});

it('retains the last committed precision and messages when a later change fails', () => {
  const { run } = setup({
    ...score,
    source: `on frameEntered
  the floatPrecision = -3
  put 7.1234
  set the floatPrecision to event.frame + 16
end`,
  });
  run.play();
  run.advance(studioScoreFrameTicks);
  const fault = run.state();
  expect(fault.behaviorFault).toMatchObject({
    line: 4,
    event: { kind: 'frameEntered', frame: 0 },
    message: expect.stringContaining('Float precision'),
  });
  expect(fault.behaviors?.floatPrecision).toBe(0);
  expect(fault.behaviors?.output?.map(({ text }) => text)).toEqual(opening);
  expect(fault.behaviors?.trace.at(-1)).toMatchObject({
    instanceId: 'frame0',
    outcome: 'error',
    floatPrecision: 0,
  });
  run.dispose();
});

it('opens a negative trace precision in diagnostics and tries zero without editing live state', () => {
  const { run, capture } = setup();
  run.play();
  run.advance(studioScoreFrameTicks);
  run.pause();
  const state = run.state();
  const view: StudioSimulationView = {
    ...capture,
    state,
    id: capture.options.runId,
    snapshotId: 1,
    resetRevision: 0,
    diagramId: 'diagram',
    diagramVersion: 1,
    stageChart: { diagramName: 'Precision', nodeTitles: new Map() },
    opening: capture.options,
  };
  render(
    <StudioBehaviorDiagnostics
      open
      definitions={capture.behaviorSources}
      run={view}
      project={capture.project}
      onOpenTarget={vi.fn()}
    />,
  );
  const row = screen.getByText('Float precision at handler entry · -2').closest('li')!;
  fireEvent.click(within(row).getByRole('button', { name: 'Use event in trial' }));
  const field = screen.getByLabelText('Float precision at handler entry');
  expect(field).toHaveValue(-2);
  const trialMessages = () => {
    fireEvent.click(screen.getByRole('button', { name: 'Run isolated trial' }));
    const log = screen.getByRole('list', { name: 'Trial messages' });
    return Array.from(log.querySelectorAll('pre'), (node) => node.textContent);
  };
  expect(trialMessages()).toEqual(trimmed);
  fireEvent.change(field, { target: { value: '0' } });
  expect(field).toHaveValue(0);
  expect(trialMessages()).toEqual(whole);
  expect(run.state()).toEqual(state);
  run.dispose();
});

it('validates trial precision overrides and returns the entry and resulting values separately', () => {
  expect(
    evaluateStudioBehaviorTrial({
      scope: 'movie',
      source: movie,
      event: defaultStudioBehaviorTrialEvent('movieStarted'),
    }),
  ).toMatchObject({ ok: true, floatPrecision: 4, nextFloatPrecision: 0 });
  const trial = {
    scope: 'frame' as const,
    source: score,
    event: { ...defaultStudioBehaviorTrialEvent('frameEntered'), frame: 0 },
  };
  expect(evaluateStudioBehaviorTrial(trial)).toMatchObject({
    ok: true,
    floatPrecision: 4,
    nextFloatPrecision: -2,
  });
  for (const floatPrecision of [-15, 0, 15]) {
    expect(evaluateStudioBehaviorTrial({ ...trial, floatPrecision })).toMatchObject({
      ok: true,
      floatPrecision,
      nextFloatPrecision: -2,
    });
  }
  for (const floatPrecision of [-16, 16, -1.5, NaN, Infinity, '0', null]) {
    expect(evaluateStudioBehaviorTrial({ ...trial, floatPrecision })).toMatchObject({
      ok: false,
      stage: 'parameters',
      path: 'floatPrecision',
    });
  }
});
