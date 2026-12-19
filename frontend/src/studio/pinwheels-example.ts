import type { CastContent } from './document';
import { interactiveExample } from './interactive-example';
import { withStudioProject } from './authoring';

const rightWheel = `place sprite 20 from member "Post" at 461, 161 size 8, 118
place sprite 21 from member "Blue vane" at 384, 143 size 162, 36
place sprite 22 from member "Green vane" at 384, 143 size 162, 36
place sprite 23 from member "Red vane" at 384, 143 size 162, 36
place sprite 24 from member "Hub" at 452, 148 size 26, 26
set angle of sprite 22 to 60
set angle of sprite 23 to 120`;

const pinwheelSource = `property first as number = 0
property second as number = 0
property spinLeft as boolean = true
property spinRight as boolean = true
property pair as boolean = true

on startMovie
  place sprite 1 from member "Sun" at 290, 28 size 60, 60
  place sprite 2 from member "Far bank" at -80, 207 size 540, 186
  place sprite 3 from member "Near bank" at 212, 214 size 564, 192
  place sprite 4 from member "Field" at 0, 266 size 640, 94
  place sprite 10 from member "Post" at 171, 142 size 8, 137
  place sprite 11 from member "Blue vane" at 74, 120 size 202, 44
  place sprite 12 from member "Green vane" at 74, 120 size 202, 44
  place sprite 13 from member "Red vane" at 74, 120 size 202, 44
  place sprite 14 from member "Hub" at 160, 127 size 30, 30
  set angle of sprite 12 to 60
  set angle of sprite 13 to 120
  ${rightWheel.replaceAll('\n', '\n  ')}
  place sprite 30 from member "Switch" at 238, 298 size 164, 40
  place sprite 31 from member "Caption" at 84, 294 size 182, 44
  place sprite 32 from member "Caption" at 374, 294 size 182, 44
  start timer "Breeze" every 50 ms
end

on timer
  if spinLeft then
    set first to (first + 4) % 180
    set angle of sprite 11 to first
    set angle of sprite 12 to first + 60
    set angle of sprite 13 to first + 120
  end if
  if spinRight and pair then
    set second to (second + 7) % 180
    set angle of sprite 21 to 0 - second
    set angle of sprite 22 to 60 - second
    set angle of sprite 23 to 120 - second
  end if
end

on moviePointer
  if event.phase == "down" and event.button == "primary" then
    local targetChannel as number = spriteChannel(event.spriteId)
    if targetChannel >= 10 and targetChannel <= 14 then
      if spinLeft then
        set spinLeft to false
        set text of sprite 31 to "Stopped"
      else
        set spinLeft to true
        set text of sprite 31 to "Spinning"
      end if
    end if
    if targetChannel >= 20 and targetChannel <= 24 then
      if spinRight then
        set spinRight to false
        set text of sprite 32 to "Stopped"
      else
        set spinRight to true
        set text of sprite 32 to "Spinning"
      end if
    end if
    if targetChannel == 30 then
      if pair then
        remove sprite 20
        remove sprite 21
        remove sprite 22
        remove sprite 23
        remove sprite 24
        set visible of sprite 32 to false
        set text of sprite 30 to "Add right wheel"
        set pair to false
      else
        ${rightWheel.replaceAll('\n', '\n        ')}
        set text of sprite 30 to "Remove right"
        set visible of sprite 32 to true
        set text of sprite 32 to "Spinning"
        set pair to true
        set second to 0
        set spinRight to true
      end if
    end if
  end if
end`;

export function createStudioPinwheelsExample(name: string) {
  const { graph, studio } = interactiveExample(name, 'Breeze', {
    widthPx: 640,
    heightPx: 360,
    background: '#fff4db',
  });
  graph.diagram.description =
    'Click a wheel to stop or restart it. Remove and rebuild the right wheel with the same Cast members.';
  function member(name: string, content: CastContent) {
    studio.cast.push({ id: crypto.randomUUID(), name, content });
  }
  function shape(name: string, fill: string, shape: 'ellipse' | 'rectangle' = 'ellipse') {
    member(name, { kind: 'shape', shape, style: { fill, strokeWidthPx: 0 } });
  }
  shape('Sun', '#ffcc57');
  shape('Far bank', '#a6cfb2');
  shape('Near bank', '#5ba592');
  shape('Field', '#12515a', 'rectangle');
  shape('Post', '#163848', 'rectangle');
  shape('Blue vane', '#275e92');
  shape('Green vane', '#129c8a');
  shape('Red vane', '#ed6945');
  member('Hub', {
    kind: 'shape',
    shape: 'ellipse',
    style: { fill: '#ffcf56', stroke: '#fff8eb', strokeWidthPx: 4 },
  });
  member('Caption', {
    kind: 'text',
    text: 'Spinning',
    style: { textAlign: 'center', color: '#ffffff', fontSizePx: 16, background: 'transparent' },
  });
  member('Switch', {
    kind: 'text',
    text: 'Remove right',
    style: {
      textAlign: 'center',
      color: '#153e4c',
      background: '#ffda7c',
      fontWeight: 'bold',
      fontSizePx: 15,
    },
  });
  const id = crypto.randomUUID();
  graph.diagram.settings.behaviors = {
    definitions: [{ id, version: 4, name: 'Breeze', source: pinwheelSource }],
    bindings: [],
  };
  studio.movieBehaviors = [
    { id: crypto.randomUUID(), definitionId: id, enabled: true, parameters: {} },
  ];
  return withStudioProject(graph, studio);
}
