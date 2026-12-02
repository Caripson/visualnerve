import type { Graph } from '../model/types';
import { StorageError } from '../model/errors';
import type { WorkspaceDatabase, WorkspaceBackup } from '../storage/database';
import { asWorkspaceStorage } from '../storage/adapter';
import type { WorkspaceStorage } from '../storage/contracts';
import { backupGraphIdentity, type BackupGraphMapping } from '../storage/backup-identity';
import { historyJsonBytes } from '../history/codec';
import { getBehaviorLibrary, remapBehaviorScenarioOverrides } from '../behaviors/document';
import { remapSimulationModel } from './copy';
import { validateSimulationModel, resolveScenario } from './schema';
import { simulationModelHash } from './engine';
import { remapSimulationBehaviors, validateArchivedSimulationBehaviors } from './behaviors';
import type { SimulationResult, SimulationState } from './types';
import {
  assertArchivedResult,
  assertArchivedState,
  assertArchivedInfrastructureModel,
} from './archive-validation';

export type SimulationImportMapping = BackupGraphMapping;
const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
function remapState<T extends SimulationState>(
  state: T,
  nodes: ReadonlyMap<string, string>,
  edges: ReadonlyMap<string, string>,
): T {
  const nodeId = (id: string) => nodes.get(id) ?? id;
  const edgeId = (id: string) => edges.get(id) ?? id;
  return {
    ...state,
    metrics: {
      ...state.metrics,
      currentBottleneck: state.metrics.currentBottleneck
        ? nodeId(state.metrics.currentBottleneck)
        : null,
    },
    nodes: Object.fromEntries(
      Object.entries(state.nodes).map(([id, metric]) => [
        nodeId(id),
        { ...metric, id: nodeId(metric.id) },
      ]),
    ),
    ...(state.processes
      ? {
          processes: Object.fromEntries(
            Object.entries(state.processes).map(([id, metric]) => [
              id,
              {
                ...metric,
                nodeIds: metric.nodeIds.map(nodeId),
                currentBottleneck:
                  metric.currentBottleneck &&
                  metric.bottlenecks.find((b) => b.id === metric.currentBottleneck)?.kind === 'node'
                    ? nodeId(metric.currentBottleneck)
                    : metric.currentBottleneck,
                bottlenecks: metric.bottlenecks.map((b) => ({
                  ...b,
                  id: b.kind === 'node' ? nodeId(b.id) : b.id,
                })),
              },
            ]),
          ),
        }
      : {}),
    resources: Object.fromEntries(
      Object.entries(state.resources).map(([id, metric]) => [
        id,
        {
          ...metric,
          waitingNodeIds: metric.waitingNodeIds.map(nodeId),
          ...(metric.blockedNodeIds ? { blockedNodeIds: metric.blockedNodeIds.map(nodeId) } : {}),
        },
      ]),
    ),
    particles: state.particles.map((particle) => ({
      ...particle,
      nodeId: nodeId(particle.nodeId),
      ...(particle.edgeId ? { edgeId: edgeId(particle.edgeId) } : {}),
      ...(particle.forkNodeId ? { forkNodeId: nodeId(particle.forkNodeId) } : {}),
      ...(particle.joinNodeId ? { joinNodeId: nodeId(particle.joinNodeId) } : {}),
      ...(particle.branchEdgeId ? { branchEdgeId: edgeId(particle.branchEdgeId) } : {}),
      history: particle.history.map((visit) => ({ ...visit, nodeId: nodeId(visit.nodeId) })),
    })),
    events: state.events.map((event) => ({
      ...event,
      ...(event.nodeId ? { nodeId: nodeId(event.nodeId) } : {}),
      ...(event.edgeId ? { edgeId: edgeId(event.edgeId) } : {}),
      ...(event.forkNodeId ? { forkNodeId: nodeId(event.forkNodeId) } : {}),
      ...(event.joinNodeId ? { joinNodeId: nodeId(event.joinNodeId) } : {}),
      ...(event.branchEdgeId ? { branchEdgeId: edgeId(event.branchEdgeId) } : {}),
    })),
    ...(state.behaviorTrace
      ? {
          behaviorTrace: state.behaviorTrace.map((event) => ({
            ...event,
            nodeId: nodeId(event.nodeId),
            ...(event.sourceNodeId ? { sourceNodeId: nodeId(event.sourceNodeId) } : {}),
            ...(event.targetNodeId ? { targetNodeId: nodeId(event.targetNodeId) } : {}),
          })),
        }
      : {}),
    ...(state.reserveSlots
      ? {
          reserveSlots: Object.fromEntries(
            Object.entries(state.reserveSlots).map(([id, slot]) => [nodeId(id), slot]),
          ),
        }
      : {}),
    ...(state.parallel
      ? {
          parallel: {
            ...state.parallel,
            groups: state.parallel.groups.map((group) => ({
              ...group,
              forkNodeId: nodeId(group.forkNodeId),
              joinNodeId: nodeId(group.joinNodeId),
              arrivedBranchEdgeIds: group.arrivedBranchEdgeIds.map(edgeId),
              pendingBranchEdgeIds: group.pendingBranchEdgeIds.map(edgeId),
            })),
          },
        }
      : {}),
    bottlenecks: state.bottlenecks.map((bottleneck) => ({
      ...bottleneck,
      id: bottleneck.kind === 'node' ? nodeId(bottleneck.id) : bottleneck.id,
    })),
  };
}

/** Validate every original archive before migration or collision remapping writes anything. */
export function prepareSimulationBackup(backup: WorkspaceBackup, graphs: Graph[]) {
  const runs = backup.simulationRuns ?? [];
  const checkpoints = backup.simulationCheckpoints ?? [];
  if (!Array.isArray(runs) || !Array.isArray(checkpoints))
    throw new StorageError(422, 'Invalid workspace simulation archives.');
  const byDiagram = new Map(graphs.map((graph) => [graph.diagram.id, graph]));
  const byRun = new Map<string, (typeof runs)[number]>();
  for (const run of runs) {
    if (!object(run)) throw new StorageError(422, 'Invalid workspace simulation run.');
    const graph = byDiagram.get(run.diagramId);
    if (
      !graph ||
      graph.diagram.type !== 'process-simulator' ||
      typeof run.id !== 'string' ||
      !run.id ||
      byRun.has(run.id) ||
      !Number.isFinite(Date.parse(run.createdAt)) ||
      !Number.isFinite(Date.parse(run.updatedAt)) ||
      !object(run.options)
    )
      throw new StorageError(422, 'Invalid workspace simulation run.');
    validateSimulationModel(run.model);
    const scenarioId =
      typeof run.options.scenarioId === 'string' ? run.options.scenarioId : undefined;
    const demandMultiplier =
      typeof run.options.demandMultiplier === 'number' ? run.options.demandMultiplier : undefined;
    if (
      (run.options.scenarioId !== undefined && scenarioId === undefined) ||
      (run.options.behaviorsEnabled !== undefined &&
        typeof run.options.behaviorsEnabled !== 'boolean') ||
      (run.options.behaviorsEnabled === false && run.options.behaviors !== undefined) ||
      (run.options.demandMultiplier !== undefined &&
        (!Number.isFinite(demandMultiplier) || demandMultiplier! < 0))
    )
      throw new StorageError(422, 'Invalid archived simulation options.');
    historyJsonBytes(run, 48 * 1024 * 1024);
    if (run.options.behaviors !== undefined)
      validateArchivedSimulationBehaviors(
        run.options.behaviors,
        resolveScenario(run.model, scenarioId, demandMultiplier),
      );
    if (run.reserveCloses !== undefined) {
      const work = new Set(
        run.model.nodes.filter(({ type }) => type === 'work').map(({ id }) => id),
      );
      if (!run.options.behaviors || !Array.isArray(run.reserveCloses))
        throw new StorageError(422, 'Invalid captured reserve close history.');
      let previousTime = 0;
      let previousCount = 0;
      for (const close of run.reserveCloses) {
        if (
          !object(close) ||
          !work.has(close.nodeId) ||
          !Number.isFinite(close.timeSeconds) ||
          close.timeSeconds < previousTime ||
          (run.result && close.timeSeconds > run.result.timeSeconds) ||
          !Number.isSafeInteger(close.processedEvents) ||
          close.processedEvents < previousCount ||
          (run.result?.behaviorProcessedEvents !== undefined &&
            close.processedEvents > run.result.behaviorProcessedEvents) ||
          !['closing-after-current', 'closed', 'already-closing', 'already-closed'].includes(
            close.decision,
          )
        )
          throw new StorageError(422, 'Invalid captured reserve close history.');
        previousTime = close.timeSeconds;
        previousCount = close.processedEvents;
      }
    }
    if (run.result) {
      assertArchivedResult(run.result);
      assertArchivedInfrastructureModel(
        run.result,
        resolveScenario(run.model, scenarioId, demandMultiplier),
      );
    }
    byRun.set(run.id, run);
  }
  const ids = new Set<string>();
  for (const checkpoint of checkpoints) {
    if (!object(checkpoint))
      throw new StorageError(422, 'Invalid workspace simulation checkpoint.');
    const run = byRun.get(checkpoint.runId);
    if (
      !run ||
      !byDiagram.has(checkpoint.diagramId) ||
      run.diagramId !== checkpoint.diagramId ||
      ids.has(checkpoint.id) ||
      !Number.isFinite(checkpoint.timeSeconds) ||
      checkpoint.timeSeconds < 0 ||
      checkpoint.state?.timeSeconds !== checkpoint.timeSeconds
    )
      throw new StorageError(422, 'Invalid workspace simulation checkpoint.');
    ids.add(checkpoint.id);
    assertArchivedState(checkpoint.state);
    const scenarioId =
      typeof run.options.scenarioId === 'string' ? run.options.scenarioId : undefined;
    const demandMultiplier =
      typeof run.options.demandMultiplier === 'number' ? run.options.demandMultiplier : undefined;
    assertArchivedInfrastructureModel(
      checkpoint.state,
      resolveScenario(run.model, scenarioId, demandMultiplier),
    );
  }
  return { runs, checkpoints };
}

/** Restore immutable run snapshots under the same collision maps as their documents. */
export async function importSimulationRuns(
  input: WorkspaceStorage | WorkspaceDatabase,
  backup: WorkspaceBackup,
  mappings: SimulationImportMapping[],
) {
  return asWorkspaceStorage(input).atomic(
    'rw',
    ['simulationRuns', 'simulationCheckpoints'],
    (scope) => importSimulationRunsScoped(scope, backup, mappings),
  );
}
async function importSimulationRunsScoped(
  db: WorkspaceStorage,
  backup: WorkspaceBackup,
  mappings: SimulationImportMapping[],
) {
  const { runs, checkpoints } = prepareSimulationBackup(
    backup,
    mappings.map((mapping) => mapping.sourceGraph),
  );
  const byDiagram = new Map(mappings.map((mapping) => [mapping.sourceGraph.diagram.id, mapping]));
  const runIds = new Map<string, string>();
  const identities = new Map(
    mappings.map((mapping) => [
      mapping.sourceGraph.diagram.id,
      mapping.identity ?? backupGraphIdentity(mapping.sourceGraph, mapping.importedGraph),
    ]),
  );
  for (const run of runs) {
    const mapping = byDiagram.get(run.diagramId)!;
    const scenarioId =
      typeof run.options.scenarioId === 'string' ? run.options.scenarioId : undefined;
    const demandMultiplier =
      typeof run.options.demandMultiplier === 'number' ? run.options.demandMultiplier : undefined;
    const identity = identities.get(run.diagramId)!;
    for (const node of run.model.nodes)
      if (!identity.nodes.has(node.id)) identity.nodes.set(node.id, crypto.randomUUID());
    for (const edge of run.model.edges)
      if (!identity.edges.has(edge.id)) identity.edges.set(edge.id, crypto.randomUUID());
    const model = remapSimulationModel(run.model, identity.nodes, identity.edges);
    if (model.scenarios.some(({ overrides }) => overrides.behaviors)) {
      const library = getBehaviorLibrary(mapping.sourceGraph);
      const definitions = new Map(
        [...library.definitions, ...(run.options.behaviors?.definitions ?? [])].map(
          (definition) => [definition.id, definition],
        ),
      );
      const bindings = new Map(
        [...library.bindings, ...(run.options.behaviors?.bindings ?? [])].map((binding) => [
          binding.id,
          binding,
        ]),
      );
      model.scenarios = remapBehaviorScenarioOverrides(
        model.scenarios,
        [...definitions.values()],
        [...bindings.values()],
        identity.nodes,
      );
    }
    const behaviors = run.options.behaviors
      ? remapSimulationBehaviors(run.options.behaviors, identity.nodes)
      : undefined;
    const id = crypto.randomUUID();
    runIds.set(run.id, id);
    let result: SimulationResult | undefined;
    if (run.result) {
      assertArchivedResult(run.result);
      result = {
        ...remapState(run.result, identity.nodes, identity.edges),
        runId: id,
        modelHash: simulationModelHash(
          resolveScenario(model, scenarioId, demandMultiplier),
          behaviors,
        ),
        finalCapacities: Object.fromEntries(
          Object.entries(run.result.finalCapacities).map(([key, capacity]) => [
            identity.nodes.get(key) ?? key,
            capacity,
          ]),
        ),
        routeMetrics: Object.fromEntries(
          Object.entries(run.result.routeMetrics).map(([route, metric]) => [
            route
              .split(' → ')
              .map((key) => identity.edges.get(key) ?? key)
              .join(' → '),
            metric,
          ]),
        ),
      };
    }
    await db.simulationRuns.add({
      ...run,
      id,
      diagramId: mapping.importedGraph.diagram.id,
      model,
      options: { ...run.options, runId: id, ...(behaviors ? { behaviors } : {}) },
      ...(run.reserveCloses
        ? {
            reserveCloses: run.reserveCloses.map((close) => ({
              ...close,
              nodeId: identity.nodes.get(close.nodeId) ?? close.nodeId,
            })),
          }
        : {}),
      ...(result ? { result } : {}),
    });
  }
  const checkpointIds = new Set<string>();
  for (const checkpoint of checkpoints) {
    if (!object(checkpoint))
      throw new StorageError(422, 'Invalid workspace simulation checkpoint.');
    const runId = runIds.get(checkpoint.runId);
    const mapping = byDiagram.get(checkpoint.diagramId);
    const identity = identities.get(checkpoint.diagramId);
    if (
      !object(checkpoint) ||
      !runId ||
      !mapping ||
      !identity ||
      checkpointIds.has(checkpoint.id) ||
      !Number.isFinite(checkpoint.timeSeconds) ||
      checkpoint.timeSeconds < 0 ||
      checkpoint.state?.timeSeconds !== checkpoint.timeSeconds
    )
      throw new StorageError(422, 'Invalid workspace simulation checkpoint.');
    const run = await db.simulationRuns.get(runId);
    if (run?.diagramId !== mapping.importedGraph.diagram.id)
      throw new StorageError(422, 'Simulation checkpoint belongs to another document.');
    checkpointIds.add(checkpoint.id);
    assertArchivedState(checkpoint.state);
    await db.simulationCheckpoints.add({
      ...checkpoint,
      id: `${runId}:${checkpoint.timeSeconds}`,
      runId,
      diagramId: mapping.importedGraph.diagram.id,
      state: remapState(checkpoint.state, identity.nodes, identity.edges),
    });
  }
}
