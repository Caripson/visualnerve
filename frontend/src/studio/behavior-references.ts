import type { BehaviorBindings, BehaviorProgram } from '../behaviors/language';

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
