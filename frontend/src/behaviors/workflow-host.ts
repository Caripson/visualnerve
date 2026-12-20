import { canvasSetting, setCanvasSetting, type CanvasSetting } from '../canvas/settings';
import { appendDrawingStroke } from '../drawing/document';
import { StorageError } from '../model/errors';
import { isValidNodeTitle, nodeKinds, type Graph } from '../model/types';
import { validateGraph } from '../model/validation';
import {
  createEditorConnection,
  createEditorNode,
  hasEditorConnection,
} from '../nodes/graph-edits';
import type { TimedPresentationSource } from '../presentation/storyboard';
import { getSpatialView } from '../spatial/types';
import { behaviorDiagramSettings } from './language-contract';
import type {
  BehaviorAction,
  BehaviorDiagnostic,
  BehaviorLocation,
  BehaviorWorkflowAction,
} from './language';

type VideoAction = Extract<BehaviorWorkflowAction, { kind: 'exportVideo' }>;
export type StudioWorkflowAction = Extract<
  BehaviorWorkflowAction,
  {
    kind: 'createScene' | 'placeNode' | 'keyframePosition';
  }
>;
export type StudioWorkflowPlanner = (
  graph: Graph,
  action: StudioWorkflowAction,
) => { graph: Graph; message: string };
type GraphAction = Exclude<BehaviorWorkflowAction, VideoAction | StudioWorkflowAction>;

export function isStudioWorkflowAction(action: BehaviorAction): action is StudioWorkflowAction {
  return (
    action.kind === 'createScene' ||
    action.kind === 'placeNode' ||
    action.kind === 'keyframePosition'
  );
}

export interface WorkflowTrace extends BehaviorLocation {
  action: BehaviorWorkflowAction['kind'];
  outcome: 'applied' | 'unchanged' | 'ready' | 'rejected';
  message: string;
}

export type WorkflowPlan =
  | {
      ok: true;
      graph: Graph;
      trace: WorkflowTrace[];
      video?: { source: TimedPresentationSource; line: number; column: number };
    }
  | { ok: false; error: BehaviorDiagnostic; trace: WorkflowTrace[] };

export function isWorkflowAction(action: BehaviorAction): action is BehaviorWorkflowAction {
  return (
    isStudioWorkflowAction(action) ||
    action.kind === 'setDiagram' ||
    action.kind === 'createNode' ||
    action.kind === 'connectNodes' ||
    action.kind === 'exportVideo' ||
    ((action.kind === 'drawLine' || action.kind === 'drawRectangle') && 'from' in action)
  );
}

export function workflowGraphAvailable(graph: Graph): boolean {
  return !graph.simulation && getSpatialView(graph).mode === '2d';
}

function invalid(message: string): never {
  throw new StorageError(422, message);
}

function planGraphAction(graph: Graph, action: GraphAction): { graph: Graph; message: string } {
  switch (action.kind) {
    case 'setDiagram': {
      if (!Object.hasOwn(behaviorDiagramSettings, action.setting))
        invalid('Unknown diagram setting. Choose grid, snap or rulers.');
      const setting = action.setting as CanvasSetting;
      const before = canvasSetting(graph, setting);
      return {
        graph: setCanvasSetting(graph, setting, action.enabled),
        message: `${setting}: ${before ? 'on' : 'off'} → ${action.enabled ? 'on' : 'off'}`,
      };
    }
    case 'createNode': {
      const nodeType = nodeKinds.find((kind) => kind === action.nodeType);
      if (!nodeType) invalid('Choose a supported node type.');
      const title = action.title.trim();
      if (!isValidNodeTitle(title))
        invalid('Node title is required and limited to 1000 characters.');
      const node = createEditorNode(graph, {
        id: action.nodeId,
        title,
        nodeType,
        x: action.x,
        y: action.y,
      });
      return {
        graph: { ...graph, nodes: [...graph.nodes, node] },
        message: `Created ${node.title}`,
      };
    }
    case 'connectNodes': {
      const source = graph.nodes.find(({ id }) => id === action.sourceId);
      const target = graph.nodes.find(({ id }) => id === action.targetId);
      if (!source || !target || source === target)
        invalid('Choose two different nodes in this diagram.');
      const edge = createEditorConnection(graph, source.id, target.id);
      const caption = `${source.title} → ${target.title}`;
      if (hasEditorConnection(graph, edge))
        return { graph, message: `Already connected ${caption}` };
      return {
        graph: { ...graph, edges: [...graph.edges, edge] },
        message: `Connection · ${caption}`,
      };
    }
    case 'drawLine':
    case 'drawRectangle': {
      const [x1, y1] = action.from;
      const [x2, y2] = action.to;
      const rectangle = action.kind === 'drawRectangle';
      if (rectangle ? x1 === x2 || y1 === y2 : x1 === x2 && y1 === y2)
        invalid(
          rectangle
            ? 'A rectangle needs nonzero width and height.'
            : 'A line needs two distinct points.',
        );
      // Repeated corners keep the native smoothed path straight through each corner.
      const points: [number, number][] = rectangle
        ? [
            [x1, y1],
            [x2, y1],
            [x2, y1],
            [x2, y2],
            [x2, y2],
            [x1, y2],
            [x1, y2],
            [x1, y1],
          ]
        : [action.from, action.to];
      return {
        graph: appendDrawingStroke(graph, {
          id: crypto.randomUUID(),
          points,
          color: action.color,
          width: action.width,
        }),
        message: rectangle
          ? 'Saved a rectangle in the drawing layer'
          : 'Saved a line in the drawing layer',
      };
    }
  }
}

/** Stage graph actions together and keep the media job separate from history. */
export function planWorkflow(
  graph: Graph,
  actions: readonly BehaviorWorkflowAction[],
  studio?: StudioWorkflowPlanner,
): WorkflowPlan {
  let next = graph;
  const trace: WorkflowTrace[] = [];
  let video: Extract<WorkflowPlan, { ok: true }>['video'];
  for (const [index, action] of actions.entries()) {
    const { line, column, kind } = action;
    try {
      if (!workflowGraphAvailable(next)) invalid('Open a 2D diagram to run this workflow.');
      if (kind === 'exportVideo') {
        if (index !== actions.length - 1) invalid('Video export must be the last workflow action.');
        if (action.source !== 'nodes' && action.source !== 'storyboard')
          invalid('Choose nodes or storyboard as the video source.');
        video = { source: action.source, line, column };
        trace.push({
          line,
          column,
          action: kind,
          outcome: 'ready',
          message: `Video source: ${action.source}`,
        });
      } else {
        const result = isStudioWorkflowAction(action)
          ? studio
            ? studio(next, action)
            : invalid('Open Studio to run this manual workflow.')
          : planGraphAction(next, action);
        const outcome = result.graph === next ? 'unchanged' : 'applied';
        if (outcome === 'applied') validateGraph(result.graph);
        trace.push({ line, column, action: kind, outcome, message: result.message });
        next = result.graph;
      }
    } catch (failure) {
      const message = (failure as Error).message;
      return {
        ok: false,
        error: { code: 'binding', line, column, message },
        trace: [{ line, column, action: kind, outcome: 'rejected', message }],
      };
    }
  }
  return { ok: true, graph: next, trace, ...(video ? { video } : {}) };
}
