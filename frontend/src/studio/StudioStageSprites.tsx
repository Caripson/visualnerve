import { ViewportPortal, useReactFlow } from '@xyflow/react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import type { Graph } from '../model/types';
import type { SpriteInstance, StudioProjectV1, StudioStageFrame } from './document';
import type { StudioSpriteKeyframeProjection } from './keyframes';
import { projectStudioBodySprite } from './physics-authoring';
import {
  studioPhysicsLimits,
  type StudioPhysicsBody,
  type StudioPhysicsCommand,
  type StudioPhysicsPose,
} from './physics-definition';
import type { StudioPhysicsSnapshot } from './physics-runtime';
import {
  stageButtonFontWeight,
  stageSpriteIntersectsFrame,
  stageSpritePaint,
} from './stage-sprite-rendering';
import './stage-sprites.css';

type StagePosition = { xPx: number; yPx: number };

export interface StudioSpriteOpacityOverride {
  spriteId: string;
  spanId: string;
  instanceId: string;
  percent: number;
}

export interface StudioSpriteColorOverride {
  spriteId: string;
  spanId: string;
  color: string;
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
}

const dragThresholdPx = 4;
const arrowOffsets = {
  ArrowUp: { xPx: 0, yPx: -1 },
  ArrowDown: { xPx: 0, yPx: 1 },
  ArrowLeft: { xPx: -1, yPx: 0 },
  ArrowRight: { xPx: 1, yPx: 0 },
};

function samePosition(a: StagePosition, b: StagePosition) {
  return a.xPx === b.xPx && a.yPx === b.yPx;
}

export function StudioStageSprites({
  graph,
  project,
  selection,
  choose,
  interactive,
  move,
  animation,
  opacityOverrides,
  colorOverrides,
  physics,
  showCollider,
  onPhysicsCommand,
  activateButton,
  buttonAvailable,
  interactionFrame,
}: {
  graph: Graph;
  project: StudioProjectV1;
  selection: string;
  choose: (id: string) => void;
  interactive: boolean;
  move: (id: string, position: StagePosition) => void;
  animation?: ReadonlyMap<string, StudioSpriteKeyframeProjection>;
  opacityOverrides?: readonly StudioSpriteOpacityOverride[];
  colorOverrides?: readonly StudioSpriteColorOverride[];
  physics?: StudioPhysicsSnapshot;
  showCollider?: string;
  onPhysicsCommand?: (command: StudioPhysicsCommand) => void;
  activateButton?: (spriteId: string) => void;
  buttonAvailable?: (spriteId: string) => boolean;
  interactionFrame?: Pick<StudioStageFrame, 'widthPx' | 'heightPx'>;
}) {
  const flow = useReactFlow();
  const diagramId = graph.diagram.id;
  const drag = useRef<Drag | undefined>(undefined);
  const [preview, setPreview] = useState<{ spriteId: string; position: StagePosition }>();
  const cast = useMemo(
    () => new Map(project.cast.map((member) => [member.id, member])),
    [project.cast],
  );
  const assets = useMemo(
    () => new Map(project.assets.map((asset) => [asset.id, asset])),
    [project.assets],
  );
  const nodes = useMemo(() => new Map(graph.nodes.map((node) => [node.id, node])), [graph.nodes]);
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
  const outlinedBody = showCollider ? bodyDefinitions.get(showCollider) : undefined;
  const outlinedPose =
    outlinedBody && (physics ? bodyStates.get(outlinedBody.id)?.pose : outlinedBody.pose);

  const canContinue = useCallback(
    (active: Drag) => {
      if (active.diagramId !== diagramId) return false;
      const sprite = project.sprites.find(({ id }) => id === active.spriteId);
      if (!sprite || sprite.locked) return false;
      return active.bodyId
        ? !!onPhysicsCommand && sprite.bodyId === active.bodyId && bodyStates.has(active.bodyId)
        : interactive && samePosition(sprite.transform, active.origin);
    },
    [bodyStates, diagramId, interactive, onPhysicsCommand, project.sprites],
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
  }, [canContinue, stop]);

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
    choose(sprite.id);
    try {
      button.setPointerCapture?.(event.pointerId);
    } catch {
      return;
    }
    const startScreen = { x: event.clientX, y: event.clientY };
    drag.current = {
      diagramId,
      spriteId: sprite.id,
      pointerId: event.pointerId,
      button,
      startScreen,
      startFlow: toFlow(startScreen.x, startScreen.y),
      origin: { xPx: sprite.transform.xPx, yPx: sprite.transform.yPx },
      moving: false,
      bodyId,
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
    choose(sprite.id);
    move(sprite.id, {
      xPx: sprite.transform.xPx + amount * xPx,
      yPx: sprite.transform.yPx + amount * yPx,
    });
  }

  return (
    <ViewportPortal>
      <div className="studio-stage-layer">
        {project.sprites.map((sprite) => {
          const member = cast.get(sprite.castId);
          if (!member) return null;
          const { content } = member;
          const asset = content.kind === 'asset' ? assets.get(content.assetId) : undefined;
          const node = sprite.nodeId ? nodes.get(sprite.nodeId) : undefined;
          const dragging = interactive && !sprite.locked && preview?.spriteId === sprite.id;
          const pose = animation?.get(sprite.id);
          const body = sprite.bodyId ? bodyDefinitions.get(sprite.bodyId) : undefined;
          const bodyState = body && bodyStates.get(body.id);
          if (physics && body && !bodyState) return null;
          const bodyTransform =
            bodyState && project.physics
              ? projectStudioBodySprite(
                  sprite.transform,
                  body,
                  bodyState.pose,
                  project.physics.pixelsPerMetre,
                )
              : undefined;
          const { xPx, yPx } = dragging
            ? preview.position
            : (bodyTransform ?? pose?.position ?? sprite.transform);
          const { widthPx, heightPx } = bodyTransform ?? sprite.transform;
          const rotationRad = body
            ? (bodyTransform ?? sprite.transform).rotationRad
            : (pose?.rotationRad ?? sprite.transform.rotationRad);
          const assetUrl = asset ? `data:${asset.mime};base64,${asset.data}` : undefined;
          const colorEffect = behaviorColor.get(sprite.id);
          const color =
            colorEffect && (pose?.spanId ?? '') === colorEffect.spanId && !pose?.drivers.color
              ? colorEffect.color
              : pose?.color;
          const paint = stageSpritePaint(content, widthPx, heightPx, color);
          const text = paint.textStyle;
          const button = content.kind === 'button';
          const activate = button ? activateButton : undefined;
          const scale = body ? 1 : (pose?.scale ?? 1);
          const offFrame =
            activate && interactionFrame
              ? !stageSpriteIntersectsFrame(
                  interactionFrame,
                  { xPx, yPx, widthPx, heightPx, rotationRad },
                  scale,
                )
              : false;
          const label = content.kind === 'text' || button ? content.text : node?.title;
          const artwork =
            text || button ? <span className="studio-stage-text-content">{label}</span> : label;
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
          const effect = behaviorOpacity.get(sprite.id);
          const opacity =
            effect && (pose?.spanId ?? '') === effect.spanId && !pose?.drivers.opacity
              ? effect.percent / 100
              : (pose?.opacity ?? sprite.opacity);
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
              style={{
                left: xPx,
                top: yPx,
                width: widthPx,
                height: heightPx,
                opacity,
                transform: `rotate(${rotationRad}rad)${scale !== 1 ? ` scale(${scale})` : ''}`,
              }}
            >
              {assetUrl ? (
                <>
                  <img src={assetUrl} alt={member.name} draggable={false} />
                  {color && (
                    <span
                      className="studio-stage-asset-tint"
                      aria-hidden="true"
                      style={{ backgroundColor: color, maskImage: `url("${assetUrl}")` }}
                    />
                  )}
                </>
              ) : activate ? (
                <button
                  type="button"
                  className="studio-stage-shape studio-stage-button nodrag nopan"
                  style={appearance}
                  disabled={offFrame || buttonAvailable?.(sprite.id) === false}
                  inert={offFrame || undefined}
                  aria-hidden={offFrame || undefined}
                  onClick={(event) => {
                    event.stopPropagation();
                    activate(sprite.id);
                  }}
                >
                  {artwork}
                </button>
              ) : (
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
              )}
              {interactive && !sprite.locked && !activate && (
                <button
                  className="studio-stage-sprite-control nodrag nopan"
                  type="button"
                  aria-label={`Select sprite ${sprite.name}`}
                  onPointerDown={(event) => start(event, sprite)}
                  onPointerMove={update}
                  onPointerUp={(event) => finish(event, true)}
                  onPointerCancel={(event) => finish(event, false)}
                  onLostPointerCapture={(event) => finish(event, false)}
                  onKeyDown={(event) => onKey(event, sprite)}
                  onClick={(event) => {
                    event.stopPropagation();
                    if (event.detail === 0) choose(sprite.id);
                  }}
                />
              )}
              {body?.type === 'dynamic' && bodyState && !sprite.locked && onPhysicsCommand && (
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
        {outlinedBody && outlinedPose && project.physics && (
          <StudioCollider
            body={outlinedBody}
            pose={outlinedPose}
            pixelsPerMetre={project.physics.pixelsPerMetre}
          />
        )}
      </div>
    </ViewportPortal>
  );
}

function StudioCollider({
  body,
  pose,
  pixelsPerMetre,
}: {
  body: StudioPhysicsBody;
  pose: StudioPhysicsPose;
  pixelsPerMetre: number;
}) {
  const { collider, collision } = body;
  const circle = collider.kind === 'circle';
  return (
    <span
      className="studio-stage-collider"
      aria-hidden="true"
      data-collider={collider.kind}
      data-body-id={body.id}
      style={{
        left: pixelsPerMetre * pose.xM,
        top: -pixelsPerMetre * pose.yM,
        width: pixelsPerMetre * (circle ? 2 * collider.radiusM : collider.widthM),
        height: pixelsPerMetre * (circle ? 2 * collider.radiusM : collider.heightM),
        transform: `translate(-50%, -50%) rotate(${-pose.rotationRad}rad)`,
        borderStyle: collision?.sensor ? 'dotted' : 'dashed',
      }}
    />
  );
}
