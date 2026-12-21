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
  studioBehaviorTraceTrialSeed,
} from '../src/studio/behavior-diagnostics';
import { emptyStudioProject } from '../src/studio/document';
import { StudioBehaviorDiagnostics } from '../src/studio/StudioBehaviorDiagnostics';
import { StudioBehaviorTrace } from '../src/studio/StudioBehaviorTrace';

const clock = {
  id: 'clock',
  name: 'Clock',
  version: 4,
  source: `parent
property count as number = 0
function prepareFrame() as number
  set count to timerCount()
  return count
end function
function pulse(label as text) as number
  set count to timerIteration(label)
  return count
end function`,
};
const movie = {
  id: 'movie',
  name: 'Timers',
  version: 4,
  source: `instance left = new "clock"
property first as text = ""
property owner as text = ""
property remaining as number = 0
on movieStarted
  start timer "Keep" every 10 ms to instance left handler "pulse"
  start timer "Quick" every 2 ms handler "update"
end
on timer "update"
  set first to timerName(1)
  set remaining to timerRemainingMs(first)
  cancel timer first
  start timer "New" after 1 ms
  set owner to timerBindingId("New")
end
on timer
  set first to "default"
end`,
};

function capture(through = 6, opening = movie) {
  const project = emptyStudioProject();
  project.scenes = [{ id: 'opening', name: 'Opening', frameCount: 60 }];
  project.movieBehaviors = [{ id: 'owner', definitionId: movie.id, enabled: true, parameters: {} }];
  const options = { durationSeconds: 1, seed: 1, runId: crypto.randomUUID() };
  const behaviorSources = [opening, clock];
  const model = createEmptySimulationModel();
  const run = new StudioWorkerRun({ project, model, behaviorSources, options });
  run.play();
  expect(run.advance(through)).toBe(true);
  const state = run.state();
  run.dispose();
  expect(state.behaviors?.trace.filter((t) => t.outcome === 'error')).toEqual([]);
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
    stageChart: { diagramName: 'Timer trial', nodeTitles: new Map() },
    opening: options,
  };
  return { view, state, trace: state.behaviors!.trace };
}

it('restores entry timers in registration order for a named callback, independent of later deadlines and edits', () => {
  const { trace, state, view } = capture();
  const traceIndex = trace.findIndex((t) => t.event.kind === 'timer');
  const row = trace[traceIndex];
  expect(row.timers).toMatchObject([
    { name: 'Keep', dueTick: 30, instance: 'left', handler: 'pulse' },
    { name: 'Quick', dueTick: 12, handler: 'update', iteration: 2 },
  ]);
  expect(state.behaviors!.timers?.map((t) => t.name)).toEqual(['New', 'Quick']);
  const result = evaluateStudioBehaviorTrial(
    studioBehaviorTraceTrialSeed(row, movie, 1, {}, [clock, movie]),
  );
  expect(result).toMatchObject({
    ok: true,
    event: row.event,
    timers: row.timers,
    properties: { first: 'Keep', remaining: 8, owner: 'owner' },
  });
  const graph = blankGraph('Test');
  graph.diagram.settings.behaviors = { definitions: [clock, movie], bindings: [] };
  const source = { kind: 'captured', runId: view.id, snapshotId: view.snapshotId, traceIndex };
  expect(studioBehaviorTrialCommand(graph, { source }, () => view).result).toEqual(result);
  const timers = row.timers!.slice().reverse();
  expect(studioBehaviorTrialCommand(graph, { source, timers }, () => view).result).toMatchObject({
    ok: true,
    timers,
    properties: { first: 'Quick', remaining: 2, owner: 'owner' },
  });
  const saved = {
    kind: 'saved',
    scope: 'movie',
    definitionId: movie.id,
    baseVersion: graph.diagram.version,
  };
  expect(
    studioBehaviorTrialCommand(graph, { source: saved, timers, event: row.event }, () => undefined)
      .result,
  ).toMatchObject({
    ok: true,
    timers,
    properties: { first: 'Quick', owner: 'trial' },
  });
  expect(row.timers![0].name).toBe('Keep');
});

it('opens a child frame callback with the owning movie source and captured entry timers', () => {
  const { view, trace } = capture(0);
  const frame = trace.find((t) => t.event.kind === 'framePrepared')!;
  expect(frame.event).toMatchObject({ instance: 'left' });
  const seed = studioBehaviorTraceTrialSeed(frame, movie, 1, {}, view.behaviorSources);
  expect(seed.scope).toBe('movie');
  expect(evaluateStudioBehaviorTrial(seed)).toMatchObject({
    ok: true,
    properties: { 'left.count': 2 },
  });
  const timer = {
    ...defaultStudioBehaviorTrialEvent('timer'),
    timerName: 'Quick',
    handler: 'pulse',
    instance: 'left',
  };
  expect(evaluateStudioBehaviorTrial({ ...seed, event: timer })).toMatchObject({
    ok: true,
    properties: { 'left.count': 1 },
  });
  render(
    <StudioBehaviorDiagnostics
      open
      definitions={[movie, clock]}
      run={view}
      project={view.project}
      onOpenTarget={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Timers' }));
  const active = screen.getByRole('list', { name: 'Active timers' });
  expect(active).toHaveTextContent('Keep · Instance · left');
  expect(active).toHaveTextContent('Handler · pulse');
  expect(active).toHaveTextContent('10 ms remaining');
  fireEvent.change(screen.getByLabelText('Search timers'), { target: { value: 'pulse' } });
  expect(active).not.toHaveTextContent('Quick');
  fireEvent.click(screen.getByRole('button', { name: 'Trace' }));
  const row = screen.getByText('Child instance · left').closest('li')!;
  fireEvent.click(within(row).getByRole('button', { name: 'Use event in trial' }));
  expect(screen.getByLabelText('Trial scope')).toHaveValue('movie');
  expect(screen.getByLabelText('Trial event')).toHaveValue('framePrepared');
  expect(screen.getByLabelText('Child instance')).toHaveValue('left');
  fireEvent.click(screen.getByRole('button', { name: 'Run isolated trial' }));
  expect(screen.getByRole('region', { name: 'Trial result' })).toHaveTextContent('"left.count": 2');
});

it('edits timer order and selects another handler in a trial without mutating the captured schedule', () => {
  const { view, trace } = capture();
  render(
    <StudioBehaviorDiagnostics
      open
      definitions={[movie, clock]}
      run={view}
      project={view.project}
      onOpenTarget={vi.fn()}
    />,
  );
  const row = screen.getAllByText(/Handler update/)[0].closest('li')!;
  fireEvent.click(within(row).getByRole('button', { name: 'Use event in trial' }));
  expect(screen.getByLabelText('Timer handler')).toHaveValue('update');
  const submit = screen.getByRole('button', { name: 'Run isolated trial' });
  fireEvent.click(submit);
  expect(screen.getByRole('region', { name: 'Trial result' })).toHaveTextContent('"first": "Keep"');
  fireEvent.click(screen.getByText('Timers at handler entry · 2', { selector: 'summary' }));
  fireEvent.click(screen.getByText('2 · Quick'));
  fireEvent.click(screen.getByRole('button', { name: 'Move timer 2 up' }));
  fireEvent.click(submit);
  expect(screen.getByRole('region', { name: 'Trial result' })).toHaveTextContent(
    '"first": "Quick"',
  );
  expect(trace.find((t) => t.event.kind === 'timer')!.timers![0].name).toBe('Keep');
  fireEvent.change(screen.getByLabelText('Timer handler'), { target: { value: 'timer' } });
  fireEvent.click(submit);
  expect(screen.getByRole('region', { name: 'Trial result' })).toHaveTextContent(
    '"first": "default"',
  );
});

it('restricts instance aliases and handler names to supported trial events', () => {
  for (const kind of [
    'moviePrepared',
    'movieStarted',
    'movieStopped',
    'framePrepared',
    'frameExited',
  ] as const) {
    const event = { ...defaultStudioBehaviorTrialEvent(kind), instance: 'motor2' };
    expect(parseStudioBehaviorTrialEvent(event, 'movie')).toEqual({ ok: true, event });
    expect(parseStudioBehaviorTrialEvent(event, 'frame')).toMatchObject({ ok: false });
  }
  const timer = defaultStudioBehaviorTrialEvent('timer');
  expect(parseStudioBehaviorTrialEvent({ ...timer, instance: 'left' }, 'movie')).toMatchObject({
    ok: false,
    path: 'event.handler',
  });
  expect(parseStudioBehaviorTrialEvent({ ...timer, handler: '\n' }, 'movie')).toMatchObject({
    ok: false,
    path: 'event.handler',
  });
  const idle = { ...defaultStudioBehaviorTrialEvent('timeOut'), activity: 'none', handler: 'idle' };
  expect(parseStudioBehaviorTrialEvent(idle, 'movie')).toEqual({ ok: true, event: idle });
  expect(parseStudioBehaviorTrialEvent({ ...idle, handler: '\n' }, 'movie')).toMatchObject({
    ok: false,
    path: 'event.handler',
  });
  expect(parseStudioBehaviorTrialEvent({ ...idle, instance: 'left' }, 'movie')).toMatchObject({
    ok: false,
    path: 'event.instance',
  });
  const sprite = { ...defaultStudioBehaviorTrialEvent('spriteTimer'), handler: 'update' };
  expect(parseStudioBehaviorTrialEvent(sprite, 'sprite')).toEqual({ ok: true, event: sprite });
  expect(parseStudioBehaviorTrialEvent({ ...sprite, instance: 'left' }, 'sprite')).toMatchObject({
    ok: false,
    path: 'event.instance',
  });
});

it('retains the inactivity clock and named handler for isolated trials across later edits', () => {
  const script = {
    ...movie,
    source: `on startMovie
  set the timeoutLength to 1
  set the timeoutMouse to FALSE
  set the timeoutKeyDown to FALSE
  set the timeoutPlay to TRUE
  set the timeoutScript to "hint"
end
on timeOut
  put "default"
end
on timeOut "hint"
  put the timeoutLength - the timeoutLapsed
  set the timeoutLength to 180
end`,
  };
  const { trace, state, view } = capture(50, script);
  const traceIndex = trace.findIndex((row) => row.event.kind === 'timeOut');
  const row = trace[traceIndex];
  const timeoutState = {
    timeoutLength: 1,
    timeoutLapsed: 0,
    timeoutKeyDown: false,
    timeoutMouse: false,
    timeoutPlay: true,
    timeoutScript: 'hint',
    pauseState: false,
  };
  expect(row).toMatchObject({ event: { activity: 'none', handler: 'hint' }, timeoutState });
  expect(state.behaviors?.timeoutState).toMatchObject({ timeoutLength: 180 });
  const seed = studioBehaviorTraceTrialSeed(row, script, 1, {});
  const result = evaluateStudioBehaviorTrial(seed);
  expect(result).toMatchObject({
    ok: true,
    timeoutState,
    output: [{ text: '1' }],
    effects: [{ kind: 'setTimeoutProperty', property: 'timeoutLength', value: 180 }],
  });
  const graph = blankGraph('Idle');
  const source = { kind: 'captured', runId: view.id, snapshotId: view.snapshotId, traceIndex };
  expect(studioBehaviorTrialCommand(graph, { source }, () => view).result).toEqual(result);
  expect(
    studioBehaviorTrialCommand(
      graph,
      { source, timeoutState: { ...timeoutState, timeoutLength: 10 } },
      () => view,
    ).result,
  ).toMatchObject({ ok: true, output: [{ text: '10' }] });
  const compact = render(<StudioBehaviorTrace project={view.project} rows={[row]} />);
  expect(compact.container).toHaveTextContent('Movie · timeOut');
  expect(compact.container).toHaveTextContent('Inactivity · none · Handler hint');
  expect(compact.container).toHaveTextContent('Counts during script pause');
  compact.unmount();
  render(
    <StudioBehaviorDiagnostics
      open
      definitions={[script]}
      run={view}
      project={view.project}
      onOpenTarget={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Timers' }));
  expect(screen.getByRole('region', { name: 'Inactivity timeout' })).toHaveTextContent(
    '0 / 180 ticks',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Trace' }));
  const entry = screen.getAllByText(/Inactivity at handler entry · 0 \/ 1 ticks/)[0].closest('li')!;
  fireEvent.click(within(entry).getByRole('button', { name: 'Use event in trial' }));
  expect(screen.getByLabelText('Timeout handler')).toHaveValue('hint');
  expect(screen.getByLabelText('Activity')).toHaveValue('none');
  expect(screen.getByLabelText('Timeout script name')).toHaveValue('hint');
  expect(screen.getByLabelText('Timeout length (ticks)')).toHaveValue(1);
  expect(screen.getByLabelText('Reset on key press')).toHaveValue('false');
  expect(screen.getByLabelText('Reset on pointer press')).toHaveValue('false');
  expect(screen.getByLabelText('Count during script pause')).toHaveValue('true');
  expect(screen.getByLabelText('Script paused')).toHaveValue('false');
  const submit = screen.getByRole('button', { name: 'Run isolated trial' });
  fireEvent.change(screen.getByLabelText('Timeout length (ticks)'), { target: { value: '59' } });
  fireEvent.change(screen.getByLabelText('Elapsed inactivity (ticks)'), {
    target: { value: '17' },
  });
  fireEvent.click(submit);
  expect(screen.getByRole('list', { name: 'Trial messages' })).toHaveTextContent('42');
  fireEvent.change(screen.getByLabelText('Timeout handler'), { target: { value: 'timeOut' } });
  fireEvent.click(submit);
  expect(screen.getByRole('list', { name: 'Trial messages' })).toHaveTextContent('default');
  fireEvent.change(screen.getByLabelText('Trial event'), { target: { value: 'movieStarted' } });
  expect(screen.getByLabelText('Timeout length (ticks)')).toHaveValue(10800);
  expect(screen.getByLabelText('Elapsed inactivity (ticks)')).toHaveValue(0);
  expect(row.timeoutState).toEqual(timeoutState);
});

it('accepts a complete trial timeout state and rejects invalid flags or accessor fields', () => {
  const source = { version: 4, source: 'on startMovie\n  put the timeoutLapsed\nend' };
  const event = defaultStudioBehaviorTrialEvent('movieStarted');
  const evaluate = (timeoutState?: unknown) =>
    evaluateStudioBehaviorTrial({ scope: 'movie', source, event, timeoutState });
  const initial = {
    timeoutLength: 10800,
    timeoutLapsed: 0,
    timeoutMouse: true,
    timeoutKeyDown: true,
    timeoutPlay: false,
    timeoutScript: '',
    pauseState: false,
  };
  expect(evaluate()).toMatchObject({ ok: true, timeoutState: initial, output: [{ text: '0' }] });
  expect(evaluate({ ...initial, timeoutLapsed: 120 })).toMatchObject({
    ok: true,
    output: [{ text: '120' }],
  });
  const getter = vi.fn();
  for (const invalid of [
    { timeoutLength: 0 },
    { timeoutLength: 5184001 },
    { timeoutLapsed: -1 },
    { timeoutLapsed: 1.5 },
    { timeoutMouse: 'false' },
    { timeoutKeyDown: null },
    { timeoutScript: 'bad\nname' },
    { pauseState: 1 },
    { other: true },
  ]) {
    expect(evaluate({ ...initial, ...invalid })).toMatchObject({
      ok: false,
      stage: 'parameters',
      path: 'timeoutState',
    });
  }
  expect(
    evaluate(Object.defineProperty({ ...initial }, 'timeoutPlay', { get: getter })),
  ).toMatchObject({
    ok: false,
    path: 'timeoutState',
  });
  expect(getter).not.toHaveBeenCalled();
});

it('preserves an unnamed callback after a named declaration and accepts fresh trial timers', () => {
  const { view } = capture(9);
  render(
    <StudioBehaviorDiagnostics
      open
      definitions={[movie, clock]}
      run={view}
      project={view.project}
      onOpenTarget={vi.fn()}
    />,
  );
  const row = screen.getAllByText(/Timer New · One-shot/)[0].closest('li')!;
  fireEvent.click(within(row).getByRole('button', { name: 'Use event in trial' }));
  expect(screen.getByLabelText('Timer handler')).toHaveValue('timer');
  fireEvent.change(screen.getByLabelText('Timer handler'), { target: { value: 'update' } });
  fireEvent.click(screen.getByText('Timers at handler entry · 0', { selector: 'summary' }));
  fireEvent.click(screen.getByRole('button', { name: 'Add timer' }));
  fireEvent.click(screen.getByText('1 · Timer 1'));
  const timer = within(screen.getByRole('group', { name: 'Timer 1' }));
  fireEvent.change(timer.getByLabelText('Name'), { target: { value: 'Simulated' } });
  fireEvent.change(timer.getByLabelText('Target'), { target: { value: 'instance' } });
  fireEvent.change(timer.getByLabelText('Instance alias'), { target: { value: 'left' } });
  fireEvent.change(timer.getByLabelText('Handler'), { target: { value: 'pulse' } });
  fireEvent.click(screen.getByRole('button', { name: 'Run isolated trial' }));
  const result = screen.getByRole('region', { name: 'Trial result' });
  expect(result).toHaveTextContent('"first": "Simulated"');
  expect(result).toHaveTextContent('"remaining": 1000');
  fireEvent.click(timer.getByRole('button', { name: 'Remove timer 1' }));
  expect(screen.queryByRole('region', { name: 'Trial result' })).toBeNull();
  expect(screen.getByText('Timers at handler entry · 0', { selector: 'summary' })).toBeVisible();
});

it('rejects unknown, duplicate, oversized and accessor-based timer observations without invoking getters', () => {
  const source = { version: 4, source: 'on movieStarted\n  local n as number = timerCount()\nend' };
  const event = defaultStudioBehaviorTrialEvent('movieStarted');
  const evaluate = (timers: unknown) =>
    evaluateStudioBehaviorTrial({ scope: 'movie', source, event, timers });
  const timer = {
    name: 'node',
    senderBindingId: 'source',
    senderSpriteId: '',
    repeating: true,
    persistent: false,
    iteration: 1,
    dueTick: 100,
    periodMs: 10,
  };
  const max = Array.from({ length: BEHAVIOR_LIMITS.studioTimers }, (_, i) => ({
    ...timer,
    name: `Timer ${i}`,
  }));
  expect(evaluate(max)).toMatchObject({ ok: true, timers: max });
  expect(evaluate([...max, timer])).toMatchObject({ ok: false, path: 'timers' });
  expect(evaluate([timer, timer])).toMatchObject({ ok: false, path: 'timers.1.name' });
  const getter = vi.fn();
  expect(evaluate([Object.defineProperty({ ...timer }, 'dueTick', { get: getter })])).toMatchObject(
    { ok: false, path: 'timers.0' },
  );
  expect(evaluate(Object.defineProperty([], 0, { get: getter }))).toMatchObject({
    ok: false,
    path: 'timers',
  });
  expect(getter).not.toHaveBeenCalled();
  for (const [field, value] of [
    ['name', ''],
    ['dueTick', 0],
    ['periodMs', 0],
    ['iteration', 1.2],
    ['repeating', 2],
    ['persistent', 'true'],
    ['instance', 'a.b'],
    ['handler', 'x'.repeat(81)],
    ['spriteId', crypto.randomUUID()],
    ['other', 1],
  ]) {
    expect(
      evaluate([{ ...timer, instance: 'left', handler: 'pulse', [String(field)]: value }]),
    ).toMatchObject({ ok: false, path: `timers.0.${field}` });
  }
});

it('captures the live and saved tempo before a timer callback and can vary either in isolation', () => {
  const script = {
    ...movie,
    source: `on startMovie
  puppetTempo 12
  hold score
  start timer "tick" after 2 ms
end
on timer
  puppetTempo the frameTempo + 6
  puppetTempo 0
  puppetTempo frameTempo() + 1
end`,
  };
  const { view, trace, state } = capture(6, script);
  const event = trace.find((row) => row.event.kind === 'timer')!;
  expect(event).toMatchObject({ frameTempo: 12, authoredFrameTempo: 30 });
  expect(state.score.scriptTempoFps).toBe(31);
  const seed = studioBehaviorTraceTrialSeed(event, script, 1, {});
  expect(evaluateStudioBehaviorTrial(seed)).toMatchObject({
    ok: true,
    frameTempo: 12,
    authoredFrameTempo: 30,
    effects: [{ fps: 18 }, { fps: 0 }, { fps: 31 }],
  });
  for (const path of ['frameTempo', 'authoredFrameTempo']) {
    for (const value of [0, 0.5, -1, 3001, NaN, Infinity, '12', null]) {
      expect(evaluateStudioBehaviorTrial({ ...seed, [path]: value })).toMatchObject({
        ok: false,
        path,
      });
    }
  }
  render(
    <StudioBehaviorDiagnostics
      open
      definitions={[script, clock]}
      run={view}
      project={view.project}
      onOpenTarget={vi.fn()}
    />,
  );
  const row = screen.getAllByText(/Tempo at handler entry · 12 fps/)[0].closest('li')!;
  fireEvent.click(within(row).getByRole('button', { name: 'Use event in trial' }));
  const live = screen.getByLabelText('Live tempo at handler entry (fps)');
  const authored = screen.getByLabelText('Saved Score tempo (fps)');
  expect(live).toHaveValue(12);
  expect(authored).toHaveValue(30);
  fireEvent.change(live, { target: { value: '17.5' } });
  fireEvent.change(authored, { target: { value: '60' } });
  fireEvent.click(screen.getByRole('button', { name: 'Run isolated trial' }));
  const result = screen.getByRole('region', { name: 'Trial result' });
  expect(result).toHaveTextContent('"fps": 23.5');
  expect(result).toHaveTextContent('"fps": 61');
  expect(event).toMatchObject({ frameTempo: 12, authoredFrameTempo: 30 });
  expect(state.score.scriptTempoFps).toBe(31);
});
