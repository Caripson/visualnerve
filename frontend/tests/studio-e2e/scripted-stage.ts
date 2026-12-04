import { randomUUID } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import { blankGraph } from '../../src/model/types';
import { emptyStudioProject, type StudioEnvelope } from '../../src/studio/document';
import { openWorkspace } from './fixtures';

export const title = 'Stage sprite activation';
export const actor = 'Open details artwork';
export const futureActor = 'Later artwork';
export const offstageActor = 'Outside the frame';
export const decorative = 'Decorative artwork';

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

export async function openScriptedStage(
  page: Page,
  fixture: ReturnType<typeof scriptedStageFixture>,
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
  fixture: Pick<ReturnType<typeof scriptedStageFixture>, 'spriteId' | 'definition'>,
  spriteName = actor,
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
  await editor.getByRole('button', { name: 'Review saved source', exact: true }).click();
  const review = editor.getByRole('group', {
    name: `Review ${fixture.definition.name}`,
    exact: true,
  });
  expect(await review.locator('code').textContent()).toBe(fixture.definition.source);
  await review.getByRole('button', { name: 'Allow saved source', exact: true }).click();
  await expect(
    editor.getByRole('button', { name: 'Revoke execution trust', exact: true }),
  ).toBeVisible();
}
