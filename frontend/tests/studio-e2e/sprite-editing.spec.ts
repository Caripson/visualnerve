import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { blankGraph } from '../../src/model/types';
import { emptyStudioProject, type StudioEnvelope } from '../../src/studio/document';
import { authored, exportStudio, openWorkspace, unlockStudioWorkspace } from './fixtures';
import { injectStudioWriteFault } from './studio-write-fault-fixtures';

async function openFields(page: Page) {
  const password = await openWorkspace(page);
  const graph = blankGraph('Address copies');
  const project = emptyStudioProject();
  const castId = randomUUID();
  const sceneId = randomUUID();
  project.scenes.push({ id: sceneId, name: 'Address form', frameCount: 1800 });
  project.stageFrame = { widthPx: 560, heightPx: 320, background: '#ffffff' };
  project.cast.push({
    id: castId,
    name: 'City',
    content: { kind: 'text', text: 'Lund', editable: true },
  });
  for (const [index, name] of ['Origin', 'Destination'].entries()) {
    const spriteId = randomUUID();
    const channelId = randomUUID();
    project.sprites.push({
      id: spriteId,
      castId,
      name,
      locked: index === 0,
      opacity: 1,
      transform: { xPx: 40 + index * 260, yPx: 110, widthPx: 200, heightPx: 60, rotationRad: 0 },
    });
    project.channels.push({ id: channelId, sceneId, name });
    project.spans.push({ id: randomUUID(), spriteId, channelId, firstFrame: 0, endFrame: 1800 });
  }
  graph.diagram.settings.studio = project;
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'address.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: graph.diagram.name, level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Select sprite Origin', exact: true }).click();
  const editing = page.getByRole('combobox', { name: 'Playback editing' });
  await expect(editing).toHaveValue('inherit');
  return { password, project, editing };
}

test('saves playback editing on one locked text sprite and reopens its editable sibling', async ({
  page,
}) => {
  const { password, project, editing } = await openFields(page);
  await expect(page.getByLabel('Lock geometry', { exact: true })).toBeChecked();
  await editing.selectOption({ label: 'Read-only' });
  await expect(editing).toHaveValue('readonly');
  const changed = structuredClone(project);
  changed.sprites[0].editable = false;
  expect(authored(await exportStudio(page))).toEqual(changed);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(authored(await exportStudio(page))).toEqual(project);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  expect(authored(await exportStudio(page))).toEqual(changed);
  await page.reload();
  await unlockStudioWorkspace(page, password);
  expect(authored(await exportStudio(page))).toEqual(changed);
  const stage = page.locator('.studio-dock-stage');
  await stage.getByRole('button', { name: 'Preview Stage', exact: true }).click();
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  await controls.getByRole('button', { name: 'Play', exact: true }).click();
  const destination = stage.getByRole('textbox', { name: 'Destination', exact: true });
  await expect(destination).toBeEditable();
  await expect(stage.getByRole('textbox', { name: 'Origin', exact: true })).toHaveCount(0);
  await destination.focus();
  await destination.selectText();
  await page.keyboard.type('Visby');
  await expect(destination).toHaveValue('Visby');
  await expect(stage.getByText('Lund', { exact: true })).toBeVisible();
});

test('rejects a failed playback editing draft after another tab changes the Cast default', async ({
  page,
  context,
}) => {
  const { password, project, editing } = await openFields(page);
  const sibling = await context.newPage();
  try {
    await sibling.goto(page.url());
    await unlockStudioWorkspace(sibling, password);
    await injectStudioWriteFault(page, 'abort', 'diagrams');
    await editing.selectOption({ label: 'Editable' });
    const retry = page.getByRole('button', { name: 'Retry Playback editing save', exact: true });
    await expect(retry).toBeVisible();
    await expect(editing).toHaveValue('inherit');
    expect(authored(await exportStudio(page))).toEqual(project);

    const cast = sibling.getByRole('complementary', { name: 'Cast', exact: true });
    await cast.getByRole('button', { name: 'City', exact: true }).click();
    await cast.getByRole('button', { name: 'Edit content', exact: true }).click();
    const form = sibling.getByRole('form', { name: 'Cast content' });
    await form.getByLabel('Editable during playback').uncheck();
    await form.getByRole('button', { name: 'Save content', exact: true }).click();
    await expect(editing.getByRole('option', { name: 'Use Cast (read-only)' })).toHaveCount(1);
    await retry.click();
    await expect(page.getByRole('alert')).toContainText('The saved sprite property changed');
    const saved = authored(await exportStudio(page));
    expect(saved.sprites).toEqual(project.sprites);
    expect(saved.cast[0].content).toEqual({ kind: 'text', text: 'Lund', editable: false });

    await page.getByRole('button', { name: 'Discard Playback editing draft' }).click();
    await form.getByLabel('Editable during playback').check();
    await editing.selectOption({ label: 'Editable' });
    await expect(editing).toHaveValue('editable');
    await expect(form.getByRole('alert')).toContainText('Sprite playback editing changed');
    const save = form.getByRole('button', { name: 'Save content', exact: true });
    await expect(save).toBeDisabled();
    await form.getByRole('button', { name: 'Reload content' }).click();
    await form.getByLabel('Editable during playback').check();
    await save.click();
    await expect(editing).toHaveValue('inherit');
    expect(authored(await exportStudio(page))).toEqual(project);
  } finally {
    await sibling.close();
  }
});
