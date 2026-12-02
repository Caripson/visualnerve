import type { Graph } from '../model/types';
import { validateDrawingLayer } from '../model/validation';
import { getDrawingLayer, type DrawingLayer, type DrawingStroke } from './types';

export function appendDrawingStroke(graph: Graph, stroke: DrawingStroke): Graph {
  const previous = getDrawingLayer(graph.diagram.settings.drawing);
  const drawing: DrawingLayer = {
    version: 1,
    visible: true,
    strokes: [
      ...(previous?.strokes ?? []),
      { ...stroke, points: stroke.points.map(([x, y]) => [x, y]) },
    ],
  };
  validateDrawingLayer(drawing);
  return {
    ...graph,
    diagram: { ...graph.diagram, settings: { ...graph.diagram.settings, drawing } },
  };
}
