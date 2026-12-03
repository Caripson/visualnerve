import { fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import {
  defaultStudioPanelLayout,
  parseStudioPanelLayout,
  StudioDock,
  type StudioPanelLayoutV1,
} from '../src/studio/StudioDock';

function Demo({
  initial = defaultStudioPanelLayout(),
  onChange,
  stageOnly = false,
}: {
  initial?: StudioPanelLayoutV1;
  onChange: (layout: StudioPanelLayoutV1) => void;
  stageOnly?: boolean;
}) {
  const [layout, setLayout] = useState(initial);
  return (
    <StudioDock
      layout={layout}
      onChange={(next) => {
        onChange(next);
        setLayout(next);
      }}
      stage={<input aria-label="Stage selection" defaultValue="Node A" />}
      panels={{
        cast: <input aria-label="Cast search" defaultValue="" />,
        inspector: <p>Inspector content</p>,
        score: <p>Score content</p>,
      }}
      stageOnly={stageOnly}
    />
  );
}

it('round trips known preferences and falls back from unknown or invalid layouts', () => {
  const saved = defaultStudioPanelLayout();
  saved.panels.cast.placement = 'floating';
  saved.panels.cast.floating.x = 3000;
  saved.panels.inspector.open = false;
  expect(parseStudioPanelLayout(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
  expect(parseStudioPanelLayout({ ...saved, schemaVersion: 8 })).toEqual(
    defaultStudioPanelLayout(),
  );
  expect(parseStudioPanelLayout({ schemaVersion: 1, panels: [] })).toEqual(
    defaultStudioPanelLayout(),
  );
  saved.panels.cast.floating.width = -10;
  expect(parseStudioPanelLayout(saved)).toEqual(defaultStudioPanelLayout());
});

it('docks, floats and reopens panels without remounting Stage or panel content', () => {
  const onChange = vi.fn();
  const { rerender } = render(<Demo onChange={onChange} />);
  const stage = screen.getByRole('textbox', { name: 'Stage selection' });
  const nav = screen.getByRole('navigation', { name: 'Studio panels' });
  const cast = screen.getByRole('region', { name: 'Cast panel' });
  const castSearch = within(cast).getByRole('textbox', { name: 'Cast search' });
  expect(cast).toHaveAttribute('data-dock', 'left');
  expect(screen.getByRole('region', { name: 'Inspector panel' })).toHaveAttribute(
    'data-dock',
    'right',
  );
  expect(screen.getByRole('region', { name: 'Score panel' })).toHaveAttribute(
    'data-dock',
    'bottom',
  );
  fireEvent.change(castSearch, { target: { value: 'blueprint' } });
  fireEvent.change(within(cast).getByRole('combobox', { name: 'Dock Cast panel' }), {
    target: { value: 'right' },
  });
  expect(cast).toHaveAttribute('data-dock', 'right');
  fireEvent.change(within(cast).getByRole('combobox', { name: 'Dock Cast panel' }), {
    target: { value: 'floating' },
  });
  expect(cast).toHaveAttribute('data-dock', 'floating');
  expect(within(cast).getByRole('textbox', { name: 'Cast search' })).toBe(castSearch);
  fireEvent.click(within(cast).getByRole('button', { name: 'Close Cast panel' }));
  expect(cast).toHaveAttribute('hidden');
  const reopen = within(nav).getByRole('button', { name: 'Open Cast' });
  expect(reopen).toHaveFocus();
  fireEvent.click(reopen);
  expect(within(cast).getByRole('textbox', { name: 'Cast search' })).toHaveValue('blueprint');
  rerender(<Demo onChange={onChange} stageOnly />);
  expect(screen.queryByRole('navigation', { name: 'Studio panels' })).not.toBeInTheDocument();
  expect(cast).toHaveAttribute('hidden');
  expect(screen.getByRole('textbox', { name: 'Stage selection' })).toBe(stage);
  rerender(<Demo onChange={onChange} />);
  expect(cast).not.toHaveAttribute('hidden');
  expect(cast).toHaveAttribute('data-dock', 'floating');
});

it('resizes docked panels with pointer previews and arrow keys', () => {
  const onChange = vi.fn();
  render(<Demo onChange={onChange} />);
  const grip = screen.getByRole('separator', { name: 'Resize Cast panel' });
  expect(grip).toHaveAttribute('aria-valuenow', '244');
  fireEvent.pointerDown(grip, { pointerId: 7, button: 0, clientX: 244, clientY: 100 });
  fireEvent.pointerMove(grip, { pointerId: 7, clientX: 308, clientY: 100 });
  expect(grip).toHaveAttribute('aria-valuenow', '308');
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.pointerUp(grip, { pointerId: 7, clientX: 308, clientY: 100 });
  expect(onChange).toHaveBeenCalledOnce();
  expect(onChange.mock.lastCall?.[0].panels.cast.size).toBe(308);
  fireEvent.keyDown(grip, { key: 'ArrowLeft' });
  expect(onChange.mock.lastCall?.[0].panels.cast.size).toBe(298);
  const score = screen.getByRole('separator', { name: 'Resize Score panel' });
  fireEvent.keyDown(score, { key: 'ArrowUp' });
  expect(onChange.mock.lastCall?.[0].panels.score.size).toBe(242);
});

it('keeps floating positions in the workspace and cancels abandoned resizes', () => {
  const initial = defaultStudioPanelLayout();
  initial.panels.cast.placement = 'floating';
  initial.panels.cast.floating.x = 3000;
  const onChange = vi.fn();
  render(<Demo initial={initial} onChange={onChange} />);
  const cast = screen.getByRole('region', { name: 'Cast panel' });
  expect(cast).toHaveStyle({ left: '752px', top: '24px', width: '272px' });
  const move = within(cast).getByRole('button', { name: 'Move floating Cast panel' });
  fireEvent.pointerDown(move, { pointerId: 8, button: 0, clientX: 800, clientY: 35 });
  fireEvent.pointerMove(move, { pointerId: 8, clientX: 690, clientY: 55 });
  expect(cast).toHaveStyle({ left: '642px', top: '44px' });
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.pointerUp(move, { pointerId: 8, clientX: 690, clientY: 55 });
  expect(onChange.mock.lastCall?.[0].panels.cast.floating).toEqual({
    x: 642,
    y: 44,
    width: 272,
    height: 320,
  });
  fireEvent.keyDown(move, { key: 'ArrowUp' });
  expect(cast).toHaveStyle({ top: '34px' });
  const resize = within(cast).getByRole('button', { name: 'Resize floating Cast panel' });
  fireEvent.pointerDown(resize, { pointerId: 9, button: 0, clientX: 914, clientY: 354 });
  fireEvent.pointerMove(resize, { pointerId: 9, clientX: 950, clientY: 390 });
  expect(cast).toHaveStyle({ width: '308px', height: '356px' });
  fireEvent.pointerCancel(resize, { pointerId: 9 });
  expect(cast).toHaveStyle({ width: '272px', height: '320px' });
  expect(onChange).toHaveBeenCalledTimes(2);
  fireEvent.keyDown(resize, { key: 'ArrowRight' });
  expect(cast).toHaveStyle({ width: '282px' });
});

it('maximizes temporarily, then restores the chosen docking even after Stage-only mode', () => {
  const onChange = vi.fn();
  const { rerender, container } = render(<Demo onChange={onChange} />);
  const cast = screen.getByRole('region', { name: 'Cast panel' });
  fireEvent.click(within(cast).getByRole('button', { name: 'Maximize Cast panel' }));
  expect(cast).toHaveAttribute('data-expanded', 'true');
  expect(container.querySelector('.studio-dock-stage')).toHaveAttribute('inert');
  expect(screen.queryByRole('region', { name: 'Score panel' })).not.toBeInTheDocument();
  rerender(<Demo onChange={onChange} stageOnly />);
  expect(container.querySelector('.studio-dock-stage')).not.toHaveAttribute('inert');
  rerender(<Demo onChange={onChange} />);
  expect(cast).toHaveAttribute('data-expanded', 'true');
  fireEvent.click(within(cast).getByRole('button', { name: 'Restore Cast panel' }));
  expect(cast).toHaveAttribute('data-dock', 'left');
  expect(cast).toHaveAttribute('data-expanded', 'false');
  expect(onChange).not.toHaveBeenCalled();
});

it('switches panels in compact workspaces and offers keyboard recovery and reset', () => {
  const dimensions = vi
    .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockReturnValue(DOMRect.fromRect({ width: 600, height: 450 }));
  try {
    const onChange = vi.fn();
    render(<Demo onChange={onChange} />);
    const nav = screen.getByRole('navigation', { name: 'Studio panels' });
    expect(within(nav).getByRole('button', { name: 'Stage' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.queryByRole('region', { name: 'Score panel' })).not.toBeInTheDocument();
    fireEvent.click(within(nav).getByRole('button', { name: 'Open Score' }));
    const score = screen.getByRole('region', { name: 'Score panel' });
    expect(score).toHaveAttribute('data-expanded', 'true');
    fireEvent.keyDown(within(score).getByRole('button', { name: 'Close Score panel' }), {
      key: 'Escape',
    });
    expect(score).toHaveAttribute('hidden');
    expect(within(nav).getByRole('button', { name: 'Open Score' })).toHaveFocus();
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(within(nav).getByRole('button', { name: 'Reset panels' }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith(defaultStudioPanelLayout());
  } finally {
    dimensions.mockRestore();
  }
});
