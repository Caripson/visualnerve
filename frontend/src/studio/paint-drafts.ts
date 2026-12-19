import type { BitmapRect, StudioBitmap } from './bitmap';

export interface PaintDraftSnapshot {
  original?: { castId: string; originalKey: string };
  name: string;
  bitmap: StudioBitmap;
  selection?: BitmapRect;
}

/** One unfinished image per diagram in the unlocked tab. A stroke clones its
 * bitmap before writing, so this retains no extra copy or undo history. */
export class StudioArtworkDrafts<T> {
  private drafts = new Map<string, T>();
  private readonly warnBeforeUnload = (event: BeforeUnloadEvent) => {
    event.preventDefault();
    event.returnValue = true;
  };

  get(id: string) {
    return this.drafts.get(id);
  }

  update(id: string, snapshot?: T) {
    if (snapshot) {
      if (!this.drafts.size) window.addEventListener('beforeunload', this.warnBeforeUnload);
      this.drafts.set(id, snapshot);
    } else if (this.drafts.delete(id) && !this.drafts.size) {
      window.removeEventListener('beforeunload', this.warnBeforeUnload);
    }
  }

  keepOnly(diagrams: readonly { id: string }[]) {
    if (!this.drafts.size) return;
    const ids = new Set(diagrams.map((d) => d.id));
    for (const id of this.drafts.keys()) if (!ids.has(id)) this.update(id);
  }

  clear() {
    if (!this.drafts.size) return;
    this.drafts.clear();
    window.removeEventListener('beforeunload', this.warnBeforeUnload);
  }
}

export class StudioPaintDrafts extends StudioArtworkDrafts<PaintDraftSnapshot> {}
