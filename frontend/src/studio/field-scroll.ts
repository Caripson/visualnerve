import { isStudioFieldLayout, isFieldPixelOffset, lowerBound } from '../behaviors/field-layout';
import { BEHAVIOR_LIMITS } from '../behaviors/language-contract';
import type { StudioFieldLayout, StudioFieldScrollIntent } from '../simulation/protocol';

export type FieldScrollAction = {
  kind: 'scrollByLine' | 'scrollByPage' | 'setScrollTop';
  amount: number;
};

export function isStudioFieldScrollIntent(value: unknown): value is StudioFieldScrollIntent {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const { kind, spriteId, top, layout, observedRevision, scrollRevision } =
    value as StudioFieldScrollIntent;
  const measured = Object.hasOwn(value, 'layout');
  return (
    kind === 'stage-field-scroll' &&
    Object.keys(value).length === (measured ? 6 : 5) &&
    ['kind', 'spriteId', 'top', 'observedRevision', 'scrollRevision'].every((key) =>
      Object.hasOwn(value, key),
    ) &&
    typeof spriteId === 'string' &&
    !!spriteId.trim() &&
    spriteId.length <= BEHAVIOR_LIMITS.sourceLength &&
    spriteId !== 'score' &&
    spriteId !== 'disabled' &&
    !/\p{Cc}/u.test(spriteId) &&
    Number.isSafeInteger(observedRevision) &&
    observedRevision >= 0 &&
    Number.isSafeInteger(scrollRevision) &&
    scrollRevision >= 0 &&
    isFieldPixelOffset(top) &&
    (!measured ? layout === undefined : isStudioFieldLayout(layout) && top <= layout.maxTop)
  );
}

export function scrollField(
  top: number,
  { kind, amount }: FieldScrollAction,
  layout: StudioFieldLayout,
) {
  const { lineTops: rows, height, maxTop } = layout;
  if (kind === 'setScrollTop') return Math.max(0, Math.min(amount, maxTop));
  if (!amount || !maxTop) return top;
  if (kind === 'scrollByLine') {
    // A partial first row counts as one step when returning to its start.
    const index =
      amount > 0 ? lowerBound(rows, top + 1) - 1 + amount : lowerBound(rows, top) + amount;
    return index < 0 ? 0 : Math.min(rows[index] ?? maxTop, maxTop);
  }
  // Fill each page with whole rows, using their actual heights. An oversize
  // row still advances a screenful. Each iteration moves toward an edge.
  for (let n = Math.abs(amount); n > 0; n--) {
    if (amount > 0) {
      if (top >= maxTop) break;
      const end = Math.min(top + height, maxTop);
      const index = lowerBound(rows, end + 1);
      const candidate = rows[index - 1];
      if (end === maxTop || candidate > top) top = end === maxTop ? end : candidate;
      else {
        // Skip any further full screenfuls wholly inside this oversize row.
        const count = Math.min(
          n,
          Math.floor((Math.min(rows[index] ?? maxTop, maxTop) - top) / height),
        );
        top += count * height;
        n -= count - 1;
      }
    } else {
      if (!top) break;
      const start = Math.max(0, top - height);
      const index = lowerBound(rows, start);
      const candidate = rows[index];
      if (start === 0 || (candidate !== undefined && candidate < top))
        top = start === 0 ? 0 : candidate;
      else {
        const count = Math.min(n, Math.floor((top - rows[index - 1]) / height));
        top -= count * height;
        n -= count - 1;
      }
    }
  }
  return top;
}

/** One placement's scroll state. DOM geometry only enters through recorded
 * observations, never a clock or a measurement made during replay. */
export class FieldViewport {
  layout?: StudioFieldLayout;
  private pending: FieldScrollAction[] = [];
  revision = 0;
  top = 0;

  invalidate() {
    this.layout = undefined;
    this.pending = [];
    this.revision++;
  }

  move(action: FieldScrollAction) {
    const { kind, amount } = action;
    if (!this.layout) {
      // startMovie may run before the Stage is mounted. Absolute commands
      // supersede previous requests, relative commands resolve in order.
      if (kind === 'setScrollTop') this.pending = [];
      if (this.pending.length >= 256) return false;
      this.pending.push({ kind, amount });
    } else {
      this.top = scrollField(this.top, action, this.layout);
      this.revision++;
    }
    return true;
  }

  observe({ layout, top }: StudioFieldScrollIntent) {
    this.top = top;
    if (layout) {
      this.layout = layout;
      for (const action of this.pending) this.top = scrollField(this.top, action, layout);
      this.pending = [];
      this.revision++;
    }
  }

  replayProjection() {
    return [this.layout, this.pending];
  }
}
