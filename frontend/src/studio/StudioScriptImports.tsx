import { Link2 } from 'lucide-react';
import { useState } from 'react';
import { behaviorDocumentLimits, type BehaviorDefinition } from '../behaviors/document';
import {
  BEHAVIOR_LIMITS,
  BEHAVIOR_STUDIO_VERSION,
  studioBehaviorLanguageContract,
} from '../behaviors/language-contract';
import { behaviorLineBreak } from '../behaviors/source-lexer';
import {
  studioScriptKind,
  studioScriptReferences,
  type StudioScriptKind,
} from '../behaviors/studio-scripts';
import { studioBuiltinNames } from '../behaviors/studio-values';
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

export function StudioScriptImports({
  definitions,
  scope,
  draft,
  disabled,
  onInsert,
}: {
  definitions: readonly BehaviorDefinition[];
  scope: StudioScriptScope;
  draft: { id: string; source: string };
  disabled: boolean;
  onInsert: (source: string) => void;
}) {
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
    !studioBuiltinNames.some((name) => name === alias);
  const reference =
    selected &&
    (selected.kind === 'module'
      ? `use ${JSON.stringify(selected.id)} as ${alias}`
      : `instance ${alias} = new ${JSON.stringify(selected.id)}`);
  const next = reference && insertReference(draft.source, reference);
  const functions = selected?.source
    .split(behaviorLineBreak)
    .map((line) => line.trim())
    .filter((line) => /^function\s+/u.test(line))
    .map((line) => line.replace(/^function\s+/u, `${alias}.`));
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
            <code>{[reference, ...(functions ?? [])].join('\n')}</code>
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
