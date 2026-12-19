import {
  BEHAVIOR_LIMITS,
  isStudioFieldOffset,
  isStudioKeyValue,
  type StudioFieldState,
  type StudioFieldValue,
} from '../behaviors/language';
import { initialFieldValue, replaceFieldRange } from '../behaviors/field-text';
import type { StudioStageFieldIntent, StudioStageKeyIntent } from '../simulation/protocol';
import type { StudioProjectV1 } from './document';

export interface StudioFieldSnapshot extends StudioFieldState {
  revision: number;
}

/** Apply the Stage's default key action after the script chain has passed. */
export function editStudioField(
  field: StudioFieldValue,
  intent: StudioStageKeyIntent,
  autoTab: boolean,
): StudioFieldValue | undefined {
  if (intent.phase !== 'down' || intent.ctrl || intent.meta || intent.alt) return;
  let { start, end } = field;
  const { text } = field;
  if (start > end || !isStudioFieldOffset(text, start) || !isStudioFieldOffset(text, end)) return;
  const { key } = intent;
  let insert = '';
  if (key === 'Backspace' || key === 'Delete') {
    if (start === end) {
      if (key === 'Backspace') {
        if (!start) return;
        start -= isStudioFieldOffset(text, start - 1) ? 1 : 2;
      } else {
        if (end === text.length) return;
        end += isStudioFieldOffset(text, end + 1) ? 1 : 2;
      }
    }
  } else if (key === 'Enter') insert = '\n';
  else if (key === 'Tab' && !autoTab) insert = '\t';
  else if (isStudioKeyValue(key) && [...key].length === 1) insert = key;
  else return;
  if (text.length + insert.length - (end - start) > BEHAVIOR_LIMITS.sourceLength) return;
  return replaceFieldRange(field, start, end, insert);
}

type FieldSelection = Exclude<StudioStageFieldIntent, { action: 'insert' | 'cut' }>;

/** Per-placement values, shared immutably across unchanged snapshots. */
export class StudioFields {
  private readonly placements = new Map<
    string,
    { index: number; autoTab: boolean; scriptRevision: number; textRevision: number }
  >();
  private snapshot: StudioFieldSnapshot;

  constructor(project: StudioProjectV1) {
    const members = new Map(project.cast.map((member) => [member.id, member.content]));
    const values: StudioFieldValue[] = [];
    for (const { id, castId } of project.sprites) {
      const content = members.get(castId);
      if (content?.kind !== 'text' || !content.editable) continue;
      this.placements.set(id, {
        index: values.length,
        autoTab: content.autoTab ?? true,
        scriptRevision: 0,
        textRevision: 0,
      });
      values.push(Object.freeze(initialFieldValue(id, content)));
    }
    this.snapshot = Object.freeze({ focus: 'score', revision: 0, values: Object.freeze(values) });
  }

  get size() {
    return this.placements.size;
  }
  get focus() {
    return this.snapshot.focus;
  }
  get state() {
    return this.snapshot;
  }
  has(id: string) {
    return this.placements.has(id);
  }
  autoTab(id: string) {
    return this.placements.get(id)?.autoTab ?? true;
  }
  get(id: string) {
    const placement = this.placements.get(id);
    return placement && this.snapshot.values[placement.index];
  }

  private publish(focus: string, value?: StudioFieldValue) {
    let values = this.snapshot.values;
    if (value) {
      const next = values.slice();
      const placement = this.placements.get(value.spriteId)!;
      if (next[placement.index].text !== value.text)
        placement.textRevision = this.snapshot.revision + 1;
      next[placement.index] = Object.freeze(value);
      values = Object.freeze(next);
    }
    this.snapshot = Object.freeze({ focus, values, revision: this.snapshot.revision + 1 });
  }

  setFocus(id: string) {
    if (this.focus !== id) {
      const previous = this.placements.get(this.focus);
      if (previous) previous.scriptRevision++;
      const next = this.placements.get(id);
      if (next) next.scriptRevision++;
    }
    this.publish(id);
  }

  private scriptEdit(value: StudioFieldValue) {
    this.placements.get(value.spriteId)!.scriptRevision++;
    this.publish(this.focus, value);
  }

  setText(spriteId: string, text: string) {
    const { style } = this.get(spriteId)!;
    this.scriptEdit({
      spriteId,
      text,
      start: text.length,
      end: text.length,
      ...(style && { style }),
    });
  }

  setSelection(spriteId: string, start: number, end: number) {
    const field = this.get(spriteId);
    if (
      !field ||
      start > end ||
      !isStudioFieldOffset(field.text, start) ||
      !isStudioFieldOffset(field.text, end)
    )
      return false;
    this.scriptEdit({ ...field, start, end });
    return true;
  }

  replaceSelection(spriteId: string, text: string) {
    const field = this.get(spriteId);
    if (
      !field ||
      field.text.length + text.length - (field.end - field.start) > BEHAVIOR_LIMITS.sourceLength
    )
      return false;
    this.scriptEdit(replaceFieldRange(field, field.start, field.end, text));
    return true;
  }

  // An admitted cut refers to this specific field lifetime. Script changes
  // invalidate it even if a later selection happens to reuse the same offsets.
  scriptRevision(spriteId: string) {
    return this.placements.get(spriteId)?.scriptRevision;
  }

  // Compare only edits to this field. Selection changes and edits to other
  // placements can arrive between the last render and a clipboard event.
  textUnchanged(spriteId: string, observedRevision?: number) {
    if (observedRevision === undefined) return true;
    const placement = this.placements.get(spriteId);
    return (
      !!placement &&
      placement.textRevision <= observedRevision &&
      observedRevision <= this.snapshot.revision
    );
  }

  replayProjection() {
    return Array.from(this.placements.values(), ({ scriptRevision, textRevision }) => [
      scriptRevision,
      textRevision,
    ]);
  }

  select(input: FieldSelection) {
    const value = this.get(input.spriteId);
    if (
      !value ||
      !isStudioFieldOffset(value.text, input.start) ||
      !isStudioFieldOffset(value.text, input.end)
    )
      return false;
    this.publish(
      input.action === 'blur' ? 'score' : value.spriteId,
      input.start === value.start && input.end === value.end
        ? undefined
        : { ...value, start: input.start, end: input.end },
    );
    return true;
  }

  key(input: StudioStageKeyIntent, allowed: boolean, inserting: boolean) {
    const value = this.get(input.spriteId);
    if (!value) return;
    const change = editStudioField(value, input, !inserting && this.autoTab(input.spriteId));
    // A denied edit leaves later optimistic selections pointing at different text.
    if (!allowed && change) this.placements.get(input.spriteId)!.scriptRevision++;
    this.publish(this.focus, allowed && this.focus === input.spriteId ? change : undefined);
  }
}
