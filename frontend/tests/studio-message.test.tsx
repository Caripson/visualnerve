import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import * as files from '../src/export/semantic';
import type { StudioRunState } from '../src/simulation/protocol';
import type { StudioSimulationView } from '../src/simulation/service';
import type { StudioMessageLine } from '../src/studio/behavior-runtime';
import { StudioMessage } from '../src/studio/StudioMessage';

afterEach(() => {
  vi.restoreAllMocks();
});

function line(
  sequence: number,
  text: string,
  extra: Partial<StudioMessageLine> = {},
): StudioMessageLine {
  return {
    sequence,
    text,
    name: 'Title',
    definitionId: 'title',
    instanceId: 'script-1',
    event: 'frameEntered',
    sceneId: 'opening',
    frame: 5,
    tick: 20,
    line: 3,
    column: 2,
    ...extra,
  };
}

function run(output: StudioMessageLine[], resetRevision = 1) {
  const view: Pick<StudioSimulationView, 'id' | 'resetRevision' | 'behaviorSources'> & {
    state: Partial<StudioRunState>;
  } = {
    id: 'run',
    resetRevision,
    behaviorSources: [{ id: 'tools', name: 'Utilities', version: 4, source: 'module' }],
    state: {
      behaviors: { output, spriteOpacity: [], spriteColor: [], instanceProperties: [], trace: [] },
    },
  };
  return view as StudioSimulationView;
}

it('keeps the trace source and visit, Cast load and legacy put output clear in the last run', () => {
  const download = vi.spyOn(files, 'download').mockImplementation(() => {});
  const { rerender } = render(
    <StudioMessage
      run={run([
        line(1, 'Title card', {
          name: 'Cast',
          category: 'load',
          arrivalOrdinal: 1,
          line: 0,
          column: 0,
        }),
        line(2, 'return score', {
          category: 'statement',
          arrivalOrdinal: 2,
          sourceId: 'tools',
          functionName: 'total',
          logFile: 'Run.txt',
        }),
        line(3, '42'),
      ])}
    />,
  );
  rerender(<StudioMessage />);
  expect(screen.getByText('Last run · 3 messages')).toBeVisible();
  const log = within(screen.getByRole('log', { name: 'Message output' }));
  for (const kind of ['Cast load', 'Trace', 'Put']) expect(log.getByText(kind)).toBeVisible();
  expect(log.getByText('Cast · Frame 5 · Visit 1 · Tick 20')).toBeVisible();
  expect(log.queryByText(/Line 0:0/)).toBeNull();
  expect(log.getByText(/Utilities/)).toHaveTextContent(
    'Title · frameEntered · Frame 5 · Visit 2 · Tick 20 · Utilities · total() · Line 3:2 · Run.txt',
  );
  expect(log.getByText('42')).toBeVisible();
  expect(download).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Save message log' }));
  expect(download).toHaveBeenCalledWith(
    'studio-message-log.txt',
    expect.stringContaining('Put · Title · frameEntered · Frame 5 · Tick 20 · Line 3:2\n42'),
    'text/plain;charset=utf-8',
  );
});

it('exports only the requested logical log even when two names have the same basename', () => {
  const download = vi.spyOn(files, 'download').mockImplementation(() => {});
  const first = '../logs/Run.txt';
  const second = 'C:\\logs\\Run.txt';
  const { rerender } = render(
    <StudioMessage
      run={run([
        line(4, 'first', { logFile: first }),
        line(5, 'unlogged'),
        line(6, 'other', { logFile: second, truncated: true }),
        line(7, 'again', { logFile: first, category: 'statement' }),
      ])}
    />,
  );
  const selector = screen.getByRole('combobox', { name: 'Trace log file' });
  const save = screen.getByRole('button', { name: 'Save trace log' });
  expect(screen.getByRole('status')).toHaveTextContent(
    'Older messages were removed. Some handler output was shortened.',
  );
  expect(download).not.toHaveBeenCalled();
  fireEvent.click(save);
  const [name, text] = download.mock.calls[0];
  expect(name).toBe('Run.txt');
  expect(String(text).split('\n')).toEqual([
    'Older messages were removed.',
    expect.stringContaining(first),
    'first',
    expect.stringContaining(first),
    'again',
  ]);
  fireEvent.change(selector, { target: { value: second } });
  expect(download).toHaveBeenCalledTimes(1);
  fireEvent.click(save);
  expect(download.mock.calls[1][1]).toContain('Some handler output was shortened.');
  expect(download.mock.calls[1][1]).toContain('\nother');
  expect(download.mock.calls[1][1]).not.toContain(first);
  // A bounded runtime ring can drop all rows for the selected file.
  rerender(<StudioMessage run={run([line(8, 'remaining', { logFile: first })])} />);
  expect(selector).toHaveValue(first);
  fireEvent.click(screen.getByRole('button', { name: 'Clear messages' }));
  expect(screen.queryByRole('combobox')).toBeNull();
  expect(screen.getByRole('button', { name: 'Save message log' })).toBeDisabled();
  rerender(
    <StudioMessage
      run={run([line(8, 'remaining', { logFile: first }), line(9, 'next', { logFile: second })])}
    />,
  );
  expect(screen.getByRole('combobox')).toHaveValue(second);
  expect(screen.queryByRole('status')).toBeNull();
  rerender(<StudioMessage run={run([line(1, 'new run')], 2)} />);
  expect(screen.getByText('new run')).toBeVisible();
});

it.each([
  ['../NUL.txt', '_NUL.txt'],
  ['../folder/Run.exe', 'Run-exe.txt'],
  ['..\\..\\', 'Trace.txt'],
  ['Disk:folder:Årets logg.TXT', 'Årets-logg.txt'],
])('uses a plain text basename for %s', (logFile, expected) => {
  const download = vi.spyOn(files, 'download').mockImplementation(() => {});
  render(<StudioMessage run={run([line(1, 'content', { logFile })])} />);
  fireEvent.click(screen.getByRole('button', { name: 'Save trace log' }));
  expect(download).toHaveBeenCalledWith(
    expected,
    expect.stringContaining('content'),
    'text/plain;charset=utf-8',
  );
});
