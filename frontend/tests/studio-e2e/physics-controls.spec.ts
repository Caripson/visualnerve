import { expect, test, type Locator, type Page } from '@playwright/test';
import { authored, exportStudio, openWorkspace } from './fixtures';
import {
  openPresentationBindingFixture,
  presentationBindingFixture,
} from './presentation-binding-fixture';

test.use({ hasTouch: true, actionTimeout: 10_000 });

function windowMenu(page: Page) {
  return page.getByRole('button', { name: 'Window', exact: true });
}

async function createBlank(page: Page, name: string) {
  await openWorkspace(page);
  await page
    .getByRole('button', { name: /New diagram/ })
    .first()
    .click();
  await page.getByLabel('New diagram name').fill(name);
  await page.getByRole('button', { name: 'Blank', exact: false }).click();
  await page.getByRole('button', { name: 'Create diagram', exact: true }).click();
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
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

function action(controls: Locator, name: string) {
  return controls.getByRole('button', { name, exact: true });
}

async function draw(
  page: Page,
  shape: 'rectangle' | 'circle',
  top: number,
  width: number,
  height: number,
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
  await action(physics(page), 'Enable physics').click();
}

async function setNumber(panel: Locator, name: string, value: string) {
  const field = panel.getByRole('spinbutton', { name, exact: true });
  await field.fill(value);
  await field.press('Enter');
  await expect(field).toHaveValue(value);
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
  await expect(
    world.getByRole('combobox', { name: 'Saved physics body', exact: true }),
  ).toHaveValue(fixture.bodyId);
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
