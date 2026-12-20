import {
  lazy,
  Suspense,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
} from 'react';
import { createPortal } from 'react-dom';
import type { ScoreChannel } from './document';
import type {
  StudioFrameAction,
  StudioFrameClipboardInfo,
  StudioFrameEffect,
} from './score-frames';
import type { StudioScoreLoopRange } from './score-runtime';
import './score-frames.css';

type Edit = (action: StudioFrameAction) => Promise<void>;
export type LoopFrames = (range: StudioScoreLoopRange) => void | Promise<void>;
type Range = { firstFrame: number; lastFrame: number; firstRow?: number; lastRow?: number };
interface FrameContext {
  sceneId: string;
  frameCount: number;
  channels: readonly ScoreChannel[];
  clipboard?: StudioFrameClipboardInfo;
  edit?: Edit;
}

export interface FrameDraft extends FrameContext, Range {
  edit: Edit;
}

const FrameDialog = lazy(() => import('./StudioScoreFramesDialog'));

// Match the Score's row order independently of whether effects are currently collapsed.
const effectRows: readonly StudioFrameEffect[] = [
  'markers',
  'cue',
  'frameCode',
  'tempo',
  'palette',
  'transition',
  'audio',
];

interface FrameDrag {
  track: HTMLElement;
  pointerId: number;
  firstFrame: number;
  firstRow?: number;
}

export function useScoreFrames({
  documentSession,
  diagramId,
  sceneId,
  frameCount,
  channels,
  pixelsPerFrame,
  clipboard,
  edit,
  onLoopFrames,
}: FrameContext & {
  diagramId?: string;
  documentSession: number;
  pixelsPerFrame: number;
  onLoopFrames?: LoopFrames;
}) {
  const [dialog, setDialog] = useState<FrameDraft>();
  const [highlight, setHighlight] = useState<Range & { top: number; height?: number }>();
  const drag = useRef<FrameDrag>(undefined);
  const cancel = useCallback(() => {
    const active = drag.current;
    drag.current = undefined;
    setHighlight(undefined);
    if (active?.track.hasPointerCapture?.(active.pointerId))
      active.track.releasePointerCapture(active.pointerId);
  }, []);
  const enabled = !!edit;
  useLayoutEffect(() => {
    setDialog(undefined);
    cancel();
  }, [diagramId, documentSession, sceneId, enabled, cancel]);
  useLayoutEffect(() => {
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape' && drag.current) {
        event.preventDefault();
        event.stopPropagation();
        cancel();
      }
    };
    window.addEventListener('keydown', escape, true);
    window.addEventListener('blur', cancel);
    return () => {
      cancel();
      window.removeEventListener('keydown', escape, true);
      window.removeEventListener('blur', cancel);
    };
  }, [frameCount, pixelsPerFrame, channels, cancel]);

  // Freeze the command callback together with its scene snapshot. It carries the revision guard.
  const open = (range: Range) => {
    if (edit) setDialog({ ...range, sceneId, frameCount, channels, clipboard, edit });
  };
  const cellFrame = (track: HTMLElement, x: number) =>
    Math.min(
      frameCount - 1,
      Math.max(0, Math.floor((x - track.getBoundingClientRect().left) / pixelsPerFrame)),
    );
  const rowOf = (track: HTMLElement) =>
    track.dataset.frameEffect
      ? effectRows.indexOf(track.dataset.frameEffect as StudioFrameEffect)
      : effectRows.length + channels.findIndex((channel) => channel.id === track.dataset.channelId);
  const rangeAt = (active: FrameDrag, x: number, y: number) => {
    const grid = active.track.closest<HTMLElement>('.studio-score-grid')!;
    const current = cellFrame(active.track, x);
    const frames = {
      firstFrame: Math.min(active.firstFrame, current),
      lastFrame: Math.max(active.firstFrame, current),
    };
    if (active.firstRow === undefined) return { ...frames, top: 0 };
    const tracks = Array.from(
      grid.querySelectorAll<HTMLElement>('[data-frame-effect],[data-channel-id]'),
    );
    const end = tracks.find((t) => y < t.getBoundingClientRect().bottom) ?? tracks.at(-1)!;
    const row = rowOf(end);
    const firstRow = Math.min(active.firstRow, row);
    const lastRow = Math.max(active.firstRow, row);
    const a = active.track.getBoundingClientRect();
    const b = end.getBoundingClientRect();
    const start = Math.min(a.top, b.top);
    return {
      ...frames,
      firstRow,
      lastRow,
      top: start - grid.getBoundingClientRect().top,
      height: Math.max(a.bottom, b.bottom) - start,
    };
  };
  const begin = (track: HTMLElement, pointerId: number, x: number, y: number, whole: boolean) => {
    if (!edit || drag.current) return;
    const active = {
      track,
      pointerId,
      firstFrame: cellFrame(track, x),
      firstRow: whole ? undefined : rowOf(track),
    };
    drag.current = active;
    track.focus({ preventScroll: true });
    track.setPointerCapture?.(pointerId);
    setHighlight(rangeAt(active, x, y));
  };
  const update = (event: PointerEvent<HTMLDivElement>, finish = false) => {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId) return;
    event.stopPropagation();
    if (!active.track.isConnected) return cancel();
    const range = rangeAt(active, event.clientX, event.clientY);
    if (finish) {
      cancel();
      open(range);
    } else setHighlight(range);
  };
  return {
    open,
    openCell(frame: number, channelId?: string) {
      const channel = channels.findIndex((entry) => entry.id === channelId);
      const row = channel < 0 ? undefined : channel + effectRows.length;
      open({ firstFrame: frame, lastFrame: frame, firstRow: row, lastRow: row });
    },
    readout: highlight && (
      <span className="studio-score-frame-readout" aria-hidden="true">
        {highlight.firstFrame}–{highlight.lastFrame}
      </span>
    ),
    beginRuler: (track: HTMLElement, pointerId: number, x: number, y: number) =>
      begin(track, pointerId, x, y, true),
    gridEvents: edit
      ? {
          onPointerDownCapture(event: PointerEvent<HTMLDivElement>) {
            if (
              !event.shiftKey ||
              event.button !== 0 ||
              event.ctrlKey ||
              event.metaKey ||
              event.altKey ||
              drag.current
            )
              return;
            const target = event.target;
            if (!(target instanceof HTMLElement)) return;
            const ruler = target.closest<HTMLElement>('.studio-score-time-labels');
            const track =
              ruler ??
              (target.matches('.studio-score-frame-selection') ? target.parentElement : target);
            if (!track || (!ruler && !track.matches('[data-frame-effect],[data-channel-id]')))
              return;
            event.preventDefault();
            event.stopPropagation();
            begin(track, event.pointerId, event.clientX, event.clientY, !!ruler);
          },
          onPointerMoveCapture: (event: PointerEvent<HTMLDivElement>) => update(event),
          onPointerUpCapture: (event: PointerEvent<HTMLDivElement>) => update(event, true),
          onPointerCancelCapture: (event: PointerEvent<HTMLDivElement>) => {
            if (drag.current?.pointerId === event.pointerId) cancel();
          },
          onLostPointerCapture: (event: PointerEvent<HTMLDivElement>) => {
            if (drag.current?.pointerId === event.pointerId) cancel();
          },
        }
      : undefined,
    highlight: highlight && (
      <div
        aria-hidden="true"
        className="studio-score-frame-range"
        style={{
          left: `calc(var(--score-channel-width) + ${highlight.firstFrame * pixelsPerFrame}px)`,
          width: Math.max(2, (highlight.lastFrame - highlight.firstFrame + 1) * pixelsPerFrame),
          top: highlight.top,
          height: highlight.height,
        }}
      />
    ),
    dialog:
      dialog &&
      edit &&
      createPortal(
        <Suspense fallback={<span role="status">Opening frame editor…</span>}>
          <FrameDialog
            effectRows={effectRows}
            initial={dialog}
            onLoopFrames={onLoopFrames}
            currentFrameCount={frameCount}
            close={() => setDialog((current) => (current === dialog ? undefined : current))}
          />
        </Suspense>,
        document.fullscreenElement ?? document.body,
      ),
  };
}
