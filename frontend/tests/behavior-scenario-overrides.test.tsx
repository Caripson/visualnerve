import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { createBehaviorDemo } from '../src/behaviors/demo';
import {
  getBehaviorLibrary,
  pruneBehaviorBindings,
  remapBehaviorScenarioOverrides,
  removeBehaviorBinding,
} from '../src/behaviors/document';
import { BehaviorScenarioOverrides } from '../src/simulation/BehaviorScenarioOverrides';
import { assertSimulationModel, resolveScenario } from '../src/simulation/schema';
import type { ScenarioOverrides } from '../src/simulation/types';

function cashier() {
  const graph = createBehaviorDemo('behaviors-cashier');
  const { definitions, bindings } = getBehaviorLibrary(graph);
  return { graph, definitions, bindings, threshold: bindings[0] };
}

it('edits typed scenario parameters and participation independently of Baseline', () => {
  const { graph, threshold } = cashier();
  const change = vi.fn<(overrides: ScenarioOverrides) => void>();
  const renderScenario = (overrides: ScenarioOverrides) => (
    <BehaviorScenarioOverrides graph={graph} overrides={overrides} change={change} />
  );
  const { rerender } = render(renderScenario({}));
  const options = within(screen.getByRole('group', { name: /Kötröskel.*Kassor/ }));
  const field = options.getByRole('spinbutton', { name: 'threshold' });
  expect(field).toHaveValue(15);
  fireEvent.change(field, { target: { value: '23' } });
  fireEvent.blur(field);
  const updated = { behaviors: { [threshold.id]: { parameters: { threshold: 23 } } } };
  expect(change).toHaveBeenLastCalledWith(updated);

  rerender(renderScenario(updated));
  fireEvent.change(options.getByLabelText('Execution'), { target: { value: 'false' } });
  const disabled = {
    behaviors: { [threshold.id]: { enabled: false, parameters: { threshold: 23 } } },
  };
  expect(change).toHaveBeenLastCalledWith(disabled);
  rerender(renderScenario(disabled));
  fireEvent.click(options.getByRole('button', { name: 'Inherit threshold' }));
  expect(change).toHaveBeenLastCalledWith({ behaviors: { [threshold.id]: { enabled: false } } });
  expect(getBehaviorLibrary(graph).bindings[0]).toEqual(threshold);
});

it('validates portable structure and preserves the baseline model on scenario resolution', () => {
  const { graph, threshold } = cashier();
  const model = graph.simulation!;
  const scenario = {
    id: 'without-threshold',
    name: 'No reserve',
    overrides: { behaviors: { [threshold.id]: { enabled: false } } },
  };
  model.scenarios = [scenario];
  const baseline = structuredClone(model);
  expect(() => assertSimulationModel(model)).not.toThrow();
  expect(resolveScenario(model, scenario.id)).toEqual(baseline);
  expect(model).toEqual(baseline);
  expect(() =>
    assertSimulationModel({
      ...model,
      scenarios: [{ ...scenario, overrides: { behaviors: { [threshold.id]: { source: 'new' } } } }],
    }),
  ).toThrow('Behavior override contains an unsupported field.');
});

it('remaps references on transfer and removes overrides for a deleted binding', () => {
  const { graph, definitions, bindings, threshold } = cashier();
  const model = graph.simulation!;
  model.scenarios = [
    {
      id: 'remapped',
      name: 'Copy',
      overrides: { behaviors: { [threshold.id]: { parameters: { receiver: threshold.nodeId } } } },
    },
  ];
  const [copied] = remapBehaviorScenarioOverrides(
    model.scenarios,
    definitions,
    bindings,
    new Map([[threshold.nodeId, 'copied-work']]),
  );
  expect(copied.overrides.behaviors?.[threshold.id].parameters).toEqual({
    receiver: 'copied-work',
  });
  expect(model.scenarios[0].overrides.behaviors?.[threshold.id].parameters).toEqual({
    receiver: threshold.nodeId,
  });
  const pruned = pruneBehaviorBindings(removeBehaviorBinding(graph, threshold.id), graph);
  expect(pruned.simulation?.scenarios[0].overrides.behaviors).toBeUndefined();
  expect(getBehaviorLibrary(pruned).bindings).toEqual(bindings.slice(1));
});
