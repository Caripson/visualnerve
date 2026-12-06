import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import { newEdge } from '../src/model/types';
import { createSimulationGraph } from '../src/simulation/document';
import { createBasicModel } from '../src/simulation/examples';
import type { StudioExploreControl } from '../src/studio/document';
import { StudioExploreControls } from '../src/studio/StudioExploreControls';
import { StudioExploreEditor } from '../src/studio/StudioExploreEditor';

const graph = createSimulationGraph('Explore checkout', createBasicModel({ capacity: 2 }));
const route = { kind: 'edge-enabled', edgeId: graph.simulation!.edges[0].id } as const;
const work = {
  kind: 'work-capacity',
  nodeId: graph.simulation!.nodes.find(({ type }) => type === 'work')!.id,
} as const;
const routeControl: StudioExploreControl = {
  id: crypto.randomUUID(),
  label: 'Express checkout',
  help: 'Open the express connection.',
  unit: '',
  target: route,
  input: { kind: 'boolean', initial: false },
};
const capacityControl: StudioExploreControl = {
  id: crypto.randomUUID(),
  label: 'Checkout capacity',
  help: 'Number of staffed checkouts.',
  unit: 'checkouts',
  target: work,
  input: { kind: 'number', initial: 2, min: 0, max: 6, step: 2 },
};
const choiceControl: StudioExploreControl = {
  ...capacityControl,
  label: 'Team size',
  input: {
    kind: 'choice',
    initial: 2,
    options: [
      { label: 'Normal', value: 2 },
      { label: 'Extra', value: 4 },
    ],
  },
};

function change(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label, { exact: true }), { target: { value } });
}

it('authors one route from the executable model, updates its identity and confirms removal', async () => {
  const onSave = vi.fn<(control: StudioExploreControl) => void>();
  const onRemove = vi.fn<(id: string) => void>();
  const pictureOnly = newEdge(graph.diagram.id, graph.nodes[0].id, graph.nodes[1].id, {
    label: 'Picture-only connection',
  });
  function Editor() {
    const [controls, setControls] = useState<StudioExploreControl[]>([]);
    return (
      <StudioExploreEditor
        graph={{ ...graph, edges: [...graph.edges, pictureOnly] }}
        controls={controls}
        onSave={(control) => {
          onSave(control);
          setControls([control]);
        }}
        onRemove={(id) => {
          onRemove(id);
          setControls([]);
        }}
      />
    );
  }
  render(<Editor />);
  expect(screen.getByRole('region', { name: 'Explore authoring' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Add control' }));
  expect(screen.getByLabelText('Control label')).toHaveFocus();
  expect(screen.queryByRole('option', { name: /Picture-only/ })).not.toBeInTheDocument();
  change('Control label', ` ${routeControl.label} `);
  change('Help', routeControl.help);
  change('Model target', `edge-enabled:${route.edgeId}`);
  change('Initial value', 'off');
  fireEvent.click(screen.getByRole('button', { name: 'Save control' }));
  const picker = await screen.findByRole('combobox', { name: 'Explore control' });
  await waitFor(() => expect(picker).toHaveFocus());
  const id = onSave.mock.calls[0][0].id;
  expect(onSave).toHaveBeenCalledExactlyOnceWith({ ...routeControl, id });

  change('Help', 'Use for queue experiments.');
  fireEvent.click(screen.getByRole('button', { name: 'Save control' }));
  await waitFor(() => expect(picker).toHaveFocus());
  expect(onSave).toHaveBeenLastCalledWith({
    ...routeControl,
    id,
    help: 'Use for queue experiments.',
  });

  fireEvent.click(screen.getByRole('button', { name: 'Remove control' }));
  expect(onRemove).not.toHaveBeenCalled();
  const confirm = screen.getByRole('group', { name: 'Confirm control removal' });
  expect(within(confirm).getByRole('button', { name: 'Keep control' })).toHaveFocus();
  fireEvent.click(within(confirm).getByRole('button', { name: 'Confirm control removal' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Add control' })).toHaveFocus());
  expect(onRemove).toHaveBeenCalledExactlyOnceWith(id);
});

it('authors a validated range and labelled capacity choices with a selected baseline', async () => {
  const onSave = vi.fn<(control: StudioExploreControl) => void>();
  render(
    <StudioExploreEditor
      graph={graph}
      controls={[capacityControl]}
      onSave={onSave}
      onRemove={vi.fn()}
    />,
  );
  const save = screen.getByRole('button', { name: 'Save control' });
  change('Initial value', '3');
  fireEvent.click(save);
  expect(await screen.findByRole('alert')).toHaveTextContent('increments of 2');
  expect(onSave).not.toHaveBeenCalled();
  change('Step', '1');
  fireEvent.click(save);
  await waitFor(() => expect(onSave).toHaveBeenCalledOnce());
  expect(onSave).toHaveBeenLastCalledWith({
    ...capacityControl,
    input: { kind: 'number', initial: 3, min: 0, max: 6, step: 1 },
  });
  await waitFor(() => expect(save).toBeDisabled());

  change('Control label', 'Team size');
  change('Input type', 'choice');
  change('Choice 1 label', 'Normal');
  fireEvent.click(screen.getByRole('button', { name: 'Add choice' }));
  change('Choice 2 label', 'Extra');
  change('Choice 2 value', '2');
  fireEvent.click(save);
  expect(await screen.findByRole('alert')).toHaveTextContent('distinct value');
  expect(onSave).toHaveBeenCalledOnce();
  change('Choice 2 value', '4');
  const extra = screen.getByRole<HTMLOptionElement>('option', { name: 'Extra' });
  change('Initial value', extra.value);
  fireEvent.click(save);
  await waitFor(() => expect(onSave).toHaveBeenCalledTimes(2));
  expect(onSave).toHaveBeenLastCalledWith({
    ...choiceControl,
    input: { ...choiceControl.input, initial: 4 },
  });
});

it('preserves a missing canonical reference until the author explicitly retargets it', async () => {
  const onSave = vi.fn<(control: StudioExploreControl) => void>();
  const editedGraph = {
    ...graph,
    simulation: {
      ...graph.simulation!,
      edges: graph.simulation!.edges.filter(({ id }) => id !== route.edgeId),
    },
  };
  render(
    <StudioExploreEditor
      graph={editedGraph}
      controls={[routeControl]}
      onSave={onSave}
      onRemove={vi.fn()}
    />,
  );
  expect(screen.getByRole('alert')).toHaveTextContent('Retarget or remove the control');
  expect(screen.getByRole('option', { name: 'Unavailable model target' })).toBeDisabled();
  expect(screen.getByLabelText('Model target')).toHaveValue(`edge-enabled:${route.edgeId}`);
  expect(onSave).not.toHaveBeenCalled();
  const edgeId = editedGraph.simulation.edges[0].id;
  change('Model target', `edge-enabled:${edgeId}`);
  fireEvent.click(screen.getByRole('button', { name: 'Save control' }));
  await waitFor(() =>
    expect(onSave).toHaveBeenCalledExactlyOnceWith({
      ...routeControl,
      target: { kind: 'edge-enabled', edgeId },
      input: { kind: 'boolean', initial: true },
    }),
  );
});

it('submits audience controls while the published projection remains authoritative', async () => {
  const onChange = vi.fn<() => void>();
  const controls = [routeControl, capacityControl];
  const { rerender } = render(
    <StudioExploreControls controls={controls} onChange={onChange} status="Score held" />,
  );
  const routeView = within(screen.getByRole('article', { name: routeControl.label }));
  const workView = within(screen.getByRole('article', { name: capacityControl.label }));
  const toggle = routeView.getByRole('checkbox', { name: routeControl.label });
  const slider = workView.getByRole('slider', { name: 'Checkout capacity slider' });
  const input = workView.getByRole('spinbutton', { name: 'Checkout capacity value' });
  const apply = workView.getByRole('button', { name: 'Apply Checkout capacity' });
  expect(screen.getByText('Score held')).toBeVisible();
  expect(toggle).not.toBeChecked();
  expect(toggle).toHaveAccessibleDescription(routeControl.help);
  expect(routeView.getByText('Initial value')).toBeVisible();
  fireEvent.click(toggle);
  expect(onChange).toHaveBeenLastCalledWith(routeControl.id, true);
  await waitFor(() => expect(toggle).not.toHaveAttribute('aria-disabled'));
  expect(toggle).not.toBeChecked();

  rerender(
    <StudioExploreControls
      controls={controls}
      values={{ [routeControl.id]: true, [capacityControl.id]: 2 }}
      onChange={onChange}
    />,
  );
  expect(toggle).toBeChecked();
  expect(workView.getByText('Live value')).toBeVisible();
  fireEvent.change(slider, { target: { value: '4' } });
  expect(input).toHaveValue(4);
  expect(workView.getByText('2 checkouts')).toBeVisible();
  expect(onChange).toHaveBeenCalledTimes(1);
  fireEvent.change(input, { target: { value: '3' } });
  fireEvent.click(apply);
  expect(screen.getByRole('alert')).toHaveTextContent('increments of 2');
  expect(onChange).toHaveBeenCalledTimes(1);
  fireEvent.change(input, { target: { value: '4' } });
  fireEvent.submit(workView.getByRole('form', { name: 'Checkout capacity proposal' }));
  expect(onChange).toHaveBeenLastCalledWith(capacityControl.id, 4);
  expect(workView.getByText('2 checkouts')).toBeVisible();
  await waitFor(() => expect(toggle).not.toHaveAttribute('aria-disabled'));
  rerender(
    <StudioExploreControls
      controls={controls}
      values={{ [routeControl.id]: true, [capacityControl.id]: 4 }}
      onChange={onChange}
    />,
  );
  expect(workView.getByText('4 checkouts')).toBeVisible();
  expect(input).toHaveValue(4);
});

it('keeps a published choice unchanged on failed dispatch and respects audience read-only state', async () => {
  const onChange = vi.fn(() => false);
  const props = { controls: [choiceControl], onChange, values: { [choiceControl.id]: 2 } };
  const { rerender } = render(<StudioExploreControls {...props} />);
  const select = screen.getByRole('combobox', { name: choiceControl.label });
  fireEvent.change(select, { target: { value: '4' } });
  expect(onChange).toHaveBeenCalledExactlyOnceWith(choiceControl.id, 4);
  expect(await screen.findByRole('alert')).toHaveTextContent('could not be applied');
  expect(select).toHaveValue('2');
  expect(screen.getByText('Normal (2 checkouts)')).toBeVisible();
  rerender(<StudioExploreControls {...props} error="Run changed" disabled />);
  expect(screen.getByRole('alert')).toHaveTextContent('Run changed');
  expect(select).toHaveAttribute('aria-disabled', 'true');
  fireEvent.change(select, { target: { value: '4' } });
  expect(select).toHaveValue('2');
  expect(onChange).toHaveBeenCalledTimes(1);
});
