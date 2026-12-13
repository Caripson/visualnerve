import { expect, test, type Page } from '@playwright/test';
import { authored, exportStudio, openWorkspace } from './fixtures';

type Point = { x: number; y: number };

async function draw(page: Page, start: Point, end: Point) {
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 6 });
  await page.mouse.up();
}

test('draws a bouncing ball and floor, holds Score while physics moves, and reopens their settings', async ({
  page,
}) => {
  const password = await openWorkspace(page);
  await page
    .getByRole('button', { name: /New diagram/ })
    .first()
    .click();
  await page.getByLabel('New diagram name').fill('Studio ball and floor');
  await page
    .getByRole('region', { name: 'General diagrams', exact: true })
    .getByRole('button', { name: /^Blank\b/ })
    .click();
  await page.getByRole('button', { name: 'Create diagram', exact: true }).click();
  await page.getByRole('button', { name: 'Window', exact: true }).click();
  await page.getByRole('button', { name: 'Open Stage', exact: true }).click();
  await page.getByRole('button', { name: 'Window', exact: true }).click();
  await page.getByRole('button', { name: 'Open Inspector', exact: true }).click();

  const stage = page.locator('.studio-stage');
  const physics = page.getByRole('region', { name: 'Physics', exact: true });
  const enable = physics.getByRole('button', { name: 'Enable physics', exact: true });
  const tools = stage.getByRole('group', { name: 'Stage tools', exact: true });
  const circleTool = tools.getByRole('button', { name: 'Draw circle', exact: true });
  const rectangleTool = tools.getByRole('button', { name: 'Draw rectangle', exact: true });
  const selectTool = tools.getByRole('button', { name: 'Select and move', exact: true });
  await circleTool.click();
  const circleSurface = page.getByRole('group', { name: 'Draw circle on Stage', exact: true });
  await expect(circleSurface).toBeFocused();
  const circleArea = (await circleSurface.boundingBox())!;
  await draw(
    page,
    { x: circleArea.x + 120, y: circleArea.y + 100 },
    { x: circleArea.x + 176, y: circleArea.y + 148 },
  );
  await expect(circleTool).toHaveAttribute('aria-pressed', 'true');
  await circleSurface.press('Escape');
  await expect(selectTool).toHaveAttribute('aria-pressed', 'true');
  await expect(physics.getByText('Dynamic circle', { exact: true })).toBeVisible();
  await enable.click();
  const mass = physics.getByLabel('Mass (kg)', { exact: true });
  await expect(mass).toHaveValue('1');
  await mass.fill('2.5');
  await mass.press('Enter');
  const gravity = physics.getByLabel('Gravity (m/s²)', { exact: true });
  await gravity.fill('12');
  await gravity.press('Enter');
  const bounce = physics.getByLabel('Restitution (bounce)', { exact: true });
  await bounce.fill('0.8');
  await bounce.press('Enter');

  const circle = stage.locator('[data-body-id]').first();
  await expect(circle).toBeVisible();
  await circleTool.press('Shift+U');
  await expect(rectangleTool).toHaveAttribute('aria-pressed', 'true');
  const rectangleSurface = page.getByRole('group', {
    name: 'Draw rectangle on Stage',
    exact: true,
  });
  const rectangleArea = (await rectangleSurface.boundingBox())!;
  const circleBounds = (await circle.boundingBox())!;
  const floorX = Math.max(rectangleArea.x + 12, circleBounds.x - 42);
  const floorY = Math.min(
    rectangleArea.y + rectangleArea.height - 30,
    circleBounds.y + circleBounds.height + 100,
  );
  expect(floorY - circleBounds.y - circleBounds.height).toBeGreaterThan(45);
  await draw(
    page,
    { x: floorX, y: floorY },
    {
      x: Math.min(floorX + 220, rectangleArea.x + rectangleArea.width - 18),
      y: floorY + 22,
    },
  );
  await rectangleSurface.press('v');
  await expect(selectTool).toHaveAttribute('aria-pressed', 'true');
  await expect(physics.getByText('Static rectangle', { exact: true })).toBeVisible();
  await enable.click();
  await expect(stage.locator('[data-body-id]')).toHaveCount(2);
  const saved = authored(await exportStudio(page));
  const ball = saved.bodies?.find((body) => body.type === 'dynamic');
  expect(ball).toMatchObject({ type: 'dynamic', massKg: 2.5, restitution: 0.8 });
  expect(saved.bodies?.find((body) => body.type === 'static')?.collider.kind).toBe('rectangle');
  expect(saved.physics?.gravityMps2).toBe(12);
  const liveBall = stage.locator(`[data-body-id="${ball!.id}"]`);
  const screenY = () =>
    liveBall.evaluate((element) => Number.parseFloat(getComputedStyle(element).top));
  const initialTop = await screenY();

  await page.getByRole('combobox', { name: 'Stage sprite' }).selectOption({ label: 'Circle' });
  const behavior = page.getByRole('region', { name: 'Sprite Behaviors for Circle', exact: true });
  await behavior.getByRole('button', { name: 'New Behavior', exact: true }).click();
  await behavior.getByRole('textbox', { name: 'Name', exact: true }).fill('Dim on contact');
  await behavior
    .getByRole('textbox', { name: 'Visual Nerve Script · v4', exact: true })
    .fill(
      'property hits as number = 0\non spriteContact\n  set hits to hits + 1\n  set opacity of sprite to 60 + hits\nend',
    );
  await behavior.getByRole('button', { name: 'Save source', exact: true }).click();
  await behavior.getByRole('button', { name: 'Review saved source', exact: true }).click();
  await behavior.getByRole('button', { name: 'Allow saved source', exact: true }).click();
  await expect(
    behavior.getByRole('button', { name: 'Revoke execution trust', exact: true }),
  ).toBeVisible();
  await behavior.getByRole('button', { name: 'Attach Behavior', exact: true }).click();
  await expect(behavior.getByRole('checkbox', { name: 'Enabled', exact: true })).toBeChecked();
  const savedWithContact = authored(await exportStudio(page));
  expect(savedWithContact.bodies).toEqual(saved.bodies);
  expect(savedWithContact.behaviorInstances).toHaveLength(1);
  await page.getByRole('button', { name: 'Window', exact: true }).click();
  await page.getByRole('button', { name: 'Open Score', exact: true }).click();
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  await controls.getByRole('button', { name: 'Play', exact: true }).click();
  const hold = controls.getByRole('button', { name: 'Hold Score', exact: true });
  await expect(hold).toBeEnabled();
  await hold.click();
  await expect(controls.getByText('Playing · Score held', { exact: true })).toBeVisible();
  const liveFrame = controls.getByText(/^Live frame /);
  const heldFrame = (await liveFrame.textContent())!;
  const position = physics.getByLabel('Body Y (m)', { exact: true });
  const velocity = physics.getByLabel('Body Y velocity (m/s)', { exact: true });
  await expect
    .poll(async () => Number(await position.textContent()))
    .toBeLessThan(ball!.pose.yM - 0.1);
  await expect.poll(screenY).toBeGreaterThan(initialTop + 10);
  await expect(liveFrame).toHaveText(heldFrame);
  await expect.poll(async () => Number(await velocity.textContent())).toBeGreaterThan(0.1);
  await expect(page.getByText(/^Physics contacts \([1-9]\d*\)$/)).toBeVisible();
  await expect(liveBall).toHaveCSS('opacity', '0.61');
  await expect(liveFrame).toHaveText(heldFrame);

  await controls.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(controls.getByText('Paused · Score held', { exact: true })).toBeVisible();
  const score = page.getByRole('region', { name: 'Score editing', exact: true });
  const timeline = score.getByRole('region', { name: 'Score channels and frames', exact: true });
  await timeline.hover();
  await timeline.evaluate(async (port) => {
    port.scrollTop = port.scrollHeight;
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  });
  const { scrollTop: scrollBefore, remaining } = await score.evaluate((panel) => ({
    scrollTop: panel.scrollTop,
    remaining: panel.scrollHeight - panel.clientHeight - panel.scrollTop,
  }));
  expect(remaining).toBeGreaterThan(0);
  await expect
    .poll(async () => {
      const current = await score.evaluate((panel) => panel.scrollTop);
      if (current <= scrollBefore) await page.mouse.wheel(0, 150);
      return current;
    })
    .toBeGreaterThan(scrollBefore);

  const contactsHeading = score.getByText(/^Physics contacts \([1-9]\d*\)$/);
  const timelineBottom = await timeline.evaluate((port) => port.getBoundingClientRect().bottom);
  expect((await contactsHeading.boundingBox())!.y).toBeGreaterThan(timelineBottom);
  await contactsHeading.click();
  const contacts = score.getByRole('list', { name: 'Physics contacts', exact: true });
  await expect(contacts).toContainText(ball!.collider.id);
  await contactsHeading.press('Enter');
  await expect(contacts).toBeHidden();
  await expect(contactsHeading).toBeFocused();
  await contactsHeading.press('Enter');
  await expect(contacts).toBeVisible();
  await score.getByText(/^Behavior trace \([1-9]\d*\)$/).click();
  const contactEffects = score.getByRole('list', { name: 'Behavior trace', exact: true });
  await expect(contactEffects).toContainText(/Circle · spriteContact .*4:3.*Opacity: 61%/);
  const frozenPosition = (await position.textContent())!;
  const frozenVelocity = (await velocity.textContent())!;
  const time = controls.getByText(/^Simulation /);
  const frozenTime = (await time.textContent())!;
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 180)));
  await expect(position).toHaveText(frozenPosition);
  await expect(velocity).toHaveText(frozenVelocity);
  await expect(time).toHaveText(frozenTime);

  await controls.getByRole('button', { name: 'Reset', exact: true }).click();
  await expect(controls.getByText('Ready', { exact: true })).toBeVisible();
  await expect.poll(async () => Number(await position.textContent())).toBeCloseTo(ball!.pose.yM, 2);
  await expect(velocity).toHaveText('0');
  await expect.poll(screenY).toBeCloseTo(initialTop, 2);
  await expect(page.getByText('Physics contacts (0)', { exact: true })).toBeVisible();
  await expect(liveBall).toHaveCSS('opacity', '1');
  await controls.getByRole('button', { name: 'Stop run', exact: true }).click();
  expect(authored(await exportStudio(page))).toEqual(savedWithContact);

  await page.reload();
  await page.getByLabel('Workspace password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(stage.locator('[data-body-id]')).toHaveCount(2);
  await expect(mass).toHaveValue('2.5');
  await expect(gravity).toHaveValue('12');
  await expect(bounce).toHaveValue('0.8');
});
