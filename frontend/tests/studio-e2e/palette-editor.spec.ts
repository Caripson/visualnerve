import { expect, test } from '@playwright/test';
import { interactiveExample } from '../../src/studio/interactive-example';
import { authored, exportStudio, openWorkspace, unlockStudioWorkspace } from './fixtures';
import { button } from './player-preview-fixtures';

test.use({ viewport: { width: 1680, height: 1200 }, actionTimeout: 10000 });

test('Cast palettes save and duplicate colors with Score point edits, undo and reload', async ({
  page,
}) => {
  const { graph, studio, block } = interactiveExample('Color study', 'Sunset', {
    widthPx: 640,
    heightPx: 320,
    background: '#112233',
  });
  block('Sky', '#77AADD', 0, 0, 640, 210);
  block('Sea', '#225577', 0, 210, 640, 110);
  graph.diagram.settings.studio = studio;
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'study.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ format: 'visual-nerve-studio', formatVersion: 1, graph })),
  });
  const title = page.getByRole('heading', { name: 'Color study', level: 1, exact: true });
  await expect(title).toBeVisible();
  const cast = page.getByRole('region', { name: 'Cast panel', exact: true });
  const score = page.getByRole('region', { name: 'Score', exact: true });
  const dialog = (name: string) => page.getByRole('dialog', { name, exact: true });
  const newPalette = dialog('New color palette');
  await button(cast, 'New color palette').click();
  await expect(newPalette.getByLabel('Hex 0')).toHaveValue('#77aadd');
  await expect(newPalette.getByLabel('Hex 1')).toHaveValue('#225577');
  await expect(newPalette.getByLabel('Hex 2')).toHaveValue('#112233');
  await newPalette.getByLabel('Palette name').fill('Day');
  await button(newPalette, 'Save palette').click();
  await expect(button(cast, 'Day')).toHaveAttribute('aria-pressed', 'true');
  await button(cast, 'Duplicate palette').click();
  await expect(newPalette.getByLabel('Palette name')).toHaveValue('Day copy');
  await newPalette.getByLabel('Palette name').fill('Dusk');
  await newPalette.getByLabel('Hex 0').fill('#225577');
  await expect(button(newPalette, 'Save palette')).toBeDisabled();
  await newPalette.getByLabel('Hex 0').fill('#ff8866');
  await button(newPalette, 'Save palette').click();
  await expect(button(cast, 'Dusk')).toHaveAttribute('draggable', 'false');
  await button(cast, 'Edit color palette').click();
  const editor = dialog('Edit color palette');
  await editor.getByLabel('Hex 1').fill('#441155');
  await button(editor, 'Save palette').click();
  await expect(editor).toBeHidden();

  const add = dialog('Add palette point');
  const insert = button(score, 'Add palette point at playhead');
  await insert.click();
  await add.getByLabel('Palette frame').fill('6');
  await add.getByLabel('Movie palette', { exact: true }).selectOption({ label: 'Day' });
  await add.getByLabel('Palette', { exact: true }).selectOption({ label: 'Dusk' });
  await add.getByLabel('Palette effect').selectOption('fade');
  await add.getByLabel('Fade duration (frames)').fill('12');
  await button(add, 'Save palette point').click();
  const fade = button(score, 'Palette Dusk at frame 6, fade');
  await expect(fade).toBeVisible();
  const first = authored(await exportStudio(page));
  const [day, dusk] = first.cast.slice(2);
  expect(day.content).toEqual({ kind: 'palette', colors: ['#77aadd', '#225577', '#112233'] });
  expect(dusk.content).toEqual({ kind: 'palette', colors: ['#ff8866', '#441155', '#112233'] });
  expect(day.id).not.toBe(dusk.id);
  expect(first.paletteCastId).toBe(day.id);
  expect(first.palettePoints).toEqual([
    {
      id: expect.any(String),
      sceneId: first.scenes[0].id,
      castId: dusk.id,
      frame: 6,
      fadeFrames: 12,
    },
  ]);
  await expect(button(cast, 'Delete')).toBeDisabled();
  await fade.press('Enter');
  const edit = dialog('Edit palette point');
  await edit.getByLabel('Palette effect').selectOption('cycle');
  await edit.getByLabel('Interval (frames)').fill('3');
  await edit.getByLabel('Reverse').check();
  await button(edit, 'Save palette point').click();
  const cycle = button(score, 'Palette Dusk at frame 6, cycle');
  await expect(cycle).toBeVisible();
  await button(page, 'Undo').click();
  await expect(fade).toBeVisible();
  expect(authored(await exportStudio(page))).toEqual(first);
  await button(page, 'Redo').click();
  await expect(cycle).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  await page.reload();
  await unlockStudioWorkspace(page, password);
  await expect(title).toBeVisible();
  const reloaded = authored(await exportStudio(page));
  expect(reloaded).toEqual({
    ...first,
    palettePoints: [
      {
        id: first.palettePoints![0].id,
        sceneId: first.scenes[0].id,
        castId: dusk.id,
        frame: 6,
        cycle: { first: 0, last: 2, intervalFrames: 3, reverse: true },
      },
    ],
  });
  expect(reloaded.cast.slice(0, 2).map((member) => member.content)).toEqual(
    studio.cast.map((member) => member.content),
  );
  expect(reloaded.sprites).toHaveLength(2);
  expect(reloaded.spans).toHaveLength(2);
  await button(cast, 'Day').click();
  await expect(button(cast, 'Delete')).toBeDisabled();
  await cycle.press('Enter');
  await button(edit, 'Remove palette point').click();
  await expect(cycle).toHaveCount(0);
  await insert.click();
  await button(add, 'Clear movie palette').click();
  await expect(add).toBeHidden();
  await expect(button(cast, 'Delete')).toBeEnabled();
});
