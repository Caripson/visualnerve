import { paletteColor, type StudioPaletteMap } from './score-palettes';
import type {
  StudioSpriteColor,
  StudioSpriteOpacity,
  StudioSpritePositionOverride,
} from './behavior-runtime';
import {
  isStudioSpriteColorEditable,
  type CastContent,
  type SpriteInstance,
  type StudioCastFrame,
  type StudioTrackProperty,
} from './document';
import {
  registeredTransform,
  spriteRegistration,
  type SpriteRegistration,
} from './sprite-registration';
import type { StudioSpriteKeyframeProjection } from './keyframes';
import type { StudioPhysicsBody, StudioPhysicsPose } from './physics-definition';
import { isStudioDirectToStage } from './direct-to-stage';
import type { StudioBoundSpriteProperties } from './property-bindings';

export type { StudioSpritePositionOverride };

type Transform = SpriteInstance['transform'];

/** A new exposure changes the artwork's size around the placement center.
 * Position tracks and model bindings still address the saved box. */
export function studioCastFrameTransform(
  transform: Transform,
  frame?: Pick<StudioCastFrame, 'widthScale' | 'heightScale'>,
): Transform {
  const width = frame?.widthScale ?? 1;
  const height = frame?.heightScale ?? 1;
  if (width === 1 && height === 1) return transform;
  const widthPx = transform.widthPx * width;
  const heightPx = transform.heightPx * height;
  return {
    ...transform,
    widthPx,
    heightPx,
    xPx: transform.xPx + (transform.widthPx - widthPx) / 2,
    yPx: transform.yPx + (transform.heightPx - heightPx) / 2,
  };
}

export function projectStudioBodySprite(
  transform: Transform,
  body: StudioPhysicsBody,
  pose: StudioPhysicsPose,
  pixelsPerMetre: number,
  registration?: SpriteRegistration,
): Transform {
  const { xPx, yPx, widthPx, heightPx } = transform;
  const angle = body.pose.rotationRad - pose.rotationRad;
  // Rotate the stored Stage anchor with the body. The artwork translation
  // is applied once, using the resulting angle.
  const point = registration && !registration.bitmap ? registration.point : undefined;
  const anchorX = widthPx * (point?.x ?? 0.5);
  const anchorY = heightPx * (point?.y ?? 0.5);
  const offsetX = xPx + anchorX - body.pose.xM * pixelsPerMetre;
  const offsetY = yPx + anchorY + body.pose.yM * pixelsPerMetre;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return {
    ...transform,
    xPx: pose.xM * pixelsPerMetre + offsetX * cos - offsetY * sin - anchorX,
    yPx: -pose.yM * pixelsPerMetre + offsetX * sin + offsetY * cos - anchorY,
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
  palette?: StudioPaletteMap;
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

/** The visible box used by Stage, Inspector, arrangement and frame export. */
export function projectStudioSpriteProperties(
  sprite: SpriteInstance,
  content: CastContent,
  inputs?: SpritePropertyInputs,
) {
  const rendered = resolveStudioSpriteProperties(sprite, content, inputs);
  if (!rendered) return;
  if (isStudioDirectToStage(content, sprite)) rendered.opacity = 1;
  const registration = spriteRegistration(sprite, content);
  if (registration)
    rendered.transform = registeredTransform(rendered.transform, rendered.scale, registration);
  return rendered;
}

/** Resolve authored coordinates before translating the artwork to its pivot.
 * Behavior handlers may still override position or size in this space. */
export function resolveStudioSpriteProperties(
  sprite: SpriteInstance,
  content: CastContent,
  {
    animation,
    binding,
    positionOverride,
    opacityOverride,
    colorOverride,
    palette,
    body,
    physics,
  }: SpritePropertyInputs = {},
): StudioRenderedSpriteProperties | undefined {
  if (body && physics && !physics.bodyPose) return;
  const bodyTransform =
    body && physics?.bodyPose && physics.pixelsPerMetre !== undefined
      ? projectStudioBodySprite(
          sprite.transform,
          body,
          physics.bodyPose,
          physics.pixelsPerMetre,
          spriteRegistration(sprite, content),
        )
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

  const transform = { ...sprite.transform, xPx, yPx, widthPx, heightPx, rotationRad };
  return {
    // VNS set rect stores absolute dimensions and their own top-left corner.
    transform:
      resize?.widthPx !== undefined ? transform : studioCastFrameTransform(transform, animation),
    scale: body ? 1 : (binding?.scale?.value ?? animation?.scale ?? 1),
    // The fallback Cast fill is already projected. Map dynamic colors only once, after interpolation.
    color:
      paletteColor(
        binding?.color?.value ??
          colorEffect?.color ??
          animation?.color ??
          (isStudioSpriteColorEditable(content) ? sprite.color : undefined),
        palette,
      ) ?? (content.kind === 'shape' ? content.style?.fill : undefined),
    colorFallback:
      content.kind === 'asset' ||
      content.kind === 'media' ||
      content.kind === 'vector' ||
      content.kind === 'panorama'
        ? 'original'
        : 'theme',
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
