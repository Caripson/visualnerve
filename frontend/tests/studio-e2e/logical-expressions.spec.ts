import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { interactiveExample } from '../../src/studio/interactive-example';
import { checkImportedMovie } from './movie-example';
import { button } from './player-preview-fixtures';

test.use({ viewport: { width: 1660, height: 1080 }, actionTimeout: 10000 });
test('turns the outer tiles with grouped movie conditions in Studio and the offline Player', async ({
  page,
  browser,
}) => {
  test.setTimeout(110_000);
  const help = await readFile('../hugo/content/help/visual-nerve-script.md', 'utf8');
  const source = help
    .split('<!-- vn-script: outer-tiles v4 -->')[1]
    .split('```text\n')[1]
    .split('\n```')[0];
  const { graph, studio } = interactiveExample('Outer tiles', 'Choices', {
    widthPx: 344,
    heightPx: 144,
    background: '#f7f8f6',
  });
  const definition = { id: randomUUID(), name: 'Choose either side', version: 4, source };
  graph.diagram.settings.behaviors = { definitions: [definition], bindings: [] };
  studio.movieBehaviors = [
    { id: randomUUID(), definitionId: definition.id, enabled: true, parameters: {} },
  ];
  graph.diagram.settings.studio = studio;
  await checkImportedMovie(
    page,
    browser,
    { format: 'visual-nerve-studio', formatVersion: 1, graph },
    async (stage, controls) => {
      const tile = (channel: number) => stage.locator('[data-runtime-channel="' + channel + '"]');
      const angle = (channel: number) =>
        tile(channel).evaluate((el) => getComputedStyle(el).transform);
      await button(controls, 'Play').click();
      await expect(stage.locator('[data-runtime-channel]')).toHaveCount(3);
      const [left, middle, right] = await Promise.all([4, 5, 6].map(angle));
      await tile(6).click({ modifiers: ['Shift'] });
      await tile(5).click();
      await tile(4).click();
      await expect.poll(() => angle(4)).not.toBe(left);
      expect(await angle(5)).toBe(middle);
      expect(await angle(6)).toBe(right);
      await tile(6).click();
      await expect.poll(() => angle(6)).not.toBe(right);
      await button(controls, 'Pause').click();
      await button(controls, 'Verify replay').click();
      await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
      await button(controls, 'Reset').click();
      await expect(stage.locator('[data-runtime-channel]')).toHaveCount(0);
    },
  );
});
