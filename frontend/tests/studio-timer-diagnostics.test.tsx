import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { StudioRunState } from '../src/simulation/protocol';
import type { StudioSimulationView } from '../src/simulation/service';
import { defaultStudioBehaviorTrialEvent } from '../src/studio/behavior-diagnostics';
import type { StudioBehaviorTrace } from '../src/studio/behavior-runtime';
import { emptyStudioProject } from '../src/studio/document';
import { StudioBehaviorDiagnostics } from '../src/studio/StudioBehaviorDiagnostics';

const source = {
  id: 'clock',
  name: 'Movie clock',
  version: 4,
  source: `on timer
  if event.persistent then
    cancel timer event.timerName
  end if
end
on timeOut
  signal score event.activity
end`,
};

function capture(timerOutcome?: StudioBehaviorTrace['timerOutcome']) {
  const project = emptyStudioProject();
  project.movieBehaviors = [
    { id: 'sender', definitionId: source.id, enabled: true, parameters: {} },
  ];
  project.sprites.push({
    id: 'sprite',
    castId: 'original',
    name: 'Traffic light',
    opacity: 1,
    transform: { xPx: 0, yPx: 0, widthPx: 30, heightPx: 60, rotationRad: 0 },
  });
  const timer = defaultStudioBehaviorTrialEvent('timer');
  if (timer.kind !== 'timer') throw new Error('Expected named timer');
  const sender = { senderBindingId: 'sender', senderSpriteId: '' };
  const state: Partial<StudioRunState> = {
    status: 'paused',
    tick: 3020,
    behaviors: {
      spriteOpacity: [],
      spriteColor: [],
      instanceProperties: [],
      timers: [
        {
          ...sender,
          name: timer.timerName,
          dueTick: 6000,
          iteration: 2,
          periodMs: timer.periodMs,
          repeating: true,
          persistent: true,
        },
        {
          ...sender,
          name: 'finish',
          dueTick: 7500,
          periodMs: 1500,
          iteration: 1,
          spriteId: 'sprite',
          repeating: false,
          persistent: false,
        },
      ],
      inactivity: { activity: 'pointer', iteration: 3, periodMs: 500, dueTick: 4500 },
      trace: [
        {
          instanceId: 'sender',
          definitionId: source.id,
          name: source.name,
          line: 1,
          column: 1,
          outcome: 'applied',
          timerOutcome,
          event: { ...timer, senderBindingId: 'sender', tick: 3020, persistent: true },
        },
      ],
    },
  };
  const run: Pick<StudioSimulationView, 'diagramVersion' | 'project' | 'behaviorSources'> & {
    state: Partial<StudioRunState>;
  } = { diagramVersion: 4, project, state, behaviorSources: [source] };
  return run as StudioSimulationView;
}

function diagnostics(run?: StudioSimulationView, onOpenTarget = vi.fn()) {
  return (
    <StudioBehaviorDiagnostics
      open
      definitions={[source]}
      run={run}
      project={run?.project}
      onOpenTarget={onOpenTarget}
    />
  );
}

it('inspects active timers, sprite targets and the independent inactivity filter in live and last runs', () => {
  const { rerender } = render(diagnostics());
  fireEvent.click(screen.getByRole('button', { name: 'Timers' }));
  const panel = screen.getByRole('region', { name: 'Run timers' });
  expect(panel).toHaveTextContent('Play the project');
  rerender(diagnostics(capture()));
  expect(panel).toHaveTextContent('Live run · paused');
  const active = within(panel).getByRole('list', { name: 'Active timers' });
  expect(active).toHaveTextContent('blink · Movie');
  expect(active).toHaveTextContent('Every 1000 ms · Persistent');
  expect(active).toHaveTextContent('Due tick 6000 · Next iteration 2');
  expect(active).toHaveTextContent('finish · Traffic light');
  expect(active).toHaveTextContent('After 1500 ms');
  const search = within(panel).getByRole('searchbox', { name: 'Search timers' });
  fireEvent.change(search, { target: { value: ' LIGHT ' } });
  expect(within(active).getAllByRole('listitem')).toHaveLength(1);
  expect(active).not.toHaveTextContent('blink');
  const timeout = within(panel).getByRole('region', { name: 'Inactivity timeout' });
  expect(timeout).toHaveTextContent(
    'Activity · pointer · 500 ms · Due tick 4500 · Next iteration 3',
  );
  rerender(diagnostics());
  expect(panel).toHaveTextContent('Last run');
  expect(active).toHaveTextContent('Traffic light');
});

it('round trips a delayed timer in a typed trial and resets its fields on switching to timeOut', () => {
  const run = capture();
  render(diagnostics(run));
  const trace = screen.getByRole('list', { name: 'Behavior trace rows' });
  expect(trace).toHaveTextContent('Timer blink · Repeating · Persistent');
  fireEvent.click(within(trace).getByRole('button', { name: 'Use event in trial' }));
  expect(screen.getByLabelText('Repeating')).toHaveValue('true');
  expect(screen.getByLabelText('Due tick')).toHaveValue(3000);
  expect(screen.getByLabelText('Tick')).toHaveValue(3020);
  const submit = screen.getByRole('button', { name: 'Run isolated trial' });
  fireEvent.click(submit);
  const trial = screen.getByRole('region', { name: 'Trial result' });
  expect(trial).toHaveTextContent('cancelTimer');
  expect(JSON.parse(trial.querySelector('details pre')!.textContent!).event).toEqual(
    run.state?.behaviors?.trace[0].event,
  );
  fireEvent.change(screen.getByLabelText('Persistent'), { target: { value: 'false' } });
  fireEvent.click(submit);
  expect(screen.getByRole('region', { name: 'Trial result' })).toHaveTextContent(
    'No effects proposed',
  );
  fireEvent.change(screen.getByLabelText('Trial event'), { target: { value: 'timeOut' } });
  expect(screen.queryByLabelText('Timer name')).toBeNull();
  fireEvent.change(screen.getByLabelText('Activity'), { target: { value: 'keyboard' } });
  fireEvent.click(submit);
  expect(screen.getByRole('list', { name: 'Proposed effects' })).toHaveTextContent('keyboard');
});

it.each(['inactive', 'unhandled', 'limit'] as const)(
  'opens the sender without replaying %s timer rows as callbacks',
  (outcome) => {
    const open = vi.fn();
    render(diagnostics(capture(outcome), open));
    const trace = screen.getByRole('list', { name: 'Behavior trace rows' });
    expect(trace).toHaveTextContent(outcome);
    fireEvent.click(within(trace).getByRole('button', { name: 'Open sender attachment' }));
    expect(open).toHaveBeenCalledWith(source.id, { kind: 'movie', bindingId: 'sender' });
    fireEvent.click(within(trace).getByRole('button', { name: 'Inspect source' }));
    expect(screen.queryByRole('button', { name: 'Use event in trial' })).toBeNull();
  },
);
