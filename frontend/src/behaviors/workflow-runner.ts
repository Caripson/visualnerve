import { createStore } from 'zustand/vanilla';
import { collaborationPermissions } from '../collaboration/access';
import { StorageError } from '../model/errors';
import { videoGraphFingerprint } from '../presentation/video-graph';
import type { VideoState } from '../presentation/video-types';
import { useEditor } from '../state/editor';
import { workspace } from '../storage/workspace';
import { getBehaviorLibrary, type BehaviorParameters } from './document';
import {
  behaviorHandlerLocation,
  compileBehavior,
  runBehavior,
  type BehaviorLocation,
} from './language';
import { behaviorTrust, canRunBehavior } from './trust';
import {
  isWorkflowAction,
  planWorkflow,
  workflowGraphAvailable,
  type WorkflowTrace,
} from './workflow-host';

type WorkflowReport = {
  id: string;
  diagramId: string;
  definitionId: string;
  status: 'preparing' | 'saving' | 'exporting' | 'complete' | 'cancelled' | 'error';
  trace: WorkflowTrace[];
  message?: string;
  location?: BehaviorLocation;
  savedRevision?: number;
  video?: VideoState;
};

export const workflowRuns = createStore<{ report?: WorkflowReport }>(() => ({}));
let active: { cancel: () => void } | undefined;

behaviorTrust.subscribe((state, previous) => {
  if (state.scope !== previous.scope) {
    active?.cancel();
    workflowRuns.setState({ report: undefined });
  }
});

export function cancelWorkflow() {
  active?.cancel();
}

export async function runApprovedWorkflow(
  diagramId: string,
  definitionId: string,
  parameters: BehaviorParameters,
): Promise<void> {
  if (active) throw new StorageError(409, 'Another workflow is running.');
  const editor = useEditor.getState();
  const graph = editor.graph;
  if (graph?.diagram.id !== diagramId)
    throw new StorageError(409, 'Open the workflow diagram first.');
  const definition = getBehaviorLibrary(graph).definitions.find(({ id }) => id === definitionId);
  if (!definition || !canRunBehavior(diagramId, definition))
    throw new StorageError(403, 'Review and allow the saved workflow source first.');
  if (!editor.privacyAcknowledged || collaborationPermissions.role(diagramId))
    throw new StorageError(403, 'Workflows require a local editable workspace.');
  if (!workflowGraphAvailable(graph))
    throw new StorageError(409, 'Open a 2D diagram to run this workflow.');

  editor.finishEditing();
  const original = useEditor.getState().graph!;
  const scope = behaviorTrust.getState().scope;
  const abort = new AbortController();
  let cancelVideo: ((message?: string) => void) | undefined;
  const job = {
    cancel: () => {
      abort.abort();
      cancelVideo?.('Workflow video export cancelled.');
    },
  };
  active = job;
  const unsubscribe = behaviorTrust.subscribe(() => {
    if (!canRunBehavior(diagramId, definition)) job.cancel();
  });
  const authorize = () => {
    abort.signal.throwIfAborted();
    const current = useEditor.getState();
    if (
      current.graph?.diagram.id !== diagramId ||
      !current.privacyAcknowledged ||
      collaborationPermissions.role(diagramId) ||
      !canRunBehavior(diagramId, definition)
    )
      throw new StorageError(403, 'Workflow approval ended.');
  };

  let report: WorkflowReport = {
    id: crypto.randomUUID(),
    diagramId,
    definitionId,
    status: 'preparing',
    trace: [],
  };
  const publish = (next: Partial<WorkflowReport>) => {
    report = { ...report, ...next };
    if (behaviorTrust.getState().scope === scope) workflowRuns.setState({ report });
  };
  publish({});
  try {
    const compiled = compileBehavior(definition.source, definition.version);
    if (!compiled.ok) {
      publish({ status: 'error', message: compiled.error.message, location: compiled.error });
      return;
    }
    const event = { kind: 'run' as const };
    if (!behaviorHandlerLocation(compiled.program, event))
      throw new StorageError(422, 'The saved source needs an on run handler.');
    const result = runBehavior(compiled.program, parameters, event, {
      nodeExists: (id) => original.nodes.some((node) => node.id === id),
      allocateNodeId: () => crypto.randomUUID(),
    });
    if (!result.ok) {
      publish({ status: 'error', message: result.error.message, location: result.error });
      return;
    }
    const plan = planWorkflow(original, result.actions.filter(isWorkflowAction));
    if (!plan.ok) {
      publish({
        status: 'error',
        trace: plan.trace,
        message: plan.error.message,
        location: plan.error,
      });
      return;
    }
    const video = plan.video ? await import('../presentation/video-service') : undefined;
    authorize();
    if (useEditor.getState().graph !== original)
      throw new StorageError(409, 'The diagram changed while the workflow was preparing.');
    if (video?.isVideoExporting())
      throw new StorageError(409, 'A video export is already running.');
    if (video && document.hidden)
      throw new StorageError(409, 'Keep the diagram tab visible to export video.');
    if (plan.graph !== original) {
      const state = useEditor.getState();
      state.command(`Run ${definition.name}`, () => plan.graph);
      if (useEditor.getState().editRevision === state.editRevision)
        throw new StorageError(
          422,
          useEditor.getState().commandError || 'The workflow edit was rejected.',
        );
    }
    const staged = useEditor.getState();
    publish({ status: 'saving', trace: plan.trace });
    await workspace.settled();
    authorize();
    const saved = useEditor.getState();
    const changed = video
      ? videoGraphFingerprint(saved.graph, saved.owners) !==
        videoGraphFingerprint(staged.graph, staged.owners)
      : saved.editRevision !== staged.editRevision;
    if (changed) throw new StorageError(409, 'The diagram changed while the workflow was saving.');
    publish({ savedRevision: saved.graph!.diagram.version });
    if (!plan.video || !video) {
      publish({ status: 'complete' });
      return;
    }
    publish({ location: plan.video });
    const media = video.startVideoJob(
      { source: plan.video.source, audio: false, subtitles: false },
      { authorize, observe: (videoState) => publish({ status: 'exporting', video: videoState }) },
    );
    cancelVideo = media.cancel;
    publish({ status: 'exporting', video: media.state });
    const completed = await media.settled;
    publish({
      status:
        completed.status === 'complete'
          ? 'complete'
          : completed.status === 'cancelled'
            ? 'cancelled'
            : 'error',
      ...(completed.status !== 'complete' ? { message: completed.message } : {}),
      video: completed,
    });
  } catch (error) {
    publish({
      status: abort.signal.aborted ? 'cancelled' : 'error',
      message: abort.signal.aborted ? 'Workflow cancelled.' : (error as Error).message,
    });
  } finally {
    unsubscribe();
    if (active === job) active = undefined;
  }
}
