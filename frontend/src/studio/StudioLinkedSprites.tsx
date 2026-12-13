import { LocateFixed } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Field } from '../components/Field';
import { Modal } from '../components/Modal';
import type { ScoreSpan, StudioProjectV1 } from './document';

export interface StudioLinkedSpritePlacement {
  spriteId: string;
  score?: { sceneId: string; span: ScoreSpan };
}

function linkedPlacements(project: StudioProjectV1, nodeId: string) {
  const sprites = new Map(
    project.sprites.flatMap((sprite, index) =>
      sprite.nodeId === nodeId ? [[sprite.id, { sprite, layer: index + 1 }] as const] : [],
    ),
  );
  const placements: (StudioLinkedSpritePlacement & { id: string; label: string })[] = [];
  if (!sprites.size) return placements;

  const channels = new Map(project.channels.map((channel) => [channel.id, channel]));
  const scenes = new Map(project.scenes.map(({ id, name }) => [id, name]));
  const scheduled = new Set<string>();
  for (const span of project.spans) {
    const linked = sprites.get(span.spriteId);
    if (!linked) continue;
    scheduled.add(span.spriteId);
    const channel = channels.get(span.channelId);
    if (!channel || !scenes.has(channel.sceneId)) continue;
    placements.push({
      id: `span:${span.id}`,
      spriteId: span.spriteId,
      score: { sceneId: channel.sceneId, span },
      label: `${linked.sprite.name} · ${scenes.get(channel.sceneId)} · ${channel.name} · frame ${span.firstFrame}`,
    });
  }
  for (const { sprite, layer } of sprites.values()) {
    if (scheduled.has(sprite.id)) continue;
    placements.push({
      id: `sprite:${sprite.id}`,
      spriteId: sprite.id,
      label: `${sprite.name} · Stage layer ${layer} · untimed`,
    });
  }
  return placements;
}

export function StudioLinkedSprites({
  project,
  nodeId,
  onLocate,
}: {
  project: StudioProjectV1;
  nodeId: string;
  onLocate: (placement: StudioLinkedSpritePlacement) => void;
}) {
  const placements = useMemo(() => linkedPlacements(project, nodeId), [project, nodeId]);
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState('');
  const pending = useRef<StudioLinkedSpritePlacement>(undefined);
  useEffect(() => {
    if (open || !pending.current) return;
    // Let the modal restore its invoker first, then move focus to the placement.
    const placement = pending.current;
    pending.current = undefined;
    onLocate(placement);
  }, [open, onLocate]);
  if (!placements.length) return null;
  const selected = placements.find(({ id }) => id === choice);
  const title = 'Find sprite for node';
  return (
    <>
      <button
        type="button"
        className="studio-action-icon"
        aria-label={title}
        title={title}
        aria-haspopup={placements.length > 1 ? 'dialog' : undefined}
        onClick={() => {
          if (placements.length === 1) onLocate(placements[0]);
          else {
            setChoice('');
            setOpen(true);
          }
        }}
      >
        <LocateFixed size={16} aria-hidden="true" />
      </button>
      {open &&
        createPortal(
          <Modal title={title} close={() => setOpen(false)}>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                if (!selected) return;
                pending.current = selected;
                setOpen(false);
              }}
            >
              <Field title="Sprite placement">
                <select
                  data-modal-initial-focus
                  value={selected?.id ?? ''}
                  onChange={(event) => setChoice(event.currentTarget.value)}
                >
                  <option value="" disabled>
                    Choose a placement
                  </option>
                  {placements.map(({ id, label }) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </Field>
              <div className="modal-actions">
                <button type="button" onClick={() => setOpen(false)}>
                  Cancel
                </button>
                <button type="submit" className="primary" disabled={!selected}>
                  Locate sprite
                </button>
              </div>
            </form>
          </Modal>,
          document.fullscreenElement ?? document.body,
        )}
    </>
  );
}
