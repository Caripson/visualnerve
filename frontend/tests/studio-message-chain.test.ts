import { expect, it } from 'vitest';
import { BEHAVIOR_LIMITS } from '../src/behaviors/language-contract';
import type { StudioRunCapture } from '../src/simulation/protocol';
import { createEmptySimulationModel } from '../src/simulation/starter';
import { StudioReplayHistory } from '../src/simulation/studio-replay';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import { emptyStudioProject } from '../src/studio/document';

const sender = 'a383661c-1234-4a05-95f5-55e30e4e6d7f';
const target = 'bb6b138a-ec74-47bf-9081-bac9490016f3';
const append = (label: string) => `set route to concat(route, "${label}")`;

function fixture({
  send = 'send "ping" to sprite target',
  sprite = [],
  cast = [],
  frame = [],
  movie = [],
  frameNumber = 0,
}: {
  send?: string;
  sprite?: string[];
  cast?: string[];
  frame?: string[];
  movie?: string[];
  frameNumber?: number;
}) {
  const project = emptyStudioProject();
  project.scenes = [{ id: 'scene', name: 'Messages', frameCount: 6 }];
  project.cast = ['button', 'label'].map((id) => ({
    id,
    name: id,
    content: { kind: 'text', text: id },
  }));
  project.sprites = [sender, target].map((id, i) => ({
    id,
    castId: project.cast[i].id,
    name: id,
    opacity: 1,
    transform: { xPx: 0, yPx: 0, widthPx: 40, heightPx: 20, rotationRad: 0 },
  }));
  const behaviorSources = [
    {
      id: 'send',
      name: 'Send',
      version: 4,
      source: `parameter target as text
property heard as boolean = false
on spriteActivated
  ${send}
end`,
    },
  ];
  function bind(kind: string, index: number, body: string) {
    const id = `${kind}-${index}`;
    behaviorSources.push({
      id,
      name: id,
      version: 4,
      source: `global route as text = ""
on ${kind}Message
  ${body}
end`,
    });
    return { id, definitionId: id, enabled: true, parameters: {} };
  }
  project.behaviorInstances = [
    { id: 'button', definitionId: 'send', spriteId: sender, enabled: true, parameters: { target } },
    ...sprite.map((body, i) => ({ ...bind('sprite', i, body), spriteId: target })),
  ];
  project.castBehaviors = cast.map((body, i) => ({ ...bind('cast', i, body), castId: 'label' }));
  project.frameBehaviors = frame.map((body, i) => ({
    ...bind('frame', i, body),
    sceneId: 'scene',
    frame: frameNumber,
  }));
  project.movieBehaviors = movie.map((body, i) => bind('movie', i, body));
  return {
    project,
    behaviorSources,
    model: createEmptySimulationModel(),
    options: { runId: 'chain', seed: 1, durationSeconds: 1 },
  } satisfies StudioRunCapture;
}

function start(capture: StudioRunCapture, tick = 1) {
  const run = new StudioWorkerRun(capture);
  const history = new StudioReplayHistory();
  history.apply(run, { kind: 'studio-play' });
  history.apply(run, {
    kind: 'studio-input',
    intent: { kind: 'sprite-activate', spriteId: sender, input: 'pointer' },
  });
  run.advance(tick);
  return { run, history };
}

const deliveries = (run: StudioWorkerRun) =>
  run.state().behaviors!.trace.filter((row) => row.message?.outcome === 'handled');

it('visits sprite peers, then Cast, the delivery frame and movie with the original sender and arguments', () => {
  const pass = (tag: string) => `${append(tag)}\npass\n${append('x')}`;
  const capture = fixture({
    send: 'send "score" to sprite target with 2, "Ready", false after 150 ticks',
    sprite: [pass('S'), append('P')],
    cast: [pass('C'), append('x')],
    frame: [pass('F'), append('x')],
    frameNumber: 1,
    movie: ['set route to concat(route, textArgument(2))'],
  });
  const { run, history } = start(capture, 150);
  expect(run.state().behaviorFault).toBeUndefined();
  expect(run.state().behaviors?.globals).toEqual({ route: 'SPCFReady' });
  const rows = deliveries(run);
  expect(rows.map((row) => [row.instanceId, row.propagation])).toEqual([
    ['sprite-0', 'pass'],
    ['sprite-1', undefined],
    ['cast-0', 'pass'],
    ['frame-0', 'pass'],
    ['movie-0', undefined],
  ]);
  for (const row of rows) {
    expect(row.event).toMatchObject({
      spriteId: target,
      senderSpriteId: sender,
      senderBindingId: 'button',
      tick: 150,
      frame: 1,
      message: 'score',
      args: [
        { type: 'number', value: 2 },
        { type: 'text', value: 'Ready' },
        { type: 'boolean', value: false },
      ],
    });
    if (row.event.kind !== 'spriteMessage') expect(row.event).toMatchObject({ castId: 'label' });
    expect(row.message?.sequence).toBe(1);
  }
  history.apply(run, { kind: 'studio-pause' });
  const replay = history.prepare(run);
  let verified = false;
  for (let i = 0; i < 40 && !verified; i++) verified = replay.advance();
  expect(verified).toBe(true);
  expect(replay.candidate.replayProjection()).toEqual(run.replayProjection());
  run.reset();
  expect(run.state()).toEqual(new StudioWorkerRun(capture).state());
});

it.each([
  { cast: [append('C')], frame: [append('F')], expected: 'C' },
  { cast: [], frame: [append('F')], expected: 'F' },
  { cast: [], frame: [], expected: 'M' },
])(
  'falls through absent levels and consumes a directed message at $expected',
  ({ cast, frame, expected }) => {
    const { run } = start(fixture({ cast, frame, movie: [append('M')] }));
    expect(run.state().behaviors?.globals).toEqual({ route: expected });
    expect(deliveries(run)).toHaveLength(1);
  },
);

it('finishes after stopEvent, skips remaining peers and levels and continues with the next delivery', () => {
  const { run } = start(
    fixture({
      send: 'send "stop" to sprite target\nsend "next" to sprite target',
      sprite: [
        `if event.message == "stop" then
    stopEvent
  end if
  ${append('A')}`,
        append('B'),
      ],
      cast: [append('C')],
      movie: [append('x')],
    }),
  );
  expect(run.state().behaviors?.globals).toEqual({ route: 'AABC' });
  expect(
    deliveries(run).map((row) => [row.message?.sequence, row.instanceId, row.propagation]),
  ).toEqual([
    [1, 'sprite-0', 'stopEvent'],
    [2, 'sprite-0', undefined],
    [2, 'sprite-1', undefined],
    [2, 'cast-0', undefined],
  ]);
});

it('broadcasts to every placement of a listening Cast member, excluding frame-only and movie-only listeners', () => {
  const capture = fixture({
    send: 'send "mark" to all sprites into heard',
    cast: ['set route to concat(route, event.castId)'],
    frame: [append('x')],
    movie: [append('x')],
  });
  const second = crypto.randomUUID();
  capture.project.sprites.push({ ...capture.project.sprites[1], id: second });
  const { run } = start(capture);
  expect(run.state().behaviors).toMatchObject({
    globals: { route: 'labellabel' },
    instanceProperties: [{ instanceId: 'button', values: { heard: true } }],
  });
  expect(deliveries(run).map((row) => row.message?.recipientSpriteId)).toEqual([target, second]);
  capture.project.castBehaviors![0].enabled = false;
  const disabled = start(capture).run;
  expect(deliveries(disabled)).toEqual([]);
  expect(disabled.state().behaviors?.instanceProperties[0].values).toEqual({ heard: false });
});

it('halts the chain on a failed Cast handler and retains only previously committed writes', () => {
  const { run } = start(
    fixture({
      send: 'send "mark" to sprite target with false',
      sprite: [append('S')],
      cast: [`${append('x')}\nset route to event.textValue`],
      movie: [append('x')],
    }),
  );
  expect(run.state()).toMatchObject({
    status: 'paused',
    behaviors: { globals: { route: 'S' } },
    behaviorFault: {
      instanceId: 'cast-0',
      event: { kind: 'castMessage', castId: 'label', spriteId: target },
    },
  });
  expect(run.state().behaviors?.trace.at(-1)?.message?.outcome).toBe('faulted');
});

it('uses one per-tick handler budget across every location in a delivery', () => {
  const capture = fixture({ sprite: [append('S')], cast: [append('C')], movie: [append('x')] });
  for (let i = 1; i < 256; i++)
    capture.project.behaviorInstances!.push({
      ...capture.project.behaviorInstances![1],
      id: `peer-${i}`,
    });
  const { run } = start(capture);
  expect(run.state().behaviorFault).toMatchObject({
    instanceId: 'cast-0',
    message: expect.stringContaining('256 Behavior handlers'),
  });
  expect(run.state().behaviors?.globals).toEqual({ route: 'S'.repeat(256) });
});

it('rejects an oversized listener snapshot shared by one Cast binding', () => {
  const capture = fixture({ send: 'send "test" to sprite target into heard', cast: [append('C')] });
  for (let i = 0; i < BEHAVIOR_LIMITS.spriteMessageListeners; i++)
    capture.project.sprites.push({ ...capture.project.sprites[1], id: crypto.randomUUID() });
  const { run } = start(capture);
  expect(run.state().behaviorFault).toMatchObject({
    instanceId: 'button',
    message: expect.stringMatching(/listener/i),
  });
  expect(run.replayProjection().spriteMessageSequence).toBe(0);
});
