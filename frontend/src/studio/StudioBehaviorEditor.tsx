import { useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useStore } from 'zustand';
import { BehaviorParameter } from '../behaviors/BehaviorBindings';
import { BehaviorDiagnosticMessage } from '../behaviors/BehaviorDiagnosticMessage';
import {
  behaviorDocumentLimits,
  getBehaviorLibrary,
  type BehaviorDefinition,
  type BehaviorParameters,
} from '../behaviors/document';
import { behaviorEditAllowed } from '../behaviors/interaction';
import {
  BEHAVIOR_STUDIO_VERSION,
  compileBehavior,
  compileStudioBehavior,
  validateBehaviorBindings,
  type BehaviorStudioScope,
} from '../behaviors/language';
import {
  approveBehaviorSource,
  behaviorTrust,
  canRunBehavior,
  revokeBehaviorSource,
} from '../behaviors/trust';
import type { Graph } from '../model/types';
import { useEditor } from '../state/editor';
import { workspace } from '../storage/workspace';
import './behavior-editor.css';

export interface StudioBehaviorBindingInput {
  id: string;
  definitionId: string;
  enabled: boolean;
  parameters: BehaviorParameters;
}

export interface StudioBehaviorEditorProps {
  graph: Graph;
  scope: BehaviorStudioScope;
  targetLabel: string;
  bindings: readonly StudioBehaviorBindingInput[];
  disabled?: boolean;
  selectionRequest?: { definitionId: string };
  onSaveDefinition: (definition: BehaviorDefinition) => void | Promise<void>;
  onSetBinding: (binding: StudioBehaviorBindingInput) => void | Promise<void>;
  onRemoveBinding: (id: string) => void | Promise<void>;
}

type Draft = {
  id: string;
  name: string;
  source: string;
  original?: BehaviorDefinition;
};

function exactSource(definition: BehaviorDefinition | undefined, reviewed: BehaviorDefinition) {
  return (
    definition?.id === reviewed.id &&
    definition.version === reviewed.version &&
    definition.source === reviewed.source
  );
}

export async function reviewSavedStudioSource(
  diagramId: string,
  reviewed: BehaviorDefinition,
  scope: BehaviorStudioScope | 'simulation',
) {
  const trustScope = behaviorTrust.getState().scope;
  const operation = await workspace.repo.db.captureOperation();
  try {
    await workspace.settled();
    const saved = await operation.storage.graph(diagramId);
    await operation.check();
    const graph = useEditor.getState().graph;
    const persisted =
      saved && getBehaviorLibrary(saved).definitions.find(({ id }) => id === reviewed.id);
    const current = graph
      ? getBehaviorLibrary(graph).definitions.find(({ id }) => id === reviewed.id)
      : undefined;
    const compiled =
      scope === 'simulation'
        ? compileBehavior(reviewed.source, reviewed.version)
        : compileStudioBehavior(reviewed.source, reviewed.version, scope);
    if (
      graph?.diagram.id !== diagramId ||
      behaviorTrust.getState().scope !== trustScope ||
      !behaviorEditAllowed(diagramId) ||
      !exactSource(persisted, reviewed) ||
      !exactSource(current, reviewed) ||
      !compiled.ok ||
      (scope === 'simulation' && !compiled.program.contexts.includes('simulation'))
    ) {
      throw new Error(
        'The saved source or workspace changed. Review the current definition again.',
      );
    }
    approveBehaviorSource(diagramId, reviewed);
    if (!canRunBehavior(diagramId, reviewed))
      throw new Error('Open the saved Studio project before allowing its source.');
  } finally {
    operation.dispose();
  }
}

export function StudioBehaviorEditor({
  graph,
  scope,
  targetLabel,
  bindings,
  disabled = false,
  selectionRequest,
  onSaveDefinition,
  onSetBinding,
  onRemoveBinding,
}: StudioBehaviorEditorProps) {
  const diagramId = graph.diagram.id;
  const { definitions } = getBehaviorLibrary(graph);
  const grants = useStore(behaviorTrust, ({ grants }) => grants);
  const versions = useMemo(
    () =>
      definitions
        .filter(({ version }) => version === BEHAVIOR_STUDIO_VERSION)
        .map((definition) => ({
          definition,
          compiled: compileStudioBehavior(definition.source, definition.version, scope),
          draft: definition.draftSource
            ? compileStudioBehavior(definition.draftSource, definition.version, scope)
            : undefined,
        })),
    [definitions, scope],
  );
  const choices = versions.filter(
    ({ compiled, draft, definition }) =>
      compiled.ok ||
      draft?.ok ||
      bindings.some(({ definitionId }) => definitionId === definition.id),
  );
  const [selectedId, setSelectedId] = useState('');
  const [draft, setDraft] = useState<Draft>();
  const [review, setReview] = useState<BehaviorDefinition>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const savedBehavior = useRef<HTMLSelectElement>(null);
  const handledSelection = useRef<StudioBehaviorEditorProps['selectionRequest']>(undefined);
  const requestedId = choices.find(
    ({ definition }) => definition.id === selectionRequest?.definitionId,
  )?.definition.id;
  const selected = choices.find(({ definition }) => definition.id === selectedId);
  const selectedDefinition = selected?.definition;
  const approved = !!selectedDefinition && canRunBehavior(diagramId, selectedDefinition);
  const draftCheck = useMemo(
    () => draft && compileStudioBehavior(draft.source, BEHAVIOR_STUDIO_VERSION, scope),
    [draft?.source, scope],
  );
  const busy = disabled || pending;

  useLayoutEffect(() => {
    if (!requestedId || pending || selectionRequest === handledSelection.current) return;
    handledSelection.current = selectionRequest;
    setSelectedId(requestedId);
    setDraft(undefined);
    setReview(undefined);
    setError('');
    const target = savedBehavior.current;
    if (target && !target.disabled && !target.closest('[hidden], [inert]')) target.focus();
  }, [pending, requestedId, selectionRequest]);

  function perform(action: () => void | Promise<void>) {
    if (busy) return;
    setPending(true);
    setError('');
    void (async () => {
      try {
        await action();
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause));
      } finally {
        setPending(false);
      }
    })();
  }

  function save(event: FormEvent) {
    event.preventDefault();
    if (!draft || !draft.name.trim() || !draftCheck?.ok) return;
    perform(async () => {
      const current = definitions.find(({ id }) => id === draft.id);
      if (
        draft.original &&
        (!exactSource(current, draft.original) ||
          current?.draftSource !== draft.original.draftSource ||
          current?.name !== draft.original.name)
      ) {
        throw new Error('The definition changed. Open the saved source and edit it again.');
      }
      const definition = {
        id: draft.id,
        name: draft.name.trim(),
        version: BEHAVIOR_STUDIO_VERSION,
        source: draft.source,
      };
      await onSaveDefinition(definition);
      setSelectedId(definition.id);
      setDraft(undefined);
      setReview(undefined);
    });
  }

  function attach() {
    if (!selectedDefinition || !selected?.compiled.ok) return;
    const parameters = {};
    const configured = validateBehaviorBindings(selected.compiled.program, parameters).ok;
    perform(() =>
      onSetBinding({
        id: crypto.randomUUID(),
        definitionId: selectedDefinition.id,
        enabled: approved && configured,
        parameters,
      }),
    );
  }

  return (
    <section
      className="studio-behavior-editor"
      aria-label={`${scope === 'frame' ? 'Frame' : 'Sprite'} Behaviors for ${targetLabel}`}
    >
      <h3>{scope === 'frame' ? 'Frame Behaviors' : 'Sprite Behaviors'}</h3>
      <label>
        Saved Behavior
        <select
          ref={savedBehavior}
          data-studio-request-focus={requestedId ? '' : undefined}
          value={selectedDefinition?.id ?? ''}
          disabled={busy}
          onChange={(event) => {
            setSelectedId(event.target.value);
            setDraft(undefined);
            setReview(undefined);
            setError('');
          }}
        >
          <option value="">Choose a Behavior</option>
          {choices.map(({ definition }) => (
            <option value={definition.id} key={definition.id}>
              {definition.name}
            </option>
          ))}
        </select>
      </label>
      <div className="studio-behavior-actions">
        <button
          type="button"
          disabled={busy || definitions.length >= behaviorDocumentLimits.definitions}
          onClick={() => {
            setSelectedId('');
            setDraft({
              id: crypto.randomUUID(),
              name: '',
              source: `on ${scope === 'sprite' ? 'spriteEntered' : 'frameEntered'}\nend`,
            });
            setReview(undefined);
            setError('');
          }}
        >
          New Behavior
        </button>
        {selectedDefinition && (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setDraft({
                ...selectedDefinition,
                source: selectedDefinition.draftSource ?? selectedDefinition.source,
                original: selectedDefinition,
              });
              setReview(undefined);
              setError('');
            }}
          >
            Edit source
          </button>
        )}
        {selected?.compiled.ok && !approved && (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setReview(selected.definition);
              setDraft(undefined);
              setError('');
            }}
          >
            Review saved source
          </button>
        )}
        {selectedDefinition && grants.has(selectedDefinition.id) && (
          <button
            type="button"
            disabled={busy}
            onClick={() => revokeBehaviorSource(diagramId, selectedDefinition.id)}
          >
            Revoke execution trust
          </button>
        )}
        <button
          type="button"
          disabled={
            busy ||
            !selected?.compiled.ok ||
            bindings.some(({ definitionId }) => definitionId === selectedId)
          }
          onClick={attach}
        >
          Attach Behavior
        </button>
      </div>
      {draft && (
        <form
          className="studio-behavior-source"
          onSubmit={save}
          aria-label="Edit Studio Behavior source"
        >
          <label>
            Name{' '}
            <input
              value={draft.name}
              required
              maxLength={behaviorDocumentLimits.name}
              disabled={busy}
              onChange={(event) => setDraft({ ...draft, name: event.target.value })}
            />
          </label>
          <label>
            Visual Nerve Script · v{BEHAVIOR_STUDIO_VERSION}
            <textarea
              value={draft.source}
              rows={7}
              maxLength={behaviorDocumentLimits.source}
              spellCheck={false}
              autoCapitalize="off"
              disabled={busy}
              onChange={(event) => setDraft({ ...draft, source: event.target.value })}
            />
          </label>
          {draftCheck && !draftCheck.ok && (
            <BehaviorDiagnosticMessage diagnostic={draftCheck.error} />
          )}
          <div className="studio-behavior-actions">
            <button type="submit" disabled={busy || !draft.name.trim() || !draftCheck?.ok}>
              Save source
            </button>
            <button type="button" disabled={busy} onClick={() => setDraft(undefined)}>
              Cancel editing
            </button>
          </div>
        </form>
      )}
      {review && (
        <div className="studio-behavior-source" role="group" aria-label={`Review ${review.name}`}>
          <p>Allow this exact source to run while this project is open in this tab.</p>
          <pre>
            <code>{review.source}</code>
          </pre>
          <div className="studio-behavior-actions">
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                perform(async () => {
                  await reviewSavedStudioSource(diagramId, review, scope);
                  setReview(undefined);
                })
              }
            >
              Allow saved source
            </button>
            <button type="button" disabled={busy} onClick={() => setReview(undefined)}>
              Cancel review
            </button>
          </div>
        </div>
      )}
      {error && (
        <p className="behavior-diagnostic" role="alert">
          {error}
        </p>
      )}
      {bindings.map((binding) => {
        const definition = versions.find(
          (candidate) => candidate.definition.id === binding.definitionId,
        );
        const configured =
          !!definition?.compiled.ok &&
          validateBehaviorBindings(definition.compiled.program, binding.parameters);
        const reviewed = !!definition && canRunBehavior(diagramId, definition.definition);
        return (
          <fieldset className="studio-behavior-instance" key={binding.id} disabled={busy}>
            <legend>{definition?.definition.name ?? 'Unavailable Behavior'}</legend>
            <label className="studio-behavior-checkbox">
              <input
                type="checkbox"
                checked={binding.enabled}
                disabled={!binding.enabled && (!configured || !configured.ok || !reviewed)}
                onChange={(event) => {
                  const enabled = event.target.checked;
                  perform(() => onSetBinding({ ...binding, enabled }));
                }}
              />
              Enabled
            </label>
            {definition?.compiled.ok && !reviewed && (
              <p>Review the saved source to run this Behavior.</p>
            )}
            {definition?.compiled.ok &&
              definition.compiled.program.parameters.map((parameter) => (
                <BehaviorParameter
                  key={parameter.name}
                  graph={graph}
                  simulation={false}
                  parameter={parameter}
                  value={
                    Object.hasOwn(binding.parameters, parameter.name)
                      ? binding.parameters[parameter.name]
                      : parameter.defaultValue
                  }
                  onChange={(value) => {
                    const parameters = { ...binding.parameters };
                    if (value === undefined) delete parameters[parameter.name];
                    else
                      Object.defineProperty(parameters, parameter.name, {
                        value,
                        enumerable: true,
                        writable: true,
                        configurable: true,
                      });
                    perform(() => onSetBinding({ ...binding, parameters }));
                  }}
                />
              ))}
            {configured && !configured.ok && (
              <BehaviorDiagnosticMessage diagnostic={configured.error} />
            )}
            {definition && !definition.compiled.ok && (
              <BehaviorDiagnosticMessage diagnostic={definition.compiled.error} />
            )}
            <button type="button" onClick={() => perform(() => onRemoveBinding(binding.id))}>
              Remove Behavior
            </button>
          </fieldset>
        );
      })}
    </section>
  );
}
