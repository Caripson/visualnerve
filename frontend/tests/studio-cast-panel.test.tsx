import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { StudioCastPanel, studioCastDragType } from '../src/studio/StudioCastPanel';
import { emptyStudioProject, type StudioAssetV1 } from '../src/studio/document';

const asset: StudioAssetV1 = {
  id: '00000000-0000-4000-8000-000000000001',
  formatVersion: 1,
  mime: 'image/png',
  encoding: 'base64',
  data: 'iVBORw0KGgo=',
  byteLength: 8,
  widthPx: 1,
  heightPx: 1,
  sha256: '0'.repeat(64),
};
const imageId = '00000000-0000-4000-8000-000000000002';
const shapeId = '00000000-0000-4000-8000-000000000003';

function panelProps() {
  const project = emptyStudioProject();
  project.assets = [asset];
  project.cast = [
    { id: imageId, name: 'Whiteboard', content: { kind: 'asset', assetId: asset.id } },
    { id: shapeId, name: 'Circle', content: { kind: 'shape', shape: 'ellipse' } },
  ];
  project.sprites = [1, 2].map((number) => ({
    id: `00000000-0000-4000-8000-00000000000${number + 3}`,
    castId: imageId,
    name: `Placed image ${number}`,
    transform: { xPx: 0, yPx: 0, widthPx: 10, heightPx: 10, rotationRad: 0 },
    opacity: 1,
  }));
  return {
    project,
    onSelect: vi.fn(),
    onImport: vi.fn(),
    onReplace: vi.fn(),
    onPlace: vi.fn(),
    busy: false,
  };
}

it('shows Cast member identity, media, use counts and independent keyboard-accessible actions', () => {
  const props = panelProps();
  const { rerender } = render(<StudioCastPanel {...props} />);
  const list = screen.getByRole('list', { name: 'Cast members' });
  const image = within(list).getByRole('button', { name: 'Whiteboard' });
  expect(image).toHaveAccessibleDescription('image/png · 2 uses');
  expect(image.querySelector('img')).toHaveAttribute('src', `data:image/png;base64,${asset.data}`);
  expect(within(list).getByRole('button', { name: 'Circle' })).toHaveAccessibleDescription(
    'Ellipse · 0 uses',
  );
  expect(screen.getByRole('button', { name: 'Place on Stage' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Replace' })).toBeDisabled();
  image.focus();
  expect(image).toHaveFocus();
  fireEvent.click(image);
  expect(props.onSelect).toHaveBeenCalledWith(imageId);
  rerender(<StudioCastPanel {...props} selectedCastId={imageId} />);
  expect(image).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(screen.getByRole('button', { name: 'Place on Stage' }));
  expect(props.onPlace).toHaveBeenCalledWith(imageId);
  expect(props.onImport).not.toHaveBeenCalled();
  expect(props.onReplace).not.toHaveBeenCalled();
});

it('imports file picker selections and preserves the replacement target when selection changes', () => {
  const props = panelProps();
  const { rerender } = render(<StudioCastPanel {...props} selectedCastId={imageId} />);
  const original = screen.getByLabelText<HTMLInputElement>('Import image to Cast');
  const replacement = screen.getByLabelText<HTMLInputElement>('Replacement Cast image');
  expect(original.accept).toContain('image/webp');
  const file = new File(['image'], 'whiteboard.webp', { type: 'image/webp' });
  fireEvent.change(original, { target: { files: [file] } });
  expect(props.onImport).toHaveBeenCalledExactlyOnceWith(file);
  fireEvent.click(screen.getByRole('button', { name: 'Replace' }));
  rerender(<StudioCastPanel {...props} selectedCastId={shapeId} />);
  expect(screen.getByRole('button', { name: 'Replace' })).toBeDisabled();
  fireEvent.change(replacement, { target: { files: [file] } });
  expect(props.onReplace).toHaveBeenCalledExactlyOnceWith(imageId, file);
});

it('reveals sprite references in compact Cast and keeps rename and deletion on the selected member', () => {
  const props = { ...panelProps(), compact: true, onRename: vi.fn(), onDelete: vi.fn() };
  const { rerender } = render(<StudioCastPanel {...props} selectedCastId={imageId} />);
  const cast = screen.getByRole('complementary', { name: 'Cast' });
  expect(cast).toHaveAttribute('data-compact', 'true');
  const remove = within(cast).getByRole('button', { name: 'Delete' });
  expect(remove).toBeDisabled();
  expect(remove).toHaveAccessibleDescription('Used by 2 sprites');
  fireEvent.click(within(cast).getByText('Used by 2 sprites'));
  const usages = within(cast).getByRole('list', { name: 'Sprites using this Cast member' });
  expect(
    within(usages)
      .getAllByRole('listitem')
      .map(({ textContent }) => textContent),
  ).toEqual(['Placed image 1', 'Placed image 2']);
  fireEvent.click(remove);
  expect(props.onDelete).not.toHaveBeenCalled();

  fireEvent.click(within(cast).getByRole('button', { name: 'Rename' }));
  const name = within(cast).getByRole('textbox', { name: 'Cast member name' });
  expect(name).toHaveFocus();
  expect(name).toHaveValue('Whiteboard');
  fireEvent.change(name, { target: { value: '  Checkout sketch  ' } });
  fireEvent.click(within(cast).getByRole('button', { name: 'Save name' }));
  expect(props.onRename).toHaveBeenCalledExactlyOnceWith(imageId, 'Checkout sketch');
  expect(within(cast).queryByRole('textbox', { name: 'Cast member name' })).not.toBeInTheDocument();

  rerender(<StudioCastPanel {...props} selectedCastId={shapeId} />);
  expect(remove).toBeEnabled();
  fireEvent.click(remove);
  expect(props.onDelete).toHaveBeenCalledExactlyOnceWith(shapeId);
});

it('captures file drops during import and emits Cast drags as copy operations', () => {
  const props = panelProps();
  const { rerender } = render(<StudioCastPanel {...props} selectedCastId={imageId} />);
  const panel = screen.getByRole('complementary', { name: 'Cast' });
  const imported = new File(['image'], 'whiteboard.png', { type: 'image/png' });
  const globalDrop = vi.fn();
  window.addEventListener('drop', globalDrop);
  try {
    const dataTransfer = { types: ['Files'], files: [imported], dropEffect: 'none' };
    fireEvent.dragEnter(panel, { dataTransfer });
    expect(panel).toHaveAttribute('data-dropping', 'true');
    fireEvent.dragOver(panel, { dataTransfer });
    expect(dataTransfer.dropEffect).toBe('copy');
    fireEvent.drop(panel, { dataTransfer: { ...dataTransfer, files: [imported, imported] } });
    expect(screen.getByRole('alert')).toHaveTextContent('Drop one image at a time.');
    expect(props.onImport).not.toHaveBeenCalled();
    fireEvent.drop(panel, { dataTransfer });
    expect(props.onImport).toHaveBeenCalledExactlyOnceWith(imported);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(panel).toHaveAttribute('data-dropping', 'false');
    const castDrag = { effectAllowed: 'none', setData: vi.fn() };
    fireEvent.dragStart(screen.getByRole('button', { name: 'Whiteboard' }), {
      dataTransfer: castDrag,
    });
    expect(castDrag.effectAllowed).toBe('copy');
    expect(castDrag.setData).toHaveBeenCalledExactlyOnceWith(studioCastDragType, imageId);
    rerender(<StudioCastPanel {...props} selectedCastId={imageId} busy />);
    expect(screen.getByRole('list', { name: 'Cast members' })).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('button', { name: 'Add image' })).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent('Updating Cast');
    fireEvent.drop(panel, { dataTransfer });
    expect(props.onImport).toHaveBeenCalledTimes(1);
    expect(globalDrop).not.toHaveBeenCalled();
  } finally {
    window.removeEventListener('drop', globalDrop);
  }
});
