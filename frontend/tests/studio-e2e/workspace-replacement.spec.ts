import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { blankGraph } from '../../src/model/types';
import { emptyStudioProject } from '../../src/studio/document';
import {
  downloadEncryptedWorkspaceBackup,
  exportStudio,
  openWorkspace,
  replaceEncryptedWorkspaceBackup,
  unlockStudioWorkspace,
} from './fixtures';

test('stops the old Stage run when a sibling restores the same project UUID', async ({
  page,
  context,
}) => {
  const projectName = 'Restore the running Stage';
  const memberName = 'Stage title';
  const restoredText = 'Saved backup artwork';
  const capturedText = 'Artwork captured before restore';
  const graph = blankGraph(projectName);
  const project = emptyStudioProject();
  const castId = randomUUID();
  const spriteId = randomUUID();
  const sceneId = randomUUID();
  const channelId = randomUUID();
  const frameCount = 3600;
  project.cast.push({
    id: castId,
    name: memberName,
    content: { kind: 'text', text: restoredText },
  });
  project.sprites.push({
    id: spriteId,
    name: memberName,
    castId,
    opacity: 1,
    transform: { xPx: 20, yPx: 30, widthPx: 240, heightPx: 80, rotationRad: 0 },
  });
  project.scenes.push({ id: sceneId, name: 'Opening', frameCount });
  project.channels.push({ id: channelId, sceneId, name: 'Channel 1' });
  project.spans.push({
    id: randomUUID(),
    channelId,
    spriteId,
    firstFrame: 0,
    endFrame: frameCount,
  });
  graph.diagram.settings.studio = project;

  const password = await openWorkspace(page);
  const workspaceUrl = page.url();
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'running-stage.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ format: 'visual-nerve-studio', formatVersion: 1, graph })),
  });
  const artwork = (tab: Page) =>
    tab.locator(`.studio-dock-stage [data-sprite-id="${spriteId}"] .studio-stage-shape`);
  await expect(artwork(page)).toHaveText(restoredText);
  const backup = await downloadEncryptedWorkspaceBackup(page);

  const cast = page.getByRole('region', { name: 'Cast panel', exact: true });
  await cast.getByRole('button', { name: memberName, exact: true }).click();
  await cast.getByRole('button', { name: 'Edit content', exact: true }).click();
  const content = page.getByRole('form', { name: 'Cast content', exact: true });
  await content.getByRole('textbox', { name: 'Text', exact: true }).fill(capturedText);
  await content.getByRole('button', { name: 'Save content', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();

  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  if (!(await controls.isVisible())) {
    await page.getByRole('button', { name: 'Window', exact: true }).click();
    await page.getByRole('button', { name: 'Open Score', exact: true }).click();
  }
  const playbackStatus = controls.locator('.studio-score-position').getByRole('status');
  const play = controls.getByRole('button', { name: 'Play', exact: true });
  const pause = controls.getByRole('button', { name: 'Pause', exact: true });
  await play.click();
  await pause.click();
  await expect(playbackStatus).toHaveText('Paused');
  await expect(artwork(page)).toHaveText(capturedText);

  const sibling = await context.newPage();
  try {
    await sibling.goto(workspaceUrl);
    await unlockStudioWorkspace(sibling, password);
    await expect(artwork(sibling)).toHaveText(capturedText);
    await replaceEncryptedWorkspaceBackup(sibling, backup, password);
    await expect(artwork(sibling)).toHaveText(restoredText);
    await expect(artwork(page)).toHaveText(restoredText);
    await expect(playbackStatus).toHaveText('Ready');
    const restored = await exportStudio(page);
    expect(restored.graph.diagram.id).toBe(graph.diagram.id);
    expect(restored.graph.diagram.settings.studio).toEqual(project);

    await play.click();
    await pause.click();
    await expect(playbackStatus).toHaveText('Paused');
    await expect(artwork(page)).toHaveText(restoredText);
  } finally {
    await sibling.close();
  }
});
