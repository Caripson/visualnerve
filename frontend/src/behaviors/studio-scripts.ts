import { BEHAVIOR_STUDIO_VERSION } from './language-contract';
import { behaviorLineBreak, scanBehaviorLine, type BehaviorSourceToken } from './source-lexer';

export type StudioScriptKind = 'module' | 'parent';
export interface StudioScriptSource {
  id: string;
  version: number;
  source: string;
}

export interface StudioScriptReference {
  id: string;
  kind: StudioScriptKind;
  alias: string;
  line: number;
  column: number;
}

function tokens(line: string) {
  return [...scanBehaviorLine(line, true)].filter(
    ({ kind }) => kind !== 'space' && kind !== 'comment',
  );
}

export function studioScriptKind(source: string): StudioScriptKind | undefined {
  for (const line of source.split(behaviorLineBreak)) {
    const [first] = tokens(line);
    if (first) return first.text === 'module' || first.text === 'parent' ? first.text : undefined;
  }
}

// Index drafts too. The compiler checks the complete declaration and each imported source
// before execution. This reader is intentionally tolerant of errors elsewhere in a draft.
function reference(line: string, lineNumber: number) {
  if (!/^\s*(?:use|instance)/u.test(line)) return;
  const parts = tokens(line);
  const parent = parts[0]?.text === 'instance';
  if (!parent && parts[0]?.text !== 'use') return;
  const name = parts[parent ? 1 : 3];
  const target: BehaviorSourceToken | undefined = parts[parent ? 4 : 1];
  if (
    name?.kind !== 'word' ||
    target?.kind !== 'string' ||
    (parent ? parts[2]?.text !== '=' || parts[3]?.text !== 'new' : parts[2]?.text !== 'as')
  )
    return;
  try {
    const id = JSON.parse(target.text) as string;
    const ref: StudioScriptReference = {
      id,
      alias: name.text,
      kind: parent ? 'parent' : 'module',
      line: lineNumber,
      column: target.column,
    };
    return { ref, length: target.text.length };
  } catch {
    return;
  }
}

export function studioScriptReferences(source: string): StudioScriptReference[] {
  return source.split(behaviorLineBreak).flatMap((line, i) => {
    const item = reference(line, i + 1);
    return item ? [item.ref] : [];
  });
}

/** Keep unresolved IDs so callers can distinguish missing sources from unused ones. */
export function studioScriptClosure(
  sources: readonly StudioScriptSource[],
  rootIds: Iterable<string>,
): Set<string> {
  const sourcesById = new Map(sources.map((source) => [source.id, source]));
  const ids = new Set(rootIds);
  for (const id of ids) {
    const source = sourcesById.get(id);
    if (source?.version !== BEHAVIOR_STUDIO_VERSION) continue;
    for (const ref of studioScriptReferences(source.source)) ids.add(ref.id);
  }
  return ids;
}

/** Preserve comments, mixed line endings, string values and spelling of unchanged IDs. */
export function rewriteStudioScriptReferences(
  source: string,
  map: ReadonlyMap<string, string>,
): string {
  return source.replace(/[^\r\n]+/gu, (line) => {
    const item = reference(line, 1);
    if (!item) return line;
    const updated = map.get(item.ref.id);
    if (!updated || updated === item.ref.id) return line;
    const offset = item.ref.column - 1;
    return line.slice(0, offset) + JSON.stringify(updated) + line.slice(offset + item.length);
  });
}
