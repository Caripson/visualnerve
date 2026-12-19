import { withStudioProject } from './authoring';
import { interactiveExample } from './interactive-example';

export const sunriseSource = `property center as number = 350
property level as number = 151

on startMovie
  draw rectangle "Sky" at 0, 0 size 640, 210 color "#ffddac"
  draw ellipse "Glow" at center - 85, level - 85 size 170, 170 color "#fbc47e"
  draw ellipse "Sun" at center - 64, level - 64 size 128, 128 color "#ff6d35"
  draw line "Cloud 1" from 67, 75 to 170, 75 width 5 color "#fff3d9"
  draw line "Cloud 2" from 115, 86 to 219, 86 width 3 color "#fff3d9"
  draw line "Cloud 3" from 467, 124 to 564, 124 width 5 color "#fff3d9"
  draw ellipse "North ridge" at -80, 148 size 365, 136 color "#73a9a0"
  draw ellipse "Headland" at 408, 154 size 348, 141 color "#45848a"
  draw ellipse "Woodland" at -124, 169 size 319, 135 color "#225a63"
  draw ellipse "Bluff" at 500, 177 size 308, 129 color "#163f4b"
  draw rectangle "Sea" at 0, 209 size 640, 151 color "#175665"
  draw line "Horizon" from 0, 209 to 640, 209 width 3 color "#fce6ae"
  draw line "Light 1" from center - 51, 218 to center + 47, 218 width 5 color "#fff0b5"
  draw line "Light 2" from center - 30, 230 to center + 56, 230 width 4 color "#fda653"
  draw line "Light 3" from center - 43, 242 to center + 16, 242 width 5 color "#fff0b5"
  draw line "Light 4" from center - 15, 257 to center + 29, 257 width 4 color "#ff9b56"
  draw line "Light 5" from center - 20, 274 to center + 10, 274 width 3 color "#ffe298"
  draw line "Wave 1" from 59, 259 to 187, 259 width 3 color "#35838a"
  draw line "Wave 2" from 488, 284 to 580, 284 width 4 color "#35838a"
  draw line "Wave 3" from 169, 308 to 259, 308 width 4 color "#35838a"
  draw line "Wing 1" from 440, 63 to 456, 70 width 4 color "#163f4b"
  draw line "Wing 2" from 454, 70 to 470, 62 width 4 color "#163f4b"
  draw line "Wing 3" from 482, 44 to 493, 49 width 3 color "#163f4b"
  draw line "Wing 4" from 492, 49 to 504, 43 width 3 color "#163f4b"
end

on moviePointer
  local moving as boolean = false
  if event.phase == "down" then
    set moving to true
  end if
  if event.phase == "drag" then
    set moving to true
  end if
  if moving and event.button == "primary" then
    set center to max(68, min(572, event.x))
    set level to max(68, min(207, event.y))
    draw ellipse "Glow" at center - 85, level - 85 size 170, 170 color "#fbc47e"
    draw ellipse "Sun" at center - 64, level - 64 size 128, 128 color "#ff6d35"
    draw line "Light 1" from center - 51, 218 to center + 47, 218 width 5 color "#fff0b5"
    draw line "Light 2" from center - 30, 230 to center + 56, 230 width 4 color "#fda653"
    draw line "Light 3" from center - 43, 242 to center + 16, 242 width 5 color "#fff0b5"
    draw line "Light 4" from center - 15, 257 to center + 29, 257 width 4 color "#ff9b56"
    draw line "Light 5" from center - 20, 274 to center + 10, 274 width 3 color "#ffe298"
  end if
end`;

export function createStudioSunriseExample(name: string) {
  const { graph, studio } = interactiveExample(name, 'First light', {
    widthPx: 640,
    heightPx: 360,
    background: '#ffddac',
  });
  graph.diagram.description =
    'Press Play to paint the scene from one movie script. Drag across the sky to move the sun.';
  const definitionId = crypto.randomUUID();
  graph.diagram.settings.behaviors = {
    definitions: [{ id: definitionId, version: 4, name: 'First light', source: sunriseSource }],
    bindings: [],
  };
  studio.movieBehaviors = [
    { id: crypto.randomUUID(), definitionId, enabled: true, parameters: {} },
  ];
  return withStudioProject(graph, studio);
}
