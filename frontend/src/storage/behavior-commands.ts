import { collaborationPermissions } from '../collaboration/access';
import { StorageError } from '../model/errors';
import type { Graph } from '../model/types';
import {
  behaviorDocumentLimits,
  bindBehavior,
  getBehaviorLibrary,
  isBehaviorCompatible,
  isBehaviorParameters,
  moveBehaviorBinding,
  removeBehaviorBinding,
  removeBehaviorDefinition,
  saveBehaviorDefinition,
  updateBehaviorBinding,
  validateBehaviorConfiguration,
  type BehaviorDefinition,
  type BehaviorParameters,
} from '../behaviors/document';
import { behaviorsEnabled } from '../behaviors/feature';
import {
  BEHAVIOR_STUDIO_VERSION,
  behaviorLanguageContract,
  behaviorLanguageContracts,
} from '../behaviors/language-contract';
import { compileBehavior, type BehaviorDiagnostic } from '../behaviors/language';

const actionTypes = [
  'definition.create',
  'definition.update',
  'definition.remove',
  'binding.attach',
  'binding.update',
  'binding.move',
  'binding.remove',
] as const;

export class BehaviorCommandError extends StorageError {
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
    path: string,
    message: string,
    diagnostic?: BehaviorDiagnostic,
  ) {
    super(status, message);
    this.issues = [
      {
        path,
        code: diagnostic?.code ?? code,
        message,
        ...(diagnostic ? { line: diagnostic.line, column: diagnostic.column } : {}),
      },
    ];
  }
}

function invalid(path: string, message: string): never {
  throw new BehaviorCommandError(422, 'BEHAVIOR_INVALID_INPUT', path, message);
}

function fields(input: unknown, keys: readonly string[], path: string) {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(input)) ||
    Reflect.ownKeys(input).some((key) => typeof key !== 'string' || !keys.includes(key))
  )
    invalid(path, `Provide only these fields: ${keys.join(', ')}.`);
  return input as Record<string, unknown>;
}

function id(value: unknown, path: string): string {
  if (typeof value !== 'string' || !value.length || value.length > 200)
    invalid(path, 'Provide a stable ID of 1–200 characters.');
  return value;
}

function name(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value.length > behaviorDocumentLimits.name)
    invalid(
      'action.name',
      `Provide a Behavior name of at most ${behaviorDocumentLimits.name} characters.`,
    );
  return value.trim();
}

function sourceText(value: unknown, path: string): string {
  if (typeof value !== 'string' || value.length > behaviorDocumentLimits.source)
    invalid(path, `Provide source text of at most ${behaviorDocumentLimits.source} characters.`);
  return value;
}

function languageVersion(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1)
    invalid(path, 'Provide a positive safe-integer language version.');
  return value;
}

function compile(source: string, version: number, path: string) {
  const result = compileBehavior(source, version);
  if (!result.ok)
    throw new BehaviorCommandError(
      422,
      'BEHAVIOR_LANGUAGE_INVALID',
      path,
      result.error.message,
      result.error,
    );
  return result.program;
}

export function assertPrivateBehaviorDocument(diagramId: string) {
  if (collaborationPermissions.role(diagramId))
    throw new BehaviorCommandError(
      403,
      'BEHAVIOR_SHARED_UNSUPPORTED',
      'diagramId',
      'Behavior commands are available only in local diagrams outside an active collaboration room.',
    );
}

function absent(path: string, kind: string): never {
  throw new BehaviorCommandError(
    404,
    'BEHAVIOR_REFERENCE_NOT_FOUND',
    path,
    `No ${kind} with this ID exists in the diagram.`,
  );
}

function capacity(path: string, kind: string, limit: number): never {
  throw new BehaviorCommandError(
    413,
    'BEHAVIOR_LIMIT',
    path,
    `This diagram supports at most ${limit} Behavior ${kind}.`,
  );
}

function assertExactPath(url: URL, path: string) {
  if (url.pathname !== path || url.search || url.hash)
    throw new BehaviorCommandError(404, 'BEHAVIOR_NOT_FOUND', 'path', 'Unknown Behavior endpoint.');
}

function requireMethod(method: string, expected: 'GET' | 'POST') {
  if (method !== expected)
    throw new BehaviorCommandError(
      405,
      'BEHAVIOR_METHOD_NOT_ALLOWED',
      'method',
      `Use ${expected} for this Behavior endpoint.`,
    );
}

function assertNoBody(payload: unknown) {
  if (payload !== undefined && payload !== null)
    invalid('body', 'Use no request body for this Behavior read.');
}

export function behaviorLanguageCommand(url: URL, method: string, payload: unknown) {
  if (url.pathname === '/behaviors/capabilities') {
    assertExactPath(url, '/behaviors/capabilities');
    requireMethod(method, 'GET');
    assertNoBody(payload);
    return {
      schemaVersion: 1,
      languageVersions: behaviorLanguageContracts().map(({ keywords, ...contract }) =>
        structuredClone({ ...contract, keywords: [...keywords] }),
      ),
      documentLimits: { ...behaviorDocumentLimits },
      actions: [...actionTypes],
      execution: {
        previewEnabled: behaviorsEnabled,
        authorization: 'local-review',
        sharedDiagrams: false,
      },
    };
  }
  assertExactPath(url, '/behaviors/validate');
  requireMethod(method, 'POST');
  const input = fields(payload, ['source', 'version'], 'body');
  const program = compile(
    sourceText(input.source, 'source'),
    languageVersion(input.version, 'version'),
    'source',
  );
  return {
    valid: true,
    version: program.version,
    contexts: program.contexts,
    parameters: program.parameters,
    properties: program.properties ?? [],
  };
}

function baseVersion(value: unknown) {
  if (value === undefined)
    throw new BehaviorCommandError(
      428,
      'VERSION_REQUIRED',
      'baseVersion',
      'Read the diagram version before applying a Behavior action.',
    );
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1)
    invalid('baseVersion', 'baseVersion must be a positive safe integer.');
  return value;
}

export interface BehaviorCommandRepository {
  getGraph(id: string): Promise<Graph>;
  mutateGraph(id: string, change: (graph: Graph) => Graph): Promise<Graph>;
}

export async function behaviorDocumentCommand(
  repo: BehaviorCommandRepository,
  diagramId: string,
  url: URL,
  method: string,
  payload: unknown,
) {
  const libraryPath = `/diagrams/${diagramId}/behaviors`;
  if (url.pathname === libraryPath) {
    assertExactPath(url, libraryPath);
    requireMethod(method, 'GET');
    assertNoBody(payload);
    assertPrivateBehaviorDocument(diagramId);
    const graph = await repo.getGraph(diagramId);
    assertPrivateBehaviorDocument(diagramId);
    const { definitions, bindings } = getBehaviorLibrary(graph);
    return { diagramId, baseVersion: graph.diagram.version, definitions, bindings };
  }
  assertExactPath(url, `${libraryPath}/actions`);
  requireMethod(method, 'POST');
  assertPrivateBehaviorDocument(diagramId);
  const input = fields(payload, ['baseVersion', 'action'], 'body');
  const version = baseVersion(input.baseVersion);
  return repo.mutateGraph(diagramId, (graph) => {
    assertPrivateBehaviorDocument(diagramId);
    if (graph.diagram.version !== version) {
      throw new BehaviorCommandError(
        409,
        'VERSION_CONFLICT',
        'baseVersion',
        'The diagram changed. Read the current version and review the Behavior action again.',
      );
    }
    return applyAction(graph, input.action);
  });
}

function applyAction(graph: Graph, input: unknown): Graph {
  const { definitions, bindings } = getBehaviorLibrary(graph);
  const definitionById = (value: unknown) => {
    const key = id(value, 'action.definitionId');
    return (
      definitions.find((definition) => definition.id === key) ??
      absent('action.definitionId', 'Behavior definition')
    );
  };
  const bindingById = (value: unknown) => {
    const key = id(value, 'action.bindingId');
    return (
      bindings.find((binding) => binding.id === key) ??
      absent('action.bindingId', 'Behavior binding')
    );
  };
  const type = (input as { type?: unknown } | undefined)?.type;
  if (type === 'definition.create') {
    const action = fields(input, ['type', 'name', 'version', 'source', 'draftSource'], 'action');
    if (definitions.length >= behaviorDocumentLimits.definitions)
      capacity('action', 'definitions', behaviorDocumentLimits.definitions);
    const version = languageVersion(action.version, 'action.version');
    if (!behaviorLanguageContract(version)) compile('', version, 'action.version');
    if (!Object.hasOwn(action, 'source') && !Object.hasOwn(action, 'draftSource'))
      invalid('action.source', 'Provide a saved source or a draft source.');
    const source = Object.hasOwn(action, 'source')
      ? sourceText(action.source, 'action.source')
      : '';
    if (source) compile(source, version, 'action.source');
    return saveBehaviorDefinition(graph, {
      id: crypto.randomUUID(),
      name: name(action.name),
      version,
      source,
      ...(Object.hasOwn(action, 'draftSource')
        ? { draftSource: sourceText(action.draftSource, 'action.draftSource') }
        : {}),
    });
  }
  if (type === 'definition.update') {
    const action = fields(
      input,
      ['type', 'definitionId', 'name', 'version', 'source', 'draftSource'],
      'action',
    );
    const current = definitionById(action.definitionId);
    const next = { ...current };
    if (
      Object.hasOwn(action, 'version') &&
      languageVersion(action.version, 'action.version') !== current.version
    )
      throw new BehaviorCommandError(
        422,
        'BEHAVIOR_LANGUAGE_VERSION_IMMUTABLE',
        'action.version',
        'A saved definition keeps its language version. Create a separate definition to change versions.',
      );
    if (Object.hasOwn(action, 'name')) next.name = name(action.name);
    if (Object.hasOwn(action, 'source')) {
      next.source = sourceText(action.source, 'action.source');
      if (next.source && next.source !== current.source)
        compile(next.source, current.version, 'action.source');
    }
    if (Object.hasOwn(action, 'draftSource')) {
      if (action.draftSource === null) delete next.draftSource;
      else next.draftSource = sourceText(action.draftSource, 'action.draftSource');
    }
    if (
      next.name === current.name &&
      next.source === current.source &&
      next.draftSource === current.draftSource
    )
      return graph;
    const changed = saveBehaviorDefinition(graph, next);
    if (changed === graph) invalid('action', 'This Behavior definition could not be updated.');
    return changed;
  }
  if (type === 'definition.remove') {
    const action = fields(input, ['type', 'definitionId'], 'action');
    const definition = definitionById(action.definitionId);
    if (definition.version === BEHAVIOR_STUDIO_VERSION)
      throw new BehaviorCommandError(
        422,
        'BEHAVIOR_STUDIO_DEFINITION',
        'action.definitionId',
        'Use the Studio command behavior.definition.remove to delete a Studio Behavior definition.',
      );
    return removeBehaviorDefinition(graph, definition.id);
  }
  if (type === 'binding.attach') {
    const action = fields(
      input,
      ['type', 'definitionId', 'nodeId', 'enabled', 'parameters'],
      'action',
    );
    const definition = definitionById(action.definitionId);
    const nodeId = id(action.nodeId, 'action.nodeId');
    if (!graph.nodes.some(({ id }) => id === nodeId)) absent('action.nodeId', 'node');
    compile(definition.source, definition.version, 'action.definitionId');
    if (!isBehaviorCompatible(graph, nodeId, definition))
      throw new BehaviorCommandError(
        422,
        'BEHAVIOR_INCOMPATIBLE_NODE',
        'action.nodeId',
        'This node is incompatible with the Behavior context.',
      );
    if (bindings.some((item) => item.nodeId === nodeId && item.definitionId === definition.id))
      throw new BehaviorCommandError(
        409,
        'BEHAVIOR_BINDING_EXISTS',
        'action.nodeId',
        'This Behavior is already attached to this node.',
      );
    if (bindings.length >= behaviorDocumentLimits.bindings)
      capacity('action', 'bindings', behaviorDocumentLimits.bindings);
    const parameters = Object.hasOwn(action, 'parameters')
      ? parameterValues(action.parameters)
      : {};
    const complete = validateBehaviorConfiguration(graph, definition, parameters).ok;
    const enabled = Object.hasOwn(action, 'enabled') ? enabledValue(action.enabled) : complete;
    assertBindingParameters(graph, definition, parameters, enabled);
    const attached = bindBehavior(graph, nodeId, definition.id);
    const binding = getBehaviorLibrary(attached).bindings.at(-1)!;
    return updateBehaviorBinding(attached, binding.id, { parameters, enabled });
  }
  if (type === 'binding.update') {
    const action = fields(input, ['type', 'bindingId', 'enabled', 'parameters'], 'action');
    const binding = bindingById(action.bindingId);
    const enabled = Object.hasOwn(action, 'enabled')
      ? enabledValue(action.enabled)
      : binding.enabled;
    const hasParameters = Object.hasOwn(action, 'parameters');
    const parameters = hasParameters ? parameterValues(action.parameters) : binding.parameters;
    if (enabled === binding.enabled && !hasParameters) return graph;
    if (enabled || hasParameters) {
      const definition = definitionById(binding.definitionId);
      assertBindingParameters(graph, definition, parameters, enabled);
      if (enabled && !isBehaviorCompatible(graph, binding.nodeId, definition))
        throw new BehaviorCommandError(
          422,
          'BEHAVIOR_INCOMPATIBLE_NODE',
          'action.bindingId',
          'This binding has no compatible node.',
        );
    }
    return updateBehaviorBinding(graph, binding.id, { parameters, enabled });
  }
  if (type === 'binding.move') {
    const action = fields(input, ['type', 'bindingId', 'direction'], 'action');
    const binding = bindingById(action.bindingId);
    if (action.direction !== 'up' && action.direction !== 'down')
      invalid('action.direction', 'Choose up or down.');
    return moveBehaviorBinding(graph, binding.id, action.direction === 'up' ? -1 : 1);
  }
  if (type === 'binding.remove') {
    const action = fields(input, ['type', 'bindingId'], 'action');
    return removeBehaviorBinding(graph, bindingById(action.bindingId).id);
  }
  invalid('action.type', 'Choose a supported Behavior action.');
}

function enabledValue(value: unknown) {
  if (typeof value !== 'boolean') invalid('action.enabled', 'enabled must be a boolean.');
  return value;
}

function parameterValues(value: unknown) {
  if (!isBehaviorParameters(value))
    invalid('action.parameters', 'Provide an object of bounded text, safe integers, or booleans.');
  return value;
}

function assertBindingParameters(
  graph: Graph,
  definition: BehaviorDefinition,
  parameters: BehaviorParameters,
  required: boolean,
) {
  const program = compile(definition.source, definition.version, 'action.definitionId');
  for (const key of Object.keys(parameters)) {
    if (!program.parameters.some(({ name }) => name === key))
      invalid('action.parameters', `Unknown Behavior parameter "${key}".`);
  }
  const result = validateBehaviorConfiguration(graph, definition, parameters, !required);
  if (!result.ok)
    throw new BehaviorCommandError(
      422,
      'BEHAVIOR_INVALID_BINDING',
      'action.parameters',
      result.error.message,
      result.error,
    );
}
