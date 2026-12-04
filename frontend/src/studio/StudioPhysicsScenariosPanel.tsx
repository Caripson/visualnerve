import { useId, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { StudioProjectV1 } from './document';
import {
  studioPhysicsScenarioLimit,
  studioPhysicsScenarioNameLimit,
  type StudioPhysicsBody,
  type StudioPhysicsScenario,
} from './physics-definition';

interface StudioPhysicsScenariosPanelProps {
  project: StudioProjectV1;
  editable: boolean;
  picker: RefObject<HTMLSelectElement | null>;
  formatBodyLabel: (project: StudioProjectV1, body: StudioPhysicsBody) => string;
  onSave: (scenario: StudioPhysicsScenario) => void;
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
  const [draft, setDraft] = useState<StudioPhysicsScenario>();
  const [error, setError] = useState('');
  const name = useRef<HTMLInputElement>(null);
  const add = useRef<HTMLButtonElement>(null);
  const edit = useRef<HTMLButtonElement>(null);
  const scenarios = project.physicsScenarios ?? [];
  const selected = scenarios.find(({ id }) => id === selectedId) ?? scenarios[0];
  const bodies = project.bodies ?? [];
  const editing = editable && draft;
  const editingId = editing ? editing.id : undefined;
  const bodyChoices = useMemo(
    () =>
      editingId
        ? project.bodies?.map((body) => ({ id: body.id, label: formatBodyLabel(project, body) }))
        : undefined,
    [editingId, formatBodyLabel, project],
  );

  useLayoutEffect(() => {
    if (editingId) name.current?.focus();
  }, [editingId]);

  function begin(scenario: StudioPhysicsScenario) {
    setError('');
    setDraft(scenario);
  }

  return (
    <section
      className="studio-physics-inspector studio-physics-scenarios"
      aria-labelledby={heading}
    >
      <h3 id={heading}>Physics scenarios</h3>
      {!project.physics && !scenarios.length ? (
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
                  onClick={() =>
                    begin({
                      id: crypto.randomUUID(),
                      name: '',
                      initialBodyIds: bodies.map(({ id }) => id),
                    })
                  }
                >
                  Add physics scenario
                </button>
              )}
              {selected && (
                <>
                  <button ref={edit} type="button" onClick={() => begin(selected)}>
                    Edit physics scenario
                  </button>
                  <button type="button" onClick={() => onRemove(selected.id)}>
                    Remove physics scenario
                  </button>
                </>
              )}
            </div>
          )}
          {editing && (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                setError('');
                try {
                  const available = new Set(bodies.map(({ id }) => id));
                  onSave({
                    ...editing,
                    initialBodyIds: editing.initialBodyIds.filter((id) => available.has(id)),
                  });
                  setSelectedId(editing.id);
                  setDraft(undefined);
                  requestAnimationFrame(() => picker.current?.focus({ preventScroll: true }));
                } catch (cause) {
                  setError(cause instanceof Error ? cause.message : String(cause));
                }
              }}
            >
              <label className="studio-physics-choice">
                Scenario name
                <input
                  ref={name}
                  value={editing.name}
                  onChange={(event) => setDraft({ ...editing, name: event.currentTarget.value })}
                  maxLength={studioPhysicsScenarioNameLimit}
                  required
                />
              </label>
              <fieldset>
                <legend>Starting bodies</legend>
                {bodyChoices?.length ? (
                  bodyChoices.map(({ id, label }) => {
                    const checked = editing.initialBodyIds.includes(id);
                    return (
                      <label key={id} className="studio-physics-check">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(event) =>
                            setDraft({
                              ...editing,
                              initialBodyIds: event.currentTarget.checked
                                ? [...editing.initialBodyIds, id]
                                : editing.initialBodyIds.filter((candidate) => candidate !== id),
                            })
                          }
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
                <p className="studio-physics-error" role="alert">
                  {error}
                </p>
              )}
              <div className="studio-physics-scenario-actions">
                <button type="submit">Save physics scenario</button>
                <button
                  type="button"
                  onClick={() => {
                    const opener = scenarios.some(({ id }) => id === editing.id) ? edit : add;
                    setDraft(undefined);
                    requestAnimationFrame(() => (opener.current ?? picker.current)?.focus());
                  }}
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
        </>
      )}
    </section>
  );
}
