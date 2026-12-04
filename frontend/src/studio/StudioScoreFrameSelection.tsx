import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react';

interface ScoreFrameSelectionProps {
  label: string;
  frameCount: number;
  pixelsPerFrame: number;
  currentFrame: number;
  range?: boolean;
  onSelect: (frame: number, duration: number) => void;
}

export function StudioScoreFrameSelection({
  label,
  frameCount,
  pixelsPerFrame,
  currentFrame,
  range = false,
  onSelect,
}: ScoreFrameSelectionProps) {
  const gesture = useRef<{ pointerId: number; frame: number }>(undefined);
  const [pointerRange, setPointerRange] = useState<{ start: number; end: number }>();
  const [keyboardFrame, setKeyboardFrame] = useState<number>();
  const lastFrame = frameCount - 1;
  const lastStart = Math.max(0, lastFrame - Number(range));
  const limitFrame = (frame: number, max: number) => Math.max(0, Math.min(max, frame));
  const frameAt = (event: PointerEvent<HTMLButtonElement>) =>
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
  const keyboardStart = limitFrame(keyboardFrame ?? currentFrame, lastStart);
  const selection =
    pointerRange ??
    (keyboardFrame === undefined ? undefined : selectedFrames(keyboardStart, keyboardStart));

  return (
    <button
      type="button"
      className="studio-score-frame-selection"
      aria-label={label}
      aria-keyshortcuts="Enter Space ArrowLeft ArrowRight Home End"
      title={label}
      disabled={range && lastFrame < 1}
      onPointerDown={(event) => {
        if (event.button !== 0 || event.isPrimary === false || gesture.current) return;
        const frame = frameAt(event);
        gesture.current = { pointerId: event.pointerId, frame };
        event.currentTarget.focus({ preventScroll: true });
        event.currentTarget.setPointerCapture?.(event.pointerId);
        setPointerRange(selectedFrames(frame, frame));
      }}
      onPointerMove={(event) => {
        const start = gesture.current;
        if (start?.pointerId !== event.pointerId) return;
        const end = frameAt(event);
        setPointerRange(range ? selectedFrames(start.frame, end) : selectedFrames(end, end));
      }}
      onPointerUp={(event) => {
        const start = gesture.current;
        if (start?.pointerId !== event.pointerId) return;
        const end = frameAt(event);
        const frames = range ? selectedFrames(start.frame, end) : selectedFrames(end, end);
        cancel();
        onSelect(frames.start, frames.end - frames.start);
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
        setKeyboardFrame(limitFrame(next, lastStart));
      }}
      onBlur={() => setKeyboardFrame(undefined)}
      onClick={(event) => {
        if (event.detail === 0) onSelect(keyboardStart, Number(range));
      }}
    >
      {selection && (
        <span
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
