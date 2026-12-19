import { Plus, X } from 'lucide-react';
import { useState } from 'react';
import { BEHAVIOR_LIMITS } from '../behaviors/language-contract';
import type { StudioSpriteHit } from '../behaviors/language';
import type { StudioProjectV1 } from './document';
import { projectStudioSpriteProperties } from './sprite-properties';
import { createSpriteHitTest } from './sprite-hits';

export function StudioHitTrial({
  project,
  targets,
  values,
  onChange,
}: {
  project?: StudioProjectV1;
  targets: ReadonlyMap<string, { name: string }>;
  values: readonly StudioSpriteHit[];
  onChange: (values: StudioSpriteHit[]) => void;
}) {
  const [error, setError] = useState('');
  function replace(index: number, change: Partial<StudioSpriteHit>) {
    setError('');
    onChange(values.map((value, i) => (i === index ? { ...value, ...change } : value)));
  }
  const ids = [...targets.keys()];
  const used = new Set(values.map((v) => v.firstId + ':' + v.secondId));
  const pair = ids
    .flatMap((firstId) => ids.map((secondId) => ({ firstId, secondId })))
    .filter((p) => !used.has(p.firstId + ':' + p.secondId))
    .sort((a, b) => Number(a.firstId === a.secondId) - Number(b.firstId === b.secondId))[0];
  return (
    <fieldset>
      <legend>Simulated sprite hits</legend>
      <small>
        Choose the sprite IDs above. Within tests whether the first sprite fits inside the second. A
        trial uses these answers independently of the rounded bounds.
      </small>
      {values.map((hit, index) => {
        const first = project?.sprites.find((s) => s.id === hit.firstId);
        const second = project?.sprites.find((s) => s.id === hit.secondId);
        return (
          <fieldset key={index}>
            <legend>Pair {index + 1}</legend>
            {(['firstId', 'secondId'] as const).map((field) => (
              <label key={field}>
                {field === 'firstId' ? 'First sprite' : 'Second sprite'}
                <select
                  value={hit[field]}
                  onChange={(event) => replace(index, { [field]: event.currentTarget.value })}
                >
                  {Array.from(new Set([...ids, hit[field]])).map((id) => (
                    <option key={id} value={id}>
                      {targets.get(id)?.name ?? 'Captured'} · {id}
                    </option>
                  ))}
                </select>
              </label>
            ))}
            <div className="studio-diagnostics-fields">
              {(['intersects', 'within', 'matte'] as const).map((key) => (
                <label key={key}>
                  <input
                    type="checkbox"
                    checked={hit[key]}
                    onChange={(event) => replace(index, { [key]: event.currentTarget.checked })}
                  />
                  {{ intersects: 'Intersects', within: 'Within', matte: 'Both Matte' }[key]}
                </label>
              ))}
            </div>
            {project && first && second && (
              <button
                type="button"
                onClick={() => {
                  try {
                    const test = createSpriteHitTest(project);
                    const saved = (sprite: typeof first) =>
                      projectStudioSpriteProperties(
                        sprite,
                        project.cast.find((member) => member.id === sprite.castId)!.content,
                      )!;
                    replace(index, test(first.id, saved(first), second.id, saved(second)));
                  } catch (e) {
                    setError(e instanceof Error ? e.message : 'Cannot compare saved sprites.');
                  }
                }}
              >
                Use saved positions
              </button>
            )}
            <button
              type="button"
              aria-label={`Remove pair ${index + 1}`}
              onClick={() => {
                setError('');
                onChange(values.filter((_, i) => i !== index));
              }}
            >
              <X size={14} />
            </button>
          </fieldset>
        );
      })}
      {error && <small role="alert">{error}</small>}
      <button
        type="button"
        disabled={!pair || values.length >= BEHAVIOR_LIMITS.spriteHitPairs}
        onClick={() =>
          onChange([...values, { ...pair, intersects: false, within: false, matte: false }])
        }
      >
        <Plus size={14} /> Add pair
      </button>
    </fieldset>
  );
}
