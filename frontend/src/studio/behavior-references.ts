import {
  compileStudioBehavior,
  type BehaviorBindings,
  type BehaviorProgram,
} from '../behaviors/language';
import type { StudioProjectV1 } from './document';

type StudioStatement = BehaviorProgram['handlers'][number]['body'][number];
type BodyOperand = Extract<StudioStatement, { kind: 'physics' }>['bodyId'];

export function* studioBehaviorStatements(
  body: readonly StudioStatement[],
): Generator<StudioStatement> {
  for (const statement of body) {
    yield statement;
    if (statement.kind === 'if' || statement.kind === 'repeat')
      yield* studioBehaviorStatements(statement.body);
    if (statement.kind === 'if' && statement.otherwise)
      yield* studioBehaviorStatements(statement.otherwise);
  }
}

type StudioSource = { id: string; version: number; source: string };

export function studioMarkerParameters(program: BehaviorProgram): ReadonlySet<string> {
  const names = new Set<string>();
  for (const { body } of program.handlers)
    for (const statement of studioBehaviorStatements(body))
      if (statement.kind === 'gotoScoreMarker') names.add(statement.target.name);
  return names;
}

export function studioSpritePrograms(
  project: Pick<StudioProjectV1, 'behaviorInstances'>,
  sources: readonly StudioSource[],
): ReadonlyMap<string, BehaviorProgram> {
  const ids = new Set(project.behaviorInstances?.map(({ definitionId }) => definitionId));
  const programs = new Map<string, BehaviorProgram>();
  for (const source of sources) {
    if (!ids.has(source.id)) continue;
    const compiled = compileStudioBehavior(source.source, source.version, 'sprite');
    if (compiled.ok) programs.set(source.id, compiled.program);
  }
  return programs;
}

export interface StudioSpriteActivationIndex {
  readonly bySprite: ReadonlyMap<string, ReadonlySet<string | undefined>>;
  readonly scheduledSprites: ReadonlySet<string>;
}

export function indexStudioSpriteActivations(
  project: Pick<StudioProjectV1, 'behaviorInstances' | 'spans'> | undefined,
  sources: readonly StudioSource[],
): StudioSpriteActivationIndex {
  const bySprite = new Map<string, Set<string | undefined>>();
  const scheduledSprites = new Set(project?.spans.map(({ spriteId }) => spriteId));
  if (!project?.behaviorInstances?.length) return { bySprite, scheduledSprites };
  const programs = studioSpritePrograms(project, sources);
  for (const { enabled, definitionId, spriteId, spanId } of project.behaviorInstances) {
    if (
      !enabled ||
      !programs.get(definitionId)?.handlers.some(({ kind }) => kind === 'spriteActivated')
    )
      continue;
    let scopes = bySprite.get(spriteId);
    if (!scopes) {
      scopes = new Set();
      bySprite.set(spriteId, scopes);
    }
    scopes.add(spanId);
  }
  return { bySprite, scheduledSprites };
}

export function studioSpriteActivationIds(
  project: Pick<StudioProjectV1, 'behaviorInstances' | 'spans'> | undefined,
  sources: readonly StudioSource[],
): ReadonlySet<string> {
  return new Set(indexStudioSpriteActivations(project, sources).bySprite.keys());
}

export function studioSpriteActivationIdsAt(
  index: StudioSpriteActivationIndex,
  activeSpans?: ReadonlyMap<string, { spanId: string }>,
): ReadonlySet<string> {
  const ids = new Set<string>();
  for (const [spriteId, scopes] of index.bySprite) {
    const activeSpan = activeSpans?.get(spriteId)?.spanId;
    if (activeSpan === undefined && index.scheduledSprites.has(spriteId)) continue;
    if (scopes.has(undefined) || scopes.has(activeSpan)) ids.add(spriteId);
  }
  return ids;
}

export function studioStageButtonMarker(
  project: StudioProjectV1,
  spriteId: string,
): string | undefined {
  const sprite = project.sprites.find(({ id }) => id === spriteId);
  const content = project.cast.find(({ id }) => id === sprite?.castId)?.content;
  return content?.kind === 'button' ? content.action.markerId : undefined;
}

/** Follow known text operands and their saved values without executing handlers. */
export function studioBehaviorTargetsBody(
  program: BehaviorProgram,
  bindings: BehaviorBindings,
  bodyId: string,
  spriteBodyId?: string,
): boolean {
  const handlers = program.handlers.map(({ body }) => [...studioBehaviorStatements(body)]);
  const defaults = new Map(
    program.parameters.map(({ name, defaultValue }) => [name, defaultValue]),
  );
  const visited = new Set<BodyOperand>();
  function refers(value: BodyOperand, handler: number): boolean {
    if (visited.has(value)) return false;
    visited.add(value);
    switch (value.kind) {
      case 'literal':
        return value.value === bodyId;
      case 'parameter':
        return (
          (Object.hasOwn(bindings, value.name)
            ? bindings[value.name]
            : defaults.get(value.name)) === bodyId
        );
      case 'field':
        return value.name === 'event.bodyId' && spriteBodyId === bodyId;
      case 'local':
        return handlers[handler].some(
          (item) =>
            item.kind === 'writeLocal' && item.slot === value.slot && refers(item.value, handler),
        );
      case 'property':
        return (
          !!program.properties?.some(
            ({ name, initialValue }) => name === value.name && initialValue === bodyId,
          ) ||
          handlers.some((items, index) =>
            items.some(
              (item) =>
                item.kind === 'writeProperty' &&
                item.name === value.name &&
                refers(item.value, index),
            ),
          )
        );
      default:
        return false;
    }
  }
  return handlers.some((items, index) =>
    items.some(
      (item) =>
        (item.kind === 'physics' || item.kind === 'physicsMembership') &&
        refers(item.bodyId, index),
    ),
  );
}
