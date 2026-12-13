import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { authored, exportStudio, unlockStudioWorkspace } from './fixtures';
import {
  openPresentationBindingFixture,
  presentationBindingFixture,
} from './presentation-binding-fixture';
import { injectStudioWriteFault, type StudioWriteTestWindow } from './studio-write-fault-fixtures';
import {
  approveScriptedStageSource,
  decorative,
  highlightedStageFixture,
  openScriptedStage,
  scriptedStageFixture,
} from './scripted-stage';

async function selectPropertyBindings(page: Page, spriteId: string) {
  await page.getByRole('combobox', { name: 'Stage sprite', exact: true }).selectOption(spriteId);
  const inspector = page.getByRole('region', { name: 'Inspector panel', exact: true });
  return inspector.getByRole('region', { name: 'Property bindings', exact: true });
}

test('retries property binding writes and uses a committed binding when Play follows Save', async ({
  page,
}) => {
  const fixture = await presentationBindingFixture();
  await openPresentationBindingFixture(page, fixture);
  const bindings = await selectPropertyBindings(page, fixture.queueSprite);
  const original = await exportStudio(page);
  await bindings.getByRole('button', { name: 'Add binding', exact: true }).click();
  const form = bindings.getByRole('form', { name: 'New property binding', exact: true });
  const source = form.getByRole('combobox', { name: 'Source value', exact: true });
  const sourceValue = `work:${fixture.workId}:queueLength`;
  await source.selectOption(sourceValue);
  await form.getByLabel('Source maximum', { exact: true }).fill('24');
  await form.getByLabel('Output from', { exact: true }).fill('0.25');
  const save = form.getByRole('button', { name: 'Save binding', exact: true });
  const edit = bindings.getByRole('button', { name: 'Edit Opacity binding', exact: true });
  const remove = bindings.getByRole('button', { name: 'Remove Opacity binding', exact: true });
  const alert = bindings.getByRole('alert');

  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await save.press('Enter');
  await expect
    .poll(() => page.evaluate(() => (window as StudioWriteTestWindow).studioWriteProbe))
    .toMatchObject({ aborted: true, committed: false });
  await expect(alert).toBeFocused();
  await expect(source).toHaveValue(sourceValue);
  await expect(form.getByLabel('Source maximum', { exact: true })).toHaveValue('24');
  await expect(form.getByLabel('Output from', { exact: true })).toHaveValue('0.25');
  await expect(edit).toHaveCount(0);
  expect(authored(await exportStudio(page))).toEqual(authored(original));

  const score = page.getByRole('region', { name: 'Score controls', exact: true });
  const play = score.getByRole('button', { name: 'Play', exact: true });
  const playButton = await play.elementHandle();
  await save.evaluate((saveButton, playback) => {
    (saveButton as HTMLButtonElement).click();
    (playback as HTMLButtonElement).click();
  }, playButton!);
  await expect(form).toBeHidden();
  const opacity = page
    .getByRole('table', { name: 'Rendered properties', exact: true })
    .getByRole('row')
    .filter({ has: page.getByRole('rowheader', { name: 'Opacity', exact: true }) });
  await expect(opacity.getByRole('cell').last()).toHaveText('Binding');
  const created = await exportStudio(page);
  const [binding] = authored(created).propertyBindings!;
  expect(created.graph.diagram.version).toBe(original.graph.diagram.version + 1);
  expect(binding).toEqual({
    ...fixture.queueBinding,
    id: binding.id,
    target: { kind: 'opacity', from: 0.25, to: 1 },
  });

  await injectStudioWriteFault(page, 'quota', 'diagrams');
  await remove.press('Enter');
  const retry = bindings.getByRole('button', { name: 'Retry binding removal', exact: true });
  await expect(retry).toBeVisible();
  await expect(alert).toBeFocused();
  await expect(edit).toBeVisible();
  expect(authored(await exportStudio(page))).toEqual(authored(created));

  await retry.press('Enter');
  await expect(edit).toHaveCount(0);
  await expect(opacity.getByRole('cell').last()).toHaveText('Binding');
  const removed = await exportStudio(page);
  expect(removed.graph.diagram.version).toBe(created.graph.diagram.version + 1);
  expect(authored(removed)).toEqual(authored(original));
  await score.getByRole('button', { name: 'Stop run', exact: true }).click();
  await expect(opacity.getByRole('cell').last()).toHaveText('Static');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(authored(await exportStudio(page))).toEqual(authored(created));
});

test('keeps a newer property binding when an older edit or removal is pending in another tab', async ({
  page,
  context,
}) => {
  const fixture = await presentationBindingFixture();
  authored(fixture.envelope).propertyBindings = [fixture.queueBinding];
  const password = await openPresentationBindingFixture(page, fixture);
  const bindings = await selectPropertyBindings(page, fixture.queueSprite);
  const original = await exportStudio(page);
  const edit = bindings.getByRole('button', { name: 'Edit Opacity binding', exact: true });
  const remove = bindings.getByRole('button', { name: 'Remove Opacity binding', exact: true });
  const form = bindings.getByRole('form', { name: 'Edit property binding', exact: true });
  const maximum = form.getByLabel('Source maximum', { exact: true });
  const save = form.getByRole('button', { name: 'Save binding', exact: true });
  await edit.click();
  await maximum.fill('30');
  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await save.press('Enter');
  await expect(form.getByRole('alert')).toBeFocused();
  await expect(maximum).toHaveValue('30');
  expect(await exportStudio(page)).toEqual(original);

  const sibling = await context.newPage();
  try {
    await sibling.goto(page.url());
    await unlockStudioWorkspace(sibling, password);
    const siblingBindings = await selectPropertyBindings(sibling, fixture.queueSprite);
    const change = async (value: string) => {
      await siblingBindings
        .getByRole('button', { name: 'Edit Opacity binding', exact: true })
        .click();
      const editor = siblingBindings.getByRole('form', {
        name: 'Edit property binding',
        exact: true,
      });
      await editor.getByLabel('Source maximum', { exact: true }).fill(value);
      await editor.getByRole('button', { name: 'Save binding', exact: true }).press('Enter');
      await expect(editor).toBeHidden();
    };

    await change('40');
    await expect(form.getByRole('alert')).toContainText('This binding changed.');
    await expect(maximum).toHaveValue('30');
    await expect(save).toBeDisabled();
    await form.getByRole('button', { name: 'Cancel', exact: true }).press('Enter');
    await expect(edit).toBeFocused();
    const updated = await exportStudio(sibling);

    await injectStudioWriteFault(page, 'abort', 'diagrams');
    await remove.press('Enter');
    const retry = bindings.getByRole('button', { name: 'Retry binding removal', exact: true });
    await expect(retry).toBeVisible();
    expect(await exportStudio(page)).toEqual(updated);
    await change('52');
    await expect(bindings.getByRole('alert')).toContainText('This binding changed.');
    await expect(retry).toBeDisabled();
    const newer = await exportStudio(sibling);
    expect(await exportStudio(page)).toEqual(newer);

    await bindings
      .getByRole('button', { name: 'Discard binding removal', exact: true })
      .press('Enter');
    await expect(remove).toBeFocused();
    await remove.press('Enter');
    await expect(edit).toHaveCount(0);
    const removed = await exportStudio(page);
    expect(removed.graph.diagram.version).toBe(newer.graph.diagram.version + 1);
    expect(authored(removed).propertyBindings ?? []).toEqual([]);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    expect(authored(await exportStudio(page))).toEqual(authored(newer));
  } finally {
    await sibling.close();
  }
});

test('lists saved presentation dependencies before removing their sprite or source body', async ({
  page,
}) => {
  const fixture = highlightedStageFixture();
  const project = authored(fixture.envelope);
  const [body] = project.bodies!;
  project.physicsScenarios = [
    { id: randomUUID(), name: 'Starting layout', initialBodyIds: [body.id] },
  ];
  await openScriptedStage(page, fixture);

  await page.getByRole('button', { name: 'Physics world', exact: true }).click();
  const world = page.getByRole('region', { name: 'Physics world', exact: true });
  const bodyPicker = world.getByRole('combobox', { name: 'Physics body', exact: true });
  await bodyPicker.selectOption(body.id);
  await world.getByRole('button', { name: 'Remove saved body', exact: true }).click();
  const removeBody = page.getByRole('dialog', { name: 'Remove saved body', exact: true });
  await expect(removeBody).toContainText(
    '1 presentation property binding will use authored sprite values',
  );
  await expect(removeBody).toContainText('starting selection in 1 saved physics scenario');
  const confirmBody = removeBody.getByRole('button', {
    name: 'Confirm saved body removal',
    exact: true,
  });
  await injectStudioWriteFault(page, 'quota', 'diagrams');
  await confirmBody.press('Enter');
  await expect
    .poll(() => page.evaluate(() => (window as StudioWriteTestWindow).studioWriteProbe))
    .toMatchObject({ aborted: true, committed: false });
  await expect(removeBody.getByRole('alert')).toBeVisible({ timeout: 3500 });
  await expect(bodyPicker).toHaveValue(body.id);
  await expect(removeBody).toContainText('starting selection in 1 saved physics scenario');
  await confirmBody.press('Enter');
  await expect(removeBody).toBeHidden();
  const withoutBody = authored(await exportStudio(page));
  expect(withoutBody.bodies).toEqual([]);
  expect(withoutBody.propertyBindings).toEqual(project.propertyBindings);
  expect(withoutBody.physicsScenarios?.[0].initialBodyIds).toEqual([]);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(authored(await exportStudio(page))).toEqual(project);

  const sprite = page
    .locator('.studio-stage')
    .locator(`[data-sprite-id="${fixture.spriteId}"] .studio-stage-sprite-control`);
  await sprite.press('Delete');
  const removeSprite = page.getByRole('dialog', { name: 'Remove sprite', exact: true });
  await expect(removeSprite).toContainText(
    'This also removes 1 Score span, 1 keyframe, 1 Behavior attachment, and 1 presentation property binding.',
  );
  const confirmSprite = removeSprite.getByRole('button', {
    name: 'Confirm sprite removal',
    exact: true,
  });
  await page.evaluate(() => delete (window as StudioWriteTestWindow).studioWriteProbe);
  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await confirmSprite.press('Enter');
  await expect
    .poll(() => page.evaluate(() => (window as StudioWriteTestWindow).studioWriteProbe))
    .toMatchObject({ aborted: true, committed: false });
  await expect(removeSprite.getByRole('alert')).toBeVisible({ timeout: 3500 });
  await expect(sprite).toBeVisible();
  await expect(removeSprite).toContainText('1 presentation property binding');
  await confirmSprite.press('Enter');
  await expect(removeSprite).toBeHidden();
  const withoutSprite = authored(await exportStudio(page));
  expect(withoutSprite.sprites).toEqual([]);
  expect(withoutSprite.propertyBindings).toBeUndefined();
  expect(withoutSprite.bodies).toEqual(project.bodies);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(authored(await exportStudio(page))).toEqual(project);
});

function propertySourceFixture() {
  const fixture = scriptedStageFixture();
  const { envelope, sceneId, spriteId, decorativeId, futureId, offstageId } = fixture;
  const project = authored(envelope);
  const graph = envelope.graph;
  const definition = {
    ...fixture.definition,
    name: 'Set Stage paint',
    source: `on spriteEntered
  set opacity of sprite to 35
  set color of sprite to "#ee3344"
end
on spriteActivated
  set opacity of sprite to 55
  set color of sprite to "#338855"
end`,
  };
  graph.diagram.settings.behaviors = { definitions: [definition], bindings: [] };
  project.behaviorInstances = [spriteId, decorativeId].map((id) => ({
    id: randomUUID(),
    spriteId: id,
    definitionId: definition.id,
    enabled: true,
    parameters: {},
  }));
  const actor = project.sprites.find(({ id }) => id === spriteId)!;
  actor.opacity = 0.8;
  const plain = project.sprites.find(({ id }) => id === futureId)!;
  plain.name = 'Static artwork';
  const body = project.sprites.find(({ id }) => id === offstageId)!;
  body.name = 'Physics artwork';
  body.bodyId = randomUUID();
  body.transform = { xPx: 136, yPx: 96, widthPx: 88, heightPx: 44, rotationRad: 0 };
  project.physics = { id: randomUUID(), pixelsPerMetre: 10, gravityMps2: 0 };
  project.bodies = [
    {
      id: body.bodyId,
      type: 'kinematic',
      pose: { xM: 18, yM: -11.8, rotationRad: 0 },
      velocity: { xMps: 0.4, yMps: 0, angularRadps: 0.2 },
      collider: { id: randomUUID(), kind: 'rectangle', widthM: 8.8, heightM: 4.4 },
      friction: 0,
      restitution: 0,
    },
  ];

  const channelId = project.channels[0].id;
  project.spans = [
    { id: randomUUID(), spriteId, channelId, firstFrame: 5, endFrame: 17 },
    { id: randomUUID(), spriteId, channelId, firstFrame: 22, endFrame: 30 },
  ];
  project.tracks = [
    {
      id: randomUUID(),
      spanId: project.spans[0].id,
      property: 'opacity',
      keyframes: [{ id: randomUUID(), frame: 5, value: 0.74 }],
    },
  ];
  const frames = [0, 5, 10, 17, 22] as const;
  project.markers = frames.map((frame) => ({
    id: randomUUID(),
    sceneId,
    frame,
    name: `At ${frame}`,
  }));
  project.cues = frames.map((frame) => ({
    id: randomUUID(),
    sceneId,
    frame,
    action: { kind: 'wait', signal: `at-${frame}` },
  }));
  return { ...fixture, definition, binding: project.behaviorInstances[0] };
}

test('reports the active rendered property sources across animation, Behaviors, preview and physics', async ({
  page,
}) => {
  const fixture = propertySourceFixture();
  await openScriptedStage(page, fixture);
  await approveScriptedStageSource(page, fixture);
  const saved = authored(await exportStudio(page));
  const inspector = page.getByRole('region', { name: 'Inspector panel', exact: true });
  const rendered = inspector.getByRole('region', { name: 'Rendered properties', exact: true });
  const table = rendered.getByRole('table', { name: 'Rendered properties', exact: true });
  const select = page.getByRole('combobox', { name: 'Stage sprite', exact: true });
  const stage = page.locator('.studio-stage');
  const sprite = (id: string) => stage.locator(`[data-sprite-id="${id}"]`);
  const actor = sprite(fixture.spriteId);
  const unscheduled = sprite(fixture.decorativeId);
  const color = (id: string) => sprite(id).locator('.studio-stage-shape');
  const animations = page.getByRole('checkbox', { name: 'Animate keyframes', exact: true });
  const score = page.getByRole('region', { name: 'Score controls', exact: true });
  const play = score.getByRole('button', { name: 'Play', exact: true });
  const inactive = rendered.getByText('Inactive on Stage', { exact: true });
  const fill = inspector.getByRole('textbox', { name: 'Sprite fill', exact: true });
  const capturedFill = '#0d6070';
  const nextFill = '#223388';

  const property = (name: string) =>
    table.getByRole('row').filter({ has: page.getByRole('rowheader', { name, exact: true }) });
  const source = (name: string) => property(name).getByRole('cell').last();
  const expectProperty = async (name: string, value: string, source: string) => {
    await expect(property(name).getByRole('cell')).toHaveText([value, source]);
  };
  const expectInactive = async () => {
    await expect(actor).toHaveCount(0);
    await expect(inactive).toBeVisible();
    await expect(table).toHaveCount(0);
  };
  const goTo = async (frame: number) => {
    await score.getByRole('combobox', { name: 'Score marker', exact: true }).selectOption({
      label: `At ${frame} · frame ${frame}`,
    });
    await score.getByRole('button', { name: 'Go to marker', exact: true }).click();
    await expect(score.getByText(`Waiting for at-${frame}`, { exact: true })).toBeVisible();
    await expect(score.getByText(`Live frame ${frame}`, { exact: true })).toBeVisible();
  };
  const seek = async (frame: number) => {
    await score.getByLabel('Preview frame', { exact: true }).fill(String(frame));
    await score.getByRole('button', { name: 'Preview', exact: true }).click();
    await expect(score.getByText(`Previewing Activate a sprite, frame ${frame}`)).toBeVisible();
  };

  await expectProperty('Opacity', '80%', 'Static');
  await expectProperty('Fill or tint', '#224499', 'Static');
  await select.selectOption(fixture.futureId);
  await expectProperty('Fill or tint', '#885533', 'Static');
  await expectProperty('Opacity', '100%', 'Static');
  await expect(color(fixture.futureId)).toHaveCSS('background-color', 'rgb(136, 85, 51)');
  await select.selectOption(fixture.spriteId);
  await fill.fill(capturedFill);
  await fill.press('Enter');
  await expectProperty('Fill or tint', capturedFill, 'Static');

  await play.click();
  await expect(score.getByText('Waiting for at-0', { exact: true })).toBeVisible();
  await expectInactive();
  await animations.uncheck();
  await expectInactive();
  await animations.check();
  const audience = page.getByRole('button', { name: 'Preview Stage', exact: true });
  await audience.click();
  await stage.getByRole('button', { name: `Activate ${decorative}`, exact: true }).click();
  await expect(unscheduled).toHaveCSS('opacity', '0.55');
  await audience.click();
  await select.selectOption(fixture.decorativeId);
  await expectProperty('Opacity', '55%', 'Behavior');
  await expectProperty('Fill or tint', '#338855', 'Behavior');
  const unscheduledBinding = saved.behaviorInstances!.find(
    ({ spriteId }) => spriteId === fixture.decorativeId,
  )!;
  await expect(source('Opacity')).toHaveAttribute('title', unscheduledBinding.id);
  await expect(color(fixture.decorativeId)).toHaveCSS('background-color', 'rgb(51, 136, 85)');
  await select.selectOption(fixture.spriteId);

  await goTo(5);
  await expectProperty('Opacity', '80%', 'Static');
  await expectProperty('Fill or tint', '#ee3344', 'Behavior');
  await expect(actor).toHaveCSS('opacity', '0.8');
  await expect(color(fixture.spriteId)).toHaveCSS('background-color', 'rgb(238, 51, 68)');
  await fill.fill(nextFill);
  await fill.press('Enter');
  await expectProperty('Fill or tint', '#ee3344', 'Behavior');
  await page.getByRole('button', { name: 'Window', exact: true }).click();
  await page.getByRole('button', { name: 'Open Behavior diagnostics', exact: true }).click();
  const diagnostics = page.getByRole('region', { name: 'Behavior diagnostics panel', exact: true });
  await expect(
    diagnostics.getByRole('list', { name: 'Behavior trace rows', exact: true }),
  ).toContainText('A Score keyframe track controls opacity in this span.');
  await diagnostics
    .getByRole('button', { name: 'Close Behavior diagnostics panel', exact: true })
    .click();

  await goTo(10);
  await expectProperty('Opacity', '74%', 'Animation');
  await expect(source('Opacity')).toHaveAttribute('title', saved.tracks![0].id);
  await expectProperty('Fill or tint', '#ee3344', 'Behavior');
  await expect(actor).toHaveCSS('opacity', '0.74');
  await animations.uncheck();
  await expectProperty('Opacity', '80%', 'Static');
  await expectProperty('Fill or tint', '#ee3344', 'Behavior');
  await expect(actor).toHaveCSS('opacity', '0.8');
  await animations.check();
  await expectProperty('Opacity', '74%', 'Animation');

  await score.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(score.getByText('Paused', { exact: true })).toBeVisible();
  const clock = score.getByText(/^Simulation /);
  const frozen = await clock.textContent();
  await seek(5);
  await expectProperty('Opacity', '80%', 'Static');
  await expectProperty('Fill or tint', capturedFill, 'Static');
  await expect(color(fixture.spriteId)).toHaveCSS('background-color', 'rgb(13, 96, 112)');
  await select.selectOption(fixture.decorativeId);
  await expectProperty('Opacity', '100%', 'Static');
  await expectProperty('Fill or tint', '#23644d', 'Static');
  await expect(unscheduled).toHaveCSS('opacity', '1');
  await select.selectOption(fixture.spriteId);
  await seek(10);
  await expectProperty('Opacity', '74%', 'Animation');
  await expectProperty('Fill or tint', capturedFill, 'Static');
  await expect(clock).toHaveText(frozen!);
  await score.getByRole('button', { name: 'Return to live Score', exact: true }).click();
  await expect(score.getByText('Paused', { exact: true })).toBeVisible();
  await expectProperty('Fill or tint', '#ee3344', 'Behavior');
  await expectProperty('Opacity', '74%', 'Animation');
  await expect(clock).toHaveText(frozen!);

  await play.click();
  await goTo(17);
  await expectInactive();
  await animations.uncheck();
  await expectInactive();
  await goTo(22);
  await expectProperty('Opacity', '35%', 'Behavior');
  await expectProperty('Fill or tint', '#ee3344', 'Behavior');
  await animations.check();
  await expectProperty('Opacity', '35%', 'Behavior');
  await expect(actor).toHaveCSS('opacity', '0.35');

  await score.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(score.getByText('Paused', { exact: true })).toBeVisible();
  await select.selectOption(fixture.offstageId);
  await expect(source('Position')).toHaveText('Physics');
  await expect(source('Position')).toHaveAttribute('title', saved.bodies![0].id);
  await expect(source('Rotation')).toHaveText('Physics');
  await expectProperty('Fill or tint', '#4e264a', 'Static');
  await expectProperty('Opacity', '100%', 'Static');
  const stageX = await sprite(fixture.offstageId).evaluate((element) =>
    Number.parseFloat(getComputedStyle(element).left),
  );
  const position = await property('Position').getByRole('cell').first().textContent();
  const inspectorX = Number(position?.match(/X (-?\d+(?:\.\d+)?) px/)?.[1]);
  expect(stageX).toBeGreaterThan(136);
  expect(inspectorX).toBeCloseTo(stageX, 2);
  await score.getByRole('button', { name: 'Stop run', exact: true }).click();
  await expect(score.getByText('Ready', { exact: true })).toBeVisible();
  expect(authored(await exportStudio(page))).toEqual({
    ...saved,
    sprites: saved.sprites.map((item) =>
      item.id === fixture.spriteId ? { ...item, color: nextFill } : item,
    ),
  });
});
