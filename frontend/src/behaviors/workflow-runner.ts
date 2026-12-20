import { createStore } from 'zustand/vanilla';
import { collaborationPermissions } from '../collaboration/access';
import { StorageError } from '../model/errors';
import { videoGraphFingerprint } from '../presentation/video-graph';
import type { VideoState } from '../presentation/video-types';
import { useEditor } from '../state/editor';
import { studioEnabled } from '../studio/feature';
import { workspace } from '../storage/workspace';
import { getBehaviorLibrary, type BehaviorParameters } from './document';
import {
  behaviorHandlerLocation,
  compileBehavior,
  runBehavior,
  type BehaviorLocation,
  type BehaviorWorkflowAction,
} from './language';
import { behaviorTrust, canRunBehavior } from './trust';
import {
  isStudioWorkflowAction,
  isWorkflowAction,
  planWorkflow,
  workflowGraphAvailable,
  type WorkflowTrace,
} from './workflow-host';

type WorkflowReport = {
  id: string;
  diagramId: string;
  definitionId: string;
  status: 'preparing' | 'review' | 'saving' | 'exporting' | 'complete' | 'cancelled' | 'error';
  trace: WorkflowTrace[];
  message?: string;
  location?: BehaviorLocation;
  savedRevision?: number;
  video?: VideoState;
  review?: {
    changes: boolean;
    download?: ReturnType<typeof import('../presentation/video-service').reviewWorkflowVideo>;
  };
};

export const workflowRuns = createStore<{ report?: WorkflowReport }>(() => ({}));
type WorkflowJob = { cancel: () => void; approve?: () => void };
let active: WorkflowJob | undefined;

behaviorTrust.subscribe((state, previous) => {
  if (state.scope !== previous.scope) {
    active?.cancel();
    workflowRuns.setState({ report: undefined });
  }
});

export function cancelWorkflow() {
  active?.cancel();
}

export function applyWorkflowReview(id: string) {
  const report = workflowRuns.getState().report;
  if (report?.id === id && report.status === 'review') active?.approve?.();
}

export function dismissWorkflowReview(diagramId: string, definitionId: string) {
  const report = workflowRuns.getState().report;
  if (
    report?.diagramId === diagramId &&
    report.definitionId === definitionId &&
    (report.status === 'preparing' || report.status === 'review')
  )
    active?.cancel();
}

function reviewEntry(entry: WorkflowTrace, action: BehaviorWorkflowAction): WorkflowTrace {
  if (entry.outcome !== 'applied') return entry;
  let message = entry.message;
  switch (action.kind) {
    case 'createNode':
      message = `Add ${action.nodeType} “${action.title.trim()}” at (${action.x}, ${action.y})`;
      break;
    case 'drawLine':
    case 'drawRectangle':
      message = `Draw ${action.kind === 'drawLine' ? 'line' : 'rectangle'} (${action.from.join(', ')}) → (${action.to.join(', ')}) · ${action.color}, width ${action.width}`;
      break;
  }
  return { ...entry, outcome: 'ready', message };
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
  const { graph: initial, editRevision } = useEditor.getState();
  if (!initial) throw new StorageError(409, 'Open the workflow diagram first.');
  const scope = behaviorTrust.getState().scope;
  const abort = new AbortController();
  let cancelVideo: ((message?: string) => void) | undefined;
  const job: WorkflowJob = {
    cancel: () => {
      abort.abort();
      job.approve?.();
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
    // Finish any pending save of the just-activated source before freezing its revision.
    if (useEditor.getState().status === 'saving') await workspace.settled();
    authorize();
    const before = useEditor.getState();
    const original = before.graph!;
    if (
      before.editRevision !== editRevision ||
      (original.diagram.settings.behaviors !== initial.diagram.settings.behaviors &&
        !getBehaviorLibrary(original).definitions.some(
          (item) =>
            item.id === definitionId &&
            item.source === definition.source &&
            item.version === definition.version,
        ))
    )
      throw new StorageError(409, 'The diagram changed while the workflow was preparing.');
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
    const actions = result.actions.filter(isWorkflowAction);
    const studio =
      studioEnabled && actions.some(isStudioWorkflowAction)
        ? (await import('./workflow-studio')).createStudioWorkflowPlanner()
        : undefined;
    const plan = planWorkflow(original, actions, studio);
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
    const checkPlan = () => {
      authorize();
      const current = useEditor.getState();
      if (
        current.graph !== original ||
        current.editRevision !== editRevision ||
        (video &&
          (current.owners !== before.owners ||
            current.theme !== before.theme ||
            current.filters !== before.filters))
      )
        throw new StorageError(
          409,
          'The diagram changed. Run the workflow again to review the current revision.',
        );
      if (video?.isVideoExporting())
        throw new StorageError(409, 'A video export is already running.');
      if (video && document.hidden)
        throw new StorageError(409, 'Keep the diagram tab visible to export video.');
    };
    checkPlan();
    if (studio || video) {
      const download =
        video && plan.video ? video.reviewWorkflowVideo(plan.graph, plan.video.source) : undefined;
      // Suspend this exact plan. Applying it never evaluates the source or allocates IDs again.
      await new Promise<void>((resolve) => {
        job.approve = resolve;
        publish({
          status: 'review',
          review: { changes: plan.graph !== original, download },
          trace: plan.trace.map((entry, index) => reviewEntry(entry, actions[index])),
        });
      });
      job.approve = undefined;
      checkPlan();
    }
    if (studio) {
      // As with direct Score edits, publish the graph and its Undo entry only after the encrypted transaction succeeds.
      publish({ status: 'saving', review: undefined });
      await workspace.applyStudioWorkflow(
        `Run ${definition.name}`,
        original,
        plan.graph,
        checkPlan,
      );
    } else if (plan.graph !== original) {
      const state = useEditor.getState();
      state.command(`Run ${definition.name}`, () => plan.graph);
      if (useEditor.getState().editRevision === state.editRevision)
        throw new StorageError(
          422,
          useEditor.getState().commandError || 'The workflow edit was rejected.',
        );
    }
    const staged = useEditor.getState();
    publish({ status: 'saving', review: undefined, trace: plan.trace });
    await workspace.settled();
    authorize();
    const saved = useEditor.getState();
    // Placing the first node can trigger an automatic canvas fit. Its persisted
    // viewport advances editRevision without touching the reviewed content.
    const changed =
      video || studio
        ? videoGraphFingerprint(saved.graph, saved.owners) !==
          videoGraphFingerprint(plan.graph, before.owners)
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
      review: undefined,
      status: abort.signal.aborted ? 'cancelled' : 'error',
      message: abort.signal.aborted ? 'Workflow cancelled.' : (error as Error).message,
    });
  } finally {
    unsubscribe();
    if (active === job) active = undefined;
  }
}
