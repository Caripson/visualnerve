import { studioFilmLoopCastIds, type StudioAssetV1, type CastMember } from './document';
import { isStudioBackdropInk } from './ink-modes';
import { trailLayerId, type StudioTrailLayer } from './sprite-trails';
import type { StageInkLayer, StudioStageFrameExportSource } from './stage-frame-export';

interface PreviousFrame {
  view: string;
  cast: [string, CastMember | undefined][];
  assets: StudioAssetV1[];
  trails: Map<string, { marks: string[]; layer: StageInkLayer }>;
}

// Each mounted Stage has its own signal. Keep at most that Stage's latest
// published canvases, never mutate them, and never seed a file export.
const previous = new WeakMap<AbortSignal, PreviousFrame>();

export function liveTrailRaster(source: StudioStageFrameExportSource, signal: AbortSignal) {
  if (!source.trails?.length) {
    previous.delete(signal);
    return;
  }
  const { assets } = source.project;
  const cast = new Map(source.project.cast.map((m) => [m.id, m]));
  const used = new Set<string>();
  const view = JSON.stringify([
    source.frame,
    source.origin,
    source.theme,
    source.palette && [...source.palette],
    source.chart.diagramName,
    [...source.chart.nodeTitles],
  ]);
  const last = previous.get(signal);
  // Scripted bitmaps and vectors get new Cast wrappers on each projection.
  // Only edits to members that contributed pixels can invalidate a seed.
  // Paint can also replace bytes in an existing asset, so compare those separately.
  const compatible =
    last &&
    last.view === view &&
    last.cast.every(([id, member]) => cast.get(id) === member) &&
    last.assets.length === assets.length &&
    assets.every((a, i) => {
      const b = last.assets[i];
      return (
        a.id === b.id &&
        a.data === b.data &&
        a.mime === b.mime &&
        a.widthPx === b.widthPx &&
        a.heightPx === b.heightPx
      );
    });
  const keys = new Map<string, string[]>();
  return {
    reuse({ spriteId, marks }: StudioTrailLayer) {
      // These stamps read other layers, which may have changed independently.
      if (marks.some((m) => 'sprite' in m && isStudioBackdropInk(m.sprite.ink))) return;
      const id = trailLayerId(spriteId);
      // Worker snapshots are structured clones. Match each complete mark,
      // including erasers, so a rewind, edit or FIFO eviction forces a replay.
      const next = marks.map((mark) => {
        if ('sprite' in mark) {
          const { castId, ink } = mark.sprite;
          if (ink?.kind === 'mask') used.add(ink.castId);
          if (!used.has(castId)) {
            used.add(castId);
            const content = cast.get(castId)?.content;
            if (content?.kind === 'filmLoop')
              for (const child of studioFilmLoopCastIds(content.source)) used.add(child);
          }
        }
        return JSON.stringify(mark);
      });
      keys.set(id, next);
      const old = compatible && last.trails.get(id);
      if (
        !old ||
        !old.layer.canvas.width ||
        !old.layer.canvas.height ||
        old.marks.length > next.length ||
        !old.marks.every((s, i) => s === next[i])
      )
        return;
      return { seed: old.layer, marks: marks.slice(old.marks.length) };
    },
    save(layers: ReadonlyMap<string, StageInkLayer>) {
      const trails: PreviousFrame['trails'] = new Map();
      for (const [id, marks] of keys) {
        const layer = layers.get(id);
        // Live presentation shifts x/y back to world coordinates afterwards.
        if (layer) trails.set(id, { marks, layer: { ...layer } });
      }
      if (trails.size)
        previous.set(signal, {
          view,
          cast: Array.from(used, (id) => [id, cast.get(id)]),
          assets: assets.map((a) => ({ ...a })),
          trails,
        });
      else previous.delete(signal);
    },
  };
}
