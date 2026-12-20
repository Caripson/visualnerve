import {
  ArrowRight,
  ArrowRightLeft,
  Blend,
  ChevronDown,
  ChevronRight,
  Code2,
  Eye,
  EyeOff,
  Film,
  Flag,
  Focus,
  Gauge,
  ListMinus,
  ListPlus,
  Move,
  Palette,
  Pencil,
  Plus,
  SquareDashedMousePointer,
  ToggleLeft,
  ToggleRight,
  Trash2,
  X,
  ZoomIn,
} from 'lucide-react';
import {
  lazy,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { Modal } from '../components/Modal';
import { stableJson } from '../history/codec';
import {
  studioSpanRangeEditLimit,
  type ScoreRange as SpanRange,
  type StudioSpanRangeEdit,
} from './authoring';
import {
  isStudioCastFrameContent,
  type CastContent,
  type ScoreChannel,
  type ScoreSpan,
  type StudioAudioClip,
  defaultStudioStageFrame,
  type StudioProjectV1,
  type StudioTrack,
} from './document';
import { claimStudioBehaviorDrag, readStudioBehaviorDrag } from './behavior-drag';
import { studioMediaFrameCount } from './media-definition';
import { scoreCueLabels, scoreWaitOptions, type ScoreWaitKind } from './score-cue-labels';
import {
  isStudioScoreEffectEnabled,
  toggleStudioScoreEffect,
  type StudioScoreEffect,
} from './score-effects';
import { studioCastAudioDragType, studioCastDragType, studioLoopDragType } from './StudioCastPanel';
import { StudioDockPanelVisibility } from './StudioDock';
import type {
  ScoreEntryEdit,
  StudioScoreChannelChange,
  StudioScoreEntryChange,
  StudioScoreSpanChange,
} from './score-authoring';
import {
  ScoreAudioClipEditor,
  ScoreCueForm,
  ScoreMarkerForm,
  ScoreRangeFields,
  scoreRangeDraft,
  useScoreDraftSave,
} from './StudioScoreEventForms';
import { StudioScoreFrameSelection } from './StudioScoreFrameSelection';
import { useScoreFrames, type LoopFrames } from './StudioScoreFrames';
import type { StudioFrameAction, StudioFrameClipboardInfo } from './score-frames';
import { StudioSpanMoveable } from './StudioSpanMoveable';
import { StudioScoreKeyframeAdd, StudioScoreKeyframeTrack } from './StudioScoreKeyframes';
import { readStudioStillSpanDuration } from './placement-preferences';
import {
  scriptMenuAnchor,
  StudioContextMenu,
  type StudioContextMenuItem,
  type StudioScriptMenuAnchor,
} from './StudioScriptMenu';
import {
  validStudioLoopRange,
  type StudioMarker,
  type StudioScoreCue,
  type StudioScoreLoopRange,
} from './score-runtime';
import { revealScorePlacement, revealScoreRange } from './score-scroll';
import type { ScoreWindowDrag } from './score-window-drag';
import type { ScoreWindowId } from './score-windows';
import type { StudioPalettePoint } from './score-palettes';
import { scorePaletteLabel } from './score-palette-labels';
import {
  isStudioTempoFps,
  isStudioTempoRate,
  studioScoreFrameTicks,
  studioScoreTicksPerSecond,
  studioScoreWaitDurationLimitMs,
  studioTempoFps,
  studioTempoMaxFps,
  studioTempoMinFps,
  studioTempoRates,
  type StudioTempoPoint,
  type StudioTempoRate,
} from './score-tempo';
import {
  studioTransitionDirections,
  studioTransitionKinds,
  studioTransitionLabels,
  type StudioTransitionArea,
  type StudioTransitionDirection,
  type StudioTransitionPoint,
} from './score-transitions';
import './score.css';

const StudioCastExchange = lazy(() => import('./StudioCastExchange'));

type SpanEdge = 'start' | 'end';
type DragMode = 'move' | SpanEdge;

export type StudioScoreUsageRequest = { sceneId: string } & (
  | { kind: 'span'; spanId: string }
  | { kind: 'audio'; clipId: string }
);

interface StudioScoreProps {
  windowId?: ScoreWindowId;
  rowSelection?: { channelId?: string; audioId?: string; setAudioId: (id?: string) => void };
  project: StudioProjectV1;
  windowDrag?: ScoreWindowDrag;
  diagramId?: string;
  documentSession?: number;
  sceneId: string;
  playheadFrame?: number;
  previewFrame?: number;
  selectedSpriteId?: string;
  selectedSpanId?: string;
  spanSelection?: StudioScoreSpanSelection;
  keyframeSelection?: StudioScoreKeyframeSelection;
  castUsage?: StudioScoreUsageRequest;
  stagePlacementToReveal?: string;
  hiddenChannelIds?: ReadonlySet<string>;
  soloChannelId?: string;
  spriteClipboardAvailable?: boolean;
  scoreSequenceSaving?: boolean;
  frameClipboard?: StudioFrameClipboardInfo;
  onEditFrames?: (action: StudioFrameAction) => Promise<void>;
  onLoopFrames?: LoopFrames;
  loopRange?: StudioScoreLoopRange;
  onSelect: (spriteId: string, spanId: string) => void;
  onKeyframeSelectionChange?: (selection: StudioScoreKeyframeSelection | undefined) => void;
  onSpanSelectionChange?: (
    selection: StudioScoreSpanSelection | undefined,
    additive?: boolean,
  ) => void;
  onSelectChannel?: (channelId?: string) => void;
  onOpenSpanScript?: (span: ScoreSpan) => void;
  onCopySprites?: (spanIds: readonly string[]) => boolean | void;
  onPasteSprites?: (
    channelId: string,
    frame: number,
    onCommitted: (spanIds: readonly string[]) => void,
  ) => void;
  onReverseSequence?: (spanIds: readonly string[]) => void;
  onSpaceToTime?: (spanIds: readonly string[]) => void;
  onFilmLoop?: (spanIds: readonly string[]) => void;
  allowMoveable?: boolean;
  onTweenPosition?: (trackId: string) => void;
  onRecordMotion?: (spanIds: readonly string[], firstFrame: number) => void;
  onEditChannel?: (change: StudioScoreChannelChange) => Promise<void>;
  onEditSpans?: (change: StudioScoreSpanChange) => Promise<void>;
  onRemoveSpan?: (spanId: string) => void;
  onDeletePlacement?: (span: ScoreSpan) => void;
  onRemoveChannel?: (channelId: string) => void;
  effectsLanesHidden?: boolean;
  onSetEffectsLanesHidden?: (hidden: boolean) => void;
  placementPreferences?: {
    stillDurationFrames?: number;
    loading: boolean;
    unavailable: boolean;
    save: (frames?: number) => Promise<void>;
  };
  onToggleChannelHidden?: (channelId: string) => void;
  onToggleChannelSolo?: (channelId: string) => void;
  onDropCast: (castId: string, target: { channelId: string; firstFrame: number }) => void;
  onDropAudio?: (castId: string, target: { sceneId: string; firstFrame: number }) => void;
  onDropBehavior?: (
    definitionId: string,
    target: { spanId: string } | { sceneId: string; frame: number },
  ) => void;
  onPreviewFrame?: (frame: number) => void;
  onSelectFrameBehavior?: (frame: number, action?: 'edit-source') => void;
  onEditKeyframe?: (
    spanId: string,
    property: StudioTrack['property'],
    keyframeId?: string,
    sceneFrame?: number,
  ) => void;
  onMoveKeyframe?: (trackId: string, keyframeId: string, frame: number) => void;
  onEditScoreEntry?: (change: StudioScoreEntryChange) => Promise<void>;
}

interface SpanDrag {
  timeline: ScoreTimeline;
  windows?: NonNullable<ReturnType<ScoreWindowDrag['begin']>>;
  spans: ScoreSpan[];
  anchor: ScoreSpan;
  mode: DragMode;
  scaleOnExtend: boolean;
  pointerId: number;
  control: HTMLElement;
  clientX: number;
  clientY: number;
  scrollLeft: number;
  pixelsPerFrame: number;
  pendingTap: boolean;
  movedHorizontally: boolean;
  movedVertically: boolean;
  lastPreview?: {
    clientX: number;
    clientY: number;
    scrollLeft: number;
    scrollTop: number;
    edits: StudioSpanRangeEdit[];
  };
}

interface ScoreTimeline {
  scene: StudioProjectV1['scenes'][number] | undefined;
  channels: ScoreChannel[];
  channelIndices: Map<string, number>;
  spansByChannel: Map<string, ScoreSpan[]>;
  spans: Map<string, ScoreSpan>;
}

export interface StudioScoreSpanSelection {
  sceneId: string;
  primaryId: string;
  ids: readonly string[];
}

export interface StudioScoreKeyframeSelection {
  revealWindow?: ScoreWindowId;
  origin: 'stage' | 'score';
  sceneId: string;
  spanId: string;
  keyframeId: string;
}

type ScoreClipboardTarget = { channelId: string; frame: number };

type ScoreActionMenu = StudioScriptMenuAnchor & { sceneId: string } & (
    | { kind: 'edit' }
    | { kind: 'cell'; target: ScoreClipboardTarget }
    | { kind: 'span'; spanId: string; target: ScoreClipboardTarget }
  );

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const zoomLevels = [50, 100, 150, 200, 300];
const pointSize = 24;
const spanDragThresholdPx = 3;
const extendShortcut = 'Control+B Meta+B';

type ScoreEventKind = 'markers' | 'cues';
type TrackPointEditorKind = ScoreEventKind | 'tempo' | 'palette';
type EditablePointKind = TrackPointEditorKind | 'transition';
type PointKind = 'frameCode' | EditablePointKind;
type PointEditorSelection = {
  sceneId: string;
  initialFrame: number;
  pointId?: string;
} & (
  | { kind: 'markers'; original?: StudioMarker }
  | { kind: 'cues'; original?: StudioScoreCue; waitKind?: ScoreWaitKind }
  | { kind: 'audio'; original: StudioAudioClip }
  | { kind: 'tempo'; original?: StudioTempoPoint }
  | {
      kind: 'palette';
      original?: StudioPalettePoint;
      expectedBase?: string;
      palettes: StudioProjectV1['cast'];
    }
  | { kind: 'transition'; original?: StudioTransitionPoint; durationFrames?: number }
);

type ScoreEventMove = {
  sceneId: string;
  documentSession: number;
  trigger: HTMLButtonElement;
  change:
    | { kind: 'marker'; move: true; edit: { original: StudioMarker; point: StudioMarker } }
    | { kind: 'cue'; move: true; edit: { original: StudioScoreCue; point: StudioScoreCue } };
  error?: string;
};

type BehaviorDropLane = 'ruler' | 'code';
type BehaviorDropPreview = { spanId: string } | { lane: BehaviorDropLane; frame: number };
interface FrameBehaviorDrop {
  frame?: number;
  over: (event: DragEvent<HTMLDivElement>) => void;
  drop: (event: DragEvent<HTMLDivElement>) => void;
  leave: (event: DragEvent<HTMLDivElement>) => void;
}

const pointLanes = {
  markers: { name: 'Markers', icon: Flag },
  cues: { name: 'Cues', icon: ArrowRight },
  frameCode: { name: 'Frame code', icon: Code2 },
  tempo: { name: 'Tempo', icon: Gauge },
  palette: { name: 'Palette', icon: Palette },
  transition: { name: 'Transitions', icon: Blend },
};

interface ScoreEffectControl {
  enabled: boolean;
  saving: boolean;
  toggle: (others: boolean) => void;
}

const effectOffDescription = 'Off during playback.';

function ScoreEffectSwitch({ name, control }: { name: string; control: ScoreEffectControl }) {
  const { enabled, saving, toggle } = control;
  const Icon = enabled ? ToggleRight : ToggleLeft;
  const shortcut = `Alt/Option-click or press Alt+Enter to turn all other Score effects ${enabled ? 'off' : 'on'}.`;
  return (
    <button
      type="button"
      className="studio-score-effect-switch"
      aria-label={`${name} playback`}
      aria-pressed={enabled}
      aria-disabled={saving || undefined}
      aria-description={shortcut}
      aria-keyshortcuts="Alt+Enter"
      title={`${name} playback is ${enabled ? 'on' : 'off'}. ${shortcut}`}
      onClick={(event) => {
        if (!saving) toggle(event.altKey);
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' || !event.altKey || event.ctrlKey || event.metaKey) return;
        event.preventDefault();
        event.stopPropagation();
        if (!saving && !event.repeat) toggle(true);
      }}
    >
      <Icon aria-hidden="true" size={18} />
    </button>
  );
}

interface ScorePoint {
  id: string;
  frame: number;
  label: string;
}

interface ScorePointActions {
  name: 'marker' | 'cue' | 'tempo point' | 'palette point';
  frameCount: number;
  playheadFrame: number;
  onAdd: (frame: number, trigger: HTMLButtonElement, addButton: HTMLButtonElement | null) => void;
  onMove?: (point: ScorePoint, frame: number, trigger: HTMLButtonElement) => void;
}

interface PointGesture {
  point: ScorePoint;
  pointerId: number;
  control: HTMLButtonElement;
  startX: number;
  startY: number;
  trackLeft: number;
  moved: boolean;
}

function scorePoints(project: StudioProjectV1, sceneId: string): Record<PointKind, ScorePoint[]> {
  const labels = scoreCueLabels(project);
  const markers = project.markers ?? [];
  const paletteNames = new Map(
    project.cast
      .filter(({ content }) => content.kind === 'palette')
      .map(({ id, name }) => [id, name]),
  );
  const markerNames = new Map(markers.map(({ id, name }) => [id, name]));
  return {
    markers: markers
      .filter((marker) => marker.sceneId === sceneId)
      .map(({ id, frame, name }) => ({ id, frame, label: `Marker ${name} at frame ${frame}` })),
    cues: (project.cues ?? [])
      .filter((cue) => cue.sceneId === sceneId)
      .map((point) => {
        const { id, frame, action } = point;
        const description = labels.cue(point, markerNames.get(action.markerId ?? ''));
        return { id, frame, label: `Cue at frame ${frame}, ${description}` };
      }),
    frameCode: [
      ...new Set(
        (project.frameBehaviors ?? [])
          .filter((binding) => binding.sceneId === sceneId)
          .map(({ frame }) => frame),
      ),
    ].map((frame) => ({
      id: `${sceneId}/${frame}`,
      frame,
      label: `Frame code at frame ${frame}`,
    })),
    tempo: (project.tempoPoints ?? [])
      .filter((point) => point.sceneId === sceneId)
      .map(({ id, frame, rate, fps }) => ({
        id,
        frame,
        label: `Tempo ${fps !== undefined ? `${fps} fps` : `${rate}×`} at frame ${frame}`,
      })),
    palette: (project.palettePoints ?? [])
      .filter((point) => point.sceneId === sceneId)
      .map((point) => ({
        id: point.id,
        frame: point.frame,
        label: `Palette ${paletteNames.get(point.castId)} at frame ${point.frame}, ${scorePaletteLabel(point, 'timeline')}`,
      })),
    transition: (project.transitionPoints ?? [])
      .filter((point) => point.sceneId === sceneId)
      .map(({ id, frame, durationFrames, kind }) => ({
        id,
        frame,
        label: `${studioTransitionLabels[kind]} at frame ${frame}, ${durationFrames} ${durationFrames === 1 ? 'frame' : 'frames'}`,
      })),
  };
}

function ScorePointLane({
  kind,
  effect,
  sceneId,
  points,
  pixelsPerFrame,
  selected,
  onSelect,
  onDoubleSelect,
  frameDrop,
  actions,
  placement,
}: {
  kind: PointKind;
  effect?: ScoreEffectControl;
  sceneId: string;
  points: ScorePoint[];
  pixelsPerFrame: number;
  selected: string | undefined;
  onSelect: (
    point: ScorePoint,
    button: HTMLButtonElement,
    addButton: HTMLButtonElement | null,
    input?: 'mouse-click',
  ) => void;
  onDoubleSelect?: (point: ScorePoint) => void;
  frameDrop?: FrameBehaviorDrop;
  actions?: ScorePointActions;
  placement?: ReactNode;
}) {
  const { name, icon: Icon } = pointLanes[kind];
  const addButton = useRef<HTMLButtonElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const gesture = useRef<PointGesture>(undefined);
  const tappedPoint = useRef<HTMLButtonElement>(undefined);
  const mouseClick = useRef(false);
  const [offset, setOffset] = useState<{ id: string; frame: number }>();
  const frameCount = actions?.frameCount;
  const movable = !!actions?.onMove;
  const cancel = useCallback(() => {
    const active = gesture.current;
    if (!active) return;
    gesture.current = undefined;
    setOffset(undefined);
    if (active.control.hasPointerCapture?.(active.pointerId))
      active.control.releasePointerCapture(active.pointerId);
  }, []);
  useLayoutEffect(cancel, [cancel, sceneId, frameCount, pixelsPerFrame, movable]);
  useLayoutEffect(() => {
    const active = gesture.current;
    if (
      active &&
      !points.some(({ id, frame }) => id === active.point.id && frame === active.point.frame)
    )
      cancel();
  }, [cancel, points]);
  useEffect(() => {
    if (!movable) return;
    window.addEventListener('blur', cancel);
    return () => window.removeEventListener('blur', cancel);
  }, [cancel, movable]);

  const begin = (event: PointerEvent<HTMLButtonElement>, point: ScorePoint) => {
    if (!movable || gesture.current || event.button !== 0 || event.isPrimary === false) return;
    const trackLeft = track.current?.getBoundingClientRect().left;
    if (trackLeft === undefined) return;
    const control = event.currentTarget;
    // WebKit needs the default touch gesture to deliver the click after a tap.
    if (event.pointerType === 'mouse') event.preventDefault();
    control.focus({ preventScroll: true });
    control.setPointerCapture?.(event.pointerId);
    gesture.current = {
      point,
      pointerId: event.pointerId,
      control,
      startX: event.clientX,
      startY: event.clientY,
      trackLeft,
      moved: false,
    };
  };
  const update = (event: PointerEvent<HTMLButtonElement>, finish = false) => {
    const active = gesture.current;
    if (!active || active.pointerId !== event.pointerId || frameCount === undefined) return;
    const left = track.current?.getBoundingClientRect().left ?? active.trackLeft;
    const distance = event.clientX - active.startX + active.trackLeft - left;
    active.moved ||= Math.hypot(distance, event.clientY - active.startY) >= 4;
    const frame = clamp(
      active.point.frame + Math.round(distance / pixelsPerFrame),
      0,
      frameCount - 1,
    );
    if (finish) {
      cancel();
      if (!active.moved) tappedPoint.current = active.control;
      else if (frame !== active.point.frame) actions?.onMove?.(active.point, frame, active.control);
    } else if (active.moved)
      setOffset((before) =>
        before?.id === active.point.id && before.frame === frame
          ? before
          : { id: active.point.id, frame },
      );
  };
  const onPointKey = (event: KeyboardEvent<HTMLButtonElement>, point: ScorePoint) => {
    if (gesture.current) {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        cancel();
      }
      return;
    }
    if (!movable || frameCount === undefined || event.altKey || event.ctrlKey || event.metaKey)
      return;
    const direction = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
    if (!direction) return;
    event.preventDefault();
    event.stopPropagation();
    const frame = clamp(point.frame + direction * (event.shiftKey ? 10 : 1), 0, frameCount - 1);
    if (frame !== point.frame) actions?.onMove?.(point, frame, event.currentTarget);
  };
  const cancelPointer = (event: PointerEvent<HTMLButtonElement>) => {
    if (gesture.current?.pointerId === event.pointerId) cancel();
  };
  const { layout, height } = useMemo(() => {
    const rowEnds: number[] = [];
    const layout = [...points]
      .sort((a, b) => a.frame - b.frame)
      .map((point) => {
        const left = point.frame * pixelsPerFrame;
        const freeRow = rowEnds.findIndex((end) => end <= left);
        const row = freeRow < 0 ? rowEnds.length : freeRow;
        rowEnds[row] = left + pointSize;
        return { point, left, top: row * pointSize };
      });
    return { layout, height: rowEnds.length * pointSize + 1 };
  }, [points, pixelsPerFrame]);
  if (!layout.length && !actions && !placement && !effect) return null;
  return (
    <div
      className="studio-score-row studio-score-point-lane"
      role="group"
      aria-label={`Score ${name.toLowerCase()}`}
      aria-description={effect?.enabled === false ? effectOffDescription : undefined}
      data-effect-off={effect?.enabled === false || undefined}
    >
      <div className="studio-score-track-label studio-score-point-label">
        {effect && <ScoreEffectSwitch name={name} control={effect} />}
        <span>{name}</span>
        {actions && (
          <button
            ref={addButton}
            type="button"
            className="studio-score-point-add"
            aria-label={`Add ${actions.name} at playhead`}
            title={`Add ${actions.name} at playhead`}
            aria-haspopup="dialog"
            onClick={(event) =>
              actions.onAdd(actions.playheadFrame, event.currentTarget, event.currentTarget)
            }
          >
            <Plus aria-hidden="true" size={14} />
          </button>
        )}
      </div>
      <div
        ref={track}
        className="studio-score-track"
        data-frame-effect={kind === 'cues' ? 'cue' : kind}
        style={{
          height: actions || placement || effect ? Math.max(pointSize + 1, height) : height,
        }}
        onDragOver={frameDrop?.over}
        onDragLeave={frameDrop?.leave}
        onDrop={frameDrop?.drop}
      >
        {actions ? (
          <StudioScoreFrameSelection
            key={sceneId}
            label={`Add ${actions.name} on timeline`}
            frameCount={actions.frameCount}
            pixelsPerFrame={pixelsPerFrame}
            currentFrame={actions.playheadFrame}
            tapToSelect
            onSelect={(frame, _duration, _input, trigger) =>
              actions.onAdd(frame, trigger, addButton.current)
            }
          />
        ) : (
          placement
        )}
        {layout.map(({ point, left, top }) => (
          <button
            key={point.id}
            className="studio-score-point"
            type="button"
            data-score-frame={point.frame}
            data-point-moving={offset?.id === point.id || undefined}
            data-point-movable={movable || undefined}
            style={{
              left: offset?.id === point.id ? offset.frame * pixelsPerFrame : left,
              top,
              width: pointSize,
              height: pointSize,
            }}
            aria-label={point.label}
            title={point.label}
            aria-haspopup={actions ? 'dialog' : undefined}
            aria-pressed={selected === point.id}
            aria-keyshortcuts={
              movable ? 'ArrowLeft ArrowRight Shift+ArrowLeft Shift+ArrowRight' : undefined
            }
            onPointerDown={(event) => {
              tappedPoint.current = undefined;
              if (onDoubleSelect && event.button === 0)
                mouseClick.current = event.pointerType === 'mouse';
              begin(event, point);
            }}
            onPointerMove={(event) => update(event)}
            onPointerUp={(event) => update(event, true)}
            onPointerCancel={cancelPointer}
            onLostPointerCapture={cancelPointer}
            onKeyDown={(event) => onPointKey(event, point)}
            onClick={(event) => {
              const tapped = tappedPoint.current === event.currentTarget;
              tappedPoint.current = undefined;
              if (!movable || event.detail === 0 || tapped)
                onSelect(
                  point,
                  event.currentTarget,
                  addButton.current,
                  event.detail !== 0 && mouseClick.current ? 'mouse-click' : undefined,
                );
            }}
            onDoubleClick={onDoubleSelect ? () => onDoubleSelect(point) : undefined}
          >
            <Icon aria-hidden="true" size={14} />
          </button>
        ))}
        {frameDrop?.frame !== undefined && (
          <span
            className="studio-score-behavior-frame"
            data-behavior-drop-frame={frameDrop.frame}
            style={{ left: frameDrop.frame * pixelsPerFrame }}
            aria-hidden="true"
          />
        )}
      </div>
    </div>
  );
}

type SaveScoreChannel = NonNullable<StudioScoreProps['onEditChannel']>;
type ScoreChannelAction = Extract<StudioScoreChannelChange, { kind: 'add' | 'move' }>;

function ScoreChannelRenameDialog({
  channel,
  onEditChannel,
  close,
}: {
  channel: ScoreChannel;
  onEditChannel: SaveScoreChannel;
  close: () => void;
}) {
  const [name, setName] = useState(channel.name);
  const { error, clearError, save, saving } = useScoreDraftSave();
  const errorId = useId();
  const input = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    if (error) input.current?.focus();
  }, [error]);
  return (
    <Modal title="Rename Score channel" close={close} dismissible={!saving}>
      <form
        noValidate
        aria-busy={saving || undefined}
        onSubmit={(event) => {
          event.preventDefault();
          void save(() => onEditChannel({ kind: 'rename', original: channel, name }), close);
        }}
      >
        <label className="field">
          Channel name
          <input
            ref={input}
            autoComplete="off"
            data-modal-initial-focus
            required
            disabled={saving}
            value={name}
            aria-invalid={!!error || undefined}
            aria-describedby={error ? errorId : undefined}
            onChange={(event) => {
              setName(event.currentTarget.value);
              clearError();
            }}
          />
        </label>
        {error && (
          <p id={errorId} className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button type="button" disabled={saving} onClick={close}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={saving}>
            Save name
          </button>
        </div>
      </form>
    </Modal>
  );
}

function ScorePlacementPreferences({
  stillDurationFrames,
  loading,
  unavailable,
  save,
  close,
}: NonNullable<StudioScoreProps['placementPreferences']> & { close: () => void }) {
  const [edited, setEdited] = useState<string>();
  const draft = edited ?? stillDurationFrames?.toString() ?? '';
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const description = useId();
  const errorId = `${description}-error`;
  const blocked = loading || unavailable || saving;

  async function submit() {
    const frames = readStudioStillSpanDuration(Number(draft));
    if (input.current?.validity.badInput || (draft && frames === undefined)) {
      setError('Enter a positive whole number of frames or leave the field blank.');
      input.current?.focus();
      return;
    }
    setSaving(true);
    setError('');
    try {
      await save(frames);
      close();
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'The preference could not be saved.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title="Score placement preferences" close={close} dismissible={!saving}>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!blocked) void submit();
        }}
      >
        <label className="field">
          New sprite duration (frames)
          <input
            data-modal-initial-focus
            ref={input}
            type="number"
            min={1}
            step={1}
            value={draft}
            readOnly={blocked}
            onChange={(event) => {
              setEdited(event.currentTarget.value);
              setError('');
            }}
            aria-invalid={!!error || undefined}
            aria-describedby={error ? `${description} ${errorId}` : description}
          />
        </label>
        <p id={description} className="muted">
          Applies to new still artwork in this workspace. Leave blank for the usual placement
          lengths.
        </p>
        {loading && <p role="status">Loading placement preferences…</p>}
        {unavailable && <p role="alert">The saved placement preferences could not be loaded.</p>}
        {error && (
          <p id={errorId} className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button type="button" disabled={saving} onClick={close}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={blocked}>
            Save preferences
          </button>
        </div>
      </form>
    </Modal>
  );
}

function ScoreChannelHeader({
  channel: { id, name },
  selected,
  hidden,
  soloChannelId,
  onSelect,
  onToggleHidden,
  onToggleSolo,
}: {
  channel: ScoreChannel;
  selected: boolean;
  hidden: boolean;
  soloChannelId?: string;
  onSelect?: (channelId: string) => void;
  onToggleHidden?: (channelId: string) => void;
  onToggleSolo?: (channelId: string) => void;
}) {
  const solo = soloChannelId === id;
  const previewHidden = soloChannelId ? !solo : hidden;
  return (
    <div className="studio-score-channel-header" data-preview-hidden={previewHidden || undefined}>
      {onSelect ? (
        <button
          type="button"
          className="studio-score-channel-name"
          title={name}
          aria-label={`Select channel ${name}`}
          aria-pressed={selected}
          onClick={() => onSelect(id)}
        >
          {name}
        </button>
      ) : (
        <span className="studio-score-channel-name" title={name}>
          {name}
        </span>
      )}
      {onToggleHidden && (
        <button
          type="button"
          className="studio-score-channel-toggle"
          aria-label={`Hide channel ${name}`}
          title={
            onToggleSolo
              ? 'Toggle channel visibility in the Stage editor (Alt/Option-click to solo)'
              : 'Toggle channel visibility in the Stage editor'
          }
          aria-pressed={hidden}
          onClick={(event) => {
            if (event.altKey && onToggleSolo) onToggleSolo(id);
            else onToggleHidden(id);
          }}
        >
          {hidden ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
        </button>
      )}
      {onToggleSolo && (
        <button
          type="button"
          className="studio-score-channel-toggle"
          aria-label={`Solo channel ${name}`}
          title={solo ? 'Clear channel solo' : 'Solo channel in the Stage editor'}
          aria-pressed={solo}
          onClick={() => onToggleSolo(id)}
        >
          <Focus size={15} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

function sameRange(a: SpanRange, b: SpanRange): boolean {
  return a.channelId === b.channelId && a.firstFrame === b.firstFrame && a.endFrame === b.endFrame;
}

function offsetSpanRange(
  span: ScoreSpan,
  mode: DragMode,
  frames: number,
  channelId = span.channelId,
): StudioSpanRangeEdit {
  return {
    spanId: span.id,
    channelId,
    firstFrame: span.firstFrame + (mode === 'end' ? 0 : frames),
    endFrame: span.endFrame + (mode === 'start' ? 0 : frames),
  };
}

function offsetRanges(
  timeline: ScoreTimeline,
  spans: ScoreSpan[],
  mode: DragMode,
  frames: number,
  rows: number,
  endLimits?: ReadonlyMap<string, { min: number; max: number }>,
): StudioSpanRangeEdit[] {
  const { scene, channels, channelIndices } = timeline;
  if (!scene) return [];
  const leftLimit = Math.max(
    ...spans.map(({ firstFrame, endFrame }) =>
      mode === 'end' ? firstFrame + 1 - endFrame : -firstFrame,
    ),
  );
  const rightLimit = Math.min(
    ...spans.map(({ firstFrame, endFrame }) =>
      mode === 'start' ? endFrame - 1 - firstFrame : scene.frameCount - endFrame,
    ),
  );
  let frameOffset = clamp(frames, leftLimit, rightLimit);
  // Right-edge gestures stop the entire selection at the first obstacle.
  if (mode === 'end' && endLimits) {
    for (const span of spans) {
      const bounds = endLimits.get(span.id)!;
      frameOffset = clamp(frameOffset, bounds.min - span.endFrame, bounds.max - span.endFrame);
    }
  }
  const rowIndices = spans.map(({ channelId }) => channelIndices.get(channelId)!);
  const rowOffset =
    mode === 'move'
      ? clamp(rows, -Math.min(...rowIndices), channels.length - 1 - Math.max(...rowIndices))
      : 0;
  return spans.map((span, index) =>
    offsetSpanRange(span, mode, frameOffset, channels[rowIndices[index] + rowOffset].id),
  );
}

// Traverse from the last start so the next occupied frame on either the same
// channel or the same sprite is available without scanning during pointermove.
function scoreEndLimits(timeline: ScoreTimeline, tracks: StudioProjectV1['tracks']) {
  const bounds = new Map<string, { min: number; max: number }>();
  const nextChannel = new Map<string, number>();
  const nextSprite = new Map<string, number>();
  const last = timeline.scene?.frameCount ?? 0;
  for (const { id, channelId, spriteId, firstFrame } of [...timeline.spans.values()].sort(
    (a, b) => b.firstFrame - a.firstFrame,
  )) {
    bounds.set(id, {
      min: firstFrame + 1,
      max: Math.min(nextChannel.get(channelId) ?? last, nextSprite.get(spriteId) ?? last),
    });
    nextChannel.set(channelId, firstFrame);
    nextSprite.set(spriteId, firstFrame);
  }
  for (const { spanId, keyframes } of tracks ?? []) {
    const limit = bounds.get(spanId);
    if (!limit) continue;
    const start = timeline.spans.get(spanId)!.firstFrame;
    for (const { frame } of keyframes) limit.min = Math.max(limit.min, start + frame + 1);
  }
  return bounds;
}

function scoreTimeline(
  scenes: StudioProjectV1['scenes'],
  allChannels: StudioProjectV1['channels'],
  allSpans: StudioProjectV1['spans'],
  sceneId: string,
): ScoreTimeline {
  const scene = scenes.find(({ id }) => id === sceneId);
  const channels = allChannels.filter((channel) => channel.sceneId === sceneId);
  const channelIndices = new Map(channels.map(({ id }, index) => [id, index]));
  const spansByChannel = new Map<string, ScoreSpan[]>(channels.map(({ id }) => [id, []]));
  const spans = new Map<string, ScoreSpan>();
  for (const span of allSpans) {
    const channelSpans = spansByChannel.get(span.channelId);
    if (!channelSpans) continue;
    channelSpans.push(span);
    spans.set(span.id, span);
  }
  return { scene, channels, channelIndices, spansByChannel, spans };
}

function spanStyle(
  range: Pick<SpanRange, 'firstFrame' | 'endFrame'>,
  pixelsPerFrame: number,
): CSSProperties {
  return {
    left: range.firstFrame * pixelsPerFrame,
    width: (range.endFrame - range.firstFrame) * pixelsPerFrame,
  };
}

type SaveScoreSpans = NonNullable<StudioScoreProps['onEditSpans']>;
type ScoreSpanMovement = {
  change: StudioScoreSpanChange;
  documentSession: number;
  action: 'move' | 'trim' | 'scale';
  keyboardSpanId?: string;
  trigger?: HTMLButtonElement;
};
type ScoreSpanKeyMove = {
  mode: 'move' | 'end';
  anchorId: string;
  spanIds: string[];
  frames: number;
  rows: number;
  documentSession: number;
  sceneId: string;
};

function hasSpanAnimation(spans: readonly ScoreSpan[], tracks: readonly StudioTrack[]) {
  return (
    spans.some(({ castFrames }) => castFrames?.length) ||
    tracks.some(({ keyframes }) => keyframes.length > 0)
  );
}

function ScoreSpanDraftError({
  error,
  alert,
  discard,
}: {
  error: string;
  alert: RefObject<HTMLParagraphElement | null>;
  discard: () => void;
}) {
  return (
    <div className="studio-score-span-draft-error">
      <p className="studio-score-error" role="alert" tabIndex={-1} ref={alert}>
        {error}
      </p>
      <button
        type="button"
        className="studio-action-icon"
        aria-label="Discard span draft"
        title="Discard span draft"
        onClick={discard}
      >
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  );
}

function sourceFrameCount(project: StudioProjectV1, content?: CastContent) {
  if (content?.kind !== 'media') return;
  const asset = project.mediaAssets?.find(({ id }) => id === content.assetId);
  return asset && studioMediaFrameCount(asset);
}

function ScoreRangeEditor({
  span,
  allowMoveable,
  exchangeProject,
  currentFrame,
  channels,
  sceneId,
  frameCount,
  tracks,
  onEditSpans,
  onRemoveSpan,
  videoFrames,
  busy,
}: {
  span: ScoreSpan;
  allowMoveable: boolean;
  exchangeProject?: StudioProjectV1;
  currentFrame: number;
  channels: ScoreChannel[];
  sceneId: string;
  frameCount: number;
  tracks: readonly StudioTrack[];
  onEditSpans: SaveScoreSpans;
  onRemoveSpan?: StudioScoreProps['onRemoveSpan'];
  videoFrames?: number;
  busy: boolean;
}) {
  const { alert, error, clearError, save, saving } = useScoreDraftSave();
  const base = {
    original: span,
    tracks,
    channelId: span.channelId,
    ...scoreRangeDraft(span, span.sourceOffsetFrames),
    volume: String((span.mediaVolume ?? 1) * 100),
  };
  const [draft, setDraft] = useState<typeof base>();
  const [exchange, setExchange] = useState<{
    project: StudioProjectV1;
    span: ScoreSpan;
    initialFrame: number;
  }>();
  const fields = draft ?? base;
  const disabled = busy || saving;
  const video = videoFrames !== undefined;
  const offset = Number(fields.sourceIn);
  const offsetChanged = video && offset !== (fields.original.sourceOffsetFrames ?? 0);
  const range = {
    channelId: fields.channelId,
    firstFrame: Number(fields.firstFrame),
    endFrame: Number(fields.endFrame),
    ...(offsetChanged && { sourceOffsetFrames: offset }),
  };
  const volume = Number(fields.volume) / 100;
  const volumeChanged = video && Number(fields.volume) !== (fields.original.mediaVolume ?? 1) * 100;
  const changed = !sameRange(fields.original, range) || volumeChanged || offsetChanged;
  const hasAnimation = hasSpanAnimation([fields.original], fields.tracks);
  const canScale =
    fields.firstFrame !== '' &&
    Number.isSafeInteger(range.firstFrame) &&
    Number.isSafeInteger(range.endFrame) &&
    range.firstFrame >= 0 &&
    range.firstFrame < range.endFrame &&
    range.endFrame <= frameCount &&
    range.endFrame - range.firstFrame !== fields.original.endFrame - fields.original.firstFrame;

  function commit(kind: 'range' | 'scale') {
    const target = {
      sceneId,
      originals: [fields.original],
      edits: [{ spanId: span.id, ...range }],
      ...(volumeChanged && { mediaVolume: volume }),
    };
    const change: StudioScoreSpanChange =
      kind === 'scale' ? { ...target, kind, tracks: fields.tracks } : { ...target, kind };
    void save(
      () => onEditSpans(change),
      () => setDraft(undefined),
    );
  }

  return (
    <form
      aria-label="Selected Score span"
      aria-busy={saving || undefined}
      className="studio-score-range"
      onSubmit={(event) => {
        event.preventDefault();
        if (!disabled && changed && event.currentTarget.checkValidity()) commit('range');
      }}
    >
      <label>
        Channel
        <select
          value={fields.channelId}
          disabled={disabled}
          onChange={(event) => setDraft({ ...fields, channelId: event.target.value })}
        >
          {!channels.some(({ id }) => id === fields.channelId) && (
            <option value={fields.channelId} disabled>
              Unavailable channel
            </option>
          )}
          {channels.map((channel) => (
            <option key={channel.id} value={channel.id}>
              {channel.name}
            </option>
          ))}
        </select>
      </label>
      <ScoreRangeFields
        fields={fields}
        frameCount={frameCount}
        sourceFrames={videoFrames}
        offset={fields.original.sourceOffsetFrames}
        onChange={(next) => setDraft({ ...fields, ...next })}
        disabled={disabled}
      />
      {video && (
        <label>
          Video volume (%)
          <input
            type="number"
            min={0}
            max={100}
            step="any"
            required
            disabled={disabled}
            value={fields.volume}
            onChange={(event) => setDraft({ ...fields, volume: event.target.value })}
          />
        </label>
      )}
      {allowMoveable && (
        <StudioSpanMoveable
          span={span}
          sceneId={sceneId}
          onEditSpans={onEditSpans}
          disabled={disabled}
          rangePending={changed}
        />
      )}
      {exchangeProject && (
        <button
          type="button"
          aria-haspopup="dialog"
          disabled={disabled || changed}
          title={changed ? 'Apply the range first.' : 'Exchange Cast Member at a Score frame'}
          onClick={() =>
            setExchange({ project: exchangeProject, span, initialFrame: currentFrame })
          }
        >
          <ArrowRightLeft size={15} aria-hidden="true" />
          Exchange Cast Member
        </button>
      )}
      {exchange && (
        <Suspense fallback={<span role="status">Opening…</span>}>
          <StudioCastExchange
            {...exchange}
            sceneId={sceneId}
            onEditSpans={onEditSpans}
            close={() => setExchange(undefined)}
          />
        </Suspense>
      )}
      <button
        type="submit"
        disabled={disabled || !changed}
        title={hasAnimation ? 'Keep keyframe and Cast exchange offsets' : undefined}
      >
        Apply range
      </button>
      {hasAnimation && (
        <button
          type="button"
          disabled={disabled || !canScale}
          title="Fit keyframes and Cast exchanges to the new span duration"
          onClick={(event) => {
            if (event.currentTarget.form?.reportValidity()) commit('scale');
          }}
        >
          Scale animation
        </button>
      )}
      {onRemoveSpan && (
        <button
          type="button"
          className="studio-action-icon"
          aria-label="Remove span"
          title="Remove span"
          disabled={disabled}
          onClick={() => onRemoveSpan(span.id)}
        >
          <Trash2 size={16} aria-hidden="true" />
        </button>
      )}
      {error && (
        <ScoreSpanDraftError
          error={error}
          alert={alert}
          discard={() => {
            setDraft(undefined);
            clearError();
          }}
        />
      )}
    </form>
  );
}

function ScoreEdgeOffsetForm({
  action,
  disabled,
  onEdit,
}: {
  action: 'Trim' | 'Scale';
  disabled: boolean;
  onEdit: (edge: SpanEdge, frames: number) => void;
}) {
  return (
    <form
      className="studio-score-range"
      aria-label={`${action} selected spans`}
      onSubmit={(event) => {
        event.preventDefault();
        if (disabled) return;
        const fields = new FormData(event.currentTarget);
        const frames = Number(fields.get('frames'));
        if (Number.isSafeInteger(frames))
          onEdit(fields.get('edge') === 'start' ? 'start' : 'end', frames);
      }}
    >
      <label>
        {action} edge
        <select name="edge" disabled={disabled}>
          <option value="start">Start</option>
          <option value="end">End</option>
        </select>
      </label>
      <label>
        {action} by frames
        <input type="number" name="frames" step="1" defaultValue="0" required disabled={disabled} />
      </label>
      <button type="submit" disabled={disabled}>
        Apply {action.toLowerCase()}
      </button>
    </form>
  );
}

function ScoreGroupEditor({
  sceneId,
  timeline,
  spans,
  tracks,
  busy,
  onEditSpans,
  onClear,
  onRemovePrimary,
}: {
  sceneId: string;
  timeline: ScoreTimeline;
  spans: ScoreSpan[];
  tracks: readonly StudioTrack[];
  busy: boolean;
  onEditSpans: SaveScoreSpans;
  onClear: () => void;
  onRemovePrimary?: () => void;
}) {
  const { alert, error, clearError, save, saving } = useScoreDraftSave();
  const root = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<{
    timeline: ScoreTimeline;
    spans: ScoreSpan[];
    tracks: readonly StudioTrack[];
  }>();
  const fields = draft ?? { timeline, spans, tracks };
  const disabled = busy || saving;
  const canScale = hasSpanAnimation(fields.spans, fields.tracks);
  function commit(kind: 'range' | 'scale', mode: DragMode, frames: number, rows = 0) {
    const edits =
      kind === 'scale'
        ? fields.spans.map((span) => offsetSpanRange(span, mode, frames))
        : offsetRanges(fields.timeline, fields.spans, mode, frames, rows);
    if (!edits.some((edit, index) => !sameRange(edit, fields.spans[index]))) return;
    const target = { sceneId, originals: fields.spans, edits };
    const change: StudioScoreSpanChange =
      kind === 'scale' ? { ...target, kind, tracks: fields.tracks } : { ...target, kind };
    void save(
      () => onEditSpans(change),
      () => setDraft(undefined),
    );
  }
  return (
    <div
      ref={root}
      className="studio-score-group-editor"
      role="group"
      aria-label="Selected Score spans"
      aria-busy={saving || undefined}
      onChange={() => {
        if (!draft) setDraft(fields);
      }}
    >
      <div className="studio-score-group-actions">
        <span role="status">{spans.length} spans selected</span>
        <button
          type="button"
          className="studio-action-icon"
          aria-label="Clear extra spans"
          title="Clear extra spans"
          disabled={disabled}
          onClick={onClear}
        >
          <ListMinus size={16} aria-hidden="true" />
        </button>
        {onRemovePrimary && (
          <button
            type="button"
            className="studio-action-icon"
            aria-label="Remove primary span"
            title="Remove primary span"
            disabled={disabled}
            onClick={onRemovePrimary}
          >
            <Trash2 size={16} aria-hidden="true" />
          </button>
        )}
      </div>
      <form
        className="studio-score-range"
        onSubmit={(event) => {
          event.preventDefault();
          if (disabled) return;
          const fields = new FormData(event.currentTarget);
          const frames = Number(fields.get('frames'));
          const rows = Number(fields.get('rows'));
          if (Number.isSafeInteger(frames) && Number.isSafeInteger(rows))
            commit('range', 'move', frames, rows);
        }}
      >
        <label>
          Move by frames
          <input
            type="number"
            name="frames"
            step="1"
            defaultValue="0"
            required
            disabled={disabled}
          />
        </label>
        <label>
          Move by channels
          <input type="number" name="rows" step="1" defaultValue="0" required disabled={disabled} />
        </label>
        <button type="submit" disabled={disabled}>
          Apply move
        </button>
      </form>
      <ScoreEdgeOffsetForm
        action="Trim"
        disabled={disabled}
        onEdit={(edge, frames) => commit('range', edge, frames)}
      />
      {canScale && (
        <ScoreEdgeOffsetForm
          action="Scale"
          disabled={disabled}
          onEdit={(edge, frames) => commit('scale', edge, frames)}
        />
      )}
      {error && (
        <ScoreSpanDraftError
          error={error}
          alert={alert}
          discard={() => {
            root.current?.querySelectorAll('form').forEach((form) => form.reset());
            setDraft(undefined);
            clearError();
          }}
        />
      )}
    </div>
  );
}

function parsePointFrame(value: string, lastFrame: number) {
  const frame = Number(value);
  return value !== '' && Number.isSafeInteger(frame) && frame >= 0 && frame <= lastFrame
    ? frame
    : undefined;
}

function ScorePointEditorForm({
  label,
  pointId,
  frame,
  lastFrame,
  canSave,
  onFrameChange,
  onSave,
  onRemove,
  removeLabel,
  onClose,
  children,
}: {
  label: 'Tempo' | 'Palette' | 'Transition';
  removeLabel?: string;
  pointId?: string;
  frame: string;
  lastFrame: number;
  canSave: boolean;
  onFrameChange: (frame: string) => void;
  onSave: (id: string) => Promise<void>;
  onRemove?: () => Promise<void>;
  onClose: (removed?: boolean, savedPointId?: string) => void;
  children: ReactNode;
}) {
  const name = label.toLowerCase();
  const title = `${pointId ? 'Edit' : 'Add'} ${label === 'Transition' ? name : name + ' point'}`;
  const newPointId = useRef<string>(undefined);
  const { alert, error, save, saving } = useScoreDraftSave();

  const removeAction = removeLabel ?? `Remove ${name} point`;
  return createPortal(
    <Modal
      title={title}
      className="studio-score-point-dialog"
      dismissible={!saving}
      close={() => onClose()}
    >
      <form
        aria-label={`${label} point`}
        aria-busy={saving || undefined}
        onSubmit={(event) => {
          event.preventDefault();
          if (!canSave) return;
          const id = pointId ?? (newPointId.current ??= crypto.randomUUID());
          void save(
            () => onSave(id),
            () => onClose(false, id),
          );
        }}
      >
        <fieldset className="studio-score-point-form" disabled={saving}>
          <label>
            Frame
            <input
              type="number"
              min={0}
              max={lastFrame}
              step={1}
              required
              data-modal-initial-focus=""
              aria-label={`${label} frame`}
              value={frame}
              onChange={(event) => onFrameChange(event.currentTarget.value)}
            />
          </label>
          {children}
          {error && (
            <p className="studio-score-error" role="alert" tabIndex={-1} ref={alert}>
              {error}
            </p>
          )}
          <div className="studio-score-point-actions">
            {onRemove && (
              <button
                type="button"
                className="studio-action-icon"
                aria-label={removeAction}
                title={removeAction}
                onClick={() => void save(onRemove, () => onClose(true))}
              >
                <Trash2 size={16} aria-hidden="true" />
              </button>
            )}
            <button type="button" aria-label={`Cancel ${name} edit`} onClick={() => onClose()}>
              Cancel
            </button>
            <button
              className="primary"
              type="submit"
              disabled={!canSave}
              aria-label={`Save ${name} point`}
            >
              {saving ? 'Saving…' : 'Save'}
            </button>
          </div>
        </fieldset>
      </form>
    </Modal>,
    document.fullscreenElement ?? document.body,
  );
}

interface ScorePointEditorProps<Point> {
  sceneId: string;
  initialFrame: number;
  frameCount: number;
  point?: Point;
  onEdit: (edit: ScoreEntryEdit<Point>) => Promise<void>;
  onClose: (removed?: boolean, savedPointId?: string) => void;
}

function paletteDurationMs(value: string) {
  const seconds = value.trim().replace(',', '.');
  if (!/^(?:\d+|\d*\.\d{1,3})$/.test(seconds)) return;
  const ms = Math.round(Number(seconds) * 1000);
  if (ms >= 1 && ms <= studioScoreWaitDurationLimitMs) return ms;
}

function ScorePaletteEditor({
  selection,
  points = [],
  frameCount,
  onEdit,
  onClose,
}: {
  selection: Extract<PointEditorSelection, { kind: 'palette' }>;
  points?: StudioPalettePoint[];
  frameCount: number;
  onEdit: (change: StudioScoreEntryChange) => Promise<void>;
  onClose: ScorePointEditorProps<StudioPalettePoint>['onClose'];
}) {
  const { sceneId, initialFrame, original, expectedBase, palettes } = selection;
  const colors = (id: string) => {
    const content = palettes.find((palette) => palette.id === id)?.content;
    return content?.kind === 'palette' ? content.colors : [];
  };
  const [frame, setFrame] = useState(String(original?.frame ?? initialFrame));
  const [baseCastId, setBase] = useState(expectedBase ?? palettes[0]?.id ?? '');
  const [castId, setCastId] = useState(
    original?.castId ?? palettes.find(({ id }) => id !== baseCastId)?.id ?? baseCastId,
  );
  const [effect, setEffect] = useState(() => {
    if (original?.betweenMs) return 'between';
    if (original?.fadeFrames) return 'fade';
    return original?.cycle ? 'cycle' : 'switch';
  });
  const [duration, setDuration] = useState(String(original?.fadeFrames ?? 1));
  const [seconds, setSeconds] = useState(String((original?.betweenMs ?? 1000) / 1000));
  const [fadeVia, setFadeVia] = useState(original?.fadeVia);
  const fading = effect === 'fade' || effect === 'between';
  const betweenMs = paletteDurationMs(seconds);
  const errorId = useId();
  const lastIndex = colors(castId).length - 1;
  const [first, setFirst] = useState(String(original?.cycle?.first ?? 0));
  const [last, setLast] = useState(String(original?.cycle?.last ?? lastIndex));
  const [interval, setIntervalFrames] = useState(String(original?.cycle?.intervalFrames ?? 1));
  const [reverse, setReverse] = useState(original?.cycle?.reverse ?? false);
  const parsed = parsePointFrame(frame, frameCount - 1);
  let end = frameCount - 1;
  let error: string | undefined;
  if (parsed !== undefined) {
    for (const point of points) {
      if (point.sceneId !== sceneId || point.id === original?.id) continue;
      if (point.frame > parsed) end = Math.min(end, point.frame);
      else if (point.frame === parsed) error = 'This frame already has a palette point.';
      else if (point.frame + (point.fadeFrames ?? 0) > parsed)
        error = 'A palette fade is still in progress at this frame.';
    }
  }
  const maxDuration = end - (parsed ?? 0);
  const minDuration = fadeVia ? 2 : 1;
  const fadeFrames = Number(duration);
  const cycle = {
    first: Number(first),
    last: Number(last),
    intervalFrames: Number(interval),
    ...((reverse || original?.cycle?.reverse === false) && { reverse }),
  };
  if (!error && effect === 'between' && betweenMs === undefined)
    error = `Enter 0.001–${studioScoreWaitDurationLimitMs / 1000} seconds with up to three decimal places.`;
  if (
    !error &&
    effect === 'fade' &&
    (!Number.isSafeInteger(fadeFrames) || fadeFrames < minDuration || fadeFrames > maxDuration)
  )
    error =
      maxDuration < minDuration
        ? 'Choose an earlier start frame for the fade.'
        : fadeVia && fadeFrames < minDuration
          ? `Use at least two frames to fade through ${fadeVia}.`
          : `Choose ${minDuration}–${maxDuration} frames to finish the fade by frame ${end}.`;
  if (
    !error &&
    effect === 'cycle' &&
    (parsePointFrame(first, lastIndex) === undefined ||
      parsePointFrame(last, lastIndex) === undefined ||
      cycle.first >= cycle.last)
  )
    error = `Choose at least two consecutive colors from index 0 to ${lastIndex}.`;
  if (
    !error &&
    effect === 'cycle' &&
    (!Number.isSafeInteger(cycle.intervalFrames) || cycle.intervalFrames < 1)
  )
    error = 'Cycle every one or more whole frames.';
  const draft =
    parsed === undefined || !baseCastId || !castId || error
      ? undefined
      : {
          frame: parsed,
          sceneId,
          castId,
          ...(effect === 'fade' && { fadeFrames }),
          ...(effect === 'between' && { betweenMs }),
          ...(fading && fadeVia && { fadeVia }),
          ...(effect === 'cycle' && { cycle }),
        };
  const palettePicker = (name: string, value: string, choose: (next: string) => void) => (
    <label>
      {name}
      <select
        aria-label={name}
        value={value}
        onChange={(event) => choose(event.currentTarget.value)}
      >
        {palettes.map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
      <span className="studio-score-palette-strip" aria-hidden="true">
        {colors(value).map((color, index) => (
          <span key={index} style={{ backgroundColor: color }} title={`${index} · ${color}`} />
        ))}
      </span>
    </label>
  );
  return (
    <ScorePointEditorForm
      label="Palette"
      pointId={original?.id}
      frame={frame}
      lastFrame={frameCount - 1}
      canSave={
        !!draft &&
        (!original ||
          baseCastId !== expectedBase ||
          stableJson({ ...draft, id: original.id }) !== stableJson(original))
      }
      onFrameChange={setFrame}
      onSave={async (id) => {
        if (draft)
          await onEdit({
            kind: 'palette',
            palettes,
            expectedBase,
            baseCastId,
            edit: { point: { ...draft, id }, original },
          });
      }}
      onRemove={
        original
          ? () => onEdit({ kind: 'palette', palettes, expectedBase, edit: { original } })
          : expectedBase && !points.length
            ? () => onEdit({ kind: 'clearPalette', expectedBase })
            : undefined
      }
      removeLabel={original ? undefined : 'Clear movie palette'}
      onClose={onClose}
    >
      {palettes.length ? (
        <>
          <label>
            Palette effect
            <select value={effect} onChange={(event) => setEffect(event.currentTarget.value)}>
              <option value="switch">Switch</option>
              <option value="fade">Fade</option>
              <option value="between">Between frames</option>
              <option value="cycle">Cycle</option>
            </select>
          </label>
          {palettePicker('Movie palette', baseCastId, setBase)}
          {palettePicker('Palette', castId, (id) => {
            setCastId(id);
            setFirst('0');
            setLast(String(colors(id).length - 1));
          })}
          {effect === 'fade' && (
            <label>
              Fade duration (frames)
              <input
                type="number"
                min={minDuration}
                max={maxDuration}
                value={duration}
                required
                onChange={(event) => setDuration(event.currentTarget.value)}
              />
            </label>
          )}
          {effect === 'between' && (
            <label>
              Duration (seconds)
              <input
                inputMode="decimal"
                autoComplete="off"
                value={seconds}
                required
                aria-invalid={betweenMs === undefined || undefined}
                aria-describedby={betweenMs === undefined ? errorId : undefined}
                onChange={(event) => setSeconds(event.currentTarget.value)}
              />
            </label>
          )}
          {fading && (
            <label>
              Fade through
              <select
                value={fadeVia ?? 'direct'}
                onChange={(event) => {
                  const { value } = event.currentTarget;
                  setFadeVia(value === 'black' || value === 'white' ? value : undefined);
                }}
              >
                <option value="direct">Direct</option>
                <option value="black">Black</option>
                <option value="white">White</option>
              </select>
            </label>
          )}
          {effect === 'cycle' && (
            <>
              <label>
                First index
                <input
                  type="number"
                  min={0}
                  max={lastIndex - 1}
                  required
                  value={first}
                  onChange={(event) => setFirst(event.currentTarget.value)}
                />
              </label>
              <label>
                Last index
                <input
                  type="number"
                  min={1}
                  max={lastIndex}
                  required
                  value={last}
                  onChange={(event) => setLast(event.currentTarget.value)}
                />
              </label>
              <label>
                Interval (frames)
                <input
                  type="number"
                  min={1}
                  required
                  value={interval}
                  onChange={(event) => setIntervalFrames(event.currentTarget.value)}
                />
              </label>
              <label className="studio-score-palette-reverse">
                <input
                  type="checkbox"
                  checked={reverse}
                  onChange={(event) => setReverse(event.currentTarget.checked)}
                />
                Reverse
              </label>
            </>
          )}
          <span className="studio-score-source-hint">
            {effect === 'between'
              ? 'Score stays on this frame while the palette changes. Scrubbing shows the final colors.'
              : 'The movie palette matches original colors in every scene. The selected palette replaces matching colors by index, starting at 0.'}
          </span>
          {error && (
            <span id={errorId} className="studio-score-error" role="status">
              {error}
            </span>
          )}
        </>
      ) : (
        <span className="studio-score-source-hint" role="status">
          Create a palette in Cast first, then return to this frame.
        </span>
      )}
    </ScorePointEditorForm>
  );
}

function ScoreTempoEditor({
  sceneId,
  initialFrame,
  frameCount,
  point,
  onEdit,
  onWait,
  onClose,
}: ScorePointEditorProps<StudioTempoPoint> & {
  onWait: (frame: number, kind: ScoreWaitKind) => void;
}) {
  const [frame, setFrame] = useState(String(point?.frame ?? initialFrame));
  const savedRate = point?.fps !== undefined ? 'custom' : (point?.rate ?? 1);
  const [rate, setRate] = useState<StudioTempoRate | 'custom'>(savedRate);
  const [fpsText, setFpsText] = useState(() => String(studioTempoFps(point)));
  const fpsErrorId = useId();
  // Use either decimal separator even when the browser's locale differs from the keyboard.
  const decimal = fpsText.trim().replace(',', '.');
  const fps = /^\d+(?:\.\d+)?$/.test(decimal) ? Number(decimal) : NaN;
  const invalidFps = rate === 'custom' && !isStudioTempoFps(fps);
  const parsedFrame = parsePointFrame(frame, frameCount - 1);
  const changed =
    rate !== savedRate ||
    (rate === 'custom' && point?.fps !== fps) ||
    (point !== undefined && point.frame !== parsedFrame);
  return (
    <ScorePointEditorForm
      label="Tempo"
      pointId={point?.id}
      frame={frame}
      lastFrame={frameCount - 1}
      canSave={parsedFrame !== undefined && !invalidFps && (!point || changed)}
      onFrameChange={setFrame}
      onSave={async (id) => {
        if (parsedFrame === undefined || invalidFps) return;
        const speed = rate === 'custom' ? { fps } : { rate };
        await onEdit({ point: { id, sceneId, frame: parsedFrame, ...speed }, original: point });
      }}
      onRemove={point && (() => onEdit({ original: point }))}
      onClose={onClose}
    >
      <label>
        Tempo rate
        <select
          value={rate}
          onChange={(event) => {
            if (event.currentTarget.value === 'custom') return setRate('custom');
            const value = Number(event.currentTarget.value);
            if (isStudioTempoRate(value)) setRate(value);
          }}
        >
          {studioTempoRates.map((rateChoice) => (
            <option key={rateChoice} value={rateChoice}>
              {rateChoice}× · {(rateChoice * studioScoreTicksPerSecond) / studioScoreFrameTicks} fps
            </option>
          ))}
          <option value="custom">Custom fps</option>
        </select>
      </label>
      {rate === 'custom' && (
        <label className="studio-score-point-wide">
          Frames per second
          <input
            inputMode="decimal"
            autoComplete="off"
            required
            value={fpsText}
            aria-invalid={invalidFps || undefined}
            aria-describedby={invalidFps ? fpsErrorId : undefined}
            onChange={(event) => setFpsText(event.currentTarget.value)}
          />
        </label>
      )}
      {invalidFps && (
        <span id={fpsErrorId} className="studio-score-error" role="status">
          Enter a frame rate from {studioTempoMinFps} to {studioTempoMaxFps} fps.
        </span>
      )}
      <label className="studio-score-point-wide">
        Wait cue
        <select
          value=""
          disabled={parsedFrame === undefined || invalidFps || changed}
          onChange={(event) => {
            const option = scoreWaitOptions.find(
              ({ value }) => value === event.currentTarget.value,
            );
            if (parsedFrame !== undefined && option) onWait(parsedFrame, option.value);
          }}
        >
          <option value="" disabled>
            Open a cue at this frame…
          </option>
          {scoreWaitOptions.map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
    </ScorePointEditorForm>
  );
}

const areaFields = [
  ['x', 'Left (%)'],
  ['y', 'Top (%)'],
  ['width', 'Width (%)'],
  ['height', 'Height (%)'],
] as const;

function ScoreTransitionEditor({
  sceneId,
  scenes,
  stageFrame,
  initialFrame,
  initialDuration,
  frameCount,
  point,
  onEdit,
  onClose,
}: ScorePointEditorProps<StudioTransitionPoint> & {
  initialDuration: number;
  scenes: StudioProjectV1['scenes'];
  stageFrame: StudioProjectV1['stageFrame'];
}) {
  const [frame, setFrame] = useState(String(point?.frame ?? initialFrame));
  const [duration, setDuration] = useState(String(point?.durationFrames ?? initialDuration));
  const [kind, setKind] = useState<StudioTransitionPoint['kind']>(point?.kind ?? 'fadeIn');
  const [direction, setDirection] = useState<StudioTransitionDirection>(point?.direction ?? 'left');
  const [sourceSceneId, setSourceSceneId] = useState(point?.from?.sceneId ?? '');
  const [sourceFrame, setSourceFrame] = useState(String(point?.from?.frame ?? 0));
  const [customArea, setCustomArea] = useState(!!point?.area);
  const [bounds, setBounds] = useState({
    x: String(point?.area?.x ?? 25),
    y: String(point?.area?.y ?? 25),
    width: String(point?.area?.width ?? 50),
    height: String(point?.area?.height ?? 50),
  });
  const directional = kind === 'wipe' || kind === 'push';
  const picture = directional || kind === 'dissolve';
  const { widthPx, heightPx } = stageFrame ?? defaultStudioStageFrame;
  const aspect = widthPx / heightPx;
  const source = scenes.find(({ id }) => id === sourceSceneId);
  const explicit = picture && !!sourceSceneId;
  const parsedSource = source && parsePointFrame(sourceFrame, source.frameCount - 1);
  const area: StudioTransitionArea = {
    x: parseFloat(bounds.x),
    y: parseFloat(bounds.y),
    width: parseFloat(bounds.width),
    height: parseFloat(bounds.height),
  };
  const validArea =
    area.x >= 0 &&
    area.x < 100 &&
    area.width > 0 &&
    area.x + area.width <= 100 &&
    area.y >= 0 &&
    area.y < 100 &&
    area.height > 0 &&
    area.y + area.height <= 100;
  const lastFrame = frameCount - 2;
  const parsedFrame = parsePointFrame(frame, lastFrame);
  const durationFrames = Number(duration);
  const maxDuration = parsedFrame === undefined ? undefined : frameCount - 1 - parsedFrame;
  const draft =
    parsedFrame !== undefined &&
    Number.isSafeInteger(durationFrames) &&
    durationFrames >= 1 &&
    parsedFrame + durationFrames < frameCount &&
    (!explicit || parsedSource !== undefined) &&
    (!picture || !customArea || validArea)
      ? {
          sceneId,
          frame: parsedFrame,
          durationFrames,
          kind,
          ...(directional &&
            (direction !== 'left' || point?.direction || point?.kind !== kind) && { direction }),
          ...(explicit &&
            parsedSource !== undefined && {
              from: { sceneId: sourceSceneId, frame: parsedSource },
            }),
          ...(picture && customArea && { area }),
        }
      : undefined;
  const canSave =
    !!draft && (!point || stableJson({ ...draft, id: point.id }) !== stableJson(point));
  return (
    <ScorePointEditorForm
      label="Transition"
      pointId={point?.id}
      frame={frame}
      lastFrame={lastFrame}
      canSave={canSave}
      onFrameChange={setFrame}
      onSave={async (id) => {
        if (draft) await onEdit({ point: { id, ...draft }, original: point });
      }}
      onRemove={point && (() => onEdit({ original: point }))}
      onClose={onClose}
    >
      <label>
        Duration (frames)
        <input
          aria-label="Transition duration (frames)"
          type="number"
          min={1}
          max={maxDuration}
          step={1}
          required
          value={duration}
          onChange={(event) => setDuration(event.currentTarget.value)}
        />
      </label>
      <label className={directional ? undefined : 'studio-score-point-wide'}>
        Kind
        <select
          aria-label="Transition kind"
          value={kind}
          onChange={(event) => {
            const value = event.currentTarget.value;
            const next = studioTransitionKinds.find((candidate) => candidate === value);
            if (next !== undefined) setKind(next);
          }}
        >
          {studioTransitionKinds.map((choice) => (
            <option key={choice} value={choice}>
              {studioTransitionLabels[choice]}
            </option>
          ))}
        </select>
      </label>
      {directional && (
        <label>
          Direction
          <select
            aria-label="Transition direction"
            value={direction}
            onChange={(event) => {
              const next = studioTransitionDirections.find((d) => d === event.currentTarget.value);
              if (next) setDirection(next);
            }}
          >
            {studioTransitionDirections.map((choice) => (
              <option key={choice} value={choice}>
                {choice[0].toUpperCase() + choice.slice(1)}
              </option>
            ))}
          </select>
        </label>
      )}
      {picture && (
        <>
          <label className={explicit ? undefined : 'studio-score-point-wide'}>
            Source scene
            <select
              value={sourceSceneId}
              onChange={(event) => {
                const id = event.currentTarget.value;
                setSourceSceneId(id);
                const scene = scenes.find((item) => item.id === id);
                if (scene) setSourceFrame(String(scene.frameCount - 1));
              }}
            >
              <option value="">{parsedFrame === 0 ? 'Empty Stage' : 'Previous frame'}</option>
              {scenes.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          {explicit && (
            <label>
              Source frame
              <input
                type="number"
                min={0}
                max={source && source.frameCount - 1}
                required
                value={sourceFrame}
                onChange={(event) => setSourceFrame(event.currentTarget.value)}
              />
            </label>
          )}
          {explicit && sourceSceneId !== sceneId && (
            <small className="studio-score-source-hint">
              {source
                ? 'Publishing this transition includes the entire source scene in Player.'
                : 'Choose a source scene that still exists.'}
            </small>
          )}
          <label>
            Transition area
            <select
              value={customArea ? 'custom' : 'stage'}
              onChange={(event) => setCustomArea(event.currentTarget.value === 'custom')}
            >
              <option value="stage">Whole Stage</option>
              <option value="custom">Custom</option>
            </select>
          </label>
          <svg
            className="studio-score-transition-area"
            aria-hidden="true"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            style={{
              width: `${Math.min(5, 3 * aspect)}rem`,
              height: `${Math.min(3, 5 / aspect)}rem`,
            }}
          >
            {!customArea || validArea ? (
              <rect
                x={customArea ? area.x : 0}
                y={customArea ? area.y : 0}
                width={customArea ? area.width : 100}
                height={customArea ? area.height : 100}
              />
            ) : null}
          </svg>
          {customArea &&
            areaFields.map(([key, label]) => (
              <label key={key}>
                {label}
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="any"
                  required
                  value={bounds[key]}
                  onChange={(event) => setBounds({ ...bounds, [key]: event.currentTarget.value })}
                />
              </label>
            ))}
          {customArea && !validArea && (
            <small role="status" className="studio-score-point-wide">
              Use positive dimensions and keep the rectangle within the Stage.
            </small>
          )}
        </>
      )}
    </ScorePointEditorForm>
  );
}

export function StudioScore({
  windowId = 'score',
  rowSelection,
  project,
  windowDrag,
  diagramId,
  documentSession = 0,
  sceneId,
  playheadFrame,
  previewFrame,
  selectedSpriteId,
  selectedSpanId,
  spanSelection: sharedSpanSelection,
  keyframeSelection: sharedKeyframeSelection,
  castUsage,
  stagePlacementToReveal,
  hiddenChannelIds,
  soloChannelId,
  spriteClipboardAvailable,
  scoreSequenceSaving = false,
  frameClipboard,
  onEditFrames,
  onLoopFrames,
  loopRange,
  onSelect,
  onKeyframeSelectionChange,
  onSpanSelectionChange,
  onSelectChannel,
  onOpenSpanScript,
  onCopySprites,
  onPasteSprites,
  onReverseSequence,
  onSpaceToTime,
  onFilmLoop,
  allowMoveable = true,
  onTweenPosition,
  onRecordMotion,
  onEditChannel,
  onEditSpans,
  onRemoveSpan,
  onDeletePlacement,
  onRemoveChannel,
  effectsLanesHidden = false,
  onSetEffectsLanesHidden,
  placementPreferences,
  onToggleChannelHidden,
  onToggleChannelSolo,
  onDropCast,
  onDropAudio,
  onDropBehavior,
  onPreviewFrame,
  onSelectFrameBehavior,
  onEditKeyframe,
  onMoveKeyframe,
  onEditScoreEntry,
}: StudioScoreProps) {
  const heading = useId();
  const shortcuts = useId();
  const rulerHelp = useId();
  const scoreEditButton = useRef<HTMLButtonElement>(null);
  const transitionPlacement = useRef<HTMLButtonElement>(null);
  const lastScoreFocus = useRef<HTMLElement>(undefined);
  const appliedStageKeyframe = useRef<StudioScoreKeyframeSelection | undefined>(undefined);
  const eventEditorFocus = useRef<{
    trigger: HTMLButtonElement;
    addButton: HTMLButtonElement | null;
  }>(undefined);
  const scrollport = useRef<HTMLDivElement>(null);
  const pendingPasteFocus = useRef<string>(undefined);
  const revealedStagePlacement = useRef<string>(undefined);
  const activeDocumentSession = useRef(documentSession);
  const activeSceneId = useRef(sceneId);
  const eventMoveWrite = useRef<ScoreEventMove>(undefined);
  const pendingSpanKeys = useRef<ScoreSpanKeyMove[]>([]);
  const visible = useContext(StudioDockPanelVisibility);
  const tracks = useRef(new Map<string, HTMLDivElement>());
  const gesture = useRef<SpanDrag>(undefined);
  const pendingTouchTap = useRef<string>(undefined);
  const scrub = useRef<{ sceneId: string; pointerId: number; frame: number }>(undefined);
  const rulerAnchor = useRef<{ ruler: HTMLElement; top: number }>(undefined);
  const keyboardFrame = useRef<{ sceneId: string; frame: number }>(undefined);
  const zoomScroll = useRef<number>(undefined);
  const [zoom, setZoom] = useState(100);
  const [selectedPoint, setSelectedPoint] = useState<{ kind: PointKind; id: string }>();
  const [pointEditor, setPointEditor] = useState<PointEditorSelection>();
  const [eventMove, setEventMove] = useState<ScoreEventMove>();
  const [spanMovement, setSpanMovement] = useState<ScoreSpanMovement>();
  const spanMovementSave = useScoreDraftSave();
  const activeSpanMovement =
    spanMovement?.change.sceneId === sceneId && spanMovement.documentSession === documentSession
      ? spanMovement
      : undefined;
  const [localChannel, setSelectedChannelId] = useState<string>();
  const selectedChannelId = rowSelection ? rowSelection.channelId : localChannel;
  const [channelRename, setChannelRename] = useState<ScoreChannel>();
  const [channelAction, setChannelAction] = useState<{
    change: ScoreChannelAction;
    documentSession: number;
  }>();
  const channelSave = useScoreDraftSave();
  const activeChannelAction =
    channelAction?.change.sceneId === sceneId && channelAction.documentSession === documentSession
      ? channelAction.change
      : undefined;
  const [editingPlacementPreferences, setEditingPlacementPreferences] = useState(false);
  const [localAudio, setLocalAudio] = useState<string>();
  const selectedAudioId = rowSelection ? rowSelection.audioId : localAudio;
  const setSelectedAudioId = rowSelection?.setAudioId ?? setLocalAudio;
  const [revealedCastAudioId, setRevealedCastAudioId] = useState<string>();
  const [localKeyframeSelection, setLocalKeyframeSelection] =
    useState<StudioScoreKeyframeSelection>();
  const keyframeSelection = onKeyframeSelectionChange
    ? sharedKeyframeSelection
    : localKeyframeSelection;
  const setKeyframeSelection = onKeyframeSelectionChange ?? setLocalKeyframeSelection;
  const [multiple, setMultiple] = useState(false);
  const [localSpanSelection, setLocalSpanSelection] = useState<StudioScoreSpanSelection>();
  const spanSelection = onSpanSelectionChange ? sharedSpanSelection : localSpanSelection;
  const setSpanSelection: NonNullable<StudioScoreProps['onSpanSelectionChange']> =
    onSpanSelectionChange ?? setLocalSpanSelection;
  const [actionMenu, setActionMenu] = useState<ScoreActionMenu>();
  const [selectionError, setSelectionError] = useState('');
  const [preview, setPreview] = useState<{ edits: StudioSpanRangeEdit[]; endAnchor?: string }>();
  const [castPreview, setCastPreview] = useState<{ channelId: string; firstFrame: number }>();
  const [audioDropPreview, setAudioDropPreview] = useState<{ sceneId: string; frame: number }>();
  const [behaviorPreview, setBehaviorPreview] = useState<BehaviorDropPreview>();
  const lanePoints = useMemo(() => scorePoints(project, sceneId), [project, sceneId]);
  useLayoutEffect(() => {
    if (zoomScroll.current === undefined || !scrollport.current) return;
    scrollport.current.scrollLeft = zoomScroll.current;
    zoomScroll.current = undefined;
  }, [zoom]);
  useLayoutEffect(() => {
    const previous = lastScoreFocus.current;
    if (
      effectsLanesHidden &&
      previous &&
      !previous.isConnected &&
      document.activeElement === document.body
    )
      scoreEditButton.current?.focus({ preventScroll: true });
  }, [effectsLanesHidden]);
  const { scenes, channels: projectChannels, spans: projectSpans, tracks: projectTracks } = project;
  const timeline = useMemo(
    () => scoreTimeline(scenes, projectChannels, projectSpans, sceneId),
    [scenes, projectChannels, projectSpans, sceneId],
  );
  const { scene, channels, spansByChannel, spans } = timeline;
  const endLimits = useMemo(
    () => scoreEndLimits(timeline, projectTracks),
    [timeline, projectTracks],
  );
  useLayoutEffect(() => {
    const port = scrollport.current;
    if (
      !visible ||
      !port ||
      !stagePlacementToReveal ||
      revealedStagePlacement.current === stagePlacementToReveal
    )
      return;
    const placement = port.querySelector<HTMLButtonElement>(
      `[data-span-id="${stagePlacementToReveal}"] > button`,
    );
    if (!placement) return;
    revealScorePlacement(port, placement);
    revealedStagePlacement.current = stagePlacementToReveal;
  }, [sceneId, stagePlacementToReveal, visible]);
  const activeMenu = actionMenu?.sceneId === sceneId ? actionMenu : undefined;
  const menuSpan = activeMenu?.kind === 'span' ? spans.get(activeMenu.spanId) : undefined;
  const closeActionMenu = useCallback(() => setActionMenu(undefined), []);
  useLayoutEffect(() => {
    const id = pendingPasteFocus.current;
    if (!id) return;
    const control = scrollport.current?.querySelector<HTMLButtonElement>(
      `[data-span-id="${id}"] > button`,
    );
    if (!control) return;
    pendingPasteFocus.current = undefined;
    pendingSpanKeys.current = [];
    control.focus();
  });
  const { sprites: projectSprites, audioClips: projectAudioClips } = project;
  const sprites = useMemo(
    () => new Map(projectSprites.map((sprite) => [sprite.id, sprite])),
    [projectSprites],
  );
  const canUpdateRanges = !!onEditSpans;
  // An untimed Stage sprite can be primary while Score still has a timed selection.
  const sharedPrimary =
    onSpanSelectionChange &&
    canUpdateRanges &&
    spanSelection?.sceneId === sceneId &&
    spanSelection.ids.includes(spanSelection.primaryId)
      ? spans.get(spanSelection.primaryId)
      : undefined;
  const explicitSpan = selectedSpanId ? spans.get(selectedSpanId) : undefined;
  const selectedSpan =
    sharedPrimary ??
    (explicitSpan && (!selectedSpriteId || explicitSpan.spriteId === selectedSpriteId)
      ? explicitSpan
      : projectSpans.find((span) => span.spriteId === selectedSpriteId && spans.has(span.id)));
  const audioClips = useMemo(
    () => projectAudioClips?.filter((clip) => clip.sceneId === sceneId) ?? [],
    [projectAudioClips, sceneId],
  );
  const usageInScene = castUsage?.sceneId === sceneId ? castUsage : undefined;
  const usageSpanId = usageInScene?.kind === 'span' ? usageInScene.spanId : undefined;
  const usageClipId = usageInScene?.kind === 'audio' ? usageInScene.clipId : undefined;
  const appliedCastUsage = useRef<StudioScoreUsageRequest>(undefined);
  // The dock resolves the focus target in the same commit as the incoming Cast request.
  const revealAudioId =
    appliedCastUsage.current === usageInScene ? revealedCastAudioId : usageClipId;
  useLayoutEffect(() => {
    if (!usageInScene || appliedCastUsage.current === usageInScene) return;
    appliedCastUsage.current = usageInScene;
    setSelectedAudioId(usageClipId);
    setRevealedCastAudioId(effectsLanesHidden ? usageClipId : undefined);
    setSelectedChannelId(undefined);
    onSelectChannel?.();
    setSpanSelection(undefined);
    setSelectedPoint(undefined);
    setKeyframeSelection(undefined);
    setSelectionError('');
  }, [
    effectsLanesHidden,
    onSelectChannel,
    usageClipId,
    usageInScene,
    setKeyframeSelection,
    setSpanSelection,
  ]);
  const visibleAudioClips = effectsLanesHidden
    ? audioClips.filter(({ id }) => id === revealAudioId)
    : audioClips;
  const selectedAudio = visibleAudioClips.find(({ id }) => id === selectedAudioId);
  const selectedSprite = selectedSpan && sprites.get(selectedSpan.spriteId);
  const primarySpanId = selectedSpan?.id;
  const selectedKeyframeId =
    keyframeSelection?.sceneId === sceneId && keyframeSelection.spanId === primarySpanId
      ? keyframeSelection.keyframeId
      : undefined;
  useLayoutEffect(() => {
    const port = scrollport.current;
    if (
      keyframeSelection?.origin !== 'stage' ||
      !selectedKeyframeId ||
      !port ||
      (keyframeSelection.revealWindow && keyframeSelection.revealWindow !== windowId)
    )
      return;
    if (appliedStageKeyframe.current !== keyframeSelection) {
      appliedStageKeyframe.current = keyframeSelection;
      setSelectedAudioId(undefined);
      setSelectedPoint(undefined);
      setSelectedChannelId(undefined);
      onSelectChannel?.();
    }
    const controls = port.querySelectorAll<HTMLButtonElement>('[data-keyframe-id]');
    const control = [...controls].find(({ dataset }) => dataset.keyframeId === selectedKeyframeId);
    if (!control) return;
    const viewport = port.getBoundingClientRect();
    const target = control.getBoundingClientRect();
    const label = control.closest('.studio-score-row')?.querySelector('.studio-score-track-label');
    const left = viewport.left + (label?.getBoundingClientRect().width ?? 0);
    const dx = target.left < left ? target.left - left : Math.max(0, target.right - viewport.right);
    const dy =
      target.top < viewport.top
        ? target.top - viewport.top
        : Math.max(0, target.bottom - viewport.bottom);
    if (dx || dy) port.scrollBy(dx, dy);
  }, [keyframeSelection, onSelectChannel, selectedAudioId, selectedKeyframeId, windowId]);
  const keyframeTracks = useMemo(
    () => projectTracks?.filter(({ spanId }) => spanId === primarySpanId) ?? [],
    [projectTracks, primarySpanId],
  );
  const selectedSpanCast =
    selectedSprite && project.cast.find(({ id }) => id === selectedSprite.castId);
  const selectedGroup =
    canUpdateRanges &&
    spanSelection?.sceneId === sceneId &&
    (sharedPrimary ||
      (!onSpanSelectionChange &&
        spanSelection.primaryId === selectedSpanId &&
        selectedSpan?.id === selectedSpanId))
      ? spanSelection
      : undefined;
  const selectedSpans = useMemo(
    () =>
      selectedGroup
        ? selectedGroup.ids.flatMap((id) => {
            const span = spans.get(id);
            return span ? [span] : [];
          })
        : selectedSpan
          ? [selectedSpan]
          : [],
    [selectedGroup, selectedSpan, spans],
  );
  const selectedIds = useMemo(() => new Set(selectedSpans.map(({ id }) => id)), [selectedSpans]);
  const selectedTracks = useMemo(
    () => projectTracks?.filter(({ spanId }) => selectedIds.has(spanId)) ?? [],
    [projectTracks, selectedIds],
  );
  const selectedChannel =
    channels.find(({ id }) => id === selectedChannelId) ??
    channels.find(({ id }) => id === selectedSpan?.channelId);
  const renamingChannel =
    channelRename?.sceneId === sceneId && channels.some(({ id }) => id === channelRename.id)
      ? channelRename
      : undefined;
  const pendingChannelIndex =
    activeChannelAction?.kind === 'move'
      ? channels.findIndex(({ id }) => id === activeChannelAction.id)
      : -1;
  const pendingChannelMove =
    activeChannelAction?.kind === 'move' &&
    pendingChannelIndex >= 0 &&
    channels[pendingChannelIndex + activeChannelAction.direction]?.id ===
      activeChannelAction.neighborId
      ? activeChannelAction
      : undefined;
  const previewSolo = channels.find(({ id }) => id === soloChannelId)?.id;
  const frameCount = scene?.frameCount ?? 1;
  const displayedFrame = clamp(previewFrame ?? playheadFrame ?? 0, 0, frameCount - 1);
  const loop =
    loopRange?.sceneId === sceneId && validStudioLoopRange(loopRange, frameCount)
      ? loopRange
      : undefined;
  const openKeyframe: NonNullable<StudioScoreProps['onEditKeyframe']> = (
    spanId,
    property,
    keyframeId,
    sceneFrame,
  ) => {
    setSelectedAudioId(undefined);
    setSelectedPoint(undefined);
    setKeyframeSelection(keyframeId ? { origin: 'score', sceneId, spanId, keyframeId } : undefined);
    if (onEditKeyframe) onEditKeyframe(spanId, property, keyframeId, sceneFrame);
    else if (sceneFrame !== undefined) onPreviewFrame?.(sceneFrame);
  };
  const currentPointEditor = pointEditor?.sceneId === sceneId ? pointEditor : undefined;
  const editedAudio =
    currentPointEditor?.kind === 'audio' ? currentPointEditor.original : undefined;
  const markerDraft = currentPointEditor?.kind === 'markers' ? currentPointEditor : undefined;
  const cueDraft = currentPointEditor?.kind === 'cues' ? currentPointEditor : undefined;
  const activeEventMove =
    eventMove?.sceneId === sceneId && eventMove.documentSession === documentSession
      ? eventMove
      : undefined;
  const tempoDraft = currentPointEditor?.kind === 'tempo' ? currentPointEditor : undefined;
  const paletteDraft = currentPointEditor?.kind === 'palette' ? currentPointEditor : undefined;
  const transitionDraft =
    currentPointEditor?.kind === 'transition' ? currentPointEditor : undefined;
  const effectsEditable = !!onEditScoreEntry && !effectsLanesHidden;
  const effectSave = useScoreDraftSave();
  const [effectSession, setEffectSession] = useState<number>();
  const effectControl = (effect: StudioScoreEffect): ScoreEffectControl | undefined => {
    if (!effectsEditable) return;
    return {
      enabled: isStudioScoreEffectEnabled(project, effect),
      saving: effectSave.saving,
      toggle(others) {
        const expected = project.disabledScoreEffects ?? [];
        const disabled = toggleStudioScoreEffect(project, effect, others);
        if (disabled.length === expected.length && disabled.every((id) => expected.includes(id)))
          return;
        setEffectSession(documentSession);
        void effectSave.save(
          () => onEditScoreEntry({ kind: 'effects', disabled, expected }),
          () => setEffectSession(undefined),
        );
      },
    };
  };
  const audioEffect = effectControl('audio');
  const audioOff = audioEffect?.enabled === false;
  const audioPlacement =
    onDropAudio &&
    !effectsLanesHidden &&
    project.cast.some(
      ({ content }) =>
        content.kind === 'media' &&
        project.mediaAssets?.some(({ id, kind }) => content.assetId === id && kind === 'audio'),
    );
  const hasTimeline =
    channels.length > 0 ||
    visibleAudioClips.length > 0 ||
    audioPlacement ||
    !!onPreviewFrame ||
    !!onDropBehavior ||
    !!onEditFrames ||
    !!onEditScoreEntry ||
    Object.values(lanePoints).some((points) => points.length);

  // Keep the ruler renderable for long imported scenes; the range fields retain frame precision.
  const timelineWidth = (clamp(frameCount * 18, 336, 24000) * zoom) / 100;
  const pixelsPerFrame = timelineWidth / frameCount;
  const frames = useScoreFrames({
    diagramId,
    documentSession,
    sceneId,
    frameCount,
    channels,
    pixelsPerFrame,
    edit: onEditFrames,
    onLoopFrames,
    clipboard: frameClipboard,
  });
  const tickStep = Math.max(5, Math.ceil(frameCount / Math.min(120, timelineWidth / 64) / 5) * 5);
  const ticks = Array.from(
    { length: Math.ceil(frameCount / tickStep) },
    (_, index) => index * tickStep,
  );
  const rulerStyle = {
    '--score-time-width': `${timelineWidth}px`,
    '--score-frame-width': `${pixelsPerFrame >= 5 ? pixelsPerFrame : pixelsPerFrame * tickStep}px`,
  } as CSSProperties;

  const cancelDrag = useCallback(() => {
    const drag = gesture.current;
    if (!drag) return;
    gesture.current = undefined;
    drag.windows?.finish();
    setPreview(undefined);
    if (drag.control.hasPointerCapture?.(drag.pointerId))
      drag.control.releasePointerCapture(drag.pointerId);
  }, []);
  const pendingFrameCode = useRef<ReturnType<typeof setTimeout>>(undefined);
  const cancelFrameCode = useCallback(() => {
    clearTimeout(pendingFrameCode.current);
    pendingFrameCode.current = undefined;
  }, []);
  useLayoutEffect(cancelDrag, [cancelDrag, timeline, pixelsPerFrame, projectTracks, visible]);
  useLayoutEffect(() => {
    const port = scrollport.current;
    if (!windowDrag || !visible || !port) return;
    return windowDrag.register({
      port,
      diagramId,
      documentSession,
      sceneId,
      pixelsPerFrame,
      editable: canUpdateRanges && !spanMovementSave.saving,
      setPreview,
    });
  }, [
    windowDrag,
    visible,
    hasTimeline,
    diagramId,
    documentSession,
    sceneId,
    pixelsPerFrame,
    canUpdateRanges,
    spanMovementSave.saving,
  ]);
  useLayoutEffect(cancelFrameCode, [cancelFrameCode, sceneId, effectsLanesHidden]);
  useLayoutEffect(() => {
    activeSceneId.current = sceneId;
    if (eventMove && !activeEventMove) setEventMove(undefined);
    if (spanMovement && !activeSpanMovement) setSpanMovement(undefined);
    if (channelAction && !activeChannelAction) setChannelAction(undefined);
    if (channelRename && !renamingChannel) setChannelRename(undefined);
  }, [
    activeChannelAction,
    activeEventMove,
    activeSpanMovement,
    channelAction,
    channelRename,
    eventMove,
    renamingChannel,
    sceneId,
    spanMovement,
  ]);
  useLayoutEffect(() => {
    if (
      !pointEditor ||
      (currentPointEditor &&
        onEditScoreEntry &&
        (pointEditor.kind === 'markers' || effectsEditable))
    )
      return;
    eventEditorFocus.current = undefined;
    setPointEditor(undefined);
  }, [currentPointEditor, effectsEditable, onEditScoreEntry, pointEditor]);
  useLayoutEffect(() => {
    if (activeDocumentSession.current === documentSession) return;
    activeDocumentSession.current = documentSession;
    cancelDrag();
    cancelFrameCode();
    eventEditorFocus.current = undefined;
    pendingPasteFocus.current = undefined;
    pendingTouchTap.current = undefined;
    scrub.current = undefined;
    keyboardFrame.current = undefined;
    setPointEditor(undefined);
    setEventMove(undefined);
    setSelectedPoint(undefined);
    setChannelRename(undefined);
    setChannelAction(undefined);
    setEditingPlacementPreferences(false);
    setSelectedAudioId(undefined);
    setRevealedCastAudioId(undefined);
    setActionMenu(undefined);
    setSelectionError('');
  }, [cancelDrag, cancelFrameCode, documentSession]);
  useEffect(() => {
    const clearAudioDrop = () => setAudioDropPreview(undefined);
    // Grips capture the pointer but do not take focus, so Escape may target the document.
    const cancelOnEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || !gesture.current) return;
      event.preventDefault();
      event.stopPropagation();
      cancelDrag();
    };
    window.addEventListener('keydown', cancelOnEscape, true);
    window.addEventListener('blur', cancelDrag);
    window.addEventListener('dragend', clearAudioDrop);
    window.addEventListener('pointerdown', cancelFrameCode, true);
    window.addEventListener('keydown', cancelFrameCode, true);
    window.addEventListener('blur', cancelFrameCode);
    return () => {
      window.removeEventListener('keydown', cancelOnEscape, true);
      window.removeEventListener('blur', cancelDrag);
      window.removeEventListener('dragend', clearAudioDrop);
      window.removeEventListener('pointerdown', cancelFrameCode, true);
      window.removeEventListener('keydown', cancelFrameCode, true);
      window.removeEventListener('blur', cancelFrameCode);
      cancelDrag();
      cancelFrameCode();
    };
  }, [cancelDrag, cancelFrameCode]);

  const frameAt = (clientX: number, track: Element) =>
    clamp(
      Math.floor((clientX - track.getBoundingClientRect().left) / pixelsPerFrame),
      0,
      frameCount - 1,
    );

  // The first scrub reveals preview controls above the timeline. Keep the
  // ruler under the pointer for the second press of a double-click.
  useLayoutEffect(() => {
    const anchor = rulerAnchor.current;
    if (!anchor) return;
    rulerAnchor.current = undefined;
    const workspace = anchor.ruler.closest<HTMLElement>('.studio-score-workspace');
    if (workspace) workspace.scrollTop += anchor.ruler.getBoundingClientRect().top - anchor.top;
  });

  const beginScrub = (event: PointerEvent<HTMLDivElement>) => {
    if (
      !onPreviewFrame ||
      event.button !== 0 ||
      gesture.current?.timeline === timeline ||
      scrub.current?.sceneId === sceneId
    )
      return;
    const frame = frameAt(event.clientX, event.currentTarget);
    scrub.current = { sceneId, pointerId: event.pointerId, frame };
    keyboardFrame.current = undefined;
    // Keep native mouse-down click counts for double-click-and-drag selection.
    if (!onEditFrames || event.pointerType !== 'mouse') event.preventDefault();
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture?.(event.pointerId);
    if (onEditFrames && previewFrame === undefined)
      rulerAnchor.current = {
        ruler: event.currentTarget,
        top: event.currentTarget.getBoundingClientRect().top,
      };
    onPreviewFrame(frame);
  };

  const scrubbing = (event: PointerEvent<HTMLDivElement>) => {
    const active = scrub.current;
    if (!active || active.sceneId !== sceneId || active.pointerId !== event.pointerId) return;
    const frame = frameAt(event.clientX, event.currentTarget);
    if (active.frame === frame) return;
    active.frame = frame;
    onPreviewFrame?.(frame);
  };

  const finishScrub = (event: PointerEvent<HTMLDivElement>, apply: boolean) => {
    if (scrub.current?.pointerId !== event.pointerId) return;
    if (apply) scrubbing(event);
    if (scrub.current?.sceneId === sceneId)
      keyboardFrame.current = { sceneId, frame: scrub.current.frame };
    scrub.current = undefined;
  };

  const previewOnKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!onPreviewFrame || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const from =
      keyboardFrame.current?.sceneId === sceneId ? keyboardFrame.current.frame : displayedFrame;
    let target: number;
    switch (event.key) {
      case 'Enter':
        if (!onEditFrames) return;
        event.preventDefault();
        event.stopPropagation();
        frames.open({ firstFrame: from, lastFrame: from });
        return;
      case 'ArrowLeft':
      case 'ArrowDown':
        target = from - 1;
        break;
      case 'ArrowRight':
      case 'ArrowUp':
        target = from + 1;
        break;
      case 'PageDown':
        target = from - 10;
        break;
      case 'PageUp':
        target = from + 10;
        break;
      case 'Home':
        target = 0;
        break;
      case 'End':
        target = frameCount - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
    const frame = clamp(target, 0, frameCount - 1);
    keyboardFrame.current = { sceneId, frame };
    const scroll = scrollport.current;
    if (scroll) {
      const labelWidth =
        event.currentTarget.previousElementSibling?.getBoundingClientRect().width ?? 0;
      const x = event.currentTarget.getBoundingClientRect().left + frame * pixelsPerFrame;
      revealScoreRange(scroll, { left: x, right: x + 2 }, labelWidth);
    }
    onPreviewFrame(frame);
  };

  const selectChannel = (id?: string) => {
    setSelectedChannelId(id);
    onSelectChannel?.(id);
  };

  const selectSpan = (
    span: ScoreSpan | undefined,
    selection = span ? [span] : [],
    additive?: boolean,
  ) => {
    setSelectedAudioId(undefined);
    selectChannel();
    setSelectionError('');
    onSelect(span?.spriteId ?? '', span?.id ?? '');
    setSpanSelection(
      span && (additive || selection.length > 1)
        ? { sceneId, primaryId: span.id, ids: selection.map(({ id }) => id) }
        : undefined,
      additive,
    );
  };

  const clipboardEditable = !!(onCopySprites || onPasteSprites);
  const canEditSequence = !!(
    onReverseSequence ||
    onSpaceToTime ||
    onFilmLoop ||
    onTweenPosition ||
    onRecordMotion
  );
  const pasteAvailable = !!(
    onPasteSprites &&
    spriteClipboardAvailable &&
    channels.length &&
    !scoreSequenceSaving
  );
  const spanIdsForAction = (span?: ScoreSpan): string[] => {
    if (span && !selectedIds.has(span.id)) return [span.id];
    if (!span && selectedAudio) return [];
    return selectedSpans.map(({ id }) => id);
  };
  const clipboardTarget = (control?: HTMLElement): ScoreClipboardTarget | undefined => {
    const channelId =
      control?.closest<HTMLElement>('[data-channel-id]')?.dataset.channelId ??
      selectedChannel?.id ??
      channels[0]?.id;
    return channelId ? { channelId, frame: displayedFrame } : undefined;
  };

  const pasteSprites = (target: ScoreClipboardTarget) => {
    onPasteSprites?.(target.channelId, target.frame, (ids) => {
      if (activeDocumentSession.current !== documentSession || activeSceneId.current !== sceneId)
        return;
      const primaryId = ids[0];
      if (!primaryId) return;
      pendingPasteFocus.current = primaryId;
      setSelectedAudioId(undefined);
      selectChannel();
      setSpanSelection(ids.length > 1 ? { sceneId, primaryId, ids: [...ids] } : undefined);
    });
  };

  const extendSprite = (ids: string[]): StudioContextMenuItem => {
    const originals = ids.map((id) => spans.get(id)!);
    const endFrame = displayedFrame + 1;
    return {
      label: 'Extend Sprite',
      keyShortcuts: extendShortcut,
      shortcutHint: 'Ctrl/⌘ B',
      disabled:
        spanMovementSave.saving ||
        !originals.length ||
        originals.some(({ firstFrame }) => firstFrame >= endFrame) ||
        originals.every((span) => span.endFrame === endFrame),
      choose: () => {
        cancelDrag();
        requestSpanMovement(
          originals.map(({ id, channelId, firstFrame }) => ({
            spanId: id,
            channelId,
            firstFrame,
            endFrame,
          })),
          originals,
          'end',
        );
      },
    };
  };

  const scoreShortcut = (event: KeyboardEvent<HTMLElement>) => {
    if (
      event.defaultPrevented ||
      event.nativeEvent.isComposing ||
      !(event.metaKey || event.ctrlKey) ||
      event.altKey ||
      event.shiftKey ||
      !(event.target instanceof HTMLElement) ||
      event.target.closest(
        'input,textarea,select,[contenteditable]:not([contenteditable="false"]),[data-node-scroll],[aria-modal="true"]',
      )
    )
      return;
    const key = event.key.toLowerCase();
    if (
      !(key === 'b' && canUpdateRanges) &&
      !(key === 'c' && onCopySprites) &&
      !(key === 'v' && onPasteSprites)
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat) return;
    // React bubbles the portaled menu's key events through Score even though the DOM does not.
    const menu = activeMenu && event.target.closest('[role="menu"]') ? activeMenu : undefined;
    let act: (() => void) | undefined;
    if (key === 'c' || key === 'b') {
      const spanId = event.target.closest<HTMLElement>('[data-span-id]')?.dataset.spanId;
      const focusedSpan = spanId ? spans.get(spanId) : undefined;
      const ids = spanIdsForAction(menu?.kind === 'span' ? menuSpan : focusedSpan);
      if (key === 'b') {
        const extend = extendSprite(ids);
        if (!extend.disabled && !gesture.current && !scrub.current) act = extend.choose;
      } else if (ids.length) act = () => onCopySprites?.(ids);
    } else if (key === 'v' && pasteAvailable) {
      const target = menu && menu.kind !== 'edit' ? menu.target : clipboardTarget(event.target);
      if (target) act = () => pasteSprites(target);
    }
    if (!act) return;
    if (menu) {
      closeActionMenu();
      menu.control.focus({ preventScroll: true });
    }
    act();
  };

  const toggleSpan = (span: ScoreSpan) => {
    if (selectedIds.has(span.id)) {
      const others = selectedSpans.filter(({ id }) => id !== span.id);
      if (others.length) {
        const primary = selectedSpan && selectedSpan.id !== span.id ? selectedSpan : others.at(-1)!;
        selectSpan(primary, others, true);
      } else selectSpan(undefined, [], true);
    } else if (selectedSpans.length < studioSpanRangeEditLimit) {
      selectSpan(span, [...selectedSpans, span], true);
    } else {
      setSelectionError(`Select up to ${studioSpanRangeEditLimit} spans at a time.`);
    }
  };

  const spanTap = (span: ScoreSpan, additive: boolean) => {
    if (additive) toggleSpan(span);
    else selectSpan(span);
  };

  const saveSpanMovement = (movement: ScoreSpanMovement) => {
    if (!onEditSpans || spanMovementSave.saving) return;
    setSpanMovement(movement);
    void spanMovementSave.save(
      () => onEditSpans(movement.change),
      () => {
        setSpanMovement((current) => (current === movement ? undefined : current));
        if (!movement.keyboardSpanId) return;
        requestAnimationFrame(() => {
          if (
            activeDocumentSession.current === movement.documentSession &&
            activeSceneId.current === movement.change.sceneId &&
            document.activeElement === document.body
          )
            scrollport.current
              ?.querySelector<HTMLButtonElement>(
                `[data-span-id="${movement.keyboardSpanId}"] > button`,
              )
              ?.focus();
        });
      },
    );
  };

  const requestSpanMovement = (
    edits: StudioSpanRangeEdit[],
    originals: ScoreSpan[],
    mode: DragMode | 'scale',
    keyboardSpanId?: string,
    trigger?: HTMLButtonElement,
  ) => {
    if (!edits.some((edit, index) => !sameRange(originals[index], edit))) return false;
    const target = { sceneId, originals, edits };
    let change: StudioScoreSpanChange = { ...target, kind: 'range' };
    if (mode === 'scale') {
      // The grip may belong to a span outside the previous selection.
      const ids = new Set(originals.map(({ id }) => id));
      const tracks = projectTracks?.filter(({ spanId }) => ids.has(spanId)) ?? [];
      if (hasSpanAnimation(originals, tracks)) change = { ...target, kind: 'scale', tracks };
    }
    saveSpanMovement({
      change,
      documentSession,
      action: change.kind === 'scale' ? 'scale' : mode === 'move' ? 'move' : 'trim',
      keyboardSpanId,
      trigger,
    });
    return true;
  };

  useLayoutEffect(() => {
    if (spanMovementSave.saving) return;
    if (spanMovementSave.error || !onEditSpans) {
      pendingSpanKeys.current = [];
      return;
    }
    // Apply each queued arrow key to the committed ranges from the preceding key press.
    while (pendingSpanKeys.current.length) {
      const next = pendingSpanKeys.current.shift()!;
      if (next.documentSession !== documentSession || next.sceneId !== sceneId) continue;
      const selection = next.spanIds.flatMap((id) => {
        const span = spans.get(id);
        return span ? [span] : [];
      });
      if (selection.length !== next.spanIds.length) continue;
      const control = scrollport.current?.querySelector<HTMLButtonElement>(
        `[data-span-id="${next.anchorId}"] > button`,
      );
      const edits = offsetRanges(timeline, selection, next.mode, next.frames, next.rows, endLimits);
      if (requestSpanMovement(edits, selection, next.mode, next.anchorId, control ?? undefined))
        break;
    }
  });

  const begin = (event: PointerEvent<HTMLElement>, span: ScoreSpan, mode: DragMode) => {
    if (
      !canUpdateRanges ||
      spanMovementSave.saving ||
      event.button !== 0 ||
      gesture.current ||
      scrub.current?.sceneId === sceneId
    )
      return;
    pendingTouchTap.current = undefined;
    if (mode === 'move' && (event.shiftKey || event.metaKey || event.ctrlKey)) {
      toggleSpan(span);
      return;
    }
    const selection = selectedIds.has(span.id) ? selectedSpans : [span];
    const pendingTap =
      mode === 'move' && (event.pointerType === 'touch' || multiple || selection.length > 1);
    const track = tracks.current.get(span.channelId);
    const windows =
      mode === 'move' && windowDrag && scrollport.current && track
        ? windowDrag.begin(
            scrollport.current,
            clamp(frameAt(event.clientX, track), span.firstFrame, span.endFrame - 1),
            cancelDrag,
          )
        : undefined;
    if (windows === null) return;
    gesture.current = {
      timeline,
      windows,
      spans: selection,
      anchor: span,
      mode,
      scaleOnExtend: mode === 'end' && !event.altKey && !event.ctrlKey && !event.metaKey,
      pointerId: event.pointerId,
      control: event.currentTarget,
      clientX: event.clientX,
      clientY: event.clientY,
      scrollLeft: scrollport.current?.scrollLeft ?? 0,
      pixelsPerFrame,
      pendingTap,
      movedHorizontally: false,
      movedVertically: false,
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
    if (!pendingTap) selectSpan(span, selection);
  };

  const rangesAtPointer = (event: PointerEvent, drag: SpanDrag) => {
    const pointerX = event.clientX - drag.clientX;
    const pointerY = event.clientY - drag.clientY;
    // Selection may scroll or reflow Score before pointerup. Only pointer motion starts a drag.
    drag.movedHorizontally ||= Math.abs(pointerX) >= spanDragThresholdPx;
    drag.movedVertically ||= Math.abs(pointerY) >= spanDragThresholdPx;
    if (!drag.movedHorizontally && !drag.movedVertically) return;

    const target = drag.windows?.locate(event.clientX, event.clientY);
    if (target === null) return [];
    if (target) {
      const row = timeline.channelIndices.get(target.channelId);
      if (row === undefined) return [];
      const rows = row - timeline.channelIndices.get(drag.anchor.channelId)!;
      return offsetRanges(timeline, drag.spans, 'move', target.frames, rows);
    }

    const deltaPx = drag.movedHorizontally
      ? pointerX + (scrollport.current?.scrollLeft ?? 0) - drag.scrollLeft
      : 0;
    const frames =
      Math.abs(deltaPx) < spanDragThresholdPx ? 0 : Math.round(deltaPx / drag.pixelsPerFrame);
    let rows = 0;
    if (drag.mode === 'move' && drag.movedVertically) {
      for (const [id, track] of tracks.current) {
        const { top, bottom } = track.getBoundingClientRect();
        if (top <= event.clientY && event.clientY < bottom) {
          rows =
            timeline.channelIndices.get(id)! - timeline.channelIndices.get(drag.anchor.channelId)!;
          break;
        }
      }
    }
    return offsetRanges(timeline, drag.spans, drag.mode, frames, rows, endLimits);
  };

  const updateDrag = (event: PointerEvent) => {
    const drag = gesture.current;
    if (!drag || drag.pointerId !== event.pointerId || drag.timeline !== timeline) return;
    const edits = rangesAtPointer(event, drag);
    if (!edits) return;
    drag.lastPreview = {
      clientX: event.clientX,
      clientY: event.clientY,
      scrollLeft: scrollport.current?.scrollLeft ?? 0,
      scrollTop: scrollport.current?.scrollTop ?? 0,
      edits,
    };
    if (drag.pendingTap) {
      drag.pendingTap = false;
      selectSpan(drag.anchor, drag.spans);
    }
    if (drag.mode === 'end') setPreview({ edits, endAnchor: drag.anchor.id });
    else {
      const changed = edits.some((edit, index) => !sameRange(drag.spans[index], edit));
      setPreview(changed ? { edits } : undefined);
      drag.windows?.preview(changed ? edits : undefined);
    }
  };

  const finishDrag = (event: PointerEvent, apply: boolean) => {
    const drag = gesture.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (!apply || drag.timeline !== timeline) {
      cancelDrag();
      return;
    }
    const last = drag.lastPreview;
    // The preview can move the Score panel without moving the pointer inside it.
    const atLastPreview =
      !drag.windows &&
      last &&
      last.clientX === event.clientX &&
      last.clientY === event.clientY &&
      last.scrollLeft === (scrollport.current?.scrollLeft ?? 0) &&
      last.scrollTop === (scrollport.current?.scrollTop ?? 0);
    const edits = atLastPreview ? last.edits : rangesAtPointer(event, drag);
    cancelDrag();
    if (edits?.length === 0) return;
    if (!edits) {
      if (drag.pendingTap) {
        // Let the browser finish the touch click before selecting a potentially taller editor.
        if (event.pointerType === 'touch') pendingTouchTap.current = drag.anchor.id;
        else spanTap(drag.anchor, multiple);
      }
      return;
    }
    if (drag.pendingTap) selectSpan(drag.anchor, drag.spans);
    // Right-edge drags share one clamped delta. Shortening still trims up to the last key.
    const scale =
      drag.scaleOnExtend && edits.some((edit, index) => edit.endFrame > drag.spans[index].endFrame);
    requestSpanMovement(edits, drag.spans, scale ? 'scale' : drag.mode);
  };

  const moveOnKey = (event: KeyboardEvent<HTMLButtonElement>, span: ScoreSpan) => {
    if (event.defaultPrevented || event.nativeEvent.isComposing || event.altKey) return;
    const trimEnd = event.shiftKey && (event.key === 'ArrowLeft' || event.key === 'ArrowRight');
    if (event.ctrlKey || event.metaKey || (event.shiftKey && !trimEnd)) {
      if (canUpdateRanges && (event.key === 'Enter' || event.key === ' ')) {
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat && !gesture.current && scrub.current?.sceneId !== sceneId)
          spanTap(span, true);
      }
      return;
    }
    if (gesture.current || scrub.current?.sceneId === sceneId) return;
    if ((event.key === 'Delete' || event.key === 'Backspace') && onDeletePlacement) {
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) onDeletePlacement(span);
      return;
    }
    if (!canUpdateRanges) return;
    let frames = 0;
    let rows = 0;
    switch (event.key) {
      case 'ArrowLeft':
        frames = -1;
        break;
      case 'ArrowRight':
        frames = 1;
        break;
      case 'ArrowUp':
        rows = -1;
        break;
      case 'ArrowDown':
        rows = 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
    const selection = selectedIds.has(span.id) ? selectedSpans : [span];
    selectSpan(span, selection);
    const mode = trimEnd ? 'end' : 'move';
    if (spanMovementSave.saving) {
      pendingSpanKeys.current.push({
        mode,
        anchorId: span.id,
        spanIds: selection.map(({ id }) => id),
        frames,
        rows,
        documentSession,
        sceneId,
      });
      return;
    }
    const edits = offsetRanges(timeline, selection, mode, frames, rows, endLimits);
    requestSpanMovement(edits, selection, mode, span.id, event.currentTarget);
  };

  const dropFrame = (event: DragEvent) => frameAt(event.clientX, event.currentTarget);
  const frameDrop = (lane: BehaviorDropLane): FrameBehaviorDrop | undefined => {
    if (!diagramId || !onDropBehavior) return undefined;
    const frameUnderPointer = (event: DragEvent<HTMLDivElement>) => {
      const point =
        lane === 'code' && event.target instanceof Element
          ? event.target.closest<HTMLElement>('[data-score-frame]')
          : undefined;
      return point ? Number(point.dataset.scoreFrame) : dropFrame(event);
    };
    return {
      frame:
        behaviorPreview && 'lane' in behaviorPreview && behaviorPreview.lane === lane
          ? behaviorPreview.frame
          : undefined,
      over: (event) => {
        if (claimStudioBehaviorDrag(event, 'copy'))
          setBehaviorPreview({ lane, frame: frameUnderPointer(event) });
      },
      drop: (event) => {
        if (!claimStudioBehaviorDrag(event, 'copy')) return;
        setBehaviorPreview(undefined);
        const definitionId = readStudioBehaviorDrag(event.dataTransfer, diagramId);
        if (definitionId)
          onDropBehavior(definitionId, { sceneId, frame: frameUnderPointer(event) });
      },
      leave: (event) => {
        if (
          event.relatedTarget instanceof Node &&
          event.currentTarget.contains(event.relatedTarget)
        )
          return;
        setBehaviorPreview((current) =>
          current && 'lane' in current && current.lane === lane ? undefined : current,
        );
      },
    };
  };
  const rulerDrop = frameDrop('ruler');

  const canEditPoints = {
    markers: !!onEditScoreEntry,
    cues: effectsEditable,
    tempo: effectsEditable,
    palette: effectsEditable,
    transition: effectsEditable,
  };
  const startPointEditor = (
    kind: PointEditorSelection['kind'],
    frame: number,
    pointId?: string,
  ) => {
    const selection = { sceneId, initialFrame: frame, pointId };
    if (kind === 'tempo')
      setPointEditor({
        ...selection,
        kind,
        original: project.tempoPoints?.find(({ id }) => id === pointId),
      });
    else if (kind === 'palette')
      setPointEditor({
        ...selection,
        kind,
        original: project.palettePoints?.find(({ id }) => id === pointId),
        expectedBase: project.paletteCastId,
        palettes: project.cast.filter(({ content }) => content.kind === 'palette'),
      });
    else if (kind === 'transition')
      setPointEditor({
        ...selection,
        kind,
        original: project.transitionPoints?.find(({ id }) => id === pointId),
      });
    else if (kind === 'audio') {
      const original = visibleAudioClips.find(({ id }) => id === pointId);
      if (original) setPointEditor({ ...selection, kind, original });
    } else if (kind === 'markers')
      setPointEditor({
        ...selection,
        kind,
        original: project.markers?.find(({ id }) => id === pointId),
      });
    else
      setPointEditor({
        ...selection,
        kind,
        original: project.cues?.find(({ id }) => id === pointId),
      });
  };
  const addTransition = (frame: number, durationFrames: number, trigger: HTMLButtonElement) => {
    setSelectedAudioId(undefined);
    setSelectedPoint(undefined);
    eventEditorFocus.current = { trigger, addButton: trigger };
    trigger.focus({ preventScroll: true });
    setPointEditor({ kind: 'transition', sceneId, initialFrame: frame, durationFrames });
  };
  const openFrameCode = (frame: number, action?: 'mouse-click' | 'edit-source') => {
    cancelFrameCode();
    setSelectedPoint({ kind: 'frameCode', id: `${sceneId}/${frame}` });
    const select = () => {
      pendingFrameCode.current = undefined;
      setSelectedAudioId(undefined);
      setPointEditor(undefined);
      if (action === 'edit-source') onSelectFrameBehavior?.(frame, action);
      else onSelectFrameBehavior?.(frame);
    };
    // Revealing Code can move or hide Score before the browser delivers a double-click.
    if (action === 'mouse-click') pendingFrameCode.current = setTimeout(select, 500);
    else select();
  };
  const closeEventEditor = (removed = false) => {
    const focus = eventEditorFocus.current;
    eventEditorFocus.current = undefined;
    setPointEditor(undefined);
    if (removed) {
      if (currentPointEditor?.kind === 'audio') setSelectedAudioId(undefined);
      else setSelectedPoint(undefined);
    }
    const target = removed || !focus?.trigger.isConnected ? focus?.addButton : focus.trigger;
    (target?.isConnected ? target : scoreEditButton.current)?.focus({ preventScroll: true });
  };
  const openEventEditor = (
    kind: EditablePointKind | 'audio',
    frame: number,
    trigger: HTMLButtonElement,
    addButton: HTMLButtonElement | null,
    pointId?: string,
  ) => {
    eventEditorFocus.current = { trigger, addButton };
    trigger.focus({ preventScroll: true });
    startPointEditor(kind, frame, pointId);
  };
  const eventActions = (kind: PointKind): ScorePointActions | undefined => {
    if (kind === 'frameCode' || kind === 'transition' || !canEditPoints[kind]) return;
    return {
      name: kind === 'markers' ? 'marker' : kind === 'cues' ? 'cue' : `${kind} point`,
      frameCount,
      playheadFrame: displayedFrame,
      onAdd(frame, trigger, addButton) {
        setSelectedPoint(undefined);
        setSelectedAudioId(undefined);
        openEventEditor(kind, frame, trigger, addButton);
      },
      onMove:
        kind === 'tempo' || kind === 'palette'
          ? undefined
          : (point, frame, trigger) => moveEvent(kind, point, frame, trigger),
    };
  };
  function moveEvent(
    kind: ScoreEventKind,
    point: ScorePoint,
    frame: number,
    trigger: HTMLButtonElement,
  ) {
    if (activeEventMove || eventMoveWrite.current?.documentSession === documentSession) return;
    if (kind === 'markers') {
      const original = project.markers?.find(({ id }) => id === point.id);
      if (original?.frame !== point.frame) return;
      void saveEventMove({
        sceneId,
        documentSession,
        trigger,
        change: { kind: 'marker', move: true, edit: { original, point: { ...original, frame } } },
      });
    } else {
      const original = project.cues?.find(({ id }) => id === point.id);
      if (original?.frame !== point.frame) return;
      void saveEventMove({
        sceneId,
        documentSession,
        trigger,
        change: { kind: 'cue', move: true, edit: { original, point: { ...original, frame } } },
      });
    }
  }
  async function saveEventMove(draft: ScoreEventMove) {
    const isCurrent = () =>
      activeDocumentSession.current === draft.documentSession &&
      activeSceneId.current === draft.sceneId;
    if (
      !onEditScoreEntry ||
      !isCurrent() ||
      eventMoveWrite.current?.documentSession === draft.documentSession
    )
      return;
    eventMoveWrite.current = draft;
    setEventMove({ ...draft, error: undefined });
    try {
      await onEditScoreEntry(draft.change);
      if (isCurrent()) {
        setEventMove(undefined);
        const kind = draft.change.kind === 'marker' ? 'markers' : 'cues';
        const id = draft.change.edit.point.id;
        setSelectedPoint({ kind, id });
        setPointEditor((current) =>
          current?.kind === kind && current.pointId === id ? undefined : current,
        );
      }
    } catch (issue) {
      if (isCurrent())
        setEventMove({
          ...draft,
          error: issue instanceof Error ? issue.message : 'The Score move could not be saved.',
        });
    } finally {
      if (eventMoveWrite.current === draft) eventMoveWrite.current = undefined;
    }
  }
  const savedEvent = (kind: ScoreEventKind, id: string) => {
    setSelectedPoint({ kind, id });
    closeEventEditor();
  };

  const channelHandlers = {
    begin,
    selectChannel,
    selectPlacement(event: ReactMouseEvent<HTMLDivElement>, id: string) {
      if (event.target !== event.currentTarget || !onPreviewFrame || frames.dialog) return;
      const frame = frameAt(event.clientX, event.currentTarget);
      if (clipboardEditable) event.currentTarget.focus({ preventScroll: true });
      selectChannel(id);
      keyboardFrame.current = { sceneId, frame };
      onPreviewFrame(frame);
    },
    openCellMenu(
      event: ReactMouseEvent<HTMLDivElement> | KeyboardEvent<HTMLDivElement>,
      channelId: string,
    ) {
      if (event.target !== event.currentTarget) return;
      event.preventDefault();
      event.stopPropagation();
      const pointer = 'clientX' in event ? event : undefined;
      const frame = pointer ? frameAt(pointer.clientX, event.currentTarget) : displayedFrame;
      setActionMenu({
        ...scriptMenuAnchor(event.currentTarget, pointer),
        sceneId,
        kind: 'cell',
        target: { channelId, frame },
      });
    },
    updateDrag,
    finishDrag,
    moveOnKey,
    dropFrame,
    onDropCast,
    onDropBehavior,
    onToggleChannelHidden,
    onToggleChannelSolo,
    onMoveKeyframe,
    openKeyframe,
    openSpanMenu(
      event: ReactMouseEvent<HTMLButtonElement> | KeyboardEvent<HTMLButtonElement>,
      span: ScoreSpan,
    ) {
      event.preventDefault();
      event.stopPropagation();
      const pointer = 'clientX' in event ? event : undefined;
      const track = tracks.current.get(span.channelId);
      setActionMenu({
        ...scriptMenuAnchor(event.currentTarget, pointer),
        sceneId,
        kind: 'span',
        spanId: span.id,
        target: {
          channelId: span.channelId,
          frame: pointer && track ? frameAt(pointer.clientX, track) : span.firstFrame,
        },
      });
    },
    clickSpan(event: ReactMouseEvent<HTMLButtonElement>, span: ScoreSpan) {
      const touchTap = pendingTouchTap.current === span.id;
      pendingTouchTap.current = undefined;
      if ((event.detail === 0 || touchTap) && !gesture.current)
        spanTap(
          span,
          canUpdateRanges && (multiple || event.shiftKey || event.metaKey || event.ctrlKey),
        );
    },
  };
  const channelEvents = useRef(channelHandlers);
  useLayoutEffect(() => {
    // Reused rows must call handlers from the last committed Score render.
    channelEvents.current = channelHandlers;
  });
  const activeChannelId = selectedChannel?.id;
  const audioSelected = !!selectedAudio;
  const spanBehaviorPreview =
    behaviorPreview && 'spanId' in behaviorPreview ? behaviorPreview.spanId : undefined;
  function saveChannelAction(change: ScoreChannelAction) {
    if (!onEditChannel || channelSave.saving) return;
    const draft = { change, documentSession };
    setChannelAction(draft);
    void channelSave.save(
      () => onEditChannel(change),
      () => {
        setChannelAction((current) => (current === draft ? undefined : current));
      },
    );
  }

  const canSelectChannel = !!(onRemoveChannel || onEditChannel);
  const canToggleHidden = !!onToggleChannelHidden;
  const canToggleSolo = !!onToggleChannelSolo;
  const canDropBehavior = !!onDropBehavior;
  const canCopyOnSpan = !!onCopySprites;
  const canOpenSpanMenu = !!(
    onOpenSpanScript ||
    onDeletePlacement ||
    clipboardEditable ||
    canEditSequence ||
    canUpdateRanges
  );
  const spanShortcuts =
    [
      onDeletePlacement && 'Delete Backspace',
      canOpenSpanMenu && 'Shift+F10',
      canUpdateRanges &&
        `Shift+Enter Shift+Space Shift+ArrowLeft Shift+ArrowRight ${extendShortcut}`,
      canCopyOnSpan && 'Control+C Meta+C',
      pasteAvailable && 'Control+V Meta+V',
    ]
      .filter(Boolean)
      .join(' ') || undefined;
  const canEditKeyframe = !!onEditKeyframe;
  const canMoveKeyframe = !!onMoveKeyframe;

  // The playhead changes during playback while authored channels and their controls stay in place.
  const channelRows = useMemo(() => {
    const previewIds = new Set(preview?.edits.map(({ spanId }) => spanId));
    const previewByChannel = new Map<string, StudioSpanRangeEdit[]>();
    for (const edit of preview?.edits ?? []) {
      const row = previewByChannel.get(edit.channelId);
      if (row) row.push(edit);
      else previewByChannel.set(edit.channelId, [edit]);
    }
    return (
      <ul className="studio-score-channels" aria-label="Channels">
        {channels.flatMap((channel) => [
          <li className="studio-score-row" key={channel.id}>
            <ScoreChannelHeader
              channel={channel}
              selected={activeChannelId === channel.id}
              hidden={hiddenChannelIds?.has(channel.id) ?? false}
              soloChannelId={previewSolo}
              onSelect={
                canSelectChannel ? (id) => channelEvents.current.selectChannel(id) : undefined
              }
              onToggleHidden={
                canToggleHidden
                  ? (id) => channelEvents.current.onToggleChannelHidden?.(id)
                  : undefined
              }
              onToggleSolo={
                canToggleSolo ? (id) => channelEvents.current.onToggleChannelSolo?.(id) : undefined
              }
            />
            <div
              className="studio-score-track"
              data-channel-id={channel.id}
              tabIndex={clipboardEditable ? -1 : undefined}
              onClick={
                canSelectChannel
                  ? (event) => channelEvents.current.selectPlacement(event, channel.id)
                  : undefined
              }
              onContextMenu={
                clipboardEditable
                  ? (event) => channelEvents.current.openCellMenu(event, channel.id)
                  : undefined
              }
              onKeyDown={
                clipboardEditable
                  ? (event) => {
                      if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10'))
                        channelEvents.current.openCellMenu(event, channel.id);
                    }
                  : undefined
              }
              ref={(track) => {
                if (track) tracks.current.set(channel.id, track);
                else tracks.current.delete(channel.id);
              }}
              onDragOver={(event) => {
                if (claimStudioBehaviorDrag(event, 'none')) {
                  setBehaviorPreview(undefined);
                  return;
                }
                if (!event.dataTransfer.types.includes(studioCastDragType)) return;
                event.preventDefault();
                event.stopPropagation();
                event.dataTransfer.dropEffect = 'copy';
                setCastPreview({
                  channelId: channel.id,
                  firstFrame: channelEvents.current.dropFrame(event),
                });
              }}
              onDragLeave={(event) => {
                if (
                  event.relatedTarget instanceof Node &&
                  event.currentTarget.contains(event.relatedTarget)
                )
                  return;
                setCastPreview((current) =>
                  current?.channelId === channel.id ? undefined : current,
                );
              }}
              onDrop={(event) => {
                if (claimStudioBehaviorDrag(event, 'none')) {
                  setBehaviorPreview(undefined);
                  return;
                }
                if (!event.dataTransfer.types.includes(studioCastDragType)) return;
                event.preventDefault();
                event.stopPropagation();
                setCastPreview(undefined);
                const castId = event.dataTransfer.getData(studioCastDragType);
                if (castId)
                  channelEvents.current.onDropCast(castId, {
                    channelId: channel.id,
                    firstFrame: channelEvents.current.dropFrame(event),
                  });
              }}
            >
              {spansByChannel.get(channel.id)?.map((span) => {
                const name = sprites.get(span.spriteId)?.name ?? 'Sprite';
                return (
                  <div
                    key={span.id}
                    className="studio-score-span"
                    data-span-id={span.id}
                    data-same-sprite={span.spriteId === selectedSpriteId}
                    data-preview-origin={previewIds.has(span.id)}
                    data-primary-span={selectedSpan?.id === span.id || undefined}
                    data-behavior-drop={spanBehaviorPreview === span.id || undefined}
                    style={spanStyle(span, pixelsPerFrame)}
                    onPointerMove={(event) => channelEvents.current.updateDrag(event)}
                    onPointerUp={(event) => channelEvents.current.finishDrag(event, true)}
                    onPointerCancel={(event) => channelEvents.current.finishDrag(event, false)}
                    onLostPointerCapture={(event) => channelEvents.current.finishDrag(event, false)}
                    onDragOver={
                      canDropBehavior
                        ? (event) => {
                            if (claimStudioBehaviorDrag(event, 'copy'))
                              setBehaviorPreview({ spanId: span.id });
                          }
                        : undefined
                    }
                    onDragLeave={
                      canDropBehavior
                        ? (event) => {
                            if (
                              event.relatedTarget instanceof Node &&
                              event.currentTarget.contains(event.relatedTarget)
                            )
                              return;
                            setBehaviorPreview((current) =>
                              current && 'spanId' in current && current.spanId === span.id
                                ? undefined
                                : current,
                            );
                          }
                        : undefined
                    }
                    onDrop={
                      canDropBehavior && diagramId
                        ? (event) => {
                            if (!claimStudioBehaviorDrag(event, 'copy')) return;
                            setBehaviorPreview(undefined);
                            const definitionId = readStudioBehaviorDrag(
                              event.dataTransfer,
                              diagramId,
                            );
                            if (definitionId)
                              channelEvents.current.onDropBehavior?.(definitionId, {
                                spanId: span.id,
                              });
                          }
                        : undefined
                    }
                  >
                    <button
                      type="button"
                      aria-label={`${name}, ${channel.name}, frames ${span.firstFrame} through ${span.endFrame - 1}`}
                      aria-pressed={selectedIds.has(span.id)}
                      aria-haspopup={canOpenSpanMenu ? 'menu' : undefined}
                      aria-expanded={canOpenSpanMenu ? menuSpan?.id === span.id : undefined}
                      aria-describedby={shortcuts}
                      aria-keyshortcuts={spanShortcuts}
                      data-studio-request-focus={usageSpanId === span.id ? 'cast-usage' : undefined}
                      title={`${name} · Frames ${span.firstFrame}–${span.endFrame - 1}${span.moveable ? ' · Moveable during playback' : ''}${canUpdateRanges ? ' · Drag the right edge to resize or use Extend Sprite (Ctrl/⌘ B)' : ''}`}
                      onClick={(event) => channelEvents.current.clickSpan(event, span)}
                      onPointerDown={(event) => channelEvents.current.begin(event, span, 'move')}
                      onContextMenu={
                        canOpenSpanMenu
                          ? (event) => channelEvents.current.openSpanMenu(event, span)
                          : undefined
                      }
                      onKeyDown={(event) => {
                        if (
                          canOpenSpanMenu &&
                          (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10'))
                        )
                          channelEvents.current.openSpanMenu(event, span);
                        else channelEvents.current.moveOnKey(event, span);
                      }}
                    >
                      <span>
                        {span.moveable && <Move size={12} aria-hidden="true" />}
                        {name}
                      </span>
                      {span.castFrames?.map(({ frame }) => (
                        <i
                          key={frame}
                          className="studio-score-cast-mark"
                          data-cast-frame={span.firstFrame + frame}
                          aria-hidden="true"
                          style={{ left: (frame + 0.5) * pixelsPerFrame }}
                        />
                      ))}
                    </button>
                    {canUpdateRanges && (
                      <>
                        <span
                          aria-hidden="true"
                          className="studio-score-grip studio-score-grip-start"
                          title="Drag to change the first frame"
                          onPointerDown={(event) =>
                            channelEvents.current.begin(event, span, 'start')
                          }
                        />
                        <span
                          aria-hidden="true"
                          className="studio-score-grip studio-score-grip-end"
                          title="Drag right to scale animation · Alt/Option or Ctrl/⌘-drag to keep timing · Shift+Left or Right"
                          onPointerDown={(event) => channelEvents.current.begin(event, span, 'end')}
                        />
                      </>
                    )}
                  </div>
                );
              })}
              {previewByChannel.get(channel.id)?.map((edit) => (
                <span
                  key={edit.spanId}
                  className="studio-score-span-preview"
                  aria-hidden="true"
                  style={spanStyle(edit, pixelsPerFrame)}
                >
                  {preview?.endAnchor === edit.spanId && (
                    <span
                      className="studio-score-end-preview"
                      data-after={edit.endFrame * pixelsPerFrame < 148 || undefined}
                    >
                      End {edit.endFrame - 1} · {edit.endFrame - edit.firstFrame}{' '}
                      {edit.endFrame - edit.firstFrame === 1 ? 'frame' : 'frames'}
                    </span>
                  )}
                </span>
              ))}
              {castPreview?.channelId === channel.id && (
                <span
                  className="studio-score-cast-target"
                  aria-hidden="true"
                  style={{ left: castPreview.firstFrame * pixelsPerFrame }}
                />
              )}
            </div>
          </li>,
          ...(selectedSpan?.channelId === channel.id && selectedSprite && !audioSelected
            ? keyframeTracks.map((track) => (
                <StudioScoreKeyframeTrack
                  key={`keyframes/${track.id}`}
                  track={track}
                  span={selectedSpan}
                  spriteName={selectedSprite.name}
                  pixelsPerFrame={pixelsPerFrame}
                  editable={canEditKeyframe}
                  selectedKeyframeId={selectedKeyframeId}
                  onMove={
                    canMoveKeyframe
                      ? (...args) => channelEvents.current.onMoveKeyframe?.(...args)
                      : undefined
                  }
                  onSelect={(keyframe) =>
                    channelEvents.current.openKeyframe(
                      selectedSpan.id,
                      track.property,
                      keyframe.id,
                      selectedSpan.firstFrame + keyframe.frame,
                    )
                  }
                />
              ))
            : []),
        ])}
      </ul>
    );
  }, [
    activeChannelId,
    audioSelected,
    canCopyOnSpan,
    canDropBehavior,
    canEditKeyframe,
    canMoveKeyframe,
    canOpenSpanMenu,
    canSelectChannel,
    canToggleHidden,
    canToggleSolo,
    canUpdateRanges,
    castPreview,
    channels,
    clipboardEditable,
    diagramId,
    hiddenChannelIds,
    keyframeTracks,
    pixelsPerFrame,
    preview,
    previewSolo,
    menuSpan?.id,
    selectedIds,
    selectedKeyframeId,
    selectedSpan,
    selectedSprite,
    selectedSpriteId,
    shortcuts,
    spanBehaviorPreview,
    spanShortcuts,
    spansByChannel,
    sprites,
    usageSpanId,
  ]);

  if (!scene) return null;

  const menuItems: StudioContextMenuItem[] = [];
  const menuTarget =
    activeMenu && (activeMenu.kind === 'edit' ? clipboardTarget() : activeMenu.target);
  const actionSpanIds = spanIdsForAction(menuSpan);
  if (menuSpan && onOpenSpanScript)
    menuItems.push({ label: 'Script', choose: () => onOpenSpanScript(menuSpan) });
  if (activeMenu && clipboardEditable && (activeMenu.kind !== 'span' || menuSpan)) {
    menuItems.push(
      {
        label: 'Copy Sprites',
        disabled: !onCopySprites || !actionSpanIds.length,
        keyShortcuts: 'Control+C Meta+C',
        shortcutHint: 'Ctrl/⌘ C',
        choose: () => onCopySprites?.(actionSpanIds),
      },
      {
        label: 'Paste Sprites',
        disabled:
          !pasteAvailable || !menuTarget || !channels.some(({ id }) => id === menuTarget.channelId),
        keyShortcuts: 'Control+V Meta+V',
        shortcutHint: 'Ctrl/⌘ V',
        choose: () => {
          if (menuTarget) pasteSprites(menuTarget);
        },
      },
    );
  }
  if (onReverseSequence && (activeMenu?.kind === 'edit' || menuSpan))
    menuItems.push({
      label: 'Reverse Sequence',
      disabled: !actionSpanIds.length || scoreSequenceSaving,
      choose: () => onReverseSequence(actionSpanIds),
    });
  if (onSpaceToTime && actionSpanIds.length > 1 && (activeMenu?.kind === 'edit' || menuSpan))
    menuItems.push({
      label: 'Space to Time…',
      disabled: scoreSequenceSaving || spanMovementSave.saving || channelSave.saving,
      choose: () => onSpaceToTime(actionSpanIds),
    });
  if (onFilmLoop && (activeMenu?.kind === 'edit' || menuSpan))
    menuItems.push({
      label: 'Film Loop…',
      disabled:
        !actionSpanIds.length ||
        scoreSequenceSaving ||
        spanMovementSave.saving ||
        channelSave.saving,
      choose: () => onFilmLoop(actionSpanIds),
    });
  if (onRecordMotion && actionSpanIds.length && (activeMenu?.kind === 'edit' || menuSpan))
    menuItems.push({
      label: 'Record motion…',
      disabled: scoreSequenceSaving || spanMovementSave.saving || channelSave.saving,
      choose: () => onRecordMotion(actionSpanIds, displayedFrame),
    });
  if (onTweenPosition && actionSpanIds.length === 1 && (activeMenu?.kind === 'edit' || menuSpan)) {
    const position = projectTracks?.find(
      (track) => track.spanId === actionSpanIds[0] && track.property === 'position',
    );
    if (position)
      menuItems.push({
        label: 'Tweening…',
        disabled: scoreSequenceSaving || spanMovementSave.saving || channelSave.saving,
        choose: () => onTweenPosition(position.id),
      });
  }
  if (canUpdateRanges && (activeMenu?.kind === 'edit' || menuSpan))
    menuItems.push(extendSprite(actionSpanIds));
  if (menuSpan && onDeletePlacement)
    menuItems.push({
      label: 'Delete Placement',
      keyShortcuts: 'Delete Backspace',
      choose: () => onDeletePlacement(menuSpan),
    });
  if (onEditChannel && activeMenu?.kind === 'edit') {
    menuItems.push({
      label: 'Rename Channel',
      disabled: !selectedChannel || channelSave.saving,
      choose: () => setChannelRename(selectedChannel),
    });
    const index = selectedChannel ? channels.indexOf(selectedChannel) : -1;
    for (const [label, direction] of [
      ['Move Channel Up', -1],
      ['Move Channel Down', 1],
    ] as const) {
      const neighbor = channels[index + direction];
      menuItems.push({
        label,
        disabled: !selectedChannel || !neighbor || channelSave.saving,
        choose: () => {
          if (selectedChannel && neighbor)
            saveChannelAction({
              kind: 'move',
              id: selectedChannel.id,
              sceneId,
              neighborId: neighbor.id,
              direction,
            });
        },
      });
    }
  }
  if (placementPreferences && activeMenu?.kind === 'edit')
    menuItems.push({
      label: 'Placement Preferences',
      choose: () => setEditingPlacementPreferences(true),
    });
  if (onEditFrames && activeMenu) {
    const frame = menuTarget?.frame ?? displayedFrame;
    menuItems.push({
      label: 'Edit Frames…',
      disabled: scoreSequenceSaving || spanMovementSave.saving || channelSave.saving,
      choose: () =>
        frames.openCell(
          frame,
          activeMenu.kind === 'edit' ? undefined : activeMenu.target.channelId,
        ),
    });
  }
  const effectsLabel = effectsLanesHidden ? 'Show Effects Lanes' : 'Hide Effects Lanes';
  const EffectsChevron = effectsLanesHidden ? ChevronRight : ChevronDown;
  function toggleEffects() {
    setRevealedCastAudioId(undefined);
    onSetEffectsLanesHidden?.(!effectsLanesHidden);
  }
  if (onSetEffectsLanesHidden && activeMenu?.kind === 'edit')
    menuItems.push({ label: effectsLabel, choose: toggleEffects });

  return (
    <section
      className="studio-score"
      aria-labelledby={heading}
      data-multiple-spans={selectedSpans.length > 1 || undefined}
      data-channel-preview={Boolean(onToggleChannelHidden || onToggleChannelSolo) || undefined}
      data-score-clipboard-copy={!!onCopySprites || undefined}
      data-score-clipboard-paste={!!onPasteSprites || undefined}
      onFocusCapture={(event) => {
        if (event.target instanceof HTMLElement) lastScoreFocus.current = event.target;
      }}
      onBlurCapture={(event) => {
        if (
          !(event.relatedTarget instanceof Node) ||
          !event.currentTarget.contains(event.relatedTarget)
        ) {
          keyboardFrame.current = undefined;
          if (event.relatedTarget) lastScoreFocus.current = undefined;
        }
      }}
      onKeyDown={clipboardEditable || canUpdateRanges ? scoreShortcut : undefined}
      onDragOver={(event) => {
        if (claimStudioBehaviorDrag(event, 'none')) setBehaviorPreview(undefined);
      }}
      onDrop={(event) => {
        if (claimStudioBehaviorDrag(event, 'none')) setBehaviorPreview(undefined);
      }}
    >
      {activeMenu && menuItems.length > 0 && (
        <StudioContextMenu
          anchor={activeMenu}
          label={`Score ${activeMenu.kind} actions`}
          close={closeActionMenu}
          items={menuItems}
          scoreClipboardScope={{ copy: !!onCopySprites, paste: !!onPasteSprites }}
        />
      )}
      {frames.dialog}
      {renamingChannel &&
        onEditChannel &&
        createPortal(
          <ScoreChannelRenameDialog
            key={renamingChannel.id}
            channel={renamingChannel}
            onEditChannel={onEditChannel}
            close={() => setChannelRename(undefined)}
          />,
          document.fullscreenElement ?? document.body,
        )}
      {editingPlacementPreferences &&
        placementPreferences &&
        createPortal(
          <ScorePlacementPreferences
            {...placementPreferences}
            close={() => setEditingPlacementPreferences(false)}
          />,
          document.fullscreenElement ?? document.body,
        )}
      <header className="studio-score-header">
        <h2 id={heading}>{windowId === 'score2' ? 'Score 2' : 'Score'}</h2>
        <span className="studio-score-scene" title={scene.name}>
          {scene.name}
        </span>
        {onFilmLoop && diagramId && actionSpanIds.length > 0 && (
          <button
            type="button"
            className="studio-action-icon"
            aria-label="Create Film Loop"
            title="Create Film Loop or drag to Cast"
            draggable
            disabled={scoreSequenceSaving || spanMovementSave.saving || channelSave.saving}
            onDragStart={(event) => {
              event.stopPropagation();
              event.dataTransfer.effectAllowed = 'copy';
              event.dataTransfer.setData(
                studioLoopDragType,
                [diagramId, ...actionSpanIds].join('/'),
              );
            }}
            onClick={() => onFilmLoop(actionSpanIds)}
          >
            <Film size={16} aria-hidden="true" />
          </button>
        )}
        {(clipboardEditable ||
          canEditSequence ||
          canUpdateRanges ||
          onEditChannel ||
          onEditFrames ||
          onSetEffectsLanesHidden ||
          placementPreferences) && (
          <button
            ref={scoreEditButton}
            type="button"
            className="studio-action-icon"
            aria-label="Edit Score"
            title="Edit Score"
            aria-haspopup="menu"
            aria-expanded={activeMenu?.kind === 'edit'}
            onClick={(event) => {
              if (activeMenu?.kind === 'edit') closeActionMenu();
              else
                setActionMenu({ ...scriptMenuAnchor(event.currentTarget), sceneId, kind: 'edit' });
            }}
          >
            <Pencil size={16} aria-hidden="true" />
          </button>
        )}
        {hasTimeline && (
          <label className="studio-score-zoom" title="Score zoom">
            <ZoomIn size={15} aria-hidden="true" />
            <select
              aria-label="Score zoom"
              value={zoom}
              onChange={(event) => {
                const next = Number(event.currentTarget.value);
                zoomScroll.current = ((scrollport.current?.scrollLeft ?? 0) * next) / zoom;
                setZoom(next);
              }}
            >
              {zoomLevels.map((level) => (
                <option key={level} value={level}>
                  {level}%
                </option>
              ))}
            </select>
          </label>
        )}
        {onEditSpans && spans.size > 0 && (
          <button
            type="button"
            className="studio-action-icon"
            aria-label="Select multiple spans"
            title="Select multiple spans"
            aria-pressed={multiple}
            onClick={() => setMultiple(!multiple)}
          >
            <SquareDashedMousePointer size={16} aria-hidden="true" />
          </button>
        )}
        {onEditKeyframe && selectedSpan && selectedSprite && !selectedAudio && (
          <StudioScoreKeyframeAdd
            key={documentSession}
            project={project}
            span={selectedSpan}
            sprite={selectedSprite}
            frame={displayedFrame}
            tracks={keyframeTracks}
            onEdit={openKeyframe}
          />
        )}
        {onEditChannel && (
          <button
            type="button"
            className="studio-action-icon"
            aria-label="Add channel"
            title="Add channel"
            disabled={channelSave.saving}
            onClick={() =>
              saveChannelAction(
                activeChannelAction?.kind === 'add'
                  ? activeChannelAction
                  : { kind: 'add', id: crypto.randomUUID(), sceneId },
              )
            }
          >
            <ListPlus size={16} aria-hidden="true" />
          </button>
        )}
      </header>
      {selectionError && (
        <p className="studio-score-error" role="alert">
          {selectionError}
        </p>
      )}
      {onEditScoreEntry && effectSession === documentSession && effectSave.error && (
        <div className="studio-score-move-error">
          <p className="studio-score-error" role="alert">
            {effectSave.error}
          </p>
          <button
            type="button"
            className="studio-action-icon"
            aria-label="Dismiss Score effects error"
            onClick={effectSave.clearError}
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      )}
      {activeChannelAction && channelSave.error && (
        <div className="studio-score-move-error">
          <p className="studio-score-error" role="alert" tabIndex={-1} ref={channelSave.alert}>
            {channelSave.error}
          </p>
          {pendingChannelMove && (
            <button
              type="button"
              onClick={() => {
                scoreEditButton.current?.focus({ preventScroll: true });
                saveChannelAction(pendingChannelMove);
              }}
            >
              Retry channel move
            </button>
          )}
          <button
            type="button"
            className="studio-action-icon"
            aria-label="Discard channel edit"
            title="Discard channel edit"
            onClick={() => {
              setChannelAction(undefined);
              channelSave.clearError();
              scoreEditButton.current?.focus({ preventScroll: true });
            }}
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      )}
      {activeSpanMovement && spanMovementSave.error && (
        <div className="studio-score-move-error">
          <p className="studio-score-error" role="alert" tabIndex={-1} ref={spanMovementSave.alert}>
            {spanMovementSave.error}
          </p>
          <button
            type="button"
            onClick={() => {
              activeSpanMovement.trigger?.focus({ preventScroll: true });
              saveSpanMovement(activeSpanMovement);
            }}
          >
            Retry span {activeSpanMovement.action}
          </button>
          <button
            type="button"
            className="studio-action-icon"
            aria-label="Discard span movement"
            title="Discard span movement"
            onClick={() => {
              activeSpanMovement.trigger?.focus({ preventScroll: true });
              setSpanMovement(undefined);
              spanMovementSave.clearError();
            }}
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      )}
      {activeEventMove?.error && (
        <div className="studio-score-move-error">
          <span className="studio-score-error" role="alert">
            Frame {activeEventMove.change.edit.point.frame}. {activeEventMove.error}
          </span>
          <button
            type="button"
            onClick={() => {
              activeEventMove.trigger.focus({ preventScroll: true });
              void saveEventMove(activeEventMove);
            }}
          >
            Retry move
          </button>
          <button
            type="button"
            className="studio-action-icon"
            aria-label="Cancel move"
            title="Cancel move"
            onClick={() => {
              activeEventMove.trigger.focus({ preventScroll: true });
              setEventMove(undefined);
            }}
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      )}
      {channels.length === 0 && (
        <p className="studio-score-empty">Add a channel to arrange sprites in this scene.</p>
      )}
      {hasTimeline && (
        <div
          className="studio-score-scroll"
          role="region"
          aria-label="Score channels and frames"
          tabIndex={0}
          ref={scrollport}
        >
          <div
            className="studio-score-grid"
            style={rulerStyle}
            data-selecting-frames={!!frames.highlight || undefined}
            {...frames.gridEvents}
          >
            <div className="studio-score-ruler">
              {onSetEffectsLanesHidden ? (
                <button
                  type="button"
                  className="studio-score-track-label studio-score-effects-toggle"
                  aria-expanded={!effectsLanesHidden}
                  aria-label={`Channels · ${effectsLabel}`}
                  title={effectsLabel}
                  onClick={toggleEffects}
                >
                  {frames.readout ?? (
                    <>
                      <EffectsChevron size={15} aria-hidden="true" />
                      Channels
                    </>
                  )}
                </button>
              ) : (
                <span className="studio-score-track-label">{frames.readout ?? 'Channels'}</span>
              )}
              <div
                className="studio-score-time-labels"
                aria-hidden={!onPreviewFrame}
                role={onPreviewFrame ? 'slider' : undefined}
                tabIndex={onPreviewFrame ? 0 : undefined}
                aria-label={onPreviewFrame ? 'Score playhead' : undefined}
                aria-keyshortcuts={
                  onPreviewFrame
                    ? [canUpdateRanges && extendShortcut, onEditFrames && 'Enter']
                        .filter(Boolean)
                        .join(' ') || undefined
                    : undefined
                }
                title={onEditFrames ? 'Double-click or Shift-drag to edit frames' : undefined}
                aria-describedby={onPreviewFrame ? rulerHelp : undefined}
                aria-valuemin={onPreviewFrame ? 0 : undefined}
                aria-valuemax={onPreviewFrame ? frameCount - 1 : undefined}
                aria-valuenow={onPreviewFrame ? displayedFrame : undefined}
                aria-valuetext={
                  onPreviewFrame
                    ? `${previewFrame === undefined ? 'Frame' : 'Preview frame'} ${displayedFrame}`
                    : undefined
                }
                onPointerDown={beginScrub}
                onMouseDown={(event) => {
                  if (!onEditFrames || event.button !== 0 || event.detail !== 2 || !scrub.current)
                    return;
                  event.preventDefault();
                  frames.beginRuler(
                    event.currentTarget,
                    scrub.current.pointerId,
                    event.clientX,
                    event.clientY,
                  );
                  scrub.current = undefined;
                }}
                onDoubleClick={
                  onEditFrames
                    ? (event) => {
                        if (frames.dialog) return;
                        const frame = frameAt(event.clientX, event.currentTarget);
                        frames.open({ firstFrame: frame, lastFrame: frame });
                      }
                    : undefined
                }
                onPointerMove={scrubbing}
                onPointerUp={(event) => finishScrub(event, true)}
                onPointerCancel={(event) => finishScrub(event, false)}
                onLostPointerCapture={(event) => finishScrub(event, false)}
                onKeyDown={previewOnKey}
                onBlur={() => {
                  keyboardFrame.current = undefined;
                }}
                onDragOver={rulerDrop?.over}
                onDragLeave={rulerDrop?.leave}
                onDrop={rulerDrop?.drop}
              >
                {ticks.map((frame) => (
                  <span key={frame} style={{ left: frame * pixelsPerFrame }}>
                    {frame}
                  </span>
                ))}
                {loop && (
                  <i
                    className="studio-score-loop-range"
                    aria-hidden="true"
                    data-loop-start={loop.firstFrame}
                    data-loop-end={loop.endFrame}
                    style={{
                      left: loop.firstFrame * pixelsPerFrame,
                      width: (loop.endFrame - loop.firstFrame) * pixelsPerFrame,
                    }}
                  />
                )}
                {playheadFrame !== undefined && playheadFrame < scene.frameCount && (
                  <i
                    className="studio-score-playhead"
                    data-playhead-frame={playheadFrame}
                    style={{ left: playheadFrame * pixelsPerFrame }}
                  />
                )}
                {previewFrame !== undefined && previewFrame < frameCount && (
                  <i
                    className="studio-score-playhead studio-score-preview-playhead"
                    data-preview-frame={previewFrame}
                    style={{ left: previewFrame * pixelsPerFrame }}
                  />
                )}
                {rulerDrop?.frame !== undefined && (
                  <i
                    className="studio-score-behavior-frame"
                    data-behavior-drop-frame={rulerDrop.frame}
                    style={{ left: rulerDrop.frame * pixelsPerFrame }}
                    aria-hidden="true"
                  />
                )}
              </div>
            </div>
            {(effectsLanesHidden
              ? (['markers'] as const)
              : (Object.keys(pointLanes) as PointKind[])
            ).map((kind) => (
              <ScorePointLane
                key={kind}
                kind={kind}
                effect={kind === 'markers' ? undefined : effectControl(kind)}
                sceneId={sceneId}
                points={lanePoints[kind]}
                pixelsPerFrame={pixelsPerFrame}
                selected={selectedPoint?.kind === kind ? selectedPoint.id : undefined}
                frameDrop={kind === 'frameCode' ? frameDrop('code') : undefined}
                actions={eventActions(kind)}
                placement={
                  kind === 'transition' && canEditPoints.transition ? (
                    <StudioScoreFrameSelection
                      key={sceneId}
                      buttonRef={transitionPlacement}
                      label="Add transition on timeline"
                      frameCount={frameCount}
                      pixelsPerFrame={pixelsPerFrame}
                      currentFrame={displayedFrame}
                      range
                      onSelect={(frame, duration, _input, trigger) =>
                        addTransition(frame, duration, trigger)
                      }
                    />
                  ) : kind === 'frameCode' && onSelectFrameBehavior ? (
                    <StudioScoreFrameSelection
                      key={sceneId}
                      label="Open frame code on timeline"
                      frameCount={frameCount}
                      pixelsPerFrame={pixelsPerFrame}
                      currentFrame={displayedFrame}
                      onSelect={(frame, _, input) => openFrameCode(frame, input)}
                      onDoubleSelect={(frame) => openFrameCode(frame, 'edit-source')}
                    />
                  ) : undefined
                }
                onDoubleSelect={
                  kind === 'frameCode' && onSelectFrameBehavior
                    ? (point) => openFrameCode(point.frame, 'edit-source')
                    : undefined
                }
                onSelect={(point, button, addButton, input) => {
                  if (kind === 'frameCode' && onSelectFrameBehavior) {
                    openFrameCode(point.frame, input);
                    return;
                  }
                  setSelectedAudioId(undefined);
                  setSelectedPoint({ kind, id: point.id });
                  if (kind !== 'frameCode' && kind !== 'transition' && canEditPoints[kind])
                    openEventEditor(kind, point.frame, button, addButton, point.id);
                  if (kind === 'transition' && canEditPoints.transition)
                    openEventEditor(
                      kind,
                      point.frame,
                      button,
                      transitionPlacement.current,
                      point.id,
                    );
                  onPreviewFrame?.(point.frame);
                }}
              />
            ))}
            {(audioPlacement || audioEffect) && (
              <div className="studio-score-row" data-effect-off={audioOff || undefined}>
                <span
                  className="studio-score-track-label studio-score-point-label"
                  title={audioPlacement ? 'Drag audio from Cast onto a frame' : undefined}
                >
                  {audioEffect && <ScoreEffectSwitch name="Audio" control={audioEffect} />}
                  <span>Audio</span>
                </span>
                <div
                  className="studio-score-track"
                  data-frame-effect="audio"
                  role={audioPlacement ? 'group' : undefined}
                  aria-label={audioPlacement ? 'Score audio placement' : undefined}
                  onDragOver={(event) => {
                    if (
                      !audioPlacement ||
                      !event.dataTransfer.types.includes(studioCastAudioDragType)
                    )
                      return;
                    event.preventDefault();
                    event.stopPropagation();
                    event.dataTransfer.dropEffect = 'copy';
                    const frame = dropFrame(event);
                    setAudioDropPreview((current) =>
                      current?.sceneId === sceneId && current.frame === frame
                        ? current
                        : { sceneId, frame },
                    );
                  }}
                  onDragLeave={() => setAudioDropPreview(undefined)}
                  onDrop={(event) => {
                    if (
                      !audioPlacement ||
                      !event.dataTransfer.types.includes(studioCastAudioDragType)
                    )
                      return;
                    event.preventDefault();
                    event.stopPropagation();
                    setAudioDropPreview(undefined);
                    const castId = event.dataTransfer.getData(studioCastAudioDragType);
                    if (castId) onDropAudio(castId, { sceneId, firstFrame: dropFrame(event) });
                  }}
                >
                  {audioPlacement && audioDropPreview?.sceneId === sceneId && (
                    <span
                      className="studio-score-cast-target"
                      aria-hidden="true"
                      style={{ left: audioDropPreview.frame * pixelsPerFrame }}
                    />
                  )}
                </div>
              </div>
            )}
            {visibleAudioClips.map((clip) => (
              <div
                className="studio-score-row"
                key={clip.id}
                data-effect-off={audioOff || undefined}
              >
                <span className="studio-score-track-label" title={clip.name}>
                  Audio · {clip.name}
                </span>
                <div className="studio-score-track" data-frame-effect="audio">
                  <div className="studio-score-span" style={spanStyle(clip, pixelsPerFrame)}>
                    <button
                      type="button"
                      aria-label={`Audio clip ${clip.name}, frames ${clip.firstFrame} to ${clip.endFrame}`}
                      aria-description={audioOff ? effectOffDescription : undefined}
                      aria-haspopup={effectsEditable ? 'dialog' : undefined}
                      aria-pressed={selectedAudio?.id === clip.id}
                      data-studio-request-focus={usageClipId === clip.id ? 'cast-usage' : undefined}
                      onClick={(event) => {
                        setSelectedAudioId(clip.id);
                        setSelectedPoint(undefined);
                        if (effectsEditable)
                          openEventEditor(
                            'audio',
                            clip.firstFrame,
                            event.currentTarget,
                            null,
                            clip.id,
                          );
                        onPreviewFrame?.(clip.firstFrame);
                      }}
                    >
                      <span>{clip.name}</span>
                    </button>
                  </div>
                </div>
              </div>
            ))}
            {channelRows}
            {frames.highlight}
          </div>
        </div>
      )}
      {onPreviewFrame && (
        <span className="studio-score-shortcuts" id={rulerHelp}>
          {loop && `Loop frames ${loop.firstFrame} through ${loop.endFrame - 1}. `}
          Use arrow keys to preview frames, Page Up or Page Down to move ten frames, and Home or End
          to preview the first or last frame.
          {onEditFrames &&
            ' Press Enter or double-click the ruler to edit frames. Shift-drag the ruler for whole frames or start on an empty cell to select rows.'}
          {onEditFrames && onLoopFrames && ' Choose Loop selected frames to repeat that range.'}
          {canUpdateRanges && ' Press Command or Control+B to end selected sprites on this frame.'}
        </span>
      )}
      {editedAudio &&
        onEditScoreEntry &&
        effectsEditable &&
        createPortal(
          <ScoreAudioClipEditor
            key={editedAudio.id}
            clip={editedAudio}
            frameCount={frameCount}
            sourceFrames={sourceFrameCount(
              project,
              project.cast.find(({ id }) => id === editedAudio.castId)?.content,
            )}
            onSave={(point) =>
              onEditScoreEntry({ kind: 'audio', edit: { original: editedAudio, point } })
            }
            onRemove={() => onEditScoreEntry({ kind: 'audio', edit: { original: editedAudio } })}
            onClose={closeEventEditor}
          />,
          document.fullscreenElement ?? document.body,
        )}
      {onEditScoreEntry &&
        markerDraft &&
        (!markerDraft.pointId || markerDraft.original) &&
        createPortal(
          <ScoreMarkerForm
            key={`${sceneId}/${markerDraft.pointId ?? 'new'}/${markerDraft.initialFrame}`}
            scene={scene}
            marker={markerDraft.original}
            initialFrame={markerDraft.original ? undefined : markerDraft.initialFrame}
            dialog
            onEdit={(edit) => onEditScoreEntry({ kind: 'marker', edit })}
            onSaved={({ id }) => savedEvent('markers', id)}
            onClose={() => closeEventEditor()}
            onRemoved={() => closeEventEditor(true)}
          />,
          document.fullscreenElement ?? document.body,
        )}
      {onEditScoreEntry &&
        effectsEditable &&
        cueDraft &&
        (!cueDraft.pointId || cueDraft.original) &&
        createPortal(
          <ScoreCueForm
            key={`${sceneId}/${cueDraft.pointId ?? 'new'}/${cueDraft.initialFrame}`}
            project={project}
            waitKind={cueDraft.waitKind}
            scene={scene}
            scenes={new Map(scenes.map((item) => [item.id, item]))}
            markers={project.markers ?? []}
            cue={cueDraft.original}
            initialFrame={cueDraft.original ? undefined : cueDraft.initialFrame}
            dialog
            onEdit={(edit) => onEditScoreEntry({ kind: 'cue', edit })}
            onSaved={({ id }) => savedEvent('cues', id)}
            onClose={() => closeEventEditor()}
            onRemoved={() => closeEventEditor(true)}
          />,
          document.fullscreenElement ?? document.body,
        )}
      {onEditScoreEntry && effectsEditable && tempoDraft && (
        <ScoreTempoEditor
          key={`${sceneId}/${tempoDraft.original?.id ?? 'new'}/${tempoDraft.initialFrame}`}
          sceneId={sceneId}
          initialFrame={tempoDraft.initialFrame}
          frameCount={frameCount}
          point={tempoDraft.original}
          onWait={(frame, waitKind) => {
            const original = project.cues?.find(
              (cue) =>
                cue.sceneId === sceneId && cue.frame === frame && cue.action.kind === waitKind,
            );
            setPointEditor({
              kind: 'cues',
              sceneId,
              initialFrame: frame,
              original,
              pointId: original?.id,
              waitKind,
            });
          }}
          onEdit={(edit) => onEditScoreEntry({ kind: 'tempo', edit })}
          onClose={(removed, id) => {
            if (id) setSelectedPoint({ kind: 'tempo', id });
            closeEventEditor(removed);
          }}
        />
      )}
      {onEditScoreEntry && effectsEditable && paletteDraft && (
        <ScorePaletteEditor
          key={`${sceneId}/${paletteDraft.original?.id ?? 'new'}/${paletteDraft.initialFrame}`}
          selection={paletteDraft}
          frameCount={frameCount}
          points={project.palettePoints}
          onEdit={onEditScoreEntry}
          onClose={(removed, id) => {
            if (id) setSelectedPoint({ kind: 'palette', id });
            closeEventEditor(removed);
          }}
        />
      )}
      {onEditScoreEntry && effectsEditable && frameCount >= 2 && transitionDraft && (
        <ScoreTransitionEditor
          key={`${sceneId}/${transitionDraft.original?.id ?? 'new'}/${transitionDraft.initialFrame}`}
          sceneId={sceneId}
          scenes={project.scenes}
          stageFrame={project.stageFrame}
          initialFrame={transitionDraft.initialFrame}
          initialDuration={transitionDraft.durationFrames ?? 1}
          frameCount={frameCount}
          point={transitionDraft.original}
          onEdit={(edit) => onEditScoreEntry({ kind: 'transition', edit })}
          onClose={(removed, id) => {
            if (id) setSelectedPoint({ kind: 'transition', id });
            closeEventEditor(removed);
          }}
        />
      )}
      <span className="studio-score-shortcuts" id={shortcuts}>
        Use the arrow keys to move in time or between channels. Select the span to enter exact
        frames.{' '}
        {onEditSpans &&
          'Drag the right edge out to scale the animation. Hold Alt, Option, Control or Command while dragging to keep keyframes and Cast changes in place. Shift+Left or Right adjusts the last frame. Command or Control+B ends the span at the playhead. Turn on Select multiple spans or hold Shift, Control or Command while selecting to edit spans together.'}
      </span>
      {!selectedAudio &&
        selectedSpan &&
        onEditSpans &&
        (selectedSpans.length > 1 ? (
          <ScoreGroupEditor
            key={`${documentSession}/${selectedSpans.map(({ id }) => id).join('/')}`}
            sceneId={sceneId}
            timeline={timeline}
            spans={selectedSpans}
            tracks={selectedTracks}
            busy={spanMovementSave.saving}
            onEditSpans={onEditSpans}
            onClear={() => selectSpan(selectedSpan)}
            onRemovePrimary={onRemoveSpan ? () => onRemoveSpan(selectedSpan.id) : undefined}
          />
        ) : (
          <ScoreRangeEditor
            allowMoveable={allowMoveable}
            key={`${documentSession}/${selectedSpan.id}`}
            span={selectedSpan}
            exchangeProject={
              selectedSpanCast && isStudioCastFrameContent(selectedSpanCast.content)
                ? project
                : undefined
            }
            currentFrame={displayedFrame}
            channels={channels}
            sceneId={sceneId}
            frameCount={frameCount}
            tracks={keyframeTracks}
            onEditSpans={onEditSpans}
            onRemoveSpan={onRemoveSpan}
            videoFrames={sourceFrameCount(project, selectedSpanCast?.content)}
            busy={spanMovementSave.saving}
          />
        ))}
      {selectedChannel && onRemoveChannel && (
        <div
          className="studio-score-channel-actions"
          role="group"
          aria-label="Selected Score channel"
        >
          <span>{selectedChannel.name}</span>
          <button
            type="button"
            className="studio-action-icon"
            aria-label="Remove channel"
            title="Remove channel"
            onClick={() => onRemoveChannel(selectedChannel.id)}
          >
            <Trash2 size={16} aria-hidden="true" />
          </button>
        </div>
      )}
    </section>
  );
}
