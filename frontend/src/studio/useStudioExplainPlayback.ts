import { useEffect, useRef, type RefObject } from 'react';
import { StorageError } from '../model/errors';
import type { Graph } from '../model/types';
import type { StudioExplainAuthority } from '../presentation/runtime';
import type { PresentationStep } from '../presentation/sequence';
import { setStudioExplainHost } from '../presentation/service';
import type { StudioControlCommand, StudioRunState } from '../simulation/protocol';
import {
  simulationService,
  StudioControlReset,
  type StudioSimulationStart,
  type StudioSimulationView,
} from '../simulation/service';
import { useEditor } from '../state/editor';
import { workspace } from '../storage/workspace';
import { getStudioProject, type StudioExplainStep } from './document';
import { sameStudioScoreStart } from './score-runtime';

function sameQueueSignals(
  left: StudioSimulationStart['queueSignals'],
  right: StudioSimulationStart['queueSignals'],
) {
  if (!left || !right) return left === right;
  return (
    left.upper === right.upper &&
    left.lower === right.lower &&
    left.upSignal === right.upSignal &&
    left.downSignal === right.downSignal &&
    left.closeReserveNodeId === right.closeReserveNodeId
  );
}

function usesOpeningCapture(run: StudioSimulationView, input: StudioSimulationStart) {
  const { opening } = run;
  return (
    run.options.scenarioId === input.scenarioId &&
    run.physicsScenarioId === input.physicsScenarioId &&
    opening.seed === input.seed &&
    opening.durationSeconds === input.durationSeconds &&
    !!opening.useModelBehaviors === !!input.useModelBehaviors &&
    sameStudioScoreStart(opening.start, input.start) &&
    sameQueueSignals(opening.queueSignals, input.queueSignals)
  );
}

function waitForStudioState(
  diagramId: string,
  runId: string,
  signal: AbortSignal,
  afterSnapshotId: number,
  ready: (state: StudioRunState, resetRevision: number) => boolean,
) {
  return new Promise<void>((resolve, reject) => {
    let debuggerRevision: number | undefined;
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
      if (!current || current.id !== runId)
        finish(new StorageError(409, 'The Explain Score run ended.'));
      else if (current.snapshotId > afterSnapshotId) {
        if (current.state?.behaviorFault)
          finish(new StorageError(409, current.state.behaviorFault.message));
        else if (current.error) finish(new StorageError(409, current.error));
        else if (debuggerRevision !== undefined && current.resetRevision !== debuggerRevision)
          finish(new StudioControlReset());
        else if (current.state && ready(current.state, current.resetRevision)) finish();
        else if (current.state?.status === 'failed' || current.state?.status === 'completed')
          finish(
            new StorageError(
              409,
              current.state.message || 'The Score run ended before entering this step.',
            ),
          );
        else if (current.debugPause) {
          // A breakpoint can interrupt an admitted marker or input before it commits.
          // Wait for that exact result after Continue, however long inspection takes.
          clearTimeout(timer);
          debuggerRevision = current.resetRevision;
        } else if (debuggerRevision !== undefined) {
          debuggerRevision = undefined;
          timer = deadline();
        }
      }
    };
    const deadline = () =>
      setTimeout(
        () => finish(new StorageError(409, 'Score did not confirm the Explain step.')),
        10000,
      );
    let timer = deadline();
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
  prepareView: (step: PresentationStep, signal: AbortSignal) => Promise<void>,
) {
  const options = useRef(startOptions);
  options.current = startOptions;
  const preparation = useRef(prepareView);
  preparation.current = prepareView;

  useEffect(() => {
    const mounted = new AbortController();
    const explainOperation = (signal: AbortSignal, authority?: StudioExplainAuthority) => {
      const combined = AbortSignal.any([
        mounted.signal,
        signal,
        ...(authority ? [authority.signal] : []),
      ]);
      const active = () => {
        combined.throwIfAborted();
        if (useEditor.getState().graph?.diagram.id !== diagramId)
          throw new StorageError(409, 'Open the Explain diagram first.');
      };
      const check = async () => {
        active();
        await authority?.check();
        active();
      };
      const beforeWrite: StudioExplainAuthority['beforeWrite'] | undefined =
        authority &&
        (async (scope) => {
          active();
          await authority.beforeWrite(scope);
          active();
        });
      return {
        check,
        beforeWrite,
        signal: combined,
        control: (runId: string, command: StudioControlCommand) =>
          simulationService.controlStudio(diagramId, runId, command, beforeWrite, combined),
        endRunForRestart: (runId: string) =>
          simulationService.controlStudio(
            diagramId,
            runId,
            { kind: 'studio-stop', reason: 'explain-restart' },
            beforeWrite,
            combined,
          ),
        wait: (
          runId: string,
          afterSnapshotId: number,
          ready: (state: StudioRunState, resetRevision: number) => boolean,
        ) => waitForStudioState(diagramId, runId, combined, afterSnapshotId, ready),
      };
    };
    const changePlayback = async (
      run: StudioSimulationView,
      paused: boolean,
      { control, wait, signal }: ReturnType<typeof explainOperation>,
    ) => {
      if (paused && run.debugPause) return;
      if (!paused && run.state?.preview) await control(run.id, { kind: 'studio-leave-preview' });
      signal.throwIfAborted();
      await control(run.id, { kind: paused ? 'studio-pause' : 'studio-play' });
      await wait(
        run.id,
        run.snapshotId,
        (state) => state.status === (paused ? 'paused' : 'running'),
      );
    };
    const applyMarkerlessPlayback = async (
      runId: string,
      step: StudioExplainStep,
      operation: ReturnType<typeof explainOperation>,
    ) => {
      const active = simulationService.studioView(diagramId);
      if (active?.id !== runId) throw new StorageError(409, 'The Explain Score run ended.');
      if (step.pauseForExperiment && active.state?.status === 'running')
        await changePlayback(active, true, operation);
      else if (
        !step.pauseForExperiment &&
        step.exploreControlIds?.length &&
        active.state?.status === 'paused'
      )
        await changePlayback(active, false, operation);
    };
    const enqueue = (
      signal: AbortSignal,
      authority: StudioExplainAuthority | undefined,
      work: (operation: ReturnType<typeof explainOperation>) => Promise<void>,
    ) => {
      const operation = explainOperation(signal, authority);
      const next = queue.current.then(async () => {
        await operation.check();
        await work(operation);
        await operation.check();
      });
      queue.current = next.catch(() => undefined);
      return next;
    };
    const completedRun = () => {
      const run = simulationService.studioView(diagramId);
      return run?.state?.status === 'completed' && !run.error ? run : undefined;
    };
    const unregister = setStudioExplainHost(diagramId, {
      hasCompletedRun: () => !!completedRun(),
      prepareStep: async (step, signal, authority) => {
        const operation = explainOperation(signal, authority);
        if (authority) await operation.check();
        await preparation.current(step, operation.signal);
        await operation.check();
      },
      enterStep: (step, signal, reason, authority) =>
        enqueue(signal, authority, async (operation) => {
          const { check, beforeWrite, control, endRunForRestart, wait, signal } = operation;
          const existing = simulationService.studioView(diagramId);
          if (existing?.state?.behaviorFault)
            throw new StorageError(409, existing.state.behaviorFault.message);
          const score = step.score;
          const interactive = !!step.exploreControlIds?.length;
          if (!score) {
            if (existing && reason !== 'restart')
              return applyMarkerlessPlayback(existing.id, step, operation);
            if (!interactive) {
              if (existing) await endRunForRestart(existing.id);
              return;
            }
          }

          if (existing && score?.mode === 'continue' && reason !== 'restart') {
            if (
              existing.error ||
              existing.state?.status === 'completed' ||
              existing.state?.status === 'failed'
            )
              throw new StorageError(
                409,
                'The Score run ended. Begin again or choose a step that resets it.',
              );
            if (!existing.project.markers?.some(({ id }) => id === score.markerId))
              throw new StorageError(
                409,
                'The marker was added after this run started. Choose a step that resets Score.',
              );
            const sequence = existing.state?.inputs.at(-1)?.sequence ?? 0;
            const admission = await control(existing.id, {
              kind: 'studio-explain-marker',
              markerId: score.markerId,
              pause: step.pauseForExperiment,
            });
            if (
              !admission ||
              typeof admission !== 'object' ||
              !('explainMarkerOrdinal' in admission)
            )
              throw new StorageError(500, 'Studio sent an invalid Explain marker response.');
            await wait(
              existing.id,
              existing.snapshotId,
              (state, resetRevision) =>
                resetRevision === existing.resetRevision &&
                (!step.pauseForExperiment || state.status === 'paused') &&
                state.inputs.some(
                  (entry) =>
                    entry.sequence > sequence &&
                    entry.explainMarkerOrdinal === admission.explainMarkerOrdinal &&
                    entry.intent.kind === 'goto' &&
                    entry.intent.markerId === score.markerId,
                ),
            );
            return;
          }

          await workspace.settled();
          await check();
          const graph = useEditor.getState().graph;
          if (!graph || graph.diagram.id !== diagramId)
            throw new StorageError(409, 'Open the Explain diagram first.');
          const project = getStudioProject(graph);
          if (score && !project?.markers?.some(({ id }) => id === score.markerId))
            throw new StorageError(409, 'The saved Score marker is missing.');
          const scenarioId = score?.mode === 'reset' ? score.scenarioId : undefined;
          if (
            scenarioId !== undefined &&
            !graph.simulation?.scenarios.some(({ id }) => id === scenarioId)
          )
            throw new StorageError(409, 'The saved simulation scenario is missing.');
          const input: StudioSimulationStart = score
            ? {
                ...options.current(graph),
                scenarioId,
                start: { markerId: score.markerId },
              }
            : project?.scenes.length
              ? options.current(graph)
              : {};
          if (score?.mode === 'reset' && score.physicsScenarioId !== undefined) {
            if (score.physicsScenarioId === null) delete input.physicsScenarioId;
            else {
              if (!project?.physicsScenarios?.some(({ id }) => id === score.physicsScenarioId))
                throw new StorageError(409, 'The saved physics scenario is missing.');
              input.physicsScenarioId = score.physicsScenarioId;
            }
          }
          if (!score && existing && usesOpeningCapture(existing, input)) {
            await control(existing.id, { kind: 'studio-reset' });
            await wait(
              existing.id,
              existing.snapshotId,
              (state, resetRevision) =>
                resetRevision > existing.resetRevision &&
                state.status === 'paused' &&
                !state.score.started,
            );
            return applyMarkerlessPlayback(existing.id, step, operation);
          }
          await simulationService.startStudioForExplain(
            graph,
            authority ? { ...input, origin: 'api', beforeWrite } : input,
            {
              runId: existing?.id,
              signal,
              pauseAtStart: score || !step.pauseForExperiment ? step.pauseForExperiment : undefined,
            },
          );
        }),
      setControl: (runId, intent, signal) => {
        const resetScope = simulationService.studioControlSignal(diagramId, runId);
        return enqueue(
          AbortSignal.any([signal, resetScope]),
          undefined,
          async ({ control, wait }) => {
            const captured = simulationService.studioView(diagramId);
            if (!captured || captured.id !== runId || !captured.state)
              throw new StorageError(
                409,
                'The Explain run changed. Use the current step controls.',
              );
            const sequence = captured.state.inputs.at(-1)?.sequence ?? 0;
            const paused = captured.state.status === 'paused';
            await control(runId, { kind: 'studio-input', intent });
            await wait(
              runId,
              captured.snapshotId,
              (state) =>
                (!paused || state.status === 'paused') &&
                state.inputs.some(
                  (entry) =>
                    entry.sequence > sequence &&
                    entry.intent.kind === 'explore-set' &&
                    entry.intent.controlId === intent.controlId &&
                    entry.intent.value === intent.value,
                ),
            );
          },
        );
      },
      setPaused: (_step, paused, signal, authority) => {
        const replay = paused ? undefined : completedRun();
        return enqueue(signal, authority, async (operation) => {
          const existing = simulationService.studioView(diagramId);
          if (existing?.state?.behaviorFault)
            throw new StorageError(409, existing.state.behaviorFault.message);
          if (replay) {
            await simulationService.restartCompletedStudio(
              diagramId,
              replay.id,
              {
                snapshotId: replay.snapshotId,
                resetRevision: replay.resetRevision,
                isCurrent: () => !operation.signal.aborted,
              },
              operation.beforeWrite,
              operation.signal,
            );
            return;
          }
          if (
            !existing ||
            existing.error ||
            existing.state?.status === 'completed' ||
            existing.state?.status === 'failed'
          )
            return;
          await changePlayback(existing, paused, operation);
        });
      },
    });
    return () => {
      mounted.abort();
      unregister();
    };
  }, [diagramId, queue]);
}
