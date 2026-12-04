import { describe, expect, it } from 'vitest';
import { validateSimulationModel } from '../src/simulation/schema';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import { studioExploreReadout } from '../src/studio/StudioExploreReadout';
import { getStudioProject, validateStudioGraph } from '../src/studio/document';
import {
  createStudioExploreExample,
  studioExploreExampleNames,
  type StudioExploreExampleKind,
} from '../src/studio/explore-examples';

function example(kind: StudioExploreExampleKind) {
  const graph = createStudioExploreExample(kind);
  validateStudioGraph(graph);
  const model = graph.simulation!;
  validateSimulationModel(model);
  const project = getStudioProject(graph)!;
  const run = new StudioWorkerRun({ project, model, options: model.defaults });
  return {
    graph,
    model,
    project,
    run,
    nodeId: (alias: string) => graph.nodes.find((node) => node.externalId === alias)!.id,
    advance: (seconds: number) => run.advance(Math.round(seconds * 3000)),
    set: (label: string, value: boolean | number) =>
      run.input({
        kind: 'explore-set',
        controlId: project.exploreControls!.find((control) => control.label === label)!.id,
        value,
      }),
  };
}

describe('canonical Studio Explore examples', () => {
  it('retains authored Explore bindings to the native remapped graph', () => {
    for (const kind of ['redundancy', 'queue'] as const) {
      const { graph, model, project, run } = example(kind);
      expect(graph.diagram.name).toBe(studioExploreExampleNames[kind]);
      expect(graph.diagram.type).toBe('process-simulator');
      expect(project.scenes).toEqual([]);
      expect(model.defaults.durationSeconds).toBe(600);
      const values = run.state().explore!.values;
      for (const { id, target, input } of project.exploreControls!) {
        expect(values[id]).toBe(input.initial);
        if (target.kind === 'edge-enabled')
          expect(model.edges.some((edge) => edge.id === target.edgeId)).toBe(true);
        else
          expect(model.nodes.find((node) => node.id === target.nodeId)?.type).toBe(
            target.kind === 'source-rate' ? 'source' : 'work',
          );
      }
    }
  });

  it('uses the primary route, fails over, then fails and recovers as actual routes reopen', () => {
    const { run, nodeId, advance, set } = example('redundancy');
    const primary = nodeId('primary');
    const reserve = nodeId('reserve');
    run.play();
    advance(3.125);
    expect(run.state().model).toMatchObject({
      nodes: { [primary]: { started: 3 }, [reserve]: { started: 0 } },
      metrics: { created: 4, completed: 3, failed: 0 },
    });

    set('Primary route', false);
    advance(5.125);
    expect(run.state().model).toMatchObject({
      nodes: { [primary]: { started: 3 }, [reserve]: { started: 2 } },
      metrics: { completed: 5, failed: 0 },
    });

    set('Reserve route', false);
    advance(7.125);
    expect(run.state().model.metrics).toMatchObject({ completed: 5, failed: 2 });

    set('Reserve route', true);
    advance(9.125);
    expect(run.state().model).toMatchObject({
      nodes: { [primary]: { started: 3 }, [reserve]: { started: 4 } },
      metrics: { completed: 7, failed: 2 },
    });
  });

  it('displays the actual route when a change and traversal start on the same boundary', () => {
    const { run, project, model, advance, set } = example('redundancy');
    run.play();
    advance(0.249);
    set('Primary route', false);
    advance(0.25);
    const state = run.state();
    expect(state.explore?.changes[0]?.tick).toBe(750);
    expect(studioExploreReadout(project.exploreControls!, model, state).facts).toContainEqual({
      id: 'route',
      label: 'Last route',
      value: 'Reserve route',
    });
  });

  it('displays a traversed reserve route after its audience control is removed', () => {
    const { graph, model, project } = example('redundancy');
    const reserve = graph.edges.find(({ externalId }) => externalId === 'reserve-route')!;
    const controls = project.exploreControls!.filter(
      ({ target }) => target.kind !== 'edge-enabled' || target.edgeId !== reserve.id,
    );
    const primary = controls.find(({ label }) => label === 'Primary route')!;
    const run = new StudioWorkerRun({
      project: { ...project, exploreControls: controls },
      model,
      options: model.defaults,
    });
    run.play();
    run.advance(9_375);
    expect(studioExploreReadout(controls, model, run.state()).facts).toContainEqual({
      id: 'route',
      label: 'Last route',
      value: 'Primary route',
    });

    run.input({ kind: 'explore-set', controlId: primary.id, value: false });
    run.advance(15_375);
    const state = run.state();
    expect(state.model.metrics).toMatchObject({ completed: 5, failed: 0 });
    expect(state.model.events).toContainEqual(
      expect.objectContaining({ type: 'PARTICLE_ROUTED', edgeId: reserve.id }),
    );
    expect(studioExploreReadout(controls, model, state).facts).toContainEqual({
      id: 'route',
      label: 'Last route',
      value: 'Route arrivals → Reserve path',
    });
  });

  it('reduces actual queue pressure when staffing rises and stops new arrivals at zero load', () => {
    const { run, nodeId, advance, set } = example('queue');
    const desk = nodeId('desk');
    run.play();
    advance(9);
    const waiting = run.state().model.nodes[desk].queue.current;
    expect(waiting).toBeGreaterThan(0);

    run.pause();
    set('Staffing', 3);
    expect(run.state().model.nodes[desk]).toMatchObject({ capacity: 3, busy: 3 });
    run.play();
    advance(18);
    expect(run.state().model.nodes[desk].queue.current).toBeLessThan(waiting);

    set('Offered load', 0);
    const created = run.state().model.metrics.created;
    advance(23);
    expect(run.state().model.metrics.created).toBe(created);
  });
});
