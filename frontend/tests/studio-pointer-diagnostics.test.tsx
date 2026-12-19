import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { blankGraph } from '../src/model/types';
import type { StudioRunState } from '../src/simulation/protocol';
import type { StudioSimulationView } from '../src/simulation/service';
import { defaultStudioBehaviorTrialEvent } from '../src/studio/behavior-diagnostics';
import { emptyStudioProject } from '../src/studio/document';
import { StudioBehaviorDiagnostics } from '../src/studio/StudioBehaviorDiagnostics';
import { StudioBehaviorEditor } from '../src/studio/StudioBehaviorEditor';
import { StudioBehaviorTrace } from '../src/studio/StudioBehaviorTrace';

const source = {
  id: 'press',
  name: 'Watch the pointer',
  version: 4,
  source: `on spritePointer
  if event.phase == "down" and event.shift then
    signal score event.pointerType
    pass
  end if
  stopEvent
end`,
};

function capture() {
  const project = emptyStudioProject();
  const first = defaultStudioBehaviorTrialEvent('spritePointer');
  const background = defaultStudioBehaviorTrialEvent('primaryPointer');
  if (first.kind !== 'spritePointer' || background.kind !== 'primaryPointer')
    throw new Error('Expected pointer');
  project.sprites.push({
    id: first.spriteId,
    castId: first.castId,
    name: 'Story',
    transform: { xPx: 0, yPx: 0, widthPx: 100, heightPx: 50, rotationRad: 0 },
    opacity: 1,
  });
  project.cast.push({
    id: first.castId,
    name: 'Prose',
    content: { kind: 'text', text: 'My story' },
  });
  const hit = {
    ...first,
    x: -23,
    y: 7,
    shift: true,
    alt: true,
    pointerType: 'pen' as const,
    charIndex: 4,
    wordIndex: 2,
    lineIndex: 1,
  };
  const row = {
    name: source.name,
    definitionId: source.id,
    instanceId: 'binding',
    line: 1,
    column: 1,
    outcome: 'handled' as const,
  };
  const state: Partial<StudioRunState> = {
    status: 'paused',
    tick: 22,
    behaviors: {
      spriteOpacity: [],
      spriteColor: [],
      instanceProperties: [],
      pointerTargets: [''],
      pointerPhases: ['down', 'move'],
      trace: [
        { ...row, event: hit, propagation: 'pass' },
        { ...row, event: { ...hit, kind: 'castPointer' } },
        { ...row, event: { ...background, phase: 'move', button: 'none' } },
      ],
    },
  };
  const run: Pick<StudioSimulationView, 'diagramVersion' | 'project' | 'behaviorSources'> & {
    state: Partial<StudioRunState>;
  } = { diagramVersion: 4, project, state, behaviorSources: [source] };
  return run as StudioSimulationView;
}

it('distinguishes pointer locations and replays the original typed hit in a trial', () => {
  const run = capture();
  render(
    <StudioBehaviorDiagnostics open definitions={[source]} run={run} onOpenTarget={vi.fn()} />,
  );
  const trace = screen.getByRole('list', { name: 'Behavior trace rows' });
  expect(trace).toHaveTextContent('Story · spritePointer');
  expect(trace).toHaveTextContent('Cast · Prose · castPointer');
  expect(trace).toHaveTextContent('Movie · primaryPointer');
  expect(trace).toHaveTextContent('Stage background · move');
  fireEvent.click(screen.getByText('Pointer input'));
  expect(screen.getByText('All sprites and Stage background')).toBeVisible();
  fireEvent.change(screen.getByLabelText('Pointer phase'), { target: { value: 'down' } });
  expect(within(trace).getAllByRole('listitem')).toHaveLength(2);
  fireEvent.change(screen.getByLabelText('Trace target'), {
    target: { value: 'sprite:test-sprite' },
  });
  const row = within(trace).getByRole('listitem');
  expect(row).toHaveTextContent('down · pen · primary · (-23, 7) px · Shift + Alt');
  expect(row).toHaveTextContent('Character 4 · Word 2 · Line 1');
  expect(row).toHaveTextContent('Propagation · pass');
  fireEvent.click(within(row).getByRole('button', { name: 'Use event in trial' }));
  expect(screen.getByLabelText('Stage X (px)')).toHaveValue(-23);
  expect(screen.getByLabelText('Character index')).toHaveValue(4);
  expect(screen.getByLabelText('Pointer type')).toHaveValue('pen');
  expect(screen.getByLabelText('Shift')).toHaveValue('true');
  const submit = screen.getByRole('button', { name: 'Run isolated trial' });
  fireEvent.click(submit);
  const result = screen.getByRole('region', { name: 'Trial result' });
  expect(JSON.parse(result.querySelector('details pre')!.textContent!).event).toEqual(
    run.state?.behaviors?.trace[0].event,
  );
  expect(result).toHaveTextContent('Propagation · pass');
  fireEvent.change(screen.getByLabelText('Phase'), { target: { value: 'upOutside' } });
  fireEvent.click(submit);
  expect(screen.getByRole('region', { name: 'Trial result' })).toHaveTextContent(
    'Propagation · stopEvent',
  );
});

it('reports Stage coordinates and text hits in the compact Score trace', () => {
  const run = capture();
  render(<StudioBehaviorTrace project={run.project} rows={run.state!.behaviors!.trace} />);
  fireEvent.click(screen.getByText('Behavior trace (3)'));
  const trace = screen.getByRole('list', { name: 'Behavior trace' });
  expect(trace).toHaveTextContent('Stage background · primaryPointer');
  expect(trace).toHaveTextContent('Character 4 · Word 2 · Line 1');
});

it('offers scoped starter events without replacing custom source on scope changes', () => {
  render(
    <StudioBehaviorEditor
      graph={blankGraph('Clock')}
      scope="sprite"
      targetLabel="Cast"
      bindings={[]}
      sourceOnly={{ close: vi.fn() }}
      onSaveDefinition={vi.fn()}
    />,
  );
  const change = (name: string, value: string) =>
    fireEvent.change(screen.getByLabelText(name), { target: { value } });
  const text = screen.getByLabelText('Visual Nerve Script · v4');
  change('Starter event', 'spritePointer');
  expect(text).toHaveValue('on spritePointer\nend');
  change('Script scope', 'movie');
  expect(screen.getByLabelText('Starter event')).toHaveValue('startMovie');
  expect(text).toHaveValue('on startMovie\nend');
  expect(within(screen.getByLabelText('Starter event')).queryByText('spritePointer')).toBeNull();
  change('Starter event', 'primaryPointer');
  expect(text).toHaveValue('on primaryPointer\nend');
  change('Visual Nerve Script · v4', 'on primaryPointer\n  pass\nend');
  expect(screen.queryByLabelText('Starter event')).toBeNull();
  change('Script scope', 'cast');
  expect(text).toHaveValue('on primaryPointer\n  pass\nend');
});
