import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { blankGraph } from '../src/model/types';
import type { StudioSimulationView } from '../src/simulation/service';
import { createEmptySimulationModel } from '../src/simulation/starter';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import { studioBehaviorTrialCommand } from '../src/storage/studio-behavior-trial-command';
import {
  defaultStudioBehaviorTrialEvent,
  evaluateStudioBehaviorTrial,
} from '../src/studio/behavior-diagnostics';
import { emptyStudioProject } from '../src/studio/document';
import { StudioBehaviorDiagnostics } from '../src/studio/StudioBehaviorDiagnostics';

const clock = {
  epochMs: Date.UTC(2026, 11, 31, 22, 59, 59),
  locale: 'sv-SE',
  timeZone: 'Europe/Stockholm',
};
const script = {
  id: 'clock',
  name: 'Midnight',
  version: 4,
  source: `on startMovie
  hold score
  start timer "pulse" every 500 ms
end
on timer
  if event.iteration == 1 then
    startTimer
  else
    put the date
    put the long time
    put the timer
    put the ticks
    put the milliseconds
    put the frame
    put lastEventTicks()
  end if
end`,
};

it('shares a reset across callbacks, replays the original clock from a trace and isolates trial overrides', () => {
  const project = emptyStudioProject();
  project.scenes = [{ id: 'opening', name: 'Opening', frameCount: 60 }];
  project.movieBehaviors = [
    { id: 'owner', definitionId: script.id, enabled: true, parameters: {} },
  ];
  const options = { durationSeconds: 3, seed: 1, runId: crypto.randomUUID() };
  const behaviorSources = [script];
  const model = createEmptySimulationModel();
  const run = new StudioWorkerRun({ project, model, behaviorSources, options }, undefined, clock);
  run.play();
  run.advance(3000);
  const state = run.state();
  expect(state.behaviorFault).toBeUndefined();
  const messages = ['2027-01-01', '00:00:00', '30', '60', '1000', '0', '1500'];
  expect(state.behaviors?.output?.map(({ text }) => text)).toEqual(messages);
  expect(state.behaviors?.timerStartTick).toBe(1500);
  const trace = state.behaviors!.trace;
  const traceIndex = trace.findIndex((row) => row.event.tick === 3000 && row.clock);
  expect(trace[traceIndex]).toMatchObject({ clock, timerStartTick: 1500 });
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
    stageChart: { diagramName: 'Time trial', nodeTitles: new Map() },
    opening: options,
  };
  const graph = blankGraph('Time trial');
  graph.diagram.settings.behaviors = { definitions: behaviorSources, bindings: [] };
  const captured = { kind: 'captured', runId: view.id, snapshotId: view.snapshotId, traceIndex };
  const saved = {
    kind: 'saved',
    definitionId: script.id,
    scope: 'movie',
    baseVersion: graph.diagram.version,
  };
  for (const trial of [
    { source: captured },
    { source: saved, event: trace[traceIndex].event, clock, timerStartTick: 1500 },
  ]) {
    expect(studioBehaviorTrialCommand(graph, trial, () => view).result).toMatchObject({
      ok: true,
      clock,
      timerStartTick: 1500,
      output: messages.map((text) => ({ text })),
    });
  }
  expect(
    studioBehaviorTrialCommand(
      graph,
      {
        source: captured,
        clock: { ...clock, timeZone: 'UTC' },
        timerStartTick: 0,
      },
      () => view,
    ).result,
  ).toMatchObject({
    ok: true,
    output: ['2026-12-31', '23:00:00', '60', '60', '1000', '0', '3000'].map((text) => ({ text })),
  });

  render(
    <StudioBehaviorDiagnostics
      open
      definitions={behaviorSources}
      run={view}
      project={project}
      onOpenTarget={vi.fn()}
    />,
  );
  const row = screen.getAllByText(/Playback origin .*Europe\/Stockholm/)[0].closest('li')!;
  expect(row).toHaveTextContent('started at tick 1500');
  fireEvent.click(within(row).getByRole('button', { name: 'Use event in trial' }));
  fireEvent.click(screen.getByRole('button', { name: 'Run isolated trial' }));
  const log = screen.getByRole('list', { name: 'Trial messages' });
  expect(Array.from(log.querySelectorAll('pre'), (node) => node.textContent)).toEqual(messages);
  expect(run.state()).toEqual(state);
  run.reset();
  expect(run.state().behaviors?.timerStartTick).toBeUndefined();
  run.dispose();
});

const trial = {
  scope: 'movie' as const,
  source: {
    version: 4,
    source: 'on startMovie\n  put the time\n  put the timer\n  startTimer\n  put the timer\nend',
  },
  event: { ...defaultStudioBehaviorTrialEvent('movieStarted'), tick: 3000 },
};

it('seeds fresh trials only when read, preserving entry values before a proposed reset', () => {
  const response = evaluateStudioBehaviorTrial(trial);
  expect(response).toMatchObject({
    ok: true,
    clock: { epochMs: expect.any(Number) },
    timerStartTick: 0,
    effects: [{ kind: 'resetElapsedTimer', line: 4, column: 3 }],
    output: [{ text: expect.any(String) }, { text: '60' }, { text: '0' }],
  });
  const noClock = evaluateStudioBehaviorTrial({
    ...trial,
    source: { version: 4, source: 'on startMovie\n  put the frame\nend' },
  });
  expect(noClock).toMatchObject({ ok: true });
  expect(noClock).not.toHaveProperty('clock');
  expect(noClock).not.toHaveProperty('timerStartTick');
});

it('rejects malformed or out-of-range clock samples before proposing effects', () => {
  for (const [path, value] of [
    ['clock', null],
    ['clock', { ...clock, timeZone: 'Invalid/Zone' }],
    ['clock', { ...clock, extra: 5 }],
    ['timerStartTick', -1],
    ['timerStartTick', 3001],
    ['timerStartTick', 1.5],
    ['timerStartTick', '0'],
  ] as const) {
    expect(evaluateStudioBehaviorTrial({ ...trial, [path]: value })).toMatchObject({
      ok: false,
      stage: 'parameters',
      path,
    });
  }
  expect(
    evaluateStudioBehaviorTrial({
      ...trial,
      clock: { ...clock, epochMs: 8_000_000_000_000_000 },
      event: { ...trial.event, tick: Number.MAX_SAFE_INTEGER },
    }),
  ).toMatchObject({ ok: false, path: 'clock' });
});
