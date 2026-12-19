import { useMemo, useState } from 'react';
import type { SimulationModel } from '../simulation/types';
import type { StudioKeyframeValue, StudioProjectV1, StudioTrackProperty } from './document';
import { studioPropertyBindingMetricLabel } from './property-bindings';
import { resolveStudioSpriteProperties } from './sprite-properties';

const targetLabels = {
  position: 'Position',
  rotation: 'Rotation',
  scale: 'Scale',
  color: 'Fill or tint',
  opacity: 'Opacity',
} satisfies Record<StudioTrackProperty, string>;

function displayValue(property: StudioTrackProperty, value: StudioKeyframeValue) {
  if (typeof value === 'string') return value;
  if (typeof value === 'object') return `X ${value.xPx} px, Y ${value.yPx} px`;
  if (property === 'rotation') return `${value} rad`;
  if (property === 'scale') return `${value}×`;
  if (property === 'opacity') return `${value} (0–1)`;
  return String(value);
}

function reviewBindings(project: StudioProjectV1, model?: SimulationModel) {
  const sprites = new Map(project.sprites.map((sprite) => [sprite.id, sprite]));
  const members = new Map(project.cast.map((member) => [member.id, member]));
  const bodies = new Map(project.bodies?.map((body) => [body.id, body]));
  const workNames = new Map(model?.nodes.map(({ id, name }) => [id, name]));
  const bodySpriteNames = new Map<string, string[]>();
  for (const { bodyId, name } of project.sprites) {
    if (!bodyId) continue;
    const names = bodySpriteNames.get(bodyId);
    if (names) names.push(name);
    else bodySpriteNames.set(bodyId, [name]);
  }

  return (project.propertyBindings ?? []).map((binding) => {
    const { source, target, spriteId } = binding;
    const sprite = sprites.get(spriteId)!;
    const member = members.get(sprite.castId)!;
    // A binding's output and its fallback both use saved coordinates.
    const authored = resolveStudioSpriteProperties(sprite, member.content)!;
    const fallback = {
      position: authored.transform,
      rotation: authored.transform.rotationRad,
      scale: authored.scale,
      color:
        authored.color ?? (authored.colorFallback === 'original' ? 'Original' : 'Theme default'),
      opacity: authored.opacity,
    };
    const sourceId = source.kind === 'work' ? source.nodeId : source.bodyId;
    const metric = studioPropertyBindingMetricLabel(source);
    const body = source.kind === 'body' ? bodies.get(sourceId)! : undefined;
    const sourceLabel = body
      ? `${bodySpriteNames.get(body.id)?.join(', ') ?? 'Body without a published sprite'} · ${body.type} ${body.collider.kind}`
      : `Work · ${workNames.get(sourceId)}`;
    return {
      binding,
      sprite,
      sourceId,
      sourceLabel: `${sourceLabel} · ${metric}`,
      authoredLabel: displayValue(target.kind, fallback[target.kind]),
    };
  });
}

export function StudioPlayerPropertyBindingReview({
  project,
  model,
}: {
  project: StudioProjectV1;
  model?: SimulationModel;
}) {
  const [open, setOpen] = useState(false);
  const rows = useMemo(() => (open ? reviewBindings(project, model) : []), [open, project, model]);
  if (!project.propertyBindings?.length) return null;

  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Included property bindings ({project.propertyBindings.length})</summary>
      <ul>
        {rows.map(({ binding, sprite, sourceId, sourceLabel, authoredLabel }) => (
          <li key={binding.id}>
            <strong>
              {sprite.name} · {targetLabels[binding.target.kind]}
            </strong>
            <dl>
              <dt>Sprite ID</dt>
              <dd>
                <code>{sprite.id}</code>
              </dd>
              <dt>Source</dt>
              <dd>
                {sourceLabel} · <code>{sourceId}</code>
              </dd>
              <dt>Source range</dt>
              <dd>
                {binding.min} → {binding.max}
              </dd>
              <dt>Output range</dt>
              <dd>
                {displayValue(binding.target.kind, binding.target.from)} →{' '}
                {displayValue(binding.target.kind, binding.target.to)}
              </dd>
              <dt>Authored fallback</dt>
              <dd>{authoredLabel}</dd>
            </dl>
          </li>
        ))}
      </ul>
    </details>
  );
}
