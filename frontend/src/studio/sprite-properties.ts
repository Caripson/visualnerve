import type {
  StudioSpriteColor,
  StudioSpriteOpacity,
  StudioSpritePositionOverride,
} from './behavior-runtime';
import {
  isStudioSpriteColorEditable,
  type CastContent,
  type SpriteInstance,
  type StudioTrackProperty,
} from './document';
import type { StudioSpriteKeyframeProjection } from './keyframes';
import type { StudioPhysicsBody, StudioPhysicsPose } from './physics-definition';
import type { StudioBoundSpriteProperties } from './property-bindings';

export type { StudioSpritePositionOverride };

type Transform = SpriteInstance['transform'];

export function projectStudioBodySprite(
  transform: Transform,
  body: StudioPhysicsBody,
  pose: StudioPhysicsPose,
  pixelsPerMetre: number,
): Transform {
  const { xPx, yPx, widthPx, heightPx } = transform;
  const angle = body.pose.rotationRad - pose.rotationRad;
  const offsetX = xPx + widthPx / 2 - body.pose.xM * pixelsPerMetre;
  const offsetY = yPx + heightPx / 2 + body.pose.yM * pixelsPerMetre;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return {
    ...transform,
    xPx: pose.xM * pixelsPerMetre + offsetX * cos - offsetY * sin - widthPx / 2,
    yPx: -pose.yM * pixelsPerMetre + offsetX * sin + offsetY * cos - heightPx / 2,
    rotationRad: transform.rotationRad + angle,
  };
}

export type StudioSpriteOpacityOverride = StudioSpriteOpacity;
export type StudioSpriteColorOverride = StudioSpriteColor;

interface StudioSpritePropertySource {
  readonly kind: 'static' | 'animation' | 'behavior' | 'physics' | 'binding' | 'drag';
  readonly id?: string;
}

export interface StudioRenderedSpriteProperties {
  transform: SpriteInstance['transform'];
  scale: number;
  color?: string;
  colorFallback: 'original' | 'theme';
  opacity: number;
  sources: Record<StudioTrackProperty, StudioSpritePropertySource>;
}

interface SpritePropertyInputs {
  animation?: StudioSpriteKeyframeProjection;
  binding?: StudioBoundSpriteProperties;
  positionOverride?: StudioSpritePositionOverride;
  opacityOverride?: StudioSpriteOpacityOverride;
  colorOverride?: StudioSpriteColorOverride;
  body?: StudioPhysicsBody;
  /** Presence means a live snapshot is in use, including when a body has been removed. */
  physics?: { bodyPose?: StudioPhysicsPose; pixelsPerMetre?: number };
}

const staticSource: StudioSpritePropertySource = { kind: 'static' };

function animationSource(id: string | undefined): StudioSpritePropertySource {
  return id === undefined ? staticSource : { kind: 'animation', id };
}

function bindingSource(
  binding: { id: string } | undefined,
): StudioSpritePropertySource | undefined {
  return binding && { kind: 'binding', id: binding.id };
}

/** Project the local sprite properties before editor overlays and scene-wide transitions. */
export function projectStudioSpriteProperties(
  sprite: SpriteInstance,
  content: CastContent,
  {
    animation,
    binding,
    positionOverride,
    opacityOverride,
    colorOverride,
    body,
    physics,
  }: SpritePropertyInputs = {},
): StudioRenderedSpriteProperties | undefined {
  if (body && physics && !physics.bodyPose) return;
  const bodyTransform =
    body && physics?.bodyPose && physics.pixelsPerMetre !== undefined
      ? projectStudioBodySprite(sprite.transform, body, physics.bodyPose, physics.pixelsPerMetre)
      : undefined;
  const bodySource: StudioSpritePropertySource | undefined =
    body && bodyTransform ? { kind: 'physics', id: body.id } : undefined;
  const { position, rotation, scale, color, opacity } = animation?.drivers ?? {};
  const spanId = animation?.spanId ?? '';
  const positionEffect =
    positionOverride?.spanId === spanId && !position ? positionOverride : undefined;
  const colorEffect = colorOverride?.spanId === spanId && !color ? colorOverride : undefined;
  const opacityEffect =
    opacityOverride?.spanId === spanId && !opacity ? opacityOverride : undefined;
  const { xPx, yPx } = body
    ? (bodyTransform ?? sprite.transform)
    : (binding?.position?.value ?? positionEffect ?? animation?.position ?? sprite.transform);
  const resize = !body && !binding?.position ? positionEffect : undefined;
  const widthPx = resize?.widthPx ?? sprite.transform.widthPx;
  const heightPx = resize?.heightPx ?? sprite.transform.heightPx;
  const rotationRad = body
    ? (bodyTransform ?? sprite.transform).rotationRad
    : (binding?.rotation?.value ?? animation?.rotationRad ?? sprite.transform.rotationRad);

  return {
    transform: { xPx, yPx, widthPx, heightPx, rotationRad },
    scale: body ? 1 : (binding?.scale?.value ?? animation?.scale ?? 1),
    color:
      binding?.color?.value ??
      colorEffect?.color ??
      animation?.color ??
      (isStudioSpriteColorEditable(content) ? sprite.color : undefined) ??
      (content.kind === 'shape' ? content.style?.fill : undefined),
    colorFallback: content.kind === 'asset' || content.kind === 'media' ? 'original' : 'theme',
    opacity:
      binding?.opacity?.value ??
      (opacityEffect ? opacityEffect.percent / 100 : (animation?.opacity ?? sprite.opacity)),
    sources: {
      position: body
        ? (bodySource ?? staticSource)
        : (bindingSource(binding?.position) ??
          (positionEffect
            ? positionEffect.instanceId
              ? { kind: 'behavior', id: positionEffect.instanceId }
              : { kind: 'drag' }
            : animationSource(position))),
      rotation: body
        ? (bodySource ?? staticSource)
        : (bindingSource(binding?.rotation) ?? animationSource(rotation)),
      scale: body
        ? (bodySource ?? staticSource)
        : (bindingSource(binding?.scale) ?? animationSource(scale)),
      color:
        bindingSource(binding?.color) ??
        (colorEffect ? { kind: 'behavior', id: colorEffect.instanceId } : animationSource(color)),
      opacity:
        bindingSource(binding?.opacity) ??
        (opacityEffect
          ? { kind: 'behavior', id: opacityEffect.instanceId }
          : animationSource(opacity)),
    },
  };
}
