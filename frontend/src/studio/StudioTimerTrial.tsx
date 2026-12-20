import { ArrowUp, Plus, X } from 'lucide-react';
import { BEHAVIOR_LIMITS } from '../behaviors/language-contract';
import { studioScoreTicksPerSecond } from './score-tempo';
import type { StudioTimerSnapshot } from './timers';

const fields = {
  name: 'Name',
  periodMs: 'Period (ms)',
  dueTick: 'Due tick',
  iteration: 'Next iteration',
  handler: 'Handler',
  senderBindingId: 'Sender binding ID',
  senderSpriteId: 'Sender sprite ID',
} as const;

/** Trial input follows registration order, independent of next deadline. */
export function StudioTimerTrial({
  values,
  tick,
  onChange,
}: {
  values: readonly StudioTimerSnapshot[];
  tick: number;
  onChange: (timers: StudioTimerSnapshot[]) => void;
}) {
  function add() {
    let number = values.length + 1;
    while (values.some(({ name }) => name === `Timer ${number}`)) number++;
    onChange([
      ...values,
      {
        name: `Timer ${number}`,
        periodMs: 1000,
        dueTick: tick + studioScoreTicksPerSecond,
        iteration: 1,
        repeating: true,
        persistent: false,
        senderBindingId: 'trial',
        senderSpriteId: '',
      },
    ]);
  }
  return (
    <details>
      <summary>Timers at handler entry · {values.length}</summary>
      <small>
        List active timers in registration order. A timer that repeats already has its next due
        tick. A one-shot timer has been removed before its handler runs.
      </small>
      {values.map((timer, index) => {
        const target =
          timer.instance !== undefined
            ? 'instance'
            : timer.spriteId !== undefined
              ? 'spriteId'
              : 'movie';
        const change = (patch: Partial<StudioTimerSnapshot>) => {
          const next = { ...timer, ...patch };
          if (next.instance === undefined) delete next.instance;
          if (next.spriteId === undefined) delete next.spriteId;
          if (!next.handler) delete next.handler;
          onChange(values.map((value, i) => (i === index ? next : value)));
        };
        return (
          <details key={index}>
            <summary>
              {index + 1} · {timer.name}
            </summary>
            <fieldset>
              <legend>Timer {index + 1}</legend>
              <div className="studio-diagnostics-fields">
                {(Object.keys(fields) as (keyof typeof fields)[]).map((field) => {
                  const numeric = typeof timer[field] === 'number';
                  return (
                    <label key={field}>
                      {fields[field]}
                      <input
                        type={numeric ? 'number' : 'text'}
                        value={timer[field] ?? ''}
                        placeholder={
                          field === 'handler'
                            ? target === 'instance'
                              ? 'Method name'
                              : target === 'movie'
                                ? 'timer'
                                : 'spriteTimer'
                            : undefined
                        }
                        onChange={({ currentTarget }) =>
                          change({
                            [field]: numeric ? Number(currentTarget.value) : currentTarget.value,
                          })
                        }
                      />
                    </label>
                  );
                })}
                <label>
                  Target
                  <select
                    value={target}
                    onChange={({ currentTarget }) =>
                      change({
                        instance: currentTarget.value === 'instance' ? '' : undefined,
                        spriteId: currentTarget.value === 'spriteId' ? '' : undefined,
                      })
                    }
                  >
                    <option value="movie">Movie</option>
                    <option value="spriteId">Sprite</option>
                    <option value="instance">Child instance</option>
                  </select>
                </label>
                {target !== 'movie' && (
                  <label>
                    {target === 'instance' ? 'Instance alias' : 'Sprite UUID'}
                    <input
                      value={timer[target]}
                      onChange={({ currentTarget }) => change({ [target]: currentTarget.value })}
                    />
                  </label>
                )}
              </div>
              <div className="studio-diagnostics-tabs">
                {(['repeating', 'persistent'] as const).map((field) => (
                  <label key={field}>
                    <input
                      type="checkbox"
                      checked={timer[field]}
                      onChange={({ currentTarget }) => change({ [field]: currentTarget.checked })}
                    />
                    {field === 'repeating' ? 'Repeating' : 'Persistent'}
                  </label>
                ))}
                <button
                  type="button"
                  disabled={!index}
                  aria-label={`Move timer ${index + 1} up`}
                  onClick={() => {
                    const next = [...values];
                    [next[index - 1], next[index]] = [next[index], next[index - 1]];
                    onChange(next);
                  }}
                >
                  <ArrowUp size={14} />
                </button>
                <button
                  type="button"
                  aria-label={`Remove timer ${index + 1}`}
                  onClick={() => onChange(values.filter((_, i) => i !== index))}
                >
                  <X size={14} />
                </button>
              </div>
            </fieldset>
          </details>
        );
      })}
      <button type="button" onClick={add} disabled={values.length >= BEHAVIOR_LIMITS.studioTimers}>
        <Plus size={14} /> Add timer
      </button>
    </details>
  );
}
