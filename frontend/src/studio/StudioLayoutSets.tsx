import { Pencil, Save, Trash2 } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import { studioLayoutSetConflictMessage } from './layout-sets';
import './layout-sets.css';

export interface StudioLayoutSetSummary {
  id: string;
  name: string;
  builtIn?: boolean;
}

type LayoutSetResult = void | boolean | Promise<void | boolean>;

interface StudioLayoutSetsProps {
  sets: readonly StudioLayoutSetSummary[];
  onSave: (name: string) => LayoutSetResult;
  onApply: (id: string) => LayoutSetResult;
  onRename: (id: string, expectedName: string, name: string) => LayoutSetResult;
  onRemove: (id: string, expectedName: string) => LayoutSetResult;
  error?: string;
}

type Edit =
  | { kind: 'save'; name: string }
  | { kind: 'rename'; target: StudioLayoutSetSummary; name: string }
  | { kind: 'remove'; target: StudioLayoutSetSummary };

const nameLimit = 80;

export function StudioLayoutSets({
  sets,
  onSave,
  onApply,
  onRename,
  onRemove,
  error,
}: StudioLayoutSetsProps) {
  const [pickedId, setPickedId] = useState('');
  const [edit, setEdit] = useState<Edit>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const summary = useRef<HTMLElement>(null);
  const picker = useRef<HTMLSelectElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const focusPicker = useRef(false);
  const picked = sets.find(({ id }) => id === pickedId) ?? sets[0];
  const target = edit && 'target' in edit ? edit.target : undefined;
  const changed =
    !!target && !sets.some(({ id, name }) => id === target.id && name === target.name);
  const message = error || (changed ? studioLayoutSetConflictMessage : problem);
  const presets = sets.filter(({ builtIn }) => builtIn);
  const saved = sets.filter(({ builtIn }) => !builtIn);
  const editKind = edit?.kind;

  useLayoutEffect(() => {
    if (editKind === 'remove') cancel.current?.focus();
    else if (editKind) nameInput.current?.focus();
    else if (focusPicker.current) {
      focusPicker.current = false;
      picker.current?.focus();
    }
  }, [editKind]);

  const start = (next: Edit, button: HTMLButtonElement) => {
    if (busy || edit) return;
    trigger.current = button;
    setProblem('');
    setEdit(next);
  };

  const close = (removed = false) => {
    focusPicker.current = removed;
    const focus = removed || !trigger.current?.isConnected ? summary.current : trigger.current;
    focus?.focus();
    setEdit(undefined);
    setProblem('');
  };

  const perform = async (action: () => LayoutSetResult, success?: () => void) => {
    if (busy) return;
    setBusy(true);
    setProblem('');
    try {
      if ((await action()) === false) setProblem('The layout change could not be saved.');
      else success?.();
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : 'The layout change could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <details
      className="studio-layout-sets"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !edit) return;
        event.preventDefault();
        event.stopPropagation();
        if (!busy) close();
      }}
    >
      <summary ref={summary}>Layout sets</summary>
      <div className="studio-layout-sets-content" aria-busy={busy}>
        {picked && (
          <label>
            Layout
            <select
              ref={picker}
              value={picked.id}
              disabled={busy || !!edit}
              onChange={(event) => {
                setPickedId(event.currentTarget.value);
                setProblem('');
              }}
            >
              {presets.length > 0 && (
                <optgroup label="Presets">
                  {presets.map(({ id, name }) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </optgroup>
              )}
              {saved.length > 0 && (
                <optgroup label="Saved layouts">
                  {saved.map(({ id, name }) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </label>
        )}
        <div className="studio-layout-sets-actions">
          {picked && (
            <button
              type="button"
              aria-disabled={busy || !!edit}
              onClick={() => {
                if (!edit) void perform(() => onApply(picked.id));
              }}
            >
              Apply layout
            </button>
          )}
          <button
            type="button"
            className="studio-action-icon"
            aria-label="Save current layout"
            title="Save current layout"
            aria-disabled={busy || !!edit}
            onClick={(event) => start({ kind: 'save', name: '' }, event.currentTarget)}
          >
            <Save size={16} aria-hidden="true" />
          </button>
          {picked && !picked.builtIn && (
            <>
              <button
                type="button"
                className="studio-action-icon"
                aria-label="Rename layout"
                title="Rename layout"
                aria-disabled={busy || !!edit}
                onClick={(event) =>
                  start({ kind: 'rename', target: picked, name: picked.name }, event.currentTarget)
                }
              >
                <Pencil size={16} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="studio-action-icon"
                aria-label="Remove layout"
                title="Remove layout"
                aria-disabled={busy || !!edit}
                onClick={(event) => start({ kind: 'remove', target: picked }, event.currentTarget)}
              >
                <Trash2 size={16} aria-hidden="true" />
              </button>
            </>
          )}
        </div>
        {edit && edit.kind !== 'remove' && (
          <form
            aria-label={edit.kind === 'save' ? 'Save current layout' : 'Rename layout'}
            onSubmit={(event) => {
              event.preventDefault();
              const name = edit.name.trim();
              if (!name || name.length > nameLimit || changed) return;
              void perform(
                () =>
                  edit.kind === 'save'
                    ? onSave(name)
                    : onRename(edit.target.id, edit.target.name, name),
                () => close(),
              );
            }}
          >
            <label>
              Layout name
              <input
                ref={nameInput}
                value={edit.name}
                maxLength={nameLimit}
                required
                readOnly={busy}
                onChange={(event) => {
                  setProblem('');
                  setEdit({ ...edit, name: event.currentTarget.value });
                }}
              />
            </label>
            <div className="studio-layout-sets-actions">
              <button type="submit" aria-disabled={busy || !edit.name.trim() || changed}>
                {edit.kind === 'save' ? 'Save layout' : 'Save name'}
              </button>
              <button
                type="button"
                aria-disabled={busy}
                onClick={() => {
                  if (!busy) close();
                }}
              >
                Cancel
              </button>
            </div>
          </form>
        )}
        {edit?.kind === 'remove' && (
          <div className="studio-layout-sets-remove" role="group" aria-label="Remove saved layout">
            <p>Remove “{edit.target.name}”?</p>
            <div className="studio-layout-sets-actions">
              <button
                type="button"
                aria-disabled={busy || changed}
                onClick={() => {
                  if (!changed)
                    void perform(
                      () => onRemove(edit.target.id, edit.target.name),
                      () => close(true),
                    );
                }}
              >
                Confirm removal
              </button>
              <button
                type="button"
                ref={cancel}
                aria-disabled={busy}
                onClick={() => {
                  if (!busy) close();
                }}
              >
                Cancel
              </button>
            </div>
          </div>
        )}
        {message && (
          <p className="studio-layout-sets-error" role="alert">
            {message}
          </p>
        )}
      </div>
    </details>
  );
}
