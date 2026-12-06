import type { StudioSpriteColor, StudioSpriteOpacity } from './behavior-runtime';
import {
  isStudioSpriteColorEditable,
  type CastContent,
  type SpriteInstance,
  type StudioTrackProperty,
} from './document';
import type { StudioSpriteKeyframeProjection } from './keyframes';
import { projectStudioBodySprite } from './physics-authoring';
import type { StudioPhysicsBody, StudioPhysicsPose } from './physics-definition';
import type { StudioBoundSpriteProperties } from './property-bindings';

export type StudioSpriteOpacityOverride = StudioSpriteOpacity;
export type StudioSpriteColorOverride = StudioSpriteColor;

interface StudioSpritePropertySource {
  readonly kind: 'static' | 'animation' | 'behavior' | 'physics' | 'binding';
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
  { animation, binding, opacityOverride, colorOverride, body, physics }: SpritePropertyInputs = {},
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
  const colorEffect = colorOverride?.spanId === spanId && !color ? colorOverride : undefined;
  const opacityEffect =
    opacityOverride?.spanId === spanId && !opacity ? opacityOverride : undefined;
  const { xPx, yPx } = body
    ? (bodyTransform ?? sprite.transform)
    : (binding?.position?.value ?? animation?.position ?? sprite.transform);
  const { widthPx, heightPx } = bodyTransform ?? sprite.transform;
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
        : (bindingSource(binding?.position) ?? animationSource(position)),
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
