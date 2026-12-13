import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { blankGraph } from '../../src/model/types';
import { emptyStudioProject } from '../../src/studio/document';
import {
  authored,
  downloadEncryptedWorkspaceBackup,
  exportStudio,
  openWorkspace,
  replaceEncryptedWorkspaceBackup,
  reviewEncryptedWorkspaceBackup,
  unlockStudioWorkspace,
} from './fixtures';

for (const timing of ['before choosing the file', 'while reading the file'] as const) {
  test(`rejects a project import when a sibling restores the workspace ${timing}`, async ({
    context,
    page,
  }) => {
    const restoredName = 'Restored Studio project';
    const workingName = 'Working Studio project';
    const importName = 'A separate Studio project';
    const studioFile = (name: string) => {
      const graph = blankGraph(name);
      graph.diagram.settings.studio = emptyStudioProject();
      return {
        name: `${name}.json`,
        mimeType: 'application/json',
        buffer: Buffer.from(
          JSON.stringify({ format: 'visual-nerve-studio', formatVersion: 1, graph }),
        ),
      };
    };
    const password = await openWorkspace(page);
    await page.getByLabel('Import file', { exact: true }).setInputFiles(studioFile(restoredName));
    const title = page.locator('.document-title h1');
    await expect(title).toHaveText(restoredName);
    const original = await exportStudio(page);
    const backup = await downloadEncryptedWorkspaceBackup(page);
    await title.getByRole('button').click();
    const name = page.getByRole('textbox', { name: 'Project name', exact: true });
    await name.fill(workingName);
    await name.press('Enter');
    await expect(title).toHaveText(workingName);
    await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();

    const openPicker = async () => {
      const chooser = page.waitForEvent('filechooser');
      await page.getByRole('button', { name: 'Import', exact: true }).click();
      return chooser;
    };
    const incoming = studioFile(importName);
    const pending = await openPicker();
    if (timing === 'while reading the file') {
      await page.evaluate((filename) => {
        const read = File.prototype.text;
        File.prototype.text = async function (this: File) {
          if (this.name === filename) {
            File.prototype.text = read;
            await new Promise<void>((resolve) => {
              document.body.dataset.projectReadHeld = 'true';
              document.addEventListener('release-project-read', () => resolve(), { once: true });
            });
          }
          return read.call(this);
        };
      }, incoming.name);
      await pending.setFiles(incoming);
      await expect(page.locator('body')).toHaveAttribute('data-project-read-held', 'true');
    }

    const sibling = await context.newPage();
    try {
      await sibling.goto(page.url());
      await unlockStudioWorkspace(sibling, password);
      await expect(sibling.locator('.document-title h1')).toHaveText(workingName);
      await replaceEncryptedWorkspaceBackup(sibling, backup, password);
      await expect(title).toHaveText(restoredName);

      if (timing === 'before choosing the file') await pending.setFiles(incoming);
      else await page.evaluate(() => document.dispatchEvent(new Event('release-project-read')));

      const alert = page.getByRole('alert').filter({ hasText: 'Import failed' });
      await expect(
        alert.getByText('Import failed: The workspace changed. Select the import file again.', {
          exact: true,
        }),
      ).toBeVisible();
      await expect(title).toHaveText(restoredName);
      const restored = await exportStudio(sibling);
      expect(restored.graph.diagram.id).toBe(original.graph.diagram.id);
      expect(authored(restored)).toEqual(authored(original));
      await expect(sibling.getByRole('button', { name: importName, exact: true })).toHaveCount(0);

      await (await openPicker()).setFiles(incoming);
      await expect(title).toHaveText(importName);
      await expect(alert).toHaveCount(0);
    } finally {
      await sibling.close();
    }
  });
}

test('requires a fresh backup review before replacing a workspace restored in another tab', async ({
  page,
  context,
}) => {
  const oldName = 'Backup without a Stage drawing';
  const incomingName = 'Backup with a Stage drawing';
  const drawingProject = blankGraph(oldName);
  drawingProject.diagram.settings.studio = emptyStudioProject();
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'stage-recovery.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({ format: 'visual-nerve-studio', formatVersion: 1, graph: drawingProject }),
    ),
  });
  const title = page.locator('.document-title h1');
  await expect(title).toHaveText(oldName);
  const oldBackup = await downloadEncryptedWorkspaceBackup(page);
  const rename = async (label: string) => {
    await title.getByRole('button').click();
    const name = page.getByRole('textbox', { name: 'Project name', exact: true });
    await name.fill(label);
    await name.press('Enter');
    await expect(title).toHaveText(label);
    await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  };
  await rename(incomingName);
  const stage = page.locator('.studio-stage');
  await stage.getByRole('button', { name: 'Draw rectangle', exact: true }).click();
  const drawing = stage.getByRole('group', { name: 'Draw rectangle on Stage', exact: true });
  await drawing.press('Enter');
  await drawing.press('Escape');
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  const incomingProject = authored(await exportStudio(page));
  expect(incomingProject.sprites).toHaveLength(1);
  const incomingBackup = await downloadEncryptedWorkspaceBackup(page);
  await rename('Current working copy before restore');

  const review = await reviewEncryptedWorkspaceBackup(page, oldBackup, password);
  await review.getByLabel('Replace all local data', { exact: true }).check();
  const confirm = review.getByLabel('Confirm replacement of all local data', { exact: true });
  await confirm.check();
  const replace = review.getByRole('button', { name: 'Restore backup', exact: true });
  await expect(replace).toBeEnabled();

  const sibling = await context.newPage();
  try {
    await sibling.goto(page.url());
    await unlockStudioWorkspace(sibling, password);
    await replaceEncryptedWorkspaceBackup(sibling, incomingBackup, password);
    await expect(title).toHaveText(incomingName);
    await replace.click();
    await expect(review.getByRole('alert')).toHaveText(
      'The workspace changed. Select and review the backup again.',
    );
    await expect(confirm).not.toBeChecked();
    await expect(replace).toBeDisabled();
    const restored = await exportStudio(sibling);
    expect(restored.graph.diagram.id).toBe(drawingProject.diagram.id);
    expect(restored.graph.diagram.name).toBe(incomingName);
    expect(authored(restored)).toEqual(incomingProject);

    await review.getByRole('button', { name: 'Cancel', exact: true }).click();
    await replaceEncryptedWorkspaceBackup(page, oldBackup, password);
    await expect(sibling.locator('.document-title h1')).toHaveText(oldName);
    const recovered = await exportStudio(sibling);
    expect(recovered.graph.diagram.id).toBe(drawingProject.diagram.id);
    expect(authored(recovered).sprites).toHaveLength(0);
  } finally {
    await sibling.close();
  }
});

test('requires a new sprite removal confirmation after restoring the same project', async ({
  page,
  context,
}) => {
  const projectName = 'Saved Stage drawing';
  const graph = blankGraph(projectName);
  graph.diagram.settings.studio = emptyStudioProject();
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'stage-recovery.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ format: 'visual-nerve-studio', formatVersion: 1, graph })),
  });
  const stage = page.locator('.studio-stage');
  await stage.getByRole('button', { name: 'Draw rectangle', exact: true }).click();
  const drawing = stage.getByRole('group', { name: 'Draw rectangle on Stage', exact: true });
  await drawing.press('Enter');
  await drawing.press('Escape');
  const original = await exportStudio(page);
  const project = authored(original);
  expect(project.sprites).toHaveLength(1);
  expect(project.spans).toHaveLength(1);
  const backup = await downloadEncryptedWorkspaceBackup(page);
  const title = page.locator('.document-title h1');
  await title.getByRole('button').click();
  const name = page.getByRole('textbox', { name: 'Project name', exact: true });
  await name.fill('Working Stage drawing');
  await name.press('Enter');
  await expect(title).toHaveText('Working Stage drawing');
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  const sprite = stage.getByRole('button', { name: 'Select sprite Rectangle', exact: true });
  const dialog = page.getByRole('dialog', { name: 'Remove sprite', exact: true });
  const confirm = dialog.getByRole('button', { name: 'Confirm sprite removal', exact: true });
  const remove = page.getByRole('button', { name: 'Remove sprite', exact: true });
  await expect(remove).toHaveAttribute('title', 'Remove sprite');
  await expect(remove).toHaveText('');
  await expect(remove.locator('svg[aria-hidden="true"]')).toBeVisible();
  await remove.press('Enter');
  await expect(confirm).toBeEnabled();

  const sibling = await context.newPage();
  try {
    await sibling.goto(page.url());
    await unlockStudioWorkspace(sibling, password);
    await replaceEncryptedWorkspaceBackup(sibling, backup, password);
    await expect(title).toHaveText(projectName);
    await expect(dialog).toBeHidden();
    const restored = await exportStudio(page);
    expect(restored.graph.diagram.id).toBe(original.graph.diagram.id);
    expect(authored(restored)).toEqual(project);

    await sprite.press('Delete');
    await confirm.click();
    await expect(dialog).toBeHidden();
    const removed = authored(await exportStudio(page));
    expect(removed.sprites).toEqual([]);
    expect(removed.spans).toEqual([]);
    expect(removed.cast).toEqual(project.cast);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    expect(authored(await exportStudio(page))).toEqual(project);
  } finally {
    await sibling.close();
  }
});

test('discards pending Sprite Inspector widths after restoring the same project', async ({
  page,
  context,
}) => {
  const password = await openWorkspace(page);
  const fixture = fileURLToPath(new URL('../fixtures/studio/project.json', import.meta.url));
  await page.getByLabel('Import file', { exact: true }).setInputFiles(fixture);
  const projectName = 'Studio · Shared Cast and two sprites';
  const title = page.locator('.document-title h1');
  await expect(title).toHaveText(projectName);
  const original = await exportStudio(page);
  const sprite = authored(original).sprites.find(({ name }) => name === 'Intake front')!;
  const savedWidth = sprite.transform.widthPx;
  const backup = await downloadEncryptedWorkspaceBackup(page);
  const width = page.getByRole('spinbutton', { name: 'Width (px)', exact: true });

  const sibling = await context.newPage();
  try {
    await sibling.goto(page.url());
    await unlockStudioWorkspace(sibling, password);
    for (const action of ['Enter', 'blur']) {
      await title.getByRole('button').click();
      const projectTitle = page.getByRole('textbox', { name: 'Project name', exact: true });
      await projectTitle.fill(`Working project before ${action}`);
      await projectTitle.press('Enter');
      await expect(title).toHaveText(`Working project before ${action}`);
      await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
      await page
        .locator('.studio-stage')
        .getByRole('button', { name: `Select sprite ${sprite.name}`, exact: true })
        .click();
      await width.fill(String(savedWidth + 100));
      await expect(width).toBeFocused();

      await replaceEncryptedWorkspaceBackup(sibling, backup, password);
      await expect(title).toHaveText(projectName);
      if (action === 'Enter') await page.keyboard.press('Enter');
      else await page.getByRole('textbox', { name: 'Sprite name', exact: true }).focus();
      await expect(width).toHaveValue(String(savedWidth));
      await expect(width).not.toBeFocused();
      const restored = await exportStudio(page);
      expect(restored.graph.diagram.id).toBe(original.graph.diagram.id);
      expect(authored(restored)).toEqual(authored(original));
    }

    await width.fill(String(savedWidth + 25));
    await width.press('Enter');
    await expect(width).toBeFocused();
    await expect(width).toHaveValue(String(savedWidth + 25));
    const updated = authored(await exportStudio(page)).sprites.find(({ id }) => id === sprite.id);
    expect(updated?.transform.widthPx).toBe(savedWidth + 25);
  } finally {
    await sibling.close();
  }
});

test('discards pending Physics Inspector fields after restoring the same project', async ({
  page,
  context,
}) => {
  const projectName = 'Saved physics sprite';
  const graph = blankGraph(projectName);
  graph.diagram.settings.studio = emptyStudioProject();
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'stage-recovery.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ format: 'visual-nerve-studio', formatVersion: 1, graph })),
  });
  const title = page.locator('.document-title h1');
  await expect(title).toHaveText(projectName);
  const stage = page.locator('.studio-stage');
  await stage.getByRole('button', { name: 'Draw circle', exact: true }).click();
  const drawing = stage.getByRole('group', { name: 'Draw circle on Stage', exact: true });
  await drawing.press('Enter');
  await drawing.press('Escape');
  await page.getByRole('button', { name: 'Enable physics', exact: true }).click();
  const mass = page.getByRole('spinbutton', { name: 'Mass (kg)', exact: true });
  await expect(mass).toHaveValue('1');
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  const original = authored(await exportStudio(page));
  const backup = await downloadEncryptedWorkspaceBackup(page);
  await title.getByRole('button').click();
  const rename = page.getByRole('textbox', { name: 'Project name', exact: true });
  await rename.fill('Working physics sprite');
  await rename.press('Enter');
  await expect(title).toHaveText('Working physics sprite');
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();

  const sibling = await context.newPage();
  try {
    await sibling.goto(page.url());
    await unlockStudioWorkspace(sibling, password);
    await mass.fill('2.5');
    await expect(mass).toBeFocused();
    await replaceEncryptedWorkspaceBackup(sibling, backup, password);
    await expect(title).toHaveText(projectName);
    await page.keyboard.press('Enter');
    const restored = await exportStudio(page);
    expect(restored.graph.diagram.id).toBe(graph.diagram.id);
    expect(authored(restored).bodies).toEqual(original.bodies);
    await expect(mass).toHaveValue('1');
  } finally {
    await sibling.close();
  }
});

async function openCastRecoveryFixture(page: Page) {
  const graph = blankGraph('Saved Cast project');
  const project = emptyStudioProject();
  const member = {
    id: randomUUID(),
    name: 'Cast caption',
    content: { kind: 'text' as const, text: 'Saved caption' },
  };
  project.cast.push(member);
  graph.diagram.settings.studio = project;
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'cast-recovery.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ format: 'visual-nerve-studio', formatVersion: 1, graph })),
  });
  const title = page.locator('.document-title h1');
  await expect(title).toHaveText(graph.diagram.name);
  const backup = await downloadEncryptedWorkspaceBackup(page);
  await title.getByRole('button').click();
  const projectName = page.getByRole('textbox', { name: 'Project name', exact: true });
  await projectName.fill('Working Cast project');
  await projectName.press('Enter');
  await expect(title).toHaveText('Working Cast project');
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  const cast = page.getByRole('region', { name: 'Cast panel', exact: true });
  if (!(await cast.isVisible())) {
    await page.getByRole('button', { name: 'Window', exact: true }).click();
    await page.getByRole('button', { name: 'Open Cast', exact: true }).click();
  }
  return { graph, member, password, backup, title, cast };
}

test('discards unsaved Cast content when the workspace restores the same original', async ({
  page,
  context,
}) => {
  const { graph, member, password, backup, title, cast } = await openCastRecoveryFixture(page);
  await cast.getByRole('button', { name: member.name, exact: true }).click();
  await cast.getByRole('button', { name: 'Edit content', exact: true }).click();
  const content = page.getByRole('form', { name: 'Cast content', exact: true });
  const text = content.getByRole('textbox', { name: 'Text', exact: true });
  const save = content.getByRole('button', { name: 'Save content', exact: true });
  await text.fill('Unsubmitted Cast caption');
  await expect(save).toBeEnabled();
  await cast.getByRole('button', { name: 'Rename', exact: true }).click();
  const castName = cast.getByRole('textbox', { name: 'Cast member name', exact: true });
  await castName.fill('Unsubmitted Cast name');

  const sibling = await context.newPage();
  try {
    await sibling.goto(page.url());
    await unlockStudioWorkspace(sibling, password);
    await replaceEncryptedWorkspaceBackup(sibling, backup, password);
    await expect(title).toHaveText(graph.diagram.name);

    if (await castName.isVisible()) await castName.press('Enter');
    if (await save.isEnabled()) await save.click();
    const restored = await exportStudio(page);
    expect(restored.graph.diagram.id).toBe(graph.diagram.id);
    expect(authored(restored).cast).toEqual([member]);
    await expect(castName).toBeHidden();
    await expect(text).toHaveValue(member.content.text);
    await expect(save).toBeDisabled();

    await text.fill('Caption chosen after restore');
    await save.click();
    expect(authored(await exportStudio(page)).cast).toEqual([
      { ...member, content: { kind: 'text', text: 'Caption chosen after restore' } },
    ]);
    await cast.getByRole('button', { name: 'Rename', exact: true }).click();
    await expect(castName).toHaveValue(member.name);
    await castName.fill('Name chosen after restore');
    await castName.press('Enter');
    expect(authored(await exportStudio(page)).cast[0].name).toBe('Name chosen after restore');
  } finally {
    await sibling.close();
  }
});

test('closes an unsaved Cast script when the workspace restores the same project UUID', async ({
  page,
  context,
}) => {
  const { graph, password, backup, title, cast } = await openCastRecoveryFixture(page);
  await cast.getByText('Behaviors (0)', { exact: true }).click();
  const newScript = cast.getByRole('button', { name: 'New Cast script', exact: true });
  await newScript.click();
  const script = page.getByRole('dialog', { name: 'New Cast script', exact: true });
  const name = script.getByLabel('Name', { exact: true });
  const save = script.getByRole('button', { name: 'Save source', exact: true });
  await name.fill('Unsubmitted Cast script');
  await expect(save).toBeEnabled();

  const sibling = await context.newPage();
  try {
    await sibling.goto(page.url());
    await unlockStudioWorkspace(sibling, password);
    await replaceEncryptedWorkspaceBackup(sibling, backup, password);
    await expect(title).toHaveText(graph.diagram.name);

    if (await script.isVisible()) await save.click();
    const restored = await exportStudio(page);
    expect(restored.graph.diagram.id).toBe(graph.diagram.id);
    expect(restored.graph.diagram.settings.behaviors).toBeUndefined();
    await expect(script).toBeHidden();

    await newScript.click();
    await name.fill('Script chosen after restore');
    await save.click();
    await expect(script).toBeHidden();
    const updated = await exportStudio(page);
    expect(updated.graph.diagram.settings.behaviors).toMatchObject({
      definitions: [{ name: 'Script chosen after restore' }],
    });
  } finally {
    await sibling.close();
  }
});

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
