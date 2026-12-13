import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import {
  StudioPropertyBindings,
  type StudioPropertyBindingsProps,
} from '../src/studio/StudioPropertyBindings';
import type { StudioPropertyBinding } from '../src/studio/property-binding-definition';

const queue = { kind: 'work', nodeId: 'desk', metric: 'queueLength' } as const;
const body = { kind: 'body', bodyId: 'ball', metric: 'xM' } as const;
const opacity: StudioPropertyBinding = {
  id: 'existing-opacity',
  spriteId: 'item',
  source: queue,
  min: 0,
  max: 24,
  target: { kind: 'opacity', from: 0, to: 1 },
};

function fixture() {
  return {
    spriteId: 'item',
    bindings: [],
    sources: [
      { source: queue, label: 'Service desk · Queue length' },
      { source: body, label: 'Ball · Position X (m)' },
    ],
    onEdit: vi.fn(),
  } satisfies StudioPropertyBindingsProps;
}

it('authors a typed numeric mapping after validating its source range', async () => {
  const props = fixture();
  render(<StudioPropertyBindings {...props} />);
  const add = screen.getByRole('button', { name: 'Add binding' });
  fireEvent.click(add);
  const form = within(screen.getByRole('form', { name: 'New property binding' }));
  const source = form.getByRole('combobox', { name: 'Source value' });
  expect(source).toHaveFocus();
  expect(form.getByRole('combobox', { name: 'Target property' })).toHaveValue('opacity');
  fireEvent.change(source, { target: { value: 'work:desk:queueLength' } });
  const maximum = form.getByRole('spinbutton', { name: 'Source maximum' });
  fireEvent.change(maximum, { target: { value: '0' } });
  const save = form.getByRole('button', { name: 'Save binding' });
  fireEvent.click(save);
  expect(form.getByRole('alert')).toHaveTextContent(
    'Enter a source minimum smaller than the source maximum.',
  );
  expect(props.onEdit).not.toHaveBeenCalled();

  fireEvent.change(maximum, { target: { value: '24' } });
  fireEvent.click(save);
  expect(props.onEdit).toHaveBeenCalledExactlyOnceWith({
    kind: 'save',
    binding: { ...opacity, id: expect.any(String) },
  });
  await waitFor(() => expect(screen.queryByRole('form')).toBeNull());
  expect(add).toHaveFocus();
});

it('sends both coordinates for each position endpoint and preserves the stable ID on edit', async () => {
  const props = fixture();
  render(
    <StudioPropertyBindings
      {...props}
      allowedTargets={['opacity', 'position']}
      bindings={[opacity]}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Edit Opacity binding' }));
  const form = within(screen.getByRole('form', { name: 'Edit property binding' }));
  const property = form.getByRole('combobox', { name: 'Target property' });
  expect(within(property).getByRole('option', { name: 'Rotation' })).toBeDisabled();
  fireEvent.change(property, { target: { value: 'position' } });
  fireEvent.change(form.getByRole('combobox', { name: 'Source value' }), {
    target: { value: 'body:ball:xM' },
  });
  fireEvent.change(form.getByRole('spinbutton', { name: 'Output from X (px)' }), {
    target: { value: '-3.5' },
  });
  fireEvent.click(form.getByRole('button', { name: 'Save binding' }));
  expect(props.onEdit).toHaveBeenCalledExactlyOnceWith({
    kind: 'save',
    original: opacity,
    binding: {
      ...opacity,
      source: body,
      target: {
        kind: 'position',
        from: { xPx: -3.5, yPx: 0 },
        to: { xPx: 100, yPx: 100 },
      },
    },
  });
  await waitFor(() => expect(screen.queryByRole('form')).toBeNull());
});

it('shows live output separately from saved bounds and removes the selected ID', async () => {
  const props = fixture();
  const { rerender } = render(<StudioPropertyBindings {...props} bindings={[opacity]} />);
  const pane = within(screen.getByRole('region', { name: 'Property bindings' }));
  expect(pane.getByText('Waiting for a run')).toBeVisible();
  rerender(<StudioPropertyBindings {...props} bindings={[opacity]} snapshotAvailable />);
  expect(pane.getByText('Unavailable')).toBeVisible();
  rerender(
    <StudioPropertyBindings
      {...props}
      bindings={[opacity]}
      snapshotAvailable
      readbacks={new Map([[opacity.id, { input: 18, output: 0.75 }]])}
    />,
  );
  expect(pane.getByText('Source range').nextElementSibling).toHaveTextContent('0 → 24');
  expect(pane.getByText('Output range').nextElementSibling).toHaveTextContent('0% → 100%');
  expect(pane.getByText('Current source value').nextElementSibling).toHaveTextContent('18');
  expect(pane.getByText('Current output').nextElementSibling).toHaveTextContent('75%');
  fireEvent.click(pane.getByRole('button', { name: 'Remove Opacity binding' }));
  expect(props.onEdit).toHaveBeenCalledExactlyOnceWith({ kind: 'remove', binding: opacity });
  await waitFor(() =>
    expect(pane.getByRole('heading', { name: 'Property bindings' })).toHaveFocus(),
  );
});

it('repairs a missing source and prevents saving stale edits over a newer revision', async () => {
  const props = fixture();
  const available = props.sources.filter(({ source }) => source.kind === 'body');
  const { rerender } = render(
    <StudioPropertyBindings {...props} sources={available} bindings={[opacity]} />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Edit Opacity binding' }));
  const form = within(screen.getByRole('form', { name: 'Edit property binding' }));
  const source = form.getByRole('combobox', { name: 'Source value' });
  expect(within(source).getByRole('option', { name: 'Unavailable source' })).toBeDisabled();
  fireEvent.change(source, { target: { value: 'body:ball:xM' } });
  const newer = { ...opacity, max: 12 };
  rerender(<StudioPropertyBindings {...props} sources={available} bindings={[newer]} />);
  expect(form.getByRole('alert')).toHaveTextContent('This binding changed.');
  expect(form.getByRole('button', { name: 'Save binding' })).toBeDisabled();
  fireEvent.click(form.getByRole('button', { name: 'Cancel' }));
  fireEvent.click(screen.getByRole('button', { name: 'Edit Opacity binding' }));
  fireEvent.change(screen.getByRole('combobox', { name: 'Source value' }), {
    target: { value: 'body:ball:xM' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save binding' }));
  expect(props.onEdit).toHaveBeenCalledExactlyOnceWith({
    kind: 'save',
    original: newer,
    binding: { ...newer, source: body },
  });
  await waitFor(() => expect(screen.queryByRole('form')).toBeNull());
});
