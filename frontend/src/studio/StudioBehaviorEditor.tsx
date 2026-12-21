import { FilePlus2, Link2, Pencil, RotateCcw, X } from 'lucide-react';
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useStore } from 'zustand';
import { BehaviorParameter } from '../behaviors/BehaviorBindings';
import { BehaviorDiagnosticMessage } from '../behaviors/BehaviorDiagnosticMessage';
import { BehaviorCodeEditor } from '../behaviors/BehaviorSource';
import { classicKeyHandlers } from '../behaviors/source-tools';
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
} from '../behaviors/language';
import { studioScriptClosure, studioScriptKind } from '../behaviors/studio-scripts';
import { studioBehaviorLanguageContract } from '../behaviors/language-contract';
import {
  approveBehaviorSource,
  behaviorTrust,
  canRunBehavior,
  revokeBehaviorSource,
} from '../behaviors/trust';
import { Modal } from '../components/Modal';
import type { Graph } from '../model/types';
import { useEditor } from '../state/editor';
import { workspace } from '../storage/workspace';
import type {
  StudioBehaviorBinding,
  StudioBehaviorBindingEdit,
  StudioScriptScope,
} from './behavior-authoring';
import { studioScriptLabels } from './cast-behaviors';
import { StudioScriptImports } from './StudioScriptImports';
import {
  handlesAudioCastEvent,
  isAudioCastEvent,
  isStudioGifCommand,
  studioBehaviorMediaCatalog,
  studioBehaviorMediaReferences,
} from './behavior-media';
import { studioFieldParameterRoles, studioPointTextIds } from './behavior-reference-remap';
import {
  studioEditableFieldIds,
  studioExploreParameters,
  studioMarkerParameters,
  studioSpriteTargetRoles,
} from './behavior-references';
import { getStudioProject, type StudioMarker } from './document';
import { scoreMarkerOptions } from './score-marker-options';
import { useStudioDraftSave } from './useStudioDraftSave';
import './behavior-editor.css';

export interface StudioBehaviorEditorProps {
  graph: Graph;
  scope: StudioScriptScope;
  spanScope?: boolean;
  audioCast?: boolean;
  targetLabel: string;
  bindings: readonly StudioBehaviorBinding[];
  disabled?: boolean;
  selectionRequest?: { definitionId?: string; bindingId?: string; editSource?: boolean };
  focusRequest?: object;
  sourceOnly?: { definition?: BehaviorDefinition; close: () => void };
  retainedDraft?: { drafts: Map<string, StudioBehaviorDraft>; key: string };
  onSaveDefinition: (
    definition: BehaviorDefinition,
    scope: StudioScriptScope,
    original?: BehaviorDefinition,
  ) => void | Promise<void>;
  onSaveAndAttach?: (definition: BehaviorDefinition) => void | Promise<void>;
  onEditBinding?: (edit: StudioBehaviorBindingEdit) => void | Promise<void>;
  activationPreset?: {
    markers: readonly Pick<StudioMarker, 'id' | 'name'>[];
  };
}

type BindingDraft = { edit: StudioBehaviorBindingEdit; onCommit?: () => void };

const markerActivation = {
  name: 'Go to marker on activation',
  source: 'parameter target as text\n\non spriteActivated\n  go to marker target\nend',
};
const opacityActivation = {
  name: 'Set opacity on activation',
  source:
    'parameter amount as number\n\non spriteActivated\n  set opacity of sprite to amount\nend',
};

const mediaSpriteLabels = {
  vector: { label: 'Vector', subject: 'vector sprite' },
  panorama: { label: 'Panorama', subject: 'panorama sprite' },
  gif: { label: 'GIF', subject: 'GIF sprite' },
  video: { label: 'Video', subject: 'video sprite' },
} as const;

function mediaSpriteKind(reference: ReturnType<typeof studioBehaviorMediaReferences>[number]) {
  if (reference.kind === 'vectorSpriteTarget') return 'vector';
  if (reference.kind === 'panoramaTarget') return 'panorama';
  return isStudioGifCommand(reference) ? 'gif' : 'video';
}

function ReferencePicker({
  label,
  subject,
  options,
  value,
  usesDefault,
  disabled,
  onChange,
}: {
  label: string;
  subject:
    | 'Explore control'
    | 'Score marker'
    | (typeof mediaSpriteLabels)[keyof typeof mediaSpriteLabels]['subject'];
  options: ReadonlyMap<string, string>;
  value: string | number | boolean | undefined;
  usesDefault?: boolean;
  disabled?: boolean;
  onChange: (id: string) => void;
}) {
  const selected = typeof value === 'string' && options.has(value) ? value : '';
  const prompt =
    value !== undefined && !selected
      ? `Unavailable ${subject}`
      : options.size
        ? subject === 'Explore control'
          ? 'Choose an Explore control'
          : `Choose a ${subject}`
        : `No saved ${subject}s`;
  return (
    <label>
      {label}
      <select
        value={selected}
        disabled={disabled || !options.size}
        onChange={(event) => {
          const id = event.currentTarget.value;
          if (options.has(id)) onChange(id);
        }}
      >
        <option value="" disabled>
          {prompt}
        </option>
        {[...options].map(([id, label]) => (
          <option value={id} key={id}>
            {label}
            {usesDefault && id === selected ? ' (default)' : ''}
          </option>
        ))}
      </select>
    </label>
  );
}

function FieldTargetPicker({
  name,
  role,
  options,
  value,
  defaultValue,
  onChange,
}: {
  name: string;
  role: 'focus' | 'read' | 'point';
  options: ReadonlyMap<string, string>;
  value: BehaviorParameters[string] | undefined;
  defaultValue: BehaviorParameters[string] | undefined;
  onChange: (id: string | undefined) => void;
}) {
  const saved = value ?? defaultValue;
  const selected = typeof saved === 'string' && options.has(saved) ? saved : '';
  const fallback = typeof defaultValue === 'string' && options.get(defaultValue);
  const subject = role === 'point' ? 'text sprite' : 'editable field';
  return (
    <label>
      {role === 'point' ? 'Text sprite' : role === 'focus' ? 'Field focus' : 'Editable field'} ·{' '}
      {name}
      <select
        value={selected}
        disabled={!options.size}
        onChange={(event) => {
          const id = event.currentTarget.value;
          if (id === 'default' && fallback) onChange(undefined);
          else if (options.has(id)) onChange(id);
        }}
      >
        <option value="" disabled>
          {saved !== undefined && !selected
            ? `Unavailable ${subject}`
            : !options.size
              ? `No ${subject}s`
              : role === 'focus'
                ? 'Choose field focus'
                : role === 'point'
                  ? 'Choose a text sprite'
                  : 'Choose an editable field'}
        </option>
        {value !== undefined && fallback && (
          <option value="default">Use default · {fallback}</option>
        )}
        {[...options].map(([id, label]) => (
          <option value={id} key={id}>
            {label}
            {value === undefined && id === defaultValue ? ' (default)' : ''}
          </option>
        ))}
      </select>
    </label>
  );
}

function ActivationOpacityForm({
  value,
  create,
  disabled,
  onApply,
}: {
  value?: number;
  create?: boolean;
  disabled?: boolean;
  onApply: (amount: number) => void;
}) {
  return (
    <form
      className="studio-behavior-source"
      onSubmit={(event) => {
        event.preventDefault();
        const field = event.currentTarget.elements.namedItem('amount');
        if (!(field instanceof HTMLInputElement) || !field.reportValidity()) return;
        const amount = field.valueAsNumber;
        if (Number.isFinite(amount) && amount >= 0 && amount <= 100) onApply(amount);
      }}
    >
      <label>
        Activation opacity (%)
        <input
          type="number"
          name="amount"
          min={0}
          max={100}
          step="any"
          required
          defaultValue={value}
          disabled={disabled}
        />
      </label>
      <button type="submit" disabled={disabled}>
        {create ? 'Add opacity activation Behavior' : 'Save activation opacity'}
      </button>
    </form>
  );
}

export type StudioBehaviorDraft = {
  id: string;
  name: string;
  source: string;
  original?: BehaviorDefinition;
};

function studioBehaviorStarterSource(scope: StudioScriptScope, audioCast = false) {
  if (scope === 'cast') return audioCast ? 'on castCuePassed\nend' : 'on castMessage\nend';
  if (scope === 'module')
    return `module

function double(value as number) as number
  return value * 2
end function`;
  if (scope === 'parent')
    return `parent

property total as number = 0

function bump(amount as number) as number
  set total to total + amount
  return total
end function`;
  return `on ${scope === 'movie' ? 'startMovie' : `${scope}Entered`}\nend`;
}

function sourceDraft(
  scope: StudioScriptScope,
  definition?: BehaviorDefinition,
  audioCast?: boolean,
): StudioBehaviorDraft {
  return definition
    ? { ...definition, source: definition.draftSource ?? definition.source, original: definition }
    : { id: crypto.randomUUID(), name: '', source: studioBehaviorStarterSource(scope, audioCast) };
}

function exactSource(definition: BehaviorDefinition | undefined, reviewed: BehaviorDefinition) {
  return (
    definition?.id === reviewed.id &&
    definition.version === reviewed.version &&
    definition.source === reviewed.source
  );
}

type ScriptReview = {
  definition: BehaviorDefinition;
  dependencies: BehaviorDefinition[];
};

function reviewSnapshot(
  definition: BehaviorDefinition,
  definitions: readonly BehaviorDefinition[],
): ScriptReview {
  const ids = studioScriptClosure(definitions, [definition.id]);
  return {
    definition,
    dependencies: definitions.filter(({ id }) => id !== definition.id && ids.has(id)),
  };
}

function matchingReview(
  definitions: readonly BehaviorDefinition[],
  reviewed: readonly BehaviorDefinition[],
) {
  const ids = studioScriptClosure(definitions, [reviewed[0].id]);
  return (
    ids.size === reviewed.length &&
    reviewed.every(
      (source) =>
        ids.delete(source.id) &&
        exactSource(
          definitions.find(({ id }) => id === source.id),
          source,
        ),
    )
  );
}

export async function reviewSavedStudioSource(
  diagramId: string,
  reviewed: BehaviorDefinition,
  scope: StudioScriptScope | 'simulation',
  dependencies: readonly BehaviorDefinition[] = [],
) {
  const trustScope = behaviorTrust.getState().scope;
  const operation = await workspace.repo.db.captureOperation();
  try {
    await workspace.settled();
    const saved = await operation.storage.graph(diagramId);
    await operation.check();
    const graph = useEditor.getState().graph;
    const sources = [reviewed, ...dependencies];
    const persisted = saved && getBehaviorLibrary(saved).definitions;
    const current = graph && getBehaviorLibrary(graph).definitions;
    const compiled =
      scope === 'simulation'
        ? compileBehavior(reviewed.source, reviewed.version)
        : compileStudioBehavior(reviewed.source, reviewed.version, scope, current ?? []);
    if (
      graph?.diagram.id !== diagramId ||
      behaviorTrust.getState().scope !== trustScope ||
      !behaviorEditAllowed(diagramId) ||
      !persisted ||
      !matchingReview(persisted, sources) ||
      !current ||
      !matchingReview(current, sources) ||
      !compiled.ok ||
      (scope === 'simulation' && !compiled.program.contexts.includes('simulation'))
    ) {
      throw new Error(
        'The saved source or workspace changed. Review the current definition again.',
      );
    }
    for (const source of sources) approveBehaviorSource(diagramId, source);
    if (!sources.every((source) => canRunBehavior(diagramId, source)))
      throw new Error('Open the saved Studio project before allowing its source.');
  } finally {
    operation.dispose();
  }
}

export function StudioBehaviorEditor({
  graph,
  scope: initialScope,
  spanScope,
  audioCast = false,
  targetLabel,
  bindings,
  disabled = false,
  selectionRequest,
  focusRequest,
  sourceOnly,
  retainedDraft,
  onSaveDefinition,
  onSaveAndAttach,
  onEditBinding,
  activationPreset,
}: StudioBehaviorEditorProps) {
  const [sourceScope, setSourceScope] = useState(initialScope);
  const scope = sourceOnly ? sourceScope : initialScope;
  const isSourceOnly = !!sourceOnly;
  const diagramId = graph.diagram.id;
  const { definitions } = getBehaviorLibrary(graph);
  const project = useMemo(() => getStudioProject(graph), [graph]);
  const markerOptions = useMemo(
    () => scoreMarkerOptions(project?.markers, project?.scenes),
    [project],
  );
  const sprites = project?.sprites ?? [];
  const fieldOptions = useMemo(() => {
    const ids = project && studioEditableFieldIds(project);
    const textIds = project && studioPointTextIds(project);
    const fields = project?.sprites.filter(({ id }) => textIds?.has(id)) ?? [];
    const names = new Set(['Score', 'Disabled']);
    const repeated = new Set<string>();
    for (const { name } of fields) {
      if (names.has(name)) repeated.add(name);
      names.add(name);
    }
    const defaults = new Map(
      project?.cast.map(({ id, content }) => [id, content.kind === 'text' && content.editable]),
    );
    const point = new Map<string, string>();
    const read = new Map<string, string>();
    for (const { name, id, castId, editable } of fields) {
      const label = repeated.has(name) ? `${name} · ${id}` : name;
      point.set(id, label);
      if (ids?.has(id))
        read.set(id, (editable ?? defaults.get(castId)) ? label : `${label} · starts read-only`);
    }
    const focus = new Map([['score', 'Score'], ['disabled', 'Disabled'], ...read]);
    return { read, focus, point };
  }, [project]);
  const exploreOptions = useMemo(() => {
    const controls = project?.exploreControls ?? [];
    const labels = new Map<string, number>();
    for (const { label } of controls) labels.set(label, (labels.get(label) ?? 0) + 1);
    return new Map(
      controls.map(({ id, label }) => [
        id,
        (labels.get(label) ?? 0) > 1 ? `${label} · ${id}` : label,
      ]),
    );
  }, [project]);
  const spriteNames = new Map<string, number>();
  for (const { name } of sprites) spriteNames.set(name, (spriteNames.get(name) ?? 0) + 1);
  const mediaTargets = useMemo(
    () =>
      project &&
      (project.mediaAssets?.length ||
        project.cast.some(
          ({ content }) =>
            content.kind === 'animatedGif' ||
            content.kind === 'panorama' ||
            content.kind === 'vector',
        ))
        ? studioBehaviorMediaCatalog(project.cast, project.mediaAssets, project.sprites)
        : undefined,
    [project],
  );
  const mediaOptions = {
    panorama: new Map<string, string>(),
    vector: new Map<string, string>(),
    video: new Map<string, string>(),
    gif: new Map<string, string>(),
  };
  if (mediaTargets)
    for (const { id, name } of sprites) {
      const label = (spriteNames.get(name) ?? 0) > 1 ? `${name} · ${id}` : name;
      if (mediaTargets.vectorSprites.has(id)) mediaOptions.vector.set(id, label);
      if (mediaTargets.panoramaSprites.has(id)) mediaOptions.panorama.set(id, label);
      if (mediaTargets.videoSprites.has(id)) mediaOptions.video.set(id, label);
      if (mediaTargets.gifSprites.has(id)) mediaOptions.gif.set(id, label);
    }
  const grants = useStore(behaviorTrust, ({ grants }) => grants);
  const scriptApproved = (script: BehaviorDefinition) => {
    if (!canRunBehavior(diagramId, script)) return false;
    for (const id of studioScriptClosure(definitions, [script.id])) {
      const source = definitions.find((definition) => definition.id === id);
      if (!source || !canRunBehavior(diagramId, source)) return false;
    }
    return true;
  };
  const versions = useMemo(
    () =>
      isSourceOnly
        ? []
        : definitions
            .filter(
              ({ version, source }) =>
                version === BEHAVIOR_STUDIO_VERSION && !studioScriptKind(source),
            )
            .map((definition) => {
              const compiled = compileStudioBehavior(
                definition.source,
                definition.version,
                scope,
                definitions,
              );
              return {
                definition,
                compiled,
                markerTargets: compiled.ok ? studioMarkerParameters(compiled.program) : undefined,
                fieldTargets: compiled.ok ? studioFieldParameterRoles(compiled.program) : undefined,
                mediaTargets: compiled.ok
                  ? new Map(
                      studioBehaviorMediaReferences(compiled.program).flatMap((statement) =>
                        'target' in statement && statement.target.kind === 'parameter'
                          ? [[statement.target.name, mediaSpriteKind(statement)] as const]
                          : [],
                      ),
                    )
                  : undefined,
                exploreTargets: compiled.ok
                  ? new Set(studioExploreParameters(compiled.program).map(({ name }) => name))
                  : undefined,
                draft: definition.draftSource
                  ? compileStudioBehavior(
                      definition.draftSource,
                      definition.version,
                      scope,
                      definitions,
                    )
                  : undefined,
              };
            }),
    [definitions, scope, isSourceOnly],
  );
  const choices = versions.filter(
    ({ compiled, draft, definition }) =>
      (compiled.ok && (!audioCast || handlesAudioCastEvent(compiled.program))) ||
      (draft?.ok && (!audioCast || handlesAudioCastEvent(draft.program))) ||
      bindings.some(({ definitionId }) => definitionId === definition.id),
  );
  const [selectedId, setSelectedId] = useState('');
  const { drafts, key: draftKey } = retainedDraft ?? {};
  const [draft, setDraft] = useState<StudioBehaviorDraft | undefined>(() =>
    sourceOnly
      ? sourceDraft(scope, sourceOnly.definition)
      : retainedDraft?.drafts.get(retainedDraft.key),
  );
  const [review, setReview] = useState<ScriptReview>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [bindingDraft, setBindingDraft] = useState<BindingDraft>();
  const [discardedBinding, setDiscardedBinding] = useState<{ id: string; key: number }>();
  const bindingSave = useStudioDraftSave('The Behavior edit could not be saved.');
  const [activationMarkerId, setActivationMarkerId] = useState('');
  const savedBehavior = useRef<HTMLSelectElement>(null);
  const requestedBindingField = useRef<HTMLFieldSetElement>(null);
  const draftSourceField = useRef<HTMLTextAreaElement>(null);
  const handledSelection = useRef<StudioBehaviorEditorProps['selectionRequest']>(undefined);
  const requestedDefinition = choices.find(
    ({ definition }) => definition.id === selectionRequest?.definitionId,
  )?.definition;
  const requestedId = requestedDefinition?.id;
  const requestedBindingId = bindings.find(
    ({ id, definitionId }) => id === selectionRequest?.bindingId && definitionId === requestedId,
  )?.id;
  const selected = choices.find(({ definition }) => definition.id === selectedId);
  const selectedDefinition = selected?.definition;
  const approved = !!selectedDefinition && scriptApproved(selectedDefinition);
  const draftCheck = useMemo(
    () =>
      draft &&
      compileStudioBehavior(
        draft.source,
        BEHAVIOR_STUDIO_VERSION,
        scope,
        definitions.map((item) =>
          item.id === draft.id ? { ...item, source: draft.source } : item,
        ),
      ),
    [draft?.source, draft?.id, scope, definitions],
  );
  const busy = disabled || pending || bindingSave.saving || !!bindingSave.error;
  const missingAudioEvent =
    audioCast && draftCheck?.ok && !handlesAudioCastEvent(draftCheck.program);
  const presets = scope === 'sprite' ? activationPreset : undefined;
  const savedPreset = (source: string) =>
    presets &&
    definitions.find(
      (definition) =>
        definition.version === BEHAVIOR_STUDIO_VERSION && definition.source === source,
    );
  const savedMarkerPreset = savedPreset(markerActivation.source);
  const savedOpacityPreset = savedPreset(opacityActivation.source);
  const presetAttached = (definition?: BehaviorDefinition) =>
    !!definition && bindings.some(({ definitionId }) => definitionId === definition.id);
  const atDefinitionLimit = definitions.length >= behaviorDocumentLimits.definitions;
  const showMarkerPreset = !!presets?.markers.length && !presetAttached(savedMarkerPreset);
  const showOpacityPreset = !!presets && !presetAttached(savedOpacityPreset);
  const presetMarker = presets?.markers.find(({ id }) => id === activationMarkerId);

  const openDraft = useCallback(
    (definition?: BehaviorDefinition, keepMatching = false) => {
      setSelectedId(definition?.id ?? '');
      const saved = draftKey === undefined ? undefined : drafts?.get(draftKey);
      setDraft((current) => {
        if (keepMatching && current && current.original?.id === definition?.id) return current;
        if (saved && saved.original?.id === definition?.id) return saved;
        return sourceDraft(scope, definition, audioCast);
      });
      setReview(undefined);
      setError('');
    },
    [draftKey, drafts, scope, audioCast],
  );

  function changeDraft(next: StudioBehaviorDraft) {
    setReview(undefined);
    setDraft(next);
    if (!drafts || draftKey === undefined) return;
    const original = next.original;
    const originalSource = original?.draftSource ?? original?.source;
    if (
      next.name !== (original?.name ?? '') ||
      next.source !== (originalSource ?? studioBehaviorStarterSource(scope, audioCast))
    )
      drafts.set(draftKey, next);
    else drafts.delete(draftKey);
  }

  function discardDraft() {
    setDraft(undefined);
    if (drafts && draftKey !== undefined && drafts.get(draftKey) === draft) drafts.delete(draftKey);
  }

  useLayoutEffect(() => {
    if (
      !selectionRequest ||
      pending ||
      bindingSave.saving ||
      selectionRequest === handledSelection.current
    )
      return;
    if (selectionRequest.definitionId !== undefined && !requestedDefinition) return;
    handledSelection.current = selectionRequest;
    const editSource =
      selectionRequest.editSource &&
      !disabled &&
      (requestedDefinition !== undefined || !atDefinitionLimit);
    if (editSource) {
      openDraft(requestedDefinition, true);
    } else {
      if (!requestedId) return;
      setSelectedId(requestedId);
      setDraft(undefined);
      setReview(undefined);
      setError('');
    }
    const afterRender = editSource
      ? draftSourceField
      : requestedBindingId
        ? requestedBindingField
        : undefined;
    if (afterRender) {
      const request = selectionRequest;
      const frame = requestAnimationFrame(() => {
        const target = afterRender.current;
        if (
          handledSelection.current === request &&
          target &&
          !target.disabled &&
          !target.closest('[hidden], [inert]')
        )
          target.focus();
      });
      return () => cancelAnimationFrame(frame);
    }
    const target = savedBehavior.current;
    if (target && !target.disabled && !target.closest('[hidden], [inert]')) target.focus();
  }, [
    atDefinitionLimit,
    bindingSave.saving,
    disabled,
    openDraft,
    pending,
    requestedBindingId,
    requestedDefinition,
    requestedId,
    selectionRequest,
  ]);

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
    const saveAndAttach =
      !draft.original &&
      !sourceOnly &&
      (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'attach'
        ? onSaveAndAttach
        : undefined;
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
      if (saveAndAttach) await saveAndAttach(definition);
      else await onSaveDefinition(definition, scope, draft.original);
      sourceOnly?.close();
      setSelectedId(definition.id);
      discardDraft();
      setReview(undefined);
    });
  }

  function attach() {
    if (!selectedDefinition || !selected?.compiled.ok) return;
    const parameters = {};
    const configured = validateBehaviorBindings(selected.compiled.program, parameters).ok;
    saveBindingEdit({
      kind: 'attach',
      definition: selectedDefinition,
      binding: {
        id: crypto.randomUUID(),
        definitionId: selectedDefinition.id,
        enabled: approved && configured,
        parameters,
      },
    });
  }

  function addActivation(
    preset: Pick<BehaviorDefinition, 'name' | 'source'>,
    saved: BehaviorDefinition | undefined,
    parameters: BehaviorParameters,
  ) {
    if (!presets || presetAttached(saved) || (!saved && atDefinitionLimit)) return;
    const definition = saved ?? {
      ...preset,
      id: crypto.randomUUID(),
      version: BEHAVIOR_STUDIO_VERSION,
    };
    saveBindingEdit(
      {
        kind: 'attach',
        definition,
        createDefinition: !saved,
        binding: {
          id: crypto.randomUUID(),
          definitionId: definition.id,
          enabled: false,
          parameters,
        },
      },
      () => {
        setSelectedId(definition.id);
        setDraft(undefined);
        setReview(undefined);
      },
    );
  }

  function saveBindingEdit(edit: StudioBehaviorBindingEdit, onCommit?: () => void) {
    if (disabled || pending || !onEditBinding) return;
    setError('');
    void bindingSave.save(
      async () => {
        setBindingDraft({ edit, onCommit });
        await onEditBinding(edit);
      },
      () => {
        setBindingDraft(undefined);
        onCommit?.();
      },
    );
  }

  function discardBindingEdit() {
    if (bindingDraft?.edit.kind === 'parameter') {
      const { id } = bindingDraft.edit.original;
      setDiscardedBinding((current) => ({ id, key: (current?.key ?? 0) + 1 }));
    }
    setBindingDraft(undefined);
    bindingSave.clearError();
    requestAnimationFrame(() => savedBehavior.current?.focus());
  }

  const starterEvents =
    draft && !draft.original && scope !== 'module' && scope !== 'parent'
      ? Object.entries(studioBehaviorLanguageContract().events)
          .filter(
            ([name, event]) =>
              event.context === `studio-${scope}` && (!audioCast || isAudioCastEvent(name)),
          )
          .map(([name]) => (name === 'movieStarted' ? 'startMovie' : name))
          .concat(scope !== 'scene' && !audioCast ? Object.values(classicKeyHandlers) : [])
      : [];
  const starterEvent = starterEvents.find((event) => draft?.source === `on ${event}\nend`);
  const draftForm = draft && (
    <form
      className="studio-behavior-source"
      onSubmit={save}
      aria-label="Edit Studio Behavior source"
    >
      <label>
        Name{' '}
        <input
          data-modal-initial-focus={isSourceOnly ? '' : undefined}
          value={draft.name}
          required
          maxLength={behaviorDocumentLimits.name}
          disabled={busy}
          onChange={(event) => changeDraft({ ...draft, name: event.target.value })}
        />
      </label>
      <BehaviorCodeEditor
        inputRef={draftSourceField}
        studioScope={scope}
        studioDefinitions={definitions.filter((item) => item.id !== draft.id)}
        version={BEHAVIOR_STUDIO_VERSION}
        value={draft.source}
        maxLength={behaviorDocumentLimits.source}
        disabled={busy}
        onChange={(source) => changeDraft({ ...draft, source })}
      />
      {starterEvent && (
        <label>
          Starter event
          <select
            value={starterEvent}
            disabled={busy}
            onChange={(event) =>
              changeDraft({ ...draft, source: `on ${event.currentTarget.value}\nend` })
            }
          >
            {starterEvents.map((event) => (
              <option key={event}>{event}</option>
            ))}
          </select>
        </label>
      )}
      <StudioScriptImports
        definitions={definitions}
        scope={scope}
        draft={draft}
        disabled={busy}
        onInsert={(source, focusEditor = true) => {
          changeDraft({ ...draft, source });
          if (focusEditor) draftSourceField.current?.focus();
        }}
      />
      {draftCheck && !draftCheck.ok && (
        <BehaviorDiagnosticMessage diagnostic={draftCheck.error} studio />
      )}
      {missingAudioEvent && (
        <p role="status">Add castCuePassed or castMediaEnded to attach this script to audio.</p>
      )}
      {sourceOnly && pending && <p role="status">Saving source…</p>}
      <div className="studio-behavior-actions">
        {!draft.original && !sourceOnly && onSaveAndAttach && (
          <button
            type="submit"
            value="attach"
            disabled={busy || !draft.name.trim() || !draftCheck?.ok || missingAudioEvent}
          >
            Save and attach
          </button>
        )}
        <button type="submit" disabled={busy || !draft.name.trim() || !draftCheck?.ok}>
          Save source
        </button>
        <button type="button" disabled={busy} onClick={sourceOnly?.close ?? discardDraft}>
          Cancel editing
        </button>
      </div>
    </form>
  );
  const reviewPanel = review && (
    <div
      className="studio-behavior-source"
      role="group"
      aria-label={`Review ${review.definition.name}`}
    >
      <p>
        {review.dependencies.length
          ? 'Allow this source and all the shared scripts below to run while this project is open in this tab.'
          : 'Allow this exact source to run while this project is open in this tab.'}
      </p>
      <pre>
        <code>{review.definition.source}</code>
      </pre>
      {review.dependencies.map((script) => (
        <div
          key={script.id}
          className="studio-behavior-source"
          role="group"
          aria-label={`Shared script · ${script.name}`}
        >
          <strong>{script.name}</strong>
          <small>{script.id}</small>
          <pre>
            <code>{script.source}</code>
          </pre>
        </div>
      ))}
      <div className="studio-behavior-actions">
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            perform(async () => {
              await reviewSavedStudioSource(
                diagramId,
                review.definition,
                scope,
                review.dependencies,
              );
              setReview(undefined);
            })
          }
        >
          {review.dependencies.length ? 'Allow reviewed sources' : 'Allow saved source'}
        </button>
        <button type="button" disabled={busy} onClick={() => setReview(undefined)}>
          Cancel review
        </button>
      </div>
    </div>
  );
  if (sourceOnly) {
    const saved = sourceOnly.definition;
    return (
      <Modal
        title={sourceOnly.definition ? 'Edit Cast script' : 'New Cast script'}
        close={sourceOnly.close}
        dismissible={!pending}
      >
        <section className="studio-behavior-editor" aria-label="Cast script source">
          <label>
            Script scope
            <select
              value={scope}
              disabled={busy}
              onChange={(event) => {
                const next = event.currentTarget.value as StudioScriptScope;
                if (
                  draft &&
                  !draft.original &&
                  (starterEvent || draft.source === studioBehaviorStarterSource(scope))
                )
                  setDraft({ ...draft, source: studioBehaviorStarterSource(next) });
                setSourceScope(next);
                setReview(undefined);
                setError('');
              }}
            >
              {Object.entries(studioScriptLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {value === 'frame' ? 'Score frame' : label}
                </option>
              ))}
            </select>
          </label>
          {scope === 'cast' && (
            <p>
              Attach this script to a Cast member to handle media cues and playback ending, or
              messages, pointer and keyboard events for its Stage placements.
            </p>
          )}
          {scope === 'module' && (
            <p>
              Share functions between scripts. Choose this module under Shared script in another
              editor.
            </p>
          )}
          {scope === 'parent' && (
            <p>
              Each instance keeps its own properties for the lifetime of the attachment. Insert it
              under Shared script in a Behavior.
            </p>
          )}
          {draftForm}
          {saved && !review && (
            <div className="studio-behavior-actions">
              {draftCheck?.ok && draft?.source === saved.source && !scriptApproved(saved) && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setReview(reviewSnapshot(saved, definitions))}
                >
                  Review saved source
                </button>
              )}
              {canRunBehavior(diagramId, saved) && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => revokeBehaviorSource(diagramId, saved.id)}
                >
                  Revoke execution trust
                </button>
              )}
            </div>
          )}
          {reviewPanel}
          {error && <p role="alert">{error}</p>}
        </section>
      </Modal>
    );
  }

  const editorLabel = `${spanScope ? 'Span' : studioScriptLabels[scope]} Behaviors`;
  return (
    <section
      className="studio-behavior-editor"
      aria-label={scope === 'movie' ? editorLabel : `${editorLabel} for ${targetLabel}`}
    >
      <h3>{editorLabel}</h3>
      {scope === 'cast' &&
        (audioCast ? (
          <p>
            Use castCuePassed at a cue point or castMediaEnded when the sound ends. Set cues in Cast
            under Preview media.
          </p>
        ) : (
          <p>
            Handles messages, pointer and keyboard events for every Stage placement. Video also
            supports castCuePassed and castMediaEnded.
          </p>
        ))}
      <a href="/help/visual-nerve-script/#studio-events" target="_blank" rel="noreferrer">
        Studio events and actions
      </a>
      <label>
        Saved Behavior
        <select
          ref={savedBehavior}
          data-studio-request-focus={
            focusRequest || (requestedId && !requestedBindingId) ? '' : undefined
          }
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
          className="studio-action-icon"
          aria-label="New Behavior"
          title="New Behavior"
          disabled={busy || definitions.length >= behaviorDocumentLimits.definitions}
          onClick={() => openDraft()}
        >
          <FilePlus2 size={16} aria-hidden="true" />
        </button>
        {selectedDefinition && (
          <button
            type="button"
            className="studio-action-icon"
            aria-label="Edit source"
            title="Edit source"
            disabled={busy}
            onClick={() => openDraft(selectedDefinition)}
          >
            <Pencil size={16} aria-hidden="true" />
          </button>
        )}
        {selected?.compiled.ok && !approved && (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setReview(reviewSnapshot(selected.definition, definitions));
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
          className="studio-action-icon"
          aria-label="Attach Behavior"
          title="Attach Behavior"
          disabled={
            busy ||
            !onEditBinding ||
            !selected?.compiled.ok ||
            (audioCast && !handlesAudioCastEvent(selected.compiled.program)) ||
            bindings.some(({ definitionId }) => definitionId === selectedId)
          }
          onClick={attach}
        >
          <Link2 size={16} aria-hidden="true" />
        </button>
      </div>
      {presets && (showMarkerPreset || showOpacityPreset) && (
        <details className="studio-behavior-source">
          <summary>Activation preset</summary>
          {showMarkerPreset && (
            <div className="studio-behavior-source">
              <ReferencePicker
                label="Activation marker"
                subject="Score marker"
                options={markerOptions}
                value={presetMarker?.id}
                onChange={setActivationMarkerId}
                disabled={busy}
              />
              <button
                type="button"
                disabled={busy || !presetMarker || (!savedMarkerPreset && atDefinitionLimit)}
                onClick={() => {
                  if (presetMarker)
                    addActivation(markerActivation, savedMarkerPreset, { target: presetMarker.id });
                }}
              >
                Add marker activation Behavior
              </button>
            </div>
          )}
          {showOpacityPreset && (
            <ActivationOpacityForm
              value={50}
              create
              disabled={busy || (!savedOpacityPreset && atDefinitionLimit)}
              onApply={(amount) => addActivation(opacityActivation, savedOpacityPreset, { amount })}
            />
          )}
        </details>
      )}
      {draftForm}
      {reviewPanel}
      {error && (
        <p className="behavior-diagnostic" role="alert">
          {error}
        </p>
      )}
      {bindingDraft && bindingSave.error && (
        <div className="studio-behavior-actions">
          <p ref={bindingSave.alert} className="behavior-diagnostic" role="alert" tabIndex={-1}>
            {bindingDraft.edit.kind === 'parameter' && `Save ${bindingDraft.edit.name}. `}
            {bindingSave.error}
          </p>
          <button
            type="button"
            className="studio-action-icon"
            aria-label="Retry Behavior edit"
            title="Retry Behavior edit"
            disabled={disabled}
            onClick={() => saveBindingEdit(bindingDraft.edit, bindingDraft.onCommit)}
          >
            <RotateCcw size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="studio-action-icon"
            aria-label="Discard Behavior edit"
            title="Discard Behavior edit"
            onClick={discardBindingEdit}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      )}
      {bindings.map((binding) => {
        const definition = versions.find(
          (candidate) => candidate.definition.id === binding.definitionId,
        );
        const configured =
          !!definition?.compiled.ok &&
          validateBehaviorBindings(definition.compiled.program, binding.parameters);
        const spriteTargets = definition?.compiled.ok
          ? studioSpriteTargetRoles(definition.compiled.program)
          : undefined;
        const fieldChoiceRole = (name: string) => {
          const role = definition?.fieldTargets?.get(name) ?? 'read';
          return role === 'focus' && spriteTargets?.has(name) ? 'read' : role;
        };
        const missingField =
          configured &&
          configured.ok &&
          [...(definition?.fieldTargets?.keys() ?? [])].some((name) => {
            const value = configured.bindings[name];
            return typeof value !== 'string' || !fieldOptions[fieldChoiceRole(name)].has(value);
          });
        const missingMedia =
          configured &&
          configured.ok &&
          [...(definition?.mediaTargets ?? [])].some(([name, type]) => {
            const value = configured.bindings[name];
            return typeof value !== 'string' || !mediaOptions[type].has(value);
          });
        const reviewed = !!definition && scriptApproved(definition.definition);
        const changeParameter = (name: string, value: BehaviorParameters[string] | undefined) =>
          saveBindingEdit({
            kind: 'parameter',
            original: binding,
            definition: definition?.definition,
            name,
            value,
          });
        return (
          <fieldset
            ref={binding.id === requestedBindingId ? requestedBindingField : undefined}
            className="studio-behavior-instance"
            key={`${binding.id}:${discardedBinding?.id === binding.id ? discardedBinding.key : 0}`}
            disabled={busy}
            tabIndex={binding.id === requestedBindingId ? -1 : undefined}
            data-behavior-binding-id={binding.id}
            data-studio-request-focus={binding.id === requestedBindingId ? '' : undefined}
          >
            <legend>{definition?.definition.name ?? 'Unavailable Behavior'}</legend>
            <label className="studio-behavior-checkbox">
              <input
                type="checkbox"
                checked={binding.enabled}
                disabled={
                  !binding.enabled &&
                  (!configured || !configured.ok || !reviewed || missingField || missingMedia)
                }
                onChange={(event) =>
                  saveBindingEdit({
                    kind: 'enabled',
                    original: binding,
                    definition: definition?.definition,
                    enabled: event.currentTarget.checked,
                  })
                }
              />
              Enabled
            </label>
            {definition?.compiled.ok && !reviewed && (
              <p>Review the saved source to run this Behavior.</p>
            )}
            {definition?.compiled.ok &&
              definition.compiled.program.parameters.map((parameter) => {
                const spriteRole = spriteTargets?.get(parameter.name);
                const fieldRole = definition.fieldTargets?.get(parameter.name);
                const hasValue = Object.hasOwn(binding.parameters, parameter.name);
                const media = definition.mediaTargets?.get(parameter.name);
                if (media)
                  return (
                    <ReferencePicker
                      key={parameter.name}
                      label={`${mediaSpriteLabels[media].label} sprite · ${parameter.name}`}
                      subject={mediaSpriteLabels[media].subject}
                      options={mediaOptions[media]}
                      value={hasValue ? binding.parameters[parameter.name] : undefined}
                      onChange={(id) => changeParameter(parameter.name, id)}
                    />
                  );
                if (fieldRole) {
                  const role = fieldChoiceRole(parameter.name);
                  return (
                    <FieldTargetPicker
                      key={parameter.name}
                      name={parameter.name}
                      options={fieldOptions[role]}
                      role={role}
                      value={hasValue ? binding.parameters[parameter.name] : undefined}
                      defaultValue={parameter.defaultValue}
                      onChange={(id) => changeParameter(parameter.name, id)}
                    />
                  );
                }
                if (spriteRole) {
                  const target = binding.parameters[parameter.name];
                  return (
                    <label key={parameter.name}>
                      {spriteRole[0].toUpperCase()}
                      {spriteRole.slice(1)} · {parameter.name}
                      <select
                        value={typeof target === 'string' ? target : ''}
                        disabled={!sprites.length}
                        onChange={(event) =>
                          changeParameter(parameter.name, event.currentTarget.value)
                        }
                      >
                        <option value="" disabled>
                          Choose a sprite
                        </option>
                        {sprites.map(({ id, name }) => (
                          <option key={id} value={id}>
                            {name}
                            {(spriteNames.get(name) ?? 0) > 1 ? ` · ${id}` : ''}
                          </option>
                        ))}
                      </select>
                    </label>
                  );
                }
                const value = hasValue
                  ? binding.parameters[parameter.name]
                  : parameter.defaultValue;
                if (definition.exploreTargets?.has(parameter.name))
                  return (
                    <ReferencePicker
                      key={parameter.name}
                      label={`Explore control · ${parameter.name}`}
                      subject="Explore control"
                      options={exploreOptions}
                      value={value}
                      usesDefault={!hasValue}
                      onChange={(id) => changeParameter(parameter.name, id)}
                    />
                  );
                if (definition.markerTargets?.has(parameter.name))
                  return (
                    <ReferencePicker
                      key={parameter.name}
                      label={
                        presets && definition.definition.source === markerActivation.source
                          ? 'Activation marker'
                          : `Score marker · ${parameter.name}`
                      }
                      subject="Score marker"
                      options={markerOptions}
                      value={value}
                      onChange={(target) => changeParameter(parameter.name, target)}
                    />
                  );
                if (
                  presets &&
                  definition.definition.source === opacityActivation.source &&
                  parameter.name === 'amount'
                ) {
                  const amount = binding.parameters.amount;
                  return (
                    <ActivationOpacityForm
                      key={`${parameter.name}:${String(amount)}`}
                      value={typeof amount === 'number' ? amount : undefined}
                      disabled={busy}
                      onApply={(next) => {
                        if (next !== amount) changeParameter(parameter.name, next);
                      }}
                    />
                  );
                }
                return (
                  <BehaviorParameter
                    key={parameter.name}
                    graph={graph}
                    simulation={false}
                    parameter={parameter}
                    value={value}
                    onChange={(value) => changeParameter(parameter.name, value)}
                  />
                );
              })}
            {configured && !configured.ok && (
              <BehaviorDiagnosticMessage diagnostic={configured.error} studio />
            )}
            {definition && !definition.compiled.ok && (
              <BehaviorDiagnosticMessage diagnostic={definition.compiled.error} studio />
            )}
            <button
              type="button"
              onClick={() =>
                saveBindingEdit({
                  kind: 'remove',
                  original: binding,
                  definition: definition?.definition,
                })
              }
            >
              Remove Behavior
            </button>
          </fieldset>
        );
      })}
    </section>
  );
}
