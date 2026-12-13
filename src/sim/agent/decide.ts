import { blockedNow } from '../family/director.ts';
import { skillFun } from '../family/growth.ts';
import { choreAt, choreScore } from '../family/chores.ts';
import { dinnerComing } from '../family/week.ts';
import { TICKS_PER_GAME_MINUTE, dateAtTick } from '../core/calendar.ts';
import { fill } from '../core/text.ts';
import { distanceMap } from '../path/astar.ts';
import { passOf } from './walk.ts';
import type { Sim } from '../sim.ts';
import type { Room, TilePos, WorldObject } from '../world/types.ts';
import type { World } from '../world/world.ts';
import { FEAR_FACTOR, fearOf, foodSource, thinksBroken, thinksEmpty, thinksHas, wishFor } from '../mind/mind.ts';
import { hasNews, owesHomework } from '../talk/conversation.ts';
import { hasBusiness } from '../talk/intrigue.ts';
import { believed, subjectOfObject } from '../mind/beliefs.ts';
import { habitOf, promiseBonus } from '../voice/voice.ts';
import { CHAT, CLEAN, COMFORT, DIRTY, HUG, PRANK, REPAIR, ROW, SOCIAL_ACTIONS, SORRY, type ActionCatalog, type ActionDef } from './actions.ts';
import { bedHours, energyState, hasQuirk, tileOf, type Character, type Option } from './character.ts';
import { companyFactor } from './company.ts';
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
/** What they said they would mend is on their mind. */
const ERRAND_BONUS = 8;
/** What they have been told to leave alone tempts them much less, but still tempts. */
const FORBIDDEN_FACTOR = 0.12;
/** Something to tell is a reason to go and talk (section 8.4). */
const NEWS_BONUS = 4;
/** Spouses who stand this badly with each other do not share a bed tonight (section 4.9). */
const QUARREL = 10;
/** Someone ill takes to their bed by day, but only while there is sleep left in them. */
const RESTED = 85;

/** The hours the house as a whole is in bed: the night that can run fast. */
export function isNight(tick: number): boolean {
  const hour = dateAtTick(tick).hour;
  return hour >= 22 || hour < 6;
}

/** Whether it is this character's own time to be in bed. */
export function inBedtime(c: Character, tick: number): boolean {
  const [bed, up] = bedHours(c);
  return inHours([bed % 24, up], tick);
}

function inHours(hours: [number, number], tick: number): boolean {
  const date = dateAtTick(tick);
  const now = date.hour + date.minute / 60;
  return hours[0] <= hours[1] ? now >= hours[0] && now < hours[1] : now >= hours[0] || now < hours[1];
}

/** How much less fun something is when it was done a lot lately (section 5, variety). */
export function staleness(c: Character, key: string): number {
  return 1 / (1 + 0.6 * (c.recent[key] ?? 0));
}

export function varietyFactor(c: Character, object: WorldObject, action: ActionDef): number {
  return staleness(c, `${object.type.id}.${action.id}`);
}

/** A hobby multiplies the Fun of what belongs to it (section 4.4). Anything not a hobby of theirs leaves them cold. */
export function hobbyFactor(c: Character, action: ActionDef): number {
  if (!action.hobby) return 1;
  return 0.4 + (c.hobbies[action.hobby] ?? 20) * 0.011;
}

/** How much of an action's Fun this character gets out of it right now. */
export function funFactor(c: Character, object: WorldObject, action: ActionDef): number {
  return varietyFactor(c, object, action) * hobbyFactor(c, action) * skillFun(c, action);
}

/** How many places an action takes up: lying down on the sofa takes all of it. */
export function placesNeeded(object: WorldObject, action: ActionDef): number {
  const stretchedOut = action.on === true && action.pose === 'lie' && !/bed$/.test(object.type.id);
  return stretchedOut ? (object.type.capacity ?? 1) : 1;
}

/** Whether there is room on an object for this character (who may be on it already). */
export function isFree(object: WorldObject, id: number, places = 1): boolean {
  let others = 0;
  for (const user of object.users) if (user !== id) others++;
  return others + places <= (object.type.capacity ?? 1);
}

/**
 * Whether a bathroom is not this character's to walk into: someone has it, or
 * others are already waiting for it and they would be jumping the queue.
 */
export function bathroomTaken(room: Room, id: number): boolean {
  if (!room.bathroom) return false;
  if (room.user !== null) return room.user !== id;
  return room.queue.length > 0 && room.queue[0] !== id;
}

/** Dirt at which this character thinks something needs cleaning: the neat sooner, the sloppy later. */
export function dirtLimit(c: Character): number {
  return DIRTY - (c.personality.neatness - 50) * 0.4;
}

function tidiness(c: Character): number {
  return (0.5 + c.personality.neatness / 100) * (c.stage === 'child' ? 0.5 : 1);
}

/**
 * The need part of the decision formula:
 *   Σ over needs ( urgency(need) × amount the advert restores )
 * An advert cannot restore more than is missing, and what it costs counts against it.
 */
export function needScore(
  c: Character,
  action: ActionDef,
  fun: number,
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
      const offered = action.until === need ? 100 : amount * (need === 'fun' ? fun : 1);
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

/** What ends up being eaten, if anything: cooking leads to a meal. */
export function chainFood(catalog: ActionCatalog, action: ActionDef): string | null {
  let current: ActionDef | null = action;
  for (let guard = 0; current && guard < 5; guard++) {
    if (current.food) return current.food;
    current = current.then ? catalog.find(current.then.type, current.then.action) : null;
  }
  return null;
}

/** The dirtiest thing an action would clean in the object's room. */
export function dirtiestCleanable(world: World, object: WorldObject, types: readonly string[]): number {
  const room = world.roomOf(object);
  let worst = 0;
  for (const other of world.objects) {
    if (!types.includes(other.type.id) || other.dirt <= worst) continue;
    if (world.roomOf(other) === room) worst = other.dirt;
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
 * How much this character wants to do this at this object right now, walking
 * aside: needs, hobbies, tastes, temperament and company. Null if they would
 * never think of it by themselves. Used for choosing, and to tell whether an
 * order goes against the grain.
 */
/**
 * Whether something is for this person at all: their age, their own bed and
 * not someone else's room. Not whether they feel like it just now.
 */
export function suits(sim: Sim, c: Character, object: WorldObject, action: ActionDef): boolean {
  // A chore that is theirs and due is for them, whatever it is.
  if (sim.life?.chores && choreAt(sim, c, object, action)) return true;
  if (action === REPAIR) return c.stage !== 'child';
  if (action.duty === 'homework') return c.stage !== 'adult';
  if (action.hidden || action.autonomous === false) return false;
  // No power, a storm, a fire; and nobody cooks for themself when dinner is on its way.
  if (blockedNow(sim, object) !== null || (action.id === 'cook' && dinnerComing(sim))) return false;
  if (action.stages && !action.stages.includes(c.stage)) return false;
  if (action.cleans && c.stage === 'child') return false;
  if (action.sleep && c.bed !== null && object.index !== c.bed && (action.until !== undefined || /bed$/.test(object.type.id))) return false;
  const owners = sim.world.roomOf(object)?.owners ?? [];
  return owners.length === 0 || owners.includes(c.name);
}

/** Whether a reward could move them to it (section 9.6): chores are what rewards are for; otherwise only what is for them at all. */
export function forReward(sim: Sim, c: Character, object: WorldObject, action: ActionDef): boolean {
  return action === CLEAN || action.cleans !== undefined || suits(sim, c, object, action);
}

export function appeal(sim: Sim, c: Character, object: WorldObject, action: ActionDef): { score: number; why: string } | null {
  const wanted = plainAppeal(sim, c, object, action);
  // What they were praised for they do more readily; what they were scolded for, less (section 9.7).
  const habit = habitOf(c, `${object.type.id}.${action.id}`);
  if (wanted && habit !== 0) wanted.score *= 1 + habit;
  return wanted;
}

function plainAppeal(sim: Sim, c: Character, object: WorldObject, action: ActionDef): { score: number; why: string } | null {
  const { world, catalog, tick } = sim;
  // A chore that is theirs and due (section 5; family/chores.ts).
  const chore = sim.life?.chores ? choreScore(sim, c, object, action) : null;
  if (chore) return chore;
  if (action === REPAIR) {
    // What they hold to be broken they set out to mend, and find out there if someone got to it first.
    if (!(object.broken || thinksBroken(c, object, tick)) || c.stage === 'child') return null;
    const skill = Math.min(1.3, Math.max(0.25, c.skills.handiness / 7));
    // A house with no working toilet is an emergency: the last one cannot wait.
    const isToilet = catalog.own(object.type.id).some((a) => (a.effects.bladder ?? 0) > 0);
    const lastOne = isToilet && !world.objects.some((o) => o.type.id === object.type.id && !o.broken);
    const promised = c.errands.some((e) => e.object === object.index);
    const score = REPAIR_SCORE * skill * (c.stage === 'teen' ? 0.5 : 1) + (lastOne ? 12 : 0) + (promised ? ERRAND_BONUS : 0);
    return { score, why: lastOne ? 'nothing else works' : promised ? 'said they would' : 'it is broken' };
  }
  if (action === CLEAN) {
    if (object.dirt < dirtLimit(c)) return null;
    return { score: (5 + object.dirt * 0.08) * tidiness(c), why: 'it is filthy' };
  }
  if (action.duty === 'homework') {
    // A duty that is due (section 5): the strong-willed get on with it, the others need a push.
    if (c.homework !== 'due' || inBedtime(c, tick)) return null;
    let score = c.attributes.willpower * 1.1 - 1;
    if (owesHomework(sim, c)) score += 12;
    if (c.forbidden) score += 6;
    // No going out before it is done.
    if (c.evening?.state === 'wants') score += 6;
    return { score, why: owesHomework(sim, c) ? 'promised to' : 'homework is due' };
  }
  if (action.hidden || action.autonomous === false) return null;
  if (action.stages && !action.stages.includes(c.stage)) return null;
  if (action.hours && !inHours(action.hours, tick)) return null;
  if (action.when && !NEEDS.every((n) => action.when![n] === undefined || c.needs[n] < action.when![n]!)) return null;

  const night = inBedtime(c, tick);
  const realSleep = action.sleep === true && action.until !== undefined;
  const ill = c.sick !== null && c.sick.kind !== 'hangover';
  if (realSleep && !night && c.needs.energy >= (ill ? RESTED : EXHAUSTED)) return null;
  // Nobody goes to bed with a child still out (family/curfew.ts).
  if (action.sleep && c.waitingUp !== null && c.needs.energy >= 8) return null;
  // And nobody who is waited up for gets past them to bed.
  if (realSleep && c.evening?.state === 'home' && c.evening.knownTo !== null && tick - c.evening.back < 15 * TICKS_PER_GAME_MINUTE && sim.characters[c.evening.knownTo]!.waitingUp === c.id) return null;

  if (action.cleans) {
    const dirt = dirtiestCleanable(world, object, action.cleans);
    if (dirt < dirtLimit(c) || c.stage === 'child') return null;
    return { score: (7 + dirt * 0.08) * tidiness(c), why: 'the kitchen is a mess' };
  }

  const { score: base, top } = needScore(c, action, funFactor(c, object, action), chainEffects(catalog, action));
  let score = base;
  let why = top ? NEED_INFO[top].low : 'nothing better to do';

  const fondness = action.hobby ? (c.hobbies[action.hobby] ?? 0) : 0;
  if (top === 'fun' && fondness >= 60) why = 'loves it';
  // The lively cannot sit still for long: their favourite things pull harder (section 4.2).
  if (fondness >= 80) score += Math.max(0, c.personality.activity - 50) * 0.07;
  const food = chainFood(catalog, action);
  if (food && c.likes.includes(food)) score += 2.5;
  if (food && c.hates.includes(food)) score *= 0.6;
  // Nobody wants the same thing to eat three times a day.
  if (food) score *= 0.4 + 0.6 * varietyFactor(c, object, action);
  if (action.active) {
    score *= 0.55 + c.personality.activity / 100;
    if (energyState(c) === 'hyper') {
      score += 5;
      why = 'full of beans';
    }
    if (ill) score *= 0.3;
  }
  if (c.stress >= 60 && action.hobby && (c.hobbies[action.hobby] ?? 0) >= 85) {
    // Coping, each in their own way (section 4.7).
    score += 6;
    why = 'needs to unwind';
  }
  if (action.sleep && ill && c.needs.energy < RESTED) {
    score += 8;
    why = 'feeling ill';
  }
  if (action.alcohol && c.stress >= 40) {
    // Coping (section 4.7).
    score += 5;
    why = 'needs a drink';
  }
  if (realSleep && night) {
    // Being in bed at night is a duty that is due.
    score += BEDTIME_BONUS;
    why = 'bedtime';
    // First the toilet and a glass of water, or the night will be a short one.
    if (c.needs.bladder < 55 || c.needs.thirst < 45) score -= 12;
  }
  if (action.sleep && c.bed !== null && object.index !== c.bed && (realSleep || /bed$/.test(object.type.id))) {
    // Someone else's bed, or the sofa: only when their own cannot be had, and reluctantly.
    if (ownBedFree(sim, c)) return null;
    score *= OTHER_BED_FACTOR;
    // Least of all a bed in someone else's room: the sofa comes first (section 4.9).
    const owners = world.roomOf(object)?.owners ?? [];
    if (owners.length > 0 && !owners.includes(c.name)) score *= 0.5;
  }
  if (action.sleep && object.index === c.bed && sharedWithFoe(c, object)) return null;

  score *= companyFactor(sim, c, object, action);
  if (c.shame >= 30 && othersIn(sim, c, object) > 0) score *= 0.6;
  // What they have set their heart on pulls; what they dread pushes away (section 4.6).
  const wish = wishFor(c, action);
  if (wish) {
    score += 3;
    why = `wants to ${wish.label}`;
  }
  if (fearOf(sim, c, object, action)) score *= FEAR_FACTOR;
  if (c.forbidden && action.group === c.forbidden.group && tick < c.forbidden.until) score *= FORBIDDEN_FACTOR;
  return { score, why };
}

function ownBedFree(sim: Sim, c: Character): boolean {
  const own = sim.world.objects[c.bed!]!;
  if (own.broken || !isFree(own, c.id) || (c.avoid[own.index] ?? 0) > sim.tick) return false;
  return !sharedWithFoe(c, own);
}

/** After a quarrel one of the two takes the sofa (section 4.9). */
function sharedWithFoe(c: Character, bed: WorldObject): boolean {
  for (const user of bed.users) {
    if (user !== c.id && (c.relations[user]?.affinity ?? 0) < QUARREL) return true;
  }
  return false;
}

function othersIn(sim: Sim, c: Character, object: WorldObject): number {
  const room = sim.world.roomOf(object);
  let n = 0;
  for (const o of sim.characters) {
    if (o !== c && !o.pose.asleep && sim.world.roomAtTile(o.level, Math.floor(o.x), Math.floor(o.y)) === room) n++;
  }
  return n;
}

/**
 * Scores everything the character could do, best first (docs/design.md
 * section 5): every advert in the house, and every person they could turn to.
 * It rolls the dice for the small random part of each score, so it is part of
 * the game's course: the UI must read `c.options`, never call this.
 */
export function weigh(sim: Sim, c: Character): Option[] {
  const { world, catalog, rng, tick } = sim;
  const dist = distanceMap(world, tileOf(c), passOf(c));
  const options: Option[] = [];
  const add = (object: WorldObject, action: ActionDef, score: number, why: string, tiles: number, penalty: number, extraMinutes: number): void => {
    const walk = tiles * WALK_COST;
    options.push({
      object: object.index,
      person: null,
      action: action.id,
      label: fill(action.label, object.type.name),
      score: score - walk - penalty + (rng.next() - 0.5) * NOISE,
      why,
      minutes: tiles / TILES_PER_MINUTE + chainMinutes(catalog, action) + extraMinutes,
    });
  };

  // What the Voice promised something for pulls by that much more, whether or not they would have thought of it (section 9.6).
  const offer = (object: WorldObject, action: ActionDef, wanted: { score: number; why: string } | null): { score: number; why: string } | null => {
    const bonus = sim.promises.length === 0 ? 0 : promiseBonus(sim, c, object, action);
    if (bonus <= 0) return wanted;
    if (!wanted && !forReward(sim, c, object, action)) return null;
    return { score: (wanted?.score ?? 0) + bonus, why: 'the Voice promised something for it' };
  };

  for (const object of world.objects) {
    if ((c.avoid[object.index] ?? 0) > tick) continue;
    // What is kept locked is only for whoever has the key, or thinks so.
    if (object.type.lock && !c.keysThought.includes(object.type.lock)) continue;
    // What they know to be gone they do not go looking for again.
    if (object.hidden && believed(c.beliefs, subjectOfObject(object.index), 'there', tick) === 'no') continue;
    // A bathroom someone else has: it can be waited for, at a price (section 6.1).
    const room = world.roomOf(object);
    const taken = room !== null && bathroomTaken(room, c.id);
    let d: number;
    let waitScore = 0;
    let waitMinutes = 0;
    if (taken) {
      d = Infinity;
      for (const door of world.doorsOf(room)) d = Math.min(d, dist[world.nodeId(world.doorTiles(room, door).outside)]!);
      waitScore = 6 + 4 * room.queue.length;
      waitMinutes = 8 * (room.queue.length + 1);
    } else {
      if (!isFree(object, c.id)) continue;
      d = nearest(world, dist, object.useTiles);
    }
    if (d === Infinity) continue;

    // They go by what they believe, not by how things are (section 7). What they
    // hold to be broken can only be mended; what broke unseen they will find out.
    if (thinksBroken(c, object, tick)) {
      const mend = offer(object, REPAIR, appeal(sim, c, object, REPAIR));
      if (mend) add(object, REPAIR, mend.score, mend.why, d, waitScore, waitMinutes);
      continue;
    }
    const clean = offer(object, CLEAN, appeal(sim, c, object, CLEAN));
    if (clean) add(object, CLEAN, clean.score, clean.why, d, waitScore, waitMinutes);

    for (const action of catalog.own(object.type.id)) {
      if (!taken && !isFree(object, c.id, placesNeeded(object, action))) continue;
      if (action.takes) {
        // No use cooking if they believe there is nothing to cook with.
        const source = foodSource(sim, object, action);
        if (!source || thinksEmpty(c, source, tick)) continue;
      }
      // Nobody goes for a cake they have not heard of.
      if (action.item && !thinksHas(c, object, action.item, tick)) continue;
      const wanted = offer(object, action, appeal(sim, c, object, action));
      if (wanted) add(object, action, wanted.score, wanted.why, d, waitScore, waitMinutes);
    }
  }

  // --- The others in the house.
  for (const other of sim.characters) {
    if (other === c || other.away || other.pose.asleep || other.activity === 'on-stairs') continue;
    const where = tileOf(other);
    const d = dist[world.nodeId(where)]!;
    if (d === Infinity) continue;
    if (world.roomAtTile(where.level, where.x, where.y)?.bathroom) continue;
    const walk = Math.max(0, d - 1) * WALK_COST;
    for (const action of SOCIAL_ACTIONS) {
      const wanted = socialAppeal(sim, c, other, action);
      if (!wanted) continue;
      options.push({
        object: null,
        person: other.id,
        action: action.id,
        label: action.label.replace('{name}', other.name),
        score: wanted.score * (1 + habitOf(c, `social.${action.id}`)) - walk + (rng.next() - 0.5) * NOISE,
        why: wanted.why,
        minutes: walk / WALK_COST / TILES_PER_MINUTE + action.minutes,
      });
    }
  }
  return options.sort((a, b) => b.score - a.score);
}

/** How much one character wants to turn to another, and what for (sections 4.8 and 4.9). */
export function socialAppeal(sim: Sim, c: Character, other: Character, action: ActionDef): { score: number; why: string } | null {
  const relation = c.relations[other.id];
  const affinity = relation?.affinity ?? 0;
  const role = relation?.role ?? null;
  const stale = staleness(c, `social.${action.id}`);
  const shy = Math.max(0.2, 1 - c.shame / 120);
  const beside = sim.world.roomAtTile(c.level, Math.floor(c.x), Math.floor(c.y)) === sim.world.roomAtTile(other.level, Math.floor(other.x), Math.floor(other.y));

  if (action === CHAT) {
    if (other.meltdown) return null;
    const { score } = needScore(c, action, stale);
    const warmth = Math.max(0.2, 0.7 + affinity / 150);
    // A question to ask, someone to accuse, something to own up to: that will not wait for a chatty mood.
    const business = hasBusiness(sim, c, other);
    const news = business === null && hasNews(sim, c, other);
    const base = score * warmth * (0.6 + c.personality.extraversion / 125) * shy * stale;
    if (business) return { score: base + business.bonus * stale, why: business.why };
    return { score: base + (news ? NEWS_BONUS * stale : 0), why: news ? 'has something to tell' : NEED_INFO.social.low };
  }
  if (action === HUG) {
    if (affinity < 35 || other.meltdown?.style === 'rage') return null;
    let bonus = 0;
    if (role === 'spouse') bonus = 4;
    else if (role === 'parent' && c.stage === 'child') bonus = 5;
    else if (role === 'child' && other.stage === 'child') bonus = 2;
    if (other.mood < -20 || other.stress > 60) bonus += 3;
    const { score } = needScore(c, action, 1);
    let total = (score + bonus) * (0.5 + c.personality.kindness / 100) * stale * stale * shy;
    // Teens are embarrassed by hugs (section 4.9).
    if (c.stage === 'teen' || other.stage === 'teen') total *= 0.3;
    return { score: total, why: 'fond of ' + other.name };
  }
  const even = c.desires.some((d) => d.kind === 'even' && d.person === other.id);
  if (action === ROW) {
    // Whoever has just had it out with someone, or has just blown their top, has had enough for now.
    if (c.moodlets.some((m) => m.id === `row-${other.id}` || m.id === 'meltdown')) return null;
    let score = (even ? 4 : 0) + (c.stress - 20) * 0.3 - Math.max(-40, affinity) * 0.12 - c.personality.kindness * 0.04 - c.personality.calm * 0.04;
    if (hasQuirk(c, 'abrasive')) score += 4;
    if (role === 'sibling' && beside) score += 3;
    if (c.mood < -30) score += 3;
    if (other.meltdown || other.sick) score -= 6;
    return score > 0 ? { score: score * stale * stale, why: affinity < 0 ? `cannot stand ${other.name} today` : 'on edge' } : null;
  }
  if (action === PRANK) {
    const prankster = hasQuirk(c, 'prankster');
    if (!prankster && !even && !(c.personality.playfulness >= 70 && c.stress >= 75)) return null;
    if (other.meltdown || other.sick) return null;
    const { score } = needScore(c, action, stale);
    // Getting even is a wish of its own (section 4.6).
    if (even) return { score: score * 0.8 + 6 * stale, why: `getting even with ${other.name}` };
    return { score: score * 0.8 + (prankster ? 2 : 0) * stale, why: 'cannot resist' };
  }
  if (action === SORRY) {
    // Only once they have felt the cold shoulder, or want to make it up by themselves.
    const snubbed = c.moodlets.some((m) => m.id === `snub-${other.id}`);
    const wish = c.desires.some((d) => d.kind === 'make-up' && d.person === other.id);
    if ((!snubbed && !wish) || other.meltdown) return null;
    const score = (snubbed ? 3 : 0) + (wish ? 6 : 0) + c.personality.kindness * 0.07 - (hasQuirk(c, 'abrasive') ? 3 : 0);
    return score > 0 ? { score: score * stale, why: `wants to make it up with ${other.name}` } : null;
  }
  if (action === COMFORT) {
    if (c.personality.kindness < 60) return null;
    const needsIt = other.sick !== null || other.stress >= 65 || other.meltdown?.style === 'cry';
    if (!needsIt) return null;
    return { score: (9 + c.personality.kindness * 0.05 + affinity * 0.03) * stale * stale, why: `${other.name} is having a hard time` };
  }
  return null;
}

/**
 * Picks at random among the top three scores, weighted by score, so that
 * behaviour is not robotic. Returns null if nothing is worth doing.
 */
export function choose(rng: { next(): number }, options: readonly Option[]): Option | null {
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
