import {
  BEHAVIOR_LIMITS,
  isStudioFieldOffset,
  isStudioKeyValue,
  type StudioFieldState,
  type StudioFieldValue,
} from '../behaviors/language';
import { isStudioFieldText, STUDIO_FIELD_LIMIT } from '../behaviors/language-contract';
import { studioTextRunLimit } from '../behaviors/text-runs';
import { studioFieldInsertKeys, type FieldKey } from './field-input';
import { layoutMatchesField } from '../behaviors/field-layout';
import { StorageError } from '../model/errors';
import { initialFieldValue, replaceFieldRange } from '../behaviors/field-text';
import { FieldViewport, type FieldScrollAction } from './field-scroll';
import type { StudioFieldScrollIntent, StudioStageFieldIntent } from '../simulation/protocol';
import { studioFieldCastIds, type StudioProjectV1 } from './document';

export interface StudioFieldSnapshot extends StudioFieldState {
  revision: number;
  observeTextPoints?: boolean;
  /** Display text is measurable, but must never become a focus or edit target. */
  pointOnlyIds?: readonly string[];
  /** Accepted layout input sequence for each entry of values, or zero while unmeasured. */
  scrollLayouts?: readonly number[];
}

/** Apply the Stage's default key action after the script chain has passed. */
export function editStudioField(
  field: StudioFieldValue,
  intent: FieldKey,
  autoTab: boolean,
): StudioFieldValue | undefined {
  if (
    field.editable === false ||
    intent.phase !== 'down' ||
    // Shift+Delete requests a native cut. Only its validated cut intent deletes text.
    (intent.shift && intent.key === 'Delete') ||
    intent.ctrl ||
    intent.meta ||
    intent.alt
  )
    return;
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
  const next = replaceFieldRange(field, start, end, insert, intent.pasteRuns);
  if ((next.runs?.length ?? 0) > studioTextRunLimit) return;
  return next;
}

/** Check every prefix, since validation handlers may stop at any character. */
export function fitsStudioPaste(
  field: StudioFieldValue,
  input: Extract<StudioStageFieldIntent, { action: 'insert' }>,
) {
  for (const key of studioFieldInsertKeys(input)) {
    if (key.phase !== 'down') continue;
    const next = editStudioField(field, key, false);
    if (!next) return false;
    field = next;
  }
  return true;
}

type FieldSelection = Exclude<StudioStageFieldIntent, { action: 'insert' | 'cut' }>;

/** Per-placement values, shared immutably across unchanged snapshots. */
export class StudioFields {
  private readonly placements = new Map<
    string,
    {
      index: number;
      castId: string;
      autoTab: boolean;
      defaultEditable: boolean;
      modeRevision: number;
      scriptRevision: number;
      textRevision: number;
      viewport?: FieldViewport;
    }
  >();
  private snapshot: StudioFieldSnapshot;
  private readonly pointOnly = new Set<string>();

  constructor(
    project: StudioProjectV1,
    readonly observeScroll = false,
    readonly pointTargets?: 'all' | ReadonlySet<string>,
  ) {
    const members = new Map(project.cast.map((member) => [member.id, member.content]));
    const fieldIds = studioFieldCastIds(project);
    const values: StudioFieldValue[] = [];
    for (const { id, castId, editable } of project.sprites) {
      const content = members.get(castId);
      if (content?.kind !== 'text') continue;
      if (!fieldIds.has(castId)) {
        if (!(pointTargets === 'all' || pointTargets?.has(id)) || !isStudioFieldText(content.text))
          continue;
        if (this.pointOnly.size >= STUDIO_FIELD_LIMIT)
          throw new StorageError(
            422,
            'Point queries can observe up to 64 additional text sprites. Choose explicit text sprite IDs.',
          );
        this.pointOnly.add(id);
      }
      const defaultEditable = editable ?? content.editable ?? false;
      this.placements.set(id, {
        index: values.length,
        castId,
        defaultEditable,
        modeRevision: 0,
        autoTab: content.autoTab ?? true,
        scriptRevision: 0,
        textRevision: 0,
        ...(observeScroll && { viewport: new FieldViewport() }),
      });
      values.push(
        Object.freeze({
          ...initialFieldValue(id, content, defaultEditable),
          ...(observeScroll && { scrollTop: 0, scrollRevision: 0, scrollMeasured: false }),
        }),
      );
    }
    this.snapshot = Object.freeze({
      focus: 'score',
      revision: 0,
      values: Object.freeze(values),
      ...(pointTargets && { observeTextPoints: true }),
      ...(this.pointOnly.size && { pointOnlyIds: Object.freeze([...this.pointOnly]) }),
    });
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
    return this.placements.has(id) && !this.pointOnly.has(id);
  }
  get fieldValues() {
    return this.pointOnly.size
      ? this.snapshot.values.filter((value) => !this.pointOnly.has(value.spriteId))
      : this.snapshot.values;
  }
  measuresText(id: string) {
    return this.placements.has(id);
  }
  autoTab(id: string) {
    return this.placements.get(id)?.autoTab ?? true;
  }
  get(id: string) {
    const placement = this.placements.get(id);
    return placement && this.snapshot.values[placement.index];
  }

  layout(id: string) {
    return this.placements.get(id)?.viewport?.layout;
  }

  editable(id: string) {
    return this.has(id) && this.get(id)?.editable !== false;
  }

  // A lock invalidates queued typing even if another action immediately unlocks
  // the field. Ordinary edits and selection changes do not cancel queued keys.
  modeRevision(id: string) {
    return this.placements.get(id)?.modeRevision;
  }

  setSpriteEditable(id: string, editable: boolean) {
    const field = this.get(id);
    if (!field || (field.editable !== false) === editable) return;
    this.placements.get(id)!.modeRevision++;
    const next = { ...field };
    if (editable) delete next.editable;
    else next.editable = false;
    this.scriptEdit(next);
  }

  // A member write replaces all placement defaults for this run, including
  // inactive spans. It never replaces their separate text, ranges or styles.
  setMemberEditable(id: string, editable: boolean) {
    const { castId } = this.placements.get(id)!;
    for (const [spriteId, placement] of this.placements) {
      if (placement.castId !== castId) continue;
      placement.defaultEditable = editable;
      this.setSpriteEditable(spriteId, editable);
    }
  }

  restoreSpriteMode(id: string) {
    const placement = this.placements.get(id);
    if (placement) this.setSpriteEditable(id, placement.defaultEditable);
  }

  private publish(focus: string, value?: StudioFieldValue, layoutSequence?: number) {
    let { values, scrollLayouts } = this.snapshot;
    if (value) {
      const next = values.slice();
      const placement = this.placements.get(value.spriteId)!;
      const previous = next[placement.index];
      if (previous.text !== value.text || previous.runs !== value.runs)
        placement.textRevision = this.snapshot.revision + 1;
      const view = placement.viewport;
      if (view) {
        if (previous.text !== value.text || previous.runs !== value.runs) {
          view.invalidate();
          if (scrollLayouts?.[placement.index]) layoutSequence = 0;
        }
        if (layoutSequence !== undefined) {
          const sequences = scrollLayouts?.slice() ?? values.map(() => 0);
          sequences[placement.index] = layoutSequence;
          scrollLayouts = Object.freeze(sequences);
        }
        value = {
          ...value,
          scrollTop: view.top,
          scrollRevision: view.revision,
          scrollMeasured: !!view.layout,
        };
      }
      next[placement.index] = Object.freeze(value);
      values = Object.freeze(next);
    }
    this.snapshot = Object.freeze({
      focus,
      values,
      revision: this.snapshot.revision + 1,
      ...(this.pointTargets && { observeTextPoints: true }),
      ...(this.pointOnly.size && { pointOnlyIds: this.snapshot.pointOnlyIds }),
      ...(scrollLayouts && { scrollLayouts }),
    });
  }

  scroll(id: string, action: FieldScrollAction) {
    const view = this.placements.get(id)?.viewport;
    if (!view || !view.move(action)) return false;
    if (view.layout) this.publish(this.focus, this.get(id));
    return true;
  }

  scrollStatus(input: StudioFieldScrollIntent) {
    const { spriteId, scrollRevision, observedRevision, top, layout } = input;
    const view = this.placements.get(spriteId)?.viewport;
    if (!view) return 422;
    if (!this.textUnchanged(spriteId, observedRevision) || view.revision !== scrollRevision)
      return 409;
    if (!layout && !view.layout) return 409;
    if (
      top > (layout ?? view.layout!).maxTop ||
      (layout &&
        ((!this.pointTargets && layout.glyphs !== undefined) ||
          !layoutMatchesField(layout, this.get(spriteId)!.text)))
    )
      return 422;
    return 200;
  }

  observe(input: StudioFieldScrollIntent, sequence: number) {
    // A script or edit earlier at this boundary can invalidate the display.
    if (this.scrollStatus(input) !== 200) return;
    const view = this.placements.get(input.spriteId)!.viewport!;
    if (!input.layout && input.top === view.top) return;
    view.observe(input);
    this.publish(this.focus, this.get(input.spriteId), input.layout ? sequence : undefined);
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

  setText(spriteId: string, text: string, runs?: StudioFieldValue['runs']) {
    const { style, editable } = this.get(spriteId)!;
    this.scriptEdit({
      spriteId,
      text,
      ...(runs && { runs }),
      start: text.length,
      end: text.length,
      ...(style && { style }),
      ...(editable === false && { editable }),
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
    return Array.from(
      this.placements.values(),
      ({ scriptRevision, textRevision, modeRevision, defaultEditable, viewport }) => [
        scriptRevision,
        textRevision,
        modeRevision,
        defaultEditable,
        ...(viewport ? [viewport.replayProjection()] : []),
      ],
    );
  }

  select(input: FieldSelection) {
    const value = this.get(input.spriteId);
    if (
      !value ||
      value.editable === false ||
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

  key(input: FieldKey, allowed: boolean, inserting: boolean) {
    const value = this.get(input.spriteId);
    if (!value || value.editable === false) return;
    const change = editStudioField(value, input, !inserting && this.autoTab(input.spriteId));
    // A denied edit leaves later optimistic selections pointing at different text.
    if (!allowed && change) this.placements.get(input.spriteId)!.scriptRevision++;
    this.publish(this.focus, allowed && this.focus === input.spriteId ? change : undefined);
  }
}
