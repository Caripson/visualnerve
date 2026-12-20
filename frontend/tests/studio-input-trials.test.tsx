import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { initialStudioInputState } from '../src/behaviors/language';
import { blankGraph } from '../src/model/types';
import type { StudioFieldLayout, StudioStagePointerIntent } from '../src/simulation/protocol';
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
import { StudioBehaviorTrace } from '../src/studio/StudioBehaviorTrace';

const first = 'bb6b138a-ec74-47bf-9081-bac9490016f3';
const second = 'a383661c-1234-4a05-95f5-55e30e4e6d7f';
const observer = {
  id: 'observer',
  name: 'Observer',
  version: 4,
  source: `property hit as text = ""
property pressed as text = ""
property age as number = 0
property latest as number = 0
on framePrepared
  set hit to mouseSprite()
  set pressed to clickOn()
  set age to lastClickTicks()
  set latest to lastEventTicks()
end`,
};
const child = {
  id: 'probe',
  name: 'Probe',
  version: 4,
  source: `parent
property pointerX as number = 0
property memberId as text = ""
function inspect() as number
  set pointerX to mouseH()
  return pointerX
end function
function prepareFrame() as text
  set memberId to mouseMember()
  return memberId
end function`,
};
const owner = {
  id: 'owner',
  name: 'Owner',
  version: 4,
  source: `instance tracker = new "probe"
on movieStarted
  start timer "pulse" every 10 ms to instance tracker handler "inspect"
end`,
};
const movie = {
  id: 'movie',
  name: 'Movie',
  version: 4,
  source: `property held as boolean = false
property age as number = 0
on moviePointer
  set held to mouseDown()
  set age to lastRollTicks()
end`,
};
const definitions = [owner, child, observer, movie];

function capture(childOnly = false, fieldScript?: typeof movie, layout?: StudioFieldLayout) {
  const behaviorSources = fieldScript ? [fieldScript] : definitions;
  const project = emptyStudioProject();
  project.scenes = [{ id: 'opening', name: 'Opening', frameCount: 60 }];
  project.cast = ['red', 'blue'].map((id) => ({
    id,
    name: id,
    content: { kind: 'shape', shape: 'rectangle' },
  }));
  project.sprites = [first, second].map((id, i) => ({
    id,
    name: project.cast[i].name,
    castId: project.cast[i].id,
    opacity: 1,
    transform: { xPx: i * 100, yPx: 0, widthPx: 100, heightPx: 50, rotationRad: 0 },
  }));
  const binding = ({ id }: { id: string }) => ({
    id,
    definitionId: id,
    enabled: true,
    parameters: {},
  });
  project.movieBehaviors = [binding(owner)];
  if (fieldScript) {
    project.cast[0].content = { kind: 'text', text: 'red||blue', editable: true };
    project.movieBehaviors = [binding(fieldScript)];
  } else if (!childOnly) {
    project.movieBehaviors.push(binding(movie));
    project.frameBehaviors = [{ ...binding(observer), sceneId: 'opening', frame: 1 }];
  }
  const options = { durationSeconds: 1, seed: 1, runId: crypto.randomUUID() };
  const model = createEmptySimulationModel();
  const run = new StudioWorkerRun({ project, model, behaviorSources, options });
  run.play();
  run.advance(0);
  if (layout)
    run.input({
      kind: 'stage-field-scroll',
      spriteId: first,
      scrollRevision: 0,
      observedRevision: 0,
      top: layout.maxTop,
      layout,
    });
  const down: StudioStagePointerIntent = {
    kind: 'stage-pointer',
    spriteId: first,
    phase: 'down',
    pointerType: 'mouse',
    button: 'primary',
    x: 10,
    y: 15,
    shift: false,
    ctrl: false,
    alt: false,
    meta: false,
  };
  run.input(fieldScript ? { ...down, charIndex: 6, wordIndex: 1, lineIndex: 1 } : down);
  run.advance(5);
  const dragged = { ...down, x: 145, inside: true, hitSpriteId: second };
  run.input({ ...dragged, phase: 'drag' });
  run.advance(100);
  run.input({ ...dragged, phase: 'upOutside', x: 151 });
  run.advance(110);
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
    stageChart: { diagramName: 'Input trial', nodeTitles: new Map() },
    opening: options,
  };
  return { view, state, trace: state.behaviors!.trace };
}

it('replays a field hit with the captured delimiter and isolates changes in saved and UI trials', () => {
  const script = {
    ...movie,
    source: `property ordinal as number = 0
on movieStarted
  set itemDelimiter to "|"
end
on moviePointer
  if event.phase == "down" then
    set ordinal to mouseItem()
    select mouseItem
    set itemDelimiter to ","
  end if
end`,
  };
  const { view, state, trace } = capture(false, script);
  const traceIndex = trace.findIndex((t) => t.itemDelimiter === '|');
  const entry = trace[traceIndex];
  const hit = { spriteId: first, castId: 'red', charIndex: 6, wordIndex: 1, lineIndex: 1 };
  expect(entry).toMatchObject({
    inputState: hit,
    fields: { values: [{ spriteId: first, text: 'red||blue' }] },
  });
  expect(state.behaviors?.itemDelimiter).toBe(',');
  const graph = blankGraph('Field trial');
  graph.diagram.settings.behaviors = { definitions: [script], bindings: [] };
  const captured = { kind: 'captured', runId: view.id, snapshotId: view.snapshotId, traceIndex };
  const saved = {
    kind: 'saved',
    scope: 'movie',
    definitionId: script.id,
    baseVersion: graph.diagram.version,
  };
  for (const trial of [
    { source: captured },
    {
      source: saved,
      event: entry.event,
      inputState: entry.inputState,
      fields: entry.fields,
      itemDelimiter: '|',
    },
  ]) {
    expect(studioBehaviorTrialCommand(graph, trial, () => view).result).toMatchObject({
      ok: true,
      itemDelimiter: '|',
      properties: { ordinal: 3 },
      inputState: hit,
      effects: [
        { kind: 'setFieldSelection', spriteId: first, start: 5, end: 9 },
        { kind: 'setItemDelimiter', delimiter: ',' },
      ],
    });
  }
  render(
    <StudioBehaviorDiagnostics
      open
      definitions={[script]}
      run={view}
      project={view.project}
      onOpenTarget={vi.fn()}
    />,
  );
  const row = screen.getAllByText('Item delimiter at handler entry · "|"')[0].closest('li')!;
  fireEvent.click(within(row).getByRole('button', { name: 'Use event in trial' }));
  fireEvent.click(screen.getByText('Input at handler entry', { selector: 'summary' }));
  const delimiter = screen.getByLabelText('Item delimiter at handler entry');
  const character = screen.getByLabelText('Hit character number');
  expect(delimiter).toHaveValue('|');
  expect(character).toHaveValue(6);
  expect(screen.getByLabelText('Hit word number')).toHaveValue(1);
  expect(screen.getByLabelText('Hit line number')).toHaveValue(1);
  expect(screen.getByLabelText('Text in red')).toHaveValue('red||blue');
  const trial = () => {
    fireEvent.click(screen.getByRole('button', { name: 'Run isolated trial' }));
    return screen.getByRole('region', { name: 'Trial result' });
  };
  expect(trial()).toHaveTextContent('"ordinal": 3');
  fireEvent.change(delimiter, { target: { value: ',' } });
  expect(trial()).toHaveTextContent('"ordinal": 1');
  fireEvent.change(delimiter, { target: { value: '|' } });
  fireEvent.change(character, { target: { value: '5' } });
  expect(trial()).toHaveTextContent('"ordinal": 0');
  fireEvent.change(screen.getByLabelText('Inside Stage'), { target: { value: 'false' } });
  for (const name of ['Hit character number', 'Hit word number', 'Hit line number'])
    expect(screen.getByLabelText(name)).toHaveValue(0);
  const miss = trial();
  expect(miss).toHaveTextContent('Handler completed');
  expect(miss).not.toHaveTextContent('setFieldSelection');
  expect(entry).toMatchObject({ inputState: hit, itemDelimiter: '|' });
  expect(state.behaviors?.itemDelimiter).toBe(',');
  for (const itemDelimiter of [null, 1, '', '||', '\r']) {
    expect(
      evaluateStudioBehaviorTrial({
        source: script,
        event: entry.event,
        scope: 'movie',
        itemDelimiter,
      }),
    ).toMatchObject({
      ok: false,
      stage: 'parameters',
      path: 'itemDelimiter',
    });
  }
});

it('infers a fresh sample for pointer, key and frame handlers and omits it for scripts without readers', () => {
  const event = {
    ...defaultStudioBehaviorTrialEvent('moviePointer'),
    tick: 25,
    spriteId: first,
    castId: 'red',
    x: 9,
    y: -3,
  };
  const result = evaluateStudioBehaviorTrial({ source: movie, scope: 'movie', event });
  expect(result).toMatchObject({
    ok: true,
    properties: { held: true, age: 25 },
    inputState: {
      ...initialStudioInputState(),
      x: 9,
      y: -3,
      inside: true,
      button: 'primary',
      spriteId: first,
      castId: 'red',
      clickX: 9,
      clickY: -3,
      clickSpriteId: first,
      clickCastId: 'red',
      clickTick: 25,
    },
  });
  const key = { ...defaultStudioBehaviorTrialEvent('movieKey'), tick: 28 };
  const keySource = {
    ...movie,
    source: 'property age as number = 0\non movieKey\n  set age to lastKeyTicks()\nend',
  };
  expect(
    evaluateStudioBehaviorTrial({ source: keySource, scope: 'movie', event: key }),
  ).toMatchObject({
    ok: true,
    properties: { age: 0 },
    inputState: { ...initialStudioInputState(), keyTick: 28 },
  });
  const frame = { ...defaultStudioBehaviorTrialEvent('framePrepared'), tick: 49 };
  expect(
    evaluateStudioBehaviorTrial({ source: observer, scope: 'frame', event: frame }),
  ).toMatchObject({
    ok: true,
    properties: { hit: '', pressed: '', age: 49, latest: 49 },
    inputState: initialStudioInputState(),
  });
  const plain = evaluateStudioBehaviorTrial({
    source: { ...observer, source: 'on framePrepared\nend' },
    scope: 'frame',
    event: frame,
  });
  expect(plain.ok).toBe(true);
  expect(plain).not.toHaveProperty('inputState');
});

it('rejects invalid observations before evaluation without invoking accessors', () => {
  const event = { ...defaultStudioBehaviorTrialEvent('framePrepared'), tick: 11 };
  const initial = initialStudioInputState();
  const get = vi.fn();
  const accessor = Object.defineProperty({ ...initial }, 'x', { get, enumerable: true });
  for (const inputState of [
    null,
    {},
    JSON.stringify(initial),
    accessor,
    { ...initial, mystery: 1 },
    { ...initial, x: 0.5 },
    { ...initial, clickY: 1_000_001 },
    { ...initial, button: 'fourth' },
    { ...initial, spriteId: first, castId: 'red' },
    { ...initial, inside: true, spriteId: first },
    { ...initial, clickCastId: 'blue' },
    { ...initial, clickTick: -1 },
    { ...initial, keyTick: 12 },
  ]) {
    expect(
      evaluateStudioBehaviorTrial({ source: observer, scope: 'frame', event, inputState }),
    ).toMatchObject({
      ok: false,
      stage: 'parameters',
      path: 'inputState',
    });
  }
  expect(get).not.toHaveBeenCalled();
});

it('observes Stage hits when only a child object reads input', () => {
  const { trace, state } = capture(true);
  expect(state.behaviors?.observePointer).toBe(true);
  expect(state.behaviors?.observeKeyActivity).toBeUndefined();
  for (const kind of ['timer', 'framePrepared']) {
    const row = trace.find((t) => t.event.kind === kind && t.event.tick > 0);
    expect(row?.inputState).toMatchObject({ x: 145, spriteId: second, clickSpriteId: first });
  }
  // An isolated trial can invoke a child method before it has a running timer.
  const source = { ...owner, source: 'instance tracker = new "probe"\non movieStarted\nend' };
  const event = { ...defaultStudioBehaviorTrialEvent('framePrepared'), instance: 'tracker' };
  expect(
    evaluateStudioBehaviorTrial({ source, definitions: [source, child], event, scope: 'movie' }),
  ).toMatchObject({
    ok: true,
    inputState: initialStudioInputState(),
    properties: { 'tracker.memberId': '' },
  });
});

it('replays the entry sample across movie, frame and child callbacks and isolates trial edits', () => {
  const { view, state, trace } = capture();
  const graph = blankGraph('Input');
  graph.diagram.settings.behaviors = { definitions, bindings: [] };
  const hit = {
    x: 145,
    y: 15,
    inside: true,
    button: 'primary',
    spriteId: second,
    castId: 'blue',
    clickX: 10,
    clickY: 15,
    clickSpriteId: first,
    clickCastId: 'red',
    clickTick: 1,
    rollTick: 6,
    keyTick: 0,
  };
  expect(state.behaviors!.inputState).toEqual({ ...hit, x: 151, button: 'none' });
  expect(trace.find((t) => t.event.kind === 'movieStarted')).not.toHaveProperty('inputState');
  for (const [definitionId, kind, properties] of [
    [movie.id, 'moviePointer', { held: true, age: 0 }],
    [observer.id, 'framePrepared', { hit: second, pressed: first, age: 99, latest: 94 }],
    [owner.id, 'framePrepared', { 'tracker.memberId': 'blue' }],
    [owner.id, 'timer', { 'tracker.pointerX': 145 }],
  ] as const) {
    const traceIndex = trace.findIndex(
      (t) => t.definitionId === definitionId && t.event.kind === kind && t.event.tick >= 6,
    );
    const row = trace[traceIndex];
    expect(row?.inputState, `${definitionId} ${kind}`).toEqual(hit);
    const source = { kind: 'captured', runId: view.id, snapshotId: view.snapshotId, traceIndex };
    expect(studioBehaviorTrialCommand(graph, { source }, () => view).result).toMatchObject({
      ok: true,
      event: row.event,
      inputState: hit,
      properties,
    });
  }
  const traceIndex = trace.findIndex((t) => t.definitionId === observer.id);
  const event = trace[traceIndex].event;
  const inputState = { ...hit, spriteId: '', castId: '', clickTick: 20, keyTick: 90 };
  for (const source of [
    { kind: 'captured', runId: view.id, snapshotId: view.snapshotId, traceIndex },
    {
      kind: 'saved',
      scope: 'frame',
      definitionId: observer.id,
      baseVersion: graph.diagram.version,
    },
  ]) {
    expect(
      studioBehaviorTrialCommand(graph, { source, event, inputState }, () => view).result,
    ).toMatchObject({
      ok: true,
      inputState,
      properties: { hit: '', pressed: first, age: 80, latest: 10 },
    });
  }
  expect(trace[traceIndex].inputState).toEqual(hit);
});

it('inspects live and historic Stage hits and edits a trial independently of the run', () => {
  const { view, trace } = capture();
  const { unmount } = render(
    <StudioBehaviorDiagnostics
      open
      definitions={definitions}
      run={view}
      project={view.project}
      onOpenTarget={vi.fn()}
    />,
  );
  expect(screen.getByText(/^Latest input/)).toHaveTextContent('(151, 15) px · Released');
  const row = screen.getByText('Binding observer').closest('li')!;
  expect(row).toHaveTextContent('Input at handler entry · (145, 15) px · Held primary');
  expect(row).toHaveTextContent(`Hit sprite ${second} · Cast blue`);
  expect(row).toHaveTextContent(`Last press at (10, 15) px · Sprite ${first} · Cast red`);
  expect(row).toHaveTextContent('Elapsed ticks · Press 99 · Movement 94 · Key 100 · Latest 94');
  fireEvent.click(within(row).getByRole('button', { name: 'Use event in trial' }));
  fireEvent.click(screen.getByText('Input at handler entry', { selector: 'summary' }));
  expect(screen.getByLabelText('Hit sprite ID')).toHaveValue(second);
  expect(screen.getByLabelText('Pressed sprite ID')).toHaveValue(first);
  expect(screen.getByLabelText('Held button')).toHaveValue('primary');
  fireEvent.change(screen.getByLabelText('Inside Stage'), { target: { value: 'false' } });
  expect(screen.getByLabelText('Hit sprite ID')).toHaveValue('');
  expect(screen.getByLabelText('Hit Cast member ID')).toHaveValue('');
  expect(screen.getByLabelText('Pressed sprite ID')).toHaveValue(first);
  fireEvent.change(screen.getByLabelText('Hit sprite ID'), { target: { value: first } });
  expect(screen.getByLabelText('Inside Stage')).toHaveValue('true');
  expect(screen.getByLabelText('Hit Cast member ID')).toHaveValue('red');
  fireEvent.change(screen.getByLabelText('Last press tick'), { target: { value: '27' } });
  fireEvent.click(screen.getByRole('button', { name: 'Run isolated trial' }));
  expect(screen.getByRole('region', { name: 'Trial result' })).toHaveTextContent('"age": 73');
  expect(trace.find((t) => t.definitionId === observer.id)!.inputState?.clickTick).toBe(1);
  fireEvent.change(screen.getByLabelText('Trial source'), { target: { value: 'saved:movie' } });
  fireEvent.change(screen.getByLabelText('Tick'), { target: { value: '42' } });
  fireEvent.change(screen.getByLabelText('Stage X (px)'), { target: { value: '-24' } });
  expect(screen.getByLabelText('Last press tick')).toHaveValue(42);
  expect(screen.getByLabelText('Pointer X (px)')).toHaveValue(-24);
  expect(screen.getByLabelText('Hit sprite ID')).toHaveValue('');
  unmount();
  render(<StudioBehaviorTrace project={view.project} rows={trace} />);
  fireEvent.click(screen.getByText(`Behavior trace (${trace.length})`));
  expect(screen.getByRole('list', { name: 'Behavior trace' })).toHaveTextContent(
    'Elapsed ticks · Press 99 · Movement 94 · Key 100',
  );
});

it('trials retain the measured rows at entry, allow other heights and discard stale geometry when the sample text changes', () => {
  const script = {
    ...movie,
    source: `property rows as number = 0
property lastHeight as number = 0
property visible as number = 0
on moviePointer
  if event.phase == "down" then
    set rows to lineCount(event.spriteId)
    set lastHeight to lineHeight(event.spriteId, rows)
    set visible to pageHeight(event.spriteId)
  end if
end`,
  };
  const layout = { height: 24, maxTop: 38, lineTops: [0, 14, 42], lastLineHeight: 20 };
  const { view, state, trace } = capture(false, script, layout);
  const target = trace.find((t) => t.fields?.values[0]?.layout);
  expect(target?.fields?.values[0]).toMatchObject({ layout, scrollTop: 38 });
  expect(state.behaviors?.fields?.values[0]).not.toHaveProperty('layout');
  render(
    <StudioBehaviorDiagnostics
      open
      definitions={[script]}
      run={view}
      project={view.project}
      onOpenTarget={vi.fn()}
    />,
  );
  const row = screen.getAllByText(/3 visual lines · Page height 24 px/)[0].closest('li')!;
  fireEvent.click(within(row).getByRole('button', { name: 'Use event in trial' }));
  const trial = () => {
    fireEvent.click(screen.getByRole('button', { name: 'Run isolated trial' }));
    return screen.getByRole('region', { name: 'Trial result' });
  };
  const page = screen.getByLabelText('Page height in red (px)');
  const rows = screen.getByLabelText('Line heights in red (px)');
  const top = screen.getByLabelText('Scroll top in red (px)');
  expect(page).toHaveValue(24);
  expect(rows).toHaveValue('14, 28, 20');
  expect(top).toHaveValue(38);
  expect(trial()).toHaveTextContent('"lastHeight": 20');
  fireEvent.change(page, { target: { value: '30' } });
  fireEvent.change(rows, { target: { value: '21, 17' } });
  expect(top).toHaveValue(8);
  const changed = trial();
  expect(changed).toHaveTextContent('"rows": 2');
  expect(changed).toHaveTextContent('"visible": 30');
  expect(changed).toHaveTextContent('"lastHeight": 17');
  fireEvent.change(rows, { target: { value: '21, 0' } });
  expect(rows).toBeInvalid();
  fireEvent.change(rows, { target: { value: '21, 19' } });
  expect(rows).toBeValid();
  fireEvent.change(screen.getByLabelText('Text in red'), { target: { value: 'New' } });
  expect(screen.getByLabelText('Line heights in red (px)')).toHaveValue('');
  expect(trial()).toHaveTextContent('"rows": 0');
  expect(target?.fields?.values[0]).toMatchObject({ layout, scrollTop: 38, text: 'red||blue' });
});
