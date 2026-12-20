import type {
  BehaviorBindings,
  BehaviorDiagnostic,
  BehaviorLocation,
  BehaviorProgram,
  BehaviorValue,
} from '../behaviors/language';
import { StorageError } from '../model/errors';
import {
  studioBehaviorMediaCatalog,
  studioBehaviorMediaReferences,
  validateStudioBehaviorMedia,
  type StudioMediaBindingTarget,
} from './behavior-media';
import { studioBehaviorStatements } from './behavior-references';
import {
  validateStudioExploreValue,
  type StudioExploreControl,
  type StudioProjectV1,
} from './document';
import {
  validateStudioPhysicsBodyType,
  validateStudioPhysicsComponent,
  type StudioPhysicsBody,
} from './physics-definition';

type Statement = BehaviorProgram['handlers'][number]['body'][number];
type PhysicsStatement = Extract<Statement, { kind: 'physics' | 'physicsMembership' }>;
type ExploreStatement = Extract<Statement, { kind: 'setExploreControl' }>;
type Expression = ExploreStatement['value'];
type Operand = Exclude<Expression, { kind: 'sum' }>;

export interface StudioBehaviorHostCatalog {
  readonly media: ReturnType<typeof studioBehaviorMediaCatalog>;
  readonly bodies: ReadonlyMap<string, StudioPhysicsBody>;
  readonly controls: ReadonlyMap<string, StudioExploreControl>;
}

export interface StudioBehaviorHostIssue {
  parameter?: string;
  diagnostic: BehaviorDiagnostic;
}

export interface StudioBehaviorHostChecks {
  readonly needsPhysics: boolean;
  validate(
    resolvedBindings: BehaviorBindings,
    catalog: StudioBehaviorHostCatalog,
    target?: StudioMediaBindingTarget,
  ): StudioBehaviorHostIssue | undefined;
}

export function createStudioBehaviorHostCatalog(
  project: Pick<StudioProjectV1, 'physics' | 'bodies' | 'exploreControls'> &
    Partial<Pick<StudioProjectV1, 'cast' | 'mediaAssets' | 'sprites'>>,
): StudioBehaviorHostCatalog {
  return {
    media: studioBehaviorMediaCatalog(project.cast, project.mediaAssets, project.sprites),
    bodies: new Map(project.physics ? project.bodies?.map((body) => [body.id, body]) : undefined),
    controls: new Map(project.exploreControls?.map((control) => [control.id, control])),
  };
}

const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

function hostIssue(
  where: BehaviorLocation & { kind?: string; name?: string },
  message: string,
  code: BehaviorDiagnostic['code'] = 'binding',
): StudioBehaviorHostIssue {
  return {
    ...(where.kind === 'parameter' ? { parameter: where.name } : {}),
    diagnostic: { code, line: where.line, column: where.column, message },
  };
}

type ReadStaticOperand = (operand: Operand) => BehaviorValue | undefined;

function staticExpression(
  expression: Expression,
  read: ReadStaticOperand,
): { value?: BehaviorValue; issue?: StudioBehaviorHostIssue } {
  if (expression.kind !== 'sum') return { value: read(expression) };
  const values = expression.terms.map(read);
  if (!values.every((value) => typeof value === 'number')) return {};
  let total = values[0];
  for (let index = 1; index < values.length; index++) {
    total += values[index];
    if (!Number.isSafeInteger(total))
      return {
        issue: hostIssue(
          expression.terms[index],
          'Addition exceeded the safe integer range.',
          'type',
        ),
      };
  }
  return { value: total };
}

function validatePhysics(
  statement: PhysicsStatement,
  catalog: StudioBehaviorHostCatalog,
  read: ReadStaticOperand,
): StudioBehaviorHostIssue | undefined {
  const target = statement.bodyId;
  const bodyId = target.kind === 'sum' ? undefined : read(target);
  if (bodyId !== undefined && (typeof bodyId !== 'string' || !uuid.test(bodyId)))
    return hostIssue(target, 'Choose a saved physics body UUID.');
  if (!catalog.bodies.size)
    return hostIssue(statement, 'This Behavior needs a Studio physics world with saved bodies.');
  const body = typeof bodyId === 'string' ? catalog.bodies.get(bodyId) : undefined;
  if (bodyId !== undefined && !body)
    return hostIssue(target, `This Behavior references a missing physics body “${bodyId}”.`);
  if (statement.kind === 'physicsMembership') return;

  if (body) {
    try {
      validateStudioPhysicsBodyType(statement.command, body);
    } catch (error) {
      if (!(error instanceof StorageError)) throw error;
      return hostIssue(target, error.message);
    }
  }
  for (const [axis, expression] of [
    ['x', statement.x],
    ['y', statement.y],
    ['angularRadps', statement.angular],
  ] as const) {
    if (!expression) continue;
    const { value, issue } = staticExpression(expression, read);
    if (issue) return issue;
    if (value === undefined) continue;
    try {
      validateStudioPhysicsComponent(statement.command, axis, value);
    } catch (error) {
      if (!(error instanceof StorageError)) throw error;
      return hostIssue(expression, error.message);
    }
  }
}

function validateExplore(
  statement: ExploreStatement,
  catalog: StudioBehaviorHostCatalog,
  read: ReadStaticOperand,
): StudioBehaviorHostIssue | undefined {
  const target = statement.control;
  const id = target.kind === 'sum' ? undefined : read(target);
  if (id !== undefined && (typeof id !== 'string' || !uuid.test(id)))
    return hostIssue(target, 'Choose a saved Explore control UUID.');
  if (!catalog.controls.size)
    return hostIssue(statement, 'This Behavior needs a saved Explore control.');
  const control = typeof id === 'string' ? catalog.controls.get(id) : undefined;
  if (id !== undefined && !control)
    return hostIssue(target, `This Behavior references a missing Explore control “${id}”.`);
  const { value, issue } = staticExpression(statement.value, read);
  if (issue) return issue;
  if (!control || value === undefined) return;
  try {
    validateStudioExploreValue(control, value);
  } catch (error) {
    if (!(error instanceof StorageError)) throw error;
    return hostIssue(statement.value, error.message);
  }
}

/** Index host statements once per compiled source, then inspect each captured binding. */
export function compileStudioBehaviorHostChecks(
  program: BehaviorProgram,
): StudioBehaviorHostChecks {
  const media = studioBehaviorMediaReferences(program);
  const statements: (PhysicsStatement | ExploreStatement)[] = [];
  for (const { body } of program.handlers)
    for (const statement of studioBehaviorStatements(body))
      if (
        statement.kind === 'physics' ||
        statement.kind === 'physicsMembership' ||
        statement.kind === 'setExploreControl'
      )
        statements.push(statement);

  return {
    needsPhysics: statements.some(({ kind }) => kind !== 'setExploreControl'),
    validate(resolvedBindings, catalog, target) {
      const read: ReadStaticOperand = (operand) => {
        if (operand.kind === 'literal') return operand.value;
        if (operand.kind === 'parameter') return resolvedBindings[operand.name];
      };
      for (const statement of statements) {
        const issue =
          statement.kind === 'setExploreControl'
            ? validateExplore(statement, catalog, read)
            : validatePhysics(statement, catalog, read);
        if (issue) return issue;
      }
      return validateStudioBehaviorMedia(media, resolvedBindings, catalog.media, target);
    },
  };
}
