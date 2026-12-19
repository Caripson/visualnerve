import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { newNode } from '../src/model/types';
import {
  StudioSpriteInspector,
  type StudioSpriteInspectorProps,
} from '../src/studio/StudioSpriteInspector';
import type { CastMember, SpriteInstance } from '../src/studio/document';
import { projectStudioSpriteProperties } from '../src/studio/sprite-properties';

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

it('edits both pivot axes as one override and respects geometry locks', async () => {
  const props = fixture();
  const { rerender } = render(<StudioSpriteInspector {...props} />);
  const group = within(screen.getByRole('form', { name: 'Pivot' }));
  const preset = group.getByRole('button', { name: 'Bottom left' });
  fireEvent.click(preset);
  expect(numberField('Pivot X (%)')).toHaveValue(0);
  expect(numberField('Pivot Y (%)')).toHaveValue(100);
  fireEvent.change(numberField('Pivot X (%)'), { target: { value: '-25' } });
  fireEvent.click(group.getByRole('button', { name: 'Save pivot' }));
  expect(props.onUpdate).toHaveBeenCalledExactlyOnceWith('pivot', { x: -0.25, y: 1 }, null);
  props.sprite.pivot = { x: -0.25, y: 1 };
  rerender(<StudioSpriteInspector {...props} />);
  await group.findByText('Sprite override');
  fireEvent.click(group.getByRole('button', { name: 'Use default pivot' }));
  expect(props.onUpdate).toHaveBeenLastCalledWith('pivot', null, props.sprite.pivot);
  props.sprite.locked = true;
  rerender(<StudioSpriteInspector {...props} />);
  expect(preset).toBeDisabled();
  expect(numberField('Pivot X (%)')).toBeDisabled();
  expect(group.getByRole('button', { name: 'Use default pivot' })).toBeDisabled();
});

it('offers Matte on shapes and PNG artwork, independently of the geometry lock', () => {
  const props = fixture();
  const { rerender } = render(<StudioSpriteInspector {...props} />);
  const ink = () => screen.getByRole('combobox', { name: 'Ink' });
  expect(screen.queryByRole('option', { name: 'Matte' })).not.toBeInTheDocument();
  props.member.content = { kind: 'shape', shape: 'ellipse' };
  props.sprite.locked = true;
  rerender(<StudioSpriteInspector {...props} />);
  expect(ink()).toHaveValue('copy');
  fireEvent.change(ink(), { target: { value: 'matte' } });
  expect(props.onUpdate).toHaveBeenLastCalledWith('matte', true, false);
  props.member.content = { kind: 'asset', assetId: 'original' };
  rerender(<StudioSpriteInspector {...props} imageAsset={{ mime: 'image/jpeg' }} />);
  expect(screen.queryByRole('option', { name: 'Matte' })).not.toBeInTheDocument();
  props.sprite.matte = true;
  rerender(<StudioSpriteInspector {...props} imageAsset={{ mime: 'image/png' }} />);
  expect(ink()).toHaveValue('matte');
  expect(ink()).toHaveAccessibleDescription(/white and fully transparent/);
  fireEvent.change(ink(), { target: { value: 'copy' } });
  expect(props.onUpdate).toHaveBeenLastCalledWith('matte', false, true);
  rerender(<StudioSpriteInspector {...props} imageAsset={{ mime: 'image/png' }} disabled />);
  expect(ink()).toBeDisabled();
});

it('changes playback editing on a text sprite independently of its geometry lock', () => {
  const props = fixture();
  const { rerender } = render(<StudioSpriteInspector {...props} />);
  const editing = () => screen.getByRole('combobox', { name: 'Playback editing' });
  expect(screen.queryByLabelText('Playback editing')).not.toBeInTheDocument();
  props.member.content = { kind: 'text', text: 'Summary' };
  props.sprite.locked = true;
  rerender(<StudioSpriteInspector {...props} />);
  expect(lockField()).toBeChecked();
  expect(editing()).toBeEnabled();
  expect(editing()).toHaveDisplayValue('Use Cast (read-only)');
  fireEvent.change(editing(), { target: { value: 'editable' } });
  expect(props.onUpdate).toHaveBeenLastCalledWith('editable', true, null);
  props.sprite.editable = true;
  rerender(<StudioSpriteInspector {...props} />);
  expect(editing()).toHaveDisplayValue('Editable');
  fireEvent.change(editing(), { target: { value: 'readonly' } });
  expect(props.onUpdate).toHaveBeenLastCalledWith('editable', false, true);
  props.member.content.editable = true;
  props.sprite.editable = false;
  rerender(<StudioSpriteInspector {...props} />);
  expect(editing()).toHaveDisplayValue('Read-only');
  fireEvent.change(editing(), { target: { value: 'inherit' } });
  expect(props.onUpdate).toHaveBeenLastCalledWith('editable', null, false);
  delete props.sprite.editable;
  rerender(<StudioSpriteInspector {...props} disabled />);
  expect(editing()).toHaveDisplayValue('Use Cast (editable)');
  expect(editing()).toBeDisabled();
});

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

it('edits one sprite fill by keyboard and clears it back to Cast independently of its live driver', () => {
  const props = fixture();
  const member: CastMember = {
    ...props.member,
    content: { kind: 'shape', shape: 'rectangle', style: { fill: '#e8e4d7' } },
  };
  const renderedProperties = projectStudioSpriteProperties(props.sprite, member.content, {
    colorOverride: {
      spriteId: props.sprite.id,
      spanId: '',
      instanceId: 'live-color',
      color: '#287f69',
    },
  });
  const { rerender } = render(
    <StudioSpriteInspector {...props} member={member} renderedProperties={renderedProperties} />,
  );
  const fill = () => screen.getByRole('textbox', { name: 'Sprite fill' });
  const swatch = screen.getByLabelText('Choose sprite fill');
  const reset = screen.getByRole('button', { name: 'Use Cast color' });
  expect(fill()).toHaveValue('');
  expect(fill()).toHaveAttribute('placeholder', '#e8e4d7');
  expect(swatch).toHaveValue('#e8e4d7');
  expect(reset).toHaveAttribute('aria-disabled', 'true');
  expect(reset.textContent).toBe('');
  expect(reset.querySelector('svg[aria-hidden="true"]')).toBeVisible();

  fireEvent.change(fill(), { target: { value: '#abc' } });
  fireEvent.keyDown(fill(), { key: 'Enter' });
  expect(fill()).toHaveAccessibleDescription(/six-digit hexadecimal color/);
  expect(props.onUpdate).not.toHaveBeenCalled();
  fireEvent.change(fill(), { target: { value: ' #A21437 ' } });
  fireEvent.keyDown(fill(), { key: 'Enter' });
  fireEvent.blur(fill());
  expect(props.onUpdate).toHaveBeenCalledExactlyOnceWith('color', '#a21437', null);

  rerender(
    <StudioSpriteInspector
      {...props}
      member={member}
      renderedProperties={renderedProperties}
      sprite={{ ...props.sprite, color: '#a21437', locked: true }}
    />,
  );
  expect(fill()).toHaveValue('#a21437');
  expect(fill()).toBeEnabled();
  expect(swatch).toHaveValue('#a21437');
  const rendered = screen.getByRole('row', { name: 'Fill or tint #287f69 Behavior' });
  expect(within(rendered).getByRole('cell', { name: 'Behavior' })).toHaveAttribute(
    'title',
    'live-color',
  );

  reset.focus();
  fireEvent.click(reset);
  expect(props.onUpdate).toHaveBeenLastCalledWith('color', null, '#a21437');
  rerender(
    <StudioSpriteInspector {...props} member={member} renderedProperties={renderedProperties} />,
  );
  expect(fill()).toHaveValue('');
  expect(swatch).toHaveValue('#e8e4d7');
  expect(reset).toHaveFocus();
  fireEvent.click(reset);
  expect(props.onUpdate).toHaveBeenCalledTimes(2);
  expect(member.content).toMatchObject({ style: { fill: '#e8e4d7' } });
});

it.each(['asset', 'media'] as const)(
  'commits only the final native tint change for a %s sprite',
  (kind) => {
    const props = fixture();
    const member: CastMember = { ...props.member, content: { kind, assetId: 'original-asset' } };
    const { rerender } = render(<StudioSpriteInspector {...props} member={member} />);
    const tint = () => screen.getByRole('textbox', { name: 'Sprite tint' });
    const swatch = screen.getByLabelText('Choose sprite tint');
    expect(tint()).toHaveAttribute('placeholder', 'Original colors');
    fireEvent.input(swatch, { target: { value: '#103090' } });
    fireEvent.input(swatch, { target: { value: '#304090' } });
    expect(props.onUpdate).not.toHaveBeenCalled();
    fireEvent.change(swatch, { target: { value: '#304090' } });
    expect(props.onUpdate).toHaveBeenCalledExactlyOnceWith('color', '#304090', null);

    rerender(
      <StudioSpriteInspector
        {...props}
        member={member}
        disabled
        sprite={{ ...props.sprite, color: '#304090' }}
      />,
    );
    expect(tint()).toBeDisabled();
    expect(swatch).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Use Cast color' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
  },
);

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
  expect(panel.queryByRole('textbox', { name: /Sprite fill|Sprite tint/ })).toBeNull();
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

it('commits only the edited geometry field with its value from when the draft started', () => {
  const props = fixture();
  const { rerender } = render(<StudioSpriteInspector {...props} />);
  const x = numberField('X (px)');
  fireEvent.change(x, { target: { value: '-14.25' } });
  expect(props.onUpdate).not.toHaveBeenCalled();
  const transform = { ...props.sprite.transform, xPx: -33, yPx: -77 };
  rerender(<StudioSpriteInspector {...props} sprite={{ ...props.sprite, transform }} />);
  fireEvent.keyDown(x, { key: 'Enter' });
  fireEvent.blur(x);
  expect(props.onUpdate).toHaveBeenCalledExactlyOnceWith('xPx', -14.25, props.sprite.transform.xPx);
  const width = numberField('Width (px)');
  fireEvent.change(width, { target: { value: '207.75' } });
  fireEvent.blur(width);
  expect(props.onUpdate).toHaveBeenLastCalledWith('widthPx', 207.75, transform.widthPx);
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
  expect(props.onUpdate).toHaveBeenLastCalledWith('locked', true, false);
  rerender(<StudioSpriteInspector {...props} sprite={{ ...props.sprite, locked: true }} />);
  expect(lockField()).toBeChecked();
  for (const label of geometry) expect(numberField(label)).toBeDisabled();
  const name = nameField();
  expect(name).toBeEnabled();
  fireEvent.change(name, { target: { value: 'A new label' } });
  fireEvent.blur(name);
  expect(props.onUpdate).toHaveBeenLastCalledWith('name', 'A new label', props.sprite.name);
  const opacity = numberField('Opacity');
  expect(opacity).toBeEnabled();
  fireEvent.change(opacity, { target: { value: '0' } });
  fireEvent.keyDown(opacity, { key: 'Enter' });
  expect(props.onUpdate).toHaveBeenLastCalledWith('opacity', 0, props.sprite.opacity);
  expect(screen.getByRole('button', { name: 'Add to Score' })).toBeEnabled();
  fireEvent.click(lockField());
  expect(props.onUpdate).toHaveBeenLastCalledWith('locked', false, true);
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
