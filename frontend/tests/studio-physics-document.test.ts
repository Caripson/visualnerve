import { describe, expect, it } from 'vitest';
import { getBehaviorLibrary, setBehaviorLibrary } from '../src/behaviors/document';
import type { Graph } from '../src/model/types';
import { backupGraphIdentity } from '../src/storage/backup-identity';
import {
  projectStudioBodySprite,
  removeStudioPhysicsBody,
  removeStudioPhysicsScenario,
  updateStudioSpriteWithBody,
  upsertStudioPhysicsScenario,
} from '../src/studio/physics-authoring';
import { getStudioProject, validateStudioGraph, type StudioEnvelope } from '../src/studio/document';
import { remapStudioGraph } from '../src/studio/graph-remap';
import {
  studioPhysicsGravityMps2,
  studioPhysicsPixelsPerMetre,
  resolveStudioPhysicsScenario,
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
  it('round-trips and remaps named initial membership, including an empty world', () => {
    const { graph, ball, floor, project } = fixture();
    const variant = { id: id(), name: 'Ball without floor', initialBodyIds: [ball.id] };
    const empty = { id: id(), name: 'Empty world', initialBodyIds: [] };
    const saved = upsertStudioPhysicsScenario(
      upsertStudioPhysicsScenario(withStudio(graph, project), variant),
      empty,
    );
    const reopened: Graph = JSON.parse(JSON.stringify(saved));
    const scenarios = getStudioProject(reopened)!.physicsScenarios;
    expect(scenarios).toEqual([variant, empty]);
    expect(resolveStudioPhysicsScenario(scenarios)).toBeUndefined();
    expect(resolveStudioPhysicsScenario(scenarios, empty.id)?.initialBodyIds).toEqual([]);
    expect(() => resolveStudioPhysicsScenario(scenarios, id())).toThrow('physics scenario');

    const { physicsScenarios, bodies, sprites } = getStudioProject(
      remapStudioGraph(reopened, new Map(), { clone: true }),
    )!;
    expect(physicsScenarios?.map(({ id }) => id)).not.toContain(variant.id);
    expect(physicsScenarios?.[0].initialBodyIds).toEqual([sprites[0].bodyId]);
    expect(physicsScenarios?.[0].initialBodyIds[0]).not.toBe(ball.id);
    expect(bodies?.[0].id).toBe(sprites[0].bodyId);
    expect(physicsScenarios?.[1].initialBodyIds).toEqual([]);

    const edited = removeStudioPhysicsBody(reopened, ball.id);
    expect(getStudioProject(edited)?.physicsScenarios).toEqual([
      { ...variant, initialBodyIds: [] },
      empty,
    ]);
    expect(getStudioProject(edited)?.bodies).toEqual([floor]);
    expect(
      getStudioProject(removeStudioPhysicsScenario(edited, empty.id))?.physicsScenarios,
    ).toEqual([{ ...variant, initialBodyIds: [] }]);
    const restored = removeStudioPhysicsScenario(
      removeStudioPhysicsScenario(edited, empty.id),
      variant.id,
    );
    expect(Object.hasOwn(getStudioProject(restored)!, 'physicsScenarios')).toBe(false);
  });

  it('rejects duplicate and foreign body IDs rather than changing the saved scenario', () => {
    const { graph, ball, project } = fixture();
    const source = withStudio(graph, project);
    const scenario = { id: id(), name: 'Trial', initialBodyIds: [ball.id] };
    const saved = upsertStudioPhysicsScenario(source, scenario);
    expect(upsertStudioPhysicsScenario(saved, scenario)).toBe(saved);
    for (const bodyIds of [[ball.id, ball.id], [id()]]) {
      expect(() =>
        upsertStudioPhysicsScenario(saved, { ...scenario, initialBodyIds: bodyIds }),
      ).toThrow(expect.objectContaining({ code: 'STUDIO_INVALID' }));
      expect(getStudioProject(saved)?.physicsScenarios).toEqual([scenario]);
    }
    expect(() => upsertStudioPhysicsScenario(graph, { ...scenario, initialBodyIds: [] })).toThrow(
      'requires a Studio physics world',
    );
  });

  it('moves independent visual projections with one body while preserving their offsets', () => {
    const { graph, project, ball } = fixture();
    const pixelsPerMetre = project.physics.pixelsPerMetre;
    const centreX = ball.pose.xM * pixelsPerMetre;
    const centreY = -ball.pose.yM * pixelsPerMetre;
    const transform = {
      xPx: centreX + 30,
      yPx: centreY - 5,
      widthPx: 20,
      heightPx: 10,
      rotationRad: 0.1,
    };
    const sprites = project.sprites.map((sprite) => ({
      ...sprite,
      bodyId: ball.id,
    }));
    const source = withStudio(graph, { ...project, sprites });
    const edited = getStudioProject(
      updateStudioSpriteWithBody(source, sprites[1].id, { transform }),
    )!;
    expect(edited.bodies).toEqual(project.bodies);
    expect(edited.sprites[0]).toEqual(sprites[0]);
    expect(edited.sprites[1].transform).toEqual(transform);

    const resting = projectStudioBodySprite(transform, ball, ball.pose, pixelsPerMetre);
    expect(resting).toEqual(transform);
    const pose = { xM: 2, yM: 1, rotationRad: ball.pose.rotationRad - Math.PI / 2 };
    const moved = projectStudioBodySprite(transform, ball, pose, pixelsPerMetre);
    expect(moved.xPx).toBeCloseTo(pose.xM * pixelsPerMetre - 10);
    expect(moved.yPx).toBeCloseTo(-pose.yM * pixelsPerMetre + 35);
    expect(moved.rotationRad).toBeCloseTo(transform.rotationRad + Math.PI / 2);
    expect(moved).toMatchObject({ widthPx: 20, heightPx: 10 });
  });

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
    invalid({ physics: { ...project.physics, engine: 'future' } }, 'physics.engine');
    invalid({ physics: { ...project.physics, stepTicks: 30 } }, 'physics.stepTicks');
    invalid(
      { physics: { ...project.physics, impactThresholdNs: -0.5 } },
      'physics.impactThresholdNs',
    );
    invalid({ bodies: [ball, ball] }, 'bodies.1.id');
    invalid(
      { bodies: [ball, { ...floor, collider: { ...floor.collider, id: ball.collider.id } }] },
      'bodies.1.collider.id',
    );
    const badBody = [
      [{ type: 'unknown' }, 'type'],
      [{ collider: { ...ball.collider, kind: 'triangle' } }, 'collider.kind'],
      [{ collider: { ...ball.collider, radiusM: 0 } }, 'collider.radiusM'],
      [{ pose: { ...ball.pose, xM: 1e30 } }, 'pose.xM'],
      [{ massKg: 0 }, 'massKg'],
      [{ massKg: 1e30 }, 'massKg'],
      [{ restitution: 1.1 }, 'restitution'],
      [{ friction: -1 }, 'friction'],
      [{ linearDamping: -1 }, 'linearDamping'],
      [{ velocity: { ...ball.velocity, xMps: '2' } }, 'velocity.xMps'],
      [{ collision: { categoryBits: 65536, maskBits: 2 } }, 'collision.categoryBits'],
      [{ collision: { categoryBits: 1, maskBits: 0.5 } }, 'collision.maskBits'],
    ] as const;
    for (const [patch, field] of badBody)
      invalid({ bodies: [{ ...ball, ...patch }, floor] }, `bodies.0.${field}`);
    invalid(
      { bodies: [ball, { ...floor, collider: { ...floor.collider, heightM: 0 } }] },
      'bodies.1.collider.heightM',
    );
    const [first, second] = project.sprites;
    invalid({ sprites: [{ ...first, bodyId: id() }, second] }, 'sprites.0.bodyId');
  });

  it('keeps collider geometry independent of dynamic, static and kinematic body types', () => {
    const { graph, ball, floor, project } = fixture();
    const bodies = [
      { ...ball, collider: { ...floor.collider, id: ball.collider.id } },
      {
        ...floor,
        type: 'kinematic',
        collider: { ...ball.collider, id: floor.collider.id },
        velocity: { xMps: 1, yMps: 0, angularRadps: 0 },
        collision: { categoryBits: 1, maskBits: 2, sensor: true },
      },
    ];
    const edited = withStudio(graph, { ...project, bodies });
    validateStudioGraph(edited);
    expect(getStudioProject(edited)?.bodies).toEqual(bodies);
  });

  it('reserves the body transform while permitting visual Score tracks', () => {
    const { graph, project } = fixture();
    const spanId = project.spans[0].id;
    for (const property of ['position', 'scale', 'rotation'] as const) {
      const tracks = [{ id: id(), spanId, property, keyframes: [] }];
      expect(() => validateStudioGraph(withStudio(graph, { ...project, tracks }))).toThrow(
        'Physics owns position, scale and rotation',
      );
    }
    const tracks = [{ id: id(), spanId, property: 'opacity', keyframes: [] }];
    expect(getStudioProject(withStudio(graph, { ...project, tracks }))?.tracks).toEqual(tracks);
  });

  it('shares remapped world, body and collider identities across a clone and saved history', () => {
    const { graph, project, ball, floor } = fixture();
    const shared = {
      ...project,
      sprites: project.sprites.map((sprite) => ({ ...sprite, bodyId: ball.id })),
    };
    const source: Graph = JSON.parse(JSON.stringify(withStudio(graph, shared)));
    validateStudioGraph(source);
    expect(getStudioProject(source)).toEqual(shared);
    const clonedGraph = remapStudioGraph(source, new Map(), { clone: true });
    const cloned = getStudioProject(clonedGraph)!;
    const identity = backupGraphIdentity(source, clonedGraph);
    const ids = identity.studio!;
    expect(cloned.physics).toEqual({ ...project.physics, id: ids.physics.get(project.physics.id) });
    expect(cloned.physics?.id).not.toBe(project.physics.id);
    expect(cloned.sprites.map(({ bodyId }) => bodyId)).toEqual([
      ids.bodies.get(ball.id),
      ids.bodies.get(ball.id),
    ]);
    expect(cloned.sprites.map(({ transform, opacity }) => ({ transform, opacity }))).toEqual(
      project.sprites.map(({ transform, opacity }) => ({ transform, opacity })),
    );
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
    const archive = withStudio(graph, { ...shared, bodies: [...project.bodies, earlierFloor] });
    const remapHistory = () =>
      getStudioProject(remapStudioGraph(archive, identity.nodes, { clone: true, idMap: ids }))!;
    const restored = remapHistory();
    expect(restored.physics).toEqual(cloned.physics);
    expect(restored.sprites).toEqual(cloned.sprites);
    expect(restored.bodies?.slice(0, -1)).toEqual(cloned.bodies);
    expect(restored.bodies?.at(-1)).toEqual({
      ...earlierFloor,
      id: ids.bodies.get(earlierFloor.id),
      collider: { ...earlierFloor.collider, id: ids.colliders.get(earlierFloor.collider.id) },
    });
    expect(restored.bodies?.at(-1)?.collider.id).not.toBe(earlierFloor.collider.id);
    expect(remapHistory()).toEqual(restored);
    expect(getStudioProject(source)).toEqual(shared);
  });

  it('keeps collider identity with its body when the saved collection is reordered', () => {
    const { graph, project, ball, floor } = fixture();
    const imported = withStudio(graph, { ...project, bodies: [floor, ball] });
    const { studio } = backupGraphIdentity(withStudio(graph, project), imported);
    expect(studio?.bodies).toEqual(
      new Map([
        [ball.id, ball.id],
        [floor.id, floor.id],
      ]),
    );
    expect(studio?.colliders).toEqual(
      new Map([
        [ball.collider.id, ball.collider.id],
        [floor.collider.id, floor.collider.id],
      ]),
    );
  });

  it('remaps saved identity comparisons and historical drafts from the same Studio ID maps', () => {
    const { graph, project, floor } = fixture();
    const sceneId = project.scenes[0].id;
    const definition = {
      id: id(),
      version: 4,
      name: 'Release the selected floor',
      source: `parameter floor as text = "${floor.id}"
on spriteContactBegin
  if event.otherBodyId == floor and event.sceneId == "${sceneId}" then
    remove body "${floor.id}" # ${floor.id}
  end if
end`,
    };
    const library = getBehaviorLibrary(graph);
    const attachment = {
      id: id(),
      definitionId: definition.id,
      spriteId: project.sprites[0].id,
      enabled: true,
      parameters: {},
    };
    const saved = setBehaviorLibrary(
      withStudio(graph, { ...project, behaviorInstances: [attachment] }),
      { ...library, definitions: [...library.definitions, definition] },
    );
    const archived = setBehaviorLibrary(saved, {
      ...library,
      definitions: [
        ...library.definitions,
        { ...definition, draftSource: `on spriteContactBegin\n  remove body "${floor.id}"\nend` },
      ],
    });

    const copied = remapStudioGraph(saved, new Map(), { clone: true });
    const identity = backupGraphIdentity(saved, copied);
    const reusedMap = identity.studio!;
    const copiedFloor = reusedMap.bodies.get(floor.id)!;
    const copiedScene = reusedMap.scenes.get(sceneId)!;
    const copiedDefinition = getBehaviorLibrary(copied).definitions.at(-1)!;
    expect(copiedDefinition.source).toBe(
      `parameter floor as text = "${floor.id}"
on spriteContactBegin
  if event.otherBodyId == floor and event.sceneId == "${copiedScene}" then
    remove body "${copiedFloor}" # ${floor.id}
  end if
end`,
    );
    expect(getStudioProject(copied)?.behaviorInstances?.[0].parameters).toEqual({
      floor: copiedFloor,
    });
    expect(() => removeStudioPhysicsBody(copied, copiedFloor)).toThrow(
      expect.objectContaining({ code: 'STUDIO_BODY_IN_USE' }),
    );

    const historyCopy = remapStudioGraph(archived, identity.nodes, {
      clone: true,
      idMap: reusedMap,
    });
    expect(getStudioProject(historyCopy)).toEqual(getStudioProject(copied));
    expect(getBehaviorLibrary(historyCopy).definitions.at(-1)).toEqual({
      ...copiedDefinition,
      draftSource: `on spriteContactBegin\n  remove body "${copiedFloor}"\nend`,
    });
    expect(getBehaviorLibrary(saved).definitions.at(-1)).toEqual(definition);
  });
});
