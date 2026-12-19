import { withStudioProject } from './authoring';
import { interactiveExample } from './interactive-example';
import tile from './template-fixtures/tile.png?inline';

const uuid = () => crypto.randomUUID();

const source = `parameter tile as text
parameter probe as text
parameter bounds as text

on spriteEntered
  set constraint of sprite to bounds
  send "check" to sprite probe
end

on spritePointer
  if event.phase != "drag" and event.phase != "up" and event.phase != "upOutside" and event.phase != "cancel" then
    pass
  end if
  send "check" to sprite probe
end

on spriteKey
  if event.phase == "down" then
    local step as point = point(0, 0)
    if event.code == "ArrowRight" then
      set step to point(10, 0)
    end if
    if event.code == "ArrowLeft" then
      set step to point(0 - 10, 0)
    end if
    if event.code == "ArrowDown" then
      set step to point(0, 10)
    end if
    if event.code == "ArrowUp" then
      set step to point(0, 0 - 10)
    end if
    set loc of sprite to spriteLoc(event.spriteId) + step
    send "check" to sprite probe
  end if
end

on spriteMessage
  if event.message == "check" then
    if within(event.spriteId, tile) then
      set color of sprite to "#11a673"
    else
      if intersects(event.spriteId, tile) then
        set color of sprite to "#f38a27"
      else
        set color of sprite to "#2764d7"
      end if
    end if
  end if
end`;

/** White pixels form the upper half of the notch, transparent pixels the lower half. */
export function createStudioMatteExample(name: string) {
  const { graph, studio, add, block } = interactiveExample(name, 'Test bench', {
    widthPx: 640,
    heightPx: 360,
    background: '#eef4f3',
  });
  graph.diagram.description =
    'Drag the blue disc across a notched tile. Its color follows the painted surface.';
  function label(text: string, centerY: number, size: number, color: string, x = 22, width = 192) {
    // Match Stage's 1.5 line spacing and allow for the inset above and below the text.
    const height = Math.ceil(1.5 * size) + 18;
    add(
      text,
      {
        kind: 'text',
        text,
        style: {
          fontWeight: 'bold',
          fontSizePx: size,
          textAlign: 'left',
          color,
          background: 'transparent',
        },
      },
      x,
      centerY - height / 2,
      width,
      height,
    );
  }
  block('Panel', '#ffffff', 0, 0, 222, 360);
  label('Matte lab', 49, 28, '#193d4a');
  label('Drag the disc or', 96, 16, '#47636d');
  label('use the arrow keys.', 118, 16, '#47636d');
  block('Divider', '#d6e5e3', 22, 151, 172, 2);
  for (const [i, [text, fill]] of [
    ['Clear', '#2764d7'],
    ['Touching', '#f38a27'],
    ['Inside', '#11a673'],
  ].entries()) {
    const y = 178 + i * 46;
    add(
      text + ' indicator',
      { kind: 'shape', shape: 'ellipse', style: { fill, strokeWidthPx: 0 } },
      24,
      y + 6,
      20,
      20,
    );
    label(text, y + 16, 17, '#193d4a', 58, 148);
  }
  const bounds = block('Motion bounds', '#eef4f3', 232, 12, 356, 296);
  const assetId = uuid();
  studio.assets.push({
    id: assetId,
    formatVersion: 1,
    mime: 'image/png',
    encoding: 'base64',
    data: tile.slice('data:image/png;base64,'.length),
    byteLength: 2095,
    widthPx: 300,
    heightPx: 240,
    sha256: '099a5e78006cc3abac1fda291a836152dcc83da3ea57797d5add0539869ce170',
  });
  const target = add('Tile', { kind: 'asset', assetId }, 280, 60, 300, 240);
  studio.sprites.at(-1)!.matte = true;
  const probe = add(
    'Probe',
    {
      kind: 'shape',
      shape: 'ellipse',
      style: { fill: '#2764d7', stroke: '#ffffff', strokeWidthPx: 3 },
    },
    340,
    160,
    40,
    40,
  );
  studio.sprites.at(-1)!.matte = true;
  studio.spans.at(-1)!.moveable = true;
  const definitionId = uuid();
  graph.diagram.settings.behaviors = {
    bindings: [],
    definitions: [{ id: definitionId, name: 'Check fit', version: 4, source }],
  };
  studio.behaviorInstances = [
    {
      id: uuid(),
      definitionId,
      spriteId: probe,
      enabled: true,
      parameters: { tile: target, probe, bounds },
    },
  ];
  return withStudioProject(graph, studio);
}
