import { getBehaviorLibrary, type BehaviorDefinition } from '../behaviors/document';
import { compileBehavior, compileStudioBehavior } from '../behaviors/language';
import { BEHAVIOR_STUDIO_VERSION, type BehaviorContext } from '../behaviors/language-contract';
import type { Graph } from '../model/types';
import type { StudioProjectV1 } from './document';

export type StudioCastBehaviorTarget =
  | { kind: 'library' }
  | { kind: 'model' }
  | { kind: 'sprite'; spriteId: string }
  | { kind: 'frame'; sceneId: string; frame: number };

type Usage = {
  id: string;
  label: string;
  enabled: boolean;
  target?: StudioCastBehaviorTarget;
};

const contextNames: Record<BehaviorContext, string> = {
  editor: 'Diagram',
  simulation: 'Model',
  'studio-frame': 'Frame',
  'studio-sprite': 'Sprite',
};

function describeSource(definition: BehaviorDefinition) {
  const { version, source, draftSource } = definition;
  const compile = version === BEHAVIOR_STUDIO_VERSION ? compileStudioBehavior : compileBehavior;
  const active = compile(source, version);
  const result = !active.ok && draftSource ? compile(draftSource, version) : active;
  const contexts = result.ok ? result.program.contexts : [];
  const names = contexts.map((context) => contextNames[context]);
  if (result.ok && result.program.handlers.some(({ kind }) => kind === 'run'))
    return { type: 'Workflow', contexts };
  const fallback =
    !result.ok && result.error.code === 'version' ? 'Unsupported language' : 'Behavior';
  return { type: names.join(' / ') || fallback, contexts };
}

export function studioCastBehaviors(graph: Graph, project: StudioProjectV1 | undefined) {
  const { definitions, bindings } = getBehaviorLibrary(graph);
  const usages = new Map<string, Usage[]>();
  const sprites = new Map(project?.sprites.map((sprite) => [sprite.id, sprite]));
  const scenes = new Map(project?.scenes.map((scene) => [scene.id, scene]));
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
  const addUsage = (definitionId: string, usage: Usage) => {
    const items = usages.get(definitionId);
    if (items) items.push(usage);
    else usages.set(definitionId, [usage]);
  };

  for (const { id, definitionId, spriteId, enabled } of project?.behaviorInstances ?? []) {
    const sprite = sprites.get(spriteId);
    addUsage(definitionId, {
      id: `sprite:${id}`,
      enabled,
      label: sprite ? `Sprite · ${sprite.name}` : 'Missing sprite',
      target: sprite ? { kind: 'sprite', spriteId } : undefined,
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
          ? { kind: 'frame', sceneId, frame }
          : undefined,
    });
  }
  for (const { id, definitionId, nodeId, enabled } of bindings) {
    const node = nodes.get(nodeId);
    addUsage(definitionId, {
      id: `node:${id}`,
      enabled,
      label: node ? `Node · ${node.title}` : 'Missing node',
      target: node ? { kind: 'library' } : undefined,
    });
  }

  return definitions.map((definition) => {
    const { type, contexts } = describeSource(definition);
    const uses = usages.get(definition.id) ?? [];
    let target: StudioCastBehaviorTarget | undefined;
    if (definition.version === BEHAVIOR_STUDIO_VERSION) {
      const sprite = project?.sprites[0];
      const scene = project?.scenes[0];
      target = uses.find(
        ({ target }) => target?.kind === 'sprite' || target?.kind === 'frame',
      )?.target;
      if (!target && uses.length === 0 && sprite && contexts.includes('studio-sprite'))
        target = { kind: 'sprite', spriteId: sprite.id };
      if (!target && uses.length === 0 && scene && contexts.includes('studio-frame'))
        target = { kind: 'frame', sceneId: scene.id, frame: 0 };
    } else {
      target =
        project?.scenes.length &&
        graph.simulation &&
        contexts.includes('simulation') &&
        uses.some(({ target, enabled }) => target?.kind === 'library' && enabled)
          ? { kind: 'model' }
          : { kind: 'library' };
    }
    return { definition, type, uses, target };
  });
}
