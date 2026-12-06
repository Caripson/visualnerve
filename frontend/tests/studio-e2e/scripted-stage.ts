import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';
import type { BehaviorDefinition } from '../../src/behaviors/document';
import { blankGraph } from '../../src/model/types';
import { emptyStudioProject, type StudioEnvelope } from '../../src/studio/document';
import { createStudioPhysicsExample } from '../../src/studio/physics-examples';
import { authored, openWorkspace } from './fixtures';

export const title = 'Stage sprite activation';
export const actor = 'Open details artwork';
export const futureActor = 'Later artwork';
export const offstageActor = 'Outside the frame';
export const decorative = 'Decorative artwork';

export function queueWithBouncingBall() {
  const envelope: StudioEnvelope = JSON.parse(
    readFileSync(new URL('../fixtures/studio/queue-score.json', import.meta.url), 'utf8'),
  );
  const bounce = createStudioPhysicsExample('bounce');
  const { graph } = envelope;
  graph.diagram.name = title;
  graph.diagram.settings.studio = bounce.diagram.settings.studio;
  graph.diagram.settings.behaviors = bounce.diagram.settings.behaviors;
  graph.simulation!.defaults = { seed: 42, durationSeconds: 3 };

  const project = authored(envelope);
  const legend = project.sprites.find(({ name }) => name === 'Bouncing ball')!;
  const legendSpan = project.spans.find(({ spriteId }) => spriteId === legend.id)!;
  project.tracks = [
    {
      id: randomUUID(),
      spanId: legendSpan.id,
      property: 'opacity',
      keyframes: [
        { id: randomUUID(), frame: 0, value: 0.8 },
        { id: randomUUID(), frame: 30, value: 0.55 },
      ],
    },
  ];
  return {
    envelope,
    definition: bounce.diagram.settings.behaviors!.definitions[0],
    spriteId: project.behaviorInstances![0].spriteId,
    legendId: legend.id,
  };
}

export function scriptedStageFixture() {
  const graph = blankGraph(title);
  const project = emptyStudioProject();
  const sceneId = randomUUID();
  const channelId = randomUUID();
  const markerId = randomUUID();
  const definitionId = randomUUID();
  const definition = {
    id: definitionId,
    name: 'Open details when activated',
    version: 4,
    source: `parameter target as text
property calls as number = 0
on spriteActivated
  set calls to calls + 1
  if event.input == "pointer" then
    set opacity of sprite to 30 + calls
  end if
  if event.input == "touch" then
    set opacity of sprite to 60 + calls
  end if
  if event.input == "keyboard" then
    set opacity of sprite to 80 + calls
  end if
  if event.input == "api" then
    set opacity of sprite to 90 + calls
  end if
  go to marker target
end`,
  };
  const sprite = (name: string, xPx: number, yPx: number, fill: string) => {
    const id = randomUUID();
    const castId = randomUUID();
    project.cast.push({
      id: castId,
      name,
      content: { kind: 'shape', shape: 'rectangle', style: { fill } },
    });
    project.sprites.push({
      id,
      castId,
      name,
      opacity: 1,
      transform: { xPx, yPx, widthPx: 92, heightPx: 50, rotationRad: 0 },
    });
    return id;
  };
  const spriteId = sprite(actor, 15, 20, '#224499');
  const futureId = sprite(futureActor, 125, 20, '#885533');
  const offstageId = sprite(offstageActor, 330, 20, '#4e264a');
  const decorativeId = sprite(decorative, 15, 95, '#23644d');
  project.stageFrame = { widthPx: 300, heightPx: 170, background: '#ffffff' };
  project.scenes.push({ id: sceneId, name: 'Activate a sprite', frameCount: 900 });
  project.channels.push({ id: channelId, sceneId, name: 'Audience artwork' });
  project.spans.push({
    id: randomUUID(),
    spriteId: futureId,
    channelId,
    firstFrame: 30,
    endFrame: 90,
  });
  project.markers = [{ id: markerId, name: 'Details', sceneId, frame: 30 }];
  project.cues = [
    { id: randomUUID(), sceneId, frame: 0, action: { kind: 'wait', signal: 'opening' } },
    { id: randomUUID(), sceneId, frame: 30, action: { kind: 'wait', signal: 'detail' } },
  ];
  project.behaviorInstances = [spriteId, futureId, offstageId].map((id) => ({
    id: randomUUID(),
    spriteId: id,
    definitionId,
    enabled: true,
    parameters: { target: markerId },
  }));
  graph.diagram.settings.behaviors = { definitions: [definition], bindings: [] };
  graph.diagram.settings.studio = project;
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  return {
    envelope,
    definition,
    binding: project.behaviorInstances[0],
    sceneId,
    markerId,
    spriteId,
    offstageId,
    futureId,
    decorativeId,
  };
}

export function highlightedStageFixture() {
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  const project = authored(fixture.envelope);
  const color = '#eb2386';
  const durationTicks = 18000;
  const definition = {
    ...fixture.definition,
    name: 'Highlight the artwork',
    source: `on spriteActivated\n  highlight sprite with "${color}" for ${durationTicks} ticks\nend`,
  };
  const binding = { ...fixture.binding, parameters: {} };
  graph.diagram.settings.behaviors = { definitions: [definition], bindings: [] };
  project.behaviorInstances = [binding];
  const sprite = project.sprites.find(({ id }) => id === fixture.spriteId)!;
  sprite.opacity = 0.8;
  project.sprites = [sprite];
  const spanId = randomUUID();
  const channelId = project.channels[0].id;
  project.spans = [{ id: spanId, spriteId: sprite.id, channelId, firstFrame: 0, endFrame: 900 }];
  const trackId = randomUUID();
  project.tracks = [
    {
      id: trackId,
      spanId,
      property: 'opacity',
      keyframes: [{ id: randomUUID(), frame: 0, value: 0.62 }],
    },
  ];
  project.cues = [project.cues![0]];
  const bodyId = randomUUID();
  project.physics = { id: randomUUID(), pixelsPerMetre: 10, gravityMps2: 0 };
  project.bodies = [
    {
      id: bodyId,
      type: 'kinematic',
      pose: { xM: 0, yM: 0, rotationRad: 0 },
      velocity: { xMps: 0, yMps: 0, angularRadps: 0 },
      collider: { id: randomUUID(), kind: 'rectangle', widthM: 1, heightM: 1 },
      friction: 0,
      restitution: 0,
    },
  ];
  const fill = '#337755';
  const fillBindingId = randomUUID();
  project.propertyBindings = [
    {
      id: fillBindingId,
      spriteId: sprite.id,
      source: { kind: 'body', bodyId, metric: 'xM' },
      min: 0,
      max: 1,
      target: { kind: 'color', from: fill, to: '#71a539' },
    },
  ];
  return {
    ...fixture,
    binding,
    definition,
    spanId,
    color,
    durationTicks,
    fill,
    fillBindingId,
    trackId,
  };
}

export async function openScriptedStage(
  page: Page,
  fixture: Pick<ReturnType<typeof scriptedStageFixture>, 'envelope'>,
) {
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'sprite-activation.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(fixture.envelope)),
  });
  await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible();
  return password;
}

export async function approveScriptedStageSource(
  page: Page,
  fixture: { spriteId: string; definition: Pick<BehaviorDefinition, 'id' | 'name' | 'source'> },
  spriteName = actor,
  input?: 'keyboard',
) {
  const panel = page.getByRole('region', { name: 'Inspector panel', exact: true });
  await expect(panel).toBeVisible();
  await page
    .getByRole('combobox', { name: 'Stage sprite', exact: true })
    .selectOption(fixture.spriteId);
  const editor = panel.getByRole('region', {
    name: `Sprite Behaviors for ${spriteName}`,
    exact: true,
  });
  await editor
    .getByRole('combobox', { name: 'Saved Behavior', exact: true })
    .selectOption(fixture.definition.id);
  const openReview = editor.getByRole('button', { name: 'Review saved source', exact: true });
  if (input === 'keyboard') await openReview.press('Enter');
  else await openReview.click();
  const review = editor.getByRole('group', {
    name: `Review ${fixture.definition.name}`,
    exact: true,
  });
  expect(await review.locator('code').textContent()).toBe(fixture.definition.source);
  const allow = review.getByRole('button', { name: 'Allow saved source', exact: true });
  if (input === 'keyboard') await allow.press('Enter');
  else await allow.click();
  await expect(
    editor.getByRole('button', { name: 'Revoke execution trust', exact: true }),
  ).toBeVisible();
}
