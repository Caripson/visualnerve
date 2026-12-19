import { useMemo, useState } from 'react';
import {
  getBehaviorLibrary,
  type BehaviorDefinition,
  type BehaviorParameters,
} from '../behaviors/document';
import { compileBehavior, compileStudioBehavior } from '../behaviors/language';
import {
  BEHAVIOR_STUDIO_VERSION,
  behaviorLanguageContract,
  studioBehaviorLanguageContract,
  type BehaviorContext,
} from '../behaviors/language-contract';
import type { Graph } from '../model/types';
import type { StudioProjectV1 } from './document';

interface ScenarioOverride {
  id: string;
  name: string;
  enabled?: boolean;
  parameters?: BehaviorParameters;
}

interface BindingReview {
  id: string;
  host: string;
  context: Exclude<BehaviorContext, 'editor'>;
  enabled: boolean;
  parameters: BehaviorParameters;
  placement?: string;
  scenarios?: ScenarioOverride[];
}

function reviewBindings(graph: Graph, project: StudioProjectV1) {
  const grouped = new Map<string, BindingReview[]>();
  const scenes = new Map(project.scenes.map(({ id, name }) => [id, name]));
  const sprites = new Map(project.sprites.map(({ id, name }) => [id, name]));
  const members = new Map(project.cast.map(({ id, name }) => [id, name]));
  const spans = new Map(project.spans.map((span) => [span.id, span]));
  const channels = new Map(project.channels.map((channel) => [channel.id, channel]));
  const nodes = new Map(graph.nodes.map(({ id, title }) => [id, title]));
  const overrides = new Map<string, ScenarioOverride[]>();
  for (const { id, name, overrides: scenario } of graph.simulation?.scenarios ?? []) {
    for (const [bindingId, change] of Object.entries(scenario.behaviors ?? {})) {
      const current = overrides.get(bindingId);
      if (current) current.push({ id, name, ...change });
      else overrides.set(bindingId, [{ id, name, ...change }]);
    }
  }
  function add(definitionId: string, binding: BindingReview) {
    const current = grouped.get(definitionId);
    if (current) current.push(binding);
    else grouped.set(definitionId, [binding]);
  }
  for (const {
    id,
    definitionId,
    spriteId,
    spanId,
    enabled,
    parameters,
  } of project.behaviorInstances ?? []) {
    const span = spanId === undefined ? undefined : spans.get(spanId);
    const channel = span && channels.get(span.channelId);
    add(definitionId, {
      id,
      host: `${span ? 'Score span' : 'Stage sprite'} · ${sprites.get(spriteId) ?? spriteId}`,
      context: 'studio-sprite',
      enabled,
      parameters,
      ...(span && channel
        ? {
            placement: `${scenes.get(channel.sceneId)} · ${channel.name} · Frames ${span.firstFrame}–${span.endFrame - 1}`,
          }
        : {}),
    });
  }
  for (const { id, definitionId, castId, enabled, parameters } of project.castBehaviors ?? [])
    add(definitionId, {
      id,
      host: `Cast · ${members.get(castId) ?? castId}`,
      context: 'studio-cast',
      enabled,
      parameters,
    });
  for (const { id, definitionId, sceneId, frame, enabled, parameters } of project.frameBehaviors ??
    []) {
    add(definitionId, {
      id,
      host: `Score frame · ${scenes.get(sceneId) ?? sceneId} · Frame ${frame}`,
      context: 'studio-frame',
      enabled,
      parameters,
    });
  }
  for (const { id, definitionId, sceneId, enabled, parameters } of project.sceneBehaviors ?? [])
    add(definitionId, {
      id,
      host: `Scene · ${scenes.get(sceneId) ?? sceneId}`,
      context: 'studio-scene',
      enabled,
      parameters,
    });
  for (const { id, definitionId, enabled, parameters } of project.movieBehaviors ?? [])
    add(definitionId, { id, host: 'Movie', context: 'studio-movie', enabled, parameters });
  for (const { id, definitionId, nodeId, enabled, parameters } of getBehaviorLibrary(graph)
    .bindings) {
    add(definitionId, {
      id,
      host: `Model node · ${nodes.get(nodeId) ?? nodeId}`,
      context: 'simulation',
      enabled,
      parameters,
      scenarios: overrides.get(id),
    });
  }
  return grouped;
}

function ParameterValues({
  defaults,
  parameters,
  overrides,
}: {
  defaults: BehaviorParameters;
  parameters: BehaviorParameters;
  overrides?: BehaviorParameters;
}) {
  const values = Object.entries({ ...defaults, ...parameters, ...overrides });
  if (!values.length) return null;
  return (
    <dl>
      {values.map(([name, value]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>
            <code className="studio-player-behavior-value">{JSON.stringify(value)}</code>
            {overrides && Object.hasOwn(overrides, name)
              ? ' · Scenario override'
              : !Object.hasOwn(parameters, name) && ' · Source default'}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function status(enabled: boolean) {
  return enabled ? 'Enabled' : 'Disabled';
}

function eventName(kind: string) {
  return (
    kind[0].toUpperCase() + kind.slice(1).replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`)
  );
}

function SourceReview({
  definition,
  definitions,
  bindings,
}: {
  definition: BehaviorDefinition;
  definitions: readonly BehaviorDefinition[];
  bindings: readonly BindingReview[];
}) {
  const [open, setOpen] = useState(false);
  const { name, version, source } = definition;
  const isStudio = version === BEHAVIOR_STUDIO_VERSION;
  const compiled = useMemo(() => {
    if (!open) return;
    return isStudio
      ? compileStudioBehavior(source, version, undefined, definitions)
      : compileBehavior(source, version);
  }, [open, source, version, isStudio, definitions]);
  const program = compiled?.ok ? compiled.program : undefined;
  const contract = isStudio ? studioBehaviorLanguageContract() : behaviorLanguageContract(version);
  const defaults = Object.fromEntries(
    (program?.parameters ?? []).flatMap(({ name, defaultValue }) =>
      defaultValue === undefined ? [] : [[name, defaultValue] as const],
    ),
  );
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>
        {name} · Version {version}
      </summary>
      <pre>{source}</pre>
      {program?.imports?.map(({ alias, id }) => (
        <p key={alias}>
          {alias} → {definitions.find((item) => item.id === id)?.name} · {id}
        </p>
      ))}
      {open &&
        bindings.map(({ id, host, context, enabled, parameters, placement, scenarios }) => {
          const events = program?.handlers
            .filter(({ kind }) => contract?.events[kind]?.context === context)
            .map((handler) =>
              handler.kind === 'message'
                ? `Message ${JSON.stringify(handler.name)}`
                : eventName(handler.kind),
            );
          return (
            <details key={id}>
              <summary>{host}</summary>
              {placement && <p>{placement}</p>}
              {!!events?.length && <p>Events · {events.join(', ')}</p>}
              <p>
                {context === 'simulation' && 'Base scenario · '}
                {status(enabled)}
              </p>
              <ParameterValues defaults={defaults} parameters={parameters} />
              {scenarios?.map(
                ({ id: scenarioId, name, enabled: activation, parameters: overrides }) =>
                  (activation ?? enabled) ? (
                    <details key={scenarioId}>
                      <summary>{name} · Enabled</summary>
                      <ParameterValues
                        defaults={defaults}
                        parameters={parameters}
                        overrides={overrides}
                      />
                    </details>
                  ) : (
                    <p key={scenarioId}>{name} · Disabled</p>
                  ),
              )}
            </details>
          );
        })}
    </details>
  );
}

export function StudioPlayerBehaviorReview({
  graph,
  project,
}: {
  graph: Graph;
  project: StudioProjectV1;
}) {
  const [open, setOpen] = useState(false);
  const { definitions } = getBehaviorLibrary(graph);
  const bindings = useMemo(
    () => (open ? reviewBindings(graph, project) : undefined),
    [open, graph, project],
  );
  if (!definitions.length) return null;
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Included Behavior sources</summary>
      {bindings &&
        definitions.map((definition) => (
          <SourceReview
            key={definition.id}
            definition={definition}
            definitions={definitions}
            bindings={bindings.get(definition.id) ?? []}
          />
        ))}
    </details>
  );
}
