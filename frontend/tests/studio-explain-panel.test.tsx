import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import { blankGraph, newEdge, newNode } from '../src/model/types';
import type { StoryboardView } from '../src/presentation/storyboard';
import { createBasicModel } from '../src/simulation/examples';
import type { StudioExplainStep, StudioMarker } from '../src/studio/document';
import { StudioExplainPanel } from '../src/studio/StudioExplainPanel';

const graph = blankGraph('Explain workshop');
const intake = newNode(graph.diagram.id, { title: 'Intake' });
const cash = newNode(graph.diagram.id, { title: 'Cash desk' });
const link = newEdge(graph.diagram.id, intake.id, cash.id, { label: 'Handoff' });
graph.nodes.push(intake, cash);
graph.edges.push(link);
graph.simulation = createBasicModel();
graph.simulation.scenarios.push({ id: 'rush', name: 'Rush hour', overrides: {} });

const marker: StudioMarker = { id: 'queue', name: 'Queue start', sceneId: 'checkout', frame: 9 };
const view: StoryboardView = { mode: '2d', viewport: { x: 41, y: -3, zoom: 1.2 } };

function step(id: string, title: string): StudioExplainStep {
  return { id, title, instruction: '', nodeIds: [], edgeIds: [], pauseForExperiment: false };
}

it('authors, previews, moves and removes ordered steps with a saved Score reset', async () => {
  const saved = vi.fn();
  const moved = vi.fn();
  const removed = vi.fn();
  const preview = vi.fn();
  function Demo() {
    const [steps, setSteps] = useState([step('first', 'Opening'), step('second', 'Observe')]);
    return (
      <StudioExplainPanel
        graph={graph}
        steps={steps}
        markers={[marker]}
        getView={() => view}
        onEdit={(edit) => {
          if (edit.kind === 'save') {
            saved(edit.step);
            setSteps((steps) => [...steps.filter(({ id }) => id !== edit.step.id), edit.step]);
          } else if (edit.kind === 'move') {
            moved(edit);
            setSteps((steps) => {
              const from = steps.findIndex(({ id }) => id === edit.stepId);
              const to = steps.findIndex(({ id }) => id === edit.neighborId);
              const next = [...steps];
              [next[from], next[to]] = [next[to], next[from]];
              return next;
            });
          } else {
            removed(edit.step);
            setSteps((steps) => steps.filter(({ id }) => id !== edit.step.id));
          }
        }}
        onPreview={preview}
      />
    );
  }
  render(<Demo />);
  const picker = screen.getByRole('combobox', { name: 'Explain step' });
  fireEvent.click(screen.getByRole('button', { name: 'Add step' }));
  const name = screen.getByLabelText('Step title');
  expect(name).toHaveFocus();
  fireEvent.change(name, { target: { value: '  Experiment  ' } });
  fireEvent.change(screen.getByLabelText('Instructions'), {
    target: { value: 'Inspect service.' },
  });
  fireEvent.click(screen.getByText(/^Chart objects/));
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search Chart nodes' }), {
    target: { value: 'cash' },
  });
  expect(screen.queryByRole('checkbox', { name: 'Intake' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Cash desk' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Handoff · Intake → Cash desk' }));
  const capture = screen.getByRole('button', { name: 'Capture Chart view' });
  expect(capture).toHaveAttribute('title', 'Capture Chart view');
  expect(capture).toHaveTextContent(/^$/);
  expect(capture.querySelector('svg[aria-hidden="true"]')).toBeInTheDocument();
  fireEvent.click(capture);
  expect(await screen.findByText('Saved 2D Chart view')).toBeVisible();
  fireEvent.change(screen.getByRole('combobox', { name: 'Score marker' }), {
    target: { value: marker.id },
  });
  fireEvent.change(screen.getByRole('combobox', { name: 'Score transition' }), {
    target: { value: 'reset' },
  });
  fireEvent.change(screen.getByRole('combobox', { name: 'Simulation scenario' }), {
    target: { value: 'rush' },
  });
  fireEvent.click(screen.getByRole('checkbox', { name: 'Pause for experiment' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save step' }));
  await waitFor(() => expect(picker).toHaveFocus());
  const id = (saved.mock.calls[0][0] as StudioExplainStep).id;
  expect(id).toMatch(/^[a-f\d-]{36}$/);
  expect(saved).toHaveBeenCalledExactlyOnceWith({
    id,
    title: 'Experiment',
    instruction: 'Inspect service.',
    nodeIds: [cash.id],
    edgeIds: [link.id],
    exploreControlIds: [],
    view,
    score: { markerId: marker.id, mode: 'reset', scenarioId: 'rush' },
    pauseForExperiment: true,
  });

  fireEvent.click(screen.getByRole('button', { name: 'Preview saved step' }));
  expect(preview).toHaveBeenCalledExactlyOnceWith(id);
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Move step earlier' })).toBeEnabled(),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Move step earlier' }));
  expect(moved).toHaveBeenCalledExactlyOnceWith({
    kind: 'move',
    stepId: id,
    neighborId: 'second',
    direction: -1,
  });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Remove step' })).toBeEnabled());
  expect(
    within(picker)
      .getAllByRole('option')
      .map((option) => option.textContent),
  ).toEqual(['Opening', 'Experiment', 'Observe']);
  fireEvent.click(screen.getByRole('button', { name: 'Remove step' }));
  expect(removed).not.toHaveBeenCalled();
  const confirmation = within(screen.getByRole('group', { name: 'Remove Explain step' }));
  expect(confirmation.getByRole('button', { name: 'Cancel' })).toHaveFocus();
  fireEvent.click(confirmation.getByRole('button', { name: 'Confirm step removal' }));
  await waitFor(() => expect(picker).toHaveFocus());
  expect(removed).toHaveBeenCalledExactlyOnceWith(saved.mock.calls[0][0]);
  expect(within(picker).queryByRole('option', { name: 'Experiment' })).not.toBeInTheDocument();
});

it('discards an asynchronous Chart view when its saved step has been replaced', async () => {
  let resolve: (value: StoryboardView) => void = () => {};
  const pending = new Promise<StoryboardView>((accept) => {
    resolve = accept;
  });
  const props = {
    graph,
    getView: vi.fn(() => pending),
    onEdit: vi.fn(),
  };
  const { rerender } = render(<StudioExplainPanel {...props} steps={[step('first', 'Opening')]} />);
  fireEvent.click(screen.getByRole('button', { name: 'Capture Chart view' }));
  expect(props.getView).toHaveBeenCalledOnce();
  rerender(<StudioExplainPanel {...props} steps={[step('other', 'Replacement')]} />);
  await act(async () => {
    resolve(view);
  });
  expect(screen.getByLabelText('Step title')).toHaveValue('Replacement');
  expect(screen.queryByText('Saved 2D Chart view')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Save step' })).toBeDisabled();
  expect(props.onEdit).not.toHaveBeenCalled();
});

it('shows missing references and clears a reset scenario while preserving the original step identity', async () => {
  const onEdit = vi.fn();
  const existing: StudioExplainStep = {
    ...step('saved', 'Repair'),
    nodeIds: [intake.id, 'missing-node'],
    edgeIds: ['missing-link'],
    view,
    score: { markerId: marker.id, mode: 'reset', scenarioId: 'missing-scenario' },
  };
  render(
    <StudioExplainPanel
      graph={graph}
      steps={[existing]}
      markers={[marker]}
      onEdit={onEdit}
      selection={{ nodeIds: [cash.id], edgeIds: [link.id] }}
    />,
  );
  const missing = within(screen.getByRole('group', { name: 'Missing Chart references' }));
  expect(missing.getByText('Missing node missing-node')).toBeVisible();
  expect(missing.getByText('Missing link missing-link')).toBeVisible();
  expect(
    screen.getByRole('option', { name: 'Missing scenario · missing-scenario' }),
  ).toBeDisabled();
  for (const kind of ['node', 'link']) {
    const remove = missing.getByRole('button', { name: `Remove missing ${kind} missing-${kind}` });
    expect(remove).toHaveAttribute('title', `Remove missing ${kind}`);
    expect(remove).toHaveTextContent(/^$/);
    expect(remove.querySelector('svg[aria-hidden="true"]')).toBeInTheDocument();
    fireEvent.click(remove);
  }
  fireEvent.click(screen.getByText(/^Chart objects/));
  fireEvent.click(screen.getByRole('button', { name: 'Use Chart selection' }));
  const clearView = screen.getByRole('button', { name: 'Clear Chart view' });
  expect(clearView).toHaveAttribute('title', 'Clear Chart view');
  expect(clearView).toHaveTextContent(/^$/);
  expect(clearView.querySelector('svg[aria-hidden="true"]')).toBeInTheDocument();
  fireEvent.click(clearView);
  fireEvent.change(screen.getByRole('combobox', { name: 'Score transition' }), {
    target: { value: 'continue' },
  });
  expect(screen.queryByRole('combobox', { name: 'Simulation scenario' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Save step' }));
  await waitFor(() =>
    expect(onEdit).toHaveBeenCalledExactlyOnceWith({
      kind: 'save',
      original: existing,
      step: {
        id: 'saved',
        title: 'Repair',
        instruction: '',
        nodeIds: [cash.id],
        edgeIds: [link.id],
        score: { markerId: marker.id, mode: 'continue' },
        pauseForExperiment: false,
      },
    }),
  );
});

it('saves each physics reset choice independently of the simulation scenario', async () => {
  const saved = vi.fn();
  const physics = { id: crypto.randomUUID(), name: 'Light ball only', initialBodyIds: [] };
  function Demo() {
    const [existing, setExisting] = useState<StudioExplainStep>({
      ...step('saved', 'Compare'),
      score: { markerId: marker.id, mode: 'reset' },
    });
    return (
      <StudioExplainPanel
        graph={graph}
        steps={[existing]}
        markers={[marker]}
        physicsScenarios={[physics]}
        onEdit={(edit) => {
          if (edit.kind !== 'save') return;
          saved(edit.step.score);
          setExisting(edit.step);
        }}
      />
    );
  }
  render(<Demo />);
  const physicsPicker = screen.getByRole('combobox', { name: 'Physics scenario' });
  const modelPicker = screen.getByRole('combobox', { name: 'Simulation scenario' });
  const save = screen.getByRole('button', { name: 'Save step' });
  const reset = { markerId: marker.id, mode: 'reset', scenarioId: 'rush' };

  expect(physicsPicker).toHaveDisplayValue('Use playback selection');
  fireEvent.change(physicsPicker, { target: { value: physics.id } });
  fireEvent.change(modelPicker, { target: { value: 'rush' } });
  fireEvent.click(save);
  await waitFor(() => expect(save).toBeDisabled());
  expect(saved).toHaveBeenLastCalledWith({ ...reset, physicsScenarioId: physics.id });

  fireEvent.change(physicsPicker, { target: { value: 'all' } });
  fireEvent.click(save);
  await waitFor(() => expect(save).toBeDisabled());
  expect(saved).toHaveBeenLastCalledWith({ ...reset, physicsScenarioId: null });
  expect(physicsPicker).toHaveDisplayValue('All bodies');
  expect(modelPicker).toHaveDisplayValue('Rush hour');

  fireEvent.change(physicsPicker, { target: { value: '' } });
  fireEvent.click(save);
  await waitFor(() => expect(save).toBeDisabled());
  expect(saved).toHaveBeenLastCalledWith(reset);

  fireEvent.change(physicsPicker, { target: { value: physics.id } });
  fireEvent.change(screen.getByRole('combobox', { name: 'Score transition' }), {
    target: { value: 'continue' },
  });
  expect(physicsPicker).not.toBeInTheDocument();
  fireEvent.click(save);
  await waitFor(() => expect(save).toBeDisabled());
  expect(saved).toHaveBeenLastCalledWith({ markerId: marker.id, mode: 'continue' });
});
