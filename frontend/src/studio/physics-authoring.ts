import { StorageError } from '../model/errors';
import type { Graph } from '../model/types';
import { ensureStudioScene, updateStudioSprite, withStudioProject } from './authoring';
import { getStudioProject, type CastMember, type SpriteInstance } from './document';
import {
  studioPhysicsGravityMps2,
  studioPhysicsPixelsPerMetre,
  type StudioPhysicsBody,
  type StudioPhysicsPose,
} from './physics-definition';

type Transform = SpriteInstance['transform'];
type Bounds = Pick<Transform, 'xPx' | 'yPx' | 'widthPx' | 'heightPx'>;
type SpriteChanges = Partial<Pick<SpriteInstance, 'name' | 'transform' | 'locked' | 'opacity'>>;

export type StudioShape = 'circle' | 'rectangle';
export type StudioPhysicsMaterialChange = Partial<{
  massKg: number;
  restitution: number;
  friction: number;
  linearDamping: number;
}>;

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

export function projectStudioBodySprite(
  transform: Transform,
  body: StudioPhysicsBody,
  pose: StudioPhysicsPose,
  pixelsPerMetre: number,
): Transform {
  const { xPx, yPx, widthPx, heightPx } = transform;
  const angle = body.pose.rotationRad - pose.rotationRad;
  const offsetX = xPx + widthPx / 2 - body.pose.xM * pixelsPerMetre;
  const offsetY = yPx + heightPx / 2 + body.pose.yM * pixelsPerMetre;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return {
    ...transform,
    xPx: pose.xM * pixelsPerMetre + offsetX * cos - offsetY * sin - widthPx / 2,
    yPx: -pose.yM * pixelsPerMetre + offsetX * sin + offsetY * cos - heightPx / 2,
    rotationRad: transform.rotationRad + angle,
  };
}

export function drawStudioShape(graph: Graph, shape: StudioShape, bounds: Bounds) {
  const prepared = ensureStudioScene(graph);
  const project = projectOf(prepared);
  const member: CastMember = {
    id: crypto.randomUUID(),
    name: shape === 'circle' ? 'Circle' : 'Rectangle',
    content: { kind: 'shape', shape: shape === 'circle' ? 'ellipse' : 'rectangle' },
  };
  const sprite: SpriteInstance = {
    id: crypto.randomUUID(),
    castId: member.id,
    name: member.name,
    opacity: 1,
    transform: { ...bounds, rotationRad: 0 },
  };
  return {
    graph: withStudioProject(prepared, {
      ...project,
      cast: [...project.cast, member],
      sprites: [...project.sprites, sprite],
    }),
    castId: member.id,
    spriteId: sprite.id,
  };
}

export function enableStudioSpritePhysics(graph: Graph, spriteId: string): Graph {
  const project = projectOf(graph);
  const sprite = project.sprites.find(({ id }) => id === spriteId);
  const member = project.cast.find(({ id }) => id === sprite?.castId);
  if (!sprite || member?.content.kind !== 'shape')
    throw new StorageError(422, 'Draw or select a circle or rectangle to enable physics.');
  if (sprite.bodyId) return graph;
  const physics = project.physics ?? {
    id: crypto.randomUUID(),
    pixelsPerMetre: studioPhysicsPixelsPerMetre,
    gravityMps2: studioPhysicsGravityMps2,
  };
  const { pixelsPerMetre } = physics;
  const { widthPx, heightPx } = sprite.transform;
  if (member.content.shape === 'ellipse' && widthPx !== heightPx)
    throw new StorageError(422, 'Use equal width and height for a dynamic circle.');
  const common = {
    id: crypto.randomUUID(),
    pose: bodyPose(sprite.transform, pixelsPerMetre),
    restitution: member.content.shape === 'ellipse' ? 0.7 : 0,
    friction: 0.3,
  };
  const colliderId = crypto.randomUUID();
  const body: StudioPhysicsBody =
    member.content.shape === 'ellipse'
      ? {
          ...common,
          type: 'dynamic',
          collider: { id: colliderId, kind: 'circle', radiusM: widthPx / (2 * pixelsPerMetre) },
          massKg: 1,
          linearDamping: 0,
          angularDamping: 0,
          velocity: { xMps: 0, yMps: 0, angularRadps: 0 },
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

export function updateStudioPhysicsGravity(graph: Graph, gravityMps2: number): Graph {
  const project = projectOf(graph);
  if (!project.physics) throw new StorageError(422, 'Enable physics on a sprite first.');
  if (project.physics.gravityMps2 === gravityMps2) return graph;
  return withStudioProject(graph, { ...project, physics: { ...project.physics, gravityMps2 } });
}

export function updateStudioPhysicsMaterial(
  graph: Graph,
  bodyId: string,
  changes: StudioPhysicsMaterialChange,
): Graph {
  const project = projectOf(graph);
  const body = project.bodies?.find(({ id }) => id === bodyId);
  if (!body) throw new StorageError(422, 'Choose a physics body in this project.');
  const { restitution, friction } = changes;
  const material = {
    restitution: restitution ?? body.restitution,
    friction: friction ?? body.friction,
  };
  const updated =
    body.type === 'dynamic'
      ? {
          ...body,
          ...material,
          massKg: changes.massKg ?? body.massKg,
          linearDamping: changes.linearDamping ?? body.linearDamping,
        }
      : { ...body, ...material };
  if (JSON.stringify(body) === JSON.stringify(updated)) return graph;
  return withStudioProject(graph, {
    ...project,
    bodies: project.bodies?.map((item) => (item === body ? updated : item)),
  });
}

export function updateStudioSpriteWithBody(graph: Graph, spriteId: string, changes: SpriteChanges) {
  const project = projectOf(graph);
  const sprite = project.sprites.find(({ id }) => id === spriteId);
  const body = project.bodies?.find(({ id }) => id === sprite?.bodyId);
  if (
    !sprite ||
    !body ||
    !project.physics ||
    !changes.transform ||
    project.sprites.some((other) => other.id !== spriteId && other.bodyId === body.id)
  )
    return updateStudioSprite(graph, spriteId, changes);
  if (sprite.locked && changes.locked !== false)
    throw new StorageError(422, 'Unlock the sprite before changing its geometry.');

  const transform = { ...changes.transform };
  if (body.type === 'dynamic') {
    const side =
      transform.widthPx !== sprite.transform.widthPx ? transform.widthPx : transform.heightPx;
    transform.widthPx = side;
    transform.heightPx = side;
  }
  const { pixelsPerMetre } = project.physics;
  const pose = bodyPose(transform, pixelsPerMetre);
  const nextBody: StudioPhysicsBody =
    body.type === 'dynamic'
      ? {
          ...body,
          pose,
          collider: { ...body.collider, radiusM: transform.widthPx / (2 * pixelsPerMetre) },
        }
      : {
          ...body,
          pose,
          collider: {
            ...body.collider,
            widthM: transform.widthPx / pixelsPerMetre,
            heightM: transform.heightPx / pixelsPerMetre,
          },
        };
  const nextSprite = { ...sprite, ...changes, transform };
  return withStudioProject(graph, {
    ...project,
    sprites: project.sprites.map((item) => (item === sprite ? nextSprite : item)),
    bodies: project.bodies?.map((item) => (item === body ? nextBody : item)),
  });
}
