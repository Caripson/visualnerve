import { expect, it } from 'vitest';
import {
  StudioBehaviorRuntime,
  type StudioBehaviorSource,
  type StudioPhysicsCommand,
} from '../src/studio/behavior-runtime';
import { emptyStudioProject, getStudioProject } from '../src/studio/document';
import { createStudioPhysicsExample } from '../src/studio/physics-examples';
import { StudioPhysicsRuntime, type StudioPhysicsContact } from '../src/studio/physics-runtime';
import { StudioScoreRuntime } from '../src/studio/score-runtime';

const ballId = '00000000-0000-4000-8000-000000000001';
const floorId = '00000000-0000-4000-8000-000000000002';

const source = (id: string, script: string): StudioBehaviorSource => ({
  id,
  name: id,
  version: 4,
  source: script,
});

function fixture() {
  const saved = getStudioProject(createStudioPhysicsExample('bounce'))!;
  const project = emptyStudioProject();
  project.physics = saved.physics;
  project.bodies = saved.bodies!.map((body) => ({
    ...body,
    id: body.type === 'dynamic' ? ballId : floorId,
    collider: { ...body.collider, id: body.type === 'dynamic' ? 'circle' : 'ground' },
  }));
  project.scenes = [{ id: 'scene', name: 'Bounce', frameCount: 6 }];
  project.channels = [{ id: 'channel', sceneId: 'scene', name: 'Stage' }];
  project.sprites = [
    {
      id: 'sprite',
      name: 'Ball',
      castId: 'cast',
      bodyId: ballId,
      opacity: 1,
      transform: { xPx: 0, yPx: 0, widthPx: 50, heightPx: 50, rotationRad: 0 },
    },
  ];
  project.spans = [
    { id: 'span', spriteId: 'sprite', channelId: 'channel', firstFrame: 0, endFrame: 2 },
  ];
  return project;
}

const pair = {
  id: 'pair',
  bodyAId: ballId,
  colliderAId: 'circle',
  bodyBId: floorId,
  colliderBId: 'ground',
};

it('keeps the begin alias, scopes contact filters, and projects actual color and property state', () => {
  const project = fixture();
  const legacy = source(
    'Legacy start',
    `property starts as number = 0
on spriteContact
  set starts to starts + 1
end`,
  );
  const phased = source(
    'Impact filter',
    `property hits as number = 0
on spriteContactImpact
  if event.normalImpulseMilliNs >= 1500 and event.otherBodyId == "${floorId}" then
    set hits to hits + 1
    set color of sprite to "#46C1AA"
    apply impulse 1 4 to body event.bodyId
  end if
end
on spriteContactEnd
  signal score event.contactId
end`,
  );
  project.behaviorInstances = [legacy, phased].map(({ id }, index) => ({
    id: `binding-${index}`,
    definitionId: id,
    enabled: true,
    parameters: {},
    spriteId: 'sprite',
  }));
  const commands: StudioPhysicsCommand[] = [];
  const runtime = new StudioBehaviorRuntime(project, [legacy, phased], undefined, (command) => {
    commands.push(command);
  });
  const score = new StudioScoreRuntime(project, {
    onArrival: (arrival, depth) => runtime.arrive(arrival, depth),
  });
  score.step(0);
  const contacts: StudioPhysicsContact[] = [
    { ...pair, kind: 'begin', tick: 50 },
    { ...pair, kind: 'impact', tick: 50, normalImpulseNs: 0.5 },
    { ...pair, kind: 'impact', tick: 100, normalImpulseNs: 1.75 },
    { ...pair, kind: 'end', tick: 150 },
  ];
  expect(runtime.contacts(contacts.slice(0, 3), score.snapshot())).toEqual({ signals: [] });
  score.step(100);
  expect(runtime.contacts(contacts.slice(3), score.snapshot())).toMatchObject({
    signals: [{ signal: 'pair', cause: { depth: 0, contact: { id: 'pair' } } }],
  });
  expect(commands).toEqual([{ kind: 'impulse', bodyId: ballId, x: 1, y: 4 }]);
  const snapshot = runtime.snapshot();
  expect(snapshot.spriteColor).toEqual([
    { spriteId: 'sprite', spanId: 'span', instanceId: 'binding-1', color: '#46c1aa' },
  ]);
  expect(snapshot.instanceProperties).toEqual([
    { instanceId: 'binding-0', spriteId: 'sprite', spanId: 'span', values: { starts: 1 } },
    { instanceId: 'binding-1', spriteId: 'sprite', spanId: 'span', values: { hits: 1 } },
  ]);
  expect(
    snapshot.trace.filter(({ outcome }) => outcome === 'handled').map(({ event }) => event),
  ).toMatchObject([
    { kind: 'spriteContact', contactId: 'pair', contactKind: 'begin', normalImpulseMilliNs: 0 },
    { kind: 'spriteContactImpact', contactKind: 'impact', normalImpulseMilliNs: 500 },
    { kind: 'spriteContactImpact', contactKind: 'impact', normalImpulseMilliNs: 1750 },
    { kind: 'spriteContactEnd', contactKind: 'end', normalImpulseMilliNs: 0 },
  ]);
  score.step(200);
  expect(runtime.snapshot().spriteColor).toEqual([]);
  expect(runtime.snapshot().instanceProperties).toEqual([
    { instanceId: 'binding-0', spriteId: 'sprite', values: { starts: 1 } },
    { instanceId: 'binding-1', spriteId: 'sprite', values: { hits: 1 } },
  ]);
  expect(
    runtime.contacts(
      [{ ...pair, kind: 'impact', tick: 250, normalImpulseNs: 3 }],
      score.snapshot(),
    ),
  ).toEqual({ signals: [] });
  expect(commands).toHaveLength(1);
});

it('preserves Score color authority and reports rejected frame physics at its source location', () => {
  const project = fixture();
  const paint = source(
    'Paint on arrival',
    'on spriteEntered\n  set color of sprite to "#009900"\nend',
  );
  const force = source(
    'Frame force',
    `on frameEntered\n  apply force 1 0 to body "${ballId}"\nend`,
  );
  project.tracks = [
    {
      id: 'track',
      spanId: 'span',
      property: 'color',
      keyframes: [{ id: 'key', frame: 0, value: '#000000' }],
    },
  ];
  project.behaviorInstances = [
    { id: 'paint', spriteId: 'sprite', definitionId: paint.id, enabled: true, parameters: {} },
  ];
  project.frameBehaviors = [
    {
      id: 'force',
      sceneId: 'scene',
      frame: 0,
      definitionId: force.id,
      enabled: true,
      parameters: {},
    },
  ];
  const physics = new StudioPhysicsRuntime(project.physics!, project.bodies!, []);
  const runtime = new StudioBehaviorRuntime(project, [paint, force], undefined, (command) => {
    physics.validateCommands([{ tick: 50, command }]);
  });
  const score = new StudioScoreRuntime(project, {
    onArrival: (arrival, depth) => runtime.arrive(arrival, depth),
  });
  const result = score.step(0);
  expect(result.snapshot.fault?.message).toContain(
    'Frame force (2:3): This physics body is inactive.',
  );
  expect(runtime.snapshot().spriteColor).toEqual([]);
  expect(runtime.snapshot().trace).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        instanceId: 'paint',
        outcome: 'conflict',
        detail: 'A Score keyframe track controls color in this span.',
      }),
      expect.objectContaining({
        instanceId: 'force',
        outcome: 'error',
        line: 2,
        column: 3,
        event: expect.objectContaining({ kind: 'frameEntered' }),
      }),
    ]),
  );
});

it('uses each projected sprite’s captured body ID before and after the span without a source UUID', () => {
  const project = fixture();
  const relocatedBodyId = '00000000-0000-4000-8000-000000000003';
  project.sprites[0].bodyId = relocatedBodyId;
  project.bodies!.find(({ id }) => id === ballId)!.id = relocatedBodyId;
  project.channels.push({ id: 'plain-channel', sceneId: 'scene', name: 'Other' });
  project.sprites.push({ ...project.sprites[0], id: 'plain', bodyId: undefined });
  project.spans.push({
    ...project.spans[0],
    id: 'plain-span',
    spriteId: 'plain',
    channelId: 'plain-channel',
  });
  const kick = source(
    'Kick projected ball',
    `on spriteEntered
  if event.bodyId != "" then
    apply impulse 2 0 to body event.bodyId
  end if
end
on spriteExited
  if event.bodyId != "" then
    signal score event.bodyId
  end if
end`,
  );
  project.behaviorInstances = project.sprites.map(({ id }) => ({
    id,
    spriteId: id,
    definitionId: kick.id,
    enabled: true,
    parameters: {},
  }));
  const commands: StudioPhysicsCommand[] = [];
  const runtime = new StudioBehaviorRuntime(project, [kick], undefined, (command) => {
    commands.push(command);
  });
  const score = new StudioScoreRuntime(project, {
    onArrival: (arrival, depth) => runtime.arrive(arrival, depth),
  });
  score.step(0);
  expect(commands).toEqual([{ kind: 'impulse', bodyId: relocatedBodyId, x: 2, y: 0 }]);
  score.step(100);
  const exit = score.step(200);
  expect(exit.events).toContainEqual(
    expect.objectContaining({ kind: 'signal', signal: relocatedBodyId }),
  );
  expect(runtime.snapshot().trace).toContainEqual(
    expect.objectContaining({
      instanceId: 'plain',
      outcome: 'handled',
      event: expect.objectContaining({ kind: 'spriteExited', bodyId: '' }),
    }),
  );
});
