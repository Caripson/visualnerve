import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { unzipSync } from 'fflate';
import type { StudioEnvelope } from '../../src/studio/document';
import type { StudioPlayerContent } from '../../src/studio/player/document';
import {
  authored,
  exportStudio,
  openWorkspace,
  unlockStudioWorkspace,
  whiteboard,
} from './fixtures';
import { openExport, review, servePackage } from './player-preview-fixtures';
import { injectStudioWriteFault, type StudioWriteTestWindow } from './studio-write-fault-fixtures';

type Template =
  | 'Blank Studio'
  | 'Whiteboard walkthrough'
  | 'Checkout queue'
  | 'Countdown'
  | 'Network redundancy'
  | 'Bouncing ball'
  | 'Mass and impulse';

const markerName = 'Review step';
const sketchName = 'Walkthrough sketch.png';
const reviewFrame = 24;
const sharedCastFixture = fileURLToPath(
  new URL('../fixtures/studio/project.json', import.meta.url),
);

async function createTemplate(page: Page, template: Template, name: string) {
  await page
    .getByRole('button', { name: /^(New diagram\b|Create a diagram$)/ })
    .first()
    .click();
  const dialog = page.getByRole('dialog', { name: 'New diagram', exact: true });
  await dialog.getByLabel('Template collection', { exact: true }).selectOption('studio');
  await dialog.getByRole('button', { name: new RegExp(`^${template}\\b`) }).click();
  await dialog.getByLabel('New diagram name', { exact: true }).fill(name);
  await dialog.getByRole('button', { name: 'Create diagram', exact: true }).click();
  await expect(page.getByRole('heading', { name, exact: true, level: 1 })).toBeVisible();
}

async function createExample(page: Page, template: Template, name: string = template) {
  await createTemplate(page, template, name);
  const guideButton = page.getByRole('button', { name: 'Template guide', exact: true });
  await expect(guideButton).toHaveAttribute('title', 'Template guide');
  await expect(guideButton.locator('svg[aria-hidden="true"]')).toBeVisible();
  await expect(guideButton).toHaveText('');
  await guideButton.press('Enter');
  const guide = page.getByRole('dialog', { name: `${template} guide`, exact: true });
  await expect(guide.getByText('Assumptions', { exact: true })).toBeVisible();
  await expect(guide.getByText('Expected result', { exact: true })).toBeVisible();
  await expect(guide.getByText('Make it your own', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(guide).toBeHidden();
}

async function revealPanel(page: Page, name: 'Cast' | 'Score' | 'Inspector', panel: Locator) {
  if (await panel.isVisible()) return;
  await page.getByRole('button', { name: 'Window', exact: true }).click();
  await page.getByRole('button', { name: `Open ${name}`, exact: true }).click();
  await expect(panel).toBeVisible();
}

function mode(page: Page, name: 'Build' | 'Explain' | 'Explore') {
  return page
    .getByRole('group', { name: 'Studio mode', exact: true })
    .getByRole('button', { name, exact: true });
}

async function addReviewMarker(score: Locator) {
  await score.getByText('Markers and cues', { exact: true }).click();
  const marker = score.getByRole('form', { name: 'Add Score marker' });
  await marker.getByLabel('Marker name').fill(markerName);
  await marker.getByLabel('Marker frame').fill(String(reviewFrame));
  await marker.getByRole('button', { name: 'Add marker' }).click();
  const cue = score.getByRole('form', { name: 'Add Score cue' });
  await cue.getByLabel('Cue frame').fill(String(reviewFrame));
  await cue.getByLabel('Signal name').fill('continue-review');
  await cue.getByRole('button', { name: 'Add cue' }).click();
}

async function stageBehavior(page: Page, sprite: string) {
  const inspector = page.getByRole('region', { name: 'Inspector panel', exact: true });
  await revealPanel(page, 'Inspector', inspector);
  await page
    .getByRole('combobox', { name: 'Stage sprite', exact: true })
    .selectOption({ label: sprite });
  return inspector.getByRole('region', { name: `Sprite Behaviors for ${sprite}`, exact: true });
}

async function approveBehavior(editor: Locator) {
  await editor.getByRole('button', { name: 'Review saved source', exact: true }).click();
  await editor.getByRole('button', { name: 'Allow saved source', exact: true }).click();
  await expect(
    editor.getByRole('button', { name: 'Revoke execution trust', exact: true }),
  ).toBeVisible();
}

test('duplicates a Studio diagram with remapped presentations and keeps a failed copy retryable', async ({
  page,
}) => {
  const password = await openWorkspace(page);
  const envelope = JSON.parse(await readFile(sharedCastFixture, 'utf8')) as StudioEnvelope;
  const { graph } = envelope;
  const [intake, review] = graph.nodes;
  graph.diagram.settings.presentation = {
    version: 1,
    nodeIds: [review.id, intake.id],
    secondsPerNode: 4,
    transitionMs: 200,
  };
  const storyboardScene = {
    id: crypto.randomUUID(),
    name: 'Intake and review',
    nodeIds: [intake.id, review.id],
    edgeIds: [graph.edges[0].id],
    narration: 'Check the handoff.',
    seconds: 5,
    transitionMs: 250,
    view: {
      mode: '3d' as const,
      camera: { position: { x: 3, y: 5, z: 8 }, target: { x: 1, y: 2, z: 0 } },
    },
  };
  graph.diagram.settings.storyboard = { version: 1, scenes: [storyboardScene] };
  const project = authored(envelope);
  project.explainSteps = [
    {
      id: crypto.randomUUID(),
      title: 'Follow the handoff',
      instruction: 'Review the next step.',
      nodeIds: [intake.id],
      edgeIds: [graph.edges[0].id],
      pauseForExperiment: false,
    },
  ];
  project.cues = [
    {
      id: crypto.randomUUID(),
      sceneId: project.scenes[0].id,
      frame: 0,
      action: { kind: 'wait', signal: 'stay' },
    },
  ];
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'studio-with-saved-presentations.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  const originalName = graph.diagram.name;
  const copyName = 'Branch of intake walkthrough';
  await expect(
    page.getByRole('heading', { name: originalName, exact: true, level: 1 }),
  ).toBeVisible();
  const original = await exportStudio(page);
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  await controls.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(controls.getByText('Waiting for stay', { exact: true })).toBeVisible();
  await controls.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(controls.getByText('Paused', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Window', exact: true }).press('Enter');
  await page.getByRole('button', { name: 'Duplicate diagram', exact: true }).press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Duplicate diagram', exact: true });
  const name = dialog.getByRole('textbox', { name: 'Copy name', exact: true });
  await expect(name).toBeFocused();
  await name.fill(copyName);
  await injectStudioWriteFault(page, 'quota', 'diagrams');
  const duplicate = dialog.getByRole('button', { name: 'Duplicate', exact: true });
  await duplicate.press('Enter');
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => (window as StudioWriteTestWindow).studioWriteProbe))
    .toMatchObject({ aborted: true, committed: false });
  await expect(name).toHaveValue(copyName);
  await expect(page.locator('.diagram-item').filter({ hasText: copyName })).toHaveCount(0);
  await expect(controls.getByText('Paused', { exact: true })).toBeVisible();
  await duplicate.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('heading', { name: copyName, exact: true, level: 1 })).toBeVisible();
  await expect(controls.getByText('Ready', { exact: true })).toBeVisible();
  await expect(page.locator('.diagram-item').filter({ hasText: copyName })).toHaveCount(1);

  const saved = await exportStudio(page);
  const copied = authored(saved);
  const [newIntake, newReview] = saved.graph.nodes;
  const [newConnection] = saved.graph.edges;
  expect(saved.graph.diagram.id).not.toBe(original.graph.diagram.id);
  expect(newIntake.id).not.toBe(intake.id);
  expect(newReview.id).not.toBe(review.id);
  expect(newConnection.id).not.toBe(graph.edges[0].id);
  expect(saved.graph.diagram.settings.presentation).toEqual({
    ...graph.diagram.settings.presentation,
    nodeIds: [newReview.id, newIntake.id],
  });
  const [newStoryboard] = saved.graph.diagram.settings.storyboard!.scenes;
  expect(newStoryboard.id).not.toBe(storyboardScene.id);
  expect(newStoryboard).toEqual({
    ...storyboardScene,
    id: newStoryboard.id,
    nodeIds: [newIntake.id, newReview.id],
    edgeIds: [newConnection.id],
  });
  expect(copied.cast).toHaveLength(1);
  expect(copied.cast[0].id).not.toBe(project.cast[0].id);
  expect(copied.sprites).toEqual(
    project.sprites.map((sprite) => ({
      ...sprite,
      id: expect.any(String),
      castId: copied.cast[0].id,
      nodeId: newIntake.id,
    })),
  );
  expect(copied.sprites.map(({ id }) => id)).not.toEqual(project.sprites.map(({ id }) => id));
  expect(copied.spans).toEqual(
    project.spans.map((span, index) => ({
      ...span,
      id: expect.any(String),
      channelId: copied.channels[0].id,
      spriteId: copied.sprites[index].id,
    })),
  );
  expect(copied.explainSteps).toEqual([
    {
      ...project.explainSteps[0],
      id: expect.any(String),
      nodeIds: [newIntake.id],
      edgeIds: [newConnection.id],
    },
  ]);
  await page.reload();
  await page.getByLabel('Workspace password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(page.getByRole('heading', { name: copyName, exact: true, level: 1 })).toBeVisible();
  expect(authored(await exportStudio(page))).toEqual(copied);
  await page.locator('.diagram-item').filter({ hasText: originalName }).click();
  await expect(
    page.getByRole('heading', { name: originalName, exact: true, level: 1 }),
  ).toBeVisible();
  expect(authored(await exportStudio(page))).toEqual(authored(original));
});

test('rejects a stale duplicate while another tab saves the original', async ({
  context,
  page,
}) => {
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(sharedCastFixture);
  const cast = (tab: Page) => tab.getByRole('complementary', { name: 'Cast', exact: true });
  const image = await whiteboard(page, 'Shared original.png', '#225577');
  await cast(page).getByLabel('Import image to Cast', { exact: true }).setInputFiles(image);
  await expect(cast(page).getByRole('button', { name: image.name, exact: true })).toBeVisible();
  await exportStudio(page);

  const sibling = await context.newPage();
  try {
    await sibling.goto(page.url());
    await unlockStudioWorkspace(sibling, password);
    const member = cast(sibling).getByRole('button', { name: image.name, exact: true });
    await expect(member).toBeVisible();
    await page.evaluate((size) => {
      const decode = window.createImageBitmap;
      const gate = new Promise<void>((release) =>
        document.addEventListener('release-copy', () => release(), { once: true }),
      );
      window.createImageBitmap = (async (source: ImageBitmapSource, ...options: unknown[]) => {
        if (source instanceof Blob && source.type === 'image/png' && source.size === size) {
          window.createImageBitmap = decode;
          document.documentElement.dataset.copyImage = 'checking';
          await gate;
        }
        return Reflect.apply(decode, window, [source, ...options]);
      }) as typeof createImageBitmap;
    }, image.buffer.length);

    await page.getByRole('button', { name: 'Window', exact: true }).click();
    await page.getByRole('button', { name: 'Duplicate diagram', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Duplicate diagram', exact: true });
    const name = dialog.getByRole('textbox', { name: 'Copy name', exact: true });
    await name.fill('Reviewed branch');
    const duplicate = dialog.getByRole('button', { name: 'Duplicate', exact: true });
    await duplicate.click();
    await expect(page.locator('html')).toHaveAttribute('data-copy-image', 'checking');

    const savedName = 'Latest shared artwork';
    await member.click();
    await cast(sibling).getByRole('button', { name: 'Rename', exact: true }).click();
    await cast(sibling).getByLabel('Cast member name', { exact: true }).fill(savedName);
    await cast(sibling).getByRole('button', { name: 'Save name', exact: true }).click();
    await expect(cast(sibling).getByRole('button', { name: savedName, exact: true })).toBeVisible();
    const current = await exportStudio(sibling);

    await page.evaluate(() => document.dispatchEvent(new Event('release-copy')));
    const error = dialog.getByRole('alert');
    await expect(error).toHaveText('The original changed before the copy was saved. Try again.');
    await expect(error).toBeFocused();
    await expect(name).toHaveValue('Reviewed branch');
    await expect(
      sibling.locator('.diagram-item').filter({ hasText: 'Reviewed branch' }),
    ).toHaveCount(0);

    await duplicate.click();
    await expect(dialog).toBeHidden();
    await expect(
      page.getByRole('heading', { name: 'Reviewed branch', exact: true, level: 1 }),
    ).toBeVisible();
    await expect(cast(page).getByRole('button', { name: savedName, exact: true })).toBeVisible();
    const copied = await exportStudio(page);
    expect(copied.graph.diagram.id).not.toBe(current.graph.diagram.id);
    expect(authored(copied).assets.map(({ sha256 }) => sha256)).toEqual(
      authored(current).assets.map(({ sha256 }) => sha256),
    );
    expect(authored(await exportStudio(sibling))).toEqual(authored(current));
  } finally {
    await sibling.close();
  }
});

test('starts a blank Studio with the Stage, Cast and Score ready for the first drawing', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openWorkspace(page);
  const stage = page.locator('.studio-dock-stage');
  const charts = page.locator('.studio-dock-charts');
  const cast = page.getByRole('complementary', { name: 'Cast', exact: true });
  const score = page.getByRole('region', { name: 'Score panel', exact: true });

  await page
    .getByRole('button', { name: /^New diagram\b/ })
    .first()
    .click();
  const create = page.getByRole('dialog', { name: 'New diagram', exact: true });
  await create.getByLabel('New diagram name', { exact: true }).fill('Ordinary blank chart');
  await create.getByRole('button', { name: 'Create diagram', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Ordinary blank chart', level: 1 })).toBeVisible();
  await expect(charts).toBeVisible();
  await expect(stage).toBeHidden();
  await expect(cast).toBeHidden();
  await expect(score).toBeHidden();

  await createExample(page, 'Blank Studio', 'First artwork');
  await expect(stage).toBeVisible();
  await expect(cast).toBeVisible();
  await expect(score).toBeVisible();
  const original = await exportStudio(page);
  const project = authored(original);
  expect(project).toMatchObject({
    cast: [],
    sprites: [],
    spans: [],
    scenes: [{ name: 'Scene 1', frameCount: 120 }],
    channels: [{ name: 'Channel 1' }],
    stageFrame: { widthPx: 1280, heightPx: 720, background: 'transparent' },
  });

  const frame = stage.locator('[data-stage-frame]');
  const frameBefore = (await frame.boundingBox())!;
  await stage.getByRole('button', { name: 'Draw rectangle', exact: true }).click();
  const drawing = stage.getByRole('group', { name: 'Draw rectangle on Stage', exact: true });
  await page.mouse.move(
    frameBefore.x + frameBefore.width * 0.3,
    frameBefore.y + frameBefore.height * 0.3,
  );
  await page.mouse.down();
  await page.mouse.move(
    frameBefore.x + frameBefore.width * 0.7,
    frameBefore.y + frameBefore.height * 0.65,
    { steps: 6 },
  );
  await page.mouse.up();
  await expect(cast.getByRole('button', { name: 'Rectangle', exact: true })).toBeVisible();
  await expect(
    score.getByRole('button', { name: 'Rectangle, Channel 1, frames 0 through 119', exact: true }),
  ).toBeVisible();
  await expect.poll(async () => (await frame.boundingBox())?.x).toBeCloseTo(frameBefore.x, 0);
  await drawing.press('Escape');

  const saved = await exportStudio(page);
  const artwork = authored(saved);
  expect(saved.graph.nodes).toEqual([]);
  expect(saved.graph.edges).toEqual([]);
  expect(artwork.scenes).toEqual(project.scenes);
  expect(artwork.cast).toMatchObject([
    { name: 'Rectangle', content: { kind: 'shape', shape: 'rectangle' } },
  ]);
  expect(artwork.sprites).toMatchObject([{ name: 'Rectangle', castId: artwork.cast[0].id }]);
  expect(artwork.spans).toMatchObject([
    {
      channelId: project.channels[0].id,
      spriteId: artwork.sprites[0].id,
      firstFrame: 0,
      endFrame: 120,
    },
  ]);

  await page.getByRole('button', { name: 'Window', exact: true }).click();
  await page.getByRole('button', { name: 'Close Cast', exact: true }).click();
  await expect(cast).toBeHidden();
  await stage.getByRole('button', { name: 'Draw circle', exact: true }).click();
  await stage.getByRole('group', { name: 'Draw circle on Stage', exact: true }).press('Enter');
  await expect(stage.locator('[data-sprite-id]')).toHaveCount(2);
  await expect(cast).toBeHidden();
});

test('uses the opening Score frame in idle Stage Preview', async ({ page }) => {
  const password = await openWorkspace(page);
  const title = 'Preview layer timing';
  await createTemplate(page, 'Blank Studio', title);
  const stage = page.locator('.studio-dock-stage');
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const cursor = score.getByRole('slider', { name: 'Score playhead', exact: true });
  await cursor.press('PageUp');
  await expect(cursor).toHaveAttribute('aria-valuenow', '10');

  const frame = (await stage.locator('[data-stage-frame]').boundingBox())!;
  await stage.getByRole('button', { name: 'Draw rectangle', exact: true }).click();
  await page.mouse.move(frame.x + frame.width * 0.28, frame.y + frame.height * 0.28);
  await page.mouse.down();
  await page.mouse.move(frame.x + frame.width * 0.58, frame.y + frame.height * 0.58, { steps: 10 });
  await page.mouse.up();
  const saved = authored(await exportStudio(page));
  const [sprite] = saved.sprites;
  expect(saved.cast).toMatchObject([
    { id: sprite.castId, content: { kind: 'shape', shape: 'rectangle' } },
  ]);
  expect(saved.spans).toMatchObject([
    { spriteId: sprite.id, channelId: saved.channels[0].id, firstFrame: 10 },
  ]);

  await score.getByText('Markers and cues', { exact: true }).click();
  const cue = score.getByRole('form', { name: 'Add Score cue' });
  await cue.getByLabel('Cue frame').fill('0');
  await cue.getByLabel('Signal name').fill('opening-review');
  await cue.getByRole('button', { name: 'Add cue', exact: true }).click();
  await expect(
    score.getByRole('button', {
      name: 'Edit cue at frame 0, Wait for opening-review',
      exact: true,
    }),
  ).toBeVisible();
  await page.reload();
  await page.getByLabel('Workspace password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible();
  await expect(cursor).toHaveAttribute('aria-valuenow', '0');

  const artwork = stage.locator(`[data-sprite-id="${sprite.id}"]`);
  await expect(artwork).toBeVisible();
  await stage.getByRole('button', { name: 'Preview Stage', exact: true }).click();
  await expect(stage.locator('[data-stage-frame-mode="presentation"]')).toBeVisible();
  await expect(artwork).toHaveCount(0);

  await cursor.press('PageUp');
  await expect(cursor).toHaveAttribute('aria-valuenow', '10');
  await expect(artwork).toBeVisible();
  await cursor.press('Home');
  await expect(cursor).toHaveAttribute('aria-valuenow', '0');
  await expect(artwork).toHaveCount(0);

  await score.getByRole('button', { name: 'Return to live Score', exact: true }).click();
  await expect(artwork).toHaveCount(0);
  await score.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(score.getByText('Waiting for opening-review', { exact: true })).toBeVisible();
  await expect(artwork).toHaveCount(0);
});

test('draws Stage shapes on visible Score channels and releases an occupied solo', async ({
  page,
}) => {
  await openWorkspace(page);
  await createTemplate(page, 'Blank Studio', 'Visible artwork');
  const stage = page.locator('.studio-dock-stage');
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const hideFirstChannel = score.getByRole('button', {
    name: 'Hide channel Channel 1',
    exact: true,
  });
  const artwork = (id: string) => stage.locator(`[data-sprite-id="${id}"]`);
  const draw = async (shape: 'rectangle' | 'circle') => {
    await stage.getByRole('button', { name: `Draw ${shape}`, exact: true }).click();
    const drawing = stage.getByRole('group', {
      name: `Draw ${shape} on Stage`,
      exact: true,
    });
    await drawing.press('Enter');
    await drawing.press('Escape');
  };

  await hideFirstChannel.click();
  const selectFirstChannel = score.getByRole('button', {
    name: 'Select channel Channel 1',
    exact: true,
  });
  await selectFirstChannel.click();
  await expect(selectFirstChannel).toHaveAttribute('aria-pressed', 'true');
  await expect(hideFirstChannel).toHaveAttribute('aria-pressed', 'true');
  await draw('rectangle');
  const first = authored(await exportStudio(page));
  const [rectangle] = first.sprites;
  expect(first.channels.map(({ name }) => name)).toEqual(['Channel 1', rectangle.name]);
  expect(first.spans).toMatchObject([
    { spriteId: rectangle.id, channelId: first.channels[1].id, firstFrame: 0, endFrame: 120 },
  ]);
  await expect(artwork(rectangle.id)).toBeVisible();
  await expect(artwork(rectangle.id)).toHaveAttribute('data-selected', 'true');
  await expect(hideFirstChannel).toHaveAttribute('aria-pressed', 'true');

  await score.getByRole('button', { name: 'Add channel', exact: true }).click();
  const hideThirdChannel = score.getByRole('button', {
    name: 'Hide channel Channel 3',
    exact: true,
  });
  const solo = score.getByRole('button', { name: 'Solo channel Channel 3', exact: true });
  await hideThirdChannel.click({ modifiers: ['Alt'] });
  await expect(solo).toHaveAttribute('aria-pressed', 'true');
  await expect(hideThirdChannel).toHaveAttribute('aria-pressed', 'false');
  await expect(artwork(rectangle.id)).toBeHidden();
  await draw('circle');
  const second = authored(await exportStudio(page));
  expect(second.channels).toEqual([
    ...first.channels,
    expect.objectContaining({ name: 'Channel 3' }),
  ]);
  const circle = second.sprites.find(({ id }) => id !== rectangle.id)!;
  expect(second.spans).toContainEqual(
    expect.objectContaining({
      spriteId: circle.id,
      channelId: second.channels[2].id,
      firstFrame: 0,
      endFrame: 120,
    }),
  );
  await expect(solo).toHaveAttribute('aria-pressed', 'true');
  await expect(artwork(circle.id)).toBeVisible();
  await expect(artwork(circle.id)).toHaveAttribute('data-selected', 'true');
  await hideThirdChannel.click({ modifiers: ['Alt'] });
  await expect(solo).toHaveAttribute('aria-pressed', 'false');
  await expect(hideFirstChannel).toHaveAttribute('aria-pressed', 'true');
  await expect(artwork(rectangle.id)).toBeVisible();
  await hideThirdChannel.click({ modifiers: ['Alt'] });
  await expect(solo).toHaveAttribute('aria-pressed', 'true');

  await draw('rectangle');
  const third = authored(await exportStudio(page));
  const newRectangle = third.sprites.find(({ id }) => id !== rectangle.id && id !== circle.id)!;
  expect(third.channels).toEqual([
    ...second.channels,
    expect.objectContaining({ name: newRectangle.name }),
  ]);
  expect(third.spans).toContainEqual(
    expect.objectContaining({
      spriteId: newRectangle.id,
      channelId: third.channels[3].id,
      firstFrame: 0,
      endFrame: 120,
    }),
  );
  await expect(solo).toHaveAttribute('aria-pressed', 'false');
  await expect(hideFirstChannel).toHaveAttribute('aria-pressed', 'true');
  await expect(artwork(rectangle.id)).toBeVisible();
  await expect(artwork(circle.id)).toBeVisible();
  await expect(artwork(newRectangle.id)).toBeVisible();
  await expect(artwork(newRectangle.id)).toHaveAttribute('data-selected', 'true');

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(artwork(newRectangle.id)).toHaveCount(0);
  expect(authored(await exportStudio(page))).toEqual(second);
  await expect(hideFirstChannel).toHaveAttribute('aria-pressed', 'true');
});

test.describe('Blank Studio on touch', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test('starts on Stage and keeps the compact Charts and Score switches available', async ({
    page,
  }) => {
    await openWorkspace(page);
    await createTemplate(page, 'Blank Studio', 'Phone artwork');
    const switcher = page.getByRole('navigation', { name: 'Studio panels', exact: true });
    const stageSwitch = switcher.getByRole('button', { name: 'Stage', exact: true });
    const chartsSwitch = switcher.getByRole('button', { name: 'Charts', exact: true });
    const stage = page.locator('.studio-dock-stage');
    for (const [control, name] of [
      [stageSwitch, 'Stage'],
      [chartsSwitch, 'Charts'],
    ] as const) {
      await expect(control.locator('svg[aria-hidden="true"]')).toBeVisible();
      await expect(control).toHaveText('');
      await expect(control).toHaveAttribute('title', name);
      const bounds = await control.boundingBox();
      expect(bounds?.width).toBeGreaterThanOrEqual(44);
      expect(bounds?.height).toBeGreaterThanOrEqual(44);
    }
    await expect(stageSwitch).toHaveAttribute('aria-pressed', 'true');
    await expect(chartsSwitch).toHaveAttribute('aria-pressed', 'false');

    await stage.getByRole('button', { name: 'Draw rectangle', exact: true }).tap();
    const drawing = stage.getByRole('group', { name: 'Draw rectangle on Stage', exact: true });
    await drawing.tap();
    await expect(stage.locator('[data-sprite-id]')).toHaveCount(1);
    await drawing.press('Escape');

    await chartsSwitch.tap();
    await expect(chartsSwitch).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Window', exact: true }).tap();
    await page.getByRole('button', { name: 'Open Score', exact: true }).tap();
    const score = page.getByRole('region', { name: 'Score panel', exact: true });
    await expect(
      score.getByRole('button', {
        name: 'Rectangle, Channel 1, frames 0 through 119',
        exact: true,
      }),
    ).toBeVisible();
    await score.getByRole('button', { name: 'Close Score panel', exact: true }).tap();
    await expect(chartsSwitch).toHaveAttribute('aria-pressed', 'true');
    await expect(stageSwitch).toHaveAttribute('aria-pressed', 'false');
    await stageSwitch.press('Enter');
    await expect(stageSwitch).toBeFocused();
    await expect(stageSwitch).toHaveAttribute('aria-pressed', 'true');
  });
});

test('makes a shareable explanation from the Whiteboard template and leaves a new copy intact', async ({
  context,
  page,
}) => {
  test.setTimeout(150_000);
  await openWorkspace(page);
  const title = 'Whiteboard to Player';
  await createExample(page, 'Whiteboard walkthrough', title);
  const initial = await exportStudio(page);
  expect(initial.graph.nodes.map(({ title }) => title).sort()).toEqual(['Intake', 'Review']);
  expect(initial.graph.edges).toHaveLength(1);
  expect(authored(initial).scenes).toEqual([]);
  expect(authored(initial).cast.map(({ name }) => name)).toContain('Checkout sketch');

  await page.getByRole('button', { name: 'Connect nodes', exact: true }).click();
  const connection = page.getByRole('dialog', { name: 'Connect nodes', exact: true });
  await connection.getByLabel('Connection from', { exact: true }).selectOption({ label: 'Review' });
  await connection.getByLabel('Connection to', { exact: true }).selectOption({ label: 'Intake' });
  await connection.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect(connection).toBeHidden();

  const cast = page.getByRole('complementary', { name: 'Cast', exact: true });
  await revealPanel(page, 'Cast', cast);
  await cast
    .getByLabel('Import image to Cast', { exact: true })
    .setInputFiles(await whiteboard(page, sketchName, '#215d68'));
  const scorePanel = page.getByRole('region', { name: 'Score panel', exact: true });
  await revealPanel(page, 'Score', scorePanel);
  await scorePanel.getByRole('button', { name: 'Create Score', exact: true }).click();
  const score = scorePanel.getByRole('region', { name: 'Score controls', exact: true });
  await cast.getByRole('button', { name: sketchName, exact: true }).click();
  await cast.getByRole('button', { name: 'Place at Score frame', exact: true }).click();
  await addReviewMarker(score);

  const editor = await stageBehavior(page, sketchName);
  const keys = page.getByRole('region', { name: 'Keyframes', exact: true });
  await keys
    .getByRole('combobox', { name: 'Animated property', exact: true })
    .selectOption('opacity');
  await keys.getByLabel('Frame offset', { exact: true }).fill(String(reviewFrame));
  await keys.getByLabel('Opacity', { exact: true }).fill('0.6');
  await keys.getByRole('button', { name: 'Add keyframe', exact: true }).click();
  const stage = page.locator('.studio-stage');
  const art = stage
    .locator('.studio-stage-sprite')
    .filter({ has: page.getByRole('img', { name: sketchName, exact: true }) });
  await score.getByLabel('Preview frame', { exact: true }).fill(String(reviewFrame));
  await score.getByRole('button', { name: 'Preview', exact: true }).click();
  await expect(art).toHaveCSS('opacity', '0.6');
  await score.getByRole('button', { name: 'Return to live Score', exact: true }).click();

  await editor.getByText('Activation preset', { exact: true }).click();
  await editor
    .getByRole('combobox', { name: 'Activation marker', exact: true })
    .selectOption({ label: markerName });
  const beforePreset = await exportStudio(page);
  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await editor.getByRole('button', { name: 'Add marker activation Behavior', exact: true }).click();
  const retryPreset = editor.getByRole('button', { name: 'Retry Behavior edit', exact: true });
  await expect(retryPreset).toBeVisible();
  expect(await exportStudio(page)).toEqual(beforePreset);
  await retryPreset.press('Enter');
  await expect(editor.getByRole('group', { name: 'Go to marker on activation' })).toBeVisible();
  const savedPreset = await exportStudio(page);
  expect(savedPreset.graph.diagram.version).toBe(beforePreset.graph.diagram.version + 1);
  const preset = savedPreset.graph.diagram.settings.behaviors?.definitions.filter(
    ({ name }) => name === 'Go to marker on activation',
  );
  expect(preset).toHaveLength(1);
  expect(authored(savedPreset).behaviorInstances).toMatchObject([
    { definitionId: preset![0].id, enabled: false },
  ]);
  await approveBehavior(editor);
  const enabled = editor.getByRole('checkbox', { name: 'Enabled', exact: true });
  await enabled.click();
  await expect(enabled).toBeChecked();
  await page.getByRole('button', { name: 'Preview Stage', exact: true }).click();
  const activationName = `Activate ${sketchName}`;
  await stage.getByRole('button', { name: activationName, exact: true }).press('Enter');
  await expect(score.getByText(`Live frame ${reviewFrame}`, { exact: true })).toBeVisible();
  await expect(score.getByText('Waiting for continue-review', { exact: true })).toBeVisible();
  await expect(art).toHaveCSS('opacity', '0.6');
  await score.getByRole('button', { name: 'Stop run', exact: true }).click();

  await mode(page, 'Explain').click();
  const explain = page.getByRole('region', { name: 'Explain', exact: true });
  await explain.getByRole('button', { name: 'Add step', exact: true }).click();
  const step = explain.getByRole('form', { name: 'Explain step settings', exact: true });
  const stepTitle = 'Review incoming work';
  await step.getByLabel('Step title', { exact: true }).fill(stepTitle);
  await step.getByLabel('Instructions', { exact: true }).fill('Follow work from intake to review.');
  await step
    .getByRole('combobox', { name: 'Score marker', exact: true })
    .selectOption({ label: markerName });
  await step.getByText(/^Chart objects ·/).click();
  for (const label of ['Intake', 'Review'])
    await step.getByRole('checkbox', { name: label, exact: true }).check();
  await step
    .getByRole('list', { name: 'Chart links', exact: true })
    .getByRole('checkbox')
    .first()
    .check();
  await step.getByRole('button', { name: 'Save step', exact: true }).click();
  const edited = await exportStudio(page);
  expect(edited.graph.edges).toHaveLength(2);
  const intake = edited.graph.nodes.find(({ title }) => title === 'Intake')!;
  const review = edited.graph.nodes.find(({ title }) => title === 'Review')!;
  expect(edited.graph.edges).toContainEqual(
    expect.objectContaining({ sourceNodeId: review.id, targetNodeId: intake.id }),
  );

  await page.getByRole('button', { name: 'Window', exact: true }).click();
  await page.getByRole('button', { name: 'Export Player package', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Export Player package', exact: true });
  await dialog.getByRole('checkbox', { name: stepTitle, exact: true }).check();
  await dialog.getByRole('button', { name: 'Review package', exact: true }).click();
  await expect(dialog.getByRole('region', { name: 'Package content', exact: true })).toBeVisible();
  const opened = context.waitForEvent('page');
  await dialog.getByRole('button', { name: 'Open audience preview', exact: true }).click();
  const audience = await opened;
  const player = audience.getByRole('region', { name: 'Studio Player', exact: true });
  await expect(player.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible();
  await expect(player.getByRole('button', { name: 'Play', exact: true })).toBeDisabled();
  const sources = player.getByRole('region', { name: 'Behavior sources', exact: true });
  await sources.getByText('Go to marker on activation · v4', { exact: true }).click();
  await sources
    .getByRole('button', { name: 'Allow Go to marker on activation', exact: true })
    .click();
  await player.getByRole('button', { name: activationName, exact: true }).press('Enter');
  await expect(player.getByText(`Live frame ${reviewFrame}`, { exact: true })).toBeVisible();
  await expect(player.getByText('Score waiting', { exact: true })).toBeVisible();
  await audience.close();

  const downloading = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Download Player package', exact: true }).click();
  const download = await downloading;
  const files = unzipSync(await readFile((await download.path())!));
  const content = JSON.parse(new TextDecoder().decode(files['content.json']));
  expect(content.graph.diagram.name).toBe(title);
  expect(content.graph.diagram.settings.studio.explainSteps[0]).toMatchObject({ title: stepTitle });

  await createExample(page, 'Whiteboard walkthrough', 'Second whiteboard copy');
  const second = await exportStudio(page);
  expect(second.graph.diagram.id).not.toBe(initial.graph.diagram.id);
  expect(second.graph.edges).toHaveLength(1);
  expect(authored(second).scenes).toEqual([]);
  expect(authored(second).assets.map(({ sha256 }) => sha256)).toEqual(
    authored(initial).assets.map(({ sha256 }) => sha256),
  );
  expect(new Set([...second.graph.nodes, ...initial.graph.nodes].map(({ id }) => id)).size).toBe(4);
});

test('compares both saved Checkout queue workloads through Score', async ({ page }) => {
  test.setTimeout(90_000);
  await openWorkspace(page);
  await createExample(page, 'Checkout queue');
  const score = page.getByRole('region', { name: 'Score controls', exact: true });
  const scenario = page.getByRole('combobox', { name: 'Score scenario', exact: true });
  const initial = await exportStudio(page);
  expect(initial.graph.simulation?.scenarios.map(({ name }) => name)).toEqual([
    'Normal day',
    'Rush hour',
  ]);
  const model = initial.graph.simulation!;
  const work = model.nodes.find(({ type }) => type === 'work')!;
  const charts = page.locator('.studio-charts');
  const chartNode = charts.locator(`.react-flow__node[data-id="${work.id}"]`);

  for (const sample of [
    { label: 'Normal day', completed: 6 },
    { label: 'Rush hour', completed: 24 },
  ]) {
    await scenario.selectOption({ label: sample.label });
    await score.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(scenario).toBeDisabled();
    await expect(score.getByText(/^Completed(?: · Score held)?$/)).toBeVisible({ timeout: 15_000 });
    await chartNode.press('Space');
    await expect(
      charts
        .locator(`[data-simulation-logical-node="${work.id}"]`)
        .first()
        .locator('.simulation-node-queue'),
    ).toHaveText(`Queue 0 · done ${sample.completed}`);
    await score.getByRole('button', { name: 'Reset', exact: true }).click();
    await expect(score.getByText('Ready', { exact: true })).toBeVisible();
    await expect(
      scenario.getByRole('option', { name: sample.label, exact: true }),
    ).toHaveJSProperty('selected', true);
    await score.getByRole('button', { name: 'Stop run', exact: true }).click();
    await expect(scenario).toBeEnabled();
  }
});

test('scrubs the Countdown example without a process model', async ({ page }) => {
  await openWorkspace(page);
  await createExample(page, 'Countdown');
  const score = page.getByRole('region', { name: 'Score controls', exact: true });
  await score.getByLabel('Preview frame', { exact: true }).fill('60');
  await score.getByRole('button', { name: 'Preview', exact: true }).click();
  await expect(score.getByText('Previewing Countdown, frame 60', { exact: true })).toBeVisible();
  await expect(page.locator('.studio-stage').getByText('2', { exact: true })).toBeVisible();
  await expect(score.getByText('Simulation 0.000 s', { exact: true })).toBeVisible();
  await score.getByRole('button', { name: 'Return to live Score', exact: true }).click();
  await expect(score.getByText('Ready', { exact: true })).toBeVisible();
  expect((await exportStudio(page)).graph.simulation).toBeUndefined();
});

test('reroutes deliveries in the Network redundancy example', async ({ page }) => {
  await openWorkspace(page);
  await createExample(page, 'Network redundancy');
  await mode(page, 'Explore').click();
  const inspector = page.getByRole('region', { name: 'Inspector panel', exact: true });
  await inspector.getByRole('button', { name: 'Play Explore', exact: true }).click();
  const readout = page.getByRole('region', { name: 'Charts Explore readout', exact: true });
  await expect(readout.getByText('Last route: Primary route', { exact: true })).toBeVisible();
  const primary = inspector.getByRole('checkbox', { name: 'Primary route', exact: true });
  await primary.press('Space');
  await expect(primary).not.toBeChecked();
  await expect(readout.getByText('Last route: Reserve route', { exact: true })).toBeVisible();
  await inspector.getByRole('button', { name: 'Reset Explore', exact: true }).click();
  await expect(primary).toBeChecked();
});

test('follows the Network redundancy template from Studio to an offline Explain walkthrough', async ({
  browser,
  page,
}) => {
  const title = 'Delivery failover';
  const steps = ['Follow the primary route', 'Switch to the reserve', 'Test a full outage'];
  await openWorkspace(page, { fromHomepage: true });
  await createExample(page, 'Network redundancy', title);
  const charts = page.locator('.studio-dock-charts');
  await charts.getByRole('button', { name: /^fit view$/i }).click();
  await charts.locator('.react-flow__node').getByText('Reserve path', { exact: true }).click();
  const inspector = page.getByRole('region', { name: 'Inspector panel', exact: true });
  await revealPanel(page, 'Inspector', inspector);
  await inspector.getByRole('button', { name: 'Diagram', exact: true }).click();
  await inspector.getByRole('textbox', { name: 'Node title', exact: true }).fill('Backup station');

  await mode(page, 'Explain').click();
  const explain = page.getByRole('region', { name: 'Explain', exact: true });
  await explain.getByRole('button', { name: 'Preview saved step', exact: true }).click();
  const player = page.getByRole('region', { name: 'Diagram player', exact: true });
  const active = player.locator('.presentation-current');
  const result = player.getByLabel('Experiment results', { exact: true });
  const next = player.getByRole('button', { name: 'Next Explain step', exact: true });
  const primary = player.getByRole('checkbox', { name: 'Primary route', exact: true });
  const reserve = player.getByRole('checkbox', { name: 'Reserve route', exact: true });
  await expect(active).toHaveText(steps[0]);
  await expect(result.getByText('Primary route', { exact: true })).toBeVisible();
  await next.press('Enter');
  await expect(active).toHaveText(steps[1]);
  await expect(primary).toBeEnabled();
  await primary.press('Space');
  await expect(result.getByText('Reserve route', { exact: true })).toBeVisible();
  await next.press('Enter');
  await expect(active).toHaveText(steps[2]);
  await expect(reserve).toBeEnabled();
  await reserve.press('Space');
  await expect(result.getByText('No open route', { exact: true })).toBeVisible();
  const failed = result.locator('div').filter({ hasText: 'Failed deliveries' }).locator('dd');
  await expect(failed).toHaveText(/^[1-9]\d*$/);
  await player.getByRole('button', { name: 'Restart Explain', exact: true }).press('Enter');
  await expect(active).toHaveText(steps[0]);
  await expect(result.getByText('Primary route', { exact: true })).toBeVisible();
  await expect(primary).toBeChecked();
  await expect(failed).toHaveText('0');
  await player.getByRole('button', { name: 'Close diagram player', exact: true }).click();

  const dialog = await openExport(page);
  for (const name of [...steps, 'Offered load', 'Primary route', 'Reserve route'])
    await dialog.getByRole('checkbox', { name, exact: true }).check();
  const reviewed = await review(dialog);
  await expect(
    reviewed.getByText('Explain steps and Explore controls', { exact: true }),
  ).toBeVisible();
  const downloading = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Download Player package', exact: true }).click();
  const download = await downloading;
  const archive = await readFile((await download.path())!);
  const files = unzipSync(archive);
  const content = JSON.parse(
    new TextDecoder().decode(files['content.json']),
  ) as StudioPlayerContent;
  const backup = content.graph.nodes.find(({ title }) => title === 'Backup station');
  const published = content.graph.diagram.settings.studio as ReturnType<typeof authored>;
  expect(backup).toBeDefined();
  expect(published.explainSteps?.map(({ title }) => title)).toEqual(steps);
  expect(published.explainSteps?.[1].nodeIds).toContain(backup!.id);
  expect(published.exploreControls?.map(({ input }) => input.initial)).toEqual([3600, true, true]);

  await createExample(page, 'Network redundancy', 'New redundancy copy');
  const copy = await exportStudio(page);
  expect(copy.graph.nodes.some(({ title }) => title === 'Reserve path')).toBe(true);
  expect(authored(copy).explainSteps?.[1].id).not.toBe(published.explainSteps?.[1].id);
  await page.close();

  const hosting = await servePackage(files, false);
  const viewer = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const standalone = await viewer.newPage();
    await standalone.goto(hosting.url);
    const open = standalone.getByLabel('Open Player package', { exact: true });
    await expect(open).toBeEnabled();
    const network: string[] = [];
    await viewer.route(/^https?:\/\//, (route) => {
      network.push(route.request().url());
      return route.abort();
    });
    await open.setInputFiles({
      name: download.suggestedFilename(),
      mimeType: 'application/zip',
      buffer: archive,
    });
    const audience = standalone.getByRole('region', { name: 'Studio Player', exact: true });
    await expect(audience.getByRole('heading', { name: title, exact: true })).toBeVisible();
    await audience.getByRole('button', { name: 'Explain', exact: true }).press('Enter');
    const current = audience.getByRole('region', { name: 'Current Explain step', exact: true });
    const readout = audience.getByRole('region', { name: 'Charts Explore readout', exact: true });
    await expect(current.getByRole('heading', { name: steps[0], exact: true })).toBeVisible();
    await expect(readout.getByText('Last route: Primary route', { exact: true })).toBeVisible();
    await audience.getByRole('button', { name: 'Next step', exact: true }).press('Enter');
    await expect(current.getByRole('heading', { name: steps[1], exact: true })).toBeVisible();
    const route = audience.getByRole('checkbox', { name: 'Primary route', exact: true });
    await expect(route).toBeEnabled();
    await route.press('Space');
    await expect(readout.getByText('Last route: Reserve route', { exact: true })).toBeVisible();
    await audience.getByRole('button', { name: 'Reset', exact: true }).press('Enter');
    await expect(current.getByRole('heading', { name: steps[0], exact: true })).toBeVisible();
    await expect(route).toBeChecked();
    await expect(readout.getByText('Last route: Primary route', { exact: true })).toBeVisible();
    expect(network).toEqual([]);
  } finally {
    await viewer.close();
    await hosting.close();
  }
});

test('reviews, runs and resets a contact Behavior in the Bouncing ball example', async ({
  page,
}) => {
  await openWorkspace(page);
  await createExample(page, 'Bouncing ball');
  const editor = await stageBehavior(page, 'Ball');
  await editor
    .getByRole('combobox', { name: 'Saved Behavior', exact: true })
    .selectOption({ label: 'Floor contact' });
  await approveBehavior(editor);
  const score = page.getByRole('region', { name: 'Score controls', exact: true });
  await score.getByRole('button', { name: 'Play', exact: true }).click();
  const physics = page.getByRole('region', { name: 'Physics values', exact: true });
  await expect(physics.getByText(/^Hits [1-9]\d*$/)).toBeVisible();
  await score.getByRole('button', { name: 'Reset', exact: true }).click();
  await expect(score.getByText('Ready', { exact: true })).toBeVisible();
  await expect(physics.getByText('Hits 0', { exact: true })).toBeVisible();
});

test('creates an editable Mass and impulse example and compares both bodies', async ({ page }) => {
  await openWorkspace(page);
  await createExample(page, 'Mass and impulse', 'My impulse study');
  const saved = await exportStudio(page);
  expect(saved.graph.diagram.metadata.studioTemplate).toBe('studio-mass-and-impulse');
  const ball = authored(saved).sprites.find(({ name }) => name === 'Light ball')!;
  const editor = await stageBehavior(page, 'Light ball');
  await editor
    .getByRole('combobox', { name: 'Saved Behavior', exact: true })
    .selectOption({ label: 'Same impulse' });
  await approveBehavior(editor);

  const score = page.getByRole('region', { name: 'Score controls', exact: true });
  const play = score.getByRole('button', { name: 'Play', exact: true });
  const physics = page.getByRole('region', { name: 'Physics values', exact: true });
  const light = physics.locator(':scope > div').filter({ hasText: 'Light ball' });
  const heavy = physics.locator(':scope > div').filter({ hasText: 'Heavy ball' });
  await play.click();
  await expect(light).toContainText('Speed 4.00 m/s');
  await expect(heavy).toContainText('Speed 1.00 m/s');
  await score.getByRole('button', { name: 'Reset', exact: true }).click();
  await expect(light).toContainText('Speed 0.00 m/s');
  await expect(heavy).toContainText('Speed 0.00 m/s');

  await score.getByRole('button', { name: 'Stop run', exact: true }).click();
  const mass = page.getByRole('spinbutton', { name: 'Mass (kg)', exact: true });
  await mass.fill('2');
  await mass.press('Enter');
  expect(authored(await exportStudio(page)).bodies).toContainEqual(
    expect.objectContaining({ id: ball.bodyId, massKg: 2 }),
  );
  await play.click();
  await expect(light).toContainText('Speed 2.00 m/s');
  await expect(heavy).toContainText('Speed 1.00 m/s');
});
