import { expect, it, vi } from 'vitest';
import { StudioBehaviorRuntime, type StudioBehaviorSource } from '../src/studio/behavior-runtime';
import {
  indexStudioSpriteActivations,
  studioSpriteActivationIdsAt,
} from '../src/studio/behavior-references';
import { emptyStudioProject, type StudioBehaviorInstance } from '../src/studio/document';
import type { StudioPhysicsContact } from '../src/studio/physics-runtime';
import { StudioScoreRuntime } from '../src/studio/score-runtime';

const markerId = 'c0bf4708-5cc1-44ed-abff-193068dc6cfe';
const activation: StudioBehaviorSource = {
  id: 'activation',
  name: 'Sprite activation',
  version: 4,
  source: `parameter destination as text
property visits as number = 0
on spriteActivated
  set visits to visits + 1
  set opacity of sprite to 45
  signal score event.input
  go to marker destination
  signal score "after"
end`,
};

function fixture() {
  const project = emptyStudioProject();
  project.scenes = [{ id: 'scene', name: 'Stage', frameCount: 6 }];
  project.channels = [{ id: 'channel', sceneId: 'scene', name: 'Sprite channel' }];
  project.sprites = ['scheduled', 'unscheduled', 'disabled', 'unavailable'].map((id) => ({
    id,
    name: id,
    castId: 'cast',
    opacity: 1,
    transform: { xPx: 0, yPx: 0, widthPx: 50, heightPx: 50, rotationRad: 0 },
    ...(id === 'scheduled' ? { bodyId: 'body' } : {}),
  }));
  project.spans = [
    { id: 'span', spriteId: 'scheduled', channelId: 'channel', firstFrame: 0, endFrame: 1 },
  ];
  project.behaviorInstances = project.sprites.map(({ id }) => ({
    id: `binding-${id}`,
    spriteId: id,
    definitionId: id === 'unavailable' ? 'missing' : activation.id,
    enabled: id !== 'disabled',
    parameters: { destination: markerId },
  }));
  return project;
}

it('dispatches only eligible captured sprites and retains ordered Score effects and context', () => {
  const project = fixture();
  const validateMarker = vi.fn();
  const runtime = new StudioBehaviorRuntime(
    project,
    [activation],
    undefined,
    undefined,
    validateMarker,
  );
  const score = new StudioScoreRuntime(project, {
    onArrival: (arrival, depth) => runtime.arrive(arrival, depth),
  });
  score.step(0);

  expect(runtime.canActivate('scheduled')).toBe(true);
  expect(runtime.canActivate('unscheduled')).toBe(true);
  expect(runtime.canActivate('disabled')).toBe(false);
  expect(runtime.canActivate('unavailable')).toBe(false);
  const ignored = { scoreIntents: [], activated: false };
  expect(runtime.activate('disabled', 'pointer', 20, score.snapshot())).toEqual(ignored);
  expect(runtime.activate('unavailable', 'keyboard', 20, score.snapshot())).toEqual(ignored);

  expect(runtime.activate('scheduled', 'keyboard', 20, score.snapshot())).toEqual({
    activated: true,
    scoreIntents: [
      { kind: 'signal', signal: 'keyboard' },
      { kind: 'goto', markerId },
      { kind: 'signal', signal: 'after' },
    ],
  });
  expect(validateMarker).toHaveBeenCalledOnce();
  expect(validateMarker).toHaveBeenCalledWith(markerId);
  expect(runtime.snapshot()).toMatchObject({
    spriteOpacity: [{ spriteId: 'scheduled', spanId: 'span', percent: 45 }],
    trace: expect.arrayContaining([
      {
        instanceId: 'binding-scheduled',
        definitionId: activation.id,
        name: activation.name,
        outcome: 'handled',
        line: 3,
        column: 1,
        event: {
          kind: 'spriteActivated',
          input: 'keyboard',
          sceneId: 'scene',
          frame: 0,
          tick: 20,
          arrivalOrdinal: 1,
          spriteId: 'scheduled',
          spanId: 'span',
          bodyId: 'body',
        },
      },
    ]),
  });

  runtime.bodyRemoved('body');
  expect(runtime.activate('scheduled', 'touch', 30, score.snapshot())).toEqual(ignored);
  expect(runtime.snapshot().spriteOpacity).toEqual([]);
  score.step(100);
  runtime.bodyAdded('body');
  expect(runtime.activate('scheduled', 'api', 100, score.snapshot())).toEqual(ignored);
  expect(runtime.activate('unscheduled', 'touch', 100, score.snapshot())).toMatchObject({
    activated: true,
  });
  expect(runtime.snapshot().spriteOpacity).toMatchObject([
    { spriteId: 'unscheduled', spanId: '', percent: 45 },
  ]);
  expect(validateMarker).toHaveBeenCalledTimes(2);
});

it('diagnoses marker validation failures without returning partial Score effects', () => {
  const project = fixture();
  const runtime = new StudioBehaviorRuntime(project, [activation], undefined, undefined, () => {
    throw new Error('The saved marker is not in this run.');
  });
  const score = new StudioScoreRuntime(project);
  const result = runtime.activate('unscheduled', 'api', 0, score.snapshot());
  expect(result).toEqual({
    activated: true,
    scoreIntents: [],
    fault: expect.objectContaining({
      message: expect.stringContaining('The saved marker is not in this run.'),
      event: expect.objectContaining({ kind: 'spriteActivated', spriteId: 'unscheduled' }),
      line: 7,
      column: 3,
    }),
  });
  expect(runtime.snapshot().trace.at(-1)).toMatchObject({
    outcome: 'error',
    line: 7,
    column: 3,
    detail: 'The saved marker is not in this run.',
  });
});

it('uses the same per-tick handler limit for activations', () => {
  const project = fixture();
  project.behaviorInstances = project.behaviorInstances!.map((binding) => ({
    ...binding,
    parameters: {},
  }));
  const runtime = new StudioBehaviorRuntime(project, [
    { ...activation, source: 'on spriteActivated\nend' },
  ]);
  const score = new StudioScoreRuntime(project).snapshot();
  for (let count = 0; count < 256; count++) {
    expect(runtime.activate('unscheduled', 'pointer', 0, score)).toEqual({
      activated: true,
      scoreIntents: [],
    });
  }
  expect(runtime.activate('unscheduled', 'pointer', 0, score)).toEqual({
    activated: true,
    scoreIntents: [],
    fault: expect.objectContaining({
      message: 'Studio exceeded 256 Behavior handlers at tick 0.',
      event: expect.objectContaining({ spriteId: 'unscheduled', input: 'pointer' }),
    }),
  });
  expect(runtime.snapshot().trace.at(-1)).toMatchObject({ outcome: 'error' });
});

it('scopes reusable handlers and state to one scheduled span while preserving sprite-wide handlers', () => {
  const project = fixture();
  project.spans.push(
    { ...project.spans[0], id: 'later', firstFrame: 1, endFrame: 2 },
    { ...project.spans[0], id: 'unbound', firstFrame: 2, endFrame: 3 },
  );
  project.markers = [{ id: markerId, name: 'Opening', sceneId: 'scene', frame: 0 }];
  const scoped = {
    ...activation,
    source: `parameter amount as number
parameter caption as text
property visits as number = 0
property hits as number = 0
on spriteEntered
  set visits to visits + 1
  set opacity of sprite to amount
end
on spriteExited
  signal score caption
end
on spriteContactBegin
  set hits to hits + 1
end
on spriteActivated
  signal score caption
end`,
  };
  const spriteWide = {
    ...activation,
    id: 'sprite-wide',
    source: 'on spriteEntered\nend',
  };
  const timedBindings: Omit<StudioBehaviorInstance, 'spriteId' | 'enabled'>[] = [
    {
      id: 'first',
      spanId: 'span',
      definitionId: scoped.id,
      parameters: { amount: 30, caption: 'first' },
    },
    {
      id: 'second',
      spanId: 'later',
      definitionId: scoped.id,
      parameters: { amount: 60, caption: 'second' },
    },
    { id: 'always', definitionId: spriteWide.id, parameters: {} },
  ];
  project.behaviorInstances = [
    ...timedBindings.map((binding) => ({ ...binding, spriteId: 'scheduled', enabled: true })),
    {
      id: 'untimed',
      spriteId: 'unscheduled',
      definitionId: scoped.id,
      enabled: true,
      parameters: { amount: 80, caption: 'untimed' },
    },
  ];
  const sources = [scoped, spriteWide];
  const runtime = new StudioBehaviorRuntime(project, sources);
  const score = new StudioScoreRuntime(project, {
    onArrival: (arrival, depth) => runtime.arrive(arrival, depth),
  });
  const contact: StudioPhysicsContact = {
    id: 'body-pair',
    kind: 'begin',
    tick: 20,
    bodyAId: 'body',
    colliderAId: 'circle',
    bodyBId: 'floor',
    colliderBId: 'surface',
  };
  const properties = (id: string, values: { visits: number; hits: number }) =>
    expect.objectContaining({ instanceId: id, values });
  const activationResult = (signal: string) => ({
    activated: true,
    scoreIntents: [{ kind: 'signal', signal }],
  });

  expect(runtime.canActivate('scheduled')).toBe(true);
  const index = indexStudioSpriteActivations(project, sources);
  expect(studioSpriteActivationIdsAt(index)).toEqual(new Set(['unscheduled']));
  expect(studioSpriteActivationIdsAt(index, new Map([['scheduled', { spanId: 'span' }]]))).toEqual(
    new Set(['scheduled', 'unscheduled']),
  );
  expect(
    studioSpriteActivationIdsAt(index, new Map([['scheduled', { spanId: 'unbound' }]])),
  ).toEqual(new Set(['unscheduled']));

  score.step(0);
  runtime.contacts([contact], score.snapshot());
  expect(runtime.activate('scheduled', 'keyboard', 20, score.snapshot())).toEqual(
    activationResult('first'),
  );
  expect(runtime.snapshot().spriteOpacity).toMatchObject([
    { spanId: 'span', instanceId: 'first', percent: 30 },
  ]);
  expect(runtime.snapshot().instanceProperties).toEqual([
    properties('first', { visits: 1, hits: 1 }),
    properties('untimed', { visits: 0, hits: 0 }),
  ]);

  score.step(100);
  expect(runtime.activate('scheduled', 'pointer', 110, score.snapshot())).toEqual(
    activationResult('second'),
  );
  expect(runtime.snapshot().spriteOpacity).toMatchObject([
    { spanId: 'later', instanceId: 'second', percent: 60 },
  ]);
  expect(runtime.snapshot().instanceProperties).toContainEqual(
    properties('second', { visits: 1, hits: 0 }),
  );
  expect(runtime.snapshot().instanceProperties).not.toContainEqual(
    expect.objectContaining({ instanceId: 'first' }),
  );

  score.step(200);
  runtime.contacts([{ ...contact, tick: 210 }], score.snapshot());
  expect(runtime.activate('scheduled', 'api', 210, score.snapshot())).toEqual({
    activated: false,
    scoreIntents: [],
  });
  expect(runtime.activate('unscheduled', 'touch', 210, score.snapshot())).toEqual(
    activationResult('untimed'),
  );
  expect(runtime.snapshot().spriteOpacity).toEqual([]);
  expect(
    runtime
      .snapshot()
      .trace.filter(
        ({ outcome, event }) =>
          outcome === 'handled' && 'spanId' in event && event.spanId === 'unbound',
      ),
  ).toMatchObject([{ instanceId: 'always', event: { kind: 'spriteEntered' } }]);

  score.step(300, [{ kind: 'goto', markerId }]);
  expect(runtime.snapshot().instanceProperties).toContainEqual(
    properties('first', { visits: 2, hits: 1 }),
  );
  expect(
    runtime
      .snapshot()
      .trace.filter(({ outcome, event }) => outcome === 'handled' && event.kind === 'spriteExited'),
  ).toMatchObject([{ instanceId: 'first' }, { instanceId: 'second' }]);
});
