import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { readStudioLayoutSets } from '../src/studio/layout-sets';
import { defaultStudioPanelLayout } from '../src/studio/StudioDock';
import { StudioLayoutSets, type StudioLayoutSetSummary } from '../src/studio/StudioLayoutSets';

const sets: StudioLayoutSetSummary[] = [
  { id: 'diagram', name: 'Diagram', builtIn: true },
  { id: 'my-layout', name: 'My layout' },
];

function actions() {
  return { onSave: vi.fn(), onApply: vi.fn(), onRename: vi.fn(), onRemove: vi.fn() };
}

it('adds closed drawing panels and Score 2 to pre-Paint layouts without losing custom order or grouped tabs', () => {
  const { paint, vector, score2, control, message, ...panels } = defaultStudioPanelLayout().panels;
  panels.diagnostics.open = true;
  panels.code.open = true;
  const order = ['diagnostics', 'inspector', 'code', 'score', 'cast'];
  const tabGroups = [{ panels: ['diagnostics', 'code'], active: 'code', folded: true }];
  const layout = { schemaVersion: 1, panels, order, tabGroups };
  const [restored] = readStudioLayoutSets([{ id: 'custom', name: 'Custom', layout }]);
  expect(restored.layout.order).toEqual([
    ...order,
    'paint',
    'vector',
    'score2',
    'control',
    'message',
  ]);
  expect(restored.layout.tabGroups).toEqual(tabGroups);
  expect(restored.layout.panels.paint).toEqual(paint);
  expect(restored.layout.panels.paint.open).toBe(false);
  expect(restored.layout.panels.vector).toEqual(vector);
  expect(restored.layout.panels.vector.open).toBe(false);
  expect(restored.layout.panels.message).toEqual(message);
  expect(restored.layout.panels.control).toEqual(control);
  expect(restored.layout.panels.score2).toEqual(score2);
  expect(restored.layout.panels.score2.open).toBe(false);
  expect(restored.layout.panels.code.placement).toBe('bottom');
  restored.layout.panels.paint.open = true;
  restored.layout.panels.paint.floating = { x: 38, y: 26, width: 720, height: 480 };
  expect(readStudioLayoutSets(JSON.parse(JSON.stringify([restored])))).toEqual([restored]);
});

it('upgrades a saved pre-Score 2 layout and restores a custom second Score without changing the first', () => {
  const { score2, control, message, ...panels } = defaultStudioPanelLayout().panels;
  const order = ['code', 'paint', 'score', 'diagnostics', 'cast', 'inspector', 'vector'];
  const layout = { schemaVersion: 1, panels, order };
  const [restored] = readStudioLayoutSets([{ id: 'my-layout', name: 'Animation review', layout }]);
  expect(restored.layout.order).toEqual([...order, 'score2', 'control', 'message']);
  expect(restored.layout.panels.message).toEqual(message);
  expect(restored.layout.panels.control).toEqual(control);
  expect(restored.layout.panels.score2).toEqual(score2);
  restored.layout.panels.score2.open = true;
  restored.layout.panels.score2.floating = { x: 52, y: 62, width: 732, height: 314 };
  const [again] = readStudioLayoutSets(JSON.parse(JSON.stringify([restored])));
  expect(again).toEqual(restored);
  expect(again.layout.panels.score).toEqual(panels.score);
});

it('preserves named groups and playback preferences independently of the project', () => {
  const layout = {
    ...defaultStudioPanelLayout(),
    stageControls: true,
    tabGroups: [
      { name: 'Animation', panels: ['score', 'control'], active: 'control', closed: true },
    ],
  };
  layout.panels.control.open = true;
  const [restored] = readStudioLayoutSets([{ id: 'my-layout', name: 'Review', layout }]);
  expect(restored.layout.tabGroups).toEqual(layout.tabGroups);
  expect(restored.layout.panels.control.open).toBe(true);
  expect(restored.layout.stageControls).toBe(true);
  expect(readStudioLayoutSets(JSON.parse(JSON.stringify([restored])))).toEqual([restored]);
});

it('restores both floating surfaces when reading a saved named layout', () => {
  const layout = {
    ...defaultStudioPanelLayout(),
    floatingSurfaces: {
      charts: { x: 32, y: 64, width: 490, height: 380 },
      stage: { x: 540, y: 100, width: 420, height: 315 },
    },
  };
  const saved = [{ id: 'my-layout', name: 'Animation review', layout }];
  expect(readStudioLayoutSets(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
});

it('keeps focus within the menu when rejecting a duplicate name or cancelling with Escape', async () => {
  const callbacks = actions();
  callbacks.onSave.mockRejectedValueOnce(new Error('A layout already uses this name.'));
  const keyboard = vi.fn();
  render(
    <div onKeyDown={keyboard}>
      <StudioLayoutSets sets={sets} {...callbacks} />
    </div>,
  );
  fireEvent.click(screen.getByText('Layout sets'));
  const save = screen.getByRole('button', { name: 'Save current layout' });
  fireEvent.click(save);
  const name = screen.getByLabelText('Layout name');
  expect(name).toHaveFocus();
  fireEvent.change(name, { target: { value: '  mY lAyOuT  ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save layout' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('A layout already uses this name.');
  expect(callbacks.onSave).toHaveBeenCalledExactlyOnceWith('mY lAyOuT');

  fireEvent.keyDown(name, { key: 'Escape' });
  expect(keyboard).not.toHaveBeenCalled();
  expect(save).toHaveFocus();
  expect(screen.queryByLabelText('Layout name')).not.toBeInTheDocument();

  fireEvent.click(save);
  fireEvent.change(screen.getByLabelText('Layout name'), {
    target: { value: '  Animation review  ' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save layout' }));
  await waitFor(() => expect(screen.queryByLabelText('Layout name')).not.toBeInTheDocument());
  expect(callbacks.onSave).toHaveBeenLastCalledWith('Animation review');
  expect(save).toHaveFocus();
});

it('retains the original layout identity and working name when an async rename is rejected', async () => {
  const callbacks = actions();
  callbacks.onRename.mockRejectedValueOnce(new Error('The saved layout changed.'));
  const { rerender } = render(<StudioLayoutSets sets={sets} {...callbacks} />);
  fireEvent.click(screen.getByText('Layout sets'));
  expect(screen.queryByRole('button', { name: 'Rename layout' })).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Layout'), { target: { value: 'my-layout' } });
  const rename = screen.getByRole('button', { name: 'Rename layout' });
  fireEvent.click(rename);
  const name = screen.getByLabelText('Layout name');
  expect(name).toHaveValue('My layout');
  fireEvent.change(name, { target: { value: 'Draft name' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save name' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('The saved layout changed.');
  expect(callbacks.onRename).toHaveBeenCalledExactlyOnceWith(
    'my-layout',
    'My layout',
    'Draft name',
  );
  expect(name).toHaveValue('Draft name');
  rerender(<StudioLayoutSets sets={sets} {...callbacks} error="Layout storage is unavailable." />);
  expect(screen.getByRole('alert')).toHaveTextContent('Layout storage is unavailable.');
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(rename).toHaveFocus();
});
