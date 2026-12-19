import { Link2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { behaviorDocumentLimits, type BehaviorDefinition } from '../behaviors/document';
import {
  BEHAVIOR_LIMITS,
  BEHAVIOR_STUDIO_VERSION,
  studioBehaviorLanguageContract,
} from '../behaviors/language-contract';
import { behaviorLineBreak, scanBehaviorLine } from '../behaviors/source-lexer';
import { studioScriptLineage } from '../behaviors/source-tools';
import {
  studioScriptClosure,
  studioScriptKind,
  studioScriptReferences,
  type StudioScriptKind,
} from '../behaviors/studio-scripts';
import { studioReservedBuiltinNames } from '../behaviors/studio-values';
import type { StudioScriptScope } from './behavior-authoring';
import { studioScriptLabels } from './cast-behaviors';

function suggestedAlias(name: string, kind: StudioScriptKind, used: ReadonlySet<string>) {
  const words = name.match(/[\p{L}\p{N}_]+/gu) ?? [];
  const stem = words.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join('');
  const base = /^[\p{L}_]/u.test(stem) ? stem : kind === 'module' ? 'Library' : 'Counter';
  let alias = base;
  for (let i = 2; used.has(alias); i++) alias = base + i;
  return alias;
}

/** Leave any leading comments and the helper header above its imports. */
function insertReference(source: string, statement: string) {
  const lines = source.split(behaviorLineBreak);
  const first = lines.findIndex((line) => /^(?!#).+/u.test(line.trim()));
  let index = first < 0 ? lines.length : first;
  if (studioScriptKind(source)) index++;
  while (index < lines.length && /^\s*(use|instance)\s/u.test(lines[index])) index++;
  lines.splice(index, 0, statement);
  return lines.join('\n');
}

type ImportsProps = {
  definitions: readonly BehaviorDefinition[];
  scope: StudioScriptScope;
  draft: { id: string; source: string };
  disabled: boolean;
  onInsert: (source: string, focusEditor?: boolean) => void;
};

/** Change only the optional extends clause. Keep line endings, indentation and comments intact. */
function parentHeader(source: string) {
  for (const line of source.matchAll(/[^\r\n]+/gu)) {
    const [head, keyword, id, extra] = [...scanBehaviorLine(line[0], true)].filter(
      ({ kind }) => kind !== 'space' && kind !== 'comment',
    );
    if (!head) continue;
    if (head.text !== 'parent') return;
    const start = line.index + head.column - 1 + head.text.length;
    if (!keyword) return { start, end: start, id: '', prefix: ' extends ' };
    if (extra || keyword.text !== 'extends' || id?.kind !== 'string') return;
    const [base] = studioScriptReferences(line[0]);
    if (!base?.inherited) return;
    const beforeId = line.index + id.column - 1;
    return {
      start,
      end: beforeId + id.text.length,
      id: base.id,
      prefix: source.slice(start, beforeId),
    };
  }
}

function BaseParent({ definitions, draft, disabled, onInsert }: ImportsProps) {
  const parents = useMemo(
    () =>
      definitions
        .filter(
          ({ version, id, source }) =>
            version === BEHAVIOR_STUDIO_VERSION &&
            id !== draft.id &&
            studioScriptKind(source) === 'parent',
        )
        .map(({ id, name }) => ({
          id,
          name,
          cyclic: studioScriptClosure(definitions, [id]).has(draft.id),
        })),
    [definitions, draft.id],
  );
  const header = parentHeader(draft.source);
  if (!parents.length && !header?.id) return null;
  return (
    <div className="studio-behavior-source">
      <label>
        Base parent
        <select
          value={header?.id ?? ''}
          disabled={disabled || !header}
          onChange={(event) => {
            if (!header) return;
            const id = event.currentTarget.value;
            const clause = id ? header.prefix + JSON.stringify(id) : '';
            onInsert(
              draft.source.slice(0, header.start) + clause + draft.source.slice(header.end),
              false,
            );
          }}
        >
          <option value="">None</option>
          {header?.id && !parents.some(({ id }) => id === header.id) && (
            <option value={header.id} disabled>
              Unavailable parent · {header.id}
            </option>
          )}
          {parents.map(({ id, name, cyclic }) => (
            <option key={id} value={id} disabled={cyclic}>
              {name}
              {parents.some((other) => other.id !== id && other.name === name) ? ` · ${id}` : ''}
              {cyclic ? ' · circular reference' : ''}
            </option>
          ))}
        </select>
      </label>
      {!header ? (
        <small>
          Start the script with a valid <code>parent</code> declaration to choose a base.
        </small>
      ) : (
        header.id && (
          <small>
            Call a base method with <code>ancestor.method()</code>.
          </small>
        )
      )}
    </div>
  );
}

export function StudioScriptImports(props: ImportsProps) {
  return (
    <>
      {props.scope === 'parent' && <BaseParent {...props} />}
      <ScriptPicker {...props} />
    </>
  );
}

function ScriptPicker({ definitions, scope, draft, disabled, onInsert }: ImportsProps) {
  const [selectedId, setSelectedId] = useState('');
  const [customAlias, setCustomAlias] = useState<string>();
  const options = definitions.flatMap((definition) => {
    if (definition.id === draft.id || definition.version !== BEHAVIOR_STUDIO_VERSION) return [];
    const kind = studioScriptKind(definition.source);
    if (!kind || (kind === 'parent' && (scope === 'module' || scope === 'parent'))) return [];
    return [{ ...definition, kind }];
  });
  if (!options.length) return null;
  const selected = options.find((option) => option.id === selectedId);
  const used = new Set(studioScriptReferences(draft.source).map(({ alias }) => alias));
  const alias = customAlias ?? (selected ? suggestedAlias(selected.name, selected.kind, used) : '');
  const contract = studioBehaviorLanguageContract();
  const validAlias =
    /^[\p{L}_][\p{L}\p{N}_]*$/u.test(alias) &&
    alias.length <= BEHAVIOR_LIMITS.parameterNameLength &&
    !used.has(alias) &&
    !contract.keywords.has(alias) &&
    !contract.parameterTypes.some((type) => type !== 'decimal' && type === alias) &&
    !studioReservedBuiltinNames.some((name) => name === alias);
  const reference =
    selected &&
    (selected.kind === 'module'
      ? `use ${JSON.stringify(selected.id)} as ${alias}`
      : `instance ${alias} = new ${JSON.stringify(selected.id)}`);
  const next = reference && insertReference(draft.source, reference);
  const functions = new Map<string, string>();
  if (selected) {
    for (const script of studioScriptLineage(selected, definitions)) {
      for (const line of script.source.split(behaviorLineBreak)) {
        const declaration = line.trim().match(/^function\s+([^\s(]+)(.*)$/u);
        if (declaration)
          functions.set(declaration[1], alias + '.' + declaration[1] + declaration[2]);
      }
    }
  }
  return (
    <div className="studio-behavior-source">
      <label>
        Shared script
        <select
          value={selected?.id ?? ''}
          disabled={disabled}
          onChange={(event) => {
            setSelectedId(event.currentTarget.value);
            setCustomAlias(undefined);
          }}
        >
          <option value="">Choose a saved script</option>
          {options.map(({ id, name, kind }) => (
            <option key={id} value={id}>
              {name} · {studioScriptLabels[kind]}
              {options.some(
                (other) => other.id !== id && other.name === name && other.kind === kind,
              )
                ? ` · ${id}`
                : ''}
            </option>
          ))}
        </select>
      </label>
      {selected && (
        <>
          <label>
            {selected.kind === 'parent' ? 'Instance name' : 'Module alias'}
            <input
              value={alias}
              disabled={disabled}
              maxLength={BEHAVIOR_LIMITS.parameterNameLength}
              aria-invalid={!validAlias}
              onChange={(event) => setCustomAlias(event.currentTarget.value)}
            />
          </label>
          {!validAlias && (
            <p>Use a unique identifier. Keywords and built-in function names are reserved.</p>
          )}
          <pre>
            <code>{[reference, ...functions.values()].join('\n')}</code>
          </pre>
          <div className="studio-behavior-actions">
            <button
              type="button"
              className="studio-action-icon"
              aria-label="Insert reference"
              title="Insert reference"
              disabled={
                disabled || !validAlias || !next || next.length > behaviorDocumentLimits.source
              }
              onClick={() => {
                if (!next) return;
                onInsert(next);
                setSelectedId('');
                setCustomAlias(undefined);
              }}
            >
              <Link2 size={16} aria-hidden="true" />
            </button>
            <small>
              {selected.kind === 'parent'
                ? 'Insert a new parent instance'
                : 'Insert a module reference'}
            </small>
          </div>
        </>
      )}
    </div>
  );
}
