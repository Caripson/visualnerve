import { expect, test } from '@playwright/test';
import { authored, exportStudio } from './fixtures';
import { authorScoreMedia, mediaScoreFixture } from './media-clip-fixtures';

test('mixes Score and video through one master volume without editing the project', async ({
  page,
}) => {
  const { saved, video } = await authorScoreMedia(page, await mediaScoreFixture(true));
  const project = authored(saved);
  const member = project.cast.find(({ name }) => name === video.name)!;
  const sprite = project.sprites.find(({ castId }) => castId === member.id)!;
  const studio = page.getByRole('region', { name: 'Studio', exact: true });
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  const master = controls.getByRole('button', { name: 'Master volume', exact: true });
  const slider = controls.getByRole('slider', { name: 'Master volume', exact: true });
  const mute = controls.getByRole('button', { name: 'Mute', exact: true });
  const audio = studio.locator(':scope > audio');
  const movie = studio.locator(`[data-sprite-id="${sprite.id}"] video`);
  const mix = async (gain: number) => {
    for (const [media, volume] of [
      [audio, 0.45],
      [movie, 0.4],
    ] as const) {
      await expect(media).toHaveJSProperty('volume', gain * volume);
      await expect(media).toHaveJSProperty('muted', gain === 0);
    }
  };
  await controls.getByRole('button', { name: 'Return to live Score', exact: true }).click();
  await master.press('Enter');
  await expect(slider).toBeFocused();
  await slider.fill('50');
  await slider.press('Escape');
  await expect(slider).toBeHidden();
  await expect(master).toBeFocused();
  await master.click();
  await expect(slider).toBeVisible();
  await master.click();
  await expect(slider).toBeHidden();
  await controls.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(controls.getByText('Waiting for first-media', { exact: true })).toBeVisible();
  await mix(0.5);
  await master.click();
  await mute.click();
  await expect(mute).toHaveAttribute('aria-pressed', 'true');
  await mix(0);
  await mute.press('Enter');
  await expect(slider).toHaveValue('50');
  await mix(0.5);
  await slider.press('ArrowRight');
  await mix(0.51);
  await controls.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(slider).toBeHidden();
  const window = page.getByRole('button', { name: 'Window', exact: true });
  await window.click();
  await page.getByRole('button', { name: 'New Score Window', exact: true }).click();
  await window.click();
  await page.getByRole('button', { name: 'Close Score', exact: true }).click();
  await master.click();
  await expect(slider).toHaveValue('51');
  await slider.press('End');
  await mix(1);
  await mute.press('Tab');
  await expect(slider).toBeHidden();
  await controls.getByRole('button', { name: 'Reset', exact: true }).click();
  await expect(audio).toHaveCount(0);
  expect(await exportStudio(page)).toEqual(saved);
});
