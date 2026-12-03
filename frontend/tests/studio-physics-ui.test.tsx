import { fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import type { SpriteInstance } from '../src/studio/document';
import type { StudioDynamicBody, StudioStaticBody } from '../src/studio/physics-definition';
import { StudioPhysicsInspector } from '../src/studio/StudioPhysicsInspector';
import { StudioShapeDrawing } from '../src/studio/StudioShapeDrawing';

function drawingBounds(element: HTMLElement) {
  vi.spyOn(element, 'getBoundingClientRect').mockReturnValue(
    DOMRect.fromRect({ x: 100, y: 50, width: 400, height: 320 }),
  );
}

it('draws a circle through a square pointer preview and commits client bounds once', () => {
  const onDraw = vi.fn();
  const { container } = render(
    <StudioShapeDrawing shape="circle" onDraw={onDraw} onCancel={vi.fn()} />,
  );
  const surface = screen.getByRole('group', { name: 'Draw circle on Stage' });
  drawingBounds(surface);
  fireEvent.pointerDown(surface, {
    pointerId: 7,
    isPrimary: true,
    button: 0,
    clientX: 180,
    clientY: 120,
  });
  fireEvent.pointerMove(surface, { pointerId: 7, clientX: 233, clientY: 150 });
  expect(container.querySelector('.studio-shape-outline')).toHaveStyle({
    left: '80px',
    top: '70px',
    width: '53px',
    height: '53px',
  });
  expect(onDraw).not.toHaveBeenCalled();
  fireEvent.pointerUp(surface, { pointerId: 7, clientX: 233, clientY: 150 });
  expect(onDraw).toHaveBeenCalledExactlyOnceWith({ left: 180, top: 120, right: 233, bottom: 173 });
  expect(container.querySelector('.studio-shape-outline')).toBeNull();
});

it('bounds a rectangle to Stage and discards canceled or click-sized strokes', () => {
  const onDraw = vi.fn();
  const { container } = render(
    <StudioShapeDrawing shape="rectangle" onDraw={onDraw} onCancel={vi.fn()} />,
  );
  const surface = screen.getByRole('group', { name: 'Draw rectangle on Stage' });
  drawingBounds(surface);
  fireEvent.pointerDown(surface, {
    pointerId: 1,
    isPrimary: true,
    button: 0,
    clientX: 465,
    clientY: 320,
  });
  fireEvent.pointerUp(surface, { pointerId: 1, clientX: 560, clientY: 500 });
  expect(onDraw).toHaveBeenCalledExactlyOnceWith({ left: 465, top: 320, right: 500, bottom: 370 });
  fireEvent.pointerDown(surface, {
    pointerId: 2,
    isPrimary: true,
    button: 0,
    clientX: 220,
    clientY: 120,
  });
  fireEvent.pointerMove(surface, { pointerId: 2, clientX: 260, clientY: 180 });
  fireEvent.pointerCancel(surface, { pointerId: 2 });
  expect(container.querySelector('.studio-shape-outline')).toBeNull();
  fireEvent.pointerDown(surface, {
    pointerId: 3,
    isPrimary: true,
    button: 0,
    clientX: 220,
    clientY: 120,
  });
  fireEvent.pointerUp(surface, { pointerId: 3, clientX: 225, clientY: 125 });
  expect(onDraw).toHaveBeenCalledTimes(1);
});

it('places a shape by keyboard and restores the tool focus when canceled', () => {
  const onDraw = vi.fn();
  function Example() {
    const [active, setActive] = useState(false);
    return (
      <>
        <button onClick={() => setActive(true)}>Draw a shape</button>
        {active && (
          <StudioShapeDrawing shape="circle" onDraw={onDraw} onCancel={() => setActive(false)} />
        )}
      </>
    );
  }
  render(<Example />);
  const tool = screen.getByRole('button', { name: 'Draw a shape' });
  tool.focus();
  fireEvent.click(tool);
  const surface = screen.getByRole('group', { name: 'Draw circle on Stage' });
  drawingBounds(surface);
  expect(surface).toHaveFocus();
  fireEvent.keyDown(surface, { key: 'ArrowRight' });
  fireEvent.keyDown(surface, { key: 'ArrowDown', shiftKey: true });
  fireEvent.keyDown(surface, { key: 'Enter' });
  expect(onDraw).toHaveBeenCalledExactlyOnceWith({ left: 280, top: 182, right: 344, bottom: 246 });
  const cancel = screen.getByRole('button', { name: 'Cancel drawing' });
  cancel.focus();
  fireEvent.keyDown(cancel, { key: 'Escape' });
  expect(surface).not.toBeInTheDocument();
  expect(tool).toHaveFocus();
});

const circle: StudioDynamicBody = {
  id: 'ball-body',
  type: 'dynamic',
  collider: { id: 'ball-collider', kind: 'circle', radiusM: 0.25 },
  pose: { xM: 0.6, yM: -0.5, rotationRad: 0 },
  velocity: { xMps: 0, yMps: 0, angularRadps: 0 },
  massKg: 1,
  linearDamping: 0,
  angularDamping: 0,
  restitution: 0.7,
  friction: 0.3,
};

function inspectorProps() {
  const sprite: SpriteInstance = {
    id: 'falling-ball',
    castId: 'ball-shape',
    name: 'Ball',
    transform: { xPx: 25, yPx: 25, widthPx: 50, heightPx: 50, rotationRad: 0 },
    opacity: 1,
  };
  return { sprite, onEnable: vi.fn(), onUpdateBody: vi.fn(), onUpdateGravity: vi.fn() };
}

it('enables physics on a supported shape and commits only valid material and world input', () => {
  const props = inspectorProps();
  const { rerender } = render(<StudioPhysicsInspector {...props} shape="circle" />);
  expect(screen.getByText('Dynamic circle')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Enable physics' }));
  expect(props.onEnable).toHaveBeenCalledExactlyOnceWith('falling-ball');
  rerender(
    <StudioPhysicsInspector
      {...props}
      shape="circle"
      sprite={{ ...props.sprite, bodyId: circle.id }}
      body={circle}
      settings={{ id: 'world', pixelsPerMetre: 100, gravityMps2: 9.81 }}
    />,
  );
  const mass = screen.getByRole('spinbutton', { name: 'Mass (kg)' });
  fireEvent.change(mass, { target: { value: '0' } });
  fireEvent.keyDown(mass, { key: 'Enter' });
  expect(screen.getByRole('alert')).toHaveTextContent('Enter a value from 0.001 to 10000.');
  expect(props.onUpdateBody).not.toHaveBeenCalled();
  fireEvent.keyDown(mass, { key: 'Escape' });
  expect(mass).toHaveValue(1);
  fireEvent.change(mass, { target: { value: '1.8' } });
  fireEvent.keyDown(mass, { key: 'Enter' });
  fireEvent.blur(mass);
  expect(props.onUpdateBody).toHaveBeenCalledExactlyOnceWith(circle.id, { massKg: 1.8 });
  const gravity = screen.getByRole('spinbutton', { name: 'Gravity (m/s²)' });
  fireEvent.change(gravity, { target: { value: '12' } });
  fireEvent.blur(gravity);
  expect(props.onUpdateGravity).toHaveBeenCalledExactlyOnceWith(12);
});

it('shows only floor materials and reads live values from the selected body ID', () => {
  const props = inspectorProps();
  const floor: StudioStaticBody = {
    id: 'floor-body',
    type: 'static',
    collider: { id: 'floor-collider', kind: 'rectangle', widthM: 3, heightM: 0.2 },
    pose: { xM: 0.8, yM: -3, rotationRad: 0 },
    restitution: 0,
    friction: 0.3,
  };
  render(
    <StudioPhysicsInspector
      {...props}
      shape="rectangle"
      sprite={{ ...props.sprite, bodyId: floor.id }}
      body={floor}
      state={{ id: floor.id, pose: floor.pose, velocity: { xMps: 0, yMps: 0, angularRadps: 0 } }}
    />,
  );
  const inspector = screen.getByRole('region', { name: 'Physics' });
  expect(within(inspector).getByText('Static rectangle')).toBeVisible();
  expect(within(inspector).getByRole('spinbutton', { name: 'Restitution (bounce)' })).toHaveValue(
    0,
  );
  expect(within(inspector).getByRole('spinbutton', { name: 'Friction' })).toHaveValue(0.3);
  expect(
    within(inspector).queryByRole('spinbutton', { name: 'Mass (kg)' }),
  ).not.toBeInTheDocument();
  expect(
    within(inspector).queryByRole('spinbutton', { name: 'Linear damping (1/s)' }),
  ).not.toBeInTheDocument();
  expect(within(inspector).getByLabelText('Body Y (m)')).toHaveTextContent('-3');
  expect(within(inspector).getByLabelText('Body Y velocity (m/s)')).toHaveTextContent('0');
});
