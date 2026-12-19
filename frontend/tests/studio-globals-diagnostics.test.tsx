import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { StudioRunState } from '../src/simulation/protocol';
import type { StudioSimulationView } from '../src/simulation/service';
import { StudioBehaviorDiagnostics } from '../src/studio/StudioBehaviorDiagnostics';

const source = {
  id: 'movie',
  name: 'Global score',
  version: 4,
  source: `global score as number = 3
on movieStarted
  set score to score + 2
end`,
};

function diagnostics(run?: StudioSimulationView) {
  return <StudioBehaviorDiagnostics open definitions={[source]} run={run} onOpenTarget={vi.fn()} />;
}

it('inspects globals by name or value and distinguishes an active run from its last snapshot', () => {
  const { rerender } = render(diagnostics());
  fireEvent.click(screen.getByRole('button', { name: 'Globals' }));
  const panel = screen.getByRole('region', { name: 'Global variables' });
  expect(panel).toHaveTextContent('Play the project');
  expect(panel).toHaveTextContent('clearGlobals');
  const snapshot = (score: number) => {
    const state: Partial<StudioRunState> = {
      status: 'paused',
      tick: 27,
      behaviors: {
        spriteOpacity: [],
        spriteColor: [],
        instanceProperties: [],
        trace: [],
        globals: { score, labels: ['One', 'Two'], stats: { Count: 3 } },
      },
    };
    return { diagramVersion: 4, state } as StudioSimulationView;
  };
  rerender(diagnostics(snapshot(10)));
  expect(panel).toHaveTextContent('Live run · paused');
  const table = within(panel).getByRole('table', { name: 'Global values' });
  expect(within(table).getAllByRole('rowheader')).toHaveLength(3);
  const search = within(panel).getByRole('searchbox', { name: 'Search globals' });
  fireEvent.change(search, { target: { value: ' TWO ' } });
  expect(within(table).getByRole('rowheader')).toHaveTextContent('labels');
  fireEvent.change(search, { target: { value: 'count' } });
  expect(within(table).getByRole('rowheader')).toHaveTextContent('stats');
  fireEvent.change(search, { target: { value: 'SCORE' } });
  expect(within(table).getByRole('cell')).toHaveTextContent('10');
  rerender(diagnostics(snapshot(11)));
  expect(within(table).getByRole('cell')).toHaveTextContent('11');
  rerender(diagnostics());
  expect(panel).toHaveTextContent('Last run');
  expect(within(table).getByRole('cell')).toHaveTextContent('11');
  fireEvent.change(search, { target: { value: 'missing' } });
  expect(panel).toHaveTextContent('No globals match your search');
});

it('shows the initial and resulting globals of an isolated handler trial', () => {
  render(diagnostics());
  fireEvent.click(screen.getByRole('button', { name: 'Handler trial' }));
  fireEvent.change(screen.getByLabelText('Trial source'), { target: { value: 'saved:movie' } });
  fireEvent.click(screen.getByRole('button', { name: 'Run isolated trial' }));
  const trial = screen.getByRole('region', { name: 'Trial result' });
  expect(trial).toHaveTextContent('Initial globals{ "score": 3 }');
  expect(trial).toHaveTextContent('Resulting globals{ "score": 5 }');
});
