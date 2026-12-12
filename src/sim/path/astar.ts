import { ALL_DIRS, DIR_VECTORS, type Door, type TilePos } from '../world/types.ts';
import type { World } from '../world/world.ts';

/** Opening a closed door takes a moment, and the route planner counts it. */
const CLOSED_DOOR_COST = 1.5;
const DIAGONALS: readonly (readonly [number, number])[] = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

const VIA_WALK = 0;
const VIA_DOOR = 1;
const VIA_STAIRS = 2;
const VIA_NAMES = ['walk', 'door', 'stairs'] as const;

/** One tile of a route, and how the character gets onto it. */
export interface PathStep extends TilePos {
  via: 'start' | 'walk' | 'door' | 'stairs';
  /** Index of the door crossed to reach this tile. */
  door?: number;
  /** Index of the stairs taken to reach this tile. */
  stair?: number;
}

export interface PathOptions {
  /**
   * Whether this walker may pass a locked door (holds the key).
   * Without it, locked doors are walls. Each character gets their own route.
   */
  canPassLocked?: (door: Door) => boolean;
}

/**
 * A* on the tile grid: 8 directions, no corner cutting, doors and stairs.
 * Returns the cheapest route from `from` to the nearest of `goals`
 * (the start tile first), or null if there is none.
 */
export function findPath(
  world: World,
  from: TilePos,
  goals: readonly TilePos[],
  options: PathOptions = {},
): PathStep[] | null {
  if (!world.hasLevel(from.level) || !world.isWalkable(from.level, from.x, from.y)) return null;
  const targets = goals.filter((g) => world.hasLevel(g.level) && world.isWalkable(g.level, g.x, g.y));
  if (targets.length === 0) return null;

  const start = world.nodeId(from);
  const isGoal = new Set(targets.map((g) => world.nodeId(g)));
  if (isGoal.has(start)) return [{ ...from, via: 'start' }];

  const n = world.nodeCount;
  const g = new Float64Array(n).fill(Infinity);
  const cameFrom = new Int32Array(n).fill(-1);
  const viaKind = new Uint8Array(n);
  const viaRef = new Int16Array(n).fill(-1);
  const closed = new Uint8Array(n);
  const open = new MinHeap();

  // Straight-line distance in 8 directions, ignoring walls and levels.
  // Stairs cost more than the ground they cover, so this never overestimates.
  const estimate = (x: number, y: number): number => {
    let best = Infinity;
    for (const t of targets) {
      const dx = Math.abs(t.x - x);
      const dy = Math.abs(t.y - y);
      const d = Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy);
      if (d < best) best = d;
    }
    return best;
  };

  g[start] = 0;
  open.push(start, estimate(from.x, from.y));

  const relax = (fromId: number, to: TilePos, cost: number, kind: number, ref: number): void => {
    const id = world.nodeId(to);
    if (closed[id]) return;
    const candidate = g[fromId]! + cost;
    if (candidate >= g[id]!) return;
    g[id] = candidate;
    cameFrom[id] = fromId;
    viaKind[id] = kind;
    viaRef[id] = ref;
    open.push(id, candidate + estimate(to.x, to.y));
  };

  while (open.size > 0) {
    const current = open.pop();
    if (closed[current]) continue;
    closed[current] = 1;

    if (isGoal.has(current)) return rebuild(world, current, cameFrom, viaKind, viaRef);

    const pos = world.posOf(current);
    const { level, x, y } = pos;

    for (const side of ALL_DIRS) {
      const step = world.step(level, x, y, side);
      if (step === 'blocked') continue;
      const v = DIR_VECTORS[side];
      const to = { level, x: x + v.dx, y: y + v.dy };
      const base = 1 + world.tileCost(level, to.x, to.y);
      if (step === 'open') {
        relax(current, to, base, VIA_WALK, -1);
      } else {
        if (step.state === 'locked' && !options.canPassLocked?.(step)) continue;
        relax(current, to, base + (step.state === 'open' ? 0 : CLOSED_DOOR_COST), VIA_DOOR, step.index);
      }
    }

    for (const [dx, dy] of DIAGONALS) {
      if (!world.diagonalOpen(level, x, y, dx, dy)) continue;
      const to = { level, x: x + dx, y: y + dy };
      relax(current, to, Math.SQRT2 + world.tileCost(level, to.x, to.y), VIA_WALK, -1);
    }

    for (const link of world.stairLinksFrom(pos)) {
      relax(current, link.to, link.cost, VIA_STAIRS, link.stair.index);
    }
  }
  return null;
}

function rebuild(
  world: World,
  goal: number,
  cameFrom: Int32Array,
  viaKind: Uint8Array,
  viaRef: Int16Array,
): PathStep[] {
  const steps: PathStep[] = [];
  let id = goal;
  while (id !== -1) {
    const pos = world.posOf(id);
    const prev = cameFrom[id]!;
    if (prev === -1) {
      steps.push({ ...pos, via: 'start' });
    } else {
      const via = VIA_NAMES[viaKind[id]!]!;
      const step: PathStep = { ...pos, via };
      if (via === 'door') step.door = viaRef[id]!;
      if (via === 'stairs') step.stair = viaRef[id]!;
      steps.push(step);
    }
    id = prev;
  }
  return steps.reverse();
}

/**
 * Drops the tiles a character can walk straight past, so routes cut across
 * open floor instead of following the grid. Doors and stairs always stay.
 */
export function straighten(world: World, steps: readonly PathStep[]): PathStep[] {
  if (steps.length <= 2) return steps.slice();
  const out: PathStep[] = [steps[0]!];
  let i = 0;
  while (i < steps.length - 1) {
    const a = steps[i]!;
    let j = i + 1;
    // Walk forward while the next tile is plain walking on the same level,
    // then pull back to the farthest one that can be reached in a straight line.
    let reach = i + 1;
    while (reach + 1 < steps.length && steps[reach + 1]!.via === 'walk' && steps[reach]!.via === 'walk') reach++;
    if (steps[i + 1]!.via === 'walk') {
      for (let k = reach; k > i + 1; k--) {
        const b = steps[k]!;
        if (world.lineOfSight(a.level, a.x, a.y, b.x, b.y)) {
          j = k;
          break;
        }
      }
    }
    out.push(steps[j]!);
    i = j;
  }
  return out;
}

/** The route a character will actually walk, or null. */
export function planRoute(
  world: World,
  from: TilePos,
  goals: readonly TilePos[],
  options: PathOptions = {},
): PathStep[] | null {
  const path = findPath(world, from, goals, options);
  return path ? straighten(world, path) : null;
}

/**
 * The cost of the cheapest route from one tile to every tile of the map
 * (Infinity where there is none), indexed by World.nodeId. Used when a
 * character weighs many objects at once: one flood instead of one search each.
 */
export function distanceMap(world: World, from: TilePos, options: PathOptions = {}): Float64Array {
  const dist = new Float64Array(world.nodeCount).fill(Infinity);
  if (!world.hasLevel(from.level) || !world.isWalkable(from.level, from.x, from.y)) return dist;
  const closed = new Uint8Array(world.nodeCount);
  const open = new MinHeap();
  const start = world.nodeId(from);
  dist[start] = 0;
  open.push(start, 0);

  const relax = (fromId: number, to: TilePos, cost: number): void => {
    const id = world.nodeId(to);
    const candidate = dist[fromId]! + cost;
    if (closed[id] || candidate >= dist[id]!) return;
    dist[id] = candidate;
    open.push(id, candidate);
  };

  while (open.size > 0) {
    const current = open.pop();
    if (closed[current]) continue;
    closed[current] = 1;
    const pos = world.posOf(current);
    const { level, x, y } = pos;
    for (const side of ALL_DIRS) {
      const step = world.step(level, x, y, side);
      if (step === 'blocked') continue;
      const v = DIR_VECTORS[side];
      const to = { level, x: x + v.dx, y: y + v.dy };
      const base = 1 + world.tileCost(level, to.x, to.y);
      if (step === 'open') relax(current, to, base);
      else if (step.state !== 'locked' || options.canPassLocked?.(step)) {
        relax(current, to, base + (step.state === 'open' ? 0 : CLOSED_DOOR_COST));
      }
    }
    for (const [dx, dy] of DIAGONALS) {
      if (!world.diagonalOpen(level, x, y, dx, dy)) continue;
      const to = { level, x: x + dx, y: y + dy };
      relax(current, to, Math.SQRT2 + world.tileCost(level, to.x, to.y));
    }
    for (const link of world.stairLinksFrom(pos)) relax(current, link.to, link.cost);
  }
  return dist;
}

/** A binary heap of node ids ordered by priority. */
class MinHeap {
  private ids: number[] = [];
  private keys: number[] = [];

  get size(): number {
    return this.ids.length;
  }

  push(id: number, key: number): void {
    const ids = this.ids;
    const keys = this.keys;
    let i = ids.length;
    ids.push(id);
    keys.push(key);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (keys[parent]! <= key) break;
      ids[i] = ids[parent]!;
      keys[i] = keys[parent]!;
      i = parent;
    }
    ids[i] = id;
    keys[i] = key;
  }

  pop(): number {
    const ids = this.ids;
    const keys = this.keys;
    const top = ids[0]!;
    const lastId = ids.pop()!;
    const lastKey = keys.pop()!;
    const n = ids.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        let child = 2 * i + 1;
        if (child >= n) break;
        if (child + 1 < n && keys[child + 1]! < keys[child]!) child++;
        if (keys[child]! >= lastKey) break;
        ids[i] = ids[child]!;
        keys[i] = keys[child]!;
        i = child;
      }
      ids[i] = lastId;
      keys[i] = lastKey;
    }
    return top;
  }
}
