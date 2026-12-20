import { expect, it } from 'vitest';
import { emptyStudioProject } from '../src/studio/document';
import { projectStudioKeyframes } from '../src/studio/keyframes';
import {
  captureStudioStageFrameExport,
  projectStudioStage,
  projectStudioStageEffects,
} from '../src/studio/stage-projection';

function fixture() {
  const project = emptyStudioProject();
  delete project.stageLayerOrder;
  project.scenes = [
    { id: 'one', name: 'One', frameCount: 20 },
    { id: 'two', name: 'Two', frameCount: 20 },
  ];
  project.channels = [
    { id: 'front', name: 'Front', sceneId: 'one' },
    { id: 'back', name: 'Back', sceneId: 'one' },
    { id: 'other', name: 'Other', sceneId: 'two' },
  ];
  project.sprites = ['shared', 'background', 'untimed'].map((id) => ({
    id,
    castId: 'cast',
    name: id,
    opacity: 1,
    transform: { xPx: 0, yPx: 0, widthPx: 20, heightPx: 20, rotationRad: 0 },
  }));
  project.spans = [
    { id: 'early', channelId: 'front', spriteId: 'shared', firstFrame: 0, endFrame: 8 },
    { id: 'late', channelId: 'back', spriteId: 'shared', firstFrame: 11, endFrame: 20 },
    { id: 'opening', channelId: 'back', spriteId: 'background', firstFrame: 0, endFrame: 11 },
    { id: 'other-span', channelId: 'other', spriteId: 'shared', firstFrame: 0, endFrame: 20 },
  ];
  return project;
}

it('uses the channel of the active span and keeps the published projection intact', () => {
  const project = fixture();
  const before = structuredClone(project);
  const mask = { sceneId: 'one', hiddenChannelIds: new Set(['front']) };
  const openingPose = projectStudioKeyframes(project, { sceneId: 'one', frame: 2 });
  const laterPose = projectStudioKeyframes(project, { sceneId: 'one', frame: 12 });
  const otherPose = projectStudioKeyframes(project, { sceneId: 'two', frame: 2 });

  expect(projectStudioStage(project, undefined, mask)).toBe(project);
  expect(projectStudioStage(project, openingPose, mask).sprites.map(({ id }) => id)).toEqual([
    'background',
    'untimed',
  ]);
  expect(projectStudioStage(project, laterPose, mask).sprites.map(({ id }) => id)).toEqual([
    'shared',
    'untimed',
  ]);
  expect(
    projectStudioStage(project, otherPose, { ...mask, sceneId: 'two' }).sprites.map(({ id }) => id),
  ).toEqual(['shared', 'untimed']);
  expect(projectStudioStage(project, openingPose)).toBe(project);
  expect(project).toEqual(before);
});

it('isolates the solo channel even if it is hidden and restores the hidden mask when cleared', () => {
  const project = fixture();
  const mask = { sceneId: 'one', hiddenChannelIds: new Set(['front']) };
  const pose = projectStudioKeyframes(project, { sceneId: 'one', frame: 2 });
  const solo = { ...mask, soloChannelId: 'front' };

  expect(projectStudioStage(project, undefined, solo).sprites.map(({ id }) => id)).toEqual([
    'shared',
  ]);
  expect(projectStudioStage(project, pose, solo).sprites.map(({ id }) => id)).toEqual(['shared']);
  expect(projectStudioStage(project, pose, mask).sprites.map(({ id }) => id)).toEqual([
    'background',
    'untimed',
  ]);
  expect(
    projectStudioStage(project, pose, { ...mask, soloChannelId: 'removed' }).sprites.map(
      ({ id }) => id,
    ),
  ).toEqual(['background', 'untimed']);
});

it('orders active sprites by their current Score channel and preserves untimed layer slots', () => {
  const project = fixture();
  project.stageLayerOrder = 'score';
  const [shared, background, untimed] = project.sprites;
  project.sprites = [shared, untimed, background, { ...shared, id: 'foreign' }];
  const [front, back, other] = project.channels;
  project.channels = [
    back,
    other,
    front,
    { id: 'other-front', name: 'Other front', sceneId: 'two' },
    { id: 'other-only', name: 'Other only', sceneId: 'two' },
  ];
  project.spans.push(
    {
      id: 'later-background',
      channelId: 'front',
      spriteId: 'background',
      firstFrame: 11,
      endFrame: 20,
    },
    {
      id: 'other-background',
      channelId: 'other-front',
      spriteId: 'background',
      firstFrame: 0,
      endFrame: 20,
    },
    {
      id: 'foreign-span',
      channelId: 'other-only',
      spriteId: 'foreign',
      firstFrame: 0,
      endFrame: 20,
    },
  );
  const before = structuredClone(project);
  const opening = { sceneId: 'one', frame: 2 };
  const later = { sceneId: 'one', frame: 12 };
  const otherScene = { sceneId: 'two', frame: 2 };
  const openingPose = projectStudioKeyframes(project, opening, false);
  const ids = (stage: typeof project) => stage.sprites.map(({ id }) => id);
  const openingOrder = ['background', 'untimed', 'shared'];

  expect(ids(projectStudioStage(project, openingPose))).toEqual(openingOrder);
  expect(ids(projectStudioStage(project, projectStudioKeyframes(project, later)))).toEqual([
    'shared',
    'untimed',
    'background',
  ]);
  expect(projectStudioStage(project, projectStudioKeyframes(project, otherScene))).toBe(project);
  expect(ids(projectStudioStage(project, undefined, undefined, opening))).toEqual(openingOrder);
  expect(ids(projectStudioStage(project, undefined, undefined, otherScene))).toContain('foreign');
  const mask = { sceneId: 'one', hiddenChannelIds: new Set(['back']) };
  expect(ids(projectStudioStage(project, openingPose, mask))).toEqual(['untimed', 'shared']);
  expect(ids(projectStudioStage(project, openingPose, { ...mask, soloChannelId: 'back' }))).toEqual(
    ['background'],
  );

  const capture = captureStudioStageFrameExport(project, {
    frame: { widthPx: 20, heightPx: 20, background: '#ffffff' },
    chart: { diagramName: 'Layer order', nodeTitles: new Map() },
    animation: openingPose,
    effects: projectStudioStageEffects(project, { position: opening, preview: true }),
  });
  expect(ids(capture.project)).toEqual(openingOrder);
  expect(project).toEqual(before);
  const legacy = { ...project };
  delete legacy.stageLayerOrder;
  const savedOrder = ['shared', 'untimed', 'background'];
  expect(ids(projectStudioStage(legacy, openingPose))).toEqual(savedOrder);
  expect(ids(projectStudioStage({ ...legacy, stageLayerOrder: 'sprite' }, openingPose))).toEqual(
    savedOrder,
  );
});
it('shows only this scene and untimed artwork before scrubbing and in the stopped export', () => {
  const project = fixture();
  project.scenes.push({ id: 'empty', name: 'Empty', frameCount: 1 });
  const second = { sceneId: 'two', frame: 0 };
  project.spans.find((span) => span.id === 'other-span')!.firstFrame = 10;
  const ids = (stage: typeof project) => stage.sprites.map(({ id }) => id);
  for (const stageLayerOrder of ['score', 'sprite'] as const) {
    project.stageLayerOrder = stageLayerOrder;
    expect(
      ids(projectStudioStage(project, undefined, undefined, { sceneId: 'empty', frame: 0 })),
    ).toEqual(['untimed']);
    expect(ids(projectStudioStage(project, undefined, undefined, second))).toEqual([
      'shared',
      'untimed',
    ]);
    expect(
      ids(
        projectStudioStage(
          project,
          undefined,
          { sceneId: 'two', hiddenChannelIds: new Set(['other']) },
          second,
        ),
      ),
    ).toEqual(['untimed']);
    expect(ids(projectStudioStage(project, projectStudioKeyframes(project, second)))).toEqual([
      'untimed',
    ]);
    expect(
      ids(projectStudioStage(project, undefined, undefined, { sceneId: 'one', frame: 0 })),
    ).toContain('background');
    const capture = captureStudioStageFrameExport(project, {
      frame: { widthPx: 20, heightPx: 20, background: '#ffffff' },
      chart: { diagramName: 'Second scene', nodeTitles: new Map() },
      layerPosition: second,
      effects: projectStudioStageEffects(project, { preview: false }),
    });
    expect(ids(capture.project)).toEqual(['shared', 'untimed']);
  }
  expect(ids(project)).toEqual(['shared', 'background', 'untimed']);
});
