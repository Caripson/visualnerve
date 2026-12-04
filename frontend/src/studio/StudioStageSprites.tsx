import { ViewportPortal, useReactFlow } from '@xyflow/react';
import {
  memo,
  useCallback,
  useEffect,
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
import { createPortal } from 'react-dom';
import type { StudioSpriteActivationInput } from '../behaviors/language';
import type { Graph } from '../model/types';
import { claimStudioBehaviorDrag, readStudioBehaviorDrag } from './behavior-drag';
import type {
  CastMember,
  SpriteInstance,
  StudioAssetV1,
  StudioProjectV1,
  StudioStageFrame,
} from './document';
import type { StudioSpriteKeyframeProjection } from './keyframes';
import type { StudioMediaPlayback } from './media-projection';
import { studioPhysicsLimits, type StudioPhysicsCommand } from './physics-definition';
import type { StudioPhysicsSnapshot } from './physics-runtime';
import type { StudioBoundSpriteProperties } from './property-bindings';
import {
  projectStudioSpriteProperties,
  type StudioSpriteColorOverride,
  type StudioSpriteOpacityOverride,
} from './sprite-properties';
import { StudioStageVideo } from './StudioMediaPlayback';
import type { StudioStageCollider } from './stage-projection';
import {
  stageButtonFontWeight,
  stageSpriteIntersectsFrame,
  stageSpritePaint,
} from './stage-sprite-rendering';
import './stage-sprites.css';

type StagePosition = { xPx: number; yPx: number };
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

interface Drag {
  diagramId: string;
  spriteId: string;
  pointerId: number;
  button: HTMLButtonElement;
  startScreen: { x: number; y: number };
  startFlow: { x: number; y: number };
  origin: StagePosition;
  moving: boolean;
  bodyId?: string;
  positionKey?: string;
}

const dragThresholdPx = 4;
const arrowOffsets = {
  ArrowUp: { xPx: 0, yPx: -1 },
  ArrowDown: { xPx: 0, yPx: 1 },
  ArrowLeft: { xPx: -1, yPx: 0 },
  ArrowRight: { xPx: 1, yPx: 0 },
};

type SpriteScriptAnchor = {
  diagramId: string;
  spriteId: string;
  left: number;
  top: number;
  control: HTMLButtonElement;
};

function StageScriptMenu({
  anchor,
  close,
  open,
}: {
  anchor: SpriteScriptAnchor;
  close: () => void;
  open: (id: string) => void;
}) {
  const menu = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = menu.current;
    if (!element) return;
    const { width, height } = element.getBoundingClientRect();
    element.style.left = `${Math.max(4, Math.min(anchor.left, window.innerWidth - width - 4))}px`;
    element.style.top = `${Math.max(4, Math.min(anchor.top, window.innerHeight - height - 4))}px`;
    element.querySelector('button')?.focus({ preventScroll: true });
  }, [anchor]);
  useEffect(() => {
    const outside = (event: globalThis.PointerEvent) => {
      if (event.target instanceof Node && !menu.current?.contains(event.target)) close();
    };
    window.addEventListener('pointerdown', outside, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('resize', close);
    };
  }, [close]);
  return createPortal(
    <div
      ref={menu}
      className="toolbar-menu-panel studio-stage-script-menu"
      role="menu"
      aria-label="Sprite actions"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) close();
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        close();
        anchor.control.focus({ preventScroll: true });
      }}
    >
      <button
        type="button"
        role="menuitem"
        onPointerDown={(event) => event.preventDefault()}
        onClick={() => {
          close();
          open(anchor.spriteId);
        }}
      >
        Script
      </button>
    </div>,
    document.fullscreenElement ?? document.body,
  );
}

function samePosition(a: StagePosition, b: StagePosition) {
  return a.xPx === b.xPx && a.yPx === b.yPx;
}

function StageActivationButton({
  castButton,
  label,
  style,
  hidden,
  available,
  children,
  onActivate,
}: {
  castButton?: boolean;
  label?: string;
  style?: CSSProperties;
  hidden?: boolean;
  available: boolean;
  children?: ReactNode;
  onActivate: (input: StageActivationInput) => void;
}) {
  const control = useRef<HTMLButtonElement>(null);
  const pointer = useRef<StageActivationInput>(undefined);
  useLayoutEffect(() => {
    const button = control.current;
    return () => {
      if (!button || document.activeElement !== button) return;
      const artwork = button.closest<HTMLElement>('.studio-stage-layer');
      requestAnimationFrame(() => {
        if (!artwork?.isConnected || document.activeElement !== document.body) return;
        const next = artwork.querySelector<HTMLButtonElement>(
          'button.studio-stage-actor-action:not(:disabled), button.studio-stage-button:not(:disabled)',
        );
        (next ?? artwork).focus({ preventScroll: true });
      });
    };
  }, []);
  return (
    <button
      ref={control}
      type="button"
      className={
        castButton
          ? 'studio-stage-shape studio-stage-button nodrag nopan'
          : 'studio-stage-actor-action nodrag nopan'
      }
      style={style}
      disabled={hidden || !available}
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
        const input = pointerType
          ? pointerType === 'touch'
            ? 'touch'
            : 'pointer'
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

const StageSpriteArtwork = memo(function StageSpriteArtwork({
  member,
  asset,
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
  asset?: StudioAssetV1;
  video?: StudioMediaPlayback;
  nodeTitle?: string;
  widthPx: number;
  heightPx: number;
  color?: string;
  onActivate?: (input: StageActivationInput) => void;
  hidden?: boolean;
  available?: boolean;
}) {
  if (asset) {
    const url = `data:${asset.mime};base64,${asset.data}`;
    return (
      <>
        <img src={url} alt={member.name} draggable={false} />
        {color && (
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
  const button = content.kind === 'button';
  const label = content.kind === 'text' || button ? content.text : nodeTitle;
  const artwork =
    (content.kind === 'text' && content.style) || button ? (
      <span className="studio-stage-text-content">{label}</span>
    ) : (
      label
    );
  const paint = stageSpritePaint(content, widthPx, heightPx, color);
  const text = paint.textStyle;
  const appearance: CSSProperties = {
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
  if (button && onActivate)
    return (
      <StageActivationButton
        castButton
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
    >
      {artwork}
    </span>
  );
});

export function StudioStageSprites({
  graph,
  chartTitles,
  project,
  selection,
  choose,
  interactive,
  move,
  positionRecording,
  animation,
  boundProperties,
  media,
  opacityOverrides,
  colorOverrides,
  transitionOpacity = 1,
  physics,
  colliderOutline,
  onPhysicsCommand,
  onOpenScript,
  onDropBehavior,
  spriteActivationIds,
  onActivateSprite,
  buttonAvailable,
  interactionFrame,
}: {
  graph: Graph;
  chartTitles?: ReadonlyMap<string, string>;
  project: StudioProjectV1;
  selection: string;
  choose: (id: string) => void;
  interactive: boolean;
  move: (id: string, position: StagePosition) => void;
  positionRecording?: { spriteId: string; key: string };
  animation?: ReadonlyMap<string, StudioSpriteKeyframeProjection>;
  boundProperties?: ReadonlyMap<string, StudioBoundSpriteProperties>;
  media?: ReadonlyMap<string, StudioMediaPlayback>;
  opacityOverrides?: readonly StudioSpriteOpacityOverride[];
  colorOverrides?: readonly StudioSpriteColorOverride[];
  transitionOpacity?: number;
  physics?: StudioPhysicsSnapshot;
  colliderOutline?: StudioStageCollider;
  onPhysicsCommand?: (command: StudioPhysicsCommand) => void;
  onOpenScript?: (spriteId: string) => void;
  onDropBehavior?: (definitionId: string, spriteId: string) => void;
  spriteActivationIds?: ReadonlySet<string>;
  onActivateSprite?: (spriteId: string, input: StageActivationInput) => void;
  buttonAvailable?: (spriteId: string) => boolean;
  interactionFrame?: Pick<StudioStageFrame, 'widthPx' | 'heightPx'>;
}) {
  const flow = useReactFlow();
  const diagramId = graph.diagram.id;
  const drag = useRef<Drag | undefined>(undefined);
  const [preview, setPreview] = useState<{ spriteId: string; position: StagePosition }>();
  const [behaviorDrop, setBehaviorDrop] = useState<string>();
  const [scriptAnchor, setScriptAnchor] = useState<SpriteScriptAnchor>();
  const closeScriptMenu = useCallback(() => setScriptAnchor(undefined), []);
  const hasVisibleArtwork = transitionOpacity > 0;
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
  const behaviorOpacity = useMemo(
    () => new Map(opacityOverrides?.map((change) => [change.spriteId, change])),
    [opacityOverrides],
  );
  const behaviorColor = useMemo(
    () => new Map(colorOverrides?.map((change) => [change.spriteId, change])),
    [colorOverrides],
  );
  const bodyDefinitions = useMemo(
    () => new Map(project.bodies?.map((body) => [body.id, body])),
    [project.bodies],
  );
  const bodyStates = useMemo(
    () => new Map(physics?.bodies.map((body) => [body.id, body])),
    [physics],
  );
  const recordingSprite = positionRecording?.spriteId;
  const recordingKey = positionRecording?.key;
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

  const canContinue = useCallback(
    (active: Drag) => {
      if (!hasVisibleArtwork || active.diagramId !== diagramId) return false;
      const sprite = project.sprites.find(({ id }) => id === active.spriteId);
      if (!sprite || sprite.locked) return false;
      return active.bodyId
        ? !!onPhysicsCommand && sprite.bodyId === active.bodyId && bodyStates.has(active.bodyId)
        : interactive &&
            recordingKey === active.positionKey &&
            samePosition(movementOrigin(sprite), active.origin);
    },
    [
      bodyStates,
      diagramId,
      hasVisibleArtwork,
      interactive,
      movementOrigin,
      onPhysicsCommand,
      project.sprites,
      recordingKey,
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

  useEffect(() => {
    if (drag.current && !canContinue(drag.current)) stop();
    if (!hasVisibleArtwork) setBehaviorDrop(undefined);
  }, [canContinue, hasVisibleArtwork, stop]);

  useEffect(() => {
    const cancel = () => stop();
    window.addEventListener('blur', cancel);
    return () => {
      window.removeEventListener('blur', cancel);
      stop(false);
    };
  }, [stop]);

  function toFlow(x: number, y: number) {
    return flow.screenToFlowPosition({ x, y }, { snapToGrid: false });
  }

  function start(event: PointerEvent<HTMLButtonElement>, sprite: SpriteInstance, bodyId?: string) {
    if (
      event.button !== 0 ||
      (event.ctrlKey && openScript) ||
      event.isPrimary === false ||
      drag.current ||
      !(bodyId ? onPhysicsCommand : interactive) ||
      sprite.locked
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    const button = event.currentTarget;
    button.focus({ preventScroll: true });
    if (!recordingKey) choose(sprite.id);
    try {
      button.setPointerCapture?.(event.pointerId);
    } catch {
      return;
    }
    const startScreen = { x: event.clientX, y: event.clientY };
    const { xPx, yPx } = movementOrigin(sprite);
    drag.current = {
      diagramId,
      spriteId: sprite.id,
      pointerId: event.pointerId,
      button,
      startScreen,
      startFlow: toFlow(startScreen.x, startScreen.y),
      origin: { xPx, yPx },
      moving: false,
      bodyId,
      positionKey: recordingKey,
    };
  }

  function dragPosition(active: Drag, event: PointerEvent<HTMLButtonElement>) {
    if (!active.moving) {
      const { x, y } = active.startScreen;
      if (Math.hypot(event.clientX - x, event.clientY - y) < dragThresholdPx) return;
      active.moving = true;
    }
    const pointer = toFlow(event.clientX, event.clientY);
    const xPx = active.origin.xPx + (pointer.x - active.startFlow.x);
    const yPx = active.origin.yPx + (pointer.y - active.startFlow.y);
    return Number.isFinite(xPx) && Number.isFinite(yPx) ? { xPx, yPx } : undefined;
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
    const position = dragPosition(active, event);
    if (position && !active.bodyId) setPreview({ spriteId: active.spriteId, position });
  }

  function finish(event: PointerEvent<HTMLButtonElement>, commit: boolean) {
    const active = activePointer(event);
    if (!active) return;
    const position = commit && canContinue(active) ? dragPosition(active, event) : undefined;
    stop();
    if (!position || samePosition(position, active.origin)) return;
    if (!active.bodyId) {
      move(active.spriteId, position);
      return;
    }
    if (project.physics && onPhysicsCommand) {
      const { pixelsPerMetre } = project.physics;
      const [min, max] = studioPhysicsLimits.impulseNs;
      onPhysicsCommand({
        kind: 'impulse',
        bodyId: active.bodyId,
        x: Math.max(min, Math.min(max, (2 * (position.xPx - active.origin.xPx)) / pixelsPerMetre)),
        y: Math.max(min, Math.min(max, (2 * (active.origin.yPx - position.yPx)) / pixelsPerMetre)),
      });
    }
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
    move(sprite.id, {
      xPx: origin.xPx + amount * xPx,
      yPx: origin.yPx + amount * yPx,
    });
  }

  function showScriptMenu(
    control: HTMLButtonElement,
    spriteId: string,
    point?: { x: number; y: number },
  ) {
    const bounds = control.getBoundingClientRect();
    setScriptAnchor({
      control,
      diagramId,
      spriteId,
      left: point?.x ?? bounds.left,
      top: point?.y ?? bounds.bottom,
    });
  }

  return (
    <ViewportPortal>
      <div
        className="studio-stage-layer studio-stage-artwork"
        role={onActivateSprite ? 'group' : undefined}
        aria-label={onActivateSprite ? 'Stage artwork' : undefined}
        tabIndex={onActivateSprite ? -1 : undefined}
        style={transitionOpacity === 1 ? undefined : { opacity: transitionOpacity }}
        inert={!hasVisibleArtwork || undefined}
      >
        {project.sprites.map((sprite) => {
          const member = cast.get(sprite.castId);
          if (!member) return null;
          const { content } = member;
          const asset = content.kind === 'asset' ? assets.get(content.assetId) : undefined;
          const video = content.kind === 'media' ? media?.get(sprite.id) : undefined;
          const nodeTitle = sprite.nodeId ? nodeTitles.get(sprite.nodeId) : undefined;
          const dragging = interactive && !sprite.locked && preview?.spriteId === sprite.id;
          const pose = animation?.get(sprite.id);
          const body = sprite.bodyId ? bodyDefinitions.get(sprite.bodyId) : undefined;
          const bodyState = body && bodyStates.get(body.id);
          const rendered = projectStudioSpriteProperties(sprite, content, {
            animation: pose,
            binding: boundProperties?.get(sprite.id),
            body,
            physics: physics
              ? { bodyPose: bodyState?.pose, pixelsPerMetre: project.physics?.pixelsPerMetre }
              : undefined,
            opacityOverride: behaviorOpacity.get(sprite.id),
            colorOverride: behaviorColor.get(sprite.id),
          });
          if (!rendered) return null;
          const { transform, color, opacity, scale } = rendered;
          const { xPx, yPx } = dragging ? preview.position : transform;
          const { widthPx, heightPx, rotationRad } = transform;
          const button = content.kind === 'button';
          const activate =
            !interactive && (button || spriteActivationIds?.has(sprite.id))
              ? onActivateSprite
              : undefined;
          const offFrame =
            activate && interactionFrame
              ? !stageSpriteIntersectsFrame(
                  interactionFrame,
                  { xPx, yPx, widthPx, heightPx, rotationRad },
                  scale,
                )
              : false;
          const invisible = !hasVisibleArtwork || offFrame || opacity <= 0;
          const available = buttonAvailable?.(sprite.id) !== false;
          return (
            <div
              key={sprite.id}
              className="studio-stage-sprite"
              data-sprite-id={sprite.id}
              data-span-id={pose?.spanId}
              data-body-id={body?.id}
              data-locked={sprite.locked === true}
              data-selected={interactive && selection === sprite.id}
              data-dragging={dragging || undefined}
              data-behavior-drop={behaviorDrop === sprite.id || undefined}
              data-behavior-drop-target={dropBehavior ? '' : undefined}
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
                left: xPx,
                top: yPx,
                width: widthPx,
                height: heightPx,
                opacity,
                transform: `rotate(${rotationRad}rad)${scale !== 1 ? ` scale(${scale})` : ''}`,
              }}
            >
              <StageSpriteArtwork
                member={member}
                asset={asset}
                video={video}
                nodeTitle={nodeTitle}
                widthPx={widthPx}
                heightPx={heightPx}
                color={color}
                onActivate={button && activate ? (input) => activate(sprite.id, input) : undefined}
                hidden={button && invisible}
                available={available}
              />
              {activate && !button && !invisible && (
                <StageActivationButton
                  label={`Activate ${sprite.name}`}
                  available={available}
                  onActivate={(input) => activate(sprite.id, input)}
                />
              )}
              {hasVisibleArtwork &&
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
                    aria-keyshortcuts={openScript ? 'Shift+F10' : undefined}
                    onPointerDown={(event) => start(event, sprite)}
                    onPointerMove={update}
                    onPointerUp={(event) => finish(event, true)}
                    onPointerCancel={(event) => finish(event, false)}
                    onLostPointerCapture={(event) => finish(event, false)}
                    onContextMenu={
                      openScript
                        ? (event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            showScriptMenu(event.currentTarget, sprite.id, {
                              x: event.clientX,
                              y: event.clientY,
                            });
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
                      } else onKey(event, sprite);
                    }}
                    onClick={(event) => {
                      event.stopPropagation();
                      if ((event.detail === 0 || sprite.locked) && !recordingKey) choose(sprite.id);
                    }}
                  />
                )}
              {hasVisibleArtwork &&
                body?.type === 'dynamic' &&
                bodyState &&
                !sprite.locked &&
                onPhysicsCommand && (
                  <button
                    type="button"
                    className="studio-stage-impulse nodrag nopan"
                    aria-label={`Drag to apply impulse to ${sprite.name}`}
                    title="Drag and release for one impulse. Use Inspector to enter an exact impulse."
                    onPointerDown={(event) => start(event, sprite, body.id)}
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
        })}
      </div>
      {openScript && activeScriptAnchor && (
        <StageScriptMenu anchor={activeScriptAnchor} close={closeScriptMenu} open={openScript} />
      )}
      {colliderOutline && (
        <div className="studio-stage-layer" aria-hidden="true">
          <StudioCollider outline={colliderOutline} />
        </div>
      )}
    </ViewportPortal>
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
