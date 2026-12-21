/** Stable independent streams keep rendering and unrelated sources out of random draws. */
export function hashString(value: string): number {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
export class SeededRandom {
  private value: number;
  private readonly streamMask: number;
  constructor(seed: number, key = '') {
    this.streamMask = hashString(key);
    this.value = (seed ^ this.streamMask) >>> 0;
  }
  /** Restoring this seed with the same stream key resumes at the next draw. */
  get seed() {
    return (this.value ^ this.streamMask) >>> 0;
  }
  next() {
    this.value = (this.value + 0x6d2b79f5) >>> 0;
    let t = this.value;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
}
