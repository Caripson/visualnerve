import { StorageError } from '../model/errors';
import { presentation, voiceCatalog } from './service';
import * as video from './video-service';
export { isVideoExporting } from './video-service';
import type { PresentationSource } from './storyboard';
import type { StudioExplainAuthority } from './runtime';
import { VaultStorageError } from '../security/vault-storage';
import { useEditor } from '../state/editor';

const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

export function parsePresentationOpen(value: unknown) {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some((key) => !['diagramId', 'source', 'stepId'].includes(key))
  )
    throw new StorageError(422, 'Open expects an optional diagramId, source and Explain stepId.');
  const { diagramId, source, stepId } = value as Record<string, unknown>;
  if ('diagramId' in value && (typeof diagramId !== 'string' || !uuid.test(diagramId)))
    throw new StorageError(422, 'Open requires a diagram UUID.');
  if ('source' in value && source !== 'nodes' && source !== 'storyboard' && source !== 'explain')
    throw new StorageError(422, 'Open accepts nodes, storyboard or explain as its source.');
  if (
    'stepId' in value &&
    (source !== 'explain' || typeof stepId !== 'string' || !uuid.test(stepId))
  )
    throw new StorageError(422, 'Open accepts a step UUID only with the Explain source.');
  return value as { diagramId?: string; source?: PresentationSource; stepId?: string };
}

function assertBridgePlayerControl() {
  const player = presentation.getState();
  if (player.open && player.source === 'explain')
    throw new StorageError(409, 'Use the Studio workspace to control an open Explain sequence.');
}

export async function presentationRequest(
  path: string,
  method: string,
  value?: unknown,
  authorize?: () => Promise<void>,
  originatingSignal?: AbortSignal,
  explainAuthority?: (diagramId: string) => StudioExplainAuthority,
) {
  await authorize?.();
  // Authorization can resolve just before its caller is revoked. Never acquire
  // a fresh playback/video capability from that older command's continuation.
  if (originatingSignal?.aborted)
    throw new VaultStorageError(
      423,
      'WORKSPACE_LOCKED',
      'The originating workspace operation has ended.',
    );
  if (path === '/presentation/video') {
    if (method === 'GET') return video.videoExport.getState();
    if (method === 'POST') return video.startVideo(value, true);
    if (method === 'DELETE') {
      if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length)
        throw new StorageError(422, 'Cancel video export requires an empty object.');
      return video.videoExport.cancel();
    }
    throw new StorageError(404, 'Unknown video endpoint.');
  }
  if (path === '/presentation/voices' && method === 'GET') return voiceCatalog();
  if (path === '/presentation' && method === 'GET') return presentation.getState();
  if (path === '/presentation' && method === 'PATCH') {
    assertBridgePlayerControl();
    if (video.isVideoExporting())
      throw new StorageError(409, 'Cancel or finish video export before controlling the player.');
    return presentation.options(value);
  }
  const current = presentation.getState();
  const activeExplain = current.open && current.source === 'explain';
  const authorityFor = (diagramId: string | null) => {
    if (!diagramId || !explainAuthority)
      throw new StorageError(409, 'Open Studio to control the Explain sequence.');
    return explainAuthority(diagramId);
  };
  const controlExplain = (run: Parameters<typeof presentation.explainCommand>[1]) =>
    presentation.explainCommand(authorityFor(current.diagramId), (command) => {
      const state = presentation.getState();
      if (!state.open || state.source !== 'explain' || state.diagramId !== current.diagramId)
        throw new StorageError(409, 'The Explain sequence has changed. Read the current step.');
      return run(command);
    });
  if (path === '/presentation/seek' && method === 'POST') {
    if (video.isVideoExporting())
      throw new StorageError(409, 'Cancel or finish video export before controlling the player.');
    if (
      !value ||
      typeof value !== 'object' ||
      Array.isArray(value) ||
      Object.keys(value).length !== 1
    )
      throw new StorageError(422, 'Seek requires exactly one index or Explain stepId.');
    if ('stepId' in value) {
      const { stepId } = value;
      if (typeof stepId !== 'string' || !uuid.test(stepId))
        throw new StorageError(422, 'Seek requires an Explain step UUID.');
      if (!activeExplain)
        throw new StorageError(409, 'Open an Explain sequence before seeking by ID.');
      return controlExplain((command) => presentation.seekStep(stepId, command));
    }
    if (
      !('index' in value) ||
      typeof value.index !== 'number' ||
      !Number.isSafeInteger(value.index) ||
      value.index < 0
    )
      throw new StorageError(422, 'Seek requires a nonnegative integer index.');
    const { index } = value;
    return activeExplain
      ? controlExplain((command) => presentation.seek(index, command))
      : presentation.seek(index);
  }
  if (path === '/presentation/open' && method === 'POST') {
    const { diagramId, source, stepId } = parsePresentationOpen(value);
    if (video.isVideoExporting())
      throw new StorageError(409, 'Cancel or finish video export before controlling the player.');
    const activeId = useEditor.getState().graph?.diagram.id ?? null;
    if (diagramId !== undefined && diagramId !== activeId)
      throw new StorageError(409, 'Open the requested presentation diagram first.');
    return source === 'explain'
      ? presentation.explainCommand(authorityFor(activeId), (command) =>
          presentation.open(source, stepId, command),
        )
      : presentation.open(source);
  }
  const action = path.slice('/presentation/'.length);
  if (
    method !== 'POST' ||
    !['play', 'pause', 'rewind', 'forward', 'restart', 'close', 'preload'].includes(action)
  )
    throw new StorageError(404, 'Unknown presentation endpoint.');
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length)
    throw new StorageError(422, 'This player command requires an empty object.');
  if (action === 'preload') assertBridgePlayerControl();
  if (video.isVideoExporting()) {
    if (action === 'close') video.videoExport.cancel();
    else
      throw new StorageError(409, 'Cancel or finish video export before controlling the player.');
  }
  switch (action) {
    case 'play':
      return activeExplain
        ? controlExplain((command) => presentation.play(command))
        : presentation.play();
    case 'pause':
      return activeExplain
        ? controlExplain((command) => presentation.pause('', false, command))
        : presentation.pause();
    case 'rewind':
      return activeExplain
        ? controlExplain((command) => presentation.skip(-1, command))
        : presentation.skip(-1);
    case 'forward':
      return activeExplain
        ? controlExplain((command) => presentation.skip(1, command))
        : presentation.skip(1);
    case 'restart':
      if (!activeExplain)
        throw new StorageError(409, 'Open an Explain sequence before restarting it.');
      return controlExplain((command) => presentation.restart(command));
    case 'close':
      return activeExplain ? controlExplain(() => presentation.close()) : presentation.close();
    default:
      return presentation.preload();
  }
}
