import { createContext, useContext } from 'react';
import { useEditor } from '../state/editor';
import type { SimulationModel } from './types';
import { useSimulation, type SimulationDisplayView } from './useSimulation';
import { resolveSimulationRenderModel } from './render-model';

/** An explicit projection owns its model and run. The ordinary canvas uses the live lookup. */
export interface SimulationSummarySnapshot {
  diagramId: string;
  model?: SimulationModel;
  view?: SimulationDisplayView;
}
export const SimulationSummaryContext = createContext<SimulationSummarySnapshot | undefined>(
  undefined,
);

export function useSimulationSummary() {
  const snapshot = useContext(SimulationSummaryContext);
  const baseModel = useEditor((state) => (snapshot ? undefined : state.graph?.simulation));
  const diagramId = useEditor((state) =>
    snapshot ? snapshot.diagramId : state.graph?.simulation ? state.graph.diagram.id : undefined,
  );
  const live = useSimulation(snapshot ? undefined : diagramId);
  const view = snapshot ? snapshot.view : live;
  const model = snapshot
    ? snapshot.model
    : baseModel
      ? resolveSimulationRenderModel(view?.run.model ?? baseModel, view?.run.options)
      : undefined;
  return { diagramId, model, view };
}
