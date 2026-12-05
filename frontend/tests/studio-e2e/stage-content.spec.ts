import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';
import type { StudioRunState, StudioWorkerUpdate } from '../../src/simulation/protocol';
import type { StudioEnvelope } from '../../src/studio/document';
import { authored, exportStudio, openWorkspace } from './fixtures';
import { openExport, preview, review } from './player-preview-fixtures';

const project = fileURLToPath(new URL('../fixtures/studio/project.json', import.meta.url));
const title = 'Studio · Shared Cast and two sprites';

test.use({ hasTouch: true });

async function openStudio(page: Page, file: Parameters<Locator['setInputFiles']>[0] = project) {
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(file);
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
}

async function color(form: Locator, label: string, value: string) {
  await form.getByRole('combobox', { name: label, exact: true }).selectOption('solid');
  await form.getByLabel(`${label} value`, { exact: true }).fill(value);
}

test('places styled text and shapes, edits shared Cast content and reimports both instances', async ({
  page,
}) => {
  await openStudio(page);
  const stage = page.locator('.studio-stage');
  const cast = page.getByRole('complementary', { name: 'Cast', exact: true });
  const inspector = page.getByRole('region', { name: 'Inspector panel', exact: true });
  const ruler = page.getByRole('slider', { name: 'Score playhead', exact: true });
  await ruler.press('PageUp');
  await expect(ruler).toHaveAttribute('aria-valuenow', '10');
  await stage.press('t');
  const drawing = page.getByRole('group', { name: 'Place text on Stage', exact: true });
  await expect(drawing).toHaveCSS('cursor', 'text');
  await drawing.press('Enter');
  const creation = page.getByRole('dialog', { name: 'Add text to Stage', exact: true });
  await creation.getByRole('textbox', { name: 'Text', exact: true }).fill('Opening note');
  await creation.getByLabel('Font size (px)').fill('24');
  await creation.getByRole('combobox', { name: 'Font weight', exact: true }).selectOption('bold');
  await color(creation, 'Text color', '#a01240');
  await creation.getByRole('button', { name: 'Create content', exact: true }).click();
  await expect(creation).toBeHidden();
  const art = () => stage.locator('.studio-stage-text-content');
  await expect(art()).toHaveText('Opening note');
  await expect(art()).toHaveCSS('font-size', '24px');

  await cast.getByRole('button', { name: 'Opening note', exact: true }).click();
  await cast.getByRole('button', { name: 'Place untimed on Stage', exact: true }).click();
  await expect(art()).toHaveText(['Opening note', 'Opening note']);
  const initial = authored(await exportStudio(page));
  const member = initial.cast.find(({ name }) => name === 'Opening note')!;
  const copies = initial.sprites.filter(({ castId }) => castId === member.id);
  expect(copies).toHaveLength(2);
  expect(copies[0].transform).not.toEqual(copies[1].transform);
  expect(
    initial.spans.filter(({ spriteId }) => copies.some(({ id }) => id === spriteId)),
  ).toMatchObject([{ spriteId: copies[0].id, firstFrame: 10 }]);

  await cast.getByRole('button', { name: 'Edit content', exact: true }).click();
  const form = inspector.getByRole('form', { name: 'Cast content', exact: true });
  await form.getByRole('textbox', { name: 'Text', exact: true }).fill('Shared revision');
  await color(form, 'Text color', '#005588');
  await form.getByRole('button', { name: 'Save content', exact: true }).click();
  await expect(art()).toHaveText(['Shared revision', 'Shared revision']);
  await expect(art().first()).toHaveCSS('color', 'rgb(0, 85, 136)');
  await expect(art().last()).toHaveCSS('color', 'rgb(0, 85, 136)');

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(art()).toHaveText(['Opening note', 'Opening note']);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(art()).toHaveText(['Shared revision', 'Shared revision']);

  await stage.getByRole('button', { name: 'Draw rectangle', exact: true }).click();
  await page.getByRole('group', { name: 'Draw rectangle on Stage', exact: true }).press('Enter');
  await page.getByRole('group', { name: 'Draw rectangle on Stage', exact: true }).press('Escape');
  await cast.getByRole('button', { name: 'Rectangle', exact: true }).click();
  await cast.getByRole('button', { name: 'Edit content', exact: true }).click();
  await color(form, 'Fill', '#45a123');
  await color(form, 'Stroke', '#002244');
  await form.getByLabel('Stroke width (px)').fill('4');
  await form.getByRole('button', { name: 'Save content', exact: true }).click();
  const rectangle = stage.locator('.studio-stage-rectangle');
  await expect(rectangle).toHaveCSS('background-color', 'rgb(69, 161, 35)');
  await expect(rectangle).toHaveCSS('border-top-color', 'rgb(0, 34, 68)');
  await expect(rectangle).toHaveCSS('border-top-width', '4px');

  const saved = await exportStudio(page);
  expect(authored(saved).sprites.filter(({ castId }) => castId === member.id)).toEqual(copies);
  expect(authored(saved).cast.find(({ id }) => id === member.id)?.content).toMatchObject({
    text: 'Shared revision',
    style: { color: '#005588', fontSizePx: 24, fontWeight: 'bold' },
  });
  saved.graph.diagram.name = 'Restored styled project';
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'styled-stage.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(saved)),
  });
  await expect(
    page.getByRole('heading', { name: 'Restored styled project', level: 1 }),
  ).toBeVisible();
  await expect(art()).toHaveText(['Shared revision', 'Shared revision']);
  await expect(rectangle).toHaveCSS('border-top-width', '4px');
  const restored = authored(await exportStudio(page));
  const restoredText = restored.cast.find(({ name }) => name === 'Opening note')!;
  expect(
    restored.sprites
      .filter(({ castId }) => castId === restoredText.id)
      .map(({ transform }) => transform),
  ).toEqual(copies.map(({ transform }) => transform));
});

test('draws a timed Stage button before it has a marker or a Behavior', async ({ page }) => {
  await openWorkspace(page);
  const projectName = 'Button before script';
  const label = 'Open details later';
  await page
    .getByRole('button', { name: /^New diagram\b/ })
    .first()
    .click();
  const newDiagram = page.getByRole('dialog', { name: 'New diagram', exact: true });
  await newDiagram.getByLabel('Template collection').selectOption('studio');
  await newDiagram.getByRole('button', { name: /^Blank Studio\b/ }).click();
  await newDiagram.getByLabel('New diagram name').fill(projectName);
  await newDiagram.getByRole('button', { name: 'Create diagram', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: projectName, exact: true, level: 1 }),
  ).toBeVisible();

  const stage = page.locator('.studio-dock-stage');
  const addButton = stage.getByRole('button', { name: 'Add button', exact: true });
  await expect(addButton).toBeEnabled();
  await addButton.click();
  const drawing = stage.getByRole('group', { name: 'Place button on Stage', exact: true });
  const area = (await drawing.boundingBox())!;
  await page.mouse.move(area.x + area.width * 0.3, area.y + area.height * 0.35);
  await page.mouse.down();
  await page.mouse.move(area.x + area.width * 0.65, area.y + area.height * 0.55, { steps: 6 });
  await page.mouse.up();
  const dialog = page.getByRole('dialog', { name: 'Add button to Stage', exact: true });
  await dialog.getByLabel('Button label', { exact: true }).fill(label);
  await expect(dialog.getByRole('combobox', { name: 'Score marker', exact: true })).toHaveValue('');
  await dialog.getByRole('button', { name: 'Create content', exact: true }).click();
  await expect(dialog).toBeHidden();
  const cast = page.getByRole('complementary', { name: 'Cast', exact: true });
  await expect(cast.getByRole('button', { name: label, exact: true })).toBeVisible();
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  await expect(
    score.getByRole('button', { name: `${label}, Channel 1, frames 0 through 119`, exact: true }),
  ).toBeVisible();

  const original = authored(await exportStudio(page));
  const [member] = original.cast;
  const [sprite] = original.sprites;
  expect(member.content).toEqual({ kind: 'button', text: label });
  expect(original.markers ?? []).toEqual([]);
  expect(original.spans).toMatchObject([{ spriteId: sprite.id, firstFrame: 0, endFrame: 120 }]);

  const stagePreview = page.getByRole('button', { name: 'Preview Stage', exact: true });
  await stagePreview.click();
  const artwork = stage.getByText(label, { exact: true });
  await expect(artwork).toBeVisible();
  const box = (await artwork.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(stage.getByRole('button', { name: label, exact: true })).toHaveCount(0);
  await expect(score.getByText('Ready', { exact: true })).toBeVisible();
  await stagePreview.click();

  await score.getByText('Markers and cues', { exact: true }).click();
  const marker = score.getByRole('form', { name: 'Add Score marker' });
  await marker.getByLabel('Marker name').fill('Details');
  await marker.getByLabel('Marker frame').fill('30');
  await marker.getByRole('button', { name: 'Add marker' }).click();
  await cast.getByRole('button', { name: label, exact: true }).click();
  await cast.getByRole('button', { name: 'Edit content', exact: true }).click();
  const inspector = page.getByRole('region', { name: 'Inspector panel', exact: true });
  const castContent = inspector.getByRole('form', { name: 'Cast content', exact: true });
  const action = castContent.getByRole('combobox', { name: 'Score marker', exact: true });
  await action.selectOption({ label: 'Details' });
  await castContent.getByRole('button', { name: 'Save content', exact: true }).click();
  const linked = authored(await exportStudio(page));
  expect(linked.cast).toMatchObject([
    { id: member.id, content: { action: { kind: 'goto', markerId: linked.markers![0].id } } },
  ]);
  await action.selectOption('');
  await castContent.getByRole('button', { name: 'Save content', exact: true }).click();
  await score.getByRole('button', { name: 'Remove marker Details', exact: true }).click();
  const withoutAction = authored(await exportStudio(page));
  expect(withoutAction.cast).toEqual(original.cast);
  expect(withoutAction.sprites).toEqual(original.sprites);
  expect(withoutAction.spans).toEqual(original.spans);
  expect(withoutAction.markers ?? []).toEqual([]);

  const exportDialog = await openExport(page);
  await review(exportDialog);
  const { tab, player } = await preview(page.context(), exportDialog, projectName);
  try {
    const viewerStage = player.getByRole('region', { name: 'Stage', exact: true });
    await expect(viewerStage.getByText(label, { exact: true })).toBeVisible();
    await expect(viewerStage.getByRole('button', { name: label, exact: true })).toHaveCount(0);
  } finally {
    await tab.close();
  }

  await page.keyboard.press('Escape');
  await expect(exportDialog).toBeHidden();
  await stage.getByRole('button', { name: `Select sprite ${label}`, exact: true }).click();
  const behaviors = inspector.getByRole('region', {
    name: `Sprite Behaviors for ${label}`,
    exact: true,
  });
  await behaviors.getByRole('button', { name: 'New Behavior', exact: true }).click();
  await behaviors.getByRole('textbox', { name: 'Name', exact: true }).fill('Dim on activation');
  await behaviors
    .getByRole('textbox', { name: 'Visual Nerve Script · v4', exact: true })
    .fill('on spriteActivated\n  set opacity of sprite to 60\nend');
  await behaviors.getByRole('button', { name: 'Save source', exact: true }).click();
  await behaviors.getByRole('button', { name: 'Review saved source', exact: true }).click();
  await behaviors.getByRole('button', { name: 'Allow saved source', exact: true }).click();
  await behaviors.getByRole('button', { name: 'Attach Behavior', exact: true }).click();
  await stagePreview.click();
  await stage.getByRole('button', { name: label, exact: true }).click();
  await expect(stage.locator(`[data-sprite-id="${sprite.id}"]`)).toHaveCSS('opacity', '0.6');
});

test('a Stage button jumps to its saved marker by mouse, touch and keyboard in Preview and Player', async ({
  page,
}) => {
  const playable = JSON.parse(await readFile(project, 'utf8')) as StudioEnvelope;
  delete authored(playable).behaviorInstances;
  await openStudio(page, {
    name: 'stage-marker-player.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(playable)),
  });
  const stage = page.locator('.studio-stage');
  const score = page.getByRole('region', { name: 'Score controls', exact: true });
  await score.getByText('Markers and cues', { exact: true }).click();
  const marker = score.getByRole('form', { name: 'Add Score marker' });
  await marker.getByLabel('Marker name').fill('Review loaded');
  await marker.getByLabel('Marker frame').fill('30');
  await marker.getByRole('button', { name: 'Add marker' }).click();
  const cue = score.getByRole('form', { name: 'Add Score cue' });
  await cue.getByLabel('Cue frame').fill('30');
  await cue.getByLabel('Signal name').fill('stage-review');
  await cue.getByRole('button', { name: 'Add cue' }).click();

  await stage.getByRole('button', { name: 'Add button', exact: true }).click();
  await page.getByRole('group', { name: 'Place button on Stage', exact: true }).press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Add button to Stage', exact: true });
  await dialog.getByRole('textbox', { name: 'Button label', exact: true }).fill('Open review');
  const options = dialog.getByRole('combobox', { name: 'Score marker', exact: true });
  const target = await options.getByRole('option', { name: /Review loaded/ }).getAttribute('value');
  await options.selectOption(target!);
  await dialog.getByRole('button', { name: 'Create content', exact: true }).click();
  await expect(dialog).toBeHidden();
  const button = stage.getByRole('button', { name: 'Open review', exact: true });
  await expect(button).toHaveCount(0);
  await expect(
    stage.getByRole('button', { name: 'Select sprite Open review', exact: true }),
  ).toBeVisible();
  const saved = authored(await exportStudio(page));
  expect(saved.cast.find(({ name }) => name === 'Open review')?.content).toEqual({
    kind: 'button',
    text: 'Open review',
    action: { kind: 'goto', markerId: target },
  });
  await score.getByRole('button', { name: 'Remove marker Review loaded', exact: true }).click();
  await expect(
    page.getByRole('region', { name: 'Score panel', exact: true }).getByRole('alert'),
  ).toContainText(/Review loaded.*Open review/);

  await page.getByRole('button', { name: 'Preview Stage', exact: true }).click();
  for (const activate of [() => button.click(), () => button.tap(), () => button.press('Enter')]) {
    await activate();
    await expect(score.getByText('Waiting for stage-review', { exact: true })).toBeVisible();
    await expect(score.getByText('Live frame 30', { exact: true })).toBeVisible();
    await score.getByRole('button', { name: 'Stop run', exact: true }).click();
    await expect(score.getByText('Ready', { exact: true })).toBeVisible();
  }

  await page.getByRole('button', { name: 'Stage fullscreen', exact: true }).click();
  await button.press('Space');
  await expect(page.getByRole('button', { name: 'Pause Stage', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Exit fullscreen', exact: true }).click();
  await expect(score.getByText('Waiting for stage-review', { exact: true })).toBeVisible();
  await expect(score.getByText('Live frame 30', { exact: true })).toBeVisible();
  await score.getByRole('button', { name: 'Stop run', exact: true }).click();
  expect(authored(await exportStudio(page))).toEqual(saved);

  const member = saved.cast.find(({ name }) => name === 'Open review')!;
  const sprite = saved.sprites.find(({ castId }) => castId === member.id)!;
  await page.context().addInitScript(() => {
    const observed = window as Window & { markerButtonState?: StudioRunState };
    window.Worker = class extends window.Worker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        this.addEventListener('message', ({ data }: MessageEvent<StudioWorkerUpdate>) => {
          if (data.kind === 'studio-state') observed.markerButtonState = data.state;
        });
      }
    };
  });
  const exportDialog = await openExport(page);
  await review(exportDialog);
  const { tab, player } = await preview(page.context(), exportDialog, title);
  try {
    await player.getByRole('button', { name: 'Open review', exact: true }).press('Enter');
    await expect(player.getByText('Live frame 30', { exact: true })).toBeVisible();
    await expect(player.getByText('Score waiting', { exact: true })).toBeVisible();
    await expect
      .poll(() =>
        tab.evaluate(
          () => (window as Window & { markerButtonState?: StudioRunState }).markerButtonState,
        ),
      )
      .toMatchObject({
        inputs: [{ intent: { kind: 'sprite-activate', spriteId: sprite.id, input: 'keyboard' } }],
        trace: expect.arrayContaining([
          expect.objectContaining({
            kind: 'spriteActivation',
            spriteId: sprite.id,
            input: 'keyboard',
            outcome: 'handled',
          }),
        ]),
      });
  } finally {
    await tab.close();
  }
});
