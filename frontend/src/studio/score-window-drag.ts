import type { StudioSpanRangeEdit } from './authoring';

interface ScoreView {
  port: HTMLElement;
  diagramId?: string;
  documentSession: number;
  sceneId: string;
  editable: boolean;
  pixelsPerFrame: number;
  setPreview: (preview: { edits: StudioSpanRangeEdit[] } | undefined) => void;
}

export type ScoreWindowDrag = ReturnType<typeof createScoreWindowDrag>;

/** Each workspace owns its views and at most one captured cross-window drag. */
export function createScoreWindowDrag() {
  const views = new Map<Element, ScoreView>();
  let cancel: (() => void) | undefined;

  function register(view: ScoreView) {
    views.set(view.port, view);
    return () => {
      // Do not fall back to a relative move in the source if a window closes,
      // changes zoom or switches documents before the pointer is released.
      cancel?.();
      views.delete(view.port);
    };
  }

  function begin(port: HTMLElement, grabbedFrame: number, abort: () => void) {
    const source = views.get(port);
    if (!source || views.size < 2) return;
    if (cancel) return null;
    cancel = abort;
    let destination: ScoreView | undefined;
    function clear() {
      destination?.setPreview(undefined);
      destination = undefined;
    }

    return {
      // Pointer capture keeps event.target in the original window. Hit-test
      // the topmost element so sticky labels, dialogs and other panels block drops.
      locate(x: number, y: number) {
        const hit = port.ownerDocument.elementFromPoint(x, y);
        const track = hit?.closest<HTMLElement>('.studio-score-track[data-channel-id]');
        const target = track?.closest('.studio-score-scroll');
        const view = target && views.get(target);
        if (view !== destination) clear();
        if (hit && port.closest('.studio-score')?.contains(hit)) return;
        if (
          !view ||
          !track ||
          !view.editable ||
          view.diagramId !== source.diagramId ||
          view.documentSession !== source.documentSession ||
          view.sceneId !== source.sceneId
        )
          return null;
        destination = view;
        // The track rect already incorporates the destination's scroll offset.
        const frame = Math.floor((x - track.getBoundingClientRect().left) / view.pixelsPerFrame);
        return { channelId: track.dataset.channelId!, frames: frame - grabbedFrame };
      },
      preview(edits: StudioSpanRangeEdit[] | undefined) {
        destination?.setPreview(edits ? { edits } : undefined);
      },
      finish() {
        clear();
        cancel = undefined;
      },
    };
  }

  return { register, begin };
}
