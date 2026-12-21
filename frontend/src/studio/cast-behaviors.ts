import {
  getBehaviorLibrary,
  type BehaviorDefinition,
  type BehaviorParameters,
} from '../behaviors/document';
import {
  compileBehavior,
  compileStudioBehavior,
  type BehaviorStudioScope,
} from '../behaviors/language';
import {
  BEHAVIOR_STUDIO_VERSION,
  studioBehaviorScopes,
  type BehaviorContext,
} from '../behaviors/language-contract';
import { studioScriptKind, studioScriptReferences } from '../behaviors/studio-scripts';
import type { Graph } from '../model/types';
import { handlesAudioCastEvent } from './behavior-media';
import type { StudioProjectV1 } from './document';

export type StudioCastBehaviorTarget =
  | { kind: 'library' }
  | { kind: 'model' }
  | { kind: 'cast'; castId: string; bindingId?: string }
  | { kind: 'movie'; bindingId?: string }
  | { kind: 'scene'; sceneId: string; bindingId?: string }
  | { kind: 'sprite'; spriteId: string; bindingId?: string }
  | { kind: 'span'; spriteId: string; spanId: string; bindingId?: string }
  | { kind: 'frame'; sceneId: string; frame: number; bindingId?: string };

type Usage = {
  id: string;
  label: string;
  enabled: boolean;
  target?: StudioCastBehaviorTarget;
  scriptId?: string;
};

const contextNames: Record<BehaviorContext, string> = {
  editor: 'Diagram',
  simulation: 'Model',
  'studio-movie': 'Movie',
  'studio-scene': 'Scene',
  'studio-frame': 'Frame',
  'studio-sprite': 'Sprite',
  'studio-cast': 'Cast',
};

export const studioScopeLabels = {
  sprite: 'Sprite',
  cast: 'Cast',
  frame: 'Frame',
  scene: 'Scene',
  movie: 'Movie',
} as const satisfies Record<BehaviorStudioScope, string>;

export const studioScriptLabels = {
  ...studioScopeLabels,
  module: 'Shared module',
  parent: 'Parent script',
};

/** Audio members can receive cues and end events directly, without a Stage sprite. */
export function studioCastScriptTargets(project?: StudioProjectV1) {
  const sounds = new Set(
    project?.mediaAssets?.filter(({ kind }) => kind === 'audio').map(({ id }) => id),
  );
  const members = project?.cast.filter(({ content }) => content.kind !== 'palette') ?? [];
  const counts = new Map<string, number>();
  for (const { name } of members) counts.set(name, (counts.get(name) ?? 0) + 1);
  return members.map(({ id, name, content }) => ({
    id,
    audio: content.kind === 'media' && sounds.has(content.assetId),
    label: counts.get(name)! > 1 ? `${name} · ${id}` : name,
  }));
}

function scopeFromContexts(contexts: readonly BehaviorContext[]) {
  return contexts.length === 1
    ? studioBehaviorScopes.find((scope) => contexts[0] === `studio-${scope}`)
    : undefined;
}

export function studioScriptScope(
  definition: BehaviorDefinition,
  definitions: readonly BehaviorDefinition[] = [],
) {
  const result = compileStudioBehavior(
    definition.source,
    definition.version,
    undefined,
    definitions,
  );
  return result.ok ? scopeFromContexts(result.program.contexts) : undefined;
}

type BoundTarget = Exclude<StudioCastBehaviorTarget, { kind: 'library' | 'model' }>;

/** Resolve a binding to the editor that owns its parameters and source. */
export function studioCastBindingTargets(project?: StudioProjectV1) {
  const targets = new Map<
    string,
    {
      definitionId: string;
      target: BoundTarget;
      parameters: BehaviorParameters;
    }
  >();
  for (const { id, definitionId, parameters, spriteId, spanId } of project?.behaviorInstances ?? [])
    targets.set(id, {
      definitionId,
      parameters,
      target: spanId
        ? { kind: 'span', spriteId, spanId, bindingId: id }
        : { kind: 'sprite', spriteId, bindingId: id },
    });
  for (const { id, definitionId, parameters, castId } of project?.castBehaviors ?? [])
    targets.set(id, {
      definitionId,
      parameters,
      target: { kind: 'cast', castId, bindingId: id },
    });
  for (const { id, definitionId, parameters, sceneId, frame } of project?.frameBehaviors ?? [])
    targets.set(id, {
      definitionId,
      parameters,
      target: { kind: 'frame', sceneId, frame, bindingId: id },
    });
  for (const { id, definitionId, parameters, sceneId } of project?.sceneBehaviors ?? [])
    targets.set(id, {
      definitionId,
      parameters,
      target: { kind: 'scene', sceneId, bindingId: id },
    });
  for (const { id, definitionId, parameters } of project?.movieBehaviors ?? [])
    targets.set(id, { definitionId, parameters, target: { kind: 'movie', bindingId: id } });
  return targets;
}

/** Reused IDs must not route a captured fault or trace to a different target. */
export function matchingStudioCastTargets(saved: StudioProjectV1, captured: StudioProjectV1) {
  const targets = studioCastBindingTargets(saved);
  const original = studioCastBindingTargets(captured);
  for (const [id, current] of targets) {
    const before = original.get(id);
    if (
      before?.definitionId !== current.definitionId ||
      JSON.stringify(before.target) !== JSON.stringify(current.target)
    )
      targets.delete(id);
  }
  return targets;
}

function describeSource(
  definition: BehaviorDefinition,
  definitions: readonly BehaviorDefinition[],
) {
  const { version, source, draftSource } = definition;
  const compile = (text: string) =>
    version === BEHAVIOR_STUDIO_VERSION
      ? compileStudioBehavior(text, version, undefined, definitions)
      : compileBehavior(text, version);
  const active = compile(source);
  const result = !active.ok && draftSource ? compile(draftSource) : active;
  let contexts = result.ok ? result.program.contexts : [];
  const attachScopes: BehaviorStudioScope[] = [];
  const kind = version === BEHAVIOR_STUDIO_VERSION && studioScriptKind(source);
  if (kind) return { type: studioScriptLabels[kind], contexts, attachScopes };
  if (version === BEHAVIOR_STUDIO_VERSION && active.ok) {
    const scope = scopeFromContexts(active.program.contexts);
    if (active.program.handlers.some((handler) => handler.kind !== 'message' && handler.keyPhase)) {
      // The unbound compiler picks one scope for inspection. A classic key
      // handler can run at several levels, subject to all the other handlers
      // and commands in this same definition.
      for (const candidate of ['sprite', 'cast', 'frame', 'movie'] as const) {
        if (
          scope === candidate ||
          compileStudioBehavior(source, version, candidate, definitions).ok
        )
          attachScopes.push(candidate);
      }
      contexts = attachScopes.map((candidate) => `studio-${candidate}` as const);
    } else if (scope) attachScopes.push(scope);
  }
  const names = contexts.map((context) => contextNames[context]);
  if (result.ok && result.program.handlers.some(({ kind }) => kind === 'run'))
    return { type: 'Workflow', contexts, attachScopes };
  const fallback =
    !result.ok && result.error.code === 'version' ? 'Unsupported language' : 'Behavior';
  return {
    type: names.join(' / ') || fallback,
    contexts,
    attachScopes,
    acceptsAudio: active.ok && handlesAudioCastEvent(active.program),
  };
}

export function studioCastBehaviors(graph: Graph, project: StudioProjectV1 | undefined) {
  const { definitions, bindings } = getBehaviorLibrary(graph);
  const usages = new Map<string, Usage[]>();
  const members = studioCastScriptTargets(project);
  const castNames = new Map(members.map(({ id, label }) => [id, label]));
  const sprites = new Map(project?.sprites.map((sprite) => [sprite.id, sprite]));
  const scenes = new Map(project?.scenes.map((scene) => [scene.id, scene]));
  const spans = new Map(project?.spans.map((span) => [span.id, span]));
  const channels = new Map(project?.channels.map((channel) => [channel.id, channel]));
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
  const addUsage = (definitionId: string, usage: Usage) => {
    const items = usages.get(definitionId);
    if (items) items.push(usage);
    else usages.set(definitionId, [usage]);
  };

  for (const { id, definitionId, spriteId, spanId, enabled } of project?.behaviorInstances ?? []) {
    const sprite = sprites.get(spriteId);
    const span = spanId === undefined ? undefined : spans.get(spanId);
    const channel = span && channels.get(span.channelId);
    const scene = channel && scenes.get(channel.sceneId);
    addUsage(definitionId, {
      id: `${spanId === undefined ? 'sprite' : 'span'}:${id}`,
      enabled,
      label:
        span && sprite && scene
          ? `Span · ${scene.name} · ${sprite.name} · Frames ${span.firstFrame}–${span.endFrame - 1}`
          : sprite
            ? `Sprite · ${sprite.name}`
            : 'Missing sprite',
      target: sprite
        ? span
          ? { kind: 'span', spriteId, spanId: span.id, bindingId: id }
          : { kind: 'sprite', spriteId, bindingId: id }
        : undefined,
    });
  }
  for (const { id, definitionId, castId, enabled } of project?.castBehaviors ?? []) {
    const name = castNames.get(castId);
    addUsage(definitionId, {
      id: `cast:${id}`,
      enabled,
      label: name ? `Cast · ${name}` : 'Missing Cast member',
      target: name ? { kind: 'cast', castId, bindingId: id } : undefined,
    });
  }
  for (const { id, definitionId, sceneId, frame, enabled } of project?.frameBehaviors ?? []) {
    const scene = scenes.get(sceneId);
    addUsage(definitionId, {
      id: `frame:${id}`,
      enabled,
      label: scene ? `${scene.name} · Frame ${frame}` : `Missing scene · Frame ${frame}`,
      target:
        scene && frame >= 0 && frame < scene.frameCount
          ? { kind: 'frame', sceneId, frame, bindingId: id }
          : undefined,
    });
  }
  for (const { id, definitionId, sceneId, enabled } of project?.sceneBehaviors ?? []) {
    const scene = scenes.get(sceneId);
    addUsage(definitionId, {
      id: `scene:${id}`,
      enabled,
      label: scene ? `Scene · ${scene.name}` : 'Missing scene',
      target: scene ? { kind: 'scene', sceneId, bindingId: id } : undefined,
    });
  }
  for (const { id, definitionId, enabled } of project?.movieBehaviors ?? [])
    addUsage(definitionId, {
      id: `movie:${id}`,
      enabled,
      label: 'Movie',
      target: { kind: 'movie', bindingId: id },
    });
  for (const { id, definitionId, nodeId, enabled } of bindings) {
    const node = nodes.get(nodeId);
    addUsage(definitionId, {
      id: `node:${id}`,
      enabled,
      label: node ? `Node · ${node.title}` : 'Missing node',
      target: node ? { kind: 'library' } : undefined,
    });
  }

  for (const definition of definitions) {
    if (definition.version !== BEHAVIOR_STUDIO_VERSION) continue;
    for (const source of new Set([definition.source, definition.draftSource])) {
      if (!source) continue;
      const location = source === definition.source ? 'Script' : 'Draft';
      for (const { id, alias, line } of studioScriptReferences(source))
        addUsage(id, {
          id: `${location}:${definition.id}:${line}`,
          label: `${location} · ${definition.name} · ${alias}`,
          enabled: true,
          scriptId: definition.id,
        });
    }
  }
  return definitions.map((definition) => {
    const {
      type,
      contexts,
      attachScopes,
      acceptsAudio = false,
    } = describeSource(definition, definitions);
    const uses = usages.get(definition.id) ?? [];
    let target: StudioCastBehaviorTarget | undefined;
    if (definition.version === BEHAVIOR_STUDIO_VERSION) {
      const sprite = project?.sprites[0];
      const scene = project?.scenes[0];
      target = uses.find(({ target }) => target && target.kind !== 'library')?.target;
      if (!target && uses.length === 0 && sprite && contexts.includes('studio-sprite'))
        target = { kind: 'sprite', spriteId: sprite.id };
      if (!target && uses.length === 0 && contexts.includes('studio-cast')) {
        const member = members.find(({ audio }) => !audio || acceptsAudio);
        if (member) target = { kind: 'cast', castId: member.id };
      }
      if (!target && uses.length === 0 && scene && contexts.includes('studio-frame'))
        target = { kind: 'frame', sceneId: scene.id, frame: 0 };
      if (!target && uses.length === 0 && scene && contexts.includes('studio-scene'))
        target = { kind: 'scene', sceneId: scene.id };
      if (!target && uses.length === 0 && project && contexts.includes('studio-movie'))
        target = { kind: 'movie' };
    } else {
      target =
        project?.scenes.length &&
        graph.simulation &&
        contexts.includes('simulation') &&
        uses.some(({ target, enabled }) => target?.kind === 'library' && enabled)
          ? { kind: 'model' }
          : { kind: 'library' };
    }
    return { definition, type, uses, target, attachScopes, acceptsAudio };
  });
}
