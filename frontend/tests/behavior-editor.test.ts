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
import type { Graph } from '../src/model/types';

vi.mock('../src/behaviors/feature', () => ({ behaviorsEnabled: true }));

function example() {
  const graph = createBehaviorDemo('behaviors-editor');
  const { definitions } = getBehaviorLibrary(graph);
  const [source, otherSource, target, otherTarget] = graph.nodes.map(({ id }) => id);
  const bound = bindBehavior(graph, source, definitions[0].id);
  return { bound, source, otherSource, target, otherTarget, definition: definitions[0] };
}

const state = useEditor.getState;
const title = (id: string) => state().graph!.nodes.find((node) => node.id === id)!.title;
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
        previousName: 'Mål A',
        proposedName: 'Kvalitetskontroll',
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
        { outcome: 'rejected', proposedName: nextName.trim() },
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
