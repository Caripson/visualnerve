import { expect, it } from 'vitest';
import { emptyStudioProject } from '../src/studio/document';
import { projectStudioKeyframes } from '../src/studio/keyframes';
import { projectStudioStage } from '../src/studio/stage-projection';

function fixture() {
  const project = emptyStudioProject();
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
