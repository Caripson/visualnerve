import { afterEach, expect, it, vi } from 'vitest';
import {
  getBehaviorLibrary,
  isBehaviorCompatible,
  setBehaviorLibrary,
  type BehaviorDefinition,
} from '../src/behaviors/document';
import { allowReviewedBehaviorSource } from '../src/behaviors/interaction';
import {
  compileBehavior,
  runBehavior,
  type BehaviorBindings,
  type BehaviorEvent,
} from '../src/behaviors/language';
import { isWorkflowAction, planWorkflow } from '../src/behaviors/workflow-host';
import {
  applyWorkflowReview,
  runApprovedWorkflow,
  workflowRuns,
} from '../src/behaviors/workflow-runner';
import { canvasSetting } from '../src/canvas/settings';
import { collaborationPermissions } from '../src/collaboration/access';
import { getDrawingLayer } from '../src/drawing/types';
import { blankGraph, newNode, type Graph } from '../src/model/types';
import * as videoService from '../src/presentation/video-service';
import { useEditor } from '../src/state/editor';
import { workspace } from '../src/storage/workspace';

vi.mock('../src/behaviors/feature', () => ({ behaviorsEnabled: true }));
afterEach(() => {
  useEditor.getState().setGraph(null);
  useEditor.setState({ privacyAcknowledged: false });
  vi.restoreAllMocks();
});

function actions(
  graph: Graph,
  source: string,
  values: BehaviorBindings = {},
  event: BehaviorEvent = { kind: 'run' },
) {
  const compiled = compileBehavior(source, 3);
  if (!compiled.ok) throw new Error(JSON.stringify(compiled.error));
  const result = runBehavior(compiled.program, values, event, {
    nodeExists: (id) => graph.nodes.some((node) => node.id === id),
    allocateNodeId: () => crypto.randomUUID(),
  });
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.actions.filter(isWorkflowAction);
}

it('plans settings, typed node references and ordinary drawing in one transaction', () => {
  const graph = blankGraph('Manual workflow', 'flowchart');
  const anchor = newNode(graph.diagram.id);
  graph.nodes.push(anchor);
  const source = `parameter anchor as node
on run
  set diagram "grid" to false
  set diagram "grid" to false
  set diagram "snap" to true
  set diagram "rulers" to false
  create node "note" named "Follow up" at 350 200 as noteCard
  connect noteCard to anchor
  draw line from 10 20 to 90 40 color "#334455" width 3
  draw rectangle from 30 55 to 105 85 color "#006699" width 4
  export video from "storyboard"
end`;
  const result = planWorkflow(graph, actions(graph, source, { anchor: anchor.id }));
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  expect(result.graph.nodes[1]).toMatchObject({
    title: 'Follow up',
    x: 350,
    y: 200,
    nodeType: 'note',
  });
  expect(result.graph.edges[0]).toMatchObject({
    sourceNodeId: result.graph.nodes[1].id,
    targetNodeId: anchor.id,
  });
  expect([
    canvasSetting(result.graph, 'grid'),
    canvasSetting(result.graph, 'snap'),
    canvasSetting(result.graph, 'rulers'),
  ]).toEqual([false, true, false]);
  const layer = getDrawingLayer(result.graph.diagram.settings.drawing);
  expect(layer?.strokes).toMatchObject([
    {
      points: [
        [10, 20],
        [90, 40],
      ],
      color: '#334455',
      width: 3,
    },
    {
      points: [
        [30, 55],
        [105, 55],
        [105, 55],
        [105, 85],
        [105, 85],
        [30, 85],
        [30, 85],
        [30, 55],
      ],
      color: '#006699',
      width: 4,
    },
  ]);
  expect(result.video).toMatchObject({ source: 'storyboard', line: 11 });
  expect(result.trace.slice(0, 2).map(({ outcome }) => outcome)).toEqual(['applied', 'unchanged']);
  expect(graph.nodes).toEqual([anchor]);
  expect(
    isBehaviorCompatible(graph, anchor.id, { id: 'manual', name: 'Manual', version: 3, source }),
  ).toBe(false);
});

it('rejects invalid coordinates, unknown settings and asynchronous export contexts at the source location', () => {
  const graph = blankGraph('Invalid workflow');
  const badShape = planWorkflow(
    graph,
    actions(
      graph,
      `on run
  set diagram "grid" to false
  draw rectangle from 10 20 to 10 40 color "#003399" width 3
end`,
    ),
  );
  expect(badShape).toMatchObject({ ok: false, error: { line: 3, column: 3 } });
  expect(canvasSetting(graph, 'grid')).toBe(true);
  const badSetting = 'on run\n  set diagram "opacity" to false\nend';
  expect(compileBehavior(badSetting, 3)).toMatchObject({
    ok: false,
    error: { line: 2, code: 'binding' },
  });
  expect(compileBehavior('on run\n  set diagram "grid" to 0\nend', 3)).toMatchObject({
    ok: false,
    error: { line: 2, code: 'type' },
  });
  expect(compileBehavior('on connectionAdded\n  export video from "nodes"\nend', 3)).toMatchObject({
    ok: false,
    error: { line: 2, code: 'context' },
  });
  expect(compileBehavior('on run\nend', 2)).toMatchObject({
    ok: false,
    error: { line: 1, code: 'syntax' },
  });
});

it('applies an approved connection workflow once and keeps script-generated IDs stable through undo and redo', () => {
  const graph = blankGraph('Automatic workflow', 'flowchart');
  const sourceNode = newNode(graph.diagram.id);
  const targetNode = newNode(graph.diagram.id);
  graph.nodes.push(sourceNode, targetNode);
  const source = `on connectionAdded
  create node "note" named "Connected" at 240 240 as card
  connect event.source to card
  set diagram "grid" to false
end`;
  const definition: BehaviorDefinition = {
    id: 'auto',
    name: 'Connection workflow',
    version: 3,
    source,
  };
  useEditor.getState().setGraph(
    setBehaviorLibrary(graph, {
      definitions: [definition],
      bindings: [
        {
          id: 'bind',
          nodeId: sourceNode.id,
          definitionId: definition.id,
          enabled: true,
          parameters: {},
        },
      ],
    }),
  );
  expect(allowReviewedBehaviorSource(graph.diagram.id, definition)).toBe(true);
  useEditor.getState().connect(sourceNode.id, targetNode.id);
  const result = useEditor.getState().graph!;
  expect(result.nodes).toHaveLength(3);
  expect(
    result.edges.map(({ sourceNodeId, targetNodeId }) => [sourceNodeId, targetNodeId]),
  ).toEqual([
    [sourceNode.id, targetNode.id],
    [sourceNode.id, result.nodes[2].id],
  ]);
  expect(canvasSetting(result, 'grid')).toBe(false);
  expect(useEditor.getState().history).toHaveLength(1);
  useEditor.getState().undo();
  expect(useEditor.getState().graph?.nodes).toHaveLength(2);
  expect(useEditor.getState().graph?.edges).toHaveLength(0);
  useEditor.getState().redo();
  expect(useEditor.getState().graph?.nodes.map(({ id }) => id)).toEqual(
    result.nodes.map(({ id }) => id),
  );
  expect(useEditor.getState().graph?.edges.map(({ id }) => id)).toEqual(
    result.edges.map(({ id }) => id),
  );
  expect(getBehaviorLibrary(useEditor.getState().graph!).bindings).toHaveLength(1);
  expect(useEditor.getState().behaviorTrace).toHaveLength(3);
});

function openReviewedVideoWorkflow() {
  const graph = blankGraph('Video workflow');
  const first = newNode(graph.diagram.id);
  graph.nodes.push(first);
  graph.diagram.settings.presentation = {
    version: 1,
    nodeIds: [first.id],
    secondsPerNode: 2,
    transitionMs: 200,
  };
  const definition: BehaviorDefinition = {
    id: 'movie',
    name: 'Create a movie',
    version: 3,
    source: `on run
  set diagram "grid" to false
  export video from "nodes"
end`,
  };
  const { id } = graph.diagram;
  useEditor
    .getState()
    .setGraph(setBehaviorLibrary(graph, { definitions: [definition], bindings: [] }));
  useEditor.setState({ privacyAcknowledged: true });
  expect(allowReviewedBehaviorSource(id, definition)).toBe(true);
  return { graph, definition, run: () => runApprovedWorkflow(id, definition.id, {}) };
}

it.each([
  ['busy', 'A video export is already running.'],
  ['hidden', 'Keep the diagram tab visible to export video.'],
])('keeps graph and native export untouched when the tab is %s', async (state, message) => {
  const { run } = openReviewedVideoWorkflow();
  vi.spyOn(videoService, 'isVideoExporting').mockReturnValue(state === 'busy');
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(state === 'hidden');
  const start = vi.spyOn(videoService, 'startVideoJob');
  const before = useEditor.getState().graph;
  await run();
  expect(workflowRuns.getState().report).toMatchObject({ status: 'error', message });
  expect(useEditor.getState().graph).toBe(before);
  expect(start).not.toHaveBeenCalled();
});

it.each(['lock', 'switch', 'edit'] as const)(
  'does not start a movie after a %s during the save',
  async (change) => {
    const { run } = openReviewedVideoWorkflow();
    vi.spyOn(videoService, 'isVideoExporting').mockReturnValue(false);
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    const start = vi.spyOn(videoService, 'startVideoJob');
    const running = run();
    await vi.waitFor(() => expect(workflowRuns.getState().report?.status).toBe('review'));
    let finishSave!: () => void;
    vi.spyOn(workspace, 'settled').mockImplementationOnce(
      () => new Promise<void>((resolve) => (finishSave = resolve)),
    );
    applyWorkflowReview(workflowRuns.getState().report!.id);
    await vi.waitFor(() => expect(workflowRuns.getState().report?.status).toBe('saving'));
    if (change === 'edit')
      useEditor.getState().command('Rename diagram', (current) => ({
        ...current,
        diagram: { ...current.diagram, name: 'New edit during save' },
      }));
    else useEditor.getState().setGraph(change === 'lock' ? null : blankGraph('Different diagram'));
    finishSave();
    await running;
    const report = workflowRuns.getState().report;
    if (change === 'edit')
      expect(report).toMatchObject({
        status: 'error',
        message: 'The diagram changed while the workflow was saving.',
      });
    else expect(report).toBeUndefined();
    expect(start).not.toHaveBeenCalled();
  },
);

it('rejects a reviewed workflow in a read-only collaboration room', async () => {
  const { graph, definition, run } = openReviewedVideoWorkflow();
  const { id } = graph.diagram;
  const leave = collaborationPermissions.bind(id, {
    role: 'viewer',
    check: () => undefined,
    hasSharedChanges: () => true,
  });
  try {
    expect(allowReviewedBehaviorSource(id, definition)).toBe(false);
    await expect(run()).rejects.toMatchObject({ status: 403 });
    expect(canvasSetting(useEditor.getState().graph!, 'grid')).toBe(true);
  } finally {
    leave();
  }
});
