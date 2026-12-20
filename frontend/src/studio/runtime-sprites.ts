import type {
  StudioDirectToStage,
  StudioSpriteDirectToStage,
  StudioVectorStageSample,
} from './behavior-direct-to-stage';
import { withStageLayerOverrides } from './direct-to-stage';
import type { StudioPlacementAction } from '../behaviors/language';
import type { RuntimeBitmap } from './runtime-bitmaps';
import type { RuntimeVector } from './runtime-vectors';
import type { StudioGifFrame } from './gif-time';
import { BEHAVIOR_LIMITS } from '../behaviors/language-contract';
import { measureStudioSprite } from './behavior-sprite-geometry';
import { StorageError } from '../model/errors';
import type {
  CastContent,
  CastMember,
  SpriteInstance,
  StudioProjectV1,
  StudioRegistrationPoint,
} from './document';

export interface RuntimeSprite {
  spriteId: string;
  castId: string;
  channel: number;
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number;
  visible: boolean;
  layer: number;
  directToStage?: boolean;
  text?: string;
}

export function resolveRuntimeMember(
  project: Pick<StudioProjectV1, 'cast'>,
  name: string,
): CastMember {
  const members = project.cast.filter((member) => member.name === name);
  if (!members.length) throw new StorageError(422, `No Cast member is named “${name}”.`);
  if (members.length > 1)
    throw new StorageError(
      422,
      `More than one Cast member is named “${name}”. Give it a unique name before placing it.`,
    );
  const [member] = members;
  if (
    member.content.kind !== 'shape' &&
    member.content.kind !== 'vector' &&
    member.content.kind !== 'asset' &&
    member.content.kind !== 'animatedGif' &&
    member.content.kind !== 'text'
  )
    throw new StorageError(
      422,
      `Choose an animated GIF, vector, shape, image or text member instead of “${name}”.`,
    );
  return member;
}

export function runtimeTransform(sprite: RuntimeSprite): SpriteInstance['transform'] {
  return {
    xPx: sprite.x,
    yPx: sprite.y,
    widthPx: sprite.width,
    heightPx: sprite.height,
    rotationRad: (sprite.angle * Math.PI) / 180,
  };
}

const prefix = '00000000-0000-4000-8000-';
const runtimeId = (sequence: number) => prefix + sequence.toString(16).padStart(12, '0');

// A channel can be reused. Allocate a fresh target for each new occupant so
// a late pointer release or queued message cannot reach its replacement.
export class RuntimeSprites {
  private readonly byChannel = new Map<number, RuntimeSprite>();
  private readonly byId = new Map<string, RuntimeSprite>();
  private readonly resolved = new Map<string, CastMember>();
  private readonly textMembers = new Set<string>();
  private readonly vectorSources = new Map<string, { member: string } | { vector: string }>();
  private readonly savedVectorModes = new Map<string, boolean>();
  private reserved?: Set<string>;
  private sequence = 0;
  readonly registeredCasts = new Map<string, { regPoint?: StudioRegistrationPoint }>();
  constructor(
    private readonly project: StudioProjectV1,
    private readonly emptyVectors?: ReadonlySet<string>,
  ) {
    for (const { id, name, content } of project.cast) {
      if (content.kind === 'vector') this.vectorSources.set(id, { member: name });
      if (content.kind === 'asset' || content.kind === 'vector')
        this.registeredCasts.set(id, content);
    }
    if (this.vectorSources.size)
      for (const { id, castId, directToStage } of project.sprites)
        if (this.vectorSources.has(castId)) this.savedVectorModes.set(id, directToStage ?? false);
  }
  issued(id: string) {
    if (!this.sequence || !id.startsWith(prefix) || id.length !== 36 || this.reserved?.has(id))
      return false;
    const n = Number.parseInt(id.slice(prefix.length), 16);
    return n > 0 && n <= this.sequence && runtimeId(n) === id;
  }
  get revision() {
    return this.sequence;
  }
  get size() {
    return this.byChannel.size;
  }
  onChannel(channel: number) {
    return this.byChannel.get(channel);
  }
  get(id: string, includeEmpty = false) {
    const sprite = this.byId.get(id);
    // Keep the channel's own visibility for when the original has paths again.
    return !includeEmpty && sprite && this.emptyVectors?.has(sprite.castId)
      ? { ...sprite, visible: false }
      : sprite;
  }
  vectorStageSample(target: string | number): StudioVectorStageSample | undefined {
    if (typeof target === 'string') {
      const saved = this.savedVectorModes.get(target);
      if (saved !== undefined) return { spriteId: target, enabled: saved };
    }
    const sprite = typeof target === 'number' ? this.byChannel.get(target) : this.byId.get(target);
    if (!sprite) return;
    const source = this.vectorSources.get(sprite.castId);
    if (!source) return;
    return {
      spriteId: sprite.spriteId,
      channel: sprite.channel,
      enabled: sprite.directToStage ?? false,
      ...source,
    };
  }
  private allocate() {
    this.reserved ??= new Set(this.project.sprites.map(({ id }) => id.toLowerCase()));
    let id: string;
    do {
      id = runtimeId(++this.sequence);
    } while (this.reserved.has(id));
    return id;
  }
  inChannelOrder() {
    return [...this.byChannel.values()].sort((a, b) => a.channel - b.channel);
  }
  snapshot() {
    return Array.from(this.byChannel.values(), (sprite) => ({
      ...this.get(sprite.spriteId)!,
    })).sort((a, b) => a.layer - b.layer || a.channel - b.channel);
  }
  apply(action: StudioPlacementAction, originalId?: string) {
    const { channel } = action;
    const before = this.byChannel.get(channel);
    let after: RuntimeSprite | undefined;
    if (
      action.kind === 'placeSprite' ||
      action.kind === 'placeBitmap' ||
      action.kind === 'placeVector'
    ) {
      const { x, y, width, height } = action;
      let castId: string;
      if (action.kind !== 'placeSprite') {
        if (!originalId) throw new Error('Runtime artwork needs a Studio movie.');
        castId = originalId;
        this.registeredCasts.set(castId, {});
        if (action.kind === 'placeVector')
          this.vectorSources.set(castId, { vector: action.vector });
      } else {
        const member =
          this.resolved.get(action.member) ?? resolveRuntimeMember(this.project, action.member);
        this.resolved.set(action.member, member);
        if (member.content.kind === 'text') this.textMembers.add(member.id);
        castId = member.id;
      }
      const defaults =
        before?.castId === castId
          ? before
          : {
              spriteId: this.allocate(),
              castId,
              angle: 0,
              visible: true,
              layer: channel,
            };
      after = { ...defaults, channel, x, y, width, height };
    } else if (action.kind !== 'removeSprite') {
      if (!before) throw new Error(`Place a sprite in runtime channel ${channel} first.`);
      after = { ...before };
      switch (action.kind) {
        case 'setSpriteAngle':
          after.angle = action.angle;
          break;
        case 'setSpriteVisible':
          after.visible = action.visible;
          break;
        case 'setSpriteLayer':
          after.layer = action.layer;
          break;
        case 'setChannelDirectToStage':
          if (!this.vectorSources.has(before.castId))
            throw new Error(`Runtime channel ${channel} needs a vector sprite.`);
          if (action.enabled) after.directToStage = true;
          else delete after.directToStage;
          break;
        case 'setSpriteText':
          if (!this.textMembers.has(before.castId))
            throw new Error(`Runtime channel ${channel} needs a text member.`);
          after.text = action.text;
          break;
      }
    }
    // The chosen pixel can be outside the artwork, so verify both the
    // registration coordinates and the translated bounds before publishing.
    const bitmap = after && this.registeredCasts.get(after.castId);
    if (
      after &&
      (action.kind === 'placeSprite' ||
        action.kind === 'placeBitmap' ||
        action.kind === 'placeVector' ||
        action.kind === 'setSpriteAngle') &&
      !measureStudioSprite(
        {
          transform: runtimeTransform(after),
          scale: 1,
          pivot: bitmap?.regPoint,
        },
        !!bitmap,
      )
    )
      throw new Error(
        `The sprite and its bounds must stay within ±${BEHAVIOR_LIMITS.studioPointerCoordinate} Stage pixels.`,
      );
    if (before && before.spriteId !== after?.spriteId) this.byId.delete(before.spriteId);
    if (after) {
      this.byChannel.set(channel, after);
      this.byId.set(after.spriteId, after);
    } else this.byChannel.delete(channel);
    return { before, after };
  }
}

// Project into the same renderer as Score sprites without changing the saved
// sprite list or the shared Cast. Text overrides only affect their own copy.
export function withRuntimeSprites(
  project: StudioProjectV1,
  live?: readonly RuntimeSprite[],
  bitmaps?: readonly RuntimeBitmap[],
  vectors?: readonly RuntimeVector[],
  directToStage?: readonly StudioDirectToStage[],
  spriteDirectToStage?: readonly StudioSpriteDirectToStage[],
  gifFrames?: readonly StudioGifFrame[],
): StudioProjectV1 {
  project = withStageLayerOverrides(project, directToStage, spriteDirectToStage);
  if (!live?.length) return project;
  const cast = bitmaps?.length || vectors?.length ? [...project.cast] : project.cast;
  const pixels = new Map<string, string>();
  for (const { castId, name, pngBase64 } of bitmaps ?? []) {
    cast.push({ id: castId, name, content: { kind: 'asset', assetId: castId } });
    pixels.set(castId, pngBase64);
  }
  for (const { castId, name, content } of vectors ?? []) {
    if (content.paths.length) cast.push({ id: castId, name, content });
  }
  const members = new Map(cast.map((member) => [member.id, member]));
  // Runtime placements have no Score span or keyframe pose. Freeze the worker's
  // sample on the projected sprite, leaving the shared Cast and saved sprites alone.
  const frames = gifFrames?.length
    ? new Map(gifFrames.map(({ spriteId, frame }) => [spriteId, frame]))
    : undefined;
  const sprites = [...project.sprites];
  for (const entry of live) {
    if (!entry.visible) continue;
    const member = members.get(entry.castId);
    if (!member) continue;
    const frame = member.content.kind === 'animatedGif' ? frames?.get(entry.spriteId) : undefined;
    const sprite: SpriteInstance & {
      runtimeText?: string;
      runtimeChannel: number;
      runtimePng?: string;
    } = {
      id: entry.spriteId,
      castId: entry.castId,
      name: `${member.name} · ${entry.channel}`,
      transform: runtimeTransform(entry),
      opacity: 1,
      locked: true,
      runtimeChannel: entry.channel,
      ...(frame !== undefined && { gif: { startFrame: frame } }),
      ...(entry.directToStage && { directToStage: true }),
      ...(pixels.has(entry.castId) && { runtimePng: pixels.get(entry.castId) }),
      ...(entry.text !== undefined && { runtimeText: entry.text }),
    };
    sprites.push(sprite);
  }
  return { ...project, cast, sprites };
}

// Projection-only PNG. It has no persistent asset or content hash.
export function runtimeSpritePng(sprite: SpriteInstance) {
  return 'runtimePng' in sprite && typeof sprite.runtimePng === 'string'
    ? sprite.runtimePng
    : undefined;
}

export function runtimeSpriteContent(
  sprite: SpriteInstance,
  content: CastContent,
  gifFrame?: number,
): CastContent {
  if (content.kind === 'animatedGif') {
    const frame = content.frames[gifFrame ?? sprite.gif?.startFrame ?? 0] ?? content.frames[0];
    return { kind: 'asset', assetId: frame.assetId };
  }
  if (
    content.kind !== 'text' ||
    !('runtimeText' in sprite) ||
    typeof sprite.runtimeText !== 'string'
  )
    return content;
  return { ...content, text: sprite.runtimeText, runs: undefined };
}
