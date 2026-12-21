import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { SeededRandom } from '../src/simulation/random';
import type { StudioSimulationView } from '../src/simulation/service';
import { createEmptySimulationModel } from '../src/simulation/starter';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import {
  defaultStudioBehaviorTrialEvent,
  evaluateStudioBehaviorTrial,
} from '../src/studio/behavior-diagnostics';
import { emptyStudioProject } from '../src/studio/document';
import { StudioBehaviorDiagnostics } from '../src/studio/StudioBehaviorDiagnostics';

const movie = {
  id: 'm',
  name: 'Movie',
  version: 4,
  source: `on startMovie
    put random(6)
    set the randomSeed to 0
  end`,
};
const score = {
  id: 's',
  name: 'Roll',
  version: 4,
  source: `on frameEntered
    put the randomSeed
    put random(1000)
  end`,
};

function setup(definition = score) {
  const project = emptyStudioProject();
  project.scenes = [{ id: 'scene', name: 'Scene', frameCount: 60 }];
  project.movieBehaviors = [{ id: 'movie', definitionId: movie.id, enabled: true, parameters: {} }];
  project.frameBehaviors = [0, 1].map((frame) => ({
    id: 'frame' + frame,
    frame,
    sceneId: 'scene',
    definitionId: definition.id,
    enabled: true,
    parameters: {},
  }));
  const capture = {
    project,
    behaviorSources: [movie, definition],
    options: { durationSeconds: 2, seed: 2 ** 32 + 7, runId: crypto.randomUUID() },
    model: createEmptySimulationModel(),
  };
  const run = new StudioWorkerRun(capture);
  run.play();
  run.advance(100);
  return { run, capture };
}

it('shares a private script stream from Movie through Score and restores it on reset and replay', () => {
  const { run } = setup();
  const original = run.state();
  const state = original.behaviors!;
  expect(original.behaviorFault).toBeUndefined();
  const stream = new SeededRandom(0, 'studio.random');
  const first = 1 + Math.floor(stream.next() * 1000);
  const mid = stream.seed;
  const second = 1 + Math.floor(stream.next() * 1000);
  expect(state.randomSeed).toBe(stream.seed);
  const entry = (id: string) => state.trace.find((row) => row.instanceId === id);
  expect(entry('movie')?.randomSeed).toBe(7);
  expect(entry('frame0')?.randomSeed).toBe(0);
  expect(entry('frame1')?.randomSeed).toBe(mid);
  expect(state.output?.map((row) => row.text)).toEqual([
    String(1 + Math.floor(new SeededRandom(7, 'studio.random').next() * 6)),
    '0',
    String(first),
    String(mid),
    String(second),
  ]);
  const replay = run.recreate();
  replay.play();
  replay.advance(100);
  expect(replay.replayProjection()).toEqual(run.replayProjection());
  run.reset();
  expect(run.state().behaviors?.randomSeed).toBeUndefined();
  run.play();
  run.advance(100);
  expect(run.state().behaviors).toEqual(state);
  replay.dispose();
  run.dispose();
});

it('leaves the previous seed intact when a later script fails after a draw', () => {
  const { run } = setup({
    ...score,
    source: 'on frameEntered\n  put random(9)\n  the randomSeed = 42\n  put random(0)\nend',
  });
  const fault = run.state();
  expect(fault.behaviorFault).toBeDefined();
  expect(fault.behaviors?.randomSeed).toBe(0);
  expect(fault.behaviors?.output).toHaveLength(1);
  expect(fault.behaviors?.trace.at(-1)).toMatchObject({ randomSeed: 0, outcome: 'error' });
  run.dispose();
});

it('replays the trace seed in diagnostics and allows isolated edits without changing live state', () => {
  const { run, capture } = setup();
  const state = run.state();
  const view: StudioSimulationView = {
    ...capture,
    state,
    id: capture.options.runId,
    snapshotId: 1,
    resetRevision: 0,
    diagramId: 'diagram',
    diagramVersion: 1,
    stageChart: { diagramName: 'Random', nodeTitles: new Map() },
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
  const row = screen.getByText('Random seed at handler entry · 0').closest('li')!;
  fireEvent.click(within(row).getByRole('button', { name: 'Use event in trial' }));
  const field = screen.getByLabelText('Random seed at handler entry');
  expect(field).toHaveValue(0);
  const trial = () => fireEvent.click(screen.getByRole('button', { name: 'Run isolated trial' }));
  for (const seed of [0, 123]) {
    const random = new SeededRandom(seed, 'studio.random');
    const roll = String(1 + Math.floor(random.next() * 1000));
    if (seed) fireEvent.change(field, { target: { value: String(seed) } });
    trial();
    expect(screen.getByText('Next random seed · ' + random.seed)).toBeVisible();
    const log = screen.getByRole('list', { name: 'Trial messages' });
    expect(Array.from(log.querySelectorAll('pre'), (node) => node.textContent)).toEqual([
      String(seed),
      roll,
    ]);
  }
  expect(run.state()).toEqual(state);
  run.dispose();
});

it('rejects invalid overrides and chains trials by passing the resulting seed', () => {
  const trial = {
    scope: 'frame' as const,
    source: score,
    event: defaultStudioBehaviorTrialEvent('frameEntered'),
  };
  const first = evaluateStudioBehaviorTrial(trial);
  if (!first.ok) throw new Error(first.diagnostic.message);
  expect(first.randomSeed).toBe(1);
  const again = evaluateStudioBehaviorTrial({ ...trial, randomSeed: first.nextRandomSeed });
  expect(again).toMatchObject({ ok: true, randomSeed: first.nextRandomSeed });
  for (const seed of [-1, 2 ** 32, 1.3, NaN, '7', null]) {
    expect(evaluateStudioBehaviorTrial({ ...trial, randomSeed: seed })).toMatchObject({
      ok: false,
      stage: 'parameters',
      path: 'randomSeed',
    });
  }
  const inert = evaluateStudioBehaviorTrial({
    ...trial,
    source: { version: 4, source: 'on frameEntered\n  put sample(9, 3)\nend' },
  });
  expect(inert).toMatchObject({ ok: true });
  expect(inert).not.toHaveProperty('randomSeed');
  expect(inert).not.toHaveProperty('nextRandomSeed');
});
