import { expect, it } from 'vitest';
import type { StudioRunCapture, StudioStagePointerIntent } from '../src/simulation/protocol';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import { StudioReplayHistory } from '../src/simulation/studio-replay';
import { createEmptySimulationModel } from '../src/simulation/starter';
import { emptyStudioProject } from '../src/studio/document';
import { projectStudioSpriteProperties } from '../src/studio/sprite-properties';
import { projectStudioKeyframes } from '../src/studio/keyframes';

const one = crypto.randomUUID(),
  two = crypto.randomUUID();
function fixture(spriteSource?: string, movieSource?: string): StudioRunCapture {
  const project = emptyStudioProject();
  project.scenes = [{ id: 'scene', name: 'Sort', frameCount: 60 }];
  project.cast = [{ id: 'parcel', name: 'Parcel', content: { kind: 'shape', shape: 'rectangle' } }];
  for (const [i, id] of [one, two].entries()) {
    project.sprites.push({
      id,
      castId: 'parcel',
      name: 'Item ' + i,
      opacity: 1,
      transform: { xPx: 10.25 + i * 100, yPx: 23.5, widthPx: 41, heightPx: 31, rotationRad: 0 },
    });
    const channelId = 'lane' + i;
    project.channels.push({ id: channelId, sceneId: 'scene', name: 'Lane ' + i });
    project.spans.push({
      id: 's' + i,
      spriteId: id,
      channelId,
      firstFrame: 0,
      endFrame: 60,
      ...(!i && { moveable: true }),
    });
  }
  const sources: NonNullable<StudioRunCapture['behaviorSources']> = [];
  const bind = (id: string) => ({ id, definitionId: id, enabled: true, parameters: {} });
  if (spriteSource) {
    project.behaviorInstances = [{ ...bind('script'), spriteId: one }];
    sources.push({ id: 'script', name: 'Route', version: 4, source: spriteSource });
  }
  if (movieSource) {
    project.movieBehaviors = [bind('movie')];
    sources.push({ id: 'movie', name: 'Dispatch', version: 4, source: movieSource });
  }
  return {
    project,
    model: createEmptySimulationModel(),
    ...(sources.length && { behaviorSources: sources }),
    options: { durationSeconds: 3, seed: 42, runId: 'parcels' },
  };
}

function start(capture: StudioRunCapture) {
  const saved = structuredClone(capture.project);
  const run = new StudioWorkerRun(capture);
  const history = new StudioReplayHistory();
  const ready = run.state();
  const play = () => history.apply(run, { kind: 'studio-play' });
  const pause = () => history.apply(run, { kind: 'studio-pause' });
  const advance = (tick: number) => {
    while (!run.advance(tick)) {}
    return run.state();
  };
  const point = (
    phase: StudioStagePointerIntent['phase'],
    x: number,
    y = 30,
    spriteId = one,
    data: Partial<StudioStagePointerIntent> = {},
  ) => {
    const intent: StudioStagePointerIntent = {
      kind: 'stage-pointer',
      phase,
      button: 'primary',
      pointerType: 'pen',
      x,
      y,
      spriteId,
      ctrl: false,
      shift: false,
      meta: false,
      alt: false,
      ...data,
    };
    return advance(history.apply(run, { kind: 'studio-input', intent }));
  };
  const verify = () => {
    if (run.running) pause();
    const replay = history.prepare(run);
    let done = false;
    for (let i = 0; i < 100 && !done; i++) done = replay.advance();
    expect(done).toBe(true);
    expect(replay.candidate.replayProjection()).toEqual(run.replayProjection());
    expect(capture.project).toEqual(saved);
  };
  play();
  advance(0);
  return { run, ready, point, advance, pause, play, verify };
}

it('moves only the selected Score placement without any script and preserves a fractional grab offset', () => {
  const capture = fixture();
  const { run, ready, point, verify } = start(capture);
  expect(ready.behaviors?.moveableSprites).toEqual([one]);
  expect(run.state().behaviors?.pointerTargets).toEqual([one]);
  expect(() => point('down', 124, 30, two)).toThrow(/pointer target/);
  point('down', 30);
  expect(point('drag', 64, 49).behaviors?.spritePosition).toEqual([
    { spriteId: one, spanId: 's0', instanceId: '', xPx: 44.25, yPx: 42.5 },
  ]);
  const state = point('upOutside', 115, 85);
  const result = projectStudioSpriteProperties(
    capture.project.sprites[0],
    capture.project.cast[0].content,
    {
      animation: projectStudioKeyframes(capture.project, state.score.position).get(one),
      positionOverride: state.behaviors?.spritePosition?.[0],
    },
  );
  expect(result?.transform).toMatchObject({ xPx: 95.25, yPx: 78.5 });
  expect(result?.sources.position.kind).toBe('drag');
  expect(point('drag', 510).behaviors?.spritePosition?.[0].xPx).toBe(95.25);
  verify();
  run.reset();
  expect(run.state().behaviors?.spritePosition).toBeUndefined();
});

it('cancels a second gesture, ignores unmatched presses and rolls a paused touch drag back to the last drop', () => {
  const { point, verify, run, pause, play } = start(fixture());
  point('down', 30, 30, one, { button: 'secondary' });
  expect(point('up', 80).behaviors?.spritePosition).toBeUndefined();
  point('down', 20);
  const saved = point('up', 70).behaviors?.spritePosition;
  expect(saved?.[0].xPx).toBe(60.25);
  point('down', 70);
  expect(point('drag', 250).behaviors?.spritePosition?.[0].xPx).toBe(240.25);
  expect(point('cancel', 250).behaviors?.spritePosition).toEqual(saved);
  const touch = { pointerType: 'touch' as const };
  point('down', 75, 30, one, touch);
  point('drag', 150, 30, one, touch);
  expect(point('up', 400).behaviors?.spritePosition?.[0].xPx).toBe(135.25);
  pause();
  expect(run.state().behaviors?.spritePosition).toEqual(saved);
  play();
  expect(point('up', 200, 30, one, touch).behaviors?.spritePosition).toEqual(saved);
  verify();
});

it('uses the release position in a script, locks the first copy and enables a second channel', () => {
  const capture = fixture(`on spritePointer
  if event.phase == "up" and spriteX(event.spriteId) >= 70 and moveableSprite(event.spriteId) == true then
    set moveableSprite of sprite to false
    set moveableSprite of channel 2 to true
  end if
end`);
  const { point, verify } = start(capture);
  point('down', 20);
  const dropped = point('up', 90);
  expect(dropped.behaviorFault).toBeUndefined();
  expect(dropped.behaviors?.moveableSprites).toEqual([two]);
  expect(dropped.behaviors?.spritePosition?.[0].xPx).toBe(80.25);
  point('down', 90);
  expect(point('up', 225).behaviors?.spritePosition?.[0].xPx).toBe(80.25);
  point('down', 123, 30, two);
  expect(point('up', 213, 60, two).behaviors?.spritePosition?.[1]).toMatchObject({
    spriteId: two,
    xPx: 200.25,
    yPx: 53.5,
  });
  verify();
});

it('forgets a drag and its offsets on entering another span of the same sprite', () => {
  const capture = fixture();
  const first = capture.project.spans[0];
  first.endFrame = 3;
  capture.project.spans.push({
    ...first,
    id: 'next',
    firstFrame: 3,
    endFrame: 40,
    moveable: false,
  });
  const { point, advance, verify } = start(capture);
  point('down', 20);
  point('drag', 90);
  const next = advance(300);
  expect(next.behaviors?.spritePosition).toBeUndefined();
  expect(next.behaviors?.moveableSprites).toBeUndefined();
  expect(next.behaviors?.pointerTargets).toBeUndefined();
  expect(point('upOutside', 100).behaviors?.spritePosition).toBeUndefined();
  verify();
});

it('defers to position keys until the channel is pinned, and releases to the animated pose', () => {
  const capture = fixture(
    `on spritePointer
  if event.phase == "up" then
    puppetSprite 1, false
  end if
end`,
    `on startMovie
  puppetSprite 1, true
end`,
  );
  capture.project.tracks = [
    {
      id: 'x',
      property: 'position',
      spanId: 's0',
      keyframes: [{ id: 'key', frame: 0, value: { xPx: 83, yPx: 25 } }],
    },
  ];
  const { point, ready, run, verify } = start(capture);
  expect(ready.behaviors?.moveableSprites).toBeUndefined();
  expect(run.state().behaviors?.moveableSprites).toEqual([one]);
  point('down', 88);
  expect(point('drag', 228).behaviors?.spritePosition?.[0].xPx).toBe(223);
  const released = point('up', 250);
  expect(released.behaviors?.moveableSprites).toBeUndefined();
  expect(released.behaviors?.spritePosition).toBeUndefined();
  verify();
});

it('keeps editable fields reserved for typing until playback editing is turned off', () => {
  const capture = fixture(`on spriteEntered
  set editable of sprite to false
end`);
  capture.project.cast[0].content = { kind: 'text', text: 'Enter', editable: true };
  const { point, ready, run, verify } = start(capture);
  expect(ready.behaviors?.moveableSprites).toBeUndefined();
  expect(run.state().behaviors?.moveableSprites).toEqual([one]);
  point('down', 22);
  expect(point('up', 72).behaviors?.spritePosition?.[0].xPx).toBe(60.25);
  verify();
});

it('lets custom movement own the rest of the gesture and supports stopEvent on press', () => {
  const capture = fixture(`on spritePointer
  if event.phase == "down" and event.shift == true then
    stopEvent
  end if
  if event.phase == "drag" then
    set x of sprite to 88
  end if
end`);
  const { point, verify } = start(capture);
  point('down', 30, 30, one, { shift: true });
  expect(point('up', 100).behaviors?.spritePosition).toBeUndefined();
  point('down', 30);
  point('drag', 125);
  expect(point('upOutside', 480).behaviors?.spritePosition?.[0]).toMatchObject({
    instanceId: 'script',
    xPx: 88,
  });
  verify();
});

it('preserves script size across dragging, cancellation, release and projection until span exit', () => {
  const capture = fixture(`on spriteEntered
  set rect of sprite to rect(10,20,90,80)
end`);
  capture.project.spans[0].endFrame = 5;
  const { run, point, advance, verify } = start(capture);
  const initial = { xPx: 10, yPx: 20, widthPx: 80, heightPx: 60 };
  expect(run.state().behaviors?.spritePosition).toMatchObject([initial]);
  point('down', 20);
  expect(point('drag', 40).behaviors?.spritePosition).toMatchObject([{ ...initial, xPx: 30 }]);
  expect(point('cancel', 40).behaviors?.spritePosition).toMatchObject([initial]);
  point('down', 20);
  const released = point('up', 60);
  const positionOverride = released.behaviors?.spritePosition?.[0];
  const animation = projectStudioKeyframes(capture.project, { sceneId: 'scene', frame: 0 }).get(
    one,
  );
  const rendered = projectStudioSpriteProperties(
    capture.project.sprites[0],
    capture.project.cast[0].content,
    { positionOverride, animation },
  );
  expect(rendered?.transform).toMatchObject({ ...initial, xPx: 50 });
  expect(rendered?.sources.position).toEqual({ kind: 'behavior', id: 'script' });
  expect(advance(800).behaviors?.spritePosition).toBeUndefined();
  verify();
});
