import { describe, expect, it } from 'vitest';
import { BEHAVIOR_LIMITS } from '../src/behaviors/language-contract';
import { createBasicModel } from '../src/simulation/examples';
import type { StudioRunCapture } from '../src/simulation/protocol';
import { createEmptySimulationModel } from '../src/simulation/starter';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import { StudioReplayHistory } from '../src/simulation/studio-replay';
import { emptyStudioProject } from '../src/studio/document';
import { StudioPhysicsRuntime } from '../src/studio/physics-runtime';

const ballId = '00000000-0000-4000-8000-000000000001';
const floorId = '00000000-0000-4000-8000-000000000002';

function capture(): StudioRunCapture {
  const project = emptyStudioProject();
  project.scenes = [{ id: 'physics-demo', name: 'Ball and floor', frameCount: 150 }];
  project.physics = { id: 'world', pixelsPerMetre: 100, gravityMps2: 9.81 };
  project.bodies = [
    {
      id: ballId,
      type: 'dynamic',
      pose: { xM: 0, yM: 2, rotationRad: 0 },
      velocity: { xMps: 0, yMps: 0, angularRadps: 0 },
      collider: { id: 'circle', kind: 'circle', radiusM: 0.25 },
      massKg: 3,
      restitution: 0.8,
      friction: 0.3,
      linearDamping: 0,
      angularDamping: 0,
    },
    {
      id: floorId,
      type: 'static',
      pose: { xM: 0, yM: -0.15, rotationRad: 0 },
      collider: { id: 'rectangle', kind: 'rectangle', widthM: 5, heightM: 0.3 },
      restitution: 0,
      friction: 0.5,
    },
  ];
  project.cast = [{ id: 'circle', name: 'Ball', content: { kind: 'shape', shape: 'ellipse' } }];
  project.sprites = [
    {
      id: 'sprite',
      bodyId: ballId,
      castId: 'circle',
      name: 'Ball',
      opacity: 1,
      transform: { xPx: -25, yPx: -225, widthPx: 50, heightPx: 50, rotationRad: 0 },
    },
  ];
  project.behaviorInstances = [
    {
      id: 'contact-instance',
      spriteId: 'sprite',
      definitionId: 'contact',
      enabled: true,
      parameters: {},
    },
  ];
  return {
    project,
    model: createEmptySimulationModel(),
    options: { durationSeconds: 2, seed: 42, runId: 'physics-demo' },
    behaviorSources: [
      {
        id: 'contact',
        version: 4,
        name: 'Count floor contacts',
        source: `property hits as number = 0
on spriteContact
  if event.otherBodyId == "${floorId}" then
    set hits to hits + 1
    set opacity of sprite to 60 + hits
  end if
end`,
      },
    ],
  };
}

describe('Studio physics on the existing worker clock', () => {
  it.each([false, true])(
    'resumes fixed physics steps and orders Score signals after paused Explore (queued inputs: %s)',
    (hold) => {
      const config = capture();
      const sceneId = config.project.scenes[0].id;
      const ball = config.project.bodies![0];
      ball.pose.yM = 0.24;
      config.behaviorSources![0].source = `on spriteContact
  if event.otherBodyId == "${floorId}" then
    signal score "contact"
  end if
end`;
      config.project.cues = ['busy', 'contact'].map((signal) => ({
        id: signal,
        sceneId,
        frame: 0,
        action: { kind: 'wait', signal },
      }));
      config.model = createBasicModel({ particles: 4, processingSeconds: 0.01 });
      const source = config.model.nodes[0];
      if (source.type !== 'source') throw new Error('Missing fixture source');
      source.source.startSeconds = 0.017;
      config.project.exploreControls = [
        {
          id: 'staff',
          label: 'Staffing',
          help: '',
          unit: '',
          target: { kind: 'work-capacity', nodeId: 'work' },
          input: { kind: 'number', initial: 1, min: 1, max: 2, step: 1 },
        },
      ];
      config.queueSignals = { upper: 1, lower: 0, upSignal: 'busy', downSignal: 'quiet' };

      const run = new StudioWorkerRun(config, StudioPhysicsRuntime);
      const initialRun = run.state();
      const history = new StudioReplayHistory();
      history.apply(run, { kind: 'studio-play' });
      expect(run.advance(49)).toBe(true);
      history.apply(run, { kind: 'studio-pause' });
      const initial = run.state();
      const impulse = (x: number) =>
        ({
          kind: 'studio-input',
          intent: {
            kind: 'physics-command',
            command: { kind: 'impulse', bodyId: ballId, x, y: 0 },
          },
        }) as const;
      if (hold) {
        expect(history.apply(run, { kind: 'studio-input', intent: { kind: 'hold' } })).toBe(50);
        expect(history.apply(run, impulse(1))).toBe(50);
      }
      expect(
        history.apply(run, {
          kind: 'studio-input',
          intent: { kind: 'explore-set', controlId: 'staff', value: 2 },
        }),
      ).toBe(51);
      if (hold) expect(history.apply(run, impulse(2))).toBe(50);
      const paused = run.state();
      expect(paused).toMatchObject({
        status: 'paused',
        tick: 51,
        score: initial.score,
        trace: initial.trace,
        pendingInputs: hold ? 3 : 0,
        explore: { values: { staff: 2 } },
      });
      expect(paused.physics).toEqual(initial.physics);
      expect(paused.behaviors).toEqual(initial.behaviors);
      expect(paused.score.waits.map(({ signal }) => signal)).toEqual(['busy', 'contact']);
      const replay = history.prepare(run);
      let verified = false;
      for (let index = 0; index < 40 && !verified; index++) verified = replay.advance();
      expect(verified).toBe(true);
      expect(replay.candidate.replayProjection()).toEqual(run.replayProjection());

      for (const resumed of [run, replay.candidate]) {
        resumed.play();
        expect(resumed.advance(52)).toBe(true);
        expect(resumed.state().trace.slice(initial.trace.length)).toMatchObject([
          { kind: 'signal', signal: 'busy', outcome: 'matched', tick: 52 },
          ...(hold ? [{ kind: 'control', control: 'hold', tick: 52 }] : []),
          { kind: 'signal', signal: 'contact', outcome: 'ignored', tick: 52 },
        ]);
        expect(resumed.state().score).toMatchObject({ held: hold, waits: [] });
        expect(resumed.state().physics).toMatchObject({
          tick: 50,
          contacts: [expect.objectContaining({ kind: 'begin', tick: 52 })],
          commands: hold
            ? [1, 2].map((x) => ({ tick: 52, source: 'user', command: impulse(x).intent.command }))
            : [],
        });
        expect(resumed.state().behaviors?.trace).toContainEqual(
          expect.objectContaining({
            event: expect.objectContaining({ kind: 'spriteContact', tick: 52 }),
          }),
        );
        if (hold)
          expect(resumed.state().inputs.slice(1)).toMatchObject(
            [{ kind: 'hold' }, impulse(1).intent, impulse(2).intent].map((intent) => ({
              tick: 52,
              intent,
            })),
          );
      }
      expect(replay.candidate.state()).toEqual(run.state());
      run.reset();
      expect(run.state()).toEqual(initialRun);
    },
  );

  it('gates initially absent sprite handlers, adds a captured body from Script, and restores the scenario', () => {
    const config = capture();
    const initialBodyIds: string[] = [];
    config.physicsScenarioId = 'initially-empty';
    config.initialBodyIds = initialBodyIds;
    const { project } = config;
    const sceneId = project.scenes[0].id;
    project.channels = [{ id: 'physics-channel', sceneId, name: 'Physics' }];
    project.spans = [
      { id: 'start', channelId: 'physics-channel', spriteId: 'sprite', firstFrame: 0, endFrame: 1 },
      { id: 'again', channelId: 'physics-channel', spriteId: 'sprite', firstFrame: 2, endFrame: 3 },
    ];
    config.behaviorSources![0].source = `property enters as number = 0
on spriteEntered
  set enters to enters + 1
end
on spriteExited
  set enters to enters + 10
end
on spriteActivated
  set enters to enters + 100
end`;
    config.behaviorSources!.push({
      id: 'spawn',
      version: 4,
      name: 'Spawn ball',
      source: `on frameEntered\n  add body "${ballId}"\nend`,
    });
    project.frameBehaviors = [
      { id: 'spawn-slot', sceneId, frame: 1, definitionId: 'spawn', enabled: true, parameters: {} },
    ];

    const run = new StudioWorkerRun(config, StudioPhysicsRuntime);
    const initial = run.state();
    initialBodyIds.push(floorId);
    expect(initial.physics?.bodies).toEqual([]);
    const history = new StudioReplayHistory();
    const activation = { kind: 'sprite-activate', spriteId: 'sprite', input: 'keyboard' } as const;
    history.apply(run, { kind: 'studio-play' });
    history.apply(run, { kind: 'studio-input', intent: activation });
    run.advance(149);
    expect(run.state()).toMatchObject({
      physics: { bodies: [] },
      behaviors: {
        instanceProperties: [],
        trace: [{ definitionId: 'spawn' }, { definitionId: 'spawn' }],
      },
    });
    expect(run.state().trace).toContainEqual(
      expect.objectContaining({ kind: 'spriteActivation', outcome: 'inactive' }),
    );

    run.advance(200);
    history.apply(run, { kind: 'studio-input', intent: activation });
    run.advance(210);
    history.apply(run, { kind: 'studio-pause' });
    expect(run.state()).toMatchObject({
      physics: {
        bodies: [{ id: ballId }],
        commands: [{ tick: 150, source: 'behavior', command: { kind: 'add', bodyId: ballId } }],
      },
      behaviors: { instanceProperties: [{ values: { enters: 101 } }] },
    });

    const replay = history.prepare(run);
    let verified = false;
    for (let index = 0; index < 40 && !verified; index++) verified = replay.advance();
    expect(verified).toBe(true);
    expect(replay.candidate.replayProjection()).toEqual(run.replayProjection());
    run.reset();
    expect(run.state()).toEqual(initial);
  });

  it('creates a world for an explicit empty physics scenario without any body definitions', () => {
    const config = capture();
    config.project.bodies = [];
    config.project.sprites = [];
    config.behaviorSources = [];
    const base = new StudioWorkerRun(config, StudioPhysicsRuntime);
    expect(base.state().physics).toBeUndefined();

    const empty = new StudioWorkerRun({ ...config, initialBodyIds: [] }, StudioPhysicsRuntime);
    expect(empty.state().physics).toMatchObject({ tick: 0, bodies: [] });
    empty.play();
    empty.advance(50);
    expect(empty.state().physics).toMatchObject({ tick: 50, bodies: [] });
  });

  it('reconstructs contact handlers and a held force release at a global pause', () => {
    const original = new StudioWorkerRun(capture(), StudioPhysicsRuntime);
    const history = new StudioReplayHistory();
    const forceId = 'be1c37f0-81d1-40f7-81a2-52045a98632b';
    history.apply(original, { kind: 'studio-play' });
    history.apply(original, { kind: 'studio-input', intent: { kind: 'hold' } });
    while (!original.advance(1950)) {}
    expect(original.state().physics?.contacts.some(({ kind }) => kind === 'begin')).toBe(true);
    history.apply(original, {
      kind: 'studio-input',
      intent: {
        kind: 'physics-command',
        command: { kind: 'force-start', bodyId: ballId, forceId, x: 4, y: 1 },
      },
    });
    while (!original.advance(2047)) {}
    expect(original.state().physics?.heldForces).toHaveLength(1);
    history.apply(original, { kind: 'studio-pause' });
    expect(original.state().physics?.heldForces).toEqual([]);
    expect(original.state().pendingInputs).toBe(1);

    const replay = history.prepare(original);
    let verified = false;
    for (let index = 0; index < 40 && !verified; index++) verified = replay.advance();
    expect(verified).toBe(true);
    expect(replay.candidate.replayProjection()).toEqual(original.replayProjection());
    original.play();
    replay.candidate.play();
    while (!original.advance(2700)) {}
    while (!replay.candidate.advance(2700)) {}
    expect(replay.candidate.state()).toEqual(original.state());
    expect(replay.candidate.state().physics?.commands.at(-1)).toMatchObject({
      tick: 2050,
      source: 'runtime',
      reason: 'pause',
      command: { kind: 'force-stop', forceId },
    });
  });

  it('steps and delivers contacts during Hold, freezes on Pause and Reset recreates the initial world', () => {
    const config = capture();
    const run = new StudioWorkerRun(config, StudioPhysicsRuntime);
    const initial = run.state();
    run.play();
    run.input({ kind: 'hold' });
    expect(run.advance(49)).toBe(true);
    expect(run.state().physics?.tick).toBe(0);
    expect(run.advance(50)).toBe(true);
    expect(run.state().physics?.bodies[0].velocity.yMps).toBeLessThan(0);
    while (!run.advance(1_950)) {}
    expect(run.state().physics?.contacts.filter(({ kind }) => kind === 'begin')).toMatchObject([
      {
        kind: 'begin',
        bodyAId: ballId,
        colliderAId: 'circle',
        bodyBId: floorId,
        colliderBId: 'rectangle',
      },
    ]);
    expect(run.state().physics?.bodies[0].velocity.yMps).toBeGreaterThan(0);
    expect(run.state().behaviors).toMatchObject({
      spriteOpacity: [
        { spriteId: 'sprite', spanId: '', instanceId: 'contact-instance', percent: 61 },
      ],
      trace: expect.arrayContaining([
        expect.objectContaining({
          event: expect.objectContaining({ kind: 'spriteContact', frame: 0, otherBodyId: floorId }),
          line: 5,
          column: 5,
          outcome: 'applied',
        }),
      ]),
    });
    expect(run.state().score).toMatchObject({ held: true, position: { frame: 0 } });
    run.pause();
    const paused = run.state();
    expect(run.advance(3_000)).toBe(true);
    run.seekPreview({ sceneId: 'physics-demo', frame: 20 });
    expect(run.state()).toMatchObject({ physics: paused.physics, behaviors: paused.behaviors });
    run.leavePreview();
    expect(run.state()).toEqual(paused);
    run.reset();
    expect(run.state()).toEqual(initial);
  });

  it('pauses on a contact Behavior fault and releases held forces before Score can resume', () => {
    const config = capture();
    const force = {
      kind: 'physics-command',
      command: { kind: 'force-start', bodyId: ballId, forceId: crypto.randomUUID(), x: 1, y: 0 },
    } as const;
    const healthy = new StudioWorkerRun(config, StudioPhysicsRuntime);
    healthy.play();
    healthy.input(force);
    while (!healthy.advance(2_500)) {}
    const contact = healthy.state().physics!.contacts.find(({ kind }) => kind === 'begin')!;

    config.behaviorSources![0].source = `parameter amount as number
on spriteContact
  set opacity of sprite to amount + 1
end`;
    config.project.behaviorInstances![0].parameters.amount = 100;
    const run = new StudioWorkerRun(config, StudioPhysicsRuntime);
    const initial = run.state();
    run.play();
    run.input(force);
    run.input({ kind: 'hold' });
    while (!run.advance(contact.tick - 1)) {}
    expect(run.state().physics?.heldForces).toHaveLength(1);
    expect(run.input({ kind: 'resume' })).toBe(contact.tick);
    while (!run.advance(2_500)) {}

    const frozen = run.state();
    expect(frozen).toMatchObject({
      status: 'paused',
      tick: contact.tick,
      pendingInputs: 0,
      score: { held: true, position: { frame: 0 } },
      physics: { tick: contact.tick, heldForces: [] },
      behaviorFault: {
        instanceId: 'contact-instance',
        definitionId: 'contact',
        event: { kind: 'spriteContact', otherBodyId: floorId, contactId: contact.id },
        line: 3,
      },
    });
    expect(frozen.inputs.map(({ intent }) => intent.kind)).toEqual(['hold', 'physics-command']);
    expect(run.advance(3_000)).toBe(true);
    expect(run.state()).toEqual(frozen);
    run.reset();
    expect(run.state()).toEqual(initial);
  });

  it('journals a viewer impulse at the next solver boundary and replays it once', () => {
    const config = capture();
    config.project.physics!.gravityMps2 = 0;
    const run = new StudioWorkerRun(config, StudioPhysicsRuntime);
    const initial = run.state().physics;
    const intent = {
      kind: 'physics-command',
      command: { kind: 'impulse', bodyId: ballId, x: 3, y: 0 },
    } as const;
    expect(run.input(intent)).toBe(50);
    expect(run.state().physics).toEqual(initial);
    run.play();
    expect(run.advance(49)).toBe(true);
    expect(run.state().physics).toEqual(initial);
    expect(run.advance(50)).toBe(true);
    const state = run.state();
    expect(state.physics?.bodies[0].velocity.xMps).toBeCloseTo(1, 8);
    expect(state.physics?.commands).toEqual([
      { tick: 50, sequence: 1, source: 'user', command: intent.command },
    ]);
    expect(state.inputs).toEqual([{ tick: 50, sequence: 1, intent }]);
    const replay = new StudioWorkerRun(config, StudioPhysicsRuntime);
    replay.play();
    replay.advance(49);
    replay.input(state.inputs[0].intent);
    replay.advance(50);
    expect(replay.state()).toEqual(state);
    run.reset();
    expect(run.state().physics).toEqual(initial);
    expect(run.state().inputs).toEqual([]);
  });

  it('applies fractional Script vectors at the same solver step as matching viewer inputs', () => {
    const config = capture();
    const { project } = config;
    const floor = project.bodies![1];
    project.bodies![1] = {
      ...floor,
      type: 'kinematic',
      velocity: { xMps: 0, yMps: 0, angularRadps: 0 },
    };
    const scripted = new StudioWorkerRun(
      {
        ...config,
        project: {
          ...project,
          frameBehaviors: [
            {
              id: 'launch-slot',
              sceneId: project.scenes[0].id,
              frame: 0,
              definitionId: 'launch',
              enabled: true,
              parameters: { strength: 1.5 },
            },
          ],
        },
        behaviorSources: [
          ...config.behaviorSources!,
          {
            id: 'launch',
            version: 4,
            name: 'Fractional vectors',
            source: `parameter strength as decimal = 0.25
on frameEntered
  apply impulse strength -0.75 to body "${ballId}"
  apply force 1.25 0 to body "${ballId}"
  set velocity 0.375 -0.125 angular 0.25 of body "${floorId}"
end`,
          },
        ],
      },
      StudioPhysicsRuntime,
    );
    const viewer = new StudioWorkerRun(config, StudioPhysicsRuntime);
    const commands = [
      { kind: 'impulse', bodyId: ballId, x: 1.5, y: -0.75 },
      { kind: 'force', bodyId: ballId, x: 1.25, y: 0 },
      { kind: 'velocity', bodyId: floorId, x: 0.375, y: -0.125, angularRadps: 0.25 },
    ] as const;
    for (const command of commands)
      expect(viewer.input({ kind: 'physics-command', command })).toBe(50);

    const history = new StudioReplayHistory();
    history.apply(scripted, { kind: 'studio-play' });
    viewer.play();
    for (const run of [scripted, viewer]) expect(run.advance(50)).toBe(true);
    const fromScript = scripted.state().physics!;
    const fromViewer = viewer.state().physics!;
    expect(fromScript.bodies).toEqual(fromViewer.bodies);
    expect(fromViewer.commands).toEqual(
      commands.map((command, index) => ({
        tick: 50,
        sequence: index + 1,
        source: 'user',
        command,
      })),
    );
    expect(fromScript.commands).toEqual(
      fromViewer.commands.map((entry) => ({ ...entry, source: 'behavior' })),
    );
    history.apply(scripted, { kind: 'studio-pause' });
    const replay = history.prepare(scripted);
    let verified = false;
    for (let index = 0; index < 40 && !verified; index++) verified = replay.advance();
    expect(verified).toBe(true);
    expect(replay.candidate.replayProjection()).toEqual(scripted.replayProjection());
  });

  it('removes a contacting body once and restores a fresh captured lifetime', () => {
    const config = capture();
    const [ball, floor] = config.project.bodies!;
    ball.pose.yM = 0.1;
    floor.collision = { categoryBits: 1, maskBits: 65_535, sensor: true };
    config.project.physics!.gravityMps2 = 0;
    config.project.sprites.push({
      ...config.project.sprites[0],
      id: 'floor-sprite',
      bodyId: floorId,
    });
    config.project.behaviorInstances!.push({
      ...config.project.behaviorInstances![0],
      id: 'floor-end',
      spriteId: 'floor-sprite',
    });
    config.behaviorSources![0].source = `property hits as number = 0
on spriteContactBegin
  set hits to hits + 1
  set color of sprite to "#ee5511"
  highlight sprite with "#ffaa11" for 1000 ticks
end
on spriteContactEnd
  set hits to hits + 1
end`;
    const run = new StudioWorkerRun(config, StudioPhysicsRuntime);
    run.play();
    run.advance(50);
    const contacted = run.state();
    const [begin] = contacted.physics!.contacts;
    expect(begin.kind).toBe('begin');
    expect(contacted.behaviors?.spriteHighlights).toHaveLength(2);
    expect(contacted.behaviors?.spriteHighlights).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ spriteId: 'sprite', spanId: '', untilTick: 1050 }),
        expect.objectContaining({ spriteId: 'floor-sprite', spanId: '', untilTick: 1050 }),
      ]),
    );
    const remove = {
      kind: 'physics-command',
      command: { kind: 'remove', bodyId: ballId },
    } as const;
    expect(run.input(remove)).toBe(100);
    expect(() => run.input(remove)).toThrow(expect.objectContaining({ status: 409 }));
    expect(() =>
      run.input({
        kind: 'physics-command',
        command: { kind: 'impulse', bodyId: ballId, x: 3, y: 0 },
      }),
    ).toThrow(expect.objectContaining({ status: 409 }));
    run.advance(100);
    const absent = run.state();
    expect(absent.status).toBe('running');
    expect(absent.physics?.bodies.map(({ id }) => id)).toEqual([floorId]);
    expect(absent.physics?.contacts).toMatchObject([
      begin,
      { id: begin.id, kind: 'end', tick: 100 },
    ]);
    expect(absent.inputs).toEqual([{ tick: 100, sequence: 1, intent: remove }]);
    expect(absent.behaviors?.spriteColor.map(({ spriteId }) => spriteId)).toEqual(['floor-sprite']);
    expect(absent.behaviors?.spriteHighlights).toMatchObject([{ spriteId: 'floor-sprite' }]);
    expect(absent.behaviors?.instanceProperties).toMatchObject([
      { spriteId: 'floor-sprite', values: { hits: 2 } },
    ]);
    run.input({ kind: 'physics-command', command: { kind: 'add', bodyId: ballId } });
    run.advance(150);
    expect(run.state().physics?.bodies[0]).toMatchObject({ id: ballId, pose: ball.pose });
    expect(run.state().physics?.contacts.at(-1)).toMatchObject({ id: begin.id, kind: 'begin' });
    expect(run.state().behaviors?.instanceProperties[0]).toMatchObject({
      spriteId: 'sprite',
      values: { hits: 1 },
    });
    expect(run.state().behaviors?.spriteHighlights).toContainEqual(
      expect.objectContaining({ spriteId: 'sprite', spanId: '', untilTick: 1150 }),
    );
  });

  it.each([
    { spawnY: 0.1, gravity: 0, contact: 'immediate' },
    { spawnY: 0.27, gravity: 9.81, contact: 'delayed' },
  ])('pauses and attributes a feedback loop with $contact re-contact', ({ spawnY, gravity }) => {
    const config = capture();
    const [ball, floor] = config.project.bodies!;
    ball.pose.yM = spawnY;
    floor.collision = { categoryBits: 1, maskBits: 65_535, sensor: true };
    config.project.physics!.gravityMps2 = gravity;
    config.project.sprites[0].bodyId = floor.id;
    config.behaviorSources![0].source = `on spriteContactBegin
  remove body event.otherBodyId
end
on spriteContactEnd
  add body event.otherBodyId
end`;
    const run = new StudioWorkerRun(config, StudioPhysicsRuntime);
    const initial = run.state();
    const history = new StudioReplayHistory();
    history.apply(run, { kind: 'studio-play' });
    while (!run.advance(5_500)) {}

    const frozen = run.state();
    const firstContact = frozen.physics!.contacts[0];
    const lastContact = frozen.physics!.contacts.at(-1)!;
    const firstContactAfterAdd = frozen.physics!.contacts[2];
    const firstAdd = frozen.physics!.commands[1];
    expect(firstContactAfterAdd).toMatchObject({ kind: 'begin', id: firstContact.id });
    if (gravity) expect(firstContactAfterAdd.tick).toBeGreaterThan(firstAdd.tick);
    else expect(firstContactAfterAdd.tick).toBe(firstAdd.tick);
    expect(frozen).toMatchObject({
      status: 'paused',
      tick: lastContact.tick,
      pendingInputs: 0,
      behaviorFault: {
        instanceId: 'contact-instance',
        definitionId: 'contact',
        event: {
          kind: 'spriteContactBegin',
          bodyId: floor.id,
          otherBodyId: ball.id,
          contactId: firstContact.id,
        },
        line: 2,
        column: 3,
        message: expect.stringContaining('Physics contact chain'),
      },
    });
    expect(frozen.physics?.commands).toHaveLength(BEHAVIOR_LIMITS.messageDepth);
    expect(frozen.behaviors?.trace.at(-1)).toMatchObject({
      outcome: 'error',
      event: { contactId: firstContact.id },
      line: 2,
    });

    const replay = history.prepare(run);
    let verified = false;
    for (let index = 0; index < 40 && !verified; index++) verified = replay.advance();
    expect(verified).toBe(true);
    expect(replay.candidate.replayProjection()).toEqual(run.replayProjection());
    run.reset();
    expect(run.state()).toEqual(initial);
  });

  it('starts an independent contact chain when the viewer restores a body', () => {
    const config = capture();
    const [ball, floor] = config.project.bodies!;
    ball.pose.yM = 0.1;
    floor.collision = { categoryBits: 1, maskBits: 65_535, sensor: true };
    config.project.physics!.gravityMps2 = 0;
    config.project.sprites[0].bodyId = floor.id;
    config.behaviorSources![0].source = `property exits as number = 0
on spriteContactBegin
  remove body event.otherBodyId
end
on spriteContactEnd
  set exits to exits + 1
end`;
    const run = new StudioWorkerRun(config, StudioPhysicsRuntime);
    run.play();
    run.advance(100);

    const repeatedRestorations = BEHAVIOR_LIMITS.messageDepth + 1;
    for (let index = 1; index <= repeatedRestorations; index++) {
      expect(
        run.input({ kind: 'physics-command', command: { kind: 'add', bodyId: ball.id } }),
      ).toBe(100 * index + 50);
      run.advance(100 * (index + 1));
    }

    expect(run.state()).toMatchObject({
      status: 'running',
      pendingInputs: 0,
      behaviors: { instanceProperties: [{ values: { exits: repeatedRestorations + 1 } }] },
    });
    expect(run.state().behaviorFault).toBeUndefined();
    expect(run.state().inputs).toHaveLength(repeatedRestorations);
  });

  it('keeps the contact chain through a directed message and an authored body change', () => {
    const config = capture();
    const { project } = config;
    const [ball, floor] = project.bodies!;
    ball.pose.yM = 0.1;
    floor.collision = { categoryBits: 1, maskBits: 65_535, sensor: true };
    project.physics!.gravityMps2 = 0;
    const receiverId = 'c0d89641-b654-4eff-8985-1aaf4b20a8c9';
    const senderSprite = project.sprites[0];
    project.sprites = [
      { ...senderSprite, bodyId: floor.id },
      { ...senderSprite, id: receiverId, bodyId: undefined },
    ];
    project.behaviorInstances![0].parameters = { target: receiverId };
    project.behaviorInstances!.push({
      id: 'relay',
      definitionId: 'relay',
      spriteId: receiverId,
      enabled: true,
      parameters: {},
    });
    config.behaviorSources![0].source = `parameter target as text
on spriteContactBegin
  send "remove" to sprite target
end
on spriteContactEnd
  send "add" to sprite target
end`;
    config.behaviorSources!.push({
      id: 'relay',
      version: 4,
      name: 'Relay contact changes',
      source: `on spriteMessage
  if event.message == "remove" then
    remove body "${ballId}"
  else
    add body "${ballId}"
  end if
end`,
    });
    const run = new StudioWorkerRun(config, StudioPhysicsRuntime);
    run.play();
    while (!run.advance(3_000)) {}
    const state = run.state();
    expect(state).toMatchObject({
      status: 'paused',
      tick: 851,
      behaviorFault: {
        instanceId: 'relay',
        line: 3,
        event: { kind: 'spriteMessage', spriteId: receiverId, message: 'remove' },
        message: expect.stringContaining('Physics contact chain'),
      },
    });
    expect(state.physics?.commands).toHaveLength(BEHAVIOR_LIMITS.messageDepth);
    expect(state.behaviors?.trace.at(-1)?.message).toMatchObject({
      outcome: 'faulted',
      dueTick: 851,
    });
  });

  it.each([
    { destination: 'a wait marker', waitMarkerId: 'add', expectedTick: 850 },
    { destination: 'the next automatic frame', waitMarkerId: undefined, expectedTick: 1650 },
  ])(
    'carries contact attribution through a Score wait to $destination',
    ({ waitMarkerId, expectedTick }) => {
      const config = capture();
      const { project } = config;
      const [ball, floor] = project.bodies!;
      const sceneId = project.scenes[0].id;
      ball.pose.yM = 0.1;
      floor.collision = { categoryBits: 1, maskBits: 65_535, sensor: true };
      project.physics!.gravityMps2 = 0;
      project.sprites[0].bodyId = floor.id;
      config.behaviorSources![0].source = `on spriteContactBegin
  signal score "present"
end
on spriteContactEnd
  signal score "absent"
end`;
      project.markers = [
        { id: 'relay', sceneId, frame: 1, name: 'Relay' },
        { id: 'remove', sceneId, frame: 2, name: 'Remove' },
        { id: 'add', sceneId, frame: 3, name: 'Add' },
      ];
      project.cues = [
        {
          id: 'start',
          sceneId,
          frame: 0,
          action: { kind: 'wait', signal: 'present', markerId: 'relay' },
        },
        { id: 'jump', sceneId, frame: 1, action: { kind: 'goto', markerId: 'remove' } },
        {
          id: 'wait-end',
          sceneId,
          frame: 2,
          action: {
            kind: 'wait',
            signal: 'absent',
            ...(waitMarkerId ? { markerId: waitMarkerId } : {}),
          },
        },
        {
          id: 'wait-begin',
          sceneId,
          frame: 3,
          action: { kind: 'wait', signal: 'present', markerId: 'relay' },
        },
      ];
      project.frameBehaviors = ['remove', 'add'].map((id, index) => ({
        id: `${id}-frame`,
        sceneId,
        frame: index + 2,
        definitionId: id,
        enabled: true,
        parameters: {},
      }));
      for (const id of ['remove', 'add']) {
        config.behaviorSources!.push({
          id,
          version: 4,
          name: id,
          source: `on frameEntered\n  ${id} body "${ball.id}"\nend`,
        });
      }
      const run = new StudioWorkerRun(config, StudioPhysicsRuntime);
      const history = new StudioReplayHistory();
      history.apply(run, { kind: 'studio-play' });
      if (waitMarkerId === undefined) {
        run.advance(100);
        history.apply(run, { kind: 'studio-pause' });
        expect(run.replayProjection().pendingAutomaticBehaviorCause).toMatchObject({
          cause: { contact: { contact: { kind: 'end', tick: 100 }, depth: 1 } },
        });
        expect(run.state().score.nextBoundaryTick).toBe(200);
        const replay = history.prepare(run);
        let verified = false;
        for (let index = 0; index < 40 && !verified; index++) verified = replay.advance();
        expect(verified).toBe(true);
        expect(replay.candidate.replayProjection()).toEqual(run.replayProjection());
        history.apply(run, { kind: 'studio-play' });
      }
      while (!run.advance(3_000)) {}

      const frozen = run.state();
      const contactId = frozen.physics!.contacts[0].id;
      expect(frozen).toMatchObject({
        status: 'paused',
        tick: expectedTick,
        pendingInputs: 0,
        behaviorFault: {
          instanceId: 'remove-frame',
          event: { kind: 'frameEntered', frame: 2 },
          line: 2,
          message: expect.stringContaining(contactId),
        },
      });
      expect(frozen.physics?.commands).toHaveLength(BEHAVIOR_LIMITS.messageDepth);
      expect(frozen.behaviors?.trace.at(-1)).toMatchObject({
        outcome: 'error',
        detail: expect.stringContaining(contactId),
      });
    },
  );

  it('releases a held force on Pause and records a stop before the first resumed step', () => {
    const config = capture();
    config.project.physics!.gravityMps2 = 0;
    const command = {
      kind: 'force-start',
      bodyId: ballId,
      forceId: crypto.randomUUID(),
      x: 180,
      y: 0,
    } as const;
    const intent = { kind: 'physics-command', command } as const;
    const run = new StudioWorkerRun(config, StudioPhysicsRuntime);
    expect(() => run.input(intent)).toThrow(expect.objectContaining({ status: 409 }));
    run.play();
    expect(run.input(intent)).toBe(50);
    run.advance(100);
    expect(run.state().physics?.bodies[0].velocity.xMps).toBeCloseTo(2, 8);
    expect(run.state().physics?.heldForces).toHaveLength(1);
    run.pause();
    expect(run.state().physics?.heldForces).toEqual([]);
    run.advance(200);
    expect(run.state().physics?.tick).toBe(100);
    run.play();
    run.advance(200);
    const stopped = run.state();
    expect(stopped.physics?.bodies[0].velocity.xMps).toBeCloseTo(2, 8);
    expect(stopped.physics?.commands.at(-1)).toMatchObject({
      tick: 150,
      source: 'runtime',
      reason: 'pause',
      command: { kind: 'force-stop', forceId: command.forceId },
    });
    expect(stopped.inputs.map(({ tick }) => tick)).toEqual([50, 150]);
    const replay = new StudioWorkerRun(config, StudioPhysicsRuntime);
    replay.play();
    for (const { tick, intent } of stopped.inputs) {
      replay.advance(tick - 1);
      replay.input(intent);
    }
    replay.advance(200);
    expect(replay.state().physics?.bodies).toEqual(stopped.physics?.bodies);
    run.reset();
    expect(run.state().physics?.heldForces).toEqual([]);
    expect(run.state().physics?.commands).toEqual([]);
  });

  it('keeps physics active during Hold and releases a force when Score actually changes scene', () => {
    const config = capture();
    config.project.physics!.gravityMps2 = 0;
    config.project.scenes.push({ id: 'second-scene', name: 'Second scene', frameCount: 20 });
    config.project.markers = [
      { id: 'scene-transition', name: 'Next', sceneId: 'second-scene', frame: 0 },
    ];
    const run = new StudioWorkerRun(config, StudioPhysicsRuntime);
    run.play();
    run.input({ kind: 'hold' });
    run.input({
      kind: 'physics-command',
      command: { kind: 'force-start', bodyId: ballId, forceId: crypto.randomUUID(), x: 180, y: 0 },
    });
    run.advance(100);
    expect(run.state().score.held).toBe(true);
    expect(run.state().physics?.bodies[0].velocity.xMps).toBeCloseTo(2, 8);
    run.input({ kind: 'goto', markerId: 'scene-transition' });
    run.advance(200);
    const state = run.state();
    expect(state.score.position.sceneId).toBe('second-scene');
    expect(state.physics?.heldForces).toEqual([]);
    expect(state.physics?.commands.at(-1)).toMatchObject({
      source: 'runtime',
      reason: 'scene-change',
    });
    expect(state.physics?.bodies[0].velocity.xMps).toBeCloseTo(2, 8);
    expect(state.inputs).toHaveLength(3);
  });

  it('uses the queued release on Pause when its token is spelled in uppercase', () => {
    const config = capture();
    config.project.physics!.gravityMps2 = 0;
    const run = new StudioWorkerRun(config, StudioPhysicsRuntime);
    const forceId = crypto.randomUUID();
    run.play();
    run.input({
      kind: 'physics-command',
      command: { kind: 'force-start', bodyId: ballId, forceId, x: 180, y: 0 },
    });
    run.advance(50);
    run.input({
      kind: 'physics-command',
      command: { kind: 'force-stop', bodyId: ballId, forceId: forceId.toUpperCase() },
    });
    run.pause();
    expect(run.state().pendingInputs).toBe(1);
    run.play();
    run.advance(100);
    expect(run.state().physics?.commands).toHaveLength(2);
    expect(run.state().physics?.heldForces).toEqual([]);
    expect(run.state().physics?.bodies[0].velocity.xMps).toBeCloseTo(1, 8);
  });

  it('schedules a contact Behavior impulse on the following step during a Score hold', () => {
    const config = capture();
    config.behaviorSources![0].source = `on spriteContactBegin
  if event.otherBodyId == "${floorId}" then
    apply impulse 3 0 to body event.bodyId
  end if
end`;
    const run = new StudioWorkerRun(config, StudioPhysicsRuntime);
    run.play();
    run.input({ kind: 'hold' });
    for (let tick = 50; tick <= 2_500; tick += 50) {
      run.advance(tick);
      if (run.state().physics?.contacts.some(({ kind }) => kind === 'begin')) {
        expect(run.state().physics?.commands).toEqual([]);
        expect(run.state().physics?.bodies[0].velocity.xMps).toBeCloseTo(0, 8);
        run.advance(tick + 50);
        const state = run.state();
        expect(state.physics?.commands).toEqual([
          {
            tick: tick + 50,
            sequence: 1,
            source: 'behavior',
            command: { kind: 'impulse', bodyId: ballId, x: 3, y: 0 },
          },
        ]);
        expect(state.physics?.bodies[0].velocity.xMps).toBeCloseTo(1, 8);
        expect(state.inputs).toHaveLength(1);
        expect(state.score.held).toBe(true);
        return;
      }
    }
    throw new Error('Expected the ball to reach the floor.');
  });

  it('delivers one body contact to all eligible sprite projections in stable order', () => {
    const config = capture();
    const { project } = config;
    const [sprite] = project.sprites;
    project.sprites = [
      { ...sprite, id: 'sprite-inactive' },
      { ...sprite, id: 'sprite-active' },
      sprite,
    ];
    project.channels = ['active', 'inactive'].map((id) => ({
      id,
      sceneId: 'physics-demo',
      name: id,
    }));
    project.spans = [
      {
        id: 'active-span',
        spriteId: 'sprite-active',
        channelId: 'active',
        firstFrame: 0,
        endFrame: 24,
      },
      {
        id: 'inactive-span',
        spriteId: 'sprite-inactive',
        channelId: 'inactive',
        firstFrame: 30,
        endFrame: 60,
      },
    ];
    config.behaviorSources![0].source = `parameter base as number
property hits as number = 0
on spriteContact
  set hits to hits + 1
  set opacity of sprite to base + hits
end`;
    project.behaviorInstances = project.sprites.map(({ id }, index) => ({
      id: `${id}-instance`,
      spriteId: id,
      definitionId: 'contact',
      enabled: true,
      parameters: { base: 20 * (index + 1) },
    }));

    const run = new StudioWorkerRun(config, StudioPhysicsRuntime);
    run.play();
    while (!run.advance(1_950)) {}
    const { physics, behaviors } = run.state();

    expect(physics?.bodies.map(({ id }) => id)).toEqual([ballId, floorId]);
    expect(physics?.contacts.map(({ kind }) => kind)).toEqual(['begin', 'impact', 'end']);
    expect(new Set(physics?.contacts.map(({ id }) => id)).size).toBe(1);
    expect(behaviors?.spriteOpacity).toMatchObject([
      { spriteId: 'sprite', spanId: '', percent: 61 },
      { spriteId: 'sprite-active', spanId: 'active-span', percent: 41 },
    ]);
    expect(behaviors?.trace.filter(({ outcome }) => outcome === 'handled')).toMatchObject([
      { event: { spriteId: 'sprite', bodyId: ballId, colliderId: 'circle', otherBodyId: floorId } },
      {
        event: {
          spriteId: 'sprite-active',
          bodyId: ballId,
          colliderId: 'circle',
          otherBodyId: floorId,
        },
      },
    ]);
  });

  it('replays the same model, contacts and Score at equal worker horizons', () => {
    const config = capture();
    function run(samples: number) {
      const simulation = new StudioWorkerRun(config, StudioPhysicsRuntime);
      simulation.play();
      for (let index = 1; index <= samples; index++) {
        const tick = Math.round((6_000 * index) / samples);
        while (!simulation.advance(tick)) {}
        simulation.state();
      }
      return simulation.state();
    }
    const once = run(1);
    expect(once.status).toBe('completed');
    expect(run(30)).toEqual(once);
    expect(run(120)).toEqual(once);
    expect(run(240)).toEqual(once);
    const regular = new StudioWorkerRun({
      ...config,
      project: { ...config.project, physics: undefined, bodies: [] },
    });
    regular.play();
    while (!regular.advance(6_000)) {}
    expect(regular.state().model).toEqual(once.model);
    expect(regular.state().trace).toEqual(once.trace);
  });
});
