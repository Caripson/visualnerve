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

function broadcastCapture(count: number, senderCode: string, receiverCode = receive) {
  const config = capture(senderCode, receiverCode);
  const { project } = config;
  for (let i = 1; i < count; i++) {
    const spriteId = crypto.randomUUID();
    project.sprites.push({ ...project.sprites[0], id: spriteId });
    project.behaviorInstances!.push({
      ...project.behaviorInstances![0],
      id: `listener-${i}`,
      spriteId,
    });
  }
  return config;
}

it('broadcasts once per listening sprite in current Score order, followed by untimed project order', () => {
  const config = broadcastCapture(
    5,
    `property heard as boolean = false
on frameEntered
  send "show" to all sprites with 2, "Ready", false, 1.25 after 5 ticks into heard
end`,
    `property total as number = 0
property label as text = ""
property flag as boolean = true
property quantity as list of decimal = []
property kindSeen as text = ""
on spriteMessage
  set total to event.argumentCount + numberArgument(1) + event.numberValue
  set label to textArgument(2)
  set flag to booleanArgument(3)
  set quantity to append(quantity, decimalArgument(4))
  set kindSeen to concat(event.payloadType, argumentType(3))
end`,
  );
  const { project } = config;
  const [back, plainA, front, plainB, mismatched] = project.sprites.map((sprite) => sprite.id);
  project.channels = ['top', 'below', 'other'].map((id) => ({ id, sceneId, name: id }));
  project.spans = [
    { id: 'early', channelId: 'below', spriteId: back, firstFrame: 0, endFrame: 3 },
    { id: 'late', channelId: 'top', spriteId: front, firstFrame: 1, endFrame: 3 },
    { id: 'wrong', channelId: 'other', spriteId: mismatched, firstFrame: 0, endFrame: 2 },
    { id: 'future', channelId: 'other', spriteId: mismatched, firstFrame: 2, endFrame: 3 },
  ];
  project.frameBehaviors![0].frame = 1;
  const bindings = project.behaviorInstances!;
  bindings[2].spanId = 'late';
  bindings[4].spanId = 'future';
  bindings.push({ ...bindings[0], id: 'second-handler' });
  bindings.reverse();
  const run = new StudioWorkerRun(config);
  const history = new StudioReplayHistory();
  history.apply(run, { kind: 'studio-play' });
  run.advance(100);
  history.apply(run, { kind: 'studio-input', intent: { kind: 'hold' } });
  run.advance(101);
  history.apply(run, { kind: 'studio-pause' });
  const listeners = [front, back, plainA, plainB];
  const args = [
    { type: 'number', value: 2 },
    { type: 'text', value: 'Ready' },
    { type: 'boolean', value: false },
    { type: 'decimal', value: 1.25 },
  ];
  expect(run.state().behaviors?.trace.find((row) => row.outcome === 'handled')).toMatchObject({
    listenerSpriteIds: listeners,
  });
  expect(run.replayProjection().spriteMessages).toMatchObject(
    listeners.map((recipientSpriteId) => ({
      message: { recipientSpriteId, args, dueTick: 105 },
    })),
  );
  const replay = history.prepare(run);
  let verified = false;
  for (let i = 0; i < 40 && !verified; i++) verified = replay.advance();
  expect(verified).toBe(true);
  for (const candidate of [run, replay.candidate]) {
    candidate.play();
    candidate.advance(105);
  }
  expect(replay.candidate.replayProjection()).toEqual(run.replayProjection());
  expect(run.state().score.held).toBe(true);
  expect(run.state().behaviorFault).toBeUndefined();
  const deliveries = messageTrace(run).filter((row) => row.message?.outcome === 'handled');
  expect(deliveries.map((row) => row.message?.sequence)).toEqual([1, 2, 2, 3, 4]);
  expect(deliveries[0]).toMatchObject({
    event: { spriteId: front, args, tick: 105 },
    message: { args, recipientSpriteId: front },
  });
  expect(deliveries[0].event).not.toHaveProperty('payload');
  expect(deliveries[0].message).not.toHaveProperty('payload');
  const instances = run.state().behaviors!.instanceProperties;
  expect(instances.find((row) => row.instanceId === 'frame-sender')?.values).toEqual({
    heard: true,
  });
  for (const row of instances.filter((row) => row.spriteId))
    expect(row.values).toEqual({
      total: 8,
      label: 'Ready',
      flag: false,
      quantity: [1.25],
      kindSeen: 'numberboolean',
    });
});

it('checks current eligibility on delivery without adding later listeners or changing the sender result', () => {
  const config = broadcastCapture(
    3,
    `property heard as boolean = false
on frameEntered
  send "ping" to all sprites after 150 ticks into heard
end`,
  );
  const { project } = config;
  const [closing, changing, opening] = project.sprites.map((sprite) => sprite.id);
  project.channels = ['one', 'two'].map((id) => ({ id, sceneId, name: id }));
  project.spans = [
    { id: 'end', channelId: 'one', spriteId: closing, firstFrame: 0, endFrame: 1 },
    { id: 'start', channelId: 'one', spriteId: opening, firstFrame: 1, endFrame: 3 },
    { id: 'first', channelId: 'two', spriteId: changing, firstFrame: 0, endFrame: 1 },
    { id: 'second', channelId: 'two', spriteId: changing, firstFrame: 1, endFrame: 3 },
  ];
  project.behaviorInstances![1].spanId = 'first';
  const run = new StudioWorkerRun(config);
  run.play();
  run.advance(150);
  expect(
    messageTrace(run).map((row) => [row.message?.recipientSpriteId, row.message?.outcome]),
  ).toEqual([
    [closing, 'queued'],
    [changing, 'queued'],
    [closing, 'inactive'],
    [changing, 'unhandled'],
  ]);
  expect(
    run.state().behaviors!.instanceProperties.find((row) => row.instanceId === 'frame-sender')
      ?.values,
  ).toEqual({ heard: true });
});

it.each([
  {
    count: BEHAVIOR_LIMITS.messagesPerTime + 1,
    frame: 0,
    delay: '150',
    error: 'Too many active recipients',
  },
  {
    count: BEHAVIOR_LIMITS.messagesPerTime / 2 + 1,
    frame: 1,
    delay: '150 - event.frame * 100',
    error: 'due at tick 150',
  },
  { count: 86, frame: 2, delay: '500', error: '256 sprite messages waiting' },
])(
  'rejects a whole broadcast before assigning sequence numbers on $error',
  ({ count, frame, delay, error }) => {
    const config = broadcastCapture(
      count,
      `on frameEntered
  send "delayed" to all sprites after ${delay} ticks
end`,
    );
    const frames = config.project.frameBehaviors!;
    for (let i = 1; i <= frame; i++) frames.push({ ...frames[0], frame: i, id: `repeat-${i}` });
    const run = new StudioWorkerRun(config);
    run.play();
    run.advance(frame * 100);
    expect(run.state().behaviorFault?.message).toContain(error);
    expect(run.state().behaviors?.trace.at(-1)?.listenerSpriteIds).toHaveLength(count);
    expect(run.replayProjection().spriteMessageSequence).toBe(count * frame);
    expect(messageTrace(run)).toHaveLength(count * frame);
    expect(run.replayProjection().spriteMessages).toEqual([]);
  },
);

it('receives all sixteen positional arguments from a directed send and captures its listener snapshot', () => {
  const config = capture(
    `parameter target as text
property heard as boolean = false
on frameEntered
  send "numbers" to sprite target with ${Array.from({ length: 16 }, (_, i) => i + 1).join(', ')} into heard
end`,
    `property lastValue as number = 0
on spriteMessage
  set lastValue to numberArgument(event.argumentCount)
end`,
  );
  const run = new StudioWorkerRun(config);
  run.play();
  run.advance(1);
  expect(run.state().behaviors).toMatchObject({
    trace: expect.arrayContaining([
      expect.objectContaining({ listenerSpriteIds: [receiver], outcome: 'handled' }),
    ]),
    instanceProperties: [{ values: { lastValue: 16 } }, { values: { heard: true } }],
  });
  expect(messageTrace(run).at(-1)?.message?.args).toHaveLength(16);
});

it('carries typed payloads in group order through Hold, paused replay, delivery and reset', () => {
  const other = crypto.randomUUID();
  const config = capture(
    `parameter target as text
parameter other as text
on frameEntered
  send "points" to sprites [other, target] with 0 after 10 ticks
  send "enabled" to sprite target with false
  send "caption" to sprite target with "Ready"
  send "scale" to sprite target with 0.25 after 2 ticks
  send "ping" to sprite other
end`,
    `property points as number = 7
property enabled as boolean = true
property caption as text = ""
property scales as list of decimal = []
property lastType as text = ""
on spriteMessage
  set lastType to event.payloadType
  if lastType == "number" then
    set points to event.numberValue
  end if
  if lastType == "boolean" then
    set enabled to event.booleanValue
  end if
  if lastType == "text" then
    set caption to event.textValue
  end if
  if lastType == "decimal" then
    set scales to append(scales, event.decimalValue)
  end if
end`,
  );
  const { project } = config;
  project.frameBehaviors![0].parameters = { target: receiver, other };
  project.sprites.push({ ...project.sprites[0], id: other });
  project.behaviorInstances!.push({
    ...project.behaviorInstances![0],
    id: 'other-binding',
    spriteId: other,
  });
  const run = new StudioWorkerRun(config);
  const initial = run.state();
  const history = new StudioReplayHistory();
  history.apply(run, { kind: 'studio-play' });
  history.apply(run, { kind: 'studio-input', intent: { kind: 'hold' } });
  run.advance(2);
  history.apply(run, { kind: 'studio-pause' });
  const paused = run.state();
  expect(paused.behaviors?.instanceProperties).toMatchObject([
    { spriteId: receiver, values: { points: 7, enabled: false, caption: 'Ready', scales: [0.25] } },
    { spriteId: other, values: { points: 7, lastType: 'none' } },
  ]);
  const zero = { type: 'number', value: 0 };
  expect(run.replayProjection().spriteMessages).toMatchObject([
    { message: { recipientSpriteId: other, sequence: 1, dueTick: 10, payload: zero } },
    { message: { recipientSpriteId: receiver, sequence: 2, dueTick: 10, payload: zero } },
  ]);
  for (const { event, message } of messageTrace(run).filter(
    (row) => row.message?.name === 'ping',
  )) {
    expect(message).not.toHaveProperty('payload');
    expect(event).not.toHaveProperty('payload');
  }
  run.advance(12);
  expect(run.state()).toEqual(paused);
  const replay = history.prepare(run);
  let verified = false;
  for (let i = 0; i < 40 && !verified; i++) verified = replay.advance();
  expect(verified).toBe(true);
  for (const candidate of [run, replay.candidate]) {
    candidate.play();
    candidate.advance(10);
  }
  expect(replay.candidate.replayProjection()).toEqual(run.replayProjection());
  expect(run.state().score.held).toBe(true);
  expect(messageTrace(run).slice(-2)).toMatchObject(
    [other, receiver].map((spriteId) => ({
      event: { kind: 'spriteMessage', tick: 10, spriteId, payload: zero },
      message: { name: 'points', outcome: 'handled', payload: zero },
    })),
  );
  expect(run.state().behaviors?.instanceProperties.map((row) => row.values.points)).toEqual([0, 0]);
  run.reset();
  expect(run.state()).toEqual(initial);
  run.play();
  run.advance(0);
  expect(run.replayProjection().spriteMessages).toHaveLength(6);
  run.reset();
  expect(run.replayProjection().spriteMessages).toEqual([]);
});

it.each(['', ' with false'])(
  'faults on a missing or wrong number payload%s without publishing writes',
  (payload) => {
    const run = new StudioWorkerRun(
      capture(
        `parameter target as text
on frameEntered
  send "bump" to sprite target${payload}
end`,
        `property countSoFar as number = 3
on spriteMessage
  set countSoFar to 7
  set countSoFar to countSoFar + event.numberValue
end`,
      ),
    );
    run.play();
    run.advance(2);
    const expected = payload ? { payload: { type: 'boolean', value: false } } : {};
    expect(run.state()).toMatchObject({
      status: 'paused',
      tick: 1,
      behaviorFault: {
        line: 4,
        instanceId: 'sprite-receiver',
        event: { kind: 'spriteMessage', ...expected },
      },
      behaviors: { instanceProperties: [{ values: { countSoFar: 3 } }] },
    });
    expect(messageTrace(run).at(-1)?.message).toMatchObject({
      name: 'bump',
      outcome: 'faulted',
      ...expected,
    });
  },
);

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

it.each(['off-span', 'absent-body', 'unhandled', 'disabled', 'no-message-handler'] as const)(
  'reports an %s recipient without invoking its handler',
  (condition) => {
    const config: StudioRunCapture = capture(
      `parameter target as text
property heard as boolean = true
on frameEntered
  send "probe" to all sprites into heard
  send "ping" to sprite target
end`,
      condition === 'no-message-handler'
        ? 'on spriteActivated\n  set opacity of sprite to 10\nend'
        : receive,
    );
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
    } else if (condition === 'disabled') {
      config.project.behaviorInstances![0].enabled = false;
    } else if (condition === 'unhandled') {
      config.project.behaviorInstances = [];
    }
    const run = new StudioWorkerRun(config, StudioPhysicsRuntime);
    run.play();
    run.advance(1);
    expect(run.state().behaviorFault).toBeUndefined();
    expect(run.state().behaviors?.trace.slice(0, 2)).toMatchObject([
      { outcome: 'handled', listenerSpriteIds: [] },
      {
        outcome: 'applied',
        listenerSpriteIds: [],
        detail: expect.stringContaining('no active listeners'),
      },
    ]);
    expect(
      run.state().behaviors?.instanceProperties.find((row) => row.instanceId === 'frame-sender')
        ?.values,
    ).toEqual({ heard: false });
    expect(messageTrace(run)).toMatchObject([
      { event: { kind: 'frameEntered' }, message: { outcome: 'queued' } },
      {
        event: { kind: 'spriteMessage', tick: 1 },
        message: {
          outcome:
            condition === 'off-span' || condition === 'absent-body' ? 'inactive' : 'unhandled',
        },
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

it('preserves the message chain when a sprite steps back and forth through frame scripts', () => {
  const config = capture(
    send,
    `on spriteMessage
  if event.frame == 0 then
    step score forward
  else
    step score backward
  end if
end`,
  );
  config.project.frameBehaviors!.push({
    ...config.project.frameBehaviors![0],
    id: 'other',
    frame: 1,
  });
  const run = new StudioWorkerRun(config);
  run.play();
  run.input({ kind: 'hold' });
  run.advance(100);
  expect(run.state()).toMatchObject({
    status: 'paused',
    tick: BEHAVIOR_LIMITS.messageDepth / 2,
    score: { held: true },
    behaviorFault: { event: { kind: 'frameEntered' }, line: 3 },
  });
  expect(run.state().behaviorFault?.message).toContain('chain is too deep');
});
