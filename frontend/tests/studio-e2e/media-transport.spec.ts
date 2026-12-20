import { sample } from './frame-pixels';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { authored, exportStudio, openWorkspace } from './fixtures';
import {
  ferryCues,
  ferrySignalSource,
  ferrySignalWav,
  mediaTransport,
} from './media-transport-fixtures';
import { offlinePackage } from './offline-playback';
import { button, windowMenu } from './player-preview-fixtures';

test.use({ viewport: { width: 1660, height: 1080 }, actionTimeout: 10_000 });

// Read the actual decoded frame. Only the ferry's painted hull is orange on this row.
async function hullCenter(video: Locator) {
  return video.evaluate((film: HTMLVideoElement) => {
    if (film.seeking || film.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return -1;
    const canvas = document.createElement('canvas');
    canvas.width = film.videoWidth;
    canvas.height = 1;
    const paint = canvas.getContext('2d')!;
    paint.drawImage(film, 0, -183);
    const row = paint.getImageData(0, 0, canvas.width, 1).data;
    const hull = [];
    for (let x = 0; x < canvas.width; x++) {
      if (row[x * 4] > 190 && row[x * 4 + 1] < 115 && row[x * 4 + 2] < 80) hull.push(x);
    }
    return hull.length >= 100 ? (hull[0] + hull[hull.length - 1]) / 2 : -1;
  });
}

const time = (media: Locator) => media.evaluate((element: HTMLMediaElement) => element.currentTime);

async function exercise(stage: Locator, controls: Locator) {
  const page = stage.page();
  const film = stage.locator('video');
  const theme = page.locator('audio[data-sound-channel="1"]');
  const click = page.locator('audio[data-sound-channel="2"]');
  const clicks = await page.evaluateHandle(() => {
    let count = 0;
    document.addEventListener(
      'playing',
      ({ target }) => {
        if (target instanceof HTMLAudioElement && target.dataset.soundChannel === '2') count++;
      },
      true,
    );
    return () => count;
  });
  async function press(label: string) {
    const before = await clicks.evaluate((read) => read());
    await button(stage, label).click();
    await expect.poll(() => clicks.evaluate((read) => read())).toBeGreaterThan(before);
    await expect(click).toHaveJSProperty('duration', 0.15);
    await expect(click).toHaveJSProperty('paused', true);
    await expect.poll(() => time(click)).toBeCloseTo(0.15, 2);
  }
  async function position(seconds: number, x: number) {
    await expect(film).toHaveJSProperty('paused', true);
    await expect.poll(() => time(film)).toBeCloseTo(seconds, 1);
    // Allow a single frame of decoder rounding at a boundary.
    await expect.poll(async () => Math.abs((await hullCenter(film)) - x)).toBeLessThan(9);
  }
  const held = controls.getByText(/Score held$/);
  await button(controls, 'Play').click();
  await expect(held).toBeVisible();
  for (const media of [film, theme]) {
    await expect(media).toHaveJSProperty('paused', false);
    await expect.poll(() => time(media)).toBeGreaterThan(0.4);
  }
  await expect(theme).toHaveJSProperty('muted', false);
  await expect.poll(() => hullCenter(film)).toBeGreaterThan(100);

  // A 150 ms click can expire during the first native load. Capture the
  // ready original before the gesture and verify the same decoder plays it.
  const prepared = await page.evaluateHandle(() => {
    const sound = Array.from(document.querySelectorAll('audio')).find(
      (a) => a.duration === 0.15 && a.paused && a.readyState >= 2,
    );
    return { sound, source: sound?.currentSrc };
  });
  await press('Paus');
  expect(
    await click.evaluate(
      (audio: HTMLAudioElement, before) =>
        audio === before.sound && !!before.source && audio.currentSrc === before.source,
      prepared,
    ),
  ).toBe(true);
  await prepared.dispose();
  await expect(film).toHaveJSProperty('paused', true);
  await expect(theme).toHaveJSProperty('paused', true);
  const stoppedFilm = await time(film);
  const stoppedTheme = await time(theme);
  const stoppedHull = await hullCenter(film);
  await press('24 fps');
  await expect(controls.getByText('Script tempo 24 fps', { exact: true })).toBeVisible();
  expect(await time(film)).toBeCloseTo(stoppedFilm, 2);
  expect(await time(theme)).toBeCloseTo(stoppedTheme, 2);
  expect(await hullCenter(film)).toBe(stoppedHull);

  await press('Spela');
  await expect.poll(() => time(film)).toBeGreaterThan(stoppedFilm + 0.2);
  await expect.poll(() => time(theme)).toBeGreaterThan(stoppedTheme + 0.2);
  await expect.poll(() => hullCenter(film)).toBeGreaterThan(stoppedHull + 5);
  await press('Till start');
  await position(0, 81);
  await expect(theme).toHaveJSProperty('paused', true);
  await expect.poll(() => time(theme)).toBeCloseTo(0, 2);

  // The seek is in 60ths of a second even after changing the Score tempo.
  await press('Bild 3 s');
  await position(3, 291);
  expect(await time(theme)).toBe(0);
  await press('Spela');
  await expect.poll(() => time(theme)).toBeGreaterThan(0.1);
  await expect.poll(() => time(film)).toBeGreaterThan(3.1);
  await position(6, 497);
  await expect(theme).toHaveJSProperty('paused', true);
  await expect.poll(() => time(theme)).toBeCloseTo(6, 1);
  await expect(held).toBeVisible();
  await expect(controls.getByText('Live frame 0', { exact: true })).toBeVisible();

  // Two one-second excerpts of the same WAV run back-to-back while
  // the video crosses the middle of the screen and stops at three seconds.
  await press('1–3 s');
  await expect(film).toHaveJSProperty('paused', false);
  await expect(theme).toHaveJSProperty('paused', false);
  expect(await time(film)).toBeGreaterThanOrEqual(1);
  expect(await time(theme)).toBeGreaterThanOrEqual(3);
  const original = await theme.getAttribute('src');
  await expect.poll(() => time(theme), { intervals: [50] }).toBeLessThan(1.45);
  expect(await time(theme)).toBeGreaterThanOrEqual(0.5);
  await expect(theme).toHaveJSProperty('paused', false);
  await expect(theme).toHaveAttribute('src', original!);
  await position(3, 291);
  await expect(theme).toHaveJSProperty('paused', true);
  await expect.poll(() => time(theme)).toBeCloseTo(1.5, 2);
  await expect(held).toBeVisible();
  await press('1–3 s');
  expect(await time(film)).toBeLessThan(2);
  await press('Paus');
  expect(await time(theme)).toBeGreaterThan(3);
  await press('Till start');
  await position(0, 81);
  await expect.poll(() => time(theme)).toBeCloseTo(0, 2);
  await press('Spela');
  await expect.poll(() => time(theme)).toBeGreaterThan(0.5);
  await button(stage, 'Om filmen').click();
  await expect(button(stage, 'Visa filmen')).toBeVisible();
  await expect(film).toHaveCount(0);
  await expect(theme).toHaveCount(0);
  await expect(click).toHaveCount(0);
  await button(stage, 'Visa filmen').click();
  await expect(theme).toHaveCount(1);
  await expect.poll(() => time(theme)).toBeGreaterThan(0.2);
  await expect.poll(() => time(film)).toBeGreaterThan(0.2);
  await expect(click).toHaveCount(0);
  await press('Paus');
  await expect(theme).toHaveJSProperty('paused', true);
  await expect(film).toHaveJSProperty('paused', true);
  await press('Till start');
  await position(0, 81);
  await expect.poll(() => time(theme)).toBeCloseTo(0, 2);
}

async function crossSound(stage: Locator, controls: Locator, signals = false) {
  const page = stage.page();
  await button(controls, 'Play').click();
  const caption = (text: string) =>
    expect(stage.getByText(text, { exact: true }).first()).toBeVisible();
  await caption('Snart går sista färjan.');
  await expect(page.locator('audio[data-sound-channel="1"]')).toHaveJSProperty('paused', false);
  if (signals) {
    await caption('Avgång om 2 s');
    await caption('Stänger landgången.');
  }
  await caption('Vi lämnar kajen.');
  await expect(page.locator('audio[data-sound-channel="1"]')).toHaveCount(0);
  const theme = page.locator('audio[data-sound-channel="2"]');
  await expect(theme).toHaveJSProperty('paused', false);
  await caption('Solen står lågt över sundet.');
  const video = stage.locator('video');
  await expect.poll(() => time(video)).toBeGreaterThan(1.7);
  expect(Math.abs((await time(video)) - (await time(theme)))).toBeLessThan(0.35);
  await caption('Fyren visar vägen hem.');
  await expect.poll(() => hullCenter(video)).toBeGreaterThan(350);
  await caption('Välkommen i land.');
  await expect(theme).toHaveCount(0);
  await expect(stage.locator('video')).toHaveJSProperty('paused', true);
  await expect.poll(() => time(stage.locator('video'))).toBeCloseTo(355 / 60, 1);
  if (signals) {
    await button(controls, 'Pause').click();
    await button(controls, 'Verify replay').click();
    await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
  }
}

const ferrySignals = (page: Page) => ferryCues(page, 'signal');

async function importSignals(page: Page, cast: Locator) {
  const file = ferrySignalWav();
  await cast.getByLabel('Import audio or video to Cast', { exact: true }).setInputFiles(file);
  await expect(cast.getByText('Imported 3 WAV cue points.', { exact: true })).toBeVisible();
  const preview = cast.getByText('Preview media', { exact: true });
  await preview.click();
  const audio = cast.locator('audio[aria-label="Cast audio preview"]');
  await expect(audio).toHaveJSProperty('duration', 6);
  const cues = cast.getByRole('group', { name: 'Media cue points' });
  for (const [index, title] of ['Avgång', 'Cue 2', 'Avgång'].entries()) {
    const seek = button(cues, 'Go to cue ' + (index + 1));
    await expect(seek).toContainText(title);
    await seek.click();
    await expect.poll(() => time(audio)).toBeCloseTo(index + 1, 2);
  }
  await preview.click();
  const project = authored(await exportStudio(page));
  const original = file.buffer.toString('base64');
  const asset = project.mediaAssets!.find((item) => item.data === original);
  expect(asset).toBeDefined();
  expect(project.cast.find(({ name }) => name === file.name)?.content).toEqual({
    kind: 'media',
    assetId: asset!.id,
    cuePoints: [
      { name: 'Avgång', timeMs: 1000 },
      { name: '', timeMs: 2000 },
      { name: 'Avgång', timeMs: 3000 },
    ],
  });
}

// By the time the ferry arrives, both sound channels have been released.
// The trial must use the original handler's channel position, not the live one.
async function retryDeparture(page: Page) {
  await windowMenu(page).click();
  await button(page, 'Open Behavior diagnostics').click();
  const panel = page.getByRole('region', { name: 'Behavior diagnostics panel', exact: true });
  const cue = panel
    .locator('[data-event="cuePassed"][data-outcome="handled"]')
    .filter({ hasText: 'Sound 1 at handler entry · 3000 ms' });
  await expect(cue).toContainText('Cue 3 · Avgång');
  await button(cue, 'Use event in trial').click();
  await button(panel, 'Run isolated trial').click();
  const result = panel.getByRole('region', { name: 'Trial result', exact: true });
  await expect(result).toContainText('"signal": "depart"');
  await button(panel, 'Close Behavior diagnostics panel').click();
}

for (const [title, fixture, exerciseFilm] of [
  [
    'movie and sprite scripts operate native video and sound channels in Studio and the offline Player',
    mediaTransport,
    exercise,
  ],
  [
    'sound and video cue points release the Score and change captions in Studio and the offline Player',
    ferryCues,
    crossSound,
  ],
  [
    'imports embedded WAV cues and reads them in a movie script in Studio and the offline Player',
    ferrySignals,
    (stage: Locator, controls: Locator) => crossSound(stage, controls, true),
  ],
] as const)
  test(title, async ({ page, browser }) => {
    test.setTimeout(120_000);
    await openWorkspace(page);
    const { envelope, definitions } = await fixture(page);
    await page.getByLabel('Import file', { exact: true }).setInputFiles({
      name: 'media.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(envelope)),
    });
    await expect(
      page.getByRole('heading', { name: envelope.graph.diagram.name, level: 1, exact: true }),
    ).toBeVisible();
    if (fixture === ferryCues) {
      const stopped = page.locator('.studio-dock-stage');
      const scene = page
        .getByRole('region', { name: 'Score panel', exact: true })
        .getByRole('combobox', { name: 'Scene to edit', exact: true });
      const departure = stopped.getByText('Snart går sista färjan.', { exact: true });
      const arrival = stopped.getByText('Välkommen i land.', { exact: true });
      await expect(departure).toBeVisible();
      await expect(arrival).toHaveCount(0);
      await scene.selectOption({ label: 'Framme' });
      await expect(arrival).toBeVisible();
      await expect(departure).toHaveCount(0);
      await scene.selectOption({ label: 'Vid kajen' });
      await expect(departure).toBeVisible();
    }
    const cast = page.getByRole('region', { name: 'Cast panel', exact: true });
    if (fixture === ferrySignals) {
      await importSignals(page, cast);
      definitions[0].source = ferrySignalSource;
    }
    for (const { name, source } of definitions) {
      if (!(await cast.getByRole('list', { name: 'Behavior definitions' }).isVisible()))
        await cast.getByText('Behaviors (' + definitions.length + ')', { exact: true }).click();
      const panel = source.includes('on spriteEntered') ? 'Inspector' : 'Code';
      await button(cast, `Open in ${panel} · ${name}`).click();
      const editor = page.getByRole('region', { name: panel + ' panel', exact: true });
      if (source === ferrySignalSource) {
        await button(editor, 'Edit source').click();
        const form = editor.getByRole('form', { name: 'Edit Studio Behavior source' });
        await form.getByRole('textbox', { name: 'Visual Nerve Script · v4' }).fill(source);
        await button(form, 'Save source').click();
        await expect(form).toBeHidden();
      }
      await button(editor, 'Review saved source').click();
      const review = editor.getByRole('group', { name: 'Review ' + name, exact: true });
      expect(await review.locator('code').textContent()).toBe(source);
      await button(review, 'Allow saved source').click();
      await expect(button(editor, 'Revoke execution trust')).toBeVisible();
      if (panel === 'Code') await button(editor, 'Close Code panel').click();
    }
    const stage = page.locator('.studio-dock-stage');
    const controls = page.getByRole('region', { name: 'Score controls', exact: true });
    await button(stage, 'Preview Stage').click();
    await exerciseFilm(stage, controls);
    if (fixture === ferrySignals) await retryDeparture(page);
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
      await exerciseFilm(player.getByRole('region', { name: 'Stage', exact: true }), player);
    });
  });

test('waits for Score audio and video from Tempo without scripts in Studio and the offline Player', async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  await openWorkspace(page);
  const { envelope } = await ferryCues(page, 'score');
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'turlistan.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(
    page.getByRole('heading', { name: envelope.graph.diagram.name, level: 1, exact: true }),
  ).toBeVisible();
  const project = authored(envelope);
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const scenes = score.getByRole('combobox', { name: 'Scene to edit', exact: true });
  const dialog = page.getByRole('dialog', { name: 'Add cue', exact: true });
  async function add(frame: number, source: string, until: string, markerId?: string) {
    if (!frame) {
      await button(score, 'Add tempo point at playhead').click();
      const tempo = page.getByRole('dialog', { name: 'Add tempo point', exact: true });
      await tempo
        .getByRole('combobox', { name: 'Wait cue', exact: true })
        .selectOption('waitMedia');
      await expect(dialog.getByRole('combobox', { name: 'Cue action', exact: true })).toHaveValue(
        'waitMedia',
      );
    } else {
      const row = button(score, 'Add cue on timeline');
      await row.press('Home');
      for (let f = 0; f < frame; f++) await row.press('ArrowRight');
      await row.press('Enter');
      await dialog
        .getByRole('combobox', { name: 'Cue action', exact: true })
        .selectOption('waitMedia');
    }
    await expect(dialog.getByLabel('Cue frame', { exact: true })).toHaveValue(String(frame));
    await dialog
      .getByRole('combobox', { name: 'Media source', exact: true })
      .selectOption({ label: source });
    await dialog.getByRole('combobox', { name: 'Wait until', exact: true }).selectOption(until);
    if (markerId)
      await dialog
        .getByRole('combobox', { name: 'Cue destination', exact: true })
        .selectOption(markerId);
    await button(dialog, 'Add cue').click();
    await expect(dialog).toBeHidden();
  }
  const [, crossing, arrival] = project.markers!;
  await add(0, 'Audio · Avgångssignal', '2000', crossing.id);
  await scenes.selectOption({ label: 'Över sundet' });
  await add(0, 'Video · Över sundet', 'next');
  await add(1, 'Video · Över sundet', '4100');
  await add(2, 'Video · Över sundet', 'end', arrival.id);
  await scenes.selectOption({ label: 'Framme' });
  await add(0, 'Audio · Vid bryggan', 'end');
  await scenes.selectOption({ label: 'Follow playhead' });
  const saved = await exportStudio(page);
  expect(saved.graph.diagram.settings.behaviors).toBeUndefined();
  const result = authored(saved);
  expect(result.cues?.map((cue) => cue.action)).toMatchObject([
    { kind: 'waitMedia', target: 'audio', cuePointMs: 2000, markerId: crossing.id },
    { kind: 'waitMedia', target: 'video', nextCue: true },
    { kind: 'waitMedia', target: 'video', cuePointMs: 4100 },
    { kind: 'waitMedia', target: 'video', markerId: arrival.id },
    { kind: 'waitMedia', target: 'audio' },
  ]);
  const exercise = async (stage: Locator, controls: Locator) => {
    const video = stage.locator('video');
    const sound = stage.page().locator('audio');
    const waiting = (name: string) =>
      expect(controls.getByText(name, { exact: false }).first()).toBeVisible();
    await button(controls, 'Play').click();
    await waiting('audio Avgångssignal · Avgång (2000 ms)');
    await expect.poll(() => time(sound)).toBeGreaterThan(0.25);
    await expect(video).toHaveJSProperty('paused', true);
    await waiting('video Över sundet · Solen står lågt över sundet. (1800 ms)');
    await expect(sound).toHaveCount(0);
    await expect.poll(() => time(video)).toBeGreaterThan(0.4);
    await waiting('video Över sundet · Fyren visar vägen hem. (4100 ms)');
    await expect.poll(() => hullCenter(video)).toBeGreaterThan(237);
    await waiting('video Över sundet · end of clip');
    await expect.poll(() => time(video)).toBeGreaterThan(4.2);
    await waiting('audio Vid bryggan · end of clip');
    await expect(stage.getByText('Välkommen i land.', { exact: true }).first()).toBeVisible();
    await expect.poll(() => time(sound)).toBeGreaterThan(2.2);
    await expect.poll(() => time(video)).toBeCloseTo(5.9, 1);
  };
  const stage = page.locator('.studio-dock-stage');
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  await button(stage, 'Preview Stage').click();
  await exercise(stage, controls);
  await button(controls, 'Stop run').click();
  await offlinePackage(page, browser, async (player) => {
    await exercise(player.getByRole('region', { name: 'Stage', exact: true }), player);
  });
});

test('a timer, video cue and Stage input release the ferry with a partial palette wipe', async ({
  page,
  browser,
}) => {
  test.setTimeout(120000);
  await openWorkspace(page);
  const { envelope } = await ferryCues(page, 'score');
  const project = authored(envelope);
  const [departure, water, island] = project.scenes;
  const [opening, crossing, arrival] = project.markers!;
  const screen = project.sprites.find(({ name }) => name === water.name)!;
  const film = project.spans.find((span) => span.spriteId === screen.id)!;
  const id = () => crypto.randomUUID();
  const day = id(),
    night = id();
  project.cast.push(
    { id: day, name: 'Day', content: { kind: 'palette', colors: ['#fb916c', '#fff1d2'] } },
    { id: night, name: 'Night', content: { kind: 'palette', colors: ['#42d4b8', '#a1e2fa'] } },
  );
  project.paletteCastId = day;
  project.palettePoints = [{ id: id(), sceneId: water.id, frame: 1, castId: night }];
  project.transitionPoints = [
    {
      id: id(),
      sceneId: water.id,
      frame: 1,
      durationFrames: 24,
      kind: 'wipe',
      direction: 'left',
      area: { x: 0, y: 80, width: 100, height: 20 },
    },
  ];
  project.cues = [
    {
      id: id(),
      sceneId: departure.id,
      frame: 0,
      action: {
        kind: 'waitMedia',
        target: 'audio',
        targetId: project.audioClips![0].id,
        cuePointMs: 2000,
        markerId: arrival.id,
      },
    },
    {
      id: id(),
      sceneId: departure.id,
      frame: 0,
      action: { kind: 'waitTime', durationMs: 1100, markerId: crossing.id },
    },
    {
      id: id(),
      sceneId: water.id,
      frame: 0,
      action: { kind: 'waitMedia', target: 'video', targetId: film.id, cuePointMs: 1800 },
    },
    {
      id: id(),
      sceneId: water.id,
      frame: 0,
      action: { kind: 'waitTime', durationMs: 3500, markerId: arrival.id },
    },
    {
      id: id(),
      sceneId: water.id,
      frame: 13,
      action: { kind: 'waitInput', device: 'key', markerId: arrival.id },
    },
    {
      id: id(),
      sceneId: island.id,
      frame: 0,
      action: { kind: 'waitInput', device: 'pointer', markerId: opening.id },
    },
  ];
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'crossing.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(
    page.getByRole('heading', { name: envelope.graph.diagram.name, level: 1, exact: true }),
  ).toBeVisible();
  const exercise = async (stage: Locator, transport: Locator) => {
    const status = (s: string) =>
      expect(transport.getByText(s, { exact: false }).first()).toBeVisible();
    await button(transport, 'Play').click();
    await status('audio Avgångssignal · Avgång (2000 ms)');
    await expect.poll(() => time(stage.page().locator('audio'))).toBeGreaterThan(0.1);
    await status('video Över sundet · Solen står lågt över sundet. (1800 ms)');
    await expect(stage.page().locator('audio')).toHaveCount(0);
    await expect.poll(() => time(stage.locator('video').first())).toBeGreaterThan(0.2);
    await status('key press on Stage');
    // The first wait released the audio early. The video itself won the second wait.
    const picture = stage.locator('[data-transition-picture="incoming"] video').first();
    await expect(picture).toHaveJSProperty('paused', true);
    await expect.poll(() => time(picture)).toBeCloseTo(1.8 + 13 / 30, 1);
    const frame = stage.locator('[data-stage-frame]');
    const [left, right] = await sample(
      stage.page(),
      await frame.screenshot({ scale: 'css' }),
      [
        [90, 324],
        [485, 324],
      ],
      624,
      394,
    );
    expect(left).toEqual([251, 145, 108]);
    expect(right).toEqual([66, 212, 184]);
    await stage.page().keyboard.press('s');
    await status('click on Stage');
    await expect(stage.getByText('Välkommen i land.', { exact: true }).first()).toBeVisible();
    await expect.poll(() => time(stage.locator('video'))).toBeCloseTo(5.9, 1);
    const box = (await frame.boundingBox())!;
    await stage.page().mouse.click(box.x + box.width * 0.42, box.y + box.height * 0.12);
    await status('audio Avgångssignal · Avgång (2000 ms)');
    await button(transport, 'Pause').click();
    await button(transport, 'Verify replay').click();
    await expect(transport.getByText(/^Replay verified at /)).toBeVisible();
  };
  const stage = page.locator('.studio-dock-stage');
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  await button(stage, 'Preview Stage').click();
  await exercise(stage, controls);
  await button(controls, 'Stop run').click();
  await offlinePackage(page, browser, (player) =>
    exercise(player.getByRole('region', { name: 'Stage', exact: true }), player),
  );
});
