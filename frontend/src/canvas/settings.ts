import { behaviorDiagramSettings } from '../behaviors/language-contract';
import type { Graph } from '../model/types';

export type CanvasSetting = keyof typeof behaviorDiagramSettings;

export function canvasSetting(graph: Graph, setting: CanvasSetting): boolean {
  const { key, default: fallback } = behaviorDiagramSettings[setting];
  return graph.diagram.settings[key] ?? fallback;
}

export function setCanvasSetting(graph: Graph, setting: CanvasSetting, enabled: boolean): Graph {
  const { key } = behaviorDiagramSettings[setting];
  if (canvasSetting(graph, setting) === enabled) return graph;
  return {
    ...graph,
    diagram: {
      ...graph.diagram,
      settings: { ...graph.diagram.settings, [key]: enabled },
    },
  };
}
