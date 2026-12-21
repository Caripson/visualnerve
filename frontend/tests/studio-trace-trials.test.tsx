import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { STUDIO_DEFAULT_TRACE_SETTINGS } from '../src/behaviors/language-contract';
import { blankGraph } from '../src/model/types';
import type { StudioSimulationView } from '../src/simulation/service';
import { createEmptySimulationModel } from '../src/simulation/starter';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import { studioBehaviorTrialCommand } from '../src/storage/studio-behavior-trial-command';
import {
  defaultStudioBehaviorTrialEvent,
  evaluateStudioBehaviorTrial,
  studioBehaviorTraceTrialSeed,
} from '../src/studio/behavior-diagnostics';
import { emptyStudioProject } from '../src/studio/document';
import { studioScoreFrameTicks } from '../src/studio/score-tempo';
import { StudioBehaviorDiagnostics } from '../src/studio/StudioBehaviorDiagnostics';

const movie = {
  id: 'movie',
  name: 'Trace a value',
  version: 4,
  source: `on startMovie
  the traceLogFile = "Run.txt"
  the trace = TRUE
  put 7
  the trace = FALSE
  the traceLogFile = EMPTY
end`,
};
const score = {
  id: 'frame',
  name: 'Count',
  version: 4,
  source: `function plusOne(n as number) as number
  put n
  return n + 1
end function
on frameEntered
  put plusOne(7)
  the traceLoad = 0
end`,
};
const initial = { trace: true, traceLoad: 2, traceLogFile: 'Capture.txt' } as const;
const event = defaultStudioBehaviorTrialEvent('movieStarted');

it('reports trace entry settings, statement order and final settings separately from trial effects', () => {
  const result = evaluateStudioBehaviorTrial({ source: movie, scope: 'movie', event });
  expect(result).toMatchObject({
    ok: true,
    traceSettings: STUDIO_DEFAULT_TRACE_SETTINGS,
    nextTraceSettings: STUDIO_DEFAULT_TRACE_SETTINGS,
    output: [
      { category: 'statement', text: 'put 7', line: 4, logFile: 'Run.txt' },
      { text: '7', line: 4, logFile: 'Run.txt' },
      { category: 'statement', text: 'the trace = FALSE', line: 5, logFile: 'Run.txt' },
    ],
    effects: [],
  });
  if (!result.ok) throw new Error(result.diagnostic.message);
  expect(result.output![1]).not.toHaveProperty('category');
});

it('validates complete settings for saved trials and refuses malformed entries before running code', () => {
  const graph = blankGraph('Saved script');
  graph.diagram.settings.behaviors = { definitions: [movie], bindings: [] };
  const source = {
    kind: 'saved',
    scope: 'movie',
    definitionId: movie.id,
    baseVersion: graph.diagram.version,
  };
  const trial = (traceSettings: unknown) =>
    studioBehaviorTrialCommand(graph, { source, event, traceSettings }, () => undefined).result;
  const settings = { ...initial, traceLoad: 1, traceLogFile: '🙂'.repeat(64) };
  expect(trial(settings)).toMatchObject({
    ok: true,
    traceSettings: settings,
    nextTraceSettings: { ...STUDIO_DEFAULT_TRACE_SETTINGS, traceLoad: 1 },
  });
  const getter = vi.fn(() => true);
  for (const malformed of [
    null,
    0,
    [],
    { trace: true },
    { ...initial, extra: 'bad' },
    { ...initial, trace: 1 },
    { ...initial, traceLoad: 3 },
    { ...initial, traceLoad: 1.5 },
    { ...initial, traceLoad: '2' },
    { ...initial, traceLogFile: null },
    { ...settings, traceLogFile: settings.traceLogFile + 'x' },
    { ...initial, traceLogFile: 'bad\nname' },
    Object.defineProperty({ ...initial }, 'trace', { get: getter }),
  ]) {
    const result = trial(malformed);
    expect(result).toMatchObject({ ok: false, stage: 'parameters', path: 'traceSettings' });
    expect(result).not.toHaveProperty('output');
  }
  expect(getter).not.toHaveBeenCalled();
});

function capture() {
  const project = emptyStudioProject();
  project.scenes = [{ id: 'scene', name: 'Scene', frameCount: 60 }];
  project.movieBehaviors = [{ id: 'start', definitionId: movie.id, enabled: true, parameters: {} }];
  project.frameBehaviors = [
    {
      id: 'counter',
      frame: 0,
      sceneId: 'scene',
      definitionId: score.id,
      enabled: true,
      parameters: {},
    },
  ];
  const options = { durationSeconds: 1, seed: 1, runId: crypto.randomUUID() };
  const behaviorSources = [
    {
      ...movie,
      source: `on startMovie
  the traceLogFile = "Capture.txt"
  the traceLoad = 2
  the trace = TRUE
end`,
    },
    score,
  ];
  const model = createEmptySimulationModel();
  const run = new StudioWorkerRun({ project, model, behaviorSources, options });
  run.play();
  run.advance(studioScoreFrameTicks);
  run.pause();
  const state = run.state();
  run.dispose();
  expect(state.behaviorFault).toBeUndefined();
  const view: StudioSimulationView = {
    project,
    model,
    behaviorSources,
    options,
    state,
    id: options.runId,
    snapshotId: 1,
    resetRevision: 0,
    diagramId: 'diagram',
    diagramVersion: 1,
    stageChart: { diagramName: 'Trace', nodeTitles: new Map() },
    opening: options,
  };
  const trace = state.behaviors!.trace;
  const index = trace.findIndex((row) => row.instanceId === 'counter');
  return { view, row: trace[index], index, state };
}

it('restores entry settings on captured REST trials and allows an independent override', () => {
  const { view, row, index, state } = capture();
  expect(row.traceSettings).toEqual(initial);
  expect(state.behaviors?.traceSettings).toEqual({ ...initial, traceLoad: 0 });
  const result = evaluateStudioBehaviorTrial(
    studioBehaviorTraceTrialSeed(row, score, 1, {}, view.behaviorSources),
  );
  expect(result).toMatchObject({
    ok: true,
    traceSettings: initial,
    nextTraceSettings: { ...initial, traceLoad: 0 },
  });
  const source = {
    kind: 'captured',
    runId: view.id,
    snapshotId: view.snapshotId,
    traceIndex: index,
  };
  const graph = blankGraph('Captured');
  expect(studioBehaviorTrialCommand(graph, { source }, () => view).result).toEqual(result);
  const changed = { trace: false, traceLoad: 1, traceLogFile: 'Trial.txt' };
  expect(
    studioBehaviorTrialCommand(graph, { source, traceSettings: changed }, () => view).result,
  ).toMatchObject({
    ok: true,
    traceSettings: changed,
    nextTraceSettings: { ...changed, traceLoad: 0 },
    output: [
      { text: '7', functionName: 'plusOne', logFile: 'Trial.txt' },
      { text: '8', logFile: 'Trial.txt' },
    ],
  });
  expect(
    studioBehaviorTrialCommand(graph, { source, traceSettings: null }, () => view).result,
  ).toMatchObject({
    ok: false,
    stage: 'parameters',
    path: 'traceSettings',
  });
  expect(row.traceSettings).toEqual(initial);
});

it('opens editable trace settings from a captured row and distinguishes statements from put messages', () => {
  const { view, row } = capture();
  render(
    <StudioBehaviorDiagnostics
      open
      definitions={view.behaviorSources!}
      run={view}
      project={view.project}
      onOpenTarget={vi.fn()}
    />,
  );
  const item = screen
    .getByText('Trace settings at handler entry · Statements on · Loads 2 · Capture.txt')
    .closest('li')!;
  fireEvent.click(within(item).getByRole('button', { name: 'Use event in trial' }));
  fireEvent.click(screen.getByText(/Trace settings at handler entry/, { selector: 'summary' }));
  const trace = screen.getByRole('checkbox', { name: 'Trace statements' });
  const load = screen.getByRole('combobox', { name: 'Trace load level' });
  const file = screen.getByRole('textbox', { name: 'Trace log file name' });
  expect(trace).toBeChecked();
  expect(load).toHaveValue('2');
  expect(file).toHaveValue('Capture.txt');
  expect(file).toHaveAttribute('maxlength', '128');
  const trial = () => {
    fireEvent.click(screen.getByRole('button', { name: 'Run isolated trial' }));
    return within(screen.getByRole('list', { name: 'Trial messages' }));
  };
  const before = trial();
  expect(before.getAllByText('Statement')).toHaveLength(4);
  expect(before.getAllByText('Put')).toHaveLength(2);
  expect(before.getByText('put n').closest('li')).toHaveTextContent('plusOne() · Capture.txt');
  expect(
    screen.getByText('Next trace settings · Statements on · Loads 0 · Capture.txt'),
  ).toBeVisible();
  fireEvent.click(trace);
  expect(screen.queryByRole('list', { name: 'Trial messages' })).toBeNull();
  fireEvent.change(load, { target: { value: '1' } });
  fireEvent.change(file, { target: { value: 'Trial.txt' } });
  const after = trial();
  expect(after.queryByText('Statement')).toBeNull();
  expect(after.getAllByText('Put')).toHaveLength(2);
  expect(after.getByText('7').closest('li')).toHaveTextContent('plusOne() · Trial.txt');
  expect(
    screen.getByText('Next trace settings · Statements off · Loads 0 · Trial.txt'),
  ).toBeVisible();
  expect(row.traceSettings).toEqual(initial);
});
