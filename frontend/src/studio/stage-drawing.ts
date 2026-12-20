import { paletteColor, type StudioPaletteMap } from './score-palettes';
import type { StudioDrawing } from './behavior-runtime';

// Both the live SVG and the SVG used for raster export use Stage coordinates.
// The command origin is the upper left of an ellipse's bounding box.
export function studioDrawingShape(drawing: StudioDrawing, palette?: StudioPaletteMap) {
  const { x, y, width } = drawing;
  const color = paletteColor(drawing.color, palette);
  switch (drawing.kind) {
    case 'drawLine':
      return {
        tag: 'line' as const,
        geometry: { x1: x, y1: y, x2: drawing.x2, y2: drawing.y2 },
        stroke: color,
        strokeWidth: width,
      };
    case 'drawEllipse': {
      const rx = width / 2,
        ry = drawing.height / 2;
      return { tag: 'ellipse' as const, geometry: { cx: x + rx, cy: y + ry, rx, ry }, fill: color };
    }
    case 'drawRectangle':
      return {
        tag: 'rect' as const,
        geometry: { x, y, width, height: drawing.height },
        fill: color,
      };
  }
}
