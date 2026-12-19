import { useCallback, type CSSProperties } from 'react';
import type { SpriteInstance, StudioProjectV1 } from './document';
import type { StudioSpriteKeyframeProjection } from './keyframes';
import type { StageFieldEditor, StageFields } from './stage-fields';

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
  autoTab,
  editor,
  disabled,
  style,
}: {
  sprite: SpriteInstance;
  autoTab: boolean;
  editor: StageFieldEditor;
  disabled: boolean;
  style: CSSProperties;
}) {
  const register = useCallback(
    (field: HTMLTextAreaElement | null) => {
      if (field) return editor.register(sprite.id, field);
    },
    [editor, sprite.id],
  );
  // The editor writes confirmed text via .value. Passing defaultValue here would
  // reset a live selection on each React render in Firefox.
  return (
    <textarea
      ref={register}
      className="studio-stage-shape studio-stage-field nodrag nopan nowheel"
      style={style}
      aria-label={sprite.name}
      aria-description={autoTab ? undefined : 'Tab inserts a tab. Press Escape to leave the field.'}
      data-stage-text-field={sprite.id}
      data-stage-key-target={disabled ? undefined : sprite.id}
      data-auto-tab={autoTab}
      disabled={disabled}
      autoComplete="off"
      spellCheck={false}
      onFocus={(event) => editor.selection(event.currentTarget, 'focus')}
      onSelect={(event) => editor.selection(event.currentTarget, 'select')}
      onBlur={(event) => editor.selection(event.currentTarget, 'blur')}
      onInput={(event) => editor.restore(event.currentTarget)}
      onCompositionStart={(event) => editor.beginComposition(event.currentTarget)}
      onCompositionEnd={(event) => editor.insert(event.currentTarget, event.data, 'composition')}
      onPaste={(event) => {
        event.preventDefault();
        editor.insert(event.currentTarget, event.clipboardData.getData('text/plain'), 'paste');
      }}
      onCut={(event) => {
        event.preventDefault();
        editor.cut(event.currentTarget, event.clipboardData);
      }}
      onDrop={(event) => event.preventDefault()}
    />
  );
}
