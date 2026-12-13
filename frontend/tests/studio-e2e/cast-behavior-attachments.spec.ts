import { randomUUID } from 'node:crypto';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { blankGraph } from '../../src/model/types';
import { emptyStudioProject, type StudioEnvelope } from '../../src/studio/document';
import {
  authored,
  downloadEncryptedWorkspaceBackup,
  dragStudioItem,
  exportStudio,
  openWorkspace,
  replaceEncryptedWorkspaceBackup,
  unlockStudioWorkspace,
} from './fixtures';
import { injectStudioWriteFault, type StudioWriteTestWindow } from './studio-write-fault-fixtures';

const title = 'Cast Behavior attachment targets';
const sceneName = 'Opening';
const spriteName = 'Reusable artwork';
const channelName = 'Artwork';
const frameCount = 24;
const targetFrame = 18;

function fixture() {
  const graph = blankGraph(title);
  const project = emptyStudioProject();
  const sceneId = randomUUID();
  const spriteId = randomUUID();
  const castId = randomUUID();
  const channelId = randomUUID();
  const spriteBehavior = {
    id: randomUUID(),
    name: 'Change artwork opacity',
    version: 4,
    source:
      'parameter amount as number = 50\non spriteEntered\n  set opacity of sprite to amount\nend',
  };
  const frameBehavior = {
    id: randomUUID(),
    name: 'Signal from selected frame',
    version: 4,
    source: 'parameter cue as text = "ready"\non frameEntered\n  signal score cue\nend',
  };
  project.cast.push({
    id: castId,
    name: spriteName,
    content: { kind: 'shape', shape: 'rectangle', style: { fill: '#266494' } },
  });
  project.sprites.push({
    id: spriteId,
    castId,
    name: spriteName,
    opacity: 1,
    transform: { xPx: 24, yPx: 24, widthPx: 116, heightPx: 72, rotationRad: 0 },
  });
  project.stageFrame = { widthPx: 240, heightPx: 140, background: '#ffffff' };
  project.scenes.push({ id: sceneId, name: sceneName, frameCount });
  project.channels.push({ id: channelId, sceneId, name: channelName });
  const spans = [
    { id: randomUUID(), spriteId, channelId, firstFrame: 2, endFrame: 6 },
    { id: randomUUID(), spriteId, channelId, firstFrame: 10, endFrame: 15 },
  ];
  project.spans.push(...spans);
  graph.diagram.settings.behaviors = { definitions: [spriteBehavior, frameBehavior], bindings: [] };
  graph.diagram.settings.studio = project;
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  return { envelope, sceneId, spriteId, spriteBehavior, frameBehavior, spans };
}

type AttachmentFixture = ReturnType<typeof fixture>;
type Span = AttachmentFixture['spans'][number];

async function importProject(page: Page, envelope: StudioEnvelope) {
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'cast-behavior-attachments.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible();
  return password;
}

function spanButton(page: Page, span: Span) {
  return page.getByRole('button', {
    name: `${spriteName}, ${channelName}, frames ${span.firstFrame} through ${span.endFrame - 1}`,
    exact: true,
  });
}

function spanEditor(page: Page, span: Span) {
  return page.getByRole('region', {
    name: `Span Behaviors for ${spriteName} · frames ${span.firstFrame} through ${span.endFrame - 1}`,
    exact: true,
  });
}

function binding(editor: Locator, definition: { name: string }) {
  return editor.getByRole('group', { name: definition.name, exact: true });
}

function attachButton(cast: Locator, definition: { name: string }) {
  return cast.getByRole('button', { name: `Attach Behavior · ${definition.name}`, exact: true });
}

async function openPicker(page: Page, opener: Locator) {
  await opener.focus();
  await expect(opener).toBeFocused();
  await opener.press('Enter');
  const picker = page.getByRole('dialog', { name: 'Attach Behavior', exact: true });
  await expect(picker).toBeVisible();
  return picker;
}

async function expectOpenedBinding(editor: Locator, definition: { id: string; name: string }) {
  await expect(editor).toBeVisible();
  await expect(editor.getByRole('combobox', { name: 'Saved Behavior', exact: true })).toHaveValue(
    definition.id,
  );
  const instance = binding(editor, definition);
  await expect(instance).toBeVisible();
  await expect(instance).toHaveAttribute('data-behavior-binding-id', /^[a-f0-9-]{36}$/);
  await expect(instance).toBeFocused();
  return instance;
}

async function changeParameter(input: Locator, value: string) {
  await input.fill(value);
  await input.press('Enter');
  await expect(input).toHaveValue(value);
  await expect(input).toBeEnabled();
}

async function openBehaviorRecoveryProject(page: Page) {
  const data = fixture();
  const password = await importProject(page, data.envelope);
  const backup = await downloadEncryptedWorkspaceBackup(page);
  const heading = page.locator('.document-title h1');
  await heading.getByRole('button').click();
  const name = page.getByRole('textbox', { name: 'Project name', exact: true });
  await name.fill('Working Behavior project');
  await name.press('Enter');
  await expect(heading).toHaveText('Working Behavior project');
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  return { ...data, backup, password };
}

async function restoreBehaviorProject(page: Page, backup: Buffer, password: string) {
  const sibling = await page.context().newPage();
  try {
    await sibling.goto(page.url());
    await unlockStudioWorkspace(sibling, password);
    await replaceEncryptedWorkspaceBackup(sibling, backup, password);
    await expect(page.locator('.document-title h1')).toHaveText(title);
  } finally {
    await sibling.close();
  }
}

test('discards an unsaved span script when the workspace restores the same project', async ({
  page,
}) => {
  const { envelope, backup, password, spriteBehavior, spans } =
    await openBehaviorRecoveryProject(page);
  await spanButton(page, spans[0]).click({ button: 'right' });
  await page
    .getByRole('menu', { name: 'Score span actions', exact: true })
    .getByRole('menuitem', { name: 'Script', exact: true })
    .click();
  const editor = spanEditor(page, spans[0]);
  const savedBehavior = editor.getByRole('combobox', { name: 'Saved Behavior', exact: true });
  const editSource = editor.getByRole('button', { name: 'Edit source', exact: true });
  const form = editor.getByRole('form', { name: 'Edit Studio Behavior source', exact: true });
  const source = form.getByRole('textbox', { name: 'Visual Nerve Script · v4', exact: true });
  const save = form.getByRole('button', { name: 'Save source', exact: true });
  await savedBehavior.selectOption(spriteBehavior.id);
  await expect(editSource).toHaveAttribute('title', 'Edit source');
  await expect(editSource.locator('svg[aria-hidden="true"]')).toBeVisible();
  await editSource.press('Enter');
  await source.fill('on spriteEntered\n  set opacity of sprite to 35\nend');
  await expect(save).toBeEnabled();

  await restoreBehaviorProject(page, backup, password);
  if (await form.isVisible()) await save.click();
  const restored = await exportStudio(page);
  expect(restored.graph.diagram.id).toBe(envelope.graph.diagram.id);
  expect(restored.graph.diagram.settings.behaviors).toEqual(
    envelope.graph.diagram.settings.behaviors,
  );
  await expect(form).toBeHidden();

  await savedBehavior.selectOption(spriteBehavior.id);
  await editSource.click();
  await expect(source).toHaveValue(spriteBehavior.source);
  const chosenSource = 'on spriteEntered\n  set opacity of sprite to 80\nend';
  await source.fill(chosenSource);
  await save.click();
  expect((await exportStudio(page)).graph.diagram.settings.behaviors?.definitions).toContainEqual({
    ...spriteBehavior,
    source: chosenSource,
  });
});

test('requires a new Cast Behavior attachment choice after restoring the same project', async ({
  page,
}) => {
  const { backup, password, spriteId, spriteBehavior, spans } =
    await openBehaviorRecoveryProject(page);
  const cast = page.getByRole('region', { name: 'Cast panel', exact: true });
  await cast.getByText('Behaviors (2)', { exact: true }).click();
  const opener = attachButton(cast, spriteBehavior);
  const picker = await openPicker(page, opener);
  const target = picker.getByRole('combobox', { name: 'Attach target', exact: true });
  const span = picker.getByRole('combobox', { name: 'Score span', exact: true });
  const attach = picker.getByRole('button', { name: 'Attach Behavior', exact: true });
  await target.selectOption({ label: 'Score span' });
  await span.selectOption(spans[0].id);
  await expect(attach).toBeEnabled();

  await restoreBehaviorProject(page, backup, password);
  if (await picker.isVisible()) await attach.click();
  expect(authored(await exportStudio(page)).behaviorInstances ?? []).toEqual([]);
  await expect(picker).toBeHidden();

  await openPicker(page, opener);
  await target.selectOption({ label: 'Score span' });
  await span.selectOption(spans[1].id);
  await attach.click();
  expect(authored(await exportStudio(page)).behaviorInstances).toMatchObject([
    { spriteId, spanId: spans[1].id, definitionId: spriteBehavior.id, enabled: false },
  ]);
});

test('requires a new Cast Behavior removal confirmation after restoring the same project', async ({
  page,
}) => {
  const { envelope, backup, password, frameBehavior, spriteBehavior } =
    await openBehaviorRecoveryProject(page);
  const cast = page.getByRole('region', { name: 'Cast panel', exact: true });
  await cast.getByText('Behaviors (2)', { exact: true }).click();
  const remove = cast.getByRole('button', {
    name: `Delete Behavior definition · ${frameBehavior.name}`,
    exact: true,
  });
  await remove.click();
  const dialog = page.getByRole('dialog', { name: 'Delete Behavior definition', exact: true });
  const confirm = dialog.getByRole('button', { name: 'Delete definition', exact: true });
  await expect(confirm).toBeEnabled();

  await restoreBehaviorProject(page, backup, password);
  if (await dialog.isVisible()) await confirm.click();
  const restored = await exportStudio(page);
  expect(restored.graph.diagram.settings.behaviors).toEqual(
    envelope.graph.diagram.settings.behaviors,
  );
  await expect(dialog).toBeHidden();

  await remove.click();
  await confirm.click();
  expect((await exportStudio(page)).graph.diagram.settings.behaviors?.definitions).toEqual([
    spriteBehavior,
  ]);
});

test('requires a new Behavior deletion review after another tab attaches the source', async ({
  page,
  context,
}) => {
  const { envelope, spriteBehavior, spans } = fixture();
  const password = await importProject(page, envelope);
  const castPanel = (tab: Page) => tab.getByRole('region', { name: 'Cast panel', exact: true });
  const cast = castPanel(page);
  await cast.getByText('Behaviors (2)', { exact: true }).click();
  const remove = cast.getByRole('button', {
    name: `Delete Behavior definition · ${spriteBehavior.name}`,
    exact: true,
  });
  const dialog = page.getByRole('dialog', { name: 'Delete Behavior definition', exact: true });
  const confirm = dialog.getByRole('button', { name: 'Delete definition', exact: true });
  await remove.click();
  await expect(dialog.getByText('No saved attachments.', { exact: true })).toBeVisible();

  const sibling = await context.newPage();
  try {
    await sibling.goto(page.url());
    await unlockStudioWorkspace(sibling, password);
    const siblingCast = castPanel(sibling);
    await siblingCast.getByText('Behaviors (2)', { exact: true }).click();
    const picker = await openPicker(sibling, attachButton(siblingCast, spriteBehavior));
    await picker.getByRole('combobox', { name: 'Attach target', exact: true }).selectOption({
      label: 'Score span',
    });
    await picker
      .getByRole('combobox', { name: 'Score span', exact: true })
      .selectOption(spans[0].id);
    await picker.getByRole('button', { name: 'Attach Behavior', exact: true }).press('Enter');
    const saved = await exportStudio(sibling);
    expect(authored(saved).behaviorInstances).toMatchObject([
      { definitionId: spriteBehavior.id, spanId: spans[0].id },
    ]);
    await expect(
      cast.getByRole('button', {
        name: `Open in Span Behaviors · ${spriteBehavior.name}`,
        exact: true,
      }),
    ).toBeVisible();

    await confirm.press('Enter');
    await expect(dialog.getByRole('alert')).toHaveText(
      'The saved Behavior or its attachments changed. Reopen the deletion confirmation.',
    );
    await expect(dialog.getByText('No saved attachments.', { exact: true })).toBeVisible();
    expect(await exportStudio(sibling)).toEqual(saved);

    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await remove.click();
    await expect(dialog.getByRole('list', { name: 'Behavior attachments to remove' })).toHaveText(
      'Score spans (1)',
    );
    await confirm.press('Enter');
    await expect(dialog).toBeHidden();
    const removed = await exportStudio(page);
    expect(removed.graph.diagram.version).toBe(saved.graph.diagram.version + 1);
    expect(authored(removed).behaviorInstances).toEqual([]);
    expect(removed.graph.diagram.settings.behaviors?.definitions).not.toContainEqual(
      spriteBehavior,
    );
  } finally {
    await sibling.close();
  }
});

test('opens Script directly for one of two Score spans of the same sprite', async ({ page }) => {
  const { envelope, spriteId, spans } = fixture();
  const [early, late] = spans;
  await importProject(page, envelope);
  const menu = page.getByRole('menu', { name: 'Score span actions', exact: true });
  const script = menu.getByRole('menuitem', { name: 'Script', exact: true });
  const earlyButton = spanButton(page, early);
  const lateButton = spanButton(page, late);
  const definition = {
    name: 'Dim the later appearance',
    source: 'on spriteEntered\n  set opacity of sprite to 68\nend',
    version: 4,
  };

  await earlyButton.click();
  await lateButton.click({ button: 'right' });
  await expect(script).toBeVisible();
  await script.click();
  const target = spanEditor(page, late);
  await expect(target).toBeVisible();
  const savedBehavior = target.getByRole('combobox', { name: 'Saved Behavior', exact: true });
  await expect(savedBehavior).toBeFocused();
  const create = target.getByRole('button', { name: 'New Behavior', exact: true });
  await expect(create).toHaveAttribute('title', 'New Behavior');
  await expect(create.locator('svg[aria-hidden="true"]')).toBeVisible();
  await create.press('Enter');
  const form = target.getByRole('form', { name: 'Edit Studio Behavior source', exact: true });
  const scriptInput = form.getByRole('textbox', { name: /Visual Nerve Script/ });
  await expect(scriptInput).toHaveValue(/^on spriteEntered/);
  await form.getByRole('textbox', { name: 'Name', exact: true }).fill(definition.name);
  await scriptInput.fill(definition.source);
  await form.getByRole('button', { name: 'Save and attach', exact: true }).click();
  const instance = binding(target, definition);
  await expect(instance).toHaveAttribute('data-behavior-binding-id', /^[a-f0-9-]{36}$/);
  const id = await instance.getAttribute('data-behavior-binding-id');
  const definitionId = await savedBehavior.inputValue();
  await expect(instance.getByRole('checkbox', { name: 'Enabled', exact: true })).not.toBeChecked();

  await earlyButton.press('Shift+F10');
  await expect(script).toBeFocused();
  await script.press('Escape');
  await expect(menu).toBeHidden();
  await expect(earlyButton).toBeFocused();
  await earlyButton.press('Shift+F10');
  await script.press('Enter');
  const other = spanEditor(page, early);
  await expect(other).toBeVisible();
  await expect(binding(other, definition)).toHaveCount(0);

  const exported = await exportStudio(page);
  const project = authored(exported);
  expect(project.spans).toEqual(spans);
  expect(project.behaviorInstances).toEqual([
    {
      id,
      definitionId,
      spriteId,
      spanId: late.id,
      enabled: false,
      parameters: {},
    },
  ]);
  expect(exported.graph.diagram.settings.behaviors?.definitions).toContainEqual({
    id: definitionId,
    ...definition,
  });
});

test('attaches Cast Behaviors to artwork, a precise Score span, and a frame', async ({
  page,
  browser,
}) => {
  const { envelope, spriteId, sceneId, spriteBehavior, frameBehavior, spans } = fixture();
  const [early, late] = spans;
  await importProject(page, envelope);
  const cast = page.getByRole('region', { name: 'Cast panel', exact: true });
  await cast.getByText('Behaviors (2)', { exact: true }).click();
  const spriteAttach = attachButton(cast, spriteBehavior);
  const frameAttach = attachButton(cast, frameBehavior);
  await expect(spriteAttach).toHaveAttribute('title', 'Attach Behavior');
  await expect(spriteAttach.locator('svg[aria-hidden="true"]')).toBeVisible();
  await expect(spriteAttach).toHaveText('');
  await expect(spriteAttach).toHaveAttribute('draggable', 'true');
  const sprite = page.locator(`.studio-stage-sprite[data-sprite-id="${spriteId}"]`);
  const spriteEditor = page.getByRole('region', {
    name: `Sprite Behaviors for ${spriteName}`,
    exact: true,
  });

  await dragStudioItem(page, spriteAttach, sprite);
  const spriteBinding = await expectOpenedBinding(spriteEditor, spriteBehavior);
  const spriteBindingId = await spriteBinding.getAttribute('data-behavior-binding-id');
  const spriteEnabled = spriteBinding.getByRole('checkbox', { name: 'Enabled', exact: true });
  await expect(spriteEnabled).not.toBeChecked();
  await expect(spriteEnabled).toBeDisabled();
  await spriteEditor.getByRole('button', { name: 'Review saved source', exact: true }).click();
  const review = spriteEditor.getByRole('group', {
    name: `Review ${spriteBehavior.name}`,
    exact: true,
  });
  expect(await review.locator('code').textContent()).toBe(spriteBehavior.source);
  await review.getByRole('button', { name: 'Allow saved source', exact: true }).click();
  await spriteEnabled.click();
  await expect(spriteEnabled).toBeChecked();
  await changeParameter(spriteBinding.getByRole('spinbutton', { name: 'amount' }), '41');

  await dragStudioItem(page, spriteAttach, spanButton(page, late));
  const lateBinding = await expectOpenedBinding(spanEditor(page, late), spriteBehavior);
  const lateId = await lateBinding.getAttribute('data-behavior-binding-id');
  await expect(page.locator(`[data-span-id="${late.id}"]`)).toHaveAttribute(
    'data-primary-span',
    'true',
  );
  await expect(binding(spanEditor(page, early), spriteBehavior)).toHaveCount(0);
  await changeParameter(lateBinding.getByRole('spinbutton', { name: 'amount' }), '73');

  const picker = await openPicker(page, spriteAttach);
  await picker.getByRole('combobox', { name: 'Attach target', exact: true }).selectOption({
    label: 'Score span',
  });
  await picker.getByRole('combobox', { name: 'Score span', exact: true }).selectOption(early.id);
  await picker.getByRole('button', { name: 'Attach Behavior', exact: true }).press('Enter');
  await expect(picker).toBeHidden();
  const earlyBinding = await expectOpenedBinding(spanEditor(page, early), spriteBehavior);
  await changeParameter(earlyBinding.getByRole('spinbutton', { name: 'amount' }), '27');

  const ruler = page.getByRole('slider', { name: 'Score playhead', exact: true });
  await dragStudioItem(page, frameAttach, ruler, {
    x: (targetFrame + 0.5) / frameCount,
    y: 0.5,
  });
  const frameEditor = page.getByRole('region', {
    name: `Frame Behaviors for ${sceneName} · Frame ${targetFrame}`,
    exact: true,
  });
  const frameBinding = await expectOpenedBinding(frameEditor, frameBehavior);
  await expect(frameBinding.getByRole('checkbox', { name: 'Enabled', exact: true })).toBeDisabled();
  await changeParameter(frameBinding.getByRole('textbox', { name: 'cue' }), 'detail-ready');

  await spanButton(page, late).press('Enter');
  const scope = page.getByRole('group', { name: 'Behavior scope', exact: true });
  await scope.getByRole('button', { name: 'Selected span', exact: true }).click();
  await expect(lateBinding.getByRole('spinbutton', { name: 'amount' })).toHaveValue('73');
  await lateBinding.getByRole('button', { name: 'Remove Behavior', exact: true }).click();
  await expect(lateBinding).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(lateBinding).toHaveAttribute('data-behavior-binding-id', lateId!);
  await expect(lateBinding.getByRole('spinbutton', { name: 'amount' })).toHaveValue('73');

  const exported = await exportStudio(page);
  const project = authored(exported);
  expect(project.spans).toEqual(spans);
  expect(project.behaviorInstances).toHaveLength(3);
  expect(project.behaviorInstances).toContainEqual({
    id: spriteBindingId,
    spriteId,
    definitionId: spriteBehavior.id,
    enabled: true,
    parameters: { amount: 41 },
  });
  expect(project.behaviorInstances).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ spriteId, spanId: early.id, parameters: { amount: 27 } }),
      expect.objectContaining({
        id: lateId,
        spriteId,
        spanId: late.id,
        parameters: { amount: 73 },
      }),
    ]),
  );
  expect(project.frameBehaviors).toMatchObject([
    {
      definitionId: frameBehavior.id,
      sceneId,
      frame: targetFrame,
      enabled: false,
      parameters: { cue: 'detail-ready' },
    },
  ]);
  expect(exported.graph.diagram.settings.behaviors?.definitions).toEqual([
    spriteBehavior,
    frameBehavior,
  ]);

  const fresh = await browser.newContext({ viewport: page.viewportSize()! });
  try {
    const reopened = await fresh.newPage();
    await importProject(reopened, exported);
    await spanButton(reopened, late).press('Enter');
    await reopened
      .getByRole('group', { name: 'Behavior scope', exact: true })
      .getByRole('button', { name: 'Selected span', exact: true })
      .click();
    const restored = binding(spanEditor(reopened, late), spriteBehavior);
    await expect(restored).toHaveAttribute('data-behavior-binding-id', lateId!);
    await expect(restored.getByRole('spinbutton', { name: 'amount' })).toHaveValue('73');
    await expect(restored.getByText('Review the saved source to run this Behavior.')).toBeVisible();
    const imported = authored(await exportStudio(reopened));
    expect(imported.behaviorInstances).toEqual(project.behaviorInstances);
    expect(imported.frameBehaviors).toEqual(project.frameBehaviors);
  } finally {
    await fresh.close();
  }
});

test('uses the keyboard-opened Cast picker for Stage sprites and exact Score frames', async ({
  page,
}) => {
  const { envelope, spriteId, sceneId, spriteBehavior, frameBehavior } = fixture();
  await importProject(page, envelope);
  const cast = page.getByRole('region', { name: 'Cast panel', exact: true });
  await cast.getByText('Behaviors (2)', { exact: true }).click();
  const spritePicker = await openPicker(page, attachButton(cast, spriteBehavior));
  const spriteType = spritePicker.getByRole('combobox', { name: 'Attach target', exact: true });
  await expect(spriteType.getByRole('option', { name: 'Score frame', exact: true })).toHaveCount(0);
  await expect(spriteType).toHaveValue('sprite');
  const stageSprite = spritePicker.getByRole('combobox', { name: 'Stage sprite', exact: true });
  await stageSprite.press('r');
  await expect(stageSprite).toHaveValue(spriteId);
  await spritePicker.getByRole('button', { name: 'Attach Behavior', exact: true }).press('Enter');
  await expect(spritePicker).toBeHidden();
  await expectOpenedBinding(
    page.getByRole('region', { name: `Sprite Behaviors for ${spriteName}`, exact: true }),
    spriteBehavior,
  );

  const framePicker = await openPicker(page, attachButton(cast, frameBehavior));
  const frameType = framePicker.getByRole('combobox', { name: 'Attach target', exact: true });
  await expect(frameType.getByRole('option', { name: 'Stage sprite', exact: true })).toHaveCount(0);
  await frameType.selectOption({ label: 'Score frame' });
  await framePicker
    .getByRole('combobox', { name: 'Scene for attachment', exact: true })
    .selectOption(sceneId);
  const frame = framePicker.getByRole('spinbutton', { name: 'Frame for attachment', exact: true });
  const submit = framePicker.getByRole('button', { name: 'Attach Behavior', exact: true });
  await frame.fill(String(frameCount));
  await expect(submit).toBeDisabled();
  await frame.fill(String(targetFrame));
  await submit.press('Enter');
  await expect(framePicker).toBeHidden();
  await expectOpenedBinding(
    page.getByRole('region', {
      name: `Frame Behaviors for ${sceneName} · Frame ${targetFrame}`,
      exact: true,
    }),
    frameBehavior,
  );
});

test('keeps the Cast Behavior target in the picker after an encrypted save fails', async ({
  page,
}) => {
  const { envelope, sceneId, frameBehavior } = fixture();
  await importProject(page, envelope);
  const original = await exportStudio(page);
  const cast = page.getByRole('region', { name: 'Cast panel', exact: true });
  await cast.getByText('Behaviors (2)', { exact: true }).click();
  const picker = await openPicker(page, attachButton(cast, frameBehavior));
  const frame = picker.getByRole('spinbutton', { name: 'Frame for attachment', exact: true });
  await frame.fill(String(targetFrame));
  const attach = picker.getByRole('button', { name: 'Attach Behavior', exact: true });
  const editor = page.getByRole('region', {
    name: `Frame Behaviors for ${sceneName} · Frame ${targetFrame}`,
    exact: true,
  });

  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await attach.press('Enter');
  await expect
    .poll(() => page.evaluate(() => (window as StudioWriteTestWindow).studioWriteProbe))
    .toMatchObject({ aborted: true, committed: false });
  await expect(picker.getByRole('alert')).toBeFocused();
  await expect(frame).toHaveValue(String(targetFrame));
  await expect(editor).toBeHidden();

  await attach.press('Enter');
  await expect(picker).toBeHidden();
  const instance = await expectOpenedBinding(editor, frameBehavior);
  const bindingId = await instance.getAttribute('data-behavior-binding-id');
  const committed = await exportStudio(page);
  expect(committed.graph.diagram.version).toBe(original.graph.diagram.version + 1);
  expect(authored(committed).frameBehaviors).toEqual([
    {
      id: bindingId,
      definitionId: frameBehavior.id,
      sceneId,
      frame: targetFrame,
      enabled: false,
      parameters: {},
    },
  ]);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(authored(await exportStudio(page))).toEqual(authored(original));
});

test('retries a failed Cast Behavior drop at its original Score frame', async ({ page }) => {
  const { envelope, frameBehavior } = fixture();
  await importProject(page, envelope);
  const original = await exportStudio(page);
  const cast = page.getByRole('region', { name: 'Cast panel', exact: true });
  await cast.getByText('Behaviors (2)', { exact: true }).click();
  const ruler = page.getByRole('slider', { name: 'Score playhead', exact: true });
  const editor = page.getByRole('region', {
    name: `Frame Behaviors for ${sceneName} · Frame ${targetFrame}`,
    exact: true,
  });
  await injectStudioWriteFault(page, 'quota', 'diagrams');
  await dragStudioItem(page, attachButton(cast, frameBehavior), ruler, {
    x: (targetFrame + 0.5) / frameCount,
    y: 0.5,
  });
  const retry = page.getByRole('button', { name: 'Retry Behavior attachment', exact: true });
  await expect(retry).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => (window as StudioWriteTestWindow).studioWriteProbe))
    .toMatchObject({ aborted: true, committed: false });
  await expect(editor).toBeHidden();
  expect(await exportStudio(page)).toEqual(original);
  await ruler.press('End');
  await expect(ruler).toHaveAttribute('aria-valuenow', String(frameCount - 1));

  await retry.press('Enter');
  await expect(retry).toBeHidden();
  await expectOpenedBinding(editor, frameBehavior);
  const committed = await exportStudio(page);
  expect(committed.graph.diagram.version).toBe(original.graph.diagram.version + 1);
  expect(authored(committed).frameBehaviors).toMatchObject([
    { definitionId: frameBehavior.id, frame: targetFrame, enabled: false, parameters: {} },
  ]);
});

test('requires a new Cast attachment choice after another tab changes that source', async ({
  context,
  page,
}) => {
  const { envelope, spriteBehavior, spans } = fixture();
  const password = await importProject(page, envelope);
  const castPanel = (tab: Page) => tab.getByRole('region', { name: 'Cast panel', exact: true });
  const cast = castPanel(page);
  await cast.getByText('Behaviors (2)', { exact: true }).click();
  const picker = await openPicker(page, attachButton(cast, spriteBehavior));
  const chooseSpan = async () => {
    await picker.getByRole('combobox', { name: 'Attach target', exact: true }).selectOption('span');
    await picker
      .getByRole('combobox', { name: 'Score span', exact: true })
      .selectOption(spans[0].id);
  };
  await chooseSpan();
  const attach = picker.getByRole('button', { name: 'Attach Behavior', exact: true });
  const updatedName = 'Updated artwork opacity';

  const sibling = await context.newPage();
  try {
    await sibling.goto(page.url());
    await unlockStudioWorkspace(sibling, password);
    const siblingCast = castPanel(sibling);
    await siblingCast.getByText('Behaviors (2)', { exact: true }).click();
    await siblingCast.getByRole('button', { name: `Edit source · ${spriteBehavior.name}` }).click();
    const script = sibling.getByRole('dialog', { name: 'Edit Cast script', exact: true });
    await script.getByLabel('Name', { exact: true }).fill(updatedName);
    await script.getByLabel(/Visual Nerve Script/).fill(spriteBehavior.source.replace('50', '65'));
    await script.getByRole('button', { name: 'Save source', exact: true }).click();
    await expect(script).toBeHidden();
    const saved = await exportStudio(sibling);
    const currentOpener = attachButton(cast, { name: updatedName });
    await expect(currentOpener).toBeVisible();

    await attach.press('Enter');
    await expect(picker.getByRole('alert')).toHaveText(
      'The saved Behavior changed. Close this choice and attach the current source.',
    );
    await expect(picker.getByText(spriteBehavior.name, { exact: true })).toBeVisible();
    expect(await exportStudio(sibling)).toEqual(saved);

    await picker.getByRole('button', { name: 'Cancel', exact: true }).click();
    await openPicker(page, currentOpener);
    await chooseSpan();
    await attach.press('Enter');
    await expect(picker).toBeHidden();
    await expectOpenedBinding(spanEditor(page, spans[0]), { ...spriteBehavior, name: updatedName });
    const committed = await exportStudio(page);
    expect(committed.graph.diagram.version).toBe(saved.graph.diagram.version + 1);
    expect(authored(committed).behaviorInstances).toMatchObject([
      { definitionId: spriteBehavior.id, spanId: spans[0].id, enabled: false },
    ]);
  } finally {
    await sibling.close();
  }
});

test('keeps a Code parameter edit available after an encrypted save fails', async ({ page }) => {
  const { envelope, sceneId, frameBehavior } = fixture();
  const id = randomUUID();
  authored(envelope).frameBehaviors = [
    {
      id,
      definitionId: frameBehavior.id,
      sceneId,
      frame: targetFrame,
      enabled: false,
      parameters: { cue: 'ready' },
    },
  ];
  await importProject(page, envelope);
  const cast = page.getByRole('region', { name: 'Cast panel', exact: true });
  await cast.getByText('Behaviors (2)', { exact: true }).click();
  const openCode = cast.getByRole('button', {
    name: `Open in Code · ${frameBehavior.name}`,
    exact: true,
  });
  await expect(openCode).toHaveAttribute('title', 'Open in Code');
  await expect(openCode.locator('svg[aria-hidden="true"]')).toBeVisible();
  await expect(openCode).toHaveText('');
  await openCode.press('Enter');
  const editor = page.getByRole('region', {
    name: `Frame Behaviors for ${sceneName} · Frame ${targetFrame}`,
    exact: true,
  });
  const instance = binding(editor, frameBehavior);
  const cue = instance.getByRole('textbox', { name: 'cue', exact: true });
  const original = await exportStudio(page);

  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await cue.fill('continue');
  await cue.press('Enter');
  await expect(editor.getByRole('alert')).toBeFocused();
  await expect(cue).toHaveValue('continue');
  expect(authored(await exportStudio(page))).toEqual(authored(original));

  await editor.getByRole('button', { name: 'Retry Behavior edit', exact: true }).press('Enter');
  await expect(cue).toBeEnabled();
  const saved = await exportStudio(page);
  expect(saved.graph.diagram.version).toBe(original.graph.diagram.version + 1);
  expect(authored(saved).frameBehaviors).toMatchObject([{ id, parameters: { cue: 'continue' } }]);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(authored(await exportStudio(page))).toEqual(authored(original));
});

test('keeps a span Behavior disabled or attached until its change is saved', async ({ page }) => {
  const { envelope, spriteId, spriteBehavior, spans } = fixture();
  const span = spans[1];
  const id = randomUUID();
  const originalBinding = {
    id,
    definitionId: spriteBehavior.id,
    spriteId,
    spanId: span.id,
    enabled: false,
    parameters: { amount: 25 },
  };
  authored(envelope).behaviorInstances = [originalBinding];
  await importProject(page, envelope);
  const cast = page.getByRole('region', { name: 'Cast panel', exact: true });
  await cast.getByText('Behaviors (2)', { exact: true }).click();
  await cast
    .getByRole('button', { name: `Open in Span Behaviors · ${spriteBehavior.name}` })
    .click();
  const editor = spanEditor(page, span);
  const instance = await expectOpenedBinding(editor, spriteBehavior);
  await editor.getByRole('button', { name: 'Review saved source', exact: true }).click();
  await editor.getByRole('button', { name: 'Allow saved source', exact: true }).click();
  const enabled = instance.getByRole('checkbox', { name: 'Enabled', exact: true });
  const retry = editor.getByRole('button', { name: 'Retry Behavior edit', exact: true });
  const original = await exportStudio(page);

  await injectStudioWriteFault(page, 'quota', 'diagrams');
  await enabled.click();
  await expect(retry).toBeVisible();
  await expect(enabled).not.toBeChecked();
  expect(await exportStudio(page)).toEqual(original);
  await retry.press('Enter');
  await expect(enabled).toBeChecked();
  const active = await exportStudio(page);
  expect(authored(active).behaviorInstances).toEqual([{ ...originalBinding, enabled: true }]);

  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await instance.getByRole('button', { name: 'Remove Behavior', exact: true }).click();
  await expect(retry).toBeVisible();
  await expect(enabled).toBeChecked();
  expect(await exportStudio(page)).toEqual(active);
  await retry.press('Enter');
  await expect(instance).toBeHidden();
  expect(authored(await exportStudio(page)).behaviorInstances).toEqual([]);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(authored(await exportStudio(page))).toEqual(authored(active));
});

test('preserves a newer parameter when another tab retries an older Behavior edit', async ({
  context,
  page,
}) => {
  const { envelope, spriteId, spriteBehavior, spans } = fixture();
  const span = spans[0];
  authored(envelope).behaviorInstances = [
    {
      id: randomUUID(),
      definitionId: spriteBehavior.id,
      spriteId,
      spanId: span.id,
      enabled: false,
      parameters: { amount: 41 },
    },
  ];
  const password = await importProject(page, envelope);
  async function openSpan(tab: Page) {
    const cast = tab.getByRole('region', { name: 'Cast panel', exact: true });
    await cast.getByText('Behaviors (2)', { exact: true }).click();
    await cast
      .getByRole('button', { name: `Open in Span Behaviors · ${spriteBehavior.name}` })
      .click();
    return binding(spanEditor(tab, span), spriteBehavior).getByRole('spinbutton', {
      name: 'amount',
    });
  }
  const local = await openSpan(page);
  const editor = spanEditor(page, span);
  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await local.fill('75');
  await local.press('Enter');
  const retry = editor.getByRole('button', { name: 'Retry Behavior edit', exact: true });
  await expect(retry).toBeVisible();
  const sibling = await context.newPage();
  try {
    await sibling.goto(page.url());
    await unlockStudioWorkspace(sibling, password);
    await changeParameter(await openSpan(sibling), '62');
    const saved = await exportStudio(sibling);
    await expect(local).toHaveValue('62');
    await retry.press('Enter');
    await expect(editor.getByRole('alert')).toContainText('The saved attachment changed.');
    expect(await exportStudio(sibling)).toEqual(saved);
    await editor.getByRole('button', { name: 'Discard Behavior edit', exact: true }).press('Enter');
    await expect(local).toHaveValue('62');
    await expect(local).toBeEnabled();
  } finally {
    await sibling.close();
  }
});
