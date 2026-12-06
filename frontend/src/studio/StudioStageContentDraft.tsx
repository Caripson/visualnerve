import { useStore } from '@xyflow/react';
import { Check, Settings2, X } from 'lucide-react';
import {
  useCallback,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type RefObject,
  type SyntheticEvent,
} from 'react';
import { createPortal } from 'react-dom';
import './stage-content-draft.css';

type StageDraftField = HTMLInputElement | HTMLTextAreaElement;

export type StudioStageDraftSelection = {
  start: number;
  end: number;
  direction: StageDraftField['selectionDirection'];
};

export function StudioStageContentDraft({
  kind,
  text,
  position,
  fieldSelection,
  actionRail,
  onChange,
  onSave,
  onCancel,
  onSettings,
}: {
  kind: 'text' | 'button';
  text: string;
  position: { xPx: number; yPx: number; widthPx: number; heightPx: number };
  fieldSelection: RefObject<StudioStageDraftSelection | null>;
  actionRail: HTMLElement | null;
  onChange: (text: string) => void;
  onSave: () => boolean;
  onCancel: () => void;
  onSettings: () => void;
}) {
  const [offsetX, offsetY, zoom] = useStore((state) => state.transform);
  const width = useStore((state) => state.width);
  const height = useStore((state) => state.height);
  const form = useRef<HTMLFormElement>(null);
  const formId = useId();
  const [error, setError] = useState(false);
  const stageBackgroundPress = useRef(false);
  const detachedAction = useRef<string | null>(null);
  const label = kind === 'button' ? 'Button label' : 'Text';
  const field = {
    left: offsetX + position.xPx * zoom,
    top: offsetY + position.yPx * zoom,
    width: position.widthPx * zoom,
    height: position.heightPx * zoom,
  };
  const toolsHeight = 44;
  const below = field.top + field.height + 4;
  const above = field.top - toolsHeight;
  const fitsBelow = below <= height - toolsHeight;
  const rail = !fitsBelow && above < 0 ? actionRail : null;
  const toolPosition = rail
    ? undefined
    : {
        left: Math.max(0, Math.min(field.left, width - 128)),
        top: Math.max(0, fitsBelow ? below : above),
      };

  useLayoutEffect(() => {
    const control = form.current?.querySelector<StageDraftField>('.studio-stage-content-field');
    if (!control) return;
    const doc = control.ownerDocument;
    const focus = () => {
      if (doc.activeElement === control) return;
      const selection = fieldSelection.current;
      control.focus({ preventScroll: true });
      if (selection)
        control.setSelectionRange(selection.start, selection.end, selection.direction ?? undefined);
      else if (control instanceof HTMLInputElement) control.select();
    };
    focus();
    // Closing Content settings can restore the dialog's previous focus after this mount.
    const frame = requestAnimationFrame(focus);
    return () => cancelAnimationFrame(frame);
  }, [fieldSelection]);

  const attachActions = useCallback((group: HTMLDivElement | null) => {
    if (!group) return;
    const doc = group.ownerDocument;
    const action = detachedAction.current;
    detachedAction.current = null;
    if (action && doc.activeElement === doc.body) {
      group.querySelector<HTMLElement>(`[data-stage-draft-action="${action}"]`)?.focus({
        preventScroll: true,
      });
    }
    return () => {
      // Capture focus before React detaches the actions when switching portal targets.
      const active = doc.activeElement;
      if (active instanceof HTMLButtonElement && group.contains(active))
        detachedAction.current = active.dataset.stageDraftAction ?? null;
    };
  }, []);

  const save = () => {
    if (kind === 'button' && !text.trim()) {
      setError(true);
      form.current?.querySelector('input')?.focus({ preventScroll: true });
      return;
    }
    if (!onSave()) setError(true);
  };

  const rememberSelection = ({ currentTarget }: SyntheticEvent<StageDraftField>) => {
    const { selectionStart, selectionEnd, selectionDirection } = currentTarget;
    if (selectionStart !== null && selectionEnd !== null)
      fieldSelection.current = {
        start: selectionStart,
        end: selectionEnd,
        direction: selectionDirection,
      };
  };

  const control = {
    className: 'studio-stage-content-field',
    'aria-label': label,
    'aria-invalid': error && kind === 'button' && !text.trim(),
    placeholder: label,
    value: text,
    style: field,
    onSelect: rememberSelection,
    onBlur: rememberSelection,
    onChange: (event: ChangeEvent<StageDraftField>) => {
      rememberSelection(event);
      onChange(event.currentTarget.value);
      setError(false);
    },
  };

  const actions = (
    <div
      ref={attachActions}
      className="studio-stage-content-tools"
      role="group"
      aria-label="Stage draft actions"
      style={toolPosition}
    >
      <button
        type="submit"
        form={formId}
        data-stage-draft-action="create"
        title="Create content"
        aria-label="Create content"
      >
        <Check size={16} aria-hidden="true" />
      </button>
      <button
        type="button"
        data-stage-draft-action="cancel"
        title="Cancel"
        aria-label="Cancel"
        onClick={onCancel}
      >
        <X size={16} aria-hidden="true" />
      </button>
      <button
        type="button"
        data-stage-draft-action="settings"
        title="Content settings"
        aria-label="Content settings"
        onClick={onSettings}
      >
        <Settings2 size={16} aria-hidden="true" />
      </button>
      {error && (
        <span role="alert">
          {kind === 'button' && !text.trim()
            ? 'Enter a button label.'
            : 'The Stage content could not be created.'}
        </span>
      )}
    </div>
  );

  return (
    <form
      id={formId}
      ref={form}
      className="studio-stage-content-draft nopan nowheel"
      data-content-kind={kind}
      aria-label={`Add ${kind} to Stage`}
      onPointerDown={(event) => {
        stageBackgroundPress.current =
          event.isPrimary && event.button === 0 && event.target === event.currentTarget;
      }}
      onClick={(event) => {
        const background = stageBackgroundPress.current && event.target === event.currentTarget;
        stageBackgroundPress.current = false;
        if (background) save();
      }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          onCancel();
        } else if (
          event.key === 'Enter' &&
          (event.ctrlKey || event.metaKey) &&
          event.target instanceof HTMLTextAreaElement
        ) {
          event.preventDefault();
          event.stopPropagation();
          save();
        }
      }}
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      {kind === 'text' ? <textarea {...control} /> : <input {...control} />}
      {rail ? createPortal(actions, rail) : actions}
    </form>
  );
}
