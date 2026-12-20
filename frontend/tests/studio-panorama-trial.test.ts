import { expect, it } from 'vitest';
import { blankGraph } from '../src/model/types';
import { studioBehaviorTrialCommand } from '../src/storage/studio-behavior-trial-command';
import { studioPanoramaEvents } from '../src/behaviors/language-contract';
import {
  defaultStudioBehaviorTrialEvent,
  evaluateStudioBehaviorTrial,
  studioBehaviorEventScope,
  studioBehaviorTraceTrialSeed,
} from '../src/studio/behavior-diagnostics';
import { panoramaSample } from '../src/studio/behavior-panorama';
import { panoramaTrialProject as tour } from './studio-panorama-trial-fixture';

it.each(studioPanoramaEvents)('accepts a complete %s event in the matching trial scope', (kind) => {
  const event = {
    ...defaultStudioBehaviorTrialEvent(kind),
    pan: -175.375,
    tilt: 16.5,
    fieldOfView: 70.25,
  };
  const scope = studioBehaviorEventScope(kind);
  const source = {
    source: 'on ' + kind + '\n  set pan of sprite event.spriteId to event.pan\nend',
    version: 4,
  };
  expect(evaluateStudioBehaviorTrial({ project: tour(), scope, event, source })).toMatchObject({
    ok: true,
    event,
    effects: [{ kind: 'setPan', spriteId: 'test-sprite', value: -175.375 }],
  });
});

it('rejects invalid IDs, camera values and wrong event fields at the input boundary', () => {
  const event = defaultStudioBehaviorTrialEvent('hotspotClick');
  const trial = (override: object) =>
    evaluateStudioBehaviorTrial({
      project: tour(),
      scope: 'movie',
      event: { ...event, ...override },
      source: { source: 'on hotspotClick\n  cancelNavigation\nend', version: 4 },
    });
  expect(trial({})).toMatchObject({ ok: true, effects: [{ kind: 'cancelNavigation' }] });
  for (const [key, value] of Object.entries({
    spriteId: '',
    castId: '',
    targetNodeId: 0,
    panoramaNode: 1.75,
    hotspotId: 0,
    pan: 180.1,
    tilt: -91,
    fieldOfView: 19.99,
    channel: 1,
  })) {
    expect(trial({ [key]: value })).toMatchObject({ ok: false, path: 'event.' + key });
  }
  expect(trial({ kind: 'nodeEnter', hotspotId: 1 })).toMatchObject({
    ok: false,
    path: 'event.hotspotId',
  });
  expect(trial({ kind: 'nodeExit', hotspotId: 0 })).toMatchObject({ ok: false, stage: 'handler' });
  expect(trial({ targetNodeId: 2147483648 })).toMatchObject({
    ok: false,
    path: 'event.targetNodeId',
  });
});

it('checks reached hotspot commands on the destination view without mutating the Cast', () => {
  const project = tour();
  const spriteId = crypto.randomUUID();
  project.sprites[0].id = spriteId;
  const saved = structuredClone(project);
  const trial = (id: number) =>
    evaluateStudioBehaviorTrial({
      project,
      scope: 'movie',
      event: defaultStudioBehaviorTrialEvent('movieStarted'),
      parameters: { tour: spriteId },
      source: {
        version: 4,
        source: `parameter tour as text
on startMovie
  set panoramaNode of sprite tour to 2
  enableHotspot sprite tour ${id} false
end`,
      },
    });
  expect(trial(2)).toMatchObject({
    ok: true,
    effects: [
      { kind: 'setPanoramaNode', value: 2 },
      { kind: 'enableHotspot', hotspotId: 2, enabled: false },
    ],
  });
  expect(trial(1)).toMatchObject({ ok: false, stage: 'evaluate', diagnostic: { line: 4 } });
  expect(project).toEqual(saved);
});

it('uses the supplied event camera for a fresh trial and preserves a captured camera and Stage quad', () => {
  const project = tour();
  const options = {
    project,
    scope: 'movie',
    event: {
      ...defaultStudioBehaviorTrialEvent('hotspotClick'),
      pan: 15.5,
      tilt: -2,
      fieldOfView: 90,
    },
    source: {
      version: 4,
      source: `property hit as number = 0
property area as rect = rect(0,0,0,0)
on hotspotClick
  set hit to ptToHotSpotID(event.spriteId,point(860,240))
  set area to getHotSpotRect(event.spriteId,1)
  set pan of sprite event.spriteId to pan(event.spriteId)
  set tilt of sprite event.spriteId to tilt(event.spriteId)
  set fieldOfView of sprite event.spriteId to fieldOfView(event.spriteId)
  set panoramaNode of sprite event.spriteId to panoramaNode(event.spriteId)
end`,
    },
  } as const;
  expect(evaluateStudioBehaviorTrial(options)).toMatchObject({
    ok: true,
    properties: { hit: 0 },
    effects: [{ value: 15.5 }, { value: -2 }, { value: 90 }, { value: 1 }],
  });
  const sample = panoramaSample(project, 'test-sprite')!;
  sample.stageQuad = [540, 60, 1180, 60, 1180, 420, 540, 420];
  const replay = () => evaluateStudioBehaviorTrial({ ...options, panoramaSamples: [sample] });
  expect(replay()).toMatchObject({
    ok: true,
    properties: { hit: 1 },
    effects: [{ value: 0 }, { value: 0 }, { value: 60 }, { value: 1 }],
  });
  sample.disabledHotspots = [1];
  expect(replay()).toMatchObject({ ok: true, properties: { hit: 0 } });
  expect(evaluateStudioBehaviorTrial({ ...options, panoramaSamples: [] })).toMatchObject({
    ok: false,
    stage: 'evaluate',
  });
});

it('reconstructs the sampled camera through a trace seed and rejects a caller-supplied snapshot', () => {
  const project = tour();
  const event = defaultStudioBehaviorTrialEvent('hotspotClick');
  const source = {
    id: 'tour',
    name: 'Islands',
    version: 4,
    source: `on hotspotClick
  if event.targetNodeId == 2 then
    cancelNavigation
    set fieldOfView of sprite event.spriteId to 40
    enableHotspot sprite event.spriteId event.hotspotId false
    set tilt of sprite event.spriteId to tilt(event.spriteId)
  end if
end`,
  };
  const sample = panoramaSample(project, 'test-sprite')!;
  sample.tilt = -12.25;
  const seed = studioBehaviorTraceTrialSeed(
    {
      event,
      instanceId: 'movie',
      definitionId: source.id,
      name: source.name,
      line: 1,
      column: 1,
      outcome: 'handled',
      panoramaSamples: [sample],
    },
    source,
    7,
    {},
    [source],
    project,
  );
  expect(evaluateStudioBehaviorTrial(seed)).toMatchObject({
    ok: true,
    effects: [
      { kind: 'cancelNavigation' },
      { kind: 'setFieldOfView', value: 40 },
      { kind: 'enableHotspot', hotspotId: 1, enabled: false },
      { kind: 'setTilt', value: -12.25 },
    ],
  });
  expect(sample.disabledHotspots).toEqual([]);
  const forged = {
    source: { kind: 'captured', runId: crypto.randomUUID(), snapshotId: 2, traceIndex: 0 },
    panoramaSamples: [{ ...sample, tilt: 1 }],
  };
  expect(() => studioBehaviorTrialCommand(blankGraph('Islands'), forged, () => undefined)).toThrow(
    'Supply a valid trial object.',
  );
});
