import type { BehaviorDefinition } from '../behaviors/document';
import {
  BEHAVIOR_STUDIO_VERSION,
  compileStudioBehavior,
  studioInitialListText,
  type BehaviorBindings,
  type BehaviorDiagnostic,
  type BehaviorProgram,
  type BehaviorStudioScope,
} from '../behaviors/language';
import {
  studioScriptKind,
  studioScriptReferences,
  type StudioScriptSource,
} from '../behaviors/studio-scripts';
import { isLingoListType, studioListItems, type LingoList } from '../behaviors/studio-values';
import { StorageError } from '../model/errors';
import type { StudioProjectV1 } from './document';
import { studioFieldCastIds } from './field-placements';

type StudioStatement = BehaviorProgram['handlers'][number]['body'][number];
type StudioOperand = Extract<StudioStatement, { kind: 'setExploreControl' }>['control'];

export const studioBehaviorBindingGroups = [
  ['sprite', 'behaviorInstances'],
  ['frame', 'frameBehaviors'],
  ['movie', 'movieBehaviors'],
  ['scene', 'sceneBehaviors'],
  ['cast', 'castBehaviors'],
] as const;

export type StudioBehaviorCollections = Pick<
  StudioProjectV1,
  (typeof studioBehaviorBindingGroups)[number][1]
>;

export function* studioBehaviorStatements(
  body: readonly StudioStatement[],
): Generator<StudioStatement> {
  for (const statement of body) {
    yield statement;
    if (statement.kind === 'if' || statement.kind === 'repeat')
      yield* studioBehaviorStatements(statement.body);
    if (statement.kind === 'case')
      for (const choice of statement.choices) yield* studioBehaviorStatements(choice.body);
    if (statement.kind === 'if' && statement.otherwise)
      yield* studioBehaviorStatements(statement.otherwise);
  }
}

/** Copy saved dependencies and any complete imports in drafts, in Cast order. Drafts
 * do not replace saved code, so follow their imports as separate roots. */
export function studioScriptSelection(
  definitions: readonly BehaviorDefinition[],
  selection: Iterable<string>,
) {
  const byId = new Map(definitions.map((definition) => [definition.id, definition]));
  const roots = new Set(selection);
  const active = new Set<string>();
  const included = new Set<string>();
  const kinds = new Map<string, ReturnType<typeof studioScriptKind>>();
  function visit(id: string) {
    if (included.has(id)) return;
    const definition = byId.get(id);
    if (!definition) throw new StorageError(422, 'A selected Behavior is no longer available.');
    if (active.has(id))
      throw new StorageError(
        422,
        `Resolve the circular script reference to “${definition.name}” before copying.`,
      );
    if (definition.version === BEHAVIOR_STUDIO_VERSION) {
      active.add(id);
      for (const text of [definition.source, definition.draftSource]) {
        if (!text) continue;
        for (const ref of studioScriptReferences(text)) {
          const target = byId.get(ref.id);
          if (target?.version === BEHAVIOR_STUDIO_VERSION && !kinds.has(ref.id))
            kinds.set(ref.id, studioScriptKind(target.source));
          if (kinds.get(ref.id) !== ref.kind)
            throw new StorageError(
              422,
              `“${definition.name}” needs the saved ${ref.kind} “${ref.id}” for “${ref.alias}” before copying.`,
            );
          if (text === definition.source) visit(ref.id);
          else roots.add(ref.id);
        }
      }
      active.delete(id);
    }
    included.add(id);
  }
  for (const id of roots) visit(id);
  return definitions.filter(({ id }) => included.has(id));
}

export function studioMarkerParameters(program: BehaviorProgram): ReadonlySet<string> {
  const names = new Set<string>();
  for (const { body } of program.handlers)
    for (const statement of studioBehaviorStatements(body))
      if (statement.kind === 'gotoScoreMarker' || statement.kind === 'playScoreMarker')
        names.add(statement.target.name);
  return names;
}

/** Fields are placements. Two sprites sharing one editable Cast member have distinct values. */
export function studioEditableFieldIds(project: Pick<StudioProjectV1, 'cast' | 'sprites'>) {
  const members = studioFieldCastIds(project);
  return new Set(project.sprites.filter(({ castId }) => members.has(castId)).map(({ id }) => id));
}

type SpriteTargetKind = 'timer' | 'message' | 'geometry';
type SpriteTargetRole = 'message recipient' | 'timer target' | 'Stage sprite';

/** When one parameter serves multiple purposes, preserve its existing picker label. */
export function studioSpriteTargetRoles(program: BehaviorProgram, kind?: SpriteTargetKind) {
  const roles = new Map<string, SpriteTargetRole>();
  if (!kind || kind === 'geometry')
    for (const name of program.spriteGeometryParameters ?? []) roles.set(name, 'Stage sprite');
  if (!kind)
    for (const name of program.spriteDirectToStageParameters ?? []) roles.set(name, 'Stage sprite');
  if (!kind) for (const name of program.mediaTrackParameters ?? []) roles.set(name, 'Stage sprite');
  if (!kind) for (const name of program.panoramaParameters ?? []) roles.set(name, 'Stage sprite');
  if (kind === 'geometry') return roles;
  for (const { body } of program.handlers)
    for (const statement of studioBehaviorStatements(body))
      if (statement.kind === 'spriteSend' && !statement.broadcast && kind !== 'timer') {
        for (const target of statement.targets) roles.set(target.name, 'message recipient');
      } else if (statement.kind === 'startTimer' && statement.target && kind !== 'message') {
        if (roles.get(statement.target.name) !== 'message recipient')
          roles.set(statement.target.name, 'timer target');
      }
  return roles;
}

export function studioMessageTargetParameters(
  program: BehaviorProgram,
  kind?: SpriteTargetKind,
): ReadonlySet<string> {
  return new Set(studioSpriteTargetRoles(program, kind).keys());
}

export function validateStudioMessageTargets(
  program: BehaviorProgram,
  parameters: BehaviorBindings,
  sprites: Pick<ReadonlySet<string>, 'has'>,
  allowUnbound = false,
): { name: string; diagnostic: BehaviorDiagnostic } | undefined {
  const targets = studioSpriteTargetRoles(program);
  for (const { name, line, column } of program.parameters) {
    const role = targets.get(name);
    if (!role) continue;
    const target = Object.hasOwn(parameters, name) ? parameters[name] : undefined;
    if (target === undefined && allowUnbound) continue;
    if (typeof target === 'string' && sprites.has(target)) continue;
    return {
      name,
      diagnostic: {
        code: 'binding',
        line,
        column,
        message: `Choose a sprite in this project for the ${role} “${name}”.`,
      },
    };
  }
}

export function studioSpritePrograms(
  project: Pick<StudioProjectV1, 'behaviorInstances'>,
  sources: readonly StudioScriptSource[],
): ReadonlyMap<string, BehaviorProgram> {
  return studioScopedPrograms(project.behaviorInstances, sources, 'sprite');
}

export function studioScopedPrograms(
  instances: readonly { definitionId: string }[] | undefined,
  sources: readonly StudioScriptSource[],
  scope: BehaviorStudioScope,
): ReadonlyMap<string, BehaviorProgram> {
  const ids = new Set(instances?.map(({ definitionId }) => definitionId));
  const programs = new Map<string, BehaviorProgram>();
  for (const source of sources) {
    if (!ids.has(source.id)) continue;
    const compiled = compileStudioBehavior(source.source, source.version, scope, sources);
    if (compiled.ok) programs.set(source.id, compiled.program);
  }
  return programs;
}

export function studioMessageRecipientSource(
  project: StudioBehaviorCollections,
  sources: readonly (StudioScriptSource & { name: string })[],
  target: string | ReadonlySet<string>,
): { name: string; role: SpriteTargetRole } | undefined {
  const matches = (id: unknown) =>
    typeof id === 'string' && (typeof target === 'string' ? id === target : target.has(id));
  for (const [scope, key] of studioBehaviorBindingGroups) {
    const instances = project[key];
    const programs = studioScopedPrograms(instances, sources, scope);
    const recipients = new Map(
      [...programs].map(([id, program]) => [id, studioSpriteTargetRoles(program)]),
    );
    for (const instance of instances ?? []) {
      if ('spriteId' in instance && matches(instance.spriteId)) continue;
      for (const [parameter, role] of recipients.get(instance.definitionId) ?? [])
        if (matches(instance.parameters[parameter])) {
          const source = sources.find(({ id }) => id === instance.definitionId);
          if (source) return { name: source.name, role };
        }
    }
  }
}

export interface StudioSpriteActivationIndex {
  readonly bySprite: ReadonlyMap<string, ReadonlySet<string | undefined>>;
  readonly scheduledSprites: ReadonlySet<string>;
}

export function indexStudioSpriteActivations(
  project: Pick<StudioProjectV1, 'behaviorInstances' | 'spans'> | undefined,
  sources: readonly StudioScriptSource[],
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
  sources: readonly StudioScriptSource[],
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
  return content?.kind === 'button' ? content.action?.markerId : undefined;
}

/** Only values of a property list can be assigned to a repeat iterator. */
export function studioListItemOperands(value: StudioOperand): readonly StudioOperand[] | undefined {
  if (value.kind === 'empty') return [];
  if (value.kind !== 'computed') return;
  if (value.op === 'require') return studioListItemOperands(value.args[0]);
  if (value.op === 'list') return value.args;
  if (value.op === 'createList')
    return value.type === 'propList' ? value.args.filter((_, i) => i % 2 === 1) : value.args;
}

// A copied program can lack source locations. For deletion checks we can still
// inspect its immutable initial values, including nested lists.
function* listStrings(list: LingoList): Generator<string> {
  for (const { item } of list.entries) {
    if (item.type === 'text') yield item.value;
    else if (item.type === 'list' || item.type === 'propList') yield* listStrings(item.value);
  }
}

function* studioReferenceOperands(
  program: BehaviorProgram,
  targetOf: (statement: StudioStatement) => StudioOperand | undefined,
): Generator<StudioOperand> {
  const handlers = program.handlers.map(({ body }) => [...studioBehaviorStatements(body)]);
  const visited = new Set<StudioOperand>();
  function* follow(value: StudioOperand, handler: number): Generator<StudioOperand> {
    if (visited.has(value)) return;
    visited.add(value);
    if (value.kind === 'computed' && value.op === 'require') {
      yield* follow(value.args[0], handler);
      return;
    }
    const items = studioListItemOperands(value);
    if (items) {
      for (const item of items) yield* follow(item, handler);
      return;
    }
    yield value;
    if (value.kind === 'local') {
      for (const statement of handlers[handler]) {
        if (statement.kind === 'writeLocal' && statement.slot === value.slot)
          yield* follow(statement.value, handler);
        if (
          statement.kind === 'repeat' &&
          statement.plan.kind === 'items' &&
          statement.plan.target.kind === 'local' &&
          statement.plan.target.slot === value.slot
        )
          yield* follow(statement.plan.source, handler);
      }
    } else if (value.kind === 'property') {
      const initial = program.properties?.find(({ name }) => name === value.name);
      const texts = initial && studioInitialListText(initial);
      if (texts) yield* texts;
      else if (initial) {
        const entries =
          initial.type === 'list of text'
            ? studioListItems(initial.initialValue)
            : isLingoListType(initial.type)
              ? listStrings(initial.initialValue as LingoList)
              : [];
        for (const item of entries)
          if (typeof item === 'string')
            yield {
              kind: 'literal',
              type: 'text',
              value: item,
              line: initial.line,
              column: initial.column,
            };
      }
      for (const [index, statements] of handlers.entries())
        for (const statement of statements) {
          if (statement.kind === 'writeProperty' && statement.name === value.name)
            yield* follow(statement.value, index);
          if (
            statement.kind === 'repeat' &&
            statement.plan.kind === 'items' &&
            statement.plan.target.kind === 'property' &&
            statement.plan.target.name === value.name
          )
            yield* follow(statement.plan.source, index);
        }
    }
  }
  for (const [index, statements] of handlers.entries()) {
    for (const statement of statements) {
      const target = targetOf(statement);
      if (target) yield* follow(target, index);
    }
  }
}

export function studioBodyOperands(program: BehaviorProgram) {
  return studioReferenceOperands(program, (statement) =>
    statement.kind === 'physics' || statement.kind === 'physicsMembership'
      ? statement.bodyId
      : undefined,
  );
}

export function studioExploreOperands(program: BehaviorProgram) {
  return studioReferenceOperands(program, (statement) =>
    statement.kind === 'setExploreControl' ? statement.control : undefined,
  );
}

function studioReferenceParameters(program: BehaviorProgram, operands: Iterable<StudioOperand>) {
  const names = new Set<string>();
  for (const value of operands) if (value.kind === 'parameter') names.add(value.name);
  return program.parameters.filter(({ name }) => names.has(name));
}

export function studioExploreParameters(program: BehaviorProgram) {
  return studioReferenceParameters(program, studioExploreOperands(program));
}

/** Follow known text operands and their saved values without executing handlers. */
function studioBehaviorTargets(
  program: BehaviorProgram,
  bindings: BehaviorBindings,
  operands: Iterable<StudioOperand>,
  targetId: string,
  fields: Readonly<Record<string, string | undefined>> = {},
): boolean {
  const defaults = new Map(
    program.parameters.map(({ name, defaultValue }) => [name, defaultValue]),
  );
  for (const value of operands) {
    switch (value.kind) {
      case 'global':
      case 'messageArgument':
      case 'call':
      case 'computed':
        // A runtime result could select any member of this command's target collection.
        return true;
      case 'literal':
        if (value.value === targetId) return true;
        break;
      case 'parameter':
        if (
          (Object.hasOwn(bindings, value.name)
            ? bindings[value.name]
            : defaults.get(value.name)) === targetId
        )
          return true;
        break;
      case 'field':
        if (value.name === 'event.textValue' || fields[value.name] === targetId) return true;
        break;
      case 'property':
        if (
          program.properties?.some(
            ({ name, initialValue }) => name === value.name && initialValue === targetId,
          )
        )
          return true;
        break;
    }
  }
  return false;
}

export function studioBehaviorTargetsBody(
  program: BehaviorProgram,
  bindings: BehaviorBindings,
  bodyId: string,
  spriteBodyId?: string,
): boolean {
  return studioBehaviorTargets(program, bindings, studioBodyOperands(program), bodyId, {
    'event.bodyId': spriteBodyId,
  });
}

export function studioBehaviorTargetsExploreControl(
  program: BehaviorProgram,
  bindings: BehaviorBindings,
  controlId: string,
): boolean {
  return studioBehaviorTargets(program, bindings, studioExploreOperands(program), controlId);
}
