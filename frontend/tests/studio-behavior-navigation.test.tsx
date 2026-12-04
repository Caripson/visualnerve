import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { createBehaviorDemo } from '../src/behaviors/demo';
import { getBehaviorLibrary, setBehaviorLibrary } from '../src/behaviors/document';
import { canRunBehavior } from '../src/behaviors/trust';
import { blankGraph } from '../src/model/types';
import { withStudioProject } from '../src/studio/authoring';
import { emptyStudioProject } from '../src/studio/document';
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

it.each([
  ['sprite', 'spriteActivated'],
  ['frame', 'frameEntered'],
] as const)(
  'binds a direct message recipient by saved sprite ID in %s Behaviors',
  (scope, event) => {
    const member = {
      id: crypto.randomUUID(),
      name: 'Lamp',
      content: { kind: 'text' as const, text: 'Lamp' },
    };
    const sprites = [1, 2].map(() => ({
      id: crypto.randomUUID(),
      name: member.name,
      castId: member.id,
      transform: { xPx: 0, yPx: 0, widthPx: 100, heightPx: 44, rotationRad: 0 },
      opacity: 1,
    }));
    const definition = {
      id: crypto.randomUUID(),
      name: 'Light a lamp',
      version: 4,
      source: `parameter recipient as text\non ${event}\n  send "light" to sprite recipient\nend`,
    };
    const graph = setBehaviorLibrary(
      withStudioProject(blankGraph('Lamps'), { ...emptyStudioProject(), cast: [member], sprites }),
      { definitions: [definition], bindings: [] },
    );
    const binding = {
      id: crypto.randomUUID(),
      definitionId: definition.id,
      enabled: false,
      parameters: {},
    };
    const onSetBinding = vi.fn();
    render(
      <StudioBehaviorEditor
        graph={graph}
        scope={scope}
        targetLabel="Lamp"
        bindings={[binding]}
        onSaveDefinition={vi.fn()}
        onSetBinding={onSetBinding}
        onRemoveBinding={vi.fn()}
      />,
    );
    const recipient = screen.getByRole('combobox', { name: 'Message recipient · recipient' });
    expect(
      within(recipient)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['Choose a sprite', ...sprites.map(({ id }) => `Lamp · ${id}`)]);
    fireEvent.change(recipient, { target: { value: sprites[1].id } });
    expect(onSetBinding).toHaveBeenCalledWith({
      ...binding,
      parameters: { recipient: sprites[1].id },
    });
  },
);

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
