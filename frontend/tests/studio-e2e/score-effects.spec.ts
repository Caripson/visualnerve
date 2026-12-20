import { expect, test, type Page, type Locator } from '@playwright/test';
import type { StudioEnvelope } from '../../src/studio/document';
import { interactiveExample } from '../../src/studio/interactive-example';
import {
  authored,
  exportFrame,
  exportStudio,
  openWorkspace,
  unlockStudioWorkspace,
} from './fixtures';
import { button } from './player-preview-fixtures';
import { offlinePackage } from './offline-playback';
import { mediaTransport } from './media-transport-fixtures';
import { scoreEffectsMovie } from './score-effects-movie';

test.use({ viewport: { width: 1660, height: 1200 }, actionTimeout: 10000 });
async function open(page: Page, movie: StudioEnvelope) {
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'movie.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(movie)),
  });
  await expect(
    page.getByRole('heading', { name: movie.graph.diagram.name, level: 1, exact: true }),
  ).toBeVisible();
}
const lane = (page: Page, name: string) =>
  button(page.getByRole('region', { name: 'Score', exact: true }), name + ' playback');

test('switches Score effects independently from hiding lanes and preserves the controls through reload', async ({
  page,
}) => {
  const password = await openWorkspace(page);
  const { studio, graph, block } = interactiveExample('Light switch', 'Intro', {
    widthPx: 320,
    heightPx: 180,
    background: '#274952',
  });
  block('Light', '#FFA400', 20, 20, 280, 140);
  const sceneId = studio.scenes[0].id;
  studio.tempoPoints = [{ id: crypto.randomUUID(), sceneId, frame: 0, rate: 2 }];
  studio.transitionPoints = [
    { id: crypto.randomUUID(), sceneId, frame: 0, durationFrames: 15, kind: 'fadeIn' },
  ];
  graph.diagram.settings.studio = studio;
  await open(page, { format: 'visual-nerve-studio', formatVersion: 1, graph });
  const switches = ['Cues', 'Frame code', 'Tempo', 'Palette', 'Transitions', 'Audio'];
  const assertOn = async (...names: string[]) => {
    for (const name of switches)
      await expect(lane(page, name)).toHaveAttribute('aria-pressed', String(names.includes(name)));
  };
  await assertOn(...switches);
  const score = page.getByRole('region', { name: 'Score', exact: true });
  const collapse = score.getByRole('button', { name: /^Channels · (Hide|Show) Effects Lanes$/ });
  await collapse.click();
  await expect(lane(page, 'Tempo')).toHaveCount(0);
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  await button(controls, 'Play').click();
  await expect(controls.getByText('Waiting for finish', { exact: true })).toBeVisible();
  await button(controls, 'Stop run').click();
  await collapse.click();
  await assertOn(...switches);
  const before = authored(await exportStudio(page));
  await lane(page, 'Tempo').click({ modifiers: ['Alt'] });
  await assertOn('Tempo');
  await button(page, 'Undo').click();
  await assertOn(...switches);
  await button(page, 'Redo').click();
  await assertOn('Tempo');
  await lane(page, 'Transitions').press('Alt+Enter');
  await assertOn('Tempo', 'Cues', 'Frame code', 'Palette', 'Audio');
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  await page.reload();
  await unlockStudioWorkspace(page, password);
  await assertOn('Tempo', 'Cues', 'Frame code', 'Palette', 'Audio');
  expect(authored(await exportStudio(page))).toEqual({
    ...before,
    disabledScoreEffects: ['transition'],
  });
  async function atOpening() {
    await button(controls, 'Play').click();
    await expect(controls.getByText('Waiting for finish', { exact: true })).toBeVisible();
    await button(controls, 'Pause').click();
    const svg = (await exportFrame(page, 'svg')).toString('utf8');
    await button(controls, 'Stop run').click();
    return svg;
  }
  expect(await atOpening()).not.toContain('<g opacity="0">');
  await lane(page, 'Transitions').click();
  await assertOn(...switches);
  expect(await atOpening()).toContain('<g opacity="0">');
  expect(authored(await exportStudio(page))).toEqual(before);
});

test('plays three scenes with a shared Cast original and compares muted effects in the standalone Player', async ({
  page,
  browser,
}) => {
  test.setTimeout(155000);
  await openWorkspace(page);
  const { envelope } = await mediaTransport(page);
  const movie = scoreEffectsMovie(authored(envelope).mediaAssets!);
  await open(page, movie);
  const original = authored(await exportStudio(page));
  const cast = page.getByRole('region', { name: 'Cast panel', exact: true });
  const scripts = movie.graph.diagram.settings.behaviors!.definitions;
  for (const { name, source } of scripts) {
    if (!(await cast.getByRole('list', { name: 'Behavior definitions' }).isVisible()))
      await cast.getByText('Behaviors (3)', { exact: true }).click();
    const scope = name === 'Filmreglage' ? 'Inspector' : 'Code';
    await button(cast, 'Open in ' + scope + ' · ' + name).click();
    const editor = page.getByRole('region', { name: scope + ' panel', exact: true });
    await button(editor, 'Review saved source').click();
    const review = editor.getByRole('group', { name: 'Review ' + name, exact: true });
    expect(await review.locator('code').textContent()).toBe(source);
    await button(review, 'Allow saved source').click();
    await button(editor, 'Revoke execution trust').waitFor();
    if (scope === 'Code') await button(editor, 'Close Code panel').click();
  }
  const dock = page.locator('.studio-dock-stage');
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  async function play(stage: Locator, transport: Locator, muted: boolean) {
    const sound = stage.page().locator('audio[hidden]:not([data-sound-channel])');
    await button(transport, 'Play').click();
    await expect(stage.locator('[data-drawing="Linje"]')).toHaveCount(1);
    const dot = stage.locator('[data-drawing="Här"]');
    await expect(dot).toHaveCount(muted ? 0 : 1);
    await button(stage, 'Se rutten').click();
    await expect(button(stage, 'Visa filmen')).toBeVisible();
    if (muted) await expect(sound).toHaveCount(0);
    else {
      await expect(sound).toHaveJSProperty('paused', false);
      await expect(sound).toHaveJSProperty('playbackRate', 1.25);
    }
    await expect(button(stage, 'Paus')).toBeVisible();
    await expect(sound).toHaveCount(0);
    const film = stage.locator('video');
    await expect
      .poll(() => film.evaluate((v: HTMLVideoElement) => v.currentTime))
      .toBeGreaterThan(0.35);
    await button(stage, 'Paus').click();
    await expect(film).toHaveJSProperty('paused', true);
    const music = stage.page().locator('audio[data-sound-channel="1"]');
    await expect(music).toHaveJSProperty('paused', true);
    await button(stage, 'Till start').click();
    await expect(music).toHaveJSProperty('paused', false);
    await button(stage, 'Till kajen').click();
    await expect(button(stage, 'Se rutten')).toBeVisible();
    await expect(music).toHaveCount(0);
    await button(transport, 'Pause').click();
    await button(transport, 'Verify replay').click();
    await expect(transport.getByText(/^Replay verified at /)).toBeVisible();
  }
  for (const muted of [false, true]) {
    if (muted) {
      await lane(page, 'Cues').click({ modifiers: ['Alt'] });
      await expect(lane(page, 'Audio')).toHaveAttribute('aria-pressed', 'false');
      expect(authored(await exportStudio(page))).toEqual({
        ...original,
        disabledScoreEffects: ['frameCode', 'tempo', 'palette', 'transition', 'audio'],
      });
    }
    if ((await button(dock, 'Preview Stage').getAttribute('aria-pressed')) === 'false')
      await button(dock, 'Preview Stage').click();
    await play(dock, controls, muted);
    await button(controls, 'Stop run').click();
    await offlinePackage(page, browser, async (player) => {
      const sources = player.getByRole('region', { name: 'Behavior sources', exact: true });
      for (const { name } of scripts) {
        const source = sources.getByText(name + ' · v4', { exact: true });
        if (muted && name === 'Etapp') {
          await expect(source).toHaveCount(0);
          continue;
        }
        await source.click();
        await button(sources, 'Allow ' + name).click();
      }
      await play(player.getByRole('region', { name: 'Stage', exact: true }), player, muted);
    });
  }
});
