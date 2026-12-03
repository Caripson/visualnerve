import { useEffect, useRef, type RefObject } from 'react';
import type { Graph } from '../model/types';
import { setStudioExplainHost } from '../presentation/service';
import type { StudioRunState } from '../simulation/protocol';
import { simulationService, type StudioSimulationStart } from '../simulation/service';
import { useEditor } from '../state/editor';
import { workspace } from '../storage/workspace';
import { getStudioProject } from './document';

function waitForStudioState(
  diagramId: string,
  runId: string,
  signal: AbortSignal,
  ready: (state: StudioRunState) => boolean,
) {
  return new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      unsubscribe();
      signal.removeEventListener('abort', abort);
    };
    const finish = (error?: unknown) => {
      cleanup();
      if (error === undefined) resolve();
      else reject(error);
    };
    const abort = () =>
      finish(signal.reason ?? new DOMException('Explain was cancelled.', 'AbortError'));
    const inspect = () => {
      const current = simulationService.studioView(diagramId);
      if (!current || current.id !== runId) finish(new Error('The Explain Score run ended.'));
      else if (current.state?.behaviorFault) finish(new Error(current.state.behaviorFault.message));
      else if (current.error) finish(new Error(current.error));
      else if (current.state && ready(current.state)) finish();
      else if (current.state?.status === 'failed' || current.state?.status === 'completed')
        finish(
          new Error(current.state.message || 'The Score run ended before entering this step.'),
        );
    };
    const timer = setTimeout(
      () => finish(new Error('Score did not confirm the Explain step.')),
      10000,
    );
    const unsubscribe = simulationService.subscribe(inspect);
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) abort();
    else inspect();
  });
}

export function useStudioExplainPlayback(
  diagramId: string,
  queue: RefObject<Promise<void>>,
  startOptions: (graph: Graph) => StudioSimulationStart,
) {
  const options = useRef(startOptions);
  options.current = startOptions;

  useEffect(() => {
    const enqueue = (signal: AbortSignal, work: () => Promise<void>) => {
      const next = queue.current.then(() => {
        signal.throwIfAborted();
        if (useEditor.getState().graph?.diagram.id !== diagramId)
          throw new Error('Open the Explain diagram first.');
        return work();
      });
      queue.current = next.catch(() => undefined);
      return next;
    };
    const wait = (runId: string, signal: AbortSignal, ready: (state: StudioRunState) => boolean) =>
      waitForStudioState(diagramId, runId, signal, ready);

    return setStudioExplainHost({
      enterStep: (step, signal, reason) =>
        enqueue(signal, async () => {
          const existing = simulationService.studioView(diagramId);
          if (existing?.state?.behaviorFault) throw new Error(existing.state.behaviorFault.message);
          const score = step.score;
          if (!score) {
            if (existing && reason === 'restart') {
              await simulationService.controlStudio(diagramId, existing.id, {
                kind: 'studio-reset',
              });
              await wait(
                existing.id,
                signal,
                (state) => state.status === 'paused' && !state.score.started,
              );
            } else if (
              existing &&
              step.pauseForExperiment &&
              existing.state?.status === 'running'
            ) {
              await simulationService.controlStudio(diagramId, existing.id, {
                kind: 'studio-pause',
              });
              await wait(existing.id, signal, (state) => state.status === 'paused');
            }
            return;
          }

          if (existing && score.mode === 'continue' && reason !== 'restart') {
            if (
              existing.error ||
              existing.state?.status === 'completed' ||
              existing.state?.status === 'failed'
            )
              throw new Error('The Score run ended. Begin again or choose a step that resets it.');
            if (!existing.project.markers?.some(({ id }) => id === score.markerId))
              throw new Error(
                'The marker was added after this run started. Choose a step that resets Score.',
              );
            const sequence =
              (existing.state?.inputs.length ?? 0) + (existing.state?.pendingInputs ?? 0);
            await simulationService.controlStudio(diagramId, existing.id, {
              kind: 'studio-explain-marker',
              markerId: score.markerId,
              pause: step.pauseForExperiment,
            });
            await wait(
              existing.id,
              signal,
              (state) =>
                (!step.pauseForExperiment || state.status === 'paused') &&
                state.inputs.some(
                  (entry) =>
                    entry.sequence > sequence &&
                    entry.intent.kind === 'goto' &&
                    entry.intent.markerId === score.markerId,
                ),
            );
            return;
          }

          await workspace.settled();
          signal.throwIfAborted();
          const graph = useEditor.getState().graph;
          if (!graph || graph.diagram.id !== diagramId)
            throw new Error('Open the Explain diagram first.');
          if (!getStudioProject(graph)?.markers?.some(({ id }) => id === score.markerId))
            throw new Error('The saved Score marker is missing.');
          const scenarioId = score.mode === 'reset' ? score.scenarioId : undefined;
          if (
            scenarioId !== undefined &&
            !graph.simulation?.scenarios.some(({ id }) => id === scenarioId)
          )
            throw new Error('The saved simulation scenario is missing.');
          const behaviorFault = simulationService.studioView(diagramId)?.state?.behaviorFault;
          if (behaviorFault) throw new Error(behaviorFault.message);
          if (existing) simulationService.stopStudio(diagramId, existing.id);
          const started = await simulationService.startStudio(graph, {
            ...options.current(graph),
            scenarioId,
            start: { markerId: score.markerId },
          });
          if (signal.aborted) {
            simulationService.stopStudio(diagramId, started.id);
            signal.throwIfAborted();
          }
          await simulationService.controlStudio(diagramId, started.id, {
            kind: 'studio-explain-marker',
            pause: step.pauseForExperiment,
          });
          await wait(
            started.id,
            signal,
            (state) =>
              state.score.started && (!step.pauseForExperiment || state.status === 'paused'),
          );
        }),
      setPaused: (_step, paused, signal) =>
        enqueue(signal, async () => {
          const existing = simulationService.studioView(diagramId);
          if (existing?.state?.behaviorFault) throw new Error(existing.state.behaviorFault.message);
          if (
            !existing ||
            existing.error ||
            existing.state?.status === 'completed' ||
            existing.state?.status === 'failed'
          )
            return;
          if (!paused && existing.state?.preview)
            await simulationService.controlStudio(diagramId, existing.id, {
              kind: 'studio-leave-preview',
            });
          signal.throwIfAborted();
          await simulationService.controlStudio(diagramId, existing.id, {
            kind: paused ? 'studio-pause' : 'studio-play',
          });
          await wait(
            existing.id,
            signal,
            (state) => state.status === (paused ? 'paused' : 'running'),
          );
        }),
    });
  }, [diagramId, queue]);
}
