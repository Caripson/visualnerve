import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';
import type { StudioRunState, StudioWorkerUpdate } from '../../src/simulation/protocol';
import type { StudioEnvelope } from '../../src/studio/document';
import {
  authored,
  dragCastMemberToStage,
  dragStudioItem,
  exportStudio,
  openWorkspace,
  unlockStudioWorkspace,
} from './fixtures';
import { openExport, preview, review } from './player-preview-fixtures';
import { injectStudioWriteFault, type StudioWriteTestWindow } from './studio-write-fault-fixtures';

const project = fileURLToPath(new URL('../fixtures/studio/project.json', import.meta.url));
const title = 'Studio · Shared Cast and two sprites';

test.use({ hasTouch: true });

async function openStudio(page: Page, file: Parameters<Locator['setInputFiles']>[0] = project) {
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(file);
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
}

async function openBlankStudio(page: Page, name: string) {
  const password = await openWorkspace(page);
  await page
    .getByRole('button', { name: /^New diagram\b/ })
    .first()
    .click();
  const dialog = page.getByRole('dialog', { name: 'New diagram', exact: true });
  await dialog.getByLabel('Template collection').selectOption('studio');
  await dialog.getByRole('button', { name: /^Blank Studio\b/ }).click();
  await dialog.getByLabel('New diagram name').fill(name);
  await dialog.getByRole('button', { name: 'Create diagram', exact: true }).click();
  await expect(page.getByRole('heading', { name, exact: true, level: 1 })).toBeVisible();
  return password;
}

async function color(form: Locator, label: string, value: string) {
  await form.getByRole('combobox', { name: label, exact: true }).selectOption('solid');
  await form.getByLabel(`${label} value`, { exact: true }).fill(value);
}

function readStageDraft(entry: Locator) {
  return entry.evaluate((element) => {
    const field = element.getBoundingClientRect();
    const stage = element.closest('.studio-stage-surface')!;
    const bounds = stage.getBoundingClientRect();
    const viewport = stage.querySelector('.react-flow__viewport')!;
    const camera = new DOMMatrixReadOnly(getComputedStyle(viewport).transform);
    return {
      clipping: Math.max(
        bounds.left - field.left,
        field.right - bounds.right,
        bounds.top - field.top,
        field.bottom - bounds.bottom,
        0,
      ),
      zoom: camera.a,
      transform: {
        xPx: Math.round((field.left - bounds.left - camera.e) / camera.a),
        yPx: Math.round((field.top - bounds.top - camera.f) / camera.a),
        widthPx: Math.round(field.width / camera.a),
        heightPx: Math.round(field.height / camera.a),
      },
    };
  });
}

async function clickScoreCell(
  score: Locator,
  channelId: string,
  frame: number,
  frameCount: number,
) {
  const lane = score.locator(`[data-channel-id="${channelId}"]`);
  const row = (await lane.boundingBox())!;
  await lane.click({
    position: { x: ((frame + 0.5) * row.width) / frameCount, y: row.height / 2 },
  });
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
  const inline = stage.getByRole('form', { name: 'Add text to Stage', exact: true });
  const inlineText = inline.getByRole('textbox', { name: 'Text', exact: true });
  await expect(inlineText).toBeFocused();
  await inlineText.fill('Opening note');
  await inlineText.press('ArrowLeft');

  const settings = inline.getByRole('button', { name: 'Content settings', exact: true });
  await settings.click();
  const creation = page.getByRole('dialog', { name: 'Add text to Stage', exact: true });
  await expect(creation).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(inlineText).toBeFocused();
  await expect(inlineText).toHaveValue('Opening note');
  expect(
    await inlineText.evaluate((field: HTMLTextAreaElement) => [
      field.selectionStart,
      field.selectionEnd,
    ]),
  ).toEqual([11, 11]);
  await settings.click();
  await expect(creation.getByRole('textbox', { name: 'Text', exact: true })).toHaveValue(
    'Opening note',
  );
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
  const { widthPx, heightPx } = copies[0].transform;
  expect(member.content).toMatchObject({ intrinsicSize: { widthPx, heightPx } });
  expect(copies[0].transform).not.toEqual(copies[1].transform);
  expect(
    initial.spans.filter(({ spriteId }) => copies.some(({ id }) => id === spriteId)),
  ).toMatchObject([{ spriteId: copies[0].id, firstFrame: 10 }]);

  const editContent = cast.getByRole('button', { name: 'Edit content', exact: true });
  await expect(editContent.locator('svg[aria-hidden="true"]')).toBeVisible();
  await expect(editContent).toHaveAttribute('title', 'Edit content');
  await expect(editContent).toHaveText('');
  await editContent.press('Enter');
  const form = inspector.getByRole('form', { name: 'Cast content', exact: true });
  await expect(form).toBeVisible();
  await inspector.getByRole('button', { name: 'Sprite', exact: true }).press('Enter');
  const editFromSprite = inspector.getByRole('button', { name: 'Edit Cast content', exact: true });
  await expect(editFromSprite).toHaveAttribute('title', 'Edit Cast content');
  await expect(editFromSprite).toHaveText('');
  await expect(editFromSprite.locator('svg[aria-hidden="true"]')).toBeVisible();
  await editFromSprite.press('Enter');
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
    intrinsicSize: { widthPx, heightPx },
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

test('draws a timed Stage button without automatically linking an existing marker', async ({
  page,
}) => {
  const projectName = 'Button before script';
  const label = 'Open details later';
  await openBlankStudio(page, projectName);

  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  await score.getByText('Markers and cues', { exact: true }).click();
  const marker = score.getByRole('form', { name: 'Add Score marker' });
  await marker.getByLabel('Marker name').fill('Details');
  await marker.getByLabel('Marker frame').fill('30');
  await marker.getByRole('button', { name: 'Add marker' }).click();
  await expect(
    score.getByRole('button', { name: 'Remove marker Details', exact: true }),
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
  const inline = stage.getByRole('form', { name: 'Add button to Stage', exact: true });
  const caption = inline.getByRole('textbox', { name: 'Button label', exact: true });
  await expect(caption).toBeFocused();
  await caption.fill(label);
  await caption.press('Enter');
  await expect(inline).toBeHidden();
  const cast = page.getByRole('complementary', { name: 'Cast', exact: true });
  await expect(cast.getByRole('button', { name: label, exact: true })).toBeVisible();
  await expect(
    score.getByRole('button', { name: `${label}, Channel 1, frames 0 through 119`, exact: true }),
  ).toBeVisible();

  const original = authored(await exportStudio(page));
  const [member] = original.cast;
  const [sprite] = original.sprites;
  const { widthPx, heightPx } = sprite.transform;
  expect(member.content).toEqual({
    kind: 'button',
    text: label,
    intrinsicSize: { widthPx, heightPx },
  });
  expect(original.markers).toMatchObject([{ frame: 30, name: 'Details' }]);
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

  await cast.getByRole('button', { name: label, exact: true }).click();
  await cast.getByRole('button', { name: 'Edit content', exact: true }).click();
  const inspector = page.getByRole('region', { name: 'Inspector panel', exact: true });
  const castContent = inspector.getByRole('form', { name: 'Cast content', exact: true });
  const action = castContent.getByRole('combobox', { name: 'Score marker', exact: true });
  await action.selectOption({ label: 'Details' });
  await castContent.getByRole('button', { name: 'Save content', exact: true }).click();
  const linked = authored(await exportStudio(page));
  expect(linked.cast).toMatchObject([
    {
      id: member.id,
      content: {
        intrinsicSize: { widthPx, heightPx },
        action: { kind: 'goto', markerId: linked.markers![0].id },
      },
    },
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
  const attachBehavior = behaviors.getByRole('button', { name: 'Attach Behavior', exact: true });
  await expect(attachBehavior.locator('svg[aria-hidden="true"]')).toBeVisible();
  await expect(attachBehavior).toBeEnabled();
  await attachBehavior.focus();
  await expect(attachBehavior).toBeFocused();
  await attachBehavior.press('Enter');
  await expect(behaviors.getByRole('checkbox', { name: 'Enabled', exact: true })).toBeChecked();
  await stagePreview.click();
  await stage.getByRole('button', { name: label, exact: true }).click();
  await expect(stage.locator(`[data-sprite-id="${sprite.id}"]`)).toHaveCSS('opacity', '0.6');
});

test('reveals a newly drawn Stage sprite in the visible Score timeline', async ({ page }) => {
  await openBlankStudio(page, 'Rectangle with a visible Score placement');
  const stage = page.locator('.studio-dock-stage');
  const cast = page.getByRole('complementary', { name: 'Cast', exact: true });
  const castDock = page.getByRole('region', { name: 'Cast panel', exact: true });
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const ruler = score.getByRole('slider', { name: 'Score playhead', exact: true });
  const castMemberIsVisible = (member: Locator) =>
    member.evaluate((element) => {
      const bounds = element.getBoundingClientRect();
      const list = element.closest('.studio-cast-list')!.getBoundingClientRect();
      const panel = element.closest('.studio-cast-panel')!.getBoundingClientRect();
      const dock = element
        .closest('.workspace-studio-cast, .studio-dock-panel-content')!
        .getBoundingClientRect();
      return (
        bounds.top >= Math.max(list.top, panel.top, dock.top) - 1 &&
        bounds.bottom <= Math.min(list.bottom, panel.bottom, dock.bottom) + 1 &&
        element.contains(
          document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2),
        )
      );
    });
  const outsideCastScroll = () =>
    page.evaluate(() => [
      window.scrollY,
      document.querySelector('.sidebar .diagram-list')?.scrollTop,
    ]);
  const placementIsVisible = (placement: Locator) =>
    placement.evaluate((element) => {
      const bounds = element.getBoundingClientRect();
      const port = element.closest('.studio-score-scroll')!;
      const portBounds = port.getBoundingClientRect();
      const workspace = element.closest('.studio-score-workspace')!.getBoundingClientRect();
      const ruler = port.querySelector('.studio-score-ruler')!.getBoundingClientRect();
      const label = element
        .closest('.studio-score-row')!
        .querySelector('.studio-score-channel-header')!;
      const left = Math.max(bounds.left, portBounds.left, label.getBoundingClientRect().right);
      const right = Math.min(bounds.right, portBounds.left + port.clientWidth, workspace.right);
      const top = Math.max(bounds.top, ruler.bottom, workspace.top);
      const bottom = Math.min(bounds.bottom, portBounds.top + port.clientHeight, workspace.bottom);
      return (
        right > left &&
        bottom - top >= bounds.height - 1 &&
        element.contains(document.elementFromPoint((left + right) / 2, (top + bottom) / 2))
      );
    });

  await expect(score).toBeVisible();
  const originalScroll = await outsideCastScroll();
  await stage.getByRole('button', { name: 'Draw rectangle', exact: true }).click();
  const drawing = stage.getByRole('group', { name: 'Draw rectangle on Stage', exact: true });
  const area = (await drawing.boundingBox())!;
  await page.mouse.move(area.x + area.width * 0.28, area.y + area.height * 0.25);
  await page.mouse.down();
  await page.mouse.move(area.x + area.width * 0.69, area.y + area.height * 0.59, { steps: 8 });
  await page.mouse.up();

  const rectangle = score.getByRole('button', { name: /^Rectangle, Channel 1, frames 0 through / });
  await expect(rectangle).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => placementIsVisible(rectangle)).toBe(true);
  await expect(drawing).toBeFocused();
  await expect(stage.locator('.studio-stage-sprite[data-selected="true"]')).toBeVisible();
  const castRectangle = cast.getByRole('button', { name: 'Rectangle', exact: true });
  await expect(castRectangle).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => castMemberIsVisible(castRectangle)).toBe(true);
  const castHeader = [
    castDock.getByRole('heading', { name: 'Cast', exact: true }),
    castDock.getByRole('button', { name: 'Move Cast panel', exact: true }),
    castDock.getByRole('combobox', { name: 'Dock Cast panel', exact: true }),
    castDock.getByRole('button', { name: 'Maximize Cast panel', exact: true }),
    castDock.getByRole('button', { name: 'Close Cast panel', exact: true }),
  ];
  await expect
    .poll(() =>
      Promise.all(
        castHeader.map((control) =>
          control.evaluate((element) => {
            const { x, y, width, height } = element.getBoundingClientRect();
            return element.contains(document.elementFromPoint(x + width / 2, y + height / 2));
          }),
        ),
      ),
    )
    .toEqual([true, true, true, true, true]);
  await expect(drawing).toBeFocused();
  expect(await outsideCastScroll()).toEqual(originalScroll);

  const windowMenu = page.getByRole('button', { name: 'Window', exact: true });
  const search = cast.getByRole('searchbox', { name: 'Search Cast by name', exact: true });
  await search.fill('Rectangle');
  await ruler.press('End');
  const frame = Number(await ruler.getAttribute('aria-valuenow'));
  await windowMenu.press('Enter');
  await page.getByRole('button', { name: 'Close Score', exact: true }).press('Enter');
  await expect(score).toBeHidden();
  await windowMenu.press('Enter');
  await page.getByRole('button', { name: 'Close Cast', exact: true }).press('Enter');
  await expect(cast).toBeHidden();
  await stage.getByRole('button', { name: 'Draw circle', exact: true }).click();
  await stage.getByRole('group', { name: 'Draw circle on Stage', exact: true }).press('Enter');
  await expect(score).toBeHidden();
  await expect(cast).toBeHidden();
  await windowMenu.press('Enter');
  await page.getByRole('button', { name: 'Open Score', exact: true }).press('Enter');
  const circle = score.getByRole('button', {
    name: new RegExp(`^Circle, Circle, frames ${frame} through `),
  });
  await expect(circle).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => placementIsVisible(circle)).toBe(true);

  await windowMenu.press('Enter');
  await page.getByRole('button', { name: 'Open Cast', exact: true }).press('Enter');
  await castDock
    .getByRole('combobox', { name: 'Dock Cast panel', exact: true })
    .selectOption('floating');
  await expect(castDock).toHaveAttribute('data-dock', 'floating');
  await expect(search).toHaveValue('Rectangle');
  const castCircle = cast.getByRole('button', { name: 'Circle', exact: true });
  await expect(castCircle).toHaveCount(0);
  await search.fill('');
  await expect(castCircle).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => castMemberIsVisible(castCircle)).toBe(true);
  await expect(search).toBeFocused();

  const saved = authored(await exportStudio(page));
  expect(saved.cast).toMatchObject([
    { content: { kind: 'shape', shape: 'rectangle' } },
    { content: { kind: 'shape', shape: 'ellipse' } },
  ]);
  const ids = saved.cast.map(
    (member) => saved.sprites.find(({ castId }) => castId === member.id)!.id,
  );
  expect(saved.spans).toMatchObject([
    { spriteId: ids[0], firstFrame: 0 },
    { spriteId: ids[1], firstFrame: frame },
  ]);
});

test('reuses Stage-drawn text and button bounds on Stage and Score after reopening', async ({
  page,
}) => {
  const password = await openBlankStudio(page, 'Reusable Stage artwork');
  const stage = page.locator('.studio-dock-stage');
  const cast = page.getByRole('complementary', { name: 'Cast', exact: true });
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const sceneSettings = score.getByLabel('Scene settings', { exact: true });
  await sceneSettings.click();
  await score.getByLabel('Scene length in frames', { exact: true }).fill('32');
  await score.getByRole('button', { name: 'Save scene', exact: true }).click();
  await sceneSettings.click();
  const artwork = [
    { kind: 'text', label: 'Opening note', field: 'Text', top: 0.2 },
    { kind: 'button', label: 'Continue to details', field: 'Button label', top: 0.55 },
  ] as const;
  for (const { kind, label, field, top } of artwork) {
    await stage.getByRole('button', { name: `Add ${kind}`, exact: true }).click();
    const tool = stage.getByRole('group', { name: `Place ${kind} on Stage`, exact: true });
    const area = (await tool.boundingBox())!;
    const from = { x: area.x + area.width * 0.25, y: area.y + area.height * top };
    const to = { x: area.x + area.width * 0.66, y: area.y + area.height * (top + 0.21) };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 6 });
    await page.mouse.up();
    const inline = stage.getByRole('form', { name: `Add ${kind} to Stage`, exact: true });
    const entry = inline.getByRole('textbox', { name: field, exact: true });
    await expect(entry).toBeFocused();
    const box = (await entry.boundingBox())!;
    expect(Math.abs(box.x - from.x)).toBeLessThan(2);
    expect(Math.abs(box.y - from.y)).toBeLessThan(2);
    expect(Math.abs(box.x + box.width - to.x)).toBeLessThan(2);
    expect(Math.abs(box.y + box.height - to.y)).toBeLessThan(2);
    await entry.fill(label);
    await page.mouse.click(area.x + area.width * 0.85, area.y + area.height * 0.15);
    await expect(inline).toBeHidden();
  }

  const original = authored(await exportStudio(page));
  for (const { label } of artwork) {
    const sprite = original.sprites.find(({ name }) => name === label)!;
    const { widthPx, heightPx } = sprite.transform;
    expect({ widthPx, heightPx }).not.toEqual({ widthPx: 180, heightPx: 80 });
    expect(original.cast.find(({ id }) => id === sprite.castId)?.content).toMatchObject({
      intrinsicSize: { widthPx, heightPx },
    });
    const select = stage.getByRole('button', { name: `Select sprite ${label}`, exact: true });
    await select.click();
    await stage
      .getByRole('button', { name: `Resize width of ${label}`, exact: true })
      .press('Shift+ArrowRight');
    const resized = authored(await exportStudio(page)).sprites.find(({ id }) => id === sprite.id)!;
    expect(resized.transform).toMatchObject({ widthPx: widthPx + 10, heightPx });
    await select.press('Delete');
    await page
      .getByRole('dialog', { name: 'Remove sprite', exact: true })
      .getByRole('button', { name: 'Confirm sprite removal', exact: true })
      .click();
    await expect(select).toHaveCount(0);
  }
  const removed = authored(await exportStudio(page));
  expect(removed.sprites).toEqual([]);
  expect(removed.cast).toEqual(original.cast);
  await page.reload();
  await unlockStudioWorkspace(page, password);

  for (const { label } of artwork) {
    const sprite = original.sprites.find(({ name }) => name === label)!;
    const { widthPx, heightPx } = sprite.transform;
    const member = cast.getByRole('button', { name: label, exact: true });
    await score.getByRole('slider', { name: 'Score playhead', exact: true }).press('Home');
    await dragCastMemberToStage(page, member);
    await expect(
      stage.getByRole('button', { name: `Select sprite ${label}`, exact: true }),
    ).toBeVisible();
    await score.getByRole('button', { name: 'Add channel', exact: true }).click();
    const channelId = authored(await exportStudio(page)).channels.at(-1)!.id;
    const lane = score.locator(`[data-channel-id="${channelId}"]`);
    await dragStudioItem(page, member, lane, { x: 0.35, y: 0.5 });
    await expect(lane.getByRole('button', { name: new RegExp(`^${label},`) })).toBeVisible();

    const reused = authored(await exportStudio(page));
    const placements = reused.sprites.filter(({ castId }) => castId === sprite.castId);
    expect(placements).toHaveLength(2);
    for (const placement of placements) {
      expect(placement.id).not.toBe(sprite.id);
      expect(placement.transform).toMatchObject({ widthPx, heightPx });
    }
    expect(
      reused.spans.filter(({ spriteId }) => placements.some(({ id }) => id === spriteId)),
    ).toMatchObject([
      { spriteId: placements[0].id, firstFrame: 0 },
      { channelId, spriteId: placements[1].id },
    ]);
  }
});

test('cancels or saves inline Stage text with the keyboard in one Score edit', async ({ page }) => {
  await openBlankStudio(page, 'Inline caption');
  const original = authored(await exportStudio(page));
  const stage = page.locator('.studio-dock-stage').locator('.studio-stage');
  const ruler = page.getByRole('slider', { name: 'Score playhead', exact: true });
  await ruler.press('PageUp');
  const text = stage
    .getByRole('form', { name: 'Add text to Stage', exact: true })
    .getByLabel('Text');
  const start = async () => {
    await stage.press('t');
    const placement = stage.getByRole('group', { name: 'Place text on Stage', exact: true });
    await placement.press('ArrowRight');
    await placement.press('Enter');
    await expect(text).toBeFocused();
  };

  await start();
  await text.fill('Discard me');
  await text.press('Escape');
  await expect(text).toBeHidden();
  await expect(stage).toBeFocused();
  expect(authored(await exportStudio(page))).toEqual(original);

  await start();
  await text.fill('First line');
  await text.press('End');
  await text.press('Enter');
  await text.pressSequentially('Second line');
  await expect(text).toHaveValue('First line\nSecond line');
  await ruler.press('PageUp');
  await expect(ruler).toHaveAttribute('aria-valuenow', '20');
  await text.press('Control+Enter');
  await expect(text).toBeHidden();
  await expect(ruler).toHaveAttribute('aria-valuenow', '10');
  const timed = authored(await exportStudio(page));
  expect(timed.cast).toMatchObject([
    { content: { kind: 'text', text: 'First line\nSecond line' } },
  ]);
  expect(timed.sprites).toMatchObject([{ castId: timed.cast[0].id, name: 'First line' }]);
  expect(timed.spans).toMatchObject([{ spriteId: timed.sprites[0].id, firstFrame: 10 }]);
  await expect(page.getByRole('button', { name: /^First line, Channel 1,/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(authored(await exportStudio(page))).toEqual(original);
});

for (const kind of ['text', 'button'] as const) {
  test(`keeps a drawn Stage ${kind} and its Score frame when the encrypted save fails`, async ({
    page,
    context,
  }) => {
    const text = kind === 'text';
    const name = text ? 'Retry this caption' : 'Open the review';
    const label = text ? 'Text' : 'Button label';
    const password = await openBlankStudio(page, `Retry Stage ${kind}`);
    const stage = page.locator('.studio-dock-stage .studio-stage');
    const ruler = page.getByRole('slider', { name: 'Score playhead', exact: true });
    if (!text) {
      const score = page.getByRole('region', { name: 'Score controls', exact: true });
      await score.getByText('Markers and cues', { exact: true }).click();
      const marker = score.getByRole('form', { name: 'Add Score marker' });
      await marker.getByLabel('Marker name').fill('Review loaded');
      await marker.getByLabel('Marker frame').fill('30');
      await marker.getByRole('button', { name: 'Add marker' }).click();
    }
    const before = await exportStudio(page);
    const markerId = authored(before).markers?.[0]?.id;
    await ruler.press('PageUp');
    await expect(ruler).toHaveAttribute('aria-valuenow', '10');
    if (text) await stage.press('t');
    else await stage.getByRole('button', { name: 'Add button', exact: true }).click();
    const drawing = stage.getByRole('group', { name: `Place ${kind} on Stage`, exact: true });
    await drawing.press('ArrowRight');
    await drawing.press('Enter');
    const inline = stage.getByRole('form', { name: `Add ${kind} to Stage`, exact: true });
    const stageField = inline.getByRole('textbox', { name: label, exact: true });
    await stageField.fill(name);
    const { transform } = await readStageDraft(stageField);
    await ruler.press('PageUp');
    await expect(ruler).toHaveAttribute('aria-valuenow', '20');
    const editor = text
      ? inline
      : page.getByRole('dialog', { name: 'Add button to Stage', exact: true });
    if (!text) {
      await stage.getByRole('button', { name: 'Content settings', exact: true }).click();
      await editor
        .getByRole('combobox', { name: 'Score marker', exact: true })
        .selectOption(markerId!);
    }
    const field = editor.getByRole('textbox', { name: label, exact: true });
    const save = stage.or(editor).getByRole('button', { name: 'Create content', exact: true });
    const sprite = stage.getByRole('button', { name: `Select sprite ${name}`, exact: true });
    const fault = text ? 'abort' : 'quota';
    await injectStudioWriteFault(page, fault, 'diagrams');
    await save.press('Enter');
    await expect
      .poll(() => page.evaluate(() => (window as StudioWriteTestWindow).studioWriteProbe))
      .toMatchObject({ aborted: true, committed: false, recordSucceeded: text });
    await expect(field).toHaveValue(name);
    await expect(stage.or(editor).getByRole('alert')).toHaveText(
      text ? 'Encrypted workspace transaction aborted.' : 'Injected Studio write quota failure.',
    );
    await expect(sprite).toHaveCount(0);
    await expect(ruler).toHaveAttribute('aria-valuenow', '20');
    if (text) {
      const windows = page.getByRole('button', { name: 'Window', exact: true });
      await windows.click();
      await page.getByRole('button', { name: 'Close Stage', exact: true }).click();
      await expect(inline).toBeHidden();
      await windows.click();
      await page.getByRole('button', { name: 'Open Stage', exact: true }).click();
      await expect(field).toHaveValue(name);
      await expect(stage.getByRole('alert')).toHaveText('Encrypted workspace transaction aborted.');
    } else
      await expect(editor.getByRole('combobox', { name: 'Score marker', exact: true })).toHaveValue(
        markerId!,
      );

    const sibling = await context.newPage();
    let savedBeforeRetry: StudioEnvelope;
    try {
      await sibling.goto(page.url());
      await unlockStudioWorkspace(sibling, password);
      savedBeforeRetry = await exportStudio(sibling);
      expect(authored(savedBeforeRetry)).toEqual(authored(before));
    } finally {
      await sibling.close();
    }

    await save.press('Enter');
    await expect(editor).toBeHidden();
    await expect(sprite).toBeVisible();
    await expect(ruler).toHaveAttribute('aria-valuenow', '10');
    const saved = await exportStudio(page);
    const authoredResult = authored(saved);
    const [member] = authoredResult.cast;
    expect(saved.graph.diagram.version).toBe(savedBeforeRetry.graph.diagram.version + 1);
    expect(authoredResult.cast).toHaveLength(1);
    expect(member.content).toMatchObject({
      kind,
      text: name,
      ...(!text && { action: { kind: 'goto', markerId } }),
    });
    expect(authoredResult.sprites).toMatchObject([{ castId: member.id, name, transform }]);
    expect(authoredResult.spans).toMatchObject([
      { spriteId: authoredResult.sprites[0].id, firstFrame: 10 },
    ]);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    expect(authored(await exportStudio(page))).toEqual(authored(before));
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
    await page.reload();
    await unlockStudioWorkspace(page, password);
    expect(authored(await exportStudio(page))).toEqual(authoredResult);
  });
}

for (const shape of ['rectangle', 'circle'] as const) {
  test(`retries a drawn ${shape} at its original Score cell after a failed save`, async ({
    page,
    context,
  }) => {
    const circle = shape === 'circle';
    const name = circle ? 'Circle' : 'Rectangle';
    const password = await openBlankStudio(page, `Retry ${name}`);
    const stage = page.locator('.studio-dock-stage .studio-stage');
    const score = page.getByRole('region', { name: 'Score panel', exact: true });
    const ruler = score.getByRole('slider', { name: 'Score playhead', exact: true });
    await score.getByRole('button', { name: 'Add channel', exact: true }).click();
    const before = await exportStudio(page);
    const initial = authored(before);
    const [targetChannel, soloChannel] = initial.channels;
    const solo = score.getByRole('button', {
      name: `Solo channel ${soloChannel.name}`,
      exact: true,
    });
    await solo.click();
    await clickScoreCell(score, targetChannel.id, 10, initial.scenes[0].frameCount);
    await expect(ruler).toHaveAttribute('aria-valuenow', '10');
    await expect(solo).toHaveAttribute('aria-pressed', 'true');

    await stage.getByRole('button', { name: `Draw ${shape}`, exact: true }).click();
    const drawing = stage.getByRole('group', { name: `Draw ${shape} on Stage`, exact: true });
    const outline = drawing.locator('.studio-shape-outline');
    if (circle) {
      await drawing.press('Shift+ArrowRight');
    } else {
      const bounds = (await drawing.boundingBox())!;
      await page.mouse.move(bounds.x + bounds.width * 0.3, bounds.y + bounds.height * 0.3);
      await page.mouse.down();
      await page.mouse.move(bounds.x + bounds.width * 0.57, bounds.y + bounds.height * 0.53, {
        steps: 6,
      });
    }
    const { transform } = await readStageDraft(outline);
    await injectStudioWriteFault(page, circle ? 'quota' : 'abort', 'diagrams');
    if (circle) await drawing.press('Enter');
    else await page.mouse.up();
    await expect
      .poll(() => page.evaluate(() => (window as StudioWriteTestWindow).studioWriteProbe))
      .toMatchObject({ aborted: true, committed: false, recordSucceeded: !circle });

    const retry = stage.getByRole('button', { name: 'Retry save', exact: true });
    await expect(retry).toBeVisible();
    await expect(retry).toHaveAttribute('title', 'Retry save');
    await expect(retry.locator('svg[aria-hidden="true"]')).toBeVisible();
    await expect(stage.getByRole('alert')).toHaveText(
      circle ? 'Injected Studio write quota failure.' : 'Encrypted workspace transaction aborted.',
    );
    expect((await readStageDraft(outline)).transform).toEqual(transform);
    await expect(
      stage.getByRole('button', { name: `Select sprite ${name}`, exact: true }),
    ).toHaveCount(0);
    await expect(solo).toHaveAttribute('aria-pressed', 'true');
    await ruler.press('PageUp');
    await expect(ruler).toHaveAttribute('aria-valuenow', '20');
    if (!circle) {
      const windows = page.getByRole('button', { name: 'Window', exact: true });
      await windows.click();
      await page.getByRole('button', { name: 'Close Stage', exact: true }).click();
      await expect(drawing).toBeHidden();
      await windows.click();
      await page.getByRole('button', { name: 'Open Stage', exact: true }).click();
      await expect(retry).toBeVisible();
      expect((await readStageDraft(outline)).transform).toEqual(transform);
    }

    const sibling = await context.newPage();
    let savedBeforeRetry: StudioEnvelope;
    try {
      await sibling.goto(page.url());
      await unlockStudioWorkspace(sibling, password);
      savedBeforeRetry = await exportStudio(sibling);
      expect(authored(savedBeforeRetry)).toEqual(initial);
    } finally {
      await sibling.close();
    }

    if (circle) await retry.press('Enter');
    else await retry.click();
    await expect(retry).toBeHidden();
    await expect(ruler).toHaveAttribute('aria-valuenow', '10');
    await expect(solo).toHaveAttribute('aria-pressed', 'false');
    await expect(
      stage.getByRole('button', { name: `Select sprite ${name}`, exact: true }),
    ).toBeVisible();
    const saved = await exportStudio(page);
    expect(saved.graph.diagram.version).toBe(savedBeforeRetry.graph.diagram.version + 1);
    const authoredResult = authored(saved);
    const [member] = authoredResult.cast;
    const [sprite] = authoredResult.sprites;
    const [span] = authoredResult.spans;
    expect(authoredResult.cast).toHaveLength(1);
    expect(authoredResult.channels).toEqual(initial.channels);
    expect(member.content).toMatchObject({
      kind: 'shape',
      shape: circle ? 'ellipse' : 'rectangle',
      intrinsicSize: { widthPx: transform.widthPx, heightPx: transform.heightPx },
    });
    expect(authoredResult.sprites).toMatchObject([{ castId: member.id, name, transform }]);
    expect(authoredResult.spans).toMatchObject([
      { spriteId: sprite.id, channelId: targetChannel.id, firstFrame: 10 },
    ]);
    await expect(score.locator(`[data-span-id="${span.id}"]`).getByRole('button')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await drawing.press('Escape');
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    expect(authored(await exportStudio(page))).toEqual(initial);
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
    await page.reload();
    await unlockStudioWorkspace(page, password);
    expect(authored(await exportStudio(page))).toEqual(authoredResult);
  });
}

test('discards the outline of a shape whose save failed', async ({ page }) => {
  await openBlankStudio(page, 'Discard failed drawing');
  const before = authored(await exportStudio(page));
  const stage = page.locator('.studio-dock-stage .studio-stage');
  await stage.getByRole('button', { name: 'Draw rectangle', exact: true }).click();
  const drawing = stage.getByRole('group', { name: 'Draw rectangle on Stage', exact: true });
  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await drawing.press('Enter');
  await expect(stage.getByRole('button', { name: 'Retry save', exact: true })).toBeVisible();

  const window = page.getByRole('button', { name: 'Window', exact: true });
  await window.press('Enter');
  await expect(window).toHaveAttribute('aria-expanded', 'true');
  await page.getByRole('button', { name: 'Stage tools', exact: true }).press('Enter');
  await expect(stage.getByRole('group', { name: 'Stage tools', exact: true })).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(drawing).toBeVisible();

  const cancel = stage.getByRole('button', { name: 'Cancel drawing', exact: true });
  await expect(cancel).toHaveAttribute('title', 'Cancel drawing');
  await expect(cancel.locator('svg[aria-hidden="true"]')).toBeVisible();
  const bounds = (await cancel.boundingBox())!;
  expect(bounds.width).toBeGreaterThanOrEqual(44);
  expect(bounds.height).toBeGreaterThanOrEqual(44);
  await cancel.press('Enter');
  await expect(drawing).toBeHidden();
  await expect(stage.getByRole('alert')).toHaveCount(0);
  expect(authored(await exportStudio(page))).toEqual(before);
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
});

test('rechecks the selected Score cell when another tab fills it before a shape retry', async ({
  page,
  context,
}) => {
  const password = await openBlankStudio(page, 'Score cell changed during retry');
  const scoreIn = (tab: Page) => tab.getByRole('region', { name: 'Score panel', exact: true });
  const stageIn = (tab: Page) => tab.locator('.studio-dock-stage .studio-stage');
  const score = scoreIn(page);
  const stage = stageIn(page);
  await score.getByRole('button', { name: 'Add channel', exact: true }).click();
  const initial = authored(await exportStudio(page));
  const [selected, fallback] = initial.channels;
  const [{ frameCount }] = initial.scenes;
  const solo = score.getByRole('button', { name: `Solo channel ${fallback.name}`, exact: true });
  await solo.click();
  await clickScoreCell(score, selected.id, 10, frameCount);
  await stage.getByRole('button', { name: 'Draw rectangle', exact: true }).click();
  const drawing = stage.getByRole('group', { name: 'Draw rectangle on Stage', exact: true });
  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await drawing.press('Enter');
  const retry = stage.getByRole('button', { name: 'Retry save', exact: true });
  await expect(retry).toBeVisible();

  const sibling = await context.newPage();
  try {
    await sibling.goto(page.url());
    await unlockStudioWorkspace(sibling, password);
    await clickScoreCell(scoreIn(sibling), selected.id, 10, frameCount);
    const siblingStage = stageIn(sibling);
    await siblingStage.getByRole('button', { name: 'Draw circle', exact: true }).click();
    await siblingStage
      .getByRole('group', { name: 'Draw circle on Stage', exact: true })
      .press('Enter');
    await expect(
      siblingStage.getByRole('button', { name: 'Select sprite Circle', exact: true }),
    ).toBeVisible();
    const concurrent = authored(await exportStudio(sibling));
    const [existing] = concurrent.spans;
    expect(existing).toMatchObject({ channelId: selected.id, firstFrame: 10 });
    await expect(score.locator(`[data-span-id="${existing.id}"]`)).toBeVisible();

    await retry.click();
    await expect(retry).toBeHidden();
    await expect(solo).toHaveAttribute('aria-pressed', 'true');
    await expect(
      stage.getByRole('button', { name: 'Select sprite Rectangle', exact: true }),
    ).toBeVisible();
    const saved = authored(await exportStudio(page));
    const rectangle = saved.sprites.find(({ name }) => name === 'Rectangle')!;
    expect(saved.channels).toEqual(initial.channels);
    expect(saved.spans).toMatchObject([
      existing,
      { spriteId: rectangle.id, channelId: fallback.id, firstFrame: 10 },
    ]);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    expect(authored(await exportStudio(page))).toEqual(concurrent);
  } finally {
    await sibling.close();
  }
});

test('resumes Stage drafts after Window and layout changes at the original Score frame', async ({
  page,
}) => {
  const projectName = 'Caption across Studio panels';
  const password = await openBlankStudio(page, projectName);
  const original = authored(await exportStudio(page));
  const stage = page.locator('.studio-dock-stage .studio-stage');
  const window = page.getByRole('button', { name: 'Window', exact: true });
  const ruler = page.getByRole('slider', { name: 'Score playhead', exact: true });
  const text = stage.getByRole('textbox', { name: 'Text', exact: true });
  const begin = async () => {
    await stage.press('t');
    await stage.getByRole('group', { name: 'Place text on Stage', exact: true }).press('Enter');
    await expect(text).toBeFocused();
  };

  await ruler.press('PageUp');
  await expect(ruler).toHaveAttribute('aria-valuenow', '10');
  await begin();
  const caption = 'Stage text\nfrom the earlier frame';
  await text.fill(caption);
  await text.press('ArrowLeft');
  await window.press('Enter');
  await expect(window).toHaveAttribute('aria-expanded', 'true');
  await expect(text).toHaveValue(caption);
  const stageTools = page.getByRole('button', { name: 'Stage tools', exact: true });
  await stageTools.press('Enter');
  await expect(stage.getByRole('group', { name: 'Stage tools', exact: true })).toBeHidden();
  await expect(text).toHaveValue(caption);
  await stageTools.press('Enter');
  await expect(stage.getByRole('group', { name: 'Stage tools', exact: true })).toBeVisible();
  await expect(text).toHaveValue(caption);
  await page.getByRole('button', { name: 'Close Stage', exact: true }).press('Enter');
  await expect(stage).toBeHidden();
  await ruler.press('PageUp');
  await expect(ruler).toHaveAttribute('aria-valuenow', '20');
  expect(authored(await exportStudio(page))).toEqual(original);

  await window.press('Enter');
  await page.getByRole('button', { name: 'Open Stage', exact: true }).press('Enter');
  await expect(text).toBeFocused();
  await expect(text).toHaveValue(caption);
  expect(
    await text.evaluate((field: HTMLTextAreaElement) => [field.selectionStart, field.selectionEnd]),
  ).toEqual([caption.length - 1, caption.length - 1]);
  await page.keyboard.press('Control+Enter');
  await expect(text).toBeHidden();
  await expect(ruler).toHaveAttribute('aria-valuenow', '10');
  const timed = authored(await exportStudio(page));
  expect(timed.cast).toMatchObject([{ content: { kind: 'text', text: caption } }]);
  expect(timed.sprites).toMatchObject([{ castId: timed.cast[0].id }]);
  expect(timed.spans).toMatchObject([{ spriteId: timed.sprites[0].id, firstFrame: 10 }]);

  await begin();
  await text.fill('Session-only draft');
  await page.getByRole('button', { name: 'Local only: storage and privacy', exact: true }).click();
  await page.getByRole('button', { name: 'Lock now', exact: true }).click();
  await unlockStudioWorkspace(page, password);
  await expect(
    page.getByRole('heading', { name: projectName, exact: true, level: 1 }),
  ).toBeVisible();
  await expect(stage).toBeVisible();
  await expect(text).toBeHidden();
  expect(authored(await exportStudio(page))).toEqual(timed);
});

test('resumes a Stage draft after audience preview and Score playback', async ({ page }) => {
  await openBlankStudio(page, 'Button draft during playback');
  const original = authored(await exportStudio(page));
  const stage = page.locator('.studio-dock-stage');
  const ruler = page.getByRole('slider', { name: 'Score playhead', exact: true });
  const score = page.getByRole('region', { name: 'Score controls', exact: true });
  const previewStage = stage.getByRole('button', { name: 'Preview Stage', exact: true });
  const label = stage.getByRole('textbox', { name: 'Button label', exact: true });
  await ruler.press('PageUp');
  await expect(ruler).toHaveAttribute('aria-valuenow', '10');
  await stage.getByRole('button', { name: 'Add button', exact: true }).click();
  await stage.getByRole('group', { name: 'Place button on Stage', exact: true }).press('Enter');
  await expect(label).toBeFocused();
  await label.fill('Publish quickly');
  for (const _ of 'quickly') await label.press('Shift+ArrowLeft');

  const expectDraft = async () => {
    await expect(label).toBeFocused();
    await expect(label).toHaveValue('Publish quickly');
    expect(
      await label.evaluate((input: HTMLInputElement) => [input.selectionStart, input.selectionEnd]),
    ).toEqual([8, 15]);
  };
  await previewStage.press('Enter');
  await expect(previewStage).toHaveAttribute('aria-pressed', 'true');
  await expect(label).toBeHidden();
  expect(authored(await exportStudio(page))).toEqual(original);
  await previewStage.press('Enter');
  await expectDraft();

  await score.getByRole('button', { name: 'Return to live Score', exact: true }).press('Enter');
  const mode = page.getByRole('group', { name: 'Studio mode', exact: true });
  await mode.getByRole('button', { name: 'Explore', exact: true }).press('Enter');
  await expect(label).toBeHidden();
  await mode.getByRole('button', { name: 'Build', exact: true }).press('Enter');
  await expectDraft();

  await score.getByRole('button', { name: 'Play', exact: true }).press('Enter');
  const stop = score.getByRole('button', { name: 'Stop run', exact: true });
  await expect(stop).toBeVisible();
  await expect(label).toBeHidden();
  await stop.press('Enter');
  await expectDraft();

  await page.keyboard.insertText('later');
  await expect(label).toHaveValue('Publish later');
  await label.press('Enter');
  await expect(label).toBeHidden();
  await expect(ruler).toHaveAttribute('aria-valuenow', '10');
  const saved = authored(await exportStudio(page));
  expect(saved.cast).toMatchObject([{ content: { kind: 'button', text: 'Publish later' } }]);
  expect(saved.sprites).toMatchObject([{ castId: saved.cast[0].id }]);
  expect(saved.spans).toMatchObject([{ spriteId: saved.sprites[0].id, firstFrame: 10 }]);
});

test('resumes character selection in a Stage button after reopening the panel', async ({
  page,
}) => {
  await openBlankStudio(page, 'Button label across Stage windows');
  const stage = page.locator('.studio-dock-stage');
  const window = page.getByRole('button', { name: 'Window', exact: true });
  const ruler = page.getByRole('slider', { name: 'Score playhead', exact: true });
  await ruler.press('PageUp');
  await stage.getByRole('button', { name: 'Add button', exact: true }).click();
  await stage.getByRole('group', { name: 'Place button on Stage', exact: true }).press('Enter');

  const label = stage.getByRole('textbox', { name: 'Button label', exact: true });
  await expect(label).toBeFocused();
  await page.keyboard.insertText('Publish quickly');
  await expect(label).toHaveValue('Publish quickly');
  for (const _ of 'quickly') await page.keyboard.press('Shift+ArrowLeft');
  const readSelection = () =>
    label.evaluate((field: HTMLInputElement) => ({
      start: field.selectionStart,
      end: field.selectionEnd,
      direction: field.selectionDirection,
    }));
  const selected = await readSelection();
  expect(selected).toMatchObject({ start: 8, end: 15 });

  await window.press('Enter');
  await page.getByRole('button', { name: 'Close Stage', exact: true }).press('Enter');
  await expect(stage).toBeHidden();
  await ruler.press('PageUp');
  await expect(ruler).toHaveAttribute('aria-valuenow', '20');
  await window.press('Enter');
  await page.getByRole('button', { name: 'Open Stage', exact: true }).press('Enter');
  await expect(label).toBeFocused();
  expect(await readSelection()).toEqual(selected);
  await page.keyboard.insertText('later');
  await expect(label).toHaveValue('Publish later');
  await page.keyboard.press('Enter');
  await expect(label).toBeHidden();

  const saved = authored(await exportStudio(page));
  expect(saved.cast).toMatchObject([{ content: { kind: 'button', text: 'Publish later' } }]);
  expect(saved.sprites).toMatchObject([{ castId: saved.cast[0].id }]);
  expect(saved.spans).toMatchObject([{ spriteId: saved.sprites[0].id, firstFrame: 10 }]);
});

test('keeps a focused Stage draft action when the tools move into and out of the rail', async ({
  page,
  browserName,
}) => {
  await openBlankStudio(page, 'Stage actions across workspace sizes');
  const stage = page.locator('.studio-dock-stage');
  const surface = stage.locator('.studio-stage-surface');
  const rail = stage.locator('.studio-stage-draft-action-rail');
  const ruler = page.getByRole('slider', { name: 'Score playhead', exact: true });
  await ruler.press('PageUp');
  await stage.getByRole('button', { name: 'Add text', exact: true }).click();
  const drawing = surface.getByRole('group', { name: 'Place text on Stage', exact: true });
  const area = (await drawing.boundingBox())!;
  await page.mouse.move(area.x + area.width * 0.12, area.y + area.height * 0.12);
  await page.mouse.down();
  await page.mouse.move(area.x + area.width * 0.8, area.y + area.height * 0.7, { steps: 10 });
  await page.mouse.up();

  const field = stage.getByRole('textbox', { name: 'Text', exact: true });
  const create = stage.getByRole('button', { name: 'Create content', exact: true });
  const inlineCreate = surface.getByRole('button', { name: 'Create content', exact: true });
  const railCreate = rail.getByRole('button', { name: 'Create content', exact: true });
  const caption = 'Save after resizing the workspace';
  await expect(field).toBeFocused();
  await field.fill(caption);
  await expect(inlineCreate).toBeVisible();
  const tabToCreate = async () => {
    await field.press('Tab');
    if (
      browserName === 'webkit' &&
      process.platform === 'darwin' &&
      !(await create.evaluate((element) => element === document.activeElement))
    )
      await field.press('Alt+Tab');
    await expect(create).toBeFocused();
  };
  await tabToCreate();

  await page.setViewportSize({ width: 844, height: 390 });
  await expect(railCreate).toBeFocused();
  await expect(field).toHaveValue(caption);
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(inlineCreate).toBeFocused();

  const window = page.getByRole('button', { name: 'Window', exact: true });
  await window.focus();
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(railCreate).toBeVisible();
  await expect(window).toBeFocused();
  await tabToCreate();
  await railCreate.press('Shift+Tab');
  await expect(field).toBeFocused();
  await tabToCreate();
  await page.keyboard.press('Enter');
  await expect(field).toBeHidden();

  await page.setViewportSize({ width: 1440, height: 900 });
  const saved = authored(await exportStudio(page));
  expect(saved.cast).toMatchObject([{ content: { kind: 'text', text: caption } }]);
  expect(saved.sprites).toMatchObject([{ castId: saved.cast[0].id }]);
  expect(saved.spans).toMatchObject([{ spriteId: saved.sprites[0].id, firstFrame: 10 }]);
});

test('keeps new Stage text and button fields visible when restoring a smaller floating Stage', async ({
  page,
}) => {
  await openBlankStudio(page, 'Caption in a floating window');
  const stage = page.locator('.studio-dock-stage');
  const charts = page.locator('.studio-dock-charts');
  const ruler = page.getByRole('slider', { name: 'Score playhead', exact: true });
  const maximize = stage.getByRole('button', { name: 'Maximize Stage panel', exact: true });
  const restore = stage.getByRole('button', { name: 'Restore Stage panel', exact: true });
  await stage.getByRole('button', { name: 'Move Stage panel', exact: true }).press('Alt+F');
  await expect(stage).toHaveAttribute('data-surface-placement', 'floating');

  const placements = [];
  for (const kind of ['text', 'button'] as const) {
    await ruler.press('PageUp');
    const frame = Number(await ruler.getAttribute('aria-valuenow'));
    await maximize.press('Enter');
    await expect(charts).toBeHidden();
    await stage.getByRole('button', { name: `Add ${kind}`, exact: true }).click();
    const drawing = stage.getByRole('group', { name: `Place ${kind} on Stage`, exact: true });
    const area = (await drawing.boundingBox())!;
    // Text starts at the right edge. The button also spans too much of Stage to fit at this zoom.
    const left = kind === 'text' ? 0.79 : 0.1;
    await page.mouse.move(area.x + area.width * left, area.y + area.height * 0.35);
    await page.mouse.down();
    await page.mouse.move(area.x + area.width * 0.95, area.y + area.height * 0.54, { steps: 8 });
    await page.mouse.up();

    const form = stage.getByRole('form', { name: `Add ${kind} to Stage`, exact: true });
    const entry = form.getByRole('textbox');
    await expect(entry).toBeFocused();
    const text = kind === 'text' ? 'Read after restore' : 'Wide button after restore';
    await entry.fill(text);
    const readPlacement = () => readStageDraft(entry);
    const expanded = await readPlacement();
    if (kind === 'text') await restore.press('Enter');
    else await restore.tap();
    await expect(stage).toHaveAttribute('data-expanded', 'false');
    await expect(charts).toBeVisible();
    await expect(maximize).toBeFocused();
    await expect.poll(async () => (await readPlacement()).clipping).toBeLessThan(1);
    const restored = await readPlacement();
    expect(restored.transform).toEqual(expanded.transform);
    if (kind === 'text') expect(restored.zoom).toBe(expanded.zoom);
    else expect(restored.zoom).toBeLessThan(expanded.zoom);
    await expect(entry).toHaveValue(text);

    if (kind === 'text') {
      await maximize.press('Enter');
      await expect(charts).toBeHidden();
      await expect.poll(readPlacement).toEqual(expanded);
      await restore.press('Enter');
      await expect.poll(async () => (await readPlacement()).clipping).toBeLessThan(1);
      await entry.press('Control+Enter');
    } else await stage.getByRole('button', { name: 'Create content', exact: true }).tap();
    await expect(form).toBeHidden();
    placements.push({ text, frame, transform: expanded.transform });
  }

  const saved = authored(await exportStudio(page));
  for (const { text, frame, transform } of placements) {
    const member = saved.cast.find(({ name }) => name === text)!;
    const sprite = saved.sprites.find(({ castId }) => castId === member.id)!;
    expect(sprite.transform).toMatchObject(transform);
    expect(saved.spans.find(({ spriteId }) => spriteId === sprite.id)).toMatchObject({
      firstFrame: frame,
    });
  }
});

test('keeps a keyboard Stage outline and its Score frame when restoring a floating panel', async ({
  page,
}) => {
  await openBlankStudio(page, 'Keyboard drawing in a floating window');
  const stage = page.locator('.studio-dock-stage');
  const charts = page.locator('.studio-dock-charts');
  const ruler = page.getByRole('slider', { name: 'Score playhead', exact: true });
  const maximize = stage.getByRole('button', { name: 'Maximize Stage panel', exact: true });
  const restore = stage.getByRole('button', { name: 'Restore Stage panel', exact: true });
  await stage.getByRole('button', { name: 'Move Stage panel', exact: true }).press('Alt+F');
  await expect(stage).toHaveAttribute('data-surface-placement', 'floating');

  const placements = [];
  for (const kind of ['rectangle', 'text', 'button'] as const) {
    await ruler.press('PageUp');
    const frame = Number(await ruler.getAttribute('aria-valuenow'));
    await maximize.press('Enter');
    await expect(charts).toBeHidden();
    await stage
      .getByRole('button', {
        name: `${kind === 'rectangle' ? 'Draw' : 'Add'} ${kind}`,
        exact: true,
      })
      .press('Enter');
    const drawing = stage.getByRole('group', {
      name: `${kind === 'rectangle' ? 'Draw' : 'Place'} ${kind} on Stage`,
      exact: true,
    });
    await expect(drawing).toBeFocused();
    for (let step = 0; step < 10; step++) await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Shift+ArrowDown');
    const outline = drawing.locator('.studio-shape-outline');
    const readPlacement = () =>
      outline.evaluate((element) => {
        const bounds = element.getBoundingClientRect();
        const stage = element.closest('.studio-stage-surface')!;
        const viewport = stage.querySelector('.react-flow__viewport')!;
        const camera = new DOMMatrixReadOnly(getComputedStyle(viewport).transform);
        const area = stage.getBoundingClientRect();
        return {
          clipping: Math.max(
            area.left - bounds.left,
            bounds.right - area.right,
            area.top - bounds.top,
            bounds.bottom - area.bottom,
            0,
          ),
          transform: {
            xPx: Math.round((bounds.left - area.left - camera.e) / camera.a),
            yPx: Math.round((bounds.top - area.top - camera.f) / camera.a),
            widthPx: Math.round(bounds.width / camera.a),
            heightPx: Math.round(bounds.height / camera.a),
          },
        };
      });
    const expanded = await readPlacement();
    expect(expanded.clipping).toBe(0);
    await restore.press('Enter');
    await expect(charts).toBeVisible();
    await expect(maximize).toBeFocused();
    await expect.poll(async () => (await readPlacement()).clipping).toBeLessThan(1);
    expect((await readPlacement()).transform).toEqual(expanded.transform);

    // Continue positioning at the fitted zoom without the camera following each keypress.
    const restoredX = (await outline.boundingBox())!.x;
    await drawing.press('ArrowLeft');
    await expect.poll(async () => (await outline.boundingBox())!.x).toBeLessThan(restoredX - 7);
    await page.keyboard.press('ArrowRight');
    expect((await readPlacement()).transform).toEqual(expanded.transform);

    // Visiting Score can move its playhead before the prepared outline is placed.
    await ruler.press('PageUp');
    await expect(ruler).toHaveAttribute('aria-valuenow', String(frame + 10));
    await drawing.press('Enter');
    if (kind === 'rectangle') {
      await expect(outline).toBeHidden();
      const placed = stage.locator('.studio-stage-rectangle');
      await expect(placed).toBeVisible();
      const area = (await drawing.boundingBox())!;
      const artwork = (await placed.boundingBox())!;
      expect(artwork.x).toBeGreaterThanOrEqual(area.x);
      expect(artwork.x + artwork.width).toBeLessThanOrEqual(area.x + area.width + 1);
      await drawing.press('v');
    } else {
      const field = stage.getByRole('textbox', {
        name: kind === 'text' ? 'Text' : 'Button label',
        exact: true,
      });
      await expect(field).toBeFocused();
      await field.fill(`Positioned ${kind}`);
      await page.keyboard.press(kind === 'text' ? 'Control+Enter' : 'Enter');
      await expect(field).toBeHidden();
    }
    await expect(ruler).toHaveAttribute('aria-valuenow', String(frame));
    placements.push({ frame, transform: expanded.transform });
  }

  const saved = authored(await exportStudio(page));
  expect(saved.cast).toMatchObject([
    { content: { kind: 'shape', shape: 'rectangle' } },
    { content: { kind: 'text', text: 'Positioned text' } },
    { content: { kind: 'button', text: 'Positioned button' } },
  ]);
  for (const [index, { frame, transform }] of placements.entries()) {
    const sprite = saved.sprites.find(({ castId }) => castId === saved.cast[index].id)!;
    expect(sprite.transform).toMatchObject(transform);
    expect(saved.spans.find(({ spriteId }) => spriteId === sprite.id)).toMatchObject({
      firstFrame: frame,
    });
  }
});

test('preserves authored caption contrast across themes, Player and Stage export', async ({
  page,
}) => {
  const fixture = JSON.parse(await readFile(project, 'utf8')) as StudioEnvelope;
  const data = authored(fixture);
  const captions = [
    {
      name: 'Dark title',
      ink: '#21334d',
      surface: '#ffffff',
      rgb: ['33, 51, 77', '255, 255, 255'],
    },
    { name: 'Light title', ink: '#f5f8ee', surface: '#000000', rgb: ['245, 248, 238', '0, 0, 0'] },
  ].map((caption) => ({ ...caption, castId: crypto.randomUUID(), spriteId: crypto.randomUUID() }));
  data.cast = captions.map(({ name, ink, castId }) => ({
    id: castId,
    name,
    content: { kind: 'text', text: name, style: { color: ink } },
  }));
  data.sprites = captions.map(({ name, castId, spriteId }, index) => ({
    id: spriteId,
    castId,
    name,
    opacity: 1,
    transform: { xPx: 20, yPx: 20 + index * 55, widthPx: 140, heightPx: 42, rotationRad: 0 },
  }));
  data.spans = [];
  delete data.behaviorInstances;
  data.stageFrame = { widthPx: 240, heightPx: 200, background: '#eaf2f3' };

  await page.emulateMedia({ colorScheme: 'dark' });
  await openStudio(page, {
    name: 'caption-contrast.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(fixture)),
  });
  const checkPalette = async (stage: Locator) => {
    for (const {
      spriteId,
      rgb: [ink, surface],
    } of captions) {
      const art = stage.locator(`[data-sprite-id="${spriteId}"] .studio-stage-shape`);
      await expect(art).toHaveCSS('color', `rgb(${ink})`);
      await expect(art).toHaveCSS('background-color', `rgb(${surface})`);
    }
  };
  const stage = page.locator('.studio-dock-stage');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await checkPalette(stage);
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await checkPalette(stage);

  await page.getByRole('button', { name: 'Export Stage', exact: true }).click();
  const svgDialog = page.getByRole('dialog', { name: 'Export Stage', exact: true });
  await svgDialog.getByRole('combobox', { name: 'Stage export format' }).selectOption('svg');
  const downloading = page.waitForEvent('download');
  await svgDialog.getByRole('button', { name: 'Export', exact: true }).click();
  const svg = await readFile((await (await downloading).path())!, 'utf8');
  const paints = await page.evaluate((source) => {
    const artwork = new DOMParser().parseFromString(source, 'image/svg+xml');
    return [...artwork.querySelectorAll('text')].map((text) => [
      text.getAttribute('fill'),
      text.previousElementSibling?.getAttribute('fill'),
    ]);
  }, svg);
  expect(paints).toEqual(captions.map(({ ink, surface }) => [ink, surface]));

  const dialog = await openExport(page);
  await review(dialog);
  const { tab, player } = await preview(page.context(), dialog, title);
  try {
    await tab.emulateMedia({ colorScheme: 'dark' });
    await checkPalette(player);
  } finally {
    await tab.close();
  }
});

test('preserves Inspector sprite drafts and newer saved properties after encrypted write failures', async ({
  page,
  context,
}) => {
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(project);
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
  const initial = await exportStudio(page);
  const original = authored(initial).sprites.find(({ name }) => name === 'Intake front')!;
  const selector = (tab: Page) =>
    tab.locator('.studio-dock-stage').getByRole('button', { name: 'Select sprite Intake front' });
  const field = (tab: Page, name: string) => tab.getByRole('spinbutton', { name, exact: true });
  const edit = async (control: Locator, value: string) => {
    await control.fill(value);
    await control.press('Enter');
  };
  const savedSprite = async (tab: Page) =>
    authored(await exportStudio(tab)).sprites.find(({ id }) => id === original.id)!;
  const stageSprite = page.locator(`.studio-dock-stage [data-sprite-id="${original.id}"]`);
  const retryOpacity = page.getByRole('button', { name: 'Retry Opacity save', exact: true });
  const retryWidth = page.getByRole('button', { name: 'Retry Width (px) save', exact: true });
  const discardWidth = page.getByRole('button', {
    name: 'Discard Width (px) draft',
    exact: true,
  });
  await selector(page).click();

  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await edit(field(page, 'Opacity'), '0.42');
  await expect(retryOpacity).toBeVisible();
  await expect(retryOpacity).toHaveText('');
  await expect(retryOpacity.locator('svg[aria-hidden="true"]')).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('Opacity (0.42).');
  expect(
    await page.evaluate(() => (window as StudioWriteTestWindow).studioWriteProbe),
  ).toMatchObject({ recordSucceeded: true, aborted: true, committed: false });
  await expect(stageSprite).toHaveCSS('opacity', String(original.opacity));
  expect((await exportStudio(page)).graph.diagram.version).toBe(initial.graph.diagram.version);

  const sibling = await context.newPage();
  try {
    await sibling.goto(page.url());
    await unlockStudioWorkspace(sibling, password);
    await selector(sibling).click();
    const newWidth = original.transform.widthPx + 30;
    await edit(field(sibling, 'Width (px)'), String(newWidth));
    await expect(field(page, 'Width (px)')).toHaveValue(String(newWidth));

    await retryOpacity.press('Enter');
    await expect(retryOpacity).toBeHidden();
    await expect(stageSprite).toHaveCSS('opacity', '0.42');
    expect(await savedSprite(page)).toEqual({
      ...original,
      opacity: 0.42,
      transform: { ...original.transform, widthPx: newWidth },
    });
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    expect(await savedSprite(page)).toMatchObject({
      opacity: original.opacity,
      transform: { widthPx: newWidth },
    });

    await injectStudioWriteFault(page, 'quota', 'diagrams');
    await edit(field(page, 'Width (px)'), String(newWidth + 18));
    await expect(retryWidth).toBeVisible();
    await edit(field(sibling, 'Width (px)'), String(newWidth + 9));
    await expect(field(page, 'Width (px)')).toHaveValue(String(newWidth + 9));
    await retryWidth.click();
    await expect(page.getByRole('alert')).toContainText('The saved sprite property changed');
    await discardWidth.press('Enter');
    await expect(retryWidth).toBeHidden();
    expect((await savedSprite(page)).transform.widthPx).toBe(newWidth + 9);

    await page.reload();
    await unlockStudioWorkspace(page, password);
    expect((await savedSprite(page)).transform.widthPx).toBe(newWidth + 9);
  } finally {
    await sibling.close();
  }
});

test('preserves individual sprite fill and tint through Preview, Player and Stage export', async ({
  page,
}) => {
  const password = await openBlankStudio(page, 'Individual sprite colors');
  const stage = page.locator('.studio-dock-stage');
  const cast = page.getByRole('complementary', { name: 'Cast', exact: true });
  const inspector = page.getByRole('region', { name: 'Inspector panel', exact: true });
  const castFill = '#2b875d';
  const spriteFill = '#a01240';
  const spriteTint = '#185ac0';
  const sprite = (parent: Locator, id: string) => parent.locator(`[data-sprite-id="${id}"]`);

  await stage.getByRole('button', { name: 'Draw rectangle', exact: true }).click();
  const draw = stage.getByRole('group', { name: 'Draw rectangle on Stage', exact: true });
  await draw.press('Enter');
  await draw.press('Escape');
  await cast.getByRole('button', { name: 'Rectangle', exact: true }).click();
  await cast.getByRole('button', { name: 'Edit content', exact: true }).click();
  const form = inspector.getByRole('form', { name: 'Cast content', exact: true });
  await color(form, 'Fill', castFill);
  await form.getByRole('button', { name: 'Save content', exact: true }).click();
  const place = cast.getByRole('button', { name: 'Place untimed on Stage', exact: true });
  await place.click();

  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 40;
    const drawing = canvas.getContext('2d')!;
    drawing.fillStyle = '#ffffff';
    drawing.fillRect(0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await page.getByLabel('Import image to Cast', { exact: true }).setInputFiles({
    name: 'White square.png',
    mimeType: 'image/png',
    buffer: Buffer.from(png, 'base64'),
  });
  await cast.getByRole('button', { name: 'White square.png', exact: true }).click();
  await place.click();
  await place.click();

  const initial = authored(await exportStudio(page));
  const positions = [
    { x: 80, y: 80 },
    { x: 520, y: 80 },
    { x: 140, y: 440 },
    { x: 620, y: 440 },
  ];
  for (const [index, { id }] of initial.sprites.entries()) {
    await sprite(stage, id)
      .getByRole('button', { name: /^Select sprite/ })
      .press('Enter');
    for (const [axis, value] of Object.entries(positions[index])) {
      const field = inspector.getByRole('spinbutton', { name: `${axis.toUpperCase()} (px)` });
      await field.fill(String(value));
      await field.press('Enter');
    }
  }

  const [shape, otherShape, image, otherImage] = initial.sprites;
  async function setColor(id: string, label: string, value: string) {
    await sprite(stage, id)
      .getByRole('button', { name: /^Select sprite/ })
      .press('Enter');
    const field = inspector.getByRole('textbox', { name: label, exact: true });
    await expect(field).toBeVisible();
    await field.fill(value);
    await field.press('Enter');
    await expect(field).toHaveValue(value);
  }
  const rectangle = (parent: Locator, id: string) =>
    sprite(parent, id).locator('.studio-stage-rectangle');
  const tint = (parent: Locator, id: string) =>
    sprite(parent, id).locator('.studio-stage-asset-tint');
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  const redo = page.getByRole('button', { name: 'Redo', exact: true });
  await setColor(shape.id, 'Sprite fill', spriteFill);
  await expect(rectangle(stage, shape.id)).toHaveCSS('background-color', 'rgb(160, 18, 64)');
  await expect(rectangle(stage, otherShape.id)).toHaveCSS('background-color', 'rgb(43, 135, 93)');
  await undo.click();
  await expect(rectangle(stage, shape.id)).toHaveCSS('background-color', 'rgb(43, 135, 93)');
  await redo.click();
  await expect(rectangle(stage, shape.id)).toHaveCSS('background-color', 'rgb(160, 18, 64)');
  await inspector.getByRole('button', { name: 'Use Cast color', exact: true }).click();
  await expect(rectangle(stage, shape.id)).toHaveCSS('background-color', 'rgb(43, 135, 93)');
  await undo.click();
  await setColor(image.id, 'Sprite tint', spriteTint);
  await expect(tint(stage, image.id)).toHaveCSS('background-color', 'rgb(24, 90, 192)');
  await expect(tint(stage, otherImage.id)).toHaveCount(0);
  await inspector.getByRole('button', { name: 'Use Cast color', exact: true }).click();
  await expect(tint(stage, image.id)).toHaveCount(0);
  await undo.click();
  await expect(tint(stage, image.id)).toHaveCSS('background-color', 'rgb(24, 90, 192)');
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  await page.reload();
  await unlockStudioWorkspace(page, password);

  const saved = await exportStudio(page);
  expect(authored(saved).cast).toEqual(initial.cast);
  expect(authored(saved).sprites).toMatchObject([
    { id: shape.id, castId: otherShape.castId, color: spriteFill },
    { id: otherShape.id, castId: shape.castId },
    { id: image.id, castId: otherImage.castId, color: spriteTint },
    { id: otherImage.id, castId: image.castId },
  ]);
  const importedTitle = 'Reopened individual sprite colors';
  saved.graph.diagram.name = importedTitle;
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'sprite-colors.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(saved)),
  });
  await expect(
    page.getByRole('heading', { name: importedTitle, exact: true, level: 1 }),
  ).toBeVisible();
  const reopened = authored(await exportStudio(page));
  const [painted, shared, tinted, original] = reopened.sprites;
  const expectColors = async (parent: Locator) => {
    await expect(rectangle(parent, painted.id)).toHaveCSS('background-color', 'rgb(160, 18, 64)');
    await expect(rectangle(parent, shared.id)).toHaveCSS('background-color', 'rgb(43, 135, 93)');
    await expect(tint(parent, tinted.id)).toHaveCSS('background-color', 'rgb(24, 90, 192)');
    await expect(tint(parent, original.id)).toHaveCount(0);
  };
  await expectColors(stage);
  const stagePreview = page.getByRole('button', { name: 'Preview Stage', exact: true });
  await stagePreview.click();
  await expectColors(stage);
  await stagePreview.click();

  for (const format of ['svg', 'png'] as const) {
    await page.getByRole('button', { name: 'Export Stage', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Export Stage', exact: true });
    await dialog.getByRole('combobox', { name: 'Stage export format' }).selectOption(format);
    const download = page.waitForEvent('download');
    await dialog.getByRole('button', { name: 'Export', exact: true }).click();
    const bytes = await readFile((await (await download).path())!);
    await expect(dialog).toBeHidden();
    if (format === 'svg') {
      expect(bytes.toString()).toContain(`fill="${spriteFill}"`);
      expect(bytes.toString()).toContain(`fill="${castFill}"`);
      expect(bytes.toString()).toContain(`flood-color="${spriteTint}"`);
    } else {
      const pixels = await page.evaluate(
        async ({ data, positions }) => {
          const image = new Image();
          image.src = `data:image/png;base64,${data}`;
          await image.decode();
          const canvas = document.createElement('canvas');
          canvas.width = image.naturalWidth;
          canvas.height = image.naturalHeight;
          const context = canvas.getContext('2d')!;
          context.drawImage(image, 0, 0);
          return positions.map(({ x, y }) => [...context.getImageData(x + 10, y + 10, 1, 1).data]);
        },
        { data: bytes.toString('base64'), positions },
      );
      expect(pixels).toEqual([
        [160, 18, 64, 255],
        [43, 135, 93, 255],
        [24, 90, 192, 255],
        [255, 255, 255, 255],
      ]);
    }
  }

  const exportDialog = await openExport(page);
  await review(exportDialog);
  const { tab, player } = await preview(page.context(), exportDialog, importedTitle);
  try {
    await expectColors(player);
  } finally {
    await tab.close();
  }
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
  const inline = stage.getByRole('form', { name: 'Add button to Stage', exact: true });
  await inline.getByRole('textbox', { name: 'Button label', exact: true }).fill('Open review');
  await inline.getByRole('button', { name: 'Content settings', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Add button to Stage', exact: true });
  const options = dialog.getByRole('combobox', { name: 'Score marker', exact: true });
  await expect(options).toHaveValue('');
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
  const member = saved.cast.find(({ name }) => name === 'Open review')!;
  const sprite = saved.sprites.find(({ castId }) => castId === member.id)!;
  const { widthPx, heightPx } = sprite.transform;
  expect(member.content).toEqual({
    kind: 'button',
    text: 'Open review',
    intrinsicSize: { widthPx, heightPx },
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
