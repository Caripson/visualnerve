import { useLayoutEffect, useMemo, useState } from 'react';
import { isStudioFieldOffset, type StudioFieldValue } from '../behaviors/language';
import { BEHAVIOR_LIMITS } from '../behaviors/language-contract';
import type {
  StudioRunState,
  StudioStageFieldIntent,
  StudioFieldScrollIntent,
  StudioStageKeyIntent,
} from '../simulation/protocol';
import { isStudioStageFieldIntent } from './field-input';
import {
  sameTextAppearance,
  stageFieldSelection,
  syncStageField,
  type StageFieldElement as Field,
} from './stage-field-dom';
import { StageFieldScroll } from './stage-field-scroll';
import { fitsStudioPaste, type StudioFieldSnapshot } from './field-runtime';
import { formattedSelection, type StudioTextFragment } from '../behaviors/text-fragment';
import { readStudioClipboard, writeStudioClipboard } from './text-transfer';

type Selection = Exclude<StudioStageFieldIntent, { action: 'insert' | 'cut' }>;
type Send = (intent: StudioStageFieldIntent) => void;

function matches(intent: Selection, incoming: StudioRunState['inputs'][number]['intent']) {
  return (
    incoming.kind === 'stage-field' &&
    incoming.spriteId === intent.spriteId &&
    incoming.action === intent.action &&
    incoming.start === intent.start &&
    incoming.end === intent.end
  );
}

function mayMoveFocus(field: Field) {
  const doc = field.ownerDocument;
  const active = doc.activeElement;
  if (doc.hidden || doc.querySelector('dialog[open], [role="dialog"][aria-modal="true"]'))
    return false;
  if (field.closest('[hidden], [inert], [aria-hidden="true"]')) return false;
  if (active?.hasAttribute('data-stage-text-field')) return true;
  return !active?.closest(
    'input, textarea:not([data-stage-text-field]), select, [role="textbox"], [contenteditable]:not([contenteditable="false"])',
  );
}

/** Show only text accepted by the worker. Track local focus and selection independently
 * so a stale snapshot cannot move the caret back or steal focus during fast typing. */
export class StageFieldEditor {
  clipboardEnabled = true;
  private readonly elements = new Map<string, Field>();
  private values = new Map<string, StudioFieldValue>();
  private focus = 'score';
  private queuedFocus?: string;
  private applying = false;
  private composing?: Field;
  private pending: Selection[] = [];
  private confirmed?: StudioFieldSnapshot;
  private inputCount = 0;
  private expiry?: ReturnType<typeof setTimeout>;
  private send: Send = () => {};

  constructor(
    private readonly warn: (message: string) => void,
    private readonly scrollTops = new Map<string, number>(),
    readonly scrolling?: StageFieldScroll,
  ) {}

  register(id: string, field: Field) {
    this.elements.set(id, field);
    // React Flow may mount the viewport portal after the first playback snapshot.
    const value = this.values.get(id);
    if (value) syncStageField(field, value, true);
    if (this.queuedFocus === id) {
      this.queuedFocus = undefined;
      if (this.focus === id && mayMoveFocus(field)) {
        this.applying = true;
        try {
          field.focus({ preventScroll: true });
          if (value) syncStageField(field, value);
        } finally {
          this.applying = false;
        }
      }
    }
    // Manual scrolling is local to the playback surface, not a movie edit.
    const saveScroll = () => this.scrollTops.set(id, field.scrollTop);
    // A reset can reuse the same native element before values are projected.
    if (!value || this.scrollTops.has(id)) field.scrollTop = this.scrollTops.get(id) ?? 0;
    field.addEventListener('scroll', saveScroll);
    const stop = this.scrolling?.register(id, field);
    return () => {
      stop?.();
      field.removeEventListener('scroll', saveScroll);
      if (field.isConnected && field.clientHeight) saveScroll();
      if (this.composing === field) {
        this.composing = undefined;
        delete field.dataset.stageComposing;
      }
      // The first formatted paste can promote a textarea to a rich editor.
      if (this.focus === id && field.ownerDocument.activeElement === field) this.queuedFocus = id;
      this.elements.delete(id);
    };
  }

  owns(field: Field) {
    return this.elements.get(field.dataset.stageTextField!) === field;
  }

  dispose() {
    clearTimeout(this.expiry);
  }

  update(
    snapshot: StudioFieldSnapshot,
    inputs: StudioRunState['inputs'],
    send: Send,
    clipboardEnabled = true,
  ) {
    // The movie can toggle shortcuts without changing any field revision.
    this.clipboardEnabled = clipboardEnabled;
    this.send = send;
    const previous = this.pending.length;
    for (let i = this.inputCount; i < inputs.length && this.pending.length; i++) {
      const index = this.pending.findIndex((entry) => matches(entry, inputs[i].intent));
      if (index >= 0) this.pending.splice(0, index + 1);
    }
    this.inputCount = inputs.length;
    if (this.confirmed?.revision === snapshot.revision && previous === this.pending.length) return;
    const initial = !this.confirmed;
    this.confirmed = snapshot;
    if (snapshot.focus === 'disabled') this.pending = [];
    else if (this.pending.length) {
      const locked = new Set(
        snapshot.values.filter((field) => field.editable === false).map((field) => field.spriteId),
      );
      this.pending = this.pending.filter((edit) => !locked.has(edit.spriteId));
    }
    if (!this.pending.length) clearTimeout(this.expiry);
    this.project(snapshot);
    // Initial value projection and focus may both scroll the native editor.
    if (initial) {
      for (const [id, element] of this.elements)
        if (this.scrollTops.has(id)) element.scrollTop = this.scrollTops.get(id)!;
    }
  }

  private project(snapshot: StudioFieldSnapshot) {
    const oldFocus = this.focus;
    const oldValues = this.values;
    this.focus = snapshot.focus;
    this.values = new Map(snapshot.values.map((value) => [value.spriteId, value]));
    for (const edit of this.pending) this.apply(edit);
    this.applying = true;
    try {
      for (const [id, element] of this.elements) {
        const value = this.values.get(id);
        if (!value || element === this.composing) continue;
        // Native caret movement can precede select/keyup. A snapshot acknowledging
        // an earlier key must not restore the old caret in that interval.
        const old = oldValues.get(id);
        const restyle = !!old && !sameTextAppearance(old, value);
        if (
          restyle ||
          old?.text !== value.text ||
          old.start !== value.start ||
          old.end !== value.end ||
          (oldFocus !== this.focus && this.focus === id)
        )
          syncStageField(element, value, restyle);
      }
      if (oldFocus === this.focus) return;
      const previous = this.elements.get(oldFocus);
      const next = this.elements.get(this.focus);
      this.queuedFocus = !next && this.values.has(this.focus) ? this.focus : undefined;
      if (next && mayMoveFocus(next)) {
        next.focus({ preventScroll: true });
        const value = this.values.get(this.focus);
        if (value) syncStageField(next, value);
      } else if (previous?.ownerDocument.activeElement === previous) previous?.blur();
    } finally {
      this.applying = false;
    }
  }

  private apply({ spriteId, action, start, end }: Selection) {
    const value = this.values.get(spriteId);
    if (!value || value.editable === false) return;
    if (action === 'focus') this.focus = spriteId;
    if (action === 'blur' && this.focus === spriteId) this.focus = 'score';
    if (isStudioFieldOffset(value.text, start) && isStudioFieldOffset(value.text, end))
      this.values.set(spriteId, { ...value, start, end });
  }

  private submit(intent: Selection) {
    this.apply(intent);
    this.pending.push(intent);
    // A command rejected at the input limit never appears in the journal.
    clearTimeout(this.expiry);
    this.expiry = setTimeout(() => {
      if (!this.pending.length || !this.confirmed) return;
      this.pending = [];
      this.project(this.confirmed);
      this.warn(
        'The last field selection could not be confirmed. Showing the current run selection.',
      );
    }, 3000);
    this.send(intent);
  }

  selection(field: Field, action: 'focus' | 'select' | 'blur') {
    if (action === 'blur' && this.composing === field) {
      this.composing = undefined;
      delete field.dataset.stageComposing;
      this.restore(field);
    }
    if (
      this.applying ||
      this.composing === field ||
      field.matches(':disabled,[aria-disabled="true"]')
    )
      return;
    const spriteId = field.dataset.stageTextField!;
    const value = this.values.get(spriteId);
    if (
      !value ||
      value.editable === false ||
      this.focus === 'disabled' ||
      (action !== 'focus' && this.focus !== spriteId)
    )
      return;
    // A rich field shares the document selection. On keyboard re-entry it
    // must recover its own range before the browser reports a caret at zero.
    if (action === 'focus' && !(field instanceof HTMLTextAreaElement) && value.start !== value.end)
      syncStageField(field, value);
    const { start, end } = stageFieldSelection(field) ?? value;
    if (action === 'select' && value.start === start && value.end === end) return;
    if (!isStudioFieldOffset(value.text, start) || !isStudioFieldOffset(value.text, end)) {
      syncStageField(field, value);
      return;
    }
    this.submit({ kind: 'stage-field', spriteId, action, start, end });
  }

  commitNativeSelection(id: string) {
    const field = this.elements.get(id);
    if (field && field.ownerDocument.activeElement === field) this.selection(field, 'select');
  }

  beforeKey(field: Field, intent: StudioStageKeyIntent) {
    if (this.composing === field) return false;
    this.selection(field, 'select');
    if (intent.phase === 'down') this.warn('');
    return true;
  }

  beginComposition(field: Field) {
    this.selection(field, 'select');
    this.composing = field;
    field.dataset.stageComposing = 'true';
  }

  restore(field: Field) {
    const value = this.values.get(field.dataset.stageTextField!);
    if (value && this.composing !== field) syncStageField(field, value, true);
  }

  paste(field: Field, clipboard: DataTransfer | null) {
    if (!this.clipboardEnabled || this.composing) return;
    let fragment: StudioTextFragment;
    try {
      if (!clipboard) throw new Error();
      fragment = readStudioClipboard(clipboard);
    } catch {
      return this.warn('Could not read the clipboard. The selection is unchanged.');
    }
    this.insert(field, fragment.text, 'paste', fragment.runs);
  }

  insert(
    field: Field,
    raw: string,
    input: 'paste' | 'composition',
    runs?: StudioTextFragment['runs'],
  ) {
    if (input === 'composition') {
      if (this.composing !== field) return;
      this.composing = undefined;
      delete field.dataset.stageComposing;
      this.restore(field);
      if (!raw) return;
    } else this.selection(field, 'select');
    const spriteId = field.dataset.stageTextField!;
    const value = this.values.get(spriteId);
    if (!value || this.focus !== spriteId) return;
    const text = raw.replace(/\r\n?/gu, '\n');
    const intent = {
      kind: 'stage-field',
      spriteId,
      action: 'insert',
      text,
      input,
      ...(runs && { runs }),
    } as const;
    if (!isStudioStageFieldIntent(intent)) {
      this.warn(
        'Insert 1–64 printable characters at a time, including tabs and line breaks. Some characters count twice.',
      );
      return;
    }
    if (
      value.text.length + text.length - (value.end - value.start) >
      BEHAVIOR_LIMITS.sourceLength
    ) {
      this.warn('This edit exceeds the field limit of 16,384 characters.');
      return;
    }
    if (runs && !fitsStudioPaste(value, intent))
      return this.warn(
        'This paste exceeds 128 formatted ranges. Select a smaller part of the text.',
      );
    this.warn('');
    this.send(intent);
  }

  copy(field: Field, clipboard: DataTransfer | null, cut = false) {
    const spriteId = field.dataset.stageTextField!;
    const value = this.values.get(spriteId);
    const selection = stageFieldSelection(field);
    if (!selection) return;
    const { start, end } = selection;
    if (
      this.composing === field ||
      field.matches(':disabled,[aria-disabled="true"]') ||
      field.ownerDocument.activeElement !== field ||
      this.focus !== spriteId ||
      !this.confirmed ||
      !value ||
      value.text !== (field instanceof HTMLTextAreaElement ? field.value : field.textContent) ||
      start >= end ||
      !isStudioFieldOffset(value.text, start) ||
      !isStudioFieldOffset(value.text, end)
    )
      return;
    const unavailable = 'Could not write to the clipboard. The selection is unchanged.';
    if (!clipboard?.setData) {
      this.warn(unavailable);
      return false;
    }
    try {
      writeStudioClipboard(clipboard, formattedSelection(value, start, end));
    } catch (error) {
      this.warn(error instanceof RangeError ? error.message : unavailable);
      return false;
    }
    this.warn('');
    if (!cut) return true;
    // The worker validates the range and runs the Delete handlers before
    // publishing any change to the text.
    const observedRevision = this.confirmed.revision;
    this.selection(field, 'select');
    this.send({ kind: 'stage-field', spriteId, action: 'cut', start, end, observedRevision });
  }
}

export function useStageFields(
  state: StudioRunState | undefined,
  send: (intent: StudioStageFieldIntent | StudioFieldScrollIntent) => void,
  session?: string | number,
) {
  const snapshot = state?.behaviors?.fields;
  const active =
    !!snapshot &&
    session !== undefined &&
    state?.status === 'running' &&
    !state.preview &&
    !state.behaviorFault;
  const [warning, setWarning] = useState('');
  // Both hosts advance the session on a new run or a confirmed reset.
  const scrollTops = useMemo(() => new Map<string, number>(), [session]);
  const observeScroll = state?.behaviors?.observeFieldScroll;
  const editor = useMemo(
    () =>
      active
        ? new StageFieldEditor(
            setWarning,
            scrollTops,
            observeScroll ? new StageFieldScroll() : undefined,
          )
        : undefined,
    [active, scrollTops, observeScroll],
  );
  useLayoutEffect(() => {
    if (snapshot && state && editor) {
      editor.update(snapshot, state.inputs, send, state.behaviors?.editShortCutsEnabled);
      editor.scrolling?.update(snapshot, state.inputs, send);
    }
  });
  useLayoutEffect(() => {
    setWarning('');
    return () => editor?.dispose();
  }, [editor]);
  return snapshot
    ? {
        editor,
        scrollTops,
        disabled: snapshot.focus === 'disabled',
        pointOnly: snapshot.pointOnlyIds && new Set(snapshot.pointOnlyIds),
        values: new Map(snapshot.values.map((value) => [value.spriteId, value])),
        warning,
      }
    : undefined;
}

export type StageFields = ReturnType<typeof useStageFields>;
