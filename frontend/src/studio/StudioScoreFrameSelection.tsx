import { useLayoutEffect, useRef, useState, type MouseEvent, type Ref } from 'react';
import { revealScoreRange } from './score-scroll';

interface ScoreFrameSelectionProps {
  label: string;
  frameCount: number;
  pixelsPerFrame: number;
  currentFrame: number;
  range?: boolean;
  tapToSelect?: boolean;
  buttonRef?: Ref<HTMLButtonElement>;
  onSelect: (
    frame: number,
    duration: number,
    input: 'mouse-click' | undefined,
    trigger: HTMLButtonElement,
  ) => void;
  onDoubleSelect?: (frame: number) => void;
}

export function StudioScoreFrameSelection({
  label,
  frameCount,
  pixelsPerFrame,
  currentFrame,
  range = false,
  tapToSelect = false,
  buttonRef,
  onSelect,
  onDoubleSelect,
}: ScoreFrameSelectionProps) {
  const gesture = useRef<{ pointerId: number; frame: number; x: number; y: number }>(undefined);
  const tappedFrame = useRef<number | undefined>(undefined);
  const mouseFrame = useRef<{ frame: number; repeated: boolean }>(undefined);
  const marker = useRef<HTMLSpanElement>(null);
  const [pointerRange, setPointerRange] = useState<{ start: number; end: number }>();
  const [framePreview, setFramePreview] = useState<{
    frame: number;
    source: 'keyboard' | 'pointer';
  }>();
  const lastFrame = frameCount - 1;
  const lastStart = Math.max(0, lastFrame - Number(range));
  const limitFrame = (frame: number, max: number) => Math.max(0, Math.min(max, frame));
  const frameAt = (event: MouseEvent<HTMLButtonElement>) =>
    limitFrame(
      Math.floor(
        (event.clientX - event.currentTarget.getBoundingClientRect().left) / pixelsPerFrame,
      ),
      lastFrame,
    );
  const selectedFrames = (a: number, b: number) => {
    const start = limitFrame(Math.min(a, b), lastStart);
    return { start, end: range ? Math.max(start + 1, a, b) : start };
  };
  const cancel = () => {
    gesture.current = undefined;
    setPointerRange(undefined);
  };
  useLayoutEffect(cancel, [frameCount, pixelsPerFrame]);
  const keyboardStart = limitFrame(framePreview?.frame ?? currentFrame, lastStart);
  const selection = pointerRange ?? (framePreview && selectedFrames(keyboardStart, keyboardStart));
  useLayoutEffect(() => {
    const preview = marker.current;
    const button = preview?.parentElement;
    const scrollport = button?.closest<HTMLElement>('.studio-score-scroll');
    if (framePreview?.source !== 'keyboard' || pointerRange || !preview || !button || !scrollport)
      return;

    const label = button.closest('.studio-score-row')?.querySelector('.studio-score-track-label');
    const reveal = () => {
      if (button.ownerDocument.activeElement === button && !gesture.current)
        revealScoreRange(
          scrollport,
          preview.getBoundingClientRect(),
          label?.getBoundingClientRect().width ?? 0,
        );
    };
    reveal();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(reveal);
    observer.observe(scrollport);
    return () => observer.disconnect();
  }, [framePreview, keyboardStart, pixelsPerFrame, pointerRange]);

  return (
    <button
      ref={buttonRef}
      type="button"
      className="studio-score-frame-selection"
      aria-label={label}
      aria-keyshortcuts="Enter Space ArrowLeft ArrowRight Home End"
      title={label}
      data-score-tap-selection={tapToSelect || undefined}
      disabled={range && lastFrame < 1}
      onPointerDown={(event) => {
        if (event.button !== 0 || event.isPrimary === false || gesture.current) return;
        const frame = frameAt(event);
        tappedFrame.current = undefined;
        gesture.current = { pointerId: event.pointerId, frame, x: event.clientX, y: event.clientY };
        event.currentTarget.focus({ preventScroll: true });
        event.currentTarget.setPointerCapture?.(event.pointerId);
        setPointerRange(selectedFrames(frame, frame));
      }}
      onPointerMove={(event) => {
        const start = gesture.current;
        if (start?.pointerId !== event.pointerId) return;
        if (tapToSelect) {
          if (Math.hypot(event.clientX - start.x, event.clientY - start.y) >= 4) cancel();
          return;
        }
        const end = frameAt(event);
        setPointerRange(range ? selectedFrames(start.frame, end) : selectedFrames(end, end));
      }}
      onPointerUp={(event) => {
        const start = gesture.current;
        if (start?.pointerId !== event.pointerId) return;
        const end = frameAt(event);
        cancel();
        if (tapToSelect) {
          if (Math.hypot(event.clientX - start.x, event.clientY - start.y) < 4)
            tappedFrame.current = end;
          return;
        }
        const frames = range ? selectedFrames(start.frame, end) : selectedFrames(end, end);
        const mouseClick = onDoubleSelect && event.pointerType === 'mouse' && start.frame === end;
        mouseFrame.current = mouseClick
          ? { frame: end, repeated: mouseFrame.current?.frame === end }
          : undefined;
        setFramePreview(mouseClick ? { frame: frames.start, source: 'pointer' } : undefined);
        onSelect(
          frames.start,
          frames.end - frames.start,
          mouseClick ? 'mouse-click' : undefined,
          event.currentTarget,
        );
      }}
      onPointerCancel={cancel}
      onLostPointerCapture={cancel}
      onKeyDown={(event) => {
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        let next: number;
        switch (event.key) {
          case 'ArrowLeft':
            next = keyboardStart - 1;
            break;
          case 'ArrowRight':
            next = keyboardStart + 1;
            break;
          case 'Home':
            next = 0;
            break;
          case 'End':
            next = lastStart;
            break;
          default:
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        setFramePreview({ frame: limitFrame(next, lastStart), source: 'keyboard' });
      }}
      onBlur={() => setFramePreview(undefined)}
      onClick={(event) => {
        const frame = tappedFrame.current;
        tappedFrame.current = undefined;
        if (frame !== undefined) onSelect(frame, 0, undefined, event.currentTarget);
        else if (event.detail === 0)
          onSelect(keyboardStart, Number(range), undefined, event.currentTarget);
      }}
      onDoubleClick={
        onDoubleSelect
          ? (event) => {
              const selected = mouseFrame.current;
              mouseFrame.current = undefined;
              if (selected?.repeated && selected.frame === frameAt(event))
                onDoubleSelect(selected.frame);
            }
          : undefined
      }
    >
      {selection && (
        <span
          ref={marker}
          className="studio-score-frame-selection-preview"
          style={{
            left: selection.start * pixelsPerFrame,
            width: Math.max(2, (selection.end - selection.start) * pixelsPerFrame),
          }}
          aria-hidden="true"
        />
      )}
    </button>
  );
}
