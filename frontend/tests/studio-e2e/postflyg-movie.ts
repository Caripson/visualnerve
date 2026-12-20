import { createBitmap, encodeBitmapPng, setPixel } from '../../src/studio/bitmap';
import type { CastContent, StudioEnvelope, StudioProjectV1 } from '../../src/studio/document';
import { decodeStudioGif } from '../../src/studio/gif';
import { interactiveExample } from '../../src/studio/interactive-example';
import { skymningspostGif, skymningspostNight } from './skymningspost';

// Airmail stamps. Only the envelope and captions are saved on the Score.
// The two stamps share one unplaced GIF in Cast. The script can remove,
// replace or move the left stamp while the right clock keeps ticking.
const source = `property flying as boolean = true
property overlap as number = 0

on startMovie
  hold score
  draw line "Luftled" from 462, 49 to 603, 49 width 2 color "#C74C3F"
  draw ellipse "Avgång" at 457, 44 size 10, 10 color "#C74C3F"
  draw ellipse "Ankomst" at 598, 44 size 10, 10 color "#C74C3F"
  draw line "Vinge" from 523, 36 to 541, 61 width 4 color "#183E51"
  draw line "Flygkropp" from 519, 49 to 550, 49 width 6 color "#183E51"
  draw line "Stjärt" from 520, 42 to 520, 56 width 3 color "#183E51"
  place sprite 1 from member "Luftpost" at 48, 107 size 320, 180
  place sprite 2 from member "Luftpost" at 416, 107 size 320, 180
  pause gif sprite 1
  set gifFrame of sprite 1 to 2
  place sprite 3 from member "Läge" at 48, 293 size 320, 40
end

on moviePointer
  if event.phase == "down" and event.button == "primary" and event.y >= 393 and event.y < 435 then
    if flying then
      if event.x >= 32 and event.x < 115 then
        pause gif sprite 1
        set text of sprite 3 to "01    /    Paus"
      end if
      if event.x >= 123 and event.x < 206 then
        resume gif sprite 1
        set text of sprite 3 to "01    /    På väg"
      end if
      if event.x >= 214 and event.x < 297 then
        pause gif sprite 1
        set gifFrame of sprite 1 to 2
        set text of sprite 3 to "01    /    Fyrblink"
      end if
      if event.x >= 305 and event.x < 388 then
        pause gif sprite 1
        rewind gif sprite 1
        set text of sprite 3 to "01    /    Startbild"
      end if
      if event.x >= 396 and event.x < 479 then
        if overlap == 0 then
          place sprite 1 from member "Luftpost" at 232, 107 size 320, 180
          set layer of sprite 1 to 3
          set text of sprite 3 to "01    /    Framför"
          set overlap to 1
        else
          if overlap == 1 then
            set layer of sprite 1 to 1
            set text of sprite 3 to "01    /    Bakom"
            set overlap to 2
          else
            place sprite 1 from member "Luftpost" at 48, 107 size 320, 180
            set text of sprite 3 to "01    /    Till vänster"
            set overlap to 0
          end if
        end if
      end if
    end if
    if event.x >= 487 and event.x < 570 then
      place sprite 1 from member "Poststämpel" at 114, 166 size 188, 62
      set text of sprite 3 to "01    /    Brevet är framme"
      set flying to false
    end if
    if event.x >= 578 and event.x < 661 then
      remove sprite 1
      set text of sprite 3 to "01    /    Ledig"
      set flying to false
    end if
    if event.x >= 669 and event.x < 752 then
      remove sprite 1
      place sprite 1 from member "Luftpost" at 48, 107 size 320, 180
      set text of sprite 3 to "01    /    Ny avgång"
      set flying to true
      set overlap to 0
    end if
  end if
end`;

const paper = '#F7EFDB',
  blue = '#183E51',
  red = '#C74C3F',
  white = '#FFFDF6';
function envelope() {
  const image = createBitmap(784, 466, paper);
  for (let y = 0; y < 10; y++) {
    for (let x = 0; x < 784; x++) {
      const n = (x + y) % 58;
      if (n < 17 || (n >= 29 && n < 46)) {
        const color = n < 17 ? red : blue;
        setPixel(image, { x, y }, color);
        setPixel(image, { x, y: 456 + y }, color);
      }
    }
  }
  // Perforated white paper and a fine shadow beneath both stamps.
  for (const left of [32, 400]) {
    for (let y = 0; y < 256; y++)
      for (let x = 0; x < 352; x++) {
        const a = (x % 16) - 8,
          b = (y % 16) - 8;
        if (Math.min(x, 351 - x) ** 2 + b * b < 13 || Math.min(y, 255 - y) ** 2 + a * a < 13)
          continue;
        setPixel(image, { x: left + x + 2, y: 92 + y }, '#DAD1B9');
        setPixel(
          image,
          { x: left + x, y: 89 + y },
          x >= 16 && x < 336 && y >= 18 && y < 198 ? '#E7E1CE' : white,
        );
      }
  }
  return encodeBitmapPng(image);
}

// Portable between the browser's demo generator and Node's Playwright runner.
async function imageAsset(
  studio: StudioProjectV1,
  bytes: Uint8Array<ArrayBuffer>,
  widthPx: number,
  heightPx: number,
) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  let data = '';
  for (let i = 0; i < bytes.length; i += 8192)
    data += String.fromCharCode(...bytes.subarray(i, i + 8192));
  const id = crypto.randomUUID();
  studio.assets.push({
    id,
    formatVersion: 1,
    encoding: 'base64',
    mime: 'image/png',
    data: btoa(data),
    widthPx,
    heightPx,
    byteLength: bytes.length,
    sha256: [...digest].map((n) => n.toString(16).padStart(2, '0')).join(''),
  });
  return id;
}

export async function postflygMovie(): Promise<StudioEnvelope> {
  const { studio, graph, add } = interactiveExample('Postflyg', 'Luftleden', {
    widthPx: 784,
    heightPx: 466,
    background: paper,
  });
  delete studio.cues;
  const id = () => crypto.randomUUID();
  const label = (
    text: string,
    fontSizePx: number,
    color = blue,
    background = 'transparent',
  ): CastContent => ({
    kind: 'text',
    text,
    style: { color, background, fontSizePx, fontWeight: 'bold', textAlign: 'center' },
  });
  const gif = await decodeStudioGif(skymningspostGif(), undefined, true);
  const frames = [];
  for (const { indexed, delayMs } of gif.frames) {
    if (!indexed) throw new Error('Expected indexed GIF.');
    const assetId = await imageAsset(studio, indexed.bytes, gif.width, gif.height);
    frames.push({
      assetId,
      delayMs,
      paletteIndices: indexed.colors.map((c) => gif.colors.indexOf(c)),
    });
  }
  studio.paletteCastId = id();
  studio.cast.push(
    {
      id: id(),
      name: 'Luftpost',
      content: { kind: 'animatedGif', frames, loopCount: gif.loopCount },
    },
    {
      id: studio.paletteCastId,
      name: 'Blå timmen',
      content: { kind: 'palette', colors: [...skymningspostNight] },
    },
    { id: id(), name: 'Läge', content: label('01    /    Fyrblink', 17) },
    { id: id(), name: 'Poststämpel', content: label('U T D E L A T', 22, white, red) },
  );
  add(
    'Flygpostkuvert',
    { kind: 'asset', assetId: await imageAsset(studio, envelope(), 784, 466) },
    0,
    0,
    784,
    466,
  );
  add('Rubrik', label('Postflyg', 33), 17, 20, 168, 57);
  add('Avgångsort', label('FJÄLLBACKA', 15), 318, 29, 133, 40);
  add('Destination', label('VÄDERÖARNA', 15), 615, 29, 142, 40);
  add('Direkt', label('02    /    Direkt', 17), 416, 293, 320, 40);
  add('Anvisning', label('Styr det vänstra frimärket', 16), 21, 351, 248, 37);
  add('Lagerhjälp', label('Lager växlar mellan framför, bakom och bredvid', 14), 365, 351, 396, 37);
  ['Pausa', 'Spela', 'Fyrblink', 'Början', 'Lager', 'Byt ut', 'Ta bort', 'Ny tur'].forEach(
    (text, i) => {
      add(text, label(text, 15, white, i === 7 ? red : blue), 32 + 91 * i, 393, 83, 42);
    },
  );
  const definition = { id: id(), name: 'Flygledaren', version: 4, source };
  studio.movieBehaviors = [
    { id: id(), definitionId: definition.id, enabled: true, parameters: {} },
  ];
  graph.diagram.settings.behaviors = { definitions: [definition], bindings: [] };
  graph.diagram.settings.studio = studio;
  return { format: 'visual-nerve-studio', formatVersion: 1, graph };
}
