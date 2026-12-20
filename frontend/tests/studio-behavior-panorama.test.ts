import { expect, it } from 'vitest';
import { createEmptySimulationModel } from '../src/simulation/starter';
import { StudioReplayHistory } from '../src/simulation/studio-replay';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import { panoramaTrialProject } from './studio-panorama-trial-fixture';
import { StudioBehaviorRuntime, type StudioBehaviorSource } from '../src/studio/behavior-runtime';
import { panoramaReader, panoramaSample } from '../src/studio/behavior-panorama';
import {
  emptyStudioProject,
  type StudioPanorama,
  type StudioMovieBehaviorInstance,
} from '../src/studio/document';
import { StudioScoreRuntime } from '../src/studio/score-runtime';

const spriteId = '1fba8323-64b3-4f4e-9b76-510092bee325';
const twin = '4c230a53-db37-47a2-887c-c4a848f38cdc';
const tour: StudioPanorama = {
  kind: 'panorama',
  startNodeId: 1,
  widthPx: 200,
  heightPx: 100,
  nodes: [
    {
      id: 1,
      name: 'Lobby',
      assetId: 'entry',
      pan: 0,
      tilt: 0,
      fieldOfView: 90,
      hotspots: [
        { id: 3, name: 'Door', pan: 0, tilt: 0, width: 20, height: 10, targetNodeId: 2 },
        {
          id: 4,
          name: 'Gate',
          pan: -20,
          tilt: 0,
          width: 10,
          height: 10,
          targetNodeId: 2,
          disabled: true,
        },
        { id: 5, name: 'Behind', pan: 180, tilt: 0, width: 4, height: 4, targetNodeId: 2 },
      ],
    },
    {
      id: 2,
      name: 'Terrace',
      assetId: 'outside',
      pan: 15,
      tilt: 10,
      fieldOfView: 75,
      hotspots: [
        { id: 7, name: 'Return', pan: 15, tilt: 10, width: 20, height: 10, targetNodeId: 1 },
      ],
    },
  ],
};

function fixture(movie?: string, sprite?: string) {
  const project = emptyStudioProject();
  project.scenes = [{ id: 'scene', name: 'Stage', frameCount: 6 }];
  project.channels = [{ id: 'channel', sceneId: 'scene', name: 'Tour' }];
  project.cast = [{ id: 'tour', name: 'Museum', content: structuredClone(tour) }];
  project.sprites = [spriteId, twin].map((id, i) => ({
    id,
    castId: 'tour',
    name: 'View ' + i,
    opacity: 1,
    transform: { xPx: 40, yPx: 60, widthPx: 200, heightPx: 100, rotationRad: i ? Math.PI / 2 : 0 },
    ...(!i && { bodyId: 'body' }),
  }));
  project.spans = [0, 2].map((firstFrame) => ({
    id: 'span' + firstFrame,
    channelId: 'channel',
    spriteId,
    firstFrame,
    endFrame: firstFrame + 1,
  }));
  const sources: StudioBehaviorSource[] = [];
  for (const [scope, source] of [
    ['movie', movie],
    ['sprite', sprite],
  ] as const) {
    if (!source) continue;
    const binding: StudioMovieBehaviorInstance = {
      id: scope + '-binding',
      definitionId: scope,
      enabled: true,
      parameters: source.startsWith('parameter target') ? { target: spriteId } : {},
    };
    if (scope === 'movie') project.movieBehaviors = [binding];
    else project.behaviorInstances = [{ ...binding, spriteId }];
    sources.push({ id: scope, name: 'Camera ' + scope, version: 4, source });
  }
  const runtime = new StudioBehaviorRuntime(project, sources);
  const score = new StudioScoreRuntime(project, {
    puppets: runtime.puppets,
    onArrival: (arrival, depth) => runtime.arrive(arrival, depth),
  });
  const initial = runtime.snapshot(0, score.snapshot());
  const start = score.step(0);
  function hit(action: 'hover' | 'click', hotspotId = 3, nodeId = 1, tick = 5) {
    return runtime.panoramaInput(
      { kind: 'stage-panorama', action, spriteId, nodeId, hotspotId },
      tick,
      score.snapshot(),
    );
  }
  const view = (nodeId: number, pan: number) =>
    runtime.panoramaInput(
      { kind: 'stage-panorama', spriteId, nodeId, action: 'view', pan, tilt: 0, fieldOfView: 70 },
      10,
      score.snapshot(),
    );
  const camera = () => runtime.snapshot().panoramas?.find((c) => c.spriteId === spriteId);
  const handlers = () => runtime.snapshot().trace.filter((row) => row.outcome === 'handled');
  return { project, initial, runtime, start, score, camera, hit, view, handlers };
}

it('keeps the active view and link state separate per placement and resets across Score spans', () => {
  const { project, runtime, initial, score, camera, hit, view } = fixture();
  expect(initial.panoramas).toMatchObject([
    { spriteId, nodeId: 1, hotspotId: 0, disabledHotspots: [4] },
    { spriteId: twin, nodeId: 1 },
  ]);
  hit('click', 4);
  hit('click', 5);
  hit('click', 99);
  expect(camera()?.nodeId).toBe(1);
  hit('hover');
  expect(camera()?.hotspotId).toBe(3);
  view(1, 180);
  expect(camera()).toMatchObject({ pan: 180, hotspotId: 0 });
  hit('click');
  expect(camera()?.nodeId).toBe(1);
  view(1, 0);
  hit('click');
  expect(camera()).toMatchObject({
    nodeId: 2,
    pan: 15,
    tilt: 10,
    fieldOfView: 75,
    disabledHotspots: [],
  });
  view(1, 40);
  expect(camera()?.pan).toBe(15);
  expect(runtime.snapshot().panoramas?.[1]).toEqual(initial.panoramas?.[1]);
  camera()!.disabledHotspots.push(7);
  expect(camera()?.disabledHotspots).toEqual([]);
  score.step(100);
  expect(runtime.canNavigatePanorama(spriteId)).toBe(false);
  expect(camera()).toBeUndefined();
  expect(hit('click', 7, 2, 110)).toEqual({ scoreIntents: [] });
  score.step(200);
  expect(camera()).toEqual(initial.panoramas?.[0]);
  runtime.bodyRemoved('body');
  expect(camera()).toBeUndefined();
  expect(project.cast[0].content).toEqual(tour);
});

it('routes link events in order, captures Stage samples and forwards ordered Score commands', () => {
  const { camera, hit, handlers, start } = fixture(
    `on hotspotClick
  signal score "movie"
end
on nodeExit
  signal score "exit"
end
on hotspotExit
  signal score "leave"
end
on nodeEnter
  signal score "enter"
end`,
    `on spriteHotspotEnter
  signal score "hover"
end
on spriteHotspotClick
  signal score "sprite"
  pass
end`,
  );
  expect(start.snapshot.fault).toBeUndefined();
  expect(hit('hover')).toEqual({ scoreIntents: [{ kind: 'signal', signal: 'hover' }] });
  expect(hit('hover')).toEqual({ scoreIntents: [] });
  expect(hit('click')).toEqual({
    scoreIntents: ['sprite', 'movie', 'exit', 'leave', 'enter'].map((signal) => ({
      kind: 'signal',
      signal,
    })),
  });
  expect(camera()?.nodeId).toBe(2);
  expect(handlers().map((row) => row.event.kind)).toEqual([
    'nodeEnter',
    'nodeEnter',
    'spriteHotspotEnter',
    'spriteHotspotClick',
    'hotspotClick',
    'nodeExit',
    'hotspotExit',
    'nodeEnter',
  ]);
  expect(handlers()[3]).toMatchObject({
    event: {
      kind: 'spriteHotspotClick',
      castId: 'tour',
      spriteId,
      panoramaNode: 1,
      hotspotId: 3,
      targetNodeId: 2,
      bodyId: 'body',
      spanId: 'span0',
      pan: 0,
      tilt: 0,
      fieldOfView: 90,
    },
    panoramaSamples: [
      { spriteId, nodeId: 1, hotspotId: 3, stageQuad: [40, 60, 240, 60, 240, 160, 40, 160] },
    ],
  });
  expect(handlers().at(-1)?.event).toMatchObject({
    kind: 'nodeEnter',
    hotspotId: 0,
    panoramaNode: 2,
    targetNodeId: 2,
    pan: 15,
    tilt: 10,
    fieldOfView: 75,
  });
});

it.each(['spriteHotspotClick', 'spriteNodeExit'])('lets %s veto the automatic link', (kind) => {
  const { camera, hit } = fixture(undefined, 'on ' + kind + '\n  cancelNavigation\nend');
  hit('hover');
  expect(hit('click')).toEqual({ scoreIntents: [] });
  expect(camera()).toMatchObject({ nodeId: 1, hotspotId: 3 });
});

it('runs camera setters, tracks hidden node overrides, and retires them with the span', () => {
  const { camera, score, hit, runtime, start } = fixture(`parameter target as text
on startMovie
  set pan of sprite target to 1.5
  set tilt of sprite target to -1
  set fieldOfView of sprite target to 85
  enableHotspot sprite target 4 true
end`);
  expect(start.snapshot.fault).toBeUndefined();
  expect(camera()).toMatchObject({ pan: 1.5, tilt: -1, fieldOfView: 85, disabledHotspots: [] });
  hit('click', 4);
  expect(camera()?.nodeId).toBe(2);
  expect(runtime.panoramaReplay()).toEqual([
    { spriteId, overrides: [{ nodeId: 1, disabledHotspots: [] }] },
  ]);
  hit('click', 7, 2);
  expect(camera()).toMatchObject({ nodeId: 1, pan: 0, disabledHotspots: [] });
  expect(runtime.snapshot().panoramas?.[1].disabledHotspots).toEqual([4]);
  score.step(100);
  expect(runtime.panoramaReplay()).toBeUndefined();
  score.step(200);
  expect(camera()?.disabledHotspots).toEqual([4]);
});

it('projects hotspot points and integer rectangles into rotated Stage coordinates', () => {
  const { project } = fixture();
  const read = panoramaReader(project);
  expect(read('ptToHotSpotID', twin, { x: 140, y: 110 })).toBe(3);
  expect(read('ptToHotSpotID', twin, { x: 148, y: 110 })).toBe(0);
  expect(read('ptToHotSpotID', twin, { x: 140, y: 118 })).toBe(3);
  expect(read('getHotSpotRect', twin, 3)).toEqual({ left: 136, top: 101, right: 144, bottom: 119 });
  expect(read('getHotSpotRect', twin, 5)).toEqual({ left: 0, top: 0, right: 0, bottom: 0 });
  const sample = panoramaSample(project, twin, {
    nodeId: 2,
    pan: 15,
    tilt: 10,
    fieldOfView: 75,
    hotspotId: 7,
  });
  expect(panoramaReader(project, () => sample)('ptToHotSpotID', twin, { x: 140, y: 110 })).toBe(7);
});

it('reads camera values at handler entry and keeps a stable sample for a later trial', () => {
  const { hit, view, handlers, camera, project } = fixture(
    undefined,
    `on spriteHotspotClick
  local link as number = ptToHotSpotID(event.spriteId, point(140,110))
  local box as rect = getHotSpotRect(event.spriteId, event.hotspotId)
  if link == event.hotspotId and panoramaNode(event.spriteId) == event.panoramaNode then
    if pan(event.spriteId) == event.pan and tilt(event.spriteId) == event.tilt and fieldOfView(event.spriteId) == event.fieldOfView then
      signal score "matched"
    end if
  end if
end`,
  );
  view(1, 2.25);
  expect(hit('click')).toEqual({ scoreIntents: [{ kind: 'signal', signal: 'matched' }] });
  expect(camera()?.nodeId).toBe(2);
  const samples = handlers()[0].panoramaSamples;
  expect(samples).toHaveLength(1);
  expect(samples?.[0]).toMatchObject({ nodeId: 1, pan: 2.25, fieldOfView: 70 });
  const read = panoramaReader(project, (id) => samples?.find((s) => s.spriteId === id));
  expect(read('ptToHotSpotID', spriteId, { x: 140, y: 110 })).toBe(3);
  expect(read('pan', spriteId)).toBe(2.25);
});

it('applies scripted navigation once and resolves further settings on the new node', () => {
  const { hit, camera, handlers } = fixture(
    undefined,
    `property visits as number = 0
on spriteHotspotClick
  set visits to visits + 1
  set panoramaNode of sprite event.spriteId to event.targetNodeId
  enableHotspot sprite event.spriteId 7 false
end
on spriteNodeEnter
  if visits == 1 then
    set pan of sprite event.spriteId to 30.5
  end if
end`,
  );
  expect(hit('click')).toEqual({ scoreIntents: [] });
  expect(camera()).toMatchObject({ nodeId: 2, pan: 30.5, disabledHotspots: [7] });
  expect(handlers().map((row) => row.event.kind)).toEqual([
    'spriteNodeEnter',
    'spriteHotspotClick',
    'spriteNodeEnter',
  ]);
});

it('delivers an exit immediately when a handler disables the hovered hotspot', () => {
  const { camera, hit, handlers } = fixture(
    undefined,
    `on spriteHotspotEnter
  enableHotspot sprite event.spriteId event.hotspotId false
end
on spriteHotspotExit
  signal score "left"
end`,
  );
  expect(hit('hover')).toEqual({ scoreIntents: [{ kind: 'signal', signal: 'left' }] });
  expect(camera()).toMatchObject({ hotspotId: 0, disabledHotspots: [3, 4] });
  hit('click');
  expect(camera()?.nodeId).toBe(1);
  expect(handlers().map((row) => row.event.kind)).toEqual([
    'spriteHotspotEnter',
    'spriteHotspotExit',
  ]);
});

it('rejects invalid destinations at the command and discards pending score actions', () => {
  const { camera, hit } = fixture(
    undefined,
    `on spriteHotspotClick
  signal score "pending"
  set panoramaNode of sprite event.spriteId to event.targetNodeId + 10
end`,
  );
  expect(hit('click')).toMatchObject({
    scoreIntents: [],
    fault: { line: 3, message: expect.stringContaining('Panorama view is missing') },
  });
  expect(camera()?.nodeId).toBe(1);
});

it('bounds recursive node handlers with an attributed script fault', () => {
  const { hit } = fixture(
    undefined,
    `property cycling as boolean = false
on spriteHotspotClick
  set cycling to true
end
on spriteNodeEnter
  if cycling then
    set panoramaNode of sprite event.spriteId to 3 - event.panoramaNode
  end if
end`,
  );
  expect(hit('click')).toMatchObject({
    scoreIntents: [],
    fault: { line: 7, message: expect.stringContaining('depth limit') },
  });
});

it('does not reapply a queued camera write or pass a stale click after returning a puppet to Score', () => {
  const { score, hit, camera, handlers } = fixture(
    `on hotspotClick
  signal score "stale"
end`,
    `on spriteEntered
  puppetSprite 1, true
end
on spriteNodeEnter
  signal score "opened"
end
on spriteHotspotClick
  set pan of sprite event.spriteId to 42
  puppetSprite 1, false
  pass
end`,
  );
  score.step(100);
  score.step(200);
  expect(hit('click', 3, 1, 210)).toEqual({ scoreIntents: [{ kind: 'signal', signal: 'opened' }] });
  expect(camera()).toMatchObject({ nodeId: 1, pan: 0 });
  expect(handlers().at(-1)?.event).toMatchObject({ kind: 'spriteNodeEnter', spanId: 'span2' });
});

it('treats a stopEvent as a propagation choice and keeps the automatic link', () => {
  const { hit, camera } = fixture(
    `on hotspotClick
  cancelNavigation
end`,
    `on spriteHotspotClick
  stopEvent
end`,
  );
  expect(hit('click')).toEqual({ scoreIntents: [] });
  expect(camera()?.nodeId).toBe(2);
});

it('returns empty geometry for a panorama turned edge-on', () => {
  const { project } = fixture();
  project.sprites[0].transform.skewDeg = 90;
  const read = panoramaReader(project);
  expect(read('ptToHotSpotID', spriteId, { x: 140, y: 110 })).toBe(0);
  expect(read('getHotSpotRect', spriteId, 3)).toEqual({ left: 0, top: 0, right: 0, bottom: 0 });
});

it('replays a stale buffered click and remembers disabled links on a node which is no longer visible', () => {
  const project = panoramaTrialProject();
  project.scenes = [{ id: 'scene', name: 'Tour', frameCount: 30 }];
  const { id: spriteId } = project.sprites[0];
  const { content } = project.cast[0];
  if (content.kind !== 'panorama') throw new Error('Tour fixture missing.');
  // Both nodes have a link numbered 2. Turning it off in one must leave the
  // other active, and queued clicks must keep their original node identity.
  const [entry] = content.nodes;
  entry.hotspots.push({ ...entry.hotspots[0], id: 2, pan: 18 });
  project.behaviorInstances = [
    { id: 'binding', spriteId, definitionId: 'route', enabled: true, parameters: {} },
  ];
  const source = `on spriteHotspotClick
  if event.panoramaNode == 1 then
    enableHotspot sprite event.spriteId 2 false
  end if
end`;
  const run = new StudioWorkerRun({
    model: createEmptySimulationModel(),
    project,
    behaviorSources: [{ id: 'route', version: 4, name: 'Route', source }],
    options: { durationSeconds: 1, seed: 1, runId: 'tour' },
  });
  const click = (nodeId: number, hotspotId: number) =>
    ({ kind: 'stage-panorama', action: 'click', nodeId, hotspotId, spriteId }) as const;
  const history = new StudioReplayHistory();
  history.apply(run, { kind: 'studio-play' });
  run.advance(0);
  history.apply(run, { kind: 'studio-input', intent: click(1, 1) });
  history.apply(run, { kind: 'studio-input', intent: click(1, 2) });
  run.advance(1);
  expect(run.state().behaviorFault).toBeUndefined();
  expect(run.state().behaviors?.panoramas).toMatchObject([
    { spriteId, nodeId: 2, disabledHotspots: [] },
  ]);
  history.apply(run, { kind: 'studio-pause' });
  const replay = history.prepare(run);
  let verified = false;
  for (let i = 0; i < 100 && !verified; i++) verified = replay.advance();
  expect(verified).toBe(true);
  expect(replay.verification.inputCount).toBe(2);
  expect(replay.candidate.replayProjection()).toEqual(run.replayProjection());
  const restored = replay.candidate;
  restored.play();
  restored.input(click(2, 2));
  restored.advance(restored.tick + 1);
  expect(restored.state().behaviors?.panoramas).toMatchObject([
    { spriteId, nodeId: 1, disabledHotspots: [2] },
  ]);
});
