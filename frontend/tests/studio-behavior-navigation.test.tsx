import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { createBehaviorDemo } from '../src/behaviors/demo';
import { getBehaviorLibrary, setBehaviorLibrary } from '../src/behaviors/document';
import { canRunBehavior } from '../src/behaviors/trust';
import { blankGraph } from '../src/model/types';
import { StudioBehaviorEditor } from '../src/studio/StudioBehaviorEditor';
import { StudioModelBehaviors } from '../src/studio/StudioModelBehaviors';

it('selects and focuses the requested saved Behavior and allows later manual selection', () => {
  const [first, second] = ['first', 'second'].map((id) => ({
    id,
    name: id,
    version: 4,
    source: `on spriteEntered\n  signal score "${id}"\nend`,
  }));
  const graph = setBehaviorLibrary(blankGraph('Cast navigation'), {
    definitions: [first, second],
    bindings: [],
  });
  const props = {
    graph,
    scope: 'sprite' as const,
    targetLabel: 'Checkout staff',
    bindings: [],
    onSaveDefinition: vi.fn(),
    onSetBinding: vi.fn(),
    onRemoveBinding: vi.fn(),
  };
  const { rerender } = render(<StudioBehaviorEditor {...props} />);
  const savedBehavior = screen.getByRole('combobox', { name: 'Saved Behavior' });
  const request = { definitionId: second.id };
  rerender(<StudioBehaviorEditor {...props} selectionRequest={request} />);
  expect(savedBehavior).toHaveValue(second.id);
  expect(savedBehavior).toHaveFocus();
  expect(screen.getByRole('button', { name: 'Review saved source' })).toBeVisible();
  expect(canRunBehavior(graph.diagram.id, second)).toBe(false);

  fireEvent.change(savedBehavior, { target: { value: first.id } });
  rerender(<StudioBehaviorEditor {...props} selectionRequest={request} />);
  expect(savedBehavior).toHaveValue(first.id);
  rerender(<StudioBehaviorEditor {...props} selectionRequest={{ definitionId: second.id }} />);
  expect(savedBehavior).toHaveValue(second.id);
  rerender(<StudioBehaviorEditor {...props} selectionRequest={{ definitionId: 'missing' }} />);
  expect(savedBehavior).toHaveValue(second.id);
  expect(props.onSaveDefinition).not.toHaveBeenCalled();
  expect(props.onSetBinding).not.toHaveBeenCalled();
});

it('opens Model Behaviors at the eligible saved source for review and keeps approval explicit', () => {
  const graph = createBehaviorDemo('behaviors-cashier');
  const [first, second] = getBehaviorLibrary(graph).definitions;
  const props = {
    graph,
    enabled: false,
    reserveNode: '',
    locked: false,
    onEnable: vi.fn(),
    onReserveNode: vi.fn(),
  };
  const { rerender } = render(
    <StudioModelBehaviors {...props} selectionRequest={{ definitionId: 'missing' }} />,
  );
  const summary = screen.getByText('Model Behaviors', { exact: true });
  const details = summary.closest('details');
  expect(details).not.toHaveAttribute('open');

  const request = { definitionId: second.id };
  rerender(<StudioModelBehaviors {...props} selectionRequest={request} />);
  expect(details).toHaveAttribute('open');
  const source = screen.getByLabelText(`Saved source for ${second.name}`);
  expect(source.textContent).toBe(second.source);
  expect(source).toHaveFocus();
  expect(screen.queryByLabelText(`Saved source for ${first.name}`)).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: `Allow ${second.name}` })).toBeVisible();
  expect(canRunBehavior(graph.diagram.id, second)).toBe(false);
  expect(props.onEnable).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: `Review ${first.name}` }));
  rerender(<StudioModelBehaviors {...props} selectionRequest={request} />);
  expect(screen.getByLabelText(`Saved source for ${first.name}`)).toBeVisible();
  rerender(<StudioModelBehaviors {...props} selectionRequest={{ definitionId: second.id }} />);
  expect(screen.getByLabelText(`Saved source for ${second.name}`)).toHaveFocus();
});
