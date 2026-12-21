import { expect, it } from 'vitest';
import { getBehaviorLibrary } from '../src/behaviors/document';
import { runtimeSpriteContent, withRuntimeSprites } from '../src/studio/runtime-sprites';
import { createEmptySimulationModel } from '../src/simulation/starter';
import { StudioReplayHistory } from '../src/simulation/studio-replay';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import { getStudioProject, type StudioRegistrationPoint } from '../src/studio/document';
import { createStudioPinwheelsExample } from '../src/studio/pinwheels-example';
import { projectStudioSpriteProperties } from '../src/studio/sprite-properties';

function movie(source?: string, castSource?: string, regPoint?: StudioRegistrationPoint) {
  const graph = createStudioPinwheelsExample('Pinwheels');
  const project = getStudioProject(graph)!;
  const [definition] = getBehaviorLibrary(graph).definitions;
  const member = project.cast.find((member) => member.name === 'Blue vane')!;
  const castId = member.id;
  if (regPoint) {
    const assetId = crypto.randomUUID();
    const data =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';
    project.assets.push({
      id: assetId,
      formatVersion: 1,
      mime: 'image/png',
      encoding: 'base64',
      widthPx: 1,
      heightPx: 1,
      data,
      byteLength: atob(data).length,
      sha256: '5e3d382db4dd83d59aa5742793ad6b7903409e865c83bcbc54835049f043bc15',
    });
    member.content = { kind: 'asset', assetId, regPoint };
  }
  if (castSource)
    project.castBehaviors = [
      { id: 'cast-binding', definitionId: 'cast-script', castId, enabled: true, parameters: {} },
    ];
  const saved = structuredClone(project);
  const run = new StudioWorkerRun({
    project,
    behaviorSources: [
      { ...definition, source: source ?? definition.source },
      ...(castSource ? [{ id: 'cast-script', version: 4, name: 'Turn', source: castSource }] : []),
    ],
    options: { durationSeconds: 30, seed: 1, runId: 'drawing' },
    model: createEmptySimulationModel(),
  });
  const history = new StudioReplayHistory();
  const play = () => history.apply(run, { kind: 'studio-play' });
  const press = (spriteId: string, x = 120, y = 91) => {
    history.apply(run, {
      kind: 'studio-input',
      intent: {
        kind: 'stage-pointer',
        spriteId,
        phase: 'down',
        pointerType: 'mouse',
        button: 'primary',
        x,
        y,
        ctrl: false,
        shift: false,
        meta: false,
        alt: false,
      },
    });
    run.advance(run.tick + 1);
  };
  play();
  run.advance(0);
  const sprites = () => run.state().behaviors?.runtimeSprites ?? [];
  const slot = (channel: number) => sprites().find((entry) => entry.channel === channel)!;
  const verify = () => {
    if (run.running) history.apply(run, { kind: 'studio-pause' });
    const replay = history.prepare(run);
    let done = false;
    for (let i = 0; i < 100 && !done; i++) done = replay.advance();
    expect(done).toBe(true);
    expect(replay.candidate.replayProjection()).toEqual(run.replayProjection());
    expect(project).toEqual(saved);
  };
  return { run, project, play, history, press, sprites, slot, verify };
}

it('logs each named Cast load once at its actual position between script messages', () => {
  const { run, verify } = movie(`on startMovie
  the traceLogFile = "First.txt"
  the traceLoad = 1
  put "before"
  place sprite 1 from member "Blue vane" at 1, 1 size 40, 50
  put "between"
  the traceLogFile = "Second.txt"
  place sprite 2 from member "Blue vane" at 21, 1 size 40, 50
  place sprite 3 from member "Red vane" at 61, 1 size 40, 50
  the traceLoad = 0
  place sprite 4 from member "Caption" at 61, 1 size 40, 50
  the traceLoad = 2
  place sprite 5 from member "Caption" at 55, 55 size 20, 12
  the traceLogFile = EMPTY
  put "after"
end`);
  expect(run.state().behaviorFault).toBeUndefined();
  expect(
    run.state().behaviors?.output?.map((row) => [row.category ?? 'put', row.text, row.logFile]),
  ).toEqual([
    ['put', 'before', 'First.txt'],
    ['load', 'Blue vane', 'First.txt'],
    ['put', 'between', 'First.txt'],
    ['load', 'Red vane', 'Second.txt'],
    ['put', 'after', undefined],
  ]);
  verify();
});

it('spins two wheels from the same unplaced Cast, then removes and recreates only the second', () => {
  const { run, project, sprites, slot, press, verify } = movie();
  expect(run.state().behaviorFault).toBeUndefined();
  expect(project.sprites).toEqual([]);
  expect(sprites()).toHaveLength(17);
  expect(slot(11).castId).toBe(slot(21).castId);
  const left = slot(11).spriteId,
    right = slot(21).spriteId;
  expect(left).not.toBe(right);
  while (!run.advance(450)) {}
  expect(slot(11).angle).toBe(12);
  expect(slot(21).angle).toBe(-21);
  press(left);
  while (!run.advance(900)) {}
  expect(slot(11).angle).toBe(12);
  expect(slot(31).text).toBe('Stopped');
  expect(slot(32).text).toBeUndefined();
  expect(slot(21).angle).toBe(-42);
  press(slot(30).spriteId);
  expect(slot(21)).toBeUndefined();
  expect(slot(32).visible).toBe(false);
  expect(withRuntimeSprites(project, sprites()).sprites).toHaveLength(11);
  press(slot(30).spriteId);
  expect(slot(21).spriteId).not.toBe(right);
  expect(slot(11).spriteId).toBe(left);
  expect(slot(32)).toMatchObject({ visible: true, text: 'Spinning' });
  expect(() => press(right)).toThrow(expect.objectContaining({ status: 409 }));
  verify();
  run.reset();
  expect(run.state().behaviors?.runtimeSprites).toBeUndefined();
  run.play();
  run.advance(0);
  expect(slot(11)).toMatchObject({ spriteId: left, angle: 0 });
  expect(slot(21)).toMatchObject({ spriteId: right, angle: 0 });
});

it('routes Cast-only clicks by instance, records the channel, and detaches the target on replacement', () => {
  const { run, slot, sprites, press, verify } = movie(
    `on startMovie
  place sprite 1 from member "Blue vane" at 0, 0 size 40, 50
  place sprite 2 from member "Blue vane" at 80, 90 size 50, 60
  set layer of sprite 1 to 4
  set angle of sprite 1 to 45
  place sprite 1 from member "Blue vane" at 50, 50 size 60, 70
end`,
    `on castPointer
  if event.phase == "down" then
    local targetChannel as number = spriteChannel(event.spriteId)
    place sprite targetChannel from member "Red vane" at event.x, event.y size 90, 90
  end if
end`,
  );
  expect(sprites().map((x) => x.channel)).toEqual([2, 1]);
  const first = slot(1).spriteId;
  expect(slot(1)).toMatchObject({ x: 50, y: 50, width: 60, height: 70, layer: 4, angle: 45 });
  expect(run.state().behaviors?.pointerTargets).toEqual([first, slot(2).spriteId]);
  press(first);
  expect(run.state().behaviorFault).toBeUndefined();
  expect(slot(1)).toMatchObject({ x: 120, y: 91, angle: 0, layer: 1 });
  expect(slot(1).spriteId).not.toBe(first);
  expect(slot(2).castId).not.toBe(slot(1).castId);
  expect(run.state().behaviors?.pointerTargets).toEqual([slot(2).spriteId]);
  const trace = run.state().behaviors!.trace.find((row) => row.event.kind === 'castPointer');
  expect(trace?.spriteGeometry).toMatchObject([{ spriteId: first, channel: 1 }]);
  verify();
});

it('keeps script text, hidden state and transforms private to each placement', () => {
  const { project, sprites, slot, verify } = movie(`on startMovie
  place sprite 1 from member "Caption" at 0, 0 size 50, 10
  place sprite 2 from member "Caption" at 20, 20 size 50, 10
  place sprite 3 from member "Caption" at 55, 55 size 20, 12
  set text of sprite 2 to ""
  set angle of sprite 2 to -90
  set visible of sprite 3 to false
  remove sprite 4
end`);
  const projection = withRuntimeSprites(project, sprites());
  expect(projection.sprites).toHaveLength(2);
  const { content } = projection.cast.find((c) => c.id === slot(1).castId)!;
  expect(projection.sprites.map((s) => runtimeSpriteContent(s, content))).toMatchObject([
    { text: 'Spinning' },
    { text: '' },
  ]);
  expect(projection.sprites[1].transform.rotationRad).toBe(-Math.PI / 2);
  const copy = slot(1);
  copy.width = 777;
  expect(slot(1).width).toBe(50);
  verify();
});

it.each([
  ['place sprite 2 from member "Unknown" at 1, 1 size 10, 10', /Unknown/],
  ['set angle of sprite 2 to 30', /channel 2/],
  ['set text of sprite 1 to "Test"', /text member/],
] as const)(
  'reports an invalid runtime target at its command and replays the fault: %s',
  (command, message) => {
    const { run, verify } = movie(`on startMovie
  place sprite 1 from member "Hub" at 10, 20 size 20, 20
  ${command}
end`);
    expect(run.state().behaviorFault).toMatchObject({
      line: 3,
      message: expect.stringMatching(message),
    });
    verify();
  },
);

it('releases a key on a removed placement without sending it to the next occupant', () => {
  const { run, slot, history, verify } = movie(
    `on startMovie
  place sprite 1 from member "Blue vane" at 0, 0 size 40, 50
end`,
    `on castKey
  if event.phase == "down" then
    set opacity of sprite to 50
    remove sprite 1
    place sprite 1 from member "Blue vane" at 0, 0 size 40, 50
  else
    set angle of sprite 1 to 25
  end if
end`,
  );
  const original = slot(1).spriteId;
  const key = (phase: 'down' | 'up', spriteId: string) => {
    history.apply(run, {
      kind: 'studio-input',
      intent: {
        kind: 'stage-key',
        spriteId,
        phase,
        key: 'a',
        code: 'KeyA',
        shift: false,
        ctrl: false,
        meta: false,
        alt: false,
        repeat: false,
      },
    });
    run.advance(run.tick + 1);
  };
  key('down', original);
  const next = slot(1).spriteId;
  expect(next).not.toBe(original);
  expect(run.state().behaviors).toMatchObject({
    keyTargets: [next],
    keyboard: { heldCodes: ['KeyA'] },
    spriteOpacity: [],
  });
  expect(() => key('up', next)).toThrow(/held/i);
  key('up', original);
  expect(run.state().behaviors!.keyboard?.heldCodes).toEqual([]);
  expect(slot(1).angle).toBe(0);
  expect(() => key('down', original)).toThrow(/keyboard/i);
  verify();
});

it('broadcasts to hidden Cast placements in channel order regardless of layer', () => {
  const { run, slot, verify } = movie(
    `property heard as boolean = false
on startMovie
  place sprite 2 from member "Blue vane" at 0, 0 size 20, 20
  place sprite 1 from member "Blue vane" at 70, 0 size 20, 20
  set layer of sprite 1 to 4
  set visible of sprite 1 to false
  start timer "Mark" after 1 ms
end
on timer
  send "mark" to all sprites into heard
end`,
    `on castMessage
  set angle of sprite spriteChannel(event.spriteId) to 90
end`,
  );
  run.advance(5);
  expect(run.state().behaviorFault).toBeUndefined();
  expect(slot(1)).toMatchObject({ angle: 90, visible: false });
  expect(slot(2).angle).toBe(90);
  const trace = run
    .state()
    .behaviors!.trace.filter(
      (row) => row.event.kind === 'castMessage' && row.outcome === 'handled',
    );
  expect(trace.map((row) => row.spriteGeometry?.[0].channel)).toEqual([1, 2]);
  verify();
});

it('keeps the previous sprite when replacement bounds would exceed the geometry range', () => {
  const { run, slot, verify } = movie(`on startMovie
  place sprite 1 from member "Blue vane" at 50, 20 size 40, 50
  place sprite 1 from member "Red vane" at 999999, 0 size 20, 20
end`);
  expect(run.state().behaviorFault).toMatchObject({
    line: 3,
    message: expect.stringMatching(/bounds/),
  });
  expect(slot(1)).toMatchObject({ x: 50, y: 20, width: 40, height: 50 });
  verify();
});

it('keeps a Cast image pixel pinned through startup, movement and rotation, with matching later reads and replay', () => {
  const { run, project, press, slot, sprites, verify } = movie(
    `on startMovie
  place sprite 1 from member "Blue vane" at 100, 80 size 40, 60
  set angle of sprite 1 to 90
  place sprite 2 from member "Caption" at 20, 20 size 120, 32
  place sprite 3 from member "Caption" at 20, 60 size 120, 32
end`,
    `on castPointer
  set text of sprite 2 to asText(spriteLoc(event.spriteId))
  set text of sprite 3 to asText(spriteRect(event.spriteId))
  if event.x < 200 then
    set loc of sprite to point(220, 190)
    set angle of sprite 1 to 180
  end if
end`,
    { x: 0, y: 1 },
  );
  const spriteId = slot(1).spriteId;
  const visible = () => {
    const sprite = withRuntimeSprites(project, sprites()).sprites.find(
      (sprite) => sprite.id === spriteId,
    )!;
    const content = project.cast.find((member) => member.id === sprite.castId)!.content;
    return projectStudioSpriteProperties(sprite, content)!.transform;
  };
  expect(slot(1)).toMatchObject({ x: 100, y: 80, angle: 90 });
  expect(visible()).toMatchObject({ xPx: 130, yPx: 100 });
  press(spriteId, 144, 122);
  expect(run.state().behaviorFault).toBeUndefined();
  expect(slot(2).text).toBe('point(120, 110)');
  expect(slot(3).text).toBe('rect(120, 110, 180, 150)');
  expect(slot(1)).toMatchObject({ x: 200, y: 160, angle: 180 });
  expect(visible()).toMatchObject({ xPx: 180, yPx: 190 });
  press(spriteId, 210, 220);
  expect(slot(2).text).toBe('point(220, 190)');
  expect(slot(3).text).toBe('rect(180, 190, 220, 250)');
  verify();
});

it('keeps half-pixel edges consistent at all four quarter turns of a corner-registered bitmap', () => {
  const { run, press, slot, verify } = movie(
    `on startMovie
  place sprite 1 from member "Blue vane" at 0, 0 size 21, 61
  place sprite 2 from member "Caption" at 20, 20 size 120, 32
end`,
    `on castPointer
  set text of sprite 2 to asText(spriteRect(event.spriteId))
  set angle of sprite 1 to event.x
end`,
    { x: 0, y: 0 },
  );
  // Each press measures the previous angle before setting the next one.
  const reads = [90, 180, 270, 360, 0].map((angle) => {
    press(slot(1).spriteId, angle);
    expect(run.state().behaviorFault).toBeUndefined();
    return slot(2).text;
  });
  expect(reads).toEqual([
    'rect(11, 31, 32, 92)',
    'rect(-50, 31, 11, 52)',
    'rect(-10, -30, 11, 31)',
    'rect(11, 10, 72, 31)',
    'rect(11, 31, 32, 92)',
  ]);
  verify();
});

it('rejects rotation when only the registered image crosses the Stage limit and replays its last valid pose', () => {
  const { run, slot, verify } = movie(
    `on startMovie
  place sprite 1 from member "Blue vane" at 999950, 30 size 40, 20
  set angle of sprite 1 to 180
end`,
    undefined,
    { x: 1, y: 0.5 },
  );
  expect(run.state().behaviorFault).toMatchObject({
    line: 3,
    message: expect.stringMatching(/bounds/),
  });
  expect(slot(1)).toMatchObject({ x: 999950, y: 30, angle: 0 });
  verify();
});

it.each([
  [12, 999950, true],
  [999950, 256, false],
] as const)(
  'checks rotation at the new location after moving from %i to %i',
  (from, to, blocked) => {
    const { run, slot, press, verify } = movie(
      `on startMovie
  place sprite 1 from member "Blue vane" at ${from}, 4 size 40, 200
end`,
      `on castPointer
  set position of sprite to ${to}, 82
  set angle of sprite 1 to 90
end`,
    );
    press(slot(1).spriteId);
    expect(slot(1)).toMatchObject({ x: to, y: 82, angle: blocked ? 0 : 90 });
    expect(run.state().behaviors?.spritePosition).toMatchObject([{ xPx: to, yPx: 82 }]);
    if (blocked) expect(run.state().behaviorFault?.message).toMatch(/bounds/);
    else expect(run.state().behaviorFault).toBeUndefined();
    verify();
  },
);

it('keeps fractional origins while moving a rotated sprite until explicit re-placement', () => {
  const { run, slot, press, verify } = movie(
    `on startMovie
  place sprite 1 from member "Blue vane" at 0, 0 size 40, 50
  set angle of sprite 1 to 45
end`,
    `on castPointer
  if event.x > 0 then
    set position of sprite to 110, 75
  else
    place sprite 1 from member "Blue vane" at 30, 40 size 50, 50
  end if
end`,
  );
  const original = slot(1).spriteId;
  press(original);
  expect(slot(1).x).toBeCloseTo(90 - 5 / Math.sqrt(2));
  expect(slot(1).x).toBe(run.state().behaviors?.spritePosition?.[0].xPx);
  press(original, 0);
  expect(run.state().behaviorFault).toBeUndefined();
  expect(slot(1)).toMatchObject({ spriteId: original, angle: 45, x: 30, y: 40 });
  expect(run.state().behaviors?.spritePosition).toBeUndefined();
  verify();
});

it('a movie script can place two copies and a Cast click can resize just its rotated target', () => {
  const { run, project, press, slot, sprites, verify } = movie(
    `on startMovie
  place sprite 1 from member "Blue vane" at 0, 0 size 40, 50
  set angle of sprite 1 to 90
  place sprite 2 from member "Blue vane" at 80, 90 size 50, 60
end`,
    `on castPointer
  set rect of sprite to rect(20, 40, 100, 80)
end`,
  );
  press(slot(1).spriteId);
  expect(run.state().behaviorFault).toBeUndefined();
  expect(slot(1)).toMatchObject({ x: 40, y: 20, angle: 90 });
  expect(slot(1).width).toBeCloseTo(40);
  expect(slot(1).height).toBeCloseTo(80);
  const projected = withRuntimeSprites(project, sprites());
  expect(projected.sprites[0].transform).toMatchObject({
    widthPx: slot(1).width,
    heightPx: slot(1).height,
  });
  expect(slot(2)).toMatchObject({ x: 80, y: 90, width: 50, height: 60 });
  verify();
});
