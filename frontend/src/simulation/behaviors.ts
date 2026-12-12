import {
  BEHAVIOR_LIMITS,
  behaviorHandlerLocation,
  compileBehavior,
  createBehaviorBudget,
  createBehaviorInstanceState,
  runBehavior,
  validateBehaviorBindings,
  type BehaviorBindings,
  type BehaviorSimulationEvent,
  type BehaviorInstanceState,
  type BehaviorLocation,
  type BehaviorProgram,
} from '../behaviors/language';
import {
  behaviorDocumentLimits,
  behaviorReferenceParameters,
  getBehaviorLibrary,
  remapBehaviorParameters,
  validateBehaviorLibrary,
} from '../behaviors/document';
import { StorageError } from '../model/errors';
import type { Graph } from '../model/types';
import { BoundedRing } from './ring';
import type { SimulationBehaviorSnapshot, SimulationBehaviorTrace, SimulationModel } from './types';

/** Queue snapshots and directed delivery both run after phase 4 dispatch, in engine sequence order. */
export const simulationBehaviorPhase = 5;
export const simulationBehaviorTraceLimit = 500;

type Definition = SimulationBehaviorSnapshot['definitions'][number];
type Binding = SimulationBehaviorSnapshot['bindings'][number];
type ActiveBehavior = {
  binding: Binding;
  program: BehaviorProgram;
  parameters: BehaviorBindings;
  state?: BehaviorInstanceState;
};
export type QueuedSimulationBehavior = {
  nodeId: string;
  event: BehaviorSimulationEvent;
  depth: number;
  message?: ScheduledBehaviorMessage;
};
type ScheduledBehaviorMessage = BehaviorLocation & {
  id: number;
  bindingId: string;
  definitionId: string;
  causeId: number;
  parentMessageId?: number;
  sentAt: number;
  dueAt: number;
  extendedTrace: boolean;
};
type PendingMessage = {
  queued: QueuedSimulationBehavior & {
    event: Extract<BehaviorSimulationEvent, { kind: 'message' }>;
    message: ScheduledBehaviorMessage;
  };
  sequence: number;
};

type ReserveDecision = { decision: string; particleId?: number };
type Trace = Pick<
  SimulationBehaviorTrace,
  'nodeId' | 'timeSeconds' | 'phase' | 'messageId' | 'eventSequence'
>;
type TraceDetail = Omit<SimulationBehaviorTrace, keyof Trace | 'sequence'>;

export class SimulationBehaviorError extends StorageError {
  readonly issues: {
    path: string;
    code: string;
    message: string;
    line?: number;
    column?: number;
  }[];
  constructor(
    status: number,
    readonly code: string,
    message: string,
    path: string,
    location?: BehaviorLocation,
  ) {
    super(status, message);
    this.issues = [
      {
        path,
        code,
        message,
        ...(location ? { line: location.line, column: location.column } : {}),
      },
    ];
  }
}

function invalid(definition: Definition, error: { line: number; column: number; message: string }) {
  return new SimulationBehaviorError(
    422,
    'SIMULATION_BEHAVIOR_INVALID',
    `Behavior ${definition.name} (${error.line}:${error.column}): ${error.message}`,
    `behaviors.definitions.${definition.id}`,
    error,
  );
}

function compile(definition: Definition) {
  const compiled = compileBehavior(definition.source, definition.version);
  if (!compiled.ok) throw invalid(definition, compiled.error);
  return compiled.program;
}

/** Newer archived sources remain available for inspection by older builds. */
function compileArchived(definition: Definition) {
  const compiled = compileBehavior(definition.source, definition.version);
  if (compiled.ok) return compiled.program;
  if (compiled.error.code !== 'version') throw invalid(definition, compiled.error);
}

function validCapturedState(value: unknown): value is BehaviorInstanceState {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const entries = Object.entries(value);
  return (
    entries.length <= behaviorDocumentLimits.parameters &&
    entries.every(
      ([name, item]) =>
        name.length > 0 &&
        name.length <= 200 &&
        ((typeof item === 'string' && item.length <= BEHAVIOR_LIMITS.sourceLength) ||
          Number.isSafeInteger(item) ||
          typeof item === 'boolean'),
    )
  );
}

function initialBehaviorState(
  definition: Definition,
  program: BehaviorProgram,
  state?: BehaviorInstanceState,
) {
  if (!state) return program.properties?.length ? createBehaviorInstanceState(program) : undefined;
  const properties = program.properties ?? [];
  for (const property of properties)
    if (
      !Object.hasOwn(state, property.name) ||
      typeof state[property.name] !== typeof property.initialValue
    )
      throw invalid(definition, {
        ...property,
        message: `Property "${property.name}" state requires a valid ${property.type}.`,
      });
  if (Object.keys(state).length !== properties.length)
    throw invalid(definition, {
      line: 1,
      column: 1,
      message: 'Unexpected property in initial state.',
    });
  return { ...state };
}

/** Freeze active simulation definitions only, in the document's binding order. */
export function captureSimulationBehaviors(
  graph: Pick<Graph, 'diagram' | 'simulation'>,
  allowsSource: (definition: Definition) => boolean = () => true,
  scenarioId?: string,
): SimulationBehaviorSnapshot | undefined {
  const library = getBehaviorLibrary(graph);
  const scenario = graph.simulation?.scenarios.find(({ id }) => id === scenarioId);
  const overrides = scenario?.overrides.behaviors ?? {};
  const scenarioError = (message: string, cause?: unknown) =>
    new SimulationBehaviorError(
      422,
      'SIMULATION_BEHAVIOR_INVALID',
      `Scenario "${scenario?.name}": ${message}`,
      'scenarioId',
      cause instanceof SimulationBehaviorError && cause.issues[0].line !== undefined
        ? { line: cause.issues[0].line, column: cause.issues[0].column! }
        : undefined,
    );
  const bindingIds = new Set(library.bindings.map(({ id }) => id));
  for (const id of Object.keys(overrides))
    if (!bindingIds.has(id)) throw scenarioError(`Unknown Behavior binding "${id}".`);
  if (!library.bindings.length) return;
  validateBehaviorLibrary(library);
  const definitions = new Map(library.definitions.map((definition) => [definition.id, definition]));
  const simulation = new Map<string, Definition>();
  const programs = new Map<string, BehaviorProgram>();
  const bindings: Binding[] = [];
  for (const binding of library.bindings) {
    const override = Object.hasOwn(overrides, binding.id) ? overrides[binding.id] : undefined;
    if (!(override?.enabled ?? binding.enabled)) continue;
    const definition = definitions.get(binding.definitionId)!;
    if (!definition.source || !allowsSource(definition)) continue;
    let program = programs.get(definition.id);
    if (!program) {
      try {
        program = compile(definition);
      } catch (error) {
        if (scenario) throw scenarioError((error as Error).message, error);
        throw error;
      }
      programs.set(definition.id, program);
    }
    if (!program.contexts.includes('simulation')) {
      if (override)
        throw scenarioError(`Behavior "${definition.name}" is unavailable in simulations.`);
      continue;
    }
    if (!simulation.has(definition.id)) {
      const { id, name, version, source } = definition;
      simulation.set(id, { id, name, version, source });
    }
    const { id, definitionId, nodeId, parameters } = binding;
    const effectiveParameters = { ...parameters, ...override?.parameters };
    if (override?.parameters)
      for (const key of Object.keys(override.parameters))
        if (!program.parameters.some(({ name }) => name === key))
          throw scenarioError(`Behavior "${definition.name}" has no parameter "${key}".`);
    bindings.push({ id, definitionId, nodeId, parameters: effectiveParameters });
  }
  if (bindings.length) return { definitions: [...simulation.values()], bindings };
}

export function remapSimulationBehaviors(
  snapshot: SimulationBehaviorSnapshot,
  nodeIds: ReadonlyMap<string, string>,
): SimulationBehaviorSnapshot {
  const references = new Map(
    snapshot.definitions.map((definition) => [
      definition.id,
      behaviorReferenceParameters(definition),
    ]),
  );
  return {
    ...snapshot,
    bindings: snapshot.bindings.map((binding) => ({
      ...binding,
      nodeId: nodeIds.get(binding.nodeId) ?? binding.nodeId,
      parameters: remapBehaviorParameters(
        binding.parameters,
        references.get(binding.definitionId) ?? [],
        nodeIds,
      ),
    })),
  };
}

function prepareSimulationBehaviors(
  input: unknown,
  model: SimulationModel,
  archive = false,
): ActiveBehavior[] {
  const snapshot = input as SimulationBehaviorSnapshot | undefined;
  if (
    !snapshot ||
    !Array.isArray(snapshot.bindings) ||
    snapshot.bindings.length > behaviorDocumentLimits.bindings ||
    !Array.isArray(snapshot.definitions) ||
    snapshot.definitions.length > behaviorDocumentLimits.definitions
  )
    throw new StorageError(422, 'Invalid captured simulation Behaviors.');
  validateBehaviorLibrary({
    definitions: snapshot.definitions,
    bindings: snapshot.bindings.map((binding) => ({ ...binding, enabled: true })),
  });
  const initialState = snapshot.initialState;
  if (initialState !== undefined) {
    const bindingIds = new Set(snapshot.bindings.map(({ id }) => id));
    if (
      !initialState ||
      typeof initialState !== 'object' ||
      Array.isArray(initialState) ||
      Object.entries(initialState).some(
        ([id, state]) => !bindingIds.has(id) || !validCapturedState(state),
      )
    )
      throw new StorageError(422, 'Invalid captured Behavior initial state.');
  }
  const programs = new Map(
    snapshot.definitions.map((definition) => [
      definition.id,
      { definition, program: archive ? compileArchived(definition) : compile(definition) },
    ]),
  );
  const workNodes = new Set(model.nodes.filter(({ type }) => type === 'work').map(({ id }) => id));
  const resources = new Set(model.resources.map(({ id }) => id));
  const prepared: ActiveBehavior[] = [];
  for (const binding of snapshot.bindings) {
    const { definition, program } = programs.get(binding.definitionId)!;
    if (!program) continue;
    if (!workNodes.has(binding.nodeId) || !program.contexts.includes('simulation'))
      throw invalid(definition, {
        line: 1,
        column: 1,
        message: 'Simulation Behaviors must be attached to a Work node.',
      });
    const parameters = validateBehaviorBindings(program, binding.parameters, {
      nodeExists: (id) => workNodes.has(id),
      resourceExists: (id) => resources.has(id),
    });
    if (!parameters.ok) throw invalid(definition, parameters.error);
    const state = initialBehaviorState(
      definition,
      program,
      initialState && Object.hasOwn(initialState, binding.id)
        ? initialState[binding.id]
        : undefined,
    );
    prepared.push({ binding, program, parameters: parameters.bindings, state });
  }
  return prepared;
}

export function initializeSimulationBehaviorSnapshot(
  snapshot: SimulationBehaviorSnapshot,
  model: SimulationModel,
): SimulationBehaviorSnapshot {
  const entries = prepareSimulationBehaviors(snapshot, model).flatMap(({ binding, state }) =>
    state ? ([[binding.id, state]] as const) : [],
  );
  return entries.length ? { ...snapshot, initialState: Object.fromEntries(entries) } : snapshot;
}

export function validateArchivedSimulationBehaviors(input: unknown, model: SimulationModel) {
  prepareSimulationBehaviors(input, model, true);
}

/** The simulator owns ordering and actions. The shared language only proposes them. */
export class SimulationBehaviors {
  private readonly active = new Map<string, ActiveBehavior[]>();
  private readonly queueListeners = new Set<string>();
  private readonly budget = createBehaviorBudget();
  private readonly rows = new BoundedRing<SimulationBehaviorTrace>(simulationBehaviorTraceLimit);
  private readonly pending = new Map<number, PendingMessage>();
  private lastDueTime?: number;
  private deliveriesAtTime = 0;
  private acceptedMessages = 0;
  private sequence = 0;
  private messageId = 0;
  readonly capturesTerminalBoundary: boolean;

  constructor(input: unknown, model: SimulationModel) {
    const active = prepareSimulationBehaviors(input, model);
    this.capturesTerminalBoundary = active.some(({ program }) => program.version > 1);
    for (const prepared of active) {
      const { binding, program } = prepared;
      const active = this.active.get(binding.nodeId);
      if (active) active.push(prepared);
      else this.active.set(binding.nodeId, [prepared]);
      if (
        behaviorHandlerLocation(program, {
          kind: 'queueChanged',
          nodeId: binding.nodeId,
          previous: 0,
          current: 1,
        })
      )
        this.queueListeners.add(binding.nodeId);
    }
  }
  listensToQueue(nodeId: string) {
    return this.queueListeners.has(nodeId);
  }
  trace() {
    return this.rows.values();
  }
  recordReserveLifecycle(where: Trace, decision: string, resourceId?: string, particleId?: number) {
    this.record(where, {
      kind: 'reserve',
      decision,
      ...(resourceId !== undefined ? { resourceId } : {}),
      ...(particleId !== undefined ? { particleId } : {}),
    });
  }
  private record(where: Trace, detail: TraceDetail) {
    this.rows.push({ ...where, ...detail, sequence: ++this.sequence });
  }
  private messageDetails(message: ScheduledBehaviorMessage | undefined, depth: number) {
    if (!message?.extendedTrace) return {};
    return {
      causeId: message.causeId,
      ...(message.parentMessageId !== undefined
        ? { parentMessageId: message.parentMessageId }
        : {}),
      depth,
      sentAtSeconds: message.sentAt / 1_000,
      dueAtSeconds: message.dueAt / 1_000,
      sourceLine: message.line,
      sourceColumn: message.column,
      sourceBindingId: message.bindingId,
      sourceDefinitionId: message.definitionId,
    };
  }
  finish(timeMs: number, decision: 'cancelled' | 'beyond-horizon') {
    const pending = [...this.pending.values()].sort(
      (a, b) => a.queued.message.dueAt - b.queued.message.dueAt || a.sequence - b.sequence,
    );
    this.pending.clear();
    for (const { queued, sequence } of pending) {
      const { event, nodeId, message, depth } = queued;
      if (!message.extendedTrace) continue;
      this.record(
        {
          nodeId,
          phase: simulationBehaviorPhase,
          timeSeconds: timeMs / 1_000,
          messageId: message.id,
          eventSequence: sequence,
        },
        {
          kind: 'discard',
          sourceNodeId: event.source,
          line: message.line,
          column: message.column,
          message: event.name,
          decision,
          ...this.messageDetails(message, depth),
        },
      );
    }
  }
  execute(
    queued: QueuedSimulationBehavior,
    timeMs: number,
    eventSequence: number,
    schedule: (message: QueuedSimulationBehavior, timeMs: number) => number,
    reserve: (nodeId: string, resourceId: string) => ReserveDecision,
  ) {
    const { nodeId, message, event, depth } = queued;
    const timeSeconds = timeMs / 1_000;
    const where = {
      nodeId,
      ...(message ? { messageId: message.id } : {}),
      timeSeconds,
      eventSequence,
      phase: simulationBehaviorPhase,
    };
    const timing = this.messageDetails(message, depth);
    const eventDetail: TraceDetail =
      event.kind === 'queueChanged'
        ? { kind: event.kind, previousLength: event.previous, length: event.current }
        : { kind: event.kind, sourceNodeId: event.source, message: event.name, ...timing };
    if (message) {
      this.pending.delete(message.id);
      if (this.lastDueTime !== timeMs) {
        this.lastDueTime = timeMs;
        this.deliveriesAtTime = 0;
      }
      if (++this.deliveriesAtTime > BEHAVIOR_LIMITS.messagesPerTime) {
        this.record(where, { ...eventDetail, decision: 'due-time-limit' });
        return;
      }
    }
    let handled = false;
    for (const active of this.active.get(nodeId) ?? []) {
      const { binding, program, parameters, state } = active;
      const location = behaviorHandlerLocation(program, event);
      if (!location) continue;
      handled = true;
      const identity = { bindingId: binding.id, definitionId: binding.definitionId };
      this.record(where, {
        ...eventDetail,
        ...identity,
        ...location,
        ...(message?.extendedTrace ? { decision: 'handled' } : {}),
      });
      const result = runBehavior(program, parameters, event, {
        budget: this.budget,
        depth,
        timeSeconds,
        state,
      });
      if (!result.ok) {
        const { line, column, message } = result.error;
        this.record(where, {
          ...identity,
          kind: 'error',
          line,
          column,
          decision: message,
          ...timing,
        });
        continue;
      }
      if (result.state) active.state = result.state;
      for (const action of result.actions) {
        const source = { ...identity, line: action.line, column: action.column };
        if (action.kind === 'send') {
          const dueAt = timeMs + (action.delaySeconds ?? 0) * 1_000;
          const sent: ScheduledBehaviorMessage = {
            id: ++this.messageId,
            ...identity,
            causeId: message?.causeId ?? eventSequence,
            ...(message ? { parentMessageId: message.id } : {}),
            sentAt: timeMs,
            dueAt,
            line: action.line,
            column: action.column,
            extendedTrace: program.version > 1 || !!message?.extendedTrace,
          };
          const decision =
            this.acceptedMessages >= BEHAVIOR_LIMITS.messagesPerRun
              ? 'run-limit'
              : this.pending.size >= BEHAVIOR_LIMITS.messagesPerRun
                ? 'pending-limit'
                : 'queued';
          this.record(
            { ...where, messageId: sent.id },
            {
              ...source,
              kind: 'send',
              targetNodeId: action.nodeId,
              message: action.message,
              ...this.messageDetails(sent, depth + 1),
              ...(sent.extendedTrace ? { decision } : {}),
            },
          );
          if (decision !== 'queued') continue;
          const recipient: PendingMessage['queued'] = {
            nodeId: action.nodeId,
            event: { kind: 'message', name: action.message, source: nodeId, target: action.nodeId },
            message: sent,
            depth: depth + 1,
          };
          this.acceptedMessages++;
          this.pending.set(sent.id, { queued: recipient, sequence: schedule(recipient, dueAt) });
        } else if (action.kind === 'openReserve') {
          const result = reserve(action.nodeId, action.resourceId);
          this.record(where, {
            ...source,
            kind: 'reserve',
            resourceId: action.resourceId,
            ...result,
            ...timing,
          });
        }
      }
    }
    if (!handled && event.kind === 'message')
      this.record(where, { ...eventDetail, decision: 'no-active-handler' });
  }
}
