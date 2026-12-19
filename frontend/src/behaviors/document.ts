import type { Graph } from '../model/types';
import type { Scenario } from '../simulation/types';
import { StorageError } from '../model/errors';
import { BEHAVIOR_BINDING_LIMIT } from './language-contract';
import { compileBehavior, validateBehaviorBindings, type BehaviorParameter } from './language';

export interface BehaviorDefinition {
  id: string;
  name: string;
  version: number;
  source: string;
  draftSource?: string;
}

export type BehaviorParameters = Record<string, string | number | boolean>;

export interface BehaviorBinding {
  id: string;
  definitionId: string;
  nodeId: string;
  enabled: boolean;
  parameters: BehaviorParameters;
}

export interface BehaviorLibrary {
  definitions: BehaviorDefinition[];
  bindings: BehaviorBinding[];
}

const emptyLibrary: BehaviorLibrary = { definitions: [], bindings: [] };
export const behaviorDocumentLimits = {
  definitions: 50,
  bindings: BEHAVIOR_BINDING_LIMIT,
  name: 120,
  source: 32_768,
  parameters: 32,
  parameterText: 4_096,
};

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function identifier(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 200;
}

function sourceText(value: unknown): value is string {
  return typeof value === 'string' && value.length <= behaviorDocumentLimits.source;
}

function isDefinition(value: unknown): value is BehaviorDefinition {
  return (
    record(value) &&
    identifier(value.id) &&
    typeof value.name === 'string' &&
    value.name.trim().length > 0 &&
    value.name.length <= behaviorDocumentLimits.name &&
    typeof value.version === 'number' &&
    Number.isSafeInteger(value.version) &&
    value.version > 0 &&
    sourceText(value.source) &&
    (value.draftSource === undefined || sourceText(value.draftSource))
  );
}

export function isBehaviorParameters(
  value: unknown,
  scope: 'native' | 'studio' = 'native',
): value is BehaviorParameters {
  if (!record(value)) return false;
  const entries = Object.entries(value);
  const validNumber = scope === 'studio' ? Number.isFinite : Number.isSafeInteger;
  return (
    entries.length <= behaviorDocumentLimits.parameters &&
    entries.every(
      ([name, item]) =>
        identifier(name) &&
        ((typeof item === 'string' && item.length <= behaviorDocumentLimits.parameterText) ||
          (typeof item === 'number' && validNumber(item)) ||
          typeof item === 'boolean'),
    )
  );
}

function isBinding(value: unknown): value is BehaviorBinding {
  return (
    record(value) &&
    identifier(value.id) &&
    identifier(value.definitionId) &&
    identifier(value.nodeId) &&
    typeof value.enabled === 'boolean' &&
    isBehaviorParameters(value.parameters)
  );
}

function isLibrary(value: unknown): value is BehaviorLibrary {
  return (
    record(value) &&
    Array.isArray(value.definitions) &&
    value.definitions.length <= behaviorDocumentLimits.definitions &&
    value.definitions.every(isDefinition) &&
    Array.isArray(value.bindings) &&
    value.bindings.length <= behaviorDocumentLimits.bindings &&
    value.bindings.every(isBinding)
  );
}

export function validateBehaviorLibrary(value: unknown): void {
  if (!isLibrary(value)) throw new StorageError(422, 'Invalid Behavior library.');
  const definitions = new Set(value.definitions.map(({ id }) => id));
  const bindings = new Set(value.bindings.map(({ id }) => id));
  if (definitions.size !== value.definitions.length || bindings.size !== value.bindings.length)
    throw new StorageError(422, 'Duplicate Behavior definition or binding ID.');
  if (value.bindings.some(({ definitionId }) => !definitions.has(definitionId)))
    throw new StorageError(422, 'Behavior binding refers to an unknown definition.');
}

export function getBehaviorLibrary(graph: Pick<Graph, 'diagram'>): BehaviorLibrary {
  const value = graph.diagram.settings.behaviors;
  return value ?? emptyLibrary;
}

export function setBehaviorLibrary(graph: Graph, library: BehaviorLibrary): Graph {
  return {
    ...graph,
    diagram: { ...graph.diagram, settings: { ...graph.diagram.settings, behaviors: library } },
  };
}

export function isBehaviorCompatible(
  graph: Graph,
  nodeId: string,
  definition: BehaviorDefinition,
): boolean {
  if (!graph.nodes.some((node) => node.id === nodeId)) return false;
  const compiled = compileBehavior(definition.source, definition.version);
  if (!compiled.ok) return false;
  return graph.simulation && compiled.program.contexts.includes('simulation')
    ? graph.simulation.nodes.some((node) => node.id === nodeId && node.type === 'work')
    : compiled.program.handlers.some(({ kind }) => kind === 'connectionAdded');
}

export function validateBehaviorConfiguration(
  graph: Graph,
  definition: BehaviorDefinition,
  parameters: BehaviorParameters,
  partial = false,
) {
  const compiled = compileBehavior(definition.source, definition.version);
  if (!compiled.ok) return compiled;
  const program = partial
    ? {
        ...compiled.program,
        parameters: compiled.program.parameters.filter(({ name }) =>
          Object.hasOwn(parameters, name),
        ),
      }
    : compiled.program;
  return validateBehaviorBindings(program, parameters, {
    nodeExists: (id) =>
      graph.simulation && compiled.program.contexts.includes('simulation')
        ? graph.simulation.nodes.some((node) => node.id === id && node.type === 'work')
        : graph.nodes.some((node) => node.id === id),
    resourceExists: (id) =>
      graph.simulation?.resources.some((resource) => resource.id === id) ?? false,
  });
}

export function saveBehaviorDefinition(graph: Graph, definition: BehaviorDefinition): Graph {
  const library = getBehaviorLibrary(graph);
  const existing = library.definitions.find((item) => item.id === definition.id);
  const next = { ...definition, name: definition.name.trim() };
  if (!isDefinition(next) || (existing && existing.version !== next.version)) return graph;
  if (next.source) {
    const compiled = compileBehavior(next.source, next.version);
    if (!compiled.ok && (compiled.error.code !== 'version' || next.source !== existing?.source))
      return graph;
  }
  if (!existing && library.definitions.length >= behaviorDocumentLimits.definitions) return graph;
  return setBehaviorLibrary(graph, {
    ...library,
    definitions: existing
      ? library.definitions.map((item) => (item === existing ? next : item))
      : [...library.definitions, next],
  });
}

export function removeBehaviorDefinition(graph: Graph, id: string): Graph {
  const library = getBehaviorLibrary(graph);
  return setBehaviorLibrary(graph, {
    definitions: library.definitions.filter((definition) => definition.id !== id),
    bindings: library.bindings.filter((binding) => binding.definitionId !== id),
  });
}

export function bindBehavior(graph: Graph, nodeId: string, definitionId: string): Graph {
  const library = getBehaviorLibrary(graph);
  const definition = library.definitions.find((item) => item.id === definitionId);
  if (!definition || !isBehaviorCompatible(graph, nodeId, definition)) return graph;
  if (library.bindings.length >= behaviorDocumentLimits.bindings) return graph;
  if (library.bindings.some((item) => item.nodeId === nodeId && item.definitionId === definitionId))
    return graph;
  const binding: BehaviorBinding = {
    id: crypto.randomUUID(),
    definitionId,
    nodeId,
    enabled: validateBehaviorConfiguration(graph, definition, {}).ok,
    parameters: {},
  };
  return setBehaviorLibrary(graph, { ...library, bindings: [...library.bindings, binding] });
}

export function updateBehaviorBinding(
  graph: Graph,
  id: string,
  patch: Partial<Pick<BehaviorBinding, 'enabled' | 'parameters'>>,
): Graph {
  const library = getBehaviorLibrary(graph);
  const binding = library.bindings.find((item) => item.id === id);
  if (!binding) return graph;
  const next = { ...binding, ...patch };
  if (!isBinding(next)) return graph;
  if (patch.enabled === true) {
    const definition = library.definitions.find((item) => item.id === binding.definitionId);
    if (!definition || !isBehaviorCompatible(graph, next.nodeId, definition)) return graph;
    if (!validateBehaviorConfiguration(graph, definition, next.parameters).ok) return graph;
  }
  return setBehaviorLibrary(graph, {
    ...library,
    bindings: library.bindings.map((item) => (item === binding ? next : item)),
  });
}

export function removeBehaviorBinding(graph: Graph, id: string): Graph {
  const library = getBehaviorLibrary(graph);
  return setBehaviorLibrary(graph, {
    ...library,
    bindings: library.bindings.filter((binding) => binding.id !== id),
  });
}

export function moveBehaviorBinding(graph: Graph, id: string, direction: -1 | 1): Graph {
  const library = getBehaviorLibrary(graph);
  const binding = library.bindings.find((item) => item.id === id);
  if (!binding) return graph;
  const onNode = library.bindings.filter((item) => item.nodeId === binding.nodeId);
  const neighbor = onNode[onNode.indexOf(binding) + direction];
  if (!neighbor) return graph;
  return setBehaviorLibrary(graph, {
    ...library,
    bindings: library.bindings.map((item) => {
      if (item === binding) return neighbor;
      if (item === neighbor) return binding;
      return item;
    }),
  });
}

export function pruneBehaviorBindings(graph: Graph, previous: Graph): Graph {
  const library = graph.diagram.settings.behaviors;
  let next = graph;
  if (isLibrary(library) && library.bindings.length) {
    const nodeIds = new Set(graph.nodes.map(({ id }) => id));
    const removed = new Set(
      previous.nodes.filter(({ id }) => !nodeIds.has(id)).map(({ id }) => id),
    );
    const bindings = library.bindings.filter((binding) => !removed.has(binding.nodeId));
    if (bindings.length !== library.bindings.length)
      next = setBehaviorLibrary(graph, { ...library, bindings });
  }
  const simulation = next.simulation;
  if (!simulation?.scenarios.some((scenario) => scenario.overrides.behaviors)) return next;
  const remaining = new Set(getBehaviorLibrary(next).bindings.map(({ id }) => id));
  const removed = new Set(
    getBehaviorLibrary(previous)
      .bindings.filter(({ id }) => !remaining.has(id))
      .map(({ id }) => id),
  );
  if (!removed.size) return next;
  const scenarios = simulation.scenarios.map((scenario) => {
    const { behaviors, ...otherOverrides } = scenario.overrides;
    if (!behaviors || !Object.keys(behaviors).some((id) => removed.has(id))) return scenario;
    const retained = Object.entries(behaviors).filter(([id]) => !removed.has(id));
    return {
      ...scenario,
      overrides: {
        ...otherOverrides,
        ...(retained.length ? { behaviors: Object.fromEntries(retained) } : {}),
      },
    };
  });
  return { ...next, simulation: { ...simulation, scenarios } };
}

type BehaviorReferenceParameter = BehaviorParameter & { type: 'node' | 'resource' };

/** Reading a known language version for transfer never activates it in the editor or simulator. */
export function behaviorReferenceParameters(
  definition: Pick<BehaviorDefinition, 'source' | 'version'>,
): readonly BehaviorReferenceParameter[] {
  const compiled = compileBehavior(definition.source, definition.version);
  return compiled.ok
    ? compiled.program.parameters.filter(
        (parameter): parameter is BehaviorReferenceParameter =>
          parameter.type === 'node' || parameter.type === 'resource',
      )
    : [];
}

export function remapBehaviorParameters(
  parameters: BehaviorParameters,
  references: readonly BehaviorReferenceParameter[],
  nodeIds: ReadonlyMap<string, string>,
  resourceIds?: ReadonlyMap<string, string>,
): BehaviorParameters {
  const values = { ...parameters };
  for (const { name, type } of references) {
    const original = values[name];
    const replacements = type === 'node' ? nodeIds : resourceIds;
    const replacement = typeof original === 'string' ? replacements?.get(original) : undefined;
    if (replacement !== undefined) values[name] = replacement;
  }
  return values;
}

export function remapBehaviorScenarioOverrides(
  scenarios: Scenario[],
  definitions: readonly BehaviorDefinition[],
  bindings: readonly Pick<BehaviorBinding, 'id' | 'definitionId'>[],
  nodeIds: ReadonlyMap<string, string>,
  resourceIds?: ReadonlyMap<string, string>,
): Scenario[] {
  if (!scenarios.some(({ overrides }) => overrides.behaviors)) return scenarios;
  const references = new Map(
    definitions.map((definition) => [definition.id, behaviorReferenceParameters(definition)]),
  );
  const byBinding = new Map(
    bindings.map(({ id, definitionId }) => [id, references.get(definitionId)]),
  );
  return scenarios.map((scenario) => {
    const { behaviors } = scenario.overrides;
    if (!behaviors) return scenario;
    return {
      ...scenario,
      overrides: {
        ...scenario.overrides,
        behaviors: Object.fromEntries(
          Object.entries(behaviors).map(([id, patch]) => {
            const parameters = byBinding.get(id);
            return [
              id,
              patch.parameters && parameters?.length
                ? {
                    ...patch,
                    parameters: remapBehaviorParameters(
                      patch.parameters,
                      parameters,
                      nodeIds,
                      resourceIds,
                    ),
                  }
                : patch,
            ];
          }),
        ),
      },
    };
  });
}

export function remapBehaviorLibrary(
  graph: Graph,
  nodeIds: ReadonlyMap<string, string>,
  resourceIds?: ReadonlyMap<string, string>,
): Graph {
  const library = graph.diagram.settings.behaviors;
  if (!library?.bindings.length) return graph;
  const references = new Map(
    library.definitions.map((definition) => [
      definition.id,
      behaviorReferenceParameters(definition),
    ]),
  );
  const bindings = library.bindings.map((binding) => ({
    ...binding,
    nodeId: nodeIds.get(binding.nodeId) ?? binding.nodeId,
    parameters: remapBehaviorParameters(
      binding.parameters,
      references.get(binding.definitionId) ?? [],
      nodeIds,
      resourceIds,
    ),
  }));
  const next = setBehaviorLibrary(graph, { ...library, bindings });
  if (!graph.simulation) return next;
  const scenarios = remapBehaviorScenarioOverrides(
    graph.simulation.scenarios,
    library.definitions,
    bindings,
    nodeIds,
    resourceIds,
  );
  return scenarios === graph.simulation.scenarios
    ? next
    : { ...next, simulation: { ...graph.simulation, scenarios } };
}
