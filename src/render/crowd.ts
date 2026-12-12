import { ALL_DIRS, DIR_VECTORS, type Room } from '../sim/world/types.ts';
import type { World } from '../sim/world/world.ts';

/**
 * Where several people stand when the simulation puts them in the same place.
 * The simulation has no collisions: two people can share a tile. These helpers
 * only move the drawn figures, so nobody is seen standing inside anybody else.
 * Plain arithmetic, no graphics, so it can be tested.
 */

/** Closer than this, two standing figures overlap on screen. In tiles. */
export const ELBOW_ROOM = 0.46;
/** The gap between people waiting in a line. */
export const QUEUE_GAP = 0.5;

/**
 * How far sideways from the middle of a shared object a place is: the left or
 * the right half of a double bed, one of three seats along a sofa.
 */
export function slotOffset(slot: number, capacity: number, width: number): number {
  if (capacity <= 1) return 0;
  const place = Math.min(capacity - 1, Math.max(0, slot));
  return (place - (capacity - 1) / 2) * (width / capacity);
}

export interface Standing {
  x: number;
  y: number;
  /** Seated or lying: stays put, and the other one gives way. */
  fixed?: boolean;
}

/**
 * How far to move each figure so that no two stand closer than `room`.
 * Each of a pair gives way by half; next to someone who cannot move, by all of it.
 * Done a few times over, because making room for one neighbour can crowd another.
 */
export function stepAside(people: readonly Standing[], room = ELBOW_ROOM): { x: number; y: number }[] {
  const moves = people.map(() => ({ x: 0, y: 0 }));
  for (let pass = 0; pass < 3; pass++) {
    let crowded = false;
    for (let i = 0; i < people.length; i++) {
      for (let j = i + 1; j < people.length; j++) {
        const a = people[i]!;
        const b = people[j]!;
        if (a.fixed && b.fixed) continue;
        let dx = b.x + moves[j]!.x - a.x - moves[i]!.x;
        let dy = b.y + moves[j]!.y - a.y - moves[i]!.y;
        const distance = Math.hypot(dx, dy);
        if (distance >= room - 1e-9) continue;
        crowded = true;
        if (distance < 1e-6) {
          // On the very same spot: each pair parts in a direction of its own.
          const angle = (i * 3 + j) * 1.3;
          dx = Math.cos(angle);
          dy = Math.sin(angle);
        } else {
          dx /= distance;
          dy /= distance;
        }
        const gap = room - distance;
        const shareA = a.fixed ? 0 : b.fixed ? 1 : 0.5;
        moves[i]!.x -= dx * gap * shareA;
        moves[i]!.y -= dy * gap * shareA;
        moves[j]!.x += dx * gap * (1 - shareA);
        moves[j]!.y += dy * gap * (1 - shareA);
      }
    }
    if (!crowded) break;
  }
  return moves;
}

export interface QueueLine {
  /** The middle of the tile outside the door, where the first in line stands. */
  x: number;
  y: number;
  /** The direction the line runs in, one tile long. */
  dx: number;
  dy: number;
}

/**
 * The line people form outside a room with one door (a bathroom). It runs
 * along the wall beside the door if there is floor there, and otherwise
 * straight back from the door.
 */
export function queueLine(world: World, room: Room): QueueLine | null {
  const door = world.doorsOf(room)[0];
  if (!door) return null;
  const { inside, outside } = world.doorTiles(room, door);
  const awayX = outside.x - inside.x;
  const awayY = outside.y - inside.y;

  /** How many tiles can be walked from the tile outside the door in this direction, up to two. */
  const run = (dx: number, dy: number): number => {
    const side = ALL_DIRS.find((d) => DIR_VECTORS[d].dx === dx && DIR_VECTORS[d].dy === dy);
    if (!side) return 0;
    let x = outside.x;
    let y = outside.y;
    let length = 0;
    while (length < 2 && world.step(outside.level, x, y, side) === 'open' && world.isWalkable(outside.level, x + dx, y + dy)) {
      x += dx;
      y += dy;
      length++;
    }
    return length;
  };

  // Along the wall first (either way), then straight back.
  const ways: [number, number][] = [
    [-awayY, awayX],
    [awayY, -awayX],
    [awayX, awayY],
  ];
  let best = ways[0]!;
  let bestRun = -1;
  for (const way of ways) {
    const length = run(way[0], way[1]);
    if (length > bestRun) {
      bestRun = length;
      best = way;
    }
  }
  return { x: outside.x + 0.5, y: outside.y + 0.5, dx: best[0], dy: best[1] };
}

/** How far from the head of the line the person in this place stands. */
export function queueOffset(line: QueueLine, place: number): { x: number; y: number } {
  const along = Math.max(0, place) * QUEUE_GAP;
  // "|| 0" turns a minus zero into a plain one.
  return { x: line.dx * along || 0, y: line.dy * along || 0 };
}
