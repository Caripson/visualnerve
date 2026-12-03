import { describe, expect, it } from 'vitest';
import type { Graph } from '../src/model/types';
import { backupGraphIdentity } from '../src/storage/backup-identity';
import {
  getStudioProject,
  remapStudioGraph,
  validateStudioGraph,
  type StudioEnvelope,
} from '../src/studio/document';
import {
  studioPhysicsGravityMps2,
  studioPhysicsPixelsPerMetre,
  type StudioDynamicBody,
  type StudioStaticBody,
} from '../src/studio/physics-definition';
import fixtureFile from './fixtures/studio/project.json?raw';

const id = () => crypto.randomUUID();
const path = 'diagram.settings.studio';

function withStudio(graph: Graph, studio: unknown): Graph {
  return {
    ...graph,
    diagram: {
      ...graph.diagram,
      settings: {
        ...graph.diagram.settings,
        studio: studio as Graph['diagram']['settings']['studio'],
      },
    },
  };
}

function fixture() {
  const { graph }: StudioEnvelope = JSON.parse(fixtureFile);
  const older = getStudioProject(graph)!;
  const physics = {
    id: id(),
    pixelsPerMetre: studioPhysicsPixelsPerMetre,
    gravityMps2: studioPhysicsGravityMps2,
  };
  const ball: StudioDynamicBody = {
    id: id(),
    type: 'dynamic',
    collider: { id: id(), kind: 'circle', radiusM: 0.25 },
    pose: { xM: 1, yM: 2.5, rotationRad: 0.1 },
    massKg: 3,
    restitution: 0.78,
    friction: 0.4,
    linearDamping: 0.25,
    angularDamping: 0.14,
    velocity: { xMps: 0.3, yMps: -1, angularRadps: 0.2 },
  };
  const floor: StudioStaticBody = {
    id: id(),
    type: 'static',
    collider: { id: id(), kind: 'rectangle', widthM: 8, heightM: 0.3 },
    pose: { xM: 0, yM: -0.15, rotationRad: 0 },
    restitution: 0.2,
    friction: 0.7,
  };
  const bodies = [ball, floor];
  const sprites = older.sprites.map((sprite, index) => ({ ...sprite, bodyId: bodies[index].id }));
  return { graph, ball, floor, project: { ...older, physics, bodies, sprites } };
}

describe('saved Studio physics', () => {
  it('round-trips the world, bodies, sprite links and authored SI values', () => {
    const { graph, project } = fixture();
    expect(Object.hasOwn(getStudioProject(graph)!, 'physics')).toBe(false);
    const reopened: Graph = JSON.parse(JSON.stringify(withStudio(graph, project)));
    validateStudioGraph(reopened);
    expect(getStudioProject(reopened)).toEqual(project);
    expect(remapStudioGraph(reopened, new Map())).toBe(reopened);

    const unlinked = withStudio(graph, {
      ...getStudioProject(graph),
      physics: { ...project.physics, gravityMps2: 0 },
      bodies: project.bodies,
    });
    validateStudioGraph(unlinked);
    expect(getStudioProject(unlinked)?.bodies).toEqual(project.bodies);
  });

  it('requires declared bodies, unique identities and physically bounded values', () => {
    const { graph, ball, floor, project } = fixture();
    const invalid = (patch: Record<string, unknown>, field: string) => {
      expect(() => validateStudioGraph(withStudio(graph, { ...project, ...patch }))).toThrow(
        expect.objectContaining({
          code: 'STUDIO_INVALID',
          issues: [expect.objectContaining({ path: `${path}.${field}` })],
        }),
      );
    };
    invalid({ physics: { ...project.physics, id: 'world' } }, 'physics.id');
    invalid({ physics: { ...project.physics, pixelsPerMetre: 1e9 } }, 'physics.pixelsPerMetre');
    invalid({ physics: { ...project.physics, gravityMps2: -1 } }, 'physics.gravityMps2');
    invalid({ bodies: [ball, ball] }, 'bodies.1.id');
    invalid(
      { bodies: [ball, { ...floor, collider: { ...floor.collider, id: ball.collider.id } }] },
      'bodies.1.collider.id',
    );
    const badBody = [
      [{ type: 'kinematic' }, 'type'],
      [{ collider: { ...ball.collider, kind: 'rectangle' } }, 'collider.kind'],
      [{ collider: { ...ball.collider, radiusM: 0 } }, 'collider.radiusM'],
      [{ pose: { ...ball.pose, xM: 1e30 } }, 'pose.xM'],
      [{ massKg: 0 }, 'massKg'],
      [{ massKg: 1e30 }, 'massKg'],
      [{ restitution: 1.1 }, 'restitution'],
      [{ friction: -1 }, 'friction'],
      [{ linearDamping: -1 }, 'linearDamping'],
      [{ velocity: { ...ball.velocity, xMps: '2' } }, 'velocity.xMps'],
    ] as const;
    for (const [patch, field] of badBody)
      invalid({ bodies: [{ ...ball, ...patch }, floor] }, `bodies.0.${field}`);
    invalid(
      { bodies: [ball, { ...floor, collider: { ...floor.collider, heightM: 0 } }] },
      'bodies.1.collider.heightM',
    );
    const [first, second] = project.sprites;
    invalid({ sprites: [{ ...first, bodyId: id() }, second] }, 'sprites.0.bodyId');
    invalid({ sprites: [first, { ...second, bodyId: first.bodyId }] }, 'sprites.1.bodyId');
  });

  it('reserves the body transform while permitting visual Score tracks', () => {
    const { graph, project } = fixture();
    const spanId = project.spans[0].id;
    for (const property of ['position', 'scale'] as const) {
      const tracks = [{ id: id(), spanId, property, keyframes: [] }];
      expect(() => validateStudioGraph(withStudio(graph, { ...project, tracks }))).toThrow(
        'Physics owns position and scale',
      );
    }
    const tracks = [{ id: id(), spanId, property: 'opacity', keyframes: [] }];
    expect(getStudioProject(withStudio(graph, { ...project, tracks }))?.tracks).toEqual(tracks);
  });

  it('shares remapped world, body and collider identities across a clone and saved history', () => {
    const { graph, project, floor } = fixture();
    const source = withStudio(graph, project);
    const clonedGraph = remapStudioGraph(source, new Map(), { clone: true });
    const cloned = getStudioProject(clonedGraph)!;
    const identity = backupGraphIdentity(source, clonedGraph);
    const ids = identity.studio!;
    expect(cloned.physics).toEqual({ ...project.physics, id: ids.physics.get(project.physics.id) });
    expect(cloned.physics?.id).not.toBe(project.physics.id);
    expect(cloned.sprites.map(({ bodyId }) => bodyId)).toEqual(cloned.bodies?.map(({ id }) => id));
    for (const [index, body] of project.bodies.entries()) {
      expect(cloned.bodies?.[index]).toEqual({
        ...body,
        id: ids.bodies.get(body.id),
        collider: { ...body.collider, id: ids.colliders.get(body.collider.id) },
      });
      expect(cloned.bodies?.[index].id).not.toBe(body.id);
      expect(cloned.bodies?.[index].collider.id).not.toBe(body.collider.id);
    }

    const earlierFloor = { ...floor, id: id(), collider: { ...floor.collider, id: id() } };
    const archive = withStudio(graph, { ...project, bodies: [...project.bodies, earlierFloor] });
    const remapHistory = () =>
      getStudioProject(remapStudioGraph(archive, identity.nodes, { clone: true, idMap: ids }))!;
    const restored = remapHistory();
    expect(restored.physics).toEqual(cloned.physics);
    expect(restored.bodies?.slice(0, -1)).toEqual(cloned.bodies);
    expect(restored.bodies?.at(-1)).toEqual({
      ...earlierFloor,
      id: ids.bodies.get(earlierFloor.id),
      collider: { ...earlierFloor.collider, id: ids.colliders.get(earlierFloor.collider.id) },
    });
    expect(restored.bodies?.at(-1)?.collider.id).not.toBe(earlierFloor.collider.id);
    expect(remapHistory()).toEqual(restored);
    expect(getStudioProject(source)).toEqual(project);
  });
});
