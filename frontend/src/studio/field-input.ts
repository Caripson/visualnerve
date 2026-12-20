import { BEHAVIOR_LIMITS } from '../behaviors/language-contract';
import { isStudioTextRuns, textRunAt, type StudioTextRun } from '../behaviors/text-runs';
import { isStudioKeyValue } from '../behaviors/language';
import type { StudioStageFieldIntent, StudioStageKeyIntent } from '../simulation/protocol';

export function isStudioClipboardEdit(input: StudioStageFieldIntent) {
  return input.action === 'cut' || (input.action === 'insert' && input.input === 'paste');
}

// Only a validated field command may edit text using these physical codes.
export function isStudioClipboardKey(code: string) {
  return code === 'Cut' || code === 'Copy' || code === 'Paste';
}

export function isStudioStageFieldIntent(value: unknown): value is StudioStageFieldIntent {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const input = value as Record<string, unknown>;
  const rich = Object.hasOwn(input, 'runs');
  if (
    Object.keys(input).length !== (Object.hasOwn(input, 'observedRevision') || rich ? 6 : 5) ||
    (rich && (input.action !== 'insert' || input.input !== 'paste')) ||
    (Object.hasOwn(input, 'observedRevision') &&
      (input.action !== 'cut' ||
        typeof input.observedRevision !== 'number' ||
        !Number.isSafeInteger(input.observedRevision) ||
        input.observedRevision < 0)) ||
    !['kind', 'spriteId', 'action'].every((name) => Object.hasOwn(input, name)) ||
    input.kind !== 'stage-field' ||
    typeof input.spriteId !== 'string' ||
    !input.spriteId.trim() ||
    input.spriteId.length > BEHAVIOR_LIMITS.sourceLength ||
    input.spriteId === 'score' ||
    input.spriteId === 'disabled' ||
    /\p{Cc}/u.test(input.spriteId)
  )
    return false;
  if (input.action === 'insert') {
    return (
      Object.hasOwn(input, 'input') &&
      Object.hasOwn(input, 'text') &&
      (input.input === 'paste' || input.input === 'composition') &&
      typeof input.text === 'string' &&
      input.text.length > 0 &&
      input.text.length <= 64 &&
      (!rich || isStudioTextRuns(input.text, input.runs)) &&
      [...input.text].every((key) => key === '\n' || key === '\t' || isStudioKeyValue(key))
    );
  }
  return (
    Object.hasOwn(input, 'start') &&
    Object.hasOwn(input, 'end') &&
    (input.action === 'focus' ||
      input.action === 'select' ||
      input.action === 'blur' ||
      input.action === 'cut') &&
    typeof input.start === 'number' &&
    typeof input.end === 'number' &&
    Number.isSafeInteger(input.start) &&
    Number.isSafeInteger(input.end) &&
    input.start >= 0 &&
    (input.action === 'cut' ? input.start < input.end : input.start <= input.end) &&
    input.end <= BEHAVIOR_LIMITS.sourceLength
  );
}

function fieldKeys(spriteId: string, key: string, code: string): StudioStageKeyIntent[] {
  const down: StudioStageKeyIntent = {
    kind: 'stage-key',
    spriteId,
    phase: 'down',
    key,
    code,
    repeat: false,
    shift: false,
    ctrl: false,
    alt: false,
    meta: false,
  };
  return [down, { ...down, phase: 'up' }];
}

export function studioFieldCutKeys(
  input: Extract<StudioStageFieldIntent, { action: 'cut' }>,
): StudioStageKeyIntent[] {
  return fieldKeys(input.spriteId, 'Delete', 'Cut');
}

// Keep transfer metadata out of keyboard events delivered to scripts.
export type FieldKey = StudioStageKeyIntent & { pasteRuns?: readonly StudioTextRun[] };

/** Walk the source by Unicode scalar, measuring its runs in UTF-16. A handler
 * can reject a key or move the caret without changing the next key's style. */
export function studioFieldInsertKeys(
  input: Extract<StudioStageFieldIntent, { action: 'insert' }>,
): FieldKey[] {
  const keys: FieldKey[] = [];
  let offset = 0;
  for (const character of input.text) {
    const [down, up] = fieldKeys(
      input.spriteId,
      character === '\n' ? 'Enter' : character === '\t' ? 'Tab' : character,
      input.input === 'paste' ? 'Paste' : 'Convert',
    );
    if (input.runs) {
      const run = textRunAt(input.runs, offset);
      keys.push({ ...down, pasteRuns: run ? [{ ...run, start: 0, end: character.length }] : [] });
    } else keys.push(down);
    keys.push(up);
    offset += character.length;
  }
  return keys;
}
