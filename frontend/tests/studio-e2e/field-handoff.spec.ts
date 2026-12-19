import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { unzipSync } from 'fflate';
import { blankGraph } from '../../src/model/types';
import { emptyStudioProject, type StudioEnvelope } from '../../src/studio/document';
import { openWorkspace } from './fixtures';
import { button, openExport, review, servePackage } from './player-preview-fixtures';
import { approveScriptedStageSource } from './scripted-stage';

function handoffFixture() {
  const graph = blankGraph('Field handoff', 'freeform');
  const studio = emptyStudioProject();
  const sceneId = randomUUID();
  const castId = randomUUID();
  const first = randomUUID();
  const second = randomUUID();
  studio.stageFrame = { widthPx: 500, heightPx: 140, background: '#ffffff' };
  studio.scenes.push({ id: sceneId, name: 'Copy desk', frameCount: 300 });
  studio.cast.push({
    id: castId,
    name: 'Title',
    content: { kind: 'text', text: '', editable: true },
  });
  studio.channels.push(
    { id: first, sceneId, name: 'Headlines' },
    { id: second, sceneId, name: 'Notes' },
  );
  const place = (name: string, channelId: string, firstFrame: number, endFrame: number) => {
    const spriteId = randomUUID();
    studio.sprites.push({
      id: spriteId,
      name,
      castId,
      opacity: 1,
      transform: {
        xPx: channelId === first ? 20 : 270,
        yPx: 35,
        widthPx: 210,
        heightPx: 60,
        rotationRad: 0,
      },
    });
    studio.spans.push({ id: randomUUID(), spriteId, channelId, firstFrame, endFrame });
    return spriteId;
  };
  const draft = place('Draft', first, 0, 1);
  place('Successor', first, 4, 300);
  const notes = place('Notes', second, 0, 300);
  // Hold on the opening, the empty part of the channel and the replacement span.
  studio.cues = [0, 2, 4].map((frame) => ({
    id: randomUUID(),
    sceneId,
    frame,
    action: { kind: 'wait', signal: frame === 0 ? 'advance' : frame === 2 ? 'next' : 'finish' },
  }));
  const definition = {
    id: randomUUID(),
    name: 'Hold and release',
    version: 4,
    source: `on spriteKey
  if event.phase == "down" and event.key == "Enter" then
    if event.frame == 0 then
      set puppet of sprite to true
      set editable of sprite to false
      signal score "advance"
    end if
    if event.frame == 2 then
      signal score "next"
    end if
    if event.frame == 4 then
      puppetSprite 1, false
    end if
    stopEvent
  else
    pass
  end if
end`,
  };
  studio.behaviorInstances = [draft, notes].map((spriteId) => ({
    id: randomUUID(),
    spriteId,
    definitionId: definition.id,
    enabled: true,
    parameters: {},
  }));
  graph.diagram.settings.behaviors = { definitions: [definition], bindings: [] };
  graph.diagram.settings.studio = studio;
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  return { envelope, definition, spriteId: draft };
}

async function exerciseHandoff(page: Page, stage: Locator, controls: Locator) {
  const field = (name: string) => stage.getByRole('textbox', { name, exact: true });
  const frame = (n: number) => controls.getByText(`Live frame ${n}`, { exact: true });
  const draft = field('Draft');
  const successor = field('Successor');
  const notes = field('Notes');
  const locked = stage.getByText('First title', { exact: true });
  const expectPinned = async (n: number) => {
    await expect(frame(n)).toBeVisible();
    await expect(locked).toBeVisible();
    await expect(draft).toHaveCount(0);
    await expect(successor).toHaveCount(0);
    await expect(notes).toBeEditable();
  };
  await button(controls, 'Play').click();
  await expect(frame(0)).toBeVisible();
  await expect(draft).toBeEditable();
  await expect(successor).toHaveCount(0);
  await draft.click();
  await page.keyboard.type('First title');
  await expect(draft).toHaveValue('First title');
  await draft.press('Enter');
  await expectPinned(2);
  await notes.click();
  await page.keyboard.type('Keep');
  await expect(notes).toHaveValue('Keep');
  await notes.press('Enter');
  await expectPinned(4);
  await expect(notes).toHaveValue('Keep');
  await notes.press('Enter');
  await expect(successor).toBeEditable();
  await expect(frame(4)).toBeVisible();
  await expect(locked).toHaveCount(0);
  await expect(draft).toHaveCount(0);
  await expect(successor).toHaveValue('');
  await successor.click();
  await page.keyboard.type('Second title');
  await expect(successor).toHaveValue('Second title');
  await expect(notes).toHaveValue('Keep');
  await expect(notes).toBeEditable();
  await button(controls, 'Pause').click();
  await button(controls, 'Verify replay').click();
  await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
  await button(controls, 'Reset').click();
  await button(controls, 'Play').click();
  await expect(frame(0)).toBeVisible();
  await expect(draft).toBeEditable();
  await expect(draft).toHaveValue('');
  await expect(notes).toHaveValue('');
  await expect(successor).toHaveCount(0);
  await button(controls, 'Pause').click();
}

test('a locked field holds its Score channel across a gap and yields to the live span in Studio and offline Player', async ({
  page,
  browser,
}) => {
  test.setTimeout(110_000);
  const fixture = handoffFixture();
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'field-handoff.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(fixture.envelope)),
  });
  await expect(
    page.getByRole('heading', { name: 'Field handoff', level: 1, exact: true }),
  ).toBeVisible();
  await approveScriptedStageSource(page, fixture, 'Draft');
  const stage = page.locator('.studio-dock-stage');
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  await button(stage, 'Preview Stage').click();
  await exerciseHandoff(page, stage, controls);
  await button(controls, 'Stop run').click();

  const dialog = await openExport(page);
  await review(dialog);
  const pending = page.waitForEvent('download');
  await button(dialog, 'Download Player package').click();
  const archive = await pending;
  const buffer = await readFile(await archive.path());
  const hosting = await servePackage(unzipSync(buffer), false);
  const viewer = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const offline = await viewer.newPage();
    await offline.goto(hosting.url);
    const open = offline.getByLabel('Open Player package', { exact: true });
    await expect(open).toBeEnabled();
    // Block and audit network requests while allowing the Player's local Blob URLs.
    const requests: string[] = [];
    await viewer.route(/^https?:/, (route) => {
      requests.push(route.request().url());
      return route.abort();
    });
    await open.setInputFiles({
      name: archive.suggestedFilename(),
      mimeType: 'application/zip',
      buffer,
    });
    const player = offline.getByRole('region', { name: 'Studio Player', exact: true });
    const sources = player.getByRole('region', { name: 'Behavior sources', exact: true });
    const { name, source } = fixture.definition;
    await sources.getByText(`${name} · v4`, { exact: true }).click();
    await expect(sources.getByLabel(`Source for ${name}`, { exact: true })).toHaveJSProperty(
      'textContent',
      source,
    );
    await button(sources, `Allow ${name}`).click();
    await exerciseHandoff(
      offline,
      player.getByRole('region', { name: 'Stage', exact: true }),
      player,
    );
    expect(requests).toEqual([]);
  } finally {
    await viewer.close();
    await hosting.close();
  }
});
