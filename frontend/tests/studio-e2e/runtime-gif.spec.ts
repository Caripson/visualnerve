import { expect, test, type Locator } from '@playwright/test';
import { authored, exportFrame, exportStudio } from './fixtures';
import { checkImportedMovie } from './movie-example';
import { button } from './player-preview-fixtures';
import { postflygMovie } from './postflyg-movie';
import { stageMouse } from './stage-mouse';

test.use({ viewport: { width: 1660, height: 1080 }, actionTimeout: 10000 });

test('places two animated GIF sprites from a movie script and reuses a runtime channel offline', async ({
  page,
  browser,
}) => {
  test.setTimeout(110_000);
  const movie = await postflygMovie();
  const project = authored(movie);
  const gif = project.cast.find((member) => member.content.kind === 'animatedGif')!;
  expect(project.sprites.some((sprite) => sprite.castId === gif.id)).toBe(false);

  async function exercise(stage: Locator, controls: Locator) {
    const tab = stage.page();
    const left = stage.locator('[data-runtime-channel="1"]');
    const right = stage.locator('[data-runtime-channel="2"]');
    const label = stage.locator('[data-runtime-channel="3"]');
    const order = () =>
      stage
        .locator('[data-runtime-channel][data-gif-frame]')
        .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-runtime-channel')));
    const click = async (x: number) => {
      await stage.locator('[data-stage-frame]').scrollIntoViewIfNeeded();
      const move = await stageMouse(tab, stage, 784, 466);
      await move(x, 414);
      await tab.mouse.down();
      await tab.mouse.up();
    };
    const moving = async (sprite: Locator) => {
      await expect(sprite).toHaveAttribute('data-gif-frame', /^\d+$/);
      const before = await sprite.getAttribute('data-gif-frame');
      await expect(sprite).not.toHaveAttribute('data-gif-frame', before!);
    };

    await button(controls, 'Play').click();
    await expect(label).toHaveText('01    /    Fyrblink');
    await expect(left).toHaveAttribute('data-gif-frame', '2');
    const first = await left.getAttribute('data-sprite-id');
    const other = await right.getAttribute('data-sprite-id');
    expect(first).not.toBe(other);
    await moving(right);
    await expect(left).toHaveAttribute('data-gif-frame', '2');
    await expect(controls.getByText('Live frame 0', { exact: true })).toBeVisible();

    // Replacing a position leaves the paused clock intact. Both clocks
    // survive a layer swap even though their order in the DOM changes.
    await click(437);
    await expect.poll(order).toEqual(['2', '1']);
    await click(437);
    await expect.poll(order).toEqual(['1', '2']);
    await click(437);
    await expect(label).toHaveText('01    /    Till vänster');
    await expect(left).toHaveAttribute('data-sprite-id', first!);
    await expect(left).toHaveAttribute('data-gif-frame', '2');
    await click(346);
    await expect(left).toHaveAttribute('data-gif-frame', '0');
    await click(164);
    await moving(left);
    await click(73);
    await expect(label).toHaveText('01    /    Paus');
    const paused = await left.getAttribute('data-gif-frame');
    await moving(right);
    await expect(left).toHaveAttribute('data-gif-frame', paused!);

    // Replacing a member, then removing and reusing a channel must each
    // discard its previous occupant, including any pause or frame override.
    await click(528);
    await expect(left).toHaveText('U T D E L A T');
    await expect(left).not.toHaveAttribute('data-gif-frame', /.+/);
    await click(710);
    await moving(left);
    const second = await left.getAttribute('data-sprite-id');
    expect(second).not.toBe(first);
    await click(255);
    await expect(left).toHaveAttribute('data-gif-frame', '2');
    await click(619);
    await expect(left).toHaveCount(0);
    await moving(right);
    await click(710);
    await moving(left);
    expect(await left.getAttribute('data-sprite-id')).not.toBe(second);
    await expect(right).toHaveAttribute('data-sprite-id', other!);
    await click(255);
    await expect(left).toHaveAttribute('data-gif-frame', '2');

    await button(controls, 'Pause').click();
    await button(controls, 'Verify replay').click();
    await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
    await expect(left).toHaveAttribute('data-gif-frame', '2');
    const sky = await left.locator('img').evaluate(async (image) => {
      if (!(image instanceof HTMLImageElement)) throw new Error('Expected the left GIF.');
      await image.decode();
      const ctx = document.createElement('canvas').getContext('2d')!;
      ctx.drawImage(image, 0, 0);
      return [...ctx.getImageData(10, 8, 1, 1).data];
    });
    expect(sky).toEqual([12, 20, 46, 255]);
    if (tab === page) {
      const svg = (await exportFrame(page, 'svg')).toString('utf8');
      for (const sprite of [left, right])
        expect(svg).toContain(await sprite.locator('img').getAttribute('src'));
      const png = await exportFrame(page, 'png');
      const pixels = await page.evaluate(async (data) => {
        const image = new Image();
        image.src = 'data:image/png;base64,' + data;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = image.width;
        canvas.height = image.height;
        const ctx = canvas.getContext('2d')!;
        ctx.drawImage(image, 0, 0);
        const pixel = (x: number, y: number) => [...ctx.getImageData(x, y, 1, 1).data];
        return [pixel(58, 115), pixel(426, 115), pixel(97, 193)];
      }, png.toString('base64'));
      // The local GIF table changes the beacon in frame 2. It must use
      // night slot 31, while both sky samples use night slot 0.
      expect(pixels).toEqual([sky, sky, [255, 251, 217, 255]]);
    }
    await button(controls, 'Reset').click();
    await expect(stage.locator('[data-runtime-channel]')).toHaveCount(0);
    await button(controls, 'Play').click();
    await moving(right);
    await expect(left).toHaveAttribute('data-gif-frame', '2');
    await button(controls, 'Pause').click();
  }
  await checkImportedMovie(page, browser, movie, exercise);
  const saved = authored(await exportStudio(page));
  expect(saved.channels).toEqual(project.channels);
  expect(saved.sprites).toEqual(project.sprites);
  expect(saved.cast).toEqual(project.cast);
});
