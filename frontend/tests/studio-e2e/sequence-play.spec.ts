import { randomUUID } from 'node:crypto';
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { blankGraph } from '../../src/model/types';
import { emptyStudioProject, type StudioEnvelope } from '../../src/studio/document';
import { openWorkspace } from './fixtures';
import { offlinePackage } from './offline-playback';
import { button } from './player-preview-fixtures';

test.use({ viewport: { width: 1660, height: 1080 }, actionTimeout: 10_000 });

type SequenceMode = 'nested' | 'sequential';

function fieldNotes(mode: SequenceMode) {
  const graph = blankGraph('Field notes', 'freeform');
  const studio = emptyStudioProject();
  studio.stageFrame = { widthPx: 420, heightPx: 240, background: '#f7f6ec' };
  const [map, help, glossary] = ['Map', 'Help', 'Glossary'].map((name) => ({
    id: randomUUID(),
    name,
    frameCount: 900,
  }));
  studio.scenes.push(map, help, glossary);
  const helpMarker = { id: randomUUID(), sceneId: help.id, frame: 13, name: 'Help' };
  const glossaryMarker = { id: randomUUID(), sceneId: glossary.id, frame: 21, name: 'Glossary' };
  studio.markers = [helpMarker, glossaryMarker];
  studio.cues = [
    { sceneId: map.id, frame: 7 },
    { sceneId: help.id, frame: 14 },
    { sceneId: glossary.id, frame: 21 },
  ].map((position) => ({
    id: randomUUID(),
    ...position,
    action: { kind: 'wait', signal: 'finish' },
  }));

  // No native marker actions. Each button exists for its single waiting frame.
  function place(name: string, sceneId: string, frame: number, yPx = 55) {
    const spriteId = randomUUID();
    const channelId = randomUUID();
    const castId = randomUUID();
    studio.cast.push({ id: castId, name, content: { kind: 'button', text: name } });
    studio.sprites.push({
      id: spriteId,
      castId,
      name,
      opacity: 1,
      transform: { xPx: 100, yPx, widthPx: 220, heightPx: 55, rotationRad: 0 },
    });
    studio.channels.push({ id: channelId, sceneId, name });
    studio.spans.push({
      id: randomUUID(),
      spriteId,
      channelId,
      firstFrame: frame,
      endFrame: frame + 1,
    });
    return spriteId;
  }
  const parameters: Record<string, string> =
    mode === 'nested'
      ? { target: helpMarker.id }
      : { target1: helpMarker.id, target2: glossaryMarker.id };
  const open = {
    id: randomUUID(),
    name: 'Open sequence',
    version: 4,
    source:
      mode === 'nested'
        ? 'parameter target as text\non spriteActivated\n  play marker target\nend'
        : `parameter target1 as text
parameter target2 as text
on spriteActivated
  local stampLeft as number = event.frame + 16
  play marker target1
  draw rectangle "Help read" at stampLeft, 16 size 48, 24 color "#126751"
  play marker target2
  draw rectangle "Glossary read" at stampLeft + 320, 16 size 48, 24 color "#db740a"
end`,
  };
  const done = {
    id: randomUUID(),
    name: 'Return to caller',
    version: 4,
    source: 'on spriteActivated\n  play done\nend',
  };
  studio.behaviorInstances = [
    {
      id: randomUUID(),
      spriteId: place('Open help', map.id, 7),
      definitionId: open.id,
      enabled: true,
      parameters,
    },
    ...[
      place('Go back', map.id, 7, 135),
      place('Close help', help.id, 14),
      place('Close glossary', glossary.id, 21),
    ].map((spriteId) => ({
      id: randomUUID(),
      spriteId,
      definitionId: done.id,
      enabled: true,
      parameters: {},
    })),
  ];
  const definitions = [open];
  if (mode === 'nested') {
    const nested = {
      id: randomUUID(),
      name: 'Nested sequence',
      version: 4,
      source: 'parameter target as text\non frameEntered\n  play marker target\nend',
    };
    studio.frameBehaviors = [
      {
        id: randomUUID(),
        sceneId: help.id,
        frame: helpMarker.frame,
        definitionId: nested.id,
        enabled: true,
        parameters: { target: glossaryMarker.id },
      },
    ];
    definitions.push(nested);
  }
  definitions.push(done);
  graph.diagram.settings.behaviors = { definitions, bindings: [] };
  graph.diagram.settings.studio = studio;
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  return { envelope, definitions };
}

async function reviewScripts(
  page: Page,
  definitions: ReturnType<typeof fieldNotes>['definitions'],
) {
  const cast = page.getByRole('region', { name: 'Cast panel', exact: true });
  for (const { name, source } of definitions) {
    if (!(await cast.getByRole('list', { name: 'Behavior definitions' }).isVisible()))
      await cast.getByText(`Behaviors (${definitions.length})`, { exact: true }).click();
    const panel = source.includes('on frameEntered') ? 'Code' : 'Inspector';
    await button(cast, `Open in ${panel} · ${name}`).click();
    const editor = page.getByRole('region', { name: panel + ' panel', exact: true });
    await button(editor, 'Review saved source').click();
    const review = editor.getByRole('group', { name: 'Review ' + name, exact: true });
    expect(await review.locator('code').textContent()).toBe(source);
    await button(review, 'Allow saved source').click();
    await expect(button(editor, 'Revoke execution trust')).toBeVisible();
    if (panel === 'Code') await button(editor, 'Close Code panel').click();
  }
}

function sequenceChecks(stage: Locator, controls: Locator, liveScene?: Locator) {
  async function at(scene: string, frame: number, label: string, depth = 0) {
    await expect(
      controls.getByText(new RegExp(`^Live frame ${frame}(?: · ${scene})?$`)),
    ).toBeVisible();
    if (liveScene) await expect(liveScene).toHaveText(scene);
    const level = controls.getByText(/^Sequence depth /);
    if (depth) {
      await expect(level).toHaveText(`Sequence depth ${depth}`);
      await expect(level).toBeVisible();
    } else await expect(level).toHaveCount(0);
    await expect(button(stage, label)).toBeEnabled();
  }
  async function pauseAndVerify() {
    await button(controls, 'Pause').click();
    await button(controls, 'Verify replay').click();
    await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
  }
  return { at, pauseAndVerify };
}

async function playNested(stage: Locator, controls: Locator, liveScene?: Locator) {
  const { at, pauseAndVerify } = sequenceChecks(stage, controls, liveScene);
  await button(controls, 'Play').click();
  await at('Map', 7, 'Open help');
  await button(stage, 'Open help').click();
  await at('Glossary', 21, 'Close glossary', 2);
  await pauseAndVerify();
  await button(controls, 'Play').click();
  await button(stage, 'Close glossary').press('Enter');
  // Resume one frame after the frame script and exactly at the calling sprite.
  await at('Help', 14, 'Close help', 1);
  await button(stage, 'Close help').click();
  await at('Map', 7, 'Open help');
  await pauseAndVerify();

  // Reset inside the nested sequence. A stray return must not reopen Help.
  await button(controls, 'Play').click();
  await button(stage, 'Open help').click();
  await at('Glossary', 21, 'Close glossary', 2);
  await button(controls, 'Pause').click();
  await button(controls, 'Reset').click();
  await button(controls, 'Play').click();
  await at('Map', 7, 'Go back');
  await button(stage, 'Go back').click();
  await pauseAndVerify();
  await button(controls, 'Play').click();
  await at('Map', 7, 'Open help');
  await button(stage, 'Open help').press('Enter');
  await at('Glossary', 21, 'Close glossary', 2);
  await button(controls, 'Pause').click();
}

async function playSequential(stage: Locator, controls: Locator, liveScene?: Locator) {
  const { at, pauseAndVerify } = sequenceChecks(stage, controls, liveScene);
  const stamps = stage.locator('[data-drawing]');
  const help = stage.locator('[data-drawing="Help read"]');
  const glossary = stage.locator('[data-drawing="Glossary read"]');

  async function openBoth() {
    await button(controls, 'Play').click();
    await at('Map', 7, 'Open help');
    await expect(stamps).toHaveCount(0);
    await button(stage, 'Open help').click();
    await at('Help', 14, 'Close help', 1);
    await expect(stamps).toHaveCount(0);
    await button(stage, 'Close help').click();
    await at('Glossary', 21, 'Close glossary', 1);
    // Both positions depend on the local saved at the original Map frame (7 + 16).
    await expect(help).toHaveAttribute('x', '23');
    await expect(help).toBeVisible();
    await expect(glossary).toHaveCount(0);
  }

  await openBoth();
  await pauseAndVerify();
  await expect(help).toBeVisible();
  await expect(glossary).toHaveCount(0);
  await button(controls, 'Play').click();
  await button(stage, 'Close glossary').press('Enter');
  await at('Map', 7, 'Open help');
  await expect(help).toBeVisible();
  await expect(glossary).toHaveAttribute('x', '343');
  await expect(glossary).toBeVisible();
  await pauseAndVerify();

  // Reset clears the stamps and discards a pending continuation.
  await button(controls, 'Reset').click();
  await openBoth();
  await button(controls, 'Pause').click();
  await button(controls, 'Reset').click();
  await button(controls, 'Play').click();
  await at('Map', 7, 'Go back');
  await button(stage, 'Go back').click();
  await pauseAndVerify();
  await expect(stamps).toHaveCount(0);
}

async function runFieldNotes(page: Page, browser: Browser, mode: SequenceMode) {
  test.setTimeout(110_000);
  const exercise = mode === 'nested' ? playNested : playSequential;
  const { envelope, definitions } = fieldNotes(mode);
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'field-notes.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(
    page.getByRole('heading', { name: 'Field notes', level: 1, exact: true }),
  ).toBeVisible();
  await reviewScripts(page, definitions);
  const stage = page.locator('.studio-dock-stage');
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  await button(stage, 'Preview Stage').click();
  await exercise(stage, controls);
  await button(controls, 'Stop run').click();
  await offlinePackage(page, browser, async (player) => {
    const sources = player.getByRole('region', { name: 'Behavior sources', exact: true });
    for (const { name, version, source } of definitions) {
      await sources.getByText(`${name} · v${version}`, { exact: true }).click();
      await expect(sources.getByLabel('Source for ' + name, { exact: true })).toHaveJSProperty(
        'textContent',
        source,
      );
      await button(sources, 'Allow ' + name).click();
    }
    await exercise(
      player.getByRole('region', { name: 'Stage', exact: true }),
      player,
      player.getByLabel('Live scene', { exact: true }),
    );
  });
}

test('nested play returns the frame and sprite callers in order in Studio and the offline Player', async ({
  page,
  browser,
}) => {
  await runFieldNotes(page, browser, 'nested');
});

test('a sprite draws only after each sequential play returns in Studio and the offline Player', async ({
  page,
  browser,
}) => {
  await runFieldNotes(page, browser, 'sequential');
});
