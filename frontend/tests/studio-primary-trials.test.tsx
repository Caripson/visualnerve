import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { BEHAVIOR_LIMITS } from '../src/behaviors/language';
import { blankGraph } from '../src/model/types';
import type { StudioSimulationView } from '../src/simulation/service';
import { createEmptySimulationModel } from '../src/simulation/starter';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import { studioBehaviorTrialCommand } from '../src/storage/studio-behavior-trial-command';
import {
  defaultStudioBehaviorTrialEvent,
  evaluateStudioBehaviorTrial,
  parseStudioBehaviorTrialEvent,
  studioBehaviorEventScope,
} from '../src/studio/behavior-diagnostics';
import { emptyStudioProject } from '../src/studio/document';
import { StudioBehaviorDiagnostics } from '../src/studio/StudioBehaviorDiagnostics';
import { StudioBehaviorTrace } from '../src/studio/StudioBehaviorTrace';

const movie = {
  id: 'events',
  name: 'Stage input',
  version: 4,
  source: `property seen as text = ""
on startMovie
  set mouseDownScript to "gate"
  set keyDownScript to "shortcut"
end
on primaryPointer "gate"
  set seen to event.handler
  set mouseDownScript to ""
  flushInputEvents()
  pass
end
on primaryPointer
  set seen to event.handler
end
on primaryKey "shortcut"
  set seen to concat(event.handler, event.code)
end`,
};

function capture(script = movie) {
  const project = emptyStudioProject();
  project.scenes = [{ id: 'scene', name: 'Opening', frameCount: 20 }];
  project.movieBehaviors = [
    { id: 'binding', definitionId: script.id, enabled: true, parameters: {} },
  ];
  const options = { durationSeconds: 1, seed: 1, runId: crypto.randomUUID() };
  const behaviorSources = [script];
  const model = createEmptySimulationModel();
  const run = new StudioWorkerRun({ project, model, behaviorSources, options });
  const flags = { spriteId: '', shift: false, alt: false, ctrl: false, meta: false };
  const pointer = {
    ...flags,
    kind: 'stage-pointer',
    pointerType: 'mouse',
    button: 'primary',
    x: 7,
    y: 1,
  } as const;
  run.play();
  run.advance(0);
  run.input({ ...pointer, phase: 'down' });
  run.input({ ...pointer, phase: 'drag', x: 9 });
  run.advance(1);
  run.input({ ...pointer, phase: 'up' });
  run.input({ ...flags, kind: 'stage-key', phase: 'down', key: 'a', code: 'KeyA', repeat: false });
  run.advance(2);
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
    stageChart: { diagramName: 'Input', nodeTitles: new Map() },
    opening: options,
  };
  return { view, state, trace: state.behaviors!.trace };
}

it('keeps the clipboard setting at entry when a key handler changes it and exposes a trial override', () => {
  const script = {
    ...movie,
    source: `on primaryPointer
  set editShortCutsEnabled to false
end
on primaryKey
  if editShortCutsEnabled() then
    set editShortCutsEnabled to false
  else
    set editShortCutsEnabled to true
  end if
end`,
  };
  const { view, state } = capture(script);
  expect(state.behaviors?.editShortCutsEnabled).toBe(true);
  render(
    <StudioBehaviorDiagnostics open definitions={[script]} run={view} onOpenTarget={vi.fn()} />,
  );
  const row = screen.getAllByText('Clipboard at handler entry · Off')[0].closest('li')!;
  fireEvent.click(within(row).getByRole('button', { name: 'Use event in trial' }));
  const checkbox = screen.getByRole('checkbox', {
    name: 'Allow cut, copy and paste at handler entry',
  });
  const runTrial = () => {
    fireEvent.click(screen.getByRole('button', { name: 'Run isolated trial' }));
    return screen.getByRole('region', { name: 'Trial result' });
  };
  expect(checkbox).not.toBeChecked();
  expect(runTrial()).toHaveTextContent('"enabled": true');
  fireEvent.click(checkbox);
  expect(runTrial()).toHaveTextContent('"enabled": false');
  expect(state.behaviors?.editShortCutsEnabled).toBe(true);
  for (const invalid of [null, 0, 'false']) {
    expect(
      evaluateStudioBehaviorTrial({
        source: script,
        scope: 'movie',
        event: defaultStudioBehaviorTrialEvent('primaryKey'),
        editShortCutsEnabled: invalid,
      }),
    ).toMatchObject({ ok: false, stage: 'parameters', path: 'editShortCutsEnabled' });
  }
});

it('validates primary handler names and rejects them on other Stage input events', () => {
  for (const kind of ['primaryKey', 'primaryPointer'] as const) {
    const base = defaultStudioBehaviorTrialEvent(kind);
    for (const event of [base, { ...base, handler: 'gate' }])
      expect(parseStudioBehaviorTrialEvent(event, 'movie')).toEqual({ ok: true, event });
    for (const handler of [
      null,
      4,
      '',
      '  ',
      'a\nb',
      'x'.repeat(BEHAVIOR_LIMITS.messageLength + 1),
    ])
      expect(parseStudioBehaviorTrialEvent({ ...base, handler }, 'movie')).toMatchObject({
        ok: false,
        path: 'event.handler',
      });
    expect(
      evaluateStudioBehaviorTrial({
        source: movie,
        scope: 'movie',
        event: { ...base, handler: 'missing' },
      }),
    ).toMatchObject({
      ok: false,
      stage: 'handler',
      path: 'event.handler',
    });
  }
  for (const kind of [
    'spritePointer',
    'castPointer',
    'framePointer',
    'moviePointer',
    'spriteKey',
    'castKey',
    'frameKey',
    'movieKey',
  ] as const) {
    const event = { ...defaultStudioBehaviorTrialEvent(kind), handler: 'gate' };
    expect(parseStudioBehaviorTrialEvent(event, studioBehaviorEventScope(kind))).toMatchObject({
      ok: false,
      path: 'event.handler',
    });
  }
});

it('offers only callbacks for the selected primary event in a fresh trial', () => {
  // An option's display text can collapse spaces. The underlying callback name must stay exact.
  const saved = { ...movie, source: movie.source.replaceAll('"gate"', '"go  now"') };
  render(<StudioBehaviorDiagnostics open definitions={[saved]} onOpenTarget={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Handler trial' }));
  fireEvent.change(screen.getByLabelText('Trial source'), { target: { value: 'saved:events' } });
  const event = screen.getByLabelText('Trial event');
  fireEvent.change(event, { target: { value: 'primaryPointer' } });
  const pointer = screen.getByLabelText('Primary handler');
  expect(pointer).toHaveValue('go  now');
  expect(within(pointer).queryByRole('option', { name: 'shortcut' })).toBeNull();
  fireEvent.change(pointer, { target: { value: 'primaryPointer' } });
  fireEvent.change(event, { target: { value: 'primaryKey' } });
  const key = screen.getByLabelText('Primary handler');
  expect(key).toHaveValue('shortcut');
  expect(within(key).queryByRole('option', { name: 'go now' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Run isolated trial' }));
  expect(screen.getByRole('region', { name: 'Trial result' })).toHaveTextContent('shortcutKeyA');
});

it('runs the named callback from saved and captured sources without changing the live routing or journal', () => {
  const { view, state, trace } = capture();
  const before = structuredClone(state);
  const graph = blankGraph('Input');
  graph.diagram.settings.behaviors = { definitions: [movie], bindings: [] };
  for (const [kind, seen] of [
    ['primaryPointer', 'gate'],
    ['primaryKey', 'shortcutKeyA'],
  ] as const) {
    const traceIndex = trace.findIndex((row) => row.event.kind === kind);
    const { event } = trace[traceIndex];
    const captured = { kind: 'captured', runId: view.id, snapshotId: view.snapshotId, traceIndex };
    const saved = {
      kind: 'saved',
      definitionId: movie.id,
      scope: 'movie',
      baseVersion: graph.diagram.version,
    };
    for (const request of [{ source: captured }, { source: saved, event }]) {
      expect(studioBehaviorTrialCommand(graph, request, () => view).result).toMatchObject({
        ok: true,
        event,
        properties: { seen },
        effects:
          kind === 'primaryKey'
            ? []
            : [
                { kind: 'setPrimaryScript', slot: 'mouseDownScript', handler: '' },
                { kind: 'flushInputEvents' },
              ],
      });
    }
  }
  expect(state).toEqual(before);
});

it('shows live choices separately from captured names and switches callbacks in a trial', () => {
  const { view, trace } = capture();
  render(
    <StudioBehaviorDiagnostics
      open
      definitions={[movie]}
      project={view.project}
      run={view}
      onOpenTarget={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByText('Primary handlers'));
  const scripts = screen.getByRole('list', { name: 'Current primary handlers' });
  expect(scripts).toHaveTextContent('mouseDownScript · Disconnected');
  expect(scripts).toHaveTextContent('keyDownScript · shortcut');
  const pick = (handler: string) => {
    const row = screen
      .getAllByText(new RegExp('Primary handler · ' + handler + '$'))[0]
      .closest('li')!;
    fireEvent.click(within(row).getByRole('button', { name: 'Use event in trial' }));
    expect(screen.getByLabelText('Primary handler')).toHaveValue(handler);
    fireEvent.click(screen.getByRole('button', { name: 'Run isolated trial' }));
    return screen.getByRole('region', { name: 'Trial result' });
  };
  expect(pick('gate')).toHaveTextContent('flushInputEvents');
  fireEvent.change(screen.getByLabelText('Primary handler'), {
    target: { value: 'primaryPointer' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Run isolated trial' }));
  expect(screen.getByRole('region', { name: 'Trial result' })).toHaveTextContent(
    '"seen": "primaryPointer"',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Trace' }));
  expect(pick('primaryPointer')).toHaveTextContent('No effects proposed.');
  fireEvent.click(screen.getByRole('button', { name: 'Trace' }));
  expect(pick('shortcut')).toHaveTextContent('shortcutKeyA');
  fireEvent.click(screen.getByRole('button', { name: 'Trace' }));
  expect(screen.getByText('Flushed inputs · 1')).toBeVisible();
  render(<StudioBehaviorTrace project={view.project} rows={trace} />);
  fireEvent.click(screen.getByText(`Behavior trace (${trace.length})`));
  expect(screen.getByRole('list', { name: 'Behavior trace' })).toHaveTextContent(
    'Primary handler · gate',
  );
});
