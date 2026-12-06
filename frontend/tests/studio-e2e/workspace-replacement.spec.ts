import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { blankGraph } from '../../src/model/types';
import { emptyStudioProject } from '../../src/studio/document';
import {
  authored,
  downloadEncryptedWorkspaceBackup,
  exportStudio,
  openWorkspace,
  replaceEncryptedWorkspaceBackup,
  unlockStudioWorkspace,
} from './fixtures';

test('requires a new history review after restoring a different project at the same version', async ({
  page,
  context,
}) => {
  const graph = blankGraph('Archived project name');
  graph.diagram.settings.studio = emptyStudioProject();
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'reviewed-history.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ format: 'visual-nerve-studio', formatVersion: 1, graph })),
  });
  const title = page.locator('.document-title h1');
  await expect(title).toHaveText(graph.diagram.name);
  const history = page.getByRole('dialog', { name: 'Diagram history', exact: true });
  const openHistory = async () => {
    await page.getByRole('button', { name: 'Understand', exact: true }).click();
    await page.getByRole('button', { name: 'Version history', exact: true }).click();
    await expect(history).toBeVisible();
  };
  const closeHistory = () =>
    history.getByRole('button', { name: 'Close dialog', exact: true }).click();
  const rename = async (name: string) => {
    await title.getByRole('button').click();
    const field = page.getByRole('textbox', { name: 'Project name', exact: true });
    await field.fill(name);
    await field.press('Enter');
    await expect(title).toHaveText(name);
    await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  };

  await openHistory();
  await history.getByLabel('Snapshot name', { exact: true }).fill('Archived name');
  await history.getByRole('button', { name: 'Save snapshot', exact: true }).click();
  await expect(history.getByRole('status')).toHaveText('Named snapshot saved locally.');
  await closeHistory();
  const commonBackup = await downloadEncryptedWorkspaceBackup(page);

  await rename('Name in the incoming backup');
  const incomingGraph = (await exportStudio(page)).graph;
  const incomingBackup = await downloadEncryptedWorkspaceBackup(page);
  await replaceEncryptedWorkspaceBackup(page, commonBackup, password);
  await expect(title).toHaveText(graph.diagram.name);
  await rename('Name in the reviewed branch');
  const reviewedGraph = (await exportStudio(page)).graph;
  expect(reviewedGraph.diagram.id).toBe(incomingGraph.diagram.id);
  expect(reviewedGraph.diagram.version).toBe(incomingGraph.diagram.version);

  await openHistory();
  const selection = history.getByRole('combobox', { name: 'Snapshot', exact: true });
  const review = history.getByRole('button', { name: 'Review changes', exact: true });
  const confirm = history.getByLabel('I reviewed the changes and want to restore this snapshot.', {
    exact: true,
  });
  const restore = history.getByRole('button', { name: 'Restore reviewed snapshot', exact: true });
  const archived = selection.getByRole('option', { name: /^Archived name ·/ });
  await expect(archived).toBeAttached();
  const reviewedSnapshot = (await archived.getAttribute('value'))!;
  await selection.selectOption(reviewedSnapshot);
  await review.click();
  await confirm.check();

  const sibling = await context.newPage();
  try {
    await sibling.goto(page.url());
    await unlockStudioWorkspace(sibling, password);
    await replaceEncryptedWorkspaceBackup(sibling, incomingBackup, password);
    await expect(title).toHaveText(incomingGraph.diagram.name);

    await expect(restore).toBeHidden();
    await expect(selection).toHaveValue('');
    await expect(archived).toBeAttached();
    const restoredSnapshot = (await archived.getAttribute('value'))!;
    expect(restoredSnapshot).not.toBe(reviewedSnapshot);
    await selection.selectOption(restoredSnapshot);
    await review.click();
    await expect(confirm).not.toBeChecked();
    await confirm.check();
    await restore.click();
    await expect(title).toHaveText(graph.diagram.name);
    await expect(history.getByRole('status')).toContainText('Before restoring Archived name');
  } finally {
    await sibling.close();
  }
});

test('discards a project rename draft when a sibling restores the same project UUID', async ({
  page,
  context,
}) => {
  const graph = blankGraph('Saved project name');
  graph.diagram.settings.studio = emptyStudioProject();
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'restored-project-name.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ format: 'visual-nerve-studio', formatVersion: 1, graph })),
  });
  const title = page.locator('.document-title h1');
  const field = page.getByRole('textbox', { name: 'Project name', exact: true });
  await expect(title).toHaveText(graph.diagram.name);
  const backup = await downloadEncryptedWorkspaceBackup(page);
  await title.getByRole('button').click();
  await field.fill('Working project name');
  await field.press('Enter');
  await expect(title).toHaveText('Working project name');
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  await title.getByRole('button').click();
  await field.fill('Unsubmitted project name');

  const sibling = await context.newPage();
  try {
    await sibling.goto(page.url());
    await unlockStudioWorkspace(sibling, password);
    await replaceEncryptedWorkspaceBackup(sibling, backup, password);
    await expect(page.getByRole('button', { name: graph.diagram.name, exact: true })).toBeVisible();

    if (await field.isVisible()) await field.press('Enter');
    const restored = await exportStudio(page);
    expect(restored.graph.diagram.id).toBe(graph.diagram.id);
    expect(restored.graph.diagram.name).toBe(graph.diagram.name);
    await expect(field).toBeHidden();

    await title.getByRole('button').click();
    await field.fill('Name chosen after restore');
    await field.press('Enter');
    const renamed = await exportStudio(page);
    expect(renamed.graph.diagram.name).toBe('Name chosen after restore');
  } finally {
    await sibling.close();
  }
});

test('clears copied Score sprites when a sibling restores the same project UUID', async ({
  page,
  context,
}) => {
  const graph = blankGraph('Restore the Score clipboard');
  const project = emptyStudioProject();
  const castId = randomUUID();
  const spriteId = randomUUID();
  const sceneId = randomUUID();
  const channelId = randomUUID();
  const spanId = randomUUID();
  project.cast.push({
    id: castId,
    name: 'Rectangle',
    content: { kind: 'shape', shape: 'rectangle' },
  });
  project.sprites.push({
    id: spriteId,
    name: 'Rectangle',
    castId,
    opacity: 1,
    transform: { xPx: 20, yPx: 30, widthPx: 240, heightPx: 80, rotationRad: 0 },
  });
  project.scenes.push({ id: sceneId, name: 'Opening', frameCount: 80 });
  project.channels.push({ id: channelId, sceneId, name: 'Artwork' });
  project.spans.push({ id: spanId, channelId, spriteId, firstFrame: 0, endFrame: 10 });
  graph.diagram.settings.studio = project;

  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'restored-score-clipboard.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ format: 'visual-nerve-studio', formatVersion: 1, graph })),
  });
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const span = score.locator(`[data-span-id="${spanId}"] > button`);
  const rightEdge = score.getByRole('spinbutton', { name: 'End frame (exclusive)', exact: true });
  const playhead = score.getByRole('slider', { name: 'Score playhead', exact: true });
  const edit = score.getByRole('button', { name: 'Edit Score', exact: true });
  const menu = page.getByRole('menu', { name: 'Score edit actions', exact: true });
  const pastedStatus = score.getByRole('status').filter({ hasText: /^Pasted one sprite span\.$/ });
  const copiedStatus = score.getByRole('status').filter({ hasText: /^Copied one sprite span\.$/ });
  const action = (name: string) => menu.getByRole('menuitem', { name, exact: true });
  const command = process.platform === 'darwin' ? 'Meta' : 'Control';
  const destination = async () => {
    await playhead.press('Home');
    await playhead.press('PageUp');
    await playhead.press('PageUp');
    await playhead.press('PageUp');
    await expect(playhead).toHaveAttribute('aria-valuenow', '30');
  };

  await span.press('Enter');
  await expect(rightEdge).toHaveValue('10');
  const backup = await downloadEncryptedWorkspaceBackup(page);
  await rightEdge.fill('18');
  await score.getByRole('button', { name: 'Apply range', exact: true }).click();
  await expect(span).toHaveAccessibleName('Rectangle, Artwork, frames 0 through 17');
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  await span.press(`${command}+c`);
  await expect(copiedStatus).toBeVisible();

  const sibling = await context.newPage();
  try {
    await sibling.goto(page.url());
    await unlockStudioWorkspace(sibling, password);
    await replaceEncryptedWorkspaceBackup(sibling, backup, password);
    await expect(span).toHaveAccessibleName('Rectangle, Artwork, frames 0 through 9');

    await destination();
    await playhead.press(`${command}+v`);
    const restored = await exportStudio(page);
    expect(restored.graph.diagram.id).toBe(graph.diagram.id);
    expect(authored(restored)).toEqual(project);
    await expect(copiedStatus).toBeHidden();
    await edit.press('Enter');
    await expect(action('Paste Sprites')).toBeDisabled();
    await page.keyboard.press('Escape');

    await span.press(`${command}+c`);
    await expect(copiedStatus).toBeVisible();
    await destination();
    await playhead.press(`${command}+v`);
    await expect(pastedStatus).toBeVisible();
    const placed = authored(await exportStudio(page));
    expect(placed.cast).toEqual(project.cast);
    expect(placed.sprites).toHaveLength(2);
    expect(placed.spans).toHaveLength(2);
    expect(placed.spans.find(({ id }) => id !== spanId)).toMatchObject({
      channelId,
      firstFrame: 30,
      endFrame: 40,
    });
  } finally {
    await sibling.close();
  }
});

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
