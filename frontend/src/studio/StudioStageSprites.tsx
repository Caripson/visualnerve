import type { StudioPaletteMap } from './score-palettes';
import { isStudioDirectToStage } from './direct-to-stage';
import { ViewportPortal, useReactFlow, useStore } from '@xyflow/react';
import {
  Fragment,
  lazy,
  Suspense,
  memo,
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import type { StudioSpriteActivationInput } from '../behaviors/language';
import type { PanoramaView } from './panorama';
import type { Graph } from '../model/types';
import { claimStudioBehaviorDrag, readStudioBehaviorDrag } from './behavior-drag';
import type { StudioDrawing, StudioSpriteHighlight } from './behavior-runtime';
import { runtimeSpriteContent, runtimeSpritePng } from './runtime-sprites';
import { matteClipPath, studioMattePath } from './sprite-matte';
import { isStudioBackdropInk } from './ink-modes';
import { StageInkCanvas } from './StageInkCanvas';
import { useStageInkLayers, type LiveInkSource } from './use-stage-ink-layers';
import { studioTrailSlots, trailLayerId, type StudioTrailLayer } from './sprite-trails';
import { inkTintMatrix, studioInkArtwork } from './sprite-ink-artwork';
import { studioDrawingShape } from './stage-drawing';
import { projectStudioFilmLoop } from './film-loop-projection';
import {
  scriptMenuAnchor,
  StudioContextMenu,
  type StudioScriptMenuAnchor,
} from './StudioScriptMenu';
import { studioStageFrameMaxPixels } from './document';
import type {
  CastMember,
  SpriteInstance,
  SpriteQuad,
  StudioAssetV1,
  StudioFilmLoop,
  StudioProjectV1,
  StudioStageFrame,
} from './document';
import type { StudioKeyframeTarget } from './keyframe-authoring';
import type { StudioKeyframeInput, StudioSpriteKeyframeProjection } from './keyframes';
import type { StudioMediaPlayback } from './media-projection';
import { studioPhysicsLimits, type StudioPhysicsCommand } from './physics-definition';
import type { StudioPhysicsSnapshot } from './physics-runtime';
import type { StudioBoundSpriteProperties } from './property-bindings';
import type { StudioScorePosition } from './score-runtime';
import {
  projectStudioSpriteProperties,
  studioCastFrameTransform,
  type StudioSpriteColorOverride,
  type StudioSpriteOpacityOverride,
  type StudioSpritePositionOverride,
} from './sprite-properties';
import { StudioStageVideo } from './StudioMediaPlayback';
import { orderStageFields, StageFieldPreview, StudioStageField } from './StudioStageField';
import { StudioStyledText } from './StudioStyledText';
import { StudioVectorArtwork } from './StudioVectorArtwork';
import type { StageFields } from './stage-fields';
import type { StudioPictureTransition, StudioStageCollider } from './stage-projection';
import { StudioTransitionStack, usePictureLayers } from './StudioTransitionStack';
import {
  isSpriteEdgeOn,
  registeredTransform,
  spriteMatrix,
  spriteOrientation,
  spriteRegistration,
} from './sprite-registration';
import type { StageSpriteGeometryChange } from './stage-sprite-geometry';
import type { StagePrecision } from './stage-precision';
import { StageBoundsReadout } from './StageBoundsReadout';
import { spriteQuadBounds } from './sprite-quad';
import {
  stageSpriteAnchors,
  snapStageSpriteMove,
  stageSpriteDragResize,
} from './stage-sprite-precision';
import { stageSpriteResizeAmount, type StageSpriteResizeHandle } from './stage-sprite-resize';
import {
  stageButtonFontWeight,
  stageSpriteHighlightStrokePx,
  stageSpriteIntersectsFrame,
  stageSpriteMatrix,
  stageSpritePaint,
} from './stage-sprite-rendering';
import './stage-sprites.css';

type StagePosition = { xPx: number; yPx: number };
type Transform = SpriteInstance['transform'];
export type StageActivationInput = Exclude<StudioSpriteActivationInput, 'api'>;

function StageVideoArtwork({ clip, color }: { clip: StudioMediaPlayback; color?: string }) {
  const tintId = useId();
  return (
    <>
      {color && (
        <svg aria-hidden="true" width={0} height={0} style={{ position: 'absolute' }}>
          <defs>
            <filter id={tintId} x={0} y={0} width={1} height={1} colorInterpolationFilters="sRGB">
              <feFlood floodColor={color} result="tint" />
              <feComposite in="tint" in2="SourceAlpha" operator="in" result="masked" />
              <feBlend in="masked" in2="SourceGraphic" mode="multiply" />
            </filter>
          </defs>
        </svg>
      )}
      <div
        style={{ width: '100%', height: '100%', filter: color ? `url("#${tintId}")` : undefined }}
      >
        <StudioStageVideo clip={clip} />
      </div>
    </>
  );
}

export interface StudioStagePositionRecording {
  key: string;
  target: StudioKeyframeTarget;
  frame: number;
}

type DragPoint = Pick<PointerEvent<HTMLButtonElement>, 'clientX' | 'clientY' | 'altKey'>;

interface Drag {
  diagramId: string;
  spriteId: string;
  source: SpriteInstance;
  pointerId: number;
  button: HTMLButtonElement;
  startScreen: { x: number; y: number };
  startFlow: { x: number; y: number };
  origin: StagePosition;
  moving: boolean;
  anchors?: ReturnType<typeof stageSpriteAnchors>;
  toggleGrid?: boolean;
  lastPoint?: DragPoint;
  bodyId?: string;
  positionKey?: string;
  spanId?: string;
  widthScale?: number;
  heightScale?: number;
  recording?: StudioStagePositionRecording;
  sizing?: StageSpriteResizeHandle & { project: StudioProjectV1; transform: Transform };
}

const resizeEdges = ['right', 'bottom'] as const;
function resizeCursor(handle: StageSpriteResizeHandle) {
  const { a, b, c, d } = spriteMatrix(handle);
  const direction = handle.edge === 'right' ? Math.atan2(b, a) : Math.atan2(d, c);
  return ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'][
    (Math.round((direction * 4) / Math.PI) + 4) % 4
  ];
}
const dragThresholdPx = 4;
const arrowOffsets = {
  ArrowUp: { xPx: 0, yPx: -1 },
  ArrowDown: { xPx: 0, yPx: 1 },
  ArrowLeft: { xPx: -1, yPx: 0 },
  ArrowRight: { xPx: 1, yPx: 0 },
};

type SpriteScriptAnchor = StudioScriptMenuAnchor & {
  diagramId: string;
  spriteId: string;
};

function samePosition(a: StagePosition, b: StagePosition) {
  return a.xPx === b.xPx && a.yPx === b.yPx;
}

function StageActivationButton({
  castButton,
  keyTarget,
  label,
  style,
  hidden,
  available,
  children,
  onActivate,
}: {
  castButton?: boolean;
  keyTarget?: string;
  label?: string;
  style?: CSSProperties;
  hidden?: boolean;
  available: boolean;
  children?: ReactNode;
  onActivate: (input: StageActivationInput) => void;
}) {
  const pointer = useRef<StageActivationInput>(undefined);
  const disabled = hidden || !available;
  const control = useCallback(
    (button: HTMLButtonElement | null) => {
      if (!button || disabled) return;
      // Capture focus before React disables the button or removes it from Stage.
      return () => {
        const ownerDocument = button.ownerDocument;
        if (ownerDocument.activeElement !== button) return;
        const artwork = button.closest<HTMLElement>('.studio-stage-artwork');
        const stage = artwork?.closest<HTMLElement>('[data-studio-stage-focus-boundary]');
        requestAnimationFrame(() => {
          const active = ownerDocument.activeElement;
          if (active !== ownerDocument.body && active !== button) return;
          const target =
            artwork?.isConnected && !artwork.closest('[hidden], [inert]') ? artwork : stage;
          if (!target?.isConnected || target.closest('[hidden], [inert]')) return;
          const actions = [
            ...target.querySelectorAll<HTMLButtonElement>(
              'button[data-stage-activation]:not(:disabled)',
            ),
          ].filter((candidate) => !candidate.closest('[hidden], [inert]'));
          if (actions.includes(button)) {
            button.focus({ preventScroll: true });
            return;
          }
          const next = button.isConnected
            ? actions.find(
                (candidate) =>
                  button.compareDocumentPosition(candidate) & Node.DOCUMENT_POSITION_FOLLOWING,
              )
            : undefined;
          (next ?? actions[0] ?? target).focus({ preventScroll: true });
        });
      };
    },
    [disabled],
  );
  return (
    <button
      ref={control}
      type="button"
      data-stage-activation=""
      data-stage-key-target={keyTarget}
      className={
        castButton
          ? 'studio-stage-shape studio-stage-button nodrag nopan'
          : 'studio-stage-actor-action nodrag nopan'
      }
      style={style}
      disabled={disabled}
      inert={hidden || undefined}
      aria-hidden={hidden || undefined}
      aria-label={label}
      onPointerDown={(event) => {
        pointer.current = event.pointerType === 'touch' ? 'touch' : 'pointer';
      }}
      onPointerCancel={() => {
        pointer.current = undefined;
      }}
      onClick={(event) => {
        event.stopPropagation();
        const native = event.nativeEvent;
        const pointerType = 'pointerType' in native ? native.pointerType : undefined;
        // WebKit can label the click following a touch pointer sequence as mouse.
        const input =
          pointerType === 'touch'
            ? 'touch'
            : event.detail === 0
              ? 'keyboard'
              : (pointer.current ?? 'pointer');
        pointer.current = undefined;
        onActivate(input);
      }}
    >
      {children}
    </button>
  );
}

function StageActionOutline({ geometry, scale }: { geometry: CSSProperties; scale: number }) {
  const zoom = useStore((state) => state.transform[2]);
  const stroke = 2 / (zoom * scale);
  return (
    <span
      className="studio-stage-action-outline"
      style={{ ...geometry, '--studio-stage-focus-stroke': `${stroke}px` } as CSSProperties}
      aria-hidden="true"
    />
  );
}

const StageSpriteArtwork = memo(function StageSpriteArtwork({
  member,
  field,
  keyTarget,
  asset,
  inkPng,
  runtimePng,
  matte,
  video,
  nodeTitle,
  widthPx,
  heightPx,
  color,
  onActivate,
  hidden,
  available = true,
}: {
  member: CastMember;
  field?: { sprite: SpriteInstance; route: NonNullable<StageFields>; enabled: boolean };
  keyTarget?: string;
  asset?: StudioAssetV1;
  inkPng?: string;
  runtimePng?: string;
  matte?: boolean;
  video?: StudioMediaPlayback;
  nodeTitle?: string;
  widthPx: number;
  heightPx: number;
  color?: string;
  onActivate?: (input: StageActivationInput) => void;
  hidden?: boolean;
  available?: boolean;
}) {
  const tintId = useId();
  const pointSprite =
    field && field.route.pointOnly?.has(field.sprite.id) ? field.sprite.id : undefined;
  const pointScroll = pointSprite && field?.route.editor?.scrolling;
  const registerPointText = useCallback(
    (element: HTMLSpanElement | null) => {
      if (element && pointScroll && pointSprite) return pointScroll.register(pointSprite, element);
    },
    [pointSprite, pointScroll],
  );
  if (asset || runtimePng) {
    const url =
      asset && !runtimePng && !inkPng
        ? `data:${asset.mime};base64,${asset.data}`
        : `data:image/png;base64,${inkPng ?? runtimePng}`;
    return (
      <>
        {color && inkPng && (
          <svg aria-hidden="true" width={0} height={0} style={{ position: 'absolute' }}>
            <defs>
              <filter id={tintId} x={0} y={0} width={1} height={1} colorInterpolationFilters="sRGB">
                <feColorMatrix type="matrix" values={inkTintMatrix(color)} />
              </filter>
            </defs>
          </svg>
        )}
        <img
          src={url}
          alt={member.name}
          draggable={false}
          style={{
            imageRendering: runtimePng || matte ? 'pixelated' : undefined,
            filter: color && inkPng ? `url("#${tintId}")` : undefined,
          }}
        />
        {color && !inkPng && (
          <span
            className="studio-stage-asset-tint"
            aria-hidden="true"
            style={{ backgroundColor: color, maskImage: `url("${url}")` }}
          />
        )}
      </>
    );
  }
  if (video) return <StageVideoArtwork clip={video} color={color} />;

  const { content } = member;
  if (content.kind === 'vector') return <StudioVectorArtwork content={content} />;
  const button = content.kind === 'button';
  const live = pointSprite ? undefined : field?.route.values.get(field.sprite.id);
  const label = content.kind === 'text' || button ? (live?.text ?? content.text) : nodeTitle;
  const runs = content.kind === 'text' ? (live ? live.runs : content.runs) : undefined;
  const artwork =
    (content.kind === 'text' && (content.style || runs)) || button ? (
      <span className="studio-stage-text-content" data-styled={runs ? true : undefined}>
        {runs ? <StudioStyledText text={label!} runs={runs} /> : label}
      </span>
    ) : (
      label
    );
  const paint = stageSpritePaint(content, widthPx, heightPx, color);
  const text = paint.textStyle;
  const appearance: CSSProperties = {
    borderRadius:
      matte && content.kind === 'shape' && content.shape === 'rectangle' ? 0 : undefined,
    backgroundColor: paint.fill,
    borderColor: paint.stroke,
    borderWidth: paint.strokeWidthPx,
    padding: paint.paddingPx,
    color: text?.color,
    fontSize: text?.fontSizePx,
    fontWeight: button ? stageButtonFontWeight : text?.fontWeight,
    fontStyle: text?.fontStyle,
    textAlign: text?.textAlign,
  };
  if (content.kind === 'text' && field?.route.editor && field.enabled)
    return (
      <StudioStageField
        sprite={field.sprite}
        styled={!!content.runs || !!runs}
        autoTab={content.autoTab ?? true}
        editor={field.route.editor}
        disabled={field.route.disabled}
        style={appearance}
      />
    );
  if (
    field &&
    live &&
    (live.editable !== false ||
      live.scrollTop !== undefined ||
      field.route.scrollTops.has(field.sprite.id))
  ) {
    // A paused or locked editor keeps its wrapping, formatting and visible lines.
    return (
      <StageFieldPreview
        id={field.sprite.id}
        fields={field.route}
        styled={!!runs || (content.kind === 'text' && !!content.runs)}
        style={appearance}
      >
        {runs ? <StudioStyledText text={live.text} runs={runs} /> : live.text}
        {live.text.endsWith('\n') && <br />}
      </StageFieldPreview>
    );
  }
  if (button && onActivate)
    return (
      <StageActivationButton
        castButton
        keyTarget={keyTarget}
        style={appearance}
        hidden={hidden}
        available={available}
        onActivate={onActivate}
      >
        {artwork}
      </StageActivationButton>
    );
  return (
    <span
      className={
        content.kind === 'shape'
          ? `studio-stage-shape studio-stage-${content.shape}`
          : button
            ? 'studio-stage-shape studio-stage-button'
            : 'studio-stage-shape'
      }
      style={appearance}
      ref={pointSprite ? registerPointText : undefined}
    >
      {artwork}
    </span>
  );
});

export const FilmLoopArtwork = memo(function FilmLoopArtwork({
  loop,
  frame,
  widthPx,
  heightPx,
  cast,
  assets,
  palette,
}: {
  palette?: StudioPaletteMap;
  loop: StudioFilmLoop;
  frame: number;
  widthPx: number;
  heightPx: number;
  cast: ReadonlyMap<string, CastMember>;
  assets: ReadonlyMap<string, StudioAssetV1>;
}) {
  const { x, y, scaleX, scaleY, layers } = projectStudioFilmLoop(
    loop,
    frame,
    widthPx,
    heightPx,
    cast,
    palette,
  );
  return (
    <div
      style={{
        position: 'absolute',
        pointerEvents: 'none',
        overflow: 'hidden',
        left: x,
        top: y,
        width: loop.bounds.widthPx,
        height: loop.bounds.heightPx,
        transformOrigin: '0 0',
        transform: `scale(${scaleX}, ${scaleY})`,
      }}
    >
      {layers.map(({ sprite, member, rendered }) => {
        const { transform, color, opacity, scale } = rendered;
        const { xPx, yPx, widthPx, heightPx, rotationRad } = transform;
        const asset =
          member.content.kind === 'asset' ? assets.get(member.content.assetId) : undefined;
        const ink = asset && studioInkArtwork(sprite, asset, cast, assets);
        return (
          <div
            key={sprite.id}
            data-film-layer={sprite.id}
            data-stage-ink={sprite.ink?.kind}
            style={{
              position: 'absolute',
              overflow: 'hidden',
              left: xPx,
              top: yPx,
              width: widthPx,
              height: heightPx,
              opacity,
              transform:
                stageSpriteMatrix(transform, scale) ?? `rotate(${rotationRad}rad) scale(${scale})`,
              clipPath: ink?.outline
                ? `path("${matteClipPath(ink.outline, widthPx, heightPx)}")`
                : sprite.matte && asset
                  ? `path("${studioMattePath(asset, widthPx, heightPx)}")`
                  : undefined,
            }}
          >
            <StageSpriteArtwork
              member={member}
              asset={asset}
              inkPng={ink?.png}
              matte={!!ink?.outline || sprite.matte}
              widthPx={widthPx}
              heightPx={heightPx}
              color={color}
            />
          </div>
        );
      })}
    </div>
  );
});

const Panorama = lazy(() => import('./StudioPanorama'));
const StudioStageCorners = lazy(() => import('./StudioStageCorners'));

export function StudioStageSprites({
  graph,
  chartTitles,
  project,
  selection,
  selectedSprites,
  choose,
  toggleSelection,
  multipleSelection = false,
  interactive,
  editGeometry,
  geometrySaving = false,
  distort = false,
  allowResize = false,
  resizeKeepsSquare = false,
  precision,
  editorPosition,
  positionRecording,
  recordPosition,
  animation,
  boundProperties,
  media,
  positionOverrides,
  opacityOverrides,
  colorOverrides,
  palette,
  spriteHighlights,
  drawings,
  transitionOpacity = 1,
  transition,
  replica = false,
  trails,
  physics,
  colliderOutline,
  physicsInput,
  onOpenScript,
  onSpaceToTime,
  onRecordMotion,
  onDropBehavior,
  spriteActivationIds,
  panoramaRoute,
  panoramaViews,
  pointerTargets,
  moveableSprites,
  keyTargets,
  fields,
  onActivateSprite,
  buttonAvailable,
  audienceFrame,
  showHighlightStatus = false,
  showActionFocus = false,
}: {
  graph: Graph;
  chartTitles?: ReadonlyMap<string, string>;
  project: StudioProjectV1;
  selection: string;
  selectedSprites?: ReadonlySet<string>;
  choose: (id: string) => void;
  toggleSelection?: (id: string) => void;
  multipleSelection?: boolean;
  interactive: boolean;
  editGeometry?: (
    sprite: SpriteInstance,
    change: StageSpriteGeometryChange,
    keyboard: boolean,
  ) => void;
  geometrySaving?: boolean;
  distort?: boolean;
  allowResize?: boolean;
  resizeKeepsSquare?: boolean;
  precision?: StagePrecision;
  editorPosition?: StudioScorePosition;
  positionRecording?: StudioStagePositionRecording;
  recordPosition?: (target: StudioKeyframeTarget, input: StudioKeyframeInput) => void;
  animation?: ReadonlyMap<string, StudioSpriteKeyframeProjection>;
  boundProperties?: ReadonlyMap<string, StudioBoundSpriteProperties>;
  media?: ReadonlyMap<string, StudioMediaPlayback>;
  positionOverrides?: readonly StudioSpritePositionOverride[];
  opacityOverrides?: readonly StudioSpriteOpacityOverride[];
  colorOverrides?: readonly StudioSpriteColorOverride[];
  palette?: StudioPaletteMap;
  spriteHighlights?: readonly StudioSpriteHighlight[];
  drawings?: readonly StudioDrawing[];
  transitionOpacity?: number;
  transition?: StudioPictureTransition;
  replica?: boolean;
  trails?: readonly StudioTrailLayer[];
  physics?: StudioPhysicsSnapshot;
  colliderOutline?: StudioStageCollider;
  physicsInput?: { scope: string; send: (command: StudioPhysicsCommand) => void };
  onOpenScript?: (spriteId: string) => void;
  onSpaceToTime?: () => void;
  onRecordMotion?: (spriteId: string) => void;
  onDropBehavior?: (definitionId: string, spriteId: string) => void;
  spriteActivationIds?: ReadonlySet<string>;
  panoramaRoute?: import('./panorama').StudioPanoramaRoute;
  panoramaViews?: Map<string, PanoramaView>;
  pointerTargets?: ReadonlySet<string>;
  moveableSprites?: ReadonlySet<string>;
  keyTargets?: ReadonlySet<string>;
  fields?: StageFields;
  onActivateSprite?: (spriteId: string, input: StageActivationInput) => void;
  buttonAvailable?: (spriteId: string) => boolean;
  audienceFrame?: Pick<StudioStageFrame, 'widthPx' | 'heightPx'>;
  showHighlightStatus?: boolean;
  showActionFocus?: boolean;
}) {
  const flow = useReactFlow();
  const diagramId = graph.diagram.id;
  const drag = useRef<Drag | undefined>(undefined);
  const [preview, setPreview] = useState<{
    spriteId: string;
    position: StagePosition;
    size?: Pick<Transform, 'widthPx' | 'heightPx'>;
  }>();
  const [deformation, setDeformation] = useState<{ sprite: SpriteInstance; quad: SpriteQuad }>();
  const [behaviorDrop, setBehaviorDrop] = useState<string>();
  const [scriptAnchor, setScriptAnchor] = useState<SpriteScriptAnchor>();
  const [focusedActionId, setFocusedActionId] = useState<string>();
  const closeScriptMenu = useCallback(() => setScriptAnchor(undefined), []);
  const layers = usePictureLayers(transition, project.stageFrame);
  const current = layers?.find((l) => l.picture === 'incoming');
  const hasVisibleArtwork = transitionOpacity > 0 && current?.opacity !== 0;
  const audienceArtwork = onActivateSprite !== undefined || audienceFrame !== undefined;
  const dropBehavior = hasVisibleArtwork ? onDropBehavior : undefined;
  const cast = useMemo(
    () => new Map(project.cast.map((member) => [member.id, member])),
    [project.cast],
  );
  const assets = useMemo(
    () => new Map(project.assets.map((asset) => [asset.id, asset])),
    [project.assets],
  );
  const nodeTitles = useMemo(
    () => chartTitles ?? new Map(graph.nodes.map(({ id, title }) => [id, title])),
    [chartTitles, graph.nodes],
  );
  const behaviorPosition = useMemo(
    () => new Map(positionOverrides?.map((change) => [change.spriteId, change])),
    [positionOverrides],
  );
  const behaviorOpacity = useMemo(
    () => new Map(opacityOverrides?.map((change) => [change.spriteId, change])),
    [opacityOverrides],
  );
  const behaviorColor = useMemo(
    () => new Map(colorOverrides?.map((change) => [change.spriteId, change])),
    [colorOverrides],
  );
  const behaviorHighlights = useMemo(
    () => new Map(spriteHighlights?.map((change) => [change.spriteId, change])),
    [spriteHighlights],
  );
  const bodyDefinitions = useMemo(
    () => new Map(project.bodies?.map((body) => [body.id, body])),
    [project.bodies],
  );
  const bodyStates = useMemo(
    () => new Map(physics?.bodies.map((body) => [body.id, body])),
    [physics],
  );
  const recordingSprite = positionRecording?.target.span.spriteId;
  const recordingKey = positionRecording?.key;
  const selectionShortcuts = [
    toggleSelection && 'Shift+Enter Shift+Space',
    onOpenScript && 'Shift+F10',
  ]
    .filter(Boolean)
    .join(' ');
  const movementKey =
    recordingKey ?? (editorPosition && `${editorPosition.sceneId}/${editorPosition.frame}`);
  const openScript = hasVisibleArtwork && interactive && !recordingKey ? onOpenScript : undefined;
  const activeScriptAnchor =
    openScript &&
    scriptAnchor?.diagramId === diagramId &&
    project.sprites.some(({ id }) => id === scriptAnchor.spriteId)
      ? scriptAnchor
      : undefined;
  const recordingControl = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!recordingKey) return;
    const frame = requestAnimationFrame(() =>
      recordingControl.current?.focus({ preventScroll: true }),
    );
    return () => cancelAnimationFrame(frame);
  }, [recordingKey]);
  const movementOrigin = useCallback(
    (sprite: SpriteInstance) =>
      sprite.id === recordingSprite
        ? (animation?.get(sprite.id)?.position ?? sprite.transform)
        : sprite.transform,
    [animation, recordingSprite],
  );
  const canMovePosition = useCallback(
    (sprite: SpriteInstance) =>
      sprite.id === recordingSprite ||
      (!animation?.get(sprite.id)?.drivers.position && !boundProperties?.get(sprite.id)?.position),
    [animation, boundProperties, recordingSprite],
  );

  const physicsScope = physicsInput?.scope;
  const canContinue = useCallback(
    (active: Drag) => {
      if (!hasVisibleArtwork || active.diagramId !== diagramId) return false;
      const sprite = project.sprites.find(({ id }) => id === active.spriteId);
      if (!sprite || sprite.locked) return false;
      const { flipH, flipV, skewDeg, quad } = active.source.transform;
      if (
        sprite.transform.flipH !== flipH ||
        sprite.transform.flipV !== flipV ||
        sprite.transform.skewDeg !== skewDeg ||
        JSON.stringify(quad) !== JSON.stringify(sprite.transform.quad)
      )
        return false;
      const pose = animation?.get(sprite.id);
      if (
        active.sizing &&
        (!allowResize || selection !== sprite.id || active.sizing.project !== project)
      )
        return false;
      return active.bodyId
        ? physicsScope !== undefined &&
            physicsScope === active.positionKey &&
            pose?.spanId === active.spanId &&
            sprite.bodyId === active.bodyId &&
            bodyStates.has(active.bodyId)
        : interactive &&
            movementKey === active.positionKey &&
            pose?.spanId === active.spanId &&
            sprite.castId === active.source.castId &&
            pose?.widthScale === active.widthScale &&
            pose?.heightScale === active.heightScale &&
            canMovePosition(sprite) &&
            samePosition(movementOrigin(sprite), active.origin);
    },
    [
      animation,
      bodyStates,
      canMovePosition,
      diagramId,
      hasVisibleArtwork,
      interactive,
      movementKey,
      movementOrigin,
      physicsScope,
      project,
      allowResize,
      selection,
    ],
  );

  const stop = useCallback((clearPreview = true) => {
    const active = drag.current;
    if (!active) return;
    drag.current = undefined;
    if (clearPreview) setPreview(undefined);
    if (active.button.hasPointerCapture?.(active.pointerId))
      active.button.releasePointerCapture(active.pointerId);
  }, []);

  useLayoutEffect(() => {
    if (drag.current && !canContinue(drag.current)) stop();
  }, [canContinue, stop]);

  useEffect(() => {
    if (!hasVisibleArtwork) setBehaviorDrop(undefined);
  }, [hasVisibleArtwork]);

  useEffect(() => {
    const cancel = () => stop();
    window.addEventListener('blur', cancel);
    return () => {
      window.removeEventListener('blur', cancel);
      stop(false);
    };
  }, [stop]);

  // Recompute from the last raw screen coordinates when a modifier changes
  // what a stationary pointer would commit.
  const modifier = useEffectEvent((event: globalThis.KeyboardEvent) => {
    const active = drag.current;
    if (!active || active.bodyId || !precision) return;
    const down = event.type === 'keydown';
    const point = active.lastPoint;
    if (event.key === 'Alt') {
      if (!point || point.altKey === down) return;
      previewPoint(active, { ...point, altKey: down });
    } else if (precision.grid && (event.code === 'KeyG' || event.key.toLowerCase() === 'g')) {
      if (down && (event.ctrlKey || event.metaKey || event.isComposing)) return;
      event.preventDefault();
      event.stopPropagation();
      if (!!active.toggleGrid === down) return;
      active.toggleGrid = down;
      if (point && !point.altKey) previewPoint(active, point);
    }
  });

  useEffect(() => {
    if (!interactive || !precision) return;
    window.addEventListener('keydown', modifier, true);
    window.addEventListener('keyup', modifier, true);
    return () => {
      window.removeEventListener('keydown', modifier, true);
      window.removeEventListener('keyup', modifier, true);
    };
  }, [interactive, precision]);

  function dragPrecision(active: Drag, event: DragPoint) {
    if (!precision || active.bodyId || event.altKey) return;
    return active.toggleGrid ? { ...precision, snapGrid: !precision.snapGrid } : precision;
  }

  function toFlow(x: number, y: number) {
    return flow.screenToFlowPosition({ x, y }, { snapToGrid: false });
  }

  function start(
    event: PointerEvent<HTMLButtonElement>,
    sprite: SpriteInstance,
    options: { bodyId?: string; sizing?: StageSpriteResizeHandle; anchors?: Drag['anchors'] },
  ) {
    const { bodyId, sizing, anchors } = options;
    if (
      event.button !== 0 ||
      (event.ctrlKey && openScript) ||
      event.isPrimary === false ||
      drag.current ||
      !(bodyId ? physicsInput : interactive)
    )
      return;
    if (!bodyId && !sizing && toggleSelection && (event.shiftKey || multipleSelection)) {
      event.preventDefault();
      event.stopPropagation();
      event.currentTarget.focus({ preventScroll: true });
      toggleSelection(sprite.id);
      return;
    }
    if (sprite.locked) return;
    event.preventDefault();
    event.stopPropagation();
    const button = event.currentTarget;
    button.focus({ preventScroll: true });
    if (!recordingKey && !sizing) choose(sprite.id);
    if (!bodyId && (!canMovePosition(sprite) || (geometrySaving && !recordingKey))) return;
    try {
      button.setPointerCapture?.(event.pointerId);
    } catch {
      return;
    }
    const startScreen = { x: event.clientX, y: event.clientY };
    const { xPx, yPx } = movementOrigin(sprite);
    const pose = animation?.get(sprite.id);
    drag.current = {
      diagramId,
      spriteId: sprite.id,
      source: sprite,
      pointerId: event.pointerId,
      button,
      startScreen,
      startFlow: toFlow(startScreen.x, startScreen.y),
      origin: { xPx, yPx },
      moving: false,
      anchors,
      bodyId,
      positionKey: bodyId ? physicsScope : movementKey,
      spanId: pose?.spanId,
      widthScale: pose?.widthScale,
      heightScale: pose?.heightScale,
      recording: sprite.id === recordingSprite ? positionRecording : undefined,
      ...(sizing && { sizing: { ...sizing, project, transform: sprite.transform } }),
    };
  }

  function dragDelta(active: Drag, event: DragPoint) {
    if (!active.moving) {
      const { x, y } = active.startScreen;
      if (Math.hypot(event.clientX - x, event.clientY - y) < dragThresholdPx) return;
      active.moving = true;
    }
    const pointer = toFlow(event.clientX, event.clientY);
    return { x: pointer.x - active.startFlow.x, y: pointer.y - active.startFlow.y };
  }

  function dragPosition(active: Drag, event: DragPoint) {
    const delta = dragDelta(active, event);
    if (!delta) return;
    const settings = dragPrecision(active, event);
    const offset =
      settings && active.anchors
        ? snapStageSpriteMove(active.anchors, delta, settings, flow.getZoom())
        : delta;
    const xPx = active.origin.xPx + offset.x;
    const yPx = active.origin.yPx + offset.y;
    return Number.isFinite(xPx) && Number.isFinite(yPx) ? { xPx, yPx } : undefined;
  }

  function dragSize(active: Drag, event: DragPoint) {
    const delta = dragDelta(active, event);
    const sizing = active.sizing;
    if (!delta || !sizing) return;
    const amount = stageSpriteResizeAmount(sizing.edge, delta, sizing);
    const settings = dragPrecision(active, event);
    return stageSpriteDragResize(
      sizing.transform,
      sizing,
      amount,
      settings,
      settings && flow.getZoom(),
    );
  }

  function activePointer(event: PointerEvent<HTMLButtonElement>) {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId || active.button !== event.currentTarget)
      return;
    event.stopPropagation();
    return active;
  }

  function update(event: PointerEvent<HTMLButtonElement>) {
    const active = activePointer(event);
    if (!active) return;
    if (!canContinue(active)) {
      stop();
      return;
    }
    const { clientX, clientY, altKey } = event;
    previewPoint(active, { clientX, clientY, altKey });
  }

  function previewPoint(active: Drag, point: DragPoint) {
    active.lastPoint = point;
    if (active.sizing) {
      const resized = dragSize(active, point);
      if (resized)
        setPreview({ spriteId: active.spriteId, position: resized.size, size: resized.size });
      return;
    }
    const position = dragPosition(active, point);
    if (position && !active.bodyId) setPreview({ spriteId: active.spriteId, position });
  }

  function finish(event: PointerEvent<HTMLButtonElement>, commit: boolean) {
    const active = activePointer(event);
    if (!active) return;
    const apply = commit && canContinue(active);
    if (active.sizing) {
      const { project: _project, transform, ...handle } = active.sizing;
      const resized = apply ? dragSize(active, event) : undefined;
      stop();
      if (
        resized &&
        (resized.size.widthPx !== transform.widthPx || resized.size.heightPx !== transform.heightPx)
      )
        editGeometry?.(
          active.source,
          {
            kind: 'resize',
            ...handle,
            amount: resized.amount,
          },
          false,
        );
      return;
    }
    const position = apply ? dragPosition(active, event) : undefined;
    stop();
    if (!position || samePosition(position, active.origin)) return;
    if (!active.bodyId) {
      if (active.recording)
        recordPosition?.(active.recording.target, {
          frame: active.recording.frame,
          value: position,
        });
      else
        editGeometry?.(
          active.source,
          {
            kind: 'move',
            xPx: position.xPx - active.origin.xPx,
            yPx: position.yPx - active.origin.yPx,
          },
          false,
        );
      return;
    }
    if (project.physics && physicsInput) {
      const { pixelsPerMetre } = project.physics;
      const [min, max] = studioPhysicsLimits.impulseNs;
      physicsInput.send({
        kind: 'impulse',
        bodyId: active.bodyId,
        x: Math.max(min, Math.min(max, (2 * (position.xPx - active.origin.xPx)) / pixelsPerMetre)),
        y: Math.max(min, Math.min(max, (2 * (active.origin.yPx - position.yPx)) / pixelsPerMetre)),
      });
    }
  }

  function resizeByKey(
    event: KeyboardEvent<HTMLButtonElement>,
    sprite: SpriteInstance,
    sizing: StageSpriteResizeHandle,
  ) {
    if (event.key === 'Escape' && drag.current?.sizing) {
      event.preventDefault();
      event.stopPropagation();
      stop();
      return;
    }
    if (drag.current || event.altKey || event.ctrlKey || event.metaKey) return;
    const [decrease, increase] =
      sizing.edge === 'right' ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];
    const step = event.key === decrease ? -1 : event.key === increase ? 1 : 0;
    if (!step) return;
    event.preventDefault();
    event.stopPropagation();
    editGeometry?.(
      sprite,
      { kind: 'resize', ...sizing, amount: step * (event.shiftKey ? 10 : 1) },
      true,
    );
  }

  function onKey(event: KeyboardEvent<HTMLButtonElement>, sprite: SpriteInstance) {
    if (event.key === 'Escape' && drag.current) {
      event.preventDefault();
      event.stopPropagation();
      stop();
      return;
    }
    if (
      !interactive ||
      sprite.locked ||
      !canMovePosition(sprite) ||
      drag.current ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      !Object.hasOwn(arrowOffsets, event.key)
    )
      return;
    const { xPx, yPx } = arrowOffsets[event.key as keyof typeof arrowOffsets];
    const amount = event.shiftKey ? 10 : 1;
    event.preventDefault();
    event.stopPropagation();
    if (!recordingKey) choose(sprite.id);
    const origin = movementOrigin(sprite);
    if (positionRecording && sprite.id === recordingSprite)
      recordPosition?.(positionRecording.target, {
        frame: positionRecording.frame,
        value: { xPx: origin.xPx + amount * xPx, yPx: origin.yPx + amount * yPx },
      });
    else editGeometry?.(sprite, { kind: 'move', xPx: amount * xPx, yPx: amount * yPx }, true);
  }

  function showScriptMenu(
    control: HTMLButtonElement,
    spriteId: string,
    point?: { clientX: number; clientY: number },
  ) {
    setScriptAnchor({
      ...scriptMenuAnchor(control, point),
      diagramId,
      spriteId,
    });
  }

  const usesBackdrop = useMemo(
    () =>
      hasVisibleArtwork &&
      (!!trails?.length ||
        project.sprites.some((sprite) => {
          if (isStudioBackdropInk(sprite.ink)) return true;
          const content = cast.get(sprite.castId)?.content;
          return (
            content?.kind === 'filmLoop' &&
            content.source.sprites.some((s) => isStudioBackdropInk(s.ink))
          );
        })),
    [project.sprites, cast, hasVisibleArtwork, trails],
  );
  const [inkViews, setInkViews] = useState<Map<string, PanoramaView>>();
  const cameraChange = useCallback(
    (spriteId: string, view?: PanoramaView) => {
      if (view) panoramaViews?.set(spriteId, view);
      else panoramaViews?.delete(spriteId);
      if (usesBackdrop)
        setInkViews((before) => {
          if (!view && !before?.has(spriteId)) return before;
          const next = new Map(before);
          if (view) next.set(spriteId, view);
          else next.delete(spriteId);
          return next;
        });
    },
    [panoramaViews, usesBackdrop],
  );
  // The Build surface extends past the frame. Only its visible world-space
  // rectangle needs a backdrop, even on an unframed or negative canvas.
  const unbounded = usesBackdrop && !audienceFrame;
  const camera = useStore((s) => (unbounded ? s.transform : undefined));
  const viewportW = useStore((s) => (unbounded ? s.width : 0));
  const viewportH = useStore((s) => (unbounded ? s.height : 0));
  const inkSource = useMemo<LiveInkSource | undefined>(() => {
    if (!usesBackdrop) return;
    // Project the exact unsaved geometry under the pointer. Frame scaling
    // and the registration point are applied later by the shared renderer.
    let visible = project;
    let poses = animation;
    if ((preview && interactive) || deformation) {
      visible = {
        ...project,
        sprites: project.sprites.map((sprite) => {
          if (distort && deformation?.sprite === sprite)
            return { ...sprite, transform: { ...sprite.transform, quad: deformation.quad } };
          if (!interactive || sprite.locked || preview?.spriteId !== sprite.id) return sprite;
          const pose = animation?.get(sprite.id);
          if (pose)
            poses = new Map(animation).set(sprite.id, { ...pose, position: preview.position });
          return {
            ...sprite,
            transform: { ...sprite.transform, ...preview.position, ...preview.size },
          };
        }),
      };
    }
    const viewport = camera && camera[2] > 0 && viewportW > 0 && viewportH > 0;
    const frame = viewport
      ? {
          widthPx: Math.min(studioStageFrameMaxPixels, Math.ceil(viewportW / camera[2]) + 1),
          heightPx: Math.min(studioStageFrameMaxPixels, Math.ceil(viewportH / camera[2]) + 1),
          background: project.stageFrame?.background ?? 'transparent',
        }
      : project.stageFrame;
    if (!frame) return;
    // At very small zoom factors, keep the bounded working area centered.
    const origin = viewport
      ? {
          x: Math.floor(
            (-camera[0] + Math.max(0, viewportW - camera[2] * frame.widthPx) / 2) / camera[2],
          ),
          y: Math.floor(
            (-camera[1] + Math.max(0, viewportH - camera[2] * frame.heightPx) / 2) / camera[2],
          ),
        }
      : undefined;
    return {
      frame,
      origin,
      chart: { diagramName: graph.diagram.name, nodeTitles },
      project: visible,
      panoramaViews: inkViews,
      trails,
      animation: poses,
      boundProperties,
      media,
      positionOverrides,
      opacityOverrides,
      colorOverrides,
      palette,
      physics,
    };
  }, [
    project,
    trails,
    inkViews,
    usesBackdrop,
    camera,
    viewportW,
    viewportH,
    distort,
    deformation,
    preview,
    interactive,
    graph.diagram.name,
    nodeTitles,
    animation,
    boundProperties,
    media,
    positionOverrides,
    opacityOverrides,
    colorOverrides,
    palette,
    physics,
  ]);
  const composed = useStageInkLayers(inkSource, diagramId);
  const highlights: ReactNode[] = [];
  let cornerEditor: ReactNode;
  const orderedFields = orderStageFields(project, animation, fields);
  // A trail is passive artwork. It keeps its slot even when the live
  // sprite leaves the Score or a physics body is temporarily unavailable.
  const trailSlots = new Map<string | undefined, ReactNode[]>();
  for (const [beforeId, bucket] of studioTrailSlots(project.sprites, trails)) {
    const slot: ReactNode[] = [];
    for (const { spriteId } of bucket) {
      const layer = composed.layers.get(trailLayerId(spriteId));
      if (!layer) continue;
      slot.push(
        <StageInkCanvas
          key={trailLayerId(spriteId)}
          trail
          spriteId={spriteId}
          layer={layer}
          zIndex={
            beforeId
              ? orderedFields?.layers.get(beforeId)
              : orderedFields
                ? project.sprites.length
                : undefined
          }
        />,
      );
    }
    trailSlots.set(beforeId, slot);
  }
  const highlightedNames: string[] = [];
  const actionFocus: { label?: string; outline?: ReactNode } = {};
  let readout: ReactNode;
  const picture = (
    <>
      <div
        className={replica ? 'studio-stage-layer' : 'studio-stage-layer studio-stage-artwork'}
        role={onActivateSprite ? 'group' : undefined}
        aria-label={onActivateSprite ? 'Stage artwork' : undefined}
        tabIndex={onActivateSprite ? -1 : undefined}
        style={{
          opacity: transitionOpacity === 1 ? undefined : transitionOpacity,
          isolation: orderedFields ? 'isolate' : undefined,
        }}
        inert={!hasVisibleArtwork || undefined}
        onFocus={
          showActionFocus
            ? ({ target }) => {
                if (target.matches('[data-stage-activation], [data-stage-key-target]'))
                  setFocusedActionId(
                    target.closest<HTMLElement>('[data-sprite-id]')?.dataset.spriteId,
                  );
              }
            : undefined
        }
        onBlur={showActionFocus ? () => setFocusedActionId(undefined) : undefined}
      >
        {(orderedFields?.sprites ?? project.sprites).map((sprite) => {
          const member = cast.get(sprite.castId);
          if (!member) return null;
          const pose = animation?.get(sprite.id);
          const content = runtimeSpriteContent(sprite, member.content, pose?.gifFrame);
          const asset = content.kind === 'asset' ? assets.get(content.assetId) : undefined;
          const clip = content.kind === 'media' ? media?.get(sprite.id) : undefined;
          const video =
            replica && clip
              ? { ...clip, volume: 0, fade: undefined, detachedAudio: undefined }
              : clip;
          const nodeTitle = sprite.nodeId ? nodeTitles.get(sprite.nodeId) : undefined;
          const dragging = interactive && !sprite.locked && preview?.spriteId === sprite.id;
          const filmFrame =
            content.kind === 'filmLoop'
              ? (pose?.filmFrame ?? sprite.filmLoop?.startFrame ?? 0)
              : undefined;
          const body = sprite.bodyId ? bodyDefinitions.get(sprite.bodyId) : undefined;
          const bodyState = body && bodyStates.get(body.id);
          const direct = isStudioDirectToStage(member.content, sprite);
          const rendered = projectStudioSpriteProperties(
            sprite,
            direct ? member.content : content,
            {
              animation: pose,
              binding: boundProperties?.get(sprite.id),
              body,
              physics: physics
                ? { bodyPose: bodyState?.pose, pixelsPerMetre: project.physics?.pixelsPerMetre }
                : undefined,
              positionOverride: behaviorPosition.get(sprite.id),
              opacityOverride: behaviorOpacity.get(sprite.id),
              palette,
              colorOverride: behaviorColor.get(sprite.id),
            },
          );
          if (!rendered) return trailSlots.get(sprite.id) ?? null;
          const { transform, color, opacity, scale } = rendered;
          const registration = spriteRegistration(sprite, content);
          const editedQuad =
            distort && deformation?.sprite === sprite ? deformation.quad : undefined;
          const bounds = editedQuad
            ? { ...transform, quad: editedQuad }
            : dragging
              ? registeredTransform(
                  studioCastFrameTransform(
                    {
                      ...sprite.transform,
                      ...preview.position,
                      ...preview.size,
                      ...spriteOrientation(transform),
                      rotationRad: transform.rotationRad,
                    },
                    pose,
                  ),
                  scale,
                  registration,
                )
              : transform;
          if (dragging && precision)
            readout = (
              <StageBoundsReadout
                bounds={spriteQuadBounds(bounds, scale)}
                rulers={precision.rulers}
              />
            );
          const { xPx, yPx, widthPx, heightPx, rotationRad } = bounds;
          const ink = asset && studioInkArtwork(sprite, asset, cast, assets);
          const matteClip = ink?.outline
            ? `path("${matteClipPath(ink.outline, widthPx, heightPx)}")`
            : !sprite.matte
              ? undefined
              : asset
                ? `path("${studioMattePath(asset, widthPx, heightPx)}")`
                : content.kind === 'shape' && content.shape === 'ellipse'
                  ? 'ellipse(50% 50% at 50% 50%)'
                  : undefined;
          const field =
            !interactive && content.kind === 'text' && fields?.values.has(sprite.id)
              ? fields
              : undefined;
          const fieldEditor =
            field?.editor &&
            field.values.get(sprite.id)?.editable !== false &&
            (field.disabled || keyTargets?.has(sprite.id));
          const button = content.kind === 'button';
          const activate =
            !interactive &&
            !fieldEditor &&
            ((button && content.action) || spriteActivationIds?.has(sprite.id))
              ? onActivateSprite
              : undefined;
          const edgeOn = isSpriteEdgeOn(bounds);
          const offFrame =
            audienceFrame && !stageSpriteIntersectsFrame(audienceFrame, bounds, scale);
          // CSS clipping limits pointer hits but leaves covered buttons in the tab order.
          const clipped =
            current &&
            !current.regions.some(({ x, y, width, height }) =>
              stageSpriteIntersectsFrame(
                { widthPx: width, heightPx: height },
                { ...bounds, xPx: bounds.xPx - x, yPx: bounds.yPx - y },
                scale,
              ),
            );
          const invisible =
            edgeOn ||
            !hasVisibleArtwork ||
            offFrame ||
            clipped ||
            opacity <= 0 ||
            ink?.outline?.ink.length === 0;
          const available = buttonAvailable?.(sprite.id) !== false;
          const pointerTarget =
            !interactive &&
            (!fieldEditor || (!field?.disabled && available)) &&
            !invisible &&
            scale > 0 &&
            (pointerTargets?.has('') || pointerTargets?.has(sprite.id));
          const isSelected =
            interactive && (selectedSprites?.has(sprite.id) ?? selection === sprite.id);
          if (
            distort &&
            content.kind !== 'panorama' &&
            allowResize &&
            editGeometry &&
            isSelected &&
            selection === sprite.id &&
            !sprite.locked &&
            !recordingKey &&
            !invisible &&
            scale > 0 &&
            rendered.sources.rotation.kind !== 'binding' &&
            rendered.sources.scale.kind !== 'binding'
          ) {
            cornerEditor = (
              <StudioStageCorners
                key={sprite.id}
                sprite={sprite}
                transform={transform}
                registration={registration}
                scale={scale}
                preview={editedQuad}
                saving={geometrySaving}
                onPreview={(quad) => setDeformation(quad ? { sprite, quad } : undefined)}
                onSave={(change, keyboard) => editGeometry(sprite, change, keyboard)}
              />
            );
          }
          const sizing =
            !distort &&
            allowResize &&
            editGeometry &&
            isSelected &&
            selection === sprite.id &&
            !sprite.locked &&
            !recordingKey &&
            !invisible &&
            canMovePosition(sprite) &&
            scale > 0
              ? {
                  ...spriteOrientation(bounds),
                  rotationRad,
                  scale,
                  keepSquare: resizeKeepsSquare,
                  ...(pose?.widthScale !== undefined && { widthScale: pose.widthScale }),
                  ...(pose?.heightScale !== undefined && { heightScale: pose.heightScale }),
                  ...(registration && { registration }),
                }
              : undefined;
          const hiddenArtwork = edgeOn || (audienceArtwork && invisible);
          const inputVisible = !interactive && !invisible && available && scale > 0;
          const keyTarget = inputVisible && keyTargets?.has(sprite.id) ? sprite.id : undefined;
          const focusArtwork = !!keyTarget && !activate && !fieldEditor;
          const geometry = {
            left: xPx,
            top: yPx,
            width: widthPx,
            height: heightPx,
            transform:
              stageSpriteMatrix(bounds, scale) ??
              `rotate(${rotationRad}rad)${scale !== 1 ? ` scale(${scale})` : ''}`,
          };
          if (
            showActionFocus &&
            focusedActionId === sprite.id &&
            (activate || (keyTarget && !fieldEditor)) &&
            available &&
            !invisible &&
            scale > 0
          ) {
            actionFocus.label = button ? content.text : sprite.name;
            actionFocus.outline = <StageActionOutline geometry={geometry} scale={scale} />;
          }
          const highlight = behaviorHighlights.get(sprite.id);
          if (!invisible && highlight?.spanId === (pose?.spanId ?? '')) {
            if (showHighlightStatus) highlightedNames.push(sprite.name);
            highlights.push(
              <span
                key={sprite.id}
                className="studio-stage-highlight"
                data-highlight-sprite={sprite.id}
                aria-hidden="true"
                style={{
                  ...geometry,
                  zIndex: project.sprites.length + 2,
                  outline: `${stageSpriteHighlightStrokePx}px solid ${highlight.color}`,
                }}
              />,
            );
          }
          const layer =
            inkSource &&
            !invisible &&
            (isStudioBackdropInk(sprite.ink) || content.kind === 'filmLoop')
              ? composed.layers.get(sprite.id)
              : undefined;
          const control = (
            <div
              className={
                pointerTarget || keyTarget ? 'studio-stage-sprite nopan' : 'studio-stage-sprite'
              }
              data-stage-key-target={focusArtwork ? keyTarget : undefined}
              tabIndex={focusArtwork ? 0 : undefined}
              role={focusArtwork ? 'group' : undefined}
              aria-label={focusArtwork ? `Keyboard input for ${sprite.name}` : undefined}
              data-stage-pointer-sprite={(pointerTarget && !fieldEditor) || undefined}
              data-stage-field-pointer={(pointerTarget && fieldEditor) || undefined}
              data-stage-ink={sprite.ink?.kind}
              data-stage-matte={!!ink?.outline || sprite.matte || undefined}
              data-stage-moveable={
                (pointerTarget && !fieldEditor && moveableSprites?.has(sprite.id)) || undefined
              }
              data-stage-pointer-text={(pointerTarget && content.kind === 'text') || undefined}
              data-stage-pointer-angle={
                pointerTarget && content.kind === 'text' && rotationRad ? rotationRad : undefined
              }
              data-stage-pointer-skew={
                pointerTarget && content.kind === 'text' ? bounds.skewDeg : undefined
              }
              data-sprite-id={replica ? undefined : sprite.id}
              data-direct-to-stage={direct || undefined}
              data-runtime-channel={'runtimeChannel' in sprite ? sprite.runtimeChannel : undefined}
              data-span-id={pose?.spanId || undefined}
              data-film-frame={filmFrame}
              data-gif-frame={
                member.content.kind === 'animatedGif'
                  ? (pose?.gifFrame ?? sprite.gif?.startFrame ?? 0)
                  : undefined
              }
              data-body-id={body?.id}
              data-locked={sprite.locked === true}
              data-position-controlled={interactive && !canMovePosition(sprite) ? true : undefined}
              data-selected={isSelected}
              data-dragging={(dragging && !preview.size) || undefined}
              data-behavior-drop={behaviorDrop === sprite.id || undefined}
              data-behavior-drop-target={dropBehavior ? '' : undefined}
              aria-hidden={hiddenArtwork ? true : undefined}
              inert={hiddenArtwork ? true : undefined}
              onDragOver={
                dropBehavior
                  ? (event) => {
                      if (claimStudioBehaviorDrag(event, 'copy')) setBehaviorDrop(sprite.id);
                    }
                  : undefined
              }
              onDragLeave={
                dropBehavior
                  ? (event) => {
                      if (
                        event.relatedTarget instanceof Node &&
                        event.currentTarget.contains(event.relatedTarget)
                      )
                        return;
                      setBehaviorDrop((current) => (current === sprite.id ? undefined : current));
                    }
                  : undefined
              }
              onDrop={
                dropBehavior
                  ? (event) => {
                      if (!claimStudioBehaviorDrag(event, 'copy')) return;
                      setBehaviorDrop(undefined);
                      const definitionId = readStudioBehaviorDrag(event.dataTransfer, diagramId);
                      if (definitionId) dropBehavior(definitionId, sprite.id);
                    }
                  : undefined
              }
              style={{
                ...geometry,
                // Keep media mounted for sound, even when the image is edge-on.
                display: edgeOn ? 'none' : undefined,
                opacity,
                // Keep the live video element mounted across mode changes. Within
                // the direct plane DOM order still follows the Stage layer order.
                zIndex: direct ? project.sprites.length + 1 : orderedFields?.layers.get(sprite.id),
                pointerEvents: direct && !interactive && !invisible ? 'auto' : undefined,
                // In Build, leave resize handles and the selection outline outside the clip.
                ...(interactive && matteClip
                  ? { '--studio-matte-clip': matteClip }
                  : { clipPath: matteClip }),
              }}
            >
              {layer ? null : content.kind === 'panorama' ? (
                <Suspense fallback={null}>
                  <Panorama
                    key={
                      sprite.id +
                      ':' +
                      member.id +
                      ':' +
                      (pose?.spanId ?? '') +
                      ':' +
                      String(interactive)
                    }
                    spriteId={sprite.id}
                    content={content}
                    assets={assets}
                    label={sprite.name}
                    width={widthPx}
                    height={heightPx}
                    enabled={inputVisible}
                    onView={cameraChange}
                    route={panoramaRoute}
                    onActivate={activate ? (input) => activate(sprite.id, input) : undefined}
                  />
                </Suspense>
              ) : content.kind === 'filmLoop' ? (
                <FilmLoopArtwork
                  palette={palette}
                  loop={content}
                  frame={filmFrame!}
                  widthPx={widthPx}
                  heightPx={heightPx}
                  cast={cast}
                  assets={assets}
                />
              ) : (
                <StageSpriteArtwork
                  member={member.content === content ? member : { ...member, content }}
                  field={
                    field
                      ? { sprite, route: field, enabled: !!fieldEditor && inputVisible }
                      : undefined
                  }
                  keyTarget={keyTarget}
                  asset={asset}
                  inkPng={ink?.png}
                  runtimePng={runtimeSpritePng(sprite)}
                  video={video}
                  nodeTitle={nodeTitle}
                  widthPx={widthPx}
                  heightPx={heightPx}
                  color={color}
                  onActivate={
                    button && activate ? (input) => activate(sprite.id, input) : undefined
                  }
                  hidden={button && invisible}
                  available={available}
                />
              )}
              {activate && content.kind !== 'panorama' && !button && !invisible && (
                <StageActivationButton
                  label={`Activate ${sprite.name}`}
                  keyTarget={keyTarget}
                  available={available}
                  onActivate={(input) => activate(sprite.id, input)}
                />
              )}
              {hasVisibleArtwork &&
                !clipped &&
                interactive &&
                (!sprite.locked || !!openScript) &&
                !activate &&
                (!recordingSprite || recordingSprite === sprite.id) && (
                  <button
                    ref={recordingSprite ? recordingControl : undefined}
                    className="studio-stage-sprite-control nodrag nopan"
                    type="button"
                    aria-label={
                      recordingSprite
                        ? `Record position for ${sprite.name}`
                        : `Select sprite ${sprite.name}`
                    }
                    aria-haspopup={openScript ? 'menu' : undefined}
                    aria-expanded={
                      openScript ? activeScriptAnchor?.spriteId === sprite.id : undefined
                    }
                    aria-pressed={!recordingKey ? isSelected : undefined}
                    aria-keyshortcuts={selectionShortcuts || undefined}
                    onPointerDown={(event) =>
                      start(event, sprite, {
                        anchors: precision && stageSpriteAnchors(transform, scale, registration),
                      })
                    }
                    onPointerMove={update}
                    onPointerUp={(event) => finish(event, true)}
                    onPointerCancel={(event) => finish(event, false)}
                    onLostPointerCapture={(event) => finish(event, false)}
                    onContextMenu={
                      openScript
                        ? (event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            showScriptMenu(event.currentTarget, sprite.id, event);
                          }
                        : undefined
                    }
                    onKeyDown={(event) => {
                      if (
                        openScript &&
                        (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10'))
                      ) {
                        event.preventDefault();
                        event.stopPropagation();
                        showScriptMenu(event.currentTarget, sprite.id);
                      } else if (
                        toggleSelection &&
                        (event.shiftKey || multipleSelection) &&
                        (event.key === 'Enter' || event.key === ' ')
                      ) {
                        event.preventDefault();
                        event.stopPropagation();
                        if (!event.repeat) toggleSelection(sprite.id);
                      } else onKey(event, sprite);
                    }}
                    onClick={(event) => {
                      event.stopPropagation();
                      if (toggleSelection && (event.shiftKey || multipleSelection)) return;
                      if ((event.detail === 0 || sprite.locked) && !recordingKey) choose(sprite.id);
                    }}
                  />
                )}
              {sizing &&
                resizeEdges.map((edge) => {
                  const handle = { ...sizing, edge };
                  const dimension = edge === 'right' ? 'width' : 'height';
                  const shortcuts =
                    edge === 'right'
                      ? 'ArrowLeft ArrowRight Shift+ArrowLeft Shift+ArrowRight'
                      : 'ArrowUp ArrowDown Shift+ArrowUp Shift+ArrowDown';
                  return (
                    <button
                      key={edge}
                      type="button"
                      className="studio-stage-resize-handle nodrag nopan"
                      data-resize-edge={edge}
                      style={{ cursor: resizeCursor(handle) }}
                      aria-label={`Resize ${dimension} of ${sprite.name}`}
                      aria-keyshortcuts={shortcuts}
                      title={`Resize ${dimension}`}
                      onPointerDown={(event) => start(event, sprite, { sizing: handle })}
                      onPointerMove={update}
                      onPointerUp={(event) => finish(event, true)}
                      onPointerCancel={(event) => finish(event, false)}
                      onLostPointerCapture={(event) => finish(event, false)}
                      onKeyDown={(event) => resizeByKey(event, sprite, handle)}
                      onClick={(event) => event.stopPropagation()}
                    />
                  );
                })}
              {hasVisibleArtwork &&
                !fieldEditor &&
                body?.type === 'dynamic' &&
                bodyState &&
                !sprite.locked &&
                physicsInput && (
                  <button
                    type="button"
                    className="studio-stage-impulse nodrag nopan"
                    aria-label={`Drag to apply impulse to ${sprite.name}`}
                    title="Drag and release for one impulse. Use Inspector to enter an exact impulse."
                    onPointerDown={(event) => start(event, sprite, { bodyId: body.id })}
                    onPointerMove={update}
                    onPointerUp={(event) => finish(event, true)}
                    onPointerCancel={(event) => finish(event, false)}
                    onLostPointerCapture={(event) => finish(event, false)}
                    onKeyDown={(event) => onKey(event, sprite)}
                    onClick={() => choose(sprite.id)}
                  />
                )}
            </div>
          );
          return (
            <Fragment key={sprite.id}>
              {trailSlots.get(sprite.id)}
              {layer && (
                <StageInkCanvas
                  layer={layer}
                  spriteId={sprite.id}
                  zIndex={orderedFields?.layers.get(sprite.id)}
                />
              )}
              {control}
            </Fragment>
          );
        })}
        {trailSlots.get(undefined)}
        {!!drawings?.length && (
          <svg
            role="img"
            aria-label="Script drawings"
            data-stage-drawings=""
            width={1}
            height={1}
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              overflow: 'visible',
              pointerEvents: 'none',
              zIndex: orderedFields ? project.sprites.length : undefined,
            }}
          >
            {drawings.map((drawing) => {
              const {
                tag: Shape,
                geometry,
                stroke,
                strokeWidth,
                fill,
              } = studioDrawingShape(drawing, palette);
              return (
                <Shape
                  key={drawing.name}
                  data-drawing={drawing.name}
                  {...geometry}
                  fill={fill}
                  stroke={stroke}
                  strokeWidth={strokeWidth}
                />
              );
            })}
          </svg>
        )}
        {highlights}
      </div>
      {actionFocus.outline}
    </>
  );
  if (replica) return picture;
  const prior = transition?.outgoing;
  const artwork = (
    <ViewportPortal>
      <StudioTransitionStack
        layers={layers}
        outgoing={
          prior && (
            <StudioStageSprites
              replica
              graph={graph}
              chartTitles={chartTitles}
              project={prior.project}
              palette={prior.palette}
              animation={prior.animation}
              media={prior.media}
              audienceFrame={project.stageFrame}
              selection=""
              interactive={false}
              choose={choose}
            />
          )
        }
        detail={
          layers &&
          layers.length > 2 && (
            <StudioStageSprites
              replica
              graph={graph}
              chartTitles={chartTitles}
              project={project}
              fields={
                fields && { ...fields, editor: undefined, scrollTops: new Map(fields.scrollTops) }
              }
              animation={animation}
              media={media}
              audienceFrame={project.stageFrame}
              boundProperties={boundProperties}
              positionOverrides={positionOverrides}
              opacityOverrides={opacityOverrides}
              palette={palette}
              colorOverrides={colorOverrides}
              spriteHighlights={spriteHighlights}
              drawings={drawings}
              trails={trails}
              physics={physics}
              panoramaRoute={panoramaRoute && { states: panoramaRoute.states }}
              selection=""
              interactive={false}
              choose={choose}
            />
          )
        }
      >
        {picture}
      </StudioTransitionStack>
      {cornerEditor && <Suspense fallback={null}>{cornerEditor}</Suspense>}
      {openScript && activeScriptAnchor && (
        <StudioContextMenu
          anchor={activeScriptAnchor}
          label="Sprite actions"
          close={closeScriptMenu}
          items={[
            { label: 'Script', choose: () => openScript(activeScriptAnchor.spriteId) },
            ...(onRecordMotion &&
            project.spans.some((span) => span.spriteId === activeScriptAnchor.spriteId)
              ? [
                  {
                    label: 'Record motion…',
                    choose: () => onRecordMotion(activeScriptAnchor.spriteId),
                  },
                ]
              : []),
            ...(onSpaceToTime && selectedSprites?.has(activeScriptAnchor.spriteId)
              ? [{ label: 'Space to Time…', choose: onSpaceToTime }]
              : []),
          ]}
        />
      )}
      {colliderOutline && (
        <div className="studio-stage-layer" aria-hidden="true">
          <StudioCollider outline={colliderOutline} />
        </div>
      )}
    </ViewportPortal>
  );
  return (
    <>
      {artwork}
      {readout}
      {composed.error && (
        <p className="studio-stage-ink-error" role="alert">
          Ink preview unavailable. {composed.error}
        </p>
      )}
      {actionFocus.label !== undefined && (
        <p className="studio-stage-action-name" aria-hidden="true">
          Focused action: {actionFocus.label}
        </p>
      )}
      {showHighlightStatus && (
        <p className="studio-stage-highlight-status" role="status" aria-label="Stage highlights">
          {highlightedNames.length > 0 ? `Highlighted: ${highlightedNames.join(', ')}` : null}
        </p>
      )}
    </>
  );
}

function StudioCollider({ outline }: { outline: StudioStageCollider }) {
  return (
    <span
      className="studio-stage-collider"
      aria-hidden="true"
      data-collider={outline.kind}
      data-body-id={outline.bodyId}
      style={{
        left: outline.centerX,
        top: outline.centerY,
        width: outline.width,
        height: outline.height,
        transform: `translate(-50%, -50%) rotate(${outline.rotationRad}rad)`,
        borderStyle: outline.sensor ? 'dotted' : 'dashed',
      }}
    />
  );
}
