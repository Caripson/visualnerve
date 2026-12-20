import type { BehaviorRunOptions } from '../behaviors/language';
import type { studioBehaviorMediaCatalog } from './behavior-media';
import type { StudioMediaCuePoint } from './media-definition';

type MediaCatalog = ReturnType<typeof studioBehaviorMediaCatalog>;
export interface StudioMediaCueSample {
  channel?: number;
  spriteId?: string;
  castId: string;
  timeMs: number;
}

export function studioCueReader(
  catalog: () => MediaCatalog,
  sample: (target: string | number) => StudioMediaCueSample | undefined,
): NonNullable<BehaviorRunOptions['mediaCues']> {
  const positions = new Map<string | number, StudioMediaCueSample | undefined>();
  return (reader, target, cue) => {
    if (reader === 'cuePointNames' || reader === 'cuePointTimes' || reader === 'cuePointCount') {
      const member = catalog().members.get(String(target));
      if (member?.content.kind !== 'media')
        throw new Error(`Choose an audio or video Cast member uniquely named “${target}”.`);
      const points = member.content.cuePoints ?? [];
      if (reader === 'cuePointCount') return points.length;
      return reader === 'cuePointNames'
        ? points.map((point) => point.name)
        : points.map((point) => point.timeMs);
    }
    // Read absolute source time. After a seek, loop or queue change a previous
    // notification can refer to an entirely different position or original.
    if (!positions.has(target)) positions.set(target, sample(target));
    const position = positions.get(target);
    if (!position) return 0;
    const member = catalog().byId.get(position.castId);
    if (member?.content.kind !== 'media') return 0;
    return passedCuePoints(member.content.cuePoints ?? [], position.timeMs, cue);
  };
}

function passedCuePoints(
  points: readonly StudioMediaCuePoint[],
  timeMs: number,
  cue?: string | number,
) {
  if (typeof cue === 'number') return points[cue - 1]?.timeMs <= timeMs ? 1 : 0;
  let count = 0;
  for (const point of points) {
    if (point.timeMs > timeMs) break;
    if (cue === undefined || point.name === cue) count++;
  }
  return count;
}
