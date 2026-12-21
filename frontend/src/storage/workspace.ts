import { bridgeSessionToken } from '../integration/session-token';
import { assertVoiceId, normalizeVoiceId, VOICE_SETTING } from '../presentation/speech/voices';
import { VOICE_CHANGED } from '../presentation/speech/voice-events';
import { workspaceStoreNames, type WorkspaceOperation, type WorkspaceStorage } from './contracts';
import { useEditor } from '../state/editor';
import { clearAnalyticsIfLoaded } from '../analytics/lifecycle';
import { diffGraph } from '../state/history';
import { stableJson } from '../history/codec';
import { ownersFor, type Graph } from '../model/types';
import { graphDatasets } from '../data/model';
import { StorageError } from '../model/validation';
import { Repository, repository, type CommandOptions } from './repository';
import {
  mcpAccess,
  assertMcpAccess,
  workspaceBridgeUrl,
  localBridgeUrl,
  type McpAccess,
} from '../integration/access';
import type { WorkspaceBackup } from './database';
import { getSpatialView } from '../spatial/types';
import { assertImportLimitMb, IMPORT_LIMIT_SETTING, importLimitMb } from '../imports/limits';
import {
  assertProjectSourceFileLimit,
  PROJECT_SOURCE_FILE_LIMIT_SETTING,
  projectSourceFileLimit,
} from '../code/project/limits';
import {
  appearancePreference,
  appearanceSettingsChanged,
  type AppearancePreference,
} from '../ui/appearance';
import { bridge } from '../integration/bridge';
import { isWorkspaceLockCommand, workspaceSecurityStatus } from './security-status';
import type { VaultSession } from '../security/vault-session';
import { VaultStorageError } from '../security/vault-storage';
import { ExternalSvgAuthority } from './external-svg-authority';
import { collaborationDocumentHooks } from '../collaboration/document-hooks';
import { collaborationPermissions, type SharedProjectionAuthority } from '../collaboration/access';
import { getBehaviorLibrary, type BehaviorDefinition } from '../behaviors/document';
import { studioScriptClosure } from '../behaviors/studio-scripts';
import {
  canRunBehavior,
  clearChangedBehaviorTrust,
  resetBehaviorTrust,
  retainBehaviorTrust,
} from '../behaviors/trust';
import {
  assertBackupRestoreDestination,
  readWorkspaceIdentity,
  workspaceIncarnation,
  WORKSPACE_MIGRATION_SETTING,
} from './migration-settings';
import type { StudioCastCollection } from '../studio/cast-collections';
import type { addStudioStageMember } from '../studio/cast-authoring';
import type {
  StudioSpriteChanges,
  StudioSpriteGroupChanges,
  StudioSpritePropertyValues,
  StudioStageScoreTarget,
} from '../studio/authoring';
import type {
  StudioScriptScope,
  StudioBehaviorAttachment,
  StudioBehaviorBindingEdit,
  StudioBehaviorRemovalReview,
  StudioBehaviorTarget,
} from '../studio/behavior-authoring';
import { assertStudioBridgeAccess, studioBridgeGrant } from '../studio/bridge-authority';
import type { StudioChartInteractionEdit } from '../studio/chart-authoring';
import type { StudioExplainEdit } from '../studio/explain-step-authoring';
import type { StudioExploreControlEdit } from '../studio/explore-controls';
import type { StudioPropertyBindingEdit } from '../studio/property-binding-authoring';
import {
  emptyStudioProject,
  getStudioProject,
  studioInkMaskSource,
  studioCastOriginalChangedMessage,
  studioCastOriginalKey,
  type CastContent,
  type CastMember,
  type SpriteInstance,
  type StudioProjectExtension,
  type StudioRegistrationPoint,
  type StudioStageFrame,
} from '../studio/document';
import { studioEnabled } from '../studio/feature';
import { studioFieldOverrides } from '../studio/field-placements';
import type {
  PreparedStudioImage,
  StudioImagePaletteChoice,
  StudioImagePosition,
} from '../studio/images';
import { StudioPaintDrafts, StudioArtworkDrafts } from '../studio/paint-drafts';
import type { StudioVectorEdit, VectorDraft } from '../studio/vector-authoring';
import type { StudioKeyframeTarget } from '../studio/keyframe-authoring';
import type { StudioKeyframeInput } from '../studio/keyframes';
import type { EmbeddedTrack } from '../studio/embedded-tracks';
import type { PreparedStudioMedia } from '../studio/media-assets';
import type { StudioPhysicsEdit } from '../studio/physics-authoring';
import type { StudioSavedObject } from '../studio/saved-removal';
import type { StudioScoreClipboard, StudioScorePasteReview } from '../studio/score-clipboard';
import type { StudioFrameAction, StudioFrameClipboard } from '../studio/score-frames';
import type { StudioScoreSequenceReview } from '../studio/score-sequence';
import type { StageSpriteArrangementReview } from '../studio/stage-sprite-arrangement';
import type { StageSpriteGeometryReview } from '../studio/stage-sprite-geometry';
import type { StudioStageLayerChange } from '../studio/stage-frame-authoring';
import type {
  StudioScoreChannelChange,
  StudioScoreEntryChange,
  StudioScoreSceneChange,
  StudioScoreSpanChange,
} from '../studio/score-authoring';

/** Commit a pending local camera before a user-requested snapshot or navigation. */
export function flushSpatialCamera() {
  const graph = useEditor.getState().graph;
  if (graph && getSpatialView(graph).mode === '3d')
    window.dispatchEvent(new Event('visualnerve:spatial-camera-flush'));
}

function spatialNavigation(graph: Graph | null, path: string, method: string, value: unknown) {
  if (!graph || method === 'GET') return false;
  if (
    method === 'POST' &&
    ['/spatial-diagrams', '/sql/diagrams', '/code/diagrams', '/code/project/diagrams'].includes(
      path.replace(/^\/api\/v1/, ''),
    )
  )
    return true;
  const [collection, id, action] = new URL(
    path.replace(/^\/api\/v1/, ''),
    'http://browser.local',
  ).pathname
    .split('/')
    .filter(Boolean);
  if (
    collection !== 'diagrams' ||
    id !== graph.diagram.id ||
    !['PATCH', 'PUT', 'POST'].includes(method)
  )
    return false;
  const payload = value as
    | { settings?: { spatialView?: { mode?: unknown } }; graph?: Graph }
    | undefined;
  const mode =
    action === 'graph'
      ? payload?.graph?.diagram?.settings?.spatialView?.mode
      : payload?.settings?.spatialView?.mode;
  return (mode === '2d' || mode === '3d') && mode !== getSpatialView(graph).mode;
}

function acknowledged(local: Graph, saved: Graph): Graph {
  const nodes =
    local.nodes === saved.nodes ? undefined : new Map(saved.nodes.map((node) => [node.id, node]));
  const edges =
    local.edges === saved.edges ? undefined : new Map(saved.edges.map((edge) => [edge.id, edge]));
  const share = <T extends Graph['nodes'][number] | Graph['edges'][number]>(
    value: T,
    stored?: T,
  ): T =>
    stored && value.version === stored.version && value.updatedAt === stored.updatedAt
      ? value
      : (stored ?? value);
  const sources = new Map(graphDatasets(local).map((source) => [source.id, source]));
  const shareSource = (stored: Graph['dataset']) => {
    const value = stored ? sources.get(stored.id) : undefined;
    return value &&
      stored &&
      value.version === stored.version &&
      value.updatedAt === stored.updatedAt
      ? value
      : stored;
  };
  return {
    ...saved,
    dataset: shareSource(saved.dataset),
    datasets: saved.datasets?.map((source) => shareSource(source)!),
    nodes: nodes ? local.nodes.map((node) => share(node, nodes.get(node.id))) : local.nodes,
    edges: edges ? local.edges.map((edge) => share(edge, edges.get(edge.id))) : local.edges,
  };
}

interface QueuedSave {
  graph?: Graph;
  /** The exact UI snapshot whose changed fields are being saved, before remote merges. */
  changeBase?: Graph;
  revision: number;
  incarnation?: string;
  sourcesChanged: boolean;
  cancelled?: boolean;
  operation?: Promise<WorkspaceOperation>;
  viewport?: { preceding?: QueuedSave; committed?: boolean };
}

export type StudioCastReplacement = { castId: string; originalKey: string };
export type StudioImagePaletteReview = { version: number; choice: StudioImagePaletteChoice };

function reviewedPalette(graph: Graph, review?: StudioImagePaletteReview) {
  if (review && graph.diagram.version !== review.version)
    throw new StorageError(409, 'The project changed. Review the bitmap palette again.');
  return review?.choice;
}

export type StudioPreparedCastAsset =
  | { kind: 'image'; original: PreparedStudioImage; regPoint?: StudioRegistrationPoint }
  | { kind: 'media'; original: PreparedStudioMedia };

function assertCastOriginal(
  studio: StudioProjectExtension | undefined,
  { castId, originalKey }: StudioCastReplacement,
) {
  if (studioCastOriginalKey(studio, castId) !== originalKey)
    throw new StorageError(409, studioCastOriginalChangedMessage);
}

export interface StudioCastCollectionCatalog {
  collections: StudioCastCollection[];
  workspaceIdentity: string;
}

interface StudioEditDestination {
  diagramId: string;
  documentSession: number;
}

export interface StudioCastPlacement {
  castId: string;
  content: CastContent;
  position: StudioImagePosition;
  nodeId?: string;
  target:
    | { kind: 'untimed' }
    | ({ kind: 'playhead' } & StudioStageScoreTarget)
    | {
        kind: 'channel';
        sceneId: string;
        channelId: string;
        frame: number;
        stillDurationFrames?: number;
      };
}

type StudioCastPlacementResult = {
  spriteId: string;
  spanId?: string;
  channelId?: string;
  sceneId?: string;
};

interface StudioGraphEditWorkflow {
  label: string;
  recovery: string;
  action: string;
  conflict: string;
  availableOutsidePreview?: boolean;
  retainBehaviorApprovals?: boolean;
  checkReview?: () => void;
}

type PrepareStudioGraphEdit<Result> = (graph: Graph) => { graph: Graph; result: Result };

const studioCastEdits = {
  collection: {
    label: 'Import Cast collection',
    recovery: 'Reopen Cast collections before importing.',
    action: 'using Cast collections',
    conflict:
      'The Cast collection was saved while this project was being edited. Your unsaved local edits are preserved.',
  },
  content: {
    label: 'Edit Cast content',
    recovery: 'Reopen the Cast member before saving.',
    action: 'editing Cast content',
    conflict:
      'The Cast content was saved while this project was being edited. Your unsaved local edits are preserved.',
  },
  rename: {
    label: 'Rename Cast member',
    recovery: 'Reopen the Cast member before renaming it.',
    action: 'renaming a Cast member',
    conflict:
      'The Cast name was saved while this project was being edited. Your unsaved local edits are preserved.',
  },
  remove: {
    label: 'Delete Cast member',
    recovery: 'Select the Cast member again before deleting it.',
    action: 'deleting a Cast member',
    conflict:
      'The Cast member was deleted while this project was being edited. Your unsaved local edits are preserved.',
  },
} satisfies Record<string, StudioGraphEditWorkflow>;

async function studioEditWorkspaceIdentity(
  scope: WorkspaceStorage,
  action = studioCastEdits.collection.action,
): Promise<string> {
  const { incarnation, transferPending } = await readWorkspaceIdentity(scope);
  if (transferPending)
    throw new StorageError(409, `Wait for the encrypted transfer to be verified before ${action}.`);
  return incarnation;
}

interface WorkspaceJob {
  operation: WorkspaceOperation;
  repo: Repository;
  lifecycle: number;
  check(): Promise<void>;
}

interface WorkspaceBridgeAccess {
  choice: number;
  incarnation?: string;
}
interface PreferenceFailure {
  message: string;
  value: unknown;
  reviewedIncarnation?: string;
}
function mutatesDocument(path: string, method: string) {
  if (method === 'GET') return false;
  const [collection, id, action, entity, operation, suboperation] = new URL(
    path.replace(/^\/api\/v1/, ''),
    'http://browser.local',
  ).pathname
    .split('/')
    .filter(Boolean);
  if (['nodes', 'edges', 'owners'].includes(collection)) return true;
  if (collection !== 'diagrams' || !id) return false;
  if (action === 'simulation' && ['runs', 'compare'].includes(entity)) return false;
  if (
    action === 'studio' &&
    (entity === 'runs' ||
      entity === 'behavior-trials' ||
      (entity === 'commands' && operation === 'validate') ||
      (entity === 'cast-collections' && suboperation === 'preview') ||
      (entity === 'player-packages' && operation === 'prepare'))
  )
    return false;
  if (
    action === 'analytics' &&
    ([
      'query',
      'measure',
      'indicator',
      'waterfall',
      'evaluate',
      'validate',
      'project',
      'compare',
      'export',
    ].includes(entity) ||
      (entity === 'import' && ['preview', 'inspect'].includes(operation)) ||
      (entity === 'jobs' && operation !== 'archive' && !path.includes('/archive')))
  )
    return false;
  if (['questions', 'build-brief', 'evidence'].includes(action)) return false;
  if (action === 'history') return !!entity && operation === 'restore' && method === 'POST';
  return true;
}
function withoutCamera(graph: Graph) {
  const {
    viewport: _viewport,
    viewportDevice: _device,
    spatialView,
    ...settings
  } = graph.diagram.settings;
  const { camera: _camera, ...spatial } = spatialView ?? {};
  return {
    ...graph,
    diagram: {
      ...graph.diagram,
      settings: { ...settings, ...(spatialView ? { spatialView: spatial } : {}) },
    },
  } as Graph;
}
function cameraOnly(before: Graph, local: Graph) {
  const delta = diffGraph(withoutCamera(before), withoutCamera(local), 'Camera compatibility');
  return (
    !delta.nodes.length &&
    !delta.edges.length &&
    !delta.nodeOrder &&
    !delta.edgeOrder &&
    !delta.diagram &&
    !delta.simulation &&
    !delta.sources?.length &&
    JSON.stringify(before.owners) === JSON.stringify(local.owners)
  );
}
function sameFields(before: object, after: object) {
  const entries = Object.entries(before);
  return (
    entries.length === Object.keys(after).length &&
    entries.every(([key, value]) => Object.hasOwn(after, key) && Reflect.get(after, key) === value)
  );
}

function isCanvasViewportEdit(before: Graph, after: Graph) {
  const { diagram: beforeDiagram, ...beforeGraph } = before;
  const { diagram: afterDiagram, ...afterGraph } = after;
  const { settings: beforeSettings, ...beforeFields } = beforeDiagram;
  const { settings: afterSettings, ...afterFields } = afterDiagram;
  const { viewport: previous, viewportDevice: previousDevice, ...beforeRest } = beforeSettings;
  const { viewport, viewportDevice, ...afterRest } = afterSettings;
  return (
    (viewport !== previous || viewportDevice !== previousDevice) &&
    sameFields(beforeGraph, afterGraph) &&
    sameFields(beforeFields, afterFields) &&
    sameFields(beforeRest, afterRest)
  );
}

function cameraRebased(before: Graph, local: Graph, committed: Graph): Graph {
  const settings = { ...committed.diagram.settings };
  for (const key of ['viewport', 'viewportDevice'] as const)
    if (
      JSON.stringify(before.diagram.settings[key]) !== JSON.stringify(local.diagram.settings[key])
    )
      if (key === 'viewport') settings.viewport = local.diagram.settings.viewport;
      else settings.viewportDevice = local.diagram.settings.viewportDevice;
  if (
    settings.spatialView &&
    JSON.stringify(before.diagram.settings.spatialView?.camera) !==
      JSON.stringify(local.diagram.settings.spatialView?.camera)
  )
    settings.spatialView = {
      ...settings.spatialView,
      camera: local.diagram.settings.spatialView?.camera,
    };
  return { ...committed, diagram: { ...committed.diagram, settings } };
}

export const studioLayoutSetsPreference = 'studio-panel-layout-sets';

/** Optimistic editor state backed exclusively by committed IndexedDB transactions. */
export class Workspace {
  readonly studioPaintDrafts = new StudioPaintDrafts();
  readonly studioVectorDrafts = new StudioArtworkDrafts<VectorDraft>();
  private clearArtworkDrafts() {
    this.studioPaintDrafts.clear();
    this.studioVectorDrafts.clear();
  }
  private voiceSelection?: string;
  private queue: Promise<void> = Promise.resolve();
  private unsubscribe?: () => void;
  private observer?: () => void;
  private observedRefresh?: { lifecycle: number; dirty: boolean };
  private lifecycle = 0;
  private incarnation?: string;
  private bridgeIncarnation?: string;
  private versions = new Map<string, number>();
  private pending = new Map<string, QueuedSave>();
  private queuedSaves = new Set<QueuedSave>();
  private navigation = 0;
  private settingsRevision = 0;
  private preferenceWrites = 0;
  private connectionWrites = 0;
  private lastBridgeUrl?: string;
  private preferenceFailures = new Map<string, PreferenceFailure>();
  private accessCeiling?: McpAccess;
  private accessChoice = 0;
  private appearanceTheme?: AppearancePreference;
  private stopped = false;
  private analysisCommands = new Set<AbortController>();
  private externalSvgJobs = new Set<ExternalSvgAuthority>();
  constructor(public repo: Repository = repository) {}
  private assertLifecycle(lifecycle: number) {
    if (lifecycle !== this.lifecycle || this.stopped)
      throw new StorageError(409, 'This workspace operation was cancelled.');
  }
  private async withOperation<T>(
    work: (job: WorkspaceJob) => Promise<T>,
    existing?: WorkspaceJob,
    originatingOperation?: WorkspaceOperation,
  ): Promise<T> {
    if (existing) {
      await existing.check();
      const result = await work(existing);
      await existing.check();
      return result;
    }
    const lifecycle = this.lifecycle;
    const operation = originatingOperation ?? (await this.repo.db.captureOperation());
    const job: WorkspaceJob = {
      operation,
      repo: new Repository(operation.storage),
      lifecycle,
      check: async () => {
        await operation.check();
        this.assertLifecycle(lifecycle);
      },
    };
    try {
      await job.check();
      const result = await work(job);
      await job.check();
      return result;
    } catch (error) {
      await job.check();
      throw error;
    } finally {
      if (!originatingOperation) operation.dispose();
    }
  }
  async start() {
    this.clearArtworkDrafts();
    resetBehaviorTrust();
    this.incarnation = undefined;
    this.lifecycle++;
    // Reserve the automatic reopen before publishing diagrams for manual selection.
    const navigation = ++this.navigation;
    this.stopped = false;
    this.unsubscribe?.();
    this.observer?.();
    this.unsubscribe = undefined;
    this.observer = undefined;
    // Unlocking is not authorization to revive an earlier agent's content access.
    if ('session' in this.repo.db) this.accessCeiling = 'off';
    this.publishPreferenceError();
    await this.withOperation(async (job) => {
      const db = job.operation.storage;
      await db.open();
      await job.check();
      if ((await db.settings.get('storage-consent'))?.value !== true) {
        await job.check();
        useEditor.setState({
          privacyAcknowledged: false,
          graph: null,
          diagrams: [],
          owners: [],
          mcpAccess: 'off',
          importFileLimitMb: 50,
          projectSourceFileLimit: 500,
          workspaceId: '',
          theme: 'system',
        });
        this.syncAppearance('system');
        return;
      }
      await db.initialize();
      await job.check();
      const theme = await db.settings.get('theme');
      await job.check();
      const legacyTheme = localStorage.getItem('vn-theme');
      if (!theme && legacyTheme) await db.settings.put({ key: 'theme', value: legacyTheme });
      await job.check();
      localStorage.removeItem('vn-theme');
      const lifecycle = job.lifecycle;
      this.unsubscribe = useEditor.subscribe((state, previous) => {
        if (
          lifecycle !== this.lifecycle ||
          this.stopped ||
          state.editRevision === previous.editRevision ||
          !state.graph
        )
          return;
        const graph = ownersFor(state.graph, state.owners);
        const revision = state.editRevision;
        const oldSources = previous.graph ? graphDatasets(previous.graph) : [];
        const sources = graphDatasets(graph);
        const preceding = this.pending.get(graph.diagram.id);
        const sourcesChanged =
          preceding?.sourcesChanged === true ||
          oldSources.length !== sources.length ||
          sources.some((source, index) => source !== oldSources[index]);
        const operation = this.repo.db.captureOperation();
        const save: QueuedSave = {
          graph,
          changeBase: previous.graph ? ownersFor(previous.graph, previous.owners) : undefined,
          revision,
          incarnation: this.incarnation,
          sourcesChanged,
          operation,
          viewport:
            previous.owners === state.owners &&
            previous.graph &&
            isCanvasViewportEdit(previous.graph, state.graph)
              ? { preceding }
              : undefined,
        };
        // Attach a rejection handler while the job waits behind older saves.
        void operation.catch(() => undefined);
        this.pending.set(graph.diagram.id, save);
        this.queuedSaves.add(save);
        this.queue = this.queue.then(() => this.persist(save));
      });
      await this.refresh(job);
      await job.check();
      const last = await db.settings.get('last-diagram');
      await job.check();
      if (
        navigation === this.navigation &&
        typeof last?.value === 'string' &&
        useEditor.getState().diagrams.some((diagram) => diagram.id === last.value)
      )
        await this.openCaptured(job, last.value, navigation);
      await job.check();
      const unsubscribe = db.subscribe((change) => {
        if (lifecycle !== this.lifecycle || this.stopped) return;
        if (change.stores.some((store) => ['diagrams', 'owners', 'settings'].includes(store)))
          void this.refreshAfterStorageChange(lifecycle);
      });
      if (typeof document === 'undefined') {
        this.observer = unsubscribe;
      } else {
        const refreshOnReturn = () => {
          // A background tab may miss the notification for a committed workspace change.
          if (document.visibilityState === 'visible')
            void this.refreshAfterStorageChange(lifecycle);
        };
        document.addEventListener('visibilitychange', refreshOnReturn);
        window.addEventListener('focus', refreshOnReturn);
        this.observer = () => {
          unsubscribe();
          document.removeEventListener('visibilitychange', refreshOnReturn);
          window.removeEventListener('focus', refreshOnReturn);
        };
      }
      if (this.repo === repository) {
        await job.check();
        bridge.start();
      }
    });
  }
  stop() {
    this.clearArtworkDrafts();
    resetBehaviorTrust();
    this.incarnation = undefined;
    clearAnalyticsIfLoaded();
    this.lifecycle++;
    this.navigation++;
    this.stopped = true;
    this.preferenceWrites = 0;
    this.connectionWrites = 0;
    for (const controller of this.analysisCommands) controller.abort();
    this.analysisCommands.clear();
    this.cancelExternalSvgJobs();
    this.unsubscribe?.();
    this.observer?.();
    this.unsubscribe = undefined;
    this.observer = undefined;
    for (const save of this.queuedSaves) save.cancelled = true;
  }
  async acceptStorage() {
    await this.withOperation(async (job) => {
      await job.operation.storage.settings.put({ key: 'storage-consent', value: true });
      await job.check();
    });
    this.stop();
    await this.start();
  }
  private async requireStorageConsent(db: WorkspaceStorage = this.repo.db) {
    if ((await db.settings.get('storage-consent'))?.value !== true)
      throw new StorageError(403, 'Accept local browser storage before using the workspace.');
  }
  private mcpGrant(value: unknown): McpAccess {
    const grant = mcpAccess(value);
    if (grant === 'off' || this.accessCeiling === 'off') return 'off';
    if (grant === 'read' || this.accessCeiling === 'read') return 'read';
    return 'write';
  }
  private error(error: unknown) {
    const conflict = error instanceof StorageError && [404, 409].includes(error.status);
    useEditor.setState({
      status: conflict ? 'conflict' : 'error',
      message: (error as Error).message,
    });
  }
  private publishPreferenceError() {
    const latest = [...this.preferenceFailures.entries()].at(-1);
    // A camera/document save acknowledges only the graph. Failed preference
    // writes remain independently visible until that setting is actually saved.
    useEditor.setState({
      preferenceError: latest ? { key: latest[0], message: latest[1].message } : null,
    });
  }
  private preferenceError(
    key: string,
    value: unknown,
    error: unknown,
    reviewedIncarnation?: string,
  ) {
    this.preferenceFailures.delete(key);
    this.preferenceFailures.set(key, {
      value,
      message: (error as Error).message,
      reviewedIncarnation,
    });
    this.publishPreferenceError();
  }
  private acknowledgePreference(key: string, failure?: PreferenceFailure) {
    if (!failure || this.preferenceFailures.get(key) !== failure) return;
    this.preferenceFailures.delete(key);
    this.publishPreferenceError();
  }
  async retryPreference(key: string) {
    const failure = this.preferenceFailures.get(key);
    if (!failure) return;
    if (
      failure.reviewedIncarnation !== undefined &&
      failure.reviewedIncarnation !== this.incarnation
    ) {
      this.acknowledgePreference(key, failure);
      return;
    }
    await this.setPreference(key, failure.value);
  }
  private async persist(save: QueuedSave) {
    const { graph, revision, sourcesChanged } = save;
    let operation: WorkspaceOperation | undefined;
    if (!graph || save.cancelled || useEditor.getState().status === 'conflict') {
      void save.operation?.then((operation) => operation.dispose()).catch(() => undefined);
      this.queuedSaves.delete(save);
      return;
    }
    const id = graph.diagram.id;
    // A full save can carry edits forward from a preceding failed write.
    if (save.viewport?.preceding && !save.viewport.preceding.viewport?.committed)
      save.viewport = undefined;
    if (save.viewport) save.viewport.preceding = undefined;
    try {
      operation = await (save.operation ?? this.repo.db.captureOperation());
      const repo = new Repository(operation.storage);
      await this.requireStorageConsent(operation.storage);
      // Editor commands change the drawing/configuration, not the original CSV cells.
      const { dataset: _dataset, datasets: _datasets, ...drawing } = graph;
      const expectedVersion = this.versions.get(id) ?? graph.diagram.version;
      const beforeWrite =
        save.incarnation !== undefined
          ? async (scope: WorkspaceStorage) => {
              const { incarnation } = await readWorkspaceIdentity(scope);
              if (incarnation !== save.incarnation)
                throw new StorageError(
                  409,
                  'This workspace was replaced. Your unsaved edits are still available here.',
                );
            }
          : undefined;
      const viewportDiagram =
        save.viewport && !sourcesChanged
          ? await repo.saveCanvasViewport(graph, expectedVersion, beforeWrite)
          : undefined;
      const stored = viewportDiagram
        ? { ...graph, diagram: viewportDiagram }
        : await repo.saveGraph(
            sourcesChanged ? { ...graph, datasets: graph.datasets ?? [] } : drawing,
            expectedVersion,
            beforeWrite,
            undefined,
            save.changeBase,
          );
      await operation.check();
      if (save.cancelled || this.stopped) return;
      this.versions.set(id, stored.diagram.version);
      if (viewportDiagram && save.viewport) save.viewport.committed = true;
      const state = useEditor.getState();
      if (state.graph?.diagram.id === id) {
        const changed = state.editRevision !== revision;
        useEditor.setState({
          graph: changed
            ? {
                ...state.graph,
                diagram: { ...state.graph.diagram, version: stored.diagram.version },
              }
            : collaborationDocumentHooks.get(id)
              ? stored
              : acknowledged(state.graph, stored),
          status: changed ? 'saving' : 'saved',
          message: '',
        });
      }
      if (this.pending.get(id)?.graph === graph) this.pending.delete(id);
    } catch (error) {
      if (!save.cancelled && !this.stopped) this.error(error);
    } finally {
      operation?.dispose();
      this.queuedSaves.delete(save);
    }
  }
  async settled() {
    // A camera/edit event can append another save while an API read waits for
    // the previous tail. Keep every write on that same queue: persisting pending
    // graphs here would race their already-enqueued save with its own baseVersion.
    while (true) {
      const tail = this.queue;
      await tail;
      if (tail === this.queue) break;
    }
    if (this.pending.size) {
      const state = useEditor.getState();
      if (state.status === 'conflict') throw new StorageError(409, state.message);
      throw new StorageError(500, state.message || 'Pending local changes could not be saved.');
    }
  }
  /** Peer projections share the same write ordering as UI autosaves and MCP. */
  async applySharedProjection(
    diagramId: string,
    prepare: (
      current: Graph,
      storage: WorkspaceStorage,
    ) => Promise<{ graph: Graph; committed(): void }>,
    authority: SharedProjectionAuthority,
  ): Promise<Graph> {
    const lifecycle = this.lifecycle;
    const originating = await this.repo.db.captureOperation();
    const pending = this.queue.then(() =>
      this.withOperation(
        async (job) => {
          this.assertLifecycle(lifecycle);
          const stored = await job.operation.storage.atomic(
            'rw',
            ['diagrams', 'nodes', 'edges', 'owners', 'datasets', 'simulationModels', 'settings'],
            async (scope) => {
              const repo = new Repository(scope);
              const before = await repo.getGraph(diagramId);
              await job.check();
              const prepared = await prepare(before, scope);
              await job.check();
              const saved = await repo.saveGraph(
                prepared.graph,
                before.diagram.version,
                async () => job.check(),
                authority,
              );
              scope.afterCommit(() => prepared.committed());
              return saved;
            },
          );
          await job.check();
          this.versions.set(diagramId, stored.diagram.version);
          const state = useEditor.getState();
          if (state.graph?.diagram.id === diagramId) {
            clearChangedBehaviorTrust(state.graph, stored);
            if (!this.pending.has(diagramId))
              useEditor.setState({ graph: stored, status: 'saved', message: '' });
          }
          return stored;
        },
        undefined,
        originating,
      ),
    );
    this.queue = pending.then(
      () => {},
      () => {},
    );
    try {
      return await pending;
    } finally {
      originating.dispose();
    }
  }
  /** Internal authenticated initial projection; canonical IDs are never remapped. */
  async installSharedGraph(
    graph: Graph,
    allowExisting: boolean,
    authority: SharedProjectionAuthority,
    preparePrivate?: (storage: WorkspaceStorage) => Promise<() => void>,
  ) {
    const lifecycle = this.lifecycle;
    const originating = await this.repo.db.captureOperation();
    const pending = this.queue.then(() =>
      this.withOperation(
        async (job) => {
          this.assertLifecycle(lifecycle);
          await this.requireStorageConsent(job.operation.storage);
          const stored = await job.operation.storage.atomic(
            'rw',
            ['diagrams', 'nodes', 'edges', 'owners', 'datasets', 'simulationModels', 'settings'],
            async (scope) => {
              const current = await scope.graph(graph.diagram.id);
              await job.check();
              if (current && !allowExisting)
                throw new StorageError(409, 'A local diagram already uses this shared ID.');
              const finalize = await preparePrivate?.(scope);
              const stored = await new Repository(scope).saveGraph(
                graph,
                current?.diagram.version ?? 0,
                async () => job.check(),
                authority,
              );
              if (finalize) scope.afterCommit(finalize);
              return stored;
            },
          );
          await job.check();
          this.versions.set(stored.diagram.id, stored.diagram.version);
          if (useEditor.getState().graph?.diagram.id === stored.diagram.id)
            resetBehaviorTrust(stored.diagram.id);
          return stored;
        },
        undefined,
        originating,
      ),
    );
    this.queue = pending.then(
      () => {},
      () => {},
    );
    try {
      const stored = await pending;
      // refresh waits for the autosave tail: invoke it after this queued write
      // resolves, never from inside the same tail. Retain the originating lease.
      await this.withOperation((job) => this.refresh(job), undefined, originating);
      return stored;
    } finally {
      originating.dispose();
    }
  }
  /** Retry failed autosaves with their original versions; never overwrite a conflict. */
  async retryFailedSaves() {
    await this.withOperation(async (job) => {
      await this.requireStorageConsent(job.operation.storage);
      await this.queue;
      await job.check();
      const state = useEditor.getState();
      if (state.status === 'conflict') throw new StorageError(409, state.message);
      for (const [id, save] of this.pending) {
        if (this.queuedSaves.has(save)) continue;
        const operation = this.repo.db.captureOperation();
        void operation.catch(() => undefined);
        const retry = { ...save, cancelled: false, operation };
        this.pending.set(id, retry);
        this.queuedSaves.add(retry);
        this.queue = this.queue.then(() => this.persist(retry));
      }
      await this.settled();
    });
  }
  async refresh(existing?: WorkspaceJob) {
    if (this.stopped) return;
    return this.withOperation((job) => this.refreshCaptured(job), existing);
  }
  private async refreshAfterStorageChange(lifecycle: number) {
    const active = () => !this.stopped && lifecycle === this.lifecycle;
    if (!active()) return;
    if (this.observedRefresh?.lifecycle === lifecycle) {
      this.observedRefresh.dirty = true;
      return;
    }
    const refresh = { lifecycle, dirty: true };
    this.observedRefresh = refresh;
    try {
      await this.withOperation(async (job) => {
        while (active()) {
          const tail = this.queue;
          await tail;
          if (!active()) return;
          if (tail !== this.queue) continue;
          // One snapshot covers notices received while waiting for local saves.
          // A notice received during the read needs a fresh snapshot.
          refresh.dirty = false;
          try {
            await this.refresh(job);
          } catch (error) {
            if (active()) this.error(error);
          }
          if (!refresh.dirty && tail === this.queue) {
            // The read loop is done. A notice during withOperation's final
            // asynchronous check must start a new refresh.
            if (this.observedRefresh === refresh) this.observedRefresh = undefined;
            return;
          }
        }
      });
    } catch (error) {
      if (active()) this.error(error);
    } finally {
      if (this.observedRefresh === refresh) this.observedRefresh = undefined;
    }
  }
  private async refreshCaptured(job: WorkspaceJob) {
    const lifecycle = job.lifecycle;
    const queue = this.queue;
    await queue;
    if (queue !== this.queue || this.stopped) return;
    const settingsRevision = this.settingsRevision;
    const readingIncarnation = this.incarnation;
    const [diagrams, owners, settings] = await job.operation.storage.atomic(
      'r',
      ['diagrams', 'owners', 'settings'],
      async (scope) =>
        Promise.all([
          scope.diagrams.orderBy('updatedAt').reverse().toArray(),
          scope.owners.toArray(),
          scope.settings.toArray(),
        ]),
    );
    await job.check();
    if (
      settingsRevision !== this.settingsRevision ||
      this.preferenceWrites ||
      queue !== this.queue ||
      readingIncarnation !== this.incarnation ||
      this.stopped ||
      lifecycle !== this.lifecycle
    )
      return;
    const preferences = new Map(settings.map((setting) => [setting.key, setting.value]));
    const migration = preferences.get(WORKSPACE_MIGRATION_SETTING) as
      | { state?: unknown }
      | undefined;
    const incarnation = workspaceIncarnation(preferences.get('workspace-id'), migration);
    const bridgeWorkspaceChanged =
      this.bridgeIncarnation !== undefined && this.bridgeIncarnation !== incarnation;
    this.bridgeIncarnation = incarnation;
    // The transfer keeps the workspace ID. Revoke its previous bridge grant before
    // a pending read can return, and remember that revocation through verification.
    if (bridgeWorkspaceChanged) this.revokeBridgeAccess();
    this.incarnation ??= incarnation;
    const originalIncarnation = this.incarnation;
    const replaced = originalIncarnation !== incarnation;
    if (replaced || preferences.get('storage-consent') !== true) this.clearArtworkDrafts();
    else {
      this.studioPaintDrafts.keepOnly(diagrams);
      this.studioVectorDrafts.keepOnly(diagrams);
    }
    if (replaced) {
      this.versions.clear();
      resetBehaviorTrust();
      // Another tab can commit transferred records before verifying their saved copy.
      if (migration?.state === 'pending-verification') return;
    }
    const bridgeUrl = workspaceBridgeUrl(
      preferences.get('bridge-url'),
      preferences.has('mcp-access'),
    );
    if (this.lastBridgeUrl !== undefined && this.lastBridgeUrl !== bridgeUrl) {
      // A different tab can change the shared destination, but not this tab's grant/token.
      if (bridgeWorkspaceChanged) bridgeSessionToken().clear();
      else this.revokeBridgeDestination();
    }
    this.lastBridgeUrl = bridgeUrl;
    const theme =
      preferences.get('storage-consent') === true
        ? appearancePreference(preferences.get('theme'))
        : 'system';
    useEditor.setState({
      diagrams: preferences.get('storage-consent') === true ? diagrams : [],
      owners: preferences.get('storage-consent') === true ? owners : [],
      theme,
      importFileLimitMb: importLimitMb(preferences.get(IMPORT_LIMIT_SETTING)),
      projectSourceFileLimit: projectSourceFileLimit(
        preferences.get(PROJECT_SOURCE_FILE_LIMIT_SETTING),
      ),
      mcpAccess:
        preferences.get('storage-consent') === true
          ? this.mcpGrant(preferences.get('mcp-access'))
          : 'off',
      bridgeUrl,
      workspaceId: String(preferences.get('workspace-id') ?? ''),
      privacyAcknowledged: preferences.get('storage-consent') === true,
      lastExport: String(preferences.get('last-export') ?? ''),
      backupNudgeDismissed: preferences.get('backup-nudge-dismissed') === true,
    });
    this.syncAppearance(theme);
    this.publishVoiceSelection(preferences.get(VOICE_SETTING));
    if (preferences.get('storage-consent') !== true) {
      this.incarnation = incarnation;
      useEditor.getState().setGraph(null);
      return;
    }
    const state = useEditor.getState(),
      current = state.graph;
    if (!current) {
      this.incarnation = incarnation;
      return;
    }
    const record = diagrams.find((diagram) => diagram.id === current.diagram.id);
    if (!replaced && record?.version === current.diagram.version) return;
    // A delayed read can predate our own acknowledged save; it is not another writer.
    if (
      !replaced &&
      record &&
      record.version < (this.versions.get(current.diagram.id) ?? current.diagram.version)
    )
      return;
    if (this.pending.has(current.diagram.id)) {
      this.error(
        new StorageError(
          409,
          'Another tab changed this project. Your unsaved edits are still available here.',
        ),
      );
      return;
    }
    if (!record) {
      this.incarnation = incarnation;
      state.setGraph(null);
      return;
    }
    const [graph, simulation] = await Promise.all([
      job.repo.getGraph(record.id),
      replaced && this.repo === repository ? import('../simulation/service') : undefined,
    ]);
    await job.check();
    if (
      queue !== this.queue ||
      originalIncarnation !== this.incarnation ||
      useEditor.getState().graph !== current ||
      this.pending.has(record.id) ||
      lifecycle !== this.lifecycle ||
      this.stopped
    )
      return;
    if (!replaced && graph.diagram.version < (this.versions.get(record.id) ?? 0)) return;
    this.versions.set(record.id, graph.diagram.version);
    if (replaced) {
      this.incarnation = incarnation;
      simulation?.simulationService.stopStudio(graph.diagram.id);
      state.setGraph(graph);
      useEditor.setState({ status: 'saved', message: '' });
    } else {
      clearChangedBehaviorTrust(current, graph);
      useEditor.setState({ graph, history: [], future: [], status: 'saved', message: '' });
    }
  }
  private syncAppearance(theme: AppearancePreference) {
    if (theme === this.appearanceTheme) return;
    this.appearanceTheme = theme;
    appearanceSettingsChanged();
  }
  private publishVoiceSelection(value: unknown, explicit = false) {
    const selected = normalizeVoiceId(value);
    const changed = selected !== this.voiceSelection;
    const initialized = this.voiceSelection !== undefined;
    this.voiceSelection = selected;
    if (changed && (initialized || explicit)) window.dispatchEvent(new Event(VOICE_CHANGED));
  }
  async open(id: string, nodeId?: string, beforeOpen?: () => Promise<void>) {
    const navigation = ++this.navigation;
    return this.withOperation((job) => this.openCaptured(job, id, navigation, nodeId, beforeOpen));
  }
  private async openCaptured(
    job: WorkspaceJob,
    id: string,
    navigation: number,
    nodeId?: string,
    beforeOpen?: (graph: Graph) => Promise<void>,
  ) {
    await this.requireStorageConsent(job.operation.storage);
    await job.check();
    if (navigation !== this.navigation) return;
    useEditor.getState().finishEditing();
    flushSpatialCamera();
    await this.settled();
    await job.check();
    if (navigation !== this.navigation) return;
    const graph = await job.repo.getGraph(id);
    await beforeOpen?.(graph);
    await job.check();
    if (navigation !== this.navigation) return;
    await job.operation.storage.atomic('rw', ['settings'], async (scope) => {
      await this.requireStorageConsent(scope);
      const migration = (await scope.settings.get(WORKSPACE_MIGRATION_SETTING))?.value as
        | { state?: unknown }
        | undefined;
      if (migration?.state === 'pending-verification')
        throw new StorageError(
          409,
          'Wait for the encrypted transfer to be verified before opening a diagram.',
        );
      await scope.settings.put({ key: 'last-diagram', value: id });
    });
    await job.check();
    if (navigation !== this.navigation) return;
    // Mounting the canvas can immediately enqueue a viewport save. Persist its
    // navigation preference first so that initialization has one write order.
    this.versions.set(id, graph.diagram.version);
    useEditor.getState().setGraph(graph);
    useEditor.setState({ status: 'saved', message: '' });
    if (nodeId) {
      const nodes = new Map(graph.nodes.map((node) => [node.id, node])),
        ancestors = new Set<string>();
      let parent = nodes.get(nodeId)?.parentId;
      while (parent && !ancestors.has(parent)) {
        ancestors.add(parent);
        parent = nodes.get(parent)?.parentId;
      }
      useEditor.getState().command('Reveal search result', (graph) => ({
        ...graph,
        nodes: graph.nodes.map((node) =>
          ancestors.has(node.id) && node.collapsed ? { ...node, collapsed: false } : node,
        ),
      }));
      useEditor.setState({ selectedNodes: [nodeId], focusNode: nodeId });
    }
  }
  async create(
    graph: Graph,
    originatingOperation?: WorkspaceOperation,
    beforeWrite?: (scope: WorkspaceStorage) => Promise<void>,
  ) {
    const navigation = ++this.navigation;
    await this.withOperation(
      async (job) => {
        await this.requireStorageConsent(job.operation.storage);
        await job.check();
        useEditor.getState().finishEditing();
        await this.settled();
        await job.check();
        const stored = await job.repo.importGraph(graph, async (scope) => {
          await this.requireStorageConsent(scope);
          await beforeWrite?.(scope);
        });
        await job.check();
        await this.refresh(job);
        await this.openCaptured(job, stored.diagram.id, navigation);
      },
      undefined,
      originatingOperation,
    );
  }
  async execute<T>(
    path: string,
    method = 'GET',
    data?: unknown,
    options: CommandOptions = {},
    originatingOperation?: WorkspaceOperation,
  ): Promise<T> {
    return this.withOperation(
      async (job) => {
        const { operation } = job;
        const guarded: CommandOptions = {
          ...options,
          signal: options.signal
            ? AbortSignal.any([options.signal, operation.signal])
            : operation.signal,
          beforeRequest: async () => {
            await job.check();
            await options.beforeRequest?.();
          },
          beforeWrite: async (scope) => {
            await job.check();
            await options.beforeWrite?.(scope);
          },
          beforeHistoryWrite: async (scope) => {
            await job.check();
            await options.beforeHistoryWrite?.(scope);
          },
        };
        return this.executeCaptured<T>(job.repo, path, method, data, guarded, job);
      },
      undefined,
      originatingOperation,
    );
  }
  private async executeCaptured<T>(
    repo: Repository,
    path: string,
    method: string,
    data: unknown,
    options: CommandOptions,
    job: WorkspaceJob,
  ): Promise<T> {
    await this.requireStorageConsent(repo.db);
    await this.settled();
    const workflowPath = new URL(path.replace(/^\/api\/v1/, ''), 'http://browser.local').pathname
      .split('/')
      .filter(Boolean);
    const liveWorkflow =
      method === 'POST' &&
      workflowPath.length === 4 &&
      workflowPath[0] === 'diagrams' &&
      workflowPath[2] === 'collaboration' &&
      workflowPath[3] === 'actions' &&
      collaborationPermissions.hasWorkflow(workflowPath[1]);
    const graphReplacement =
      workflowPath[0] === 'diagrams' &&
      (workflowPath[2] === 'graph' ||
        (workflowPath[2] === 'history' && workflowPath[4] === 'restore'));
    // Owner-mediated actions persist via applySharedProjection. Do not hold this
    // same queue while awaiting their acknowledgement (that would deadlock).
    if (liveWorkflow || !mutatesDocument(path, method)) {
      await options.beforeRequest?.();
      const result = await repo.request<T>(path, method, data, options);
      await this.refresh(job);
      return result;
    }
    // External writes and autosaves have one ordering. Camera completions can still
    // arrive while the repository transaction runs; acknowledge/rebase them before saving.
    const operation = this.queue.then(async () => {
      const state = useEditor.getState();
      const before = state.graph ? ownersFor(state.graph, state.owners) : undefined;
      await options.beforeRequest?.();
      const result = await repo.request<T>(path, method, data, options);
      if (before) {
        const committed = await this.apiCommittedGraph(before, workflowPath, method, result, repo);
        await job.check();
        if (committed !== undefined)
          this.acknowledgeGraphWrite(before, committed, graphReplacement, {
            historyLabel:
              workflowPath[2] === 'studio'
                ? workflowPath[3] === 'commands'
                  ? 'Edit Studio project'
                  : workflowPath[5] === 'import'
                    ? 'Import Cast collection'
                    : undefined
                : undefined,
          });
      }
      return result;
    });
    this.queue = operation.then(
      () => {},
      () => {},
    );
    const result = await operation;
    await this.refresh(job);
    return result;
  }
  private async apiCommittedGraph(
    before: Graph,
    parts: string[],
    method: string,
    result: unknown,
    repo: Repository = this.repo,
  ) {
    const graphResult =
      parts[2] === 'history' && parts[4] === 'restore'
        ? (result as { graph?: Graph } | null)?.graph
        : result;
    const value = graphResult as Partial<Graph> & {
      baseVersion?: number;
      diagramId?: string;
      id?: string;
      version?: number;
      nodeType?: unknown;
      sourceNodeId?: unknown;
      targetNodeId?: unknown;
    };
    if (
      parts[0] === 'diagrams' &&
      parts[1] === before.diagram.id &&
      (parts[2] === 'analytics' ||
        (parts[2] === 'studio' &&
          (parts[3] === 'commands' ||
            (parts[3] === 'cast-collections' && parts[5] === 'import')))) &&
      method !== 'GET' &&
      value?.diagramId === before.diagram.id &&
      typeof value.baseVersion === 'number' &&
      value.baseVersion > before.diagram.version
    ) {
      const graph = await repo.getGraph(before.diagram.id);
      if (graph.diagram.version < value.baseVersion)
        throw new StorageError(409, 'API acknowledgement is ahead of the saved document.');
      if (parts[2] === 'studio' && graph.diagram.version !== value.baseVersion) return undefined;
      return graph;
    }
    if (
      parts[0] === 'diagrams' &&
      parts[1] === before.diagram.id &&
      value?.diagram?.id === before.diagram.id &&
      value.diagram.version > before.diagram.version &&
      Array.isArray(value.nodes) &&
      Array.isArray(value.edges)
    )
      return value as Graph;
    const ownEntity =
      value?.diagramId === before.diagram.id &&
      (typeof value.nodeType === 'string' ||
        (typeof value.sourceNodeId === 'string' && typeof value.targetNodeId === 'string'));
    const ownDiagram = value?.id === before.diagram.id && typeof value.version === 'number';
    const ownOwner = parts[0] === 'owners' && before.owners.some((owner) => owner.id === parts[1]);
    const deletion =
      method === 'DELETE' &&
      ((parts[0] === 'diagrams' &&
        parts[1] === before.diagram.id &&
        (parts.length === 2 ||
          (parts.length === 5 &&
            parts[2] === 'simulation' &&
            [
              'nodes',
              'edges',
              'particle-types',
              'resources',
              'improvements',
              'scenarios',
              'processes',
            ].includes(parts[3])))) ||
        (parts[0] === 'nodes' && before.nodes.some((node) => node.id === parts[1])) ||
        (parts[0] === 'edges' && before.edges.some((edge) => edge.id === parts[1])));
    if (!ownEntity && !ownDiagram && !ownOwner && !deletion) return undefined;
    const committed = await repo.db.graph(before.diagram.id);
    if (!committed)
      return deletion && parts.length === 2 && parts[0] === 'diagrams' ? null : undefined;
    const expected = ownDiagram ? value.version! : before.diagram.version + 1;
    // Node/empty responses carry no graph version. Only this operation's expected
    // single commit is attributable; a newer unknown version belongs to another writer.
    return committed.diagram.version === expected ? committed : undefined;
  }
  private acknowledgeGraphWrite(
    before: Graph,
    committed: Graph | null,
    graphReplacement: boolean,
    {
      historyLabel,
      conflictMessage = 'The API changed this project while you were editing it. Your unsaved local edits are preserved.',
      retainBehaviorApprovals = false,
    }: { historyLabel?: string; conflictMessage?: string; retainBehaviorApprovals?: boolean } = {},
  ) {
    const id = before.diagram.id;
    const saves = [...this.queuedSaves].filter((save) => save.graph?.diagram.id === id);
    const state = useEditor.getState();
    const current =
      state.graph?.diagram.id === id ? ownersFor(state.graph, state.owners) : undefined;
    if (current && committed && !graphReplacement) {
      if (retainBehaviorApprovals) retainBehaviorTrust(current, committed);
      else clearChangedBehaviorTrust(current, committed);
    }
    if (committed) this.versions.set(id, committed.diagram.version);
    if (committed && collaborationDocumentHooks.get(id)) {
      const publish = !this.pending.has(id) && !!current;
      if (current && graphReplacement) resetBehaviorTrust(publish ? id : undefined);
      if (publish) useEditor.setState({ graph: committed, status: 'saved', message: '' });
      return;
    }
    if (
      saves.some((save) => save.graph && !cameraOnly(before, save.graph)) ||
      (current && !cameraOnly(before, current))
    ) {
      if (current && (graphReplacement || !committed)) resetBehaviorTrust();
      this.error(new StorageError(409, conflictMessage));
      return;
    }
    for (const save of saves) {
      if (committed && save.graph) save.graph = cameraRebased(before, save.graph, committed);
      else save.cancelled = true;
    }
    if (!committed) {
      this.pending.delete(id);
      this.versions.delete(id);
    }
    if (current) {
      if (graphReplacement || !committed) resetBehaviorTrust(committed?.diagram.id);
      const graph = committed ? cameraRebased(before, current, committed) : null;
      const history =
        historyLabel && graph
          ? [
              ...state.history,
              // Studio commands can append Chart nodes together with the scene.
              // A manual workflow can also connect them. Keep unchanged
              // collections (especially source datasets) out of history.
              diffGraph(
                {
                  ...graph,
                  diagram: current.diagram,
                  nodes: current.nodes.length === graph.nodes.length ? graph.nodes : current.nodes,
                  edges: current.edges.length === graph.edges.length ? graph.edges : current.edges,
                },
                graph,
                historyLabel,
              ),
            ].slice(-100)
          : [];
      useEditor.setState({
        graph,
        history,
        future: [],
        status: committed && saves.length ? 'saving' : 'saved',
        message: '',
      });
    }
  }
  private revokeBridgeAccess() {
    this.accessChoice++;
    this.accessCeiling = 'off';
    this.cancelExternalSvgJobs();
    if (this.repo === repository) {
      bridge.beginAccessChoice();
      bridge.disconnect();
    }
    useEditor.setState({ mcpAccess: 'off' });
  }
  private revokeBridgeDestination() {
    this.revokeBridgeAccess();
    bridgeSessionToken().clear();
  }
  private async workspaceSettingsWritable(scope: WorkspaceStorage, revokeAccess = false) {
    const migration = (await scope.settings.get(WORKSPACE_MIGRATION_SETTING))?.value as
      | { state?: unknown }
      | undefined;
    if (migration?.state !== 'pending-verification') return true;
    // Migration has already stored Off. An explicit local revocation needs no durable change.
    if (revokeAccess && (await scope.settings.get('mcp-access'))?.value === 'off') return false;
    throw new StorageError(
      409,
      'Wait for the encrypted transfer to be verified before changing workspace settings.',
    );
  }
  async updateStudioLayoutSets<T>(change: (stored: unknown) => T): Promise<T> {
    return this.withOperation((job) =>
      job.operation.storage.atomic('rw', ['settings'], async (scope) => {
        await this.requireStorageConsent(scope);
        await this.workspaceSettingsWritable(scope);
        const key = studioLayoutSetsPreference;
        const entry = await scope.settings.get(key);
        const value = change(entry?.value);
        await job.check();
        await scope.settings.put({ key, value });
        return value;
      }),
    );
  }
  async readStudioCastCollections(): Promise<StudioCastCollectionCatalog> {
    if (!import.meta.env.DEV && !studioEnabled)
      throw new StorageError(404, 'Open the Studio workspace.');
    return this.withOperation(async (job) => {
      const { readStudioCastCatalog } = await import('./studio-cast-catalog');
      await job.check();
      return job.operation.storage.atomic('r', ['settings'], async (scope) => {
        await this.requireStorageConsent(scope);
        const workspaceIdentity = await studioEditWorkspaceIdentity(scope);
        const collections = await readStudioCastCatalog(scope);
        return { collections, workspaceIdentity };
      });
    });
  }
  async applyStudioCastCollectionImport(
    destination: StudioEditDestination & { workspaceIdentity: string },
    prepare: (graph: Graph) => { graph: Graph; memberIds: string[] },
  ): Promise<string[]> {
    return this.commitStudioGraphEdit(destination, studioCastEdits.collection, (graph) => {
      const imported = prepare(graph);
      return { graph: imported.graph, result: imported.memberIds };
    });
  }
  async saveStudioSequence(
    destination: StudioEditDestination & { workspaceIdentity: string | undefined },
    version: number,
    items: readonly import('../studio/image-sequence').SequenceSource[],
    selection: import('../studio/StudioImageSequence').SequenceSelection,
  ) {
    const { applyStudioSequence } = await import('../studio/image-sequence');
    return this.commitStudioGraphEdit(
      destination,
      {
        label: selection.placement ? 'Cast to Time' : 'Import image sequence',
        recovery: 'Review the sequence again.',
        action: 'saving an image sequence',
        conflict: 'The Score changed during import. Review the saved sequence.',
        retainBehaviorApprovals: true,
      },
      (graph) => {
        if (graph.diagram.version !== version)
          throw new StorageError(409, 'This project changed. Reopen the image sequence.');
        return applyStudioSequence(graph, items, selection);
      },
    );
  }
  async saveStudioPanorama(
    destination: StudioEditDestination & { workspaceIdentity: string | undefined },
    version: number,
    prepared: import('../studio/panorama-authoring').PreparedStudioPanorama,
    replaceCastId?: string,
  ): Promise<string> {
    const { applyStudioPanorama } = await import('../studio/panorama-authoring');
    return this.commitStudioGraphEdit(
      destination,
      {
        label: replaceCastId ? 'Edit Cast panorama' : 'Add panorama to Cast',
        recovery: 'Reopen the panorama editor.',
        action: 'saving a Cast panorama',
        conflict: 'The project changed while the panorama was being saved. Review the saved Cast.',
        retainBehaviorApprovals: true,
      },
      (graph) => {
        if (graph.diagram.version !== version)
          throw new StorageError(409, 'This project changed. Reopen the panorama editor.');
        const saved = applyStudioPanorama(
          graph,
          prepared,
          replaceCastId,
          replaceCastId !== undefined,
        );
        return { graph: saved.graph, result: saved.castId };
      },
    );
  }
  async saveStudioCastAsset(
    destination: StudioEditDestination & { workspaceIdentity: string | undefined },
    asset: StudioPreparedCastAsset,
    replacement?: StudioCastReplacement,
    palette?: StudioImagePaletteReview,
  ): Promise<string> {
    const [images, media, { withStudioProject }] = await Promise.all([
      import('../studio/images'),
      import('../studio/media-assets'),
      import('../studio/authoring'),
    ]);
    return this.commitStudioGraphEdit(
      destination,
      {
        label: replacement ? `Replace Cast ${asset.kind}` : `Import ${asset.kind} to Cast`,
        recovery: 'Select the asset file again.',
        action: 'saving a Cast asset',
        conflict:
          'The project changed while the Cast asset was being saved. Review the saved Cast.',
        retainBehaviorApprovals: true,
      },
      (graph) => {
        if (replacement) {
          assertCastOriginal(graph.diagram.settings.studio, replacement);
          const { castId } = replacement;
          const changed =
            asset.kind === 'image'
              ? images.replaceStudioCastImage(graph, castId, asset.original)
              : media.replaceStudioCastMedia(graph, castId, asset.original);
          return { graph: changed.graph, result: castId };
        }
        const project =
          graph.diagram.settings.studio === undefined
            ? withStudioProject(graph, emptyStudioProject())
            : graph;
        const imported =
          asset.kind === 'image'
            ? images.importStudioImage(project, asset.original, {
                regPoint: asset.regPoint,
                palette: reviewedPalette(graph, palette),
              })
            : media.importStudioMedia(project, asset.original);
        return { graph: imported.graph, result: imported.castId };
      },
    );
  }
  async saveStudioImagePalette(
    destination: StudioEditDestination,
    castId: string,
    review: StudioImagePaletteReview,
  ) {
    const workspaceIdentity = this.incarnation;
    const { setStudioImagePalette } = await import('../studio/images');
    return this.commitStudioGraphEdit(
      { ...destination, workspaceIdentity },
      {
        label: 'Change bitmap palette',
        recovery: 'Reopen Bitmap palette in Cast.',
        action: 'changing a bitmap palette',
        conflict: 'The project changed while saving the bitmap palette. Review the saved Cast.',
        retainBehaviorApprovals: true,
      },
      (graph) => ({
        graph: setStudioImagePalette(graph, castId, reviewedPalette(graph, review)!),
        result: undefined,
      }),
    );
  }
  async createStudioStageContent(
    destination: StudioEditDestination,
    label: string,
    content: Parameters<typeof addStudioStageMember>[1],
    target: StudioStageScoreTarget,
  ) {
    const workspaceIdentity = this.incarnation;
    const [{ addStudioStageMember }, { placeStudioSpriteAtPlayhead }] = await Promise.all([
      import('../studio/cast-authoring'),
      import('../studio/authoring'),
    ]);
    return this.commitStudioGraphEdit(
      { ...destination, workspaceIdentity },
      {
        label,
        recovery: 'Reopen the Stage drawing before saving.',
        action: 'creating Stage content',
        conflict:
          'The Stage content was saved while this project was being edited. Your unsaved local edits are preserved.',
      },
      (graph) => {
        const { graph: prepared, castId, spriteId } = addStudioStageMember(graph, content);
        const {
          graph: placed,
          spanId,
          channelId,
        } = placeStudioSpriteAtPlayhead(prepared, spriteId, target);
        return { graph: placed, result: { castId, spriteId, spanId, channelId } };
      },
    );
  }
  async importStudioStageImage(
    destination: StudioEditDestination & { workspaceIdentity: string | undefined },
    image: PreparedStudioImage,
    position: StudioImagePosition,
    target: StudioStageScoreTarget,
    palette?: StudioImagePaletteReview,
  ) {
    const [{ importStudioImage }, { ensureStudioScene, placeStudioSpriteAtPlayhead }] =
      await Promise.all([import('../studio/images'), import('../studio/authoring')]);
    return this.commitStudioGraphEdit(
      destination,
      {
        label: 'Import image to Stage',
        recovery: 'Drop the image onto Stage again.',
        action: 'importing a Stage image',
        conflict: 'The project changed during image import. Review the saved Stage and Score.',
        retainBehaviorApprovals: true,
      },
      (graph) => {
        const {
          graph: prepared,
          castId,
          spriteId,
        } = importStudioImage(ensureStudioScene(graph), image, {
          position,
          palette: reviewedPalette(graph, palette),
        });
        if (!spriteId) throw new StorageError(422, 'The image could not be placed on Stage.');
        const { graph: placed, ...placement } = placeStudioSpriteAtPlayhead(
          prepared,
          spriteId,
          target,
        );
        return { graph: placed, result: { castId, spriteId, ...placement } };
      },
    );
  }
  async editStudioScoreScene(
    destination: StudioEditDestination,
    change: StudioScoreSceneChange,
  ): Promise<void> {
    const workspaceIdentity = this.incarnation;
    const { applyStudioScoreSceneEdit } = await import('../studio/score-authoring');
    const action = { add: 'Add', save: 'Edit', move: 'Move', remove: 'Remove' }[change.kind];
    await this.commitStudioGraphEdit(
      { ...destination, workspaceIdentity },
      {
        label: change.kind === 'add' && change.first ? 'Create Score' : `${action} Score scene`,
        recovery: 'Reopen Scene settings before editing again.',
        action: 'editing a Score scene',
        conflict:
          'The Score was saved while this project was being edited. Your unsaved local edits are preserved.',
        retainBehaviorApprovals: true,
      },
      (graph) => ({ graph: applyStudioScoreSceneEdit(graph, change), result: undefined }),
    );
  }
  async editStudioScoreChannel(
    destination: StudioEditDestination,
    change: StudioScoreChannelChange,
  ): Promise<void> {
    const workspaceIdentity = this.incarnation;
    const { applyStudioScoreChannelEdit } = await import('../studio/score-authoring');
    const action = { add: 'Add', rename: 'Rename', move: 'Move' }[change.kind];
    await this.commitStudioGraphEdit(
      { ...destination, workspaceIdentity },
      {
        label: `${action} Score channel`,
        recovery: 'Reopen the Score editor before editing again.',
        action: 'editing Score channels',
        conflict:
          'The Score was saved while this project was being edited. Your unsaved local edits are preserved.',
        retainBehaviorApprovals: true,
      },
      (graph) => ({ graph: applyStudioScoreChannelEdit(graph, change), result: undefined }),
    );
  }
  async removeStudioSavedObject(
    destination: StudioEditDestination,
    target: StudioSavedObject,
    review: string,
  ): Promise<void> {
    const workspaceIdentity = this.incarnation;
    const { applyStudioSavedRemoval, studioSavedObjectNouns } =
      await import('../studio/saved-removal');
    const noun = studioSavedObjectNouns[target.kind];
    await this.commitStudioGraphEdit(
      { ...destination, workspaceIdentity },
      {
        label: `Remove ${noun}`,
        recovery: 'Reopen the removal confirmation before removing saved content.',
        action: 'removing saved Studio content',
        conflict:
          'The project was saved while this removal was in progress. Review the removal again.',
        retainBehaviorApprovals: true,
      },
      (graph) => ({ graph: applyStudioSavedRemoval(graph, target, review), result: undefined }),
    );
  }
  async pasteStudioScoreSprites(
    destination: StudioEditDestination,
    clipboard: StudioScoreClipboard,
    target: StudioScorePasteReview,
  ) {
    const workspaceIdentity = this.incarnation;
    const { pasteStudioScoreSprites } = await import('../studio/score-clipboard');
    return this.commitStudioGraphEdit(
      { ...destination, workspaceIdentity },
      {
        label: 'Paste Score sprites',
        recovery: 'Copy the Score spans again before pasting.',
        action: 'pasting Score sprites',
        conflict: 'The Score changed during paste. Review the saved spans before pasting again.',
        retainBehaviorApprovals: true,
      },
      (graph) => {
        const { graph: pasted, ...result } = pasteStudioScoreSprites(graph, clipboard, target);
        return { graph: pasted, result };
      },
    );
  }
  async saveStudioPalette(
    destination: StudioEditDestination,
    member: CastMember,
    expected?: CastMember,
  ) {
    const workspaceIdentity = this.incarnation;
    const { saveStudioPalette } = await import('../studio/cast-authoring');
    await this.commitStudioGraphEdit(
      { ...destination, workspaceIdentity },
      {
        ...studioCastEdits.content,
        label: expected ? 'Edit color palette' : 'Create color palette',
        retainBehaviorApprovals: true,
      },
      (graph) => ({ graph: saveStudioPalette(graph, member, expected), result: undefined }),
    );
  }
  async saveStudioVector(destination: StudioEditDestination, edit: StudioVectorEdit) {
    const workspaceIdentity = this.incarnation;
    const { applyStudioVectorEdit } = await import('../studio/vector-authoring');
    return this.commitStudioGraphEdit(
      { ...destination, workspaceIdentity },
      {
        label:
          edit.mode === 'place'
            ? 'Place vector shape'
            : edit.mode === 'copy'
              ? 'Copy vector shape'
              : 'Save vector shape',
        action: 'saving vector artwork',
        recovery: 'Reopen the vector shape.',
        conflict: 'The project changed. Check the original before saving again.',
        retainBehaviorApprovals: true,
      },
      (graph) => applyStudioVectorEdit(graph, edit),
    );
  }
  async saveStudioFilmLoopEdit(
    destination: StudioEditDestination,
    version: number,
    edit: import('../studio/film-loop-edit').StudioFilmLoopEdit,
  ) {
    const workspaceIdentity = this.incarnation;
    const { applyStudioFilmLoopEdit } = await import('../studio/film-loop-edit');
    const labels = {
      capture: 'Create Film Loop',
      restore: 'Restore Film Loop to Score',
      update: 'Edit Film Loop',
      placement: 'Change Film Loop playback',
    };
    return this.commitStudioGraphEdit(
      { ...destination, workspaceIdentity },
      {
        label: labels[edit.kind],
        action: 'saving a Film Loop',
        recovery: 'Reopen the Film Loop.',
        conflict: 'The Score or Cast changed during this edit. Review the saved Film Loop.',
        retainBehaviorApprovals: true,
      },
      (graph) => {
        if (graph.diagram.version !== version)
          throw new StorageError(409, 'This project changed. Reopen the Film Loop.');
        return applyStudioFilmLoopEdit(graph, edit);
      },
    );
  }

  async saveStudioMotionEdit(
    destination: StudioEditDestination,
    version: number,
    edit:
      | { kind: 'record'; input: import('../studio/motion-recording').StudioMotionInput }
      | {
          kind: 'tween';
          trackId: string;
          tween: import('../studio/document').StudioPositionTween | null;
          segments: readonly import('../studio/position-tween').StudioPositionSegmentEdit[];
        },
  ) {
    const workspaceIdentity = this.incarnation;
    const label = edit.kind === 'record' ? 'Record sprite motion' : 'Edit sprite tweening';
    const apply =
      edit.kind === 'record'
        ? await import('../studio/motion-recording').then(
            ({ recordStudioMotion }) =>
              (graph: Graph) =>
                recordStudioMotion(graph, edit.input),
          )
        : await import('../studio/position-tween').then(
            ({ setStudioPositionTween }) =>
              (graph: Graph) =>
                setStudioPositionTween(graph, edit.trackId, edit.tween, edit.segments),
          );
    return this.commitStudioGraphEdit(
      { ...destination, workspaceIdentity },
      {
        label,
        recovery: 'Open the saved motion again.',
        action: 'saving sprite motion',
        conflict: 'The Score changed during this edit. Review the saved motion.',
        retainBehaviorApprovals: true,
      },
      (graph) => {
        if (graph.diagram.version !== version)
          throw new StorageError(409, 'This project changed. Reopen the saved motion.');
        return { graph: apply(graph), result: undefined };
      },
    );
  }
  async spaceToTimeStudioSequence(
    destination: StudioEditDestination,
    version: number,
    input: import('../studio/space-to-time').StudioSpaceToTimeInput,
  ) {
    const workspaceIdentity = this.incarnation;
    const { spaceToTimeStudioSpans } = await import('../studio/space-to-time');
    return this.commitStudioGraphEdit(
      { ...destination, workspaceIdentity },
      {
        label: 'Space to Time',
        recovery: 'Review the poses before combining them again.',
        action: 'combining Score poses',
        conflict: 'The Score changed during Space to Time. Review the saved poses.',
        retainBehaviorApprovals: true,
      },
      (graph) => {
        if (graph.diagram.version !== version)
          throw new StorageError(409, 'This project changed. Reopen Space to Time.');
        const {
          graph: updated,
          spanId,
          spriteId,
          channelId,
          firstFrame,
          endFrame,
        } = spaceToTimeStudioSpans(graph, input);
        return { graph: updated, result: { spanId, spriteId, channelId, firstFrame, endFrame } };
      },
    );
  }
  async editStudioFrames(
    destination: StudioEditDestination,
    version: number,
    action: StudioFrameAction,
    clipboard?: StudioFrameClipboard,
  ) {
    const workspaceIdentity = this.incarnation;
    const { editStudioFrames } = await import('../studio/score-frames');
    const label = { insert: 'Insert', delete: 'Delete', paste: 'Paste', cut: 'Cut', copy: 'Copy' }[
      action.kind
    ];
    return this.commitStudioGraphEdit(
      { ...destination, workspaceIdentity },
      {
        label: label + ' Score frames',
        recovery: 'Select the frames again.',
        action: 'editing Score frames',
        conflict: 'The Score changed during the frame edit. Select the frames again.',
        retainBehaviorApprovals: true,
      },
      (graph) => {
        if (graph.diagram.version !== version)
          throw new StorageError(
            409,
            'The Score changed. Reopen Edit Frames to review the current timeline.',
          );
        const { graph: edited, ...result } = editStudioFrames(graph, action, clipboard);
        return { graph: edited, result };
      },
    );
  }
  async reverseStudioScoreSequence(
    destination: StudioEditDestination,
    review: StudioScoreSequenceReview,
  ): Promise<boolean> {
    const workspaceIdentity = this.incarnation;
    const { reverseReviewedStudioSpanSequence } = await import('../studio/score-sequence');
    return this.commitStudioGraphEdit(
      { ...destination, workspaceIdentity },
      {
        label: 'Reverse Score sequence',
        recovery: 'Review the Score sequence before reversing it again.',
        action: 'reversing a Score sequence',
        conflict:
          'The Score changed during reversal. Review the saved spans before reversing again.',
        retainBehaviorApprovals: true,
      },
      (graph) => {
        const reversed = reverseReviewedStudioSpanSequence(graph, review);
        return { graph: reversed, result: reversed !== graph };
      },
    );
  }
  async editStudioScoreSpans(
    destination: StudioEditDestination,
    change: StudioScoreSpanChange,
  ): Promise<void> {
    const workspaceIdentity = this.incarnation;
    const { applyStudioScoreSpanEdit } = await import('../studio/score-authoring');
    const label =
      change.kind === 'scale'
        ? 'Scale Score animation'
        : change.edits.length === 1
          ? 'Edit Score span'
          : 'Edit Score spans';
    await this.commitStudioGraphEdit(
      { ...destination, workspaceIdentity },
      {
        label,
        recovery: 'Reopen the Score span editor before editing again.',
        action: 'editing Score spans',
        conflict:
          'The Score was saved while this project was being edited. Your unsaved local edits are preserved.',
        retainBehaviorApprovals: true,
      },
      (graph) => ({ graph: applyStudioScoreSpanEdit(graph, change), result: undefined }),
    );
  }
  async editStudioScoreEntry(
    destination: StudioEditDestination,
    change: StudioScoreEntryChange,
  ): Promise<void> {
    const workspaceIdentity = this.incarnation;
    const prepare = import('../studio/score-authoring').then(
      ({ applyStudioScoreEntryEdit }) =>
        (graph: Graph) => ({ graph: applyStudioScoreEntryEdit(graph, change), result: undefined }),
    );
    const item = {
      audio: 'audio clip',
      cue: 'cue',
      marker: 'marker',
      tempo: 'tempo point',
      palette: 'palette point',
      clearPalette: 'movie palette',
      transition: 'transition point',
      effects: 'effect channels',
    }[change.kind];
    const action =
      change.kind === 'clearPalette'
        ? 'Clear'
        : change.kind === 'effects'
          ? 'Set'
          : 'move' in change && change.move
            ? 'Move'
            : change.edit.point
              ? 'Save'
              : 'Remove';
    const label = `${action} Score ${item}`;
    await this.commitStudioGraphEdit(
      { ...destination, workspaceIdentity },
      {
        label,
        recovery: 'Reopen the Score editor before editing again.',
        action: change.kind === 'effects' ? 'switching Score effects' : `editing a Score ${item}`,
        conflict:
          'The Score entry was saved while this project was being edited. Your unsaved local edits are preserved.',
        retainBehaviorApprovals: true,
      },
      prepare,
    );
  }
  async editStudioKeyframe(
    destination: StudioEditDestination,
    label: string,
    target: StudioKeyframeTarget,
    input?: StudioKeyframeInput,
    verify?: () => void,
  ): Promise<void> {
    const workspaceIdentity = this.incarnation;
    const { applyStudioKeyframeEdit } = await import('../studio/keyframe-authoring');
    await this.commitStudioGraphEdit(
      { ...destination, workspaceIdentity },
      {
        label,
        recovery: 'Reopen the Score keyframe before editing again.',
        action: 'editing a Score keyframe',
        conflict:
          'The keyframe was saved while this project was being edited. Your unsaved local edits are preserved.',
        retainBehaviorApprovals: true,
      },
      (graph) => {
        verify?.();
        return { graph: applyStudioKeyframeEdit(graph, target, input), result: undefined };
      },
    );
  }
  async placeStudioScoreAudio(
    destination: StudioEditDestination,
    castId: string,
    { sceneId, firstFrame }: { sceneId?: string; firstFrame: number },
  ): Promise<void> {
    const workspaceIdentity = this.incarnation;
    const [{ ensureStudioScene }, { placeStudioAudioClip }] = await Promise.all([
      import('../studio/authoring'),
      import('../studio/score-authoring'),
    ]);
    await this.commitStudioGraphEdit(
      { ...destination, workspaceIdentity },
      {
        label: 'Place audio in Score',
        recovery: 'Select the Cast audio and Score frame again.',
        action: 'placing audio in Score',
        conflict:
          'The audio was placed while this project was being edited. Your unsaved local edits are preserved.',
        retainBehaviorApprovals: true,
      },
      (graph) => {
        const prepared = sceneId ? graph : ensureStudioScene(graph);
        const target = sceneId ?? getStudioProject(prepared)?.scenes[0]?.id;
        if (!target) throw new StorageError(422, 'Choose a Score scene.');
        return {
          graph: placeStudioAudioClip(prepared, castId, target, firstFrame),
          result: undefined,
        };
      },
    );
  }
  async placeStudioCastSprite(
    destination: StudioEditDestination,
    { castId, content, position, nodeId, target }: StudioCastPlacement,
  ): Promise<StudioCastPlacementResult> {
    const workspaceIdentity = this.incarnation;
    const { addStudioSpan, placeStudioMember, placeStudioSpriteAtPlayhead } =
      await import('../studio/authoring');
    return this.commitStudioGraphEdit<StudioCastPlacementResult>(
      { ...destination, workspaceIdentity },
      {
        label: target.kind === 'untimed' ? 'Place Cast member' : 'Place Cast member in Score',
        recovery: 'Select the Cast member and destination again.',
        action: 'placing a Cast member',
        conflict: 'The project changed during placement. Review the saved Stage and Score.',
        retainBehaviorApprovals: true,
      },
      (graph) => {
        const studio = getStudioProject(graph);
        const member = studio?.cast.find(({ id }) => id === castId);
        if (!member || stableJson(member.content) !== stableJson(content))
          throw new StorageError(409, 'This Cast original changed. Select the member again.');
        if (nodeId && !graph.nodes.some(({ id }) => id === nodeId))
          throw new StorageError(409, 'The selected Chart node changed. Choose a node again.');
        const { graph: placed, spriteId } = placeStudioMember(graph, castId, position, { nodeId });
        if (target.kind === 'untimed') return { graph: placed, result: { spriteId } };
        if (target.kind === 'channel') {
          const { channelId, sceneId, frame, stillDurationFrames } = target;
          if (
            !studio?.channels.some(
              (channel) => channel.id === channelId && channel.sceneId === sceneId,
            )
          )
            throw new StorageError(409, 'The destination Score channel changed. Choose it again.');
          const { graph: updated, spanId } = addStudioSpan(
            placed,
            spriteId,
            channelId,
            frame,
            stillDurationFrames,
          );
          return { graph: updated, result: { spriteId, spanId, channelId, sceneId } };
        }
        const { graph: updated, ...placement } = placeStudioSpriteAtPlayhead(
          placed,
          spriteId,
          target,
        );
        return { graph: updated, result: { spriteId, ...placement } };
      },
    );
  }
  async scheduleStudioSprite(
    destination: StudioEditDestination,
    spriteId: string,
    target: StudioStageScoreTarget,
  ) {
    const workspaceIdentity = this.incarnation;
    const { placeStudioSpriteAtPlayhead } = await import('../studio/authoring');
    return this.commitStudioGraphEdit(
      { ...destination, workspaceIdentity },
      {
        label: 'Add sprite to Score',
        recovery: 'Select the sprite and Score frame again.',
        action: 'scheduling a saved sprite',
        conflict: 'The project changed during placement. Review the saved Stage and Score.',
        retainBehaviorApprovals: true,
      },
      (graph) => {
        const { graph: scheduled, ...placement } = placeStudioSpriteAtPlayhead(
          graph,
          spriteId,
          target,
        );
        return { graph: scheduled, result: placement };
      },
    );
  }
  async saveStudioSpriteProperty<Property extends keyof StudioSpritePropertyValues>(
    destination: StudioEditDestination,
    spriteId: string,
    property: Property,
    value: StudioSpritePropertyValues[Property],
    expected: StudioSpritePropertyValues[Property],
    expectedCastId: string,
    expectedEditing: {
      member?: boolean;
      sprite?: boolean;
      matte?: boolean;
      directToStage?: boolean;
      ink?: SpriteInstance['ink'];
      gif?: SpriteInstance['gif'];
      gifSource?: import('../studio/document').StudioAnimatedGif;
      maskSource?: import('../studio/document').CastContent;
      assetId?: string;
      regPoint?: StudioRegistrationPoint;
    },
  ): Promise<void> {
    const workspaceIdentity = this.incarnation;
    const { updateStudioSpriteWithBody } = await import('../studio/physics-authoring');
    await this.commitStudioGraphEdit(
      { ...destination, workspaceIdentity },
      {
        label:
          property === 'castId'
            ? 'Change sprite Cast member'
            : property === 'nodeId'
              ? 'Change sprite Chart node'
              : 'Edit sprite',
        recovery: 'Select the sprite again before editing.',
        action: 'editing a sprite property',
        conflict:
          'The sprite was saved while this project was being edited. Your unsaved local edits are preserved.',
        retainBehaviorApprovals: true,
      },
      (graph) => {
        const project = getStudioProject(graph);
        const sprite = project?.sprites.find(({ id }) => id === spriteId);
        if (!sprite) throw new StorageError(409, 'The saved sprite was removed.');
        const { transform, color, locked, nodeId, editable, matte, pivot, ink, ...fields } = sprite;
        const values = {
          ...fields,
          ...transform,
          flipH: transform.flipH ?? false,
          flipV: transform.flipV ?? false,
          skewDeg: transform.skewDeg ?? 0,
          quad: transform.quad ?? null,
          color: color ?? null,
          locked: !!locked,
          nodeId: nodeId ?? null,
          editable: editable ?? null,
          matte: !!matte,
          trails: !!sprite.trails,
          directToStage: !!sprite.directToStage,
          ink: ink ?? null,
          gif: sprite.gif ?? null,
          pivot: pivot ?? null,
        };
        const content =
          property === 'editable' ||
          property === 'matte' ||
          property === 'gif' ||
          property === 'ink' ||
          property === 'pivot'
            ? project?.cast.find(({ id }) => id === sprite.castId)?.content
            : undefined;
        if (
          (property === 'ink' &&
            stableJson(expectedEditing.maskSource) !==
              stableJson(studioInkMaskSource(project, value))) ||
          ((property === 'matte' || property === 'castId') &&
            stableJson(ink) !== stableJson(expectedEditing.ink)) ||
          (property === 'ink' && matte !== expectedEditing.matte) ||
          (property === 'pivot' || property === 'ink' || property === 'quad' || property === 'gif'
            ? stableJson(values[property]) !== stableJson(expected)
            : values[property] !== expected) ||
          ((property === 'color' ||
            property === 'quad' ||
            property === 'nodeId' ||
            property === 'editable' ||
            property === 'gif' ||
            property === 'pivot' ||
            property === 'matte' ||
            property === 'trails' ||
            property === 'directToStage' ||
            property === 'ink') &&
            sprite.castId !== expectedCastId) ||
          (property === 'castId' &&
            (editable !== expectedEditing.sprite ||
              matte !== expectedEditing.matte ||
              !!sprite.directToStage !== !!expectedEditing.directToStage ||
              stableJson(sprite.gif) !== stableJson(expectedEditing.gif))) ||
          (property === 'gif' &&
            (content?.kind !== 'animatedGif' ||
              stableJson(content) !== stableJson(expectedEditing.gifSource))) ||
          ((property === 'matte' || property === 'ink' || property === 'pivot') &&
            (content?.kind === 'asset' ? content.assetId : undefined) !==
              expectedEditing.assetId) ||
          (property === 'pivot' &&
            stableJson(content && 'regPoint' in content ? content.regPoint : undefined) !==
              stableJson(expectedEditing.regPoint)) ||
          (property === 'editable' &&
            (content?.kind !== 'text' || content.editable !== expectedEditing.member))
        )
          throw new StorageError(
            409,
            'The saved sprite property changed. Discard this draft before editing the saved value.',
          );
        let changes: StudioSpriteChanges;
        if (
          property === 'flipH' ||
          property === 'flipV' ||
          property === 'skewDeg' ||
          property === 'quad'
        ) {
          const updated = { ...transform, [property]: value };
          if (!value) Reflect.deleteProperty(updated, property);
          changes = { transform: updated };
        } else
          changes = Object.hasOwn(transform, property)
            ? { transform: { ...transform, [property]: value } }
            : { [property]: value };
        return { graph: updateStudioSpriteWithBody(graph, spriteId, changes), result: undefined };
      },
    );
  }
  async saveStudioSpriteGroupProperties(
    destination: StudioEditDestination,
    reviewed: readonly Pick<SpriteInstance, 'id' | 'opacity' | 'locked'>[],
    changes: StudioSpriteGroupChanges,
  ): Promise<void> {
    const workspaceIdentity = this.incarnation;
    const { updateStudioSpriteGroup } = await import('../studio/authoring');
    await this.commitStudioGraphEdit(
      { ...destination, workspaceIdentity },
      {
        label: 'Edit selected sprites',
        recovery: 'Select the sprites again before editing.',
        action: 'editing selected sprite properties',
        conflict:
          'The sprite group was saved while this project was being edited. Your unsaved local edits are preserved.',
        retainBehaviorApprovals: true,
      },
      (graph) => {
        const sprites = new Map(
          getStudioProject(graph)?.sprites.map((sprite) => [sprite.id, sprite]),
        );
        for (const previous of reviewed) {
          const current = sprites.get(previous.id);
          if (!current)
            throw new StorageError(
              409,
              'One or more selected sprites are gone. Select them again.',
            );
          const opacityChanged =
            changes.opacity !== undefined && current.opacity !== previous.opacity;
          const lockChanged =
            changes.locked !== undefined && !!current.locked !== !!previous.locked;
          if (opacityChanged || lockChanged) {
            const property = opacityChanged ? 'opacity' : 'geometry lock';
            throw new StorageError(
              409,
              `The saved ${property} of “${current.name}” changed. Discard this draft before editing the saved values.`,
            );
          }
        }
        return {
          graph: updateStudioSpriteGroup(
            graph,
            reviewed.map(({ id }) => id),
            changes,
          ),
          result: undefined,
        };
      },
    );
  }
  async saveStudioStageArrangement(
    destination: StudioEditDestination,
    review: StageSpriteArrangementReview,
  ): Promise<void> {
    const workspaceIdentity = this.incarnation;
    const { applyReviewedStageArrangement } = await import('../studio/stage-sprite-arrangement');
    await this.commitStudioGraphEdit(
      { ...destination, workspaceIdentity },
      {
        label:
          review.operation === 'align-middle'
            ? 'Align vertical centers'
            : 'Distribute horizontal centers',
        recovery: 'Select the Stage sprites again before arranging them.',
        action: 'arranging Stage sprites',
        conflict:
          'The Stage arrangement was saved while this project was being edited. Your unsaved local edits are preserved.',
        retainBehaviorApprovals: true,
      },
      (graph) => ({ graph: applyReviewedStageArrangement(graph, review), result: undefined }),
    );
  }
  async saveStudioStageSpriteGeometry(
    destination: StudioEditDestination,
    review: StageSpriteGeometryReview,
  ): Promise<SpriteInstance['transform']> {
    const workspaceIdentity = this.incarnation;
    const { applyReviewedStageSpriteGeometry } = await import('../studio/stage-sprite-geometry');
    return this.commitStudioGraphEdit(
      { ...destination, workspaceIdentity },
      {
        label:
          review.change.kind === 'move'
            ? 'Move sprite'
            : review.change.kind === 'corner'
              ? 'Distort sprite'
              : 'Resize sprite',
        recovery: 'Select the Stage sprite again before editing it.',
        action: 'editing Stage sprite geometry',
        conflict:
          'Stage geometry was saved while this project was being edited. Your unsaved local edits are preserved.',
        retainBehaviorApprovals: true,
      },
      (graph) => applyReviewedStageSpriteGeometry(graph, review),
    );
  }
  async saveStudioStageLayerChange(
    destination: StudioEditDestination,
    change: StudioStageLayerChange,
  ): Promise<void> {
    const workspaceIdentity = this.incarnation;
    const { applyReviewedStageLayerChange } = await import('../studio/stage-frame-authoring');
    await this.commitStudioGraphEdit(
      { ...destination, workspaceIdentity },
      {
        label: change.kind === 'mode' ? 'Set Stage layer order' : 'Reorder Stage sprite',
        recovery: 'Review the Stage layers again before changing their order.',
        action: 'editing Stage layer order',
        conflict:
          'Stage layer order was saved while this project was being edited. Your unsaved local edits are preserved.',
        retainBehaviorApprovals: true,
      },
      (graph) => ({ graph: applyReviewedStageLayerChange(graph, change), result: undefined }),
    );
  }
  async saveStudioStageFrame(
    destination: StudioEditDestination,
    expected: StudioStageFrame | undefined,
    next: StudioStageFrame | undefined,
  ): Promise<void> {
    const workspaceIdentity = this.incarnation;
    const { setStudioStageFrame } = await import('../studio/stage-frame-authoring');
    await this.commitStudioGraphEdit(
      { ...destination, workspaceIdentity },
      {
        label: next ? 'Set Stage frame' : 'Remove Stage frame',
        recovery: 'Review the Stage frame before editing it.',
        action: 'editing the Stage frame',
        conflict:
          'The Stage frame was saved while this project was being edited. Your unsaved local edits are preserved.',
        retainBehaviorApprovals: true,
      },
      (graph) => {
        const saved = stableJson(getStudioProject(graph)?.stageFrame);
        if (saved !== stableJson(expected) && saved !== stableJson(next))
          throw new StorageError(
            409,
            'The saved Stage frame changed. Discard this draft to review the saved values.',
          );
        return { graph: setStudioStageFrame(graph, next), result: undefined };
      },
    );
  }
  async saveStudioPhysicsEdit(
    destination: StudioEditDestination,
    edit: StudioPhysicsEdit,
  ): Promise<void> {
    const workspaceIdentity = this.incarnation;
    const { applyReviewedStudioPhysicsEdit } = await import('../studio/physics-authoring');
    await this.commitStudioGraphEdit(
      { ...destination, workspaceIdentity },
      {
        label: {
          body: 'Edit physics body',
          world: 'Edit physics world',
          scenario: 'Save physics scenario',
          enable: 'Enable sprite physics',
          link: 'Set sprite physics body',
        }[edit.kind],
        recovery: 'Open the Physics Inspector again before editing.',
        action: 'editing saved physics',
        conflict:
          'The physics edit was saved while this project was being edited. Your unsaved local edits are preserved.',
        retainBehaviorApprovals: true,
      },
      (graph) => ({ graph: applyReviewedStudioPhysicsEdit(graph, edit), result: undefined }),
    );
  }
  async saveStudioCastContent(
    destination: StudioEditDestination,
    castId: string,
    expected: CastContent,
    content: CastContent,
    playbackOverrides?: string,
  ): Promise<void> {
    const workspaceIdentity = this.incarnation;
    const { updateStudioCastContent } = await import('../studio/cast-authoring');
    await this.commitStudioGraphEdit(
      { ...destination, workspaceIdentity },
      studioCastEdits.content,
      (graph) => {
        const project = getStudioProject(graph);
        const member = project?.cast.find(({ id }) => id === castId);
        if (!project || !member || stableJson(member.content) !== stableJson(expected))
          throw new StorageError(409, 'The saved Cast content changed while you were editing.');
        if (
          expected.kind === 'text' &&
          (content.kind !== 'text' || content.editable !== expected.editable) &&
          playbackOverrides !== undefined &&
          stableJson(studioFieldOverrides(project.sprites, castId)) !== playbackOverrides
        )
          throw new StorageError(
            409,
            'Sprite playback editing changed. Review the saved settings.',
          );
        return { graph: updateStudioCastContent(graph, castId, content), result: undefined };
      },
    );
  }
  async appendStudioVideoTracks(
    destination: StudioEditDestination,
    castId: string,
    expected: CastContent,
    tracks: readonly EmbeddedTrack[],
  ): Promise<void> {
    const workspaceIdentity = this.incarnation;
    const { appendStudioVideoTracks } = await import('../studio/media-assets');
    await this.commitStudioGraphEdit(
      { ...destination, workspaceIdentity },
      studioCastEdits.content,
      (graph) => {
        const member = getStudioProject(graph)?.cast.find((m) => m.id === castId);
        if (!member || stableJson(member.content) !== stableJson(expected))
          throw new StorageError(409, 'This video changed. Read the embedded tracks again.');
        return { graph: appendStudioVideoTracks(graph, castId, tracks), result: undefined };
      },
    );
  }
  async saveStudioCastName(
    destination: StudioEditDestination,
    castId: string,
    expectedName: string,
    name: string,
  ): Promise<void> {
    const workspaceIdentity = this.incarnation;
    const { renameStudioCastMember } = await import('../studio/cast-authoring');
    await this.commitStudioGraphEdit(
      { ...destination, workspaceIdentity },
      studioCastEdits.rename,
      (graph) => {
        const member = getStudioProject(graph)?.cast.find(({ id }) => id === castId);
        if (member?.name !== expectedName)
          throw new StorageError(409, 'The saved Cast name changed. Reopen Rename to edit it.');
        return { graph: renameStudioCastMember(graph, castId, name), result: undefined };
      },
    );
  }
  async removeStudioCastMember(
    destination: StudioEditDestination,
    expected: CastMember,
  ): Promise<void> {
    const workspaceIdentity = this.incarnation;
    const { deleteStudioCastMember } = await import('../studio/cast-authoring');
    await this.commitStudioGraphEdit(
      { ...destination, workspaceIdentity },
      studioCastEdits.remove,
      (graph) => {
        const member = getStudioProject(graph)?.cast.find(({ id }) => id === expected.id);
        if (stableJson(member) !== stableJson(expected))
          throw new StorageError(
            409,
            'The saved Cast member changed. Review it before deleting it.',
          );
        return { graph: deleteStudioCastMember(graph, expected.id), result: undefined };
      },
    );
  }
  async saveStudioBehaviorSource(
    destination: StudioEditDestination,
    label: string,
    {
      definition,
      scope,
      original,
      target,
    }: {
      definition: BehaviorDefinition;
      scope: StudioScriptScope;
      original?: BehaviorDefinition;
      target?: StudioBehaviorTarget;
    },
  ): Promise<void> {
    const workspaceIdentity = this.incarnation;
    const [{ saveStudioBehaviorDefinition, attachStudioBehavior }, { withStudioProject }] =
      await Promise.all([import('../studio/behavior-authoring'), import('../studio/authoring')]);
    await this.commitStudioGraphEdit(
      { ...destination, workspaceIdentity },
      {
        label,
        recovery: 'Reopen the Studio script before saving.',
        action: 'saving Studio source',
        conflict:
          'The script was saved while this project was being edited. Your unsaved local edits are preserved.',
        retainBehaviorApprovals: true,
      },
      (graph) => {
        const current = getBehaviorLibrary(graph).definitions.find(
          ({ id }) => id === definition.id,
        );
        if (stableJson(current) !== stableJson(original))
          throw new StorageError(
            409,
            'The definition changed. Open the saved source and edit it again.',
          );
        const project =
          graph.diagram.settings.studio === undefined
            ? withStudioProject(graph, emptyStudioProject())
            : graph;
        const saved = saveStudioBehaviorDefinition(project, scope, definition);
        return {
          graph: target ? attachStudioBehavior(saved, target, definition.id).graph : saved,
          result: undefined,
        };
      },
    );
  }
  async attachStudioBehavior(
    destination: StudioEditDestination,
    { definition, target, bindingId }: StudioBehaviorAttachment,
  ): Promise<void> {
    const workspaceIdentity = this.incarnation;
    const { attachStudioBehavior } = await import('../studio/behavior-authoring');
    await this.commitStudioGraphEdit(
      { ...destination, workspaceIdentity },
      {
        label: 'Attach Studio Behavior',
        recovery: 'Choose a saved Behavior and target again.',
        action: 'attaching a Studio Behavior',
        conflict:
          'The Behavior was attached while this project was being edited. Your unsaved local edits are preserved.',
        retainBehaviorApprovals: true,
      },
      (graph) => {
        const current = getBehaviorLibrary(graph).definitions.find(
          ({ id }) => id === definition.id,
        );
        if (stableJson(current) !== stableJson(definition))
          throw new StorageError(
            409,
            'The saved Behavior changed. Close this choice and attach the current source.',
          );
        return {
          graph: attachStudioBehavior(graph, target, definition.id, bindingId).graph,
          result: undefined,
        };
      },
    );
  }
  async editStudioBehaviorBinding(
    destination: StudioEditDestination,
    target: StudioBehaviorTarget,
    edit: StudioBehaviorBindingEdit,
  ): Promise<void> {
    const workspaceIdentity = this.incarnation;
    const { applyReviewedStudioBehaviorBinding } = await import('../studio/behavior-authoring');
    await this.commitStudioGraphEdit(
      { ...destination, workspaceIdentity },
      {
        label:
          edit.kind === 'remove' ? 'Remove Studio Behavior' : 'Edit Studio Behavior attachment',
        recovery: 'Open the saved attachment again.',
        action: 'editing a Studio Behavior attachment',
        conflict:
          'The Behavior attachment was saved while this project was being edited. Your unsaved local edits are preserved.',
        retainBehaviorApprovals: true,
      },
      (graph) => {
        const next = applyReviewedStudioBehaviorBinding(graph, target, edit);
        const enabling =
          (edit.kind === 'enabled' && edit.enabled) ||
          (edit.kind === 'attach' && edit.binding.enabled);
        if (next !== graph && enabling) {
          const sources = getBehaviorLibrary(next).definitions;
          const ready =
            edit.definition &&
            [...studioScriptClosure(sources, [edit.definition.id])].every((id) => {
              const source = sources.find((candidate) => candidate.id === id);
              return source && canRunBehavior(graph.diagram.id, source);
            });
          if (!ready)
            throw new StorageError(
              409,
              'Review and allow the saved source before enabling this Behavior.',
            );
        }
        return { graph: next, result: undefined };
      },
    );
  }
  async deleteStudioBehavior(
    destination: StudioEditDestination,
    expected: StudioBehaviorRemovalReview,
  ): Promise<void> {
    const workspaceIdentity = this.incarnation;
    const { reviewStudioBehaviorRemoval, removeStudioBehaviorDefinition } =
      await import('../studio/behavior-authoring');
    const { id } = expected.definition;
    await this.commitStudioGraphEdit(
      { ...destination, workspaceIdentity },
      {
        label: 'Delete Studio Behavior definition',
        recovery: 'Reopen the Behavior removal confirmation.',
        action: 'deleting a Studio Behavior',
        conflict:
          'The Behavior was deleted while this project was being edited. Your unsaved local edits are preserved.',
        availableOutsidePreview: true,
        retainBehaviorApprovals: true,
      },
      (graph) => {
        if (stableJson(reviewStudioBehaviorRemoval(graph, id)) !== stableJson(expected))
          throw new StorageError(
            409,
            'The saved Behavior or its attachments changed. Reopen the deletion confirmation.',
          );
        return { graph: removeStudioBehaviorDefinition(graph, id), result: undefined };
      },
    );
  }
  async editStudioExploreControl(
    destination: StudioEditDestination,
    edit: StudioExploreControlEdit,
  ): Promise<void> {
    const workspaceIdentity = this.incarnation;
    const { applyReviewedStudioExploreControl } = await import('../studio/explore-controls');
    await this.commitStudioGraphEdit(
      { ...destination, workspaceIdentity },
      {
        label: edit.kind === 'save' ? 'Save Explore control' : 'Remove Explore control',
        recovery: 'Open the saved Explore controls again.',
        action: 'editing Explore controls',
        conflict:
          'The Explore control was saved while this project was being edited. Your unsaved local edits are preserved.',
        retainBehaviorApprovals: true,
      },
      (graph) => ({ graph: applyReviewedStudioExploreControl(graph, edit), result: undefined }),
    );
  }
  async editStudioExplainStep(
    destination: StudioEditDestination,
    edit: StudioExplainEdit,
  ): Promise<void> {
    const workspaceIdentity = this.incarnation;
    const { applyReviewedStudioExplainEdit } = await import('../studio/explain-step-authoring');
    const action = { save: 'Save', move: 'Move', remove: 'Remove' }[edit.kind];
    await this.commitStudioGraphEdit(
      { ...destination, workspaceIdentity },
      {
        label: `${action} Explain step`,
        recovery: 'Open the saved Explain steps again.',
        action: 'editing an Explain step',
        conflict:
          'The Explain step was saved while this project was being edited. Your unsaved local edits are preserved.',
        retainBehaviorApprovals: true,
      },
      (graph) => ({ graph: applyReviewedStudioExplainEdit(graph, edit), result: undefined }),
    );
  }
  async editStudioPropertyBinding(
    destination: StudioEditDestination,
    edit: StudioPropertyBindingEdit,
  ): Promise<void> {
    const workspaceIdentity = this.incarnation;
    const { applyReviewedStudioPropertyBinding } =
      await import('../studio/property-binding-authoring');
    await this.commitStudioGraphEdit(
      { ...destination, workspaceIdentity },
      {
        label: edit.kind === 'save' ? 'Save property binding' : 'Remove property binding',
        recovery: 'Open the saved property bindings again.',
        action: 'editing property bindings',
        conflict:
          'The property binding was saved while this project was being edited. Your unsaved local edits are preserved.',
        retainBehaviorApprovals: true,
      },
      (graph) => ({ graph: applyReviewedStudioPropertyBinding(graph, edit), result: undefined }),
    );
  }
  async editStudioChartInteraction(
    destination: StudioEditDestination,
    nodeId: string,
    edit: StudioChartInteractionEdit,
  ): Promise<void> {
    const workspaceIdentity = this.incarnation;
    const { applyReviewedStudioChartInteraction } = await import('../studio/chart-authoring');
    await this.commitStudioGraphEdit(
      { ...destination, workspaceIdentity },
      {
        label: edit.createMarker
          ? 'Add marker and link Chart node'
          : edit.marker
            ? 'Set Chart click action'
            : 'Remove Chart click action',
        recovery: 'Select the saved Chart node again.',
        action: 'editing a Chart click action',
        conflict: 'The project changed while the Chart click action was being saved. Try again.',
        retainBehaviorApprovals: true,
      },
      (graph) => ({
        graph: applyReviewedStudioChartInteraction(graph, nodeId, edit),
        result: undefined,
      }),
    );
  }
  async applyStudioWorkflow(
    label: string,
    original: Graph,
    planned: Graph,
    checkReview: () => void,
  ) {
    const { documentSession } = useEditor.getState();
    const recovery = 'Run the workflow again and review its changes.';
    return this.commitStudioGraphEdit(
      { diagramId: original.diagram.id, documentSession, workspaceIdentity: this.incarnation },
      {
        label,
        recovery,
        checkReview,
        action: 'applying the Studio workflow',
        conflict:
          'The workflow was saved during another edit. Your unsaved local edits are preserved.',
        retainBehaviorApprovals: true,
      },
      (graph) => {
        if (graph.diagram.version !== original.diagram.version)
          throw new StorageError(409, recovery);
        return { graph: { ...planned, owners: graph.owners }, result: undefined };
      },
    );
  }
  private async commitStudioGraphEdit<Result>(
    {
      workspaceIdentity,
      diagramId,
      documentSession,
    }: StudioEditDestination & { workspaceIdentity: string | undefined },
    workflow: StudioGraphEditWorkflow,
    prepare: PrepareStudioGraphEdit<Result> | Promise<PrepareStudioGraphEdit<Result>>,
  ): Promise<Result> {
    if (!import.meta.env.DEV && !studioEnabled && !workflow.availableOutsidePreview)
      throw new StorageError(404, 'Open the Studio workspace.');
    const isCurrentSession = () => {
      const { graph, documentSession: currentSession } = useEditor.getState();
      return currentSession === documentSession && graph?.diagram.id === diagramId;
    };
    const tracked = isCurrentSession();
    if (tracked)
      useEditor.setState(({ pendingStudioWrites }) => ({
        pendingStudioWrites: pendingStudioWrites + 1,
      }));
    try {
      const prepareGraph = await prepare;
      return await this.withOperation(async (job) => {
        await this.settled();
        const readDestination = () => {
          const editor = useEditor.getState();
          if (editor.documentSession !== documentSession || editor.graph?.diagram.id !== diagramId)
            throw new StorageError(409, `The Studio project changed. ${workflow.recovery}`);
          if (collaborationPermissions.role(diagramId))
            throw new StorageError(403, 'Open an editable Studio diagram first.');
          return { graph: editor.graph, owners: editor.owners };
        };
        const ensureDestination = async (scope: WorkspaceStorage) => {
          await this.requireStorageConsent(scope);
          const incarnation = await studioEditWorkspaceIdentity(scope, workflow.action);
          await job.check();
          if (incarnation !== workspaceIdentity || this.incarnation !== workspaceIdentity)
            throw new StorageError(409, `The workspace changed. ${workflow.recovery}`);
          readDestination();
          workflow.checkReview?.();
        };
        const pending = this.queue.then(async () => {
          const { graph, owners } = readDestination();
          const before = ownersFor(graph, owners);
          await job.operation.storage.atomic('r', ['settings'], ensureDestination);
          const edited = prepareGraph(before);
          if (edited.graph === before) return edited.result;
          const saved = await job.repo.saveGraph(
            edited.graph,
            before.diagram.version,
            ensureDestination,
          );
          await job.check();
          this.acknowledgeGraphWrite(before, saved, false, {
            historyLabel: workflow.label,
            conflictMessage: workflow.conflict,
            retainBehaviorApprovals: workflow.retainBehaviorApprovals,
          });
          return edited.result;
        });
        this.queue = pending.then(
          () => {},
          () => {},
        );
        return pending;
      });
    } finally {
      if (tracked && isCurrentSession())
        useEditor.setState(({ pendingStudioWrites }) => ({
          pendingStudioWrites: pendingStudioWrites - 1,
        }));
    }
  }
  async captureStudioAssetAuthoringOperation(
    diagramId: string,
    replacement?: StudioCastReplacement,
  ) {
    const lifecycle = this.lifecycle;
    const original = this.incarnation;
    const operation = await this.repo.db.captureOperation();
    const check = () =>
      operation.storage.atomic(
        'r',
        replacement ? ['settings', 'diagrams'] : ['settings'],
        async (scope) => {
          await this.requireStorageConsent(scope);
          const { incarnation, transferPending } = await readWorkspaceIdentity(scope);
          const savedDiagram = replacement ? await scope.diagrams.get(diagramId) : undefined;
          await operation.check();
          this.assertLifecycle(lifecycle);
          if (transferPending)
            throw new StorageError(
              409,
              'Wait for the encrypted transfer to be verified, then select the asset file again.',
            );
          if (original === undefined || original !== incarnation || original !== this.incarnation)
            throw new StorageError(409, 'The workspace changed. Select the asset file again.');
          const editor = useEditor.getState();
          if (editor.graph?.diagram.id !== diagramId)
            throw new StorageError(
              409,
              'Open the original Studio diagram and select the asset file again.',
            );
          if (replacement) {
            assertCastOriginal(savedDiagram?.settings.studio, replacement);
            assertCastOriginal(editor.graph.diagram.settings.studio, replacement);
          }
          return savedDiagram?.version;
        },
      );
    try {
      if (replacement) await this.settled();
      await check();
      return { operation, check, workspaceIdentity: original };
    } catch (error) {
      operation.dispose();
      throw error;
    }
  }
  async updateStudioCastCollections(
    workspaceIdentity: string,
    change: (stored: StudioCastCollection[]) => StudioCastCollection[],
  ): Promise<StudioCastCollection[]> {
    if (!import.meta.env.DEV && !studioEnabled)
      throw new StorageError(404, 'Open the Studio workspace.');
    return this.withOperation(async (job) => {
      const { updateStudioCastCatalog } = await import('./studio-cast-catalog');
      await job.check();
      return job.operation.storage.atomic('rw', ['settings'], async (scope) => {
        await this.requireStorageConsent(scope);
        if ((await studioEditWorkspaceIdentity(scope)) !== workspaceIdentity)
          throw new StorageError(
            409,
            'The workspace changed. Reopen Cast collections before saving.',
          );
        await job.check();
        return updateStudioCastCatalog(scope, change, job.check);
      });
    });
  }
  async setPreference(key: string, value: unknown, originatingOperation?: WorkspaceOperation) {
    if (key === 'bridge-url') localBridgeUrl(String(value));
    if (key === 'mcp-access' && !['off', 'read', 'write'].includes(String(value)))
      throw new StorageError(422, 'Invalid MCP access level.');
    if (key === IMPORT_LIMIT_SETTING) assertImportLimitMb(value);
    if (key === PROJECT_SOURCE_FILE_LIMIT_SETTING) assertProjectSourceFileLimit(value);
    if (key === VOICE_SETTING) assertVoiceId(value);
    const grantingMcpAccess = key === 'mcp-access' && value !== 'off';
    if (grantingMcpAccess && this.connectionWrites)
      throw new StorageError(
        409,
        'Wait for the connection address to finish saving before granting MCP access.',
      );
    const reviewedIncarnation = grantingMcpAccess ? this.incarnation : undefined;
    const lifecycle = this.lifecycle;
    this.settingsRevision++;
    this.preferenceWrites++;
    const retryingFailure = this.preferenceFailures.get(key);
    const previousBridgeUrl = useEditor.getState().bridgeUrl;
    const changingConnection = key === 'bridge-url' && String(value) !== previousBridgeUrl;
    const changingAccess = key === 'mcp-access' || changingConnection;
    const accessValue = changingConnection ? 'off' : value;
    if (changingConnection) this.connectionWrites++;
    let accessChoice: number | undefined;
    let refreshAfterConflict = false;
    // Revocation closes the live grant before a persisted write can wait on IDB.
    if (changingAccess) {
      accessChoice = ++this.accessChoice;
      this.cancelExternalSvgJobs();
      if (this.repo === repository) bridge.beginAccessChoice();
      const current = this.mcpGrant(useEditor.getState().mcpAccess);
      const requested = this.mcpGrant(accessValue);
      this.accessCeiling =
        current === 'off' || requested === 'off'
          ? 'off'
          : current === 'read' || requested === 'read'
            ? 'read'
            : 'write';
      useEditor.setState({ mcpAccess: this.accessCeiling });
      if (accessValue === 'off' && this.repo === repository) bridge.disconnect();
      if (changingConnection) bridgeSessionToken().clear();
    }
    if (key === 'storage-consent' && value !== true) this.cancelExternalSvgJobs();
    try {
      const persist = async (job: WorkspaceJob) => {
        let connectionAddress: string | undefined;
        const saved = await job.operation.storage.atomic('rw', ['settings'], async (scope) => {
          await this.requireStorageConsent(scope);
          await job.check();
          if (changingAccess && accessChoice !== this.accessChoice) return false;
          const writable = await this.workspaceSettingsWritable(
            scope,
            key === 'mcp-access' && value === 'off',
          );
          if (changingAccess && accessChoice !== this.accessChoice) return false;
          if (!writable) return true;
          if (reviewedIncarnation !== undefined) {
            const { incarnation } = await readWorkspaceIdentity(scope);
            if (accessChoice !== this.accessChoice) return false;
            if (incarnation !== reviewedIncarnation) {
              this.revokeBridgeAccess();
              refreshAfterConflict = true;
              throw new StorageError(
                409,
                'The workspace changed. Review workspace access before granting MCP access again.',
              );
            }
          }
          if (key === 'mcp-access') {
            const address = await scope.settings.get('bridge-url');
            const savedAccess = await scope.settings.get('mcp-access');
            const reviewedAddress = workspaceBridgeUrl(address?.value, savedAccess !== undefined);
            if (value !== 'off' && reviewedAddress !== previousBridgeUrl) {
              this.revokeBridgeDestination();
              refreshAfterConflict = true;
              throw new StorageError(
                409,
                'The bridge address changed. Review the current connection in Settings before granting MCP access again.',
              );
            }
            if (address?.value == null) {
              // Pin the address with the first grant so reloads cannot reinterpret it.
              connectionAddress = workspaceBridgeUrl(undefined, savedAccess !== undefined);
              await scope.settings.put({ key: 'bridge-url', value: connectionAddress });
            }
          }
          if (key === 'theme') useEditor.setState({ theme: String(value) });
          if (changingAccess) useEditor.setState({ mcpAccess: this.mcpGrant(accessValue) });
          if (changingConnection) await scope.settings.put({ key: 'mcp-access', value: 'off' });
          await scope.settings.put({ key, value });
          return true;
        });
        await job.check();
        if (!saved) return;
        if (key === 'bridge-url' && (!changingConnection || accessChoice === this.accessChoice)) {
          this.lastBridgeUrl = String(value);
          useEditor.setState({ bridgeUrl: String(value) });
        }
        if (changingAccess && accessChoice === this.accessChoice) {
          // Only a successfully persisted explicit choice can lift a local restriction.
          this.accessCeiling = mcpAccess(accessValue);
          useEditor.setState({
            mcpAccess: this.accessCeiling,
            ...(connectionAddress && useEditor.getState().bridgeUrl === previousBridgeUrl
              ? { bridgeUrl: connectionAddress }
              : {}),
          });
          if (accessValue !== 'off' && this.repo === repository) bridge.authorizeContent();
        }
        // The reminder disappears only after persistence, including immediate reloads.
        if (key === 'backup-nudge-dismissed')
          useEditor.setState({ backupNudgeDismissed: value === true });
        if (key === IMPORT_LIMIT_SETTING)
          useEditor.setState({ importFileLimitMb: value as number });
        if (key === PROJECT_SOURCE_FILE_LIMIT_SETTING)
          useEditor.setState({ projectSourceFileLimit: value as number });
        if (key === 'theme') this.syncAppearance(appearancePreference(value));
        if (key === VOICE_SETTING) this.publishVoiceSelection(value, true);
        this.acknowledgePreference(key, retryingFailure);
      };
      await this.withOperation(persist, undefined, originatingOperation);
    } catch (error) {
      if (
        lifecycle === this.lifecycle &&
        !this.stopped &&
        !(error instanceof StorageError && error.status === 423)
      )
        this.preferenceError(key, value, error, reviewedIncarnation);
      throw error;
    } finally {
      if (lifecycle === this.lifecycle) {
        this.preferenceWrites--;
        if (changingConnection) this.connectionWrites--;
        if (refreshAfterConflict) void this.refreshAfterStorageChange(lifecycle);
      }
    }
    // Do not delay access revocation on the graph queue it cancels.
    void this.refreshAfterStorageChange(lifecycle);
  }
  async external<T>(
    path: string,
    method: string,
    data?: unknown,
    originatingOperation?: WorkspaceOperation,
  ): Promise<T> {
    if (method === 'GET' && path.replace(/^\/api\/v1/, '') === '/workspace/security')
      return this.repo.request<T>(path, method, data);
    if (isWorkspaceLockCommand(path, method))
      return this.lockExternal(data, originatingOperation) as Promise<T>;
    const acceptedStorage = useEditor.getState().privacyAcknowledged;
    const access = { choice: this.accessChoice, incarnation: this.incarnation };
    return this.withOperation(
      async (job) => {
        if (!acceptedStorage)
          throw new StorageError(403, 'Accept local storage before using the workspace.');
        try {
          return await this.externalCaptured<T>(path, method, data, job, access);
        } finally {
          // Deferred reads and error details also belong to the originating workspace.
          if (access.incarnation !== undefined)
            await job.operation.storage.atomic('r', ['settings'], (scope) =>
              this.assertWorkspaceIncarnation(scope, access),
            );
        }
      },
      undefined,
      originatingOperation,
    );
  }
  /** Cached transport results require the same current browser permissions as fresh commands. */
  async authorizeExternal(path: string, method: string, operation: WorkspaceOperation) {
    const access = { choice: this.accessChoice, incarnation: this.incarnation };
    await this.authorizeExternalContent(path, method, operation, access);
    if (import.meta.env.DEV || studioEnabled) {
      const trail = path.replace(/^\/api\/v1/, '').split(/[?#]/, 1)[0];
      const studio = /^\/diagrams\/([^/]+)\/studio(?:\/|$)/.exec(trail);
      if (studio) assertStudioBridgeAccess(studio[1]);
    }
  }
  private async authorizeExternalContent(
    path: string,
    method: string,
    operation: WorkspaceOperation,
    access: WorkspaceBridgeAccess,
    scope?: WorkspaceStorage,
  ) {
    await operation.check();
    this.assertAccessChoice(access.choice);
    // A write must check the same snapshot it will commit. Other checks read
    // the workspace identity and saved grant in one fresh settings snapshot.
    if (scope) await this.assertSavedBridgeAccess(scope, path, method, access);
    else
      await operation.storage.atomic('r', ['settings'], (settings) =>
        this.assertSavedBridgeAccess(settings, path, method, access),
      );
    if (!useEditor.getState().privacyAcknowledged)
      throw new StorageError(403, 'Accept local storage before using the workspace.');
    assertMcpAccess(this.mcpGrant(useEditor.getState().mcpAccess), path, method);
    await operation.check();
    this.assertAccessChoice(access.choice);
  }
  private async assertSavedBridgeAccess(
    scope: WorkspaceStorage,
    path: string,
    method: string,
    access: WorkspaceBridgeAccess,
  ) {
    await this.assertWorkspaceIncarnation(scope, access);
    await this.requireStorageConsent(scope);
    const permission = await scope.settings.get('mcp-access');
    assertMcpAccess(mcpAccess(permission?.value), path, method);
  }
  private async assertWorkspaceIncarnation(scope: WorkspaceStorage, access: WorkspaceBridgeAccess) {
    if (access.incarnation === undefined) return;
    const { incarnation, transferPending } = await readWorkspaceIdentity(scope);
    if (transferPending || incarnation !== access.incarnation) {
      if (access.choice === this.accessChoice) this.revokeBridgeAccess();
      throw new StorageError(
        403,
        'The workspace changed. Review workspace access before issuing a new request.',
      );
    }
  }
  private assertAccessChoice(choice: number) {
    if (choice !== this.accessChoice)
      throw new StorageError(
        403,
        'The originating MCP grant was revoked. Submit a fresh request after reviewing saved state.',
      );
  }
  private cancelExternalSvgJobs() {
    for (const authority of this.externalSvgJobs) authority.cancel();
    this.externalSvgJobs.clear();
  }
  private async svgAuthority(
    access: WorkspaceBridgeAccess,
    lifecycle: number,
    authorityPath = '/exports/svg',
  ) {
    // A child of the transient POST operation would be revoked when that response ends.
    // Capture the root storage lease and retain its original vault session instead.
    const operation = await this.repo.db.captureOperation();
    const fence = () => {
      this.assertAccessChoice(access.choice);
      this.assertLifecycle(lifecycle);
      if (!useEditor.getState().privacyAcknowledged)
        throw new StorageError(403, 'Accept local storage before using the workspace.');
      assertMcpAccess(this.mcpGrant(useEditor.getState().mcpAccess), authorityPath, 'POST');
    };
    const authority = new ExternalSvgAuthority(
      operation,
      fence,
      (storage) =>
        storage.atomic('r', ['settings'], (scope) =>
          this.assertSavedBridgeAccess(scope, authorityPath, 'POST', access),
        ),
      () => this.externalSvgJobs.delete(authority),
    );
    this.externalSvgJobs.add(authority);
    try {
      await authority.guard.check();
      return authority;
    } catch (error) {
      authority.dispose();
      throw error;
    }
  }
  private async lockExternal(data: unknown, originatingOperation?: WorkspaceOperation) {
    const access = { choice: this.accessChoice, incarnation: this.incarnation };
    if (
      data !== undefined &&
      (!data ||
        typeof data !== 'object' ||
        (Object.getPrototypeOf(data) !== Object.prototype &&
          Object.getPrototypeOf(data) !== null) ||
        Reflect.ownKeys(data).length !== 0)
    )
      throw new StorageError(422, 'Lock expects an empty object or no arguments.');
    const session = (this.repo.db as WorkspaceStorage & { session?: VaultSession }).session;
    if (!session) throw new StorageError(422, 'This workspace does not support encrypted locking.');
    if (session.getSnapshot().status === 'locked') return workspaceSecurityStatus(this.repo.db);
    const lifecycle = this.lifecycle;
    const operation = originatingOperation ?? (await this.repo.db.captureOperation());
    const authorize = async () => {
      await this.authorizeExternalContent('/workspace/lock', 'POST', operation, access);
      this.assertLifecycle(lifecycle);
    };
    try {
      await authorize();
      useEditor.getState().finishEditing();
      flushSpatialCamera();
      await this.settled();
      // Capture before the authorization snapshot. Never replace this revision
      // with a later verify result: concurrent grants or content writes must conflict.
      const control = await session.verify();
      await authorize();
      // No await between the final generation/grant fence and intentional key revocation.
      await session.lockAuthorized(control.revision, operation.signal, () => {
        if (operation.signal.aborted)
          throw new VaultStorageError(
            423,
            'WORKSPACE_LOCKED',
            'Unlock the workspace in the browser to continue.',
          );
        this.assertLifecycle(lifecycle);
        this.assertAccessChoice(access.choice);
        assertMcpAccess(this.mcpGrant(useEditor.getState().mcpAccess), '/workspace/lock', 'POST');
      });
      return workspaceSecurityStatus(this.repo.db);
    } finally {
      if (!originatingOperation) operation.dispose();
    }
  }
  private async externalCaptured<T>(
    path: string,
    method: string,
    data: unknown,
    job: WorkspaceJob,
    access: WorkspaceBridgeAccess,
  ): Promise<T> {
    const { operation } = job;
    const { choice: accessChoice } = access;
    this.assertAccessChoice(accessChoice);
    assertMcpAccess(this.mcpGrant(useEditor.getState().mcpAccess), path, method);
    await this.settled();
    const authorize = (scope?: WorkspaceStorage) =>
      this.authorizeExternalContent(path, method, operation, access, scope);
    await authorize();
    if (spatialNavigation(useEditor.getState().graph, path, method, data)) {
      window.dispatchEvent(new Event('visualnerve:spatial-camera-flush'));
      const state = useEditor.getState();
      state.finishEditing();
      state.setCanvasTool('none');
      await this.settled();
      // A camera/title commit can yield; honor grants revoked while it was being saved.
      await authorize();
    }
    const endpoint = path.replace(/^\/api\/v1/, '');
    const collaborationPath = endpoint.split(/[?#]/, 1)[0];
    if (
      collaborationPath.startsWith('/collaboration/') ||
      /^\/diagrams\/[^/]+\/collaboration(?:\/disconnect)?$/.test(collaborationPath)
    ) {
      const { executeCollaborationCommand, collaborationCommandUrl } =
        await import('../collaboration/api');
      const command = collaborationCommandUrl(endpoint, data);
      const diagramId = /^\/diagrams\/([^/]+)\/collaboration/.exec(command.pathname)?.[1];
      if (diagramId) await job.repo.getGraph(diagramId);
      const result = await executeCollaborationCommand(endpoint, method, data, () => authorize());
      await job.check();
      return result as T;
    }

    if (endpoint.startsWith('/exports/')) {
      await authorize();
      if (endpoint === '/exports/diagrams' || endpoint.startsWith('/exports/diagrams/')) {
        const { ExchangeExportCommands } = await import('./exchange-export-commands');
        return (await new ExchangeExportCommands(
          job.repo,
          () => authorize(),
          () => this.svgAuthority(access, job.lifecycle),
        ).request(endpoint, method, data)) as T;
      }
      const { SvgExportCommands } = await import('./svg-export-commands');
      return (await new SvgExportCommands(
        job.repo,
        () => authorize(),
        () => this.svgAuthority(access, job.lifecycle),
      ).request(endpoint, method, data)) as T;
    }
    if (endpoint === '/presentation' || endpoint.startsWith('/presentation/')) {
      const grant = studioBridgeGrant();
      const explainAuthority = (diagramId: string) => {
        const signal = AbortSignal.any([operation.signal, grant]);
        const beforeWrite = async (scope?: WorkspaceStorage) => {
          signal.throwIfAborted();
          await authorize(scope);
          signal.throwIfAborted();
          assertStudioBridgeAccess(diagramId);
          if (useEditor.getState().graph?.diagram.id !== diagramId)
            throw new StorageError(409, 'Open the requested Explain diagram first.');
        };
        return { signal, beforeWrite, check: () => beforeWrite() };
      };
      await authorize();
      const { parsePresentationOpen, presentationRequest, isVideoExporting } =
        await import('../presentation/commands');
      let payload = data;
      if (endpoint === '/presentation/open' && method === 'POST') {
        const input = parsePresentationOpen(data);
        const { diagramId, source, stepId } = input;
        const current = useEditor.getState().graph;
        const explainId =
          source === 'explain' ? (diagramId ?? current?.diagram.id ?? '') : undefined;
        const authorizeOpen = async (graph?: Graph) => {
          await authorize();
          if (isVideoExporting())
            throw new StorageError(409, 'Cancel or finish video export before opening a diagram.');
          if (explainId === undefined) return;
          grant.throwIfAborted();
          assertStudioBridgeAccess(explainId);
          if (!explainId) throw new StorageError(409, 'Open a diagram before starting Explain.');
          if (graph) {
            const { explainSteps } = await import('../presentation/sequence');
            const steps = explainSteps(graph);
            if (!steps.length)
              throw new StorageError(422, 'Add an Explain step before opening it.');
            if (stepId !== undefined && !steps.some(({ id }) => id === stepId))
              throw new StorageError(422, 'Choose an existing Explain step to open.');
            grant.throwIfAborted();
          }
        };
        await authorizeOpen();
        if (diagramId && (explainId === undefined || diagramId !== current?.diagram.id))
          await this.openCaptured(job, diagramId, ++this.navigation, undefined, authorizeOpen);
        else if (explainId && current) await authorizeOpen(current);
        if (explainId) {
          const authority = explainAuthority(explainId);
          await authority.check();
          const { waitForStudioExplainHost } = await import('../presentation/service');
          await waitForStudioExplainHost(explainId, authority.signal);
          payload = { ...input, diagramId: explainId };
        }
      }
      await authorize();
      return (await presentationRequest(
        endpoint,
        method,
        payload,
        authorize,
        operation.signal,
        explainAuthority,
      )) as T;
    }
    const diagramFile =
      method === 'POST' &&
      endpoint === '/import' &&
      !!data &&
      typeof data === 'object' &&
      !Array.isArray(data) &&
      ((data as { format?: unknown }).format === 'drawio' ||
        (data as { format?: unknown }).format === 'vsdx');
    const analysis =
      method === 'POST' &&
      ([
        '/sql/preview',
        '/sql/diagrams',
        '/code/preview',
        '/code/diagrams',
        '/code/project/preview',
        '/code/project/diagrams',
        '/diagram-files/preview',
      ].includes(endpoint) ||
        diagramFile ||
        /^\/diagrams\/[^/]+\/analytics(?:\/|$)/.test(endpoint));
    const controller = analysis ? new AbortController() : undefined;
    if (controller) this.analysisCommands.add(controller);
    const unsubscribe = controller
      ? useEditor.subscribe((state) => {
          if (
            !state.privacyAcknowledged ||
            state.mcpAccess === 'off' ||
            accessChoice !== this.accessChoice ||
            job.lifecycle !== this.lifecycle ||
            ((endpoint.endsWith('/diagrams') || diagramFile) && state.mcpAccess !== 'write')
          )
            controller.abort();
        })
      : undefined;
    try {
      const result = await this.execute<T>(
        path,
        method,
        data,
        {
          signal:
            controller?.signal ??
            ((import.meta.env.DEV || studioEnabled) &&
            method === 'POST' &&
            /^\/diagrams\/[^/]+\/history\/[^/]+\/restore$/.test(endpoint)
              ? studioBridgeGrant()
              : undefined),
          beforeRequest: authorize,
          beforeWrite: authorize,
          beforeHistoryWrite: authorize,
          externalJobAuthority: () => this.svgAuthority(access, job.lifecycle, endpoint),
          beforeAnalysisSave: analysis ? () => authorize() : undefined,
        },
        operation,
      );
      if (
        method === 'POST' &&
        ([
          '/spatial-diagrams',
          '/sql/diagrams',
          '/code/diagrams',
          '/code/project/diagrams',
        ].includes(endpoint) ||
          diagramFile)
      )
        await this.openCaptured(job, (result as Graph).diagram.id, ++this.navigation);
      return result;
    } finally {
      unsubscribe?.();
      if (controller) this.analysisCommands.delete(controller);
    }
  }
  async backup(originatingOperation?: WorkspaceOperation) {
    return this.withOperation(
      async (job) => {
        await this.requireStorageConsent(job.operation.storage);
        await job.check();
        useEditor.getState().finishEditing();
        flushSpatialCamera();
        await this.settled();
        return job.operation.storage.backup();
      },
      undefined,
      originatingOperation,
    );
  }
  async captureStudioPlayerReviewOperation(): Promise<WorkspaceOperation> {
    const lifecycle = this.lifecycle;
    const original = this.incarnation;
    const operation = await this.repo.db.captureOperation();
    const check = async () => {
      await operation.check();
      const current = await operation.storage.atomic('r', ['settings'], async (scope) => {
        await this.requireStorageConsent(scope);
        const { incarnation, transferPending } = await readWorkspaceIdentity(scope);
        if (transferPending)
          throw new StorageError(
            409,
            'Wait for the encrypted transfer to be verified, then reopen Player export.',
          );
        return incarnation;
      });
      await operation.check();
      this.assertLifecycle(lifecycle);
      if (original === undefined || original !== current || original !== this.incarnation)
        throw new StorageError(
          409,
          'The workspace changed. Reopen Player export to review the current project.',
        );
    };
    try {
      await check();
      return {
        storage: operation.storage,
        signal: operation.signal,
        check,
        dispose: () => operation.dispose(),
      };
    } catch (error) {
      operation.dispose();
      throw error;
    }
  }
  /** Called after key revocation; wait for cancelled jobs before allowing another unlock. */
  async clearUnlockedState() {
    this.stop();
    const lifecycle = this.lifecycle;
    for (const save of this.queuedSaves) save.graph = undefined;
    this.pending.clear();
    this.versions.clear();
    this.preferenceFailures.clear();
    this.accessCeiling = 'off';
    this.accessChoice++;
    this.settingsRevision++;
    this.repo.db.forgetDatasets();
    useEditor.getState().setGraph(null);
    useEditor.setState({
      diagrams: [],
      owners: [],
      clipboard: null,
      workspaceId: '',
      mcpAccess: 'off',
      privacyAcknowledged: false,
      lastExport: '',
      preferenceError: null,
      message: '',
      status: 'saved',
    });
    await this.queue;
    // Only clean this stopped lifecycle: an obsolete cleanup cannot reset a new app.
    if (lifecycle === this.lifecycle && this.stopped) {
      this.queue = Promise.resolve();
      this.queuedSaves.clear();
    }
  }
  get backupRestoreDestination(): string | undefined {
    return this.incarnation;
  }
  async restoreBackup(
    backup: WorkspaceBackup,
    mode: 'merge' | 'replace',
    reviewedDestination?: string,
  ) {
    const navigation = ++this.navigation;
    await this.withOperation(async (job) => {
      await this.requireStorageConsent(job.operation.storage);
      await job.check();
      flushSpatialCamera();
      await this.settled();
      await job.check();
      const graphs = await job.repo.restore(backup, mode, async (scope) => {
        await this.requireStorageConsent(scope);
        if (mode === 'replace' && reviewedDestination !== undefined)
          await assertBackupRestoreDestination(scope, reviewedDestination);
      });
      await job.check();
      resetBehaviorTrust();
      if (mode === 'replace') this.clearArtworkDrafts();
      this.versions.clear();
      if (navigation === this.navigation) useEditor.getState().setGraph(null);
      bridgeSessionToken().clear();
      await this.refresh(job);
      if (graphs[0]) await this.openCaptured(job, graphs[0].diagram.id, navigation);
    });
  }
  async deleteAll() {
    const navigation = ++this.navigation;
    await this.withOperation(async (job) => {
      await this.queue;
      await job.check();
      await job.repo.clearAll();
      await job.check();
      this.clearArtworkDrafts();
      resetBehaviorTrust();
      this.pending.clear();
      this.versions.clear();
      this.preferenceFailures.clear();
      this.publishPreferenceError();
      if (navigation === this.navigation) useEditor.getState().setGraph(null);
      useEditor.setState({ status: 'saved', message: '' });
      bridgeSessionToken().clear();
      await this.refresh(job);
    });
  }
  async remove(id: string) {
    await this.withOperation(async (job) => {
      await this.requireStorageConsent(job.operation.storage);
      await this.settled();
      await job.check();
      await job.repo.removeDiagram(id, (scope) => this.requireStorageConsent(scope));
      await job.check();
      this.versions.delete(id);
      await this.refresh(job);
    });
  }
  async resolve(strategy: 'copy' | 'discard' | 'retry') {
    const navigation = ++this.navigation;
    await this.withOperation(async (job) => {
      await this.requireStorageConsent(job.operation.storage);
      await this.queue;
      await job.check();
      if (navigation !== this.navigation) return;
      const local = useEditor.getState().graph;
      if (!local) return;
      if (strategy === 'copy') {
        const copy = structuredClone(local);
        copy.diagram.name += ' (local copy)';
        const stored = await job.repo.importGraph(copy, (scope) =>
          this.requireStorageConsent(scope),
        );
        await job.check();
        this.pending.delete(local.diagram.id);
        if (navigation === this.navigation) useEditor.setState({ status: 'saved', message: '' });
        await this.openCaptured(job, stored.diagram.id, navigation);
      } else if (strategy === 'discard') {
        const current = await job.operation.storage.graph(local.diagram.id);
        await job.check();
        if (navigation !== this.navigation) return;
        this.pending.delete(local.diagram.id);
        if (current) {
          this.versions.set(current.diagram.id, current.diagram.version);
          useEditor.getState().setGraph(current);
        } else useEditor.getState().setGraph(null);
        useEditor.setState({ status: 'saved', message: '' });
      } else {
        const current = await job.operation.storage.graph(local.diagram.id);
        const stored = await job.repo.saveGraph(local, current?.diagram.version ?? 0, (scope) =>
          this.requireStorageConsent(scope),
        );
        await job.check();
        this.pending.delete(local.diagram.id);
        this.versions.set(stored.diagram.id, stored.diagram.version);
        if (navigation === this.navigation) {
          resetBehaviorTrust(stored.diagram.id);
          useEditor.setState({ graph: stored, status: 'saved', message: '' });
        }
      }
      await this.refresh(job);
    });
  }
}
export const workspace = new Workspace();
