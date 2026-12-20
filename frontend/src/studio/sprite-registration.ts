import type {
  CastContent,
  SpriteInstance,
  SpriteOrientation,
  StudioProjectV1,
  StudioRegistrationPoint,
} from './document';

type Transform = SpriteInstance['transform'];
export interface SpriteRegistration {
  point: StudioRegistrationPoint;
  bitmap: boolean;
}

export function usesBitmapRegistration(content?: CastContent) {
  return (
    content?.kind === 'asset' ||
    content?.kind === 'vector' ||
    content?.kind === 'animatedGif' ||
    content?.kind === 'panorama'
  );
}

export function spriteRegistration(
  sprite: Pick<SpriteInstance, 'pivot'>,
  content?: CastContent,
): SpriteRegistration | undefined {
  const point = sprite.pivot ?? (content && 'regPoint' in content ? content.regPoint : undefined);
  return point && { point, bitmap: usesBitmapRegistration(content) };
}

/** A tiny sine at a full turn can move a half-pixel bound across Math.round.
 * Use exact axes for quarter turns, preserving genuinely oblique angles. */
export function spriteRotation(angle: number) {
  const turns = angle / (Math.PI / 2);
  if (Number.isInteger(turns) && Math.abs(turns) <= 1_000_000) {
    switch (turns % 4) {
      case 0:
        return { cos: 1, sin: 0 };
      case -3:
      case 1:
        return { cos: 0, sin: 1 };
      case -2:
      case 2:
        return { cos: -1, sin: 0 };
      default:
        return { cos: 0, sin: -1 };
    }
  }
  return { cos: Math.cos(angle), sin: Math.sin(angle) };
}

export interface SpriteMatrix {
  a: number;
  b: number;
  c: number;
  d: number;
}

type Orientation = SpriteOrientation & { rotationRad: number };

export function spriteOrientation({
  flipH,
  flipV,
  skewDeg,
  quad,
}: SpriteOrientation): SpriteOrientation {
  return {
    ...(flipH !== undefined && { flipH }),
    ...(flipV !== undefined && { flipV }),
    ...(skewDeg !== undefined && { skewDeg }),
    ...(quad && { quad }),
  };
}

export function hasSpriteOrientation({ flipH, flipV, skewDeg = 0, quad }: SpriteOrientation) {
  return !!(quad || flipH || flipV || skewDeg % 360);
}

export function isSpriteEdgeOn({ skewDeg = 0 }: SpriteOrientation) {
  return Math.abs(skewDeg % 180) === 90;
}

/** Columns are the projected local x and y axes. Flips act on the original
 * first. Tilting the y axis preserves its length, so it flattens at 90° and
 * reverses at 180°. The final rotation turns both axes about the same pin. */
export function spriteMatrix(
  { rotationRad, flipH, flipV, skewDeg = 0 }: Orientation,
  scale = 1,
): SpriteMatrix {
  const { cos, sin } = spriteRotation(rotationRad);
  const x = flipH ? -scale : scale;
  const y = flipV ? -scale : scale;
  const degrees = skewDeg % 360;
  if (!degrees) return { a: x * cos, b: x * sin, c: -y * sin, d: y * cos };
  const tilt = spriteRotation((degrees / 90) * (Math.PI / 2));
  return {
    a: x * cos,
    b: x * sin,
    c: -y * (sin * tilt.cos + cos * tilt.sin),
    d: y * (cos * tilt.cos - sin * tilt.sin),
  };
}

/** Keep the saved transform, position keys and VNS write offsets in a common space.
 * A bitmap or vector pins the chosen source point to the saved box center. Other artwork
 * pins its pivot to the same point on the unrotated box. The renderer still
 * rotates and scales around its own center, so translate that center first. */
export function registrationShift(
  transform: Orientation & Pick<Transform, 'widthPx' | 'heightPx'>,
  scale: number,
  { point, bitmap }: SpriteRegistration,
) {
  const dx = (point.x - 0.5) * transform.widthPx;
  const dy = (point.y - 0.5) * transform.heightPx;
  const { a, b, c, d } = spriteMatrix(transform, scale);
  return {
    xPx: (bitmap ? 0 : dx) - (dx * a + dy * c),
    yPx: (bitmap ? 0 : dy) - (dx * b + dy * d),
  };
}

export function registeredTransform(
  transform: Transform,
  scale: number,
  registration?: SpriteRegistration,
): Transform {
  if (!registration) return transform;
  const shift = registrationShift(transform, scale, registration);
  return { ...transform, xPx: transform.xPx + shift.xPx, yPx: transform.yPx + shift.yPx };
}

/** Changing a shared origin translates matching colliders like an ordinary
 * single-sprite edit. A multi-sprite body has its own independent frame. */
export function alignRegisteredBodies(
  previous: StudioProjectV1,
  next: StudioProjectV1,
  castId: string,
): StudioProjectV1 {
  if (!next.physics || !next.bodies?.length) return next;
  const before = previous.cast.find((m) => m.id === castId)?.content;
  const after = next.cast.find((m) => m.id === castId)?.content;
  if (!before || !after) return next;
  const ppm = next.physics.pixelsPerMetre;
  const linked = new Map<string, SpriteInstance | undefined>();
  for (const sprite of next.sprites) {
    if (sprite.bodyId) linked.set(sprite.bodyId, linked.has(sprite.bodyId) ? undefined : sprite);
  }
  let changed = false;
  const bodies = next.bodies.map((body) => {
    const sprite = linked.get(body.id);
    if (!sprite || sprite.castId !== castId) return body;
    const origin = registeredTransform(sprite.transform, 1, spriteRegistration(sprite, before));
    const target = registeredTransform(sprite.transform, 1, spriteRegistration(sprite, after));
    const dx = target.xPx - origin.xPx,
      dy = target.yPx - origin.yPx;
    if (!dx && !dy) return body;
    changed = true;
    return {
      ...body,
      pose: { ...body.pose, xM: body.pose.xM + dx / ppm, yM: body.pose.yM - dy / ppm },
    };
  });
  return changed ? { ...next, bodies } : next;
}
