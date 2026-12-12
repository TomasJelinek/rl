import { dateAtTick } from '../core/calendar.ts';
import type { Rng } from '../core/rng.ts';
import { fill } from '../core/text.ts';
import { distanceMap } from '../path/astar.ts';
import type { TilePos, WorldObject } from '../world/types.ts';
import type { World } from '../world/world.ts';
import { CLEAN, DIRTY, REPAIR, type ActionCatalog, type ActionDef } from './actions.ts';
import { tileOf, type Character, type Option } from './character.ts';
import { NEEDS, NEED_INFO, urgency, type Need } from './needs.ts';

/** Score lost per tile of walking. */
const WALK_COST = 0.2;
/** Below this nothing is worth doing, and the character idles. */
export const MIN_SCORE = 3;
const NOISE = 3;
/** Walking speed, for estimating how long an errand takes. */
const TILES_PER_MINUTE = 3;
/** Bedtime is a duty that is due at night (docs/design.md section 5). */
const BEDTIME_BONUS = 25;
/** By day, bed is only for the exhausted. */
const EXHAUSTED = 25;
const OTHER_BED_FACTOR = 0.4;
const REPAIR_SCORE = 13;

export function isNight(tick: number): boolean {
  const hour = dateAtTick(tick).hour;
  return hour >= 22 || hour < 6;
}

function inHours(hours: [number, number], tick: number): boolean {
  const date = dateAtTick(tick);
  const now = date.hour + date.minute / 60;
  return hours[0] <= hours[1] ? now >= hours[0] && now < hours[1] : now >= hours[0] || now < hours[1];
}

/** How much less fun an action is when it was done a lot lately. */
export function varietyFactor(c: Character, object: WorldObject, action: ActionDef): number {
  return 1 / (1 + 0.6 * (c.recent[`${object.type.id}.${action.id}`] ?? 0));
}

/**
 * The need part of the decision formula:
 *   Σ over needs ( urgency(need) × amount the advert restores )
 * An advert cannot restore more than is missing, and what it costs counts against it.
 */
export function needScore(
  c: Character,
  action: ActionDef,
  funFactor: number,
  effects: Partial<Record<Need, number>> = action.effects,
): { score: number; top: Need | null } {
  let score = 0;
  let top: Need | null = null;
  let topPart = 0;
  for (const need of NEEDS) {
    const amount = effects[need];
    if (!amount) continue;
    const value = c.needs[need];
    let part: number;
    if (amount > 0) {
      const offered = action.until === need ? 100 : amount * (need === 'fun' ? funFactor : 1);
      part = urgency(value) * Math.min(offered, 100 - value);
    } else {
      part = urgency(value) * amount;
    }
    score += part;
    if (part > topPart) {
      topPart = part;
      top = need;
    }
  }
  return { score, top };
}

/** How long an action takes with its later stages, in game minutes. */
export function chainMinutes(catalog: ActionCatalog, action: ActionDef): number {
  let total = action.minutes;
  let next = action.then ? catalog.find(action.then.type, action.then.action) : null;
  for (let guard = 0; next && guard < 4; guard++) {
    total += next.minutes;
    next = next.then ? catalog.find(next.then.type, next.then.action) : null;
  }
  return total;
}

/** The effects of an action together with its later stages: cooking counts the eating. */
export function chainEffects(catalog: ActionCatalog, action: ActionDef): Partial<Record<Need, number>> {
  if (!action.then) return action.effects;
  const total: Partial<Record<Need, number>> = { ...action.effects };
  let next = catalog.find(action.then.type, action.then.action);
  for (let guard = 0; next && guard < 4; guard++) {
    for (const need of NEEDS) {
      const amount = next.effects[need];
      if (amount) total[need] = (total[need] ?? 0) + amount;
    }
    next = next.then ? catalog.find(next.then.type, next.then.action) : null;
  }
  return total;
}

/** The dirtiest thing an action would clean in the object's room. */
export function dirtiestCleanable(world: World, object: WorldObject, types: readonly string[]): number {
  const room = world.roomAtTile(object.level, object.x, object.y);
  let worst = 0;
  for (const other of world.objects) {
    if (!types.includes(other.type.id) || other.dirt <= worst) continue;
    if (world.roomAtTile(other.level, other.x, other.y) === room) worst = other.dirt;
  }
  return worst;
}

function nearest(world: World, dist: Float64Array, tiles: readonly TilePos[]): number {
  let best = Infinity;
  for (const t of tiles) {
    const d = dist[world.nodeId(t)]!;
    if (d < best) best = d;
  }
  return best;
}

/**
 * Scores every advert the character could act on, best first
 * (docs/design.md section 5). Hobbies, personality, habits, desires and company
 * join the formula in later steps.
 */
export function weigh(world: World, catalog: ActionCatalog, rng: Rng, tick: number, c: Character): Option[] {
  const dist = distanceMap(world, tileOf(c));
  const night = isNight(tick);
  const options: Option[] = [];
  const add = (object: WorldObject, action: ActionDef, score: number, why: string, walk: number): void => {
    options.push({
      object: object.index,
      action: action.id,
      label: fill(action.label, object.type.name),
      score: score - walk + (rng.next() - 0.5) * NOISE,
      why,
      minutes: walk / WALK_COST / TILES_PER_MINUTE + chainMinutes(catalog, action),
    });
  };

  for (const object of world.objects) {
    if (object.user !== null && object.user !== c.id) continue;
    if ((c.avoid[object.index] ?? 0) > tick) continue;
    const d = nearest(world, dist, object.useTiles);
    if (d === Infinity) continue;
    const walk = d * WALK_COST;

    if (object.broken) {
      add(object, REPAIR, REPAIR_SCORE, 'it is broken', walk);
      continue;
    }
    if (object.dirt >= DIRTY) add(object, CLEAN, 5 + object.dirt * 0.08, 'it is filthy', walk);

    for (const action of catalog.own(object.type.id)) {
      if (action.hidden || action.autonomous === false) continue;
      if (action.hours && !inHours(action.hours, tick)) continue;
      if (action.when && !NEEDS.every((n) => action.when![n] === undefined || c.needs[n] < action.when![n]!)) continue;
      const realSleep = action.sleep === true && action.until !== undefined;
      if (realSleep && !night && c.needs.energy >= EXHAUSTED) continue;

      if (action.cleans) {
        const dirt = dirtiestCleanable(world, object, action.cleans);
        if (dirt >= DIRTY) add(object, action, 7 + dirt * 0.08, 'the kitchen is a mess', walk);
        continue;
      }

      const { score: base, top } = needScore(c, action, varietyFactor(c, object, action), chainEffects(catalog, action));
      let score = base;
      let why = top ? NEED_INFO[top].low : 'nothing better to do';
      if (realSleep && night) {
        // Being in bed at night is a duty that is due.
        score += BEDTIME_BONUS;
        why = 'bedtime';
      }
      if (action.sleep && c.bed !== null && object.index !== c.bed && /bed$/.test(object.type.id)) {
        // Someone else's bed: only when their own cannot be had, and reluctantly.
        const own = world.objects[c.bed]!;
        const ownFree = !own.broken && (own.user === null || own.user === c.id) && (c.avoid[own.index] ?? 0) <= tick;
        if (ownFree) continue;
        score *= OTHER_BED_FACTOR;
      }
      add(object, action, score, why, walk);
    }
  }
  return options.sort((a, b) => b.score - a.score);
}

/**
 * Picks at random among the top three scores, weighted by score, so that
 * behaviour is not robotic. Returns null if nothing is worth doing.
 */
export function choose(rng: Rng, options: readonly Option[]): Option | null {
  const top = options.slice(0, 3).filter((o) => o.score >= MIN_SCORE);
  if (top.length === 0) return null;
  let total = 0;
  for (const o of top) total += o.score;
  let roll = rng.next() * total;
  for (const o of top) {
    roll -= o.score;
    if (roll <= 0) return o;
  }
  return top[top.length - 1]!;
}
