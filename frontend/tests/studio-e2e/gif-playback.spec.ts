import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test, expect, type Locator } from '@playwright/test';
import type { StudioEnvelope, StudioAnimatedGif, CastContent } from '../../src/studio/document';
import { interactiveExample } from '../../src/studio/interactive-example';
import { decodeStudioGif } from '../../src/studio/gif';
import { encodeBitmapPng } from '../../src/studio/bitmap';
import { checkImportedMovie } from './movie-example';
import { button } from './player-preview-fixtures';
import { stageMouse } from './stage-mouse';

test.use({ viewport: { width: 1660, height: 1080 }, actionTimeout: 10000 });

const source = `parameter dial as text
property moving as boolean = false

on startMovie
  hold score
  draw line "Rail" from 32, 336 to 808, 336 width 2 color "#316071"
end

on moviePointer
  if event.phase == "down" and event.button == "primary" and event.y >= 379 and event.y < 435 then
    if event.x >= 32 and event.x < 148 then
      pause gif sprite dial
    end if
    if event.x >= 160 and event.x < 293 then
      resume gif sprite dial
    end if
    if event.x >= 305 and event.x < 433 then
      rewind gif sprite dial
    end if
    if event.x >= 445 and event.x < 563 then
      set gifFrame of sprite dial to 6
    end if
    if event.x >= 581 and event.x < 808 then
      if moving then
        hold score
        set moving to false
      else
        play score
        set moving to true
      end if
    end if
  end if
end`;

async function clockMovie() {
  const { graph, studio, place, add } = interactiveExample('Tre urverk', 'Tid', {
    widthPx: 840,
    heightPx: 462,
    background: '#102a39',
  });
  delete studio.cues;
  const label = (
    text: string,
    fontSizePx: number,
    color: string,
    background = 'transparent',
  ): CastContent => ({
    kind: 'text',
    text,
    style: { color, background, fontSizePx, fontWeight: 'bold', textAlign: 'center' },
  });
  // Original twelve-position dial, one complete turn in 2.4 s.
  const bytes = await readFile(new URL('../fixtures/studio/dial.gif', import.meta.url));
  const { frames, loopCount, width, height } = await decodeStudioGif(bytes);
  expect(frames).toHaveLength(12);
  const content: StudioAnimatedGif = {
    kind: 'animatedGif',
    loopCount,
    frames: frames.map(({ image, delayMs }) => {
      const data = Buffer.from(encodeBitmapPng(image));
      const assetId = randomUUID();
      studio.assets.push({
        id: assetId,
        formatVersion: 1,
        encoding: 'base64',
        mime: 'image/png',
        data: data.toString('base64'),
        widthPx: width,
        heightPx: height,
        byteLength: data.length,
        sha256: createHash('sha256').update(data).digest('hex'),
      });
      return { assetId, delayMs };
    }),
  };
  const id = randomUUID();
  studio.cast.push({ id, name: 'Urtavla', content });
  const first = place('Filens tempo', id, 48, 70, 200, 200);
  const second = place('Fast tempo', id, 320, 70, 200, 200);
  const third = place('Score', id, 592, 70, 200, 200);
  studio.sprites[1].gif = { mode: 'fixed', fixedRate: 2, startFrame: 3 };
  studio.sprites[2].gif = { mode: 'lockStep', startFrame: 9 };
  add('Titel', label('Tre urverk', 32, '#ffe9bd'), 18, 9, 190, 52);
  add('Källa', label('1 GIF   /   3 SPRITES', 15, '#5de1c1'), 600, 19, 220, 36);
  add('Original', label('Filens tempo', 21, '#ffe9bd'), 23, 275, 250, 42);
  add('Fast', label('2 bilder per sekund', 21, '#ffe9bd'), 295, 275, 250, 42);
  add('Låst', label('Följer Score', 21, '#ffe9bd'), 567, 275, 250, 42);
  add('Instruktion', label('STYR VÄNSTRA URET', 13, '#5de1c1'), 19, 343, 186, 32);
  add('Spelhuvud', label('STYR HÖGRA URET', 13, '#ffb396'), 599, 343, 192, 32);
  for (const [text, x, w] of [
    ['Pausa', 32, 116],
    ['Fortsätt', 160, 133],
    ['Början', 305, 128],
    ['Kl. 6', 445, 118],
    ['Spela / håll Score', 581, 227],
  ] as const) {
    add(text, label(text, 18, '#0c2131', x === 581 ? '#ffb396' : '#5de1c1'), x, 382, w, 50);
  }
  const definition = { id: randomUUID(), name: 'Urverk', version: 4, source };
  studio.movieBehaviors = [
    { id: randomUUID(), definitionId: definition.id, enabled: true, parameters: { dial: first } },
  ];
  graph.diagram.settings.behaviors = { definitions: [definition], bindings: [] };
  graph.diagram.settings.studio = studio;
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  return { envelope, first, second, third };
}

test('animates three placements of one GIF with independent VNS and Score controls offline', async ({
  page,
  browser,
}) => {
  test.setTimeout(110_000);
  const { envelope, first, second, third } = await clockMovie();
  async function exercise(stage: Locator, controls: Locator) {
    const dial = (id: string) => stage.locator('[data-sprite-id="' + id + '"]');
    const left = dial(first),
      middle = dial(second),
      right = dial(third);
    await button(controls, 'Play').click();
    await expect(right).toHaveAttribute('data-gif-frame', '9');
    const move = await stageMouse(stage.page(), stage, 840, 462);
    const press = async (x: number) => {
      await move(x, 405);
      await stage.page().mouse.down();
      await stage.page().mouse.up();
    };
    const previous = await middle.getAttribute('data-gif-frame');
    await press(82);
    await press(502);
    await expect(left).toHaveAttribute('data-gif-frame', '6');
    await expect(middle).not.toHaveAttribute('data-gif-frame', previous!);
    await expect(right).toHaveAttribute('data-gif-frame', '9');
    await expect(left).toHaveAttribute('data-gif-frame', '6');
    await press(370);
    await expect(left).toHaveAttribute('data-gif-frame', '0');
    await press(229);
    await expect(left).not.toHaveAttribute('data-gif-frame', '0');
    await press(700);
    await expect(right).not.toHaveAttribute('data-gif-frame', '9');
    await press(700);
    await button(controls, 'Pause').click();
    await button(controls, 'Verify replay').click();
    await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
  }
  await checkImportedMovie(page, browser, envelope, exercise);
});
