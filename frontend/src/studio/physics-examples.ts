import { setBehaviorLibrary, type BehaviorDefinition } from '../behaviors/document';
import { BEHAVIOR_STUDIO_VERSION } from '../behaviors/language-contract';
import { blankGraph, type Graph } from '../model/types';
import { withStudioProject } from './authoring';
import {
  emptyStudioProject,
  type CastContent,
  type SpriteInstance,
  type StudioProjectV1,
} from './document';
import {
  studioPhysicsAdapterVersion,
  studioPhysicsDefaultImpactThresholdNs,
  studioPhysicsGravityMps2,
  studioPhysicsStepTicks,
  type StudioDynamicBody,
  type StudioPhysicsPose,
} from './physics-definition';

export type StudioPhysicsExampleKind = 'bounce' | 'impulse' | 'membership';

export const studioPhysicsExampleNames: Record<StudioPhysicsExampleKind, string> = {
  bounce: 'Bouncing ball',
  impulse: 'Mass and impulse',
  membership: 'Add and remove body',
};

const exampleDescriptions: Record<StudioPhysicsExampleKind, string> = {
  bounce:
    'A 1 kg ball falls under 9.81 m/s² gravity and bounces on a fixed floor with restitution 0.75. Its Behavior counts floor contacts, changes its color, and releases the Score wait on the first contact.',
  impulse:
    'Two equal-sized balls of 1 kg and 4 kg start at rest in separate horizontal lanes. Each ball receives a 4 N·s impulse when it enters the first Score frame. With gravity, friction and damping set to zero, their speeds remain 4 m/s and 1 m/s.',
  membership:
    'Review Toggle ball membership in Inspector, then choose Preview Stage and Play. Toggle ball removes the captured ball or restores it at its saved pose. Reset restores the ball and the initial script state.',
};

type SpriteBounds = Omit<SpriteInstance['transform'], 'rotationRad'>;

function placeSprite(
  project: StudioProjectV1,
  name: string,
  content: CastContent,
  bounds: SpriteBounds,
): SpriteInstance {
  const member = { id: crypto.randomUUID(), name, content };
  const sprite = {
    id: crypto.randomUUID(),
    castId: member.id,
    name,
    transform: { ...bounds, rotationRad: 0 },
    opacity: 1,
  };
  const scene = project.scenes[0];
  const channel = { id: crypto.randomUUID(), sceneId: scene.id, name };
  project.cast.push(member);
  project.sprites.push(sprite);
  project.channels.push(channel);
  project.spans.push({
    id: crypto.randomUUID(),
    channelId: channel.id,
    spriteId: sprite.id,
    firstFrame: 0,
    endFrame: scene.frameCount,
  });
  return sprite;
}

function placeLabel(project: StudioProjectV1, text: string, yPx: number, title = false) {
  placeSprite(
    project,
    text,
    {
      kind: 'text',
      text,
      style: {
        color: '#253351',
        fontSizePx: title ? 24 : 15,
        fontWeight: title ? 'bold' : 'normal',
      },
    },
    { xPx: 24, yPx, widthPx: 432, heightPx: title ? 38 : 28 },
  );
}

function bodyPose(project: StudioProjectV1, sprite: SpriteInstance): StudioPhysicsPose {
  const { pixelsPerMetre } = project.physics!;
  const { xPx, yPx, widthPx, heightPx } = sprite.transform;
  return {
    xM: (xPx + widthPx / 2) / pixelsPerMetre,
    yM: -(yPx + heightPx / 2) / pixelsPerMetre,
    rotationRad: 0,
  };
}

function placeBall(
  project: StudioProjectV1,
  name: string,
  bounds: SpriteBounds,
  { massKg, restitution, fill }: { massKg: number; restitution: number; fill: string },
) {
  const sprite = placeSprite(
    project,
    name,
    { kind: 'shape', shape: 'ellipse', style: { fill } },
    bounds,
  );
  const body: StudioDynamicBody = {
    id: crypto.randomUUID(),
    type: 'dynamic',
    pose: bodyPose(project, sprite),
    collider: {
      id: crypto.randomUUID(),
      kind: 'circle',
      radiusM: bounds.widthPx / (2 * project.physics!.pixelsPerMetre),
    },
    massKg,
    restitution,
    friction: 0,
    linearDamping: 0,
    angularDamping: 0,
    velocity: { xMps: 0, yMps: 0, angularRadps: 0 },
  };
  sprite.bodyId = body.id;
  project.bodies!.push(body);
  return { sprite, body };
}

function bounce(project: StudioProjectV1): Pick<BehaviorDefinition, 'id' | 'name' | 'source'> {
  placeLabel(project, 'Bouncing ball', 12, true);
  placeLabel(project, 'Score waits for the first floor contact', 302);
  const floor = placeSprite(
    project,
    'Floor',
    { kind: 'shape', shape: 'rectangle', style: { fill: '#64748b' } },
    { xPx: 28, yPx: 282, widthPx: 424, heightPx: 16 },
  );
  const floorId = crypto.randomUUID();
  floor.bodyId = floorId;
  project.bodies!.push({
    id: floorId,
    type: 'static',
    pose: bodyPose(project, floor),
    collider: {
      id: crypto.randomUUID(),
      kind: 'rectangle',
      widthM: floor.transform.widthPx / project.physics!.pixelsPerMetre,
      heightM: floor.transform.heightPx / project.physics!.pixelsPerMetre,
    },
    restitution: 0,
    friction: 0,
    collision: { categoryBits: 2, maskBits: 1 },
  });
  const { sprite: ball, body: ballBody } = placeBall(
    project,
    'Ball',
    { xPx: 222, yPx: 62, widthPx: 36, heightPx: 36 },
    { massKg: 1, restitution: 0.75, fill: '#3568dc' },
  );
  ballBody.collision = { categoryBits: 1, maskBits: 2 };
  const sceneId = project.scenes[0].id;
  const markerId = crypto.randomUUID();
  project.markers = [{ id: markerId, name: 'After the bounce', sceneId, frame: 24 }];
  project.cues = [
    {
      id: crypto.randomUUID(),
      sceneId,
      frame: 0,
      action: { kind: 'wait', signal: 'floor-hit', markerId },
    },
  ];
  const definitionId = crypto.randomUUID();
  project.behaviorInstances = [
    { id: crypto.randomUUID(), spriteId: ball.id, definitionId, enabled: true, parameters: {} },
  ];
  return {
    id: definitionId,
    name: 'Floor contact',
    source: `property hits as number = 0
on spriteContactBegin
  set hits to hits + 1
  set color of sprite to "#e05d32"
  if hits == 1 then
    signal score "floor-hit"
  end if
end`,
  };
}

function impulse(project: StudioProjectV1): Pick<BehaviorDefinition, 'id' | 'name' | 'source'> {
  placeLabel(project, 'Mass and impulse', 12, true);
  placeLabel(project, 'Light ball · 1 kg', 72);
  placeLabel(project, 'Heavy ball · 4 kg', 190);
  placeLabel(project, 'Both balls receive 4 N·s to the right', 293);
  const { sprite: light } = placeBall(
    project,
    'Light ball',
    { xPx: 103, yPx: 112, widthPx: 34, heightPx: 34 },
    { massKg: 1, restitution: 0, fill: '#3568dc' },
  );
  const { sprite: heavy } = placeBall(
    project,
    'Heavy ball',
    { xPx: 103, yPx: 230, widthPx: 34, heightPx: 34 },
    { massKg: 4, restitution: 0, fill: '#e05d32' },
  );
  const definitionId = crypto.randomUUID();
  project.behaviorInstances = [light, heavy].map(({ id: spriteId }) => ({
    id: crypto.randomUUID(),
    spriteId,
    definitionId,
    enabled: true,
    parameters: {},
  }));
  return {
    id: definitionId,
    name: 'Same impulse',
    source: `on spriteEntered
  apply impulse 4 0 to body event.bodyId
end`,
  };
}

function membership(project: StudioProjectV1): Pick<BehaviorDefinition, 'id' | 'name' | 'source'> {
  placeLabel(project, 'Add and remove body', 12, true);
  placeLabel(project, 'Toggle the ball during playback.', 60);
  placeLabel(project, 'The restored ball returns to its saved position.', 288);
  const { body } = placeBall(
    project,
    'Ball',
    { xPx: 212, yPx: 125, widthPx: 56, heightPx: 56 },
    { massKg: 1, restitution: 0, fill: '#3568dc' },
  );
  placeSprite(
    project,
    'Toggle button outline',
    { kind: 'shape', shape: 'rectangle', style: { fill: '#d9ede5', stroke: '#18654d' } },
    { xPx: 150, yPx: 220, widthPx: 180, heightPx: 54 },
  );
  const toggle = placeSprite(
    project,
    'Toggle ball',
    {
      kind: 'text',
      text: 'Toggle ball',
      style: { color: '#18654d', fontSizePx: 16, fontWeight: 'bold', textAlign: 'center' },
    },
    { xPx: 154, yPx: 224, widthPx: 172, heightPx: 46 },
  );
  const definitionId = crypto.randomUUID();
  project.behaviorInstances = [
    {
      id: crypto.randomUUID(),
      spriteId: toggle.id,
      definitionId,
      enabled: true,
      parameters: { target: body.id },
    },
  ];
  // Give the last proposal time to reach the solver before accepting another activation.
  return {
    id: definitionId,
    name: 'Toggle ball membership',
    source: `parameter target as text
property present as boolean = true
property nextToggle as number = 0
on spriteActivated
  if event.tick >= nextToggle then
    if present == true then
      remove body target
      set present to false
    else
      add body target
      set present to true
    end if
    set nextToggle to event.tick + ${studioPhysicsStepTicks}
  end if
end`,
  };
}

export function createStudioPhysicsExample(kind: StudioPhysicsExampleKind): Graph {
  const name = studioPhysicsExampleNames[kind];
  const graph = blankGraph(name);
  graph.diagram.tags = ['physics-example'];
  graph.diagram.description = exampleDescriptions[kind];
  const frameCount = { bounce: 120, impulse: 240, membership: 1800 }[kind];
  const project: StudioProjectV1 = {
    ...emptyStudioProject(),
    scenes: [{ id: crypto.randomUUID(), name, frameCount }],
    stageFrame: { widthPx: 480, heightPx: 340, background: '#f4f7fb' },
    physics: {
      id: crypto.randomUUID(),
      engine: studioPhysicsAdapterVersion,
      stepTicks: studioPhysicsStepTicks,
      impactThresholdNs: studioPhysicsDefaultImpactThresholdNs,
      pixelsPerMetre: kind === 'impulse' ? 10 : 80,
      gravityMps2: kind === 'bounce' ? studioPhysicsGravityMps2 : 0,
    },
    bodies: [],
  };
  const behavior = { bounce, impulse, membership }[kind](project);
  const withBehaviors = setBehaviorLibrary(graph, {
    definitions: [{ ...behavior, version: BEHAVIOR_STUDIO_VERSION }],
    bindings: [],
  });
  return withStudioProject(withBehaviors, project);
}
