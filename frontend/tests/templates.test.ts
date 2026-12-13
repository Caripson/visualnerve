import { expect, it } from 'vitest';
import { saveAnalysisView } from '../src/analysis/views';
import { setBuildSpecification } from '../src/export/build-specification-draft';
import { instantiate, templates } from '../src/templates/templates';
import { nodeTypes } from '../src/nodes/registry';
import { getNamedAnalysisViews } from '../src/analysis/types';
import { blankGraph, emptyFilters, newEdge, newNode, nodeKinds } from '../src/model/types';
import { validateGraph } from '../src/model/validation';
import { notationTemplates } from '../src/notation/templates';
import { setPresentation } from '../src/presentation/definition';
import { setStoryboard } from '../src/presentation/storyboard';
it('provides all canonical templates, a guided empty simulator and fresh identities', () => {
  expect(templates).toHaveLength(18 + notationTemplates.length);
  for (const template of templates) {
    const first = instantiate(template.key, 'A'),
      second = instantiate(template.key, 'B');
    validateGraph(first);
    validateGraph(second);
    expect(first.format).toBe('visual-nerve');
    expect(first.diagram.id).not.toBe(second.diagram.id);
    const ids = new Set(first.nodes.map((n) => n.id));
    for (const e of first.edges) {
      expect(ids.has(e.sourceNodeId)).toBe(true);
      expect(ids.has(e.targetNodeId)).toBe(true);
    }
    for (const n of first.nodes) {
      expect(n.diagramId).toBe(first.diagram.id);
      if (n.parentId) expect(ids.has(n.parentId)).toBe(true);
      for (const id of n.ownerIds) expect(first.owners.some((o) => o.id === id)).toBe(true);
    }
  }
});
it('separates guided simulation setup from the existing bundled kiosk example', () => {
  const blank = instantiate('process-simulator-blank', 'My own process');
  const example = instantiate('process-simulator', 'Kiosk');
  expect(blank.diagram.type).toBe('process-simulator');
  expect(blank.simulation).toMatchObject({
    type: 'process-simulator',
    schemaVersion: 1,
    nodes: [],
    edges: [],
  });
  expect(example.simulation!.resources.length).toBeGreaterThan(1);
  expect(example.simulation!.scenarios.length).toBeGreaterThan(0);
});
it('retargets saved presentations and analysis views in a reusable template', () => {
  const graph = blankGraph('Store guide');
  const delivery = newNode(graph.diagram.id, { title: 'Delivery', x: 100, y: 120 });
  const storage = newNode(graph.diagram.id, { title: 'Storage', x: 310, y: 130 });
  const connection = newEdge(graph.diagram.id, delivery.id, storage.id);
  graph.nodes = [delivery, storage];
  graph.edges = [connection];
  const presentation = {
    version: 1 as const,
    nodeIds: [storage.id, delivery.id],
    secondsPerNode: 4,
    transitionMs: 200,
  };
  const scene = {
    id: crypto.randomUUID(),
    name: 'Stock arrives',
    nodeIds: [delivery.id, storage.id],
    edgeIds: [connection.id],
    narration: 'Goods arrive at the store.',
    seconds: 5,
    transitionMs: 250,
    view: {
      mode: '3d' as const,
      camera: { position: { x: 3, y: 5, z: 8 }, target: { x: 1, y: 2, z: 0 } },
    },
  };
  let source = setPresentation(graph, presentation);
  source = setStoryboard(source, { version: 1, scenes: [scene] });
  source = saveAnalysisView(source, emptyFilters, 'Warehouse');
  source = setBuildSpecification(source, {
    version: 1,
    sections: {},
    answers: { [`relation:${connection.id}`]: 'Confirm arrival' },
  });
  validateGraph(source);
  const copy = instantiate('warehouse-template', 'Copy of store guide', source);
  validateGraph(copy);
  const [deliveryCopy, storageCopy] = copy.nodes;
  expect(copy.diagram.settings.presentation).toEqual({
    ...presentation,
    nodeIds: [storageCopy.id, deliveryCopy.id],
  });
  expect(copy.diagram.settings.storyboard?.scenes).toEqual([
    {
      ...scene,
      id: expect.any(String),
      nodeIds: [deliveryCopy.id, storageCopy.id],
      edgeIds: [copy.edges[0].id],
    },
  ]);
  expect(copy.diagram.settings.storyboard?.scenes[0].id).not.toBe(scene.id);
  expect(getNamedAnalysisViews(copy).views[0].layout.map(({ id }) => id)).toEqual([
    deliveryCopy.id,
    storageCopy.id,
  ]);
  expect(copy.diagram.settings.buildSpecification?.answers).toEqual({
    [`relation:${copy.edges[0].id}`]: 'Confirm arrival',
  });
  expect(source.diagram.settings.presentation).toEqual(presentation);
});
it('registers every canonical node kind through the reusable renderer registry', () => {
  expect(Object.keys(nodeTypes)).toEqual(expect.arrayContaining([...nodeKinds]));
  expect(nodeTypes['mindmap-topic']).toBeDefined();
});
