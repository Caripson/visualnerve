import {
  useCallback,
  useState,
  type CSSProperties,
  type HTMLAttributes,
  type ReactNode,
} from 'react';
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

export function StageFieldPreview({
  id,
  fields,
  styled,
  style,
  children,
}: {
  id: string;
  fields: NonNullable<StageFields>;
  styled: boolean;
  style: CSSProperties;
  children: ReactNode;
}) {
  const scroll = fields.editor?.scrolling;
  const { scrollTops } = fields;
  const paused = fields.editor ? undefined : fields.values.get(id);
  const pausedTop = paused?.scrollMeasured ? paused.scrollTop : undefined;
  const register = useCallback(
    (element: HTMLDivElement | null) => {
      if (!element) return;
      element.scrollTop = pausedTop ?? scrollTops.get(id) ?? 0;
      const stop = scroll?.register(id, element);
      return () => {
        stop?.();
        if (element.clientHeight) scrollTops.set(id, element.scrollTop);
      };
    },
    [scroll, scrollTops, id, pausedTop],
  );
  return (
    <div
      className="studio-stage-shape studio-stage-field studio-stage-text-content"
      data-styled={styled || undefined}
      data-stage-field-preview={id}
      tabIndex={-1}
      style={style}
      ref={register}
    >
      {children}
    </div>
  );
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
      if (
        !editor.clipboardEnabled ||
        (event.clipboardData && editor.copy(event.currentTarget, event.clipboardData))
      )
        event.preventDefault();
    },
    onPaste: (event) => {
      event.preventDefault();
      editor.paste(event.currentTarget, event.clipboardData);
    },
    onCut: (event) => {
      event.preventDefault();
      if (editor.clipboardEnabled) editor.copy(event.currentTarget, event.clipboardData, true);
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
  const [rich, setRich] = useState(styled);
  if (styled && !rich) setRich(true);
  return rich ? (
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
