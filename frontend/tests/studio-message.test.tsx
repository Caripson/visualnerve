import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import * as files from '../src/export/semantic';
import type { StudioRunState } from '../src/simulation/protocol';
import type { StudioSimulationView } from '../src/simulation/service';
import type { StudioMessageLine } from '../src/studio/behavior-runtime';
import { defaultStudioPanelLayout, StudioDock } from '../src/studio/StudioDock';
import { StudioMessage } from '../src/studio/StudioMessage';
import { MESSAGE_COMMAND_LIMIT } from '../src/studio/message-console';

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

function commandPrompt() {
  const prompt = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Message command' });
  const draft = (value: string) => fireEvent.change(prompt, { target: { value } });
  const key = (key: string, options: KeyboardEventInit = {}) =>
    fireEvent.keyDown(prompt, { key, ...options });
  const enter = (value: string, options?: KeyboardEventInit) => {
    draft(value);
    key('Enter', options);
  };
  return { prompt, draft, key, enter };
}

it('runs local commands before Play, including multiline input, and previews effects', () => {
  render(<StudioMessage />);
  const { prompt, draft, key, enter } = commandPrompt();
  const log = screen.getByRole('log', { name: 'Console output' });
  const runButton = screen.getByRole('button', { name: 'Run command' });
  expect(runButton).toBeDisabled();
  enter('total = 7');
  expect(prompt).toHaveFocus();
  expect(prompt).toHaveValue('');
  draft('put total');
  expect(key('Enter', { shiftKey: true })).toBe(true);
  expect(key('Enter', { isComposing: true })).toBe(true);
  expect(prompt).toHaveValue('put total');
  enter('put total\nput total * 3', { ctrlKey: true });
  enter('put total * 4', { metaKey: true });
  expect([...log.querySelectorAll('pre')].map((row) => row.textContent)).toEqual(['7', '21', '28']);
  draft('draw ellipse "Sun" at 1, 2 size 3, 4 color "#FFD454"');
  fireEvent.click(runButton);
  expect(log).toHaveTextContent('Preview only');
  expect(log).toHaveTextContent('drawEllipse · Line 1:1');
  expect(prompt).toHaveFocus();
});

it('leaves invalid source editable at the reported column and never executes a truncated paste', () => {
  render(<StudioMessage />);
  const { prompt, enter } = commandPrompt();
  const log = screen.getByRole('log', { name: 'Console output' });
  const command = 'put 1\n  put noSuchVariable';
  enter(command);
  expect(log).toHaveTextContent('Line 2:7');
  expect(prompt).toHaveValue(command);
  expect(prompt.selectionStart).toBe(command.indexOf('noSuchVariable'));
  expect(log.querySelector('pre')).toBeNull();
  const long = 'put 1' + ' '.repeat(MESSAGE_COMMAND_LIMIT);
  enter(long);
  expect(log).toHaveTextContent('4096');
  expect(prompt).toHaveValue(long);
  expect(log.querySelector('pre')).toBeNull();
  expect(within(log).getAllByRole('button')).toHaveLength(1);
});

it('recalls single-line commands with arrows, protects multiline editing and restores the draft', () => {
  render(<StudioMessage />);
  const { prompt, enter, draft, key } = commandPrompt();
  enter('put 1');
  enter('put 2\nput 3');
  enter('put 4');
  draft('put 5');
  key('ArrowUp');
  expect(prompt).toHaveValue('put 4');
  key('ArrowUp');
  expect(prompt).toHaveValue('put 1');
  key('ArrowDown');
  key('ArrowDown');
  expect(prompt).toHaveValue('put 5');
  fireEvent.click(screen.getByRole('button', { name: 'Recall command 2' }));
  expect(prompt).toHaveValue('put 2\nput 3');
  expect(key('ArrowUp')).toBe(true);
  expect(prompt).toHaveValue('put 2\nput 3');
});

it('bounds history, clears it without losing variables and resets independently of playback', () => {
  render(<StudioMessage />);
  const { prompt, enter, draft } = commandPrompt();
  enter('score = 4');
  for (let i = 1; i <= 50; i++) enter('put ' + i);
  const log = screen.getByRole('log', { name: 'Console output' });
  expect(log.querySelectorAll('pre')).toHaveLength(50);
  expect(log).not.toHaveTextContent('score = 4');
  expect(screen.getByText('Last 50 commands')).toBeVisible();
  draft('put score');
  fireEvent.click(screen.getByRole('button', { name: 'Clear console history' }));
  expect(prompt).toHaveValue('put score');
  expect(log.querySelector('pre')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Run command' }));
  expect(log.querySelector('pre')).toHaveTextContent('4');
  fireEvent.click(screen.getByRole('button', { name: 'Reset console' }));
  enter('put score');
  expect(log.querySelector('pre')).toBeNull();
  expect(log).toHaveTextContent('Line 1:5');
});

it('keeps command state across movie resets and stops, isolated from movie exports and other documents', () => {
  const download = vi.spyOn(files, 'download').mockImplementation(() => {});
  const movie = [line(1, 'Welcome', { logFile: 'Run.txt' })];
  const { rerender } = render(<StudioMessage key="first" run={run(movie)} />);
  const { enter } = commandPrompt();
  enter('score = 14');
  expect(screen.getByRole('button', { name: 'Console' })).toHaveAttribute('aria-pressed', 'true');
  rerender(<StudioMessage key="first" run={run(movie, 2)} />);
  rerender(<StudioMessage key="first" />);
  enter('put score');
  expect(
    screen.getByRole('log', { name: 'Console output' }).querySelector('pre'),
  ).toHaveTextContent('14');
  fireEvent.click(screen.getByRole('button', { name: 'Run log' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save trace log' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save message log' }));
  expect(download).toHaveBeenCalledTimes(2);
  for (const [, content] of download.mock.calls) {
    expect(content).toContain('Welcome');
    expect(content).not.toContain('score');
  }
  rerender(<StudioMessage key="second" />);
  const log = screen.getByRole('log', { name: 'Console output' });
  expect(within(log).queryByRole('button', { name: /Recall command/ })).toBeNull();
  commandPrompt().enter('put score');
  expect(log).toHaveTextContent('Line 1:5');
});

it('restores a focused command draft after F4 and leaves other text editors alone', () => {
  const layout = defaultStudioPanelLayout();
  layout.panels.message.open = true;
  render(
    <StudioDock
      layout={layout}
      onChange={vi.fn()}
      charts={<textarea aria-label="Other field" />}
      stage={<div />}
      panels={{ cast: null, inspector: null, score: null, message: <StudioMessage /> }}
    />,
  );
  const picker = screen.getByRole('button', { name: 'Window' });
  const { prompt, draft, key, enter } = commandPrompt();
  for (const element of [picker, prompt])
    vi.spyOn(element, 'getClientRects').mockReturnValue([new DOMRect()] as unknown as DOMRectList);
  const other = screen.getByRole('textbox', { name: 'Other field' });
  other.focus();
  expect(fireEvent.keyDown(other, { key: 'F4' })).toBe(true);
  expect(other).toHaveFocus();
  enter('total = 8');
  draft('put total');
  key('F4');
  expect(picker).toHaveFocus();
  expect(prompt).not.toBeVisible();
  fireEvent.keyDown(picker, { key: 'F4' });
  expect(prompt).toHaveFocus();
  expect(prompt).toHaveValue('put total');
  key('Enter');
  expect(
    screen.getByRole('log', { name: 'Console output' }).querySelector('pre'),
  ).toHaveTextContent('8');
});
