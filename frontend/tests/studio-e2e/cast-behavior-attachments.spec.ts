import { randomUUID } from 'node:crypto';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { blankGraph } from '../../src/model/types';
import { emptyStudioProject, type StudioEnvelope } from '../../src/studio/document';
import { authored, exportStudio, openWorkspace } from './fixtures';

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
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'cast-behavior-attachments.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible();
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
}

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
  await target.getByRole('button', { name: 'New Behavior', exact: true }).click();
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
  const sprite = page.locator(`.studio-stage-sprite[data-sprite-id="${spriteId}"]`);
  const spriteEditor = page.getByRole('region', {
    name: `Sprite Behaviors for ${spriteName}`,
    exact: true,
  });

  await spriteAttach.dragTo(sprite);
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
  await spriteEnabled.check();
  await changeParameter(spriteBinding.getByRole('spinbutton', { name: 'amount' }), '41');

  await spriteAttach.dragTo(spanButton(page, late));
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
  const rulerBounds = (await ruler.boundingBox())!;
  await frameAttach.dragTo(ruler, {
    targetPosition: {
      x: (rulerBounds.width * (targetFrame + 0.5)) / frameCount,
      y: rulerBounds.height / 2,
    },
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
