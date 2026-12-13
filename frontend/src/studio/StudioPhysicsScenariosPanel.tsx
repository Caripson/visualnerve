import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useId, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { StudioProjectV1 } from './document';
import type { StudioPhysicsScenarioEdit } from './physics-authoring';
import {
  studioPhysicsScenarioLimit,
  studioPhysicsScenarioNameLimit,
  type StudioPhysicsBody,
  type StudioPhysicsScenario,
} from './physics-definition';
import { useStudioDraftSave } from './useStudioDraftSave';

interface StudioPhysicsScenariosPanelProps {
  project: StudioProjectV1;
  editable: boolean;
  picker: RefObject<HTMLSelectElement | null>;
  formatBodyLabel: (project: StudioProjectV1, body: StudioPhysicsBody) => string;
  onSave: (scenario: StudioPhysicsScenarioEdit) => Promise<void>;
  onRemove: (id: string) => void;
}

export function StudioPhysicsScenariosPanel({
  project,
  editable,
  picker,
  formatBodyLabel,
  onSave,
  onRemove,
}: StudioPhysicsScenariosPanelProps) {
  const heading = useId();
  const [selectedId, setSelectedId] = useState('');
  const [draft, setDraft] = useState<StudioPhysicsScenarioEdit>();
  const { alert, clearError, error, save, saving } = useStudioDraftSave(
    'The physics scenario could not be saved.',
  );
  const name = useRef<HTMLInputElement>(null);
  const add = useRef<HTMLButtonElement>(null);
  const edit = useRef<HTMLButtonElement>(null);
  const saveButton = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef<RefObject<HTMLElement | null>>(undefined);
  const scenarios = project.physicsScenarios ?? [];
  const selected = scenarios.find(({ id }) => id === selectedId) ?? scenarios[0];
  const editing = editable ? draft : undefined;
  const editingId = editing?.scenario.id;
  const startingBodies = editing?.scenario.initialBodyIds;
  const bodyChoices = useMemo(() => {
    if (!startingBodies) return [];
    const saved = (project.bodies ?? []).map((body) => ({
      id: body.id,
      label: formatBodyLabel(project, body),
      removed: false,
    }));
    const savedIds = new Set(saved.map(({ id }) => id));
    const missing = startingBodies
      .filter((id) => !savedIds.has(id))
      .map((id) => ({ id, label: `Removed body · ${id.slice(-8)}`, removed: true }));
    return [...saved, ...missing];
  }, [formatBodyLabel, project, startingBodies]);

  useLayoutEffect(() => {
    if (editingId) name.current?.focus();
    else if (returnFocus.current) {
      (returnFocus.current.current ?? picker.current)?.focus({ preventScroll: true });
      returnFocus.current = undefined;
    }
  }, [editingId, picker]);

  function begin(expected?: StudioPhysicsScenario) {
    if (!project.physics) return;
    clearError();
    setDraft({
      kind: 'scenario',
      worldId: project.physics.id,
      expected,
      scenario: expected ?? {
        id: crypto.randomUUID(),
        name: '',
        initialBodyIds: (project.bodies ?? []).map(({ id }) => id),
      },
    });
  }

  function close(focus: RefObject<HTMLElement | null>) {
    returnFocus.current = focus;
    setDraft(undefined);
    clearError();
  }

  return (
    <section
      className="studio-physics-inspector studio-physics-scenarios"
      aria-labelledby={heading}
    >
      <h3 id={heading}>Physics scenarios</h3>
      {!project.physics && !editing ? (
        <p className="studio-physics-help">Enable physics on a Stage sprite to create scenarios.</p>
      ) : (
        <>
          {selected && (
            <label className="studio-physics-choice">
              Saved physics scenario
              <select
                ref={picker}
                value={selected.id}
                disabled={!!editing}
                onChange={(event) => setSelectedId(event.currentTarget.value)}
              >
                {scenarios.map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {selected && !editing && (
            <p className="studio-physics-help">
              {selected.initialBodyIds.length === 1
                ? '1 starting body'
                : `${selected.initialBodyIds.length} starting bodies`}
            </p>
          )}
          {editable && !editing && (
            <div className="studio-physics-scenario-actions">
              {scenarios.length < studioPhysicsScenarioLimit && (
                <button
                  ref={add}
                  type="button"
                  className="studio-action-icon"
                  aria-label="Add physics scenario"
                  title="Add physics scenario"
                  onClick={() => begin()}
                >
                  <Plus size={16} aria-hidden="true" />
                </button>
              )}
              {selected && (
                <>
                  <button
                    ref={edit}
                    type="button"
                    className="studio-action-icon"
                    aria-label="Edit physics scenario"
                    title="Edit physics scenario"
                    onClick={() => begin(selected)}
                  >
                    <Pencil size={16} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="studio-action-icon"
                    aria-label="Remove physics scenario"
                    title="Remove physics scenario"
                    onClick={() => onRemove(selected.id)}
                  >
                    <Trash2 size={16} aria-hidden="true" />
                  </button>
                </>
              )}
            </div>
          )}
          {editing && (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                if (!saving) {
                  void save(
                    () => onSave(editing),
                    () => {
                      setSelectedId(editing.scenario.id);
                      close(picker);
                    },
                  );
                }
              }}
              onKeyDown={(event) => {
                if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  event.stopPropagation();
                  if (!saving) close(editing.expected ? edit : add);
                }
              }}
            >
              <label className="studio-physics-choice">
                Scenario name
                <input
                  ref={name}
                  value={editing.scenario.name}
                  onChange={(event) =>
                    setDraft({
                      ...editing,
                      scenario: { ...editing.scenario, name: event.currentTarget.value },
                    })
                  }
                  maxLength={studioPhysicsScenarioNameLimit}
                  required
                  disabled={saving}
                />
              </label>
              <fieldset disabled={saving}>
                <legend>Starting bodies</legend>
                {bodyChoices.length ? (
                  bodyChoices.map(({ id, label, removed }) => {
                    const { scenario } = editing;
                    const checked = scenario.initialBodyIds.includes(id);
                    return (
                      <label key={id} className="studio-physics-check">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(event) => {
                            const include = event.currentTarget.checked;
                            if (removed) saveButton.current?.focus({ preventScroll: true });
                            clearError();
                            setDraft({
                              ...editing,
                              scenario: {
                                ...scenario,
                                initialBodyIds: include
                                  ? [...scenario.initialBodyIds, id]
                                  : scenario.initialBodyIds.filter((candidate) => candidate !== id),
                              },
                            });
                          }}
                        />
                        {label}
                      </label>
                    );
                  })
                ) : (
                  <p className="studio-physics-help">There are no saved bodies in this world.</p>
                )}
              </fieldset>
              {error && (
                <p ref={alert} className="studio-physics-error" role="alert" tabIndex={-1}>
                  {error}
                </p>
              )}
              <div className="studio-physics-scenario-actions">
                <button ref={saveButton} type="submit" disabled={saving}>
                  Save physics scenario
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => close(editing.expected ? edit : add)}
                >
                  Cancel
                </button>
                {saving && <span role="status">Saving physics scenario…</span>}
              </div>
            </form>
          )}
        </>
      )}
    </section>
  );
}
