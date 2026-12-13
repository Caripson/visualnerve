import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { sharedGraph, defaultCollaborationShareScope } from '../src/collaboration/document/scope';
import { parseCsv } from '../src/data/csv';
import { parseImport } from '../src/export/semantic';
import { historyDigest, historyJsonBytes } from '../src/history/codec';
import {
  base,
  blankGraph,
  newEdge,
  newNode,
  type Diagram,
  type Graph,
  type Owner,
} from '../src/model/types';
import { createSimulationGraph } from '../src/simulation/document';
import { createBasicModel } from '../src/simulation/examples';
import { useEditor } from '../src/state/editor';
import { WorkspaceDatabase, type WorkspaceBackup } from '../src/storage/database';
import { Repository } from '../src/storage/repository';
import { withStudioProject } from '../src/studio/authoring';
import type {
  StudioBridgeActionResult,
  StudioBridgeProjection,
} from '../src/studio/bridge-commands';
import {
  emptyStudioProject,
  getStudioProject,
  type StudioExplainStep,
  type StudioExploreControl,
  type StudioProjectExtension,
} from '../src/studio/document';
import { getStudioExplainStepMissingReferences } from '../src/studio/explain-step-authoring';
import { getStudioExploreTargetIssue } from '../src/studio/explore-controls';
import { createStudioPhysicsExample } from '../src/studio/physics-examples';
import { decodeWorkspaceTransfer, encodeWorkspaceTransfer } from '../src/studio/transfer';
import { instantiate } from '../src/templates/templates';
import fixture from './fixtures/studio/project.json?raw';
import queueFixture from './fixtures/studio/queue-score.json?raw';

vi.mock(import('../src/studio/feature'), async (load) => ({
  ...(await load()),
  studioDevEnabled: true,
}));

let db: WorkspaceDatabase;
let repo: Repository;

it('reconciles Chart node deletions in graph replacement while preserving Stage sprite links', async () => {
  const graph = JSON.parse(fixture).graph as Graph;
  const project = getStudioProject(graph)!;
  const [intake, review] = graph.nodes;
  const marker = {
    id: crypto.randomUUID(),
    sceneId: project.scenes[0].id,
    frame: 30,
    name: 'Review complete',
  };
  const binding = {
    id: crypto.randomUUID(),
    nodeId: review.id,
    trigger: 'activate' as const,
    action: { kind: 'goto' as const, markerId: marker.id },
  };
  project.chartBindings = [binding];
  project.markers = [marker];
  const saved = await repo.importGraph(withStudioProject(graph, project));
  await db.settings.put({ key: 'mcp-access', value: 'write' });
  const path = `/diagrams/${saved.diagram.id}/graph`;
  await expect(
    repo.request(path, 'PUT', {
      baseVersion: saved.diagram.version,
      graph: { ...saved, nodes: [], edges: [] },
    }),
  ).rejects.toMatchObject({ status: 422, code: 'STUDIO_CHART_NODE_IN_USE' });
  expect(await repo.getGraph(saved.diagram.id)).toEqual(saved);

  const dropped = { ...saved, nodes: [saved.nodes[0]], edges: [] };
  await expect(repo.importGraph(dropped)).rejects.toMatchObject({
    code: 'STUDIO_INVALID',
    issues: [expect.objectContaining({ path: 'diagram.settings.studio.chartBindings.0.nodeId' })],
  });
  await expect(
    repo.request(path, 'PUT', {
      baseVersion: saved.diagram.version,
      graph: dropped,
    }),
  ).rejects.toThrow('The node for "recipient" is unavailable.');
  expect(await repo.getGraph(saved.diagram.id)).toEqual(saved);

  const attachment = project.behaviorInstances!.find(
    ({ parameters }) => parameters.recipient === review.id,
  )!;
  await repo.request(`/diagrams/${saved.diagram.id}/studio/commands`, 'POST', {
    baseVersion: saved.diagram.version,
    actions: [
      {
        type: 'behavior.binding.remove',
        target: { spriteId: attachment.spriteId },
        bindingId: attachment.id,
      },
    ],
  });
  const detached = await repo.getGraph(saved.diagram.id);
  const replacement = await repo.request<Graph>(path, 'PUT', {
    baseVersion: detached.diagram.version,
    graph: { ...detached, nodes: dropped.nodes, edges: [] },
  });
  expect(replacement.diagram.version).toBe(detached.diagram.version + 1);
  expect(replacement.nodes.map(({ id }) => id)).toEqual([intake.id]);
  const { chartBindings: _, ...expected } = getStudioProject(detached)!;
  expect(getStudioProject(replacement)).toEqual(expected);
});
beforeEach(async () => {
  db = new WorkspaceDatabase(`studio-project-${crypto.randomUUID()}`);
  repo = new Repository(db);
  await db.initialize();
});
afterEach(async () => {
  useEditor.getState().setGraph(null);
  await db.delete();
});

const project = () => parseImport('json', fixture);

it('retargets a body Behavior when importing an existing Studio diagram as a copy', async () => {
  const graph = createStudioPhysicsExample('membership');
  const original = await repo.importGraph(graph);
  const copy = await repo.importGraph(graph);
  expect(copy.diagram.id).not.toBe(original.diagram.id);
  const saved = getStudioProject(await repo.getGraph(copy.diagram.id))!;
  const bodyId = saved.bodies![0].id;
  expect(bodyId).not.toBe(getStudioProject(original)!.bodies![0].id);
  expect(saved.sprites.find(({ name }) => name === 'Ball')?.bodyId).toBe(bodyId);
  expect(saved.behaviorInstances![0].parameters).toEqual({ target: bodyId });
});

it('preserves Explain selections and canonical Explore targets through import, restore and target deletion', async () => {
  const saved = await repo.importGraph(
    createSimulationGraph('Explore the queue', createBasicModel()),
  );
  const diagramId = saved.diagram.id;
  const { nodes, edges } = saved.simulation!;
  const edgeId = edges[0].id;
  const controls: StudioExploreControl[] = [
    {
      id: crypto.randomUUID(),
      label: 'Use primary connection',
      help: '',
      unit: '',
      target: { kind: 'edge-enabled', edgeId },
      input: { kind: 'boolean', initial: true },
    },
    {
      id: crypto.randomUUID(),
      label: 'Staffing',
      help: '',
      unit: 'workers',
      target: { kind: 'work-capacity', nodeId: nodes.find(({ type }) => type === 'work')!.id },
      input: { kind: 'number', initial: 1, min: 0, max: 4, step: 1 },
    },
  ];
  const step: StudioExplainStep = {
    id: crypto.randomUUID(),
    title: 'Review staffing and routes',
    instruction: '',
    nodeIds: [],
    edgeIds: [],
    pauseForExperiment: true,
    exploreControlIds: [controls[1].id, controls[0].id],
  };
  const route = `/diagrams/${diagramId}/studio`;
  const author = () =>
    repo.request<{ baseVersion: number; results: StudioBridgeActionResult[] }>(
      `${route}/commands`,
      'POST',
      {
        baseVersion: saved.diagram.version,
        actions: [
          ...controls.map((control) => ({ type: 'exploreControl.upsert', control })),
          { type: 'explainStep.upsert', step },
        ],
      },
    );
  await db.settings.put({ key: 'mcp-access', value: 'read' });
  await expect(author()).rejects.toMatchObject({ status: 403 });
  await db.settings.put({ key: 'mcp-access', value: 'write' });
  const authored = await author();
  expect((await repo.request<StudioBridgeProjection>(route)).project).toMatchObject({
    exploreControls: controls,
    explainSteps: [step],
  });
  const before = await repo.getGraph(diagramId);
  await expect(
    repo.request(`${route}/commands`, 'POST', {
      baseVersion: authored.baseVersion,
      actions: [
        { type: 'explainStep.upsert', step: { ...step, instruction: 'Changed before deletion' } },
        { type: 'exploreControl.remove', controlId: controls[0].id },
        { type: 'explainStep.remove', stepId: step.id },
      ],
    }),
  ).rejects.toMatchObject({ status: 422, code: 'STUDIO_EXPLORE_CONTROL_IN_USE' });
  expect(await repo.getGraph(diagramId)).toEqual(before);

  await repo.history.create(diagramId, {
    name: 'Before deleting a lane',
    baseVersion: authored.baseVersion,
  });
  const [copy] = await repo.restore(await db.backup(), 'merge');
  const checkCopy = (graph: Graph) => {
    const project = getStudioProject(graph)!;
    const copied = project.exploreControls!;
    expect(copied.map(({ id }) => id)).not.toEqual(controls.map(({ id }) => id));
    expect(copied.map(({ target }) => target)).not.toEqual(controls.map(({ target }) => target));
    expect(
      copied.every((control) => getStudioExploreTargetIssue(graph, control) === undefined),
    ).toBe(true);
    expect(project.explainSteps?.[0].exploreControlIds).toEqual([copied[1].id, copied[0].id]);
    return project;
  };
  const copied = checkCopy(copy);
  checkCopy(await repo.importGraph(before));
  const [snapshot] = await repo.history.list(copy.diagram.id);
  const restored = await repo.history.read(copy.diagram.id, snapshot.id);
  expect(getStudioProject(restored.graph)).toEqual(copied);

  await repo.request(`/edges/${edgeId}`, 'DELETE');
  const deleted = await repo.getGraph(diagramId);
  expect(deleted.simulation?.edges.some(({ id }) => id === edgeId)).toBe(false);
  expect(getStudioProject(deleted)?.exploreControls).toEqual(controls);
  expect(getStudioProject(deleted)?.explainSteps).toEqual([step]);
  expect(getStudioExploreTargetIssue(deleted, controls[0])).toContain('Retarget or remove');
});

it('round-trips an Explain step through authoring, cloning, history restore and Chart deletion', async () => {
  const graph = blankGraph('Explain a Chart');
  const left = newNode(graph.diagram.id, { title: 'Source' });
  const right = newNode(graph.diagram.id, { title: 'Destination' });
  const edge = newEdge(graph.diagram.id, left.id, right.id);
  graph.nodes.push(left, right);
  graph.edges.push(edge);
  const scene = { id: crypto.randomUUID(), name: 'Intro', frameCount: 60 };
  const marker = { id: crypto.randomUUID(), sceneId: scene.id, name: 'Begin', frame: 2 };
  const control: StudioExploreControl = {
    id: crypto.randomUUID(),
    label: 'Use the connection',
    help: '',
    unit: '',
    target: { kind: 'edge-enabled', edgeId: edge.id },
    input: { kind: 'boolean', initial: true },
  };
  const saved = await repo.importGraph(
    withStudioProject(graph, {
      ...emptyStudioProject(),
      scenes: [scene],
      markers: [marker],
      exploreControls: [control],
    }),
  );
  await db.settings.put({ key: 'mcp-access', value: 'write' });
  const route = `/diagrams/${saved.diagram.id}/studio`;
  const step = {
    id: crypto.randomUUID(),
    title: 'Follow the connection',
    instruction: 'Watch the relationship.',
    nodeIds: [left.id, right.id],
    edgeIds: [edge.id],
    exploreControlIds: [control.id],
    score: { markerId: marker.id, mode: 'continue' as const },
    pauseForExperiment: false,
  };
  const result = await repo.request<{ baseVersion: number; results: StudioBridgeActionResult[] }>(
    `${route}/commands`,
    'POST',
    { baseVersion: saved.diagram.version, actions: [{ type: 'explainStep.upsert', step }] },
  );
  expect(result.results).toEqual([{ type: 'explainStep.upsert', id: step.id }]);
  const input = await repo.getGraph(saved.diagram.id);
  const checkCopy = (copy: Graph) => {
    const project = getStudioProject(copy)!;
    const [cloned] = project.explainSteps!;
    expect(cloned.id).not.toBe(step.id);
    expect(cloned.nodeIds).toEqual(copy.nodes.map(({ id }) => id));
    expect(cloned.edgeIds).toEqual(copy.edges.map(({ id }) => id));
    expect(cloned.score?.markerId).toBe(project.markers![0].id);
    expect(cloned.score?.markerId).not.toBe(marker.id);
  };
  checkCopy(instantiate('explain', 'Copied Explain diagram', input));
  await repo.history.create(saved.diagram.id, {
    name: 'Before deletion',
    baseVersion: result.baseVersion,
  });
  const [copy] = await repo.restore(await db.backup(), 'merge');
  checkCopy(copy);
  const [snapshot] = await repo.history.list(copy.diagram.id);
  const snapshotGraph = (await repo.history.read(copy.diagram.id, snapshot.id)).graph;
  expect(getStudioProject(snapshotGraph)!.explainSteps).toEqual(
    getStudioProject(copy)!.explainSteps,
  );

  await repo.request(`/nodes/${left.id}`, 'DELETE');
  const deleted = await repo.getGraph(saved.diagram.id);
  expect((await repo.request<StudioBridgeProjection>(route)).project?.explainSteps).toEqual([step]);
  expect(getStudioExplainStepMissingReferences(deleted, step)).toEqual({
    nodeIds: [left.id],
    edgeIds: [edge.id],
  });

  const template = await repo.importGraph(instantiate('explain', 'Copy after deletion', deleted));
  const templateProject = getStudioProject(template)!;
  const [copiedStep] = templateProject.explainSteps!;
  const [copiedControl] = templateProject.exploreControls!;
  const copiedRight = template.nodes[0].id;
  const missing = getStudioExplainStepMissingReferences(template, copiedStep);
  expect(missing).toEqual({ nodeIds: [copiedStep.nodeIds[0]], edgeIds: copiedStep.edgeIds });
  expect(copiedStep.nodeIds[1]).toBe(copiedRight);
  expect(copiedStep.exploreControlIds).toEqual([copiedControl.id]);
  expect(copiedControl.target).toEqual({ kind: 'edge-enabled', edgeId: missing.edgeIds[0] });

  // Integration may reuse a UUID made available by deletion. An unrelated object in
  // the new chart must not take over a missing reference from the template source.
  const updated = await repo.request<Graph>(`/diagrams/${template.diagram.id}/bulk`, 'POST', {
    baseVersion: template.diagram.version,
    nodes: [{ id: left.id, title: 'Unrelated subject' }],
    edges: [{ id: edge.id, sourceNodeId: left.id, targetNodeId: copiedRight }],
  });
  expect(updated.nodes.some(({ id }) => id === left.id)).toBe(true);
  expect(updated.edges.some(({ id }) => id === edge.id)).toBe(true);
  expect(getStudioExplainStepMissingReferences(updated, copiedStep)).toEqual(missing);
});

it('keeps missing Chart references detached when importing a Studio project without ID collisions', async () => {
  const graph = blankGraph('Independent Studio import');
  const missing = newNode(graph.diagram.id, { title: 'Removed node' });
  const retained = newNode(graph.diagram.id, { title: 'Retained node' });
  const removedConnection = newEdge(graph.diagram.id, missing.id, retained.id);
  graph.nodes.push(retained);
  const control: StudioExploreControl = {
    id: crypto.randomUUID(),
    label: 'Use the removed connection',
    help: '',
    unit: '',
    target: { kind: 'edge-enabled', edgeId: removedConnection.id },
    input: { kind: 'boolean', initial: true },
  };
  const step: StudioExplainStep = {
    id: crypto.randomUUID(),
    title: 'Original Chart route',
    instruction: 'Show the route.',
    nodeIds: [missing.id, retained.id],
    edgeIds: [removedConnection.id],
    exploreControlIds: [control.id],
    pauseForExperiment: false,
  };
  const imported = await repo.importGraph(
    withStudioProject(graph, {
      ...emptyStudioProject(),
      explainSteps: [step],
      exploreControls: [control],
    }),
  );
  const project = getStudioProject(imported)!;
  const [importedStep] = project.explainSteps!;
  const [importedControl] = project.exploreControls!;
  const expectedMissing = {
    nodeIds: [importedStep.nodeIds[0]],
    edgeIds: importedStep.edgeIds,
  };
  expect(imported.diagram.id).toBe(graph.diagram.id);
  expect(importedStep.nodeIds[1]).toBe(retained.id);
  expect(importedControl.target).toEqual({
    kind: 'edge-enabled',
    edgeId: expectedMissing.edgeIds[0],
  });
  expect(getStudioExplainStepMissingReferences(imported, importedStep)).toEqual(expectedMissing);

  await db.settings.put({ key: 'mcp-access', value: 'write' });
  const updated = await repo.request<Graph>(`/diagrams/${imported.diagram.id}/bulk`, 'POST', {
    baseVersion: imported.diagram.version,
    nodes: [{ id: missing.id, title: 'Unrelated node' }],
    edges: [{ id: removedConnection.id, sourceNodeId: missing.id, targetNodeId: retained.id }],
  });
  expect(updated.nodes.some(({ id }) => id === missing.id)).toBe(true);
  expect(updated.edges.some(({ id }) => id === removedConnection.id)).toBe(true);
  expect(getStudioExplainStepMissingReferences(updated, importedStep)).toEqual(expectedMissing);
});

it('persists Stage frame changes and preserves the diagram revision when clearing an absent frame', async () => {
  await db.settings.put({ key: 'mcp-access', value: 'write' });
  const saved = await repo.importGraph(parseImport('json', queueFixture));
  expect(saved.simulation).toBeDefined();
  const path = `/diagrams/${saved.diagram.id}/studio`;
  const frame = { widthPx: 960, heightPx: 540, background: '#203040' };
  const change = (baseVersion: number, nextFrame: typeof frame | null) =>
    repo.request<{ baseVersion: number; results: StudioBridgeActionResult[] }>(
      `${path}/commands`,
      'POST',
      {
        baseVersion,
        actions: [{ type: 'stageFrame.set', frame: nextFrame }],
      },
    );
  const cleared = await change(saved.diagram.version, null);
  expect(cleared.baseVersion).toBe(saved.diagram.version);
  const changed = await change(cleared.baseVersion, frame);
  expect(changed.baseVersion).toBeGreaterThan(cleared.baseVersion);
  expect(changed.results).toEqual([{ type: 'stageFrame.set', id: saved.diagram.id }]);
  db.close();
  await db.open();
  expect((await repo.request<StudioBridgeProjection>(path)).project?.stageFrame).toEqual(frame);
  const reopened = await repo.getGraph(saved.diagram.id);
  expect(reopened.nodes).toEqual(saved.nodes);
  expect(reopened.edges).toEqual(saved.edges);
  expect(reopened.simulation).toEqual(saved.simulation);
  const removed = await change(changed.baseVersion, null);
  expect(removed.baseVersion).toBeGreaterThan(changed.baseVersion);
  expect(getStudioProject(await repo.getGraph(saved.diagram.id))).toEqual(getStudioProject(saved));
});

async function setArchivedStudio(backup: WorkspaceBackup, studio: StudioProjectExtension) {
  const [snapshot] = backup.history!.snapshots;
  const [content] = backup.history!.contents;
  content.graph.diagram.settings.studio = studio;
  content.digest = await historyDigest(content.graph);
  content.bytes = historyJsonBytes(content.graph);
  content.id = `${snapshot.diagramId}:${content.digest}`;
  snapshot.contentId = content.id;
}

it('preserves sprite identities and independent transforms through edit, undo and reopen', async () => {
  const graph = await repo.importGraph(project());
  const studio = getStudioProject(graph)!;
  const [first, second] = studio.sprites;
  expect(first.castId).toBe(second.castId);
  expect(first.nodeId).toBe(second.nodeId);
  useEditor.getState().setGraph(graph);
  useEditor.getState().command('Move sprite', (current) => ({
    ...current,
    diagram: {
      ...current.diagram,
      settings: {
        ...current.diagram.settings,
        studio: {
          ...studio,
          sprites: [{ ...first, transform: { ...first.transform, xPx: 240 } }, second],
        },
      },
    },
  }));
  const changed = useEditor.getState().graph!;
  expect(getStudioProject(changed)?.sprites).toMatchObject([
    { id: first.id, transform: { xPx: 240 } },
    second,
  ]);
  expect(getStudioProject(changed)?.spans).toEqual(studio.spans);
  expect(changed.nodes).toEqual(graph.nodes);
  useEditor.getState().undo();
  expect(getStudioProject(useEditor.getState().graph!)).toEqual(studio);
  useEditor.getState().redo();
  const saved = await repo.saveGraph(useEditor.getState().graph!, graph.diagram.version);
  db.close();
  await db.open();
  expect(getStudioProject(await repo.getGraph(saved.diagram.id))).toEqual(
    getStudioProject(changed),
  );
});

it('remaps shared references on template copy and uses the same identities in imported history', async () => {
  const source = await repo.importGraph(project());
  const studio = getStudioProject(source)!;
  const instantiated = instantiate('studio-demo', 'Copy of Studio demo', source);
  const template = getStudioProject(instantiated)!;
  expect(template.cast[0].id).not.toBe(studio.cast[0].id);
  expect(template.sprites.map(({ castId }) => castId)).toEqual([
    template.cast[0].id,
    template.cast[0].id,
  ]);
  expect(template.sprites.map(({ nodeId }) => nodeId)).toEqual([
    instantiated.nodes[0].id,
    instantiated.nodes[0].id,
  ]);

  await repo.history.create(source.diagram.id, {
    name: 'Before copy',
    baseVersion: source.diagram.version,
  });
  const [copy] = await repo.restore(await db.backup(), 'merge');
  const copied = getStudioProject(copy)!;
  const [snapshot] = await repo.history.list(copy.diagram.id);
  const archived = getStudioProject((await repo.history.read(copy.diagram.id, snapshot.id)).graph);
  expect(copy.diagram.id).not.toBe(source.diagram.id);
  expect(copied.sprites[0].id).not.toBe(studio.sprites[0].id);
  expect(archived).toEqual(copied);
  expect(copied.sprites.map(({ nodeId }) => nodeId)).toEqual([copy.nodes[0].id, copy.nodes[0].id]);
});

it('preserves one Chart binding through REST retargeting, template cloning and history restore', async () => {
  const graph = blankGraph('Signing workflow');
  const node = newNode(graph.diagram.id, { title: 'Sign' });
  graph.nodes.push(node);
  const scene = { id: crypto.randomUUID(), name: 'Signing', frameCount: 60 };
  const markers = [
    { id: crypto.randomUUID(), sceneId: scene.id, name: 'Review', frame: 9 },
    { id: crypto.randomUUID(), sceneId: scene.id, name: 'Signed', frame: 24 },
  ];
  const saved = await repo.importGraph(
    withStudioProject(graph, { ...emptyStudioProject(), scenes: [scene], markers }),
  );
  const diagramId = saved.diagram.id;
  const route = `/diagrams/${diagramId}/studio`;
  const set = (baseVersion: number, markerId: string) =>
    repo.request<{ baseVersion: number; results: StudioBridgeActionResult[] }>(
      `${route}/commands`,
      'POST',
      {
        baseVersion,
        actions: [{ type: 'chartBinding.set', nodeId: node.id, markerId }],
      },
    );

  await db.settings.put({ key: 'mcp-access', value: 'read' });
  await expect(set(saved.diagram.version, markers[0].id)).rejects.toMatchObject({ status: 403 });
  await db.settings.put({ key: 'mcp-access', value: 'write' });
  const initial = await set(saved.diagram.version, markers[0].id);
  await repo.history.create(diagramId, {
    name: 'Before retargeting',
    baseVersion: initial.baseVersion,
  });
  const changed = await set(initial.baseVersion, markers[1].id);
  expect(changed.results).toEqual(initial.results);
  const current = await repo.getGraph(diagramId);
  const [binding] = (await repo.request<StudioBridgeProjection>(route)).project!.chartBindings!;
  expect(binding).toMatchObject({
    nodeId: node.id,
    action: { markerId: markers[1].id },
    id: initial.results[0].id,
  });
  const template = instantiate('signing', 'Copy of signing workflow', current);
  const templateProject = getStudioProject(template)!;
  expect(templateProject.chartBindings).toEqual([
    {
      ...binding,
      id: expect.any(String),
      nodeId: template.nodes[0].id,
      action: { kind: 'goto', markerId: templateProject.markers![1].id },
    },
  ]);
  expect(templateProject.chartBindings![0].id).not.toBe(binding.id);

  const [copy] = await repo.restore(await db.backup(), 'merge');
  const live = getStudioProject(copy)!;
  const [snapshot] = await repo.history.list(copy.diagram.id);
  const archive = getStudioProject((await repo.history.read(copy.diagram.id, snapshot.id)).graph)!;
  expect(archive.chartBindings![0].id).toBe(live.chartBindings![0].id);
  expect(archive.chartBindings![0].nodeId).toBe(copy.nodes[0].id);
  expect(archive.chartBindings![0].action.markerId).toBe(live.markers![0].id);
  expect(live.chartBindings![0].action.markerId).toBe(live.markers![1].id);

  await repo.request(`${route}/commands`, 'POST', {
    baseVersion: changed.baseVersion,
    actions: [{ type: 'chartBinding.remove', nodeId: node.id }],
  });
  await repo.request(`/nodes/${node.id}`, 'DELETE');
  const after = await repo.getGraph(diagramId);
  expect(after.nodes).toEqual([]);
  expect(getStudioProject(after)?.chartBindings).toBeUndefined();
});

it('preserves Studio across older API edits and rejects detached or unwrapped transfers', async () => {
  const graph = await repo.importGraph(project());
  const id = graph.diagram.id;
  const patched = await repo.request<Diagram>(`/diagrams/${id}`, 'PATCH', {
    version: graph.diagram.version,
    settings: { grid: false },
  });
  expect(patched.settings.studio).toEqual(graph.diagram.settings.studio);

  const { studio: _studio, ...settings } = patched.settings;
  const replaced = await repo.request<Graph>(`/diagrams/${id}/graph`, 'PUT', {
    graph: { ...graph, diagram: { ...patched, settings: { ...settings, grid: true } } },
    baseVersion: patched.version,
  });
  expect(replaced.diagram.settings.studio).toEqual(graph.diagram.settings.studio);
  await expect(repo.request(`/nodes/${graph.nodes[0].id}`, 'DELETE')).rejects.toMatchObject({
    status: 422,
  });
  await expect(
    repo.request('/export', 'POST', { diagramId: id, format: 'json' }),
  ).rejects.toMatchObject({ status: 422 });
  await expect(repo.request('/workspace/export')).rejects.toMatchObject({ status: 422 });
  await expect(
    repo.request('/import', 'POST', { format: 'json', data: graph }),
  ).rejects.toMatchObject({ status: 422 });
  expect(await repo.getGraph(id)).toEqual(replaced);
  expect(() => sharedGraph(replaced, defaultCollaborationShareScope)).toThrow('local workspace');
});

it('reserves the Studio extension at the browser diagram creation boundary', async () => {
  const saved = await repo.importGraph(project());
  const savedDiagrams = await repo.request<Diagram[]>('/diagrams');
  const beforeWrite = vi.fn(async () => undefined);

  for (const method of ['POST', 'PUT', 'PATCH']) {
    await expect(
      repo.request(
        '/diagrams',
        method,
        { name: 'External Studio draft', settings: { studio: emptyStudioProject() } },
        { beforeWrite },
      ),
    ).rejects.toMatchObject({
      status: 422,
      message: 'Use Studio commands to change the Studio project.',
    });
  }
  expect(beforeWrite).not.toHaveBeenCalled();
  expect(await repo.request<Diagram[]>('/diagrams')).toEqual(savedDiagrams);
  expect(await repo.getGraph(saved.diagram.id)).toEqual(saved);
});

it('keeps a newer Studio payload readable while rejecting saves and copies that could lose it', async () => {
  const source = project();
  const opaque = { schemaVersion: 2, data: { futureReference: source.nodes[0].id } };
  source.diagram.settings.studio = opaque;
  const graph = await repo.importGraph(source);
  expect((await repo.getGraph(graph.diagram.id)).diagram.settings.studio).toEqual(opaque);
  expect(getStudioProject(graph)).toBeUndefined();
  await expect(repo.importGraph(source)).rejects.toMatchObject({
    code: 'STUDIO_UNSUPPORTED_VERSION',
  });
  await expect(repo.saveGraph(graph, graph.diagram.version)).rejects.toMatchObject({ status: 422 });
  expect((await repo.getGraph(graph.diagram.id)).diagram.settings.studio).toEqual(opaque);
});

it('rejects remapping a live CSV identity referenced by an opaque Studio project', async () => {
  const existing = blankGraph('Existing diagram');
  const future = blankGraph('Future diagram');
  const dataset = parseCsv('Name,Count\nSynthetic,1', 'counter.csv');
  existing.dataset = { ...dataset, diagramId: existing.diagram.id };
  future.dataset = { ...dataset, diagramId: future.diagram.id };
  future.diagram.settings.studio = { schemaVersion: 12, future: { datasetId: dataset.id } };
  await repo.importGraph(existing);

  await expect(repo.importGraph(future)).rejects.toMatchObject({
    status: 409,
    code: 'STUDIO_UNSUPPORTED_VERSION',
  });
  expect(await db.diagrams.count()).toBe(1);
  expect(await db.datasets.count()).toBe(1);
  expect((await repo.getGraph(existing.diagram.id)).dataset?.id).toBe(dataset.id);
});

it('rejects an opaque backup merge when only the referenced owner identity would change', async () => {
  const existing = blankGraph('Existing diagram');
  const future = blankGraph('Future diagram');
  const owner: Owner = {
    ...base(),
    name: 'Existing owner',
    kind: 'person',
    color: '#000000',
    metadata: {},
  };
  existing.owners = [owner];
  existing.nodes = [newNode(existing.diagram.id, { ownerIds: [owner.id] })];
  const [savedOwner] = (await repo.importGraph(existing)).owners;
  future.diagram.settings.studio = { schemaVersion: 12, future: { ownerId: owner.id } };
  const backup: WorkspaceBackup = {
    format: 'visual-nerve-workspace',
    formatVersion: 1,
    diagrams: [future.diagram],
    nodes: [],
    edges: [],
    owners: [{ ...owner, name: 'Different imported owner' }],
    settings: [],
    templates: [],
  };
  await expect(repo.restore(backup, 'merge')).rejects.toMatchObject({
    status: 409,
    code: 'STUDIO_UNSUPPORTED_VERSION',
  });
  expect(await db.diagrams.count()).toBe(1);
  expect(await db.owners.toArray()).toEqual([savedOwner]);

  const [restored] = await repo.restore({ ...backup, owners: [owner] }, 'merge');
  expect(restored.diagram.id).toBe(future.diagram.id);
  expect(restored.diagram.settings.studio).toEqual(future.diagram.settings.studio);
});

it('preserves an opaque Studio history image on replace and rolls back a colliding merge', async () => {
  const graph = await repo.importGraph(project());
  const diagramId = graph.diagram.id;
  await repo.history.create(diagramId, {
    name: 'Archived Studio',
    baseVersion: graph.diagram.version,
  });
  const before = await db.backup();
  const backup = structuredClone(before);
  const opaque = { schemaVersion: 12, future: { nodeId: graph.nodes[0].id, values: [null, 8] } };
  await setArchivedStudio(backup, opaque);
  const decoded = decodeWorkspaceTransfer(
    JSON.parse(JSON.stringify(encodeWorkspaceTransfer(backup))),
  );

  await expect(repo.restore(decoded, 'merge')).rejects.toMatchObject({
    status: 409,
    code: 'STUDIO_UNSUPPORTED_VERSION',
  });
  expect({ ...(await db.backup()), exportedAt: before.exportedAt }).toEqual(before);

  await repo.restore(decoded, 'replace');
  const [stored] = await repo.history.list(diagramId);
  const archived = (await repo.history.read(diagramId, stored.id)).graph;
  expect(archived.diagram.settings.studio).toEqual(opaque);
  expect(getStudioProject(archived)).toBeUndefined();
  expect(getStudioProject(await repo.getGraph(diagramId))).toEqual(getStudioProject(graph));
});

it('rolls back a merge that would rekey a dataset referenced only by opaque Studio history', async () => {
  const source = blankGraph('Archived diagram');
  const dataset = parseCsv('Name,Count\nSynthetic,1', 'counter.csv');
  source.dataset = { ...dataset, diagramId: source.diagram.id };
  const graph = await repo.importGraph(source);
  await repo.history.create(graph.diagram.id, {
    name: 'With the original source',
    baseVersion: graph.diagram.version,
  });
  await repo.saveGraph({ ...graph, dataset: undefined, datasets: [] }, graph.diagram.version);
  const backup = await db.backup();
  await setArchivedStudio(backup, { schemaVersion: 12, future: { datasetId: dataset.id } });
  await repo.removeDiagram(graph.diagram.id);
  const existing = blankGraph('Existing diagram');
  existing.dataset = { ...dataset, diagramId: existing.diagram.id };
  await repo.importGraph(existing);

  await expect(repo.restore(backup, 'merge')).rejects.toMatchObject({
    status: 409,
    code: 'STUDIO_UNSUPPORTED_VERSION',
  });
  expect(await db.diagrams.count()).toBe(1);
  expect(await db.datasets.count()).toBe(1);
  expect(await db.historyContents.count()).toBe(0);
});
