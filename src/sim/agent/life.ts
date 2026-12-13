import { capitalise } from '../core/text.ts';
import { challengeTidy } from '../family/challenges.ts';
import { choreDone } from '../family/chores.ts';
import { blockedNow } from '../family/director.ts';
import { practise } from '../family/growth.ts';
import { awayText, outingText, stepOuting } from '../family/week.ts';
import { TICKS_PER_DAY, TICKS_PER_GAME_HOUR, TICKS_PER_GAME_MINUTE } from '../core/calendar.ts';
import { fill, lowerFirst, the } from '../core/text.ts';
import { distanceMap, planRoute } from '../path/astar.ts';
import type { Sim } from '../sim.ts';
import { sameTile, type Room, type TilePos, type WorldObject } from '../world/types.ts';
import {
  CHAT,
  FETCH,
  CLEAN,
  COLLAPSE,
  CRY,
  KICK,
  LOOK,
  MESS,
  REPAIR,
  RETCH,
  SPOT_ACTIONS,
  SULK,
  WEAR_BREAK_CHANCE,
  socialAction,
  worksWhenBroken,
  type ActionDef,
  type MoodletDef,
} from './actions.ts';
import { tileOf, type Character, type MeltdownStyle, type Option, type Task } from './character.ts';
import { companions } from './company.ts';
import { bathroomTaken, chainEffects, choose, dirtLimit, funFactor, inBedtime, isFree, placesNeeded, suits, weigh } from './decide.ts';
import { STRESS_AFTER_MELTDOWN, addShame, addStress, meltdownStyle, meltdownTicks, react, updateFeelings, witnesses } from './feelings.ts';
import { afterEating, afterExertion, fallSick, rollMishap, sickRate, updateHealth } from './health.ts';
import { commit, embarrass, maybeBump, mended } from '../mind/secrets.ts';
import { quip } from '../talk/humour.ts';
import { person } from '../mind/thought.ts';
import { CRITICAL, NEEDS, NEED_INFO, RECOVERED, clampNeed, decayPerTick, type Need } from './needs.ts';
import { SEEN, believed, learn, subjectOfObject } from '../mind/beliefs.ts';
import { experience, faceFear, fearOf, foodSource, letDown, lookForItems, lookInside, progressWish, see, thinksBroken, updateMind } from '../mind/mind.ts';
import { closeTalk, homeworkExpected, hurry, mutter, owesHomework, talkOf, updateDeals } from '../talk/conversation.ts';
import { hearers, homeworkSubject, speak } from '../talk/speech.ts';
import { bond, continueSocial, finishSocial, startSocial } from './social.ts';
import { QUIET, passOf, startWalk, stopWalking } from './walk.ts';
import { holdsKey } from '../things/items.ts';
import { keyMissing, maybeDrop, questText, stepQuest } from '../things/quests.ts';
import { findGone, voiceDone } from '../voice/voice.ts';

/** How long an object that could not be reached is left alone. */
const AVOID_TICKS = 2 * TICKS_PER_GAME_HOUR;
/** Every game hour the memory of what was done lately fades (half gone in six hours). */
const RECENT_FADE = Math.pow(0.5, 1 / 6);
/** An action only counts as helping a critical need if it restores at least this much. */
const REAL_HELP = 20;
const QUICKEST_FIRST: readonly Need[] = ['bladder', 'bowel', 'thirst', 'hunger'];
/** Which critical need is seen to first. */
const CRITICAL_ORDER: readonly Need[] = ['bladder', 'bowel', 'thirst', 'hunger', 'energy', 'hygiene', 'fun', 'social'];
const ACCIDENT_MOODLETS: Record<'bladder' | 'bowel', MoodletDef> = {
  bladder: { id: 'accident-bladder', label: 'did not make it to the toilet', value: -15, hours: 8 },
  bowel: { id: 'accident-bowel', label: 'did not make it to the toilet at all', value: -25, hours: 12 },
};
/** How long someone waits outside a bathroom before giving up, in game minutes. */
const PATIENCE = 25;
const PATIENCE_ORDERED = 45;
/** How likely someone forgets to lock the bathroom door (docs/design.md section 6.1). */
const FORGETS_LOCK = 0.1;
const FORGETS_LOCK_CARELESS = 0.4;
const BARGES_IN = 0.6;
/** Nobody asks leave for the same thing again sooner than this. */
const ASK_AGAIN = 2 * TICKS_PER_GAME_HOUR;
const MELTDOWN_TEXT = {
  rage: 'has had enough and is in a rage',
  hide: 'has had enough and wants to be left alone',
  chaos: 'has had enough and is running wild',
  cry: 'has had enough and is in tears',
} as const;
/** The face of each kind of meltdown. */
export const MELTDOWN_ICON: Record<MeltdownStyle, string> = { rage: '🤬', hide: '😤', chaos: '🌪️', cry: '😭' };

/** The action a task refers to. */
export function actionOf(sim: Sim, task: Task): ActionDef {
  let action: ActionDef | null | undefined;
  if (task.person !== null) action = socialAction(task.action);
  else if (task.object === null) action = SPOT_ACTIONS.get(task.action);
  else action = sim.catalog.find(sim.world.objects[task.object]!.type.id, task.action);
  if (!action) throw new Error(`No action "${task.action}"`);
  return action;
}

/** A task with the usual defaults. */
export function newTask(action: ActionDef, fields: Partial<Task>): Task {
  const totalTicks = action.minutes * TICKS_PER_GAME_MINUTE;
  return {
    object: null,
    person: null,
    action: action.id,
    seat: null,
    slot: 0,
    phase: 'going',
    waitUntil: 0,
    barging: false,
    alone: false,
    tries: 0,
    ticksLeft: totalTicks,
    totalTicks,
    commanded: false,
    funFactor: 1,
    hygieneFactor: 1,
    why: '',
    ...fields,
  };
}

/** "having a snack", "on the way to pee", "standing around". For "Viktor is ...". */
export function describe(sim: Sim, c: Character): string {
  const out = awayText(c);
  if (out) return out;
  const task = c.task;
  if (task) {
    const action = actionOf(sim, task);
    if (task.person !== null) {
      const name = sim.characters[task.person]!.name;
      const text = task.phase === 'doing' ? action.doing : `going to ${lowerFirst(action.label)}`;
      return text.replace('{name}', name);
    }
    const object = task.object === null ? null : sim.world.objects[task.object]!;
    const name = object ? object.type.name : null;
    if (task.phase === 'waiting') return `waiting for ${the(sim.world.roomOf(object!)?.name ?? 'bathroom')}`;
    if (task.phase === 'doing') return task.alone && action.alone ? action.alone.doing : fill(action.doing, name);
    return `going to ${lowerFirst(fill(action.label, name))}`;
  }
  if (c.fire) return c.fire.role === 'fight' ? 'fighting the fire' : c.fire.role === 'flee' ? 'getting out of the house' : c.fire.role === 'freeze' ? 'frozen to the spot' : 'watching the fire';
  const leaving = outingText(c);
  if (leaving) return leaving;
  const quest = questText(sim, c);
  if (quest) return quest;
  if (c.activity === 'on-stairs') return 'on the stairs';
  if (c.route.length > 0 || c.activity !== 'idle') return 'walking';
  return c.meltdown ? 'beside themself' : 'standing around';
}

/** The icon for what a character is doing, or null. */
export function iconOf(sim: Sim, c: Character): string | null {
  const task = c.task;
  if (!task) return null;
  const action = actionOf(sim, task);
  if (task.phase === 'waiting') return '⏳';
  return task.alone && action.alone ? action.alone.icon : action.icon;
}

/** Whether what they are doing right now is a pleasure. */
export function isFun(sim: Sim, c: Character): boolean {
  return c.task !== null && (actionOf(sim, c.task).effects.fun ?? 0) > 0;
}

/** One tick of a character's life: needs, mood, emergencies, and what they are doing. */
export function updateLife(sim: Sim, c: Character): void {
  const tick = sim.tick;

  // --- Needs run down, more slowly in sleep, and differently when ill.
  const asleep = c.pose.asleep;
  const sick = c.sick !== null;
  for (const need of NEEDS) {
    let rate = decayPerTick(need) * c.rates[need];
    if (asleep) rate *= NEED_INFO[need].asleep;
    if (sick) rate *= sickRate(c, need);
    c.needs[need] = clampNeed(c.needs[need] - rate);
  }

  // --- Slow bookkeeping, once a game minute.
  if (tick % TICKS_PER_GAME_MINUTE === 0) {
    if (c.moodlets.some((m) => m.until <= tick)) c.moodlets = c.moodlets.filter((m) => m.until > tick);
    updateFeelings(sim, c);
    updateHealth(sim, c);
    updateMind(sim, c);
    updateMood(c);
    if (c.task?.alone && c.task.phase === 'doing') {
      const seen = witnesses(sim, c);
      if (seen.length > 0) caught(sim, c, seen[0]!);
    }
    // What was said has been read; what was agreed or promised is off their mind once its time is up.
    if (c.saying && c.saying.until <= tick) c.saying = null;
    if (c.intent && c.intent.until <= tick) c.intent = null;
    if (c.errands.length > 0) c.errands = c.errands.filter((e) => e.until > tick && believed(c.beliefs, `object:${e.object}`, 'works', tick) !== 'yes');
    mutter(sim, c);
    quip(sim, c);
    maybeBump(sim, c);
    if (tick % TICKS_PER_GAME_HOUR === 0) {
      for (const key of Object.keys(c.recent)) {
        c.recent[key] = c.recent[key]! * RECENT_FADE;
        if (c.recent[key]! < 0.05) delete c.recent[key];
      }
    }
  }

  // --- Emergencies.
  if (c.needs.bowel <= 0) accident(sim, c, 'bowel');
  else if (c.needs.bladder <= 0) accident(sim, c, 'bladder');
  if (c.needs.energy <= 0 && !c.pose.asleep && c.activity !== 'on-stairs') collapse(sim, c);

  // --- A need turning critical interrupts whatever is not an order (section 5).
  for (const need of NEEDS) {
    const value = c.needs[need];
    if (c.alarms[need]) {
      if (value >= RECOVERED) c.alarms[need] = false;
    } else if (value < CRITICAL) {
      c.alarms[need] = true;
      const task = c.task;
      if (task && !task.commanded && (task.object !== null || task.person !== null)) {
        // Unless what they are doing already helps (cooking helps hunger).
        const helps = (chainEffects(sim.catalog, actionOf(sim, task))[need] ?? 0) >= REAL_HELP;
        if (!helps) endTask(sim, c, false);
      } else if (!task) {
        // No more strolling or standing about. A walk the player ordered is finished first.
        if (c.wandering) stopWalking(c);
        c.wandering = false;
        c.linger = 0;
      }
      c.idleUntil = tick;
    }
  }

  // --- The task in hand.
  const task = c.task;
  if (task) {
    if (task.person !== null) continueSocial(sim, c, task, actionOf(sim, task));
    else if (task.phase === 'going') continueGoing(sim, c, task);
    else if (task.phase === 'waiting') continueWaiting(sim, c, task);
    else continueDoing(sim, c, task);
    return;
  }

  // --- Nothing in hand: decide, unless walking somewhere or told to wait.
  if (c.route.length > 0 || c.wait > 0 || c.activity !== 'idle') return;
  // Time to leave for work or school: that comes before anything but the toilet (family/week.ts).
  if (c.outing && !c.alarms.bladder && !c.alarms.bowel && stepOuting(sim, c)) return;
  // Something they are about that is not done at one object (things/quests.ts). A pressing need comes first, unless they are locked out.
  if (c.quest) {
    const pressed = sim.autonomy && c.quest.kind !== 'get-in' && c.quest.kind !== 'let-in' && c.quest.kind !== 'raid' && NEEDS.some((need) => c.alarms[need]);
    if (!pressed && stepQuest(sim, c)) return;
  }
  c.wandering = false;
  if (c.linger > 0) {
    // Just arrived where they were sent or strolled to: stand there for a bit,
    // unless something is pressing.
    if (!NEEDS.some((need) => c.alarms[need])) c.idleUntil = tick + c.linger;
    c.linger = 0;
  }
  if (sim.autonomy && tick >= c.idleUntil) decide(sim, c);
}

/**
 * Mood is how the needs stand on average, plus every passing feeling, less
 * the weight of Stress and Shame (section 4.7).
 */
export function updateMood(c: Character): void {
  let sum = 0;
  for (const need of NEEDS) sum += c.needs[need];
  let mood = (sum / NEEDS.length - 50) * 2;
  for (const m of c.moodlets) mood += m.value;
  mood -= c.stress * 0.2 + c.shame * 0.15;
  c.mood = Math.max(-100, Math.min(100, mood));
}

export function addMoodlet(sim: Sim, c: Character, def: MoodletDef, label = def.label): void {
  const until = sim.tick + def.hours * TICKS_PER_GAME_HOUR;
  const existing = c.moodlets.find((m) => m.id === def.id);
  if (existing) {
    existing.until = Math.max(existing.until, until);
    existing.value = def.value;
    existing.label = label;
  } else {
    c.moodlets.push({ id: def.id, label, value: def.value, until });
  }
}

// ---------------------------------------------------------------------------
// Deciding
// ---------------------------------------------------------------------------

function optionAction(sim: Sim, option: Option): ActionDef | null {
  if (option.person !== null) return socialAction(option.action);
  if (option.object === null) return null;
  return sim.catalog.find(sim.world.objects[option.object]!.type.id, option.action);
}

function decide(sim: Sim, c: Character): void {
  const alarmed = NEEDS.some((need) => c.alarms[need]);
  if (c.meltdown && !alarmed && meltdownDecide(sim, c)) return;

  // What they said they would do comes first, unless something is pressing.
  const intent = c.intent;
  if (intent && !alarmed && !c.meltdown) {
    c.intent = null;
    const object = sim.world.objects[intent.object];
    const action = object ? sim.catalog.find(object.type.id, intent.action) : null;
    if (object && action && sim.tick < intent.until && suits(sim, c, object, action) && startTask(sim, c, object, action, false, 'said they would')) return;
  }

  let options = weigh(sim, c);
  // A critical need dominates everything: only what helps it is considered,
  // and the best of those is taken without rolling dice (section 5). With
  // several critical needs, the ones that end in an accident come first.
  let pick: Option | null = null;
  for (const need of CRITICAL_ORDER) {
    if (!c.alarms[need]) continue;
    const helpful = options.filter((o) => {
      const action = optionAction(sim, o);
      return action !== null && (chainEffects(sim.catalog, action)[need] ?? 0) >= REAL_HELP;
    });
    if (helpful.length === 0) continue;
    // Body needs go to whatever is quickest: a critical hunger raids the fridge.
    if (QUICKEST_FIRST.includes(need)) helpful.sort((a, b) => a.minutes - b.minutes);
    options = helpful;
    pick = helpful[0]!;
    break;
  }
  c.options = options.slice(0, 3);
  pick ??= choose(sim.rng, options);
  if (pick && pick.person !== null) {
    const action = socialAction(pick.action)!;
    if (!startSocial(sim, c, sim.characters[pick.person]!, action, false, pick.why)) c.idleUntil = sim.tick + 2 * TICKS_PER_GAME_MINUTE;
    return;
  }
  if (pick && pick.object !== null) {
    const object = sim.world.objects[pick.object]!;
    const action = sim.catalog.find(object.type.id, pick.action)!;
    if (askLeave(sim, c, object, action)) return;
    if (startTask(sim, c, object, action, false, pick.why)) return;
    c.avoid[object.index] = sim.tick + AVOID_TICKS;
    return;
  }
  // Idle behaviour: stand about, or wander off somewhere (section 5). Not into a bathroom.
  if (sim.rng.next() < 0.5) {
    const somewhere = sim.rng.pick(sim.world.objects);
    const minutes = 5 + sim.rng.int(10);
    if (!sim.world.roomOf(somewhere)?.bathroom && startWalk(sim.world, c, somewhere.useTiles, null, sim.walkEmit)) {
      c.wandering = true;
      c.linger = minutes * TICKS_PER_GAME_MINUTE;
    } else {
      c.idleUntil = sim.tick + minutes * TICKS_PER_GAME_MINUTE;
    }
  } else {
    c.idleUntil = sim.tick + (5 + sim.rng.int(10)) * TICKS_PER_GAME_MINUTE;
  }
}

/**
 * With homework still to do, a child asks a parent before sitting down at a
 * screen, if one is in earshot (section 8.8). With nobody about, they do not.
 */
function askLeave(sim: Sim, c: Character, object: WorldObject, action: ActionDef): boolean {
  if (!sim.lang || c.stage === 'adult' || action.group !== 'screen' || c.homework !== 'due' || c.forbidden) return false;
  if (!homeworkExpected(sim) || owesHomework(sim, c) || sim.tick - c.askedAt < ASK_AGAIN) return false;
  const fit = (o: Character): boolean => c.relations[o.id]?.role === 'parent' && o.talk === null && !o.meltdown && !o.pose.asleep;
  // A parent in earshot is asked. For something in a room of their own nobody goes looking for one; for the TV in the living room they do.
  const near = hearers(sim, c).filter(fit);
  const anywhere = (sim.world.roomOf(object)?.owners.length ?? 0) === 0 ? sim.characters.filter((o) => o !== c && fit(o) && !near.includes(o)) : [];
  for (const parent of [...near, ...anywhere]) {
    c.asking = { object: object.index, action: action.id };
    if (startSocial(sim, c, parent, CHAT, false, 'wants to ask first')) {
      c.askedAt = sim.tick;
      return true;
    }
  }
  c.asking = null;
  return false;
}

/** The homework is done: they know it, and so does whoever saw them at it. */
function finishHomework(sim: Sim, c: Character): void {
  c.homework = 'done';
  if (c.forbidden?.group === 'screen' && !c.forbidden.punished) c.forbidden = null;
  const done = { subject: homeworkSubject(c.id), relation: 'homework', object: 'done', confidence: 100, source: SEEN, tick: sim.tick };
  learn(c.beliefs, { ...done }, sim.tick);
  for (const other of witnesses(sim, c)) learn(other.beliefs, { ...done }, sim.tick);
  sim.record('homework', c, `${c.name} did the homework.`, {});
  // A promise kept is kept now, not at the next full hour.
  updateDeals(sim);
}

/** The tick of the next 06:00. */
function nextMorning(sim: Sim): number {
  return (Math.floor(sim.tick / TICKS_PER_DAY) + 1) * TICKS_PER_DAY;
}

// ---------------------------------------------------------------------------
// Tasks
// ---------------------------------------------------------------------------

function reserve(object: WorldObject, id: number, places: number): void {
  for (let have = object.users.filter((u) => u === id).length; have < places; have++) object.users.push(id);
}

function release(object: WorldObject, id: number): void {
  if (object.users.includes(id)) object.users = object.users.filter((u) => u !== id);
}

/** The lowest place on an object that nobody else has: the left or the right side of the bed. */
function freeSlot(sim: Sim, object: WorldObject, id: number): number {
  const used = new Set<number>();
  for (const user of object.users) {
    const task = user === id ? null : sim.characters[user]?.task;
    if (task && (task.seat === object.index || (task.seat === null && task.object === object.index))) used.add(task.slot);
  }
  let slot = 0;
  while (used.has(slot)) slot++;
  return slot;
}

/**
 * Starts an action at an object: reserves it (and a seat), and sets off.
 * A bathroom someone else has is waited for outside. Returns false if the
 * object is taken, broken or cannot be reached.
 */
export function startTask(
  sim: Sim,
  c: Character,
  object: WorldObject,
  action: ActionDef,
  commanded: boolean,
  why: string,
): boolean {
  const world = sim.world;
  // What is kept locked is for whoever has the key, or thinks so (section 6.1).
  if (object.type.lock && !c.keysThought.includes(object.type.lock)) return false;
  if (blockedNow(sim, object) !== null) return false;
  // Nobody sets out for what they know to be broken. What broke unseen they find out when they get there (section 7).
  if (object.broken && !worksWhenBroken(action) && (commanded || thinksBroken(c, object, sim.tick))) return false;
  if (action.takes && action.takes.from !== object.type.id) {
    // With nothing to cook, the errand ends at the empty fridge.
    const source = foodSource(sim, object, action);
    if (!source) return false;
    if (source.stock < action.takes.amount) {
      // Not enough for this, even if the fridge is not quite bare: they will not try again for a while.
      c.avoid[object.index] = sim.tick + AVOID_TICKS;
      return startTask(sim, c, source, FETCH, commanded, why);
    }
  }
  const room = world.roomOf(object);
  const bathroom = room !== null && room.bathroom ? room : null;
  if (bathroom && bathroomTaken(bathroom, c.id)) return startWaiting(sim, c, object, action, bathroom, commanded, why);

  const places = placesNeeded(object, action);
  if (!isFree(object, c.id, places)) return false;

  const from = walkStart(c);

  let seat: WorldObject | null = null;
  if (action.seat) seat = findSeat(sim, c, object, action.seat, from);

  const goals = seat ? seat.useTiles : object.useTiles;
  if (!startWalk(world, c, goals, object, sim.walkEmit)) return false;

  const slot = freeSlot(sim, seat ?? object, c.id);
  reserve(object, c.id, places);
  if (seat) reserve(seat, c.id, 1);
  if (bathroom) bathroom.user = c.id;
  c.task = newTask(action, {
    object: object.index,
    seat: seat ? seat.index : null,
    slot,
    commanded,
    funFactor: funFactor(c, object, action),
    why,
  });
  c.linger = 0;
  c.wandering = false;
  return true;
}

/** Where a walk starts: the head or foot of the stairs if on them. */
function walkStart(c: Character): TilePos {
  const stair = c.activity === 'on-stairs' && c.route[0]?.via === 'stairs' ? c.route[0] : null;
  return stair ? { level: stair.level, x: stair.x, y: stair.y } : tileOf(c);
}

/**
 * Why an order cannot be carried out, or null if it can: so that an
 * impossible order is refused before anything is dropped for it.
 */
export function whyNot(sim: Sim, c: Character, object: WorldObject, action: ActionDef): string | null {
  const world = sim.world;
  const name = the(object.type.name);
  if (object.broken && !worksWhenBroken(action)) return `${name} is broken`;
  const blocked = blockedNow(sim, object);
  if (blocked) return blocked;
  const from = walkStart(c);
  // A door they locked themself (they are in the bathroom) will be unlocked as they leave.
  if (object.type.lock && !c.keysThought.includes(object.type.lock)) return `${name} is locked`;
  const own = passOf(c);
  const room = world.roomOf(object);
  if (room && bathroomTaken(room, c.id)) {
    const door = world.doorsOf(room)[0];
    return door && planRoute(world, from, [world.doorTiles(room, door).outside], own) ? null : 'there is no way there';
  }
  if (!isFree(object, c.id, placesNeeded(object, action))) return `${name} is taken`;
  const seat = action.seat ? findSeat(sim, c, object, action.seat, from) : null;
  return planRoute(world, from, seat ? seat.useTiles : object.useTiles, own) ? null : 'there is no way there';
}

/** The bathroom is taken: go and wait outside the door, or blunder in (section 6.1). */
function startWaiting(sim: Sim, c: Character, object: WorldObject, action: ActionDef, room: Room, commanded: boolean, why: string): boolean {
  const world = sim.world;
  const door = world.doorsOf(room)[0];
  if (!door) return false;
  const { inside, outside } = world.doorTiles(room, door);
  const occupant = room.user === null ? null : sim.characters[room.user]!;
  const oblivious = c.stage === 'child' || c.attributes.perception <= 5;
  const barging = occupant !== null && door.state !== 'locked' && oblivious && inPrivate(sim, occupant) && sim.rng.next() < BARGES_IN;
  if (!startWalk(world, c, [barging ? inside : outside], null, QUIET)) return false;
  if (!room.queue.includes(c.id)) room.queue.push(c.id);
  c.task = newTask(action, {
    object: object.index,
    phase: 'waiting',
    waitUntil: sim.tick + (commanded ? PATIENCE_ORDERED : PATIENCE) * TICKS_PER_GAME_MINUTE,
    barging,
    commanded,
    funFactor: funFactor(c, object, action),
    why,
  });
  c.linger = 0;
  c.wandering = false;
  const names = room.queue.map((id) => sim.characters[id]!.name);
  const text =
    names.length > 1
      ? `There is a queue for ${the(room.name)}: ${names.join(' and ')} are waiting${occupant ? ` for ${occupant.name}` : ''}.`
      : `${c.name} is waiting for ${the(room.name)}.${occupant ? ` ${occupant.name} is in there.` : ''}`;
  // One person waiting is everyday; two is a queue worth telling of.
  sim.record(names.length > 1 ? 'queue' : 'queued', c, text, { object: object.index });
  return true;
}

function continueWaiting(sim: Sim, c: Character, task: Task): void {
  const world = sim.world;
  const object = world.objects[task.object!]!;
  const action = actionOf(sim, task);
  const room = world.roomOf(object)!;
  // What broke behind the door they find out when they get in; what they know is broken is not worth the wait.
  if (object.broken && !worksWhenBroken(action) && thinksBroken(c, object, sim.tick)) {
    endTask(sim, c, false);
    return;
  }
  if (c.route.length > 0 || c.wait > 0 || c.activity !== 'idle') return;

  const door = world.doorsOf(room)[0]!;
  const { outside } = world.doorTiles(room, door);
  if (task.barging) {
    task.barging = false;
    const occupant = room.user !== null && room.user !== c.id ? sim.characters[room.user]! : null;
    const here = tileOf(c);
    if (occupant && inPrivate(sim, occupant) && world.roomAtTile(here.level, here.x, here.y) === room) walkedIn(sim, c, occupant, room);
    startWalk(world, c, [outside], null, QUIET);
    return;
  }

  // Bursting, with someone taking their time in there.
  if (room.user !== null && room.user !== c.id && (c.alarms.bladder || c.alarms.bowel)) hurry(sim, c, sim.characters[room.user]!);

  if ((room.user === null || room.user === c.id) && room.queue[0] === c.id) {
    // Their turn.
    const { commanded, why } = task;
    room.queue.shift();
    room.user = c.id;
    c.task = null;
    if (!startTask(sim, c, object, action, commanded, why)) {
      room.user = null;
      c.avoid[object.index] = sim.tick + AVOID_TICKS;
    }
    return;
  }
  if (sim.tick >= task.waitUntil) {
    endTask(sim, c, false);
    c.avoid[object.index] = sim.tick + 30 * TICKS_PER_GAME_MINUTE;
    addStress(sim, c, 10);
    sim.record('gave-up', c, `${c.name} gave up waiting for ${the(room.name)}.`, { object: object.index });
  }
}

/** Whether someone is at something in a bathroom that is nobody else's business: not scrubbing the toilet or mending the tap. */
function inPrivate(sim: Sim, c: Character): boolean {
  const task = c.task;
  return task !== null && task.phase === 'doing' && task.object !== null && !worksWhenBroken(actionOf(sim, task));
}

/** Being walked in on embarrasses both (section 4.9). */
function walkedIn(sim: Sim, c: Character, occupant: Character, room: Room): void {
  addShame(occupant, 30);
  addShame(c, 10);
  addStress(sim, occupant, 6);
  addMoodlet(sim, occupant, { id: 'walked-in', label: `was walked in on by ${c.name}`, value: -8, hours: 4 });
  addMoodlet(sim, c, { id: 'saw-too-much', label: `walked in on ${occupant.name}`, value: -4, hours: 2 });
  react(sim, occupant, '😳', 3);
  react(sim, c, '🙈', 3);
  bond(occupant, c, -2, 0);
  const text = `${c.name} walked in on ${occupant.name} in ${the(room.name)}.`;
  experience(sim, occupant, 'walked-in', c.id, occupant.id, -25, text);
  experience(sim, c, 'walked-in', c.id, occupant.id, -21, text);
  sim.record('walked-in', c, `${c.name} walked in on ${occupant.name} in ${the(room.name)}.`, { person: occupant.id });
}

/** Seen doing what they only do when nobody is watching (section 3). */
function caught(sim: Sim, c: Character, by: Character): void {
  const task = c.task!;
  const action = actionOf(sim, task);
  task.alone = false;
  addShame(c, 15);
  react(sim, c, '😳', 2);
  const text = `${by.name} caught ${c.name} ${action.alone!.doing}.`;
  experience(sim, c, 'caught', by.id, c.id, -22, text);
  sim.record('caught', c, text, { person: by.id });
}

/** The nearest free seat of the wanted types in the object's room. */
function findSeat(sim: Sim, c: Character, object: WorldObject, types: readonly string[], from: TilePos): WorldObject | null {
  const world = sim.world;
  const room = world.roomOf(object);
  const dist = distanceMap(world, from, passOf(c));
  let best: WorldObject | null = null;
  let bestDistance = Infinity;
  for (const other of world.objects) {
    if (!types.includes(other.type.id) || other.broken) continue;
    if (!isFree(other, c.id)) continue;
    if (world.roomOf(other) !== room) continue;
    for (const t of other.useTiles) {
      const d = dist[world.nodeId(t)]!;
      if (d < bestDistance) {
        bestDistance = d;
        best = other;
      }
    }
  }
  return best;
}

function continueGoing(sim: Sim, c: Character, task: Task): void {
  const world = sim.world;
  const object = world.objects[task.object!]!;
  const action = actionOf(sim, task);

  // They saw from the door that it is broken, or someone else took it, while on the way.
  const noUse = object.broken && !worksWhenBroken(action) && thinksBroken(c, object, sim.tick);
  if (noUse || !object.users.includes(c.id)) {
    if (noUse) letDown(sim, c, object);
    endTask(sim, c, false);
    return;
  }
  if (c.route.length > 0 || c.wait > 0 || c.activity !== 'idle') return;

  const here = tileOf(c);
  const seat = task.seat === null ? null : world.objects[task.seat]!;
  const goals = seat ? seat.useTiles : object.useTiles;
  if (!goals.some((t) => sameTile(t, here))) {
    // Stopped short: the way was shut on the way there. Try another way round.
    if (startWalk(world, c, goals, object, sim.walkEmit)) return;
    endTask(sim, c, false);
    c.avoid[object.index] = sim.tick + AVOID_TICKS;
    return;
  }

  // Arrived. First, what they find there (section 7): or do not find, if the Voice has put it out of sight.
  if (object.hidden) {
    endTask(sim, c, false);
    findGone(sim, c, object);
    return;
  }
  if (object.type.lock && !holdsKey(c, object.type.lock)) {
    // Locked, and the key is not in the pocket after all.
    endTask(sim, c, false);
    sim.record('refused', c, `${c.name} found ${the(object.type.name)} locked.`, { object: object.index });
    keyMissing(sim, c, object.type.lock, { object: object.index, action: action.id });
    return;
  }
  see(sim, c, object);
  if (object.broken && !worksWhenBroken(action)) {
    letDown(sim, c, object);
    endTask(sim, c, false);
    return;
  }
  if (action === REPAIR && !object.broken) {
    // Came to mend it, and someone already has.
    endTask(sim, c, false);
    return;
  }
  if (action.takes || action === FETCH) {
    const source = action === FETCH ? object : foodSource(sim, object, action);
    if (source === object) lookInside(sim, c, object);
    const amount = action.takes?.amount ?? 1;
    if (!source || source.stock < amount) {
      endTask(sim, c, false);
      return;
    }
    if (action.takes) source.stock -= amount;
  }
  if (object.type.stock) lookForItems(sim, c, object);
  if (action.item) {
    if ((object.items[action.item] ?? 0) < 1) {
      endTask(sim, c, false);
      return;
    }
    object.items[action.item]!--;
    // The last one: whoever takes it knows there is none left, and so does anyone watching.
    if (object.items[action.item]! <= 0) {
      for (const who of [c, ...witnesses(sim, c)]) {
        learn(who.beliefs, { subject: subjectOfObject(object.index), relation: `has:${action.item}`, object: 'no', confidence: 100, source: SEEN, tick: sim.tick }, sim.tick);
      }
      // And whoever comes looking for a slice will want to know who had it (section 8.5).
      commit(sim, c, 'ate', object, action.item);
    }
  }
  const fear = fearOf(sim, c, object, action);
  if (fear) faceFear(sim, c, fear, task.dreaded === true);

  task.phase = 'doing';
  if (action.roam) {
    // Done on the move: the shoe rack is free for the next runner.
    release(object, c.id);
    c.hurry = action.active ? 1.4 : 1;
    sim.record('started', c, `${c.name} is ${describe(sim, c)}.`, { object: object.index });
    return;
  }
  const on = action.on ? object : seat;
  c.pose = { kind: seat && !action.on ? 'sit' : (action.pose ?? 'use'), on: on ? on.index : null, asleep: action.sleep === true };
  faceObject(c, on ?? object, on !== null);

  const room = world.roomOf(object);
  if (room && room.bathroom && room.user === c.id) lockUp(sim, c, room);
  if (action.alone && sim.rng.next() < 0.5 && witnesses(sim, c).length === 0) task.alone = true;
  if (object.dirt >= dirtLimit(c) && !worksWhenBroken(action)) {
    task.hygieneFactor = 0.5;
    addMoodlet(sim, c, { id: 'filth', label: '', value: -6, hours: 2 }, `put up with a filthy ${object.type.name.toLowerCase()}`);
  }
  sim.record('started', c, `${c.name} is ${describe(sim, c)}.`, { object: object.index });
}

/** Locks the bathroom from inside, unless they forget or someone else is still in there. */
function lockUp(sim: Sim, c: Character, room: Room): void {
  const world = sim.world;
  const careless = c.stage === 'child' || c.attributes.perception <= 4;
  if (sim.rng.next() < (careless ? FORGETS_LOCK_CARELESS : FORGETS_LOCK)) return;
  for (const other of sim.characters) {
    if (other !== c && world.roomAtTile(other.level, Math.floor(other.x), Math.floor(other.y)) === room) return;
  }
  for (const door of world.doorsOf(room)) {
    if (door.state === 'locked') continue;
    door.state = 'locked';
    door.lockedBy = c.id;
  }
}

function unlock(sim: Sim, c: Character, room: Room): void {
  for (const door of sim.world.doorsOf(room)) {
    if (door.lockedBy !== c.id) continue;
    door.lockedBy = null;
    if (door.state === 'locked') door.state = 'closed';
  }
}

function continueDoing(sim: Sim, c: Character, task: Task): void {
  const action = actionOf(sim, task);
  if (task.object !== null && sim.world.objects[task.object]!.broken && !worksWhenBroken(action)) {
    // It broke under their hands.
    endTask(sim, c, false);
    return;
  }
  const nominal = action.minutes * TICKS_PER_GAME_MINUTE;
  for (const need of NEEDS) {
    const amount = action.effects[need];
    if (!amount) continue;
    let delta = amount / nominal;
    if (amount > 0 && need === 'fun') delta *= task.funFactor;
    if (amount > 0 && need === 'hygiene') delta *= task.hygieneFactor;
    c.needs[need] = clampNeed(c.needs[need] + delta);
  }
  if (action.roam && c.route.length === 0 && c.wait === 0 && c.activity === 'idle' && !nextLeg(sim, c, action.roam)) {
    // Nowhere to run to: every way out is shut.
    endTask(sim, c, false);
    c.avoid[task.object!] = sim.tick + AVOID_TICKS;
    return;
  }
  task.ticksLeft--;
  // Sleep in bed lasts until rested, and at night until morning.
  const sleepingAtNight = action.sleep === true && action.until !== undefined && inBedtime(c, sim.tick);
  const full = action.until !== undefined && c.needs[action.until] >= 100 && !sleepingAtNight;
  if (task.ticksLeft <= 0 || full) endTask(sim, c, true);
}

/** The next stretch of a run or a ghost hunt: somewhere else in the room, by the path if there is one. */
function nextLeg(sim: Sim, c: Character, roomId: string): boolean {
  const room = sim.world.roomById(roomId);
  if (!room) return false;
  let tiles = sim.world.walkableTilesIn(room, 'path');
  if (tiles.length === 0) tiles = sim.world.walkableTilesIn(room);
  return tiles.length > 0 && startWalk(sim.world, c, [sim.rng.pick(tiles)], null, QUIET);
}

/**
 * Ends the task in hand. A finished task leaves its mark: dirt, a moodlet,
 * a broken appliance, a second stage. An abandoned one just stops.
 */
export function endTask(sim: Sim, c: Character, finished: boolean): void {
  const task = c.task;
  if (!task) return;
  const room = task.object === null ? null : sim.world.roomOf(sim.world.objects[task.object]!);
  finishTask(sim, c, task, finished);
  // Nobody hangs about in a bathroom once they are done: the next one wants it to themself.
  if (room && room.bathroom && c.task === null && task.phase !== 'waiting') stepOut(sim, c, room);
}

function stepOut(sim: Sim, c: Character, room: Room): void {
  const world = sim.world;
  const here = tileOf(c);
  if (c.activity === 'on-stairs' || world.roomAtTile(here.level, here.x, here.y) !== room) return;
  const door = world.doorsOf(room)[0];
  if (door) startWalk(world, c, [world.doorTiles(room, door).outside], null, QUIET);
}

function finishTask(sim: Sim, c: Character, task: Task, finished: boolean): void {
  const world = sim.world;
  const action = actionOf(sim, task);
  const object = task.object === null ? null : world.objects[task.object]!;
  const wasAsleep = c.pose.asleep;
  const wasDoing = task.phase === 'doing';

  if (object) release(object, c.id);
  if (task.seat !== null) release(world.objects[task.seat]!, c.id);
  const room = object ? world.roomOf(object) : null;
  if (room && room.bathroom) {
    if (room.queue.includes(c.id)) room.queue = room.queue.filter((id) => id !== c.id);
    if (room.user === c.id) {
      room.user = null;
      unlock(sim, c, room);
    }
  }
  c.task = null;
  c.pose = { kind: 'stand', on: null, asleep: false };
  c.hurry = 1;
  if (!wasDoing || action.roam || task.person !== null) stopWalking(c);

  if (wasAsleep) {
    sim.record('woke', c, `${c.name} woke up.`, {});
    if (action.until !== undefined && !inBedtime(c, sim.tick)) {
      // The morning after. (Up in the night for the toilet does not count.)
      if (c.drinks >= 2) fallSick(sim, c, 'hangover');
      c.drinks = 0;
    }
  }
  if (task.person !== null) {
    // Whoever started a conversation ends it by turning away.
    const talk = talkOf(sim, c);
    if (talk && talk.a === c.id) closeTalk(sim, talk);
    c.asking = null;
    if (finished) {
      const other = sim.characters[task.person]!;
      c.lastDone = { key: `social.${action.id}`, doing: action.doing.replace('{name}', other.name), tick: sim.tick, judged: false };
      finishSocial(sim, c, other, action);
    }
    return;
  }
  if (!finished) return;

  if (action.moodlet) addMoodlet(sim, c, action.moodlet);
  if (!object) {
    if (action === RETCH) sickMess(sim, c);
    return;
  }

  const key = `${object.type.id}.${action.id}`;
  c.recent[key] = (c.recent[key] ?? 0) + 1;
  // Something done: what praise would be for, and what the Voice may have promised something for.
  voiceDone(sim, c, object, action);
  // And what the rota may have asked for.
  choreDone(sim, c, object, action);
  // A run shakes the pockets.
  if (action.id === 'jog') maybeDrop(sim, c, 0.06);

  if (action === CLEAN) {
    object.dirt = 0;
    // The price of someone's silence, paid.
    for (const deal of sim.deals) if (deal.what === 'hush' && deal.object === object.index && deal.by === c.id) deal.done = true;
    sim.record('cleaned', c, `${c.name} cleaned ${the(object.type.name)}.`, { object: object.index });
  } else if (action === REPAIR) {
    // A botched repair gives a shock and mends nothing (section 3). Glue gives no shocks.
    if (object.type.fragile || !rollMishap(sim, c, object, 'shock')) {
      object.broken = false;
      mended(sim, object);
      see(sim, c, object);
      c.errands = c.errands.filter((e) => e.object !== object.index);
      for (const deal of sim.deals) if (deal.what === 'repair' && deal.object === object.index && deal.by === c.id) deal.done = true;
      sim.record('repaired', c, `${c.name} repaired ${the(object.type.name)}.`, { object: object.index });
    }
  } else {
    if (action.dirt) object.dirt = Math.min(100, object.dirt + action.dirt);
    const inRoom = (other: WorldObject): boolean => world.roomOf(other) === room;
    for (const d of action.dirties ?? []) {
      // The dishes go to the sink in the same room, or else one on the same floor, or else any.
      const targets = world.objects.filter((o) => o.type.id === d.type);
      const target = targets.find(inRoom) ?? targets.find((o) => o.level === object.level) ?? targets[0];
      if (target) target.dirt = Math.min(100, target.dirt + d.amount);
    }
    for (const other of world.objects) {
      if (action.cleans?.includes(other.type.id) && inRoom(other)) other.dirt = 0;
    }
    const usesTheMachine = action !== LOOK && action !== MESS && action !== SULK && action !== CRY;
    // A kick is the end of anything fragile.
    const breakChance = action === KICK && object.type.fragile ? 1 : (action.breakChance ?? WEAR_BREAK_CHANCE);
    if (object.type.breakable && !object.broken && usesTheMachine && sim.rng.next() < breakChance) {
      object.broken = true;
      see(sim, c, object);
      addMoodlet(sim, c, { id: 'broke', label: '', value: -4, hours: 2 }, `${the(object.type.name)} broke`);
      // What wears out is nobody's fault. What is kicked to bits is somebody's (section 8.5).
      if (action === KICK) commit(sim, c, 'broke', object);
      else sim.record('broke', c, `${capitalise(the(object.type.name))} broke.`, { object: object.index });
    }
    if (action.mishap) rollMishap(sim, c, object, action.mishap);
    if (action.food) afterEating(sim, c, object, action.food);
    if (action.alcohol) c.drinks++;
    if (action.active) afterExertion(sim, c);
    if (action.hobby) progressWish(sim, c, action, task.totalTicks / TICKS_PER_GAME_HOUR);
    practise(sim, c, action, task.totalTicks / TICKS_PER_GAME_HOUR);
    challengeTidy(sim, c, action, task.commanded);
    if (action.duty === 'homework') finishHomework(sim, c);
    // The hour at the screen they bargained for is up: now for their side of it.
    if (action.group === 'screen' && owesHomework(sim, c) && !c.forbidden?.punished) c.forbidden = { group: 'screen', until: nextMorning(sim) };
    if (action.leaves) {
      // What is left over is put away: into a store in the same room, or on the same floor, or any.
      const stores = world.objects.filter((o) => o.type.id === action.leaves!.type);
      const store = stores.find(inRoom) ?? stores.find((o) => o.level === object.level) ?? stores[0];
      if (store) {
        const item = action.leaves.item;
        store.items[item] = Math.min(6, (store.items[item] ?? 0) + action.leaves.amount);
        learn(c.beliefs, { subject: `object:${store.index}`, relation: `has:${item}`, object: 'yes', confidence: 100, source: SEEN, tick: sim.tick }, sim.tick);
      }
    }
    if (action.group === 'meal') {
      // Meals are better together (section 4.9).
      const table = companions(sim, c, object, 'meal').filter((o) => o.task?.phase === 'doing');
      for (const other of table) bond(c, other, 0.5);
      if (table.length > 0) {
        c.needs.social = clampNeed(c.needs.social + 6);
        addMoodlet(sim, c, { id: 'company', label: 'ate in company', value: 3, hours: 2 });
      }
    }
  }

  // A second stage: cook, then sit down and eat.
  if (action.then && !c.meltdown && c.task === null) {
    const next = nearestFree(sim, c, action.then.type);
    const nextAction = next ? sim.catalog.find(next.type.id, action.then.action) : null;
    if (next && nextAction) startTask(sim, c, next, nextAction, task.commanded, task.why);
  }
}

function nearestFree(sim: Sim, c: Character, typeId: string): WorldObject | null {
  const world = sim.world;
  const dist = distanceMap(world, tileOf(c), passOf(c));
  let best: WorldObject | null = null;
  let bestDistance = Infinity;
  for (const other of world.objects) {
    if (other.type.id !== typeId || other.broken) continue;
    if (!isFree(other, c.id)) continue;
    for (const t of other.useTiles) {
      const d = dist[world.nodeId(t)]!;
      if (d < bestDistance) {
        bestDistance = d;
        best = other;
      }
    }
  }
  return best;
}

function faceObject(c: Character, object: WorldObject, onIt: boolean): void {
  if (onIt) {
    c.heading = HEADING_OF[object.facing];
    return;
  }
  const ox = object.x + object.w / 2 - c.x;
  const oy = object.y + object.h / 2 - c.y;
  if (Math.hypot(ox, oy) > 1e-9) c.heading = Math.atan2(ox, oy);
}

const HEADING_OF = { S: 0, E: Math.PI / 2, N: Math.PI, W: -Math.PI / 2 } as const;

// ---------------------------------------------------------------------------
// Emergencies
// ---------------------------------------------------------------------------

/** Bladder or bowel ran out: an accident (section 4.3), and the shame of it. */
function accident(sim: Sim, c: Character, need: 'bladder' | 'bowel'): void {
  c.needs.bladder = 100;
  if (need === 'bowel') c.needs.bowel = 100;
  c.needs.hygiene = clampNeed(c.needs.hygiene - (need === 'bowel' ? 70 : 50));
  addMoodlet(sim, c, ACCIDENT_MOODLETS[need]);
  addShame(c, witnesses(sim, c).length > 0 ? 45 : 25);
  const room = sim.world.roomAtTile(c.level, Math.floor(c.x), Math.floor(c.y));
  const where = room ? `in ${the(room.name)}` : 'on the stairs';
  const text = `${c.name} did not make it to the toilet. It happened ${where}.`;
  embarrass(sim, c, 'accident', { subject: person(c.id), verb: 'have-accident', time: 'past' }, text, -30);
  sim.record('accident', c, text, {});
  if (c.task && !c.task.commanded && (c.task.object !== null || c.task.person !== null)) endTask(sim, c, false);
  c.idleUntil = sim.tick;
}

/** Something done on the spot, dropping whatever was in hand. */
function startSpot(sim: Sim, c: Character, action: ActionDef, why: string): void {
  endTask(sim, c, false);
  stopWalking(c);
  c.wandering = false;
  c.linger = 0;
  c.task = newTask(action, { phase: 'doing', why });
  c.pose = { kind: action.pose ?? 'use', on: null, asleep: action.sleep === true };
}

/** Energy ran out: asleep on the spot. */
function collapse(sim: Sim, c: Character): void {
  startSpot(sim, c, COLLAPSE, 'could not stay awake');
  const room = sim.world.roomAtTile(c.level, Math.floor(c.x), Math.floor(c.y));
  const text = `${c.name} fell asleep on the floor${room ? ` of ${the(room.name)}` : ''}.`;
  embarrass(sim, c, 'collapsed', { subject: person(c.id), verb: 'collapse', time: 'past' }, text, -22);
  sim.record('collapsed', c, text, {});
  // Things fall out of pockets when someone goes down (section 10.2).
  maybeDrop(sim, c, 0.4);
}

/** A bout of being sick (section 4.3). Not on the stairs. */
export function retch(sim: Sim, c: Character): void {
  if (c.activity === 'on-stairs' || c.task?.action === COLLAPSE.id) return;
  startSpot(sim, c, RETCH, 'feeling sick');
}

/** Where it landed: in the toilet if there is one in the room, or on whatever is nearest. Someone has to clean it up. */
function sickMess(sim: Sim, c: Character): void {
  const world = sim.world;
  const room = world.roomAtTile(c.level, Math.floor(c.x), Math.floor(c.y));
  let target: WorldObject | null = null;
  let best = Infinity;
  for (const object of world.objects) {
    if (world.roomOf(object) !== room) continue;
    const d = object.type.id === 'toilet' ? -1 : Math.hypot(object.x + object.w / 2 - c.x, object.y + object.h / 2 - c.y);
    if (d < best) {
      best = d;
      target = object;
    }
  }
  if (target && target.type.id !== 'toilet') {
    target.dirt = Math.min(100, target.dirt + 80);
    sim.record('retched', c, `${c.name} was sick on ${the(target.type.name)}.`, { object: target.index });
  } else {
    if (target) target.dirt = Math.min(100, target.dirt + 25);
    sim.record('retched', c, `${c.name} was sick.`, {});
  }
  if (witnesses(sim, c).length > 0) addShame(c, 10);
}

// ---------------------------------------------------------------------------
// Meltdowns (section 4.7)
// ---------------------------------------------------------------------------

export function beginMeltdown(sim: Sim, c: Character): void {
  if (c.meltdown) return;
  const style = meltdownStyle(c);
  c.meltdown = { until: sim.tick + meltdownTicks(sim), style, acts: 0 };
  c.stress = 100;
  if (c.task?.action !== COLLAPSE.id) {
    endTask(sim, c, false);
    stopWalking(c);
  }
  c.wandering = false;
  c.linger = 0;
  c.idleUntil = sim.tick;
  react(sim, c, MELTDOWN_ICON[style], 5);
  sim.record('meltdown', c, `${c.name} ${MELTDOWN_TEXT[style]}.`, {});
  if (sim.lang) {
    const tone = style === 'cry' ? 'sad' : 'angry';
    speak(sim, c, [{ act: 'Complain', kind: 'enough', tone, content: { subject: { kind: 'person', id: c.id }, verb: 'feel', object: { kind: 'thing', id: 'stress' }, amount: 100 } }]);
  }
  for (const other of witnesses(sim, c)) addStress(sim, other, 5);
}

export function endMeltdown(sim: Sim, c: Character): void {
  if (!c.meltdown) return;
  c.meltdown = null;
  c.stress = STRESS_AFTER_MELTDOWN;
  addShame(c, 15);
  addMoodlet(sim, c, { id: 'meltdown', label: 'lost it earlier', value: -6, hours: 10 });
  if (c.task && (c.task.action === SULK.id || c.task.action === CRY.id)) endTask(sim, c, false);
  sim.record('calmed', c, `${c.name} has calmed down.`, {});
}

/** What someone in a meltdown does next. False if they go about it like anyone else. */
function meltdownDecide(sim: Sim, c: Character): boolean {
  const meltdown = c.meltdown!;
  const world = sim.world;
  const dist = distanceMap(world, tileOf(c), passOf(c));
  const reach = (object: WorldObject): number => {
    let best = Infinity;
    for (const t of object.useTiles) best = Math.min(best, dist[world.nodeId(t)]!);
    return best;
  };
  const within = (filter: (object: WorldObject) => boolean): WorldObject[] =>
    world.objects
      .filter((o) => filter(o) && isFree(o, c.id, o.type.capacity ?? 1) && (c.avoid[o.index] ?? 0) <= sim.tick && reach(o) < Infinity)
      .filter((o) => !world.roomOf(o)?.bathroom || world.roomOf(o)!.user === null)
      .sort((a, b) => reach(a) - reach(b));
  const ownBed = c.bed === null ? undefined : world.objects[c.bed]!;
  const settle = (first: WorldObject | undefined, action: ActionDef): boolean => {
    const begin = (object: WorldObject | undefined): boolean =>
      object !== undefined && !object.broken && startTask(sim, c, object, action, false, 'at the end of their tether');
    if (begin(first) || (first !== ownBed && begin(ownBed))) {
      const left = Math.max(TICKS_PER_GAME_MINUTE, meltdown.until - sim.tick);
      c.task!.ticksLeft = left;
      c.task!.totalTicks = left;
    } else {
      c.idleUntil = sim.tick + 3 * TICKS_PER_GAME_MINUTE;
    }
    return true;
  };
  const act = (action: ActionDef, pool: WorldObject[], why: string): boolean => {
    meltdown.acts++;
    const close = pool.slice(0, 6);
    if (close.length === 0 || !startTask(sim, c, sim.rng.pick(close), action, false, why)) c.idleUntil = sim.tick + 2 * TICKS_PER_GAME_MINUTE;
    return true;
  };

  switch (meltdown.style) {
    case 'rage':
      if (meltdown.acts < 3) return act(KICK, within((o) => !/bed$/.test(o.type.id) && !o.type.wallMounted), 'in a rage');
      return settle(ownBed, SULK);
    case 'chaos':
      if (meltdown.acts < 4) return act(MESS, within((o) => o.dirt < 50 && !o.type.wallMounted), 'running wild');
      return false;
    case 'hide':
      return settle(within((o) => o.type.id === 'toilet' && !o.broken)[0] ?? ownBed, SULK);
    case 'cry':
      return settle(within((o) => o.type.id === 'sofa')[0] ?? ownBed, CRY);
  }
}

