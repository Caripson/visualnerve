import { useCallback, type CSSProperties, type HTMLAttributes } from 'react';
import type { SpriteInstance, StudioProjectV1 } from './document';
import type { StudioSpriteKeyframeProjection } from './keyframes';
import type { StageFieldEditor, StageFields } from './stage-fields';
import type { StageFieldElement } from './stage-field-dom';

/** Match native Tab entry and exit to Score order without changing the painted layers. */
export function orderStageFields(
  project: StudioProjectV1,
  animation: ReadonlyMap<string, StudioSpriteKeyframeProjection> | undefined,
  fields: StageFields,
) {
  if (!fields?.editor || fields.values.size < 2 || !animation?.size) return;
  const channels = new Map(project.channels.map(({ id }, index) => [id, index]));
  const ranks = new Map<string, number>();
  for (const { id, channelId, spriteId } of project.spans) {
    if (animation.get(spriteId)?.spanId !== id || !fields.values.has(spriteId)) continue;
    ranks.set(spriteId, channels.get(channelId) ?? Infinity);
  }
  const ordered = project.sprites
    .filter(({ id }) => fields.values.has(id))
    .sort((a, b) => (ranks.get(a.id) ?? Infinity) - (ranks.get(b.id) ?? Infinity));
  let index = 0;
  const sprites = project.sprites.map((sprite) =>
    fields.values.has(sprite.id) ? ordered[index++] : sprite,
  );
  if (sprites.every((sprite, i) => sprite === project.sprites[i])) return;
  return { sprites, layers: new Map(project.sprites.map(({ id }, i) => [id, i])) };
}

export function StudioStageField({
  sprite,
  styled,
  autoTab,
  editor,
  disabled,
  style,
}: {
  sprite: SpriteInstance;
  styled: boolean;
  autoTab: boolean;
  editor: StageFieldEditor;
  disabled: boolean;
  style: CSSProperties;
}) {
  const register = useCallback(
    (field: StageFieldElement | null) => {
      if (!field) return;
      const unregister = editor.register(sprite.id, field);
      const host: HTMLElement = field;
      const rich = !(host instanceof HTMLTextAreaElement);
      // Shortcuts such as Ctrl+B must not insert browser-owned markup. IME
      // composition temporarily owns its DOM until the final text is submitted.
      const preventEdit = (event: InputEvent) => {
        if (
          (rich && !event.isComposing) ||
          (!editor.clipboardEnabled &&
            (event.inputType === 'deleteByCut' || event.inputType?.startsWith('insertFromPaste')))
        )
          event.preventDefault();
      };
      host.addEventListener('beforeinput', preventEdit);
      return () => {
        host.removeEventListener('beforeinput', preventEdit);
        unregister();
      };
    },
    [editor, sprite.id],
  );
  const handlers: HTMLAttributes<StageFieldElement> = {
    onFocus: (event) => editor.selection(event.currentTarget, 'focus'),
    onSelect: (event) => editor.selection(event.currentTarget, 'select'),
    onBlur: (event) => editor.selection(event.currentTarget, 'blur'),
    onInput: (event) => editor.restore(event.currentTarget),
    onCompositionStart: (event) => editor.beginComposition(event.currentTarget),
    onCompositionEnd: (event) => editor.insert(event.currentTarget, event.data, 'composition'),
    onCopy: (event) => {
      if (!editor.clipboardEnabled) event.preventDefault();
    },
    onPaste: (event) => {
      event.preventDefault();
      if (editor.clipboardEnabled)
        editor.insert(event.currentTarget, event.clipboardData.getData('text/plain'), 'paste');
    },
    onCut: (event) => {
      event.preventDefault();
      if (editor.clipboardEnabled) editor.cut(event.currentTarget, event.clipboardData);
    },
    onDrop: (event) => event.preventDefault(),
  };
  const props = {
    ...handlers,
    ref: register,
    className: 'studio-stage-shape studio-stage-field nodrag nopan nowheel',
    style,
    'aria-label': sprite.name,
    'aria-description': autoTab ? undefined : 'Tab inserts a tab. Press Escape to leave the field.',
    'data-stage-text-field': sprite.id,
    'data-stage-key-target': disabled ? undefined : sprite.id,
    'data-auto-tab': autoTab,
    spellCheck: false,
  };
  // Keep the native editing host stable even if a run loses its last mark.
  // Passing defaultValue to a textarea resets the selection on Firefox.
  return styled ? (
    <div
      {...props}
      role="textbox"
      aria-multiline="true"
      aria-disabled={disabled}
      contentEditable={!disabled}
    />
  ) : (
    <textarea {...props} disabled={disabled} autoComplete="off" />
  );
}
