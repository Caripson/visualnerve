import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { newNode } from '../src/model/types';
import {
  StudioSpriteInspector,
  type StudioSpriteInspectorProps,
} from '../src/studio/StudioSpriteInspector';
import type { CastMember, SpriteInstance } from '../src/studio/document';

const geometry = ['X (px)', 'Y (px)', 'Width (px)', 'Height (px)', 'Rotation (rad)'];
const numberField = (name: string) => screen.getByRole('spinbutton', { name });
const nameField = () => screen.getByRole('textbox', { name: 'Sprite name' });
const lockField = () => screen.getByRole('checkbox', { name: 'Lock geometry' });

function fixture() {
  const member: CastMember = {
    id: 'preview-card',
    name: 'Intake Cast member',
    content: { kind: 'chartNode' },
  };
  const node = newNode('diagram', { title: 'Shared intake node', status: 'done' });
  const sprite: SpriteInstance = {
    id: 'sprite-intake',
    castId: member.id,
    nodeId: node.id,
    name: 'Intake close-up',
    transform: { xPx: 40, yPx: -25, widthPx: 180, heightPx: 95, rotationRad: 0.125 },
    opacity: 0.75,
  };
  return {
    member,
    node,
    sprite,
    onUpdate: vi.fn(),
    onRevealNode: vi.fn(),
    onAddToScore: vi.fn(),
  };
}

it('shows rendered values and sources independently of the authored Sprite fields and Score span', () => {
  const props = fixture();
  const renderedProperties: NonNullable<StudioSpriteInspectorProps['renderedProperties']> = {
    transform: { ...props.sprite.transform, xPx: -10.125, yPx: 15.5, rotationRad: -0.5 },
    scale: 1.5,
    color: '#236fa8',
    colorFallback: 'theme',
    opacity: 0.425,
    sources: {
      position: { kind: 'physics', id: 'physics-body' },
      rotation: { kind: 'physics', id: 'physics-body' },
      scale: { kind: 'animation', id: 'scale-track' },
      color: { kind: 'static' },
      opacity: { kind: 'behavior', id: 'button-binding' },
    },
  };
  const { rerender } = render(
    <StudioSpriteInspector {...props} renderedProperties={renderedProperties} />,
  );
  const table = within(screen.getByRole('table', { name: 'Rendered properties' }));
  const rows = [
    { name: 'Position', value: 'X -10.125 px Y 15.5 px', source: 'Physics', id: 'physics-body' },
    { name: 'Rotation', value: '-0.5 rad', source: 'Physics', id: 'physics-body' },
    { name: 'Scale', value: '1.5×', source: 'Animation', id: 'scale-track' },
    { name: 'Fill or tint', value: '#236fa8', source: 'Static' },
    { name: 'Opacity', value: '42.5%', source: 'Behavior', id: 'button-binding' },
  ];
  for (const { name, value, source, id } of rows) {
    const row = table.getByRole('rowheader', { name }).closest('tr');
    const [valueCell, sourceCell] = within(row!).getAllByRole('cell');
    expect(valueCell).toHaveTextContent(value);
    expect(sourceCell).toHaveTextContent(source);
    if (id) expect(sourceCell).toHaveAttribute('title', id);
    else expect(sourceCell).not.toHaveAttribute('title');
  }
  expect(numberField('X (px)')).toHaveValue(40);
  expect(numberField('Opacity')).toHaveValue(0.75);
  expect(props.onUpdate).not.toHaveBeenCalled();

  rerender(
    <StudioSpriteInspector
      {...props}
      renderedProperties={{ ...renderedProperties, color: undefined }}
    />,
  );
  expect(table.getByRole('cell', { name: 'Theme default' })).toBeVisible();
  rerender(
    <StudioSpriteInspector
      {...props}
      renderedProperties={{ ...renderedProperties, color: undefined, colorFallback: 'original' }}
    />,
  );
  expect(table.getByRole('cell', { name: 'Original' })).toBeVisible();
  rerender(<StudioSpriteInspector {...props} renderedProperties={null} />);
  const inactive = within(screen.getByRole('region', { name: 'Rendered properties' }));
  expect(inactive.getByText('Inactive on Stage', { exact: true })).toBeVisible();
  expect(inactive.queryByRole('table')).toBeNull();
  expect(numberField('Opacity')).toHaveValue(0.75);
});

it('shows shared Chart details and the selected sprite’s read-only saved Behaviors', () => {
  const props = fixture();
  render(
    <StudioSpriteInspector
      {...props}
      instances={[
        {
          id: 'intake-label',
          spriteId: props.sprite.id,
          definitionId: 'label-node',
          enabled: true,
          parameters: { label: 'Ready for review', visible: false },
        },
        {
          id: 'other-label',
          spriteId: 'other-sprite',
          definitionId: 'label-node',
          enabled: false,
          parameters: { label: 'Other sprite value' },
        },
      ]}
      definitions={[{ id: 'label-node', name: 'Label node', version: 1, source: '' }]}
    />,
  );
  const panel = within(screen.getByRole('complementary', { name: 'Sprite Inspector' }));
  expect(panel.getByRole('heading', { name: 'Shared Chart model' })).toBeVisible();
  expect(panel.getByText('Shared intake node')).toBeVisible();
  expect(panel.getByText('Done')).toBeVisible();
  expect(panel.getByText('Intake Cast member')).toBeVisible();
  expect(panel.getByRole('heading', { name: 'Saved Behaviors' })).toBeVisible();
  expect(panel.getByText('Label node')).toBeVisible();
  expect(panel.getByText('Enabled')).toBeVisible();
  expect(panel.getByText('Ready for review')).toBeVisible();
  expect(panel.getByText('false')).toBeVisible();
  expect(panel.queryByText('Other sprite value')).toBeNull();
  fireEvent.click(panel.getByRole('button', { name: 'Locate node' }));
  fireEvent.click(panel.getByRole('button', { name: 'Add to Score' }));
  expect(props.onRevealNode).toHaveBeenCalledExactlyOnceWith(props.node.id);
  expect(props.onAddToScore).toHaveBeenCalledOnce();
  expect(props.onUpdate).not.toHaveBeenCalled();
});

it('commits typed geometry once with the complete current transform', () => {
  const props = fixture();
  const { rerender } = render(<StudioSpriteInspector {...props} />);
  const x = numberField('X (px)');
  fireEvent.change(x, { target: { value: '-14.25' } });
  expect(props.onUpdate).not.toHaveBeenCalled();
  const transform = { ...props.sprite.transform, yPx: -33 };
  rerender(<StudioSpriteInspector {...props} sprite={{ ...props.sprite, transform }} />);
  fireEvent.keyDown(x, { key: 'Enter' });
  fireEvent.blur(x);
  expect(props.onUpdate).toHaveBeenCalledExactlyOnceWith({
    transform: { ...transform, xPx: -14.25 },
  });
  const width = numberField('Width (px)');
  fireEvent.change(width, { target: { value: '207.75' } });
  fireEvent.blur(width);
  expect(props.onUpdate).toHaveBeenLastCalledWith({ transform: { ...transform, widthPx: 207.75 } });
  expect(props.onUpdate).toHaveBeenCalledTimes(2);
});

it('does not publish blank text or invalid numeric drafts and restores values on Escape', () => {
  const props = fixture();
  render(<StudioSpriteInspector {...props} />);
  const name = nameField();
  fireEvent.change(name, { target: { value: '   ' } });
  fireEvent.blur(name);
  expect(name).toHaveAttribute('aria-invalid', 'true');
  const width = numberField('Width (px)');
  fireEvent.change(width, { target: { value: '0' } });
  fireEvent.keyDown(width, { key: 'Enter' });
  expect(width).toHaveAccessibleDescription('Enter a size greater than zero.');
  const opacity = numberField('Opacity');
  fireEvent.change(opacity, { target: { value: '1.2' } });
  fireEvent.blur(opacity);
  expect(opacity).toHaveAttribute('aria-invalid', 'true');
  expect(props.onUpdate).not.toHaveBeenCalled();
  fireEvent.keyDown(width, { key: 'Escape' });
  fireEvent.blur(width);
  expect(width).toHaveValue(props.sprite.transform.widthPx);
  expect(width).not.toHaveAttribute('aria-invalid');
  expect(props.onUpdate).not.toHaveBeenCalled();
});

it('locks only geometry and still permits name, opacity and Score actions', () => {
  const props = fixture();
  const { rerender } = render(<StudioSpriteInspector {...props} />);
  fireEvent.click(lockField());
  expect(props.onUpdate).toHaveBeenLastCalledWith({ locked: true });
  rerender(<StudioSpriteInspector {...props} sprite={{ ...props.sprite, locked: true }} />);
  expect(lockField()).toBeChecked();
  for (const label of geometry) expect(numberField(label)).toBeDisabled();
  const name = nameField();
  expect(name).toBeEnabled();
  fireEvent.change(name, { target: { value: 'A new label' } });
  fireEvent.blur(name);
  expect(props.onUpdate).toHaveBeenLastCalledWith({ name: 'A new label' });
  const opacity = numberField('Opacity');
  expect(opacity).toBeEnabled();
  fireEvent.change(opacity, { target: { value: '0' } });
  fireEvent.keyDown(opacity, { key: 'Enter' });
  expect(props.onUpdate).toHaveBeenLastCalledWith({ opacity: 0 });
  expect(screen.getByRole('button', { name: 'Add to Score' })).toBeEnabled();
  fireEvent.click(lockField());
  expect(props.onUpdate).toHaveBeenLastCalledWith({ locked: false });
});

it('uses the new sprite values on selection change and omits unavailable actions', () => {
  const props = fixture();
  const { rerender } = render(<StudioSpriteInspector {...props} />);
  fireEvent.change(nameField(), { target: { value: 'Uncommitted label' } });
  rerender(
    <StudioSpriteInspector
      {...props}
      sprite={{ ...props.sprite, id: 'other-sprite', nodeId: undefined, name: 'Other label' }}
      node={undefined}
      onAddToScore={undefined}
    />,
  );
  expect(nameField()).toHaveValue('Other label');
  expect(screen.queryByRole('button', { name: 'Locate node' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Add to Score' })).toBeNull();
  expect(screen.getByText('No saved Behaviors.')).toBeVisible();
  expect(props.onUpdate).not.toHaveBeenCalled();
});
