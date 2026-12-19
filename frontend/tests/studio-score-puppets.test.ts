import { expect, it } from 'vitest';
import type { StudioRuntimeIntent, StudioRunCapture } from '../src/simulation/protocol';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import { StudioReplayHistory } from '../src/simulation/studio-replay';
import { createEmptySimulationModel } from '../src/simulation/starter';
import {
  emptyStudioProject,
  type StudioKeyframeValue,
  type StudioTrack,
} from '../src/studio/document';
import { projectStudioKeyframes } from '../src/studio/keyframes';
import { projectStudioSpriteProperties } from '../src/studio/sprite-properties';
import { projectStudioStage } from '../src/studio/stage-projection';

const first = crypto.randomUUID(),
  second = crypto.randomUUID(),
  control = crypto.randomUUID();
function fixture(sprite: string, movie?: string, next?: string) {
  const project = emptyStudioProject();
  project.scenes = [
    { id: 'scene', name: 'One', frameCount: 14 },
    { id: 'other', name: 'Two', frameCount: 10 },
  ];
  project.channels = [
    { id: 'other-channel', sceneId: 'other', name: 'One in Two' },
    { id: 'target', sceneId: 'scene', name: 'Target' },
    { id: 'control', sceneId: 'scene', name: 'Control' },
    { id: 'empty', sceneId: 'scene', name: 'Empty' },
  ];
  project.markers = [{ id: 'change', name: 'Change', sceneId: 'other', frame: 1 }];
  project.cast = [{ id: 'coin', name: 'Coin', content: { kind: 'shape', shape: 'ellipse' } }];
  project.sprites = [first, second, control].map((id, i) => ({
    id,
    name: id,
    castId: 'coin',
    opacity: 1,
    transform: { xPx: 30 + 70 * i, yPx: 10, widthPx: 40, heightPx: 40, rotationRad: 0 },
  }));
  project.spans = [
    { id: 'start', spriteId: first, channelId: 'target', firstFrame: 0, endFrame: 5 },
    { id: 'end', spriteId: second, channelId: 'target', firstFrame: 7, endFrame: 14 },
    { id: 'reference', spriteId: control, channelId: 'control', firstFrame: 0, endFrame: 14 },
    { id: 'new-scene', spriteId: second, channelId: 'other-channel', firstFrame: 1, endFrame: 10 },
  ];
  const track = (
    property: StudioTrack['property'],
    from: StudioKeyframeValue,
    to: StudioKeyframeValue,
  ): StudioTrack => ({
    property,
    id: property,
    spanId: 'start',
    keyframes: [
      { id: property + '0', frame: 0, value: from },
      { id: property + '4', frame: 4, value: to },
    ],
  });
  project.tracks = [
    track('position', { xPx: 10, yPx: 0 }, { xPx: 90, yPx: 20 }),
    track('opacity', 0.2, 1),
    track('color', '#000000', '#808080'),
  ];
  const behaviorSources = [{ id: 'script', name: 'First', version: 4, source: sprite }];
  const bind = (id: string) => ({ id, definitionId: id, enabled: true, parameters: {} });
  project.behaviorInstances = [{ ...bind('script'), spriteId: first }];
  if (movie) {
    behaviorSources.push({ id: 'lead', name: 'Movie', version: 4, source: movie });
    project.movieBehaviors = [bind('lead')];
  }
  if (next) {
    behaviorSources.push({ id: 'next', name: 'Next', version: 4, source: next });
    project.behaviorInstances.push({ ...bind('next'), spriteId: second });
  }
  return {
    project,
    behaviorSources,
    model: createEmptySimulationModel(),
    options: { durationSeconds: 3, seed: 1, runId: 'handoff' },
  } satisfies StudioRunCapture;
}

function start(capture: StudioRunCapture) {
  const { project } = capture;
  const saved = structuredClone(project);
  const run = new StudioWorkerRun(capture);
  const history = new StudioReplayHistory();
  const play = () => history.apply(run, { kind: 'studio-play' });
  const pause = () => history.apply(run, { kind: 'studio-pause' });
  const advance = (tick: number) => {
    while (!run.advance(tick)) {}
    return run.state();
  };
  const input = (intent: StudioRuntimeIntent) =>
    advance(history.apply(run, { kind: 'studio-input', intent }));
  const click = () => input({ kind: 'sprite-activate', spriteId: first, input: 'api' });
  const view = () => {
    const { score, behaviors: live } = run.state();
    const pose = projectStudioKeyframes(project, score.position, true, live?.puppetChannels);
    const stage = projectStudioStage(project, pose);
    const sprite = stage.sprites.find(({ id }) => id === first);
    return (
      sprite &&
      projectStudioSpriteProperties(sprite, project.cast[0].content, {
        animation: pose.get(first),
        positionOverride: live?.spritePosition?.[0],
        opacityOverride: live?.spriteOpacity?.[0],
        colorOverride: live?.spriteColor?.[0],
      })
    );
  };
  const verify = () => {
    if (run.running) pause();
    const replay = history.prepare(run);
    let done = false;
    for (let i = 0; i < 100 && !done; i++) done = replay.advance();
    expect(done).toBe(true);
    expect(replay.candidate.replayProjection()).toEqual(run.replayProjection());
    expect(project).toEqual(saved);
  };
  play();
  advance(0);
  return { run, view, input, click, advance, verify, pause, play };
}

it('temporarily displaces keyed position, color and opacity, then samples the current frame on release', () => {
  const capture = fixture(`property held as boolean = false
on spriteActivated
  if held then
    set puppet of sprite to false
    set held to false
  else
    set puppet of sprite to true
    set position of sprite to 222, 90
    set color of sprite to "#efa013"
    set opacity of sprite to 35
    set held to true
  end if
end`);
  const { view, advance, click, verify, run } = start(capture);
  advance(100);
  expect(view()?.transform.xPx).toBe(30);
  expect(click().behaviors?.puppetChannels).toEqual([
    {
      scoreChannel: 1,
      channelId: 'target',
      spriteId: first,
      sceneId: 'scene',
      frame: 1,
      spanId: 'start',
    },
  ]);
  advance(300);
  expect(view()).toMatchObject({
    transform: { xPx: 222, yPx: 90 },
    color: '#efa013',
    opacity: 0.35,
  });
  expect(run.state().behaviors?.trace.filter((row) => row.outcome === 'conflict')).toHaveLength(0);
  const restored = click();
  expect(restored.behaviors?.puppetChannels).toBeUndefined();
  expect(restored.behaviors?.spritePosition).toBeUndefined();
  expect(view()).toMatchObject({ transform: { xPx: 70, yPx: 15 }, color: '#606060', opacity: 0.8 });
  verify();
});

it('keeps the original event target through a gap and replacement, restores listeners and triggers one handoff lifecycle', () => {
  const capture = fixture(
    `property measured as number = 0
on spriteStep
  if event.frame == 2 then
    puppetSprite 1, true
  end if
  set measured to spriteX(event.spriteId)
end
on spriteExited
  signal score "exit"
end
on spriteActivated
  set puppet of sprite to false
end`,
    undefined,
    `on spriteEntered
  set opacity of sprite to 20
end`,
  );
  const { run, advance, click, view, verify } = start(capture);
  const gap = advance(600);
  expect(gap.score.activeSpanIds).toEqual(['start', 'reference']);
  expect(view()).toMatchObject({ transform: { xPx: 50, yPx: 10 }, color: '#404040' });
  expect(gap.behaviors?.instanceProperties[0].values.measured).toBe(50);
  const held = advance(900);
  expect(held.score.activeSpriteIds).toEqual([first, control]);
  expect(held.behaviors?.spriteOpacity).toEqual([]);
  expect(held.behaviors?.puppetChannels?.[0].frame).toBe(2);
  expect(held.behaviors?.instanceProperties[0].values.measured).toBe(50);
  const released = click();
  expect(released.behaviorFault).toBeUndefined();
  expect(released.score.activeSpriteIds).toEqual([second, control]);
  expect(view()).toBeUndefined();
  expect(released.behaviors?.spriteOpacity).toMatchObject([
    { spriteId: second, percent: 20, spanId: 'end' },
  ]);
  advance(1000);
  expect(
    run
      .state()
      .behaviors?.trace.filter(
        (row) =>
          row.outcome === 'handled' && ['spriteExited', 'spriteEntered'].includes(row.event.kind),
      )
      .map((row) => row.event.kind),
  ).toEqual(['spriteExited', 'spriteEntered']);
  verify();
  run.reset();
  expect(run.state().behaviors?.puppetChannels).toBeUndefined();
});

it.each([true, false])(
  'keeps editable mode local to the occupied channel, puppet %s',
  (controlled) => {
    const capture = fixture(
      `on spriteActivated
  puppetSprite 1, ${controlled}
  set editable of sprite to false
  set fieldText of sprite to "Locked"
end`,
      `on moviePointer
  puppetSprite 1, false
end`,
    );
    capture.project.cast[0].content = { kind: 'text', text: 'Write', editable: true };
    const { input, advance, click, verify } = start(capture);
    click();
    const gap = advance(500);
    expect(gap.score.activeSpriteIds).toEqual(controlled ? [first, control] : [control]);
    const at = advance(700);
    expect(at.behaviors?.fields?.values.map((v) => v.editable !== false)).toEqual([
      !controlled,
      true,
      true,
    ]);
    expect(at.behaviors?.keyTargets).toEqual(controlled ? [control] : [second, control]);
    const released = input({
      kind: 'stage-pointer',
      spriteId: '',
      phase: 'down',
      button: 'primary',
      pointerType: 'mouse',
      x: 10,
      y: 15,
      shift: false,
      ctrl: false,
      meta: false,
      alt: false,
    });
    expect(released.score.activeSpriteIds).toEqual([second, control]);
    expect(released.behaviors?.fields?.values.map((v) => v.text)).toEqual([
      'Locked',
      'Write',
      'Write',
    ]);
    expect(released.behaviors?.fields?.values.every((v) => v.editable !== false)).toBe(true);
    expect(released.behaviors?.keyTargets).toEqual([second, control]);
    verify();
  },
);

it('keeps numeric runtime placements distinct, numbers by scene and relinquishes ownership on scene change', () => {
  const { run, advance, input, verify } = start(
    fixture(
      `on spriteEntered
  puppetSprite 1, true
end`,
      `on startMovie
  place sprite 1 from member "Coin" at 0, 0 size 40, 40
  puppetSprite 2, true
end`,
    ),
  );
  const held = advance(800);
  expect(held.behaviors?.puppetChannels?.map((p) => p.channelId)).toEqual(['target', 'control']);
  expect(held.behaviors?.runtimeSprites?.[0].channel).toBe(1);
  const switched = input({ kind: 'goto', markerId: 'change' });
  expect(switched.score.activeSpanIds).toEqual(['new-scene']);
  expect(switched.behaviors?.puppetChannels).toBeUndefined();
  expect(run.state().behaviors?.runtimeSprites).toHaveLength(1);
  verify();
});

it('prevents an outgoing sprite from taking over the same numbered channel in another scene', () => {
  const { input, verify } = start(
    fixture(`on spriteExited
  puppetSprite 1, true
end`),
  );
  const switched = input({ kind: 'goto', markerId: 'change' });
  expect(switched.score.activeSpanIds).toEqual(['new-scene']);
  expect(switched.behaviors?.puppetChannels).toBeUndefined();
  expect(switched.behaviorFault).toMatchObject({
    line: 2,
    message: expect.stringMatching(/scene has already closed/),
  });
  verify();
});

it.each([
  [3, /empty/],
  [4, /does not exist/],
] as const)('reports an invalid saved channel %i and replays the fault', (channel, message) => {
  const { run, verify } = start(
    fixture(`on spriteEntered
  puppetSprite ${channel}, true
end`),
  );
  expect(run.state().behaviorFault).toMatchObject({
    line: 2,
    message: expect.stringMatching(message),
  });
  expect(run.state().behaviors?.puppetChannels).toBeUndefined();
  verify();
});

it('releases in a gap, restores the editable flag and skips a stale write in the original handler', () => {
  const capture = fixture(`on spriteEntered
  set puppet of sprite to true
  set editable of sprite to false
end
on spriteActivated
  set puppet of sprite to false
  set x of sprite to 555
  puppetSprite 1, false
end`);
  capture.project.cast[0].content = { kind: 'text', text: 'Write', editable: true };
  const { advance, click, verify } = start(capture);
  expect(advance(500).behaviors?.fields?.values[0].editable).toBe(false);
  const gap = click();
  expect(gap.behaviorFault).toBeUndefined();
  expect(gap.score.activeSpanIds).toEqual(['reference']);
  expect(gap.behaviors?.fields?.values[0].editable).not.toBe(false);
  expect(gap.behaviors?.spritePosition).toBeUndefined();
  expect(gap.behaviors?.trace.some((row) => row.outcome === 'conflict')).toBe(true);
  expect(advance(700).score.activeSpanIds).toEqual(['end', 'reference']);
  verify();
});

it('does not duplicate a pinned sprite scheduled again on another channel, and exposes both authored spans on release', () => {
  const capture = fixture(
    `on spriteActivated
  puppetSprite 1, false
end`,
    `on startMovie
  puppetSprite 1, true
end`,
  );
  capture.project.spans.push({
    id: 'moved',
    spriteId: first,
    channelId: 'empty',
    firstFrame: 6,
    endFrame: 12,
  });
  const { advance, click, verify, view } = start(capture);
  expect(advance(700).score.activeSpanIds).toEqual(['start', 'reference']);
  expect(view()?.transform.xPx).toBe(10);
  const current = click();
  expect(current.score.activeSpanIds).toEqual(['end', 'reference', 'moved']);
  expect(view()?.transform.xPx).toBe(30);
  verify();
});

it('preserves the original sampled pose on a second take and keeps Score scrubbing independent', () => {
  const capture = fixture(`on spriteActivated
  set puppet of sprite to true
end`);
  const { advance, click, verify, run, pause, play, view } = start(capture);
  advance(100);
  click();
  advance(300);
  click();
  expect(view()?.transform.xPx).toBe(30);
  pause();
  run.seekPreview({ sceneId: 'scene', frame: 6 });
  expect(run.state().preview?.activeSpanIds).toEqual(['reference']);
  expect(run.state().score.activeSpanIds).toEqual(['start', 'reference']);
  run.leavePreview();
  play();
  advance(800);
  expect(view()?.transform.xPx).toBe(30);
  verify();
});

it('ignores a stale Cast release after a sprite passes its pointer event to Cast', () => {
  const capture = fixture(`on spriteEntered
  set puppet of sprite to true
end
on spritePointer
  set puppet of sprite to false
  pass
end`);
  capture.behaviorSources.push({
    id: 'cast',
    name: 'Cast',
    version: 4,
    source: `on castPointer
  set puppet of sprite to false
end`,
  });
  capture.project.castBehaviors = [
    { id: 'cast', definitionId: 'cast', enabled: true, parameters: {}, castId: 'coin' },
  ];
  const { advance, input, verify } = start(capture);
  expect(advance(800).score.activeSpanIds).toEqual(['start', 'reference']);
  const result = input({
    kind: 'stage-pointer',
    phase: 'down',
    pointerType: 'mouse',
    button: 'primary',
    x: 15,
    y: 10,
    spriteId: first,
    alt: false,
    shift: false,
    meta: false,
    ctrl: false,
  });
  expect(result.behaviorFault).toBeUndefined();
  expect(result.score.activeSpanIds).toEqual(['end', 'reference']);
  expect(
    result.behaviors?.trace.some(
      (row) => row.outcome === 'conflict' && row.event.kind === 'castPointer',
    ),
  ).toBe(true);
  verify();
});

it('preserves the final held pose for export and replay until the completed run is reset', () => {
  const { advance, run, verify } = start(
    fixture(
      `on spriteEntered
  set puppet of sprite to true
end`,
      `on movieStopped
  signal score "ended"
end`,
    ),
  );
  const result = advance(9000);
  expect(result.status).toBe('completed');
  expect(result.score.activeSpanIds).toEqual(['start', 'reference']);
  expect(result.behaviors?.puppetChannels?.[0].spanId).toBe('start');
  verify();
  run.reset();
  expect(run.state().behaviors?.puppetChannels).toBeUndefined();
});
