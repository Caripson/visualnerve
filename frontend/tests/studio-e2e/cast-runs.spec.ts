import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import type { StudioEnvelope } from '../../src/studio/document';
import { authored, exportStudio, openWorkspace, unlockStudioWorkspace } from './fixtures';

test('formats a Cast word, edits both Stage copies and preserves styles through undo and reimport', async ({
  page,
}) => {
  await openWorkspace(page);
  const load = page.getByLabel('Import file', { exact: true });
  await load.setInputFiles(
    fileURLToPath(new URL('../fixtures/studio/project.json', import.meta.url)),
  );
  await expect(
    page.getByRole('heading', { name: 'Studio · Shared Cast and two sprites', level: 1 }),
  ).toBeVisible();
  const stage = page.locator('.studio-stage');
  const cast = page.getByRole('complementary', { name: 'Cast', exact: true });
  await stage.press('t');
  await page.getByRole('group', { name: 'Place text on Stage', exact: true }).press('Enter');
  const inline = stage.getByRole('form', { name: 'Add text to Stage', exact: true });
  const title = 'Trio Motor Company';
  await inline.getByRole('textbox', { name: 'Text', exact: true }).fill(title);
  await inline.getByRole('button', { name: 'Content settings', exact: true }).click();
  const create = page.getByRole('dialog', { name: 'Add text to Stage', exact: true });
  const input = create.getByRole('textbox', { name: 'Text', exact: true });
  await input.press('Home');
  for (let i = 0; i < 5; i++) await input.press('ArrowRight');
  for (let i = 0; i < 5; i++) await input.press('Shift+ArrowRight');
  await expect(create.getByRole('button', { name: 'Bold selection' })).toBeEnabled();
  await input.press('ControlOrMeta+b');
  await create.getByRole('button', { name: 'Italic selection' }).click();
  await create.getByLabel('Selection size (px)').pressSequentially('21');
  await create.getByLabel('Selection color').fill('#007759');
  const word = create.getByRole('group', { name: 'Formatted text preview' }).locator('span');
  await expect(word).toHaveText('Motor');
  await expect(word).toHaveCSS('font-weight', '700');
  await expect(word).toHaveCSS('font-style', 'italic');
  await expect(word).toHaveCSS('font-size', '21px');
  await expect(word).toHaveCSS('color', 'rgb(0, 119, 89)');
  await create.getByRole('button', { name: 'Create content', exact: true }).click();
  await cast.getByRole('button', { name: title, exact: true }).click();
  await cast.getByRole('button', { name: 'Place untimed on Stage', exact: true }).click();
  const words = stage.locator('.studio-stage-text-content > span');
  await expect(words).toHaveText(['Motor', 'Motor']);
  await cast.getByRole('button', { name: 'Edit content', exact: true }).click();
  const form = page.getByRole('form', { name: 'Cast content', exact: true });
  const edit = form.getByRole('textbox', { name: 'Text', exact: true });
  await edit.press('Home');
  await page.keyboard.insertText('Ö · ');
  await form.getByRole('button', { name: 'Save content', exact: true }).click();
  const labels = stage.locator('.studio-stage-text-content');
  await expect(labels).toHaveText(['Ö · ' + title, 'Ö · ' + title]);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(labels).toHaveText([title, title]);
  await expect(words).toHaveText(['Motor', 'Motor']);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(labels).toHaveText(['Ö · ' + title, 'Ö · ' + title]);
  const saved = await exportStudio(page);
  const expected = {
    kind: 'text',
    text: 'Ö · ' + title,
    runs: [
      {
        start: 9,
        end: 14,
        fontStyle: 'italic',
        fontWeight: 'bold',
        fontSizePx: 21,
        color: '#007759',
      },
    ],
  };
  expect(authored(saved).cast.find((member) => member.name === title)?.content).toMatchObject(
    expected,
  );
  saved.graph.diagram.name = 'Styled title restored';
  await load.setInputFiles({
    name: 'title.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(saved)),
  });
  await expect(
    page.getByRole('heading', { name: 'Styled title restored', level: 1 }),
  ).toBeVisible();
  await expect(words).toHaveText(['Motor', 'Motor']);
  await expect(words.first()).toHaveCSS('font-size', '21px');
  await expect(words.last()).toHaveCSS('color', 'rgb(0, 119, 89)');
  expect(
    authored(await exportStudio(page)).cast.find((member) => member.name === title)?.content,
  ).toMatchObject(expected);
});

test('imports and exports Cast HTML and RTF files with linked text on both Stage sprites', async ({
  page,
}) => {
  const password = await openWorkspace(page);
  const source = JSON.parse(
    await readFile(new URL('../fixtures/studio/project.json', import.meta.url), 'utf8'),
  ) as StudioEnvelope;
  const project = authored(source);
  project.cast[0].content = { kind: 'text', text: 'Original' };
  for (const sprite of project.sprites) delete sprite.nodeId;
  project.spans = [];
  delete project.behaviorInstances;
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'shared-text.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(source)),
  });
  const cast = page.getByRole('complementary', { name: 'Cast', exact: true });
  await cast.getByRole('button', { name: project.cast[0].name, exact: true }).click();
  await cast.getByRole('button', { name: 'Edit content', exact: true }).click();
  const form = page.getByRole('form', { name: 'Cast content', exact: true });
  const menu = form.getByRole('combobox', { name: 'Text file', exact: true });
  const edit = form.getByRole('textbox', { name: 'Text', exact: true });
  const replace = async (name: string, mimeType: string, buffer: Buffer) => {
    const opening = page.waitForEvent('filechooser');
    await menu.selectOption('open');
    await (await opening).setFiles({ name, mimeType, buffer });
  };
  const text = 'Go 🪐\nÅ\tB';
  const linked = form.getByRole('group', { name: 'Formatted text preview' }).locator('span');
  const checkDraft = async () => {
    await expect(edit).toHaveValue(text);
    await expect(linked).toHaveText('Go 🪐');
    await expect(linked).toHaveCSS('font-weight', '700');
    await expect(linked).toHaveCSS('font-size', '20px');
    await expect(linked).toHaveCSS('color', 'rgb(25, 117, 99)');
    await expect(linked).toHaveCSS('text-decoration-line', 'underline');
  };
  await replace(
    'external.html',
    'text/html',
    Buffer.from(
      '<meta charset="utf-8"><p><a href="#Summary"><strong style="font-size:15pt;color:#197563">Go 🪐</strong></a></p><pre>Å\tB</pre>',
    ),
  );
  await checkDraft();
  await replace('broken.rtf', 'application/rtf', Buffer.from('{\\rtf1 incomplete'));
  await expect(form.getByRole('alert')).toContainText('Could not read the file');
  await checkDraft();

  // Each import replaces the cleared draft with the exact bytes downloaded
  // by the browser. The RTF export therefore also checks the HTML import.
  for (const format of ['html', 'rtf']) {
    const downloading = page.waitForEvent('download');
    await menu.selectOption(format);
    const file = await downloading;
    expect(file.suggestedFilename()).toBe('Intake-card.' + format);
    const bytes = await readFile(await file.path());
    expect(bytes.toString()).toContain(format === 'html' ? '<meta charset="utf-8">' : '{\\rtf1');
    await edit.fill('');
    await expect(linked).toHaveCount(0);
    await replace(
      file.suggestedFilename(),
      format === 'html' ? 'text/html' : 'application/rtf',
      bytes,
    );
    await checkDraft();
  }
  await form.getByRole('button', { name: 'Save content', exact: true }).click();
  const sprites = page.locator('.studio-stage .studio-stage-text-content > span');
  await expect(sprites).toHaveText(['Go 🪐', 'Go 🪐']);
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  await page.reload();
  await unlockStudioWorkspace(page, password);
  await expect(sprites).toHaveText(['Go 🪐', 'Go 🪐']);
  for (const sprite of await sprites.all())
    await expect(sprite).toHaveCSS('text-decoration-line', 'underline');
  expect(authored(await exportStudio(page)).cast[0].content).toEqual({
    kind: 'text',
    text,
    runs: [
      { start: 0, end: 5, fontWeight: 'bold', fontSizePx: 20, color: '#197563', link: 'Summary' },
    ],
  });
});
