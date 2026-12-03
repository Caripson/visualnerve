import { useLayoutEffect, useRef, useState } from 'react';
import { getBehaviorLibrary } from '../behaviors/document';
import { Field } from '../components/Field';
import { Modal } from '../components/Modal';
import { checkExportActive, type ExportGuard } from '../export/guard';
import { download, safeName } from '../export/semantic';
import type { Graph } from '../model/types';
import type { StudioSimulationStart } from '../simulation/service';
import type { WorkspaceOperation } from '../storage/contracts';
import { workspace } from '../storage/workspace';
import { useEditor } from '../state/editor';
import { getStudioProject } from './document';
import {
  projectStudioPlayer,
  type StudioPlayerRunOptions,
  type StudioPlayerSelection,
} from './player/document';
import { buildStudioPlayerPackage } from './player/package';
import './player-export-dialog.css';

type Reviewed = ReturnType<typeof projectStudioPlayer>;
type Request = { cancel: AbortController; operation?: WorkspaceOperation };

function PickList({
  title,
  items,
  selected,
  onChange,
}: {
  title: string;
  items: readonly { id: string; label: string }[];
  selected: readonly string[];
  onChange: (selection: string[]) => void;
}) {
  if (!items.length) return null;
  return (
    <fieldset className="studio-player-export-list">
      <legend>{title}</legend>
      {items.map(({ id, label }) => (
        <label key={id} className="check-field">
          <input
            type="checkbox"
            checked={selected.includes(id)}
            onChange={(event) =>
              onChange(
                event.currentTarget.checked
                  ? [...selected, id]
                  : selected.filter((entry) => entry !== id),
              )
            }
          />
          {label}
        </label>
      ))}
    </fieldset>
  );
}

export function StudioPlayerExportDialog({
  graph,
  initial,
  close,
}: {
  graph: Graph;
  initial: StudioSimulationStart;
  close: () => void;
}) {
  const project = getStudioProject(graph)!;
  const [selection, setSelection] = useState<StudioPlayerSelection>(() => ({
    sceneIds: project.scenes[0] ? [project.scenes[0].id] : [],
    explainStepIds: [],
    controlIds: [],
  }));
  const [scenarioId, setScenarioId] = useState(initial.scenarioId ?? '');
  const [markerId, setMarkerId] = useState('');
  const [useModelBehaviors, setUseModelBehaviors] = useState(initial.useModelBehaviors ?? false);
  const [seed, setSeed] = useState(String(initial.seed ?? graph.simulation?.defaults.seed ?? 42));
  const [duration, setDuration] = useState(
    String(
      initial.durationSeconds ??
        graph.simulation?.defaults.durationSeconds ??
        Math.max(1, project.scenes.reduce((frames, scene) => frames + scene.frameCount, 0) / 30),
    ),
  );
  const [reviewed, setReviewed] = useState<Reviewed>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const request = useRef<Request | undefined>(undefined);

  function cancel() {
    const active = request.current;
    request.current = undefined;
    active?.cancel.abort();
    active?.operation?.dispose();
  }
  useLayoutEffect(() => cancel, []);

  function guardFor(active: Request, operation: WorkspaceOperation): ExportGuard {
    return {
      signal: AbortSignal.any([operation.signal, active.cancel.signal]),
      check: () => operation.check(),
      assertCurrent: () => {
        if (
          request.current !== active ||
          useEditor.getState().graph?.diagram.id !== graph.diagram.id
        )
          throw new DOMException('Player export cancelled.', 'AbortError');
      },
    };
  }

  async function review() {
    if (request.current) return;
    const active: Request = { cancel: new AbortController() };
    request.current = active;
    setBusy(true);
    setError('');
    try {
      const operation = await workspace.repo.db.captureOperation();
      if (request.current !== active) {
        operation.dispose();
        return;
      }
      active.operation = operation;
      const guard = guardFor(active, operation);
      await workspace.settled();
      await checkExportActive(guard);
      const saved = await operation.storage.graph(graph.diagram.id);
      if (!saved) throw new Error('The saved Studio project is unavailable.');
      const queueSignals = initial.queueSignals;
      const options: StudioPlayerRunOptions = {
        seed: seed.trim() ? Number(seed) : Number.NaN,
        durationSeconds: duration.trim() ? Number(duration) : Number.NaN,
        ...(scenarioId ? { scenarioId } : {}),
        ...(markerId ? { start: { markerId } } : {}),
        ...(useModelBehaviors ? { useModelBehaviors } : {}),
        ...(queueSignals
          ? {
              queueSignals: {
                upper: queueSignals.upper,
                lower: queueSignals.lower,
                upSignal: queueSignals.upSignal,
                downSignal: queueSignals.downSignal,
                ...(useModelBehaviors && queueSignals.closeReserveNodeId
                  ? { closeReserveNodeId: queueSignals.closeReserveNodeId }
                  : {}),
              },
            }
          : {}),
      };
      const result = projectStudioPlayer(saved, selection, options);
      await checkExportActive(guard);
      setReviewed(result);
    } catch (cause) {
      if (request.current === active) {
        setError(
          cause instanceof Error ? cause.message : 'The Player package could not be prepared.',
        );
        cancel();
      }
    } finally {
      if (request.current === active || request.current === undefined) setBusy(false);
    }
  }

  async function exportPackage() {
    const active = request.current;
    if (busy || !reviewed || !active?.operation) return;
    const guard = guardFor(active, active.operation);
    setBusy(true);
    setError('');
    try {
      await checkExportActive(guard);
      const blob = await buildStudioPlayerPackage(
        reviewed.content,
        new URL('/player-runtime/', location.origin),
        guard.signal,
      );
      await checkExportActive(guard);
      download(`${safeName(reviewed.content.graph.diagram.name)}-player.zip`, blob);
      cancel();
      close();
    } catch (cause) {
      if (request.current === active)
        setError(
          cause instanceof Error ? cause.message : 'The Player package could not be exported.',
        );
    } finally {
      if (request.current === active) setBusy(false);
    }
  }

  const prepared = reviewed && getStudioProject(reviewed.content.graph)!;
  const scripts = reviewed ? getBehaviorLibrary(reviewed.content.graph).definitions : [];
  const receiverControls =
    prepared?.exploreControls?.filter(({ id }) => selection.controlIds.includes(id)) ?? [];

  return (
    <Modal
      title="Export Player package"
      close={() => {
        cancel();
        close();
      }}
    >
      <form
        className="studio-player-export"
        onSubmit={(event) => {
          event.preventDefault();
          if (reviewed) void exportPackage();
          else if (!busy) void review();
        }}
      >
        {reviewed && prepared ? (
          <section aria-label="Package content">
            <h3>{reviewed.content.graph.diagram.name}</h3>
            <p>Saved revision {reviewed.content.graph.diagram.version}</p>
            {!!prepared.scenes.length && (
              <p>Scenes included · {prepared.scenes.map(({ name }) => name).join(', ')}</p>
            )}
            {reviewed.dependencies.addedSceneIds.length > 0 && (
              <p>
                Referenced scenes included ·{' '}
                {prepared.scenes
                  .filter(({ id }) => reviewed.dependencies.addedSceneIds.includes(id))
                  .map(({ name }) => name)
                  .join(', ')}
              </p>
            )}
            {!!prepared.explainSteps?.length && (
              <p>
                Explain steps included ·{' '}
                {prepared.explainSteps.map(({ title }) => title).join(', ')}
              </p>
            )}
            {reviewed.content.graph.simulation && (
              <p>Simulation model and its selected scenarios included.</p>
            )}
            {receiverControls.length > 0 && (
              <p>Viewer controls · {receiverControls.map(({ label }) => label).join(', ')}</p>
            )}
            {!!prepared.assets.length && <p>Images included · {prepared.assets.length}</p>}
            {!!scripts.length && (
              <details>
                <summary>Included Behavior sources</summary>
                {scripts.map(({ id, name, version, source }) => (
                  <details key={id}>
                    <summary>
                      {name} · Version {version}
                    </summary>
                    <pre>{source}</pre>
                  </details>
                ))}
              </details>
            )}
          </section>
        ) : (
          <fieldset
            disabled={busy}
            className="studio-player-export-selection"
            aria-label="Package selection"
          >
            <PickList
              title="Score scenes"
              items={project.scenes.map(({ id, name }) => ({ id, label: name }))}
              selected={selection.sceneIds}
              onChange={(sceneIds) => setSelection({ ...selection, sceneIds })}
            />
            <PickList
              title="Explain steps"
              items={(project.explainSteps ?? []).map(({ id, title }) => ({ id, label: title }))}
              selected={selection.explainStepIds}
              onChange={(explainStepIds) => setSelection({ ...selection, explainStepIds })}
            />
            <PickList
              title="Viewer controls"
              items={project.exploreControls ?? []}
              selected={selection.controlIds}
              onChange={(controlIds) => setSelection({ ...selection, controlIds })}
            />
            <div className="studio-player-run-options">
              <Field title="Seed">
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={seed}
                  onChange={(event) => setSeed(event.currentTarget.value)}
                />
              </Field>
              <Field title="Duration (seconds)">
                <input
                  type="number"
                  min="0.001"
                  step="any"
                  value={duration}
                  onChange={(event) => setDuration(event.currentTarget.value)}
                />
              </Field>
            </div>
            {!!project.markers?.length && (
              <Field title="Start marker">
                <select
                  value={markerId}
                  onChange={(event) => setMarkerId(event.currentTarget.value)}
                >
                  <option value="">Start of selected scenes</option>
                  {project.markers.map(({ id, name }) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {!!graph.simulation?.scenarios.length && (
              <Field title="Start scenario">
                <select
                  value={scenarioId}
                  onChange={(event) => setScenarioId(event.currentTarget.value)}
                >
                  <option value="">Default model</option>
                  {graph.simulation.scenarios.map(({ id, name }) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {getBehaviorLibrary(graph).bindings.length > 0 && (
              <label className="check-field">
                <input
                  type="checkbox"
                  checked={useModelBehaviors}
                  onChange={(event) => setUseModelBehaviors(event.currentTarget.checked)}
                />{' '}
                Include saved model Behaviors
              </label>
            )}
          </fieldset>
        )}
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        <div className="modal-actions">
          {reviewed && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                cancel();
                setReviewed(undefined);
                setError('');
              }}
            >
              Change selection
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              cancel();
              close();
            }}
          >
            Cancel
          </button>
          <button type="submit" className="primary" disabled={busy}>
            {reviewed
              ? busy
                ? 'Preparing download…'
                : 'Download Player package'
              : 'Review package'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
