import { TICKS_PER_GAME_HOUR, TICKS_PER_GAME_MINUTE } from '../core/calendar.ts';
import { fill, the } from '../core/text.ts';
import { distanceMap } from '../path/astar.ts';
import type { Sim } from '../sim.ts';
import { sameTile, type TilePos, type WorldObject } from '../world/types.ts';
import { CLEAN, COLLAPSE, DIRTY, LOOK, REPAIR, WEAR_BREAK_CHANCE, worksWhenBroken, type ActionDef, type MoodletDef } from './actions.ts';
import { tileOf, type Character, type Option, type Task } from './character.ts';
import { chainEffects, choose, isNight, varietyFactor, weigh } from './decide.ts';
import { CRITICAL, NEEDS, NEED_INFO, RECOVERED, clampNeed, decayPerTick, type Need } from './needs.ts';
import { startWalk, stopWalking } from './walk.ts';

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

/** The action a task refers to. */
export function actionOf(sim: Sim, task: Task): ActionDef {
  if (task.object === null) return COLLAPSE;
  const object = sim.world.objects[task.object]!;
  const action = sim.catalog.find(object.type.id, task.action);
  if (!action) throw new Error(`No action "${task.action}" on ${object.type.id}`);
  return action;
}

/** "having a snack", "on the way to pee", "standing around". For "Viktor is ...". */
export function describe(sim: Sim, c: Character): string {
  const task = c.task;
  if (task) {
    const action = actionOf(sim, task);
    const name = task.object === null ? null : sim.world.objects[task.object]!.type.name;
    if (task.phase === 'doing') return fill(action.doing, name);
    const label = fill(action.label, name);
    return `going to ${label.charAt(0).toLowerCase()}${label.slice(1)}`;
  }
  if (c.activity === 'on-stairs') return 'on the stairs';
  if (c.route.length > 0 || c.activity !== 'idle') return 'walking';
  return 'standing around';
}

/** One tick of a character's life: needs, mood, emergencies, and what they are doing. */
export function updateLife(sim: Sim, c: Character): void {
  const tick = sim.tick;

  // --- Needs run down, more slowly in sleep.
  const asleep = c.pose.asleep;
  for (const need of NEEDS) {
    const rate = decayPerTick(need) * (asleep ? NEED_INFO[need].asleep : 1);
    c.needs[need] = clampNeed(c.needs[need] - rate);
  }

  // --- Slow bookkeeping, once a game minute.
  if (tick % TICKS_PER_GAME_MINUTE === 0) {
    if (c.moodlets.some((m) => m.until <= tick)) c.moodlets = c.moodlets.filter((m) => m.until > tick);
    updateMood(c);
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
      if (task && !task.commanded && task.object !== null) {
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
    if (task.phase === 'going') continueGoing(sim, c, task);
    else continueDoing(sim, c, task);
    return;
  }

  // --- Nothing in hand: decide, unless walking somewhere or told to wait.
  if (c.route.length > 0 || c.wait > 0 || c.activity !== 'idle') return;
  c.wandering = false;
  if (c.linger > 0) {
    // Just arrived where they were sent or strolled to: stand there for a bit,
    // unless something is pressing.
    if (!NEEDS.some((need) => c.alarms[need])) c.idleUntil = tick + c.linger;
    c.linger = 0;
  }
  if (sim.autonomy && tick >= c.idleUntil) decide(sim, c);
}

/** Mood is how the needs stand on average, plus every passing feeling (section 4.7). */
export function updateMood(c: Character): void {
  let sum = 0;
  for (const need of NEEDS) sum += c.needs[need];
  let mood = (sum / NEEDS.length - 50) * 2;
  for (const m of c.moodlets) mood += m.value;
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

function decide(sim: Sim, c: Character): void {
  let options = weigh(sim.world, sim.catalog, sim.rng, sim.tick, c);
  // A critical need dominates everything: only what helps it is considered,
  // and the best of those is taken without rolling dice (section 5). With
  // several critical needs, the ones that end in an accident come first.
  let pick: Option | null = null;
  for (const need of CRITICAL_ORDER) {
    if (!c.alarms[need]) continue;
    const helpful = options.filter((o) => {
      if (o.object === null) return false;
      const action = sim.catalog.find(sim.world.objects[o.object]!.type.id, o.action);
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
  if (pick && pick.object !== null) {
    const object = sim.world.objects[pick.object]!;
    const action = sim.catalog.find(object.type.id, pick.action)!;
    if (startTask(sim, c, object, action, false, pick.why)) return;
    c.avoid[object.index] = sim.tick + AVOID_TICKS;
    return;
  }
  // Idle behaviour: stand about, or wander off somewhere (section 5).
  if (sim.rng.next() < 0.5) {
    const somewhere = sim.rng.pick(sim.world.objects);
    const minutes = 5 + sim.rng.int(10);
    if (startWalk(sim.world, c, somewhere.useTiles, null, sim.walkEmit)) {
      c.wandering = true;
      c.linger = minutes * TICKS_PER_GAME_MINUTE;
    } else {
      c.idleUntil = sim.tick + minutes * TICKS_PER_GAME_MINUTE;
    }
  } else {
    c.idleUntil = sim.tick + (5 + sim.rng.int(10)) * TICKS_PER_GAME_MINUTE;
  }
}

// ---------------------------------------------------------------------------
// Tasks
// ---------------------------------------------------------------------------

/**
 * Starts an action at an object: reserves it (and a seat), and sets off.
 * Returns false if the object is taken, broken or cannot be reached.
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
  if (object.user !== null && object.user !== c.id) return false;
  if (object.broken && !worksWhenBroken(action)) return false;

  // Where the walk starts: the head or foot of the stairs if on them.
  const stair = c.activity === 'on-stairs' && c.route[0]?.via === 'stairs' ? c.route[0] : null;
  const from: TilePos = stair ? { level: stair.level, x: stair.x, y: stair.y } : tileOf(c);

  let seat: WorldObject | null = null;
  if (action.seat) seat = findSeat(sim, c, object, action.seat, from);

  const goals = seat ? seat.useTiles : object.useTiles;
  if (!startWalk(world, c, goals, object, sim.walkEmit)) return false;

  object.user = c.id;
  if (seat) seat.user = c.id;
  const totalTicks = action.minutes * TICKS_PER_GAME_MINUTE;
  c.task = {
    object: object.index,
    action: action.id,
    seat: seat ? seat.index : null,
    phase: 'going',
    ticksLeft: totalTicks,
    totalTicks,
    commanded,
    funFactor: varietyFactor(c, object, action),
    hygieneFactor: 1,
    why,
  };
  c.linger = 0;
  c.wandering = false;
  return true;
}

/** The nearest free seat of the wanted types in the object's room. */
function findSeat(sim: Sim, c: Character, object: WorldObject, types: readonly string[], from: TilePos): WorldObject | null {
  const world = sim.world;
  const room = world.roomAtTile(object.level, object.x, object.y);
  const dist = distanceMap(world, from);
  let best: WorldObject | null = null;
  let bestDistance = Infinity;
  for (const other of world.objects) {
    if (!types.includes(other.type.id) || other.broken) continue;
    if (other.user !== null && other.user !== c.id) continue;
    if (world.roomAtTile(other.level, other.x, other.y) !== room) continue;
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

  // The object broke, or someone else took it, while on the way.
  if ((object.broken && !worksWhenBroken(action)) || object.user !== c.id) {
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

  // Arrived: start.
  task.phase = 'doing';
  const on = action.on ? object : seat;
  c.pose = { kind: seat && !action.on ? 'sit' : (action.pose ?? 'use'), on: on ? on.index : null, asleep: action.sleep === true };
  faceObject(c, on ?? object, on !== null);
  if (object.dirt >= DIRTY && !worksWhenBroken(action)) {
    task.hygieneFactor = 0.5;
    addMoodlet(sim, c, { id: 'filth', label: '', value: -6, hours: 2 }, `put up with a filthy ${object.type.name.toLowerCase()}`);
  }
  sim.record('started', c, `${c.name} is ${describe(sim, c)}.`, { object: object.index });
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
  task.ticksLeft--;
  // Sleep in bed lasts until rested, and at night until morning.
  const sleepingAtNight = action.sleep === true && action.until !== undefined && isNight(sim.tick);
  const full = action.until !== undefined && c.needs[action.until] >= 100 && !sleepingAtNight;
  if (task.ticksLeft <= 0 || full) endTask(sim, c, true);
}

/**
 * Ends the task in hand. A finished task leaves its mark: dirt, a moodlet,
 * a broken appliance, a second stage. An abandoned one just stops.
 */
export function endTask(sim: Sim, c: Character, finished: boolean): void {
  const task = c.task;
  if (!task) return;
  const world = sim.world;
  const action = actionOf(sim, task);
  const object = task.object === null ? null : world.objects[task.object]!;
  const wasAsleep = c.pose.asleep;
  const wasDoing = task.phase === 'doing';

  if (object && object.user === c.id) object.user = null;
  if (task.seat !== null && world.objects[task.seat]!.user === c.id) world.objects[task.seat]!.user = null;
  c.task = null;
  c.pose = { kind: 'stand', on: null, asleep: false };
  if (!wasDoing) stopWalking(c);

  if (wasAsleep) sim.record('woke', c, `${c.name} woke up.`, {});
  if (!finished) return;

  if (action.moodlet) addMoodlet(sim, c, action.moodlet);
  if (!object) return;

  const key = `${object.type.id}.${action.id}`;
  c.recent[key] = (c.recent[key] ?? 0) + 1;

  if (action === CLEAN) {
    object.dirt = 0;
    sim.record('cleaned', c, `${c.name} cleaned ${the(object.type.name)}.`, { object: object.index });
  } else if (action === REPAIR) {
    object.broken = false;
    sim.record('repaired', c, `${c.name} repaired ${the(object.type.name)}.`, { object: object.index });
  } else {
    if (action.dirt) object.dirt = Math.min(100, object.dirt + action.dirt);
    const room = world.roomAtTile(object.level, object.x, object.y);
    const inRoom = (other: WorldObject): boolean => world.roomAtTile(other.level, other.x, other.y) === room;
    for (const d of action.dirties ?? []) {
      // The dishes go to the sink in the same room, or else one on the same floor, or else any.
      const targets = world.objects.filter((o) => o.type.id === d.type);
      const target = targets.find(inRoom) ?? targets.find((o) => o.level === object.level) ?? targets[0];
      if (target) target.dirt = Math.min(100, target.dirt + d.amount);
    }
    for (const other of world.objects) {
      if (action.cleans?.includes(other.type.id) && inRoom(other)) other.dirt = 0;
    }
    const usesTheMachine = action !== LOOK;
    if (object.type.breakable && !object.broken && usesTheMachine && sim.rng.next() < (action.breakChance ?? WEAR_BREAK_CHANCE)) {
      object.broken = true;
      addMoodlet(sim, c, { id: 'broke', label: '', value: -4, hours: 2 }, `${the(object.type.name)} broke`);
      sim.record('broke', c, `${capitalise(the(object.type.name))} broke.`, { object: object.index });
    }
  }

  // A second stage: cook, then sit down and eat.
  if (action.then) {
    const next = nearestFree(sim, c, action.then.type);
    const nextAction = next ? sim.catalog.find(next.type.id, action.then.action) : null;
    if (next && nextAction) startTask(sim, c, next, nextAction, task.commanded, task.why);
  }
}

function nearestFree(sim: Sim, c: Character, typeId: string): WorldObject | null {
  const world = sim.world;
  const dist = distanceMap(world, tileOf(c));
  let best: WorldObject | null = null;
  let bestDistance = Infinity;
  for (const other of world.objects) {
    if (other.type.id !== typeId || other.broken) continue;
    if (other.user !== null && other.user !== c.id) continue;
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

/** Bladder or bowel ran out: an accident (section 4.3). Shame arrives in step 3. */
function accident(sim: Sim, c: Character, need: 'bladder' | 'bowel'): void {
  c.needs.bladder = 100;
  if (need === 'bowel') c.needs.bowel = 100;
  c.needs.hygiene = clampNeed(c.needs.hygiene - (need === 'bowel' ? 70 : 50));
  addMoodlet(sim, c, ACCIDENT_MOODLETS[need]);
  const room = sim.world.roomAtTile(c.level, Math.floor(c.x), Math.floor(c.y));
  const where = room ? `in ${the(room.name)}` : 'on the stairs';
  sim.record('accident', c, `${c.name} did not make it to the toilet. It happened ${where}.`, {});
  if (c.task && !c.task.commanded && c.task.object !== null) endTask(sim, c, false);
  c.idleUntil = sim.tick;
}

/** Energy ran out: asleep on the spot. */
function collapse(sim: Sim, c: Character): void {
  endTask(sim, c, false);
  stopWalking(c);
  const totalTicks = COLLAPSE.minutes * TICKS_PER_GAME_MINUTE;
  c.task = {
    object: null,
    action: COLLAPSE.id,
    seat: null,
    phase: 'doing',
    ticksLeft: totalTicks,
    totalTicks,
    commanded: false,
    funFactor: 1,
    hygieneFactor: 1,
    why: 'could not stay awake',
  };
  c.pose = { kind: 'lie', on: null, asleep: true };
  const room = sim.world.roomAtTile(c.level, Math.floor(c.x), Math.floor(c.y));
  sim.record('collapsed', c, `${c.name} fell asleep on the floor${room ? ` of ${the(room.name)}` : ''}.`, {});
}

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
