import { isValidNodeTitle, type Graph, type GraphEdge } from '../model/types';
import { hasEditorConnection } from '../nodes/graph-edits';
import { nodeStatuses } from '../ui/status';
import { getBehaviorLibrary, type BehaviorDefinition } from './document';
import { compileBehavior, runBehavior, type BehaviorDiagnostic } from './language';
import { isWorkflowAction, planWorkflow } from './workflow-host';

type NodeField = 'title' | 'status';

const fieldMessages = {
  title: {
    invalid: 'Proposed node title is invalid.',
    wrongTarget: 'Proposed node title is invalid.',
    unchanged: 'The node already has this title.',
    changed: 'Renamed the target node.',
    outcome: 'renamed',
    conflict: 'Active Behaviors proposed different names for the same target. Its name was kept.',
  },
  status: {
    invalid: 'Choose an editor status or an empty value to clear it.',
    wrongTarget: 'A status proposal must use the new connection’s target node.',
    unchanged: 'The node already has this status.',
    changed: 'Updated the target node status.',
    outcome: 'status-updated',
    conflict:
      'Active Behaviors proposed different statuses for the same target. Its status was kept.',
  },
} as const;

export interface BehaviorTraceEntry {
  id: string;
  definitionId: string;
  definitionName: string;
  source: Readonly<Pick<BehaviorDefinition, 'name' | 'version' | 'source'>>;
  bindingId: string;
  edgeId: string;
  sourceNodeId: string;
  targetNodeId: string;
  line: number;
  column: number;
  field: NodeField | 'script' | 'workflow';
  previousValue?: string;
  proposedValue?: string;
  code?: BehaviorDiagnostic['code'];
  outcome: 'renamed' | 'status-updated' | 'applied' | 'unchanged' | 'rejected';
  message: string;
}

/** Evaluate only the ordinary editor connect command, before committing its graph delta. */
export function evaluateConnectionBehaviors(
  graph: Graph,
  edge: GraphEdge,
  mayRun: (definition: BehaviorDefinition) => boolean,
) {
  const trace: BehaviorTraceEntry[] = [];
  const library = getBehaviorLibrary(graph);
  const bindings = library.bindings.filter(
    (binding) => binding.enabled && binding.nodeId === edge.sourceNodeId,
  );
  if (!bindings.length || hasEditorConnection(graph, edge)) return { nodes: graph.nodes, trace };
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
  const target = nodes.get(edge.targetNodeId);
  if (!target || !nodes.has(edge.sourceNodeId)) return { nodes: graph.nodes, trace };
  const connected = { ...graph, edges: [...graph.edges, edge] };
  let edited: Graph = connected;

  const previous = { title: target.title, status: target.status ?? '' };
  const proposals = { title: new Set<string>(), status: new Set<string>() };
  const definitions = new Map(library.definitions.map((definition) => [definition.id, definition]));
  const event = {
    kind: 'connectionAdded' as const,
    source: edge.sourceNodeId,
    target: edge.targetNodeId,
    edgeId: edge.id,
  };
  const record = (row: Omit<BehaviorTraceEntry, 'id'>) =>
    trace.push({ ...row, id: `${edge.id}:${trace.length}` });
  const capturedSources = new Map<string, BehaviorTraceEntry['source']>();

  for (const binding of bindings) {
    const definition = definitions.get(binding.definitionId);
    if (!definition || !mayRun(definition)) continue;
    let source = capturedSources.get(definition.id);
    if (!source) {
      source = { name: definition.name, version: definition.version, source: definition.source };
      capturedSources.set(definition.id, source);
    }
    const entry = {
      definitionId: definition.id,
      definitionName: definition.name,
      source,
      bindingId: binding.id,
      edgeId: edge.id,
      sourceNodeId: edge.sourceNodeId,
      targetNodeId: target.id,
    };
    const compiled = compileBehavior(definition.source, definition.version);
    if (compiled.ok && !compiled.program.contexts.includes('editor')) continue;
    const result = compiled.ok
      ? runBehavior(compiled.program, binding.parameters, event, {
          nodeExists: (id) => edited.nodes.some((node) => node.id === id),
          allocateNodeId: () => crypto.randomUUID(),
        })
      : compiled;
    if (!result.ok) {
      record({ ...entry, ...result.error, field: 'script', outcome: 'rejected' });
      continue;
    }
    const workflow = result.actions.filter(isWorkflowAction);
    if (workflow.length) {
      const planned = planWorkflow(edited, workflow);
      if (!planned.ok) {
        record({ ...entry, ...planned.error, field: 'workflow', outcome: 'rejected' });
        continue;
      }
      edited = planned.graph;
      for (const step of planned.trace) {
        if (step.outcome === 'ready') continue;
        const { line, column, outcome, message } = step;
        record({ ...entry, line, column, field: 'workflow', outcome, message });
      }
    }
    for (const action of result.actions) {
      if (action.kind !== 'rename' && action.kind !== 'setStatus') continue;
      const field = action.kind === 'rename' ? 'title' : 'status';
      const proposedValue = action.kind === 'rename' ? action.title.trim() : action.status;
      const previousValue = previous[field];
      const proposal = {
        ...entry,
        line: action.line,
        column: action.column,
        field,
        previousValue,
        proposedValue,
      } as const;
      const validValue =
        field === 'title'
          ? isValidNodeTitle(proposedValue)
          : proposedValue === '' || nodeStatuses.some(({ value }) => value === proposedValue);
      const messages = fieldMessages[field];
      if (action.nodeId !== target.id || !validValue) {
        record({
          ...proposal,
          outcome: 'rejected',
          message: action.nodeId === target.id ? messages.invalid : messages.wrongTarget,
        });
        continue;
      }
      proposals[field].add(proposedValue);
      const unchanged = proposedValue === previousValue;
      record({
        ...proposal,
        outcome: unchanged ? 'unchanged' : messages.outcome,
        message: unchanged ? messages.unchanged : messages.changed,
      });
    }
  }

  const [title] = proposals.title;
  const [status] = proposals.status;
  const patch = {
    ...(proposals.title.size === 1 && title !== previous.title ? { title } : {}),
    ...(proposals.status.size === 1 && status !== previous.status ? { status } : {}),
  };
  const resultNodes =
    Object.keys(patch).length > 0
      ? edited.nodes.map((node) => (node.id === target.id ? { ...node, ...patch } : node))
      : edited.nodes;
  return {
    nodes: resultNodes,
    ...(edited === connected ? {} : { graph: { ...edited, nodes: resultNodes } }),
    trace: trace.map(
      (row): BehaviorTraceEntry =>
        row.field === 'script' ||
        row.field === 'workflow' ||
        row.outcome === 'rejected' ||
        proposals[row.field].size < 2
          ? row
          : {
              ...row,
              outcome: 'rejected',
              message: fieldMessages[row.field].conflict,
            },
    ),
  };
}
