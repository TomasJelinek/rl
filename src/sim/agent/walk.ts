import type { PathOptions, PathStep } from '../path/astar.ts';
import { planRoute } from '../path/astar.ts';
import type { TilePos, WorldObject } from '../world/types.ts';
import type { World } from '../world/world.ts';
import { DOOR_OPEN_TICKS, STAIR_SPEED, WALK_SPEED, tileOf, walkSpeed, type Character } from './character.ts';

export type WalkEventKind = 'set-out' | 'arrived' | 'no-route' | 'door-opened' | 'door-closed';
export type Emit = (kind: WalkEventKind, character: Character, detail: { door?: number; object?: number }) => void;
/** For walks nobody needs to hear about: the legs of a run, the last steps towards someone. */
export const QUIET: Emit = () => {};

/**
 * Sends a character towards the nearest of `goals`.
 * Returns false, and leaves the character alone, if there is no way there.
 */
export function startWalk(
  world: World,
  c: Character,
  goals: readonly TilePos[],
  object: WorldObject | null,
  emit: Emit,
): boolean {
  // Someone on the stairs finishes the flight before turning round.
  const onStairs = c.activity === 'on-stairs' && c.route[0]?.via === 'stairs' ? c.route[0] : null;
  const from: TilePos = onStairs ? { level: onStairs.level, x: onStairs.x, y: onStairs.y } : tileOf(c);

  const planned = planRoute(world, from, goals, passOf(c));
  if (!planned) {
    emit('no-route', c, object ? { object: object.index } : {});
    return false;
  }

  const route: PathStep[] = planned.slice(1);
  if (onStairs) {
    route.unshift(onStairs);
  } else if (Math.abs(c.x - (from.x + 0.5)) > 1e-6 || Math.abs(c.y - (from.y + 0.5)) > 1e-6) {
    // Caught between two tiles: step back to the middle of this one first,
    // so the new route cannot clip a corner.
    route.unshift({ ...from, via: 'walk' });
  }

  const end = planned[planned.length - 1]!;
  c.route = route;
  c.goal = { level: end.level, x: end.x, y: end.y };
  c.goalObject = object ? object.index : null;
  emit('set-out', c, object ? { object: object.index } : {});
  if (route.length === 0) arrive(world, c, emit);
  return true;
}

/**
 * Which locked doors a walker plans to go through: one they locked themself,
 * and those they take themselves to have the key to (section 6.2). Whether
 * the key is really in their pocket they find out at the door.
 */
export function passOf(c: Character): PathOptions {
  return { canPassLocked: (door) => door.lockedBy === c.id || (door.lockedBy === null && door.lock !== null && c.keysThought.includes(door.lock)) };
}

/**
 * Stops a character where they are. Someone on the stairs still finishes
 * the flight, because nobody can stand still on a staircase tile.
 */
export function stopWalking(c: Character): void {
  const first = c.route[0];
  c.route = c.activity === 'on-stairs' && first?.via === 'stairs' ? [first] : [];
  c.goal = null;
  c.goalObject = null;
  if (c.activity === 'opening-door') {
    // Hand off the door handle.
    c.activity = 'idle';
    c.wait = 0;
  }
}

/** Moves one character by one tick. */
export function stepWalk(world: World, c: Character, emit: Emit): void {
  c.prevX = c.x;
  c.prevY = c.y;
  c.prevHeight = c.height;

  if (c.wait > 0) {
    c.wait--;
    if (c.wait > 0) return;
  }

  const next = c.route[0];
  if (!next) {
    // Stopped in mid-stride (an interrupted errand): no longer walking.
    c.activity = 'idle';
    return;
  }

  const tx = next.x + 0.5;
  const ty = next.y + 0.5;
  const dx = tx - c.x;
  const dy = ty - c.y;
  const dist = Math.hypot(dx, dy);
  if (dist > 1e-9) c.heading = Math.atan2(dx, dy);

  if (next.via === 'door' && next.door !== undefined) {
    const door = world.doors[next.door]!;
    const key = door.state === 'locked' && door.lockedBy === null && door.lock !== null && c.keys.includes(door.lock);
    if (door.state === 'locked' && !key) {
      // Locked since the route was planned (a bathroom taken), or the key is not in the pocket after all.
      // Someone on an errand then looks for another way round (life.ts).
      c.route = [];
      c.goal = null;
      c.goalObject = null;
      c.activity = 'idle';
      emit('no-route', c, { door: door.index });
      return;
    }
    if (key) {
      // With the key: unlock, go through, and lock it again behind them.
      if (c.activity !== 'opening-door') {
        c.activity = 'opening-door';
        c.wait = DOOR_OPEN_TICKS * 2;
        return;
      }
      door.state = 'open';
      c.openedDoor = door.index;
      c.relock = true;
      emit('door-opened', c, { door: door.index });
    } else if (door.state === 'closed') {
      if (c.activity !== 'opening-door') {
        c.activity = 'opening-door';
        c.wait = DOOR_OPEN_TICKS;
        return;
      }
      door.state = 'open';
      c.openedDoor = door.index;
      emit('door-opened', c, { door: door.index });
    }
  }

  const onStairs = next.via === 'stairs' && next.stair !== undefined;
  const speed = (onStairs ? STAIR_SPEED : WALK_SPEED) * walkSpeed(c);

  if (dist <= speed) {
    c.x = tx;
    c.y = ty;
    c.level = next.level;
    c.height = next.level;
    c.distanceWalked += dist;
    c.route.shift();
    if (c.openedDoor !== null) {
      // The debug character is tidy and closes doors behind them (section 6.1).
      const door = world.doors[c.openedDoor]!;
      if (door.state === 'open') {
        door.state = c.relock ? 'locked' : 'closed';
        emit('door-closed', c, { door: door.index });
      }
      c.openedDoor = null;
      c.relock = false;
    }
    if (c.route.length === 0) arrive(world, c, emit);
    else c.activity = 'walking';
    return;
  }

  c.x += (dx / dist) * speed;
  c.y += (dy / dist) * speed;
  c.distanceWalked += speed;

  if (onStairs) {
    const stair = world.stairs[next.stair!]!;
    const goingUp = next.level === stair.upper;
    const travelled = stair.length + 1 - (dist - speed);
    // The first and last half tile are flat: the foot and the head.
    const climbed = Math.min(1, Math.max(0, (travelled - 0.5) / stair.length));
    c.height = goingUp ? stair.lower + climbed : stair.upper - climbed;
    c.level = climbed < 0.5 ? (goingUp ? stair.lower : stair.upper) : next.level;
    c.activity = 'on-stairs';
  } else {
    c.activity = 'walking';
  }
}

function arrive(world: World, c: Character, emit: Emit): void {
  c.activity = 'idle';
  const object = c.goalObject === null ? null : world.objects[c.goalObject]!;
  if (object) {
    if (object.type.use === 'on') {
      c.heading = HEADING_OF[object.facing];
    } else {
      const ox = object.x + object.w / 2 - c.x;
      const oy = object.y + object.h / 2 - c.y;
      if (Math.hypot(ox, oy) > 1e-9) c.heading = Math.atan2(ox, oy);
    }
  }
  emit('arrived', c, object ? { object: object.index } : {});
}

const HEADING_OF = { S: 0, E: Math.PI / 2, N: Math.PI, W: -Math.PI / 2 } as const;
