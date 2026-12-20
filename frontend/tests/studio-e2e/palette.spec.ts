import { expect, test, type Locator } from '@playwright/test';
import {
  openWorkspace,
  unlockStudioWorkspace,
  exportFrame,
  exportStudio,
  authored,
} from './fixtures';
import { button } from './player-preview-fixtures';
import { offlinePackage } from './offline-playback';
import { harborMovie, harborTempoMovie } from './palette-movie';
import { solvarvMovie } from './solvarv-movie';
import { sample } from './frame-pixels';

test.use({ viewport: { width: 1680, height: 1200 }, actionTimeout: 10000 });
test('Palette switches, fades and cycles match Stage, exports and offline Player with movie drawings', async ({
  page,
  browser,
}) => {
  test.setTimeout(155000);
  const movie = harborMovie(true);
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'harbor.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(movie)),
  });
  await expect(
    page.getByRole('heading', { name: 'Neonhamnen', level: 1, exact: true }),
  ).toBeVisible();
  const score = page.getByRole('region', { name: 'Score', exact: true });
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  const stage = page.locator('.studio-dock-stage');
  const cast = page.getByRole('region', { name: 'Cast panel', exact: true });
  if (!(await cast.getByRole('list', { name: 'Behavior definitions' }).isVisible()))
    await cast.getByText('Behaviors (1)', { exact: true }).click();
  await button(cast, 'Open in Code · Hamnsignaler').click();
  const code = page.getByRole('region', { name: 'Code panel', exact: true });
  await button(code, 'Review saved source').click();
  await button(code, 'Allow saved source').click();
  await expect(button(code, 'Revoke execution trust')).toBeVisible();
  await button(code, 'Close Code panel').click();
  await button(page, 'Window').click();
  await button(page, 'Close Charts').click();
  if ((await button(stage, 'Preview Stage').getAttribute('aria-pressed')) === 'false')
    await button(stage, 'Preview Stage').click();
  const day = [115, 211, 237],
    dusk = [247, 149, 120],
    night = [35, 38, 87],
    half = [181, 180, 179],
    gold = [255, 202, 80];
  // Sky to either side of the wipe, a vector reflection, a fixed panel and a scripted beacon and a runtime sprite.
  const points = [
    [70, 25],
    [570, 25],
    [66, 226],
    [12, 313],
    [151, 28],
    [313, 94],
  ];
  const expected = new Map([
    [0, [day, day, [255, 229, 140]]],
    [48, [half, half, [255, 217, 132]]],
    [72, [dusk, dusk, [255, 204, 123]]],
    [108, [night, dusk, [45, 249, 231]]],
    [132, [night, night, [45, 249, 231]]],
    [140, [night, night, gold]],
  ]);
  const check = async (
    view: Locator,
    frame: number,
    script = false,
    bytes?: Buffer,
    mime = 'png',
  ) => {
    const colors = expected.get(frame)!;
    const target = [...colors, [13, 23, 43], ...(script ? [colors[2], colors[2]] : [])];
    const matches = async () => {
      const pixels = await sample(
        view.page(),
        bytes ?? (await view.locator('[data-stage-frame]').screenshot({ scale: 'css' })),
        points.slice(0, target.length),
        640,
        400,
        mime,
      );
      return pixels.every((pixel, i) => pixel.every((v, c) => Math.abs(v - target[i][c]) <= 2))
        ? 'match'
        : { pixels, target, mime, frame };
    };
    if (bytes) expect(await matches()).toBe('match');
    else await expect.poll(matches, { timeout: 8500 }).toBe('match');
  };
  const seek = async (frame: number) => {
    await controls.getByLabel('Preview frame', { exact: true }).fill(String(frame));
    await button(controls, 'Preview').click();
    await expect(
      controls.getByText('Previewing Hamnen, frame ' + frame, { exact: true }),
    ).toBeVisible();
  };
  for (const frame of [48, 72, 108, 132, 140, 48]) {
    await seek(frame);
    await check(stage, frame);
    if (frame === 48 || frame === 108 || frame === 140)
      for (const format of ['svg', 'png'] as const)
        await check(
          stage,
          frame,
          false,
          await exportFrame(page, format),
          format === 'svg' ? 'svg+xml' : 'png',
        );
  }
  await button(score, 'Palette playback').click();
  await seek(140);
  await check(stage, 0);
  await button(page, 'Undo').click();
  expect(authored(await exportStudio(page)).palettePoints).toEqual(authored(movie).palettePoints);
  async function exercise(view: Locator, transport: Locator, local: boolean) {
    await button(transport, 'Play').click();
    await check(view, 48, true);
    // The outgoing picture is saved art. A running movie's script belongs to the incoming picture.
    await button(view, 'Natt').click();
    await check(view, 108, true);
    await button(view, 'Neon').click();
    await check(view, 140, true);
    await button(transport, 'Pause').click();
    if (local)
      for (const format of ['svg', 'png'] as const)
        await check(
          view,
          140,
          true,
          await exportFrame(page, format),
          format === 'svg' ? 'svg+xml' : 'png',
        );
    await button(transport, 'Verify replay').click();
    await expect(transport.getByText(/^Replay verified at /)).toBeVisible();
  }
  await button(controls, 'Return to live Score').click();
  await exercise(stage, controls, true);
  await button(controls, 'Stop run').click();
  await offlinePackage(page, browser, async (player) => {
    const sources = player.getByRole('region', { name: 'Behavior sources', exact: true });
    await sources.getByText('Hamnsignaler · v4', { exact: true }).click();
    await button(sources, 'Allow Hamnsignaler').click();
    await exercise(player.getByRole('region', { name: 'Stage', exact: true }), player, false);
  });
});

test('custom fps survives Score editing and drives a Cast sprite from frame scripts in Studio and Player', async ({
  page,
  browser,
}) => {
  test.setTimeout(135000);
  const movie = harborTempoMovie();
  const project = authored(movie);
  const original = project.tempoPoints![1];
  const { id, sceneId, frame } = original;
  project.tempoPoints![1] = { id, sceneId, frame, rate: 2 };
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'harbor-tempo.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(movie)),
  });
  const title = page.getByRole('heading', { name: 'Hamnpuls', level: 1, exact: true });
  await expect(title).toBeVisible();
  const score = page.getByRole('region', { name: 'Score', exact: true });
  const preset = button(score, 'Tempo 2× at frame 24');
  const custom = button(score, 'Tempo 29.97 fps at frame 24');
  await preset.press('Enter');
  const form = page.getByRole('form', { name: 'Tempo point', exact: true });
  await form.getByRole('combobox', { name: 'Tempo rate', exact: true }).selectOption('custom');
  const fps = form.getByLabel('Frames per second', { exact: true });
  const save = button(form, 'Save tempo point');
  await fps.fill('3000,01');
  await expect(save).toBeDisabled();
  await fps.fill('29,97');
  await expect(form.getByLabel('Wait cue')).toBeDisabled();
  await save.click();
  await expect(custom).toBeVisible();
  await button(page, 'Undo').click();
  await expect(preset).toBeVisible();
  await button(page, 'Redo').click();
  await expect(custom).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  await page.reload();
  await unlockStudioWorkspace(page, password);
  await expect(title).toBeVisible();
  await custom.press('Enter');
  await expect(fps).toHaveValue('29.97');
  await expect(form.getByLabel('Wait cue')).toBeEnabled();
  await page.keyboard.press('Escape');
  expect(authored(await exportStudio(page)).tempoPoints![1]).toEqual(original);

  const scripts = movie.graph.diagram.settings.behaviors!.definitions;
  const cast = page.getByRole('region', { name: 'Cast panel', exact: true });
  for (const { name, source } of scripts) {
    if (!(await cast.getByRole('list', { name: 'Behavior definitions' }).isVisible()))
      await cast.getByText('Behaviors (2)', { exact: true }).click();
    await button(cast, 'Open in Code · ' + name).click();
    const code = page.getByRole('region', { name: 'Code panel', exact: true });
    await button(code, 'Review saved source').click();
    const review = code.getByRole('group', { name: 'Review ' + name, exact: true });
    expect(await review.locator('code').textContent()).toBe(source);
    await button(review, 'Allow saved source').click();
    await expect(button(code, 'Revoke execution trust')).toBeVisible();
    await button(code, 'Close Code panel').click();
  }
  const stage = page.locator('.studio-dock-stage');
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  await button(page, 'Window').click();
  await button(page, 'Close Charts').click();
  if ((await button(stage, 'Preview Stage').getAttribute('aria-pressed')) === 'false')
    await button(stage, 'Preview Stage').click();
  async function play(view: Locator, transport: Locator) {
    const meter = (speed: number) => view.getByText(speed + ' fps', { exact: true }).first();
    await button(transport, 'Play').click();
    await expect(meter(24)).toBeVisible();
    await expect(meter(29.97)).toBeVisible();
    await button(view, 'Neon').click();
    await expect(meter(48)).toBeVisible();
    await button(view, 'Natt').click();
    await expect(meter(12)).toBeVisible();
    await button(transport, 'Pause').click();
    await button(transport, 'Verify replay').click();
    await expect(transport.getByText(/^Replay verified at /)).toBeVisible();
  }
  await button(controls, 'Return to live Score').click();
  await play(stage, controls);
  await button(controls, 'Stop run').click();
  await offlinePackage(page, browser, async (player) => {
    const sources = player.getByRole('region', { name: 'Behavior sources', exact: true });
    for (const { name } of scripts) {
      await sources.getByText(name + ' · v4', { exact: true }).click();
      await button(sources, 'Allow ' + name).click();
    }
    await play(player.getByRole('region', { name: 'Stage', exact: true }), player);
  });
});

test('palette fades cross white in motion and pause on black between frames in Studio, exports and offline Player', async ({
  page,
  browser,
}) => {
  test.setTimeout(155000);
  const movie = solvarvMovie();
  const project = authored(movie);
  const original = project.palettePoints![2];
  const { betweenMs, fadeVia, ...switchPoint } = original;
  project.palettePoints![2] = switchPoint;
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'solvarv.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(movie)),
  });
  const title = page.getByRole('heading', { name: 'Solvarv', level: 1, exact: true });
  await expect(title).toBeVisible();
  const score = page.getByRole('region', { name: 'Score', exact: true });
  const dock = page.locator('.studio-dock-stage');
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  const point = button(score, 'Palette Natt at frame 96, between frames, 4 s through black');
  const initial = button(score, 'Palette Natt at frame 96, switch');
  const dialog = page.getByRole('dialog', { name: 'Edit palette point', exact: true });
  const combo = (name: string) => dialog.getByRole('combobox', { name, exact: true });
  const input = dialog.getByLabel('Duration (seconds)', { exact: true });
  const save = button(dialog, 'Save palette point');
  await initial.press('Enter');
  await combo('Palette effect').selectOption('between');
  await input.fill('0.0001');
  await expect(save).toBeDisabled();
  await input.fill('4,0');
  await combo('Fade through').selectOption('black');
  await save.click();
  await expect(point).toBeVisible();
  await button(page, 'Undo').click();
  await expect(initial).toBeVisible();
  await button(page, 'Redo').click();
  await expect(point).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  await page.reload();
  await unlockStudioWorkspace(page, password);
  await expect(title).toBeVisible();
  await point.press('Enter');
  await expect(combo('Fade through')).toHaveValue(fadeVia!);
  await expect(input).toHaveValue(String(betweenMs! / 1000));
  await page.keyboard.press('Escape');
  expect(authored(await exportStudio(page)).palettePoints![2]).toEqual(original);
  await button(page, 'Window').click();
  await button(page, 'Close Charts').click();
  if ((await button(dock, 'Preview Stage').getAttribute('aria-pressed')) === 'false')
    await button(dock, 'Preview Stage').click();
  const read = async (view: Locator, format?: 'svg' | 'png') => {
    const bytes = format
      ? await exportFrame(view.page(), format)
      : await view.locator('[data-stage-frame]').screenshot({ scale: 'css' });
    return sample(
      view.page(),
      bytes,
      [
        [70, 65],
        [366, 108],
        [9, 355],
      ],
      720,
      438,
      format === 'svg' ? 'svg+xml' : 'png',
    );
  };
  for (const [frame, sky] of [
    [48, [255, 255, 255]],
    [96, [22, 35, 65]],
  ] as const) {
    await controls.getByLabel('Preview frame', { exact: true }).fill(String(frame));
    await button(controls, 'Preview').click();
    await expect(
      controls.getByText('Previewing Linbanan, frame ' + frame, { exact: true }),
    ).toBeVisible();
    expect((await read(dock))[0]).toEqual(sky);
    expect((await read(dock, 'svg'))[0]).toEqual(sky);
    expect((await read(dock, 'png'))[0]).toEqual(sky);
  }
  await button(controls, 'Return to live Score').click();
  async function play(view: Locator, transport: Locator, local: boolean) {
    const changing = transport.getByText('Changing palette · 4 s', { exact: true });
    const stopped = transport.getByText('Live frame 96', { exact: true });
    const seconds = async () =>
      Number((await transport.getByText(/^Simulation [0-9.]+ s$/).innerText()).split(' ')[1]);
    await button(transport, 'Play').click();
    await expect(changing).toBeVisible();
    await expect(stopped).toBeVisible();
    await expect.poll(seconds).toBeGreaterThan(4.6);
    await button(transport, 'Pause').click();
    // The worker can publish one more tick before acknowledging Pause.
    await expect(transport.getByText('Paused', { exact: true })).toBeVisible();
    const elapsed = await seconds();
    expect(elapsed).toBeLessThan(6);
    const pixels = await read(view);
    const darkened = (n: number) => Math.round(n * (1 - (elapsed - 4) / 2));
    for (const [index, rgb] of [
      [0, [109, 198, 237]],
      [1, [174, 234, 250]],
    ] as const) {
      for (const [channel, component] of rgb.entries())
        expect(Math.abs(pixels[index][channel] - darkened(component))).toBeLessThanOrEqual(1);
    }
    expect(pixels[2]).toEqual([16, 25, 40]);
    if (local) {
      expect(await read(view, 'png')).toEqual(pixels);
      expect(await read(view, 'svg')).toEqual(pixels);
    }
    await button(transport, 'Verify replay').click();
    await expect(transport.getByText(/^Replay verified at /)).toBeVisible();
    expect(await read(view)).toEqual(pixels);
    await button(transport, 'Play').click();
    await expect.poll(seconds).toBeGreaterThan(6.6);
    await expect(stopped).toBeVisible();
    await expect(changing).toBeHidden();
    await expect(stopped).toBeHidden();
    await button(view, 'Natt').click();
    await expect(changing).toBeVisible();
    await button(view, 'Start').click();
    await expect(changing).toBeHidden();
    await button(transport, 'Pause').click();
    await button(transport, 'Verify replay').click();
    await expect(transport.getByText(/^Replay verified at /)).toBeVisible();
  }
  await play(dock, controls, true);
  await button(controls, 'Stop run').click();
  await offlinePackage(page, browser, (player) =>
    play(player.getByRole('region', { name: 'Stage', exact: true }), player, false),
  );
});
