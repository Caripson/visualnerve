import { useReactFlow, useStore } from '@xyflow/react';
import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { validStudioQuad, type SpriteInstance, type SpriteQuad } from './document';
import type { SpriteRegistration } from './sprite-registration';
import { offsetSpriteCorner, spriteCorners } from './sprite-quad';
import type { StageSpriteGeometryChange } from './stage-sprite-geometry';

type Transform = SpriteInstance['transform'];
type Point = { x: number; y: number };
type Drag = { button: HTMLButtonElement; pointer: number; index: number; origin: Point };
const names = ['top left', 'top right', 'bottom right', 'bottom left'];
const arrows = new Map([
  ['ArrowLeft', [-1, 0]],
  ['ArrowRight', [1, 0]],
  ['ArrowUp', [0, -1]],
  ['ArrowDown', [0, 1]],
]);

/** These handles live outside the projected artwork so they keep their hit
 * area and stay usable even at a distant vanishing point or inside a mask. */
export default function StudioStageCorners({
  sprite,
  transform,
  scale,
  registration,
  preview,
  saving,
  onPreview,
  onSave,
}: {
  sprite: SpriteInstance;
  transform: Transform;
  scale: number;
  registration?: SpriteRegistration;
  preview?: SpriteQuad;
  saving: boolean;
  onPreview: (quad?: SpriteQuad) => void;
  onSave: (change: StageSpriteGeometryChange, keyboard: boolean) => void;
}) {
  const flow = useReactFlow();
  const zoom = useStore((state) => state.transform[2]);
  const drag = useRef<Drag | undefined>(undefined);
  const [active, setActive] = useState<number>();
  const [invalid, setInvalid] = useState(false);
  const previewRef = useRef(onPreview);
  useLayoutEffect(() => {
    previewRef.current = onPreview;
  });
  const { widthPx, heightPx, rotationRad } = transform;
  const corners = spriteCorners(preview ? { ...transform, quad: preview } : transform, scale);
  function stop() {
    const edit = drag.current;
    if (!edit) return;
    drag.current = undefined;
    if (edit.button.hasPointerCapture?.(edit.pointer))
      edit.button.releasePointerCapture(edit.pointer);
    previewRef.current();
    setActive(undefined);
    setInvalid(false);
  }
  useLayoutEffect(() => {
    window.addEventListener('blur', stop);
    return () => {
      window.removeEventListener('blur', stop);
      stop();
    };
  }, [sprite, scale, rotationRad, widthPx, heightPx, transform.xPx, transform.yPx]);
  function point(event: PointerEvent<HTMLButtonElement>) {
    return flow.screenToFlowPosition({ x: event.clientX, y: event.clientY }, { snapToGrid: false });
  }
  function change(index: number, delta: Point, action: 'preview' | 'pointer' | 'key') {
    const quad = offsetSpriteCorner(transform, scale, index, delta);
    if (!quad || !validStudioQuad(quad)) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    if (action === 'preview') {
      onPreview(quad);
      return;
    }
    if (Math.abs(delta.x) + Math.abs(delta.y) > 1e-8)
      onSave(
        {
          kind: 'corner',
          index,
          delta,
          scale,
          rotationRad,
          widthPx,
          heightPx,
          ...(registration && { registration }),
        },
        action === 'key',
      );
  }
  function update(event: PointerEvent<HTMLButtonElement>, commit = false) {
    const edit = drag.current;
    if (!edit || event.pointerId !== edit.pointer || edit.button !== event.currentTarget) return;
    event.stopPropagation();
    const p = point(event);
    const delta = { x: p.x - edit.origin.x, y: p.y - edit.origin.y };
    if (commit) stop();
    change(edit.index, delta, commit ? 'pointer' : 'preview');
  }
  return (
    <div className="studio-stage-corners" role="group" aria-label={'Corners of ' + sprite.name}>
      {corners.map(({ x, y }, i) => {
        const label = 'Distort ' + names[i] + ' of ' + sprite.name;
        const position = Math.round(x) + ' × ' + Math.round(y) + ' px';
        return (
          <button
            key={i}
            type="button"
            className="studio-stage-corner nodrag nopan"
            data-corner={i}
            style={{ left: x, top: y, transform: 'translate(-50%, -50%) scale(' + 1 / zoom + ')' }}
            aria-label={label}
            aria-description={position}
            title={label + ' · ' + position}
            aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown Shift+ArrowLeft Shift+ArrowRight Shift+ArrowUp Shift+ArrowDown"
            onPointerDown={(event) => {
              if (saving || drag.current || event.button !== 0 || !event.isPrimary) return;
              event.stopPropagation();
              event.preventDefault();
              const button = event.currentTarget;
              button.focus({ preventScroll: true });
              button.setPointerCapture?.(event.pointerId);
              drag.current = { index: i, button, origin: point(event), pointer: event.pointerId };
              setActive(i);
              setInvalid(false);
            }}
            onPointerMove={(event) => update(event)}
            onPointerUp={(event) => update(event, true)}
            onPointerCancel={(event) => {
              if (drag.current?.pointer === event.pointerId) stop();
            }}
            onLostPointerCapture={(event) => {
              if (drag.current?.pointer === event.pointerId) stop();
            }}
            onClick={(event) => event.stopPropagation()}
            onBlur={() => {
              if (!drag.current) setInvalid(false);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && drag.current) {
                event.stopPropagation();
                event.preventDefault();
                stop();
                return;
              }
              const step = arrows.get(event.key);
              if (!step || event.altKey || event.ctrlKey || event.metaKey || drag.current) return;
              event.preventDefault();
              event.stopPropagation();
              const amount = event.shiftKey ? 10 : 1;
              change(i, { x: step[0] * amount, y: step[1] * amount }, 'key');
            }}
          >
            {active === i && (
              <span aria-hidden="true">{invalid ? 'Keep edges apart' : position}</span>
            )}
          </button>
        );
      })}
      {invalid && (
        <span role="alert" className="sr-only">
          Keep the corners apart. Edges may not cross or fold inwards.
        </span>
      )}
    </div>
  );
}
