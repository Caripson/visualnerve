import { withStudioProject } from './authoring';
import type { CastContent } from './document';
import { artwork, oval, path } from './example-vector';
import { interactiveExample } from './interactive-example';

const source = `property count as number = 0
property x as number = 0
property y as number = 0

on startMovie
  set mouseDownScript to "plot"
  set mouseUpScript to "light"
  set keyUpScript to "reset"
  place sprite 1 from member "Count" at 588, 24 size 108, 48
  place sprite 2 from member "Hint" at 22, 380 size 482, 34
  place sprite 3 from member "Restart" at 554, 378 size 144, 38
  draw line "base" from 32, 365 to 688, 365 width 1 color "#567294"
end

on primaryPointer "plot"
  if event.button == "primary" and event.y > 94 and event.y < 360 then
    if count > 0 and x == event.x and y == event.y then
      stopEvent
    else
      if count > 0 then
        draw line concat("link", asText(count)) from x, y to event.x, event.y width 3 color "#70dee0"
      end if
      set x to event.x
      set y to event.y
      set count to count + 1
      draw ellipse concat("star", asText(count)) at x - 8, y - 8 size 16, 16 color "#ffe498"
      set text of sprite 1 to concat(asText(count), "  /  6")
      if count == 6 then
        set mouseDownScript to ""
        set text of sprite 2 to "Your constellation is complete!"
      else
        set text of sprite 2 to "Click to connect the next star."
      end if
    end if
  else
    pass
  end if
end

on primaryPointer "light"
  if event.button == "primary" and count > 0 then
    local name as text = asText(count)
    draw line concat("v", name) from x, y - 15 to x, y + 15 width 2 color "#fff5c8"
    draw line concat("h", name) from x - 15, y to x + 15, y width 2 color "#fff5c8"
    if count == 6 then
      set mouseUpScript to ""
    end if
  end if
end

on primaryKey "reset"
  if event.code == "KeyR" then
    start timer "clear" after 1 ms handler "wipe"
  else
    pass
  end if
end

on moviePointer
  if event.phase == "down" and event.button == "primary" and spriteChannel(event.spriteId) == 3 then
    start timer "clear" after 1 ms handler "wipe"
  end if
end

on timer "wipe"
  flushInputEvents()
  local i as number = 1
  repeat 6
    local label as text = asText(i)
    erase drawing concat("link", label)
    erase drawing concat("star", label)
    erase drawing concat("v", label)
    erase drawing concat("h", label)
    set i to i + 1
  end repeat
  set count to 0
  set text of sprite 1 to "0  /  6"
  set text of sprite 2 to "Click the sky to start."
  set mouseDownScript to "plot"
  set mouseUpScript to "light"
end`;

export function createStudioConstellationExample(name: string) {
  const { graph, studio, add } = interactiveExample(name, 'Night sky', {
    widthPx: 720,
    heightPx: 432,
    background: '#091630',
  });
  graph.diagram.description =
    'Click six points in the night sky to draw a constellation. Press R or click Restart to clear it.';
  add(
    'Sky',
    artwork([path(true, [0, 0], [720, 0], [720, 432], [0, 432])], {
      kind: 'linear',
      start: '#091630',
      end: '#254472',
      angle: 90,
      cycles: 1,
      offsetX: 0,
      offsetY: 0,
      spread: 100,
    }),
    0,
    0,
    720,
    432,
  );
  add(
    'Dust',
    artwork(
      Array.from({ length: 44 }, (_, i) =>
        oval(16 + ((i * 283) % 688), 98 + ((i * i * 31 + i * 79) % 255), 0.7 + (i % 4) * 0.36),
      ),
      '#fff5c3',
    ),
    0,
    0,
    720,
    432,
  );
  const label = (
    text: string,
    fontSizePx: number,
    color: string,
    background = 'transparent',
  ): CastContent => ({
    kind: 'text',
    text,
    style: { fontWeight: 'bold', textAlign: 'center', color, background, fontSizePx },
  });
  add('Series', label('VISUAL NERVE   /   DRAWING', 12, '#50e1bf'), 18, 12, 230, 26);
  add('Title', label('Draw a constellation', 32, '#fff6dd'), 16, 33, 356, 58);
  const member = (name: string, content: CastContent) =>
    studio.cast.push({ id: crypto.randomUUID(), name, content });
  member('Restart', label('R   Restart', 15, '#50e1bf', '#102344'));
  member('Count', label('0  /  6', 22, '#ffecaa', '#132f52'));
  member('Hint', label('Click the sky to start.', 17, '#fff6dd'));
  const id = crypto.randomUUID();
  graph.diagram.settings.behaviors = {
    definitions: [{ id, name: 'Starlight', version: 4, source }],
    bindings: [],
  };
  studio.movieBehaviors = [
    { id: crypto.randomUUID(), definitionId: id, enabled: true, parameters: {} },
  ];
  return withStudioProject(graph, studio);
}
