import { expect, it, vi } from 'vitest';
import { StudioBehaviorRuntime, type StudioBehaviorSource } from '../src/studio/behavior-runtime';
import { emptyStudioProject } from '../src/studio/document';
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
    fault: expect.stringContaining('The saved marker is not in this run.'),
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
    fault: 'Studio exceeded 256 Behavior handlers at tick 0.',
  });
  expect(runtime.snapshot().trace.at(-1)).toMatchObject({ outcome: 'error' });
});
