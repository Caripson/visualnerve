import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { CanvasRulerLayer } from '../src/canvas/CanvasRulers';
import { canvasGuideLimit, isCanvasGuide } from '../src/model/canvas-guides';
import { StudioStageRulers } from '../src/studio/StudioStageRulers';
import type { StagePrecision } from '../src/studio/stage-precision';

vi.mock('../src/state/editor', () => ({ useEditor: {} }));
vi.mock('@xyflow/react', () => ({
  ViewportPortal: ({ children }: { children: React.ReactNode }) => children,
  useStore: (select: (size: { width: number; height: number }) => number) =>
    select({ width: 500, height: 300 }),
  useViewport: () => ({ x: 40, y: 20, zoom: 2 }),
  useReactFlow: () => ({
    screenToFlowPosition: ({ x, y }: { x: number; y: number }) => ({
      x: (x - 100 - 40) / 2,
      y: (y - 50 - 20) / 2,
    }),
  }),
}));

const vertical = {
  id: 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee',
  axis: 'vertical',
  position: 30,
} as const;
const button = (name: string) => screen.getByRole('button', { name });

function renderStage(options: Partial<StagePrecision> = {}, drawing = false) {
  const change = vi.fn<(patch: Partial<StagePrecision>) => void>();
  const precision: StagePrecision = {
    rulers: true,
    guidesVisible: true,
    origin: { x: 0, y: 0 },
    guides: [vertical],
    grid: false,
    gridSize: 10,
    snapGrid: false,
    snapGuides: true,
    ...options,
  };
  const { container } = render(
    <StudioStageRulers precision={precision} drawing={drawing} change={change} />,
  );
  const layer = container.querySelector<HTMLElement>('.studio-stage-rulers');
  if (layer) layer.getBoundingClientRect = () => new DOMRect(100, 50, 500, 300);
  return { change, container, layer };
}

function begin(target: HTMLElement, x: number, y: number) {
  const start = { pointerId: 5, isPrimary: true, button: 0, clientX: x, clientY: y };
  target.setPointerCapture = vi.fn();
  target.hasPointerCapture = () => true;
  target.releasePointerCapture = vi.fn();
  fireEvent.pointerDown(target, start);
  return (clientX: number, clientY: number) => {
    const end = { ...start, clientX, clientY };
    fireEvent.pointerMove(target, end);
    return () => fireEvent.pointerUp(target, end);
  };
}

it('previews a Stage ruler drag, saves in Stage coordinates, and reveals hidden guides together', () => {
  const { change, layer } = renderStage({ guidesVisible: false });
  expect(layer?.style.getPropertyValue('--canvas-ruler-size')).toBe('28px');
  expect(layer?.querySelector('.canvas-guide')).toBeNull();
  const top = button('Stage horizontal ruler');
  const finish = begin(top, 240, 64)(240, 170);
  expect(layer?.querySelector('.canvas-guide-preview')).toHaveStyle({ top: '92px' });
  expect(change).not.toHaveBeenCalled();
  finish();
  expect(change).toHaveBeenCalledExactlyOnceWith({
    guidesVisible: true,
    guides: [vertical, { id: expect.any(String), axis: 'horizontal', position: 50 }],
  });
  expect(isCanvasGuide(change.mock.calls[0][0].guides?.[1])).toBe(true);
  expect(layer?.querySelector('.canvas-guide-preview')).toBeNull();
  expect(top.releasePointerCapture).toHaveBeenCalledWith(5);
});

it('moves from the original grab offset and removes a guide only on its own ruler', () => {
  const { change } = renderStage({ origin: { x: 4, y: 3 } });
  const line = button('Stage vertical guide at 26 px');
  expect(line).toHaveStyle({ left: '72px' });
  begin(line, 204, 130)(234, 220)();
  expect(change).toHaveBeenLastCalledWith({
    guidesVisible: true,
    guides: [{ ...vertical, position: 45 }],
  });
  begin(line, 200, 130)(210, 64)();
  begin(line, 200, 130)(85, 130)();
  expect(change).toHaveBeenCalledTimes(1);
  begin(line, 200, 130)(114, 130)();
  expect(change).toHaveBeenLastCalledWith({ guidesVisible: true, guides: [] });
});

it.each(['Escape', 'pointercancel', 'lostpointercapture'])(
  'cancels a Stage guide drag on %s',
  (reason) => {
    const { change, layer } = renderStage();
    const line = button('Stage vertical guide at 30 px');
    const finish = begin(line, 200, 130)(350, 130);
    expect(line).toHaveClass('is-dragged');
    if (reason === 'Escape') expect(fireEvent.keyDown(line, { key: reason })).toBe(false);
    else fireEvent(line, new PointerEvent(reason, { bubbles: true, pointerId: 5 }));
    expect(layer?.querySelector('.canvas-guide-preview')).toBeNull();
    expect(line).not.toHaveClass('is-dragged');
    finish();
    expect(change).not.toHaveBeenCalled();
  },
);

it('moves and resets the Stage zero without moving guides or the Charts zero', () => {
  const { change, layer } = renderStage();
  render(
    <CanvasRulerLayer
      origin={{ x: 0, y: 0 }}
      guides={[vertical]}
      drawing={false}
      changeOrigin={vi.fn()}
      changeGuides={vi.fn()}
    />,
  );
  const corner = button('Stage ruler origin');
  const finish = begin(corner, 114, 64)(340, 190);
  expect(layer?.querySelectorAll('.canvas-guide-preview')).toHaveLength(2);
  expect(button('Ruler origin')).toBeVisible();
  expect(button('Vertical guide at 30')).toBeEnabled();
  finish();
  expect(change).toHaveBeenCalledExactlyOnceWith({ origin: { x: 100, y: 60 } });
  fireEvent.doubleClick(corner);
  expect(change).toHaveBeenLastCalledWith({ origin: { x: 0, y: 0 } });
});

it('supports centered keyboard creation, one or ten pixel nudges and keyboard removal', () => {
  const { change } = renderStage();
  const ruler = button('Stage vertical ruler');
  fireEvent.click(ruler, { detail: 0 });
  expect(change).toHaveBeenLastCalledWith({
    guidesVisible: true,
    guides: [vertical, { id: expect.any(String), axis: 'vertical', position: 112 }],
  });
  const line = button('Stage vertical guide at 30 px');
  fireEvent.keyDown(line, { key: 'ArrowDown' });
  fireEvent.keyDown(line, { key: 'ArrowRight', ctrlKey: true });
  expect(change).toHaveBeenCalledTimes(1);
  fireEvent.keyDown(line, { key: 'ArrowLeft' });
  expect(change).toHaveBeenLastCalledWith({
    guidesVisible: true,
    guides: [{ ...vertical, position: 29 }],
  });
  fireEvent.keyDown(line, { key: 'ArrowRight', shiftKey: true });
  expect(change).toHaveBeenLastCalledWith({
    guidesVisible: true,
    guides: [{ ...vertical, position: 40 }],
  });
  fireEvent.keyDown(line, { key: 'Delete' });
  expect(change).toHaveBeenLastCalledWith({ guidesVisible: true, guides: [] });
  expect(ruler).toHaveFocus();
});

it('keeps the first 28 pixels usable when only Stage guides are visible', () => {
  const { change, layer } = renderStage({
    rulers: false,
    guides: [{ ...vertical, position: -15 }],
  });
  expect(layer?.style.getPropertyValue('--canvas-ruler-size')).toBe('0px');
  expect(layer?.querySelector('.canvas-ruler')).toBeNull();
  const line = button('Stage vertical guide at -15 px');
  expect(line).toHaveStyle({ left: '10px' });
  begin(line, 110, 130)(105, 130)();
  expect(change).toHaveBeenCalledExactlyOnceWith({
    guidesVisible: true,
    guides: [{ ...vertical, position: -17.5 }],
  });
});

it('omits the Stage overlay when both guides and rulers are hidden', () => {
  expect(renderStage({ rulers: false, guidesVisible: false }).container).toBeEmptyDOMElement();
});

it('keeps locked colored guides visible and disallows creation and editing', () => {
  const { change, layer } = renderStage({ locked: true, guideColor: '#f57322' });
  expect(layer?.style.getPropertyValue('--guide-color')).toBe('#f57322');
  const line = button('Stage vertical guide at 30 px');
  expect(line).toBeDisabled();
  const ruler = button('Stage horizontal ruler');
  expect(ruler).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(ruler, { detail: 0 });
  begin(ruler, 200, 65)(200, 150)();
  begin(line, 200, 125)(230, 125)();
  fireEvent.keyDown(line, { key: 'Delete' });
  expect(change).not.toHaveBeenCalled();
});

it('preserves visible guides as noninteractive lines while drawing, leaving the ruler usable', () => {
  const { change } = renderStage({}, true);
  expect(button('Stage vertical guide at 30 px')).toBeDisabled();
  begin(button('Stage vertical ruler'), 114, 120)(350, 120)();
  expect(change).toHaveBeenCalledExactlyOnceWith({
    guidesVisible: true,
    guides: [vertical, { id: expect.any(String), axis: 'vertical', position: 105 }],
  });
});

it('keeps hidden guides counted towards the limit', () => {
  const { change } = renderStage({
    guidesVisible: false,
    guides: Array.from({ length: canvasGuideLimit }, () => ({
      ...vertical,
      id: crypto.randomUUID(),
    })),
  });
  const ruler = button('Stage horizontal ruler');
  expect(ruler).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(ruler, { detail: 0 });
  begin(ruler, 200, 65)(200, 150)();
  expect(change).not.toHaveBeenCalled();
});
