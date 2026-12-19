import { useState } from 'react';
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
import './cast-content-editor.css';

export type StudioEditableCastContent = Extract<CastContent, { kind: 'text' | 'shape' | 'button' }>;

export function isEditableStudioCastContent(
  content: CastContent,
): content is StudioEditableCastContent {
  return content.kind === 'text' || content.kind === 'shape' || content.kind === 'button';
}

interface StudioCastContentEditorProps {
  member: CastMember;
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
      const { kind, text, fontSize, editable, autoTab, ...appearance } = draft;
      const style = contentStyle({
        ...appearance,
        fontSizePx: pixels(fontSize, 'Font size', minFontSizePx, maxFontSizePx),
      });
      return {
        kind,
        text: editable ? text.replace(/\r\n?/g, '\n') : text,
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

function CastContentForm({
  member,
  content,
  markers = [],
  scenes = [],
  onSave,
  onCancel,
  disabled,
  create = false,
}: StudioCastContentEditorProps & { content: StudioEditableCastContent }) {
  const [working, setWorking] = useState<{ base: StudioEditableCastContent; draft: Draft }>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const draft = working?.draft ?? draftFrom(content);
  const changedBase =
    !pending &&
    !!working &&
    working.base !== content &&
    stableJson(working.base) !== stableJson(content);
  const busy = disabled || pending;
  const update = (next: Draft) => {
    setWorking({ base: working?.base ?? content, draft: next });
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
            <Field title="Text">
              <textarea
                rows={3}
                value={draft.text}
                onChange={(event) => update({ ...draft, text: event.currentTarget.value })}
              />
            </Field>
            <label className="studio-cast-field-option">
              <input
                type="checkbox"
                checked={!!draft.editable}
                onChange={(event) =>
                  update({ ...draft, editable: event.currentTarget.checked || undefined })
                }
              />
              Editable during playback
            </label>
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
            <div className="studio-cast-content-fields">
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
            {changedBase ? 'The saved Cast content changed while you were editing.' : error}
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
