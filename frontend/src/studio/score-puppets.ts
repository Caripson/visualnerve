import type { ScoreSpan, StudioProjectV1 } from './document';
import type { StudioScorePosition, StudioScoreProjection } from './score-runtime';

export interface StudioPuppetChannel extends StudioScorePosition {
  scoreChannel: number;
  channelId: string;
  spriteId: string;
  spanId: string;
}

// A saved placement may be used again in another channel later in the scene.
// Its pinned instance wins until release. Never paint it twice or dispatch twice.
export function puppetSamples(pins: readonly StudioPuppetChannel[] | undefined, sceneId: string) {
  if (!pins?.length) return;
  const byChannel = new Map<string, StudioPuppetChannel>();
  const sprites = new Set<string>();
  for (const pin of pins)
    if (pin.sceneId === sceneId) {
      byChannel.set(pin.channelId, pin);
      sprites.add(pin.spriteId);
    }
  return (span: ScoreSpan, frame: number) => {
    const pin = byChannel.get(span.channelId);
    if (pin) return pin.spanId === span.id ? pin.frame : undefined;
    return sprites.has(span.spriteId) ? undefined : frame;
  };
}

export class ScorePuppets {
  private readonly byChannel = new Map<string, StudioPuppetChannel>();
  private readonly bySprite = new Map<string, StudioPuppetChannel>();
  private readonly channels = new Map<string, string[]>();
  private readonly order = new Map<string, number>();
  private cached?: { source: StudioScoreProjection; result: StudioScoreProjection };

  constructor(
    project: StudioProjectV1,
    private readonly spans: ReadonlyMap<string, ScoreSpan>,
  ) {
    for (const { sceneId, id } of project.channels) {
      const channels = this.channels.get(sceneId) ?? [];
      if (!channels.length) this.channels.set(sceneId, channels);
      this.order.set(id, channels.push(id));
    }
  }

  spanInScene(spanId: string, sceneId: string) {
    const span = this.spans.get(spanId);
    return (
      !!span && this.channels.get(sceneId)?.[this.order.get(span.channelId)! - 1] === span.channelId
    );
  }

  activeSprite(sceneId: string, active: readonly string[], number: number) {
    const channelId = this.channels.get(sceneId)?.[number - 1];
    if (!channelId) throw new Error(`Score channel ${number} does not exist in this scene.`);
    const id = active.find((id) => this.spans.get(id)?.channelId === channelId);
    if (!id) throw new Error(`Score channel ${number} is empty. Choose an occupied channel.`);
    return this.spans.get(id)!.spriteId;
  }

  get size() {
    return this.byChannel.size;
  }
  get(spriteId: string) {
    return this.bySprite.get(spriteId);
  }
  snapshot() {
    return Array.from(this.byChannel.values(), (pin) => ({ ...pin })).sort(
      (a, b) => a.scoreChannel - b.scoreChannel,
    );
  }
  clear() {
    this.byChannel.clear();
    this.bySprite.clear();
    this.cached = undefined;
  }

  // The playhead keeps its authored projection for seeking and immediate handoff.
  // Cache only one projection, invalidated on a change of ownership.
  project(source: StudioScoreProjection): StudioScoreProjection {
    if (!this.byChannel.size) return source;
    if (this.cached?.source === source) return this.cached.result;
    const sceneId = source.position.sceneId;
    const pinned = [...this.byChannel.values()].filter((pin) => pin.sceneId === sceneId);
    if (!pinned.length) return source;
    const spans = source.activeSpanIds
      .map((id) => this.spans.get(id)!)
      .filter((span) => !this.byChannel.has(span.channelId) && !this.bySprite.has(span.spriteId));
    for (const pin of pinned) spans.push(this.spans.get(pin.spanId)!);
    spans.sort((a, b) => this.order.get(a.channelId)! - this.order.get(b.channelId)!);
    const result = {
      position: source.position,
      activeSpanIds: spans.map((s) => s.id),
      activeSpriteIds: spans.map((s) => s.spriteId),
    };
    this.cached = { source, result };
    return result;
  }

  change(
    position: StudioScorePosition,
    active: readonly string[],
    enabled: boolean,
    scoreChannel?: number,
    targetSpanId?: string,
  ) {
    const channelIds = this.channels.get(position.sceneId);
    const target = targetSpanId && this.spans.get(targetSpanId);
    const channelId =
      scoreChannel === undefined ? target && target.channelId : channelIds?.[scoreChannel - 1];
    if (!channelId || !channelIds || channelIds[this.order.get(channelId)! - 1] !== channelId)
      throw new Error(
        scoreChannel === undefined
          ? 'Choose an active sprite in a saved Score channel.'
          : `Score channel ${scoreChannel} does not exist in this scene.`,
      );
    const number = this.order.get(channelId)!;
    const current = this.byChannel.get(channelId);
    if (enabled) {
      if (current) return { number };
      const spanId = active.find((id) => this.spans.get(id)?.channelId === channelId);
      if (!spanId)
        throw new Error(
          `Score channel ${number} is empty. Take control while a sprite is present.`,
        );
      const spriteId = this.spans.get(spanId)!.spriteId;
      const pin = { ...position, scoreChannel: number, channelId, spanId, spriteId };
      this.byChannel.set(channelId, pin);
      this.bySprite.set(spriteId, pin);
      this.cached = undefined;
    } else if (current) {
      this.byChannel.delete(channelId);
      this.bySprite.delete(current.spriteId);
      this.cached = undefined;
      return { number, released: current };
    }
    return { number };
  }
}
