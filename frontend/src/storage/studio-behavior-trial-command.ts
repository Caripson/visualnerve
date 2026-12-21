import { getBehaviorLibrary } from '../behaviors/document';
import { getStudioProject, studioBehaviorInstances } from '../studio/document';
import { BEHAVIOR_STUDIO_VERSION, isStudioBehaviorScope } from '../behaviors/language-contract';
import { StorageError } from '../model/errors';
import type { Graph } from '../model/types';
import type { StudioSimulationView } from '../simulation/service';
import {
  evaluateStudioBehaviorTrial,
  studioBehaviorTracePointsToSender,
  studioBehaviorTraceTrialSeed,
} from '../studio/behavior-diagnostics';
import { StudioBridgeCommandError } from '../studio/bridge-authority';
import { assertStudioBridgeVersion } from '../studio/bridge-commands';

const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

function invalid(path: string, message: string): never {
  throw new StudioBridgeCommandError(422, 'STUDIO_INVALID_INPUT', path, message);
}

function record(value: unknown, path: string, keys?: readonly string[]) {
  if (
    value === null ||
    typeof value !== 'object' ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(value)) ||
    (keys && Reflect.ownKeys(value).some((key) => typeof key !== 'string' || !keys.includes(key)))
  )
    invalid(path, 'Supply a valid trial object.');
  return value as Record<string, unknown>;
}

function count(value: unknown, path: string, minimum = 0): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < minimum)
    invalid(path, `Enter a safe integer of at least ${minimum}.`);
  return value;
}

export function studioBehaviorTrialCommand(
  graph: Graph,
  input: unknown,
  getRun: () => StudioSimulationView | undefined,
) {
  const {
    source: selected,
    event,
    parameters,
    listenerSpriteIds,
    spriteGeometry,
    spriteHits,
    keyboard,
    inputState,
    editShortCutsEnabled,
    itemDelimiter,
    clock,
    randomSeed,
    floatPrecision,
    traceSettings,
    timerStartTick,
    frameTempo,
    authoredFrameTempo,
    fields,
    timeoutState,
    timers,
  } = record(input, 'body', [
    'source',
    'event',
    'parameters',
    'listenerSpriteIds',
    'spriteGeometry',
    'spriteHits',
    'keyboard',
    'inputState',
    'editShortCutsEnabled',
    'itemDelimiter',
    'clock',
    'randomSeed',
    'floatPrecision',
    'traceSettings',
    'timerStartTick',
    'frameTempo',
    'authoredFrameTempo',
    'fields',
    'timeoutState',
    'timers',
  ]);
  const { kind } = record(selected, 'source');
  if (kind === 'saved' || event !== undefined) record(event, 'event');
  if (parameters !== undefined) record(parameters, 'parameters');
  const diagramId = graph.diagram.id;
  if (kind === 'saved') {
    const { definitionId, scope, baseVersion } = record(selected, 'source', [
      'kind',
      'definitionId',
      'scope',
      'baseVersion',
    ]);
    if (baseVersion === undefined)
      throw new StudioBridgeCommandError(
        428,
        'VERSION_REQUIRED',
        'source.baseVersion',
        'Read the saved Studio revision before trying a saved source.',
      );
    const revision = count(baseVersion, 'source.baseVersion', 1);
    assertStudioBridgeVersion(graph, revision);
    if (!isStudioBehaviorScope(scope))
      invalid('source.scope', 'Choose sprite, cast, frame, movie or scene scope.');
    if (typeof definitionId !== 'string' || !definitionId.length || definitionId.length > 200)
      invalid('source.definitionId', 'Choose a saved Studio Behavior ID.');
    const definitions = getBehaviorLibrary(graph).definitions;
    const definition = definitions.find(
      ({ id, version }) => id === definitionId && version === BEHAVIOR_STUDIO_VERSION,
    );
    if (!definition) throw new StorageError(404, 'Saved Studio Behavior source not found.');
    const { name, version, source } = definition;
    return {
      diagramId,
      source: { kind, definitionId, name, version, source, scope, baseVersion: revision },
      result: evaluateStudioBehaviorTrial({
        project: getStudioProject(graph),
        source: definition,
        definitions,
        scope,
        event,
        parameters,
        listenerSpriteIds,
        spriteGeometry,
        spriteHits,
        keyboard,
        inputState,
        editShortCutsEnabled,
        itemDelimiter,
        clock,
        randomSeed,
        floatPrecision,
        traceSettings,
        timerStartTick,
        frameTempo,
        authoredFrameTempo,
        fields,
        timeoutState,
        timers,
      }),
    };
  }
  if (kind !== 'captured')
    invalid('source.kind', 'Choose a saved or captured Studio Behavior source.');
  const { runId, snapshotId, traceIndex } = record(selected, 'source', [
    'kind',
    'runId',
    'snapshotId',
    'traceIndex',
  ]);
  if (typeof runId !== 'string' || !uuid.test(runId))
    invalid('source.runId', 'Choose a published Studio run UUID.');
  const snapshot = count(snapshotId, 'source.snapshotId');
  const index = count(traceIndex, 'source.traceIndex');
  const run = getRun();
  if (!run || run.id !== runId)
    throw new StorageError(404, 'Studio run does not exist in this browser.');
  if (run.error || !run.state || run.snapshotId !== snapshot)
    throw new StudioBridgeCommandError(
      409,
      'STUDIO_TRIAL_SNAPSHOT_CONFLICT',
      'source.snapshotId',
      'Read the current published run snapshot before trying a trace row.',
    );
  const row = run.state.behaviors?.trace[index];
  if (!row) invalid('source.traceIndex', 'Choose a trace index in the published snapshot.');
  if (studioBehaviorTracePointsToSender(row))
    throw new StudioBridgeCommandError(
      422,
      'STUDIO_TRIAL_SENDER_TRACE',
      'source.traceIndex',
      'Choose a handler event. This row reports a message delivery without a handler.',
    );
  const definition = run.behaviorSources?.find(({ id }) => id === row.definitionId);
  if (!definition) throw new StorageError(404, 'Captured Studio Behavior source not found.');
  const binding = studioBehaviorInstances(run.project).find(({ id }) => id === row.instanceId);
  const seed = studioBehaviorTraceTrialSeed(
    row,
    definition,
    run.diagramVersion,
    binding?.parameters ?? {},
  );
  const { name, version, source } = definition;
  return {
    diagramId,
    source: {
      kind,
      definitionId: definition.id,
      name,
      version,
      source,
      scope: seed.scope,
      baseVersion: seed.revision,
      runId,
      snapshotId: snapshot,
      traceIndex: index,
      instanceId: row.instanceId,
      traceLocation: { line: row.line, column: row.column },
      ...(row.resumedFromLine && { resumedFromLine: row.resumedFromLine }),
    },
    result: evaluateStudioBehaviorTrial({
      project: run.project,
      source: definition,
      definitions: run.behaviorSources,
      scope: seed.scope,
      event: event === undefined ? seed.event : event,
      parameters: parameters === undefined ? seed.parameters : parameters,
      listenerSpriteIds:
        listenerSpriteIds === undefined ? seed.listenerSpriteIds : listenerSpriteIds,
      spriteGeometry: spriteGeometry === undefined ? seed.spriteGeometry : spriteGeometry,
      spriteHits: spriteHits === undefined ? seed.spriteHits : spriteHits,
      keyboard: keyboard === undefined ? seed.keyboard : keyboard,
      inputState: inputState === undefined ? seed.inputState : inputState,
      clock: clock === undefined ? seed.clock : clock,
      randomSeed: randomSeed === undefined ? seed.randomSeed : randomSeed,
      floatPrecision: floatPrecision === undefined ? seed.floatPrecision : floatPrecision,
      traceSettings: traceSettings === undefined ? seed.traceSettings : traceSettings,
      timerStartTick: timerStartTick === undefined ? seed.timerStartTick : timerStartTick,
      frameTempo: frameTempo === undefined ? seed.frameTempo : frameTempo,
      authoredFrameTempo:
        authoredFrameTempo === undefined ? seed.authoredFrameTempo : authoredFrameTempo,
      itemDelimiter: itemDelimiter === undefined ? seed.itemDelimiter : itemDelimiter,
      editShortCutsEnabled:
        editShortCutsEnabled === undefined ? seed.editShortCutsEnabled : editShortCutsEnabled,
      fields: fields === undefined ? seed.fields : fields,
      timeoutState: timeoutState === undefined ? seed.timeoutState : timeoutState,
      timers: timers === undefined ? seed.timers : timers,
      timerBindingId: seed.timerBindingId,
      directToStageSamples: seed.directToStageSamples,
      spriteDirectToStageSamples: seed.spriteDirectToStageSamples,
      runtimeGifSamples: seed.runtimeGifSamples,
      mediaTrackSamples: seed.mediaTrackSamples,
      mediaCuePositions: seed.mediaCuePositions,
      panoramaSamples: seed.panoramaSamples,
    }),
  };
}
