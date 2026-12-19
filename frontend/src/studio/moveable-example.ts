import { withStudioProject } from './authoring';
import { interactiveExample } from './interactive-example';
import parcel from './template-fixtures/parcel.png?inline';

const uuid = () => crypto.randomUUID();

const source = `parameter rail as text

on spriteEntered
  set constraint of sprite to rail
end

on spritePointer
  if event.phase != "up" and event.phase != "upOutside" then
    pass
  end if
  if event.button == "primary" and moveableSprite(event.spriteId) == true then
    if spriteX(event.spriteId) >= 484 then
      clear constraint of sprite
      set position of sprite to 520, 262
      set moveableSprite of sprite to false
      draw ellipse "Seal" at 538, 215 size 36, 36 color "#007561"
      draw line "Check left" from 547, 233 to 554, 240 width 4 color "#ffffff"
      draw line "Check right" from 554, 240 to 565, 226 width 4 color "#ffffff"
    end if
  end if
end`;

export function createStudioMoveableExample(name: string) {
  const { graph, studio, add, block, place } = interactiveExample(name, 'Dispatch', {
    widthPx: 640,
    heightPx: 360,
    background: '#f7f4ed',
  });
  graph.diagram.description =
    'Drag two copies of a parcel. The upper one moves freely. The lower one follows a rail and locks when delivered.';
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
      38,
    );
  }
  block('Banner', '#103c40', 0, 0, 640, 65);
  label('Parcel sorting', 14, 14, 212, 24, '#ffffff');
  label('Drag each box to the right', 300, 14, 326, 17, '#ade9d8');
  function lane(y: number, title: string) {
    block('Belt', '#e3ece8', 58, y - 52, 524, 104);
    block('Dock', '#a8dec9', 464, y - 52, 118, 104);
    for (let i = 0; i < 5; i++) {
      const left = 205 + i * 48;
      block('Roller', '#cedfda', left, y - 46, 6, 92);
    }
    label(title, 32, y + 51, 175, 14, '#33595a');
    label('DROP', 458, y + 51, 128, 14, '#006955');
  }
  lane(126, 'Free movement');
  lane(262, 'Lock on delivery');
  const rail = block('Rail', '#67938b', 118, 261, 402, 2);
  const assetId = uuid();
  studio.assets.push({
    id: assetId,
    formatVersion: 1,
    mime: 'image/png',
    encoding: 'base64',
    data: parcel.slice('data:image/png;base64,'.length),
    byteLength: 3254,
    widthPx: 192,
    heightPx: 152,
    sha256: '2a9d19dc304d4b0cf2c3643f7ae2226bbe2adf719b880bc17704b231d03039e7',
  });
  const castId = uuid();
  studio.cast.push({ id: castId, name: 'Parcel', content: { kind: 'asset', assetId } });
  function box(title: string, center: number) {
    const id = place(title, castId, 70, center - 38, 96, 76);
    studio.spans[studio.spans.length - 1].moveable = true;
    return id;
  }
  box('Free parcel', 126);
  const guided = box('Rail parcel', 262);
  const definitionId = uuid();
  graph.diagram.settings.behaviors = {
    bindings: [],
    definitions: [{ id: definitionId, name: 'Confirm delivery', version: 4, source }],
  };
  studio.behaviorInstances = [
    { id: uuid(), definitionId, spriteId: guided, parameters: { rail }, enabled: true },
  ];
  return withStudioProject(graph, studio);
}
