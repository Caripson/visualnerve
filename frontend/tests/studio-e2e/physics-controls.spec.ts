import { randomUUID } from 'node:crypto';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { blankGraph } from '../../src/model/types';
import type { StudioWorkerUpdate } from '../../src/simulation/protocol';
import { withStudioProject } from '../../src/studio/authoring';
import { getStudioProject, type StudioEnvelope } from '../../src/studio/document';
import { drawStudioShape, enableStudioSpritePhysics } from '../../src/studio/physics-authoring';
import { createStudioPhysicsExample } from '../../src/studio/physics-examples';
import { authored, exportStudio, openWorkspace, unlockStudioWorkspace } from './fixtures';
import {
  openPresentationBindingFixture,
  presentationBindingFixture,
} from './presentation-binding-fixture';
import { injectStudioWriteFault } from './studio-write-fault-fixtures';

test.use({ hasTouch: true, actionTimeout: 10_000 });

function windowMenu(page: Page) {
  return page.getByRole('button', { name: 'Window', exact: true });
}

async function createBlank(page: Page, name: string) {
  const password = await openWorkspace(page);
  await page
    .getByRole('button', { name: /New diagram/ })
    .first()
    .click();
  await page.getByLabel('New diagram name').fill(name);
  await page
    .getByRole('region', { name: 'General diagrams', exact: true })
    .getByRole('button', { name: /^Blank\b/ })
    .click();
  await page.getByRole('button', { name: 'Create diagram', exact: true }).click();
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
  return password;
}

async function openPanel(page: Page, name: 'Stage' | 'Score' | 'Inspector') {
  const menu = windowMenu(page);
  await menu.click();
  const open = page.getByRole('button', { name: `Open ${name}`, exact: true });
  if (await open.isVisible()) await open.click();
  else await menu.click();
}

function stage(page: Page) {
  return page.locator('.studio-stage');
}

function physics(page: Page) {
  return page.getByRole('region', { name: 'Physics', exact: true });
}

function score(page: Page) {
  return page.getByRole('region', { name: 'Score controls', exact: true });
}

function action(controls: Locator | Page, name: string) {
  return controls.getByRole('button', { name, exact: true });
}

async function draw(
  page: Page,
  shape: 'rectangle' | 'circle',
  top: number,
  width: number,
  height: number,
  enablePhysics = true,
) {
  await stage(page)
    .getByRole('button', { name: `Draw ${shape}`, exact: true })
    .click();
  const surface = stage(page).getByRole('group', { name: `Draw ${shape} on Stage`, exact: true });
  await expect(surface).toBeFocused();
  const area = (await surface.boundingBox())!;
  const from = { x: area.x + 70, y: area.y + top };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + width, from.y + height, { steps: 6 });
  await page.mouse.up();
  await surface.press('Escape');
  if (enablePhysics) {
    await action(physics(page), 'Enable physics').click();
    await expect(
      physics(page).getByRole('checkbox', { name: 'Show collider', exact: true }),
    ).toBeVisible();
  }
}

async function setNumber(panel: Locator, name: string, value: string) {
  const field = panel.getByRole('spinbutton', { name, exact: true });
  await field.fill(value);
  await field.press('Enter');
  await expect(field).not.toHaveAttribute('aria-busy', 'true');
  await expect(field).toHaveValue(value);
}

async function extendTestScene(page: Page) {
  // Hold Score freezes the frame while physics still runs to the scene's time limit.
  // Leave time for the test to exercise the live controls on slower browsers.
  const panel = page.getByRole('region', { name: 'Score panel', exact: true });
  const settings = panel.getByLabel('Scene settings', { exact: true });
  await settings.click();
  await panel.getByLabel('Scene length in frames', { exact: true }).fill('900');
  const save = action(panel, 'Save scene');
  await save.click();
  await expect(save).toBeEnabled();
  await settings.click();
}

async function studioSeconds(controls: Locator) {
  const value = await controls.getByText(/^Simulation [\d.]+ s$/).textContent();
  return Number(value?.match(/[\d.]+/)?.[0]);
}

async function readNumber(label: Locator) {
  return Number(await label.textContent());
}

async function openExample(page: Page, option: string, title: string) {
  await createBlank(page, 'Physics examples workspace');
  await windowMenu(page).click();
  await page.getByText('Physics examples', { exact: true }).click();
  await page.getByRole('button', { name: option, exact: true }).click();
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
  await openPanel(page, 'Stage');
  await openPanel(page, 'Inspector');
  await openPanel(page, 'Score');
}

async function reviewSpriteBehavior(page: Page, sprite: string, name: string, statement: string) {
  await page.getByRole('combobox', { name: 'Stage sprite' }).selectOption({ label: sprite });
  const editor = page.getByRole('region', { name: `Sprite Behaviors for ${sprite}`, exact: true });
  await editor
    .getByRole('combobox', { name: 'Saved Behavior', exact: true })
    .selectOption({ label: name });
  await action(editor, 'Review saved source').click();
  const review = editor.getByRole('group', { name: `Review ${name}`, exact: true });
  await expect(review.locator('code')).toContainText(statement);
  await action(review, 'Allow saved source').click();
  await expect(action(editor, 'Revoke execution trust')).toBeVisible();
}

function stagePhysicsRow(page: Page, body: string) {
  return stage(page)
    .getByRole('region', { name: 'Physics values', exact: true })
    .locator(':scope > div')
    .filter({ hasText: body });
}

test('retries enabling physics without publishing a partial body or sprite link', async ({
  page,
}) => {
  await createBlank(page, 'Retry first physics body');
  await openPanel(page, 'Stage');
  await openPanel(page, 'Inspector');
  await draw(page, 'circle', 75, 58, 58, false);
  const inspector = physics(page);
  const enable = action(inspector, 'Enable physics');
  const outline = inspector.getByRole('checkbox', { name: 'Show collider', exact: true });
  const projections = stage(page).locator('.studio-stage-sprite[data-body-id]');
  const original = await exportStudio(page);

  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await enable.press('Enter');
  await expect(inspector.getByRole('alert')).toContainText(
    'Encrypted workspace transaction aborted.',
  );
  await expect(enable).toBeVisible();
  await expect(outline).toHaveCount(0);
  await expect(projections).toHaveCount(0);
  expect((await exportStudio(page)).graph).toEqual(original.graph);

  await action(inspector, 'Retry enabling physics').tap();
  await expect(outline).toBeVisible();
  await expect(projections).toHaveCount(1);
  const created = await exportStudio(page);
  const project = authored(created);
  expect(created.graph.diagram.version).toBe(original.graph.diagram.version + 1);
  expect(project.physics).toBeDefined();
  expect(project.bodies).toHaveLength(1);
  expect(project.sprites).toMatchObject([{ bodyId: project.bodies![0].id }]);

  await action(page, 'Undo').click();
  await expect(projections).toHaveCount(0);
  expect(authored(await exportStudio(page))).toEqual(authored(original));
  await action(page, 'Redo').click();
  await expect(projections).toHaveCount(1);
  expect(authored(await exportStudio(page))).toEqual(project);
});

test('requires a new Enable physics choice after the sprite moves', async ({ page }) => {
  await createBlank(page, 'Review moved physics sprite');
  await openPanel(page, 'Stage');
  await openPanel(page, 'Inspector');
  await draw(page, 'circle', 75, 58, 58, false);
  const inspector = physics(page);
  const initial = await exportStudio(page);
  const sprite = authored(initial).sprites[0];
  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await action(inspector, 'Enable physics').click();
  await expect(inspector.getByRole('alert')).toContainText(
    'Encrypted workspace transaction aborted.',
  );

  await action(stage(page), 'Select sprite Circle').press('Shift+ArrowRight');
  await expect(stage(page).locator(`[data-sprite-id="${sprite.id}"]`)).toHaveCSS(
    'left',
    `${sprite.transform.xPx + 10}px`,
  );
  const moved = await exportStudio(page);
  await action(inspector, 'Retry enabling physics').click();
  await expect(inspector.getByRole('alert')).toContainText(
    'The sprite geometry, Cast source or physics scale changed.',
  );
  expect((await exportStudio(page)).graph).toEqual(moved.graph);
  await action(inspector, 'Discard enabling physics draft').click();
  const enable = action(inspector, 'Enable physics');
  await expect(enable).toBeFocused();
  await enable.press('Enter');
  await expect(inspector.getByRole('checkbox', { name: 'Show collider' })).toBeVisible();
  const reviewed = authored(await exportStudio(page));
  expect(reviewed.bodies).toHaveLength(1);
  expect(reviewed.sprites[0].transform).toEqual(authored(moved).sprites[0].transform);
});

test('keeps the saved physics link and collider visible when unlinking fails', async ({ page }) => {
  await createBlank(page, 'Recoverable physics link');
  await openPanel(page, 'Stage');
  await openPanel(page, 'Inspector');
  await draw(page, 'circle', 72, 44, 44);
  await draw(page, 'rectangle', 158, 66, 26, false);
  const inspector = physics(page);
  const picker = inspector.getByRole('combobox', { name: 'Linked physics body' });
  const original = await exportStudio(page);
  const [body] = authored(original).bodies!;
  const projections = stage(page).locator(`.studio-stage-sprite[data-body-id="${body.id}"]`);
  const outline = stage(page).locator(`.studio-stage-collider[data-body-id="${body.id}"]`);

  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await picker.selectOption(body.id);
  await expect(inspector.getByRole('alert')).toContainText(
    'Encrypted workspace transaction aborted.',
  );
  await expect(inspector.getByRole('alert')).toContainText('Circle');
  await expect(picker).toHaveValue('');
  await expect(projections).toHaveCount(1);
  expect((await exportStudio(page)).graph).toEqual(original.graph);
  await action(inspector, 'Retry physics body link').click();
  await expect(picker).toHaveValue(body.id);
  await expect(picker).toBeFocused();
  await expect(projections).toHaveCount(2);
  await inspector.getByRole('checkbox', { name: 'Show collider', exact: true }).check();
  await expect(outline).toHaveCount(1);
  const linked = await exportStudio(page);
  expect(linked.graph.diagram.version).toBe(original.graph.diagram.version + 1);

  await injectStudioWriteFault(page, 'quota', 'diagrams');
  await picker.selectOption('');
  await expect(inspector.getByRole('alert')).toContainText('Injected Studio write quota failure.');
  await expect(picker).toHaveValue(body.id);
  await expect(projections).toHaveCount(2);
  await expect(outline).toHaveCount(1);
  expect((await exportStudio(page)).graph).toEqual(linked.graph);
  await action(inspector, 'Retry physics body link').click();
  await expect(picker).toHaveValue('');
  await expect(projections).toHaveCount(1);
  await expect(outline).toHaveCount(0);
  const unlinked = await exportStudio(page);
  expect(unlinked.graph.diagram.version).toBe(linked.graph.diagram.version + 1);
  expect(authored(unlinked)).toEqual(authored(original));
});

test('preserves a newer sprite physics link when another tab retries an older choice', async ({
  page,
  context,
}) => {
  const graph = drawStudioShape(createStudioPhysicsExample('impulse'), 'rectangle', {
    xPx: 90,
    yPx: 140,
    widthPx: 60,
    heightPx: 36,
  }).graph;
  const project = getStudioProject(graph)!;
  const [light, heavy] = project.bodies!;
  const rectangle = project.sprites.find(({ name }) => name === 'Rectangle')!;
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'physics-links.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(
    page.getByRole('heading', { name: graph.diagram.name, exact: true, level: 1 }),
  ).toBeVisible();
  await page
    .getByRole('combobox', { name: 'Stage sprite', exact: true })
    .selectOption({ label: 'Rectangle' });
  const inspector = physics(page);
  const picker = inspector.getByRole('combobox', { name: 'Linked physics body' });
  await exportStudio(page);
  await expect(picker).toHaveValue('');
  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await picker.selectOption(light.id);
  await expect(inspector.getByRole('alert')).toContainText(
    'Encrypted workspace transaction aborted.',
  );

  const sibling = await context.newPage();
  try {
    await sibling.goto(page.url());
    await unlockStudioWorkspace(sibling, password);
    await sibling
      .getByRole('combobox', { name: 'Stage sprite', exact: true })
      .selectOption({ label: 'Rectangle' });
    const siblingPicker = physics(sibling).getByRole('combobox', { name: 'Linked physics body' });
    await siblingPicker.selectOption(heavy.id);
    await expect(siblingPicker).toHaveValue(heavy.id);
    const newer = await exportStudio(sibling);

    await expect(picker).toHaveValue(heavy.id);
    await action(inspector, 'Retry physics body link').click();
    await expect(inspector.getByRole('alert')).toContainText(
      'The saved physics body link changed.',
    );
    await expect(picker).toHaveValue(heavy.id);
    expect((await exportStudio(page)).graph).toEqual(newer.graph);

    await action(inspector, 'Discard physics body link draft').press('Enter');
    await expect(picker).toBeFocused();
    await picker.selectOption(light.id);
    await expect(picker).toHaveValue(light.id);
    const reviewed = await exportStudio(page);
    expect(reviewed.graph.diagram.version).toBe(newer.graph.diagram.version + 1);
    expect(authored(reviewed).sprites.find(({ id }) => id === rectangle.id)?.bodyId).toBe(light.id);
    expect(authored(reviewed).bodies).toEqual(authored(newer).bodies);
  } finally {
    await sibling.close();
  }
});

test('keeps physics edits available for retry after encrypted storage failures', async ({
  page,
}) => {
  const password = await createBlank(page, 'Recoverable physics');
  await openPanel(page, 'Stage');
  await openPanel(page, 'Inspector');
  await draw(page, 'circle', 75, 58, 58);
  const inspector = physics(page);
  const mass = inspector.getByRole('spinbutton', { name: 'Mass (kg)', exact: true });
  const bodyType = inspector.getByRole('combobox', { name: 'Body type', exact: true });
  const original = await exportStudio(page);

  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await mass.fill('2.5');
  await mass.press('Enter');
  await expect(inspector.getByRole('alert')).toContainText(
    'Encrypted workspace transaction aborted.',
  );
  await expect(mass).toHaveValue('2.5');
  expect(authored(await exportStudio(page))).toEqual(authored(original));

  await mass.press('Enter');
  await expect(inspector.getByRole('alert')).toHaveCount(0);
  await expect(mass).not.toHaveAttribute('aria-busy', 'true');
  const heavier = await exportStudio(page);
  expect(heavier.graph.diagram.version).toBe(original.graph.diagram.version + 1);
  expect(authored(heavier).bodies).toMatchObject([{ type: 'dynamic', massKg: 2.5 }]);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(mass).toHaveValue('1');
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(mass).toHaveValue('2.5');
  const beforePreset = await exportStudio(page);

  await injectStudioWriteFault(page, 'quota', 'diagrams');
  await inspector
    .getByRole('combobox', { name: 'Physics preset', exact: true })
    .selectOption({ label: 'Moving platform' });
  await expect(inspector.getByRole('alert')).toContainText('Injected Studio write quota failure.');
  await expect(bodyType).toHaveValue('dynamic');
  expect(authored(await exportStudio(page))).toEqual(authored(beforePreset));
  await action(inspector, 'Retry Moving platform preset').tap();
  await expect(bodyType).toHaveValue('kinematic');
  const platform = await exportStudio(page);
  expect(platform.graph.diagram.version).toBe(beforePreset.graph.diagram.version + 1);
  expect(authored(platform).bodies).toMatchObject([{ type: 'kinematic', velocity: { xMps: 1 } }]);
  await page.reload();
  await unlockStudioWorkspace(page, password);
  await action(stage(page), 'Select sprite Circle').click();
  await expect(bodyType).toHaveValue('kinematic');
});

test('protects newer physics values while retrying an independent field', async ({
  page,
  context,
}) => {
  const password = await createBlank(page, 'Concurrent physics');
  await openPanel(page, 'Stage');
  await openPanel(page, 'Inspector');
  await draw(page, 'circle', 75, 58, 58);
  await exportStudio(page);
  const world = page.getByRole('region', { name: 'Physics world', exact: true });
  const mass = world.getByRole('spinbutton', { name: 'Mass (kg)', exact: true });
  const friction = world.getByRole('spinbutton', { name: 'Friction', exact: true });
  const gravity = world.getByRole('spinbutton', { name: 'Gravity (m/s²)', exact: true });

  const sibling = await context.newPage();
  try {
    await sibling.goto(page.url());
    await unlockStudioWorkspace(sibling, password);
    await openPanel(sibling, 'Inspector');
    await action(sibling, 'Physics world').click();
    const siblingWorld = sibling.getByRole('region', { name: 'Physics world', exact: true });
    await action(page, 'Physics world').click();
    await injectStudioWriteFault(page, 'abort', 'diagrams');
    await mass.fill('2.5');
    await mass.press('Enter');
    await expect(world.getByRole('alert')).toContainText(
      'Encrypted workspace transaction aborted.',
    );
    await setNumber(siblingWorld, 'Friction', '0.5');
    await expect(friction).toHaveValue('0.5');
    await action(world, 'Retry Mass (kg)').click();
    await expect(world.getByRole('alert')).toHaveCount(0);
    expect(authored(await exportStudio(page)).bodies).toMatchObject([
      { type: 'dynamic', friction: 0.5, massKg: 2.5 },
    ]);

    await injectStudioWriteFault(page, 'quota', 'diagrams');
    await gravity.fill('12');
    await gravity.press('Enter');
    await expect(world.getByRole('alert')).toContainText('Injected Studio write quota failure.');
    await setNumber(siblingWorld, 'Gravity (m/s²)', '16');
    const newer = await exportStudio(sibling);
    await expect(gravity).toHaveValue('12');
    await gravity.press('Enter');
    await expect(world.getByRole('alert')).toContainText(
      'The saved physics world settings changed.',
    );
    expect((await exportStudio(page)).graph.diagram.version).toBe(newer.graph.diagram.version);
    expect(authored(await exportStudio(page)).physics).toMatchObject({ gravityMps2: 16 });
    await gravity.press('Escape');
    await expect(gravity).toHaveValue('16');
    await expect(world.getByRole('alert')).toHaveCount(0);
  } finally {
    await sibling.close();
  }
});

test('captures the gravity committed by leaving an Inspector field to play Score', async ({
  page,
}) => {
  await createBlank(page, 'Gravity saved on blur');
  await openPanel(page, 'Stage');
  await openPanel(page, 'Inspector');
  await draw(page, 'circle', 75, 58, 58);
  await openPanel(page, 'Score');
  const player = score(page);
  const inspector = physics(page);
  const verticalVelocity = inspector.getByLabel('Body Y velocity (m/s)', { exact: true });
  await inspector.getByRole('spinbutton', { name: 'Gravity (m/s²)', exact: true }).fill('0');
  await action(player, 'Play').click();
  await expect.poll(() => studioSeconds(player)).toBeGreaterThan(0.2);
  await action(player, 'Pause').click();
  await expect(verticalVelocity).toHaveText('0');
  expect(authored(await exportStudio(page)).physics?.gravityMps2).toBe(0);
});

test('fits a selected unlinked collider in Build and keeps the authored audience frame', async ({
  page,
}) => {
  const fixture = await presentationBindingFixture();
  await openPresentationBindingFixture(page, fixture);
  await openPanel(page, 'Stage');
  await openPanel(page, 'Inspector');
  await openPanel(page, 'Score');
  await page.getByRole('button', { name: 'Physics world', exact: true }).click();
  const world = page.getByRole('region', { name: 'Physics world', exact: true });
  await expect(world.getByRole('combobox', { name: 'Physics body', exact: true })).toHaveValue(
    fixture.bodyId,
  );
  const outlineToggle = world.getByRole('checkbox', { name: 'Show collider', exact: true });
  const viewport = stage(page).locator('.studio-stage-viewport');
  const outline = viewport.locator(`[data-collider="rectangle"][data-body-id="${fixture.bodyId}"]`);
  const frame = viewport.locator('[data-stage-frame]');
  const fit = action(viewport, 'Fit Stage');
  const preview = action(page.locator('.studio-dock-stage'), 'Preview Stage');

  await setNumber(world, 'Start X (m)', '60');
  await setNumber(world, 'Start rotation (rad)', '0.6');
  await outlineToggle.check();
  await expect(outline).toHaveCSS('left', '1200px');
  await expect(outline).not.toBeInViewport();
  await fit.click();
  await expect(outline).toBeInViewport({ ratio: 0.96 });
  await expect(frame).toBeInViewport({ ratio: 0.96 });
  const wideFrame = (await frame.boundingBox())!.width;

  await preview.click();
  await expect(viewport).toHaveAttribute('data-stage-frame-mode', 'presentation');
  await expect(frame).toBeInViewport({ ratio: 0.96 });
  await expect(outline).toHaveCount(0);
  await expect(fit).toHaveCount(0);
  await preview.click();
  await expect(outline).toBeInViewport({ ratio: 0.96 });

  await outlineToggle.uncheck();
  await fit.click();
  await expect(outline).toHaveCount(0);
  await expect.poll(async () => (await frame.boundingBox())!.width).toBeGreaterThan(wideFrame);
  await outlineToggle.check();
  // Keep the camera manual when playback hides the rulers. Automatic fitting
  // would include the collider before the explicit Fit Stage check below.
  await action(viewport, 'Zoom In').click();
  await expect(outline).not.toBeInViewport();

  const play = score(page);
  await action(play, 'Play').click();
  await expect(play.getByText('Completed', { exact: true })).toBeVisible();
  const capturedPosition = await world.getByLabel('Body X (m)', { exact: true }).textContent();
  expect(Number(capturedPosition)).toBeGreaterThan(60);
  await setNumber(world, 'Start X (m)', '-60');
  await expect(world.getByLabel('Body X (m)', { exact: true })).toHaveText(capturedPosition!);
  await expect(outline).not.toBeInViewport();
  await fit.click();
  await expect(outline).toBeInViewport({ ratio: 0.96 });
  await expect(frame).toBeInViewport({ ratio: 0.96 });
});

test('authors a platform, changes its velocity, and applies one uncancelled Stage impulse', async ({
  browserName,
  context,
  page,
}) => {
  await createBlank(page, 'Controlled platform and ball');
  await openPanel(page, 'Stage');
  await openPanel(page, 'Inspector');
  await draw(page, 'rectangle', 68, 96, 27);
  const inspector = physics(page);
  const type = inspector.getByRole('combobox', { name: 'Body type', exact: true });
  await expect(type).toHaveValue('static');
  await inspector
    .getByRole('combobox', { name: 'Physics preset', exact: true })
    .selectOption({ label: 'Moving platform' });
  await expect(type).toHaveValue('kinematic');
  await expect(
    inspector.getByRole('combobox', { name: 'Collider shape', exact: true }),
  ).toHaveValue('rectangle');
  await expect(
    inspector.getByRole('spinbutton', { name: 'Initial X velocity (m/s)', exact: true }),
  ).toHaveValue('1');
  await setNumber(inspector, 'Collider width (m)', '0.8');
  await setNumber(inspector, 'Gravity (m/s²)', '0');
  const overlay = inspector.getByRole('checkbox', { name: 'Show collider', exact: true });
  const outline = stage(page).locator('[data-collider="rectangle"]');
  await overlay.check();
  await expect(outline).toHaveCSS('width', '80px');
  await overlay.uncheck();
  await expect(outline).toHaveCount(0);
  await draw(page, 'circle', 196, 44, 44);
  await expect(type).toHaveValue('dynamic');
  await openPanel(page, 'Score');
  const before = authored(await exportStudio(page));
  const ball = before.bodies!.find((body) => body.type === 'dynamic')!;
  const bodySelect = page.getByRole('combobox', { name: 'Stage sprite' });
  await bodySelect.selectOption({ label: 'Rectangle' });
  const player = score(page);
  await action(player, 'Play').click();
  await action(player, 'Hold Score').click();
  await expect(player.getByText('Playing · Score held', { exact: true })).toBeVisible();
  await action(player, 'Pause').click();
  await expect(player.getByText('Paused · Score held', { exact: true })).toBeVisible();
  const position = inspector.getByLabel('Body X (m)', { exact: true });
  const velocity = inspector.getByLabel('Body X velocity (m/s)', { exact: true });
  const originalX = await readNumber(position);
  await expect(velocity).toHaveText('1');
  const liveCommand = inspector.getByRole('form', { name: 'Live physics command', exact: true });
  await liveCommand.getByRole('spinbutton', { name: 'Velocity X (m/s)', exact: true }).fill('2.5');
  await liveCommand.getByRole('spinbutton', { name: 'Velocity Y (m/s)', exact: true }).fill('0');
  await action(liveCommand, 'Set velocity').click();
  await action(player, 'Play').click();
  await expect(velocity).toHaveText('2.5');
  await expect.poll(() => readNumber(position)).toBeGreaterThan(originalX + 0.1);

  await bodySelect.selectOption({ label: 'Circle' });
  const handle = stage(page).getByRole('button', {
    name: 'Drag to apply impulse to Circle',
    exact: true,
  });
  await expect(handle).toBeVisible();
  await expect(velocity).toHaveText('0');
  const area = (await handle.boundingBox())!;
  const origin = {
    x: Math.round(area.x + area.width / 2),
    y: Math.round(area.y + area.height / 2),
  };
  if (browserName === 'chromium') {
    const client = await context.newCDPSession(page);
    try {
      await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [origin] });
      await client.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: origin.x + 28, y: origin.y }],
      });
      await client.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
    } finally {
      await client.detach();
    }
    const atCancel = await studioSeconds(player);
    await expect.poll(() => studioSeconds(player)).toBeGreaterThan(atCancel + 0.1);
    await expect(velocity).toHaveText('0');
  }

  const delta = 24;
  const zoom = await handle.evaluate((element) => {
    const sprite = element.parentElement!;
    return sprite.getBoundingClientRect().width / Number.parseFloat(sprite.style.width);
  });
  const expected = (2 * delta) / (zoom * before.physics!.pixelsPerMetre * ball.massKg);
  await page.mouse.move(origin.x, origin.y);
  await page.mouse.down();
  await page.mouse.move(origin.x + delta, origin.y, { steps: 6 });
  await expect(velocity).toHaveText('0');
  await page.mouse.up();
  await expect.poll(() => readNumber(velocity)).toBeCloseTo(expected, 2);
  await action(player, 'Pause').click();
  await expect(player.getByText('Paused · Score held', { exact: true })).toBeVisible();
  await expect.poll(() => readNumber(velocity)).toBeCloseTo(expected, 2);
  await action(player, 'Stop run').click();
  expect(authored(await exportStudio(page))).toEqual(before);
});

test('cancels a Stage impulse drag when Score changes scene while its body stays active', async ({
  page,
}) => {
  const name = 'Physics drag across two scenes';
  const { graph: sketch, spriteId } = drawStudioShape(blankGraph(name), 'circle', {
    xPx: 80,
    yPx: 85,
    widthPx: 44,
    heightPx: 44,
  });
  const graph = enableStudioSpritePhysics(sketch, spriteId);
  const project = getStudioProject(graph)!;
  project.physics!.gravityMps2 = 0;
  project.scenes[0].frameCount = 300;
  const next = { id: randomUUID(), name: 'Next scene', frameCount: 300 };
  const marker = { id: randomUUID(), name: 'End of the drag', sceneId: next.id, frame: 7 };
  project.scenes.push(next);
  project.markers = [marker];
  const file: StudioEnvelope = {
    format: 'visual-nerve-studio',
    formatVersion: 1,
    graph: withStudioProject(graph, project),
  };
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'two-physics-scenes.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(file)),
  });
  await expect(page.getByRole('heading', { name, exact: true, level: 1 })).toBeVisible();
  await openPanel(page, 'Stage');
  await openPanel(page, 'Inspector');
  await openPanel(page, 'Score');
  await page.getByRole('combobox', { name: 'Stage sprite' }).selectOption(spriteId);
  const player = score(page);
  await action(player, 'Play').click();
  await action(player, 'Hold Score').click();
  await expect(player.getByText('Playing · Score held', { exact: true })).toBeVisible();
  await player.getByRole('combobox', { name: 'Score marker', exact: true }).selectOption(marker.id);
  const handle = stage(page).getByRole('button', { name: 'Drag to apply impulse to Circle' });
  const velocity = physics(page).getByLabel('Body X velocity (m/s)', { exact: true });
  await expect(handle).toBeVisible();
  const { x, y, width, height } = (await handle.boundingBox())!;
  const pointer = { x: x + width / 2, y: y + height / 2 };

  await page.mouse.move(pointer.x, pointer.y);
  await page.mouse.down();
  await page.mouse.move(pointer.x + 24, pointer.y, { steps: 4 });
  await action(player, 'Go to marker').press('Enter');
  await expect(player.getByText(/^Live frame 7(?: · Next scene)?$/)).toBeVisible();
  await expect(handle).toBeVisible();
  await page.mouse.up();
  const releasedAt = await studioSeconds(player);
  await expect.poll(() => studioSeconds(player)).toBeGreaterThan(releasedAt + 0.1);
  await expect(velocity).toHaveText('0');

  await page.mouse.move(pointer.x, pointer.y);
  await page.mouse.down();
  await page.mouse.move(pointer.x + 24, pointer.y, { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => readNumber(velocity)).toBeGreaterThan(0);
});

test('links two drawn sprites to one saved body and retains both visual offsets', async ({
  page,
}) => {
  const password = await createBlank(page, 'Shared physics body');
  await openPanel(page, 'Stage');
  await openPanel(page, 'Inspector');
  await draw(page, 'circle', 72, 44, 44);
  const inspector = physics(page);
  await setNumber(inspector, 'Gravity (m/s²)', '0');
  await draw(page, 'rectangle', 158, 66, 26, false);

  const unlinked = authored(await exportStudio(page));
  const [body] = unlinked.bodies!;
  const rectangle = unlinked.sprites.find(({ name }) => name === 'Rectangle')!;
  const picker = inspector.getByRole('combobox', { name: 'Linked physics body' });
  await expect(picker).toHaveValue('');
  await picker.focus();
  await picker.selectOption(body.id);
  await expect(picker).toBeFocused();
  await expect(picker).toHaveValue(body.id);

  const linked = authored(await exportStudio(page));
  expect(linked.bodies).toEqual([body]);
  expect(linked.sprites).toEqual(
    unlinked.sprites.map((sprite) =>
      sprite.id === rectangle.id ? { ...sprite, bodyId: body.id } : sprite,
    ),
  );
  const projections = stage(page).locator(`.studio-stage-sprite[data-body-id="${body.id}"]`);
  const outline = stage(page).locator(`.studio-stage-collider[data-body-id="${body.id}"]`);
  await expect(projections).toHaveCount(2);
  await inspector.getByRole('checkbox', { name: 'Show collider' }).check();
  await expect(outline).toHaveCount(1);

  await openPanel(page, 'Score');
  const controls = score(page);
  await action(controls, 'Play').click();
  await action(controls, 'Hold Score').click();
  await expect(controls.getByText('Playing · Score held', { exact: true })).toBeVisible();
  await action(controls, 'Pause').click();
  await expect(controls.getByText('Paused · Score held', { exact: true })).toBeVisible();
  const leftPositions = () =>
    projections.evaluateAll((elements) =>
      elements.map((element) => Number.parseFloat((element as HTMLElement).style.left)),
    );
  const initial = await leftPositions();
  const command = inspector.getByRole('form', { name: 'Live physics command', exact: true });
  await command.getByRole('spinbutton', { name: 'Impulse X (N·s)', exact: true }).fill('1');
  await action(command, 'Apply impulse').click();
  await action(controls, 'Play').click();
  await expect.poll(async () => (await leftPositions())[0] - initial[0]).toBeGreaterThan(5);
  const moved = await leftPositions();
  expect(moved[1] - initial[1]).toBeCloseTo(moved[0] - initial[0], 6);
  await expect(outline).toHaveCount(1);
  await action(controls, 'Stop run').click();
  await picker.selectOption('');
  await expect(projections).toHaveCount(1);
  expect(authored(await exportStudio(page))).toEqual(unlinked);

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(projections).toHaveCount(2);
  expect(authored(await exportStudio(page))).toEqual(linked);
  await page.reload();
  await page.getByLabel('Workspace password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(projections).toHaveCount(2);
  expect(authored(await exportStudio(page))).toEqual(linked);
});

test('removes and restores a live body, then releases a held force without changing the saved setup', async ({
  page,
}) => {
  await createBlank(page, 'Runtime body and held force');
  await openPanel(page, 'Stage');
  await openPanel(page, 'Inspector');
  await draw(page, 'circle', 110, 44, 44);
  const inspector = physics(page);
  await setNumber(inspector, 'Gravity (m/s²)', '0');
  await openPanel(page, 'Score');
  await extendTestScene(page);
  const saved = authored(await exportStudio(page));
  const [body] = saved.bodies!;
  const sprite = stage(page).locator(`[data-body-id="${body.id}"]`);
  const player = score(page);
  const velocity = inspector.getByLabel('Body X velocity (m/s)', { exact: true });
  await expect(sprite).toBeVisible();
  const authoredLeft = await sprite.evaluate((element) => element.style.left);
  await action(player, 'Play').click();
  await action(player, 'Hold Score').click();
  await expect(velocity).toHaveText('0');
  await action(inspector, 'Remove body').click();
  await expect(sprite).toHaveCount(0);
  await expect(velocity).toHaveCount(0);
  await action(inspector, 'Add body').click();
  await expect(sprite).toBeVisible();
  await expect(sprite).toHaveCSS('left', authoredLeft);
  await expect(velocity).toHaveText('0');

  const hold = action(inspector, 'Hold force');
  await inspector.getByRole('spinbutton', { name: 'Held force X (N)', exact: true }).fill('3');
  await hold.hover();
  await page.mouse.down();
  try {
    await expect(hold).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => readNumber(velocity)).toBeGreaterThan(0.1);
    const first = await readNumber(velocity);
    await expect.poll(() => readNumber(velocity)).toBeGreaterThan(first + 0.2);
  } finally {
    await page.mouse.up();
  }
  await expect(hold).toHaveAttribute('aria-pressed', 'false');
  const releasedAt = await studioSeconds(player);
  await expect.poll(() => studioSeconds(player)).toBeGreaterThan(releasedAt + 0.15);
  const steady = await readNumber(velocity);
  const measuredAt = await studioSeconds(player);
  await expect.poll(() => studioSeconds(player)).toBeGreaterThan(measuredAt + 0.2);
  expect(await readNumber(velocity)).toBe(steady);

  await action(player, 'Pause').click();
  await expect(hold).toBeHidden();
  const pausedAt = await studioSeconds(player);
  await action(player, 'Play').click();
  await expect.poll(() => studioSeconds(player)).toBeGreaterThan(pausedAt + 0.2);
  expect(await readNumber(velocity)).toBe(steady);
  await action(player, 'Stop run').click();
  expect(authored(await exportStudio(page))).toEqual(saved);
});

test('releases a held force while its Worker start acknowledgement is missing', async ({
  page,
}) => {
  await createBlank(page, 'Held force without confirmation');
  await openPanel(page, 'Stage');
  await openPanel(page, 'Inspector');
  await draw(page, 'circle', 110, 44, 44);
  const inspector = physics(page);
  await setNumber(inspector, 'Gravity (m/s²)', '0');
  await openPanel(page, 'Score');
  await extendTestScene(page);

  const gate = await page.evaluateHandle(() => {
    const NativeWorker = window.Worker;
    let start: { tick: number; deliver: () => void } | undefined;
    const laterTicks: number[] = [];
    window.Worker = class extends NativeWorker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        this.addEventListener('message', (message: MessageEvent<StudioWorkerUpdate>) => {
          const result = message.data;
          if (result.kind !== 'studio-physics-result' || !('tick' in result)) return;
          if (start) {
            laterTicks.push(result.tick);
          } else {
            message.stopImmediatePropagation();
            start = { tick: result.tick, deliver: () => this.onmessage?.call(this, message) };
          }
        });
      }
    };
    return {
      startTick: () => start?.tick ?? 0,
      laterTicks: () => laterTicks,
      releaseStart: () => start?.deliver(),
    };
  });

  const player = score(page);
  const velocity = inspector.getByLabel('Body X velocity (m/s)', { exact: true });
  await action(player, 'Play').click();
  await action(player, 'Hold Score').click();
  const heldForce = action(inspector, 'Hold force');
  await inspector.getByRole('spinbutton', { name: 'Held force X (N)', exact: true }).fill('3');
  await heldForce.hover();
  await page.mouse.down();
  try {
    await expect.poll(() => gate.evaluate((control) => control.startTick())).toBeGreaterThan(0);
    await expect.poll(() => readNumber(velocity)).toBeGreaterThan(0.1);
  } finally {
    await page.mouse.up();
  }

  await expect(heldForce).toHaveAttribute('aria-pressed', 'false');
  // The only command since the intercepted start is the gesture's release.
  await expect.poll(() => gate.evaluate((control) => control.laterTicks().length)).toBe(1);
  const releasedAt = await studioSeconds(player);
  await expect.poll(() => studioSeconds(player)).toBeGreaterThan(releasedAt + 0.15);
  const stoppedVelocity = await readNumber(velocity);
  const measuredAt = await studioSeconds(player);
  await expect.poll(() => studioSeconds(player)).toBeGreaterThan(measuredAt + 0.2);
  expect(await readNumber(velocity)).toBe(stoppedVelocity);

  const command = inspector.getByRole('form', { name: 'Live physics command', exact: true });
  await command.getByRole('spinbutton', { name: 'Impulse X (N·s)', exact: true }).fill('1');
  await action(command, 'Apply impulse').click();
  await expect.poll(() => readNumber(velocity)).toBeGreaterThan(stoppedVelocity);
  await gate.evaluate((control) => control.releaseStart());
  await expect(player.getByRole('alert')).toHaveCount(0);
  await action(player, 'Pause').click();
  await expect(player.getByText('Paused · Score held', { exact: true })).toBeVisible();
});

test('discards queued Inspector physics commands when Score resets', async ({ page }) => {
  await createBlank(page, 'Reset during an Inspector physics command');
  await openPanel(page, 'Stage');
  await openPanel(page, 'Inspector');
  await draw(page, 'circle', 110, 44, 44);
  const inspector = physics(page);
  await setNumber(inspector, 'Gravity (m/s²)', '0');
  await openPanel(page, 'Score');
  const saved = authored(await exportStudio(page));

  const probe = await page.evaluateHandle(() => {
    const NativeWorker = window.Worker;
    let delayed: (() => void) | undefined;
    let latest: Extract<StudioWorkerUpdate, { kind: 'studio-state' }> | undefined;
    window.Worker = class extends NativeWorker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        this.addEventListener('message', (message: MessageEvent<StudioWorkerUpdate>) => {
          const result = message.data;
          if (result.kind === 'studio-state') latest = result;
          if (delayed || result.kind !== 'studio-physics-result' || !('tick' in result)) return;
          message.stopImmediatePropagation();
          delayed = () => this.onmessage?.call(this, message);
        });
      }
    };
    return {
      waiting: () => !!delayed,
      state: () => latest,
      release: () => delayed?.(),
    };
  });

  const player = score(page);
  const command = inspector.getByRole('form', { name: 'Live physics command', exact: true });
  const impulse = async (x: number) => {
    await command.getByRole('spinbutton', { name: 'Impulse X (N·s)', exact: true }).fill(String(x));
    await action(command, 'Apply impulse').click();
  };
  await action(player, 'Play').click();
  await action(player, 'Hold Score').click();
  await impulse(1);
  await expect.poll(() => probe.evaluate((control) => control.waiting())).toBe(true);
  await impulse(2);

  await action(player, 'Reset').click();
  await expect(player.getByText('Ready', { exact: true })).toBeVisible();
  await probe.evaluate((control) => control.release());
  await action(player, 'Play').click();
  await impulse(3);
  const readState = () => probe.evaluate((control) => control.state());
  await expect
    .poll(async () => (await readState())?.state.physics?.commands)
    .toContainEqual(
      expect.objectContaining({ command: expect.objectContaining({ kind: 'impulse', x: 3 }) }),
    );
  await action(player, 'Pause').click();
  await expect(player.getByText('Paused', { exact: true })).toBeVisible();
  const after = await readState();
  expect(after?.resetRevision).toBe(1);
  expect(after?.state.physics?.commands.map(({ command }) => command)).toEqual([
    { kind: 'impulse', bodyId: saved.bodies![0].id, x: 3, y: 0 },
  ]);
  await expect(player.getByRole('alert')).toHaveCount(0);
  expect(authored(await exportStudio(page))).toEqual(saved);
});

test('keeps a removed saved body inspectable and controllable until its run stops', async ({
  page,
}) => {
  await createBlank(page, 'Captured world after saved removal');
  await openPanel(page, 'Stage');
  await openPanel(page, 'Inspector');
  await draw(page, 'circle', 110, 44, 44);
  await setNumber(physics(page), 'Gravity (m/s²)', '0');
  const saved = authored(await exportStudio(page));
  const [body] = saved.bodies!;
  const sprite = stage(page).locator(`.studio-stage-sprite[data-body-id="${body.id}"]`);
  const collider = stage(page).locator(`[data-collider][data-body-id="${body.id}"]`);

  await openPanel(page, 'Score');
  await page.getByRole('button', { name: 'Physics world', exact: true }).click();
  const world = page.getByRole('region', { name: 'Physics world', exact: true });
  const player = score(page);
  await world.getByRole('checkbox', { name: 'Show collider', exact: true }).check();
  await action(player, 'Play').click();
  await action(player, 'Hold Score').click();
  await expect(sprite).toBeVisible();
  await expect(collider).toBeVisible();
  await action(world, 'Remove saved body').click();
  await action(
    page.getByRole('dialog', { name: 'Remove saved body', exact: true }),
    'Confirm saved body removal',
  ).click();

  const picker = world.getByRole('combobox', { name: 'Physics body', exact: true });
  await expect(picker).toHaveValue(body.id);
  await expect(picker).toBeFocused();
  await expect(picker.locator('optgroup[label="Current run only"] option')).toHaveValue(body.id);
  await expect(world.getByText('This body is available only in the current run.')).toBeVisible();
  await expect(world.getByRole('spinbutton', { name: 'Start X (m)', exact: true })).toHaveCount(0);
  await expect(action(world, 'Remove saved body')).toHaveCount(0);
  await expect(world.getByLabel('Body X velocity (m/s)', { exact: true })).toHaveText('0');
  await expect(collider).toBeVisible();

  await action(world, 'Remove body').click();
  await expect(sprite).toHaveCount(0);
  await expect(collider).toHaveCount(0);
  await action(world, 'Add body').click();
  await expect(sprite).toBeVisible();
  await expect(collider).toBeVisible();
  await expect(world.getByLabel('Body X velocity (m/s)', { exact: true })).toHaveText('0');

  await action(player, 'Stop run').click();
  await expect(world.getByText('No saved physics bodies.')).toBeVisible();
  await expect(collider).toHaveCount(0);
  await expect(action(world, 'Add body')).toHaveCount(0);
  const edited = authored(await exportStudio(page));
  expect(edited.bodies).toEqual([]);
  expect(edited.sprites.find(({ id }) => id === saved.sprites[0].id)).toMatchObject({
    transform: saved.sprites[0].transform,
  });
  expect(edited.sprites[0].bodyId).toBeUndefined();
});

test.describe('Tablet physics authoring', () => {
  test.use({ viewport: { width: 1024, height: 768 } });

  test('draws and moves with touch, undoes a mass edit, and applies one impulse on release', async ({
    browserName,
    context,
    page,
  }) => {
    test.skip(browserName !== 'chromium', 'Touch drag dispatch uses Chromium CDP.');
    const name = 'Touch physics on a tablet';
    const password = await createBlank(page, name);
    await openPanel(page, 'Stage');
    const client = await context.newCDPSession(page);
    const touch = (
      type: 'touchStart' | 'touchMove' | 'touchEnd',
      point?: { x: number; y: number },
    ) => client.send('Input.dispatchTouchEvent', { type, touchPoints: point ? [point] : [] });
    try {
      await action(stage(page), 'Draw circle').tap();
      const drawing = stage(page).getByRole('group', { name: 'Draw circle on Stage', exact: true });
      const area = (await drawing.boundingBox())!;
      const start = { x: Math.round(area.x + area.width / 2 - 30), y: Math.round(area.y + 55) };
      await touch('touchStart', start);
      await touch('touchMove', { x: start.x + 23, y: start.y + 23 });
      await touch('touchMove', { x: start.x + 46, y: start.y + 46 });
      await touch('touchEnd');
      const editorHandle = action(stage(page), 'Select sprite Circle');
      await expect(editorHandle).toBeVisible();
      const select = action(stage(page), 'Select and move');
      await select.tap();
      await expect(select).toHaveAttribute('aria-pressed', 'true');
      await expect(drawing).toBeHidden();
      await openPanel(page, 'Inspector');
      const inspector = physics(page);
      await action(inspector, 'Enable physics').tap();
      await setNumber(inspector, 'Gravity (m/s²)', '0');
      const mass = inspector.getByRole('spinbutton', { name: 'Mass (kg)', exact: true });
      await mass.tap();
      await setNumber(inspector, 'Mass (kg)', '2.5');
      await page.getByRole('button', { name: 'Undo', exact: true }).tap();
      await expect(mass).toHaveValue('1');
      await setNumber(inspector, 'Mass (kg)', '2');
      await openPanel(page, 'Score');
      await extendTestScene(page);
      const beforeDrag = authored(await exportStudio(page));
      await expect(select).toHaveAttribute('aria-pressed', 'true');
      const circle = beforeDrag.sprites[0];
      const sprite = stage(page).locator(`[data-sprite-id="${circle.id}"]`);
      await editorHandle.tap({ trial: true });
      const editorBox = (await editorHandle.boundingBox())!;
      const dragStart = {
        x: Math.round(editorBox.x + editorBox.width / 2),
        y: Math.round(editorBox.y + editorBox.height / 2),
      };
      await touch('touchStart', dragStart);
      await touch('touchMove', { ...dragStart, x: dragStart.x + 14 });
      await expect(sprite).toHaveAttribute('data-dragging', 'true');
      await touch('touchEnd');
      await expect(sprite).not.toHaveAttribute('data-dragging', 'true');
      await expect
        .poll(() => sprite.evaluate((el) => parseFloat((el as HTMLElement).style.left)))
        .toBeGreaterThan(circle.transform.xPx);
      const saved = authored(await exportStudio(page));
      expect(saved.sprites).toHaveLength(1);
      const body = saved.bodies?.find(({ type }) => type === 'dynamic');
      if (body?.type !== 'dynamic') throw new Error('Expected the authored dynamic circle.');
      expect(body.pose.xM).toBeGreaterThan(beforeDrag.bodies![0].pose.xM);
      expect(body.pose.yM).toBeCloseTo(beforeDrag.bodies![0].pose.yM, 8);
      const player = score(page);
      const velocity = inspector.getByLabel('Body X velocity (m/s)', { exact: true });
      await action(player, 'Play').tap();
      await action(player, 'Hold Score').tap();
      const handle = action(stage(page), 'Drag to apply impulse to Circle');
      await expect(handle).toBeVisible();
      const box = (await handle.boundingBox())!;
      const point = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
      const delta = 16;
      const zoom = await handle.evaluate((element) => {
        const sprite = element.parentElement!;
        return sprite.getBoundingClientRect().width / Number.parseFloat(sprite.style.width);
      });
      await touch('touchStart', point);
      await touch('touchMove', { ...point, x: point.x + delta });
      await expect(velocity).toHaveText('0');
      await touch('touchEnd');
      const expected = (2 * delta) / (zoom * saved.physics!.pixelsPerMetre * body.massKg);
      await expect.poll(() => readNumber(velocity)).toBeCloseTo(expected, 2);
      await action(player, 'Pause').tap();
      await expect.poll(() => readNumber(velocity)).toBeCloseTo(expected, 2);
      await action(player, 'Reset').tap();
      await expect(velocity).toHaveText('0');
      await action(player, 'Stop run').tap();
      expect(authored(await exportStudio(page))).toEqual(saved);
      await page.reload();
      await page.getByLabel('Workspace password', { exact: true }).fill(password);
      await page.getByRole('button', { name: 'Unlock', exact: true }).tap();
      await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
      expect(authored(await exportStudio(page))).toEqual(saved);
    } finally {
      await client.detach();
    }
  });
});

test('reviews one shared impulse Behavior and observes the two physical speeds', async ({
  page,
}) => {
  await openExample(page, 'Open mass and impulse example', 'Mass and impulse');
  const light = stagePhysicsRow(page, 'Light ball');
  const heavy = stagePhysicsRow(page, 'Heavy ball');
  await expect(light).toContainText('Speed 0.00 m/s');
  await expect(heavy).toContainText('Speed 0.00 m/s');
  await action(score(page), 'Play').click();
  await expect(
    score(page).getByText(
      'Review and allow the saved Behavior source before running this simulation.',
    ),
  ).toBeVisible();
  await reviewSpriteBehavior(
    page,
    'Light ball',
    'Same impulse',
    'apply impulse 4 0 to body event.bodyId',
  );
  await action(score(page), 'Play').click();
  await expect(light).toContainText('1 kg');
  await expect(light).toContainText('Speed 4.00 m/s');
  await expect(heavy).toContainText('4 kg');
  await expect(heavy).toContainText('Speed 1.00 m/s');
});

test('a reviewed bounce Behavior counts a real floor contact and colors the ball', async ({
  page,
}) => {
  await openExample(page, 'Open bouncing ball example', 'Bouncing ball');
  await reviewSpriteBehavior(page, 'Ball', 'Floor contact', 'on spriteContactBegin');
  const sprite = authored(await exportStudio(page)).sprites.find(({ name }) => name === 'Ball')!;
  const artwork = stage(page).locator(`[data-sprite-id="${sprite.id}"] .studio-stage-shape`);
  await expect(artwork).toHaveCSS('background-color', 'rgb(53, 104, 220)');
  await action(score(page), 'Play').click();
  await expect(stagePhysicsRow(page, 'Ball').getByText(/^Hits [1-9]\d*$/)).toBeVisible();
  await expect(artwork).toHaveCSS('background-color', 'rgb(224, 93, 50)');
  await expect(page.getByText(/^Physics contacts \([1-9]\d*\)$/)).toBeVisible();
});

test('plays the scripted add and remove body example through its persistent Stage control', async ({
  page,
}) => {
  await openExample(page, 'Open add and remove body example', 'Add and remove body');
  const saved = authored(await exportStudio(page));
  const ball = saved.sprites.find(({ name }) => name === 'Ball')!;
  const artwork = stage(page).locator(`[data-sprite-id="${ball.id}"]`);
  const player = score(page);
  await action(player, 'Play').click();
  await expect(
    player.getByText('Review and allow the saved Behavior source before running this simulation.'),
  ).toBeVisible();
  await reviewSpriteBehavior(page, 'Toggle ball', 'Toggle ball membership', 'remove body target');

  await action(page.locator('.studio-dock-stage'), 'Preview Stage').click();
  const toggle = action(stage(page), 'Activate Toggle ball');
  const savedPose = await artwork.getAttribute('style');
  await action(player, 'Play').click();
  await toggle.press('Enter');
  await expect(artwork).toHaveCount(0);
  await expect(toggle).toBeFocused();
  await toggle.tap();
  await expect(artwork).toBeVisible();
  await expect(artwork).toHaveAttribute('style', savedPose!);

  await toggle.press('Space');
  await expect(artwork).toHaveCount(0);
  await action(player, 'Reset').click();
  await expect(artwork).toBeVisible();
  await expect(artwork).toHaveAttribute('style', savedPose!);
  expect(authored(await exportStudio(page))).toEqual(saved);
});
