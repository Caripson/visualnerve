import { registeredTransform, spriteRegistration } from './sprite-registration';
import { projectStudioBodySprite } from './sprite-properties';
import { getBehaviorLibrary } from '../behaviors/document';
import { compileStudioBehavior, type BehaviorProgram } from '../behaviors/language';
import { BEHAVIOR_STUDIO_VERSION } from '../behaviors/language-contract';
import { stableJson } from '../history/codec';
import { StorageError } from '../model/errors';
import type { Graph } from '../model/types';
import {
  applyStudioSpriteChanges,
  ensureStudioScene,
  updateStudioSprite,
  withStudioProject,
  type StudioSpriteChanges,
} from './authoring';
import { addStudioStageMember } from './cast-authoring';
import { studioPhysicsIdentityFilter } from './behavior-reference-remap';
import { studioBehaviorBindingGroups, studioBehaviorTargetsBody } from './behavior-references';
import {
  getStudioProject,
  StudioDocumentError,
  validateStudioPhysicsScenario,
  type CastMember,
  type SpriteInstance,
  type StudioProjectV1,
} from './document';
import {
  studioPhysicsAdapterVersion,
  studioPhysicsDefaultCollision,
  studioPhysicsDefaultImpactThresholdNs,
  studioPhysicsGravityMps2,
  studioPhysicsLimits,
  studioPhysicsPixelsPerMetre,
  studioPhysicsStepTicks,
  type StudioPhysicsBody,
  type StudioPhysicsCollider,
  type StudioPhysicsCollision,
  type StudioPhysicsPose,
  type StudioPhysicsScenario,
  type StudioPhysicsSettings,
  type StudioPhysicsVelocity,
} from './physics-definition';

type Transform = SpriteInstance['transform'];
type Bounds = Pick<Transform, 'xPx' | 'yPx' | 'widthPx' | 'heightPx'>;

export type StudioShape = 'circle' | 'rectangle';
type StudioPhysicsShape = StudioShape | 'image';
type StudioPhysicsColliderChange =
  | { kind: 'circle'; radiusM?: number }
  | { kind: 'rectangle'; widthM?: number; heightM?: number };

export type StudioPhysicsBodyChange = Partial<{
  type: StudioPhysicsBody['type'];
  collider: StudioPhysicsColliderChange;
  collision: Partial<StudioPhysicsCollision>;
  massKg: number;
  restitution: number;
  friction: number;
  linearDamping: number;
  angularDamping: number;
  pose: Partial<StudioPhysicsPose>;
  velocity: Partial<StudioPhysicsVelocity>;
}>;
export type StudioPhysicsSettingsChange = Partial<
  Pick<StudioPhysicsSettings, 'gravityMps2' | 'impactThresholdNs'>
>;
export interface StudioPhysicsScenarioEdit {
  kind: 'scenario';
  worldId: string;
  expected?: StudioPhysicsScenario;
  scenario: StudioPhysicsScenario;
}

export type StudioSpritePhysicsEdit =
  | {
      kind: 'enable';
      expected: Pick<SpriteInstance, 'id' | 'castId' | 'transform'>;
      shape: StudioPhysicsShape;
      pixelsPerMetre: number;
      bodyId: string;
    }
  | {
      kind: 'link';
      spriteId: string;
      previousBodyId: string | null;
      bodyId: string | null;
    };

export type StudioPhysicsEdit =
  | {
      kind: 'body';
      expected: StudioPhysicsBody;
      changes: StudioPhysicsBodyChange;
      spriteId?: string;
    }
  | {
      kind: 'world';
      expected: StudioPhysicsSettings;
      changes: StudioPhysicsSettingsChange;
    }
  | StudioPhysicsScenarioEdit
  | StudioSpritePhysicsEdit;
export type StudioPhysicsMaterialChange = Pick<
  StudioPhysicsBodyChange,
  'massKg' | 'restitution' | 'friction' | 'linearDamping'
>;

const atRest: StudioPhysicsVelocity = { xMps: 0, yMps: 0, angularRadps: 0 };

function projectOf(graph: Graph) {
  const project = getStudioProject(graph);
  if (!project) throw new StorageError(422, 'Open a supported Studio project first.');
  return project;
}

function bodyPose(transform: Transform, pixelsPerMetre: number): StudioPhysicsPose {
  return {
    xM: (transform.xPx + transform.widthPx / 2) / pixelsPerMetre,
    yM: -(transform.yPx + transform.heightPx / 2) / pixelsPerMetre,
    rotationRad: -transform.rotationRad,
  };
}

export { projectStudioBodySprite };

export function studioShapeContent(
  shape: StudioShape,
  { widthPx, heightPx }: Pick<Bounds, 'widthPx' | 'heightPx'>,
): { name: string; content: Extract<CastMember['content'], { kind: 'shape' }> } {
  return {
    name: shape === 'circle' ? 'Circle' : 'Rectangle',
    content: {
      kind: 'shape',
      shape: shape === 'circle' ? 'ellipse' : 'rectangle',
      intrinsicSize: { widthPx, heightPx },
    },
  };
}

export function drawStudioShape(graph: Graph, shape: StudioShape, bounds: Bounds) {
  return addStudioStageMember(ensureStudioScene(graph), {
    ...studioShapeContent(shape, bounds),
    position: bounds,
  });
}

export function studioSpritePhysicsShape(
  content: CastMember['content'] | undefined,
): StudioPhysicsShape | undefined {
  if (content?.kind === 'asset' || content?.kind === 'vector' || content?.kind === 'animatedGif')
    return 'image';
  if (content?.kind === 'shape') return content.shape === 'ellipse' ? 'circle' : 'rectangle';
}

export function enableStudioSpritePhysics(
  graph: Graph,
  spriteId: string,
  {
    bodyId,
    bodyIdPath = 'diagram.settings.studio.bodies',
  }: { bodyId?: string; bodyIdPath?: string } = {},
): Graph {
  const project = projectOf(graph);
  const sprite = project.sprites.find(({ id }) => id === spriteId);
  const member = project.cast.find(({ id }) => id === sprite?.castId);
  const shape = studioSpritePhysicsShape(member?.content);
  if (!sprite || !shape) throw new StorageError(422, 'Select a shape or image to enable physics.');
  if (sprite.bodyId) {
    if (bodyId !== undefined && bodyId !== sprite.bodyId)
      throw new StudioDocumentError(
        409,
        'STUDIO_ID_CONFLICT',
        bodyIdPath,
        'This sprite already links to a different physics body. Use the existing ID or change its link explicitly.',
      );
    return graph;
  }
  if (bodyId !== undefined && project.bodies?.some(({ id }) => id === bodyId))
    throw new StudioDocumentError(
      409,
      'STUDIO_ID_CONFLICT',
      bodyIdPath,
      'This physics body ID already exists. Link the sprite to the saved body or choose a new ID.',
    );
  const physics: StudioPhysicsSettings = project.physics ?? {
    id: crypto.randomUUID(),
    pixelsPerMetre: studioPhysicsPixelsPerMetre,
    gravityMps2: studioPhysicsGravityMps2,
    engine: studioPhysicsAdapterVersion,
    stepTicks: studioPhysicsStepTicks,
  };
  const { pixelsPerMetre } = physics;
  const { widthPx, heightPx } = sprite.transform;
  const round = shape === 'circle';
  const common = {
    id: bodyId ?? crypto.randomUUID(),
    pose: bodyPose(
      registeredTransform(sprite.transform, 1, spriteRegistration(sprite, member?.content)),
      pixelsPerMetre,
    ),
    restitution: round ? 0.7 : 0,
    friction: 0.3,
  };
  const colliderId = crypto.randomUUID();
  const body: StudioPhysicsBody = round
    ? {
        ...common,
        type: 'dynamic',
        collider: {
          id: colliderId,
          kind: 'circle',
          radiusM: Math.min(widthPx, heightPx) / (2 * pixelsPerMetre),
        },
        massKg: 1,
        linearDamping: 0,
        angularDamping: 0,
        velocity: { ...atRest },
      }
    : {
        ...common,
        type: 'static',
        collider: {
          id: colliderId,
          kind: 'rectangle',
          widthM: widthPx / pixelsPerMetre,
          heightM: heightPx / pixelsPerMetre,
        },
      };
  return withStudioProject(graph, {
    ...project,
    physics,
    bodies: [...(project.bodies ?? []), body],
    sprites: project.sprites.map((item) =>
      item === sprite ? { ...sprite, bodyId: body.id } : item,
    ),
  });
}

export function setStudioSpritePhysicsBody(
  graph: Graph,
  spriteId: string,
  bodyId: string | null,
): Graph {
  const project = projectOf(graph);
  const sprite = project.sprites.find(({ id }) => id === spriteId);
  if (!sprite) throw new StorageError(422, 'Choose a sprite in this project.');
  if ((sprite.bodyId ?? null) === bodyId) return graph;
  if (bodyId !== null && !project.bodies?.some(({ id }) => id === bodyId))
    throw new StorageError(422, 'Choose a saved physics body in this project.');
  const { bodyId: _previousBodyId, ...visual } = sprite;
  const next = bodyId === null ? visual : { ...visual, bodyId };
  return withStudioProject(graph, {
    ...project,
    sprites: project.sprites.map((item) => (item === sprite ? next : item)),
  });
}

export function updateStudioPhysicsSettings(
  graph: Graph,
  changes: StudioPhysicsSettingsChange,
): Graph {
  const project = projectOf(graph);
  if (!project.physics) throw new StorageError(422, 'Enable physics on a sprite first.');
  const { physics } = project;
  const gravityMps2 = changes.gravityMps2 ?? physics.gravityMps2;
  const impactThresholdNs = changes.impactThresholdNs ?? physics.impactThresholdNs;
  if (
    physics.gravityMps2 === gravityMps2 &&
    (physics.impactThresholdNs ?? studioPhysicsDefaultImpactThresholdNs) ===
      (impactThresholdNs ?? studioPhysicsDefaultImpactThresholdNs)
  )
    return graph;
  return withStudioProject(graph, {
    ...project,
    physics: {
      ...physics,
      gravityMps2,
      ...(impactThresholdNs === undefined ? {} : { impactThresholdNs }),
    },
  });
}

export function updateStudioPhysicsGravity(graph: Graph, gravityMps2: number): Graph {
  return updateStudioPhysicsSettings(graph, { gravityMps2 });
}

function changedCollider(
  collider: StudioPhysicsCollider,
  change: StudioPhysicsColliderChange | undefined,
): StudioPhysicsCollider {
  if (!change) return collider;
  const { id } = collider;
  const [min, max] = studioPhysicsLimits.colliderM;
  if (change.kind === 'circle') {
    const radiusM =
      collider.kind === 'circle'
        ? collider.radiusM
        : Math.max(min, Math.min(collider.widthM, collider.heightM) / 2);
    return { id, kind: 'circle', radiusM: change.radiusM ?? radiusM };
  }
  const widthM =
    collider.kind === 'rectangle' ? collider.widthM : Math.min(max, 2 * collider.radiusM);
  const heightM = collider.kind === 'rectangle' ? collider.heightM : widthM;
  return {
    id,
    kind: 'rectangle',
    widthM: change.widthM ?? widthM,
    heightM: change.heightM ?? heightM,
  };
}

function changedBody(body: StudioPhysicsBody, changes: StudioPhysicsBodyChange): StudioPhysicsBody {
  const type = changes.type ?? body.type;
  const collision = changes.collision
    ? { ...(body.collision ?? studioPhysicsDefaultCollision), ...changes.collision }
    : body.collision;
  const saveCollision =
    collision &&
    (body.collision ||
      collision.categoryBits !== studioPhysicsDefaultCollision.categoryBits ||
      collision.maskBits !== studioPhysicsDefaultCollision.maskBits ||
      collision.sensor);
  const common = {
    id: body.id,
    pose: changes.pose ? { ...body.pose, ...changes.pose } : body.pose,
    collider: changedCollider(body.collider, changes.collider),
    restitution: changes.restitution ?? body.restitution,
    friction: changes.friction ?? body.friction,
    ...(saveCollision && { collision }),
  };
  if (type === 'static') return { ...common, type };
  const velocity = { ...(body.type === 'static' ? atRest : body.velocity), ...changes.velocity };
  if (type === 'kinematic') return { ...common, type, velocity };
  const previous = body.type === 'dynamic' ? body : undefined;
  return {
    ...common,
    type,
    velocity,
    massKg: changes.massKg ?? previous?.massKg ?? 1,
    linearDamping: changes.linearDamping ?? previous?.linearDamping ?? 0,
    angularDamping: changes.angularDamping ?? previous?.angularDamping ?? 0,
  };
}

export function updateStudioPhysicsBody(
  graph: Graph,
  bodyId: string,
  changes: StudioPhysicsBodyChange,
): Graph {
  const project = projectOf(graph);
  const body = project.bodies?.find(({ id }) => id === bodyId);
  if (!body) throw new StorageError(422, 'Choose a physics body in this project.');
  const updated = changedBody(body, changes);
  if (stableJson(updated) === stableJson(body)) return graph;
  const scale = project.physics?.pixelsPerMetre;
  const sprites =
    scale !== undefined && stableJson(updated.pose) !== stableJson(body.pose)
      ? project.sprites.map((sprite) =>
          sprite.bodyId === bodyId
            ? {
                ...sprite,
                transform: projectStudioBodySprite(
                  sprite.transform,
                  body,
                  updated.pose,
                  scale,
                  spriteRegistration(
                    sprite,
                    project.cast.find((member) => member.id === sprite.castId)?.content,
                  ),
                ),
              }
            : sprite,
        )
      : project.sprites;
  return withStudioProject(graph, {
    ...project,
    sprites,
    bodies: project.bodies?.map((item) => (item === body ? updated : item)),
  });
}

function requestedFields(source: object, changes: object) {
  return Object.keys(changes).map((key) => Reflect.get(source, key));
}

function physicsBodyEditValues(
  body: StudioPhysicsBody,
  edit: Extract<StudioPhysicsEdit, { kind: 'body' }>,
) {
  const { type, collider, collision, pose, velocity, ...material } = edit.changes;
  // Changing type or applying a preset can reset velocity and material beyond the explicit fields.
  if (type !== undefined) return body;
  return [
    body.type,
    requestedFields(body, material),
    pose && requestedFields(body.pose, pose),
    velocity && requestedFields(body.type === 'static' ? atRest : body.velocity, velocity),
    collider &&
      (collider.kind !== edit.expected.collider.kind
        ? body.collider
        : [body.collider.id, ...requestedFields(body.collider, collider)]),
    collision &&
      requestedFields(
        {
          ...(body.collision ?? studioPhysicsDefaultCollision),
          sensor: !!body.collision?.sensor,
        },
        collision,
      ),
  ];
}

export function applyReviewedStudioPhysicsEdit(graph: Graph, edit: StudioPhysicsEdit): Graph {
  const project = projectOf(graph);
  if (edit.kind === 'link' || edit.kind === 'enable') {
    const spriteId = edit.kind === 'link' ? edit.spriteId : edit.expected.id;
    const sprite = project.sprites.find(({ id }) => id === spriteId);
    if (!sprite)
      throw new StorageError(409, 'The saved sprite was removed. Select another sprite.');
    const currentBodyId = sprite.bodyId ?? null;
    if (currentBodyId === edit.bodyId) return graph;
    const previousBodyId = edit.kind === 'link' ? edit.previousBodyId : null;
    if (currentBodyId !== previousBodyId)
      throw new StorageError(
        409,
        'The saved physics body link changed. Choose again from the saved sprite.',
      );
    if (edit.kind === 'link') return setStudioSpritePhysicsBody(graph, spriteId, edit.bodyId);

    const member = project.cast.find(({ id }) => id === sprite.castId);
    if (
      sprite.castId !== edit.expected.castId ||
      stableJson(sprite.transform) !== stableJson(edit.expected.transform) ||
      studioSpritePhysicsShape(member?.content) !== edit.shape ||
      (project.physics?.pixelsPerMetre ?? studioPhysicsPixelsPerMetre) !== edit.pixelsPerMetre
    )
      throw new StorageError(
        409,
        'The sprite geometry, Cast source or physics scale changed. Review the saved sprite before enabling physics.',
      );
    return enableStudioSpritePhysics(graph, spriteId, { bodyId: edit.bodyId });
  }
  if (edit.kind === 'scenario') {
    const { scenario, worldId, expected } = edit;
    if (project.physics?.id !== worldId)
      throw new StorageError(409, 'The saved physics world changed. Reopen the scenario editor.');
    const saved = stableJson(project.physicsScenarios?.find(({ id }) => id === scenario.id));
    if (
      saved !== stableJson(expected) &&
      saved !== stableJson({ ...scenario, name: scenario.name.trim() })
    )
      throw new StorageError(
        409,
        'The saved physics scenario changed. Reopen it to review the saved starting set.',
      );
    const bodies = new Set(project.bodies?.map(({ id }) => id));
    if (scenario.initialBodyIds.some((id) => !bodies.has(id)))
      throw new StorageError(
        409,
        'A selected starting body was removed. Clear its checkbox before saving.',
      );
    return upsertStudioPhysicsScenario(graph, scenario);
  }
  if (edit.kind === 'world') {
    const world = project.physics;
    const values = (settings: StudioPhysicsSettings) =>
      stableJson(
        requestedFields(
          {
            ...settings,
            impactThresholdNs: settings.impactThresholdNs ?? studioPhysicsDefaultImpactThresholdNs,
          },
          edit.changes,
        ),
      );
    if (
      world?.id !== edit.expected.id ||
      (values(world) !== values(edit.expected) &&
        values(world) !== values({ ...edit.expected, ...edit.changes }))
    )
      throw new StorageError(
        409,
        'The saved physics world settings changed. Discard this draft to review the saved value.',
      );
    return updateStudioPhysicsSettings(graph, edit.changes);
  }
  const { expected, spriteId, changes } = edit;
  const body = project.bodies?.find(({ id }) => id === expected.id);
  if (!body || (spriteId && project.sprites.find(({ id }) => id === spriteId)?.bodyId !== body.id))
    throw new StorageError(
      409,
      'The saved physics body or its sprite link changed. Select it again.',
    );
  const saved = stableJson(physicsBodyEditValues(body, edit));
  if (
    saved !== stableJson(physicsBodyEditValues(expected, edit)) &&
    saved !== stableJson(physicsBodyEditValues(changedBody(expected, changes), edit))
  )
    throw new StorageError(
      409,
      'The saved physics body changed. Discard this draft to review the saved values.',
    );
  return updateStudioPhysicsBody(graph, body.id, changes);
}

function savedBodyBehavior(graph: Graph, project: StudioProjectV1, body: StudioPhysicsBody) {
  const { id: bodyId, collider } = body;
  const library = getBehaviorLibrary(graph);
  const definitions = new Map(library.definitions.map((definition) => [definition.id, definition]));
  const linked = project.sprites.filter((sprite) => sprite.bodyId === bodyId);
  const linkedSprites = new Set(linked.map(({ id }) => id));
  const linkedMembers = new Set(linked.map(({ castId }) => castId));
  for (const span of project.spans) {
    if (!linkedSprites.has(span.spriteId)) continue;
    for (const frame of span.castFrames ?? []) linkedMembers.add(frame.castId);
  }
  for (const [scope, key] of studioBehaviorBindingGroups) {
    const attachments = project[key];
    if (!attachments?.length) continue;
    const compiled = new Map<
      string,
      | { program: BehaviorProgram; hasFilter: ReturnType<typeof studioPhysicsIdentityFilter> }
      | undefined
    >();
    for (const attachment of attachments) {
      const { definitionId, parameters } = attachment;
      const definition = definitions.get(definitionId);
      if (definition?.version !== BEHAVIOR_STUDIO_VERSION) continue;
      if (!compiled.has(definitionId)) {
        const result = compileStudioBehavior(
          definition.source,
          definition.version,
          scope,
          library.definitions,
        );
        compiled.set(
          definitionId,
          result.ok
            ? {
                program: result.program,
                hasFilter: studioPhysicsIdentityFilter(result.program, bodyId, collider.id),
              }
            : undefined,
        );
      }
      const source = compiled.get(definitionId);
      if (!source) continue;
      // Forwarded messages expose the receiving sprite's body on the member,
      // frame and movie. The latter two can receive from different members.
      const receivesBody =
        'spriteId' in attachment
          ? linkedSprites.has(attachment.spriteId)
          : 'castId' in attachment
            ? linkedMembers.has(attachment.castId)
            : linked.length > 0;
      if (
        studioBehaviorTargetsBody(
          source.program,
          parameters,
          bodyId,
          receivesBody ? bodyId : undefined,
        )
      )
        return `“${definition.name}” targets this body. Retarget the command or remove the Behavior attachment first.`;
      if (source.hasFilter(parameters))
        return `“${definition.name}” compares an event identity with this body or its collider. Retarget the comparison or remove the Behavior attachment first.`;
    }
  }
}

export function removeStudioPhysicsBody(graph: Graph, bodyId: string): Graph {
  if (!Object.hasOwn(graph.diagram.settings, 'studio')) return graph;
  const project = projectOf(graph);
  const bodies = project.bodies ?? [];
  const index = bodies.findIndex(({ id }) => id === bodyId);
  if (index < 0) return graph;
  const reference = savedBodyBehavior(graph, project, bodies[index]);
  if (reference !== undefined)
    throw new StudioDocumentError(
      422,
      'STUDIO_BODY_IN_USE',
      `diagram.settings.studio.bodies.${index}`,
      reference,
    );
  return withStudioProject(graph, {
    ...project,
    bodies: bodies.filter(({ id }) => id !== bodyId),
    ...(project.physicsScenarios && {
      physicsScenarios: project.physicsScenarios.map((scenario) =>
        scenario.initialBodyIds.includes(bodyId)
          ? { ...scenario, initialBodyIds: scenario.initialBodyIds.filter((id) => id !== bodyId) }
          : scenario,
      ),
    }),
    sprites: project.sprites.map((sprite) => {
      if (sprite.bodyId !== bodyId) return sprite;
      const { bodyId: _bodyId, ...visual } = sprite;
      return visual;
    }),
  });
}

export function upsertStudioPhysicsScenario(graph: Graph, scenario: StudioPhysicsScenario): Graph {
  const project = projectOf(graph);
  validateStudioPhysicsScenario(scenario);
  const scenarios = project.physicsScenarios ?? [];
  const next = { ...scenario, name: scenario.name.trim() };
  const existing = scenarios.find(({ id }) => id === next.id);
  if (existing && stableJson(existing) === stableJson(next)) return graph;
  return withStudioProject(graph, {
    ...project,
    physicsScenarios: existing
      ? scenarios.map((item) => (item === existing ? next : item))
      : [...scenarios, next],
  });
}

export function removeStudioPhysicsScenario(graph: Graph, scenarioId: string): Graph {
  if (!Object.hasOwn(graph.diagram.settings, 'studio')) return graph;
  const project = projectOf(graph);
  const { physicsScenarios = [], ...rest } = project;
  const index = physicsScenarios.findIndex(({ id }) => id === scenarioId);
  if (index < 0) return graph;
  const step = project.explainSteps?.find(({ score }) => score?.physicsScenarioId === scenarioId);
  if (step)
    throw new StudioDocumentError(
      422,
      'STUDIO_PHYSICS_SCENARIO_IN_USE',
      `diagram.settings.studio.physicsScenarios.${index}.id`,
      `Explain step “${step.title}” uses this physics scenario. Choose another starting set for the step before removing it.`,
    );
  const remaining = physicsScenarios.filter(({ id }) => id !== scenarioId);
  return withStudioProject(
    graph,
    remaining.length ? { ...rest, physicsScenarios: remaining } : rest,
  );
}

export function updateStudioPhysicsMaterial(
  graph: Graph,
  bodyId: string,
  changes: StudioPhysicsMaterialChange,
): Graph {
  return updateStudioPhysicsBody(graph, bodyId, changes);
}

function colliderMatchesSpriteSize(
  collider: StudioPhysicsBody['collider'],
  { widthPx, heightPx }: Transform,
  pixelsPerMetre: number,
) {
  return collider.kind === 'circle'
    ? nearlyEqual(collider.radiusM * 2 * pixelsPerMetre, Math.min(widthPx, heightPx))
    : nearlyEqual(collider.widthM * pixelsPerMetre, widthPx) &&
        nearlyEqual(collider.heightM * pixelsPerMetre, heightPx);
}

function resizeKeepsSquare(
  project: StudioProjectV1,
  sprite: SpriteInstance,
  collider: StudioPhysicsBody['collider'],
) {
  const content = project.cast.find(({ id }) => id === sprite.castId)?.content;
  return (
    collider.kind === 'circle' &&
    content?.kind === 'shape' &&
    content.shape === 'ellipse' &&
    nearlyEqual(sprite.transform.widthPx, sprite.transform.heightPx)
  );
}

export function studioSpriteResizeKeepsSquare(project: StudioProjectV1, sprite: SpriteInstance) {
  if (!project.physics || !sprite.bodyId) return false;
  const body = project.bodies?.find(({ id }) => id === sprite.bodyId);
  return (
    !!body &&
    !project.sprites.some((other) => other.id !== sprite.id && other.bodyId === body.id) &&
    colliderMatchesSpriteSize(body.collider, sprite.transform, project.physics.pixelsPerMetre) &&
    resizeKeepsSquare(project, sprite, body.collider)
  );
}

export function updateStudioSpriteWithBody(
  graph: Graph,
  spriteId: string,
  changes: StudioSpriteChanges,
) {
  const project = projectOf(graph);
  const sprite = project.sprites.find(({ id }) => id === spriteId);
  const body = project.bodies?.find(({ id }) => id === sprite?.bodyId);
  if (
    !sprite ||
    !body ||
    !project.physics ||
    (!changes.transform && changes.pivot === undefined && !changes.castId) ||
    project.sprites.some((other) => other.id !== spriteId && other.bodyId === body.id)
  )
    return updateStudioSprite(graph, spriteId, changes);
  const nextSprite = applyStudioSpriteChanges(graph, project, sprite, changes);
  const transform = { ...nextSprite.transform };
  const { pixelsPerMetre } = project.physics;
  const { collider } = body;
  const previous = sprite.transform;
  const matchedSize = colliderMatchesSpriteSize(collider, previous, pixelsPerMetre);
  if (changes.transform && matchedSize && resizeKeepsSquare(project, sprite, collider)) {
    const side = transform.widthPx !== previous.widthPx ? transform.widthPx : transform.heightPx;
    transform.widthPx = side;
    transform.heightPx = side;
  }
  const registration = (item: SpriteInstance) =>
    spriteRegistration(item, project.cast.find((member) => member.id === item.castId)?.content);
  const from = registeredTransform(previous, 1, registration(sprite));
  const to = registeredTransform(transform, 1, registration(nextSprite));
  const nextBody: StudioPhysicsBody = {
    ...body,
    pose:
      stableJson(from) === stableJson(to)
        ? body.pose
        : moveBodyWithSprite(body.pose, from, to, pixelsPerMetre),
    collider:
      changes.transform && matchedSize
        ? resizeCollider(collider, transform, pixelsPerMetre)
        : collider,
  };
  return withStudioProject(graph, {
    ...project,
    sprites: project.sprites.map((item) => (item === sprite ? { ...nextSprite, transform } : item)),
    bodies: project.bodies?.map((item) => (item === body ? nextBody : item)),
  });
}

/** Apply one saved position edit across sprites, moving only their exclusively linked bodies. */
export function translateStudioSpritesWithBodies(
  graph: Graph,
  positions: ReadonlyMap<string, Pick<Transform, 'xPx' | 'yPx'>>,
): Graph {
  if (!positions.size) return graph;
  const project = projectOf(graph);
  const references = new Map<string, number>();
  for (const { bodyId } of project.sprites)
    if (bodyId) references.set(bodyId, (references.get(bodyId) ?? 0) + 1);
  const bodies = new Map(project.bodies?.map((body) => [body.id, body]));
  const bodyPoses = new Map<string, StudioPhysicsPose>();
  const remaining = new Set(positions.keys());
  let changed = false;
  const sprites = project.sprites.map((sprite) => {
    const position = positions.get(sprite.id);
    if (!position) return sprite;
    remaining.delete(sprite.id);
    const previous = sprite.transform;
    const { xPx, yPx } = position;
    if (previous.xPx === xPx && previous.yPx === yPx) return sprite;
    if (sprite.locked)
      throw new StorageError(422, 'Unlock the sprite before changing its geometry.');

    changed = true;
    const transform = { ...previous, xPx, yPx };
    const body = sprite.bodyId && bodies.get(sprite.bodyId);
    if (body && project.physics && references.get(body.id) === 1) {
      const { pixelsPerMetre } = project.physics;
      const pose = moveBodyWithSprite(body.pose, previous, transform, pixelsPerMetre);
      bodyPoses.set(body.id, {
        xM: xPx === previous.xPx ? body.pose.xM : pose.xM,
        yM: yPx === previous.yPx ? body.pose.yM : pose.yM,
        rotationRad: body.pose.rotationRad,
      });
    }
    return { ...sprite, transform };
  });
  if (remaining.size) throw new StorageError(422, 'Choose sprites in this project.');
  if (!changed) return graph;
  return withStudioProject(graph, {
    ...project,
    sprites,
    ...(bodyPoses.size && project.bodies
      ? {
          bodies: project.bodies.map((body) => {
            const pose = bodyPoses.get(body.id);
            return pose ? { ...body, pose } : body;
          }),
        }
      : {}),
  });
}

function nearlyEqual(left: number, right: number) {
  return Math.abs(left - right) <= 1e-8;
}

function moveBodyWithSprite(
  body: StudioPhysicsPose,
  previous: Transform,
  next: Transform,
  pixelsPerMetre: number,
): StudioPhysicsPose {
  const from = bodyPose(previous, pixelsPerMetre);
  const to = bodyPose(next, pixelsPerMetre);
  const x = body.xM - from.xM;
  const y = body.yM - from.yM;
  const angle = to.rotationRad - from.rotationRad;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return {
    xM: to.xM + x * cos - y * sin,
    yM: to.yM + x * sin + y * cos,
    rotationRad: to.rotationRad + (body.rotationRad - from.rotationRad),
  };
}

function resizeCollider(
  collider: StudioPhysicsCollider,
  transform: Transform,
  pixelsPerMetre: number,
): StudioPhysicsCollider {
  const widthM = transform.widthPx / pixelsPerMetre;
  const heightM = transform.heightPx / pixelsPerMetre;
  return collider.kind === 'circle'
    ? { ...collider, radiusM: Math.min(widthM, heightM) / 2 }
    : { ...collider, widthM, heightM };
}
