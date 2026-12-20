import { ReactFlowProvider } from '@xyflow/react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import type { SpriteInstance } from '../src/studio/document';
import type {
  StudioDynamicBody,
  StudioKinematicBody,
  StudioStaticBody,
} from '../src/studio/physics-definition';
import { StudioPhysicsInspector } from '../src/studio/StudioPhysicsInspector';
import { StudioShapeDrawing } from '../src/studio/StudioShapeDrawing';
import { stagePrecisionDefaults } from '../src/studio/stage-precision';
import type { StudioStageBounds } from '../src/studio/StudioStageViewport';

function drawingBounds(element: HTMLElement) {
  vi.spyOn(element, 'getBoundingClientRect').mockReturnValue(
    DOMRect.fromRect({ x: 100, y: 50, width: 400, height: 320 }),
  );
}

it('draws a circle through a square pointer preview and commits Stage bounds once', () => {
  const onDraw = vi.fn();
  const { container } = render(
    <StudioShapeDrawing
      shape="circle"
      onKeyboardBounds={vi.fn()}
      onDraw={onDraw}
      onCancel={vi.fn()}
    />,
    { wrapper: ReactFlowProvider },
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
  expect(onDraw).toHaveBeenCalledExactlyOnceWith(
    { xPx: 80, yPx: 70, widthPx: 53, heightPx: 53 },
    'pointer',
  );
  expect(container.querySelector('.studio-shape-outline')).toBeNull();
});

it('preserves both fractional guides on a reverse draw and previews a stationary Alt override', () => {
  const onDraw = vi.fn();
  render(
    <StudioShapeDrawing
      precision={{
        ...stagePrecisionDefaults,
        rulers: false,
        guides: [
          { id: 'start', axis: 'vertical', position: 100.4 },
          { id: 'end', axis: 'vertical', position: 20.7 },
        ],
      }}
      shape="rectangle"
      onKeyboardBounds={vi.fn()}
      onDraw={onDraw}
      onCancel={vi.fn()}
    />,
    { wrapper: ReactFlowProvider },
  );
  const surface = screen.getByRole('group', { name: 'Draw rectangle on Stage' });
  drawingBounds(surface);
  const end = { pointerId: 6, isPrimary: true, clientX: 123, clientY: 72 };
  fireEvent.pointerDown(surface, { ...end, button: 0, clientX: 198, clientY: 150 });
  fireEvent.pointerMove(surface, end);
  const bounds = screen.getByLabelText('Sprite bounds');
  expect(bounds).toHaveTextContent('X 20.7 Y 22 W 79.7 H 78 px');
  fireEvent.keyDown(surface, { key: 'Alt', altKey: true });
  expect(bounds).toHaveTextContent('X 23 Y 22 W 75 H 78 px');
  fireEvent.keyUp(surface, { key: 'Alt' });
  expect(bounds).toHaveTextContent('X 20.7 Y 22 W 79.7 H 78 px');
  fireEvent.pointerUp(surface, end);
  expect(onDraw).toHaveBeenCalledExactlyOnceWith(
    { xPx: 20.7, yPx: 22, widthPx: 79.7, heightPx: 78 },
    'pointer',
  );
});

it('bounds a rectangle to Stage, discards short or canceled drags and places a click', () => {
  const onDraw = vi.fn();
  const { container } = render(
    <StudioShapeDrawing
      shape="rectangle"
      onKeyboardBounds={vi.fn()}
      onDraw={onDraw}
      onCancel={vi.fn()}
    />,
    { wrapper: ReactFlowProvider },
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
  expect(onDraw).toHaveBeenCalledExactlyOnceWith(
    { xPx: 365, yPx: 270, widthPx: 35, heightPx: 50 },
    'pointer',
  );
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

  fireEvent.pointerDown(surface, {
    pointerId: 4,
    isPrimary: true,
    button: 0,
    clientX: 220,
    clientY: 120,
  });
  fireEvent.pointerMove(surface, { pointerId: 4, clientX: 300, clientY: 180 });
  fireEvent.pointerUp(surface, { pointerId: 4, clientX: 220, clientY: 120 });
  expect(onDraw).toHaveBeenCalledTimes(1);

  fireEvent.pointerDown(surface, {
    pointerId: 5,
    isPrimary: true,
    button: 0,
    clientX: 220,
    clientY: 120,
  });
  fireEvent.pointerUp(surface, { pointerId: 5, clientX: 220, clientY: 120 });
  expect(onDraw).toHaveBeenCalledTimes(2);
  expect(onDraw).toHaveBeenLastCalledWith(
    { xPx: 120, yPx: 70, widthPx: 160, heightPx: 32 },
    'pointer',
  );
});

it('places a shape by keyboard and restores the tool focus when canceled', () => {
  const onDraw = vi.fn();
  function Example() {
    const [active, setActive] = useState(false);
    const [bounds, setBounds] = useState<StudioStageBounds>();
    return (
      <>
        <button onClick={() => setActive(true)}>Draw a shape</button>
        {active && (
          <StudioShapeDrawing
            shape="circle"
            keyboardBounds={bounds}
            onKeyboardBounds={setBounds}
            onDraw={onDraw}
            onCancel={() => setActive(false)}
          />
        )}
      </>
    );
  }
  render(<Example />, { wrapper: ReactFlowProvider });
  const tool = screen.getByRole('button', { name: 'Draw a shape' });
  tool.focus();
  fireEvent.click(tool);
  const surface = screen.getByRole('group', { name: 'Draw circle on Stage' });
  drawingBounds(surface);
  expect(surface).toHaveFocus();
  fireEvent.keyDown(surface, { key: 'ArrowRight' });
  fireEvent.keyDown(surface, { key: 'ArrowDown', shiftKey: true });
  fireEvent.keyDown(surface, { key: 'Enter' });
  expect(onDraw).toHaveBeenCalledExactlyOnceWith(
    { xPx: 180, yPx: 132, widthPx: 64, heightPx: 64 },
    'keyboard',
  );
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
  return { sprite, onSaveSpritePhysics: vi.fn(), onUpdateBody: vi.fn(), onUpdateSettings: vi.fn() };
}

it('enables physics on a supported shape and commits only valid material and world input', async () => {
  const props = inspectorProps();
  const world = { id: 'world', pixelsPerMetre: 100, gravityMps2: 9.81 };
  const { rerender } = render(<StudioPhysicsInspector {...props} shape="circle" />);
  expect(screen.getByText('Dynamic circle')).toBeVisible();
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Enable physics' }));
  });
  expect(props.onSaveSpritePhysics).toHaveBeenCalledExactlyOnceWith({
    kind: 'enable',
    expected: props.sprite,
    shape: 'circle',
    pixelsPerMetre: 100,
    bodyId: expect.any(String),
  });
  rerender(
    <StudioPhysicsInspector
      {...props}
      shape="circle"
      sprite={{ ...props.sprite, bodyId: circle.id }}
      body={circle}
      settings={world}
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
  await act(async () => {
    fireEvent.keyDown(mass, { key: 'Enter' });
    fireEvent.blur(mass);
  });
  expect(props.onUpdateBody).toHaveBeenCalledExactlyOnceWith(circle, { massKg: 1.8 });
  const gravity = screen.getByRole('spinbutton', { name: 'Gravity (m/s²)' });
  fireEvent.change(gravity, { target: { value: '12' } });
  await act(async () => {
    fireEvent.blur(gravity);
  });
  expect(props.onUpdateSettings).toHaveBeenCalledExactlyOnceWith(world, { gravityMps2: 12 });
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
      live={{ id: floor.id, pose: floor.pose, velocity: { xMps: 0, yMps: 0, angularRadps: 0 } }}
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

it('edits an image collider, selects the moving platform preset and validates collision bits', async () => {
  const props = inspectorProps();
  const world = { id: 'world', pixelsPerMetre: 100, gravityMps2: 9.81 };
  const onToggleCollider = vi.fn();
  const platform: StudioKinematicBody = {
    id: 'moving-platform',
    type: 'kinematic',
    pose: circle.pose,
    velocity: { xMps: 1, yMps: 0, angularRadps: 0 },
    collider: { id: 'image-collider', kind: 'rectangle', widthM: 0.6, heightM: 0.3 },
    restitution: 0,
    friction: 0.3,
  };
  const { rerender } = render(<StudioPhysicsInspector {...props} shape="image" />);
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Enable physics' }));
  });
  expect(props.onSaveSpritePhysics).toHaveBeenCalledExactlyOnceWith({
    kind: 'enable',
    expected: props.sprite,
    shape: 'image',
    pixelsPerMetre: 100,
    bodyId: expect.any(String),
  });
  rerender(
    <StudioPhysicsInspector
      {...props}
      shape="image"
      sprite={{ ...props.sprite, bodyId: platform.id }}
      body={platform}
      settings={world}
      showCollider
      onToggleCollider={onToggleCollider}
    />,
  );
  expect(screen.getByRole('combobox', { name: 'Body type' })).toHaveValue('kinematic');
  expect(screen.queryByRole('spinbutton', { name: 'Mass (kg)' })).not.toBeInTheDocument();
  expect(screen.getByRole('spinbutton', { name: 'Initial X velocity (m/s)' })).toHaveValue(1);
  const show = screen.getByRole('checkbox', { name: 'Show collider' });
  expect(show).toBeChecked();
  fireEvent.click(show);
  expect(onToggleCollider).toHaveBeenCalledOnce();

  await act(async () => {
    fireEvent.change(screen.getByRole('combobox', { name: 'Collider shape' }), {
      target: { value: 'circle' },
    });
  });
  expect(props.onUpdateBody).toHaveBeenLastCalledWith(platform, {
    collider: { kind: 'circle' },
  });
  await act(async () => {
    fireEvent.change(screen.getByRole('combobox', { name: 'Physics preset' }), {
      target: { value: 'Moving platform' },
    });
  });
  expect(props.onUpdateBody).toHaveBeenLastCalledWith(
    platform,
    expect.objectContaining({ type: 'kinematic', velocity: { xMps: 1, yMps: 0, angularRadps: 0 } }),
  );
  fireEvent.click(screen.getByText('Collision settings', { exact: true }));
  const category = screen.getByRole('spinbutton', { name: 'Category bits' });
  expect(category).toHaveValue(1);
  fireEvent.change(category, { target: { value: '1.5' } });
  fireEvent.keyDown(category, { key: 'Enter' });
  expect(screen.getByRole('alert')).toHaveTextContent('Enter a whole number');
  expect(props.onUpdateBody).toHaveBeenCalledTimes(2);
  fireEvent.change(category, { target: { value: '4' } });
  await act(async () => {
    fireEvent.keyDown(category, { key: 'Enter' });
  });
  expect(props.onUpdateBody).toHaveBeenLastCalledWith(platform, {
    collision: { categoryBits: 4 },
  });
  await act(async () => {
    fireEvent.click(screen.getByRole('checkbox', { name: 'Sensor' }));
  });
  expect(props.onUpdateBody).toHaveBeenLastCalledWith(platform, { collision: { sensor: true } });
  const threshold = screen.getByRole('spinbutton', { name: 'Impact threshold (N·s)' });
  expect(threshold).toHaveValue(0.1);
  fireEvent.change(threshold, { target: { value: '2' } });
  await act(async () => {
    fireEvent.keyDown(threshold, { key: 'Enter' });
  });
  expect(props.onUpdateSettings).toHaveBeenCalledExactlyOnceWith(world, { impactThresholdNs: 2 });
});

it('sends one validated impulse or force per submit while saved authoring is disabled', () => {
  const props = inspectorProps();
  const onPhysicsCommand = vi.fn();
  render(
    <StudioPhysicsInspector
      {...props}
      sprite={{ ...props.sprite, bodyId: circle.id }}
      body={circle}
      live={{ id: circle.id, pose: circle.pose, velocity: circle.velocity }}
      disabled
      onPhysicsCommand={onPhysicsCommand}
    />,
  );
  expect(screen.getByRole('combobox', { name: 'Body type' })).toBeDisabled();
  const impulse = screen.getByRole('spinbutton', { name: 'Impulse Y (N·s)' });
  fireEvent.change(impulse, { target: { value: '1.25' } });
  expect(onPhysicsCommand).not.toHaveBeenCalled();
  fireEvent.submit(screen.getByRole('form', { name: 'Live physics command' }));
  expect(onPhysicsCommand).toHaveBeenCalledExactlyOnceWith({
    kind: 'impulse',
    bodyId: circle.id,
    x: 0,
    y: 1.25,
  });

  fireEvent.change(screen.getByRole('combobox', { name: 'Live command' }), {
    target: { value: 'force' },
  });
  const force = screen.getByRole('spinbutton', { name: 'Force X (N)' });
  expect(force).toHaveAccessibleDescription('Force applies for one physics step.');
  fireEvent.change(force, { target: { value: '100001' } });
  fireEvent.click(screen.getByRole('button', { name: 'Apply force' }));
  expect(screen.getByRole('alert')).toHaveTextContent('from -100000 to 100000');
  expect(onPhysicsCommand).toHaveBeenCalledTimes(1);
  fireEvent.change(force, { target: { value: '-30' } });
  fireEvent.click(screen.getByRole('button', { name: 'Apply force' }));
  expect(onPhysicsCommand).toHaveBeenCalledTimes(2);
  expect(onPhysicsCommand).toHaveBeenLastCalledWith({
    kind: 'force',
    bodyId: circle.id,
    x: -30,
    y: 0,
  });
});

it('offers a kinematic velocity command and preserves angular velocity when blank', () => {
  const props = inspectorProps();
  const onPhysicsCommand = vi.fn();
  const { massKg, linearDamping, angularDamping, ...shared } = circle;
  const velocity = { xMps: 1, yMps: 2, angularRadps: 3 };
  const platform: StudioKinematicBody = { ...shared, type: 'kinematic', velocity };
  render(
    <StudioPhysicsInspector
      {...props}
      sprite={{ ...props.sprite, bodyId: platform.id }}
      body={platform}
      live={{ id: platform.id, pose: platform.pose, velocity }}
      disabled
      onPhysicsCommand={onPhysicsCommand}
    />,
  );
  expect(screen.queryByRole('button', { name: 'Apply impulse' })).not.toBeInTheDocument();
  expect(screen.getByRole('spinbutton', { name: 'Velocity X (m/s)' })).toHaveValue(1);
  const y = screen.getByRole('spinbutton', { name: 'Velocity Y (m/s)' });
  fireEvent.change(y, { target: { value: '-4' } });
  fireEvent.click(screen.getByRole('button', { name: 'Set velocity' }));
  expect(onPhysicsCommand).toHaveBeenCalledExactlyOnceWith({
    kind: 'velocity',
    bodyId: platform.id,
    x: 1,
    y: -4,
  });
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Angular velocity (rad/s)' }), {
    target: { value: '0' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Set velocity' }));
  expect(onPhysicsCommand).toHaveBeenLastCalledWith({
    kind: 'velocity',
    bodyId: platform.id,
    x: 1,
    y: -4,
    angularRadps: 0,
  });
});

it('offers live body membership and hides vector commands until the body is present', () => {
  const props = inspectorProps();
  const onPhysicsCommand = vi.fn();
  const linked = {
    ...props,
    sprite: { ...props.sprite, bodyId: circle.id },
    body: circle,
    disabled: true,
    onPhysicsCommand,
  };
  const { rerender } = render(<StudioPhysicsInspector {...linked} running />);
  expect(screen.queryByRole('form', { name: 'Live physics command' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Hold force' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Add body' }));
  expect(onPhysicsCommand).toHaveBeenLastCalledWith({ kind: 'add', bodyId: circle.id });

  const live = { id: circle.id, pose: circle.pose, velocity: circle.velocity };
  rerender(<StudioPhysicsInspector {...linked} live={live} />);
  expect(screen.getByRole('form', { name: 'Live physics command' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Hold force' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Remove body' }));
  expect(onPhysicsCommand).toHaveBeenLastCalledWith({ kind: 'remove', bodyId: circle.id });
});

it('starts one validated held force on pointer down and releases the same token on cancel', () => {
  const props = inspectorProps();
  const onPhysicsCommand = vi.fn();
  const live = { id: circle.id, pose: circle.pose, velocity: circle.velocity };
  render(
    <StudioPhysicsInspector
      {...props}
      sprite={{ ...props.sprite, bodyId: circle.id }}
      body={circle}
      live={live}
      running
      onPhysicsCommand={onPhysicsCommand}
    />,
  );
  const hold = screen.getByRole('button', { name: 'Hold force' });
  const x = screen.getByRole('spinbutton', { name: 'Held force X (N)' });
  fireEvent.change(x, { target: { value: '100001' } });
  fireEvent.pointerDown(hold, { pointerId: 7, isPrimary: true, button: 0 });
  expect(screen.getByRole('alert')).toHaveTextContent('from -100000 to 100000');
  expect(onPhysicsCommand).not.toHaveBeenCalled();
  fireEvent.change(x, { target: { value: '-50' } });
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Held force Y (N)' }), {
    target: { value: '25' },
  });
  fireEvent.pointerDown(hold, { pointerId: 8, isPrimary: true, button: 0 });
  const start = onPhysicsCommand.mock.calls[0][0];
  expect(start).toMatchObject({ kind: 'force-start', bodyId: circle.id, x: -50, y: 25 });
  expect(start.forceId).toMatch(/^[a-f\d-]{36}$/);
  expect(hold).toHaveAttribute('aria-pressed', 'true');
  fireEvent.pointerDown(hold, { pointerId: 9, isPrimary: false, button: 0 });
  fireEvent.pointerUp(window, { pointerId: 9 });
  expect(onPhysicsCommand).toHaveBeenCalledTimes(1);
  fireEvent.pointerCancel(window, { pointerId: 8 });
  fireEvent.lostPointerCapture(hold, { pointerId: 8 });
  expect(onPhysicsCommand).toHaveBeenCalledTimes(2);
  expect(onPhysicsCommand).toHaveBeenLastCalledWith({
    kind: 'force-stop',
    bodyId: circle.id,
    forceId: start.forceId,
  });
  expect(hold).toHaveAttribute('aria-pressed', 'false');

  fireEvent.pointerDown(hold, { pointerId: 10, isPrimary: true, button: 0 });
  const next = onPhysicsCommand.mock.calls[2][0];
  expect(next.forceId).not.toBe(start.forceId);
  fireEvent.pointerUp(window, { pointerId: 10 });
  expect(onPhysicsCommand).toHaveBeenCalledTimes(4);
  expect(onPhysicsCommand).toHaveBeenLastCalledWith({
    kind: 'force-stop',
    bodyId: circle.id,
    forceId: next.forceId,
  });

  fireEvent.pointerDown(hold, { pointerId: 11, isPrimary: true, button: 0 });
  const captured = onPhysicsCommand.mock.calls[4][0];
  fireEvent.lostPointerCapture(hold, { pointerId: 11 });
  expect(onPhysicsCommand).toHaveBeenCalledTimes(6);
  expect(onPhysicsCommand).toHaveBeenLastCalledWith({
    kind: 'force-stop',
    bodyId: circle.id,
    forceId: captured.forceId,
  });
});

it('releases a keyboard hold on key up, loss of focus and unmount using the original sender', () => {
  const props = inspectorProps();
  const oldRun = vi.fn();
  const newRun = vi.fn();
  const live = { id: circle.id, pose: circle.pose, velocity: circle.velocity };
  const linked = {
    ...props,
    sprite: { ...props.sprite, bodyId: circle.id },
    body: circle,
    live,
    disabled: true,
  };
  const { rerender, unmount } = render(
    <StudioPhysicsInspector {...linked} running onPhysicsCommand={oldRun} />,
  );
  const hold = screen.getByRole('button', { name: 'Hold force' });
  fireEvent.keyDown(hold, { key: ' ' });
  fireEvent.keyDown(hold, { key: ' ', repeat: true });
  fireEvent.keyUp(hold, { key: 'Enter' });
  expect(oldRun).toHaveBeenCalledTimes(1);
  const first = oldRun.mock.calls[0][0];
  fireEvent.keyUp(hold, { key: ' ' });
  expect(oldRun).toHaveBeenLastCalledWith({
    kind: 'force-stop',
    bodyId: circle.id,
    forceId: first.forceId,
  });

  fireEvent.keyDown(hold, { key: 'Enter' });
  const second = oldRun.mock.calls[2][0];
  fireEvent.blur(window);
  expect(oldRun).toHaveBeenLastCalledWith({
    kind: 'force-stop',
    bodyId: circle.id,
    forceId: second.forceId,
  });

  fireEvent.keyDown(hold, { key: ' ' });
  const third = oldRun.mock.calls[4][0];
  rerender(<StudioPhysicsInspector {...linked} running onPhysicsCommand={newRun} />);
  expect(hold).toHaveAttribute('aria-pressed', 'true');
  expect(oldRun).toHaveBeenCalledTimes(5);
  rerender(<StudioPhysicsInspector {...linked} onPhysicsCommand={newRun} />);
  expect(oldRun).toHaveBeenLastCalledWith({
    kind: 'force-stop',
    bodyId: circle.id,
    forceId: third.forceId,
  });
  expect(newRun).not.toHaveBeenCalled();
  expect(hold).not.toBeInTheDocument();

  rerender(<StudioPhysicsInspector {...linked} running onPhysicsCommand={newRun} />);
  const resumed = screen.getByRole('button', { name: 'Hold force' });
  fireEvent.keyDown(resumed, { key: 'Enter' });
  const fourth = newRun.mock.calls[0][0];
  unmount();
  expect(newRun).toHaveBeenCalledTimes(2);
  expect(newRun).toHaveBeenLastCalledWith({
    kind: 'force-stop',
    bodyId: circle.id,
    forceId: fourth.forceId,
  });
});
