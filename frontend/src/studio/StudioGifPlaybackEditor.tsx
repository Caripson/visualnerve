import { Check, RotateCcw, X } from 'lucide-react';
import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Field } from '../components/Field';
import type { StudioAnimatedGif, StudioGifPlayback } from './document';
import { useStudioDraftSave } from './useStudioDraftSave';

interface Props {
  content: StudioAnimatedGif;
  value?: StudioGifPlayback;
  disabled: boolean;
  onSave: (value: StudioGifPlayback | null) => Promise<void> | void;
}

function fields(value?: StudioGifPlayback) {
  return {
    timing: value?.mode ?? 'normal',
    rate: String(value?.fixedRate ?? 12),
    first: String((value?.startFrame ?? 0) + 1),
    paused: !!value?.paused,
    count: value?.loopCount === undefined ? 'file' : value.loopCount === 0 ? 'forever' : 'custom',
    plays: String(value?.loopCount || 1),
  };
}
type Fields = ReturnType<typeof fields>;

function valid(n: string, maximum: number) {
  return Number.isInteger(+n) && +n >= 1 && +n <= maximum;
}

export function StudioGifPlaybackEditor({ content, value, disabled, onSave }: Props) {
  const title = useId();
  const { saving, error, alert, clearError, save } = useStudioDraftSave(
    'GIF playback could not be saved.',
  );
  const [draft, setDraft] = useState<{ base: string; settings: Fields }>();
  const base = useMemo(() => JSON.stringify([content, value]), [content, value]);
  const timingMenu = useRef<HTMLSelectElement>(null);
  const returnFocus = useRef(false);
  // Applying disables the focused action and discarding removes it. Keep keyboard
  // navigation inside this editor unless the user has already moved elsewhere.
  useLayoutEffect(() => {
    if (draft || !returnFocus.current) return;
    returnFocus.current = false;
    const menu = timingMenu.current;
    if (menu && menu.ownerDocument.activeElement === menu.ownerDocument.body) menu.focus();
  }, [draft]);
  const stale = draft && !saving && draft.base !== base;
  const settings = draft?.settings ?? fields(value);
  const { timing, rate, first, paused, count, plays } = settings;
  const frameCount = content.frames.length;
  const filePlays = content.loopCount === 0 ? 'forever' : (content.loopCount ?? 0) + 1;
  const update = (patch: Partial<Fields>) => {
    clearError();
    setDraft({ base, settings: { ...settings, ...patch } });
  };
  const cancel = () => {
    returnFocus.current = true;
    clearError();
    setDraft(undefined);
  };
  const warning = stale
    ? 'The GIF or playback settings changed. Discard these edits to see the saved version.'
    : !valid(first, frameCount)
      ? `Choose a first GIF frame from 1 to ${frameCount}.`
      : timing === 'fixed' && !valid(rate, 120)
        ? 'Enter a whole frame rate from 1 to 120.'
        : count === 'custom' && !valid(plays, 65536)
          ? 'Enter a whole play count from 1 to 65536.'
          : undefined;
  const busy = disabled || saving;
  function apply() {
    if (busy || warning || !draft) return;
    const next: StudioGifPlayback = {
      ...(timing !== 'normal' && { mode: timing }),
      ...(timing === 'fixed' && { fixedRate: +rate }),
      ...(+first !== 1 && { startFrame: +first - 1 }),
      ...(paused && { paused }),
      ...(count !== 'file' && { loopCount: count === 'custom' ? +plays : 0 }),
    };
    void save(async () => onSave(Object.keys(next).length ? next : null), cancel);
  }
  return (
    <section aria-labelledby={title}>
      <h3 id={title}>GIF playback</h3>
      <form
        className="studio-gif-playback"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          event.stopPropagation();
          apply();
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && draft && !saving) {
            event.preventDefault();
            event.stopPropagation();
            cancel();
          }
        }}
      >
        <fieldset disabled={busy || !!stale}>
          <Field title="GIF timing">
            <select
              ref={timingMenu}
              value={timing}
              onChange={(event) => update({ timing: event.target.value as Fields['timing'] })}
            >
              <option value="normal">GIF delays</option>
              <option value="fixed">Fixed frame rate</option>
              <option value="lockStep">One per Score frame</option>
            </select>
          </Field>
          {timing === 'fixed' && (
            <Field title="GIF frame rate">
              <input
                type="number"
                min={1}
                max={120}
                value={rate}
                onChange={(event) => update({ rate: event.target.value })}
              />
            </Field>
          )}
          <Field title="First GIF frame">
            <input
              type="number"
              min={1}
              max={frameCount}
              value={first}
              onChange={(event) => update({ first: event.target.value })}
            />
          </Field>
          <Field title="GIF play count">
            <select value={count} onChange={(event) => update({ count: event.target.value })}>
              <option value="file">From file ({filePlays})</option>
              <option value="forever">Forever</option>
              <option value="custom">Set play count</option>
            </select>
          </Field>
          {count === 'custom' && (
            <Field title="Total plays">
              <input
                type="number"
                min={1}
                max={65536}
                value={plays}
                onChange={(event) => update({ plays: event.target.value })}
              />
            </Field>
          )}
          <label className="studio-appearance-toggle">
            <input
              type="checkbox"
              checked={paused}
              onChange={(event) => update({ paused: event.target.checked })}
            />
            Start paused
          </label>
        </fieldset>
        <div className="studio-sprite-flips">
          <button
            type="submit"
            className="primary studio-action-icon"
            disabled={!draft || busy || !!warning}
            title="Apply GIF playback"
            aria-label="Apply GIF playback"
          >
            <Check size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="studio-action-icon"
            disabled={busy || !!stale || (!draft && !value)}
            aria-label="Use GIF defaults"
            title="Use GIF defaults"
            onClick={() => update(fields())}
          >
            <RotateCcw size={16} aria-hidden="true" />
          </button>
          {draft && (
            <button
              type="button"
              className="studio-action-icon"
              disabled={saving}
              aria-label="Discard GIF edits"
              title="Discard GIF edits"
              onClick={cancel}
            >
              <X size={16} aria-hidden="true" />
            </button>
          )}
        </div>
        {(warning || error) && (
          <p className="studio-inspector-error" tabIndex={-1} ref={alert} role="alert">
            {warning || error}
          </p>
        )}
      </form>
    </section>
  );
}
