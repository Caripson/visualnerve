import { expect, it } from 'vitest';
import { runSimulation } from '../src/simulation/engine';
import { createBasicModel } from '../src/simulation/examples';
import type { SimulationBehaviorSnapshot, SimulationModel } from '../src/simulation/types';

const source = `parameter receiver as node
property arrivals as number = 0
property delivered as boolean = false

on queueChanged
  if queue.length > queue.previousLength then
    set arrivals to arrivals + 1
    if arrivals == 1 then
      send "check" to node receiver after 1
    end if
  end if
end

on "check"
  set delivered to true
end`;

function fixture(queues: number, itemsPerQueue: number) {
  const model = createBasicModel({ particles: itemsPerQueue, processingSeconds: 2 });
  model.defaults = { durationSeconds: itemsPerQueue * 2 + 5, seed: 42 };
  const bindings: SimulationBehaviorSnapshot['bindings'] = [];
  for (let index = 0; index < queues; index++) {
    const nodeId = index === 0 ? 'work' : `work-${index}`;
    if (index > 0) {
      const sourceId = `source-${index}`;
      model.nodes.push(
        {
          id: sourceId,
          name: sourceId,
          type: 'source',
          source: { particleTypeId: 'work-item', burst: itemsPerQueue, maxCount: itemsPerQueue },
        },
        { id: nodeId, name: nodeId, type: 'work', work: { capacity: 1, processingSeconds: 2 } },
      );
      model.edges.push(
        { id: `input-${index}`, sourceNodeId: sourceId, targetNodeId: nodeId },
        { id: `output-${index}`, sourceNodeId: nodeId, targetNodeId: 'outcome' },
      );
    }
    bindings.push({
      id: `check-${index}`,
      definitionId: 'counter',
      nodeId,
      parameters: { receiver: nodeId },
    });
  }
  const behaviors: SimulationBehaviorSnapshot = {
    definitions: [{ id: 'counter', name: 'Queue counter', version: 2, source }],
    bindings,
  };
  return { model, behaviors };
}

function measure(model: SimulationModel, behaviors?: SimulationBehaviorSnapshot) {
  const run = () => runSimulation(model, { seed: 42, ...(behaviors ? { behaviors } : {}) });
  const warm = run();
  const times = [];
  for (let iteration = 0; iteration < 3; iteration++) {
    const started = performance.now();
    const measured = run();
    times.push(performance.now() - started);
    expect(measured).toEqual(warm);
  }
  const bytes = new TextEncoder();
  return {
    result: warm,
    context: {
      inputBytes: bytes.encode(JSON.stringify({ model, behaviors })).length,
      resultBytes: bytes.encode(JSON.stringify(warm)).length,
      retainedEvents: warm.events.length,
      retainedBehaviorRows: warm.behaviorTrace?.length ?? 0,
      medianMs: Math.round([...times].sort((a, b) => a - b)[1]),
    },
  };
}

it.each([
  ['ordinary', 2, 17],
  ['large', 40, 100],
] as const)(
  'reports seeded %s Behavior costs and preserves the business flow',
  (name, queues, itemsPerQueue) => {
    const { model, behaviors } = fixture(queues, itemsPerQueue);
    const baseline = measure(model);
    const scripted = measure(model, behaviors);
    expect(scripted.result.metrics).toEqual(baseline.result.metrics);
    expect(scripted.result.metrics.completed).toBe(queues * itemsPerQueue);
    expect(scripted.result.events).toEqual(baseline.result.events);
    expect(scripted.result.finalCapacities).toEqual(baseline.result.finalCapacities);
    expect(scripted.context.retainedBehaviorRows).toBeGreaterThan(0);
    console.info(
      JSON.stringify({
        benchmark: 'simulation-behavior-v2',
        name,
        seed: 42,
        queues,
        items: queues * itemsPerQueue,
        baseline: baseline.context,
        behaviors: scripted.context,
      }),
    );
  },
);
