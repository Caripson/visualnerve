import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { StudioDebugPause } from '../src/behaviors/debug-types';
import type { StudioSimulationView } from '../src/simulation/service';
import { StudioDockPanelVisibility } from '../src/studio/StudioDock';
import { StudioMessage } from '../src/studio/StudioMessage';

const main = {
  id: 'main',
  version: 4,
  name: 'Scoring',
  source: `use "helper" as Points
global score as number = 2
on startMovie
  if score == 2 then
    set total to Points.double(score)
    put total
  end if
end`,
};
const helper = {
  id: 'helper',
  version: 4,
  name: 'Shared',
  source: `module
function double(n as number) as number
  set result to n * 2
  return result
end function`,
};
const definitions = [main, helper];
const num = (name: string, value: number) => ({ name, value: String(value), type: 'number' });
const paused: StudioDebugPause = {
  pauseId: 42,
  reason: 'breakpoint',
  definitionId: 'main',
  instanceId: 'movie',
  event: 'movieStarted',
  tick: 0,
  frame: 0,
  arrivalOrdinal: 1,
  eventFields: [num('frame', 0)],
  frames: [
    {
      sourceId: 'helper',
      functionName: 'double',
      line: 4,
      column: 3,
      locals: [num('n', 2), num('result', 4)],
      properties: [],
      globals: [num('score', 2)],
      parameters: [],
    },
    { line: 5, column: 5, locals: [], properties: [], globals: [num('score', 2)], parameters: [] },
  ],
};
function session() {
  return {
    diagramId: 'demo',
    definitions,
    service: {
      setStudioBreakpoints: vi.fn(),
      studioDebugControl: vi.fn(),
      setStudioDebugWatches: vi.fn(),
    },
    onVisibilityChange: vi.fn(),
    onPause: vi.fn(),
  };
}
function run(debugPause?: StudioDebugPause, resetRevision = 1) {
  const view: Partial<StudioSimulationView> = {
    id: 'test',
    diagramId: 'demo',
    diagramVersion: 17,
    resetRevision,
    behaviorSources: definitions,
    debugPause,
  };
  return view as StudioSimulationView;
}
const button = (name: string) => screen.getByRole('button', { name });
const choose = (name: string, id: string) =>
  fireEvent.change(screen.getByRole('combobox', { name }), { target: { value: id } });
const toggle = (line: number) => button('Toggle breakpoint on line ' + line);
const watches = () => screen.getByRole('list', { name: 'Watches' });
function watch(expression: string) {
  fireEvent.change(screen.getByRole('textbox', { name: 'Watch variable' }), {
    target: { value: expression },
  });
  fireEvent.click(button('Add watch'));
}

it('sets only executable breakpoints before Play and keeps them across the session, hiding and Reset', () => {
  const debug = session();
  const ui = (shown = true, movie?: StudioSimulationView) => (
    <StudioDockPanelVisibility value={shown}>
      <StudioMessage debug={debug} run={movie} />
    </StudioDockPanelVisibility>
  );
  const { rerender, unmount } = render(ui());
  fireEvent.click(button('Debug'));
  expect(screen.queryByRole('button', { name: 'Toggle breakpoint on line 3' })).toBeNull();
  fireEvent.keyDown(toggle(4), { key: 'ArrowDown' });
  expect(toggle(5)).toHaveFocus();
  fireEvent.click(toggle(5));
  expect(toggle(5)).toHaveAttribute('aria-pressed', 'true');
  choose('Debug script', 'helper');
  fireEvent.click(toggle(4));
  const points = [
    { sourceId: 'main', source: main.source, line: 5 },
    { sourceId: 'helper', source: helper.source, line: 4 },
  ];
  expect(debug.service.setStudioBreakpoints).toHaveBeenLastCalledWith('demo', points);
  rerender(ui(false, run(paused)));
  expect(debug.onPause).toHaveBeenCalledOnce();
  expect(screen.queryByRole('region', { name: 'Script debugger' })).toBeNull();
  rerender(ui(true, run(paused)));
  expect(screen.getByRole('region', { name: 'Script debugger' })).toHaveTextContent(
    'Breakpoint · Line 4',
  );
  expect(toggle(4)).toHaveAttribute('aria-pressed', 'true');
  rerender(ui(true, run(undefined, 2)));
  expect(button('Continue')).toBeDisabled();
  expect(screen.queryByLabelText('Call stack')).toBeNull();
  expect(debug.service.setStudioBreakpoints).toHaveBeenLastCalledWith('demo', points);
  unmount();
  expect(debug.service.setStudioBreakpoints).toHaveBeenLastCalledWith('demo', []);
});

it('jumps to the captured function on a stop, selects callers and refreshes watches only at new stops or selections', () => {
  const debug = {
    ...session(),
    definitions: [main, { ...helper, source: helper.source.replace('n * 2', 'n * 3') }],
  };
  const { rerender } = render(<StudioMessage debug={debug} />);
  fireEvent.click(button('Debug'));
  fireEvent.click(toggle(5));
  watch('event.frame');
  watch('n * 2');
  fireEvent.click(button('Console'));
  rerender(<StudioMessage debug={debug} run={run(paused)} />);
  expect(button('Debug')).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByLabelText('Debug script')).toHaveValue('helper');
  expect(screen.getByText(/Captured revision 17/)).toBeVisible();
  expect(screen.getByText('Saved source differs from this run.')).toBeVisible();
  expect(screen.getByLabelText('Shared source')).toHaveTextContent('n * 2');
  expect(toggle(4).parentElement).toHaveAttribute('aria-current', 'step');
  expect(watches()).toHaveTextContent('event.frame = 0');
  expect(debug.service.setStudioDebugWatches).toHaveBeenLastCalledWith('demo', 'test', 42, 0, [
    'n * 2',
  ]);
  const reply = { ...paused, watches: { frameIndex: 0, values: [num('n * 2', 4)] } };
  rerender(<StudioMessage debug={debug} run={run(reply)} />);
  expect(debug.service.setStudioDebugWatches).toHaveBeenCalledOnce();
  expect(debug.onPause).toHaveBeenCalledOnce();
  expect(watches()).toHaveTextContent('n * 2 = 4');
  fireEvent.click(button('Watch result'));
  expect(watches()).toHaveTextContent('result = 4');
  choose('Call stack', '1');
  expect(debug.service.setStudioDebugWatches).toHaveBeenLastCalledWith('demo', 'test', 42, 1, [
    'n * 2',
  ]);
  expect(watches()).not.toHaveTextContent('n * 2 = 4');
  expect(watches()).toHaveTextContent('result = —');
  expect(screen.getByLabelText('Debug script')).toHaveValue('main');
  expect(toggle(5).parentElement).toHaveAttribute('aria-current', 'step');
  expect(screen.getByLabelText('Globals')).toHaveTextContent('score = 2');
  fireEvent.click(button('Show active statement'));
  expect(watches()).toHaveTextContent('result = 4');
  fireEvent.click(within(watches()).getByRole('button', { name: 'Remove watch result' }));
  expect(watches()).not.toHaveTextContent('result');
  fireEvent.click(button('Step out'));
  fireEvent.click(button('Step out'));
  expect(debug.service.studioDebugControl).toHaveBeenCalledOnce();
  expect(debug.service.studioDebugControl).toHaveBeenLastCalledWith('demo', 'test', 42, 'out');
  const next = {
    ...paused,
    pauseId: 43,
    reason: 'step' as const,
    frames: [{ ...paused.frames[1], line: 6, locals: [num('total', 4)] }],
  };
  rerender(<StudioMessage debug={debug} run={run(next)} />);
  expect(screen.getByText('Step · Line 6')).toBeVisible();
  expect(toggle(6).parentElement).toHaveAttribute('aria-current', 'step');
  expect(debug.service.setStudioDebugWatches).toHaveBeenLastCalledWith('demo', 'test', 43, 0, [
    'n * 2',
  ]);
  expect(button('Step out')).toBeDisabled();
  expect(button('Continue')).toBeEnabled();
  fireEvent.click(button('Cancel debugging'));
  expect(debug.service.studioDebugControl).toHaveBeenLastCalledWith('demo', 'test', 43, 'cancel');
  expect(debug.service.setStudioBreakpoints).toHaveBeenLastCalledWith('demo', []);
});

it.each([
  ['Continue', 'continue'],
  ['Step over', 'over'],
  ['Step into', 'into'],
])('sends %s to the captured pause', (label, action) => {
  const debug = session();
  render(<StudioMessage debug={debug} run={run(paused)} />);
  fireEvent.click(button(label));
  expect(debug.service.studioDebugControl).toHaveBeenCalledWith('demo', 'test', 42, action);
});

it('keeps new script text clear of markers from a different revision and clears the old markers on request', () => {
  const debug = session();
  const { rerender } = render(<StudioMessage debug={debug} />);
  fireEvent.click(button('Debug'));
  fireEvent.click(toggle(5));
  rerender(
    <StudioMessage
      debug={{ ...debug, definitions: [{ ...main, source: main.source + '\n' }, helper] }}
    />,
  );
  expect(toggle(5)).toHaveAttribute('aria-pressed', 'false');
  expect(screen.getByText(/1 inactive/)).toBeVisible();
  fireEvent.click(button('Clear breakpoints'));
  expect(debug.service.setStudioBreakpoints).toHaveBeenLastCalledWith('demo', []);
  expect(button('Clear breakpoints')).toBeDisabled();
});
