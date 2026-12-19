import { withStudioProject } from './authoring';
import { interactiveExample } from './interactive-example';
import harbor from './template-fixtures/harbor.png?inline';

const uuid = () => crypto.randomUUID();

const navigate = `parameter bounds as text
parameter mirror as text

on spriteEntered
  set constraint of sprite to bounds
  send "sync" to sprite mirror
end

on spritePointer
  if event.phase != "drag" and event.phase != "up" and event.phase != "upOutside" and event.phase != "cancel" then
    pass
  end if
  send "sync" to sprite mirror
end

on spriteKey
  if event.phase == "down" then
    local step as point = point(0, 0)
    if event.code == "ArrowRight" then
      set step to point(4, 0)
    end if
    if event.code == "ArrowLeft" then
      set step to point(0 - 4, 0)
    end if
    if event.code == "ArrowDown" then
      set step to point(0, 4)
    end if
    if event.code == "ArrowUp" then
      set step to point(0, 0 - 4)
    end if
    set loc of sprite to spriteLoc(event.spriteId) + step
    send "sync" to sprite mirror
  end if
end`;

const follow = `parameter dot as text
parameter mini as text
parameter view as text

on spriteMessage
  if event.message == "sync" then
    set rect of sprite to map(spriteRect(dot), spriteRect(mini), spriteRect(view))
    local center as point = spriteLoc(dot) + point(12, 12)
    local target as point = map(center, spriteRect(mini), spriteRect(view))
    draw line "North tick" from locH(target), spriteTop(view) - 12 to locH(target), spriteTop(view) width 4 color "#e34829"
    draw line "West tick" from spriteLeft(view) - 12, locV(target) to spriteLeft(view), locV(target) width 4 color "#e34829"
  end if
end`;

export function createStudioMinimapExample(name: string) {
  const { graph, studio, add, block, place } = interactiveExample(name, 'Harbor', {
    widthPx: 640,
    heightPx: 360,
    background: '#f8f6ed',
  });
  graph.diagram.description =
    'Drag a marker around the harbor. Its twin follows on the larger map.';
  function label(text: string, x: number, y: number, width: number, size: number, color: string) {
    add(
      text,
      {
        kind: 'text',
        text,
        style: {
          fontWeight: 'bold',
          fontSizePx: size,
          textAlign: 'center',
          color,
          background: 'transparent',
        },
      },
      x,
      y,
      width,
      40,
    );
  }
  block('Banner', '#123f48', 0, 0, 640, 60);
  label('Map explorer', 8, 10, 210, 24, '#ffffff');
  label('Drag the red dot on the small map', 218, 10, 420, 18, '#b8ede1');
  label('Harbor overview', 6, 82, 224, 18, '#123f48');
  label('Arrow keys to nudge', 4, 260, 228, 15, '#346571');
  block('Overview border', '#123f48', 25, 125, 186, 126);
  block('Detail border', '#123f48', 249, 85, 366, 246);
  // A shape registers at its upper left. Inset the far edges by the marker's diameter.
  const bounds = block('Marker bounds', '#123f48', 28, 128, 156, 96);
  const assetId = uuid();
  studio.assets.push({
    id: assetId,
    formatVersion: 1,
    mime: 'image/png',
    encoding: 'base64',
    data: harbor.slice('data:image/png;base64,'.length),
    byteLength: 24945,
    widthPx: 720,
    heightPx: 480,
    sha256: '9a35ca9c145536a1303cfccb7a02ef51ed1fa6f08400a05734158b0bb19ba1f5',
  });
  const mapId = uuid();
  studio.cast.push({ id: mapId, name: 'Harbor', content: { kind: 'asset', assetId } });
  const mini = place('Small map', mapId, 28, 128, 180, 120);
  const view = place('Large map', mapId, 252, 88, 360, 240);
  const markerId = uuid();
  studio.cast.push({
    id: markerId,
    name: 'Marker',
    content: {
      kind: 'shape',
      shape: 'ellipse',
      style: { fill: '#e34829', stroke: '#ffffff', strokeWidthPx: 3 },
    },
  });
  const dot = place('Mini marker', markerId, 70, 162, 24, 24);
  studio.spans.at(-1)!.moveable = true;
  const mirror = place('Large marker', markerId, 348, 168, 24, 24);
  const controller = uuid();
  const follower = uuid();
  graph.diagram.settings.behaviors = {
    bindings: [],
    definitions: [
      { id: controller, name: 'Navigate', version: 4, source: navigate },
      { id: follower, name: 'Follow marker', version: 4, source: follow },
    ],
  };
  studio.behaviorInstances = [
    {
      id: uuid(),
      definitionId: controller,
      spriteId: dot,
      parameters: { bounds, mirror },
      enabled: true,
    },
    {
      id: uuid(),
      definitionId: follower,
      spriteId: mirror,
      parameters: { dot, mini, view },
      enabled: true,
    },
  ];
  return withStudioProject(graph, studio);
}
