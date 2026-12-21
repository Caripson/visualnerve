import type { BehaviorDefinition } from '../behaviors/document';
import {
  compileStudioBehavior,
  studioInitialListText,
  studioTimerInstanceMethods,
  type BehaviorBindings,
  type BehaviorLocation,
  type BehaviorParameter,
  type BehaviorProgram,
  type BehaviorValue,
} from '../behaviors/language';
import type { StudioProjectV1 } from './document';
import {
  BEHAVIOR_STUDIO_VERSION,
  isStudioSpriteHitReader,
  isStudioFieldText,
  studioTextPointReaders,
} from '../behaviors/language-contract';
import { behaviorLineBreak, scanBehaviorLine } from '../behaviors/source-lexer';
import {
  rewriteStudioScriptReferences,
  type StudioScriptSource,
} from '../behaviors/studio-scripts';
import { StorageError } from '../model/errors';
import {
  studioBehaviorBindingGroups,
  studioBehaviorStatements,
  studioListItemOperands,
  type StudioBehaviorCollections,
} from './behavior-references';

type Statement = BehaviorProgram['handlers'][number]['body'][number];
type Expression = Extract<Statement, { kind: 'setExploreControl' }>['control'];
type Condition = Extract<Statement, { kind: 'if' }>['conditions'][number];
type IdentityCollection =
  | 'bodies'
  | 'exploreControls'
  | 'colliders'
  | 'cast'
  | 'sprites'
  | 'scenes'
  | 'spans'
  | 'markers'
  | keyof StudioBehaviorCollections;
type ReferenceMaps = Readonly<
  Partial<{ [Key in IdentityCollection]: ReadonlyMap<string, string> }> & {
    soundNames?: ReadonlyMap<string, string>;
  }
>;
export type StudioBehaviorReferenceTarget =
  | Exclude<IdentityCollection, keyof StudioBehaviorCollections>
  | 'senderBindings';

export type StudioBehaviorEventTarget = Exclude<
  StudioBehaviorReferenceTarget,
  'exploreControls' | 'markers'
>;

const eventTargets: ReadonlyMap<string, StudioBehaviorEventTarget> = new Map([
  ['event.bodyId', 'bodies'],
  ['event.otherBodyId', 'bodies'],
  ['event.colliderId', 'colliders'],
  ['event.otherColliderId', 'colliders'],
  ['event.castId', 'cast'],
  ['event.spriteId', 'sprites'],
  ['event.senderSpriteId', 'sprites'],
  ['fieldFocus()', 'sprites'],
  ['spriteConstraint()', 'sprites'],
  ['event.sceneId', 'scenes'],
  ['event.spanId', 'spans'],
  ['event.senderBindingId', 'senderBindings'],
]);

export class StudioBehaviorReferenceRemapError extends Error implements BehaviorLocation {
  readonly line: number;
  readonly column: number;

  constructor(
    { line, column }: BehaviorLocation,
    message: string,
    readonly field: 'source' | 'draftSource' = 'source',
  ) {
    super(message);
    this.name = 'StudioBehaviorReferenceRemapError';
    this.line = line;
    this.column = column;
  }
}

type LiteralOrigin = BehaviorLocation & { value: string; declarationInitializer?: true };
type ValueOrigins = {
  literals: Set<LiteralOrigin>;
  parameters: Set<string>;
  fields: Set<string>;
  computed?: BehaviorLocation;
  iterated?: true;
};
type EventComparison = {
  targets: ReadonlySet<StudioBehaviorEventTarget>;
  identity: ValueOrigins;
};
type ReferenceUse = StudioBehaviorReferenceTarget | EventComparison;
type CrossDomainComparison = {
  left: ReadonlySet<StudioBehaviorEventTarget>;
  right: ReadonlySet<StudioBehaviorEventTarget>;
  location: BehaviorLocation;
};

function localKey(slot: number) {
  return `local:${slot}`;
}

function propertyKey(name: string) {
  return `property:${name}`;
}

function aliasKey(value: Expression) {
  if (value.kind === 'local') return localKey(value.slot);
  if (value.kind === 'property') return propertyKey(value.name);
}

function referencedEventDomains({ fields }: ValueOrigins) {
  return new Set(
    [...fields].map((field) => eventTargets.get(field)).filter((target) => target !== undefined),
  );
}

// A shared function can read a field through private state or an argument, outside
// the binding's source. Follow method overrides without importing unrelated scripts.
function sharedFieldReader(
  program: BehaviorProgram,
  alias: string,
  method: string | undefined,
  flag: 'usesFields' | 'usesTextPoints',
) {
  let owner = program.imports?.find((item) => item.alias === alias);
  if (method?.startsWith('ancestor.')) {
    owner = owner?.program.imports?.find((item) => item.inherited);
    method = method.slice('ancestor.'.length);
  }
  while (owner) {
    for (const fn of owner.program.functions ?? []) {
      if (fn.name === method) return !!fn[flag];
      if (method === undefined && fn[flag]) return true;
    }
    owner = owner.program.imports?.find((item) => item.inherited);
  }
  return false;
}

type FieldRole = 'read' | 'focus' | 'point';

/** Match the Cast text placements eligible for a point sample during playback. */
export function studioPointTextIds(project: Pick<StudioProjectV1, 'cast' | 'sprites'>) {
  const members = new Set(
    project.cast
      .filter(({ content }) => content.kind === 'text' && isStudioFieldText(content.text))
      .map(({ id }) => id),
  );
  return new Set(project.sprites.filter(({ castId }) => members.has(castId)).map(({ id }) => id));
}

function analyzeStudioReferences(program: BehaviorProgram) {
  const scopes = [...program.handlers, ...(program.functions ?? [])];
  const statements = scopes.flatMap(({ body }) => [...studioBehaviorStatements(body)]);
  const properties = new Map<string, LiteralOrigin>();
  const listInitializers = new Map<string, readonly Expression[]>();
  const writes = new Map<string, Expression[]>();
  const inputs = new Map<string, BehaviorLocation>();
  const targets = new Map<Expression, ReferenceUse>();
  const fieldTargets = new Map<Expression, FieldRole>();
  const activeFieldTargets = new Set<Expression>();
  let sharedFields = false;
  let sharedTextPoints = false;
  function sharedTarget(alias: string, method?: string) {
    sharedFields ||= sharedFieldReader(program, alias, method, 'usesFields');
    sharedTextPoints ||=
      !!program.usesTextPoints && sharedFieldReader(program, alias, method, 'usesTextPoints');
  }
  function fieldTarget(operand: Expression, role: FieldRole) {
    fieldTargets.set(operand, role);
    targets.set(operand, 'sprites');
  }
  function recordWrite(key: string, value: Expression) {
    const earlier = writes.get(key);
    if (earlier) earlier.push(value);
    else writes.set(key, [value]);
  }
  // An ID can be compared inside a helper even if its caller only displays the result.
  // Treat each argument as a possible write to the function's unique local slot.
  const sharedCalls: Expression[] = [];
  // Logical expressions can contain ID comparisons anywhere a boolean is
  // accepted. Inspect both branches even when execution would short-circuit.
  const conditions: Condition[] = [];
  const functions = new Map(program.functions?.map((fn) => [fn.name, fn]));
  const activeFunctions = new Set<string>();
  function indexExpressions(value: unknown, active: boolean) {
    if (!value || typeof value !== 'object') return;
    const expression = value as Expression | Statement;
    if (expression.kind === 'logical' || expression.kind === 'if') {
      conditions.push(...expression.conditions);
    } else if (expression.kind === 'repeat' && expression.plan.kind === 'while') {
      conditions.push(...expression.plan.conditions);
    } else if (expression.kind === 'call') {
      if (
        (expression.media === 'mostRecentCuePoint' || expression.media === 'isPastCuePoint') &&
        expression.args[0].type === 'text'
      )
        targets.set(expression.args[0], 'sprites');
      if (
        expression.panorama ||
        expression.mediaTrack ||
        (expression.spriteDirectToStage && expression.args[0].type === 'text')
      )
        targets.set(expression.args[0], 'sprites');
      if (expression.spriteGeometry) {
        targets.set(expression.args[0], 'sprites');
        if (isStudioSpriteHitReader(expression.name)) targets.set(expression.args[1], 'sprites');
      }
      if (expression.field && expression.args[0]) {
        fieldTarget(
          expression.args[0],
          Object.hasOwn(studioTextPointReaders, expression.name) ? 'point' : 'read',
        );
        if (active) activeFieldTargets.add(expression.args[0]);
      }
      const separator = expression.name.indexOf('.');
      if (separator > 0) {
        sharedCalls.push(expression);
        if (active && program.usesFields)
          sharedTarget(expression.name.slice(0, separator), expression.name.slice(separator + 1));
      } else if (active && functions.has(expression.name)) activeFunctions.add(expression.name);
      functions.get(expression.name)?.args.forEach(({ slot }, index) => {
        const key = localKey(slot);
        recordWrite(key, expression.args[index]);
        inputs.set(key, expression);
      });
    }
    for (const child of Object.values(value)) indexExpressions(child, active);
  }
  for (const { body } of program.handlers) indexExpressions(body, true);
  // Visiting reachable functions first closes over nested calls. Keep unused
  // definitions remappable without letting them publish additional scenes.
  for (const name of activeFunctions) indexExpressions(functions.get(name)!.body, true);
  for (const [name, fn] of functions)
    if (!activeFunctions.has(name)) indexExpressions(fn.body, false);

  for (const property of program.properties ?? []) {
    const items = studioInitialListText(property);
    if (items) listInitializers.set(propertyKey(property.name), items);
    if (typeof property.initialValue === 'string') {
      properties.set(propertyKey(property.name), {
        line: property.line,
        column: property.column,
        value: property.initialValue,
        declarationInitializer: true,
      });
    }
  }
  for (const statement of statements) {
    if (statement.kind !== 'writeLocal' && statement.kind !== 'writeProperty') continue;
    const { value } = statement;
    const key =
      statement.kind === 'writeLocal' ? localKey(statement.slot) : propertyKey(statement.name);
    recordWrite(key, value);
  }

  // An item loop assigns each value and leaves the property keys untouched.
  // Follow literal lists through aliases. A transformed list or a stored
  // collection without item locations cannot safely supply replacement tokens.
  const iterators = new Set<string>();
  const forwarded = new Set<Expression>();
  for (const statement of statements) {
    if (statement.kind !== 'repeat' || statement.plan.kind !== 'items') continue;
    const { target, source } = statement.plan;
    if (target.kind === 'global') continue;
    const key = target.kind === 'local' ? localKey(target.slot) : propertyKey(target.name);
    iterators.add(key);
    const pending = [source];
    const seen = new Set<string>();
    while (pending.length) {
      const current = pending.pop()!;
      const items = studioListItemOperands(current);
      const alias = aliasKey(current);
      if (items) {
        forwarded.add(current);
        for (const item of items) {
          recordWrite(key, item);
          if (aliasKey(item) || item.kind === 'parameter') forwarded.add(item);
        }
      } else if (
        alias &&
        !inputs.has(alias) &&
        (listInitializers.has(alias) || (current.kind === 'local' && writes.has(alias)))
      ) {
        forwarded.add(current);
        if (seen.has(alias)) continue;
        seen.add(alias);
        for (const item of listInitializers.get(alias) ?? []) recordWrite(key, item);
        pending.push(...(writes.get(alias) ?? []));
      } else {
        inputs.set(key, current);
        recordWrite(key, current);
      }
    }
  }

  const cache = new Map<Expression, ValueOrigins>();
  function origins(operand: Expression): ValueOrigins {
    const cached = cache.get(operand);
    if (cached) return cached;
    const result: ValueOrigins = { literals: new Set(), parameters: new Set(), fields: new Set() };
    const visited = new Set<string>();
    const pending = [operand];
    while (pending.length) {
      const current = pending.pop()!;
      if (current.kind === 'literal' && typeof current.value === 'string') {
        result.literals.add(current as LiteralOrigin);
      } else if (current.kind === 'parameter') {
        result.parameters.add(current.name);
      } else if (current.kind === 'field') {
        result.fields.add(current.name);
        // A message can arrive from any sender. Its payload has no declared ID domain.
        if (current.name === 'event.textValue') result.computed ??= current;
      } else if (current.kind === 'global') {
        // Other attachments can replace the value between any two handler calls.
        result.computed ??= current;
      } else if (current.kind === 'messageArgument') {
        result.computed ??= current;
        pending.push(current.index);
      } else if (current.kind === 'call') {
        if (current.field && current.name === 'fieldFocus') {
          result.fields.add('fieldFocus()');
          continue;
        }
        if (current.spriteGeometry && current.name === 'spriteConstraint') {
          result.fields.add('spriteConstraint()');
          continue;
        }
        // Arguments can reveal the affected event domain, never the ID returned by a call.
        result.computed ??= current;
        // Field contents, geometry and camera readings do not carry the sprite's identity.
        if (
          !current.field &&
          !current.spriteGeometry &&
          !current.panorama &&
          !current.mediaTrack &&
          !current.spriteDirectToStage
        )
          pending.push(...current.args);
      } else if (current.kind === 'computed') {
        // The compiler inserts a runtime type check for an inferred iterator.
        // Its text value still comes directly from the list.
        if (current.op !== 'require' || !iterators.has(aliasKey(current.args[0]) ?? ''))
          result.computed ??= current;
        pending.push(...current.args);
      } else if (current.kind === 'arithmetic') {
        pending.push(current.first, ...current.operations.map(({ operand }) => operand));
      } else if (current.kind === 'sum') {
        pending.push(...current.terms);
      } else if (current.kind === 'logical') {
        // The comparison consumes any IDs. Only a boolean reaches its caller.
        continue;
      } else {
        const key = aliasKey(current);
        if (!key || visited.has(key)) continue;
        visited.add(key);
        if (iterators.has(key)) result.iterated = true;
        result.computed ??= inputs.get(key);
        const initial = properties.get(key);
        if (initial) result.literals.add(initial);
        pending.push(...(listInitializers.get(key) ?? []));
        pending.push(...(writes.get(key) ?? []));
      }
    }
    cache.set(operand, result);
    return result;
  }

  const crossDomainComparisons: CrossDomainComparison[] = [];
  const computedComparisons = new Map<StudioBehaviorEventTarget, BehaviorLocation>();
  // Another script can compare a shared value to a private literal or retain it for
  // a later event. Its caller cannot safely rewrite IDs in that separate source.
  function recordSharedValue(value: Expression) {
    for (const domain of referencedEventDomains(origins(value)))
      computedComparisons.set(domain, value);
  }
  for (const call of sharedCalls) recordSharedValue(call);
  for (const statement of statements) {
    switch (statement.kind) {
      case 'case': {
        const { selector } = statement;
        if (selector.type !== 'text' && selector.type !== 'dynamic') break;
        // A label acts like the right side of ==. The reverse comparison
        // has one shared selector, so collect every label before rewriting it.
        const source = origins(selector);
        const domains = referencedEventDomains(source);
        const labels: ValueOrigins = {
          literals: new Set(),
          parameters: new Set(),
          fields: new Set(),
        };
        for (const choice of statement.choices) {
          for (const label of choice.labels) {
            if (label.type !== 'text' && label.type !== 'dynamic') continue;
            const candidate = origins(label);
            const other = referencedEventDomains(candidate);
            if (source.computed || candidate.computed) {
              for (const domain of [...domains, ...other])
                computedComparisons.set(domain, source.computed ?? candidate.computed!);
            } else if (domains.size && (candidate.literals.size || candidate.parameters.size))
              targets.set(label, { targets: domains, identity: source });
            for (const literal of candidate.literals) labels.literals.add(literal);
            for (const name of candidate.parameters) labels.parameters.add(name);
            for (const field of candidate.fields) labels.fields.add(field);
            labels.computed ??= candidate.computed;
          }
        }
        const other = referencedEventDomains(labels);
        if (domains.size && other.size)
          crossDomainComparisons.push({ left: domains, right: other, location: selector });
        if (other.size && (source.literals.size || source.parameters.size)) {
          if (labels.computed) {
            for (const domain of other) computedComparisons.set(domain, labels.computed);
          } else targets.set(selector, { targets: other, identity: labels });
        }
        break;
      }
      case 'repeat':
        if (statement.plan.kind === 'items' && statement.plan.target.kind === 'global')
          recordSharedValue(statement.plan.source);
        break;
      case 'writeGlobal':
        recordSharedValue(statement.value);
        break;
      case 'invoke':
        recordSharedValue(statement.method);
        for (const argument of statement.args) recordSharedValue(argument);
        if (program.usesFields) {
          const method =
            statement.method.kind === 'literal' ? String(statement.method.value) : undefined;
          for (const alias of statement.receivers)
            sharedTarget(alias, statement.ancestor && method ? 'ancestor.' + method : method);
        }
        break;
      case 'physics':
      case 'physicsMembership':
        targets.set(statement.bodyId, 'bodies');
        break;
      case 'setExploreControl':
        targets.set(statement.control, 'exploreControls');
        break;
      case 'setSpriteConstraint':
      case 'pauseGif':
      case 'resumeGif':
      case 'rewindGif':
      case 'setPan':
      case 'setTilt':
      case 'setPanoramaNode':
      case 'setFieldOfView':
      case 'enableHotspot':
      case 'setGifFrame':
      case 'setSpriteDirectToStage':
      case 'setTrackEnabled':
      case 'setMovieRate':
      case 'setMovieStartTime':
      case 'setMovieStopTime':
      case 'setMovieTime':
        if (statement.target) targets.set(statement.target, 'sprites');
        break;
      case 'scrollByLine':
      case 'scrollByPage':
      case 'setScrollTop':
        fieldTarget(statement.target, 'read');
        activeFieldTargets.add(statement.target);
        break;
      case 'setFieldFocus':
        fieldTarget(statement.target, 'focus');
        activeFieldTargets.add(statement.target);
        break;
      case 'startTimer':
        if (statement.target) targets.set(statement.target, 'sprites');
        if (statement.instance) {
          const receiver = program.imports?.find(({ alias }) => alias === statement.instance);
          if (receiver)
            for (const fn of studioTimerInstanceMethods(receiver.program)) {
              sharedFields ||= !!fn.usesFields;
              sharedTextPoints ||= !!fn.usesTextPoints;
            }
        }
        recordSharedValue(statement.name);
        break;
      case 'setTimerPeriod':
      case 'cancelTimer':
        recordSharedValue(statement.name);
        break;
      case 'spriteSend':
        for (const target of statement.targets) targets.set(target, 'sprites');
        for (const argument of statement.args) recordSharedValue(argument);
        break;
      case 'gotoScoreMarker':
      case 'playScoreMarker':
        targets.set(statement.target, 'markers');
        break;
    }
  }
  for (const condition of conditions) {
    const leftOrigins = origins(condition.left);
    const rightOrigins = condition.kind === 'comparison' ? origins(condition.right) : undefined;
    const computed = leftOrigins.computed ?? rightOrigins?.computed;
    if (computed) {
      for (const source of [leftOrigins, rightOrigins]) {
        if (!source) continue;
        for (const domain of referencedEventDomains(source))
          computedComparisons.set(domain, computed);
      }
      continue;
    }
    if (
      !rightOrigins ||
      condition.kind !== 'comparison' ||
      (condition.left.type !== 'text' && !leftOrigins.iterated)
    )
      continue;
    const { left, right } = condition;
    const leftDomains = referencedEventDomains(leftOrigins);
    const rightDomains = referencedEventDomains(rightOrigins);
    if (leftDomains.size && (rightOrigins.literals.size || rightOrigins.parameters.size))
      targets.set(right, { targets: leftDomains, identity: leftOrigins });
    if (rightDomains.size && (leftOrigins.literals.size || leftOrigins.parameters.size))
      targets.set(left, { targets: rightDomains, identity: rightOrigins });
    if (leftDomains.size && rightDomains.size)
      crossDomainComparisons.push({ left: leftDomains, right: rightDomains, location: left });
  }
  for (const operand of fieldTargets.keys()) {
    const source = origins(operand);
    // Arguments of a standalone module have no call sites in the definition
    // itself. A caller could supply any ID, just as a received message could.
    if (
      (!source.literals.size && !source.parameters.size && !source.fields.size) ||
      [...source.fields].some((name) => eventTargets.get(name) !== 'sprites')
    )
      source.computed ??= operand;
  }
  return {
    statements,
    forwarded,
    targets,
    fieldTargets,
    activeFieldTargets,
    sharedFields,
    sharedTextPoints,
    origins,
    crossDomainComparisons,
    computedComparisons,
  };
}

function activeFieldReferences(program: BehaviorProgram) {
  if (
    !program.usesFields &&
    !program.handlers.some(({ body }) =>
      [...studioBehaviorStatements(body)].some(
        (statement) =>
          statement.kind === 'setFieldFocus' ||
          (statement.kind === 'startTimer' && statement.instance),
      ),
    )
  )
    return { references: [], computed: false, allTextPoints: false };
  const { activeFieldTargets, fieldTargets, sharedFields, sharedTextPoints, origins } =
    analyzeStudioReferences(program);
  const references = [...activeFieldTargets].map((operand) => ({
    ...origins(operand),
    role: fieldTargets.get(operand)!,
  }));
  const computed = sharedFields || references.some(({ computed }) => computed);
  const allTextPoints =
    sharedTextPoints ||
    references.some(
      ({ role, computed, fields }) => role === 'point' && (!!computed || fields.size > 0),
    );
  return { references, computed, allTextPoints };
}

/** Reading a field requires a placement even if the same parameter also sets focus. */
export function studioFieldParameterRoles(program: BehaviorProgram) {
  const roles = new Map<string, FieldRole>();
  for (const reference of activeFieldReferences(program).references) {
    if (reference.computed) continue;
    for (const name of reference.parameters) {
      const previous = roles.get(name);
      // A shared parameter must satisfy every role. Focus modes and static
      // labels are valid only when the parameter serves that one purpose.
      roles.set(name, previous && previous !== reference.role ? 'read' : reference.role);
    }
  }
  return roles;
}

/** Compile once per definition. Resolve each placement's saved overrides separately. */
export function studioFieldDependencies(program: BehaviorProgram) {
  const { references, computed, allTextPoints } = activeFieldReferences(program);
  const defaults = new Map(
    program.parameters.map(({ name, defaultValue }) => [name, defaultValue]),
  );
  return (bindings: BehaviorBindings, validate?: (id: string, point: boolean) => void) => {
    const ids = new Set<string>();
    let pointIds: Set<string> | undefined;
    for (const reference of references) {
      if (reference.computed) continue;
      const add = (value: unknown) => {
        if (typeof value !== 'string') return;
        if (reference.role === 'focus' && (value === 'score' || value === 'disabled')) return;
        validate?.(value, reference.role === 'point');
        if (reference.role === 'point') (pointIds ??= new Set()).add(value);
        ids.add(value);
      };
      // Empty local or property initializers may be replaced before use.
      for (const { value } of reference.literals) if (value) add(value);
      for (const name of reference.parameters)
        add(Object.hasOwn(bindings, name) ? bindings[name] : defaults.get(name));
    }
    return {
      ids,
      computed,
      ...(pointIds && { pointIds }),
      ...(allTextPoints && { allTextPoints: true }),
    };
  };
}

/** A mixed alias can still read the event identity on one path. */
export function* studioBehaviorEventReferences(program: BehaviorProgram) {
  const {
    statements,
    targets,
    origins,
    computedComparisons,
    fieldTargets,
    sharedFields,
    sharedTextPoints,
  } = analyzeStudioReferences(program);
  if (
    statements.some(
      ({ kind }) =>
        kind === 'setSpriteEditable' ||
        kind === 'setMemberEditable' ||
        kind === 'setFieldText' ||
        kind === 'setSelectedText' ||
        kind === 'setFieldSelection',
    )
  )
    yield {
      target: 'sprites' as const,
      field: true,
      self: true,
      computed: false,
      literals: new Set<LiteralOrigin>(),
      parameters: new Set<string>(),
    };
  if (sharedFields)
    yield {
      target: 'sprites' as const,
      field: true,
      point: sharedTextPoints,
      computed: true,
      literals: new Set<LiteralOrigin>(),
      parameters: new Set<string>(),
    };
  for (const operand of fieldTargets.keys()) {
    const { literals, parameters, computed, fields } = origins(operand);
    yield {
      target: 'sprites' as const,
      field: fieldTargets.get(operand) !== 'point',
      point: fieldTargets.get(operand) === 'point',
      self: fields.has('event.spriteId'),
      literals,
      parameters,
      computed: !!computed,
    };
  }
  for (const target of computedComparisons.keys())
    yield {
      target,
      computed: true,
      literals: new Set<LiteralOrigin>(),
      parameters: new Set<string>(),
    };
  for (const [operand, use] of targets) {
    if (typeof use === 'string') continue;
    const { literals, parameters } = origins(operand);
    for (const target of use.targets) yield { target, literals, parameters };
  }
}

export function studioPhysicsIdentityFilter(
  program: BehaviorProgram,
  bodyId: string,
  colliderId: string,
): (bindings: BehaviorBindings) => boolean {
  const referencedParameters: { name: string; id: string }[] = [];
  for (const { target, literals, parameters, computed } of studioBehaviorEventReferences(program)) {
    const id = target === 'bodies' ? bodyId : target === 'colliders' ? colliderId : undefined;
    if (id === undefined) continue;
    if (computed) return () => true;
    if ([...literals].some(({ value }) => value === id)) return () => true;
    for (const name of parameters) referencedParameters.push({ name, id });
  }
  const defaults = new Map(
    program.parameters.map(({ name, defaultValue }) => [name, defaultValue]),
  );
  return (bindings) =>
    referencedParameters.some(
      ({ name, id }) =>
        (Object.hasOwn(bindings, name) ? bindings[name] : defaults.get(name)) === id,
    );
}

function mapStudioBehaviorReference(
  maps: ReferenceMaps,
  target: StudioBehaviorReferenceTarget,
  value: string,
  location: BehaviorLocation,
  field?: StudioBehaviorReferenceRemapError['field'],
) {
  if (target !== 'senderBindings') return maps[target]?.get(value) ?? value;
  const replacements = new Set(
    studioIdentityMaps(maps, target)
      .map((ids) => ids?.get(value))
      .filter((id) => id !== undefined),
  );
  if (replacements.size > 1)
    throw new StudioBehaviorReferenceRemapError(
      location,
      'The sender Behavior ID is ambiguous.',
      field,
    );
  return replacements.values().next().value ?? value;
}

function studioIdentityMaps(maps: ReferenceMaps, target: StudioBehaviorReferenceTarget) {
  return target === 'senderBindings'
    ? studioBehaviorBindingGroups.map(([, key]) => maps[key])
    : [maps[target]];
}

function changesKnownIdentityEquality(
  leftIds: ReadonlyMap<string, string>,
  rightIds: ReadonlyMap<string, string>,
) {
  const rightIdByNew = new Map([...rightIds].map(([oldId, newId]) => [newId, oldId]));
  for (const [oldId, newId] of leftIds) {
    const sameBefore = rightIds.get(oldId);
    const sameAfter = rightIdByNew.get(newId);
    if (
      (sameBefore !== undefined && sameBefore !== newId) ||
      (sameAfter !== undefined && sameAfter !== oldId)
    )
      return true;
  }
  return false;
}

function assertStableEventComparisons(
  comparisons: readonly CrossDomainComparison[],
  maps: ReferenceMaps,
) {
  const checked = new Set<string>();
  for (const { left, right, location } of comparisons) {
    for (const leftDomain of left) {
      for (const rightDomain of right) {
        if (leftDomain === rightDomain) continue;
        const key = [leftDomain, rightDomain].sort().join('/');
        if (checked.has(key)) continue;
        checked.add(key);
        const changes = studioIdentityMaps(maps, leftDomain).some(
          (leftIds) =>
            leftIds?.size &&
            studioIdentityMaps(maps, rightDomain).some(
              (rightIds) => rightIds?.size && changesKnownIdentityEquality(leftIds, rightIds),
            ),
        );
        if (changes)
          throw new StudioBehaviorReferenceRemapError(
            location,
            'Copying changes whether IDs from these two event fields can match. Use a comparison within one ID type before copying.',
          );
      }
    }
  }
}

function mapStudioTargetValue(
  maps: ReferenceMaps,
  completeEventMaps: boolean,
  use: ReferenceUse,
  value: string,
  location: BehaviorLocation,
  field?: StudioBehaviorReferenceRemapError['field'],
) {
  if (typeof use === 'string') return mapStudioBehaviorReference(maps, use, value, location, field);
  const replacements: string[] = [];
  const absentDomains: ReadonlyMap<string, string>[] = [];
  for (const target of use.targets) {
    const identities = studioIdentityMaps(maps, target).filter((map) => map !== undefined);
    if (completeEventMaps && identities.every((ids) => !ids.has(value))) {
      absentDomains.push(...identities);
    } else {
      replacements.push(mapStudioBehaviorReference(maps, target, value, location, field));
    }
  }
  const replacement = replacements.find((candidate) => candidate !== value) ?? value;
  if (
    replacements.some((candidate) => candidate !== replacement) ||
    absentDomains.some((ids) => [...ids.values()].includes(replacement))
  )
    throw new StudioBehaviorReferenceRemapError(
      location,
      'This comparison can read different types of event IDs. Use a separate comparison for each type before copying.',
      field,
    );
  if (replacement === value) return value;
  const { literals, parameters, fields } = use.identity;
  if (
    parameters.size ||
    [...fields].some((name) => !eventTargets.has(name)) ||
    [...literals].some((origin) => origin.value === value || origin.value === replacement)
  )
    throw new StudioBehaviorReferenceRemapError(
      location,
      'This comparison can also match ordinary text. Use a separate comparison for the event ID before copying.',
      field,
    );
  return replacement;
}

function* textReads(value: unknown): Generator<Expression> {
  if (!value || typeof value !== 'object') return;
  const expression = value as Expression;
  if (expression.kind === 'computed' && expression.op === 'require' && aliasKey(expression.args[0]))
    yield expression;
  else if (
    (expression.kind === 'parameter' || aliasKey(expression)) &&
    ['text', 'dynamic', 'list of text', 'list', 'propList'].includes(expression.type)
  )
    yield expression;
  else for (const child of Object.values(value)) yield* textReads(child);
}

/** Values observed outside a typed identity operand must retain their text meaning. */
function* ordinaryTextOperands({
  statements,
  targets,
  forwarded,
}: ReturnType<typeof analyzeStudioReferences>): Generator<Expression> {
  for (const statement of statements) {
    // A direct assignment passes an alias on to its eventual use. Calls and
    // comparisons consume the actual text even if only their result is stored.
    if (
      (statement.kind === 'writeLocal' || statement.kind === 'writeProperty') &&
      !forwarded.has(statement.value) &&
      statement.value.kind !== 'call' &&
      statement.value.kind !== 'logical' &&
      statement.value.kind !== 'messageArgument' &&
      statement.value.kind !== 'arithmetic'
    )
      continue;
    for (const [key, value] of Object.entries(statement)) {
      if (key === 'body' || key === 'otherwise') continue;
      const read =
        statement.kind === 'repeat' && statement.plan.kind === 'items' && key === 'plan'
          ? statement.plan.source
          : statement.kind === 'case' && key === 'choices'
            ? statement.choices.map(({ labels }) => labels)
            : value;
      for (const expression of textReads(read))
        if (!targets.has(expression) && !forwarded.has(expression)) yield expression;
    }
  }
}

type ParameterUses = {
  parameter: BehaviorParameter;
  targets: Map<ReferenceUse, BehaviorLocation>;
  ordinary?: BehaviorLocation;
};

/** Includes named values flowing through local and persistent Behavior state. */
export function studioBehaviorParameterUses(
  program: BehaviorProgram,
): ReadonlyMap<string, ParameterUses> {
  const analysis = analyzeStudioReferences(program);
  const { targets, origins } = analysis;
  const parameters = new Map<string, ParameterUses>(
    program.parameters.map((parameter) => [parameter.name, { parameter, targets: new Map() }]),
  );
  for (const [operand, target] of targets) {
    const source = origins(operand);
    if (source.computed) continue;
    for (const name of source.parameters) parameters.get(name)!.targets.set(target, operand);
  }
  for (const operand of ordinaryTextOperands(analysis))
    for (const name of origins(operand).parameters) parameters.get(name)!.ordinary ??= operand;
  return parameters;
}

/** One saved binding value must satisfy every known use in the source and compatible draft. */
export function remapStudioBehaviorParameter(
  bound: BehaviorValue | undefined,
  saved: ParameterUses | undefined,
  draft: ParameterUses | undefined,
  maps: ReferenceMaps,
  completeEventMaps = false,
): string | undefined {
  if (!saved?.targets.size && !draft?.targets.size) return;
  const uses = [
    ['source', saved],
    ['draftSource', draft],
  ] as const;
  const requests: {
    value: BehaviorValue | undefined;
    field: StudioBehaviorReferenceRemapError['field'];
    location: BehaviorLocation;
    ordinary?: boolean;
  }[] = [];
  let replacement: string | undefined;
  for (const [field, usage] of uses) {
    if (!usage) continue;
    const { parameter, ordinary, targets } = usage;
    const value = bound ?? parameter.defaultValue;
    if (ordinary || parameter.type !== 'text')
      requests.push({ value, field, location: ordinary ?? parameter, ordinary: !!ordinary });
    for (const [target, location] of targets) {
      const desired =
        typeof value === 'string'
          ? mapStudioTargetValue(maps, completeEventMaps, target, value, location, field)
          : value;
      if (typeof desired === 'string' && desired !== value) replacement ??= desired;
      requests.push({ value: desired, field, location });
    }
  }
  if (replacement === undefined) return;
  if (!saved && draft)
    throw new StudioBehaviorReferenceRemapError(
      draft.parameter,
      `The draft target “${draft.parameter.name}” needs a parameter in the saved source before copying.`,
      'draftSource',
    );
  const conflict = requests.find(({ value }) => value !== replacement);
  if (conflict) {
    const { name } = (saved ?? draft)!.parameter;
    throw new StudioBehaviorReferenceRemapError(
      conflict.location,
      conflict.ordinary
        ? `“${name}” is also used as ordinary text. Use a separate parameter for the target before copying.`
        : `“${name}” uses incompatible values for its references. Use separate parameters before copying.`,
      conflict.field,
    );
  }
  return replacement;
}

function ordinaryLiteralOrigins(analysis: ReturnType<typeof analyzeStudioReferences>) {
  const literals = new Set<LiteralOrigin>();
  for (const operand of ordinaryTextOperands(analysis))
    for (const origin of analysis.origins(operand).literals) literals.add(origin);
  return literals;
}

type SourceEdit = BehaviorLocation & { replacement: string; literal?: LiteralOrigin };

function literalReplacement(raw: string, value: string) {
  // Keep the original escape widths for UUIDs so adjacent columns stay stable.
  if (
    !raw.includes('\\') ||
    !/^[\da-f-]{36}$/iu.test(JSON.parse(raw)) ||
    !/^[\da-f-]{36}$/iu.test(value)
  )
    return JSON.stringify(value);
  let index = 0;
  const rewritten = raw.slice(1, -1).replace(/\\u[\da-f]{4}|[^\\]/giu, (part) => {
    const char = value[index++];
    return part.startsWith('\\u') ? `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}` : char;
  });
  return `"${rewritten}"`;
}

function applySourceEdits(source: string, edits: readonly SourceEdit[]) {
  const lines = source.split(behaviorLineBreak);
  const breaks = source.matchAll(new RegExp(behaviorLineBreak.source, 'gu'));
  const starts = [0, ...Array.from(breaks, (match) => match.index + match[0].length)];
  const replacements = edits.map((edit) => {
    const tokens = [...scanBehaviorLine(lines[edit.line - 1], true, false, true)].filter(
      ({ kind }) => kind !== 'space',
    );
    const index = tokens.findIndex(({ column }) => column === edit.column);
    // The compiler records a property or parameter at the name, followed by `as text = value`.
    const token =
      index < 0 ? undefined : tokens[index + (edit.literal?.declarationInitializer ? 4 : 0)];
    const matches = edit.literal
      ? token?.kind === 'string' && JSON.parse(token.text) === edit.literal.value
      : token?.kind === 'word';
    if (!matches || !token)
      throw new StudioBehaviorReferenceRemapError(
        edit,
        'The Studio Behavior target could not be located.',
      );
    const from = starts[edit.line - 1] + token.column - 1;
    const replacement = edit.literal
      ? literalReplacement(token.text, edit.replacement)
      : JSON.stringify(edit.replacement);
    return { from, to: from + token.text.length, replacement };
  });
  let result = source;
  for (const { from, to, replacement } of replacements.sort((a, b) => b.from - a.from))
    result = result.slice(0, from) + replacement + result.slice(to);
  return result;
}

function remapSource(
  source: string,
  maps: ReferenceMaps,
  completeEventMaps: boolean,
  definitions: readonly StudioScriptSource[],
  parameters: 'bindings' | 'defaults',
) {
  const compiled = compileStudioBehavior(source, BEHAVIOR_STUDIO_VERSION, undefined, definitions);
  if (!compiled.ok) return source;
  const analysis = analyzeStudioReferences(compiled.program);
  const { targets, origins, crossDomainComparisons, computedComparisons } = analysis;
  assertStableEventComparisons(crossDomainComparisons, maps);
  function checkComputed(target: StudioBehaviorReferenceTarget, location: BehaviorLocation) {
    for (const ids of studioIdentityMaps(maps, target)) {
      if (!ids) continue;
      for (const [oldId, newId] of ids)
        if (oldId !== newId)
          throw new StudioBehaviorReferenceRemapError(
            location,
            'A computed ID cannot be remapped safely. Use a direct ID or a dedicated text parameter before copying.',
          );
    }
  }
  for (const [target, location] of computedComparisons) checkComputed(target, location);
  const edits: SourceEdit[] = [];
  if (maps.soundNames?.size)
    for (const statement of [
      ...analysis.statements,
      ...(compiled.program.mediaCueMembers ?? []),
      ...(compiled.program.directToStageMembers ?? []),
    ]) {
      if (
        statement.kind !== 'mediaCueMember' &&
        statement.kind !== 'directToStageMember' &&
        statement.kind !== 'playSound' &&
        statement.kind !== 'queueSound'
      )
        continue;
      if ('scriptId' in statement && statement.scriptId) continue;
      const replacement = maps.soundNames.get(statement.member);
      if (replacement && replacement !== statement.member)
        edits.push({ ...statement.memberLocation, replacement, literal: statement.memberLocation });
    }
  // Cast collections copy definitions without bindings. An ID in a text parameter
  // default therefore has to move in the declaration itself.
  if (
    parameters === 'defaults' &&
    compiled.program.parameters.some((p) => typeof p.defaultValue === 'string')
  ) {
    for (const use of studioBehaviorParameterUses(compiled.program).values()) {
      const { defaultValue, line, column } = use.parameter;
      if (typeof defaultValue !== 'string') continue;
      const replacement = remapStudioBehaviorParameter(undefined, use, undefined, maps);
      if (replacement !== undefined)
        edits.push({
          line,
          column,
          replacement,
          literal: { line, column, value: defaultValue, declarationInitializer: true },
        });
    }
  }
  const indirect = new Map<LiteralOrigin, { value: string; location: BehaviorLocation }[]>();
  for (const [operand, target] of targets) {
    const { literals, parameters, fields, computed, iterated } = origins(operand);
    if (computed && typeof target === 'string') {
      checkComputed(target, computed);
      continue;
    }
    const first = literals.values().next().value;
    if (!first) continue;
    if (
      !iterated &&
      !parameters.size &&
      !fields.size &&
      [...literals].every(({ value }) => value === first.value)
    ) {
      const replacement = mapStudioTargetValue(
        maps,
        completeEventMaps,
        target,
        first.value,
        operand,
      );
      if (operand.kind === 'literal') {
        if (replacement !== first.value) edits.push({ ...operand, replacement, literal: first });
        continue;
      }
      if (replacement !== first.value) {
        edits.push({ ...operand, replacement });
        continue;
      }
    }
    for (const literal of literals) {
      const edit = {
        value: mapStudioTargetValue(maps, completeEventMaps, target, literal.value, operand),
        location: operand,
      };
      const others = indirect.get(literal);
      if (others) others.push(edit);
      else indirect.set(literal, [edit]);
    }
  }
  const ordinary = indirect.size ? ordinaryLiteralOrigins(analysis) : undefined;
  for (const [literal, uses] of indirect) {
    const changed = uses.find(({ value }) => value !== literal.value);
    if (!changed) continue;
    if (ordinary?.has(literal) || uses.some(({ value }) => value !== changed.value))
      throw new StudioBehaviorReferenceRemapError(
        changed.location,
        'The Studio Behavior target shares a value with another expression. Use a dedicated target value before copying.',
      );
    edits.push({ ...literal, replacement: changed.value, literal });
  }
  if (!edits.length) return source;
  const remapped = applySourceEdits(source, edits);
  const checked = compileStudioBehavior(remapped, BEHAVIOR_STUDIO_VERSION, undefined, definitions);
  if (!checked.ok)
    throw new StudioBehaviorReferenceRemapError(checked.error, checked.error.message);
  return remapped;
}

/** Remap IDs referenced by Studio commands and comparisons while preserving surrounding source. */
export function remapStudioBehaviorDefinitionReferences(
  definition: BehaviorDefinition,
  maps: ReferenceMaps,
  completeEventMaps = false,
  definitions: readonly StudioScriptSource[] = [],
  parameters: 'bindings' | 'defaults' = 'bindings',
): BehaviorDefinition {
  if (
    definition.version !== BEHAVIOR_STUDIO_VERSION ||
    !Object.values(maps).some((map) => map.size)
  )
    return definition;
  const source = remapSource(definition.source, maps, completeEventMaps, definitions, parameters);
  let draftSource = definition.draftSource;
  if (draftSource !== undefined) {
    try {
      draftSource =
        draftSource === definition.source
          ? source
          : remapSource(draftSource, maps, completeEventMaps, definitions, parameters);
    } catch (error) {
      if (error instanceof StudioBehaviorReferenceRemapError)
        throw new StudioBehaviorReferenceRemapError(error, error.message, 'draftSource');
      throw error;
    }
  }
  return source === definition.source && draftSource === definition.draftSource
    ? definition
    : { ...definition, source, ...(draftSource === undefined ? {} : { draftSource }) };
}

/** Allocate all IDs before rewriting declarations, including forward references.
 * A longer generated ID must not turn a working script into an invalid one. */
export function copyStudioDefinitions(
  definitions: readonly BehaviorDefinition[],
  ids: ReadonlyMap<string, string>,
) {
  const copies = definitions.map((definition) => {
    const copy = { ...definition, id: ids.get(definition.id)! };
    if (copy.version === BEHAVIOR_STUDIO_VERSION) {
      copy.source = rewriteStudioScriptReferences(copy.source, ids);
      if (copy.draftSource !== undefined)
        copy.draftSource = rewriteStudioScriptReferences(copy.draftSource, ids);
    }
    return copy;
  });
  for (const [index, copy] of copies.entries()) {
    for (const field of ['source', 'draftSource'] as const) {
      const before = definitions[index][field];
      const after = copy[field];
      if (after === undefined || before === undefined || before === after) continue;
      const result = compileStudioBehavior(after, copy.version, undefined, copies);
      if (!result.ok && compileStudioBehavior(before, copy.version, undefined, definitions).ok)
        throw new StorageError(422, `Cannot copy script “${copy.name}”. ${result.error.message}`);
    }
  }
  return copies;
}
