import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { blankGraph } from '../src/model/types';
import { emptyStudioProject } from '../src/studio/document';
import { type StagePrecision, stagePrecisionDefaults } from '../src/studio/stage-precision';
import { stageSpriteDragResize } from '../src/studio/stage-sprite-precision';
import { StudioStageSprites } from '../src/studio/StudioStageSprites';

vi.mock('@xyflow/react', () => ({
  ViewportPortal: ({ children }: { children: ReactNode }) => (
    <div data-testid="zoomed">{children}</div>
  ),
  useStore: () => 2,
  useReactFlow: () => ({
    getZoom: () => 2,
    screenToFlowPosition: ({ x, y }: { x: number; y: number }) => ({ x: x / 2, y: y / 2 }),
  }),
}));

const box = { xPx: 10, yPx: 22, widthPx: 40, heightPx: 20, rotationRad: 0 };
const origin = { pointerId: 1, isPrimary: true, button: 0, clientX: 100, clientY: 100 };
const across = { ...origin, clientX: 118 };
const vertical = (position: number) => ({ id: 'guide-x', axis: 'vertical' as const, position });
const horizontal = (position: number) => ({ id: 'guide-y', axis: 'horizontal' as const, position });
const bounds = () => screen.queryByLabelText('Sprite bounds');
const select = () => screen.getByRole('button', { name: 'Select sprite Card' });
const resize = () => screen.getByRole('button', { name: 'Resize width of Card' });
function setup(settings: Partial<StagePrecision> = {}) {
  const project = emptyStudioProject();
  project.cast = [{ id: 'cast', name: 'Card', content: { kind: 'shape', shape: 'rectangle' } }];
  project.sprites = [
    { id: 'card', castId: 'cast', name: 'Card', opacity: 1, transform: { ...box } },
  ];
  return {
    project,
    graph: blankGraph('Snap'),
    selection: 'card',
    interactive: true,
    allowResize: true,
    editGeometry: vi.fn(),
    choose: vi.fn(),
    precision: { ...stagePrecisionDefaults, ...settings },
  };
}

it('snaps a moving outer edge at screen tolerance without sideways drift, reporting absolute Stage bounds outside the zoomed artwork', () => {
  const props = setup({ guides: [vertical(60), horizontal(23)], origin: { x: 50, y: 25 } });
  render(<StudioStageSprites {...props} />);
  const button = select();
  fireEvent.pointerDown(button, origin);
  fireEvent.pointerMove(button, { ...origin, clientX: 103 });
  expect(bounds()).toBeNull();
  fireEvent.pointerMove(button, { ...origin, clientX: 112 });
  expect(bounds()).toHaveTextContent('X 16');
  fireEvent.pointerMove(button, across);
  expect(within(screen.getByTestId('zoomed')).queryByLabelText('Sprite bounds')).toBeNull();
  expect(bounds()).toHaveTextContent('X 20 Y 22 W 40 H 20 px');
  expect(props.editGeometry).not.toHaveBeenCalled();
  fireEvent.pointerUp(button, across);
  expect(props.editGeometry).toHaveBeenCalledExactlyOnceWith(
    props.project.sprites[0],
    { kind: 'move', xPx: 10, yPx: 0 },
    false,
  );
  expect(bounds()).toBeNull();
});

it('temporarily switches grid snapping with G and bypasses both sources with Alt, including on release', () => {
  const props = setup({ grid: true, gridSize: 20, snapGrid: false });
  render(<StudioStageSprites {...props} />);
  const button = select();
  fireEvent.pointerDown(button, origin);
  fireEvent.pointerMove(button, across);
  expect(bounds()).toHaveTextContent('X 19');
  expect(fireEvent.keyDown(button, { key: 'g' })).toBe(false);
  expect(bounds()).toHaveTextContent('X 20');
  fireEvent.keyDown(button, { key: 'g', repeat: true });
  expect(bounds()).toHaveTextContent('X 20');
  fireEvent.keyUp(button, { key: 'g' });
  expect(bounds()).toHaveTextContent('X 19');
  fireEvent.keyDown(button, { key: 'G' });
  expect(bounds()).toHaveTextContent('X 20');
  fireEvent.keyDown(button, { key: 'Alt', altKey: true });
  expect(bounds()).toHaveTextContent('X 19');
  fireEvent.pointerUp(button, { ...across, altKey: true });
  expect(props.editGeometry).toHaveBeenCalledExactlyOnceWith(
    props.project.sprites[0],
    { kind: 'move', xPx: 9, yPx: 0 },
    false,
  );
  expect(fireEvent.keyDown(button, { key: 'g' })).toBe(true);
  fireEvent.pointerDown(button, origin);
  fireEvent.pointerMove(button, across);
  expect(bounds()).toHaveTextContent('X 19');
  fireEvent.blur(window);
  expect(bounds()).toBeNull();
  fireEvent.pointerUp(button, across);
  expect(props.editGeometry).toHaveBeenCalledOnce();
});

it('refreshes a stationary resize on Alt without a visible grid, then commits the preview', () => {
  const props = setup({ guides: [vertical(60)] });
  render(<StudioStageSprites {...props} />);
  const handle = resize();
  fireEvent.pointerDown(handle, origin);
  fireEvent.pointerMove(handle, across);
  expect(bounds()).toHaveTextContent('W 50');
  fireEvent.keyDown(handle, { key: 'Alt', altKey: true });
  expect(bounds()).toHaveTextContent('W 49');
  fireEvent.keyUp(handle, { key: 'Alt' });
  expect(bounds()).toHaveTextContent('W 50');
  expect(props.editGeometry).not.toHaveBeenCalled();
  fireEvent.pointerUp(handle, across);
  expect(props.editGeometry).toHaveBeenCalledExactlyOnceWith(
    props.project.sprites[0],
    expect.objectContaining({ kind: 'resize', edge: 'right', amount: 10 }),
    false,
  );
});

it('temporarily turns off an enabled grid while resizing without pointer movement', () => {
  const props = setup({ grid: true, gridSize: 20, snapGrid: true });
  render(<StudioStageSprites {...props} />);
  const handle = resize();
  fireEvent.pointerDown(handle, origin);
  fireEvent.pointerMove(handle, across);
  expect(bounds()).toHaveTextContent('W 50');
  fireEvent.keyDown(handle, { key: 'g' });
  expect(bounds()).toHaveTextContent('W 49');
  fireEvent.keyDown(handle, { key: 'Alt', altKey: true });
  fireEvent.keyUp(handle, { key: 'g', altKey: true });
  expect(bounds()).toHaveTextContent('W 49');
  fireEvent.keyUp(handle, { key: 'Alt' });
  expect(bounds()).toHaveTextContent('W 50');
  fireEvent.keyDown(handle, { key: 'g' });
  expect(bounds()).toHaveTextContent('W 49');
  fireEvent.pointerUp(handle, across);
  expect(props.editGeometry).toHaveBeenCalledExactlyOnceWith(
    props.project.sprites[0],
    expect.objectContaining({ kind: 'resize', edge: 'right', amount: 9 }),
    false,
  );
});

it('leaves undo untouched on cancellation, return to origin and snap back to the original size', () => {
  const props = setup({ guides: [vertical(11), vertical(50)] });
  render(<StudioStageSprites {...props} />);
  fireEvent.pointerDown(select(), origin);
  fireEvent.pointerMove(select(), across);
  fireEvent.pointerUp(select(), origin);
  const handle = resize();
  fireEvent.pointerDown(handle, origin);
  fireEvent.pointerMove(handle, across);
  fireEvent.keyDown(handle, { key: 'Escape' });
  expect(bounds()).toBeNull();
  fireEvent.pointerUp(handle, across);
  fireEvent.pointerDown(handle, origin);
  fireEvent.pointerMove(handle, across);
  fireEvent.pointerCancel(handle, across);
  expect(bounds()).toBeNull();
  fireEvent.pointerDown(handle, origin);
  fireEvent.pointerUp(handle, { ...origin, clientX: 105 });
  expect(props.editGeometry).not.toHaveBeenCalled();
});

function rotated() {
  const props = setup({ guides: [vertical(50), horizontal(0)] });
  const sprite = props.project.sprites[0];
  sprite.pivot = { x: 0.25, y: 0.5 };
  sprite.transform = { ...box, xPx: 40, yPx: 60, flipH: true };
  const animation = new Map([
    [
      'card',
      {
        spriteId: 'card',
        spanId: 'first',
        position: { xPx: 40, yPx: 60 },
        rotationRad: Math.PI / 2,
        opacity: 1,
        scale: 1,
        widthScale: 2,
        heightScale: 0.5,
        drivers: {},
      },
    ],
  ]);
  return { ...props, animation };
}

it('snaps by the displayed registration point and records the corresponding key, without editing the saved base', () => {
  const props = rotated();
  const target = {
    property: 'position' as const,
    sceneId: 'scene',
    span: { id: 'first', channelId: 'ch', spriteId: 'card', firstFrame: 0, endFrame: 12 },
  };
  const record = vi.fn();
  render(
    <StudioStageSprites
      {...props}
      positionRecording={{ key: 'first', frame: 3, target }}
      recordPosition={record}
    />,
  );
  const button = screen.getByRole('button', { name: 'Record position for Card' });
  fireEvent.pointerDown(button, origin);
  fireEvent.pointerMove(button, across);
  for (const entry of ['X 45', 'Y 10', 'W 10', 'H 80']) expect(bounds()).toHaveTextContent(entry);
  fireEvent.pointerUp(button, across);
  expect(props.editGeometry).not.toHaveBeenCalled();
  expect(record).toHaveBeenCalledExactlyOnceWith(target, { frame: 3, value: { xPx: 50, yPx: 60 } });
});

it('snaps a rotated, flipped width handle on its vertical axis while preserving the opposite edge and exposure ratio', () => {
  const props = rotated();
  render(<StudioStageSprites {...props} />);
  const handle = resize();
  const up = { ...origin, clientY: 82 };
  fireEvent.pointerDown(handle, origin);
  fireEvent.pointerMove(handle, up);
  for (const entry of ['X 35', 'Y 0', 'W 10', 'H 90']) expect(bounds()).toHaveTextContent(entry);
  fireEvent.pointerUp(handle, up);
  expect(props.editGeometry).toHaveBeenCalledExactlyOnceWith(
    props.project.sprites[0],
    expect.objectContaining({
      kind: 'resize',
      edge: 'right',
      amount: 10,
      widthScale: 2,
      heightScale: 0.5,
      flipH: true,
    }),
    false,
  );
});

it('respects guide priority across coupled axes, minimum size and near-parallel handle movement', () => {
  const props = setup({ grid: true, snapGrid: true, gridSize: 20, guides: [horizontal(54)] });
  const handle = { edge: 'bottom' as const, rotationRad: 0, scale: 1, keepSquare: true };
  const square = { ...box, widthPx: 20 };
  const size = stageSpriteDragResize(square, handle, 9, props.precision, 2)!.size;
  expect(size).toMatchObject({ widthPx: 32, heightPx: 32 });
  expect(stageSpriteDragResize(square, handle, -500, props.precision, 2)!.size).toMatchObject({
    widthPx: 1,
    heightPx: 1,
  });
  const oblique = { ...box, rotationRad: 0.001 };
  const result = stageSpriteDragResize(
    oblique,
    { ...handle, edge: 'right', rotationRad: 0.001, keepSquare: false },
    8,
    { ...stagePrecisionDefaults, guides: [horizontal(43)] },
    2,
  );
  expect(result?.amount).toBe(8);
});

it('keeps the physics impulse in raw Stage units with no authoring overlay', () => {
  const props = setup({ grid: true, snapGrid: true, guides: [vertical(60)] });
  const pose = { xM: 0.3, yM: -0.32, rotationRad: 0 };
  const velocity = { xMps: 0, yMps: 0, angularRadps: 0 };
  props.project.physics = { id: 'world', pixelsPerMetre: 100, gravityMps2: 0 };
  props.project.sprites[0].bodyId = 'body';
  props.project.bodies = [
    {
      id: 'body',
      type: 'dynamic',
      pose,
      velocity,
      collider: { id: 'disc', kind: 'circle', radiusM: 0.1 },
      massKg: 1,
      friction: 0.2,
      restitution: 0.3,
      linearDamping: 0,
      angularDamping: 0,
    },
  ];
  const send = vi.fn();
  render(
    <StudioStageSprites
      {...props}
      interactive={false}
      physics={{ tick: 1, bodies: [{ id: 'body', pose, velocity }] }}
      physicsInput={{ scope: 'live', send }}
    />,
  );
  const control = screen.getByRole('button', { name: 'Drag to apply impulse to Card' });
  const towards = { ...across, clientY: 120 };
  fireEvent.pointerDown(control, origin);
  fireEvent.pointerMove(control, towards);
  expect(bounds()).toBeNull();
  fireEvent.pointerUp(control, towards);
  expect(send).toHaveBeenCalledExactlyOnceWith({
    kind: 'impulse',
    bodyId: 'body',
    x: 0.18,
    y: -0.2,
  });
  expect(props.editGeometry).not.toHaveBeenCalled();
});
