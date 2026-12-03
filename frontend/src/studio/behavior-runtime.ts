import type { BehaviorDefinition, BehaviorParameters } from '../behaviors/document';
import {
  behaviorHandlerLocation,
  compileStudioBehavior,
  createBehaviorBudget,
  createBehaviorInstanceState,
  runBehavior,
  validateBehaviorBindings,
  type BehaviorInstanceState,
  type BehaviorLocation,
  type BehaviorProgram,
  type BehaviorStudioEvent,
  type BehaviorStudioScope,
} from '../behaviors/language';
import { BEHAVIOR_STUDIO_VERSION } from '../behaviors/language-contract';
import { BoundedRing } from '../simulation/ring';
import type { ScoreSpan, StudioProjectV1 } from './document';
import type { StudioPhysicsContact } from './physics-runtime';
import type { StudioScoreArrival, StudioScoreSnapshot } from './score-runtime';

export type StudioBehaviorSource = Pick<BehaviorDefinition, 'id' | 'name' | 'version' | 'source'>;

export interface StudioSpriteOpacity {
  spriteId: string;
  spanId: string;
  instanceId: string;
  percent: number;
}

export interface StudioBehaviorTrace extends BehaviorLocation {
  instanceId: string;
  definitionId: string;
  name: string;
  event: BehaviorStudioEvent;
  outcome: 'handled' | 'applied' | 'conflict' | 'error';
  detail?: string;
}

export interface StudioBehaviorSnapshot {
  spriteOpacity: StudioSpriteOpacity[];
  trace: StudioBehaviorTrace[];
}

interface Binding {
  id: string;
  definitionId: string;
  enabled: boolean;
  parameters: BehaviorParameters;
}

interface ActiveBinding {
  binding: Binding;
  source: StudioBehaviorSource;
  program: BehaviorProgram;
  state: BehaviorInstanceState;
}

const traceRows = 1_024;
const handlersPerTick = 256;
const frameKey = (sceneId: string, frame: number) => `${sceneId}:${frame}`;

function register<K, V>(index: Map<K, V[]>, key: K, value: V) {
  const entries = index.get(key);
  if (entries) entries.push(value);
  else index.set(key, [value]);
}

/** Evaluates only captured Score arrivals. It has no model, timers or subscriptions. */
export class StudioBehaviorRuntime {
  private readonly sprites = new Map<string, ActiveBinding[]>();
  private readonly frames = new Map<string, ActiveBinding[]>();
  private readonly spans: Map<string, ScoreSpan>;
  private readonly spritesByBody = new Map<string, string[]>();
  private readonly scheduledSprites: ReadonlySet<string>;
  private readonly keyframedOpacity: Set<string>;
  private readonly opacity = new Map<string, StudioSpriteOpacity>();
  private readonly trace = new BoundedRing<StudioBehaviorTrace>(traceRows);
  private readonly budget = createBehaviorBudget();
  private previousTick = -1;
  private handlersAtTick = 0;

  constructor(
    project: StudioProjectV1,
    sources: readonly StudioBehaviorSource[],
    private readonly applyExplore?: (id: string, value: boolean | number) => void,
  ) {
    this.spans = new Map(project.spans.map((span) => [span.id, span]));
    for (const { id, bodyId } of project.sprites)
      if (bodyId) register(this.spritesByBody, bodyId, id);
    for (const ids of this.spritesByBody.values()) ids.sort();
    this.scheduledSprites = new Set(project.spans.map(({ spriteId }) => spriteId));
    this.keyframedOpacity = new Set(
      project.tracks?.filter(({ property }) => property === 'opacity').map(({ spanId }) => spanId),
    );
    const definitions = new Map(sources.map((source) => [source.id, source]));
    const programs = new Map<string, BehaviorProgram>();

    function activate(binding: Binding, scope: BehaviorStudioScope): ActiveBinding | undefined {
      if (!binding.enabled) return;
      const source = definitions.get(binding.definitionId);
      if (!source || source.version !== BEHAVIOR_STUDIO_VERSION) return;
      const key = `${scope}:${source.id}`;
      let program = programs.get(key);
      if (!program) {
        const result = compileStudioBehavior(source.source, source.version, scope);
        if (!result.ok)
          throw new Error(
            `${source.name} (${result.error.line}:${result.error.column}): ${result.error.message}`,
          );
        program = result.program;
        programs.set(key, program);
      }
      const parameters = validateBehaviorBindings(program, binding.parameters);
      if (!parameters.ok)
        throw new Error(
          `${source.name} (${parameters.error.line}:${parameters.error.column}): ${parameters.error.message}`,
        );
      return { binding, source, program, state: createBehaviorInstanceState(program) };
    }

    for (const binding of project.behaviorInstances ?? []) {
      const active = activate(binding, 'sprite');
      if (active) register(this.sprites, binding.spriteId, active);
    }
    for (const binding of project.frameBehaviors ?? []) {
      const active = activate(binding, 'frame');
      if (active) register(this.frames, frameKey(binding.sceneId, binding.frame), active);
    }
  }

  snapshot(): StudioBehaviorSnapshot {
    return {
      spriteOpacity: structuredClone([...this.opacity.values()]),
      trace: structuredClone(this.trace.values()),
    };
  }

  arrive(arrival: StudioScoreArrival, depth: number): { signals: string[]; fault?: string } {
    const { tick, arrivalOrdinal, position, enteredSpanIds, exitedSpanIds } = arrival;
    const context = { ...position, tick, arrivalOrdinal };
    const signals: string[] = [];
    this.startTick(tick);
    function spriteEvent(kind: 'spriteEntered' | 'spriteExited', span: ScoreSpan) {
      return { ...context, kind, spriteId: span.spriteId, spanId: span.id };
    }
    for (const id of exitedSpanIds) {
      const span = this.spans.get(id)!;
      this.opacity.delete(span.spriteId);
    }
    for (const [ids, event] of [
      [exitedSpanIds, 'spriteExited'],
      [enteredSpanIds, 'spriteEntered'],
    ] as const) {
      for (const id of ids) {
        const span = this.spans.get(id)!;
        const fault = this.dispatch(
          this.sprites.get(span.spriteId),
          spriteEvent(event, span),
          depth,
          signals,
        );
        if (fault) return { signals: [], fault };
      }
    }
    const fault = this.dispatch(
      this.frames.get(frameKey(position.sceneId, position.frame)),
      { ...context, kind: 'frameEntered' },
      depth,
      signals,
    );
    return fault ? { signals: [], fault } : { signals };
  }

  contacts(contacts: readonly StudioPhysicsContact[], score: StudioScoreSnapshot) {
    const active = new Map(score.activeSpanIds.map((id) => [this.spans.get(id)!.spriteId, id]));
    const signals: string[] = [];
    for (const contact of contacts) {
      const { tick, bodyAId, bodyBId, colliderAId, colliderBId } = contact;
      this.startTick(tick);
      for (const [bodyId, colliderId, otherBodyId, otherColliderId] of [
        [bodyAId, colliderAId, bodyBId, colliderBId],
        [bodyBId, colliderBId, bodyAId, colliderAId],
      ]) {
        for (const spriteId of this.spritesByBody.get(bodyId) ?? []) {
          const spanId = active.get(spriteId);
          if (spanId === undefined && this.scheduledSprites.has(spriteId)) continue;
          const fault = this.dispatch(
            this.sprites.get(spriteId),
            {
              ...score.position,
              kind: 'spriteContact',
              tick,
              arrivalOrdinal: score.arrivalOrdinal,
              spriteId,
              spanId: spanId ?? '',
              bodyId,
              colliderId,
              otherBodyId,
              otherColliderId,
            },
            0,
            signals,
          );
          if (fault) return { signals: [], fault };
        }
      }
    }
    return { signals };
  }

  private startTick(tick: number) {
    if (tick === this.previousTick) return;
    this.previousTick = tick;
    this.handlersAtTick = 0;
  }

  private dispatch(
    bindings: readonly ActiveBinding[] | undefined,
    event: BehaviorStudioEvent,
    depth: number,
    signals: string[],
  ): string | undefined {
    for (const entry of bindings ?? []) {
      const handler = behaviorHandlerLocation(entry.program, event);
      if (!handler) continue;
      const record = (
        outcome: StudioBehaviorTrace['outcome'],
        { line, column }: BehaviorLocation,
        detail?: string,
      ) =>
        this.trace.push({
          instanceId: entry.binding.id,
          definitionId: entry.source.id,
          name: entry.source.name,
          event,
          outcome,
          line,
          column,
          ...(detail === undefined ? {} : { detail }),
        });

      if (++this.handlersAtTick > handlersPerTick) {
        const fault = `Studio exceeded ${handlersPerTick} Behavior handlers at tick ${event.tick}.`;
        record('error', handler, fault);
        return fault;
      }
      const evaluation = runBehavior(entry.program, entry.binding.parameters, event, {
        state: entry.state,
        budget: this.budget,
        depth,
      });
      if (!evaluation.ok) {
        const { error } = evaluation;
        record('error', error, error.message);
        return `${entry.source.name} (${error.line}:${error.column}): ${error.message}`;
      }
      if (evaluation.state) entry.state = evaluation.state;
      record('handled', handler);
      for (const effect of evaluation.actions) {
        if (effect.kind === 'signalScore') {
          signals.push(effect.signal);
          record('applied', effect, `Score signal: ${effect.signal}`);
        } else if (effect.kind === 'setExploreControl') {
          try {
            if (!this.applyExplore) throw new Error('The active run has no Explore host.');
            this.applyExplore(effect.controlId, effect.value);
            record('applied', effect, `Explore control: ${effect.controlId} = ${effect.value}`);
          } catch (cause) {
            const detail = cause instanceof Error ? cause.message : String(cause);
            record('error', effect, detail);
            return `${entry.source.name} (${effect.line}:${effect.column}): ${detail}`;
          }
        } else if (effect.kind === 'setSpriteOpacity' && event.kind !== 'frameEntered') {
          const driver = this.opacity.get(effect.spriteId);
          if (event.kind === 'spriteExited') {
            record('conflict', effect, 'The sprite has left the span.');
          } else if (this.keyframedOpacity.has(event.spanId)) {
            record('conflict', effect, 'A Score keyframe track controls opacity in this span.');
          } else if (driver && driver.instanceId !== entry.binding.id) {
            record('conflict', effect, 'Another Behavior instance controls opacity in this span.');
          } else {
            this.opacity.set(effect.spriteId, {
              spriteId: effect.spriteId,
              spanId: event.spanId,
              instanceId: entry.binding.id,
              percent: effect.percent,
            });
            record('applied', effect, `Opacity: ${effect.percent}%`);
          }
        }
      }
    }
  }
}
