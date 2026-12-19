import { withStudioProject } from './authoring';
import { interactiveExample } from './interactive-example';
import city from './template-fixtures/arcade-city.png?inline';

export const pixelArcadeSource = `property awakeColor as text = ""

on startMovie
  create bitmap "Scout" size 24, 24
  fill rectangle on bitmap "Scout" at 10, 18 size 4, 5 color "#31e4d7"
  fill rectangle on bitmap "Scout" at 11, 19 size 2, 5 color "#ffffbd"
  fill rectangle on bitmap "Scout" at 8, 17 size 8, 4 color "#181736"
  fill rectangle on bitmap "Scout" at 9, 17 size 6, 3 color "#54538a"
  fill rectangle on bitmap "Scout" at 11, 1 size 2, 5 color "#151638"
  fill ellipse on bitmap "Scout" at 10, 0 size 4, 4 color "#ff5468"
  set pixel of bitmap "Scout" at 11, 1 to "#fff7ad"
  fill rectangle on bitmap "Scout" at 0, 8 size 24, 7 color "#ff9053"
  draw rectangle on bitmap "Scout" at 0, 8 size 24, 7 color "#181736"
  fill ellipse on bitmap "Scout" at 2, 4 size 20, 15 color "#ff7649"
  draw ellipse on bitmap "Scout" at 2, 4 size 20, 15 color "#181736"
  fill ellipse on bitmap "Scout" at 3, 5 size 18, 12 color "#ffd353"
  fill rectangle on bitmap "Scout" at 8, 5 size 8, 1 color "#fff7ad"

  create bitmap "Visor" size 16, 10
  fill rectangle on bitmap "Visor" at 0, 0 size 16, 10 color "#111630"
  fill rectangle on bitmap "Visor" at 0, 0 size 16, 3 color "#303364"
  fill rectangle on bitmap "Visor" at 4, 3 size 2, 4 color "#50ffe0"
  fill rectangle on bitmap "Visor" at 10, 3 size 2, 4 color "#50ffe0"
  fill rectangle on bitmap "Visor" at 7, 7 size 2, 1 color "#ff7591"
  set pixel of bitmap "Visor" at 2, 6 to "#fb7598"
  set pixel of bitmap "Visor" at 13, 6 to "#fb7598"
  create bitmap "Mask" size 16, 10
  fill ellipse on bitmap "Mask" at 0, 0 size 16, 10 color "#ffffff"
  copy pixels from bitmap "Visor" to bitmap "Scout" at 4, 7 mask "Mask"
  set awakeColor to getPixel("Scout", 8, 10)

  place sprite 1 from member "Arcade City" at 0, 0 size 640, 360
  place sprite 2 from bitmap "Scout" at 86, 66 size 192, 192
  place sprite 3 from bitmap "Scout" at 376, 110 size 144, 144
  set angle of sprite 3 to 10
  place sprite 4 from member "Prompt" at 222, 294 size 196, 40
end

on moviePointer
  if event.phase == "down" and event.button == "primary" then
    if getPixel("Scout", 8, 10) == awakeColor then
      fill rectangle on bitmap "Scout" at 7, 10 size 10, 5 color "#111630"
      fill rectangle on bitmap "Scout" at 7, 13 size 4, 1 color "#d5b5fb"
      fill rectangle on bitmap "Scout" at 13, 13 size 4, 1 color "#d5b5fb"
      fill rectangle on bitmap "Scout" at 10, 21 size 4, 3 color "#00000000"
      fill ellipse on bitmap "Scout" at 10, 0 size 4, 4 color "#755890"
      set angle of sprite 3 to 0
      set text of sprite 4 to "Click to wake up"
    else
      copy pixels from bitmap "Visor" to bitmap "Scout" at 4, 7 mask "Mask"
      fill rectangle on bitmap "Scout" at 10, 21 size 4, 2 color "#31e4d7"
      fill rectangle on bitmap "Scout" at 11, 21 size 2, 3 color "#ffffbd"
      fill ellipse on bitmap "Scout" at 10, 0 size 4, 4 color "#ff5468"
      set pixel of bitmap "Scout" at 11, 1 to "#fff7ad"
      set angle of sprite 3 to 10
      set text of sprite 4 to "Click to sleep"
    end if
  end if
end`;

export function createStudioPixelArcadeExample(name: string) {
  const { graph, studio } = interactiveExample(name, 'Night shift', {
    widthPx: 640,
    heightPx: 360,
    background: '#111434',
  });
  graph.diagram.description =
    'Click anywhere to put both robots to sleep. Click again to wake them up.';
  const id = crypto.randomUUID();
  const assetId = crypto.randomUUID();
  studio.assets.push({
    id: assetId,
    formatVersion: 1,
    mime: 'image/png',
    encoding: 'base64',
    data: city.slice('data:image/png;base64,'.length),
    byteLength: 7430,
    widthPx: 640,
    heightPx: 360,
    sha256: '966752697322b587c74804344bb5f7fdcef1d3025aaeeabaf3756e4b15754ec1',
  });
  studio.cast.push(
    { id: crypto.randomUUID(), name: 'Arcade City', content: { kind: 'asset', assetId } },
    {
      id: crypto.randomUUID(),
      name: 'Prompt',
      content: {
        kind: 'text',
        text: 'Click to sleep',
        style: {
          textAlign: 'center',
          color: '#ffffff',
          background: 'transparent',
          fontWeight: 'bold',
          fontSizePx: 18,
        },
      },
    },
  );
  graph.diagram.settings.behaviors = {
    definitions: [{ id, version: 4, name: 'Pulse twins', source: pixelArcadeSource }],
    bindings: [],
  };
  studio.movieBehaviors = [
    { id: crypto.randomUUID(), definitionId: id, enabled: true, parameters: {} },
  ];
  return withStudioProject(graph, studio);
}
