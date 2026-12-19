import { blankGraph } from '../model/types';
import { withStudioProject } from './authoring';
import { emptyStudioProject, type CastContent } from './document';

const uuid = () => crypto.randomUUID();

export const sliderSource = `parameter rail as text
parameter handle as text
parameter sun as text
property grabOffset as number = 0

on spritePointer
  if event.phase == "down" and event.button == "primary" then
    set grabOffset to event.x - spriteX(handle) - 16
  end if
  if event.phase == "drag" and event.button == "primary" then
    local center as number = constrainH(rail, event.x - grabOffset)
    set x of sprite to center - 16
    local distance as number = center - spriteLeft(rail)
    local length as number = spriteRight(rail) - spriteLeft(rail)
    send "height" to sprite sun with round(distance * 100 / max(1, length))
  end if
end

on spriteKey
  if event.phase == "down" then
    local stride as number = 5
    if event.shift then
      set stride to 1
    end if
    local delta as number = 0
    if event.code == "ArrowLeft" then
      set delta to 0 - stride
    end if
    if event.code == "ArrowRight" then
      set delta to stride
    end if
    if delta != 0 then
      local length as number = spriteRight(rail) - spriteLeft(rail)
      local distance as number = spriteX(handle) + 16 - spriteLeft(rail)
      local level as number = max(0, min(100, round(distance * 100 / max(1, length)) + delta))
      set x of sprite to spriteLeft(rail) + round(level * length / 100) - 16
      send "height" to sprite sun with level
    end if
  end if
end

on spriteActivated
  if event.input != "pointer" and event.input != "touch" then
    local length as number = spriteRight(rail) - spriteLeft(rail)
    local distance as number = spriteX(handle) + 16 - spriteLeft(rail)
    local level as number = round(distance * 100 / max(1, length)) + 25
    if level > 100 then
      set level to 0
    end if
    set x of sprite to spriteLeft(rail) + round(level * length / 100) - 16
    send "height" to sprite sun with level
  end if
end`;

export const sunSource = `on spriteMessage
  if event.message == "height" and event.payloadType == "number" then
    set y of sprite to 132 - event.numberValue
    if event.numberValue < 30 then
      set color of sprite to "#ff8953"
    else
      set color of sprite to "#ffce62"
    end if
  end if
end`;

/** Every part of the example remains editable as ordinary Cast artwork and Score spans. */
export function createStudioSliderExample(name: string) {
  const graph = blankGraph(name, 'freeform');
  const studio = emptyStudioProject();
  const sceneId = uuid();
  const frameCount = 1800;
  graph.diagram.description =
    'Drag the handle along the rail. A message moves the sun and changes its color near the horizon.';
  studio.stageFrame = { widthPx: 500, heightPx: 320, background: '#143e49' };
  studio.scenes.push({ id: sceneId, name: 'Daylight', frameCount });
  studio.cues = [{ id: uuid(), sceneId, frame: 0, action: { kind: 'wait', signal: 'finish' } }];
  function add(
    name: string,
    content: CastContent,
    xPx: number,
    yPx: number,
    widthPx: number,
    heightPx: number,
  ) {
    const id = uuid(),
      castId = uuid(),
      channelId = uuid();
    studio.cast.push({ id: castId, name, content });
    studio.sprites.push({
      id,
      castId,
      name,
      opacity: 1,
      transform: { xPx, yPx, widthPx, heightPx, rotationRad: 0 },
    });
    studio.channels.push({ id: channelId, name, sceneId });
    studio.spans.push({ id: uuid(), channelId, spriteId: id, firstFrame: 0, endFrame: frameCount });
    return id;
  }
  function block(name: string, fill: string, x: number, y: number, width: number, height: number) {
    return add(
      name,
      { kind: 'shape', shape: 'rectangle', style: { fill, stroke: fill, strokeWidthPx: 0 } },
      x,
      y,
      width,
      height,
    );
  }
  function label(text: string, x: number, y: number, width: number, fontSizePx: number) {
    add(
      text,
      {
        kind: 'text',
        text,
        style: { color: '#19494b', fontWeight: 'bold', fontSizePx, textAlign: 'center' },
      },
      x,
      y - 6,
      width,
      44,
    );
  }

  const sun = add(
    'Sun',
    { kind: 'shape', shape: 'ellipse', style: { fill: '#ffce62', strokeWidthPx: 0 } },
    208,
    82,
    84,
    84,
  );
  block('Sea', '#236575', 0, 153, 500, 43);
  block('Reflection', '#ffce62', 210, 157, 80, 3);
  block('Ripple', '#f7b467', 232, 167, 48, 2);
  block('Glint', '#f7b467', 219, 176, 26, 2);
  block('Panel', '#ffffff', 0, 196, 500, 124);
  label('Drag the handle to lift the sun', 30, 205, 440, 18);
  const rail = block('Rail', '#aac6c1', 100, 263, 300, 6);
  label('Low', 12, 250, 70, 15);
  label('High', 418, 250, 70, 15);
  const handle = add(
    'Handle',
    {
      kind: 'shape',
      shape: 'ellipse',
      style: { fill: '#007963', stroke: '#ffffff', strokeWidthPx: 3 },
    },
    234,
    250,
    32,
    32,
  );
  const slider = uuid(),
    lift = uuid();
  graph.diagram.settings.behaviors = {
    definitions: [
      { id: slider, version: 4, name: 'Slide along the rail', source: sliderSource },
      { id: lift, version: 4, name: 'Raise the sun', source: sunSource },
    ],
    bindings: [],
  };
  studio.behaviorInstances = [
    {
      id: uuid(),
      definitionId: slider,
      spriteId: handle,
      enabled: true,
      parameters: { rail, handle, sun },
    },
    { id: uuid(), definitionId: lift, spriteId: sun, enabled: true, parameters: {} },
  ];
  return withStudioProject(graph, studio);
}
