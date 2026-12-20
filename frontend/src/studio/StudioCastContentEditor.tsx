import { Bold, Italic, Link2, RemoveFormatting, Unlink } from 'lucide-react';
import { useLayoutEffect, useRef, useState, type ClipboardEvent } from 'react';
import { isStudioFieldText } from '../behaviors/language-contract';
import { StudioTextFiles } from './StudioTextFiles';
import { formattedSelection, type StudioTextFragment } from '../behaviors/text-fragment';
import { readStudioClipboard, writeStudioClipboard } from './text-transfer';
import {
  editTextRuns,
  editTextRunsForChange,
  isStudioLinkTarget,
  isStudioTextOffset,
  studioLinkNameLimit,
  studioTextRanges,
  studioTextRunLimit,
  styleTextRuns,
  type StudioRunAttributes,
  type StudioTextRun,
} from '../behaviors/text-runs';
import { Field } from '../components/Field';
import { stableJson } from '../history/codec';
import {
  studioCastStyleLimits,
  type CastContent,
  type CastMember,
  type Scene,
  type StudioMarker,
  type StudioTextStyle,
} from './document';
import { StudioStyledText } from './StudioStyledText';
import './cast-content-editor.css';

export type StudioEditableCastContent = Extract<CastContent, { kind: 'text' | 'shape' | 'button' }>;

export function isEditableStudioCastContent(
  content: CastContent,
): content is StudioEditableCastContent {
  return content.kind === 'text' || content.kind === 'shape' || content.kind === 'button';
}

interface StudioCastContentEditorProps {
  member: CastMember;
  playbackOverrides?: string;
  markers?: readonly StudioMarker[];
  scenes?: readonly Pick<Scene, 'id' | 'name'>[];
  onSave: (content: StudioEditableCastContent) => void | boolean | Promise<void | boolean>;
  onCancel?: () => void;
  disabled?: boolean;
  create?: boolean;
}

type Shape = Extract<StudioEditableCastContent, { kind: 'shape' }>;
const { minFontSizePx, maxFontSizePx, maxStrokeWidthPx } = studioCastStyleLimits;
type Draft =
  | ({
      kind: 'text';
      text: string;
      fontSize: string;
      runs?: readonly StudioTextRun[];
      editable?: boolean;
      autoTab?: boolean;
    } & Omit<StudioTextStyle, 'fontSizePx'>)
  | {
      kind: 'shape';
      shape: Shape['shape'];
      fill?: string;
      stroke?: string;
      strokeWidth: string;
    }
  | { kind: 'button'; text: string; markerId: string };

function draftFrom(content: StudioEditableCastContent): Draft {
  switch (content.kind) {
    case 'text': {
      const { fontSizePx, ...style } = content.style ?? {};
      return {
        kind: 'text',
        text: content.text,
        runs: content.runs,
        editable: content.editable,
        autoTab: content.autoTab,
        fontSize: String(fontSizePx ?? ''),
        ...style,
      };
    }
    case 'shape':
      return {
        kind: 'shape',
        shape: content.shape,
        fill: content.style?.fill,
        stroke: content.style?.stroke,
        strokeWidth: String(content.style?.strokeWidthPx ?? ''),
      };
    case 'button':
      return { kind: 'button', text: content.text, markerId: content.action?.markerId ?? '' };
  }
}

function pixels(value: string, label: string, min: number, max: number) {
  if (!value.trim()) return undefined;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max)
    throw new Error(`${label} must be between ${min} and ${max} px.`);
  return parsed;
}

function contentStyle<T extends object>(style: T): T | undefined {
  const entries = Object.entries(style).filter(([, value]) => value !== undefined);
  return entries.length ? (Object.fromEntries(entries) as T) : undefined;
}

function authoredContent(
  draft: Draft,
  markers: readonly StudioMarker[],
): StudioEditableCastContent {
  switch (draft.kind) {
    case 'text': {
      const { kind, text, fontSize, runs, editable, autoTab, ...appearance } = draft;
      const style = contentStyle({
        ...appearance,
        fontSizePx: pixels(fontSize, 'Font size', minFontSizePx, maxFontSizePx),
      });
      return {
        kind,
        text: editable !== undefined || runs ? text.replace(/\r\n?/g, '\n') : text,
        ...(runs && { runs }),
        ...(style ? { style } : {}),
        ...(editable !== undefined && { editable }),
        ...(editable && autoTab !== undefined && { autoTab }),
      };
    }
    case 'shape': {
      const { kind, shape, fill, stroke, strokeWidth } = draft;
      const style = contentStyle({
        fill,
        stroke,
        strokeWidthPx: pixels(strokeWidth, 'Stroke width', 0, maxStrokeWidthPx),
      });
      return { kind, shape, ...(style ? { style } : {}) };
    }
    case 'button':
      if (!draft.text.trim()) throw new Error('Enter a button label.');
      if (draft.markerId && !markers.some(({ id }) => id === draft.markerId))
        throw new Error('Choose a Score marker for the button.');
      return {
        kind: 'button',
        text: draft.text,
        ...(draft.markerId ? { action: { kind: 'goto', markerId: draft.markerId } } : {}),
      };
  }
}

function ContentColor({
  label,
  value,
  fallback,
  transparent,
  onChange,
}: {
  label: string;
  value?: string;
  fallback: string;
  transparent?: boolean;
  onChange: (value: string | undefined) => void;
}) {
  const mode = value === undefined ? 'inherit' : value === 'transparent' ? 'transparent' : 'solid';
  return (
    <div className="studio-cast-content-color">
      <Field title={label}>
        <select
          value={mode}
          onChange={(event) => {
            const next = event.currentTarget.value;
            onChange(
              next === 'inherit' ? undefined : next === 'transparent' ? 'transparent' : fallback,
            );
          }}
        >
          <option value="inherit">Theme default</option>
          <option value="solid">Solid color</option>
          {(transparent || mode === 'transparent') && (
            <option value="transparent">Transparent</option>
          )}
        </select>
      </Field>
      {mode === 'solid' && (
        <input
          type="color"
          aria-label={`${label} value`}
          value={value}
          onChange={(event) => onChange(event.currentTarget.value)}
        />
      )}
    </div>
  );
}

export function StudioCastContentEditor(props: StudioCastContentEditorProps) {
  const { member } = props;
  if (!isEditableStudioCastContent(member.content)) return null;
  return <CastContentForm key={member.id} {...props} content={member.content} />;
}

type TextDraft = Extract<Draft, { kind: 'text' }>;

function CastText({
  name,
  pending,
  draft,
  update,
  warn,
}: {
  name: string;
  pending: (busy: boolean) => void;
  draft: TextDraft;
  update: (next: TextDraft) => void;
  warn: (error: string) => void;
}) {
  // Textarea selections count normalized LF breaks even in imported CRLF text.
  const text = draft.text.replace(/\r\n?/g, '\n');
  const [selection, setSelection] = useState<{ start: number; end: number; text: string }>();
  const [partialSize, setPartialSize] = useState<string>();
  const [partialLink, setPartialLink] = useState<string>();
  const { start, end } = selection?.text === text ? selection : { start: 0, end: 0 };
  const selected = start < end && isStudioTextOffset(text, start) && isStudioTextOffset(text, end);
  const ranges = selected ? studioTextRanges(draft.runs, start, end) : [];
  function pressed(values: boolean[]) {
    if (!values.some(Boolean)) return false;
    return values.every(Boolean) ? true : 'mixed';
  }
  const bold = pressed(ranges.map((range) => (range.fontWeight ?? draft.fontWeight) === 'bold'));
  const italic = pressed(ranges.map((range) => (range.fontStyle ?? draft.fontStyle) === 'italic'));
  const mixedSize = ranges.some((range) => range.fontSizePx !== ranges[0]?.fontSizePx);
  const mixedLink = ranges.some((range) => range.link !== ranges[0]?.link);
  const canClear = ranges.some(
    (run) => run.color || run.fontWeight || run.fontStyle || run.fontSizePx,
  );
  const apply = (attributes?: StudioRunAttributes) => {
    if (!selected) return;
    const runs = styleTextRuns(draft.runs, start, end, attributes);
    if (runs && runs.length > studioTextRunLimit)
      return warn(
        `Use at most ${studioTextRunLimit} text ranges. Remove some formatting or links first.`,
      );
    update({ ...draft, text, runs });
    return true;
  };
  const editor = useRef<HTMLTextAreaElement>(null);
  const caret = useRef<number | undefined>(undefined);
  useLayoutEffect(() => {
    if (caret.current === undefined) return;
    editor.current?.setSelectionRange(caret.current, caret.current);
    caret.current = undefined;
  });
  const replace = (value: StudioTextFragment, position: number) => {
    caret.current = position;
    setPartialSize(undefined);
    setPartialLink(undefined);
    setSelection({ start: position, end: position, text: value.text });
    update({ ...draft, text: value.text, runs: value.runs });
  };
  const formatted = (from = 0, to = text.length) =>
    formattedSelection(
      {
        text,
        runs: draft.runs,
        style: {
          color: draft.color,
          fontWeight: draft.fontWeight,
          fontStyle: draft.fontStyle,
          fontSizePx: pixels(draft.fontSize, 'Font size', minFontSizePx, maxFontSizePx),
        },
      },
      from,
      to,
    );
  const transfer = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const { selectionStart: from, selectionEnd: to } = event.currentTarget;
    if (from === to || !event.clipboardData) return;
    event.preventDefault();
    try {
      writeStudioClipboard(event.clipboardData, formatted(from, to));
    } catch (error) {
      return warn(error instanceof RangeError ? error.message : 'Could not copy the selection.');
    }
    if (event.type === 'cut')
      replace(
        {
          text: text.slice(0, from) + text.slice(to),
          runs: editTextRuns(draft.runs, from, to, 0),
        },
        from,
      );
  };
  const paste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    if (!event.clipboardData) return;
    let fragment: StudioTextFragment;
    try {
      fragment = readStudioClipboard(event.clipboardData);
    } catch {
      return; // Let the browser handle a plain-text paste.
    }
    if (
      !fragment.text ||
      (!fragment.runs && Array.from(event.clipboardData.types ?? []).includes('text/plain'))
    )
      return;
    event.preventDefault();
    const { selectionStart: from, selectionEnd: to } = event.currentTarget;
    if (!isStudioTextOffset(text, from) || !isStudioTextOffset(text, to))
      return warn('Select whole characters before pasting.');
    const next = text.slice(0, from) + fragment.text + text.slice(to);
    const runs = editTextRuns(draft.runs, from, to, fragment.text.length, fragment.runs);
    if (!isStudioFieldText(next) || (runs && runs.length > studioTextRunLimit))
      return warn('Paste up to 16,384 text units and 128 formatted ranges per text member.');
    replace({ text: next, runs }, from + fragment.text.length);
  };

  const toggleBold = () => {
    const weight = bold === true ? 'normal' : 'bold';
    apply({ fontWeight: weight === (draft.fontWeight ?? 'normal') ? undefined : weight });
  };
  const toggleItalic = () => {
    const style = italic === true ? 'normal' : 'italic';
    apply({ fontStyle: style === (draft.fontStyle ?? 'normal') ? undefined : style });
  };

  return (
    <>
      <Field title="Text">
        <textarea
          rows={3}
          ref={editor}
          onCopy={transfer}
          onCut={transfer}
          onPaste={paste}
          value={text}
          onSelect={({ currentTarget: field }) => {
            setPartialSize(undefined);
            setPartialLink(undefined);
            setSelection({
              start: field.selectionStart,
              end: field.selectionEnd,
              text: field.value,
            });
          }}
          onChange={({ currentTarget: field }) => {
            const runs = editTextRunsForChange(
              text,
              field.value,
              draft.runs,
              field.selectionStart,
              { start, end },
            );
            update({ ...draft, text: field.value, runs });
          }}
          onKeyDown={(event) => {
            if (!selected || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey)
              return;
            const key = event.key.toLowerCase();
            if (key !== 'b' && key !== 'i') return;
            event.preventDefault();
            event.stopPropagation();
            if (key === 'b') toggleBold();
            else toggleItalic();
          }}
        />
      </Field>
      <div role="group" aria-label="Selection formatting" className="studio-cast-format">
        <button
          type="button"
          aria-label="Bold selection"
          aria-keyshortcuts="Control+B Meta+B"
          title="Bold selection (Ctrl/⌘ B)"
          aria-pressed={bold}
          disabled={!selected}
          onMouseDown={(event) => event.preventDefault()}
          onClick={toggleBold}
        >
          <Bold size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label="Italic selection"
          aria-keyshortcuts="Control+I Meta+I"
          title="Italic selection (Ctrl/⌘ I)"
          aria-pressed={italic}
          disabled={!selected}
          onMouseDown={(event) => event.preventDefault()}
          onClick={toggleItalic}
        >
          <Italic size={16} aria-hidden="true" />
        </button>
        <input
          type="color"
          aria-label="Selection color"
          title="Selection color"
          disabled={!selected}
          value={ranges[0]?.color ?? draft.color ?? '#222222'}
          onChange={(event) => apply({ color: event.currentTarget.value })}
        />
        <input
          type="number"
          aria-label="Selection size (px)"
          title="Selection size (px)"
          disabled={!selected}
          min={minFontSizePx}
          max={maxFontSizePx}
          step={1}
          placeholder={mixedSize ? 'Mix' : draft.fontSize || 'px'}
          value={partialSize ?? (mixedSize ? '' : (ranges[0]?.fontSizePx ?? ''))}
          onChange={(event) => {
            const input = event.currentTarget;
            // A leading digit may be out of bounds until the next keystroke.
            if (!input.validity.valid) return setPartialSize(input.value);
            setPartialSize(undefined);
            apply({ fontSizePx: input.value ? input.valueAsNumber : undefined });
          }}
        />
        <button
          type="button"
          aria-label="Clear selection formatting"
          title="Clear selection formatting"
          disabled={!canClear}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            setPartialSize(undefined);
            apply();
          }}
        >
          <RemoveFormatting size={16} aria-hidden="true" />
        </button>
        <StudioTextFiles
          name={name}
          pending={pending}
          content={formatted}
          replace={(value) => replace(value, value.text.length)}
          warn={warn}
        />
      </div>
      {selected && (
        <div className="studio-cast-format studio-cast-link">
          <Link2 size={16} aria-hidden="true" />
          <input
            type="text"
            aria-label="Link name"
            title="Internal link name for scripts"
            placeholder={mixedLink ? 'Mixed links' : 'Link name'}
            maxLength={studioLinkNameLimit}
            autoComplete="off"
            spellCheck={false}
            value={partialLink ?? (mixedLink ? '' : (ranges[0]?.link ?? ''))}
            onBlur={() => setPartialLink(undefined)}
            onChange={({ currentTarget: input }) => {
              const link = input.value.trim();
              if (link && !isStudioLinkTarget(link))
                return warn(
                  `Use a link name of up to ${studioLinkNameLimit} characters without control characters.`,
                );
              if (apply({ link: link || undefined })) setPartialLink(input.value);
            }}
          />
          <button
            type="button"
            aria-label="Remove link"
            title="Remove link from selection"
            disabled={!ranges.some((range) => range.link)}
            onClick={() => {
              setPartialLink(undefined);
              apply({ link: undefined });
            }}
          >
            <Unlink size={16} aria-hidden="true" />
          </button>
        </div>
      )}
      <p className="studio-cast-format-target">
        {selected
          ? end - start > 80
            ? 'Formatting selected text'
            : `Selected “${text.slice(start, end)}”`
          : 'Select text to format a word or phrase.'}
      </p>
      {draft.runs && (
        <div
          className="studio-cast-formatted-preview"
          role="group"
          aria-label="Formatted text preview"
          style={{
            color: draft.color,
            fontStyle: draft.fontStyle,
            fontWeight: draft.fontWeight,
            fontSize: draft.fontSize ? Math.min(Number(draft.fontSize), maxFontSizePx) : undefined,
            textAlign: draft.textAlign,
            backgroundColor: draft.background,
          }}
        >
          <StudioStyledText text={text} runs={draft.runs} />
        </div>
      )}
    </>
  );
}

function CastContentForm({
  member,
  content,
  playbackOverrides,
  markers = [],
  scenes = [],
  onSave,
  onCancel,
  disabled,
  create = false,
}: StudioCastContentEditorProps & { content: StudioEditableCastContent }) {
  const [working, setWorking] = useState<{
    base: StudioEditableCastContent;
    draft: Draft;
    playbackOverrides?: string;
  }>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const draft = working?.draft ?? draftFrom(content);
  const changedOverrides =
    !!working &&
    content.kind === 'text' &&
    draft.kind === 'text' &&
    draft.editable !== content.editable &&
    working.playbackOverrides !== playbackOverrides;
  const changedBase =
    !pending &&
    !!working &&
    (changedOverrides ||
      (working.base !== content && stableJson(working.base) !== stableJson(content)));
  const busy = disabled || pending;
  const update = (next: Draft) => {
    setWorking({
      base: working?.base ?? content,
      draft: next,
      playbackOverrides: working ? working.playbackOverrides : playbackOverrides,
    });
    setError('');
  };
  const reset = () => {
    setWorking(undefined);
    setError('');
  };
  const save = async () => {
    if (busy || changedBase || (!create && !working)) return;
    try {
      const edited = authoredContent(draft, markers);
      const { intrinsicSize } = content;
      const next = intrinsicSize ? { ...edited, intrinsicSize } : edited;
      if (!create && stableJson(next) === stableJson(content)) {
        reset();
        return;
      }
      setPending(true);
      setError('');
      if ((await onSave(next)) === false) setError('The Cast content could not be saved.');
      else reset();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The Cast content could not be saved.');
    } finally {
      setPending(false);
    }
  };
  const markerChoices = new Map<string, number>();
  for (const { name } of markers) markerChoices.set(name, (markerChoices.get(name) ?? 0) + 1);
  const sceneNames = new Map(scenes.map(({ id, name }) => [id, name]));
  const markerUnavailable =
    draft.kind === 'button' && !!draft.markerId && !markers.some(({ id }) => id === draft.markerId);

  return (
    <form
      className="studio-cast-content-editor"
      aria-label="Cast content"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <h3>{member.name}</h3>
      <p>Changes apply to every sprite that uses this Cast member.</p>
      <fieldset disabled={busy}>
        {draft.kind === 'text' && (
          <>
            <CastText
              name={member.name}
              pending={setPending}
              draft={draft}
              update={update}
              warn={setError}
            />
            <label className="studio-cast-field-option">
              <input
                type="checkbox"
                checked={!!draft.editable}
                onChange={(event) => update({ ...draft, editable: event.currentTarget.checked })}
              />
              Editable during playback
            </label>
            {!create && (
              <p>
                Changing this setting resets playback editing on every sprite. Use Sprite Inspector
                to change just one.
              </p>
            )}
            {draft.editable && (
              <>
                <label className="studio-cast-field-option">
                  <input
                    type="checkbox"
                    checked={draft.autoTab !== false}
                    onChange={(event) => update({ ...draft, autoTab: event.currentTarget.checked })}
                  />
                  Tab moves to the next field
                </label>
                <p>
                  Each sprite starts with this text. Reset restores it. Scripts and replay can read
                  what you type. Avoid sensitive data.
                </p>
              </>
            )}
            <div className="studio-cast-content-fields" role="group" aria-label="Whole text">
              <ContentColor
                label="Text color"
                value={draft.color}
                fallback="#222222"
                onChange={(color) => update({ ...draft, color })}
              />
              <ContentColor
                label="Text background"
                value={draft.background}
                fallback="#ffffff"
                transparent
                onChange={(background) => update({ ...draft, background })}
              />
              <Field title="Font size (px)">
                <input
                  type="number"
                  min={minFontSizePx}
                  max={maxFontSizePx}
                  step="any"
                  placeholder="Theme default"
                  value={draft.fontSize}
                  onChange={(event) => update({ ...draft, fontSize: event.currentTarget.value })}
                />
              </Field>
              <Field title="Font weight">
                <select
                  value={draft.fontWeight ?? ''}
                  onChange={(event) =>
                    update({
                      ...draft,
                      fontWeight: (event.currentTarget.value ||
                        undefined) as StudioTextStyle['fontWeight'],
                    })
                  }
                >
                  <option value="">Theme default</option>
                  <option value="normal">Normal</option>
                  <option value="bold">Bold</option>
                </select>
              </Field>
              <Field title="Font style">
                <select
                  value={draft.fontStyle ?? ''}
                  onChange={(event) =>
                    update({
                      ...draft,
                      fontStyle: (event.currentTarget.value ||
                        undefined) as StudioTextStyle['fontStyle'],
                    })
                  }
                >
                  <option value="">Theme default</option>
                  <option value="normal">Normal</option>
                  <option value="italic">Italic</option>
                </select>
              </Field>
              <Field title="Text alignment">
                <select
                  value={draft.textAlign ?? ''}
                  onChange={(event) =>
                    update({
                      ...draft,
                      textAlign: (event.currentTarget.value ||
                        undefined) as StudioTextStyle['textAlign'],
                    })
                  }
                >
                  <option value="">Theme default</option>
                  <option value="left">Left</option>
                  <option value="center">Center</option>
                  <option value="right">Right</option>
                </select>
              </Field>
            </div>
          </>
        )}
        {draft.kind === 'shape' && (
          <div className="studio-cast-content-fields">
            <ContentColor
              label="Fill"
              value={draft.fill}
              fallback="#ffffff"
              transparent
              onChange={(fill) => update({ ...draft, fill })}
            />
            <ContentColor
              label="Stroke"
              value={draft.stroke}
              fallback="#444444"
              transparent
              onChange={(stroke) => update({ ...draft, stroke })}
            />
            <Field title="Stroke width (px)">
              <input
                type="number"
                min={0}
                max={maxStrokeWidthPx}
                step="any"
                placeholder="Theme default"
                value={draft.strokeWidth}
                onChange={(event) => update({ ...draft, strokeWidth: event.currentTarget.value })}
              />
            </Field>
          </div>
        )}
        {draft.kind === 'button' && (
          <>
            <Field title="Button label">
              <input
                value={draft.text}
                required
                onChange={(event) => update({ ...draft, text: event.currentTarget.value })}
              />
            </Field>
            <Field title="Score marker">
              <select
                value={draft.markerId}
                onChange={(event) => update({ ...draft, markerId: event.currentTarget.value })}
              >
                <option value="">No Score action</option>
                {markerUnavailable && (
                  <option value={draft.markerId} disabled>
                    Marker unavailable
                  </option>
                )}
                {markers.map(({ id, name, sceneId, frame }) => (
                  <option key={id} value={id}>
                    {(markerChoices.get(name) ?? 0) > 1
                      ? `${name} · ${sceneNames.get(sceneId) ?? 'Scene'} · Frame ${frame}`
                      : name}
                  </option>
                ))}
              </select>
            </Field>
          </>
        )}
        {(changedBase || error) && (
          <p role="alert" className="studio-cast-content-error">
            {changedOverrides
              ? 'Sprite playback editing changed. Reload content before resetting those settings.'
              : changedBase
                ? 'The saved Cast content changed while you were editing.'
                : error}
          </p>
        )}
        <div className="studio-cast-content-actions">
          <button
            type="submit"
            disabled={(!create && !working) || changedBase || markerUnavailable}
          >
            {create ? 'Create content' : 'Save content'}
          </button>
          {changedBase && (
            <button type="button" onClick={reset}>
              Reload content
            </button>
          )}
          {onCancel && (
            <button
              type="button"
              onClick={() => {
                reset();
                onCancel();
              }}
            >
              Cancel
            </button>
          )}
        </div>
      </fieldset>
    </form>
  );
}
