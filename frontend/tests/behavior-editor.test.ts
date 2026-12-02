import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBehaviorDemo } from '../src/behaviors/demo';
import {
  bindBehavior,
  getBehaviorLibrary,
  isBehaviorCompatible,
  saveBehaviorDefinition,
  setBehaviorLibrary,
  updateBehaviorBinding,
  type BehaviorDefinition,
} from '../src/behaviors/document';
import { newEdge, type Graph } from '../src/model/types';
import { validateGraph } from '../src/model/validation';
import { captureSimulationBehaviors } from '../src/simulation/behaviors';
import { useEditor } from '../src/state/editor';
import { WorkspaceDatabase } from '../src/storage/database';
import { Repository } from '../src/storage/repository';
import { allowReviewedBehaviorSource } from '../src/behaviors/interaction';
import {
  canRunBehavior,
  captureBehaviorAuthority,
  revokeBehaviorSource,
} from '../src/behaviors/trust';
import { collaborationPermissions, type SharedRole } from '../src/collaboration/access';

vi.mock('../src/behaviors/feature', () => ({ behaviorsEnabled: true }));

function example() {
  const graph = createBehaviorDemo('behaviors-editor');
  const { definitions } = getBehaviorLibrary(graph);
  const [source, otherSource, target, otherTarget] = graph.nodes.map(({ id }) => id);
  const bound = bindBehavior(graph, source, definitions[0].id);
  return { bound, source, otherSource, target, otherTarget, definition: definitions[0] };
}

function attachV2(graph: Graph, nodeId: string, source: string) {
  const library = getBehaviorLibrary(graph);
  const definition: BehaviorDefinition = {
    id: crypto.randomUUID(),
    version: 2,
    name: `Editor rule ${library.definitions.length + 1}`,
    source,
  };
  const binding = {
    id: crypto.randomUUID(),
    definitionId: definition.id,
    nodeId,
    enabled: true,
    parameters: {},
  };
  return {
    graph: setBehaviorLibrary(graph, {
      definitions: [...library.definitions, definition],
      bindings: [...library.bindings, binding],
    }),
    definition,
    binding,
  };
}

function withStatus(graph: Graph, nodeId: string, status: string): Graph {
  return {
    ...graph,
    nodes: graph.nodes.map((node) => (node.id === nodeId ? { ...node, status } : node)),
  };
}

const state = useEditor.getState;
const node = (id: string) => state().graph!.nodes.find((item) => item.id === id)!;
const title = (id: string) => node(id).title;
function openReviewed(graph: Graph) {
  state().setGraph(graph);
  for (const definition of getBehaviorLibrary(graph).definitions)
    expect(allowReviewedBehaviorSource(graph.diagram.id, definition)).toBe(true);
}
afterEach(() => state().setGraph(null));

describe('Behavior connection command', () => {
  it('allows a mixed program on an ordinary card and requires a Work card in simulator diagrams', () => {
    const { bound, source, definition } = example();
    const mixed = { ...definition, source: `${definition.source}\n\non queueChanged\nend` };
    expect(isBehaviorCompatible(bound, source, mixed)).toBe(true);

    const simulation = createBehaviorDemo('behaviors-cashier');
    expect(isBehaviorCompatible(simulation, simulation.nodes[0].id, mixed)).toBe(false);
    const work = simulation.simulation!.nodes.find(({ type }) => type === 'work')!;
    expect(isBehaviorCompatible(simulation, work.id, mixed)).toBe(true);
  });

  it('records one graph edit and restores the edge and title together without another evaluation', () => {
    const { bound, source, target } = example();
    openReviewed(bound);
    state().connect(source, target);
    expect(title(target)).toBe('Kvalitetskontroll');
    expect(state().graph!.edges).toHaveLength(1);
    expect(state().history).toHaveLength(1);
    expect(state().behaviorTrace).toMatchObject([
      {
        definitionName: 'Namnge nästa nod',
        line: 4,
        field: 'title',
        previousValue: 'Mål A',
        proposedValue: 'Kvalitetskontroll',
        outcome: 'renamed',
      },
    ]);

    const edgeId = state().graph!.edges[0].id;
    state().undo();
    expect(title(target)).toBe('Mål A');
    expect(state().graph!.edges).toHaveLength(0);
    state().redo();
    expect(title(target)).toBe('Kvalitetskontroll');
    expect(state().graph!.edges[0].id).toBe(edgeId);
    expect(state().behaviorTrace).toHaveLength(1);
  });

  it('uses independent parameters for separate source nodes and ignores a disabled binding', () => {
    const { bound, source, otherSource, target, otherTarget, definition } = example();
    const attached = bindBehavior(bound, otherSource, definition.id);
    const [first, second] = getBehaviorLibrary(attached).bindings;
    const configured = updateBehaviorBinding(attached, second.id, {
      parameters: { nextName: 'Packing' },
    });
    openReviewed(configured);
    state().connect(source, target);
    state().connect(otherSource, otherTarget);
    expect([title(target), title(otherTarget)]).toEqual(['Kvalitetskontroll', 'Packing']);

    openReviewed(updateBehaviorBinding(configured, first.id, { enabled: false }));
    state().connect(source, target);
    expect(title(target)).toBe('Mål A');
    expect(state().behaviorTrace).toHaveLength(0);
  });

  it.each([' ', 'x'.repeat(1001)])(
    'keeps the edge when the proposed title is invalid',
    (nextName) => {
      const { bound, source, target } = example();
      const [binding] = getBehaviorLibrary(bound).bindings;
      openReviewed(updateBehaviorBinding(bound, binding.id, { parameters: { nextName } }));
      state().connect(source, target);
      expect(title(target)).toBe('Mål A');
      expect(state().graph!.edges).toHaveLength(1);
      expect(state().behaviorTrace).toMatchObject([
        { outcome: 'rejected', proposedValue: nextName.trim() },
      ]);
      validateGraph(state().graph!);
    },
  );

  it('keeps the original title for conflicting proposals, and skips existing connections', () => {
    const { bound, source, target, definition } = example();
    const second: BehaviorDefinition = {
      ...definition,
      id: crypto.randomUUID(),
      name: 'Secondary rename',
    };
    const attached = bindBehavior(saveBehaviorDefinition(bound, second), source, second.id);
    const binding = getBehaviorLibrary(attached).bindings[1];
    openReviewed(
      updateBehaviorBinding(attached, binding.id, { parameters: { nextName: 'Packing' } }),
    );
    state().connect(source, target, 'out', 'in');
    expect(title(target)).toBe('Mål A');
    expect(state().graph!.edges).toHaveLength(1);
    expect(state().behaviorTrace.map(({ outcome }) => outcome)).toEqual(['rejected', 'rejected']);
    state().connect(source, target);
    expect(state().behaviorTrace).toHaveLength(2);
  });

  it('keeps same-name changes out of the node delta and does not run again on reconnect or open', () => {
    const { bound, source, target, otherTarget } = example();
    const [binding] = getBehaviorLibrary(bound).bindings;
    openReviewed(updateBehaviorBinding(bound, binding.id, { parameters: { nextName: 'Mål A' } }));
    state().connect(source, target);
    expect(state().history[0].nodes).toEqual([]);
    expect(state().behaviorTrace).toMatchObject([{ outcome: 'unchanged' }]);
    state().updateEdge(state().graph!.edges[0].id, { targetNodeId: otherTarget });
    expect(title(otherTarget)).toBe('Mål B');
    expect(state().behaviorTrace).toHaveLength(1);
    state().setGraph(state().graph);
    expect(state().behaviorTrace).toEqual([]);
    expect(title(otherTarget)).toBe('Mål B');
  });

  it('persists edge and title, and remaps stable IDs on import without running handlers', async () => {
    const db = new WorkspaceDatabase(`behavior-${crypto.randomUUID()}`);
    try {
      await db.initialize();
      const repository = new Repository(db);
      const { bound, source, target } = example();
      openReviewed(await repository.importGraph(bound));
      state().connect(source, target);
      const first = await repository.saveGraph(state().graph!, state().graph!.diagram.version);
      expect(first.nodes.find(({ id }) => id === target)!.title).toBe('Kvalitetskontroll');
      expect(first.edges[0]).toMatchObject({ sourceNodeId: source, targetNodeId: target });
      const imported = await repository.importGraph({
        ...first,
        nodes: first.nodes.map((node) =>
          node.id === target ? { ...node, title: 'Original on import' } : node,
        ),
      });
      expect(imported.nodes.find(({ title }) => title === 'Original on import')!.id).not.toBe(
        target,
      );
      expect(getBehaviorLibrary(imported).bindings[0].nodeId).toBe(imported.edges[0].sourceNodeId);

      const demo = createBehaviorDemo('behaviors-cashier');
      await repository.importGraph(demo);
      const copy = await repository.importGraph(demo);
      const [threshold, reserve] = getBehaviorLibrary(copy).bindings;
      expect(threshold.nodeId).not.toBe(getBehaviorLibrary(demo).bindings[0].nodeId);
      expect(threshold.parameters.receiver).toBe(threshold.nodeId);
      expect(reserve.parameters.staffing).toBe('staff');
    } finally {
      await db.delete();
    }
  });

  it('keeps imported bindings enabled and requires approval again after reopening', () => {
    const { bound, source, target, otherTarget, definition } = example();
    const diagramId = bound.diagram.id;
    state().setGraph(bound);
    expect(getBehaviorLibrary(state().graph!).bindings[0].enabled).toBe(true);
    state().connect(source, target);
    expect(title(target)).toBe('Mål A');
    expect(state().behaviorTrace).toEqual([]);
    state().undo();
    expect(allowReviewedBehaviorSource(diagramId, definition)).toBe(true);
    state().connect(source, target);
    expect(title(target)).toBe('Kvalitetskontroll');
    state().setGraph(state().graph);
    state().connect(source, otherTarget);
    expect(title(otherTarget)).toBe('Mål B');
    expect(state().behaviorTrace).toEqual([]);
  });

  it('requires review after source changes and revokes permits independently from document history', () => {
    const { bound, definition } = example();
    const diagramId = bound.diagram.id;
    openReviewed(bound);
    const permit = captureBehaviorAuthority(diagramId, [definition]);
    expect(permit?.()).toBe(true);
    state().command('Change Behavior source', (graph) =>
      saveBehaviorDefinition(graph, {
        ...definition,
        source: definition.source.replace('Kvalitetskontroll', 'Ny kontroll'),
      }),
    );
    state().undo();
    expect(canRunBehavior(diagramId, definition)).toBe(false);
    expect(permit?.()).toBe(true);
    revokeBehaviorSource(diagramId, definition.id);
    expect(permit?.()).toBe(false);
    expect(allowReviewedBehaviorSource(diagramId, definition)).toBe(true);
    expect(permit?.()).toBe(false);
  });

  it('distinguishes an in-memory duplicate from a portable clipboard payload', () => {
    const { bound, source, definition } = example();
    openReviewed(bound);
    state().select([source]);
    const clip = state().copy()!;
    state().paste(clip);
    expect(canRunBehavior(bound.diagram.id, definition)).toBe(true);

    state().paste(structuredClone(clip));
    expect(getBehaviorLibrary(state().graph!).bindings).toHaveLength(3);
    expect(canRunBehavior(bound.diagram.id, definition)).toBe(false);
  });

  it.each<SharedRole>(['owner', 'editor', 'viewer'])(
    'does not carry source approval into or out of a live %s session',
    (role) => {
      const { bound, source, target, definition } = example();
      const diagramId = bound.diagram.id;
      openReviewed(bound);
      const permit = captureBehaviorAuthority(diagramId, [definition]);
      const leave = collaborationPermissions.bind(diagramId, {
        role,
        check() {},
        hasSharedChanges: () => true,
      });
      try {
        expect(permit?.()).toBe(false);
        expect(allowReviewedBehaviorSource(diagramId, definition)).toBe(false);
        state().connect(source, target);
        expect(title(target)).toBe('Mål A');
        expect(state().behaviorTrace).toEqual([]);
        expect(state().graph!.edges).toHaveLength(role === 'viewer' ? 0 : 1);
      } finally {
        leave();
      }
      expect(canRunBehavior(diagramId, definition)).toBe(false);
    },
  );

  it('removes bindings for a deleted simulator node through the graph API and retains unrelated imported data', async () => {
    const db = new WorkspaceDatabase(`behavior-${crypto.randomUUID()}`);
    try {
      await db.initialize();
      const repository = new Repository(db);
      const demo = createBehaviorDemo('behaviors-cashier');
      const library = getBehaviorLibrary(demo);
      const workId = library.bindings[0].nodeId;
      const importedOrphan = {
        ...library.bindings[0],
        id: crypto.randomUUID(),
        nodeId: crypto.randomUUID(),
        enabled: false,
      };
      const stored = await repository.importGraph(
        setBehaviorLibrary(demo, {
          ...library,
          bindings: [...library.bindings, importedOrphan],
        }),
      );

      await repository.request(`/api/v1/nodes/${workId}`, 'DELETE');

      const after = await repository.getGraph(stored.diagram.id);
      expect(after.nodes.some(({ id }) => id === workId)).toBe(false);
      expect(getBehaviorLibrary(after)).toEqual({
        definitions: library.definitions,
        bindings: [importedOrphan],
      });
      expect(captureSimulationBehaviors(after)).toBeUndefined();
    } finally {
      await db.delete();
    }
  });
});

describe('v2 editor connection actions', () => {
  it('records a v1 rename and v2 status in the same graph edit, with stable trace and undo', () => {
    const { bound, source, target, definition: legacy } = example();
    const status = attachV2(
      withStatus(bound, target, 'planned'),
      source,
      'on connectionAdded\n  set status of event.target to "in-progress"\nend',
    );
    openReviewed(status.graph);
    state().connect(source, target);
    const [edge] = state().graph!.edges;
    const [change] = state().history;
    expect(state().history).toHaveLength(1);
    expect(change.edges).toHaveLength(1);
    expect(change.nodes).toHaveLength(1);
    expect(node(target)).toMatchObject({ title: 'Kvalitetskontroll', status: 'in-progress' });
    const trace = state().behaviorTrace;
    expect(trace).toMatchObject([
      {
        id: `${edge.id}:0`,
        edgeId: edge.id,
        definitionId: legacy.id,
        sourceNodeId: source,
        targetNodeId: target,
        field: 'title',
        previousValue: 'Mål A',
        proposedValue: 'Kvalitetskontroll',
        outcome: 'renamed',
      },
      {
        id: `${edge.id}:1`,
        edgeId: edge.id,
        bindingId: status.binding.id,
        definitionId: status.definition.id,
        sourceNodeId: source,
        targetNodeId: target,
        field: 'status',
        previousValue: 'planned',
        proposedValue: 'in-progress',
        line: 2,
        column: 3,
        outcome: 'status-updated',
      },
    ]);
    validateGraph(state().graph!);

    state().undo();
    expect(state().graph!.edges).toEqual([]);
    expect(node(target)).toMatchObject({ title: 'Mål A', status: 'planned' });
    state().redo();
    expect(state().graph!.edges[0].id).toBe(edge.id);
    expect(node(target)).toMatchObject({ title: 'Kvalitetskontroll', status: 'in-progress' });
    expect(state().behaviorTrace).toEqual(trace);
  });

  it.each([
    { title: ['First review', 'Second review'], status: ['blocked', 'blocked'], field: 'title' },
    { title: ['First review', 'First review'], status: ['blocked', 'done'], field: 'status' },
  ] as const)(
    'rejects conflicting $field proposals in binding order while accepting the other field',
    ({ title: titles, status: statuses, field }) => {
      const fixture = createBehaviorDemo('behaviors-editor');
      const [source, , target] = fixture.nodes;
      const initial = withStatus(fixture, target.id, 'planned');
      const code = (index: number) => `on connectionAdded
  rename event.target to "${titles[index]}"
  set status of event.target to "${statuses[index]}"
end`;
      const first = attachV2(initial, source.id, code(0));
      const second = attachV2(first.graph, source.id, code(1));
      openReviewed(second.graph);
      state().connect(source.id, target.id);
      expect(node(target.id)).toMatchObject({
        title: field === 'title' ? target.title : titles[0],
        status: field === 'status' ? 'planned' : statuses[0],
      });
      expect(state().behaviorTrace.map((row) => [row.bindingId, row.field, row.outcome])).toEqual([
        [first.binding.id, 'title', field === 'title' ? 'rejected' : 'renamed'],
        [first.binding.id, 'status', field === 'status' ? 'rejected' : 'status-updated'],
        [second.binding.id, 'title', field === 'title' ? 'rejected' : 'renamed'],
        [second.binding.id, 'status', field === 'status' ? 'rejected' : 'status-updated'],
      ]);
      expect(state().history).toHaveLength(1);
      expect(state().graph!.edges).toHaveLength(1);
    },
  );

  it('keeps a legacy custom status when the rule proposes an unsupported status or another node', () => {
    const { bound, source, target } = example();
    const reviewed = attachV2(
      withStatus(bound, target, 'Awaiting inspection'),
      source,
      `on connectionAdded
  set status of event.target to "queueing"
  set status of event.source to "done"
end`,
    );
    openReviewed(reviewed.graph);
    state().connect(source, target);
    expect(node(target)).toMatchObject({
      title: 'Kvalitetskontroll',
      status: 'Awaiting inspection',
    });
    expect(node(source).status).toBeUndefined();
    expect(state().graph!.edges).toHaveLength(1);
    expect(state().behaviorTrace).toMatchObject([
      { field: 'title', outcome: 'renamed' },
      {
        field: 'status',
        previousValue: 'Awaiting inspection',
        proposedValue: 'queueing',
        outcome: 'rejected',
      },
      {
        field: 'status',
        previousValue: 'Awaiting inspection',
        proposedValue: 'done',
        outcome: 'rejected',
      },
    ]);
    expect(state().behaviorTrace[2].message).toContain('target node');
    validateGraph(state().graph!);
  });

  it('clears status through the existing None value and treats an empty status as a no-op', () => {
    const fixture = createBehaviorDemo('behaviors-editor');
    const [source, , target, other] = fixture.nodes;
    const reviewed = attachV2(
      withStatus(fixture, target.id, 'blocked'),
      source.id,
      'on connectionAdded\n  set status of event.target to ""\nend',
    );
    openReviewed(reviewed.graph);
    state().connect(source.id, target.id);
    expect(node(target.id).status).toBe('');
    state().connect(source.id, other.id);
    expect(node(other.id).status).toBeUndefined();
    expect(state().history[1].nodes).toEqual([]);
    expect(state().behaviorTrace).toMatchObject([
      { field: 'status', previousValue: 'blocked', proposedValue: '', outcome: 'status-updated' },
      { field: 'status', previousValue: '', proposedValue: '', outcome: 'unchanged' },
    ]);
  });

  it('does not reapply v2 actions for a duplicate connection, reconnect or quick-add', () => {
    const demo = createBehaviorDemo('behaviors-editor');
    const [source, , target, other] = demo.nodes;
    const reviewed = attachV2(
      demo,
      source.id,
      'on connectionAdded\n  set status of event.target to "done"\nend',
    );
    openReviewed(reviewed.graph);
    state().connect(source.id, target.id, 'out', 'in');
    const [edge] = state().graph!.edges;
    expect(node(target.id).status).toBe('done');
    state().updateNode(target.id, { status: 'planned' });
    state().connect(source.id, target.id);
    expect(node(target.id).status).toBe('planned');
    state().updateEdge(edge.id, { targetNodeId: other.id });
    expect(node(other.id).status).toBeUndefined();
    const added = state().addConnectedNode(source.id)!;
    expect(node(added).status).toBeUndefined();
    expect(state().behaviorTrace).toHaveLength(1);
  });

  it('rejects a stale endpoint before committing an edge, proposal or undo entry', () => {
    const { bound, source } = example();
    openReviewed(bound);
    const revision = state().editRevision;
    state().connect(source, crypto.randomUUID());
    expect(state().graph).toBe(bound);
    expect(state().history).toEqual([]);
    expect(state().behaviorTrace).toEqual([]);
    expect(state().editRevision).toBe(revision);
    expect(state().commandError).toContain('same diagram');
  });

  it('publishes neither side effects nor trace when the graph validator rejects a port', () => {
    const { bound, source, target } = example();
    const withNotation: Graph = {
      ...bound,
      nodes: bound.nodes.map((item) =>
        item.id === source || item.id === target
          ? { ...item, notation: { collection: 'uml', symbol: 'class' } }
          : item,
      ),
    };
    const reviewed = attachV2(
      withNotation,
      source,
      'on connectionAdded\n  set status of event.target to "done"\nend',
    );
    openReviewed(reviewed.graph);
    state().connect(source, target, 'out-port-deleted', 'in');
    expect(state().graph).toBe(reviewed.graph);
    expect(state().history).toHaveLength(0);
    expect(state().behaviorTrace).toHaveLength(0);
    expect(state().commandError).toContain('port does not exist');
  });

  it('keeps repository edge creation, batch and replacement outside the manual trigger', async () => {
    const db = new WorkspaceDatabase(`behavior-edge-policy-${crypto.randomUUID()}`);
    try {
      await db.initialize();
      const repository = new Repository(db);
      const demo = createBehaviorDemo('behaviors-editor');
      const [source, , first, second] = demo.nodes;
      const reviewed = attachV2(
        demo,
        source.id,
        `on connectionAdded
  rename event.target to "Script fired"
  set status of event.target to "done"
end`,
      );
      const saved = await repository.importGraph(reviewed.graph);
      openReviewed(saved);
      const path = `/diagrams/${saved.diagram.id}`;
      await repository.request(`${path}/edges`, 'POST', {
        sourceNodeId: source.id,
        targetNodeId: first.id,
      });
      await repository.request(`${path}/bulk`, 'POST', {
        edges: [{ sourceNodeId: source.id, targetNodeId: second.id }],
      });
      const current = await repository.getGraph(saved.diagram.id);
      await repository.request(`${path}/graph`, 'PUT', {
        baseVersion: current.diagram.version,
        graph: {
          ...current,
          edges: [...current.edges, newEdge(saved.diagram.id, source.id, second.id)],
        },
      });
      const final = await repository.getGraph(saved.diagram.id);
      expect(final.edges).toHaveLength(3);
      expect(final.nodes.map(({ title, status }) => [title, status])).toEqual(
        demo.nodes.map(({ title, status }) => [title, status]),
      );
      expect(state().behaviorTrace).toEqual([]);
    } finally {
      await db.delete();
    }
  });
});
