import { expect, it } from 'vitest';
import { BEHAVIOR_LIMITS } from '../src/behaviors/language-contract';
import { createBasicModel } from '../src/simulation/examples';
import type { StudioRunCapture } from '../src/simulation/protocol';
import { createEmptySimulationModel } from '../src/simulation/starter';
import { StudioReplayHistory } from '../src/simulation/studio-replay';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import { emptyStudioProject, getStudioProject } from '../src/studio/document';
import { createStudioPhysicsExample } from '../src/studio/physics-examples';
import { StudioPhysicsRuntime } from '../src/studio/physics-runtime';

const sceneId = 'message-scene';
const receiver = '94d27310-f5cc-4fb9-9364-5128fa7257cf';

function capture(senderCode: string, receiverCode: string, parameters = { target: receiver }) {
  const project = emptyStudioProject();
  project.scenes = [{ id: sceneId, name: 'Messages', frameCount: 30 }];
  project.cast = [
    { id: 'cast', name: 'Message receiver', content: { kind: 'shape', shape: 'rectangle' } },
  ];
  project.sprites = [
    {
      id: receiver,
      castId: 'cast',
      name: 'Receiver',
      opacity: 1,
      transform: { xPx: 0, yPx: 0, widthPx: 50, heightPx: 50, rotationRad: 0 },
    },
  ];
  project.frameBehaviors = [
    {
      id: 'frame-sender',
      sceneId,
      frame: 0,
      definitionId: 'sender',
      enabled: true,
      parameters,
    },
  ];
  project.behaviorInstances = [
    {
      id: 'sprite-receiver',
      spriteId: receiver,
      definitionId: 'receiver',
      enabled: true,
      parameters,
    },
  ];
  return {
    project,
    model: createEmptySimulationModel(),
    options: { runId: 'messages', seed: 1, durationSeconds: 1 },
    behaviorSources: [
      { id: 'sender', name: 'Send a message', version: 4, source: senderCode },
      { id: 'receiver', name: 'Receive a message', version: 4, source: receiverCode },
    ],
  } satisfies StudioRunCapture;
}

const receive = `property received as number = 0
on spriteMessage
  set received to received + 1
end`;

const send = `parameter target as text
on frameEntered
  send "ping" to sprite target
end`;

const messageTrace = (run: StudioWorkerRun) =>
  run.state().behaviors?.trace.filter(({ message }) => message) ?? [];

it('delivers by due tick and send order while Score stays held, including after Replay and resume', () => {
  const run = new StudioWorkerRun(
    capture(
      `parameter target as text
on frameEntered
  send "first delayed" to sprite target after 50 ticks
  send "next tick" to sprite target after 0 ticks
  send "second delayed" to sprite target after 50 ticks
  send "last" to sprite target after 90 ticks
  send "outside" to sprite target after 3001 ticks
end`,
      receive,
    ),
  );
  const initial = run.state();
  const history = new StudioReplayHistory();
  history.apply(run, { kind: 'studio-play' });
  history.apply(run, { kind: 'studio-input', intent: { kind: 'hold' } });
  run.advance(2);
  history.apply(run, { kind: 'studio-pause' });
  const paused = run.state();
  expect(paused).toMatchObject({
    status: 'paused',
    tick: 2,
    score: { held: true, position: { frame: 0 }, arrivalOrdinal: 1 },
    behaviors: { instanceProperties: [{ values: { received: 1 } }] },
  });
  expect(
    run.replayProjection().spriteMessages.map(({ message }) => [message.dueTick, message.sequence]),
  ).toEqual([
    [50, 1],
    [50, 3],
    [90, 4],
  ]);
  expect(
    messageTrace(run).find(({ message }) => message?.name === 'outside')?.message,
  ).toMatchObject({ outcome: 'beyond-horizon', dueTick: 3001 });
  expect(run.advance(100)).toBe(true);
  expect(run.state()).toEqual(paused);

  const replay = history.prepare(run);
  let verified = false;
  for (let index = 0; index < 40 && !verified; index++) verified = replay.advance();
  expect(verified).toBe(true);
  expect(replay.candidate.replayProjection()).toEqual(run.replayProjection());
  for (const candidate of [run, replay.candidate]) {
    candidate.play();
    candidate.advance(100);
  }
  expect(replay.candidate.replayProjection()).toEqual(run.replayProjection());
  expect(run.state().score).toEqual(paused.score);
  expect(run.state().inputs).toEqual(paused.inputs);
  expect(
    messageTrace(run)
      .filter(({ message }) => message?.outcome === 'handled')
      .map(({ event, message }) => [event.tick, message?.sequence]),
  ).toEqual([
    [1, 2],
    [50, 1],
    [50, 3],
    [90, 4],
  ]);
  expect(messageTrace(run).at(-1)).toMatchObject({
    instanceId: 'sprite-receiver',
    event: {
      kind: 'spriteMessage',
      tick: 90,
      frame: 0,
      message: 'last',
      spriteId: receiver,
      senderSpriteId: '',
      senderBindingId: 'frame-sender',
    },
    message: { name: 'last', outcome: 'handled', sentTick: 0, dueTick: 90 },
  });
  run.reset();
  expect(run.state()).toEqual(initial);
  expect(run.replayProjection()).toMatchObject({ spriteMessages: [], spriteMessageSequence: 0 });
});

it.each(['off-span', 'absent-body', 'unhandled'] as const)(
  'reports an %s recipient without invoking its handler',
  (condition) => {
    const config: StudioRunCapture = capture(send, receive);
    if (condition === 'off-span') {
      config.project.channels = [{ id: 'timed', sceneId, name: 'Timed sprites' }];
      config.project.spans = [
        { id: 'later', channelId: 'timed', spriteId: receiver, firstFrame: 2, endFrame: 5 },
      ];
    } else if (condition === 'absent-body') {
      config.project.physics = { id: 'world', pixelsPerMetre: 100, gravityMps2: 0 };
      config.project.bodies = [
        {
          id: 'body',
          type: 'static',
          pose: { xM: 0, yM: 0, rotationRad: 0 },
          collider: { id: 'shape', kind: 'circle', radiusM: 0.3 },
          restitution: 0,
          friction: 0,
        },
      ];
      config.project.sprites[0].bodyId = 'body';
      config.initialBodyIds = [];
    } else {
      config.project.behaviorInstances = [];
    }
    const run = new StudioWorkerRun(config, StudioPhysicsRuntime);
    run.play();
    run.advance(1);
    expect(messageTrace(run)).toMatchObject([
      { event: { kind: 'frameEntered' }, message: { outcome: 'queued' } },
      {
        event: { kind: 'spriteMessage', tick: 1 },
        message: { outcome: condition === 'unhandled' ? 'unhandled' : 'inactive' },
      },
    ]);
  },
);

it('keeps overdue messages dormant during a paused Explore boundary', () => {
  const config: StudioRunCapture = capture(send, receive);
  config.model = createBasicModel({ particles: 1 });
  config.project.exploreControls = [
    {
      id: 'route',
      label: 'Route',
      unit: '',
      help: '',
      target: { kind: 'edge-enabled', edgeId: 'source-work' },
      input: { kind: 'boolean', initial: true },
    },
  ];
  const run = new StudioWorkerRun(config);
  const history = new StudioReplayHistory();
  history.apply(run, { kind: 'studio-play' });
  history.apply(run, { kind: 'studio-input', intent: { kind: 'hold' } });
  run.advance(0);
  history.apply(run, { kind: 'studio-pause' });
  expect(
    history.apply(run, {
      kind: 'studio-input',
      intent: { kind: 'explore-set', controlId: 'route', value: false },
    }),
  ).toBe(3);
  expect(run.state()).toMatchObject({
    status: 'paused',
    tick: 3,
    explore: { values: { route: false } },
  });
  expect(messageTrace(run)).toMatchObject([{ message: { outcome: 'queued', dueTick: 1 } }]);

  const replay = history.prepare(run);
  let verified = false;
  for (let index = 0; index < 40 && !verified; index++) verified = replay.advance();
  expect(verified).toBe(true);
  expect(replay.candidate.replayProjection()).toEqual(run.replayProjection());
  run.play();
  run.advance(5);
  expect(messageTrace(run).at(-1)).toMatchObject({
    event: { kind: 'spriteMessage', tick: 4, frame: 0 },
    message: { outcome: 'handled', dueTick: 1 },
  });
});

it('pauses a recursive directed message and attributes it to the receiving source', () => {
  const run = new StudioWorkerRun(
    capture(
      send,
      `parameter target as text
on spriteMessage
  send "pong" to sprite target
end`,
    ),
  );
  run.play();
  run.advance(100);
  expect(run.state()).toMatchObject({
    status: 'paused',
    tick: BEHAVIOR_LIMITS.messageDepth,
    behaviorFault: {
      instanceId: 'sprite-receiver',
      definitionId: 'receiver',
      line: 3,
      event: { kind: 'spriteMessage', spriteId: receiver, senderSpriteId: receiver },
      message: expect.stringContaining('chain is too deep'),
    },
  });
  expect(messageTrace(run).at(-1)?.message).toMatchObject({
    outcome: 'faulted',
    sequence: BEHAVIOR_LIMITS.messageDepth,
  });
  expect(run.replayProjection().spriteMessages).toEqual([]);
});

it('marks a received message faulted when its captured body is inactive and replays the fault', () => {
  const saved = getStudioProject(createStudioPhysicsExample('membership'))!;
  const [body] = saved.bodies!;
  const config: StudioRunCapture = capture(
    send,
    `on spriteMessage
  apply impulse 1 0 to body "${body.id}"
end`,
  );
  config.project.physics = saved.physics;
  config.project.bodies = [body];
  config.initialBodyIds = [];
  const run = new StudioWorkerRun(config, StudioPhysicsRuntime);
  const history = new StudioReplayHistory();
  history.apply(run, { kind: 'studio-play' });
  run.advance(1);
  expect(run.state()).toMatchObject({
    status: 'paused',
    tick: 1,
    behaviorFault: {
      instanceId: 'sprite-receiver',
      line: 2,
      message: expect.stringContaining('physics body is inactive'),
    },
  });
  expect(messageTrace(run)).toMatchObject([
    { event: { kind: 'frameEntered' }, message: { sequence: 1, outcome: 'queued' } },
    { event: { kind: 'spriteMessage' }, message: { sequence: 1, outcome: 'faulted' } },
  ]);
  expect(run.state().physics).toMatchObject({ bodies: [], commands: [] });
  const replay = history.prepare(run);
  let verified = false;
  for (let index = 0; index < 40 && !verified; index++) verified = replay.advance();
  expect(verified).toBe(true);
  expect(replay.candidate.replayProjection()).toEqual(run.replayProjection());
});

it('keeps message depth through an authored wait and marker arrival while Score is held', () => {
  const config: StudioRunCapture = capture(
    send,
    `on spriteMessage
  signal score "again"
end`,
  );
  config.project.markers = [{ id: 'again', name: 'Again', sceneId, frame: 0 }];
  config.project.cues = [
    { id: 'wait', sceneId, frame: 0, action: { kind: 'wait', signal: 'again', markerId: 'again' } },
  ];
  const run = new StudioWorkerRun(config);
  run.play();
  run.input({ kind: 'hold' });
  run.advance(200);
  expect(run.state()).toMatchObject({
    status: 'paused',
    tick: BEHAVIOR_LIMITS.messageDepth / 2,
    score: { held: true, position: { frame: 0 } },
    behaviorFault: { instanceId: 'frame-sender', event: { kind: 'frameEntered' }, line: 3 },
  });
  expect(run.state().behaviorFault?.message).toContain('chain is too deep');
});

it.each([
  { dueTicks: [200, 200], expected: '128 sprite messages due at tick 200' },
  { dueTicks: [1000, 1100, 1200], expected: '256 sprite messages waiting for delivery' },
])('bounds mailbox admission across different send ticks ($expected)', ({ dueTicks, expected }) => {
  const config: StudioRunCapture = capture(
    `parameter target as text
parameter delay as number
on frameEntered
  repeat 32
    send "many" to sprite target after delay ticks
  end repeat
end`,
    receive,
  );
  config.project.frameBehaviors = dueTicks.flatMap((dueTick, frame) =>
    Array.from({ length: 4 }, (_, order) => ({
      id: `${frame}-${order}`,
      sceneId,
      frame,
      definitionId: 'sender',
      enabled: true,
      parameters: { target: receiver, delay: dueTick - frame * 100 },
    })),
  );
  const run = new StudioWorkerRun(config);
  run.play();
  run.advance(299);
  const frame = dueTicks.length - 1;
  expect(run.state()).toMatchObject({
    status: 'paused',
    tick: frame * 100,
    behaviorFault: {
      instanceId: `${frame}-0`,
      line: 5,
      event: { kind: 'frameEntered', frame },
      message: expect.stringContaining(expected),
    },
  });
  expect(messageTrace(run)).toHaveLength(frame * BEHAVIOR_LIMITS.messagesPerTime);
  expect(run.replayProjection().spriteMessages).toEqual([]);
});
