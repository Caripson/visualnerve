import { useState } from 'react';
import { BehaviorSourceCode } from '../behaviors/BehaviorSource';
import { Modal } from '../components/Modal';
import type { StudioSimulationView } from '../simulation/service';
import type { StudioBehaviorFault } from './behavior-runtime';
import { matchingStudioCastTargets, type StudioCastBehaviorTarget } from './cast-behaviors';
import type { StudioProjectV1 } from './document';

function savedFaultTarget(
  { instanceId, definitionId }: StudioBehaviorFault,
  captured: StudioProjectV1,
  saved: StudioProjectV1,
): StudioCastBehaviorTarget | undefined {
  const binding = matchingStudioCastTargets(saved, captured).get(instanceId);
  if (binding?.definitionId === definitionId) return binding.target;
}

export function StudioBehaviorFaultNotice({
  fault,
  capture,
  savedProject,
  onOpenTarget,
  onReset,
  onStop,
}: {
  fault: StudioBehaviorFault;
  capture: Pick<StudioSimulationView, 'diagramVersion' | 'project' | 'behaviorSources'>;
  savedProject?: StudioProjectV1;
  onOpenTarget: (definitionId: string, target: StudioCastBehaviorTarget) => void;
  onReset: () => void;
  onStop: () => void;
}) {
  const [inspecting, setInspecting] = useState(false);
  const source = capture.behaviorSources?.find(({ id }) => id === fault.definitionId);
  const target = savedProject && savedFaultTarget(fault, capture.project, savedProject);
  const { event } = fault;
  const scene =
    capture.project.scenes.find(({ id }) => id === event.sceneId)?.name ?? event.sceneId;
  const close = () => setInspecting(false);

  return (
    <>
      <section className="notice error-notice" aria-label="Behavior fault">
        <span role="alert">
          <strong>Paused on Behavior fault.</strong> {fault.message}
        </span>
        <button type="button" onClick={() => setInspecting(true)}>
          {source ? 'Inspect fault source' : 'Inspect fault'}
        </button>
        <button type="button" onClick={onReset}>
          Reset faulted run
        </button>
        <button type="button" onClick={onStop}>
          Stop faulted run
        </button>
      </section>
      {inspecting && (
        <Modal title="Captured Behavior fault" close={close} wide>
          <p>
            <strong>{fault.name}</strong> · Saved revision {capture.diagramVersion}
          </p>
          <p>{fault.message}</p>
          <p>
            {scene} · Frame {event.frame} · Tick {event.tick} · <code>{event.kind}</code>
          </p>
          {source && <BehaviorSourceCode source={source} location={fault} />}
          <div className="modal-actions">
            <a
              href="/help/visual-nerve-script/#studio-diagnostics-and-recovery"
              target="_blank"
              rel="noreferrer"
            >
              Recovery help
            </a>
            {target && (
              <button
                type="button"
                onClick={() => {
                  close();
                  onOpenTarget(fault.definitionId, target);
                }}
              >
                Open target
              </button>
            )}
          </div>
        </Modal>
      )}
    </>
  );
}
