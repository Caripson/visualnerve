import type { StudioVectorOperation } from '../behaviors/language';
import type { StudioProjectV1, StudioVector, StudioVectorPoint } from './document';

export interface RuntimeVector {
  castId: string;
  name: string;
  content: StudioVector;
}

interface Original extends RuntimeVector {
  points: number;
}

const memberLimit = 8;
const pathLimit = 64;
const pointLimit = 256;
const totalLimit = 1024;
const workPerTick = 65_536;

function lookup(bank: Map<string, Original>, name: string) {
  const item = bank.get(name);
  if (!item) throw new Error(`Create vector “${name}” before using it.`);
  return item;
}

function point({ x, y }: StudioVectorPoint): StudioVectorPoint {
  return { x, y };
}

function requireSize(closed: boolean, points: number) {
  if (points < (closed ? 3 : 2))
    throw new Error(
      closed ? 'A closed path needs at least 3 points.' : 'An open path needs at least 2 points.',
    );
}

/** Private to one movie or one isolated trial. Each write creates an immutable
 * revision. Copies can share the previous geometry until either side changes. */
export class RuntimeVectors {
  private originals = new Map<string, Original>();
  private ids?: string[];
  private tick = -1;
  private spent = 0;
  // Recreating an original can temporarily leave existing channels without artwork.
  readonly empty = new Set<string>();

  constructor(
    private readonly project?: Pick<StudioProjectV1, 'cast'> &
      Partial<Pick<StudioProjectV1, 'assets'>>,
  ) {}

  private id(index: number) {
    if (!this.ids) {
      this.ids = [];
      const taken = new Set(this.project?.cast.map(({ id }) => id.toLowerCase()));
      for (const asset of this.project?.assets ?? []) taken.add(asset.id.toLowerCase());
      // 8000 and 8001 are the live sprite and bitmap namespaces respectively.
      for (let i = 1; this.ids.length < memberLimit; i++) {
        const id = '00000000-0000-4000-8002-' + i.toString(16).padStart(12, '0');
        if (!taken.has(id)) this.ids.push(id);
      }
    }
    return this.ids[index];
  }

  get size() {
    return this.originals.size;
  }

  snapshot(): RuntimeVector[] {
    return Array.from(this.originals.values(), ({ castId, name, content }) => ({
      castId,
      name,
      content: structuredClone(content),
    }));
  }

  begin(tick: number) {
    if (this.tick !== tick) {
      this.tick = tick;
      this.spent = 0;
    }
    const next = new Map(this.originals);
    const writes: Original[] = [];
    let total = 0;
    for (const original of next.values()) total += original.points;
    const save = (name: string, content: StudioVector, points: number) => {
      const prior = next.get(name);
      if (!prior && next.size >= memberLimit)
        throw new Error(`Use at most ${memberLimit} runtime vectors per movie.`);
      if (points > pointLimit)
        throw new Error(`Use at most ${pointLimit} points per runtime vector.`);
      const count = total + points - (prior?.points ?? 0);
      if (count > totalLimit)
        throw new Error(`Runtime vectors can contain at most ${totalLimit} points in total.`);
      total = count;
      const item = { castId: prior?.castId ?? this.id(next.size), name, content, points };
      next.set(name, item);
      writes.push(item);
    };
    const charge = (units: number) => {
      if ((this.spent += units) > workPerTick)
        throw new Error(`Vector operations exceed ${workPerTick} work units in one tick.`);
    };

    // The evaluator checks the types and ranges of scalar arguments. Here we
    // enforce the actual indices, topology and cumulative limits for this run.
    const apply = (op: StudioVectorOperation) => {
      const name = op.vector;
      charge(1);
      if (op.kind === 'createVector') {
        return save(
          name,
          {
            kind: 'vector',
            intrinsicSize: { widthPx: op.width, heightPx: op.height },
            paths: [],
            fill: { kind: 'none' },
            stroke: '#000000',
            strokeWidthPx: 1,
          },
          0,
        );
      }
      if (op.kind === 'copyVector') {
        const source = lookup(next, op.source);
        charge(source.points);
        return save(name, source.content, source.points);
      }
      const { content, points } = lookup(next, name);
      if (op.kind === 'placeVector') {
        if (!content.paths.length)
          throw new Error(`Add a path to vector “${name}” before placing it.`);
        return;
      }
      if (op.kind === 'vectorPathCount') return content.paths.length;
      if ('line' in op) charge(points);
      if (op.kind === 'setVectorStroke')
        return save(name, { ...content, stroke: op.color, strokeWidthPx: op.width }, points);
      if (op.kind === 'setVectorFill') {
        const fill =
          'angle' in op.fill
            ? { ...op.fill, cycles: 1, spread: 100, offsetX: 0, offsetY: 0 }
            : { ...op.fill };
        return save(name, { ...content, fill }, points);
      }
      if (op.kind === 'addVectorPath') {
        if (content.paths.length >= pathLimit)
          throw new Error(`Use at most ${pathLimit} paths per runtime vector.`);
        const path = { closed: false, vertices: [point(op.start), point(op.end)] };
        return save(name, { ...content, paths: [...content.paths, path] }, points + 2);
      }

      const path = content.paths[op.path - 1];
      if (!path) throw new Error(`Path ${op.path} does not exist in vector “${name}”.`);
      if (op.kind === 'vectorClosed') return path.closed;
      if (op.kind === 'vectorPointCount') return path.vertices.length;
      const vertex = 'index' in op ? path.vertices[op.index - 1] : undefined;
      if ('index' in op && !vertex)
        throw new Error(`Point ${op.index} does not exist on path ${op.path} of vector “${name}”.`);
      if (op.kind === 'vectorPoint') return point(vertex!);
      if (op.kind === 'vectorInHandle' || op.kind === 'vectorOutHandle')
        return point(vertex![op.kind === 'vectorInHandle' ? 'in' : 'out'] ?? { x: 0, y: 0 });

      const paths = content.paths.slice();
      const vertices = path.vertices.slice();
      const changed = { closed: path.closed, vertices };
      paths[op.path - 1] = changed;
      switch (op.kind) {
        case 'setVectorClosed':
          changed.closed = op.closed;
          break;
        case 'addVectorPoint':
          vertices.push(point(op.value));
          break;
        case 'deleteVectorPoint':
          vertices.splice(op.index - 1, 1);
          break;
        case 'setVectorPoint':
          vertices[op.index - 1] = { ...vertex, ...point(op.value) };
          break;
        case 'setVectorHandle': {
          const updated = { ...vertex! };
          if (op.value.x || op.value.y) updated[op.side] = point(op.value);
          else delete updated[op.side];
          vertices[op.index - 1] = updated;
          break;
        }
      }
      requireSize(changed.closed, vertices.length);
      save(name, { ...content, paths }, points + vertices.length - path.vertices.length);
    };
    return {
      apply,
      castId: (name: string) => lookup(next, name).castId,
      // Evaluation is atomic. If the host later rejects an unrelated effect,
      // publish only the prefix of vector writes it has actually applied.
      commit: (count = writes.length) => {
        for (let i = 0; i < count; i++) {
          const item = writes[i];
          this.originals.set(item.name, item);
          if (item.points) this.empty.delete(item.castId);
          else this.empty.add(item.castId);
        }
      },
    };
  }
}
