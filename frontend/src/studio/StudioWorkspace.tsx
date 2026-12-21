import { useStageWaitInput, type StudioWaitInput } from './stage-wait-input';
import { paletteProject } from './stage-palette';
import type { StudioFilmLoopRequest } from './film-loop-edit';
import { ReactFlowProvider } from '@xyflow/react';
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpToLine,
  BookOpen,
  Brush,
  Check,
  Crosshair,
  Diamond,
  Download,
  Eye,
  Film,
  LocateFixed,
  Maximize,
  Minimize,
  Pause,
  Pencil,
  PenTool,
  Play,
  RotateCcw,
  ScanLine,
  Settings2,
  Square,
  X,
  type LucideIcon,
} from 'lucide-react';
import {
  lazy,
  memo,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { Canvas } from '../canvas/Canvas';
import { canvasRulerSize } from '../canvas/CanvasRulers';
import { collaborationPermissions } from '../collaboration/access';
import { Field } from '../components/Field';
import { Modal } from '../components/Modal';
import { stableJson } from '../history/codec';
import { isWorkspaceFileDrag } from '../imports/fileRouting';
import { StorageError } from '../model/errors';
import type { Graph } from '../model/types';
import { capturePresentationView } from '../presentation/camera';
import type { PresentationStep } from '../presentation/sequence';
import { presentation, usePresentation } from '../presentation/service';
import { getSpatialView } from '../spatial/types';
import { useEditor } from '../state/editor';
import type { WorkspaceOperation } from '../storage/contracts';
import {
  studioLayoutSetsPreference,
  workspace,
  type StudioCastPlacement,
  type StudioCastReplacement,
  type StudioImagePaletteReview,
  type StudioPreparedCastAsset,
} from '../storage/workspace';
import {
  matchesStudioPreviewContent,
  simulationService,
  StudioAutomaticPlayInterrupted,
  StudioControlReset,
  studioPreviewContentChangedMessage,
  type StudioSimulationStart,
  type StudioSimulationView,
} from '../simulation/service';
import { StudioReplayInterrupted } from '../simulation/studio-replay-request';
import {
  blockedByStudioBehaviorFault,
  type StudioControlCommand,
  type StudioMonitorRate,
  type StudioExploreIntent,
  type StudioStageActivityIntent,
  type StudioStageFieldIntent,
  type StudioFieldScrollIntent,
  type StudioStageKeyIntent,
  type StudioStagePointerIntent,
} from '../simulation/protocol';
import { getBehaviorLibrary, type BehaviorDefinition } from '../behaviors/document';
import type { BehaviorStudioScope } from '../behaviors/language';
import { BEHAVIOR_STUDIO_VERSION } from '../behaviors/language-contract';
import { studioScriptKind } from '../behaviors/studio-scripts';
import {
  emptyStudioProject,
  getStudioProject,
  studioInkMaskSource,
  getStudioStageLayerOrder,
  isStudioCastFrameContent,
  studioBodyOwnsTrack,
  studioCastOriginalChangedMessage,
  studioCastOriginalKey,
  studioTrackProperties,
  supportsStudioColorAnimation,
  type CastMember,
  type SpriteInstance,
  type StudioAssetV1,
  type StudioProjectV1,
  type StudioRegistrationPoint,
  type StudioStageFrame,
} from './document';
import { studioFieldOverrides } from './field-placements';
import { prepareStudioImage, type PreparedStudioImage, type StudioImagePosition } from './images';
import type { BitmapConversion } from './bitmap-conversion';
import { indexedPngColors } from './indexed-png';
import type { StudioBitmap } from './bitmap';
import type { StudioVectorRequest, VectorDraft, VectorSave } from './vector-authoring';
import { StudioTrackControls } from './StudioTrackControls';
import { StudioMediaScope, StudioMediaStatus, StudioScoreAudio } from './StudioMediaPlayback';
import {
  StudioCastBehaviorAttachment,
  StudioCastPanel,
  studioCastDragType,
  type StudioCastBehaviorTarget,
  type StudioCastUsageTarget,
} from './StudioCastPanel';
import { withRuntimeSprites } from './runtime-sprites';
import { PuppetChannels, RuntimeChannels } from './RuntimeChannels';
import { StudioTemplateInstructions } from './StudioTemplateGuide';
import { studioTemplateInfo } from './template-catalog';
import { studioKeyWarning, studioPointerWarning } from '../simulation/studio-input-limits';
import { useStageKeyboard } from './stage-keyboard';
import { useStageFields } from './stage-fields';
import { studioStagePointers } from './stage-pointer';
import { importStudioCastCollection } from './cast-collections';
import { isEditableStudioCastContent, type StudioEditableCastContent } from './cast-content';
import { StudioChartInteractions } from './StudioChartInteractions';
import type { StudioLinkedSpritePlacement } from './StudioLinkedSprites';
import {
  StudioScore,
  type StudioScoreKeyframeSelection,
  type StudioScoreSpanSelection,
  type StudioScoreUsageRequest,
} from './StudioScore';
import { StudioScoreControls, type ScoreMarkerChoice } from './StudioScoreControls';
import { useScoreWindows, type ScoreWindowId } from './score-windows';
import { StudioSpanMoveable } from './StudioSpanMoveable';
import { useScoreDraftSave } from './StudioScoreEventForms';
import {
  StudioPreviewStartDialog,
  type StudioPreviewScenarioSelection,
} from './StudioPreviewStartDialog';
import { StudioScenePicker, StudioScoreCreation } from './StudioScenePicker';
import { StudioExplainPanel } from './StudioExplainPanel';
import { useStudioExplainPlayback } from './useStudioExplainPlayback';
import { StudioExploreControls } from './StudioExploreControls';
import { StudioExploreEditor } from './StudioExploreEditor';
import { StudioExploreReadout, studioExploreReadout } from './StudioExploreReadout';
import { formatStudioExploreValue } from './explore-controls';
import { createStudioExploreExample } from './explore-examples';
import { StudioKeyframesPanel } from './StudioKeyframesPanel';
import { StudioKeyframeDialog, type StudioKeyframeRequest } from './StudioKeyframeDialog';
import type { StudioKeyframeTarget } from './keyframe-authoring';
import type { StudioStageMotionWaypoint } from './StudioStageMotionPath';
import {
  StudioStageSprites,
  type StageActivationInput,
  type StudioStagePositionRecording,
} from './StudioStageSprites';
import { StudioStageGrid } from './StudioStageGrid';
import { StudioStageRulers } from './StudioStageRulers';
import { StudioStagePrecisionMenu } from './StudioStagePrecisionMenu';
import { useStagePrecision, useStageRulerShortcut } from './use-stage-precision';
import { StudioStageFramePanel } from './StudioStageFramePanel';
import { StudioStageTools, type StudioStageTool } from './StudioStageTools';
import {
  StudioStageViewport,
  type StudioStageBounds,
  type StudioStageCoordinates,
} from './StudioStageViewport';
import type { StudioStageLayerChange } from './stage-frame-authoring';
import { studioPanoramaRoute, type PanoramaView } from './panorama';
import type { StudioStageFrameExportSource } from './stage-frame-export';
import {
  stageSpriteArrangementTarget,
  studioStageArrangementLimit,
  type StageSpriteArrangement,
  type StageSpriteArrangementReview,
  type StageSpriteArrangementTarget,
} from './stage-sprite-arrangement';
import type { StageSpriteGeometryChange, StageSpriteGeometryReview } from './stage-sprite-geometry';
import { StudioPointEditor } from './StudioPointEditor';
import { StudioBehaviorEditor, type StudioBehaviorDraft } from './StudioBehaviorEditor';
import { StudioMessage } from './StudioMessage';
import { StudioBehaviorTrace } from './StudioBehaviorTrace';
import { StudioBehaviorDiagnostics } from './StudioBehaviorDiagnostics';
import { StudioBehaviorFaultNotice } from './StudioBehaviorFaultNotice';
import { StudioModelBehaviors } from './StudioModelBehaviors';
import { StudioPhysicsScenariosPanel } from './StudioPhysicsScenariosPanel';
import {
  getPreparedStudioPlayerPackage,
  subscribePreparedStudioPlayerPackage,
} from './player/preparations';
import { StudioPhysicsReadouts } from './StudioPhysicsReadouts';
import { createStudioPhysicsExample, type StudioPhysicsExampleKind } from './physics-examples';
import { StudioShapeDrawing } from './StudioShapeDrawing';
import { StudioStageContentDraft, type StudioStageDraftSelection } from './StudioStageContentDraft';
import {
  studioShapeContent,
  studioSpritePhysicsShape,
  studioSpriteResizeKeepsSquare,
  type StudioPhysicsEdit,
  type StudioShape,
} from './physics-authoring';
import type { StudioPhysicsBody, StudioPhysicsCommand } from './physics-definition';
import {
  studioBehaviorBindingsForTarget,
  type StudioBehaviorAttachment,
  type StudioBehaviorTarget,
  type StudioScriptScope,
} from './behavior-authoring';
import {
  studioCastBindingTargets,
  studioCastScriptTargets,
  studioScriptScope,
  studioScopeLabels,
} from './cast-behaviors';
import { claimStudioBehaviorDrag } from './behavior-drag';
import { useStudioDraftSave } from './useStudioDraftSave';
import {
  indexStudioSpriteActivations,
  studioSpriteActivationIds,
  studioSpriteActivationIdsAt,
  studioStageButtonMarker,
} from './behavior-references';
import {
  defaultStudioPanelLayout,
  parseStudioPanelLayout,
  StudioDock,
  type StudioPanelLayoutV1,
  type StudioSurfaceRequest,
} from './StudioDock';
import { StudioLayoutSets } from './StudioLayoutSets';
import {
  builtInStudioLayoutSets,
  readStudioLayoutSets,
  studioLayoutSetConflictMessage,
  studioLayoutSetName,
  type StudioLayoutSet,
} from './layout-sets';
import { useStudioFullscreen } from './useStudioFullscreen';
import {
  canAnimateStudioProperty,
  projectStudioKeyframes,
  type StudioKeyframeInput,
} from './keyframes';
import {
  captureStudioStageChart,
  captureStudioStageFrameExport,
  projectStudioPictureTransition,
  projectStudioStage,
  projectStudioStageCollider,
  projectStudioStageEffects,
  type StudioChannelVisibility,
} from './stage-projection';
import { visibleStudioTrails } from './sprite-trails';
import { projectStudioSpriteProperties } from './sprite-properties';
import { studioPropertyBindingSourceOptions } from './property-bindings';
import { StudioPropertyBindings } from './StudioPropertyBindings';
import {
  studioScoreTicksPerSecond,
  validStudioLoopRange,
  type StudioScoreLoopRange,
  type StudioScorePosition,
} from './score-runtime';
import {
  reviewStudioSavedRemoval,
  studioSavedObjectNouns,
  studioSavedRemovalBlocker,
  studioSavedRemovalConflict,
  type StudioSavedObject,
} from './saved-removal';
import { type StudioScoreEntryChange, type StudioScoreSceneChange } from './score-authoring';
import {
  readStudioStillSpanDuration,
  studioStillSpanDurationPreference,
} from './placement-preferences';
import {
  reviewStudioSpriteLayerRange,
  studioSpriteCastMemberChoices,
  type StudioSpritePropertyValues,
  type StudioSpriteOrder,
  type StudioStageScoreTarget,
} from './authoring';
import {
  copyStudioScoreSprites,
  reviewStudioScorePaste,
  type StudioScorePasteReview,
  type StudioScoreClipboard,
} from './score-clipboard';
import type { StudioFrameAction, StudioFrameClipboard } from './score-frames';
import { reviewStudioSpanSequence, type StudioScoreSequenceReview } from './score-sequence';
import './workspace.css';

type StagePosition = { xPx: number; yPx: number };
type StageMemberContent = Extract<StudioEditableCastContent, { kind: 'text' | 'button' }>;
type StageKeyboardOutline = {
  tool: StudioStageTool;
  bounds: StudioStageBounds;
  target: StudioStageScoreTarget;
  documentSession: number;
};
type StageDraftLocation = {
  position: StudioStageBounds;
  target: StudioStageScoreTarget;
  documentSession: number;
  saveError?: string;
};
type StageMemberDraft = StageDraftLocation & {
  member: CastMember & { content: StageMemberContent };
  fieldSelection: RefObject<StudioStageDraftSelection | null>;
  settingsOpen?: boolean;
};
type StageShapeDraft = StageDraftLocation & { id: string; shape: StudioShape };
type StudioKeyframeMovement = {
  label: string;
  target: StudioKeyframeTarget;
  input: StudioKeyframeInput;
  documentSession: number;
  stageMode?: 'motion' | 'recording';
  trigger?: HTMLElement;
  onCommitted?: () => void;
  error?: string;
};
type StudioAudioPlacementDraft = {
  documentSession: number;
  castId: string;
  name: string;
  sceneId?: string;
  firstFrame: number;
  error?: string;
};
type StudioCastPlacementOrigin = 'cast' | 'stage' | 'score';
type StudioCastPlacementDraft = StudioCastPlacement & {
  documentSession: number;
  origin: StudioCastPlacementOrigin;
  name: string;
  viewSceneId?: string;
  error?: string;
};
type StudioSpriteScheduleDraft = {
  documentSession: number;
  spriteId: string;
  name: string;
  target: StudioStageScoreTarget;
  error?: { message: string; retryable: boolean };
};
type StudioStageArrangementDraft = StageSpriteArrangementReview & {
  documentSession: number;
  error?: { message: string; retryable: boolean };
};
type StudioStageLayerDraft = {
  documentSession: number;
  change: StudioStageLayerChange;
  error?: { message: string; retryable: boolean };
};
type StudioStageSpriteGeometryDraft = StageSpriteGeometryReview & { documentSession: number };
type StudioStageSpriteGeometrySave = {
  draft: StudioStageSpriteGeometryDraft;
  error?: {
    message: string;
    retryable: boolean;
    pending: readonly StudioStageSpriteGeometryDraft[];
  };
};
type StudioStageImageDraft = {
  documentSession: number;
  workspaceIdentity: string | undefined;
  image: PreparedStudioImage;
  palette?: StudioImagePaletteReview;
  position: StagePosition;
  target: StudioStageScoreTarget;
  error?: string;
};
type StudioCastAssetDraft = {
  documentSession: number;
  workspaceIdentity: string | undefined;
  asset: StudioPreparedCastAsset;
  palette?: StudioImagePaletteReview;
  cueNotice?: string;
  replacement?: StudioCastReplacement;
  error?: string;
};
type BitmapConversionDraft = {
  source: StudioAssetV1;
  name: string;
  existing: boolean;
  movie?: { name: string; colors: readonly string[] };
  prepare: (options: BitmapConversion, signal: AbortSignal) => Promise<PreparedStudioImage>;
  version: number;
  documentSession: number;
  workspaceIdentity: string | undefined;
  stage?: { position: StagePosition; target: StudioStageScoreTarget };
};
type BitmapPaletteImport =
  | { kind: 'cast'; draft: StudioCastAssetDraft }
  | { kind: 'stage'; draft: StudioStageImageDraft };
type BitmapPaletteDraft = {
  documentSession: number;
  version: number;
  project?: StudioProjectV1;
  colors: readonly string[];
  name: string;
  target: BitmapPaletteImport | { kind: 'existing'; castId: string; mapped: boolean };
};
type StudioScoreSequenceDraft = { documentSession: number; error?: string } & (
  | {
      kind: 'paste';
      clipboard: StudioScoreClipboard;
      target: StudioScorePasteReview;
      onCommitted: (spanIds: readonly string[]) => void;
    }
  | { kind: 'reverse'; review: StudioScoreSequenceReview }
);
type StudioKeyframeSessionRequest = StudioKeyframeRequest & { documentSession: number };
type StudioPreviewActivation =
  | { kind: 'chart'; nodeId: string }
  | { kind: 'stage-sprite'; spriteId: string; input: StageActivationInput };
type StudioPreviewStartRequest = {
  documentSession: number;
  position: StudioScorePosition;
  sceneName: string;
  editRevision: number;
  previewRevision: number;
  session: symbol;
  run?: Pick<StudioSimulationView, 'id' | 'snapshotId'>;
  modelScenarios: readonly { id: string; name: string }[];
  physicsScenarios: readonly { id: string; name: string }[];
  initial: StudioPreviewScenarioSelection;
  controller: AbortController;
  submitting: boolean;
};
type StudioEditSelection = {
  castId?: string;
  spriteId?: string;
  spanId?: string;
  behaviorScope?: 'sprite' | 'span';
  openStage?: boolean;
};
type StudioSelection = { spriteId: string; spanId?: string };
type StudioRemoval = StudioSavedObject & {
  origin: 'stage' | 'inspector' | 'score' | 'physics';
};
type ExploreAction =
  | { kind: 'studio-play' | 'studio-pause' | 'studio-reset' | 'studio-stop' }
  | { kind: 'studio-input'; intent: StudioExploreIntent };

const layoutPreference = 'studio-panel-layout';
// Panel arrangements belong to the workspace and must survive a diagram remount.
let layoutWrite = Promise.resolve();
let latestLayoutRevision = 0;
const scoreEffectsLanesPreference = {
  score: 'studio-score-effects-lanes-hidden',
  score2: 'studio-score-2-effects-lanes-hidden',
};
// An ordinary Chart still subscribes to editor changes, independently of live Score updates.
const StudioChartsCanvas = memo(Canvas);
const StudioSpriteInspector = lazy(() =>
  import('./StudioSpriteInspector').then((m) => ({ default: m.StudioSpriteInspector })),
);
const StudioSpriteGroupInspector = lazy(() =>
  import('./StudioSpriteInspector').then((m) => ({ default: m.StudioSpriteGroupInspector })),
);
const StudioFilmLoopDialog = lazy(() => import('./StudioFilmLoopDialog'));
const StudioMotionRecorder = lazy(() => import('./StudioMotionRecorder'));
const StudioPositionTweenDialog = lazy(() => import('./StudioPositionTweenDialog'));
const StudioSpaceToTime = lazy(() => import('./StudioSpaceToTime'));
const StudioImageSequence = lazy(() => import('./StudioImageSequence'));
const StudioBitmapConversion = lazy(() => import('./StudioBitmapConversion'));
const StudioBitmapPalette = lazy(() => import('./StudioBitmapPalette'));
const StudioCastContentEditor = lazy(() =>
  import('./StudioCastContentEditor').then(({ StudioCastContentEditor }) => ({
    default: StudioCastContentEditor,
  })),
);
const StudioVectorPanel = lazy(() => import('./StudioVectorPanel'));
const StudioPaintPanel = lazy(() =>
  import('./StudioPaintPanel').then(({ StudioPaintPanel }) => ({ default: StudioPaintPanel })),
);
const StudioCastCollections = lazy(() =>
  import('./StudioCastCollections').then(({ StudioCastCollections }) => ({
    default: StudioCastCollections,
  })),
);

const StudioDuplicateDialog = lazy(() =>
  import('./StudioDuplicateDialog').then(({ StudioDuplicateDialog }) => ({
    default: StudioDuplicateDialog,
  })),
);
const StudioStageExportDialog = lazy(() =>
  import('./StudioStageExportDialog').then(({ StudioStageExportDialog }) => ({
    default: StudioStageExportDialog,
  })),
);
const StudioPlayerExportDialog = lazy(() =>
  import('./StudioPlayerExportDialog').then(({ StudioPlayerExportDialog }) => ({
    default: StudioPlayerExportDialog,
  })),
);
const StudioLinkedSprites = lazy(() =>
  import('./StudioLinkedSprites').then(({ StudioLinkedSprites }) => ({
    default: StudioLinkedSprites,
  })),
);
const StudioPhysicsInspector = lazy(() =>
  import('./StudioPhysicsInspector').then(({ StudioPhysicsInspector }) => ({
    default: StudioPhysicsInspector,
  })),
);
let openingExploreDiagram: string | undefined;

const layerActions = [
  { order: 'forward', label: 'Bring forward', towardFront: true, icon: ArrowUp },
  { order: 'backward', label: 'Send backward', towardFront: false, icon: ArrowDown },
  { order: 'front', label: 'Bring to front', towardFront: true, icon: ArrowUpToLine },
  { order: 'back', label: 'Send to back', towardFront: false, icon: ArrowDownToLine },
] as const satisfies ReadonlyArray<{
  order: StudioSpriteOrder;
  label: string;
  towardFront: boolean;
  icon: LucideIcon;
}>;

function StageLayerOrder({
  index,
  count,
  editable,
  captured,
  scoreDriven,
  saving,
  onReorder,
}: {
  index: number;
  count: number;
  editable: boolean;
  captured: boolean;
  scoreDriven: boolean;
  saving: boolean;
  onReorder: (order: StudioSpriteOrder) => void;
}) {
  return (
    <fieldset className="studio-layer-order" disabled={!editable}>
      <legend>Stage layer order</legend>
      {scoreDriven ? (
        <p>Move this sprite between Score channels to change its depth.</p>
      ) : (
        <>
          {layerActions.map(({ order, label, towardFront, icon: Icon }) => {
            const atEdge = towardFront ? index >= count - 1 : index <= 0;
            return (
              <button
                type="button"
                key={order}
                className="studio-action-icon"
                aria-label={label}
                title={label}
                aria-disabled={atEdge || saving || undefined}
                onClick={() => {
                  if (editable && !atEdge && !saving) onReorder(order);
                }}
              >
                <Icon size={16} aria-hidden="true" />
              </button>
            );
          })}
          {captured && editable && <p>Saved order applies to the next run.</p>}
        </>
      )}
    </fieldset>
  );
}

const removalDescriptions = {
  sprite: 'The Cast member and any linked Chart node or physics body stay in the project.',
  span: 'The sprite stays in the project.',
  channel: 'The sprites stay in the project.',
  body: 'This removes the body from future runs and releases its sprite links. The sprites and world settings stay in the project.',
  'physics-scenario': 'This removes the starting-body selection from future runs.',
};

function physicsBodyLabel(sprites: readonly SpriteInstance[], body: StudioPhysicsBody) {
  const linked = sprites.filter(({ bodyId }) => bodyId === body.id);
  const kind = body.type[0].toUpperCase() + body.type.slice(1);
  const links =
    linked.length === 1
      ? linked[0].name
      : linked.length
        ? `${linked.length} sprites`
        : 'No sprites';
  return `${kind} ${body.collider.kind} · ${links} · ${body.id.slice(-8)}`;
}

function removalName(project: StudioProjectV1, { kind, id }: StudioRemoval) {
  if (kind === 'sprite') return project.sprites.find((sprite) => sprite.id === id)?.name;
  if (kind === 'channel') return project.channels.find((channel) => channel.id === id)?.name;
  if (kind === 'physics-scenario')
    return project.physicsScenarios?.find((scenario) => scenario.id === id)?.name;
  if (kind === 'body') {
    const body = project.bodies?.find((body) => body.id === id);
    return body && physicsBodyLabel(project.sprites, body);
  }
  const span = project.spans.find((item) => item.id === id);
  if (!span) return undefined;
  const sprite = project.sprites.find(({ id }) => id === span.spriteId);
  const channel = project.channels.find(({ id }) => id === span.channelId);
  return `${sprite?.name ?? 'Sprite'} on ${channel?.name ?? 'Score'}, frames ${span.firstFrame} through ${span.endFrame - 1}`;
}

function removalConsequences(project: StudioProjectV1, { kind, id }: StudioRemoval) {
  if (kind === 'body') {
    const consequences: string[] = [];
    const scenarios =
      project.physicsScenarios?.filter(({ initialBodyIds }) => initialBodyIds.includes(id))
        .length ?? 0;
    const bindings =
      project.propertyBindings?.filter(
        ({ source }) => source.kind === 'body' && source.bodyId === id,
      ).length ?? 0;
    if (scenarios)
      consequences.push(
        `This removes the body from the starting selection in ${scenarios} saved physics ${scenarios === 1 ? 'scenario' : 'scenarios'}.`,
      );
    if (bindings)
      consequences.push(
        `${bindings} presentation property ${bindings === 1 ? 'binding' : 'bindings'} will use authored sprite values in future runs.`,
      );
    return consequences;
  }
  if (kind === 'physics-scenario') return [];
  const spanField = { sprite: 'spriteId', channel: 'channelId', span: 'id' } as const;
  const spans = new Set(
    project.spans.filter((span) => span[spanField[kind]] === id).map((span) => span.id),
  );
  const keyframes = (project.tracks ?? []).reduce(
    (count, track) => count + (spans.has(track.spanId) ? track.keyframes.length : 0),
    0,
  );
  const attachments =
    project.behaviorInstances?.filter(({ spriteId, spanId }) =>
      kind === 'sprite' ? spriteId === id : spanId !== undefined && spans.has(spanId),
    ).length ?? 0;
  const bindings =
    kind === 'sprite'
      ? (project.propertyBindings?.filter(({ spriteId }) => spriteId === id).length ?? 0)
      : 0;
  const counts = [
    { count: kind === 'span' ? 0 : spans.size, label: 'Score span' },
    { count: keyframes, label: 'keyframe' },
    { count: attachments, label: 'Behavior attachment' },
    { count: bindings, label: 'presentation property binding' },
  ]
    .filter(({ count }) => count > 0)
    .map(({ count, label }) => `${count} ${label}${count === 1 ? '' : 's'}`);
  return counts.length ? [`This also removes ${new Intl.ListFormat('en').format(counts)}.`] : [];
}

function StudioRemovalDialog({
  noun,
  label,
  details,
  description,
  blocker,
  confirm,
  close,
}: {
  noun: string;
  label: string;
  details: readonly string[];
  description: string;
  blocker: string;
  confirm: () => Promise<void>;
  close: () => void;
}) {
  const { alert, error, save, saving } = useScoreDraftSave();
  const issue = blocker || error;
  return (
    <Modal title={`Remove ${noun}`} close={close} dismissible={!saving}>
      <p>
        <strong>{label}</strong>
      </p>
      {details.map((detail) => (
        <p key={detail}>{detail}</p>
      ))}
      <p>{description}</p>
      {issue && (
        <p className="notice" role="alert" tabIndex={-1} ref={alert}>
          {issue}
        </p>
      )}
      <div className="modal-actions" aria-busy={saving || undefined}>
        <button type="button" disabled={saving} onClick={close}>
          Cancel
        </button>
        <button
          type="button"
          className="danger"
          disabled={saving || !!blocker}
          onClick={() => void save(confirm, close)}
        >
          Confirm {noun} removal
        </button>
      </div>
    </Modal>
  );
}

function reusableRun(run?: StudioSimulationView) {
  return run && !run.error && run.state?.status !== 'completed' && run.state?.status !== 'failed'
    ? run
    : undefined;
}

function explainSurface({
  view,
  nodeIds,
  edgeIds,
}: Pick<PresentationStep, 'view' | 'nodeIds' | 'edgeIds'>) {
  return view || nodeIds.length || edgeIds.length ? 'charts' : 'stage';
}

function initialLayout(graph: Graph): StudioPanelLayoutV1 {
  const project = getStudioProject(graph);
  const layout = defaultStudioPanelLayout();
  layout.stageOpen = !!project;
  // Give an artwork-only example the canvas on first open. Saved workspace
  // layouts still take precedence and Window can bring Charts back at any time.
  if (
    project &&
    !graph.nodes.length &&
    studioTemplateInfo(graph.diagram.metadata.studioTemplate)?.type === 'freeform'
  )
    layout.chartsOpen = false;
  layout.panels.cast.open = !!project;
  layout.panels.inspector.open = !!project;
  layout.panels.score.open = !!project?.scenes.length;
  return layout;
}

interface StudioWorkspaceProps {
  graph: Graph;
  castHost: HTMLElement | null;
  chartProperties?: ReactNode;
  windowHost: HTMLElement | null;
  onOpenBehaviorLibrary: (definitionId?: string) => void;
}

export default function StudioWorkspace(props: StudioWorkspaceProps) {
  return (
    <StudioMediaScope>
      <StudioWorkspaceView {...props} />
    </StudioMediaScope>
  );
}

function StudioWorkspaceView({
  graph,
  castHost,
  chartProperties,
  windowHost,
  onOpenBehaviorLibrary,
}: StudioWorkspaceProps) {
  const diagramId = graph.diagram.id;
  const documentSession = useEditor((state) => state.documentSession);
  // A Film Loop dialog snapshots the current revision, including span ranges.
  // Wait for earlier Score writes so a just-extended sprite can be edited directly.
  const filmEditPending = useEditor(
    (state) => state.pendingStudioWrites > 0 || state.status === 'saving',
  );
  const project = useMemo(() => getStudioProject(graph), [graph]);
  const stageSpriteOptions = useMemo(
    () =>
      project?.sprites.map(({ id, name }) => (
        <option key={id} value={id}>
          {name}
        </option>
      )),
    [project?.sprites],
  );
  const template = studioTemplateInfo(graph.diagram.metadata.studioTemplate);
  const [templateGuideOpen, setTemplateGuideOpen] = useState(false);
  useSyncExternalStore(
    simulationService.subscribe,
    simulationService.version,
    simulationService.version,
  );
  const playerPreparation = useSyncExternalStore(
    subscribePreparedStudioPlayerPackage,
    getPreparedStudioPlayerPackage,
    getPreparedStudioPlayerPackage,
  );
  const run = simulationService.studioView(diagramId);
  const [monitorRate, setMonitorRate] = useState<StudioMonitorRate>(1);
  const monitorRunId = run?.id;
  useLayoutEffect(() => {
    if (!monitorRunId || monitorRate === 1) return;
    simulationService.setStudioMonitorRate(diagramId, monitorRunId, monitorRate);
    return () => simulationService.setStudioMonitorRate(diagramId, monitorRunId, 1);
  }, [diagramId, monitorRunId, monitorRate]);
  const resetting = !!run && !run.error && simulationService.studioResetPending(diagramId, run.id);
  const live = run?.state;
  const behaviorFault = live?.behaviorFault;
  const pausedInDebugger = !!run?.debugPause;
  const player = usePresentation();
  const explainAudience =
    player.open && player.source === 'explain' && player.diagramId === diagramId;
  const audienceStep =
    explainAudience && project?.explainSteps?.find(({ id }) => id === player.explainStepId);
  const audienceSurface =
    audienceStep && player.status !== 'error'
      ? explainSurface({
          view: audienceStep.view,
          nodeIds: player.nodeIds,
          edgeIds: player.edgeIds,
        })
      : undefined;
  const studioSimulation = useMemo(
    () =>
      graph.simulation && live && run
        ? {
            run,
            state:
              live.status === 'paused' ? { ...live.model, status: 'paused' as const } : live.model,
          }
        : undefined,
    [graph.simulation, live, run],
  );
  const [editorPreview, setEditorPreview] = useState<{
    documentSession: number;
    position: StudioScorePosition;
    mode: 'edit' | 'preview';
  }>();
  const [previewStart, setPreviewStart] = useState<{
    request: StudioPreviewStartRequest;
    error?: string;
  }>();
  const activePreviewStart =
    previewStart?.request.documentSession === documentSession ? previewStart : undefined;
  const [replayRun, setReplayRun] = useState<string>();
  const replayRequest = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => replayRequest.current?.abort(), [diagramId]);
  const [editingSceneId, setEditingSceneId] = useState<string>();
  const scoreWindows = useScoreWindows(diagramId, documentSession);
  const [scoreChannelChoice, chooseScoreChannel] = useState<string>();
  const [scoreAudioId, setScoreAudioId] = useState<string>();
  const [markerChoice, setMarkerChoice] = useState<ScoreMarkerChoice>({ selectedMarker: '' });
  const [channelViews, setChannelViews] = useState<ReadonlyMap<string, StudioChannelVisibility>>(
    () => new Map(),
  );
  const currentChannelViews = useRef(channelViews);
  useLayoutEffect(() => {
    currentChannelViews.current = channelViews;
  }, [channelViews]);
  const [animationsEnabled, setAnimationsEnabled] = useState(true);
  const [stillDurationPreference, setStillDurationPreference] = useState<
    number | null | 'unavailable'
  >();
  const stillDurationFrames =
    typeof stillDurationPreference === 'number' ? stillDurationPreference : undefined;
  const [hiddenEffects, setHiddenEffects] = useState({ score: false, score2: false });
  const [keyframeEditorRequest, setKeyframeEditor] = useState<StudioKeyframeSessionRequest>();
  const [keyframeMovement, setKeyframeMovement] = useState<StudioKeyframeMovement>();
  const keyframeMovementWrite = useRef<StudioKeyframeMovement>(undefined);
  const [recordingPosition, setRecordingPosition] = useState<StudioKeyframeSessionRequest>();
  const stageKeyframesButton = useRef<HTMLButtonElement>(null);
  const [chartPreview, setChartPreview] = useState(false);
  const [stagePreview, setStagePreview] = useState(false);
  const [openedFromExplore] = useState(() => openingExploreDiagram === diagramId);
  const [exploreMode, setExploreMode] = useState(openedFromExplore);
  const [creatingExploreExample, setCreatingExploreExample] = useState(false);
  const panoramaViews = useRef(new Map<string, PanoramaView>());
  const [stageExport, setStageExport] = useState<StudioStageFrameExportSource>();
  const [duplicateSession, setDuplicateSession] = useState<number>();
  const [playerExport, setPlayerExport] = useState<
    { kind: 'manual' } | { kind: 'prepared'; id: string }
  >();
  const [physicsError, setPhysicsError] = useState('');
  const playbackAuthoringWrites = useRef(new Set<Promise<void>>());
  const [physicsBodyId, setPhysicsBodyId] = useState<string>();
  const [visibleCollider, setVisibleCollider] = useState<string>();
  const [shapeTool, setShapeTool] = useState<StudioStageTool | 'distort'>();
  const [toolsHidden, setToolsHidden] = useState(false);
  const [debuggerVisible, setDebuggerVisible] = useState(false);
  const [stageKeyboardOutline, setStageKeyboardOutline] = useState<StageKeyboardOutline>();
  const [stageMemberDraft, setStageMemberDraft] = useState<StageMemberDraft>();
  const [stageShapeDraft, setStageShapeDraft] = useState<StageShapeDraft>();
  const [audioPlacementDraft, setAudioPlacementDraft] = useState<StudioAudioPlacementDraft>();
  const audioPlacementWrite = useRef<StudioAudioPlacementDraft>(undefined);
  const [castPlacementDraft, setCastPlacementDraft] = useState<StudioCastPlacementDraft>();
  const castPlacementWrite = useRef<StudioCastPlacementDraft>(undefined);
  const [spriteScheduleDraft, setSpriteScheduleDraft] = useState<StudioSpriteScheduleDraft>();
  const spriteScheduleWrite = useRef<StudioSpriteScheduleDraft>(undefined);
  const [stageImageDraft, setStageImageDraft] = useState<StudioStageImageDraft>();
  const [conversion, setConversion] = useState<BitmapConversionDraft>();
  const [bitmapPalette, setBitmapPalette] = useState<BitmapPaletteDraft>();
  const stageImageWrite = useRef<StudioStageImageDraft>(undefined);
  const [sequence, setSequence] = useState<{
    documentSession: number;
    workspaceIdentity: string | undefined;
    version: number;
    items: import('./image-sequence').SequenceSource[];
    fromCast: boolean;
    initialIndex: number;
  }>();
  const [cueNotice, setCueNotice] = useState<{ id: string; text: string }>();
  const [castAssetDraft, setCastAssetDraft] = useState<StudioCastAssetDraft>();
  const castAssetWrite = useRef<StudioCastAssetDraft>(undefined);
  const scoreSequenceWrite = useRef<StudioScoreSequenceDraft>(undefined);
  const scoreSceneId = useRef<string>(undefined);
  const stageMemberWrite = useRef<{ shape: boolean; leaveTool: boolean } | undefined>(undefined);
  const [savingStageMemberId, setSavingStageMemberId] = useState<string>();
  const [stageDraftActionRail, setStageDraftActionRail] = useState<HTMLDivElement | null>(null);
  const lastShape = useRef<StudioShape>('rectangle');
  const preview = live?.preview;
  const editingScene = project?.scenes.find(({ id }) => id === editingSceneId);
  const editorPosition =
    editorPreview?.documentSession === documentSession ? editorPreview.position : undefined;
  const validEditorPreview =
    !run &&
    editorPosition &&
    (!editingScene || editorPosition.sceneId === editingScene.id) &&
    project?.scenes.some(
      ({ id, frameCount }) => id === editorPosition.sceneId && editorPosition.frame < frameCount,
    )
      ? editorPosition
      : undefined;
  const stageEditPosition = editorPreview?.mode === 'edit' ? validEditorPreview : undefined;
  const previewPosition = preview?.position ?? validEditorPreview;
  const livePosition = previewPosition ?? live?.score.position;
  const [runError, setRunError] = useState('');
  const [signals, setSignals] = useState({ upper: '20', lower: '10' });
  const [requestedScenarioId, setRequestedScenarioId] = useState('');
  const [requestedPhysicsScenarioId, setRequestedPhysicsScenarioId] = useState('');
  const [runModelBehaviors, setRunModelBehaviors] = useState(false);
  const [reserveNode, setReserveNode] = useState('');
  const [codeScope, setCodeScope] = useState<Exclude<BehaviorStudioScope, 'sprite'>>('frame');
  const [codeFrame, setCodeFrame] = useState('0');
  const [codeSceneId, setCodeSceneId] = useState<string>();
  const [codeCastId, setCodeCastId] = useState<string>();
  const keyframeEditor =
    keyframeEditorRequest?.documentSession === documentSession ? keyframeEditorRequest : undefined;
  useEffect(() => {
    if (keyframeEditorRequest && !keyframeEditor) setKeyframeEditor(undefined);
  }, [keyframeEditorRequest, keyframeEditor]);
  const codeDrafts = useMemo(() => new Map<string, StudioBehaviorDraft>(), [documentSession]);
  const [layout, setLayout] = useState(() => initialLayout(graph));
  const currentLayout = useRef(layout);
  const [layoutStatus, setLayoutStatus] = useState<'saving' | 'saved'>();
  const [customLayoutSets, setCustomLayoutSets] = useState<StudioLayoutSet[]>([]);
  const layoutSets = [...builtInStudioLayoutSets, ...customLayoutSets];
  const [layoutSetError, setLayoutSetError] = useState('');
  const [castId, setCastId] = useState<string>();
  const [paintRequest, setPaintRequest] = useState<{ documentSession: number; castId?: string }>();
  const [paintDirty, setPaintDirty] = useState(() => !!workspace.studioPaintDrafts.get(diagramId));
  // Keep the draft and history mounted after first use, including while hidden.
  const [paintSession, setPaintSession] = useState<number>();
  const [vectorRequest, setVectorRequest] = useState<
    StudioVectorRequest & { documentSession: number }
  >();
  const [vectorSession, setVectorSession] = useState<number>();
  const [secondScoreSession, setSecondScoreSession] = useState<number>();
  const [vectorDirty, setVectorDirty] = useState(
    () => !!workspace.studioVectorDrafts.get(diagramId),
  );
  useEffect(() => {
    if (layout.panels.vector.open) setVectorSession(documentSession);
  }, [documentSession, layout.panels.vector.open]);
  useEffect(() => {
    if (layout.panels.paint.open) setPaintSession(documentSession);
  }, [documentSession, layout.panels.paint.open]);
  useEffect(() => {
    if (layout.panels.score2.open) setSecondScoreSession(documentSession);
  }, [documentSession, layout.panels.score2.open]);
  const [castChartTargets, setCastChartTargets] = useState<{
    session: number;
    nodes: Record<string, string>;
  }>();
  const chartPlacementNodes =
    castChartTargets?.session === documentSession ? castChartTargets.nodes : undefined;
  const [castCollectionsOpen, setCastCollectionsOpen] = useState(false);
  const [castScriptDraft, setCastScript] = useState<{
    documentSession: number;
    definition?: BehaviorDefinition;
    scope: StudioScriptScope;
  }>();
  const castScript =
    castScriptDraft?.documentSession === documentSession ? castScriptDraft : undefined;
  const [selection, setSelection] = useState<StudioSelection>({ spriteId: '' });
  const [newStagePlacement, setNewStagePlacement] = useState<{
    revealWindow: ScoreWindowId;
    castId?: string;
    spanId: string;
    documentSession: number;
  }>();
  const [scoreSpanSelection, setScoreSpanSelection] = useState<StudioScoreSpanSelection>();
  const [scoreKeyframeSelection, setScoreKeyframeSelection] =
    useState<StudioScoreKeyframeSelection>();
  const [untimedStageSelection, setUntimedStageSelection] = useState<readonly string[]>();
  const [stageMultiple, setStageMultiple] = useState(false);
  const [stageArrangementError, setStageArrangementError] = useState('');
  const [stageArrangementDraft, setStageArrangementDraft] = useState<StudioStageArrangementDraft>();
  const stageArrangementWrite = useRef<StudioStageArrangementDraft>(undefined);
  const [stageLayerDraft, setStageLayerDraft] = useState<StudioStageLayerDraft>();
  const stageLayerWrite = useRef<StudioStageLayerDraft>(undefined);
  const [stageGeometrySave, setStageGeometrySave] = useState<StudioStageSpriteGeometrySave>();
  const stageGeometryWrite = useRef<{
    documentSession: number;
    pending: StudioStageSpriteGeometryDraft[];
  }>(undefined);
  const [inspectorTarget, setInspectorTarget] = useState<
    'chart' | 'sprite' | 'stage' | 'cast' | 'explain' | 'explore' | 'physics'
  >(openedFromExplore ? 'explore' : 'sprite');
  const [panelRequest, setPanelRequest] = useState<
    | {
        id: 'inspector' | ScoreWindowId | 'code' | 'paint' | 'vector' | 'cast' | 'message';
        focus?: 'cast-usage';
        scoreUsage?: StudioScoreUsageRequest;
      }
    | undefined
  >(() => (openedFromExplore ? { id: 'inspector' } : undefined));
  const [surfaceNavigation, setSurfaceNavigation] = useState<
    StudioSurfaceRequest & { documentSession: number }
  >();
  const [stageFocus, setStageFocus] = useState<{ spriteId: string; documentSession: number }>();
  const [behaviorNavigation, setBehaviorRequest] = useState<
    (
      | ({ definitionId: string } & StudioCastBehaviorTarget)
      | { kind: 'movie'; definitionId?: string; editSource: true }
      | ({ kind: 'frame'; definitionId?: string; editSource: true } & StudioScorePosition)
    ) & { documentSession: number }
  >();
  const behaviorRequest =
    behaviorNavigation?.documentSession === documentSession ? behaviorNavigation : undefined;
  const [behaviorScope, setBehaviorScope] = useState<'sprite' | 'span'>('sprite');
  const [spriteScriptRequest, setSpriteScriptRequest] = useState<{
    documentSession: number;
    spriteId: string;
    spanId?: string;
  }>();
  const [attachmentDraft, setBehaviorAttachment] = useState<{
    documentSession: number;
    definition: BehaviorDefinition;
    scopes: readonly BehaviorStudioScope[];
    acceptsAudio: boolean;
  }>();
  const behaviorAttachment =
    attachmentDraft?.documentSession === documentSession ? attachmentDraft : undefined;
  const [behaviorDropDraft, setBehaviorDrop] = useState<
    StudioBehaviorAttachment & { documentSession: number }
  >();
  const behaviorDrop =
    behaviorDropDraft?.documentSession === documentSession ? behaviorDropDraft : undefined;
  const behaviorDropSave = useStudioDraftSave('The Behavior could not be attached.');
  const [scoreEditError, setScoreEditError] = useState('');
  const [frameClipboard, setFrameClipboard] = useState<StudioFrameClipboard>();
  const [scoreClipboard, setScoreClipboard] = useState<StudioScoreClipboard>();
  const [scoreSequenceDraft, setScoreSequenceDraft] = useState<StudioScoreSequenceDraft>();
  const [filmDialog, setFilmDialog] = useState<{
    graph: Graph;
    documentSession: number;
    request: StudioFilmLoopRequest;
  }>();
  const [motionDialog, setMotionDialog] = useState<
    {
      documentSession: number;
      graph: Graph;
      sceneId: string;
    } & (
      | { kind: 'record'; spanIds: readonly string[]; firstFrame: number }
      | { kind: 'tween'; trackId: string }
    )
  >();
  const [spaceToTime, setSpaceToTime] = useState<{
    documentSession: number;
    graph: Graph;
    sceneId: string;
    spanIds: readonly string[];
  }>();
  useLayoutEffect(() => {
    if (run) {
      setBitmapPalette(undefined);
      setConversion(undefined);
      setSpaceToTime(undefined);
      setMotionDialog(undefined);
      setFilmDialog(undefined);
    }
  }, [run]);
  const [scoreActionStatus, setScoreActionStatus] = useState<{
    text: string;
    needsReview?: boolean;
  }>();
  useLayoutEffect(() => {
    setCastAssetDraft(undefined);
    setBitmapPalette(undefined);
    setConversion(undefined);
    setPaintRequest(undefined);
    setVectorRequest(undefined);
    setVectorDirty(!!workspace.studioVectorDrafts.get(diagramId));
    setPaintDirty(!!workspace.studioPaintDrafts.get(diagramId));
    setCastPlacementDraft(undefined);
    setSpriteScheduleDraft(undefined);
    setStageImageDraft(undefined);
    setScoreClipboard(undefined);
    setFrameClipboard(undefined);
    chooseScoreChannel(undefined);
    setScoreAudioId(undefined);
    setMarkerChoice({ selectedMarker: '' });
    setSpaceToTime(undefined);
    setMotionDialog(undefined);
    setFilmDialog(undefined);
    setScoreSequenceDraft(undefined);
    setScoreActionStatus(undefined);
    setScoreEditError('');
    setBehaviorDrop(undefined);
    playbackAuthoringWrites.current.clear();
  }, [documentSession]);
  const [removalRequest, setRemovalRequest] = useState<{
    target: StudioRemoval;
    documentSession: number;
    review: string;
  }>();
  const removalTarget =
    removalRequest?.documentSession === documentSession ? removalRequest.target : undefined;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [stageDropError, setStageDropError] = useState<{
    documentSession: number;
    message: string;
  }>();
  const surface = useRef<HTMLDivElement>(null);
  const stageCanvas = useRef<HTMLDivElement>(null);
  const spriteTab = useRef<HTMLButtonElement>(null);
  const physicsTab = useRef<HTMLButtonElement>(null);
  const physicsBodyPicker = useRef<HTMLSelectElement>(null);
  const physicsScenarioPicker = useRef<HTMLSelectElement>(null);
  function scoreRegion() {
    return scoreWindows.regions[scoreWindows.preferred(currentLayout.current)];
  }
  const coordinates = useRef<StudioStageCoordinates>(null);
  const root = useRef<HTMLElement>(null);
  const fullscreenExit = useRef<HTMLButtonElement>(null);
  const fullscreen = useStudioFullscreen(root);
  const pending = useRef<AbortController | undefined>(undefined);
  const playbackQueue = useRef(Promise.resolve());
  const playbackConfirmation = useRef<AbortController | undefined>(undefined);
  const physicsQueue = useRef(Promise.resolve());
  const pendingForceStarts = useRef<Map<string, AbortController>>(undefined);
  useStudioExplainPlayback(diagramId, playbackQueue, studioStartOptions, prepareExplainView);
  const playbackSession = useRef(Symbol());
  const interruptPlayback = useCallback(() => {
    playbackSession.current = Symbol();
    playbackConfirmation.current?.abort();
  }, []);
  const previewRevision = useRef(0);
  const scorePreviewRevision = useRef(0);
  const previewStartRequest = useRef<StudioPreviewStartRequest>(undefined);
  useLayoutEffect(() => {
    const request = previewStartRequest.current;
    if (!request || request.documentSession === documentSession) return;
    previewStartRequest.current = undefined;
    request.controller.abort();
    setPreviewStart(undefined);
    const frame = requestAnimationFrame(() => {
      if (
        useEditor.getState().documentSession === documentSession &&
        document.activeElement === document.body
      )
        scoreRegion().current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [documentSession]);
  const userSelected = useRef(false);
  const userArrangedPanels = useRef(false);
  const layoutRevision = useRef<number>(undefined);
  const hasScene = !!project?.scenes.length;
  const scoreAvailable = hasScene || !!run?.project.scenes.length;
  const hasProject = !!project;
  const selectionKey = `studio-selection:${diagramId}`;
  const selectedNodes = useEditor((state) => state.selectedNodes);
  const selectedEdges = useEditor((state) => state.selectedEdges);
  const selectedNodeId = selectedNodes[0];
  const selectedEdgeId = selectedEdges[0];
  useEffect(() => {
    if (selectedNodeId || selectedEdgeId)
      setInspectorTarget((target) =>
        target === 'explain' || target === 'explore' ? target : 'chart',
      );
  }, [selectedNodeId, selectedEdgeId]);
  useEffect(() => {
    if (openingExploreDiagram === diagramId) openingExploreDiagram = undefined;
  }, [diagramId]);
  useEffect(
    () => () => {
      pending.current?.abort();
      layoutRevision.current = undefined;
    },
    [],
  );
  useEffect(() => {
    const unsubscribe = simulationService.subscribeStudioStop((stoppedDiagramId, reason) => {
      if (stoppedDiagramId !== diagramId) return;
      interruptPlayback();
      if (reason === 'controls') presentation.explainRunStopped(diagramId);
    });
    return () => {
      unsubscribe();
      interruptPlayback();
      previewStartRequest.current?.controller.abort();
      previewStartRequest.current = undefined;
      simulationService.stopStudio(diagramId);
    };
  }, [diagramId, interruptPlayback]);
  useEffect(() => {
    const { db } = workspace.repo;
    let readRevision = 0;
    let watchLayoutRecovery = useEditor.getState().preferenceError?.key === layoutPreference;
    const readLayout = (recovering = false) => {
      const revision = ++readRevision;
      void layoutWrite
        .then(() => (revision === readRevision ? db.settings.get(layoutPreference) : undefined))
        .then((entry) => {
          if (revision !== readRevision || !entry) return;
          if (userArrangedPanels.current) {
            if (recovering && stableJson(entry.value) === stableJson(currentLayout.current))
              setLayoutStatus('saved');
            return;
          }
          const saved = parseStudioPanelLayout(entry.value);
          if (!hasProject) {
            saved.panels.cast.open = false;
            saved.panels.inspector.open = false;
            if (!scoreAvailable) {
              saved.panels.score.open = false;
              saved.panels.score2.open = false;
            }
          }
          if (openedFromExplore) {
            saved.chartsOpen = true;
            saved.stageOpen = true;
            saved.panels.inspector.open = true;
          }
          if (stableJson(saved) === stableJson(currentLayout.current)) return;
          currentLayout.current = saved;
          setLayout(saved);
        })
        .catch(() => undefined);
    };
    readLayout();
    // The workspace-wide Retry save can commit the layout after a diagram remount.
    const unsubscribeErrors = useEditor.subscribe(({ preferenceError }) => {
      watchLayoutRecovery =
        !!preferenceError && (watchLayoutRecovery || preferenceError.key === layoutPreference);
    });
    const unsubscribeCommits = db.subscribe(({ stores }) => {
      if (watchLayoutRecovery && stores.includes('settings')) readLayout(true);
    });
    return () => {
      readRevision++;
      unsubscribeErrors();
      unsubscribeCommits();
    };
  }, [hasProject, openedFromExplore, scoreAvailable]);
  useEffect(() => {
    const { db } = workspace.repo;
    let revision = 0;
    const refresh = () => {
      const current = ++revision;
      void db.settings
        .get(studioLayoutSetsPreference)
        .then((entry) => {
          if (current !== revision) return;
          setCustomLayoutSets(readStudioLayoutSets(entry?.value));
          setLayoutSetError('');
        })
        .catch(() => {
          if (current === revision) setLayoutSetError('The saved layouts could not be loaded.');
        });
      void db.settings
        .get(studioStillSpanDurationPreference)
        .then((entry) => {
          if (current === revision)
            setStillDurationPreference(readStudioStillSpanDuration(entry?.value) ?? null);
        })
        .catch(() => {
          if (current === revision) setStillDurationPreference('unavailable');
        });
      void Promise.all([
        db.settings.get(scoreEffectsLanesPreference.score),
        db.settings.get(scoreEffectsLanesPreference.score2),
      ])
        .then(([first, second]) => {
          if (current === revision)
            setHiddenEffects({ score: first?.value === true, score2: second?.value === true });
        })
        .catch(() => undefined);
    };
    refresh();
    const unsubscribe = db.subscribe(({ stores }) => {
      if (stores.includes('settings')) refresh();
    });
    return () => {
      revision++;
      unsubscribe();
    };
  }, []);
  useEffect(() => {
    if (fullscreen.mode) fullscreenExit.current?.focus({ preventScroll: true });
  }, [fullscreen.mode]);
  useEffect(() => {
    let active = true;
    void workspace.repo.db.settings
      .get(selectionKey)
      .then((entry) => {
        const value = entry?.value as Partial<StudioSelection> | undefined;
        if (active && !userSelected.current && typeof value?.spriteId === 'string')
          setSelection({
            spriteId: value.spriteId,
            ...(typeof value.spanId === 'string' ? { spanId: value.spanId } : {}),
          });
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [selectionKey]);

  const selectedSpriteIndex =
    project?.sprites.findIndex(({ id }) => id === selection.spriteId) ?? -1;
  const selected = project?.sprites[selectedSpriteIndex];
  const selectedMember = project?.cast.find((member) => member.id === selected?.castId);
  const selectedAssetId =
    selectedMember?.content.kind === 'asset' ? selectedMember.content.assetId : undefined;
  const selectedCastMember = project?.cast.find((member) => member.id === castId);
  const savedBodies = project?.bodies;
  const savedSprites = project?.sprites;
  const physicsBodyChoices = useMemo(
    () =>
      savedSprites &&
      savedBodies?.map((body) => ({
        id: body.id,
        label: physicsBodyLabel(savedSprites, body),
      })),
    [savedBodies, savedSprites],
  );
  const capturedPhysicsProject = run?.project;
  const capturedBodies = capturedPhysicsProject?.bodies;
  const capturedOnlyBodies = useMemo(() => {
    const savedIds = new Set(savedBodies?.map(({ id }) => id));
    return capturedBodies?.filter(({ id }) => !savedIds.has(id)) ?? [];
  }, [capturedBodies, savedBodies]);
  const selectedBody = savedBodies?.find(({ id }) => id === selected?.bodyId);
  const inspectedPhysicsBody =
    savedBodies?.find(({ id }) => id === physicsBodyId) ??
    capturedOnlyBodies.find(({ id }) => id === physicsBodyId) ??
    selectedBody ??
    savedBodies?.[0] ??
    capturedOnlyBodies[0];
  const colliderBodyAvailable =
    savedBodies?.some(({ id }) => id === visibleCollider) ||
    capturedBodies?.some(({ id }) => id === visibleCollider);
  useEffect(() => {
    if (visibleCollider && !colliderBodyAvailable) setVisibleCollider(undefined);
  }, [colliderBodyAvailable, visibleCollider]);
  const selectedChartNode = graph.nodes.find(({ id }) => id === selectedNodeId);
  const previewBindings = (reusableRun(run)?.project ?? project)?.chartBindings;
  const chartTargets = useMemo(
    () =>
      new Set(
        behaviorFault || pausedInDebugger ? [] : previewBindings?.map(({ nodeId }) => nodeId),
      ),
    [behaviorFault, pausedInDebugger, previewBindings],
  );
  const scene =
    editingScene ??
    project?.scenes.find(({ id }) => id === livePosition?.sceneId) ??
    project?.scenes[0];
  useLayoutEffect(() => {
    scoreSceneId.current = scene?.id;
  }, [scene?.id]);
  const codeScene = project?.scenes.find(({ id }) => id === codeSceneId) ?? scene;
  const codeUsesScene = codeScope === 'frame' || codeScope === 'scene';
  const codeMembers = useMemo(() => studioCastScriptTargets(project), [project]);
  const codeMember = codeMembers.find(({ id }) => id === codeCastId) ?? codeMembers[0];
  const sceneChannels = project?.channels.filter(({ sceneId }) => sceneId === scene?.id) ?? [];
  const sceneChannelView = scene && channelViews.get(scene.id);
  const scorePlacementFrame =
    scene && livePosition?.sceneId === scene.id
      ? Math.min(livePosition.frame, scene.frameCount - 1)
      : 0;
  const unsupported = graph.diagram.settings.studio !== undefined && !project;
  const shared = collaborationPermissions.role(diagramId) !== undefined;
  const editable = !unsupported && !shared;
  const activeCastAsset =
    editable && castAssetDraft?.documentSession === documentSession ? castAssetDraft : undefined;
  const activeStageImage =
    editable && stageImageDraft?.documentSession === documentSession ? stageImageDraft : undefined;
  const activeCastPlacement =
    editable && castPlacementDraft?.documentSession === documentSession
      ? castPlacementDraft
      : undefined;
  const activeSpriteSchedule =
    editable && spriteScheduleDraft?.documentSession === documentSession
      ? spriteScheduleDraft
      : undefined;
  const spriteSchedulePending =
    !!activeSpriteSchedule && (activeSpriteSchedule.error?.retryable ?? true);
  const activeScoreSequence =
    editable && scoreSequenceDraft?.documentSession === documentSession
      ? scoreSequenceDraft
      : undefined;
  const alternateCastMembers = useMemo(
    () =>
      editable && project && selected
        ? studioSpriteCastMemberChoices(project, selected).filter(
            ({ id }) => id !== selected.castId,
          )
        : undefined,
    [editable, project, selected],
  );
  const stageLayerOrder = project ? getStudioStageLayerOrder(project) : 'score';
  const activeStageLayer =
    stageLayerDraft?.documentSession === documentSession ? stageLayerDraft : undefined;
  const stageLayerSaving = !!activeStageLayer && !activeStageLayer.error;
  const stageLayerRetryAvailable =
    editable &&
    (activeStageLayer?.change.kind === 'mode' ||
      activeStageLayer?.change.spriteId === selection.spriteId);
  const availablePlayerPreparation =
    editable &&
    playerPreparation?.summary.diagramId === diagramId &&
    !playerPreparation.signal.aborted
      ? playerPreparation
      : undefined;
  const reviewedPlayerPreparation =
    playerExport?.kind === 'prepared' && availablePlayerPreparation?.summary.id === playerExport.id
      ? availablePlayerPreparation
      : undefined;
  useEffect(() => {
    if (playerExport?.kind === 'prepared' && !reviewedPlayerPreparation)
      setPlayerExport((current) => (current === playerExport ? undefined : current));
  }, [playerExport, reviewedPlayerPreparation]);
  const removalLabel =
    editable && project && removalTarget ? removalName(project, removalTarget) : undefined;
  const removalDetails =
    project && removalTarget && removalLabel !== undefined
      ? removalConsequences(project, removalTarget)
      : [];
  const removalBlocker = useMemo(() => {
    if (!project || !removalTarget) return '';
    if (reviewStudioSavedRemoval(project, removalTarget) !== removalRequest?.review)
      return studioSavedRemovalConflict(removalTarget.kind);
    if (
      removalTarget.kind === 'channel' ||
      removalTarget.kind === 'span' ||
      removalTarget.kind === 'sprite'
    )
      return studioSavedRemovalBlocker(graph, removalTarget);
    return '';
  }, [graph, project, removalRequest?.review, removalTarget]);
  const sceneRemovalBlocker = useCallback(
    (id: string) => studioSavedRemovalBlocker(graph, { kind: 'scene', id }),
    [graph],
  );
  useEffect(() => {
    if (removalRequest && removalLabel === undefined) setRemovalRequest(undefined);
  }, [removalLabel, removalRequest]);
  const spatial = getSpatialView(graph).mode === '3d';
  const stageOnly = fullscreen.mode === 'stage';
  const spatialExplainStage = spatial && editable && audienceSurface === 'stage';
  const panelOpen = layout.panels.cast.open && editable && !stageOnly;
  const workspaceError =
    (stageDropError?.documentSession === documentSession && stageDropError.message) ||
    (!panelOpen ? error : '');
  const scoreVisible =
    (layout.panels.score.open || layout.panels.score2.open) && editable && !stageOnly;
  const studioToolsOpen = layout.stageOpen || layout.panels.inspector.open;
  const capture = live && run ? run.project : project;
  const stageFrame = capture?.stageFrame;
  const exploring = editable && exploreMode && !chartPreview && !stagePreview && !explainAudience;
  const exploreControls = (run?.project ?? project)?.exploreControls ?? [];
  const exploreModel = run?.model ?? graph.simulation;
  const exploreReadout = exploring
    ? studioExploreReadout(exploreControls, exploreModel, live)
    : undefined;
  const stageAudience = stageOnly || stagePreview || chartPreview || explainAudience || exploring;
  const canSendPhysics =
    editable &&
    !resetting &&
    !!live?.physics &&
    !pausedInDebugger &&
    !behaviorFault &&
    !previewPosition &&
    (live.status === 'running' || live.status === 'paused');
  const behaviorDefinitions = useMemo(() => getBehaviorLibrary(graph).definitions, [graph]);
  useEffect(() => {
    if (attachmentDraft && (!behaviorAttachment || !editable)) setBehaviorAttachment(undefined);
  }, [attachmentDraft, behaviorAttachment, editable]);
  useEffect(() => {
    if (castScriptDraft && (!castScript || !editable)) setCastScript(undefined);
  }, [castScript, castScriptDraft, editable]);
  const authoredActivationIndex = useMemo(
    () => indexStudioSpriteActivations(stageAudience ? project : undefined, behaviorDefinitions),
    [behaviorDefinitions, project, stageAudience],
  );
  const stageActivationIndex = run?.spriteActivationIndex ?? authoredActivationIndex;
  const stageTransport =
    !toolsHidden &&
    stageOnly &&
    (scoreAvailable ||
      !!stageFrame ||
      !!stageActivationIndex.bySprite.size ||
      !!capture?.cast.some(({ content }) => content.kind === 'button'));
  const stageRunError = behaviorFault ? '' : runError || run?.error || live?.message;
  const canEditStage = editable && !stageAudience && (!previewPosition || !!stageEditPosition);
  const canAuthorStage = canEditStage && !run;
  const distorting = canAuthorStage && shapeTool === 'distort';
  const drawingTool = canAuthorStage && shapeTool !== 'distort' ? shapeTool : undefined;
  const retainedStageOutline =
    drawingTool &&
    stageKeyboardOutline?.tool === drawingTool &&
    stageKeyboardOutline.documentSession === documentSession
      ? stageKeyboardOutline
      : undefined;
  const activeStageOutline = layout.stageOpen ? retainedStageOutline : undefined;
  const retainedStageMemberDraft =
    editable && stageMemberDraft?.documentSession === documentSession
      ? stageMemberDraft
      : undefined;
  const activeStageMemberDraft =
    canAuthorStage && layout.stageOpen ? retainedStageMemberDraft : undefined;
  const stageMemberSaving =
    !!retainedStageMemberDraft && savingStageMemberId === retainedStageMemberDraft.member.id;
  const retainedStageShapeDraft =
    editable && stageShapeDraft?.documentSession === documentSession ? stageShapeDraft : undefined;
  const activeStageShapeDraft =
    canAuthorStage && layout.stageOpen ? retainedStageShapeDraft : undefined;
  const stageShapeSaving =
    !!retainedStageShapeDraft && savingStageMemberId === retainedStageShapeDraft.id;
  const stageTool = activeStageShapeDraft?.shape ?? drawingTool;
  const activeAudioPlacement =
    editable && audioPlacementDraft?.documentSession === documentSession
      ? audioPlacementDraft
      : undefined;
  const activeKeyframeMovement =
    editable && keyframeMovement?.documentSession === documentSession
      ? keyframeMovement
      : undefined;
  useEffect(() => {
    if (stageKeyboardOutline && !retainedStageOutline) setStageKeyboardOutline(undefined);
    if (stageMemberDraft && !retainedStageMemberDraft) setStageMemberDraft(undefined);
    if (stageShapeDraft && !retainedStageShapeDraft) setStageShapeDraft(undefined);
    if (audioPlacementDraft && !activeAudioPlacement) setAudioPlacementDraft(undefined);
    if (keyframeMovement && !activeKeyframeMovement) setKeyframeMovement(undefined);
  }, [
    activeAudioPlacement,
    activeKeyframeMovement,
    audioPlacementDraft,
    keyframeMovement,
    retainedStageMemberDraft,
    retainedStageOutline,
    retainedStageShapeDraft,
    stageKeyboardOutline,
    stageMemberDraft,
    stageShapeDraft,
  ]);
  const canDropScoreAudio =
    canAuthorStage &&
    !busy &&
    !!scene &&
    (!hiddenEffects.score || (layout.panels.score2.open && !hiddenEffects.score2));
  const legacyBehaviorIds = new Set(
    behaviorDefinitions
      .filter(({ version }) => version !== BEHAVIOR_STUDIO_VERSION)
      .map(({ id }) => id),
  );
  const frameTarget =
    codeScene &&
    codeFrame.trim() &&
    Number.isSafeInteger(Number(codeFrame)) &&
    Number(codeFrame) >= 0 &&
    Number(codeFrame) < codeScene.frameCount
      ? { sceneId: codeScene.id, frame: Number(codeFrame) }
      : undefined;
  const codeTarget =
    codeScope === 'cast'
      ? codeMember && { castId: codeMember.id }
      : codeScope === 'movie'
        ? ({ movie: true } as const)
        : codeScope === 'scene'
          ? codeScene && { sceneId: codeScene.id }
          : frameTarget;
  const codeTargetKey =
    codeScope === 'cast'
      ? `cast:${codeMember?.id}`
      : codeScope === 'movie'
        ? 'movie'
        : codeScope === 'scene'
          ? `scene:${codeScene?.id}`
          : `frame:${codeScene?.id}:${frameTarget?.frame}`;
  const codeTargetLabel =
    codeScope === 'cast'
      ? codeMember?.label
      : codeScope === 'movie'
        ? 'Movie'
        : codeScope === 'scene'
          ? codeScene?.name
          : `${codeScene?.name} · Frame ${frameTarget?.frame}`;
  const openingSceneId = stageAudience ? capture?.scenes[0]?.id : undefined;
  const renderedStagePosition = useMemo(
    () => livePosition ?? (openingSceneId ? { sceneId: openingSceneId, frame: 0 } : undefined),
    [livePosition, openingSceneId],
  );
  const frame = renderedStagePosition?.frame;
  const frameScene = renderedStagePosition?.sceneId;
  const puppetChannels = previewPosition ? undefined : live?.behaviors?.puppetChannels;
  const advanceFilmLoops = !!live?.score.started && !previewPosition;
  const gifFrames = advanceFilmLoops ? live.score.gifFrames : undefined;
  const pose = useMemo(
    () =>
      capture && frameScene !== undefined && frame !== undefined
        ? projectStudioKeyframes(
            capture,
            { sceneId: frameScene, frame },
            animationsEnabled,
            puppetChannels,
            advanceFilmLoops,
            gifFrames,
          )
        : undefined,
    [capture, frameScene, frame, animationsEnabled, puppetChannels, advanceFilmLoops, gifFrames],
  );
  const selectedSpans = project?.spans.filter((span) => span.spriteId === selected?.id) ?? [];
  const visibleSpan = selected ? pose?.get(selected.id)?.spanId : undefined;
  const selectedSpan =
    selectedSpans.find(({ id }) => id === selection.spanId) ??
    selectedSpans.find(({ id }) => id === visibleSpan) ??
    selectedSpans.find(({ channelId }) => sceneChannels.some(({ id }) => id === channelId));
  const stageKeyframeFrame = livePosition?.frame ?? selectedSpan?.firstFrame;
  const stageKeyframeRequest: StudioKeyframeSessionRequest | undefined =
    editable &&
    !stageAudience &&
    !shapeTool &&
    !activeStageShapeDraft &&
    layout.stageOpen &&
    scene &&
    selectedSpan &&
    sceneChannels.some(({ id }) => id === selectedSpan.channelId) &&
    (!livePosition || livePosition.sceneId === scene.id) &&
    stageKeyframeFrame !== undefined &&
    stageKeyframeFrame >= selectedSpan.firstFrame &&
    stageKeyframeFrame < selectedSpan.endFrame &&
    (!run || (live && live.status !== 'running')) &&
    (sceneChannelView?.soloChannelId
      ? sceneChannelView.soloChannelId === selectedSpan.channelId
      : !sceneChannelView?.hiddenChannelIds.has(selectedSpan.channelId))
      ? {
          origin: 'stage',
          spanId: selectedSpan.id,
          sceneId: scene.id,
          sceneFrame: stageKeyframeFrame,
          documentSession,
        }
      : undefined;
  const canRecordPosition =
    stageKeyframeRequest &&
    project &&
    selected &&
    !selected.locked &&
    canAnimateStudioProperty(project, selected, 'position');
  const recording =
    canRecordPosition &&
    recordingPosition &&
    recordingPosition.documentSession === documentSession &&
    stageKeyframeRequest &&
    recordingPosition.spanId === stageKeyframeRequest.spanId &&
    recordingPosition.sceneId === stageKeyframeRequest.sceneId &&
    recordingPosition.sceneFrame === stageKeyframeRequest.sceneFrame
      ? recordingPosition
      : undefined;
  useEffect(() => {
    if (recordingPosition && !recording) setRecordingPosition(undefined);
  }, [recordingPosition, recording]);
  const recordingFrame = recording?.sceneFrame;
  const recordingScene = recording?.sceneId;
  let positionRecording: StudioStagePositionRecording | undefined;
  if (recording && selectedSpan) {
    const frame = recording.sceneFrame - selectedSpan.firstFrame;
    const track = project?.tracks?.find(
      ({ spanId, property }) => spanId === selectedSpan.id && property === 'position',
    );
    positionRecording = {
      key: `${recording.spanId}/${recording.sceneFrame}/${selectedSpan.firstFrame}/${selectedSpan.endFrame}`,
      frame,
      target: {
        span: selectedSpan,
        sceneId: recording.sceneId,
        property: 'position',
        trackId: track?.id,
        original: track?.keyframes.find((key) => key.frame === frame),
        stagePosition: true,
      },
    };
  }
  const recordingPose = useMemo(
    () =>
      project && recordingScene !== undefined && recordingFrame !== undefined
        ? projectStudioKeyframes(project, { sceneId: recordingScene, frame: recordingFrame })
        : undefined,
    [project, recordingScene, recordingFrame],
  );
  const stagePose = recordingPose ?? pose;
  const stageSource = recording ? project : capture;
  const capturedChart = live && !recording ? run?.stageChart : undefined;
  const visibleActivationIds = useMemo(
    () => studioSpriteActivationIdsAt(stageActivationIndex, pose),
    [pose, stageActivationIndex],
  );
  const stageSceneId = recordingScene ?? frameScene ?? scene?.id;
  const stageChannelView =
    !stageAudience && stageSceneId ? channelViews.get(stageSceneId) : undefined;
  const stageVisibility = useMemo(
    () =>
      stageSceneId && (stageChannelView || (!stagePose && (stageSource?.scenes.length ?? 0) > 1))
        ? { sceneId: stageSceneId, hiddenChannelIds: new Set<string>(), ...stageChannelView }
        : undefined,
    [stageChannelView, stageSceneId, stagePose, stageSource],
  );
  const authoredStage = useMemo(
    () =>
      stageSource &&
      projectStudioStage(
        stageSource,
        stagePose,
        stageVisibility,
        stageSceneId ? { sceneId: stageSceneId, frame: 0 } : undefined,
      ),
    [stageSource, stagePose, stageVisibility, stageSceneId],
  );
  const stageEffects = useMemo(
    () =>
      projectStudioStageEffects(capture, {
        animationsEnabled,
        monitorRate,
        position: renderedStagePosition,
        live,
        preview: !!previewPosition,
        recording:
          recordingScene !== undefined && recordingFrame !== undefined
            ? { project, position: { sceneId: recordingScene, frame: recordingFrame } }
            : undefined,
      }),
    [
      capture,
      live,
      animationsEnabled,
      monitorRate,
      renderedStagePosition,
      previewPosition,
      project,
      recordingScene,
      recordingFrame,
    ],
  );
  const stageTrails = useMemo(() => {
    const trails = stageEffects.trails;
    if (!trails?.length || !stageChannelView || !authoredStage || !stageSource) return trails;
    return visibleStudioTrails(
      trails,
      stageChannelView,
      projectStudioStage(stageSource, stagePose).sprites,
      authoredStage.sprites,
    );
  }, [stageEffects.trails, stageChannelView, authoredStage, stageSource, stagePose]);
  const {
    behavior: stageBehavior,
    physics: stagePhysics,
    bindings: stageBindings,
    boundProperties: displayedBindings,
    videos: displayedVideos,
    media,
    transitionOpacity,
  } = stageEffects;
  const stageTransition = useMemo(
    () =>
      stageEffects.transition && stageVisibility
        ? projectStudioPictureTransition(
            stageSource,
            renderedStagePosition,
            animationsEnabled,
            stageVisibility,
          )
        : stageEffects.transition,
    [
      stageEffects.transition,
      stageVisibility,
      stageSource,
      renderedStagePosition,
      animationsEnabled,
    ],
  );
  const livePlacements = stageBehavior?.runtimeSprites;
  const liveBitmaps = stageBehavior?.runtimeBitmaps;
  const liveVectors = stageBehavior?.runtimeVectors;
  const liveLayers = stageBehavior?.directToStage;
  const liveSpriteLayers = stageBehavior?.spriteDirectToStage;
  const stageProject = useMemo(
    () =>
      authoredStage &&
      withRuntimeSprites(
        authoredStage,
        livePlacements,
        liveBitmaps,
        liveVectors,
        liveLayers,
        liveSpriteLayers,
        gifFrames,
      ),
    [
      authoredStage,
      livePlacements,
      liveBitmaps,
      liveVectors,
      liveLayers,
      liveSpriteLayers,
      gifFrames,
    ],
  );
  const visibleStage = useMemo(
    () => stageProject && paletteProject(stageProject, stageEffects.palette, stagePose),
    [stageProject, stageEffects.palette, stagePose],
  );
  const arrangementSceneId = stageEditPosition?.sceneId ?? scene?.id;
  const arrangementFrame = stageEditPosition?.frame ?? 0;
  const arrangementPosition = arrangementSceneId
    ? { sceneId: arrangementSceneId, frame: arrangementFrame }
    : undefined;
  const canArrangeStage = canAuthorStage && !stageTool && !activeStageMemberDraft && !recording;
  const activeStageArrangement =
    stageArrangementDraft?.documentSession === documentSession ? stageArrangementDraft : undefined;
  const stageArrangementSaving = !!activeStageArrangement && !activeStageArrangement.error;
  const activeStageGeometry =
    stageGeometrySave?.draft.documentSession === documentSession ? stageGeometrySave : undefined;
  const stageGeometrySaving = !!activeStageGeometry && !activeStageGeometry.error;
  const stageGeometryRetryAvailable =
    !!activeStageGeometry &&
    canArrangeStage &&
    activeStageGeometry.draft.spriteId === selection.spriteId &&
    activeStageGeometry.draft.position?.sceneId === stageEditPosition?.sceneId &&
    activeStageGeometry.draft.position?.frame === stageEditPosition?.frame &&
    (!stageEditPosition || activeStageGeometry.draft.animationsEnabled === animationsEnabled) &&
    activeStageGeometry.draft.spanId ===
      stagePose?.get(activeStageGeometry.draft.spriteId)?.spanId &&
    transitionOpacity > 0 &&
    stageProject?.sprites.some(({ id }) => id === activeStageGeometry.draft.spriteId);
  const arrangementPose = useMemo(() => {
    if (!canAuthorStage || !project || !arrangementSceneId) return;
    return (
      stagePose ??
      projectStudioKeyframes(
        project,
        { sceneId: arrangementSceneId, frame: arrangementFrame },
        false,
      )
    );
  }, [arrangementFrame, arrangementSceneId, canAuthorStage, project, stagePose]);
  function stageArrangementTarget(spriteId: string): StageSpriteArrangementTarget | undefined {
    if (!stageProject || !transitionOpacity) return;
    return stageSpriteArrangementTarget(stageProject, spriteId, arrangementPose, stagePose);
  }
  const activeScoreSelection =
    scoreSpanSelection?.sceneId === scene?.id ? scoreSpanSelection : undefined;
  const inspectedSprites = useMemo(() => {
    if (!activeScoreSelection && !untimedStageSelection?.length) return [];
    const ids = new Set(untimedStageSelection);
    if (activeScoreSelection) {
      const selectedSpanIds = new Set(activeScoreSelection.ids);
      for (const { id, spriteId } of project?.spans ?? [])
        if (selectedSpanIds.has(id)) ids.add(spriteId);
    } else if (selected?.id) ids.add(selected.id);
    return ids.size > 1 ? (project?.sprites.filter(({ id }) => ids.has(id)) ?? []) : [];
  }, [activeScoreSelection, project?.spans, project?.sprites, selected?.id, untimedStageSelection]);
  const selectedStageTargets = new Map<string, StageSpriteArrangementTarget>();
  if (canAuthorStage && stageProject) {
    if (activeScoreSelection) {
      const selectedSpanIds = new Set(activeScoreSelection.ids);
      for (const { id, spriteId } of stageProject.spans) {
        if (!selectedSpanIds.has(id)) continue;
        const target = stageArrangementTarget(spriteId);
        if (target?.spanId === id) selectedStageTargets.set(spriteId, target);
      }
    } else if (selection.spriteId) {
      const target = stageArrangementTarget(selection.spriteId);
      if (target && (!selection.spanId || selection.spanId === target.spanId))
        selectedStageTargets.set(target.spriteId, target);
    }
    for (const spriteId of untimedStageSelection ?? []) {
      const target = stageArrangementTarget(spriteId);
      if (target && !target.spanId) selectedStageTargets.set(spriteId, target);
    }
  }
  const stageArrangementRetryAvailable =
    !!activeStageArrangement && matchesStageArrangement(activeStageArrangement);
  const activeStageSpanId =
    canArrangeStage &&
    selected &&
    !inspectedSprites.length &&
    stageProject?.sprites.some(({ id }) => id === selected.id)
      ? arrangementPose?.get(selected.id)?.spanId
      : undefined;
  const motionSpan = activeStageSpanId
    ? project?.spans.find(({ id }) => id === activeStageSpanId)
    : undefined;
  const soloMotionChannel =
    motionSpan && sceneChannels.find(({ id }) => id === stageChannelView?.soloChannelId);
  const motionChannelVisible =
    motionSpan &&
    (soloMotionChannel
      ? motionSpan.channelId === soloMotionChannel.id
      : !stageChannelView?.hiddenChannelIds.has(motionSpan.channelId));
  const motionTrack =
    motionChannelVisible &&
    project?.tracks?.find(
      ({ spanId, property, keyframes }) =>
        spanId === motionSpan.id && property === 'position' && keyframes.length > 0,
    );
  const renderedSprite = selected && stageProject?.sprites.find(({ id }) => id === selected.id);
  const frameMember =
    renderedSprite && stagePose?.get(renderedSprite.id)?.castId
      ? project?.cast.find((member) => member.id === renderedSprite.castId)
      : undefined;
  const inspectedMember = frameMember ?? selectedMember;
  const motionPath =
    project &&
    selected &&
    arrangementPosition &&
    motionSpan &&
    motionTrack &&
    canAnimateStudioProperty(project, selected, 'position')
      ? {
          playhead: arrangementPosition,
          sprite: selected,
          span: motionSpan,
          track: motionTrack,
          cast: project.cast,
        }
      : undefined;
  const stageCollider = projectStudioStageCollider(
    stageProject,
    stagePhysics,
    stageAudience || (inspectorTarget === 'physics' && visibleCollider !== inspectedPhysicsBody?.id)
      ? undefined
      : visibleCollider,
  );
  const sequenceInfo = useMemo(() => {
    if (
      !project ||
      !selected ||
      !selectedMember ||
      !isStudioCastFrameContent(selectedMember.content)
    )
      return;
    const keys = project.spans
      .filter((span) => span.spriteId === selected.id)
      .flatMap((span) => span.castFrames ?? []);
    if (!keys.length) return;
    const png = new Set(
      project.assets.filter((asset) => asset.mime === 'image/png').map((asset) => asset.id),
    );
    const eligible = new Set(
      project.cast
        .filter(
          (member) =>
            member.content.kind === 'shape' ||
            (member.content.kind === 'asset' && png.has(member.content.assetId)),
        )
        .map((member) => member.id),
    );
    return { canMatte: keys.every(({ castId }) => eligible.has(castId)) };
  }, [project, selected, selectedMember]);
  const renderedContent =
    renderedSprite && stageProject?.cast.find(({ id }) => id === renderedSprite.castId)?.content;
  const renderedBody = renderedSprite?.bodyId
    ? stageProject?.bodies?.find(({ id }) => id === renderedSprite.bodyId)
    : undefined;
  const renderedProperties =
    renderedSprite && renderedContent
      ? projectStudioSpriteProperties(renderedSprite, renderedContent, {
          animation: stagePose?.get(renderedSprite.id),
          binding: displayedBindings?.get(renderedSprite.id),
          colorOverride: stageBehavior?.spriteColor.find(
            ({ spriteId }) => spriteId === renderedSprite.id,
          ),
          positionOverride: stageBehavior?.spritePosition?.find(
            ({ spriteId }) => spriteId === renderedSprite.id,
          ),
          opacityOverride: stageBehavior?.spriteOpacity.find(
            ({ spriteId }) => spriteId === renderedSprite.id,
          ),
          body: renderedBody,
          physics: stagePhysics && {
            bodyPose: stagePhysics.bodies.find(({ id }) => id === renderedBody?.id)?.pose,
            pixelsPerMetre: stageProject?.physics?.pixelsPerMetre,
          },
        })
      : undefined;
  const selectedBindings =
    project?.propertyBindings?.filter(({ spriteId }) => spriteId === selected?.id) ?? [];
  const bindingSources = useMemo(
    () =>
      project
        ? studioPropertyBindingSourceOptions(graph.simulation, project.bodies, (body) =>
            physicsBodyLabel(project.sprites, body),
          )
        : [],
    [graph.simulation, project],
  );
  const selectedSpanIds = new Set(selectedSpans.map(({ id }) => id));
  const animatedProperties = new Set(
    project?.tracks
      ?.filter(({ spanId }) => selectedSpanIds.has(spanId))
      .map(({ property }) => property),
  );
  const allowedBindingTargets = studioTrackProperties.filter(
    (property) =>
      (property !== 'color' ||
        !selectedMember ||
        supportsStudioColorAnimation(selectedMember.content)) &&
      !animatedProperties.has(property) &&
      (!selectedBody || !studioBodyOwnsTrack(property)),
  );
  const capturedBindings =
    capture?.propertyBindings?.filter(({ spriteId }) => spriteId === selected?.id) ?? [];
  const savedBindingReadbacks = new Map(
    selectedBindings.flatMap((binding) => {
      const readback = stageBindings.readbacks.get(binding.id);
      const original = capturedBindings.find(({ id }) => id === binding.id);
      return readback && JSON.stringify(original) === JSON.stringify(binding)
        ? [[binding.id, readback] as const]
        : [];
    }),
  );
  const pendingBindingEdits =
    !!live && JSON.stringify(selectedBindings) !== JSON.stringify(capturedBindings);
  const stagePosition = (clientX?: number, clientY?: number): StagePosition => {
    if (!layout.stageOpen && clientX === undefined) return { xPx: 0, yPx: 0 };
    const bounds = surface.current?.getBoundingClientRect();
    if (!bounds?.width || !bounds.height) return { xPx: 0, yPx: 0 };
    const point = {
      x: clientX ?? bounds.left + bounds.width / 2,
      y: clientY ?? bounds.top + bounds.height / 2,
    };
    const { x, y } = coordinates.current?.(point) ?? point;
    return { xPx: Math.round(x), yPx: Math.round(y) };
  };

  function rememberSelection(next: StudioSelection) {
    userSelected.current = true;
    setSelection(next);
    setScoreAudioId(undefined);
    setScoreSpanSelection(undefined);
    setScoreKeyframeSelection(undefined);
    setUntimedStageSelection(undefined);
    setStageArrangementError('');
    void workspace.setPreference(selectionKey, next).catch(() => undefined);
  }

  function chooseSprite(
    spriteId: string,
    spanId?: string,
    scope: 'sprite' | 'span' = spanId ? 'span' : 'sprite',
  ) {
    setInspectorTarget('sprite');
    setBehaviorScope(scope);
    rememberSelection({ spriteId, ...(spanId ? { spanId } : {}) });
    const active = useEditor.getState().graph;
    const sprite = active && getStudioProject(active)?.sprites.find(({ id }) => id === spriteId);
    const pose = stagePose?.get(spriteId);
    if (sprite)
      setCastId((!spanId || pose?.spanId === spanId ? pose?.castId : undefined) ?? sprite.castId);
  }

  function chooseStageSprite(id: string) {
    chooseSprite(id, arrangementPose?.get(id)?.spanId, 'sprite');
  }

  function toggleStageSprite(id: string) {
    const target = stageArrangementTarget(id);
    if (!target) {
      setStageArrangementError('Choose a sprite that is visible at the stopped Score frame.');
      return;
    }
    const next = new Map(selectedStageTargets);
    if (next.has(id)) next.delete(id);
    else {
      if (next.size >= studioStageArrangementLimit) {
        setStageArrangementError(`Select up to ${studioStageArrangementLimit} sprites at a time.`);
        return;
      }
      next.set(id, target);
    }
    const primary = next.get(id) ?? next.get(selection.spriteId) ?? [...next.values()].at(-1);
    chooseSprite(primary?.spriteId ?? '', primary?.spanId, 'sprite');
    if (next.size < 2) return;
    const untimed: string[] = [];
    const timed: string[] = [];
    for (const item of next.values()) {
      if (item.spanId) timed.push(item.spanId);
      else untimed.push(item.spriteId);
    }
    if (untimed.length) setUntimedStageSelection(untimed);
    if (arrangementSceneId && timed.length) {
      setScoreSpanSelection({
        sceneId: arrangementSceneId,
        primaryId: primary?.spanId ?? timed.at(-1)!,
        ids: timed,
      });
    }
  }

  function chooseScoreSpanGroup(next: StudioScoreSpanSelection | undefined, additive = false) {
    if (additive) {
      const untimed = [...selectedStageTargets.values()]
        .filter(({ spanId }) => !spanId)
        .map(({ spriteId }) => spriteId);
      if (!next && untimed.length) {
        const primary = untimed.includes(selection.spriteId) ? selection.spriteId : untimed[0];
        chooseSprite(primary);
      }
      if (untimed.length > (next ? 0 : 1)) setUntimedStageSelection(untimed);
    } else setUntimedStageSelection(undefined);
    setScoreSpanSelection(next);
  }

  function matchesStageArrangement(draft: StudioStageArrangementDraft) {
    return (
      canArrangeStage &&
      draft.position?.sceneId === arrangementPosition?.sceneId &&
      draft.position?.frame === arrangementPosition?.frame &&
      draft.previewing === !!stagePose &&
      (!draft.previewing || draft.animationsEnabled === animationsEnabled) &&
      draft.targets.length === selectedStageTargets.size &&
      draft.targets.every(({ spriteId, spanId }) => {
        const selected = selectedStageTargets.get(spriteId);
        return selected && selected.spanId === spanId;
      })
    );
  }

  function arrangeStageSprites(operation: StageSpriteArrangement) {
    if (!canArrangeStage || stageArrangementSaving || simulationService.studioView(diagramId))
      return false;
    void saveStageArrangement({
      operation,
      targets: [...selectedStageTargets.values()],
      position: arrangementPosition,
      previewing: !!stagePose,
      animationsEnabled,
      visibility: stageVisibility,
      documentSession,
    });
    return true;
  }

  async function saveStageArrangement(draft: StudioStageArrangementDraft) {
    const isCurrent = () => {
      const state = useEditor.getState();
      return (
        state.documentSession === draft.documentSession && state.graph?.diagram.id === diagramId
      );
    };
    if (
      !isCurrent() ||
      !matchesStageArrangement(draft) ||
      stageArrangementWrite.current?.documentSession === draft.documentSession ||
      simulationService.studioView(diagramId)
    )
      return;
    stageArrangementWrite.current = draft;
    setStageArrangementError('');
    setStageArrangementDraft({ ...draft, error: undefined });
    try {
      await workspace.saveStudioStageArrangement(
        { diagramId, documentSession: draft.documentSession },
        draft,
      );
      if (isCurrent()) setStageArrangementDraft(undefined);
    } catch (issue) {
      if (isCurrent()) {
        const message =
          issue instanceof Error ? issue.message : 'The Stage arrangement could not be saved.';
        const retryable = !(
          issue instanceof StorageError &&
          issue.status >= 400 &&
          issue.status < 500
        );
        setStageArrangementDraft({ ...draft, error: { message, retryable } });
      }
    } finally {
      if (stageArrangementWrite.current === draft) stageArrangementWrite.current = undefined;
    }
  }

  function reorderStageSprite(spriteId: string, order: StudioSpriteOrder) {
    const layers = project && reviewStudioSpriteLayerRange(project, spriteId, order);
    if (!layers) return;
    void saveStageLayer({
      documentSession,
      change: { kind: 'sprite', spriteId, order, mode: stageLayerOrder, layers },
    });
  }

  async function saveStageLayer(draft: StudioStageLayerDraft) {
    const isCurrent = () => {
      const state = useEditor.getState();
      return (
        state.documentSession === draft.documentSession && state.graph?.diagram.id === diagramId
      );
    };
    if (
      !editable ||
      !isCurrent() ||
      stageLayerWrite.current?.documentSession === draft.documentSession ||
      (draft.change.kind === 'sprite' && selection.spriteId !== draft.change.spriteId)
    )
      return;
    stageLayerWrite.current = draft;
    setStageLayerDraft({ ...draft, error: undefined });
    try {
      await workspace.saveStudioStageLayerChange(
        { diagramId, documentSession: draft.documentSession },
        draft.change,
      );
      if (isCurrent()) setStageLayerDraft(undefined);
    } catch (issue) {
      if (isCurrent()) {
        const message =
          issue instanceof Error ? issue.message : 'The Stage layer order could not be saved.';
        const retryable = !(
          issue instanceof StorageError &&
          issue.status >= 400 &&
          issue.status < 500
        );
        setStageLayerDraft({ ...draft, error: { message, retryable } });
      }
    } finally {
      if (stageLayerWrite.current === draft) stageLayerWrite.current = undefined;
    }
  }

  function applyStudioEditSelection(result: StudioEditSelection) {
    if (result.castId) setCastId(result.castId);
    if (result.spriteId) chooseSprite(result.spriteId, result.spanId, result.behaviorScope);
    const currentPanels = currentLayout.current;
    if (result.openStage && !currentPanels.stageOpen)
      rearrangePanels({ ...currentPanels, stageOpen: true });
  }

  function requestRemoval(target: StudioRemoval) {
    if (!editable || !project) return;
    const review = reviewStudioSavedRemoval(project, target);
    if (review === undefined) return;
    setRemovalRequest({ target, documentSession, review });
  }

  async function confirmRemoval(target: StudioRemoval) {
    const { kind, id, origin } = target;
    const review = removalRequest?.review;
    if (review === undefined) throw new Error(studioSavedRemovalConflict(kind));
    await workspace.removeStudioSavedObject({ diagramId, documentSession }, target, review);
    const { graph: saved, documentSession: currentSession } = useEditor.getState();
    if (currentSession !== documentSession || saved?.diagram.id !== diagramId) return;
    const next = saved && getStudioProject(saved);
    if (selection.spriteId && !next?.sprites.some(({ id }) => id === selection.spriteId))
      rememberSelection({ spriteId: '' });
    else if (selection.spanId && !next?.spans.some(({ id }) => id === selection.spanId))
      rememberSelection({ spriteId: selection.spriteId });
    if (kind === 'body') setPhysicsBodyId(id);
    requestAnimationFrame(() => {
      if (useEditor.getState().documentSession !== documentSession) return;
      if (origin === 'physics') {
        const picker = kind === 'body' ? physicsBodyPicker : physicsScenarioPicker;
        (picker.current ?? physicsTab.current)?.focus({ preventScroll: true });
        return;
      }
      const focus =
        origin === 'stage' ? stageCanvas : origin === 'score' ? scoreRegion() : spriteTab;
      focus.current?.focus({ preventScroll: true });
    });
  }

  function reportStageDropError(message: string) {
    setStageDropError(message ? { documentSession, message } : undefined);
  }

  function editVector(castId?: string, spriteId?: string) {
    setVectorRequest({ castId, spriteId, documentSession });
    revealPanel('vector');
  }
  async function saveVector(draft: VectorDraft, mode: VectorSave) {
    if (!editable || run || busy)
      throw new Error('Stop playback and finish other changes before saving.');
    const frame = project?.stageFrame;
    const target = { ...stageScoreTarget(), visibility: stagePlacementVisibility(scene?.id) };
    const result = await workspace.saveStudioVector(
      { diagramId, documentSession },
      {
        draft,
        mode,
        ...(mode === 'place' && {
          placement: {
            center: frame ? { xPx: frame.widthPx / 2, yPx: frame.heightPx / 2 } : stagePosition(),
            target,
          },
        }),
      },
    );
    const current = useEditor.getState();
    if (current.documentSession === documentSession && current.graph?.diagram.id === diagramId) {
      const { original, spriteId, sceneId, spanId, channelId } = result;
      setCastId(original.id);
      if (spriteId && spanId && sceneId) {
        revealStagePlacement(
          { castId: original.id, spanId, channelId },
          sceneId,
          target.visibility?.soloChannelId,
        );
        applyStudioEditSelection({
          castId: original.id,
          spriteId,
          spanId,
          openStage: true,
          behaviorScope: 'sprite',
        });
        changeEditorPreview({ sceneId, frame: target.frame });
      }
    }
    return result;
  }

  async function savePaint(
    bitmap: StudioBitmap,
    name: string,
    replacement?: StudioCastReplacement,
    regPoint?: StudioRegistrationPoint,
  ) {
    if (pending.current || activeCastAsset || !editable || run)
      throw new Error('Stop playback and finish other Cast changes before saving.');
    const cancel = new AbortController();
    pending.current = cancel;
    setBusy(true);
    let operation: WorkspaceOperation | undefined;
    try {
      const capture = await workspace.captureStudioAssetAuthoringOperation(diagramId, replacement);
      operation = capture.operation;
      const signal = AbortSignal.any([operation.signal, cancel.signal]);
      const { preparePaintBitmap } = await import('./paint-images');
      const original = await preparePaintBitmap(bitmap, name, signal);
      const savedVersion = await capture.check();
      if (
        savedVersion !== undefined &&
        savedVersion !== useEditor.getState().graph?.diagram.version
      )
        await workspace.refresh();
      signal.throwIfAborted();
      const id = await workspace.saveStudioCastAsset(
        { diagramId, documentSession, workspaceIdentity: capture.workspaceIdentity },
        { kind: 'image', original, regPoint },
        replacement,
      );
      const state = useEditor.getState();
      if (state.documentSession !== documentSession || state.graph?.diagram.id !== diagramId)
        throw new Error('Reopen the original project to review the saved image.');
      const saved = getStudioProject(state.graph);
      const originalKey = studioCastOriginalKey(saved, id);
      if (
        !originalKey ||
        !saved?.assets.some(
          (asset) => originalKey === 'asset:' + asset.id && asset.sha256 === original.sha256,
        )
      )
        throw new Error(studioCastOriginalChangedMessage);
      setCastId(id);
      return { castId: id, originalKey };
    } finally {
      operation?.dispose();
      if (pending.current === cancel) pending.current = undefined;
      if (!cancel.signal.aborted) setBusy(false);
    }
  }

  async function openSequence(source: File[] | string) {
    if (pending.current || activeCastAsset || run || !editable) return;
    const cancel = new AbortController();
    pending.current = cancel;
    let operation: WorkspaceOperation | undefined;
    setBusy(true);
    setError('');
    try {
      const capture = await workspace.captureStudioAssetAuthoringOperation(diagramId);
      operation = capture.operation;
      const signal = AbortSignal.any([operation.signal, cancel.signal]);
      const { readStudioSequence, studioSequenceSources } = await import('./image-sequence');
      const incoming =
        typeof source === 'string' ? undefined : await readStudioSequence(source, signal);
      // A pending save (such as a Stage resize) can finish while images decode.
      // Take the revision and the originals together when the user can review them.
      await workspace.settled();
      await capture.check();
      signal.throwIfAborted();
      const state = useEditor.getState();
      if (state.documentSession !== documentSession || state.graph?.diagram.id !== diagramId)
        return;
      const items =
        incoming ?? studioSequenceSources(getStudioProject(state.graph) ?? emptyStudioProject());
      const initialIndex =
        typeof source === 'string'
          ? items.findIndex((item) => 'castId' in item && item.castId === source)
          : 0;
      if (initialIndex < 0) throw new Error('Select an image in Cast.');
      setSequence({
        documentSession,
        workspaceIdentity: capture.workspaceIdentity,
        version: state.graph.diagram.version,
        items,
        fromCast: typeof source === 'string',
        initialIndex,
      });
    } catch (error) {
      if (!cancel.signal.aborted && !operation?.signal.aborted)
        setError(error instanceof Error ? error.message : 'Cannot open the image sequence.');
    } finally {
      operation?.dispose();
      if (pending.current === cancel) pending.current = undefined;
      if (!cancel.signal.aborted) setBusy(false);
    }
  }

  async function openBitmapConversion(input: File | CastMember, position?: StagePosition) {
    if (pending.current || activeCastAsset || activeStageImage || !editable || run) return;
    const target = stageScoreTarget();
    const stage = position && {
      position,
      target: { ...target, visibility: stagePlacementVisibility(target.sceneId) },
    };
    const cancel = new AbortController();
    pending.current = cancel;
    let operation: WorkspaceOperation | undefined;
    setBusy(true);
    setError('');
    setStageDropError(undefined);
    try {
      const existing = 'content' in input;
      const originalKey = existing ? studioCastOriginalKey(project, input.id) : undefined;
      const review = existing && originalKey ? { castId: input.id, originalKey } : undefined;
      const capture = await workspace.captureStudioAssetAuthoringOperation(diagramId, review);
      operation = capture.operation;
      const signal = AbortSignal.any([operation.signal, cancel.signal]);
      const upload = existing ? undefined : await prepareStudioImage(input, signal);
      // A pending undo or redo may finish while the file is decoding. Present
      // the settled version and check it again on save, including its palette.
      await workspace.settled();
      await capture.check();
      signal.throwIfAborted();
      const current = useEditor.getState();
      if (current.documentSession !== documentSession || current.graph?.diagram.id !== diagramId)
        return;
      const saved = getStudioProject(current.graph);
      const assetId =
        existing && input.content.kind === 'asset' ? input.content.assetId : undefined;
      const source = upload
        ? { ...upload, id: crypto.randomUUID() }
        : saved?.assets.find((asset) => asset.id === assetId);
      if (!source) throw new Error(studioCastOriginalChangedMessage);
      const palette = saved?.cast.find((m) => m.id === saved.paletteCastId);
      const movie =
        palette?.content.kind === 'palette'
          ? { name: palette.name, colors: palette.content.colors }
          : undefined;
      setConversion({
        name: input.name,
        source,
        existing,
        movie,
        stage,
        version: current.graph.diagram.version,
        documentSession,
        workspaceIdentity: capture.workspaceIdentity,
        prepare: async (options, abort) => {
          const { prepareConvertedImage } = await import('./convert-image');
          return prepareConvertedImage(source, options, movie?.colors, abort);
        },
      });
    } catch (issue) {
      if (!cancel.signal.aborted && !operation?.signal.aborted) {
        const message = issue instanceof Error ? issue.message : 'The image could not be opened.';
        if (stage) reportStageDropError(message);
        else setError(message);
      }
    } finally {
      operation?.dispose();
      if (pending.current === cancel) pending.current = undefined;
      if (!cancel.signal.aborted) setBusy(false);
    }
  }

  async function saveConvertedBitmap(
    draft: BitmapConversionDraft,
    converted: PreparedStudioImage,
    name: string,
  ) {
    const { version, workspaceIdentity, stage, documentSession } = draft;
    // The preview already contains the chosen slots. Re-check the reviewed version
    // inside the write so a changed movie palette cannot recolor the saved copy.
    const palette: StudioImagePaletteReview = { version, choice: { mode: 'original' } };
    const image = Object.freeze({ ...converted, name });
    if (stage)
      return saveStageImage({ ...stage, image, documentSession, workspaceIdentity, palette }, true);
    const id = await workspace.saveStudioCastAsset(
      { diagramId, documentSession, workspaceIdentity },
      { kind: 'image', original: image },
      undefined,
      palette,
    );
    if (useEditor.getState().documentSession === documentSession) setCastId(id);
  }

  function reviewBitmapPalette(image: PreparedStudioImage, target: BitmapPaletteImport) {
    if (image.mime !== 'image/png') return false;
    const colors = indexedPngColors({ ...image, id: crypto.randomUUID() });
    if (!colors) return false;
    const current = useEditor.getState();
    if (current.documentSession === documentSession && current.graph?.diagram.id === diagramId)
      setBitmapPalette({
        documentSession,
        version: current.graph.diagram.version,
        project: getStudioProject(current.graph),
        colors,
        name: image.name,
        target,
      });
    return true;
  }

  async function importAsset(file: File, action: { replaceCastId?: string; media?: boolean } = {}) {
    if (pending.current || activeCastAsset) return;
    const cancel = new AbortController();
    pending.current = cancel;
    let operation: WorkspaceOperation | undefined;
    setBusy(true);
    setError('');
    setStageDropError(undefined);
    try {
      const replaceCastId = action.replaceCastId;
      const originalKey = replaceCastId && studioCastOriginalKey(project, replaceCastId);
      if (replaceCastId && !originalKey) throw new Error(studioCastOriginalChangedMessage);
      const replacement =
        replaceCastId && originalKey ? { castId: replaceCastId, originalKey } : undefined;
      const capture = await workspace.captureStudioAssetAuthoringOperation(diagramId, replacement);
      operation = capture.operation;
      const signal = AbortSignal.any([operation.signal, cancel.signal]);
      let asset: StudioPreparedCastAsset;
      let notice: string | undefined;
      if (action.media) {
        const { prepareStudioMedia, studioCueImportNotice } = await import('./media-assets');
        asset = { kind: 'media', original: await prepareStudioMedia(file, signal) };
        notice =
          asset.original.kind === 'video'
            ? 'To find soundtracks and subtitles, open Preview media → Audio & captions → Read embedded tracks.'
            : studioCueImportNotice(
                asset.original,
                project?.cast.find((m) => m.id === replaceCastId),
              );
      } else asset = { kind: 'image', original: await prepareStudioImage(file, signal) };
      const savedVersion = await capture.check();
      if (
        savedVersion !== undefined &&
        savedVersion !== useEditor.getState().graph?.diagram.version
      )
        await workspace.refresh();
      signal.throwIfAborted();
      const draft = {
        documentSession,
        workspaceIdentity: capture.workspaceIdentity,
        cueNotice: notice,
        asset,
        replacement,
      };
      if (
        !replacement &&
        asset.kind === 'image' &&
        reviewBitmapPalette(asset.original, { kind: 'cast', draft })
      )
        return;
      await saveCastAsset(draft);
    } catch (issue) {
      if (!cancel.signal.aborted && !operation?.signal.aborted)
        setError(issue instanceof Error ? issue.message : 'The Cast asset could not be read.');
    } finally {
      operation?.dispose();
      if (pending.current === cancel) pending.current = undefined;
      if (!cancel.signal.aborted) setBusy(false);
    }
  }

  async function saveCastAsset(draft: StudioCastAssetDraft) {
    const isCurrent = () => {
      const state = useEditor.getState();
      return (
        state.documentSession === draft.documentSession && state.graph?.diagram.id === diagramId
      );
    };
    if (!isCurrent() || castAssetWrite.current?.documentSession === draft.documentSession) return;
    castAssetWrite.current = draft;
    setCastAssetDraft({ ...draft, error: undefined });
    setError('');
    try {
      const castId = await workspace.saveStudioCastAsset(
        {
          diagramId,
          documentSession: draft.documentSession,
          workspaceIdentity: draft.workspaceIdentity,
        },
        draft.asset,
        draft.replacement,
        draft.palette,
      );
      if (!isCurrent()) return;
      setCastAssetDraft(undefined);
      setCueNotice(draft.cueNotice ? { id: castId, text: draft.cueNotice } : undefined);
      setCastId(castId);
    } catch (issue) {
      if (!isCurrent()) return;
      const message = issue instanceof Error ? issue.message : 'The Cast asset could not be saved.';
      if (issue instanceof StorageError && issue.status >= 400 && issue.status < 500) {
        setCastAssetDraft(undefined);
        setError(message);
      } else setCastAssetDraft({ ...draft, error: message });
    } finally {
      if (castAssetWrite.current === draft) castAssetWrite.current = undefined;
    }
  }

  async function importStageImage(file: File, position: StagePosition) {
    if (pending.current || activeStageImage) return;
    const target = stageScoreTarget();
    const visibility = stagePlacementVisibility(target.sceneId);
    const cancel = new AbortController();
    pending.current = cancel;
    let operation: WorkspaceOperation | undefined;
    setBusy(true);
    reportStageDropError('');
    try {
      const capture = await workspace.captureStudioAssetAuthoringOperation(diagramId);
      operation = capture.operation;
      const signal = AbortSignal.any([operation.signal, cancel.signal]);
      const image = await prepareStudioImage(file, signal);
      await operation.check();
      signal.throwIfAborted();
      const draft = {
        documentSession,
        workspaceIdentity: capture.workspaceIdentity,
        image,
        position,
        target: { ...target, visibility },
      };
      if (reviewBitmapPalette(image, { kind: 'stage', draft })) return;
      await saveStageImage(draft);
    } catch (issue) {
      if (!cancel.signal.aborted && !operation?.signal.aborted)
        reportStageDropError(
          issue instanceof Error ? issue.message : 'The Stage image could not be read.',
        );
    } finally {
      operation?.dispose();
      if (pending.current === cancel) pending.current = undefined;
      if (!cancel.signal.aborted) setBusy(false);
    }
  }

  async function saveStageImage(draft: StudioStageImageDraft, reportInDialog = false) {
    const isCurrent = () => {
      const state = useEditor.getState();
      return (
        state.documentSession === draft.documentSession && state.graph?.diagram.id === diagramId
      );
    };
    if (!isCurrent() || stageImageWrite.current?.documentSession === draft.documentSession) return;
    stageImageWrite.current = draft;
    setStageImageDraft({ ...draft, error: undefined });
    reportStageDropError('');
    const { workspaceIdentity, target } = draft;
    try {
      const placed = await workspace.importStudioStageImage(
        { diagramId, documentSession: draft.documentSession, workspaceIdentity },
        draft.image,
        draft.position,
        target,
        draft.palette,
      );
      if (!isCurrent()) return;
      setStageImageDraft(undefined);
      if (target.sceneId && scoreSceneId.current !== target.sceneId) return;
      applyStudioEditSelection({ ...placed, behaviorScope: 'sprite' });
      revealStagePlacement(placed, target.sceneId, target.visibility?.soloChannelId);
      if (!simulationService.studioView(diagramId))
        changeEditorPreview({ sceneId: placed.sceneId, frame: target.frame });
    } catch (issue) {
      if (!isCurrent()) return;
      if (reportInDialog) {
        setStageImageDraft(undefined);
        throw issue;
      }
      const message =
        issue instanceof Error ? issue.message : 'The Stage image could not be saved.';
      if (issue instanceof StorageError && issue.status >= 400 && issue.status < 500) {
        setStageImageDraft(undefined);
        reportStageDropError(message);
      } else setStageImageDraft({ ...draft, error: message });
    } finally {
      if (stageImageWrite.current === draft) stageImageWrite.current = undefined;
    }
  }

  function reportCastPlacementError(origin: StudioCastPlacementOrigin, message: string) {
    const report = { cast: setError, stage: reportStageDropError, score: setScoreEditError }[
      origin
    ];
    report(message);
  }

  function startCastPlacement(
    castId: string,
    target: StudioCastPlacement['target'],
    origin: StudioCastPlacementOrigin,
    position?: StudioImagePosition,
  ) {
    const editor = useEditor.getState();
    if (
      !editable ||
      activeCastPlacement ||
      editor.documentSession !== documentSession ||
      editor.graph?.diagram.id !== diagramId
    )
      return;
    const studio = getStudioProject(editor.graph);
    const member = studio?.cast.find(({ id }) => id === castId);
    if (!studio || !member) {
      reportCastPlacementError(origin, 'Choose a member from this project’s Cast.');
      return;
    }
    if (member.content.kind === 'palette') {
      reportCastPlacementError(origin, 'Choose this palette in the Palette channel in Score.');
      return;
    }
    const frame = studio.stageFrame;
    const center = frame ? { xPx: frame.widthPx / 2, yPx: frame.heightPx / 2 } : stagePosition();
    const preferred = chartPlacementNodes?.[castId];
    const nodeId =
      member.content.kind === 'chartNode'
        ? (editor.graph.nodes.find(({ id }) => id === preferred)?.id ??
          studio.sprites.find((sprite) => sprite.castId === castId)?.nodeId)
        : undefined;
    if (member.content.kind === 'chartNode' && !nodeId) {
      reportCastPlacementError(origin, 'Choose a Cast member with a Chart node to show.');
      return;
    }
    void saveCastPlacement({
      documentSession,
      castId,
      content: member.content,
      name: member.name,
      origin,
      target:
        target.kind === 'playhead'
          ? { ...target, visibility: stagePlacementVisibility(target.sceneId) }
          : target,
      viewSceneId: scene?.id,
      nodeId,
      position: position ?? { ...center, anchor: 'center' },
    });
  }

  async function saveCastPlacement(draft: StudioCastPlacementDraft) {
    const isCurrent = () => {
      const state = useEditor.getState();
      return (
        state.documentSession === draft.documentSession && state.graph?.diagram.id === diagramId
      );
    };
    if (!isCurrent() || castPlacementWrite.current?.documentSession === draft.documentSession)
      return;
    castPlacementWrite.current = draft;
    setCastPlacementDraft({ ...draft, error: undefined });
    reportCastPlacementError(draft.origin, '');
    try {
      const placed = await workspace.placeStudioCastSprite(
        { diagramId, documentSession: draft.documentSession },
        draft,
      );
      if (!isCurrent()) return;
      setCastPlacementDraft(undefined);
      const { target } = draft;
      const currentScene = scoreSceneId.current;
      const sameScene =
        currentScene === draft.viewSceneId ||
        (draft.viewSceneId === undefined && currentScene === placed.sceneId);
      if (target.kind !== 'untimed' && !sameScene) return;
      applyStudioEditSelection({
        ...placed,
        castId: draft.castId,
        openStage: draft.origin === 'cast',
        behaviorScope: target.kind === 'playhead' ? 'sprite' : undefined,
      });
      if (target.kind !== 'untimed') {
        if (target.kind === 'playhead')
          revealStagePlacement(
            { ...placed, castId: draft.castId },
            target.sceneId,
            target.visibility?.soloChannelId,
          );
        if (placed.sceneId && !simulationService.studioView(diagramId))
          changeEditorPreview({ sceneId: placed.sceneId, frame: target.frame });
      }
    } catch (issue) {
      if (!isCurrent()) return;
      const message =
        issue instanceof Error ? issue.message : 'The Cast placement could not be saved.';
      if (issue instanceof StorageError && issue.status >= 400 && issue.status < 500) {
        setCastPlacementDraft(undefined);
        reportCastPlacementError(draft.origin, message);
      } else setCastPlacementDraft({ ...draft, error: message });
    } finally {
      if (castPlacementWrite.current === draft) castPlacementWrite.current = undefined;
    }
  }

  function stageScoreTarget(): StudioStageScoreTarget {
    return {
      sceneId: scene?.id,
      frame: scorePlacementFrame,
      channelId: scoreChannelChoice,
      selectedSpriteChannelId: selection.spanId ? selectedSpan?.channelId : undefined,
      stillDurationFrames,
    };
  }

  function stagePlacementVisibility(sceneId?: string) {
    return sceneId ? currentChannelViews.current.get(sceneId) : undefined;
  }

  function revealStagePlacement(
    { castId, spanId, channelId }: { castId?: string; spanId?: string; channelId?: string },
    sceneId: string | undefined,
    soloChannelId: string | undefined,
  ) {
    if (spanId)
      setNewStagePlacement({
        castId,
        spanId,
        documentSession,
        revealWindow: scoreWindows.preferred(currentLayout.current),
      });
    if (sceneId) {
      if (soloChannelId && channelId !== soloChannelId) {
        setChannelViews((previous) => {
          const current = previous.get(sceneId);
          if (current?.soloChannelId !== soloChannelId) return previous;
          const next = new Map(previous);
          if (current.hiddenChannelIds.size)
            next.set(sceneId, { hiddenChannelIds: current.hiddenChannelIds });
          else next.delete(sceneId);
          return next;
        });
      }
      if (sceneId !== scene?.id) chooseScoreScene(sceneId);
    }
  }

  function placeAudio(id: string, placement?: { sceneId: string; firstFrame: number }) {
    if (
      !editable ||
      activeAudioPlacement ||
      audioPlacementWrite.current?.documentSession === documentSession
    )
      return;
    if (placement && (!canDropScoreAudio || simulationService.studioView(diagramId))) return;
    const member = project?.cast.find(({ id: castId }) => castId === id);
    if (!member) return;
    void saveAudioPlacement({
      documentSession,
      castId: id,
      name: member.name,
      sceneId: placement?.sceneId ?? scene?.id,
      firstFrame: placement?.firstFrame ?? scorePlacementFrame,
    });
  }

  async function saveAudioPlacement(draft: StudioAudioPlacementDraft) {
    const isCurrent = () => useEditor.getState().documentSession === draft.documentSession;
    if (!isCurrent() || audioPlacementWrite.current?.documentSession === draft.documentSession)
      return;
    audioPlacementWrite.current = draft;
    setAudioPlacementDraft({ ...draft, error: undefined });
    try {
      await workspace.placeStudioScoreAudio(
        { diagramId, documentSession: draft.documentSession },
        draft.castId,
        draft,
      );
      if (isCurrent()) {
        setAudioPlacementDraft(undefined);
        revealPanel('score');
      }
    } catch (issue) {
      if (isCurrent())
        setAudioPlacementDraft({
          ...draft,
          error: issue instanceof Error ? issue.message : 'The audio placement could not be saved.',
        });
    } finally {
      if (audioPlacementWrite.current === draft) audioPlacementWrite.current = undefined;
    }
  }

  function scheduleSprite(sprite: SpriteInstance, allowAdditionalSpan: boolean) {
    if (spriteSchedulePending) return;
    const target = stageScoreTarget();
    void saveSpriteSchedule({
      documentSession,
      spriteId: sprite.id,
      name: sprite.name,
      target: {
        ...target,
        allowAdditionalSpan,
        visibility: stagePlacementVisibility(target.sceneId),
      },
    });
  }

  async function saveSpriteSchedule(draft: StudioSpriteScheduleDraft) {
    const isCurrent = () => {
      const state = useEditor.getState();
      return (
        state.documentSession === draft.documentSession && state.graph?.diagram.id === diagramId
      );
    };
    const { target } = draft;
    if (
      !isCurrent() ||
      spriteScheduleWrite.current?.documentSession === draft.documentSession ||
      (!target.allowAdditionalSpan && simulationService.studioView(diagramId))
    )
      return;
    spriteScheduleWrite.current = draft;
    setSpriteScheduleDraft({ ...draft, error: undefined });
    try {
      const placed = await workspace.scheduleStudioSprite(
        { diagramId, documentSession: draft.documentSession },
        draft.spriteId,
        target,
      );
      if (!isCurrent()) return;
      setSpriteScheduleDraft(undefined);
      if (target.sceneId && scoreSceneId.current !== target.sceneId) return;
      chooseSprite(draft.spriteId, placed.spanId, 'sprite');
      revealStagePlacement(placed, target.sceneId, target.visibility?.soloChannelId);
      if (!simulationService.studioView(diagramId))
        changeEditorPreview({ sceneId: placed.sceneId, frame: target.frame });
      if (!target.allowAdditionalSpan) revealPanel('score');
    } catch (issue) {
      if (!isCurrent()) return;
      const message =
        issue instanceof Error ? issue.message : 'The Score placement could not be saved.';
      const retryable = !(
        issue instanceof StorageError &&
        issue.status >= 400 &&
        issue.status < 500
      );
      setSpriteScheduleDraft({ ...draft, error: { message, retryable } });
    } finally {
      if (spriteScheduleWrite.current === draft) spriteScheduleWrite.current = undefined;
    }
  }

  function placeInScore(
    id: string,
    target: { channelId: string; firstFrame: number },
    fromCast = false,
  ) {
    const origin = fromCast ? 'cast' : 'score';
    const sceneId = project?.channels.find(({ id }) => id === target.channelId)?.sceneId;
    if (!sceneId) return reportCastPlacementError(origin, 'Choose a Score channel.');
    startCastPlacement(
      id,
      {
        kind: 'channel',
        sceneId,
        channelId: target.channelId,
        frame: target.firstFrame,
        stillDurationFrames,
      },
      origin,
    );
  }

  async function editFrames(action: StudioFrameAction) {
    const result = await workspace.editStudioFrames(
      { diagramId, documentSession },
      graph.diagram.version,
      action,
      action.kind === 'paste' ? frameClipboard : undefined,
    );
    const editor = useEditor.getState();
    if (editor.documentSession !== documentSession || editor.graph?.diagram.id !== diagramId)
      return;
    if (result.copied) setFrameClipboard(result.copied);
    const status = {
      copy: 'Copied',
      cut: 'Cut',
      delete: 'Deleted',
      insert: 'Inserted',
      paste: 'Pasted',
    }[action.kind];
    const count =
      action.kind === 'paste'
        ? (result.pastedFrames ?? frameClipboard!.info.count)
        : action.kind === 'insert'
          ? action.count
          : action.selection.endFrame - action.selection.firstFrame;
    const needsReview = result.rewritten > 0;
    setScoreEditError('');
    setScoreActionStatus({
      text:
        status +
        ' ' +
        count +
        (count === 1 ? ' frame.' : ' frames.') +
        (needsReview ? ' Review rewritten Behaviors in Cast before enabling them.' : ''),
      needsReview,
    });
    if (action.kind === 'copy' || simulationService.studioView(diagramId)) return;
    const sceneId = action.kind === 'paste' ? action.sceneId : action.selection.sceneId;
    const frame =
      action.kind === 'paste'
        ? action.frame
        : action.selection.firstFrame + (action.kind === 'insert' ? 1 : 0);
    const scene = getStudioProject(editor.graph)?.scenes.find((s) => s.id === sceneId);
    if (scene && scoreSceneId.current === sceneId)
      changeEditorPreview({ sceneId, frame: Math.min(frame, scene.frameCount - 1) });
  }

  function copyScoreSprites(spanIds: readonly string[]) {
    const editor = useEditor.getState();
    if (editor.documentSession !== documentSession) return false;
    setScoreEditError('');
    setScoreActionStatus(undefined);
    try {
      const current = editor.graph;
      if (current?.diagram.id !== diagramId) throw new Error('Open the source Studio diagram.');
      const copied = copyStudioScoreSprites(current, spanIds);
      setScoreClipboard(copied);
      const count = copied.spanCount === 1 ? 'one sprite span' : `${copied.spanCount} sprite spans`;
      setScoreActionStatus({ text: `Copied ${count}.` });
      return true;
    } catch (cause) {
      setScoreEditError(cause instanceof Error ? cause.message : String(cause));
      return false;
    }
  }

  function pasteScoreSprites(
    channelId: string,
    frame: number,
    onCommitted: (spanIds: readonly string[]) => void,
  ) {
    const editor = useEditor.getState();
    if (
      !scoreClipboard ||
      !scene ||
      editor.documentSession !== documentSession ||
      editor.graph?.diagram.id !== diagramId ||
      scoreSequenceWrite.current?.documentSession === documentSession
    )
      return;
    try {
      const target = reviewStudioScorePaste(editor.graph, scoreClipboard, {
        sceneId: scene.id,
        channelId,
        frame,
      });
      void saveScoreSequence({
        kind: 'paste',
        documentSession,
        clipboard: scoreClipboard,
        target,
        onCommitted,
      });
    } catch (issue) {
      setScoreSequenceDraft(undefined);
      setScoreActionStatus(undefined);
      setScoreEditError(issue instanceof Error ? issue.message : String(issue));
    }
  }

  const canCombinePoses = editable && !run && !untimedStageSelection?.length;
  const canEditMotion = editable && !run && !recording && !untimedStageSelection?.length;
  function captureFilm(spanIds: readonly string[]) {
    if (filmEditPending || !canEditMotion || !scene || !project || !spanIds.length) return;
    setFilmDialog({
      graph,
      documentSession,
      request: { kind: 'capture', sceneId: scene.id, spanIds: [...spanIds] },
    });
  }
  function editFilm(castId: string, spriteId?: string) {
    if (filmEditPending || !editable || run || !project) return;
    setFilmDialog({
      graph,
      documentSession,
      request: { kind: 'edit', sceneId: scene?.id, castId, spriteId, frame: scorePlacementFrame },
    });
  }
  function openMotionRecording(spanIds: readonly string[], firstFrame: number) {
    if (!canEditMotion || !scene || !project) return;
    setKeyframeEditor(undefined);
    setMotionDialog({
      kind: 'record',
      graph,
      documentSession,
      sceneId: scene.id,
      firstFrame,
      spanIds: [...spanIds],
    });
  }
  function recordStageMotion(spriteId: string) {
    if (activeScoreSelection && selectedStageTargets.has(spriteId)) {
      openMotionRecording(activeScoreSelection.ids, scorePlacementFrame);
      return;
    }
    const spans = project?.spans.filter(
      (span) =>
        span.spriteId === spriteId &&
        sceneChannels.some((channel) => channel.id === span.channelId),
    );
    const span =
      spans?.find((s) => scorePlacementFrame >= s.firstFrame && scorePlacementFrame < s.endFrame) ??
      spans?.find((s) => s.id === selection.spanId) ??
      spans?.[0];
    if (span) openMotionRecording([span.id], scorePlacementFrame);
    else setError('Place this sprite on the current Score scene before recording motion.');
  }
  function openPositionTween(trackId: string) {
    if (!canEditMotion || !scene || !project) return;
    setKeyframeEditor(undefined);
    setMotionDialog({ kind: 'tween', graph, documentSession, sceneId: scene.id, trackId });
  }

  function openSpaceToTime(spanIds: readonly string[]) {
    if (!canCombinePoses || !scene || !project) return;
    setSpaceToTime({ documentSession, graph, sceneId: scene.id, spanIds: [...spanIds] });
  }

  function reverseScoreSequence(spanIds: readonly string[]) {
    if (!scene || !project) return;
    const review = reviewStudioSpanSequence(project, scene.id, spanIds);
    void saveScoreSequence({ kind: 'reverse', documentSession, review });
  }

  async function saveScoreSequence(draft: StudioScoreSequenceDraft) {
    const isCurrent = () => {
      const state = useEditor.getState();
      return (
        state.documentSession === draft.documentSession && state.graph?.diagram.id === diagramId
      );
    };
    if (!isCurrent() || scoreSequenceWrite.current?.documentSession === draft.documentSession)
      return;
    scoreSequenceWrite.current = draft;
    setScoreSequenceDraft({ ...draft, error: undefined });
    setScoreEditError('');
    setScoreActionStatus(undefined);
    const destination = { diagramId, documentSession: draft.documentSession };
    try {
      if (draft.kind === 'paste') {
        const pasted = await workspace.pasteStudioScoreSprites(
          destination,
          draft.clipboard,
          draft.target,
        );
        if (!isCurrent()) return;
        const { target } = draft;
        if (scoreSceneId.current === target.sceneId) {
          chooseSprite(pasted.spriteId, pasted.spanId);
          if (!simulationService.studioView(diagramId))
            changeEditorPreview({ sceneId: target.sceneId, frame: target.frame });
          draft.onCommitted(pasted.spanIds);
        }
        const count =
          pasted.spanIds.length === 1 ? 'one sprite span' : `${pasted.spanIds.length} sprite spans`;
        const needsReview = pasted.rewrittenBehaviorCount > 0;
        const review = needsReview
          ? ' Review rewritten Behaviors in Cast before enabling them.'
          : '';
        setScoreActionStatus({ text: `Pasted ${count}.${review}`, needsReview });
      } else {
        const changed = await workspace.reverseStudioScoreSequence(destination, draft.review);
        if (!isCurrent()) return;
        setScoreActionStatus({
          text: changed
            ? 'Reversed the Score sequence.'
            : 'The selected sequence is already symmetric.',
        });
      }
      setScoreSequenceDraft(undefined);
    } catch (issue) {
      if (!isCurrent()) return;
      const error = issue instanceof Error ? issue.message : 'The Score edit could not be saved.';
      if (issue instanceof StorageError && issue.status >= 400 && issue.status < 500) {
        setScoreSequenceDraft(undefined);
        setScoreEditError(error);
      } else {
        setScoreSequenceDraft({ ...draft, error });
      }
    } finally {
      if (scoreSequenceWrite.current === draft) scoreSequenceWrite.current = undefined;
    }
  }

  function toggleScoreChannel(channelId: string, action: 'hide' | 'solo') {
    if (!scene) return;
    setChannelViews((previous) => {
      const current = previous.get(scene.id);
      const hiddenChannelIds = new Set(current?.hiddenChannelIds);
      let soloChannelId = current?.soloChannelId;
      if (action === 'solo') soloChannelId = soloChannelId === channelId ? undefined : channelId;
      else if (hiddenChannelIds.has(channelId)) hiddenChannelIds.delete(channelId);
      else hiddenChannelIds.add(channelId);

      const next = new Map(previous);
      if (hiddenChannelIds.size || soloChannelId)
        next.set(scene.id, { hiddenChannelIds, soloChannelId });
      else next.delete(scene.id);
      return next;
    });
  }

  async function changeSpriteProperty<Property extends keyof StudioSpritePropertyValues>(
    sprite: SpriteInstance,
    property: Property,
    value: StudioSpritePropertyValues[Property],
    original: StudioSpritePropertyValues[Property],
  ) {
    const write = workspace.saveStudioSpriteProperty(
      { diagramId, documentSession },
      sprite.id,
      property,
      value,
      original,
      sprite.castId,
      {
        member:
          selectedMember?.content.kind === 'text' ? selectedMember.content.editable : undefined,
        sprite: sprite.editable,
        matte: sprite.matte,
        directToStage: sprite.directToStage,
        gif: sprite.gif,
        gifSource:
          selectedMember?.content.kind === 'animatedGif' ? selectedMember.content : undefined,
        ink: sprite.ink,
        maskSource: property === 'ink' ? studioInkMaskSource(project, value) : undefined,
        assetId: selectedAssetId,
        regPoint:
          selectedMember && 'regPoint' in selectedMember.content
            ? selectedMember.content.regPoint
            : undefined,
      },
    );
    await (property === 'nodeId' ||
    property === 'editable' ||
    property === 'matte' ||
    property === 'directToStage' ||
    property === 'gif' ||
    property === 'ink' ||
    property === 'pivot'
      ? trackPlaybackAuthoringWrite(write)
      : write);
    if (property === 'castId' && typeof value === 'string') {
      const editor = useEditor.getState();
      if (editor.documentSession === documentSession && editor.graph?.diagram.id === diagramId)
        setCastId((current) => (current === original ? value : current));
    }
  }

  function editStageSpriteGeometry(
    { id, castId, bodyId, transform }: SpriteInstance,
    change: StageSpriteGeometryChange,
    keyboard: boolean,
  ) {
    if (!canArrangeStage || simulationService.studioView(diagramId)) return;
    const draft: StudioStageSpriteGeometryDraft = {
      documentSession,
      spriteId: id,
      source: { castId, bodyId, transform },
      change,
      position: stageEditPosition,
      spanId: stagePose?.get(id)?.spanId,
      animationsEnabled,
      visibility: stageVisibility,
    };
    const writing = stageGeometryWrite.current;
    if (writing?.documentSession === documentSession) {
      if (keyboard) writing.pending.push(draft);
      return;
    }
    void saveStageSpriteGeometry(draft);
  }

  async function saveStageSpriteGeometry(
    first: StudioStageSpriteGeometryDraft,
    queued: readonly StudioStageSpriteGeometryDraft[] = [],
  ) {
    const isCurrent = () => {
      const state = useEditor.getState();
      return (
        state.documentSession === first.documentSession && state.graph?.diagram.id === diagramId
      );
    };
    if (
      !isCurrent() ||
      stageGeometryWrite.current?.documentSession === first.documentSession ||
      simulationService.studioView(diagramId)
    )
      return;
    const session = { documentSession: first.documentSession, pending: [...queued] };
    stageGeometryWrite.current = session;
    let draft: StudioStageSpriteGeometryDraft | undefined = first;
    try {
      while (draft && isCurrent()) {
        setStageGeometrySave({ draft });
        const transform = await workspace.saveStudioStageSpriteGeometry(
          { diagramId, documentSession: draft.documentSession },
          draft,
        );
        if (!isCurrent()) return;
        // Carry queued key steps forward only from the geometry this write actually replaced.
        const { spriteId, source } = draft;
        const reviewed = stableJson(source);
        session.pending = session.pending.map((next) =>
          next.spriteId === spriteId && stableJson(next.source) === reviewed
            ? { ...next, source: { ...next.source, transform } }
            : next,
        );
        draft = session.pending.shift();
      }
      if (isCurrent()) setStageGeometrySave(undefined);
    } catch (issue) {
      if (draft && isCurrent()) {
        const message =
          issue instanceof Error ? issue.message : 'The Stage geometry could not be saved.';
        const retryable = !(
          issue instanceof StorageError &&
          issue.status >= 400 &&
          issue.status < 500
        );
        setStageGeometrySave({ draft, error: { message, retryable, pending: session.pending } });
      }
    } finally {
      if (stageGeometryWrite.current === session) stageGeometryWrite.current = undefined;
    }
  }

  function readStageMotionWaypoint(current: Graph, waypoint: StudioStageMotionWaypoint) {
    if (!motionPath || simulationService.studioView(diagramId)) return;
    const saved = getStudioProject(current);
    const { playhead, span, track, sprite } = motionPath;
    const currentSpan = saved?.spans.find(({ id }) => id === span.id);
    const currentTrack = saved?.tracks?.find(({ id }) => id === track.id);
    const currentSprite = saved?.sprites.find(({ id }) => id === sprite.id);
    const channel = saved?.channels.find(({ id }) => id === currentSpan?.channelId);
    const keyframe = currentTrack?.keyframes.find(({ id }) => id === waypoint.id);
    if (
      !saved ||
      !currentSprite ||
      !currentTrack ||
      currentTrack.spanId !== span.id ||
      currentTrack.property !== 'position' ||
      currentSpan?.spriteId !== sprite.id ||
      currentSpan.firstFrame !== span.firstFrame ||
      currentSpan.endFrame !== span.endFrame ||
      channel?.sceneId !== playhead.sceneId ||
      channel.id !== span.channelId ||
      keyframe?.frame !== waypoint.frame ||
      typeof keyframe.value !== 'object' ||
      !canAnimateStudioProperty(saved, currentSprite, 'position')
    )
      return;
    return { currentSprite, currentTrack, currentSpan, keyframe, sceneId: playhead.sceneId };
  }

  function chooseStageMotionWaypoint(waypoint: StudioStageMotionWaypoint) {
    const current = useEditor.getState().graph;
    const target = current?.diagram.id === diagramId && readStageMotionWaypoint(current, waypoint);
    if (!target) return;
    const { currentSpan, currentSprite, keyframe, sceneId } = target;
    if (selection.spriteId !== currentSprite.id || selection.spanId !== currentSpan.id)
      chooseSprite(currentSprite.id, currentSpan.id, 'sprite');
    const layout = currentLayout.current;
    const windowId = scoreWindows.preferred(layout);
    setScoreKeyframeSelection({
      revealWindow: windowId,
      origin: 'stage',
      sceneId,
      spanId: currentSpan.id,
      keyframeId: keyframe.id,
    });
    const frame = currentSpan.firstFrame + keyframe.frame;
    if (stageEditPosition?.sceneId !== sceneId || stageEditPosition.frame !== frame)
      changeEditorPreview({ sceneId, frame });

    // Reveal the Score without transferring keyboard focus from the Stage point.
    const group = layout.tabGroups?.find(({ panels }) => panels.includes(windowId));
    if (!layout.panels[windowId].open || (group && (group.active !== windowId || group.folded)))
      rearrangePanels({
        ...layout,
        panels: { ...layout.panels, [windowId]: { ...layout.panels[windowId], open: true } },
        ...(group && {
          tabGroups: layout.tabGroups?.map((item) =>
            item === group ? { ...item, active: windowId, folded: undefined } : item,
          ),
        }),
      });
  }

  function editKeyframe(target: StudioKeyframeTarget, input?: StudioKeyframeInput) {
    const label = input ? (target.original ? 'Edit keyframe' : 'Add keyframe') : 'Remove keyframe';
    return workspace.editStudioKeyframe({ diagramId, documentSession }, label, target, input);
  }

  function requestKeyframeMovement(
    label: string,
    target: StudioKeyframeTarget,
    input: StudioKeyframeInput,
    stageMode?: StudioKeyframeMovement['stageMode'],
    onCommitted?: () => void,
  ) {
    if (
      activeKeyframeMovement ||
      keyframeMovementWrite.current?.documentSession === documentSession
    )
      return;
    const focus = document.activeElement;
    void saveKeyframeMovement({
      label,
      target,
      input,
      documentSession,
      stageMode,
      onCommitted,
      trigger: focus instanceof HTMLElement ? focus : undefined,
    });
  }

  async function saveKeyframeMovement(draft: StudioKeyframeMovement) {
    const isCurrent = () => useEditor.getState().documentSession === draft.documentSession;
    if (!isCurrent() || keyframeMovementWrite.current?.documentSession === draft.documentSession)
      return;
    keyframeMovementWrite.current = draft;
    setKeyframeMovement({ ...draft, error: undefined });
    try {
      await workspace.editStudioKeyframe(
        { diagramId, documentSession: draft.documentSession },
        draft.label,
        draft.target,
        draft.input,
        draft.stageMode
          ? () => {
              const run = simulationService.studioView(diagramId);
              if (run && (draft.stageMode === 'motion' || run.state?.status === 'running'))
                throw new Error('Stop or pause the run before editing the Stage position.');
            }
          : undefined,
      );
    } catch (issue) {
      if (isCurrent()) {
        if (issue instanceof StorageError && issue.status === 422) {
          setKeyframeMovement(undefined);
          (draft.stageMode ? setStageArrangementError : setScoreEditError)(issue.message);
        } else {
          setKeyframeMovement({
            ...draft,
            error: issue instanceof Error ? issue.message : 'The keyframe edit could not be saved.',
          });
        }
      }
      return;
    } finally {
      if (keyframeMovementWrite.current === draft) keyframeMovementWrite.current = undefined;
    }
    if (isCurrent()) {
      setKeyframeMovement(undefined);
      draft.onCommitted?.();
    }
  }

  function moveStageMotionWaypoint(waypoint: StudioStageMotionWaypoint, position: StagePosition) {
    const current = useEditor.getState().graph;
    const target = current?.diagram.id === diagramId && readStageMotionWaypoint(current, waypoint);
    if (
      !target ||
      target.currentSprite.locked ||
      typeof target.keyframe.value !== 'object' ||
      target.keyframe.value.xPx !== waypoint.value.xPx ||
      target.keyframe.value.yPx !== waypoint.value.yPx
    ) {
      setStageArrangementError('Choose an editable point on the current Stage motion path.');
      return;
    }
    setStageArrangementError('');
    requestKeyframeMovement(
      'Move Stage position keyframe',
      {
        span: target.currentSpan,
        sceneId: target.sceneId,
        property: 'position',
        trackId: target.currentTrack.id,
        original: target.keyframe,
        stagePosition: true,
      },
      { ...target.keyframe, value: position },
      'motion',
      () => chooseStageMotionWaypoint(waypoint),
    );
  }

  function recordSpritePosition(target: StudioKeyframeTarget, input: StudioKeyframeInput) {
    if (!recording) return;
    setError('');
    setStageArrangementError('');
    requestKeyframeMovement('Record Stage position keyframe', target, input, 'recording');
  }

  function finishPositionRecording() {
    setRecordingPosition(undefined);
    stageKeyframesButton.current?.focus({ preventScroll: true });
  }

  function retimeScoreKeyframe(trackId: string, keyframeId: string, frame: number) {
    const current = useEditor.getState().graph;
    const saved = current?.diagram.id === diagramId ? getStudioProject(current) : undefined;
    const track = saved?.tracks?.find(({ id }) => id === trackId);
    const original = track?.keyframes.find(({ id }) => id === keyframeId);
    const span = saved?.spans.find(({ id }) => id === track?.spanId);
    const channel = saved?.channels.find(({ id }) => id === span?.channelId);
    if (!track || !original || !span || !channel) {
      setScoreEditError('Choose a keyframe on this Score track.');
      return;
    }
    setScoreEditError('');
    requestKeyframeMovement(
      'Move Score keyframe',
      {
        span,
        sceneId: channel.sceneId,
        property: track.property,
        trackId,
        original,
      },
      { ...original, frame },
    );
  }

  function drawStageMember(
    shape: StudioStageTool,
    position: StudioStageBounds,
    input: 'keyboard' | 'pointer',
  ) {
    if (stageMemberWrite.current || activeStageShapeDraft) return;
    const target =
      (input === 'keyboard' ? activeStageOutline?.target : undefined) ?? stageScoreTarget();
    setStageKeyboardOutline(undefined);
    if (shape === 'text' || shape === 'button') {
      const content: StageMemberContent =
        shape === 'text' ? { kind: 'text', text: '' } : { kind: 'button', text: 'Continue' };
      chooseStageTool();
      setStageMemberDraft({
        member: {
          id: crypto.randomUUID(),
          name: shape === 'text' ? 'Text' : 'Button',
          content,
        },
        position,
        target,
        documentSession,
        fieldSelection: { current: null },
      });
      return;
    }
    const draft: StageShapeDraft = {
      id: crypto.randomUUID(),
      shape,
      position,
      target,
      documentSession,
    };
    setStageShapeDraft(draft);
    saveStageShape(draft);
  }

  function chooseStageTool(shape?: StudioStageTool | 'distort') {
    const write = stageMemberWrite.current;
    if (write) {
      if (write.shape && shape === undefined) write.leaveTool = true;
      return;
    }
    if (shape === 'rectangle' || shape === 'circle') lastShape.current = shape;
    setStageKeyboardOutline(undefined);
    setStageMemberDraft(undefined);
    setStageShapeDraft(undefined);
    if (shape === 'distort') setStageMultiple(false);
    setShapeTool(shape);
  }

  function stageShortcut(event: KeyboardEvent<HTMLDivElement>) {
    if (recording && !event.defaultPrevented && event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      finishPositionRecording();
      return;
    }
    if (recording) return;
    if (
      event.defaultPrevented ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      !(event.target instanceof HTMLElement) ||
      event.target.closest('input,textarea,select,[contenteditable="true"]')
    )
      return;
    const key = event.key.toLowerCase();
    if (
      !event.shiftKey &&
      !event.nativeEvent.isComposing &&
      canAuthorStage &&
      (key === 'delete' || key === 'backspace') &&
      event.target.matches('.studio-stage-sprite-control')
    ) {
      const id = event.target.closest<HTMLElement>('[data-sprite-id]')?.dataset.spriteId;
      if (id) {
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) requestRemoval({ kind: 'sprite', id, origin: 'stage' });
      }
      return;
    }
    if (event.repeat) return;
    if (key === 'escape' && !stageTool && !event.shiftKey && stageMultiple) {
      event.preventDefault();
      setStageMultiple(false);
      return;
    }
    if (key === 't' && !event.shiftKey && canAuthorStage) {
      event.preventDefault();
      chooseStageTool('text');
      return;
    }
    if (key === 'u' && canAuthorStage) {
      event.preventDefault();
      const current = lastShape.current;
      chooseStageTool(
        event.shiftKey ? (current === 'rectangle' ? 'circle' : 'rectangle') : current,
      );
      return;
    }
    if (!event.shiftKey && (key === 'v' || (key === 'escape' && (stageTool || distorting)))) {
      event.preventDefault();
      chooseStageTool();
    }
  }

  function rearrangePanels(next: StudioPanelLayoutV1) {
    userArrangedPanels.current = true;
    currentLayout.current = next;
    setLayout(next);
    setLayoutStatus('saving');
    const revision = ++latestLayoutRevision;
    layoutRevision.current = revision;
    const captured = workspace.repo.db.captureOperation();
    void captured.catch(() => undefined);
    layoutWrite = layoutWrite
      .then(async () => {
        const operation = await captured;
        try {
          if (revision !== latestLayoutRevision) return;
          await workspace.setPreference(layoutPreference, next, operation);
          if (revision === layoutRevision.current) setLayoutStatus('saved');
        } finally {
          operation.dispose();
        }
      })
      .catch(() => {
        if (revision === layoutRevision.current) setLayoutStatus(undefined);
      });
  }

  async function updateLayoutSets(change: (sets: StudioLayoutSet[]) => StudioLayoutSet[]) {
    setLayoutSetError('');
    await workspace.updateStudioLayoutSets((stored) => change(readStudioLayoutSets(stored)));
  }

  function editLayoutSet(
    id: string,
    expectedName: string,
    change: (sets: StudioLayoutSet[]) => StudioLayoutSet[],
  ) {
    return updateLayoutSets((sets) => {
      if (sets.find((entry) => entry.id === id)?.name !== expectedName)
        throw new StorageError(409, studioLayoutSetConflictMessage);
      return change(sets);
    });
  }

  function revealChartNode(id: string) {
    useEditor.getState().select([id]);
    revealSurface('charts', () => useEditor.setState({ focusNode: id }));
  }

  function revealSurface(id: StudioSurfaceRequest['id'], onVisible: () => void) {
    const saved = currentLayout.current;
    const open = id === 'charts' ? 'chartsOpen' : 'stageOpen';
    if (!saved[open]) rearrangePanels({ ...saved, [open]: true });
    setSurfaceNavigation({ id, onVisible, documentSession });
  }

  function revealLinkedSprite({ spriteId, score }: StudioLinkedSpritePlacement) {
    const drawn = stageProject?.sprites.some(({ id }) => id === spriteId);
    if (score) {
      const { sceneId, span } = score;
      const atPlacement = drawn && stagePose?.get(spriteId)?.spanId === span.id;
      const view = stagePlacementVisibility(sceneId);
      const filtered = view?.soloChannelId
        ? view.soloChannelId !== span.channelId
        : view?.hiddenChannelIds.has(span.channelId);
      if (filtered || ((run || recording) && !atPlacement)) {
        revealCastUsage({ kind: 'span', spanId: span.id });
        return;
      }
      if (!run && !recording) {
        chooseScoreScene(sceneId);
        if (!atPlacement || !stageEditPosition)
          changeEditorPreview({
            sceneId,
            frame: (atPlacement ? renderedStagePosition?.frame : undefined) ?? span.firstFrame,
          });
      }
    } else if (!drawn) {
      chooseSprite(spriteId);
      revealPanel('inspector');
      return;
    }
    chooseSprite(spriteId, score?.span.id, 'sprite');
    revealSurface('stage', () => setStageFocus({ spriteId, documentSession }));
  }

  function revealPanel(
    panel: 'inspector' | 'score' | 'monitor' | 'code' | 'paint' | 'vector' | 'cast' | 'message',
    scoreUsage?: StudioScoreUsageRequest,
  ) {
    const saved = currentLayout.current;
    const id =
      panel === 'monitor'
        ? monitorWindow
        : panel === 'score' && scene
          ? scoreWindows.preferred(saved)
          : panel;
    if (!saved.panels[id].open)
      rearrangePanels({
        ...saved,
        panels: { ...saved.panels, [id]: { ...saved.panels[id], open: true } },
      });
    setPanelRequest(scoreUsage ? { id, focus: 'cast-usage', scoreUsage } : { id });
  }

  function openBehaviorLibrary(definitionId?: string) {
    if (fullscreen.mode) fullscreen.exit();
    onOpenBehaviorLibrary(definitionId);
  }

  function openCastScript(definitionId?: string) {
    const definition = behaviorDefinitions.find(({ id }) => id === definitionId);
    if (definitionId && definition?.version !== BEHAVIOR_STUDIO_VERSION) return;
    const infer = (script: BehaviorDefinition) =>
      studioScriptKind(script.source) ?? studioScriptScope(script, behaviorDefinitions);
    const draft =
      definition?.draftSource && infer({ ...definition, source: definition.draftSource });
    const scope = draft || (definition && infer(definition)) || 'sprite';
    setCastScript({ documentSession, definition, scope });
  }

  function openSpriteScripts(spriteId: string, spanId?: string) {
    setBehaviorRequest(undefined);
    chooseSprite(spriteId, spanId);
    setSpriteScriptRequest({ documentSession, spriteId, spanId });
    revealPanel('inspector');
  }

  function openCastBehavior(definitionId: string, target: StudioCastBehaviorTarget) {
    if (target.kind === 'library') {
      openBehaviorLibrary(definitionId);
      return;
    }
    setSpriteScriptRequest(undefined);
    setBehaviorRequest({ ...target, definitionId, documentSession });
    switch (target.kind) {
      case 'sprite':
        chooseSprite(target.spriteId);
        revealPanel('inspector');
        break;
      case 'span': {
        const active = useEditor.getState().graph;
        const authored = active && getStudioProject(active);
        const span = authored?.spans.find(({ id }) => id === target.spanId);
        const channel = authored?.channels.find(({ id }) => id === span?.channelId);
        if (channel) chooseScoreScene(channel.sceneId);
        chooseSprite(target.spriteId, target.spanId);
        revealPanel('inspector');
        break;
      }
      case 'cast':
      case 'movie':
      case 'scene':
      case 'frame':
        setCodeScope(target.kind);
        if (target.kind === 'cast') {
          setCodeCastId(target.castId);
          setCastId(target.castId);
        }
        if ('sceneId' in target) setCodeSceneId(target.sceneId);
        if (target.kind === 'frame') setCodeFrame(String(target.frame));
        revealPanel('code');
        break;
      case 'model':
        revealPanel('monitor');
        break;
    }
  }

  function openMemberScripts(id: string) {
    const binding = project?.castBehaviors?.find(({ castId }) => castId === id);
    if (binding) {
      openCastBehavior(binding.definitionId, { kind: 'cast', castId: id, bindingId: binding.id });
      return;
    }
    setBehaviorRequest(undefined);
    setSpriteScriptRequest(undefined);
    setCodeCastId(id);
    setCodeScope('cast');
    revealPanel('code');
  }

  function openAttachedBehavior(bindingId: string) {
    const active = useEditor.getState();
    if (active.documentSession !== documentSession || active.graph?.diagram.id !== diagramId)
      return;
    const authored = getStudioProject(active.graph);
    const attachment = studioCastBindingTargets(authored).get(bindingId);
    if (attachment) openCastBehavior(attachment.definitionId, attachment.target);
  }

  function saveBehaviorDrop(attachment: StudioBehaviorAttachment) {
    void behaviorDropSave.save(
      async () => {
        setBehaviorDrop({ ...attachment, documentSession });
        await workspace.attachStudioBehavior({ diagramId, documentSession }, attachment);
      },
      () => {
        setBehaviorDrop(undefined);
        openAttachedBehavior(attachment.bindingId);
      },
    );
  }

  function attachDroppedBehavior(definitionId: string, target: StudioBehaviorTarget) {
    const definition = behaviorDefinitions.find(({ id }) => id === definitionId);
    if (definition) saveBehaviorDrop({ definition, target, bindingId: crypto.randomUUID() });
    else
      setStageDropError({
        documentSession,
        message: 'Choose a saved Behavior from this project’s Cast.',
      });
  }

  function editCastContent(id: string) {
    setCastId(id);
    setInspectorTarget('cast');
    revealPanel('inspector');
  }

  function revealCastUsage(target: StudioCastUsageTarget) {
    const active = useEditor.getState().graph;
    if (active?.diagram.id !== diagramId) return;
    const authored = getStudioProject(active);
    const missing = 'This Cast placement is no longer available.';
    if (target.kind === 'palette') {
      const point = authored?.palettePoints?.find(({ id }) => id === target.pointId);
      if (!point) {
        setError(missing);
        return;
      }
      setError('');
      chooseScoreScene(point.sceneId);
      chooseScoreChannel(undefined);
      if (!run) changeEditorPreview({ sceneId: point.sceneId, frame: point.frame });
      revealPanel('score');
      return;
    }
    if (target.kind === 'sprite') {
      if (!authored?.sprites.some(({ id }) => id === target.spriteId)) {
        setError(missing);
        return;
      }
      setError('');
      chooseSprite(target.spriteId);
      revealPanel('inspector');
      return;
    }

    const span =
      target.kind === 'span' ? authored?.spans.find(({ id }) => id === target.spanId) : undefined;
    const clip =
      target.kind === 'audio'
        ? authored?.audioClips?.find(({ id }) => id === target.clipId)
        : undefined;
    const placement = span ?? clip;
    const sceneId =
      clip?.sceneId ?? authored?.channels.find(({ id }) => id === span?.channelId)?.sceneId;
    if (!placement || !sceneId) {
      setError(missing);
      return;
    }

    setError('');
    chooseScoreScene(sceneId);
    if (span) chooseSprite(span.spriteId, span.id);
    chooseScoreChannel(undefined);
    const offset = span?.castFrames?.find((key) => key.castId === castId)?.frame;
    if (offset !== undefined) setCastId(castId);
    if (!run) changeEditorPreview({ sceneId, frame: placement.firstFrame + (offset ?? 0) });
    revealPanel('score', { ...target, sceneId });
  }

  function closeStageMemberDraft() {
    setStageMemberDraft(undefined);
    stageCanvas.current?.focus({ preventScroll: true });
  }

  function returnToStageScoreTarget(target: StudioStageScoreTarget) {
    if (target.sceneId && (target.sceneId !== scene?.id || target.frame !== scorePlacementFrame))
      changeEditorPreview({ sceneId: target.sceneId, frame: target.frame });
  }

  function createStageMember(content: StudioEditableCastContent) {
    if (!activeStageMemberDraft) return Promise.resolve(false);
    const { member } = activeStageMemberDraft;
    const name =
      content.kind !== 'shape' && content.text.trim()
        ? content.text
            .trim()
            .split(/\s*\n\s*/)[0]
            .slice(0, 80)
        : member.name;
    return saveStagePlacement(activeStageMemberDraft, `Add ${member.name.toLowerCase()} to Stage`, {
      name,
      content,
    });
  }

  function saveStageShape(draft: StageShapeDraft) {
    void saveStagePlacement(
      draft,
      `Draw ${draft.shape}`,
      studioShapeContent(draft.shape, draft.position),
    ).catch(() => {
      // The drawing keeps its outline and displays the save error.
    });
  }

  async function saveStagePlacement(
    draft: StageMemberDraft | StageShapeDraft,
    label: string,
    content: { name: string; content: StudioEditableCastContent },
  ) {
    if (
      useEditor.getState().documentSession !== draft.documentSession ||
      simulationService.studioView(diagramId) ||
      stageMemberWrite.current
    )
      return false;
    const { position, target } = draft;
    const shape = 'shape' in draft;
    const id = shape ? draft.id : draft.member.id;
    const write = { shape, leaveTool: false };
    stageMemberWrite.current = write;
    setSavingStageMemberId(id);
    const visibility = stagePlacementVisibility(target.sceneId);
    try {
      const placed = await workspace.createStudioStageContent(
        { diagramId, documentSession },
        label,
        { ...content, position },
        { ...target, visibility },
      );
      if (useEditor.getState().documentSession === documentSession) {
        applyStudioEditSelection({ ...placed, behaviorScope: 'sprite' });
        revealStagePlacement(placed, target.sceneId, visibility?.soloChannelId);
        returnToStageScoreTarget(target);
        if (shape) {
          setStageShapeDraft((current) => (current?.id === id ? undefined : current));
          if (write.leaveTool) {
            setShapeTool(undefined);
            stageCanvas.current?.focus({ preventScroll: true });
          }
        } else closeStageMemberDraft();
      }
      return true;
    } catch (issue) {
      const saveError =
        issue instanceof Error ? issue.message : 'The Stage content could not be created.';
      if (shape)
        setStageShapeDraft((current) => (current?.id === id ? { ...current, saveError } : current));
      else
        setStageMemberDraft((current) =>
          current?.member.id === id ? { ...current, saveError } : current,
        );
      throw issue;
    } finally {
      stageMemberWrite.current = undefined;
      setSavingStageMemberId(undefined);
    }
  }

  function editScoreScene(change: StudioScoreSceneChange) {
    return workspace.editStudioScoreScene({ diagramId, documentSession }, change);
  }

  function chooseScoreScene(id?: string) {
    setScoreEditError('');
    if (id !== scene?.id) {
      chooseScoreChannel(undefined);
      setScoreAudioId(undefined);
      setScoreSpanSelection(undefined);
      setScoreKeyframeSelection(undefined);
      setUntimedStageSelection(undefined);
      setStageArrangementError('');
    }
    setEditingSceneId(id);
    if (!run && id && id !== scene?.id && editorPreview) changeEditorPreview();
  }

  function changeEditorPreview(position?: StudioScorePosition, mode: 'edit' | 'preview' = 'edit') {
    scorePreviewRevision.current++;
    setEditorPreview(position ? { documentSession, position, mode } : undefined);
  }

  function previewScore(position: StudioScorePosition, mode: 'edit' | 'preview' = 'preview') {
    setScoreEditError('');
    if (!run) {
      changeEditorPreview(position, mode);
      return;
    }
    const capturedScene = run.project.scenes.find(({ id }) => id === position.sceneId);
    if (!capturedScene || position.frame >= capturedScene.frameCount) {
      setScoreEditError('Stop the current run to preview a scene or frame added after it started.');
      return;
    }
    scorePreviewRevision.current++;
    runControl({ kind: 'studio-preview', position });
  }

  function openPreviewStart() {
    if (!previewPosition || previewStartRequest.current) return;
    const editor = useEditor.getState();
    if (editor.graph?.diagram.id !== diagramId || editor.documentSession !== documentSession)
      return;
    const active = simulationService.studioView(diagramId);
    if (
      active?.id !== run?.id ||
      active?.snapshotId !== run?.snapshotId ||
      (active && (active.error || !active.state?.preview || active.state.status === 'running'))
    ) {
      setRunError(active?.error ?? 'The Score preview changed. Preview the frame again.');
      return;
    }
    const savedProject = getStudioProject(editor.graph);
    const scene = savedProject?.scenes.find(
      ({ id, frameCount }) => id === previewPosition.sceneId && previewPosition.frame < frameCount,
    );
    if (!savedProject || !scene) {
      setRunError('Choose a frame in the saved Score to start a new run.');
      return;
    }
    if (
      active &&
      !matchesStudioPreviewContent(
        savedProject,
        captureStudioStageChart(editor.graph, savedProject),
        active,
      )
    ) {
      setRunError(studioPreviewContentChangedMessage);
      return;
    }
    const modelScenarios = (editor.graph.simulation?.scenarios ?? []).map(({ id, name }) => ({
      id,
      name,
    }));
    const physicsScenarios = (savedProject?.physicsScenarios ?? []).map(({ id, name }) => ({
      id,
      name,
    }));
    const scenarioId = active ? active.options.scenarioId : requestedScenarioId;
    const physicsScenarioId = active ? active.physicsScenarioId : requestedPhysicsScenarioId;
    const request = {
      documentSession,
      position: { ...previewPosition },
      sceneName: scene.name,
      editRevision: editor.editRevision,
      previewRevision: scorePreviewRevision.current,
      session: playbackSession.current,
      run: active && { id: active.id, snapshotId: active.snapshotId },
      modelScenarios,
      physicsScenarios,
      initial: {
        scenarioId: modelScenarios.find(({ id }) => id === scenarioId)?.id ?? '',
        physicsScenarioId: physicsScenarios.find(({ id }) => id === physicsScenarioId)?.id ?? '',
      },
      controller: new AbortController(),
      submitting: false,
    };
    previewStartRequest.current = request;
    setPreviewStart({ request });
  }

  function cancelPreviewStart() {
    const request = previewStartRequest.current;
    previewStartRequest.current = undefined;
    request?.controller.abort();
    setPreviewStart(undefined);
  }

  function startPreviewRun(selection: StudioPreviewScenarioSelection) {
    const request = previewStartRequest.current;
    if (!request || request.submitting || !isPlaybackDocumentCurrent(request.documentSession))
      return;
    request.submitting = true;
    setPreviewStart({ request });
    const signal = request.controller.signal;
    const isOpenRequest = () =>
      previewStartRequest.current === request &&
      !signal.aborted &&
      playbackSession.current === request.session &&
      isPlaybackDocumentCurrent(request.documentSession);
    const isCurrent = () =>
      isOpenRequest() &&
      scorePreviewRevision.current === request.previewRevision &&
      useEditor.getState().editRevision === request.editRevision;
    playbackQueue.current = playbackQueue.current.then(async () => {
      let started: StudioSimulationView | undefined;
      try {
        if (signal.aborted) return;
        await workspace.settled();
        const saved = useEditor.getState().graph;
        if (!saved || !isCurrent())
          throw new StorageError(
            409,
            'The Score preview changed. Close this dialog and preview the frame again.',
          );
        started = await simulationService.startStudioFromPreview(
          saved,
          {
            ...studioStartOptions(saved),
            baseVersion: saved.diagram.version,
            start: request.position,
            scenarioId: selection.scenarioId || undefined,
            physicsScenarioId: selection.physicsScenarioId || undefined,
          },
          { runId: request.run?.id, snapshotId: request.run?.snapshotId, signal, isCurrent },
        );
        if (!isOpenRequest()) return;

        previewStartRequest.current = undefined;
        setPreviewStart(undefined);
        changeEditorPreview(undefined);
        setRunError('');
        const audience = presentation.getState();
        if (audience.open && audience.source === 'explain' && audience.diagramId === diagramId)
          presentation.close();
        requestAnimationFrame(() => {
          if (
            playbackSession.current === request.session &&
            !previewStartRequest.current &&
            isPlaybackDocumentCurrent(request.documentSession)
          )
            scoreRegion().current?.focus({ preventScroll: true });
        });
        await simulationService.controlStudio(diagramId, started.id, { kind: 'studio-play' });
      } catch (cause) {
        if (!isPlaybackDocumentCurrent(request.documentSession)) return;
        const message = cause instanceof Error ? cause.message : String(cause);
        const active = simulationService.studioView(diagramId);
        if (previewStartRequest.current === request) {
          request.submitting = false;
          setPreviewStart({
            request,
            error: active?.id === request.run?.id ? (active?.error ?? message) : message,
          });
        } else if (started && active?.id === started.id) setRunError(message);
      }
    });
  }

  function runControl(command: StudioControlCommand) {
    if (!run) return;
    if (simulationService.studioView(diagramId)?.state?.behaviorFault) {
      if (blockedByStudioBehaviorFault(command.kind)) return;
      if (command.kind === 'studio-reset' && explainAudience) presentation.close();
    }
    if (command.kind === 'studio-pause' || command.kind === 'studio-reset') interruptPlayback();
    const scoreResetRevision = command.kind === 'studio-input' ? run.resetRevision : undefined;
    setRunError('');
    void simulationService
      .controlStudio(diagramId, run.id, command, undefined, undefined, { scoreResetRevision })
      .catch((cause) => setRunError(cause instanceof Error ? cause.message : String(cause)));
  }

  async function verifyReplay() {
    if (!run || replayRequest.current) return;
    const id = run.id;
    const request = new AbortController();
    replayRequest.current = request;
    setReplayRun(id);
    setRunError('');
    try {
      await simulationService.controlStudio(
        diagramId,
        id,
        { kind: 'studio-replay' },
        undefined,
        request.signal,
      );
    } catch (cause) {
      if (
        !request.signal.aborted &&
        !(cause instanceof StudioReplayInterrupted) &&
        simulationService.studioView(diagramId)?.id === id
      )
        setRunError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      if (replayRequest.current === request) {
        replayRequest.current = undefined;
        setReplayRun(undefined);
      }
    }
  }

  function toggleReplay() {
    if (replayRequest.current) replayRequest.current.abort();
    else void verifyReplay();
  }

  function stopRun() {
    if (!run) return;
    setRunError('');
    if (behaviorFault && explainAudience) presentation.close();
    if (run.error || behaviorFault) {
      simulationService.endStudioPlayback(diagramId, run.id);
      return;
    }
    void simulationService
      .controlStudio(diagramId, run.id, { kind: 'studio-stop' })
      .catch((cause) => {
        if (isPlaybackDocumentCurrent() && simulationService.studioView(diagramId)?.id === run.id)
          setRunError(cause instanceof Error ? cause.message : String(cause));
      });
  }

  async function sendPlaybackInput(
    runId: string,
    command: Extract<StudioControlCommand, { kind: 'studio-input' }>,
    scope?: AbortSignal,
  ) {
    const request = new AbortController();
    const signal = scope ? AbortSignal.any([request.signal, scope]) : request.signal;
    playbackConfirmation.current = request;
    try {
      await simulationService.controlStudio(diagramId, runId, command, undefined, signal);
      return true;
    } catch (issue) {
      if (!request.signal.aborted && !(issue instanceof StudioControlReset)) throw issue;
      return false;
    } finally {
      if (playbackConfirmation.current === request) playbackConfirmation.current = undefined;
    }
  }

  function sendPhysicsCommand(command: StudioPhysicsCommand, stageSceneId?: string) {
    if (!run) return;
    const runId = run.id;
    const resetRevision = run.resetRevision;
    const sceneId =
      command.kind === 'force-start' || command.kind === 'force-stop'
        ? live?.score.position.sceneId
        : stageSceneId;
    const current = () => {
      const active = simulationService.studioView(diagramId);
      return (
        active?.id === runId &&
        active.resetRevision === resetRevision &&
        !active.state?.behaviorFault &&
        (sceneId === undefined ||
          (active.state?.status === 'running' && active.state.score.position.sceneId === sceneId))
      );
    };
    if (command.kind === 'force-stop') {
      // Releasing a gesture must reach the worker even if its start was never confirmed.
      pendingForceStarts.current?.get(command.forceId)?.abort();
    }
    if (!current()) return;
    // Capture the current reset scope before waiting behind another physics command.
    const controlScope = simulationService.studioControlSignal(diagramId, runId);
    const send = async (signal = controlScope) => {
      if (signal.aborted || !current()) return;
      if (command.kind !== 'force-stop') setRunError('');
      try {
        await simulationService.controlStudio(
          diagramId,
          runId,
          { kind: 'studio-input', intent: { kind: 'physics-command', command } },
          undefined,
          signal,
        );
      } catch (cause) {
        if (!signal.aborted && current())
          setRunError(cause instanceof Error ? cause.message : String(cause));
      }
    };
    if (command.kind === 'force-stop') {
      const released = send();
      physicsQueue.current = Promise.all([physicsQueue.current, released]).then(() => undefined);
    } else if (command.kind === 'force-start') {
      const request = new AbortController();
      const starts = (pendingForceStarts.current ??= new Map());
      starts.set(command.forceId, request);
      physicsQueue.current = physicsQueue.current
        .then(() => send(AbortSignal.any([controlScope, request.signal])))
        .finally(() => starts.delete(command.forceId));
    } else {
      physicsQueue.current = physicsQueue.current.then(() => send());
    }
  }

  function trackPlaybackAuthoringWrite(write: Promise<void>) {
    const writes = playbackAuthoringWrites.current;
    writes.add(write);
    const release = () => writes.delete(write);
    void write.then(release, release);
    return write;
  }

  function savePhysics(edit: StudioPhysicsEdit) {
    return trackPlaybackAuthoringWrite(
      workspace.saveStudioPhysicsEdit({ diagramId, documentSession }, edit),
    );
  }

  function renderPhysicsInspector({
    body,
    bodyId = body?.id,
    sprite,
    shape,
  }: {
    body?: StudioPhysicsBody;
    bodyId?: string;
    sprite?: SpriteInstance;
    shape?: StudioShape | 'image';
  }) {
    const displayedBodyId =
      sprite && capturedPhysicsProject
        ? capturedPhysicsProject.sprites.find(({ id }) => id === sprite.id)?.bodyId
        : bodyId;
    const liveBody = capturedBodies?.find(({ id }) => id === displayedBodyId);
    const bodyChoices = sprite ? physicsBodyChoices : undefined;
    if (!liveBody && !body && (sprite ? !shape && !bodyChoices?.length : !project?.physics))
      return null;
    return (
      <Suspense fallback={<p role="status">Loading Physics…</p>}>
        <StudioPhysicsInspector
          key={`${documentSession}:${sprite?.id ?? bodyId ?? 'world'}:${run?.id ?? 'draft'}:${live?.score.position.sceneId ?? ''}`}
          sprite={sprite}
          shape={shape}
          body={body}
          settings={project?.physics}
          liveBody={liveBody}
          live={live?.physics?.bodies.find(({ id }) => id === liveBody?.id)}
          disabled={!editable || (!!sprite && !!run)}
          showCollider={!!displayedBodyId && visibleCollider === displayedBodyId}
          onToggleCollider={
            displayedBodyId
              ? () =>
                  setVisibleCollider((before) =>
                    before === displayedBodyId ? undefined : displayedBodyId,
                  )
              : undefined
          }
          onPhysicsCommand={canSendPhysics && liveBody ? sendPhysicsCommand : undefined}
          running={
            live?.status === 'running' &&
            layout.panels.inspector.open &&
            inspectorTarget === (sprite ? 'sprite' : 'physics') &&
            !stageOnly
          }
          bodyChoices={bodyChoices}
          onSaveSpritePhysics={sprite ? savePhysics : undefined}
          onBodyLinkCommit={
            sprite
              ? (previousBodyId, bodyId) =>
                  setVisibleCollider((before) =>
                    before === previousBodyId ? (bodyId ?? undefined) : before,
                  )
              : undefined
          }
          onUpdateBody={(expected, changes) =>
            savePhysics({ kind: 'body', expected, changes, spriteId: sprite?.id })
          }
          onUpdateSettings={(expected, changes) =>
            savePhysics({ kind: 'world', expected, changes })
          }
          onRemoveSavedBody={
            body && !sprite
              ? () => requestRemoval({ kind: 'body', id: body.id, origin: 'physics' })
              : undefined
          }
        />
      </Suspense>
    );
  }

  function chooseChartPreview(enabled: boolean) {
    previewRevision.current++;
    setChartPreview(enabled);
    if (enabled) setExploreMode(false);
    setRunError('');
  }

  function chooseStagePreview(enabled: boolean) {
    previewRevision.current++;
    setStagePreview(enabled);
    if (enabled) setExploreMode(false);
    setRunError('');
  }

  async function prepareExplainView(step: PresentationStep, signal: AbortSignal) {
    signal.throwIfAborted();
    const workspaceElement = root.current;
    if (!workspaceElement || useEditor.getState().graph?.diagram.id !== diagramId)
      throw new StorageError(409, 'Open the Explain diagram first.');
    if (document.fullscreenElement && !fullscreen.ownsNativeFullscreen())
      throw new StorageError(409, 'Exit fullscreen before opening Explain.');

    const surface = explainSurface(step);
    chooseChartPreview(false);
    setStagePreview(false);
    if (fullscreen.mode || fullscreen.ownsNativeFullscreen()) fullscreen.exit();

    await new Promise<void>((resolve, reject) => {
      const panel = workspaceElement.querySelector<HTMLElement>(`.studio-dock-${surface}`);
      const finish = (error?: unknown) => {
        clearTimeout(timer);
        observer.disconnect();
        resize?.disconnect();
        signal.removeEventListener('abort', abort);
        if (error === undefined) resolve();
        else reject(error);
      };
      const abort = () => finish(signal.reason);
      const fullscreenExited = () =>
        !workspaceElement.hasAttribute('data-studio-fullscreen') &&
        !fullscreen.ownsNativeFullscreen();
      const ready = () => {
        if (signal.aborted) {
          abort();
          return;
        }
        if (
          !fullscreenExited() ||
          !panel?.matches('[data-audience-target="true"][data-covered="false"]') ||
          workspaceElement.querySelector('[data-studio-chart-preview]')
        )
          return;
        if (
          surface === 'charts' &&
          spatial &&
          !panel.querySelector(
            '[data-renderer]:not([data-renderer="starting"]), .spatial-load-failure',
          )
        )
          return;
        const { width, height } = panel.getBoundingClientRect();
        if (width > 0 && height > 0) finish();
      };
      const observer = new MutationObserver(ready);
      observer.observe(workspaceElement, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: [
          'data-studio-fullscreen',
          'data-studio-chart-preview',
          'data-audience-target',
          'data-covered',
          'data-renderer',
        ],
      });
      const resize =
        panel && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(ready) : undefined;
      if (panel) resize?.observe(panel);
      const timer = setTimeout(
        () =>
          finish(
            new StorageError(
              409,
              fullscreenExited()
                ? `${surface === 'charts' ? 'Charts' : 'Stage'} did not open for this Explain step.`
                : 'Exit fullscreen before opening Explain.',
            ),
          ),
        surface === 'charts' && spatial ? 10_000 : 2000,
      );
      signal.addEventListener('abort', abort, { once: true });
      ready();
    });
  }

  function studioStartOptions(saved: Graph): StudioSimulationStart {
    const scenarioId = saved.simulation?.scenarios.find(({ id }) => id === requestedScenarioId)?.id;
    const physicsScenarioId = requestedPhysicsScenarioId
      ? (saved === graph ? project : getStudioProject(saved))?.physicsScenarios?.find(
          ({ id }) => id === requestedPhysicsScenarioId,
        )?.id
      : undefined;
    return {
      useModelBehaviors: runModelBehaviors,
      ...(scenarioId ? { scenarioId } : {}),
      ...(physicsScenarioId ? { physicsScenarioId } : {}),
      ...(saved.simulation
        ? {
            queueSignals: {
              upper: Number(signals.upper),
              lower: Number(signals.lower),
              upSignal: 'rush',
              downSignal: 'normal',
              ...(runModelBehaviors && reserveNode ? { closeReserveNodeId: reserveNode } : {}),
            },
          }
        : {}),
    };
  }

  function openExplore() {
    if (explainAudience) presentation.close();
    chooseChartPreview(false);
    setStagePreview(false);
    changeEditorPreview(undefined);
    setShapeTool(undefined);
    setExploreMode(true);
    setInspectorTarget('explore');
    revealPanel('inspector');
  }

  async function openExploreExample(kind: 'queue' | 'redundancy') {
    if (creatingExploreExample) return;
    setCreatingExploreExample(true);
    setRunError('');
    let example: Graph | undefined;
    try {
      example = createStudioExploreExample(kind);
      openingExploreDiagram = example.diagram.id;
      await workspace.create(example);
    } catch (cause) {
      if (openingExploreDiagram === example?.diagram.id) openingExploreDiagram = undefined;
      setRunError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setCreatingExploreExample(false);
    }
  }

  async function openPhysicsExample(kind: StudioPhysicsExampleKind) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await workspace.create(createStudioPhysicsExample(kind));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  }

  function isPlaybackDocumentCurrent(expectedSession = documentSession) {
    const state = useEditor.getState();
    return state.documentSession === expectedSession && state.graph?.diagram.id === diagramId;
  }

  function updateExplore(action: ExploreAction) {
    const session = playbackSession.current;
    const revision = previewRevision.current;
    const interrupted = () => session !== playbackSession.current || !isPlaybackDocumentCurrent();
    const current = () => !interrupted() && revision === previewRevision.current;
    const work = playbackQueue.current.then(async () => {
      if (!current()) return interrupted();
      setRunError('');
      let active = simulationService.studioView(diagramId);
      if (active?.state?.behaviorFault && blockedByStudioBehaviorFault(action.kind)) return false;
      if (!active && (action.kind === 'studio-play' || action.kind === 'studio-input')) {
        await Promise.all(playbackAuthoringWrites.current);
        await workspace.settled();
        const saved = useEditor.getState().graph;
        if (!current()) return interrupted();
        if (!saved) return false;
        active = await simulationService.startStudio(
          saved,
          getStudioProject(saved)?.scenes.length ? studioStartOptions(saved) : undefined,
        );
        if (!current()) {
          simulationService.stopStudio(diagramId, active.id);
          return interrupted();
        }
      }
      if (!active) return false;
      if (action.kind === 'studio-play' && active.state?.preview)
        await simulationService.controlStudio(diagramId, active.id, {
          kind: 'studio-leave-preview',
        });
      if (!current()) return interrupted();
      if (action.kind === 'studio-input') await sendPlaybackInput(active.id, action);
      else await simulationService.controlStudio(diagramId, active.id, action);
      return true;
    });
    playbackQueue.current = work.then(
      () => undefined,
      () => undefined,
    );
    return work;
  }

  function runExploreAction(kind: 'studio-play' | 'studio-pause' | 'studio-reset' | 'studio-stop') {
    if (kind === 'studio-stop') {
      stopRun();
      return;
    }
    if (kind === 'studio-pause' || kind === 'studio-reset') interruptPlayback();
    void updateExplore({ kind }).catch((cause) => {
      if (isPlaybackDocumentCurrent())
        setRunError(cause instanceof Error ? cause.message : String(cause));
    });
  }

  function playStudio(
    markerId?: string | null,
    activation?: StudioPreviewActivation | ({ kind: 'loop-range' } & StudioScoreLoopRange),
    leavePreview = false,
  ) {
    const requestSession = playbackSession.current;
    const requestPreview = previewRevision.current;
    const clicked = simulationService.studioView(diagramId);
    const loop = activation?.kind === 'loop-range' ? activation : undefined;
    const completed =
      !activation && clicked?.state?.status === 'completed' && !clicked.error ? clicked : undefined;
    const clickedScore = markerId === undefined ? undefined : reusableRun(clicked);
    const clickedRun = activation && reusableRun(clicked);
    if (activation && clicked && simulationService.studioResetPending(diagramId, clicked.id))
      return Promise.resolve();
    const clickedActivationScope =
      activation && clicked
        ? simulationService.studioControlSignal(diagramId, clicked.id)
        : undefined;
    let automaticPlay = clickedRun
      ? simulationService.studioAutomaticPlaySignal(diagramId, clickedRun.id)
      : undefined;
    const current = () =>
      requestSession === playbackSession.current &&
      !clickedActivationScope?.aborted &&
      (!activation || requestPreview === previewRevision.current) &&
      isPlaybackDocumentCurrent();
    const work = playbackQueue.current.then(async () => {
      if (!current()) return;
      setRunError('');
      try {
        if (completed) {
          await simulationService.restartCompletedStudio(diagramId, completed.id, {
            snapshotId: completed.snapshotId,
            resetRevision: completed.resetRevision,
            isCurrent: current,
          });
          return;
        }
        const existing = simulationService.studioView(diagramId);
        if (existing?.state?.behaviorFault) return;
        const clickedResetRevision =
          clicked?.id === existing?.id ? (clicked?.resetRevision ?? 0) : 0;
        if (
          activation &&
          existing &&
          (existing.resetRevision !== clickedResetRevision ||
            simulationService.studioResetPending(diagramId, existing.id))
        )
          return;
        let active = reusableRun(existing);
        if (loop) {
          if (clicked?.id !== existing?.id || (existing && !active))
            throw new StorageError(
              409,
              'Stop or reset the current run before looping these frames.',
            );
          if (
            active &&
            !validStudioLoopRange(
              loop,
              active.project.scenes.find(({ id }) => id === loop.sceneId)?.frameCount,
            )
          )
            throw new StorageError(
              422,
              'The range is outside the captured Score. Stop the run to use saved edits.',
            );
        }
        const start = markerId ? { markerId } : undefined;
        if (
          markerId !== undefined &&
          (active?.id !== clickedScore?.id ||
            active?.snapshotId !== clickedScore?.snapshotId ||
            active?.resetRevision !== clickedScore?.resetRevision)
        )
          throw new StorageError(
            409,
            'The Ready Score run changed. Choose its starting point again.',
          );
        const replace = active && markerId !== undefined ? active : undefined;
        if (!active || replace) {
          if (existing && !replace) simulationService.stopStudio(diagramId, existing.id);
          await Promise.all(playbackAuthoringWrites.current);
          await workspace.settled();
          const saved = useEditor.getState().graph;
          if (!saved || !current()) return;
          const savedProject = getStudioProject(saved);
          if (
            loop &&
            !validStudioLoopRange(
              loop,
              savedProject?.scenes.find(({ id }) => id === loop.sceneId)?.frameCount,
            )
          )
            throw new StorageError(422, 'Choose frames inside the saved Score scene.');
          if (
            activation?.kind === 'chart' &&
            !savedProject?.chartBindings?.some(({ nodeId }) => nodeId === activation.nodeId)
          )
            throw new Error('This Chart node has no saved click action.');
          if (
            activation?.kind === 'stage-sprite' &&
            (!savedProject ||
              (!studioStageButtonMarker(savedProject, activation.spriteId) &&
                !studioSpriteActivationIds(savedProject, getBehaviorLibrary(saved).definitions).has(
                  activation.spriteId,
                )))
          )
            throw new Error('This Stage sprite has no saved activation.');
          active = replace
            ? await simulationService.startStudioFromReady(
                saved,
                { start },
                {
                  runId: replace.id,
                  snapshotId: replace.snapshotId,
                  resetRevision: replace.resetRevision,
                  isCurrent: current,
                },
              )
            : await simulationService.startStudio(saved, { ...studioStartOptions(saved), start });
          if (!current()) {
            simulationService.stopStudio(diagramId, active.id);
            return;
          }
        }
        let activationScope = clickedActivationScope;
        if (activation && active.id !== clickedRun?.id) {
          activationScope = simulationService.studioControlSignal(diagramId, active.id);
          automaticPlay = simulationService.studioAutomaticPlaySignal(diagramId, active.id);
        }
        if (leavePreview && active.state?.preview)
          await simulationService.controlStudio(
            diagramId,
            active.id,
            {
              kind: 'studio-leave-preview',
            },
            undefined,
            activationScope,
            { confirmProjection: !!loop },
          );
        if (!current()) return;
        if (loop) {
          const confirmed = await sendPlaybackInput(
            active.id,
            { kind: 'studio-input', intent: loop },
            activationScope,
          );
          if (!confirmed || !current()) return;
          changeEditorPreview(undefined);
        }
        if (activation?.kind === 'chart') {
          if (active.state?.preview)
            throw new Error('Return to live Score to use Chart interactions.');
          const confirmed = await sendPlaybackInput(
            active.id,
            { kind: 'studio-input', intent: { kind: 'chart-activate', nodeId: activation.nodeId } },
            activationScope,
          );
          if (!confirmed) return;
        }
        if (activation?.kind === 'stage-sprite') {
          if (active.state?.preview)
            throw new Error('Return to live Score to use Stage interactions.');
          const { spriteId, input } = activation;
          if (
            !active.spriteActivationIds?.has(spriteId) &&
            !studioStageButtonMarker(active.project, spriteId)
          )
            throw new Error('This Stage sprite has no activation in the captured run.');
          const confirmed = await sendPlaybackInput(
            active.id,
            { kind: 'studio-input', intent: { kind: 'sprite-activate', spriteId, input } },
            activationScope,
          );
          if (!confirmed) return;
        }
        // The input can remain queued even when a later Pause supersedes its automatic Play.
        const playScope =
          automaticPlay && activationScope
            ? AbortSignal.any([automaticPlay, activationScope])
            : activationScope;
        const latest = simulationService.studioView(diagramId);
        if (
          current() &&
          !playScope?.aborted &&
          latest?.id === active.id &&
          (!activation || reusableRun(latest)) &&
          latest.state?.status !== 'running'
        )
          await simulationService.controlStudio(
            diagramId,
            active.id,
            { kind: 'studio-play' },
            undefined,
            playScope,
          );
      } catch (cause) {
        if (
          current() &&
          !(cause instanceof StudioControlReset) &&
          !(cause instanceof StudioAutomaticPlayInterrupted)
        ) {
          if (loop) throw cause;
          setRunError(cause instanceof Error ? cause.message : String(cause));
        }
      }
    });
    // The loop dialog owns retry and focus. A failed submission must not block later playback.
    playbackQueue.current = work.catch(() => {});
    return work;
  }

  function stageDropKind(dataTransfer: DataTransfer) {
    if (dataTransfer.types.includes(studioCastDragType)) return 'cast';
    if (dataTransfer.types.includes('Files') && !isWorkspaceFileDrag(dataTransfer)) return 'image';
  }

  const canDropOnStage =
    canAuthorStage && !activeStageMemberDraft && !activeStageShapeDraft && !recording && !busy;

  function stageDrop(event: DragEvent<HTMLDivElement>) {
    if (claimStudioBehaviorDrag(event, 'none')) return;
    const { dataTransfer } = event;
    const kind = stageDropKind(dataTransfer);
    if (!kind) return;
    event.preventDefault();
    event.stopPropagation();
    if (!canDropOnStage) return;
    setError('');
    const position = stagePosition(event.clientX, event.clientY);
    if (kind === 'cast') {
      const id = dataTransfer.getData(studioCastDragType);
      startCastPlacement(id, { kind: 'playhead', ...stageScoreTarget() }, 'stage', position);
    } else if (dataTransfer.files.length === 1) {
      if (event.shiftKey) void openBitmapConversion(dataTransfer.files[0], position);
      else void importStageImage(dataTransfer.files[0], position);
    } else reportStageDropError('Drop one image at a time.');
  }

  const exploreRunEnded = !!run?.error || live?.status === 'completed' || live?.status === 'failed';
  const exploreRunBlocked = resetting || pausedInDebugger || !!behaviorFault || exploreRunEnded;
  const exploreRunning = live?.status === 'running';
  const replaying = !!run && replayRun === run.id;
  const canVerifyExploreReplay =
    !pausedInDebugger &&
    !resetting &&
    !replaying &&
    !run?.error &&
    !previewPosition &&
    live?.score.started &&
    (live.status === 'paused' || live.status === 'completed');
  const exploreTransport = (
    <div className="studio-explore-actions" role="group" aria-label="Explore playback">
      <button
        type="button"
        className="studio-action-icon"
        aria-label="Play Explore"
        title="Play Explore"
        disabled={!exploreControls.length || exploreRunning || exploreRunBlocked}
        onClick={() => runExploreAction('studio-play')}
      >
        <Play size={16} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="studio-action-icon"
        aria-label="Pause Explore"
        title="Pause Explore"
        disabled={!exploreRunning}
        onClick={() => runExploreAction('studio-pause')}
      >
        <Pause size={16} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="studio-action-icon"
        aria-label="Reset Explore"
        title="Reset Explore"
        disabled={!run}
        onClick={() => runExploreAction('studio-reset')}
      >
        <RotateCcw size={16} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="studio-action-icon"
        aria-label="Stop Explore"
        title="Stop Explore"
        disabled={!run}
        onClick={() => runExploreAction('studio-stop')}
      >
        <Square size={16} aria-hidden="true" />
      </button>
      <button type="button" disabled={!replaying && !canVerifyExploreReplay} onClick={toggleReplay}>
        {replaying ? 'Cancel replay' : 'Verify replay'}
      </button>
      {resetting && <span role="status">Resetting…</span>}
      {run?.lastReplay && (
        <span role="status">
          Replay verified at {(run.lastReplay.tick / studioScoreTicksPerSecond).toFixed(3)} s
        </span>
      )}
    </div>
  );
  const precisionSettings = useStagePrecision(diagramId, documentSession, layout.stageOpen);
  const stagePrecision = canAuthorStage && !recording ? precisionSettings.precision : undefined;
  useStageRulerShortcut(stageCanvas, stagePrecision, precisionSettings.change);
  const showStageTools =
    !toolsHidden && canEditStage && !recording && layout.stageToolsVisible !== false;
  const stageInput =
    editable && !resetting && !previewPosition && !recording && !run?.error ? live : undefined;
  function observeStage(
    intent:
      | StudioWaitInput
      | StudioStageActivityIntent
      | import('./media-tracks').StudioTrackIntent
      | import('./panorama').StudioPanoramaIntent
      | StudioStagePointerIntent
      | StudioStageKeyIntent
      | StudioFieldScrollIntent
      | StudioStageFieldIntent,
  ) {
    if (!run || !isPlaybackDocumentCurrent()) return;
    // Background input never starts or resumes playback, or waits in front of an activation.
    void simulationService
      .controlStudio(
        diagramId,
        run.id,
        { kind: 'studio-input', intent },
        undefined,
        undefined,
        intent.kind === 'wait-input' ? { scoreResetRevision: run.resetRevision } : undefined,
      )
      .catch((cause) => {
        if (
          cause instanceof StudioControlReset ||
          (cause instanceof StorageError && cause.status === 409) ||
          !isPlaybackDocumentCurrent() ||
          simulationService.studioView(diagramId)?.id !== run.id
        )
          return;
        setRunError(cause instanceof Error ? cause.message : String(cause));
      });
  }
  const stageSession = run && `${run.id}/${run.resetRevision}`;
  const stageWait = useStageWaitInput(
    stageCanvas,
    replaying ? undefined : stageInput,
    stageSession,
    observeStage,
  );
  const stageFields = useStageFields(
    replaying ? undefined : stageInput,
    observeStage,
    stageSession,
  );
  const inputWarning = [studioPointerWarning(live), studioKeyWarning(live), stageFields?.warning]
    .filter(Boolean)
    .join(' ');
  const stageKeyboard = useStageKeyboard(
    replaying ? undefined : stageInput,
    observeStage,
    stageSession,
    stageFields?.editor,
  );
  const stagePointers = studioStagePointers(
    stageInput,
    observeStage,
    stageSession,
    stageFields?.editor,
  );
  const stage = (
    <div
      ref={stageCanvas}
      className="studio-stage"
      data-stage-tools-visible={showStageTools || undefined}
      data-stage-player={stageTransport || undefined}
      tabIndex={
        canEditStage || recording || stageKeyboard.focusStage || stageWait.focusStage
          ? 0
          : undefined
      }
      role={stageKeyboard.targets?.has('') || stageWait.focusStage ? 'group' : undefined}
      aria-label="Stage canvas"
      {...stageKeyboard.events}
      onPointerDownCapture={(event) => {
        stageWait.down(event);
        stageKeyboard.events?.onPointerDownCapture?.(event);
      }}
      onClick={stageWait.click}
      onKeyDown={(event) => {
        stageWait.press(event);
        stageShortcut(event);
      }}
      onDragOver={(event) => {
        if (claimStudioBehaviorDrag(event, 'none')) return;
        const kind = stageDropKind(event.dataTransfer);
        if (kind) {
          event.preventDefault();
          event.stopPropagation();
          const placementPending = kind === 'cast' ? activeCastPlacement : activeStageImage;
          event.dataTransfer.dropEffect = canDropOnStage && !placementPending ? 'copy' : 'none';
        }
      }}
      onDrop={stageDrop}
    >
      {showStageTools && (
        <StudioStageTools
          shape={distorting ? 'distort' : stageTool}
          disabled={!canAuthorStage || stageMemberSaving || stageShapeSaving}
          onChange={chooseStageTool}
        />
      )}
      <div className="studio-stage-surface" ref={surface} data-studio-stage-surface>
        {stageWait.wait && (
          <span className="studio-pointer-warning studio-wait-prompt" role="status">
            {stageWait.wait.device === 'key'
              ? 'Press a key on Stage'
              : stageWait.wait.device === 'pointer'
                ? 'Click Stage'
                : 'Click Stage or press a key'}
          </span>
        )}
        {inputWarning && (
          <span className="studio-pointer-warning" role="status">
            {inputWarning}
          </span>
        )}
        <ReactFlowProvider>
          <StudioStageViewport
            coordinates={coordinates}
            rulerInset={stagePrecision?.rulers ? canvasRulerSize : 0}
            pointers={stagePointers}
            sprites={livePlacements ? stageProject?.sprites : project?.sprites}
            cast={livePlacements ? stageProject?.cast : project?.cast}
            focusSprite={stageFocus?.documentSession === documentSession ? stageFocus : undefined}
            stageOnly={stageOnly}
            frame={visibleStage?.stageFrame ?? stageFrame}
            collider={stageCollider}
            presentation={stageAudience || (!!previewPosition && !stageEditPosition && !recording)}
            drawing={!!stageTool}
            draftBounds={
              activeStageMemberDraft?.position ??
              activeStageShapeDraft?.position ??
              (!recording ? activeStageOutline?.bounds : undefined)
            }
            motionPath={
              motionPath && {
                ...motionPath,
                editable: !motionPath.sprite.locked,
                selectedKeyframeId:
                  scoreKeyframeSelection?.sceneId === motionPath.playhead.sceneId &&
                  scoreKeyframeSelection.spanId === motionPath.span.id
                    ? scoreKeyframeSelection.keyframeId
                    : undefined,
                choose: chooseStageMotionWaypoint,
                move: moveStageMotionWaypoint,
              }
            }
          >
            {stagePrecision?.grid && <StudioStageGrid precision={stagePrecision} />}
            {stagePrecision && (
              <StudioStageRulers
                key={documentSession}
                precision={stagePrecision}
                drawing={!!stageTool || distorting}
                change={precisionSettings.change}
              />
            )}
            {visibleStage && (
              <StudioStageSprites
                precision={stagePrecision}
                graph={graph}
                chartTitles={capturedChart?.nodeTitles}
                project={visibleStage}
                palette={stageEffects.palette}
                selection={selection.spriteId}
                selectedSprites={
                  canArrangeStage && (activeScoreSelection || untimedStageSelection)
                    ? new Set(selectedStageTargets.keys())
                    : undefined
                }
                choose={chooseStageSprite}
                toggleSelection={canArrangeStage ? toggleStageSprite : undefined}
                multipleSelection={canArrangeStage && stageMultiple}
                interactive={!!recording || canAuthorStage}
                onOpenScript={canAuthorStage && !recording ? openSpriteScripts : undefined}
                onRecordMotion={canEditMotion ? recordStageMotion : undefined}
                onSpaceToTime={
                  canCombinePoses &&
                  activeScoreSelection &&
                  selectedStageTargets.size > 1 &&
                  selectedStageTargets.size === activeScoreSelection.ids.length
                    ? () => openSpaceToTime(activeScoreSelection.ids)
                    : undefined
                }
                onDropBehavior={
                  canAuthorStage && !recording
                    ? (definitionId, spriteId) => attachDroppedBehavior(definitionId, { spriteId })
                    : undefined
                }
                editGeometry={editStageSpriteGeometry}
                geometrySaving={stageGeometrySaving}
                distort={distorting}
                allowResize={canArrangeStage && selectedStageTargets.size < 2}
                resizeKeepsSquare={
                  !!(project && selected && studioSpriteResizeKeepsSquare(project, selected))
                }
                editorPosition={stageEditPosition}
                positionRecording={positionRecording}
                recordPosition={recordSpritePosition}
                animation={stagePose}
                boundProperties={displayedBindings}
                media={displayedVideos}
                transitionOpacity={transitionOpacity}
                transition={stageTransition}
                trails={stageTrails}
                positionOverrides={stageBehavior?.spritePosition}
                opacityOverrides={stageBehavior?.spriteOpacity}
                colorOverrides={stageBehavior?.spriteColor}
                drawings={stageBehavior?.drawings}
                spriteHighlights={stageBehavior?.spriteHighlights}
                physics={stagePhysics}
                colliderOutline={stageCollider}
                physicsInput={
                  run && canSendPhysics && !stageAudience && live.status === 'running'
                    ? {
                        scope: `${run.id}/${live.score.position.sceneId}`,
                        send: (command) => sendPhysicsCommand(command, live.score.position.sceneId),
                      }
                    : undefined
                }
                spriteActivationIds={visibleActivationIds}
                panoramaViews={panoramaViews.current}
                panoramaRoute={studioPanoramaRoute(
                  live,
                  stageInput && !replaying ? observeStage : undefined,
                )}
                pointerTargets={stagePointers?.targets}
                moveableSprites={stagePointers?.moveable}
                keyTargets={stageKeyboard.targets}
                fields={stageFields}
                onActivateSprite={
                  stageAudience && editable
                    ? (spriteId, input) =>
                        playStudio(undefined, { kind: 'stage-sprite', spriteId, input })
                    : undefined
                }
                buttonAvailable={() =>
                  !resetting && !previewPosition && !behaviorFault && !pausedInDebugger
                }
                audienceFrame={stageAudience ? stageFrame : undefined}
              />
            )}
            {activeStageMemberDraft && !activeStageMemberDraft.settingsOpen && (
              <StudioStageContentDraft
                key={activeStageMemberDraft.member.id}
                kind={activeStageMemberDraft.member.content.kind}
                text={activeStageMemberDraft.member.content.text}
                position={activeStageMemberDraft.position}
                fieldSelection={activeStageMemberDraft.fieldSelection}
                actionRail={stageDraftActionRail}
                saving={stageMemberSaving}
                saveError={activeStageMemberDraft.saveError}
                onChange={(text) =>
                  setStageMemberDraft({
                    ...activeStageMemberDraft,
                    saveError: undefined,
                    member: {
                      ...activeStageMemberDraft.member,
                      content: { ...activeStageMemberDraft.member.content, text },
                    },
                  })
                }
                onSave={() => createStageMember(activeStageMemberDraft.member.content)}
                onCancel={closeStageMemberDraft}
                onSettings={() =>
                  setStageMemberDraft({ ...activeStageMemberDraft, settingsOpen: true })
                }
              />
            )}
          </StudioStageViewport>
          {stageTool && !recording && (
            <StudioShapeDrawing
              precision={stagePrecision}
              shape={stageTool}
              keyboardBounds={activeStageOutline?.bounds}
              submission={
                activeStageShapeDraft && {
                  bounds: activeStageShapeDraft.position,
                  saving: stageShapeSaving,
                  error: activeStageShapeDraft.saveError,
                  retry: () => saveStageShape(activeStageShapeDraft),
                }
              }
              onKeyboardBounds={(bounds) =>
                setStageKeyboardOutline({
                  tool: stageTool,
                  bounds,
                  target: activeStageOutline?.target ?? stageScoreTarget(),
                  documentSession,
                })
              }
              onDraw={(bounds, input) => drawStageMember(stageTool, bounds, input)}
              onCancel={chooseStageTool}
            />
          )}
        </ReactFlowProvider>
        {recording && (
          <div className="studio-stage-keyframe-recording">
            <span role="status">Recording position at frame {recording.sceneFrame}</span>
            <button
              type="button"
              className="studio-action-icon"
              aria-label="Finish recording position"
              title="Finish recording position"
              onClick={finishPositionRecording}
            >
              <Check size={16} aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
      <div
        className="studio-stage-tools studio-stage-draft-action-rail"
        ref={setStageDraftActionRail}
      />
      {stageOnly && exploring && (
        <div className="studio-stage-playback">
          {exploreTransport}
          {stageRunError && <span role="alert">{stageRunError}</span>}
        </div>
      )}
      {capture && graph.diagram.tags.includes('physics-example') && (
        <StudioPhysicsReadouts
          project={capture}
          live={stagePhysics}
          properties={previewPosition ? undefined : live?.behaviors?.instanceProperties}
        />
      )}
      {!exploring && stageTransport && (scoreAvailable || stageRunError) && (
        <div className="studio-stage-playback" role="group" aria-label="Stage playback">
          {scoreAvailable && (
            <>
              <button
                type="button"
                className="studio-action-icon"
                aria-label="Play Stage"
                title="Play Stage"
                disabled={
                  resetting || live?.status === 'running' || !!behaviorFault || pausedInDebugger
                }
                onClick={() => {
                  changeEditorPreview(undefined);
                  playStudio(undefined, undefined, true);
                }}
              >
                <Play size={16} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="studio-action-icon"
                aria-label="Pause Stage"
                title="Pause Stage"
                disabled={live?.status !== 'running'}
                onClick={() => runControl({ kind: 'studio-pause' })}
              >
                <Pause size={16} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="studio-action-icon"
                aria-label="Reset Stage"
                title="Reset Stage"
                disabled={!run}
                onClick={() => runControl({ kind: 'studio-reset' })}
              >
                <RotateCcw size={16} aria-hidden="true" />
              </button>
            </>
          )}
          {resetting && <span role="status">Resetting…</span>}
          {stageRunError && <span role="alert">{stageRunError}</span>}
        </div>
      )}
    </div>
  );

  const castPanel = (
    <StudioCastPanel
      canEditPanorama={editable && !run}
      graph={graph}
      runtimeSprites={livePlacements}
      project={project}
      documentSession={documentSession}
      compact={!!castHost && !fullscreen.mode && layout.panels.cast.placement === 'left'}
      selectedCastId={castId}
      cueNotice={cueNotice && cueNotice.id === castId ? cueNotice.text : undefined}
      stagePlacementToReveal={
        newStagePlacement?.documentSession === documentSession ? newStagePlacement : undefined
      }
      onSelect={(id) => {
        setCueNotice(undefined);
        setCastId(id);
      }}
      onVector={editable && !run ? editVector : undefined}
      onConvert={editable && !run ? (source) => void openBitmapConversion(source) : undefined}
      onBitmapPalette={
        editable && !run
          ? (member, colors) => {
              if (member.content.kind !== 'asset') return;
              setBitmapPalette({
                documentSession,
                version: graph.diagram.version,
                project,
                colors,
                name: member.name,
                target: {
                  kind: 'existing',
                  castId: member.id,
                  mapped: !!member.content.paletteIndices,
                },
              });
            }
          : undefined
      }
      onSavePalette={
        editable && !run
          ? (member, expected) =>
              workspace.saveStudioPalette({ diagramId, documentSession }, member, expected)
          : undefined
      }
      onEditFilmLoop={editable && !run && !filmEditPending ? editFilm : undefined}
      onDropFilmLoop={canEditMotion && !filmEditPending ? captureFilm : undefined}
      onRevealUsage={revealCastUsage}
      onImport={(file, media) => void importAsset(file, { media })}
      onSequence={editable && !run ? (source) => void openSequence(source) : undefined}
      onReplace={(id, file, media) => void importAsset(file, { replaceCastId: id, media })}
      assetSavePending={!!activeCastAsset}
      onPlace={(id) => startCastPlacement(id, { kind: 'untimed' }, 'cast')}
      spritePlacementPending={!!activeCastPlacement}
      chartPlacementNodes={chartPlacementNodes}
      onChartNodeChange={(id, nodeId) =>
        setCastChartTargets({
          session: documentSession,
          nodes: { ...chartPlacementNodes, [id]: nodeId },
        })
      }
      onPlaceAudio={editable ? placeAudio : undefined}
      audioPlacementPending={!!activeAudioPlacement}
      canDragAudio={canDropScoreAudio && !activeAudioPlacement}
      scorePlacement={
        editable && (sceneChannels.length > 0 || canAuthorStage)
          ? {
              sceneId: scene?.id,
              sceneName: scene?.name ?? 'New scene',
              frame: scorePlacementFrame,
              channels: sceneChannels,
              onPlace: (id, channelId) => {
                if (channelId)
                  placeInScore(id, { channelId, firstFrame: scorePlacementFrame }, true);
                else startCastPlacement(id, { kind: 'playhead', ...stageScoreTarget() }, 'cast');
              },
            }
          : undefined
      }
      onPaint={
        editable && !run
          ? (id) => {
              setPaintRequest({ documentSession, castId: id });
              revealPanel('paint');
            }
          : undefined
      }
      onEditContent={editable && !run ? editCastContent : undefined}
      onAddTracks={
        editable && !run
          ? (id, original, tracks) =>
              workspace.appendStudioVideoTracks(
                { diagramId, documentSession },
                id,
                original,
                tracks,
              )
          : undefined
      }
      onSaveMedia={
        editable && !run
          ? (id, original, content) =>
              workspace.saveStudioCastContent({ diagramId, documentSession }, id, original, content)
          : undefined
      }
      onOpenMemberScripts={editable ? openMemberScripts : undefined}
      onOpenBehavior={openCastBehavior}
      onEditScript={editable ? openCastScript : undefined}
      onNewMovieScript={
        editable && project
          ? () => {
              setSpriteScriptRequest(undefined);
              setCodeScope('movie');
              setBehaviorRequest({ kind: 'movie', editSource: true, documentSession });
              revealPanel('code');
            }
          : undefined
      }
      onRemoveBehavior={
        editable
          ? (review) => workspace.deleteStudioBehavior({ diagramId, documentSession }, review)
          : undefined
      }
      onOpenBehaviorLibrary={openBehaviorLibrary}
      onOpenCollections={editable ? () => setCastCollectionsOpen(true) : undefined}
      onAttachBehavior={
        editable && project
          ? (definitionId, scopes, acceptsAudio) => {
              const definition = behaviorDefinitions.find(({ id }) => id === definitionId);
              if (definition)
                setBehaviorAttachment({ documentSession, definition, scopes, acceptsAudio });
            }
          : undefined
      }
      onRename={(id, expectedName, name) =>
        workspace.saveStudioCastName({ diagramId, documentSession }, id, expectedName, name)
      }
      onDelete={(member) =>
        workspace.removeStudioCastMember({ diagramId, documentSession }, member)
      }
      busy={busy}
      error={error}
    />
  );

  const behaviorSpan = behaviorScope === 'span' ? selectedSpan : undefined;
  const spriteBehaviorTarget = behaviorSpan
    ? { spanId: behaviorSpan.id }
    : { spriteId: selected?.id ?? '' };
  const spriteBehaviorRequest = behaviorSpan
    ? behaviorRequest?.kind === 'span' && behaviorRequest.spanId === behaviorSpan.id
      ? behaviorRequest
      : undefined
    : behaviorRequest?.kind === 'sprite' && behaviorRequest.spriteId === selected?.id
      ? behaviorRequest
      : undefined;
  const spriteInspector =
    inspectedSprites.length > 1 ? (
      <StudioSpriteGroupInspector
        key={`${documentSession}:${inspectedSprites.map(({ id }) => id).join('/')}`}
        sprites={inspectedSprites}
        editable={editable}
        captured={!!run}
        onUpdate={(reviewed, changes) =>
          workspace.saveStudioSpriteGroupProperties(
            { diagramId, documentSession },
            reviewed,
            changes,
          )
        }
      />
    ) : selected && selectedMember && inspectedMember && project ? (
      <>
        {inspectedMember.content.kind === 'vector' && (
          <div className="studio-edit-cast-actions">
            <button
              type="button"
              className="studio-action-icon"
              aria-label="Edit vector shape in Cast"
              title="Edit vector shape in Cast"
              disabled={!editable || !!run || busy}
              onClick={() => editVector(inspectedMember.id, selected.id)}
            >
              <PenTool size={16} aria-hidden="true" />
            </button>
            <span>Vector shape · {inspectedMember.name}</span>
          </div>
        )}
        {inspectedMember.content.kind === 'filmLoop' && (
          <div className="studio-edit-cast-actions">
            <button
              type="button"
              className="studio-action-icon"
              title="Film Loop playback"
              aria-label="Film Loop playback"
              disabled={!editable || !!run || busy || filmEditPending}
              onClick={() => editFilm(inspectedMember.id, selected.id)}
            >
              <Settings2 size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="studio-action-icon"
              title="Edit Film Loop in Cast"
              aria-label="Edit Film Loop in Cast"
              disabled={!editable || !!run || busy || filmEditPending}
              onClick={() => editFilm(inspectedMember.id)}
            >
              <Film size={16} aria-hidden="true" />
            </button>
            <span>Film Loop · {inspectedMember.content.source.scene.frameCount} frames</span>
          </div>
        )}
        {inspectedMember.content.kind === 'asset' && (
          <div className="studio-edit-cast-actions">
            <button
              type="button"
              className="studio-action-icon"
              aria-label="Edit Cast registration point"
              title="Edit Cast registration point"
              disabled={!editable || !!run}
              onClick={() => editCastContent(inspectedMember.id)}
            >
              <Crosshair size={16} aria-hidden="true" />
            </button>
            {frameMember && (
              <>
                <button
                  type="button"
                  className="studio-action-icon"
                  aria-label="Edit current frame in Paint"
                  title="Edit current frame in Paint"
                  disabled={!editable || !!run || busy}
                  onClick={() => {
                    setCastId(frameMember.id);
                    setPaintRequest({ documentSession, castId: frameMember.id });
                    revealPanel('paint');
                  }}
                >
                  <Brush size={16} aria-hidden="true" />
                </button>
                <span>Frame · {frameMember.name}</span>
              </>
            )}
          </div>
        )}
        {isEditableStudioCastContent(inspectedMember.content) && (
          <div className="studio-edit-cast-actions">
            <button
              type="button"
              className="studio-action-icon"
              aria-label="Edit Cast content"
              title="Edit Cast content"
              disabled={!editable || !!run}
              onClick={() => editCastContent(inspectedMember.id)}
            >
              <Pencil size={16} aria-hidden="true" />
            </button>
            {frameMember && <span>Frame · {frameMember.name}</span>}
          </div>
        )}
        <StudioSpriteInspector
          key={`${documentSession}:${selected.id}`}
          sprite={selected}
          member={selectedMember}
          imageAsset={
            selectedAssetId ? project.assets.find(({ id }) => id === selectedAssetId) : undefined
          }
          sequenceInfo={sequenceInfo}
          project={project}
          onPaintMask={
            editable && !run && !busy
              ? (id) => {
                  setCastId(id);
                  setPaintRequest({ documentSession, castId: id });
                  revealPanel('paint');
                }
              : undefined
          }
          alternateCastMembers={alternateCastMembers}
          disabled={!editable}
          spanPlayback={
            scene &&
            selectedSpan &&
            sceneChannels.some(({ id }) => id === selectedSpan.channelId) && (
              <section>
                <h3>Score playback</h3>
                <StudioSpanMoveable
                  key={selectedSpan.id}
                  inspector
                  sceneId={scene.id}
                  span={selectedSpan}
                  disabled={!editable}
                  onEditSpans={(change) =>
                    workspace.editStudioScoreSpans({ diagramId, documentSession }, change)
                  }
                />
                {run && <p>Changes apply to the next run.</p>}
              </section>
            )
          }
          renderedProperties={renderedProperties ?? null}
          propertyBindings={
            (selectedBindings.length > 0 || bindingSources.length > 0 || pendingBindingEdits) && (
              <>
                <StudioPropertyBindings
                  spriteId={selected.id}
                  bindings={selectedBindings}
                  sources={bindingSources}
                  readbacks={savedBindingReadbacks}
                  snapshotAvailable={!!live}
                  allowedTargets={allowedBindingTargets}
                  disabled={!editable}
                  onEdit={(change) =>
                    trackPlaybackAuthoringWrite(
                      workspace.editStudioPropertyBinding({ diagramId, documentSession }, change),
                    )
                  }
                />
                {pendingBindingEdits && (
                  <p role="status">Saved binding changes apply to the next run.</p>
                )}
              </>
            )
          }
          node={graph.nodes.find(({ id }) => id === selected.nodeId)}
          chartNodes={graph.nodes}
          instances={project?.behaviorInstances?.filter(({ definitionId }) =>
            legacyBehaviorIds.has(definitionId),
          )}
          definitions={behaviorDefinitions}
          stageLayers={
            <StageLayerOrder
              index={selectedSpriteIndex}
              count={project.sprites.length}
              editable={editable}
              captured={capture !== project}
              scoreDriven={stageLayerOrder === 'score' && selectedSpans.length > 0}
              saving={stageLayerSaving}
              onReorder={(order) => reorderStageSprite(selected.id, order)}
            />
          }
          behaviorEditor={
            <>
              {selectedSpan && (
                <div className="studio-behavior-actions" role="group" aria-label="Behavior scope">
                  <button
                    type="button"
                    aria-pressed={!behaviorSpan}
                    onClick={() => setBehaviorScope('sprite')}
                  >
                    Sprite-wide
                  </button>
                  <button
                    type="button"
                    aria-pressed={!!behaviorSpan}
                    onClick={() => setBehaviorScope('span')}
                  >
                    Selected span
                  </button>
                </div>
              )}
              <StudioBehaviorEditor
                key={`${documentSession}:${behaviorSpan?.id ?? selected.id}`}
                graph={graph}
                scope="sprite"
                spanScope={!!behaviorSpan}
                targetLabel={
                  behaviorSpan
                    ? `${selected.name} · frames ${behaviorSpan.firstFrame} through ${behaviorSpan.endFrame - 1}`
                    : selected.name
                }
                selectionRequest={spriteBehaviorRequest}
                focusRequest={
                  spriteScriptRequest?.documentSession === documentSession &&
                  spriteScriptRequest.spriteId === selected.id &&
                  spriteScriptRequest.spanId === behaviorSpan?.id
                    ? spriteScriptRequest
                    : undefined
                }
                bindings={
                  project?.behaviorInstances?.filter(
                    ({ spriteId, spanId, definitionId }) =>
                      spriteId === selected.id &&
                      spanId === behaviorSpan?.id &&
                      !legacyBehaviorIds.has(definitionId),
                  ) ?? []
                }
                activationPreset={{ markers: project.markers ?? [] }}
                disabled={!editable}
                onSaveDefinition={(definition, scope, original) =>
                  workspace.saveStudioBehaviorSource(
                    { diagramId, documentSession },
                    'Save Studio Behavior source',
                    { definition, scope, original },
                  )
                }
                onSaveAndAttach={(definition) =>
                  workspace.saveStudioBehaviorSource(
                    { diagramId, documentSession },
                    behaviorSpan
                      ? 'Save and attach span Behavior'
                      : 'Save and attach sprite Behavior',
                    { definition, scope: 'sprite', target: spriteBehaviorTarget },
                  )
                }
                onEditBinding={(change) =>
                  workspace.editStudioBehaviorBinding(
                    { diagramId, documentSession },
                    spriteBehaviorTarget,
                    change,
                  )
                }
              />
            </>
          }
          onUpdate={(property, value, original) =>
            changeSpriteProperty(selected, property, value, original)
          }
          onRevealNode={revealChartNode}
          onRemove={
            editable
              ? () => requestRemoval({ kind: 'sprite', id: selected.id, origin: 'inspector' })
              : undefined
          }
          onAddToScore={
            (selectedSpans.length ? scoreVisible : canAuthorStage) ||
            (spriteSchedulePending && activeSpriteSchedule?.spriteId === selected.id)
              ? () => scheduleSprite(selected, selectedSpans.length > 0)
              : undefined
          }
          scorePlacementPending={spriteSchedulePending}
        />
        {renderPhysicsInspector({
          body: selectedBody,
          sprite: selected,
          shape: studioSpritePhysicsShape(selectedMember.content),
        })}
        {project && selectedSpan && (
          <StudioKeyframesPanel
            key={documentSession}
            project={project}
            spanId={selectedSpan.id}
            position={livePosition}
            onEditKeyframe={editKeyframe}
          />
        )}
      </>
    ) : (
      <p className="studio-empty-panel">Select a sprite on Stage or in Score.</p>
    );

  const chartInspectorAvailable = !!(chartProperties || selectedChartNode);
  const castImage =
    selectedCastMember?.content.kind === 'asset' ? selectedCastMember.content : undefined;
  const castImageAsset = castImage && project?.assets.find(({ id }) => id === castImage.assetId);
  const editableCastMember =
    selectedCastMember &&
    (isEditableStudioCastContent(selectedCastMember.content) || castImageAsset)
      ? selectedCastMember
      : undefined;
  const playbackOverrides = useMemo(
    () =>
      project && editableCastMember?.content.kind === 'text'
        ? stableJson(studioFieldOverrides(project.sprites, editableCastMember.id))
        : undefined,
    [editableCastMember, project],
  );
  const target =
    (inspectorTarget === 'chart' && !chartInspectorAvailable) ||
    (inspectorTarget === 'cast' && !editableCastMember) ||
    (inspectorTarget === 'explore' && !exploring)
      ? 'sprite'
      : inspectorTarget;
  const exploreStatus = pausedInDebugger
    ? 'Paused in Debug'
    : behaviorFault
      ? 'Paused on Behavior fault'
      : live?.preview
        ? 'Play to return from the Score preview.'
        : exploreRunEnded
          ? 'Reset to start from the captured settings.'
          : Object.keys(live?.explore?.pendingValues ?? {}).length
            ? 'Applying change'
            : exploreRunning
              ? 'Playing'
              : live
                ? 'Paused'
                : 'Ready to explore';
  const changes = live?.explore?.changes.slice(-12).reverse();
  const explainInspector = useMemo(
    () => (
      <StudioExplainPanel
        key={documentSession}
        graph={graph}
        steps={project?.explainSteps ?? []}
        markers={project?.markers}
        scenes={project?.scenes}
        exploreControls={project?.exploreControls}
        physicsScenarios={project?.physics ? (project.physicsScenarios ?? []) : undefined}
        selection={{ nodeIds: selectedNodes, edgeIds: selectedEdges }}
        getView={capturePresentationView}
        disabled={!editable || explainAudience}
        onEdit={(change) =>
          trackPlaybackAuthoringWrite(
            workspace.editStudioExplainStep({ diagramId, documentSession }, change),
          )
        }
        onPreview={(id) => void presentation.open('explain', id)}
      />
    ),
    [
      diagramId,
      documentSession,
      editable,
      explainAudience,
      graph,
      project,
      selectedEdges,
      selectedNodes,
    ],
  );
  const inspector = (
    <>
      <div className="studio-inspector-targets" role="group" aria-label="Inspector target">
        {chartInspectorAvailable && (
          <button
            type="button"
            aria-pressed={target === 'chart'}
            onClick={() => setInspectorTarget('chart')}
          >
            Diagram
          </button>
        )}
        <button
          ref={spriteTab}
          type="button"
          aria-pressed={target === 'sprite'}
          onClick={() => setInspectorTarget('sprite')}
        >
          Sprite
        </button>
        <button
          type="button"
          aria-pressed={target === 'stage'}
          onClick={() => setInspectorTarget('stage')}
        >
          Stage
        </button>
        {project && (
          <button
            ref={physicsTab}
            type="button"
            aria-pressed={target === 'physics'}
            onClick={() => setInspectorTarget('physics')}
          >
            Physics world
          </button>
        )}
        {editableCastMember && (
          <button
            type="button"
            aria-pressed={target === 'cast'}
            onClick={() => setInspectorTarget('cast')}
          >
            Cast
          </button>
        )}
        {exploring && (
          <button
            type="button"
            aria-pressed={target === 'explore'}
            onClick={() => setInspectorTarget('explore')}
          >
            Explore controls
          </button>
        )}
      </div>
      {chartInspectorAvailable && (
        <div hidden={target !== 'chart'}>
          {selectedChartNode && (
            <StudioChartInteractions
              key={`${documentSession}:${selectedChartNode.id}`}
              node={selectedChartNode}
              project={project}
              markerPlacement={scene && { scene, frame: scorePlacementFrame }}
              disabled={!editable}
              onEdit={(change) =>
                trackPlaybackAuthoringWrite(
                  workspace.editStudioChartInteraction(
                    { diagramId, documentSession },
                    selectedChartNode.id,
                    change,
                  ),
                )
              }
            />
          )}
          {chartProperties}
        </div>
      )}
      <div hidden={target !== 'sprite'}>
        <Suspense fallback={<p role="status">Loading sprite properties…</p>}>
          {spriteInspector}
        </Suspense>
      </div>
      {project && target === 'physics' && (
        <section className="studio-physics-catalog" aria-label="Physics world">
          <div className="studio-physics-catalog-header">
            {inspectedPhysicsBody ? (
              <label className="studio-physics-choice">
                Physics body
                <select
                  ref={physicsBodyPicker}
                  value={inspectedPhysicsBody.id}
                  onChange={(event) => {
                    const id = event.currentTarget.value;
                    setPhysicsBodyId(id);
                    setPhysicsError('');
                    setVisibleCollider((before) => (before ? id : undefined));
                  }}
                >
                  {savedBodies?.map((body) => (
                    <option key={body.id} value={body.id}>
                      {physicsBodyLabel(project.sprites, body)}
                    </option>
                  ))}
                  {capturedPhysicsProject && capturedOnlyBodies.length > 0 && (
                    <optgroup label="Current run only">
                      {capturedOnlyBodies.map((body) => (
                        <option key={body.id} value={body.id}>
                          {physicsBodyLabel(capturedPhysicsProject.sprites, body)}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
              </label>
            ) : (
              <p className="studio-physics-help">No saved physics bodies.</p>
            )}
            {run && <p className="studio-physics-help">Saved changes apply to the next run.</p>}
            {physicsError && (
              <p className="studio-physics-error" role="alert">
                {physicsError}
              </p>
            )}
          </div>
          <StudioPhysicsScenariosPanel
            key={documentSession}
            project={project}
            editable={editable}
            picker={physicsScenarioPicker}
            formatBodyLabel={(project, body) => physicsBodyLabel(project.sprites, body)}
            onSave={savePhysics}
            onRemove={(id) => requestRemoval({ kind: 'physics-scenario', id, origin: 'physics' })}
          />
          {renderPhysicsInspector({
            body: savedBodies?.find(({ id }) => id === inspectedPhysicsBody?.id),
            bodyId: inspectedPhysicsBody?.id,
          })}
        </section>
      )}
      {editableCastMember && project && (
        <div hidden={target !== 'cast'}>
          {castImage && castImageAsset ? (
            <StudioPointEditor
              key={`${documentSession}:${editableCastMember.id}`}
              name={editableCastMember.name}
              asset={castImageAsset}
              value={castImage.regPoint}
              disabled={!editable || !!run}
              onSave={(point) =>
                trackPlaybackAuthoringWrite(
                  workspace.saveStudioCastContent(
                    { diagramId, documentSession },
                    editableCastMember.id,
                    castImage,
                    point
                      ? { ...castImage, regPoint: point }
                      : { kind: 'asset', assetId: castImage.assetId },
                  ),
                )
              }
            />
          ) : (
            <Suspense fallback={<p role="status">Loading Cast editor…</p>}>
              <StudioCastContentEditor
                key={`${documentSession}:${editableCastMember.id}`}
                member={editableCastMember}
                playbackOverrides={playbackOverrides}
                markers={project.markers}
                scenes={project.scenes}
                disabled={!editable || !!run}
                onSave={(content) =>
                  trackPlaybackAuthoringWrite(
                    workspace.saveStudioCastContent(
                      { diagramId, documentSession },
                      editableCastMember.id,
                      editableCastMember.content,
                      content,
                      playbackOverrides,
                    ),
                  )
                }
              />
            </Suspense>
          )}
        </div>
      )}
      <div hidden={target !== 'stage'}>
        <section className="studio-stage-frame-panel" aria-label="Stage layers">
          <Field title="Stage layer order mode">
            <select
              value={stageLayerOrder}
              disabled={!editable}
              aria-disabled={stageLayerSaving || undefined}
              onChange={(event) => {
                const order = event.currentTarget.value === 'score' ? 'score' : 'sprite';
                void saveStageLayer({
                  documentSession,
                  change: { kind: 'mode', previous: stageLayerOrder, order },
                });
              }}
            >
              <option value="score">Score channels</option>
              <option value="sprite">Saved sprite order</option>
            </select>
          </Field>
          {stageLayerOrder === 'score' && <p>Lower Score rows appear in front.</p>}
          {capture && getStudioStageLayerOrder(capture) !== stageLayerOrder && (
            <p role="status">Saved order mode applies to the next run.</p>
          )}
        </section>
        <StudioStageFramePanel
          key={documentSession}
          frame={project?.stageFrame}
          disabled={!editable || !!run}
          onSave={async (expected, next) => {
            const preview = previewRevision.current;
            await workspace.saveStudioStageFrame({ diagramId, documentSession }, expected, next);
            if (
              !next &&
              preview === previewRevision.current &&
              useEditor.getState().documentSession === documentSession
            )
              chooseStagePreview(false);
          }}
        />
      </div>
      <div hidden={target !== 'explain'}>{explainInspector}</div>
      {target === 'explore' && (
        <div className="studio-explore-panel">
          {exploreTransport}
          {exploreModel?.description && (
            <details className="studio-explore-disclosure">
              <summary>Model assumptions</summary>
              <p>{exploreModel.description}</p>
            </details>
          )}
          <StudioExploreControls
            key={`${documentSession}:${run?.id ?? 'draft'}`}
            resetRevision={run?.resetRevision}
            controls={exploreControls}
            values={live?.explore?.values}
            status={!resetting && exploreControls.length ? exploreStatus : undefined}
            error={stageRunError}
            disabled={exploreRunBlocked || !!live?.preview || creatingExploreExample}
            onChange={(controlId, value) =>
              updateExplore({
                kind: 'studio-input',
                intent: { kind: 'explore-set', controlId, value },
              })
            }
          />
          {changes && changes.length > 0 && (
            <details className="studio-explore-disclosure">
              <summary>Recent Explore changes</summary>
              <ol>
                {changes.map(({ tick, sequence, controlId, value, source }) => {
                  const control = exploreControls.find(({ id }) => id === controlId);
                  if (!control) return null;
                  return (
                    <li key={sequence}>
                      {control.label}: {formatStudioExploreValue(control, value)} ·{' '}
                      {(tick / studioScoreTicksPerSecond).toFixed(3)} s ·{' '}
                      {source === 'behavior' ? 'Behavior' : 'Viewer'}
                    </li>
                  );
                })}
              </ol>
            </details>
          )}
          <details className="studio-explore-disclosure">
            <summary>Edit Explore controls</summary>
            {run && <p>Stop Explore to edit the saved controls.</p>}
            <StudioExploreEditor
              key={documentSession}
              graph={graph}
              controls={project?.exploreControls ?? []}
              disabled={!editable || !!run || creatingExploreExample}
              onEdit={(change) =>
                trackPlaybackAuthoringWrite(
                  workspace.editStudioExploreControl({ diagramId, documentSession }, change),
                )
              }
            />
          </details>
          <div className="studio-explore-actions">
            <button
              type="button"
              disabled={creatingExploreExample}
              onClick={() => void openExploreExample('redundancy')}
            >
              Open redundancy example
            </button>
            <button
              type="button"
              disabled={creatingExploreExample}
              onClick={() => void openExploreExample('queue')}
            >
              Open queue example
            </button>
          </div>
        </div>
      )}
    </>
  );

  const scoreScenarios = (run?.model ?? graph.simulation)?.scenarios ?? [];
  const scoreScenarioId = (run ? run.options.scenarioId : requestedScenarioId) ?? '';
  const scorePhysicsScenarios = (run?.project ?? project)?.physicsScenarios ?? [];
  const scorePhysicsScenarioId = run?.physicsScenarioId ?? (run ? '' : requestedPhysicsScenarioId);
  const editScoreEntry = editable
    ? (change: StudioScoreEntryChange) =>
        trackPlaybackAuthoringWrite(
          workspace.editStudioScoreEntry({ diagramId, documentSession }, change),
        )
    : undefined;
  const scoreControlProject = scene ? project : run?.project;
  const scoreControlScene =
    scene ??
    run?.project.scenes.find(({ id }) => id === live?.score.position.sceneId) ??
    run?.project.scenes[0];
  const renderControls = (surface?: 'panel' | 'stage') =>
    scoreControlProject && scoreControlScene ? (
      <StudioScoreControls
        key={`controls:${documentSession}`}
        control={
          surface && {
            surface,
            rate: monitorRate,
            onRateChange: setMonitorRate,
            onLoopScene:
              editable && scene
                ? (range) => {
                    const intent = { kind: 'loop-range' as const, ...range };
                    if (live?.score.started && !previewPosition) {
                      runControl({ kind: 'studio-input', intent });
                      return;
                    }
                    void playStudio(undefined, intent, true).catch((cause) => {
                      if (isPlaybackDocumentCurrent())
                        setRunError(cause instanceof Error ? cause.message : String(cause));
                    });
                  }
                : undefined,
          }
        }
        markerChoice={markerChoice}
        onMarkerChoice={setMarkerChoice}
        project={scoreControlProject}
        scriptChannels={
          <>
            {!!puppetChannels?.length && (
              <PuppetChannels channels={puppetChannels} project={capture ?? scoreControlProject} />
            )}
            {livePlacements && (
              <RuntimeChannels
                sprites={livePlacements}
                project={capture ?? scoreControlProject}
                bitmaps={liveBitmaps}
              />
            )}
          </>
        }
        sceneId={scoreControlScene.id}
        playbackOnly={!scene}
        snapshot={live?.score}
        capture={
          run && {
            id: run.id,
            resetRevision: run.resetRevision,
            start: run.opening.start,
            project: run.project,
          }
        }
        modelTick={live?.tick}
        pendingInputs={live?.pendingInputs}
        status={live?.status}
        scenario={
          scoreScenarios.length
            ? {
                id: scoreScenarios.some(({ id }) => id === scoreScenarioId) ? scoreScenarioId : '',
                choices: scoreScenarios,
                locked: !!run,
                select: setRequestedScenarioId,
              }
            : undefined
        }
        physicsScenario={
          scorePhysicsScenarios.length || scoreControlProject.physicsScenarios?.length
            ? {
                id: scorePhysicsScenarios.some(({ id }) => id === scorePhysicsScenarioId)
                  ? scorePhysicsScenarioId
                  : '',
                choices: scorePhysicsScenarios,
                locked: !!run,
                select: setRequestedPhysicsScenarioId,
              }
            : undefined
        }
        running={live?.status === 'running'}
        resetting={resetting}
        pausedOnBehaviorFault={!!behaviorFault}
        pausedInDebugger={pausedInDebugger}
        preview={previewPosition}
        error={
          (!chartPreview && !stagePreview && runError) ||
          (behaviorFault ? undefined : run?.error || live?.message)
        }
        onPlay={(markerId) => {
          if (scene) {
            void playStudio(markerId);
            return;
          }
          const current = simulationService.studioView(diagramId);
          if (current?.state?.status === 'completed' && !current.error) void playStudio();
          else runControl({ kind: 'studio-play' });
        }}
        onPause={() => runControl({ kind: 'studio-pause' })}
        onReset={() => runControl({ kind: 'studio-reset' })}
        onReplay={run ? toggleReplay : undefined}
        replaying={replaying}
        lastReplay={run?.lastReplay}
        onStop={run ? stopRun : undefined}
        onIntent={(intent) => runControl({ kind: 'studio-input', intent })}
        onPreview={surface ? (position) => previewScore(position, 'edit') : previewScore}
        onLeavePreview={() => {
          if (run) {
            scorePreviewRevision.current++;
            runControl({ kind: 'studio-leave-preview' });
          } else changeEditorPreview(undefined);
        }}
        onStartFromPreview={
          scene && (!run || (live && live.status !== 'running' && !run.error && !replaying))
            ? openPreviewStart
            : undefined
        }
        onEditScoreEntry={scene ? editScoreEntry : undefined}
      />
    ) : undefined;
  const scoreControls = renderControls();
  // Keep the model editor, trace and live announcements in a single panel.
  const monitorWindow: ScoreWindowId =
    scene && !layout.panels.score.open && layout.panels.score2.open ? 'score2' : 'score';
  const renderScore = (windowId: ScoreWindowId) =>
    project && scene ? (
      <div
        {...scoreWindows.bind(windowId)}
        className="studio-score-workspace"
        role="region"
        data-score-window={windowId}
        aria-label={windowId === 'score' ? 'Score editing' : 'Score 2 editing'}
        tabIndex={-1}
      >
        <div className="studio-score-setup">
          {scoreControls}
          <StudioScenePicker
            key={`scene:${documentSession}`}
            project={project}
            scene={scene}
            editingSceneId={editingScene?.id}
            onSelect={chooseScoreScene}
            onEdit={editScoreScene}
            getRemovalBlocker={sceneRemovalBlocker}
          />
        </div>
        {scoreEditError && (
          <p className="notice" role="alert">
            {scoreEditError}
          </p>
        )}
        {activeScoreSequence?.error && (
          <div className="notice studio-score-sequence-notice">
            <span role="alert">
              {activeScoreSequence.kind === 'paste' &&
                `Paste at frame ${activeScoreSequence.target.frame}. `}
              {activeScoreSequence.error}
            </span>
            <button type="button" onClick={() => void saveScoreSequence(activeScoreSequence)}>
              {activeScoreSequence.kind === 'paste'
                ? 'Retry sprite paste'
                : 'Retry sequence reversal'}
            </button>
            <button
              type="button"
              className="studio-action-icon"
              aria-label="Discard Score sequence edit"
              title="Discard Score sequence edit"
              onClick={() => {
                setScoreSequenceDraft(undefined);
                scoreRegion().current?.focus({ preventScroll: true });
              }}
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
        )}
        <p
          className={scoreActionStatus?.needsReview ? 'notice' : 'studio-score-action-status'}
          role={monitorWindow === windowId ? 'status' : undefined}
        >
          {scoreActionStatus?.text}
        </p>
        <StudioScore
          windowId={windowId}
          windowDrag={scoreWindows.drag}
          rowSelection={{
            channelId: scoreChannelChoice,
            audioId: scoreAudioId,
            setAudioId: setScoreAudioId,
          }}
          project={project}
          diagramId={diagramId}
          documentSession={documentSession}
          sceneId={scene.id}
          castUsage={panelRequest?.id === windowId ? panelRequest.scoreUsage : undefined}
          stagePlacementToReveal={
            newStagePlacement?.documentSession === documentSession &&
            newStagePlacement.revealWindow === windowId &&
            newStagePlacement.spanId === selection.spanId
              ? newStagePlacement.spanId
              : undefined
          }
          frameClipboard={frameClipboard?.info}
          onEditFrames={editable ? editFrames : undefined}
          loopRange={live?.score.loopRange}
          onLoopFrames={
            editable && !resetting && !behaviorFault && !pausedInDebugger && !replaying
              ? (range) => playStudio(undefined, { kind: 'loop-range', ...range }, true)
              : undefined
          }
          spriteClipboardAvailable={!!scoreClipboard}
          scoreSequenceSaving={!!activeScoreSequence && !activeScoreSequence.error}
          onCopySprites={editable ? copyScoreSprites : undefined}
          onPasteSprites={editable ? pasteScoreSprites : undefined}
          onReverseSequence={editable ? reverseScoreSequence : undefined}
          onFilmLoop={canEditMotion && !filmEditPending ? captureFilm : undefined}
          onSpaceToTime={canCombinePoses ? openSpaceToTime : undefined}
          onRecordMotion={canEditMotion ? openMotionRecording : undefined}
          onTweenPosition={canEditMotion ? openPositionTween : undefined}
          onSelectChannel={chooseScoreChannel}
          onOpenSpanScript={
            editable ? (span) => openSpriteScripts(span.spriteId, span.id) : undefined
          }
          onDropBehavior={editable ? attachDroppedBehavior : undefined}
          playheadFrame={
            live?.score.position.sceneId === scene.id ? live.score.position.frame : undefined
          }
          previewFrame={previewPosition?.sceneId === scene.id ? previewPosition.frame : undefined}
          onPreviewFrame={(frame) => previewScore({ sceneId: scene.id, frame }, 'edit')}
          onEditScoreEntry={editScoreEntry}
          onSelectFrameBehavior={(frame, action) => {
            const bindings =
              project.frameBehaviors?.filter(
                (binding) => binding.sceneId === scene.id && binding.frame === frame,
              ) ?? [];
            const definitionId = bindings.length === 1 ? bindings[0].definitionId : undefined;
            setCodeScope('frame');
            setCodeSceneId(scene.id);
            setCodeFrame(String(frame));
            setBehaviorRequest((previous) => {
              if (action === 'edit-source' && editable && bindings.length <= 1)
                return {
                  kind: 'frame',
                  sceneId: scene.id,
                  frame,
                  definitionId,
                  editSource: true,
                  documentSession,
                };
              if (
                previous?.kind === 'frame' &&
                previous.documentSession === documentSession &&
                previous.sceneId === scene.id &&
                previous.frame === frame &&
                previous.definitionId === definitionId
              )
                return previous;
              return definitionId
                ? { kind: 'frame', sceneId: scene.id, frame, definitionId, documentSession }
                : undefined;
            });
            revealPanel('code');
          }}
          selectedSpriteId={selection.spriteId}
          selectedSpanId={selection.spanId}
          spanSelection={activeScoreSelection}
          onSpanSelectionChange={chooseScoreSpanGroup}
          keyframeSelection={scoreKeyframeSelection}
          onKeyframeSelectionChange={setScoreKeyframeSelection}
          onEditKeyframe={
            editable
              ? (spanId, property, keyframeId, sceneFrame) => {
                  const span = project.spans.find(({ id }) => id === spanId);
                  if (!span) return;
                  setKeyframeEditor({
                    origin: 'score',
                    spanId,
                    property,
                    keyframeId,
                    sceneId: scene.id,
                    sceneFrame: sceneFrame ?? span.firstFrame,
                    documentSession,
                  });
                }
              : undefined
          }
          onMoveKeyframe={editable ? retimeScoreKeyframe : undefined}
          hiddenChannelIds={sceneChannelView?.hiddenChannelIds}
          soloChannelId={sceneChannelView?.soloChannelId}
          onToggleChannelHidden={(channelId) => toggleScoreChannel(channelId, 'hide')}
          onToggleChannelSolo={(channelId) => toggleScoreChannel(channelId, 'solo')}
          onSelect={chooseSprite}
          onEditChannel={
            editable
              ? (change) => {
                  setScoreEditError('');
                  return workspace.editStudioScoreChannel({ diagramId, documentSession }, change);
                }
              : undefined
          }
          onEditSpans={
            editable
              ? (change) => workspace.editStudioScoreSpans({ diagramId, documentSession }, change)
              : undefined
          }
          onRemoveSpan={
            editable ? (id) => requestRemoval({ kind: 'span', id, origin: 'score' }) : undefined
          }
          onDeletePlacement={
            editable
              ? (span) => {
                  const hasOtherPlacement = project?.spans.some(
                    ({ id, spriteId }) => id !== span.id && spriteId === span.spriteId,
                  );
                  requestRemoval(
                    hasOtherPlacement
                      ? { kind: 'span', id: span.id, origin: 'score' }
                      : { kind: 'sprite', id: span.spriteId, origin: 'score' },
                  );
                }
              : undefined
          }
          onRemoveChannel={
            editable ? (id) => requestRemoval({ kind: 'channel', id, origin: 'score' }) : undefined
          }
          effectsLanesHidden={hiddenEffects[windowId]}
          onSetEffectsLanesHidden={(hidden) => {
            void workspace
              .setPreference(scoreEffectsLanesPreference[windowId], hidden)
              .then(() => setHiddenEffects((previous) => ({ ...previous, [windowId]: hidden })))
              .catch(() => undefined);
          }}
          placementPreferences={
            editable
              ? {
                  stillDurationFrames,
                  loading: stillDurationPreference === undefined,
                  unavailable: stillDurationPreference === 'unavailable',
                  async save(frames) {
                    await workspace.setPreference(
                      studioStillSpanDurationPreference,
                      frames ?? null,
                    );
                    setStillDurationPreference(frames ?? null);
                  },
                }
              : undefined
          }
          onDropCast={placeInScore}
          onDropAudio={canDropScoreAudio && !hiddenEffects[windowId] ? placeAudio : undefined}
        />
        {windowId === monitorWindow && graph.simulation && (
          <div className="studio-queue-controls">
            <label>
              Rush above
              <input
                type="number"
                min={1}
                value={signals.upper}
                disabled={!!run && live?.status !== 'completed'}
                onChange={(event) => setSignals({ ...signals, upper: event.currentTarget.value })}
              />
            </label>
            <label>
              Normal below
              <input
                type="number"
                min={1}
                value={signals.lower}
                disabled={!!run && live?.status !== 'completed'}
                onChange={(event) => setSignals({ ...signals, lower: event.currentTarget.value })}
              />
            </label>
            {live && (
              <output aria-label="Studio queue length">{live.model.metrics.queue.current}</output>
            )}
          </div>
        )}
        {windowId === monitorWindow && graph.simulation && (
          <StudioModelBehaviors
            graph={graph}
            enabled={runModelBehaviors}
            selectionRequest={behaviorRequest?.kind === 'model' ? behaviorRequest : undefined}
            reserveNode={reserveNode}
            state={live?.model}
            locked={!!run && live?.status !== 'completed' && live?.status !== 'failed'}
            onEnable={setRunModelBehaviors}
            onReserveNode={setReserveNode}
          />
        )}

        {windowId === monitorWindow && run && live?.behaviors && (
          <StudioBehaviorTrace rows={live.behaviors.trace} project={run.project} />
        )}
        {windowId === monitorWindow && live?.physics && (
          <details className="studio-behavior-trace">
            <summary>Physics contacts ({live.physics.contacts.length})</summary>
            <ol aria-label="Physics contacts">
              {live.physics.contacts
                .slice(-40)
                .map(
                  ({
                    tick,
                    id,
                    kind,
                    bodyAId,
                    bodyBId,
                    colliderAId,
                    colliderBId,
                    normalImpulseNs,
                  }) => (
                    <li key={`${tick}:${id}:${kind}`}>
                      Contact {kind} at tick {tick}
                      <small>
                        {bodyAId} ({colliderAId}) · {bodyBId} ({colliderBId})
                        {normalImpulseNs === undefined
                          ? ''
                          : ` · ${normalImpulseNs.toFixed(3)} N·s`}
                      </small>
                    </li>
                  ),
                )}
            </ol>
          </details>
        )}
      </div>
    ) : (
      <div className="studio-score-workspace" {...scoreWindows.bind(windowId)} tabIndex={-1}>
        {run && (
          <div role="group" aria-label="Current Studio run">
            <div className="studio-queue-controls">
              <p>The current run uses the scenes that were saved when it started.</p>
              {!scoreControls && (
                <button
                  type="button"
                  className="studio-action-icon"
                  aria-label="Stop run"
                  title="Stop run"
                  onClick={stopRun}
                >
                  <Square size={16} aria-hidden="true" />
                </button>
              )}
            </div>
            {scoreControls}
          </div>
        )}
        <StudioScoreCreation key={documentSession} onEdit={editScoreScene} />
      </div>
    );

  const code = project ? (
    <div className="studio-frame-code">
      <div className="studio-queue-controls">
        <label>
          Code scope
          <select
            value={codeScope}
            onChange={(event) => {
              setBehaviorRequest(undefined);
              if (event.currentTarget.value === 'cast') setCodeCastId(castId);
              setCodeScope(event.currentTarget.value as typeof codeScope);
            }}
          >
            {(['frame', 'scene', 'movie', 'cast'] as const).map((value) => (
              <option key={value} value={value}>
                {studioScopeLabels[value]}
              </option>
            ))}
          </select>
        </label>
        {codeScope === 'cast' && codeMember && (
          <label>
            Cast member for code
            <select
              value={codeMember.id}
              onChange={(event) => {
                setBehaviorRequest(undefined);
                setCodeCastId(event.currentTarget.value);
                setCastId(event.currentTarget.value);
              }}
            >
              {codeMembers.map(({ id, label }) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        )}
        {codeUsesScene && codeScene && project.scenes.length > 1 && (
          <label>
            Scene for code
            <select
              value={codeScene.id}
              onChange={(event) => {
                setCodeSceneId(event.currentTarget.value);
                setCodeFrame('0');
              }}
            >
              {project.scenes.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        )}
        {codeScope === 'frame' && codeScene && (
          <label>
            Frame for code
            <input
              type="number"
              min={0}
              max={codeScene.frameCount - 1}
              value={codeFrame}
              onChange={(event) => setCodeFrame(event.currentTarget.value)}
            />
          </label>
        )}
        {livePosition && codeUsesScene && (
          <button
            type="button"
            className="studio-action-icon"
            aria-label="Use playhead"
            title="Use playhead"
            onClick={() => {
              setCodeSceneId(livePosition.sceneId);
              setCodeFrame(String(livePosition.frame));
            }}
          >
            <LocateFixed size={16} aria-hidden="true" />
          </button>
        )}
      </div>
      {codeScope === 'cast' && !codeMember && (
        <p className="studio-empty-panel">Add a member to Cast to write a Cast Behavior.</p>
      )}
      {codeUsesScene && !codeScene && (
        <p className="studio-empty-panel">Create a scene in Score to write {codeScope} code.</p>
      )}
      {codeTarget && codeTargetLabel && (
        <StudioBehaviorEditor
          key={`${documentSession}:${codeTargetKey}`}
          graph={graph}
          scope={codeScope}
          audioCast={codeScope === 'cast' && codeMember?.audio}
          targetLabel={codeTargetLabel}
          retainedDraft={{ drafts: codeDrafts, key: codeTargetKey }}
          selectionRequest={
            behaviorRequest?.kind === codeScope &&
            (!('castId' in behaviorRequest) || behaviorRequest.castId === codeMember?.id) &&
            (!('sceneId' in behaviorRequest) || behaviorRequest.sceneId === codeScene?.id) &&
            (!('frame' in behaviorRequest) || behaviorRequest.frame === frameTarget?.frame)
              ? behaviorRequest
              : undefined
          }
          bindings={studioBehaviorBindingsForTarget(project, codeTarget)}
          disabled={!editable}
          onSaveDefinition={(definition, scope, original) =>
            workspace.saveStudioBehaviorSource(
              { diagramId, documentSession },
              `Save ${scope} Behavior source`,
              { definition, scope, original },
            )
          }
          onSaveAndAttach={(definition) =>
            workspace.saveStudioBehaviorSource(
              { diagramId, documentSession },
              `Save and attach ${codeScope} Behavior`,
              { definition, scope: codeScope, target: codeTarget },
            )
          }
          onEditBinding={(change) =>
            workspace.editStudioBehaviorBinding({ diagramId, documentSession }, codeTarget, change)
          }
        />
      )}
    </div>
  ) : (
    <p className="studio-empty-panel">Create a scene in Score to write frame code.</p>
  );

  const workspaceTools = (
    <div className="studio-workspace-controls">
      {editable && (
        <div className="studio-mode-controls" role="group" aria-label="Studio mode">
          <button
            type="button"
            aria-pressed={
              !chartPreview &&
              !stagePreview &&
              target !== 'explain' &&
              !explainAudience &&
              !exploring
            }
            onClick={() => {
              if (explainAudience) presentation.close();
              chooseChartPreview(false);
              setStagePreview(false);
              setExploreMode(false);
              if (target === 'explain' || target === 'explore') setInspectorTarget('sprite');
            }}
          >
            Build
          </button>
          <button
            type="button"
            aria-pressed={
              explainAudience || (target === 'explain' && !chartPreview && !stagePreview)
            }
            onClick={() => {
              chooseChartPreview(false);
              setStagePreview(false);
              setExploreMode(false);
              setInspectorTarget('explain');
              revealPanel('inspector');
            }}
          >
            Explain
          </button>
          <button type="button" aria-pressed={exploring} onClick={openExplore}>
            Explore
          </button>
          {hasScene && (
            <button
              type="button"
              className="studio-action-icon"
              aria-label="Preview interactions"
              title="Preview interactions"
              aria-pressed={chartPreview}
              onClick={() => chooseChartPreview(true)}
            >
              <Eye size={16} aria-hidden="true" />
            </button>
          )}
        </div>
      )}
      {template && (
        <button
          type="button"
          className="studio-action-icon"
          aria-label="Template guide"
          title="Template guide"
          onClick={() => setTemplateGuideOpen(true)}
        >
          <BookOpen size={16} aria-hidden="true" />
        </button>
      )}
      {studioToolsOpen && !!project?.sprites.length && (
        <select
          aria-label="Stage sprite"
          value={selected?.id ?? ''}
          onChange={(event) => chooseSprite(event.currentTarget.value)}
        >
          <option value="">Select a Stage sprite</option>
          {stageSpriteOptions}
        </select>
      )}
      {project &&
        selectedNodeId &&
        editable &&
        !spatial &&
        !stageAudience &&
        project.sprites.some(({ nodeId }) => nodeId === selectedNodeId) && (
          <Suspense fallback={null}>
            <StudioLinkedSprites
              key={`${documentSession}:${selectedNodeId}`}
              project={project}
              nodeId={selectedNodeId}
              onLocate={revealLinkedSprite}
            />
          </Suspense>
        )}
      {!!project?.tracks?.length && (
        <label className="check-field">
          <input
            type="checkbox"
            checked={animationsEnabled}
            onChange={(event) => setAnimationsEnabled(event.target.checked)}
          />
          Animate keyframes
        </label>
      )}
      <button
        type="button"
        className="studio-action-icon"
        aria-label="Workspace fullscreen"
        title="Workspace fullscreen"
        hidden={!!fullscreen.mode}
        onClick={(event) => void fullscreen.enter('workspace', event.currentTarget)}
      >
        <Maximize size={16} aria-hidden="true" />
      </button>
      {vectorDirty && !layout.panels.vector.open && (
        <button type="button" onClick={() => revealPanel('vector')}>
          Unsaved vector draft
        </button>
      )}
      {paintDirty && !layout.panels.paint.open && (
        <button type="button" onClick={() => revealPanel('paint')}>
          Unsaved Paint draft
        </button>
      )}
      <StudioTrackControls
        project={project}
        state={live}
        send={stageInput && !replaying ? observeStage : undefined}
      />
      {layoutStatus && (
        <span className="studio-layout-status" role="status">
          {layoutStatus === 'saving' ? 'Saving layout…' : 'Layout saved'}
        </span>
      )}
    </div>
  );

  return (
    <section
      ref={root}
      className="studio-workspace"
      aria-label="Studio"
      data-studio-fullscreen={fullscreen.mode}
      data-fullscreen-fallback={fullscreen.fallback}
    >
      <StudioScoreAudio
        clips={media.audio}
        soundAssets={
          live?.behaviors && (live.status === 'running' || live.status === 'paused')
            ? capture?.mediaAssets
            : undefined
        }
      />
      <StudioMediaStatus />
      {fullscreen.mode && (
        <button
          ref={fullscreenExit}
          type="button"
          className="studio-exit-fullscreen studio-action-icon"
          aria-label="Exit fullscreen"
          title="Exit fullscreen"
          onClick={fullscreen.exit}
        >
          <Minimize size={16} aria-hidden="true" />
        </button>
      )}
      {run?.debugPause && !debuggerVisible && (
        <div className="notice studio-debug-notice">
          <span role="status">
            Script paused. Open Window → Message → Debug to step through the code.
          </span>
          <button
            type="button"
            onClick={() =>
              simulationService.studioDebugControl(
                diagramId,
                run.id,
                run.debugPause!.pauseId,
                'continue',
              )
            }
          >
            Resume script
          </button>
        </div>
      )}
      {behaviorFault && run && (
        <StudioBehaviorFaultNotice
          key={`${run.id}:${run.resetRevision}:${behaviorFault.instanceId}`}
          fault={behaviorFault}
          capture={run}
          savedProject={editable && !spatial ? project : undefined}
          onOpenTarget={(definitionId, target) => {
            if (stageOnly) fullscreen.exit();
            openCastBehavior(definitionId, target);
          }}
          onReset={() => runControl({ kind: 'studio-reset' })}
          onStop={stopRun}
        />
      )}
      {workspaceError && (
        <p className="notice" role="alert">
          {workspaceError}
        </p>
      )}
      {editable && behaviorDrop && behaviorDropSave.error && (
        <div className="notice studio-placement-notice">
          <p ref={behaviorDropSave.alert} role="alert" tabIndex={-1}>
            {behaviorDrop.definition.name}
            {'frame' in behaviorDrop.target ? ` at frame ${behaviorDrop.target.frame}` : ''}.{' '}
            {behaviorDropSave.error}
          </p>
          <button
            type="button"
            className="studio-action-icon"
            aria-label="Retry Behavior attachment"
            title="Retry Behavior attachment"
            onClick={() => saveBehaviorDrop(behaviorDrop)}
          >
            <RotateCcw size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="studio-action-icon"
            aria-label="Discard Behavior attachment"
            title="Discard Behavior attachment"
            onClick={() => setBehaviorDrop(undefined)}
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      )}
      {activeCastAsset?.error && (
        <div className="notice studio-placement-notice">
          <span role="alert">
            {activeCastAsset.asset.original.name}. {activeCastAsset.error}
          </span>
          <button type="button" onClick={() => void saveCastAsset(activeCastAsset)}>
            <RotateCcw size={14} aria-hidden="true" />
            Retry Cast asset save
          </button>
          <button
            type="button"
            className="studio-action-icon"
            aria-label="Cancel Cast asset save"
            title="Cancel Cast asset save"
            onClick={() => setCastAssetDraft(undefined)}
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      )}
      {activeStageImage?.error && (
        <div className="notice studio-placement-notice">
          <span role="alert">
            {activeStageImage.image.name} at frame {activeStageImage.target.frame}.{' '}
            {activeStageImage.error}
          </span>
          <button type="button" onClick={() => void saveStageImage(activeStageImage)}>
            <RotateCcw size={14} aria-hidden="true" />
            Retry Stage image import
          </button>
          <button
            type="button"
            className="studio-action-icon"
            aria-label="Cancel Stage image import"
            title="Cancel Stage image import"
            onClick={() => setStageImageDraft(undefined)}
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      )}
      {activeCastPlacement?.error && (
        <div className="notice studio-placement-notice">
          <span role="alert">
            {activeCastPlacement.name}{' '}
            {activeCastPlacement.target.kind === 'untimed'
              ? 'on Stage. '
              : `at frame ${activeCastPlacement.target.frame}. `}
            {activeCastPlacement.error}
          </span>
          <button type="button" onClick={() => void saveCastPlacement(activeCastPlacement)}>
            <RotateCcw size={14} aria-hidden="true" />
            Retry Cast placement
          </button>
          <button
            type="button"
            className="studio-action-icon"
            aria-label="Cancel Cast placement"
            title="Cancel Cast placement"
            onClick={() => setCastPlacementDraft(undefined)}
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      )}
      {activeSpriteSchedule?.error && (
        <div className="notice studio-placement-notice">
          <span role="alert">
            {activeSpriteSchedule.name} at frame {activeSpriteSchedule.target.frame}.{' '}
            {activeSpriteSchedule.error.message}
          </span>
          {activeSpriteSchedule.error.retryable && (
            <button
              type="button"
              disabled={!activeSpriteSchedule.target.allowAdditionalSpan && !!run}
              title={
                !activeSpriteSchedule.target.allowAdditionalSpan && run
                  ? 'Stop the run to schedule this sprite.'
                  : undefined
              }
              onClick={() => void saveSpriteSchedule(activeSpriteSchedule)}
            >
              <RotateCcw size={14} aria-hidden="true" />
              Retry Score placement
            </button>
          )}
          <button
            type="button"
            className="studio-action-icon"
            aria-label={
              activeSpriteSchedule.error.retryable
                ? 'Cancel Score placement'
                : 'Dismiss Score placement error'
            }
            title={
              activeSpriteSchedule.error.retryable
                ? 'Cancel Score placement'
                : 'Dismiss Score placement error'
            }
            onClick={() => setSpriteScheduleDraft(undefined)}
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      )}
      {activeAudioPlacement && (
        <div
          className="notice studio-audio-placement-notice"
          data-saving={!activeAudioPlacement.error || undefined}
        >
          {activeAudioPlacement.error ? (
            <>
              <span role="alert">
                {activeAudioPlacement.name} at frame {activeAudioPlacement.firstFrame}.{' '}
                {activeAudioPlacement.error}
              </span>
              <button type="button" onClick={() => void saveAudioPlacement(activeAudioPlacement)}>
                <RotateCcw size={14} aria-hidden="true" />
                Retry audio placement
              </button>
              <button
                type="button"
                className="studio-action-icon"
                aria-label="Cancel audio placement"
                title="Cancel audio placement"
                onClick={() => setAudioPlacementDraft(undefined)}
              >
                <X size={14} aria-hidden="true" />
              </button>
            </>
          ) : (
            <span role="status">Saving audio placement…</span>
          )}
        </div>
      )}
      {stageArrangementError && (
        <p className="notice" role="alert">
          {stageArrangementError}
        </p>
      )}
      {activeStageLayer && (
        <div
          className="notice studio-placement-notice studio-stage-layer-notice"
          data-saving={stageLayerSaving}
        >
          {activeStageLayer.error ? (
            <>
              <span role="alert">{activeStageLayer.error.message}</span>
              {activeStageLayer.error.retryable && (
                <>
                  {activeStageLayer.change.kind === 'sprite' &&
                    activeStageLayer.change.spriteId !== selection.spriteId && (
                      <span>Select the original sprite to retry.</span>
                    )}
                  <button
                    type="button"
                    className="studio-action-icon"
                    aria-label="Retry Stage layer order"
                    title="Retry Stage layer order"
                    disabled={!stageLayerRetryAvailable}
                    onClick={() => void saveStageLayer(activeStageLayer)}
                  >
                    <RotateCcw size={14} aria-hidden="true" />
                  </button>
                </>
              )}
              <button
                type="button"
                className="studio-action-icon"
                aria-label="Discard Stage layer order"
                title="Discard Stage layer order"
                onClick={() => setStageLayerDraft(undefined)}
              >
                <X size={14} aria-hidden="true" />
              </button>
            </>
          ) : (
            <span role="status">Saving Stage layer order…</span>
          )}
        </div>
      )}
      {activeStageGeometry && (
        <div
          className="notice studio-placement-notice studio-stage-geometry-notice"
          data-saving={stageGeometrySaving}
        >
          {activeStageGeometry.error ? (
            <>
              <span role="alert">{activeStageGeometry.error.message}</span>
              {activeStageGeometry.error.retryable && (
                <>
                  {!stageGeometryRetryAvailable && (
                    <span>
                      Return to the sprite and its original stopped frame and animation setting to
                      retry.
                    </span>
                  )}
                  <button
                    type="button"
                    className="studio-action-icon"
                    aria-label="Retry Stage geometry"
                    title="Retry Stage geometry"
                    disabled={!stageGeometryRetryAvailable}
                    onClick={() =>
                      void saveStageSpriteGeometry(
                        activeStageGeometry.draft,
                        activeStageGeometry.error?.pending,
                      )
                    }
                  >
                    <RotateCcw size={14} aria-hidden="true" />
                  </button>
                </>
              )}
              <button
                type="button"
                className="studio-action-icon"
                aria-label="Discard Stage geometry"
                title="Discard Stage geometry"
                onClick={() => setStageGeometrySave(undefined)}
              >
                <X size={14} aria-hidden="true" />
              </button>
            </>
          ) : (
            <span role="status">Saving Stage geometry…</span>
          )}
        </div>
      )}
      {activeStageArrangement && (
        <div className="notice studio-placement-notice">
          {activeStageArrangement.error ? (
            <>
              <span role="alert">{activeStageArrangement.error.message}</span>
              {activeStageArrangement.error.retryable && (
                <>
                  {!stageArrangementRetryAvailable && (
                    <span>
                      Restore the original selection, stopped frame and Animate keyframes setting to
                      retry.
                    </span>
                  )}
                  <button
                    type="button"
                    className="studio-action-icon"
                    aria-label="Retry Stage arrangement"
                    title="Retry Stage arrangement"
                    disabled={!stageArrangementRetryAvailable}
                    onClick={() => void saveStageArrangement(activeStageArrangement)}
                  >
                    <RotateCcw size={14} aria-hidden="true" />
                  </button>
                </>
              )}
              <button
                type="button"
                className="studio-action-icon"
                aria-label="Discard Stage arrangement"
                title="Discard Stage arrangement"
                onClick={() => setStageArrangementDraft(undefined)}
              >
                <X size={14} aria-hidden="true" />
              </button>
            </>
          ) : (
            <span role="status">Saving Stage arrangement…</span>
          )}
        </div>
      )}
      {activeKeyframeMovement?.error && (
        <div className="notice studio-keyframe-edit-notice">
          <span role="alert">
            Frame{' '}
            {activeKeyframeMovement.target.span.firstFrame + activeKeyframeMovement.input.frame}.{' '}
            {activeKeyframeMovement.error}
          </span>
          <button
            type="button"
            onClick={() => {
              activeKeyframeMovement.trigger?.focus({ preventScroll: true });
              void saveKeyframeMovement(activeKeyframeMovement);
            }}
          >
            Retry keyframe edit
          </button>
          <button
            type="button"
            className="studio-action-icon"
            aria-label="Cancel keyframe edit"
            title="Cancel keyframe edit"
            onClick={() => {
              activeKeyframeMovement.trigger?.focus({ preventScroll: true });
              setKeyframeMovement(undefined);
            }}
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      )}
      {!behaviorFault && !stageOnly && (chartPreview || stagePreview) && runError && (
        <p className="notice" role="alert">
          {runError}
        </p>
      )}
      {removalTarget && removalLabel !== undefined && (
        <StudioRemovalDialog
          key={`${documentSession}/${removalTarget.kind}/${removalTarget.id}`}
          noun={studioSavedObjectNouns[removalTarget.kind]}
          label={removalLabel}
          details={removalDetails}
          description={removalDescriptions[removalTarget.kind]}
          blocker={removalBlocker}
          confirm={() => confirmRemoval(removalTarget)}
          close={() => setRemovalRequest(undefined)}
        />
      )}
      {editable && !run && conversion?.documentSession === documentSession && (
        <Suspense fallback={<p role="status">Opening bitmap…</p>}>
          <StudioBitmapConversion
            source={conversion.source}
            name={conversion.name}
            existing={conversion.existing}
            movie={conversion.movie}
            prepare={conversion.prepare}
            onApply={(converted, name) => saveConvertedBitmap(conversion, converted, name)}
            close={() => setConversion(undefined)}
          />
        </Suspense>
      )}
      {editable && !run && bitmapPalette?.documentSession === documentSession && (
        <Suspense fallback={<p role="status">Loading bitmap palette…</p>}>
          <StudioBitmapPalette
            project={bitmapPalette.project}
            colors={bitmapPalette.colors}
            name={bitmapPalette.name}
            mapped={
              bitmapPalette.target.kind === 'existing' ? bitmapPalette.target.mapped : undefined
            }
            close={() => setBitmapPalette(undefined)}
            onApply={(choice) => {
              const { version, target } = bitmapPalette;
              const palette = { version, choice };
              if (target.kind === 'existing')
                return workspace.saveStudioImagePalette(
                  { diagramId, documentSession },
                  target.castId,
                  palette,
                );
              if (target.kind === 'cast') return saveCastAsset({ ...target.draft, palette });
              return saveStageImage({ ...target.draft, palette });
            }}
          />
        </Suspense>
      )}
      {stageExport && (
        <Suspense fallback={<p role="status">Loading Stage export…</p>}>
          <StudioStageExportDialog source={stageExport} close={() => setStageExport(undefined)} />
        </Suspense>
      )}
      {editable && duplicateSession === documentSession && (
        <Suspense fallback={<p role="status">Loading diagram copy…</p>}>
          <StudioDuplicateDialog
            diagramId={diagramId}
            diagramName={graph.diagram.name}
            documentSession={documentSession}
            close={() => setDuplicateSession(undefined)}
          />
        </Suspense>
      )}
      {activePreviewStart && (
        <StudioPreviewStartDialog
          sceneName={activePreviewStart.request.sceneName}
          frame={activePreviewStart.request.position.frame}
          replacesRun={!!activePreviewStart.request.run}
          modelScenarios={activePreviewStart.request.modelScenarios}
          physicsScenarios={activePreviewStart.request.physicsScenarios}
          initial={activePreviewStart.request.initial}
          busy={activePreviewStart.request.submitting}
          error={activePreviewStart.error}
          onCancel={cancelPreviewStart}
          onStart={startPreviewRun}
        />
      )}
      {behaviorAttachment && editable && project && (
        <StudioCastBehaviorAttachment
          key={behaviorAttachment.definition.id}
          project={project}
          name={behaviorAttachment.definition.name}
          scopes={behaviorAttachment.scopes}
          acceptsAudio={behaviorAttachment.acceptsAudio}
          selectedCastId={castId}
          selectedSpriteId={selected?.id}
          selectedSpanId={selection.spanId}
          position={livePosition ?? (scene && { sceneId: scene.id, frame: 0 })}
          onAttach={(target, bindingId) =>
            workspace.attachStudioBehavior(
              { diagramId, documentSession },
              { definition: behaviorAttachment.definition, target, bindingId },
            )
          }
          onAttached={openAttachedBehavior}
          close={() => setBehaviorAttachment(undefined)}
        />
      )}
      {editable && castScript && (
        <StudioBehaviorEditor
          key={documentSession}
          graph={graph}
          scope={castScript.scope}
          targetLabel="Cast"
          bindings={[]}
          sourceOnly={{
            definition: castScript.definition,
            close: () => setCastScript((current) => (current === castScript ? undefined : current)),
          }}
          onSaveDefinition={(definition, scope, original) =>
            workspace.saveStudioBehaviorSource({ diagramId, documentSession }, 'Save Cast script', {
              definition,
              scope,
              original,
            })
          }
        />
      )}
      {editable && (reviewedPlayerPreparation || (playerExport?.kind === 'manual' && project)) && (
        <Suspense fallback={<p role="status">Loading Player export…</p>}>
          <StudioPlayerExportDialog
            key={reviewedPlayerPreparation?.summary.id ?? 'manual'}
            graph={graph}
            initial={reviewedPlayerPreparation ? undefined : studioStartOptions(graph)}
            preparation={reviewedPlayerPreparation}
            close={() =>
              setPlayerExport((current) => (current === playerExport ? undefined : current))
            }
          />
        </Suspense>
      )}
      {activeStageMemberDraft?.settingsOpen && (
        <Suspense fallback={<p role="status">Loading Cast editor…</p>}>
          <Modal
            title={`Add ${activeStageMemberDraft.member.name.toLowerCase()} to Stage`}
            close={() => setStageMemberDraft({ ...activeStageMemberDraft, settingsOpen: false })}
            dismissible={!stageMemberSaving}
          >
            <StudioCastContentEditor
              member={activeStageMemberDraft.member}
              create
              markers={project?.markers}
              scenes={project?.scenes ?? []}
              disabled={stageMemberSaving}
              onSave={createStageMember}
              onCancel={() =>
                setStageMemberDraft({ ...activeStageMemberDraft, settingsOpen: false })
              }
            />
          </Modal>
        </Suspense>
      )}
      {templateGuideOpen && template && (
        <Modal title={`${template.name} guide`} close={() => setTemplateGuideOpen(false)}>
          <StudioTemplateInstructions template={template} />
        </Modal>
      )}
      {editable && !run && filmDialog?.documentSession === documentSession && (
        <Suspense fallback={<p role="status">Loading Film Loop…</p>}>
          <StudioFilmLoopDialog
            graph={filmDialog.graph}
            request={filmDialog.request}
            onCancel={() => setFilmDialog(undefined)}
            onSave={async (edit) => {
              const result = await workspace.saveStudioFilmLoopEdit(
                { diagramId, documentSession },
                filmDialog.graph.diagram.version,
                edit,
              );
              const state = useEditor.getState();
              if (
                state.documentSession !== documentSession ||
                state.graph?.diagram.id !== diagramId
              )
                return;
              setFilmDialog(undefined);
              const { castId, spanIds, sceneId, firstFrame } = result;
              setCastId(castId);
              if (spanIds?.length && sceneId && firstFrame !== undefined) {
                const current = getStudioProject(state.graph);
                const span = current?.spans.find((s) => s.id === spanIds[0]);
                if (!span) return;
                revealStagePlacement(
                  { spanId: span.id, channelId: span.channelId },
                  sceneId,
                  stagePlacementVisibility(sceneId)?.soloChannelId,
                );
                applyStudioEditSelection({
                  spriteId: span.spriteId,
                  spanId: span.id,
                  openStage: true,
                  behaviorScope: 'sprite',
                });
                if (spanIds.length > 1)
                  setScoreSpanSelection({ sceneId, primaryId: span.id, ids: spanIds });
                changeEditorPreview({ sceneId, frame: firstFrame });
                revealPanel('score', { kind: 'span', spanId: span.id, sceneId });
              } else if (edit.kind !== 'placement') revealPanel('cast');
            }}
          />
        </Suspense>
      )}
      {editable && !run && motionDialog?.documentSession === documentSession && (
        <Suspense fallback={<p role="status">Loading sprite motion…</p>}>
          {motionDialog.kind === 'record' ? (
            <StudioMotionRecorder
              graph={motionDialog.graph}
              sceneId={motionDialog.sceneId}
              initialFrame={motionDialog.firstFrame}
              spanIds={motionDialog.spanIds}
              onCancel={() => setMotionDialog(undefined)}
              onSave={async (input) => {
                await workspace.saveStudioMotionEdit(
                  { diagramId, documentSession },
                  motionDialog.graph.diagram.version,
                  { kind: 'record', input },
                );
                if (useEditor.getState().documentSession !== documentSession) return;
                setMotionDialog(undefined);
                const { sceneId, firstFrame } = input;
                const spanId = input.takes[0].spanId;
                const span = project?.spans.find((s) => s.id === spanId);
                if (!span) return;
                revealStagePlacement(
                  { spanId, channelId: span.channelId },
                  sceneId,
                  stagePlacementVisibility(sceneId)?.soloChannelId,
                );
                applyStudioEditSelection({
                  spriteId: span.spriteId,
                  spanId,
                  openStage: true,
                  behaviorScope: 'sprite',
                });
                changeEditorPreview({ sceneId, frame: firstFrame });
                revealPanel('score', { kind: 'span', spanId, sceneId });
              }}
            />
          ) : (
            <StudioPositionTweenDialog
              graph={motionDialog.graph}
              trackId={motionDialog.trackId}
              onCancel={() => setMotionDialog(undefined)}
              onSave={async (tween, segments) => {
                await workspace.saveStudioMotionEdit(
                  { diagramId, documentSession },
                  motionDialog.graph.diagram.version,
                  { kind: 'tween', trackId: motionDialog.trackId, tween, segments },
                );
                if (useEditor.getState().documentSession !== documentSession) return;
                setMotionDialog(undefined);
                const track = project?.tracks?.find((t) => t.id === motionDialog.trackId);
                const span = project?.spans.find((s) => s.id === track?.spanId);
                if (!span) return;
                applyStudioEditSelection({
                  spriteId: span.spriteId,
                  spanId: span.id,
                  openStage: true,
                  behaviorScope: 'sprite',
                });
                changeEditorPreview({
                  sceneId: motionDialog.sceneId,
                  frame:
                    scorePlacementFrame >= span.firstFrame && scorePlacementFrame < span.endFrame
                      ? scorePlacementFrame
                      : span.firstFrame,
                });
              }}
            />
          )}
        </Suspense>
      )}
      {editable && !run && spaceToTime?.documentSession === documentSession && (
        <Suspense fallback={<p role="status">Loading Space to Time…</p>}>
          <StudioSpaceToTime
            graph={spaceToTime.graph}
            sceneId={spaceToTime.sceneId}
            spanIds={spaceToTime.spanIds}
            onCancel={() => setSpaceToTime(undefined)}
            onSave={async (input) => {
              const placed = await workspace.spaceToTimeStudioSequence(
                { diagramId, documentSession },
                spaceToTime.graph.diagram.version,
                input,
              );
              if (useEditor.getState().documentSession !== documentSession) return;
              setSpaceToTime(undefined);
              setStageMultiple(false);
              const { sceneId } = input;
              revealStagePlacement(
                placed,
                sceneId,
                stagePlacementVisibility(sceneId)?.soloChannelId,
              );
              applyStudioEditSelection({ ...placed, openStage: true, behaviorScope: 'sprite' });
              changeEditorPreview({ sceneId, frame: placed.firstFrame });
              revealPanel('score', { kind: 'span', spanId: placed.spanId, sceneId });
            }}
          />
        </Suspense>
      )}
      {editable && !run && sequence?.documentSession === documentSession && (
        <Suspense fallback={<p role="status">Loading image sequence…</p>}>
          <StudioImageSequence
            items={sequence.items}
            initialIndex={sequence.initialIndex}
            fromCast={sequence.fromCast}
            initialSceneId={scene?.id}
            initialFrame={scorePlacementFrame}
            project={project ?? emptyStudioProject()}
            onCancel={() => setSequence(undefined)}
            onSave={async (selection) => {
              const placed = await workspace.saveStudioSequence(
                { diagramId, documentSession, workspaceIdentity: sequence.workspaceIdentity },
                sequence.version,
                sequence.items,
                selection,
              );
              if (useEditor.getState().documentSession !== documentSession) return;
              setSequence(undefined);
              revealStagePlacement(
                placed,
                placed.sceneId,
                stagePlacementVisibility(placed.sceneId)?.soloChannelId,
              );
              applyStudioEditSelection({
                ...placed,
                openStage: !!placed.spanId,
                behaviorScope: 'sprite',
              });
              if (placed.sceneId && placed.spanId && selection.placement) {
                changeEditorPreview({
                  sceneId: placed.sceneId,
                  frame: selection.placement.firstFrame,
                });
                revealPanel('score', {
                  kind: 'span',
                  spanId: placed.spanId,
                  sceneId: placed.sceneId,
                });
              }
            }}
          />
        </Suspense>
      )}
      {editable && castCollectionsOpen && (
        <Suspense fallback={<p role="status">Loading Cast collections…</p>}>
          <StudioCastCollections
            key={diagramId}
            graph={graph}
            project={project}
            selectedCastId={castId}
            close={() => setCastCollectionsOpen(false)}
            onImport={async (workspaceIdentity, collection, selection, markerTargets, reviewed) => {
              const memberIds = await workspace.applyStudioCastCollectionImport(
                { workspaceIdentity, diagramId, documentSession },
                (current) =>
                  importStudioCastCollection(
                    current,
                    collection,
                    selection,
                    markerTargets,
                    reviewed,
                  ),
              );
              const state = useEditor.getState();
              if (
                memberIds[0] &&
                state.documentSession === documentSession &&
                state.graph?.diagram.id === diagramId
              )
                setCastId(memberIds[0]);
            }}
          />
        </Suspense>
      )}
      {editable && project && keyframeEditor && (
        <StudioKeyframeDialog
          key={`${keyframeEditor.origin}/${keyframeEditor.spanId}/${keyframeEditor.keyframeId ?? keyframeEditor.sceneFrame}`}
          project={project}
          request={keyframeEditor}
          close={() => setKeyframeEditor(undefined)}
          edit={editKeyframe}
          onRecordMotion={canEditMotion ? openMotionRecording : undefined}
          onTweenPosition={canEditMotion ? openPositionTween : undefined}
          record={
            keyframeEditor.origin === 'stage' &&
            canRecordPosition &&
            stageKeyframeRequest &&
            keyframeEditor.spanId === stageKeyframeRequest.spanId &&
            keyframeEditor.sceneFrame === stageKeyframeRequest.sceneFrame
              ? () => {
                  setError('');
                  if (!run && !livePosition)
                    changeEditorPreview({
                      sceneId: stageKeyframeRequest.sceneId,
                      frame: stageKeyframeRequest.sceneFrame,
                    });
                  setRecordingPosition(stageKeyframeRequest);
                  setKeyframeEditor(undefined);
                }
              : undefined
          }
        />
      )}
      <StudioDock
        layout={layout}
        onToolsHiddenChange={setToolsHidden}
        initialCompactSurface={template?.key === 'studio-blank' ? 'stage' : undefined}
        toolbar={workspaceTools}
        windowHost={fullscreen.mode ? null : windowHost}
        windowOptions={(dismissWindow, applyLayout) => (
          <>
            {editable && (
              <button
                type="button"
                onClick={() => {
                  dismissWindow();
                  setDuplicateSession(documentSession);
                }}
              >
                Duplicate diagram
              </button>
            )}
            {editable && !!project?.sprites.length && (
              <details className="studio-dock-arrange">
                <summary>Align</summary>
                <div>
                  {canArrangeStage && selectedStageTargets.size < 2 && (
                    <p>Select at least two visible sprites on the stopped frame.</p>
                  )}
                  <button
                    type="button"
                    aria-pressed={stageMultiple}
                    disabled={!canArrangeStage}
                    onClick={() => {
                      setStageMultiple(!stageMultiple);
                      dismissWindow();
                    }}
                  >
                    Select multiple sprites
                  </button>
                  <button
                    type="button"
                    disabled={
                      !canArrangeStage || stageArrangementSaving || selectedStageTargets.size < 2
                    }
                    onClick={() => {
                      if (arrangeStageSprites('align-middle')) dismissWindow();
                    }}
                  >
                    Align vertical centers
                  </button>
                  <button
                    type="button"
                    disabled={
                      !canArrangeStage || stageArrangementSaving || selectedStageTargets.size < 3
                    }
                    onClick={() => {
                      if (arrangeStageSprites('distribute-centers')) dismissWindow();
                    }}
                  >
                    Distribute horizontal centers
                  </button>
                </div>
              </details>
            )}
            {editable && project && (
              <button
                type="button"
                onClick={() => {
                  dismissWindow();
                  setPlayerExport({ kind: 'manual' });
                }}
              >
                Export Player package
              </button>
            )}
            {availablePlayerPreparation && (
              <button
                type="button"
                onClick={() => {
                  dismissWindow();
                  setPlayerExport({ kind: 'prepared', id: availablePlayerPreparation.summary.id });
                }}
              >
                Review prepared Player package
              </button>
            )}
            <details className="studio-dock-arrange">
              <summary>Physics examples</summary>
              <div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    dismissWindow();
                    void openPhysicsExample('bounce');
                  }}
                >
                  Open bouncing ball example
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    dismissWindow();
                    void openPhysicsExample('impulse');
                  }}
                >
                  Open mass and impulse example
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    dismissWindow();
                    void openPhysicsExample('membership');
                  }}
                >
                  Open add and remove body example
                </button>
              </div>
            </details>
            <button
              type="button"
              aria-label="Stage tools"
              aria-pressed={layout.stageToolsVisible !== false}
              onClick={() => {
                const current = currentLayout.current;
                if (current.stageToolsVisible !== false) setShapeTool(undefined);
                rearrangePanels({
                  ...current,
                  stageToolsVisible: current.stageToolsVisible === false,
                });
              }}
            >
              Stage tools
            </button>
            <StudioLayoutSets
              sets={layoutSets}
              error={layoutSetError}
              onApply={(id) => {
                const selectedSet = layoutSets.find((entry) => entry.id === id);
                if (!selectedSet) return;
                if (selectedSet.layout.stageToolsVisible === false) setShapeTool(undefined);
                if (
                  id === 'movie-scripting' &&
                  (codeScope !== 'movie' || !layout.panels.code.open)
                ) {
                  const scripts = project?.movieBehaviors;
                  // Restore a retained source draft before selecting a saved script.
                  setBehaviorRequest(
                    scripts?.length === 1 && !codeDrafts.has('movie')
                      ? { kind: 'movie', definitionId: scripts[0].definitionId, documentSession }
                      : undefined,
                  );
                  setCodeScope('movie');
                }
                setLayoutSetError('');
                applyLayout(parseStudioPanelLayout(selectedSet.layout));
              }}
              onSave={(name) => {
                const snapshot = currentLayout.current;
                const id = crypto.randomUUID();
                return updateLayoutSets((sets) => [
                  ...sets,
                  {
                    id,
                    name: studioLayoutSetName(name, sets),
                    layout: snapshot,
                  },
                ]);
              }}
              onRename={(id, expectedName, name) =>
                editLayoutSet(id, expectedName, (sets) => {
                  const nextName = studioLayoutSetName(name, sets, id);
                  return sets.map((entry) =>
                    entry.id === id ? { ...entry, name: nextName } : entry,
                  );
                })
              }
              onRemove={(id, expectedName) =>
                editLayoutSet(id, expectedName, (sets) => sets.filter((entry) => entry.id !== id))
              }
            />
          </>
        )}
        panelRequest={panelRequest}
        surfaceRequest={
          surfaceNavigation?.documentSession === documentSession ? surfaceNavigation : undefined
        }
        onChange={rearrangePanels}
        charts={
          <>
            {exploreReadout && (
              <StudioExploreReadout surface="Charts" facts={exploreReadout.facts} />
            )}
            <div className="studio-charts">
              <StudioChartsCanvas
                studioDocked
                studioSimulation={studioSimulation}
                studioExploreEdges={
                  explainAudience ? live?.explore?.edgeEnabled : exploreReadout?.edgeEnabled
                }
                chartPreview={
                  chartPreview && !explainAudience && !spatial
                    ? {
                        targets: chartTargets,
                        activate: (nodeId) => playStudio(undefined, { kind: 'chart', nodeId }),
                      }
                    : undefined
                }
              />
            </div>
          </>
        }
        stage={
          <>
            {exploreReadout && (
              <StudioExploreReadout surface="Stage" facts={exploreReadout.facts} />
            )}
            {stage}
            {layout.stageControls &&
              !toolsHidden &&
              !stageOnly &&
              !exploring &&
              !explainAudience &&
              renderControls('stage')}
          </>
        }
        audienceSurface={audienceSurface}
        stageActions={
          <>
            {canAuthorStage && !recording && layout.stageOpen && (
              <StudioStagePrecisionMenu key={documentSession} {...precisionSettings} />
            )}
            {stageKeyframeRequest &&
              project &&
              selected &&
              studioTrackProperties.some((property) =>
                canAnimateStudioProperty(project, selected, property),
              ) && (
                <button
                  ref={stageKeyframesButton}
                  type="button"
                  aria-label="Edit Stage keyframes"
                  title="Edit Stage keyframes"
                  aria-pressed={!!recording}
                  onClick={() =>
                    recording ? finishPositionRecording() : setKeyframeEditor(stageKeyframeRequest)
                  }
                >
                  <Diamond size={14} aria-hidden="true" />
                </button>
              )}
            <button
              type="button"
              aria-label="Stage settings"
              title="Stage settings"
              onClick={() => {
                setInspectorTarget('stage');
                revealPanel('inspector');
              }}
            >
              <Settings2 size={14} aria-hidden="true" />
            </button>
            {capture && (
              <>
                <button
                  type="button"
                  aria-label="Preview Stage"
                  title="Preview Stage"
                  aria-pressed={stagePreview}
                  onClick={() => chooseStagePreview(!stagePreview)}
                >
                  <ScanLine size={14} aria-hidden="true" />
                </button>
                {stageFrame && stageSource && (
                  <button
                    type="button"
                    aria-label="Export Stage"
                    title="Export Stage"
                    onClick={() =>
                      setStageExport(
                        captureStudioStageFrameExport(stageSource, {
                          panoramaViews: new Map(panoramaViews.current),
                          frame: stageFrame,
                          chart: capturedChart ?? captureStudioStageChart(graph, stageSource),
                          animation: stagePose,
                          layerPosition: stageSceneId
                            ? { sceneId: stageSceneId, frame: 0 }
                            : undefined,
                          effects: stageEffects,
                          themeSource: surface.current ?? undefined,
                        }),
                      )
                    }
                  >
                    <Download size={14} aria-hidden="true" />
                  </button>
                )}
              </>
            )}
          </>
        }
        panels={{
          cast: castPanel,
          control: renderControls('panel') ?? <p>Add a scene in Score to use playback controls.</p>,
          vector: (layout.panels.vector.open || vectorSession === documentSession) && (
            <Suspense fallback={<p role="status">Loading Vector Shape…</p>}>
              <StudioVectorPanel
                key={documentSession}
                project={project}
                request={
                  vectorRequest?.documentSession === documentSession ? vectorRequest : undefined
                }
                disabled={!editable || !!run || busy || !!activeCastAsset}
                cache={workspace.studioVectorDrafts}
                diagramId={diagramId}
                onDirty={setVectorDirty}
                onSave={saveVector}
                frame={scorePlacementFrame}
              />
            </Suspense>
          ),
          paint: (layout.panels.paint.open || paintSession === documentSession) && (
            <Suspense fallback={<p role="status">Loading Paint…</p>}>
              <StudioPaintPanel
                key={documentSession}
                project={project}
                request={
                  paintRequest?.documentSession === documentSession ? paintRequest : undefined
                }
                disabled={!editable || !!run || busy || !!activeCastAsset}
                draftStore={{ id: diagramId, cache: workspace.studioPaintDrafts }}
                onDirty={setPaintDirty}
                onSave={savePaint}
              />
            </Suspense>
          ),
          inspector,
          score: renderScore('score'),
          score2: scene
            ? (layout.panels.score2.open || secondScoreSession === documentSession) &&
              renderScore('score2')
            : undefined,
          code,
          message: (
            <StudioMessage
              key={documentSession}
              run={run}
              debug={
                editable
                  ? {
                      diagramId,
                      service: simulationService,
                      definitions: behaviorDefinitions,
                      onVisibilityChange: setDebuggerVisible,
                      onPause: () => {
                        if (stageOnly) fullscreen.exit();
                        revealPanel('message');
                      },
                    }
                  : undefined
              }
            />
          ),
          diagnostics: (
            <StudioBehaviorDiagnostics
              open={layout.panels.diagnostics.open && editable && !spatial && !stageOnly}
              run={run}
              definitions={behaviorDefinitions}
              project={project}
              onOpenTarget={openCastBehavior}
            />
          ),
        }}
        castHost={fullscreen.mode || spatial || !editable ? null : castHost}
        stageOnly={stageOnly || spatialExplainStage}
        chartsOnly={spatial || !editable}
        onStageFullscreen={
          fullscreen.mode === 'workspace'
            ? undefined
            : (invoker) => void fullscreen.enter('stage', invoker)
        }
      />
    </section>
  );
}
