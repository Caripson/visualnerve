import { useState } from 'react';
import { Field } from '../components/Field';
import { Modal } from '../components/Modal';

type ScenarioOption = { id: string; name: string };

export type StudioPreviewScenarioSelection = { scenarioId: string; physicsScenarioId: string };

export function StudioPreviewStartDialog({
  sceneName,
  frame,
  replacesRun,
  modelScenarios,
  physicsScenarios,
  initial,
  busy,
  error,
  onCancel,
  onStart,
}: {
  sceneName: string;
  frame: number;
  replacesRun: boolean;
  modelScenarios: readonly ScenarioOption[];
  physicsScenarios: readonly ScenarioOption[];
  initial: StudioPreviewScenarioSelection;
  busy: boolean;
  error?: string;
  onCancel: () => void;
  onStart: (selection: StudioPreviewScenarioSelection) => void;
}) {
  const [scenarioId, setScenarioId] = useState(initial.scenarioId);
  const [physicsScenarioId, setPhysicsScenarioId] = useState(initial.physicsScenarioId);

  return (
    <Modal title="Start from preview" close={onCancel}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy) onStart({ scenarioId, physicsScenarioId });
        }}
      >
        <p>
          Start at {sceneName}, frame {frame}.
        </p>
        <p>
          {replacesRun
            ? 'The current run is replaced when the new run is ready.'
            : 'A new run starts with the selected saved inputs.'}
        </p>
        {modelScenarios.length > 0 && (
          <Field title="Model scenario">
            <select
              disabled={busy}
              value={scenarioId}
              onChange={(event) => setScenarioId(event.currentTarget.value)}
            >
              <option value="">Base scenario</option>
              {modelScenarios.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </Field>
        )}
        {physicsScenarios.length > 0 && (
          <Field title="Physics scenario">
            <select
              disabled={busy}
              value={physicsScenarioId}
              onChange={(event) => setPhysicsScenarioId(event.currentTarget.value)}
            >
              <option value="">All bodies</option>
              {physicsScenarios.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </Field>
        )}
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={busy}>
            {busy ? 'Preparing run…' : 'Start new run'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
