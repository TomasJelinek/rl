/**
 * The teenager's evenings (docs/design.md section 10): a curfew is a house
 * rule the parents set. Some evenings Ema wants out. She asks; a parent says
 * yes and by when, or no and why; she may ask for an hour more. She comes
 * home on time or she does not. A parent who is up waits for her, asks where
 * she has been, and is told the truth or a story about the bus. Late once is
 * a telling-off; late again, or caught lying, and she is grounded. Told no,
 * she may wait for the house to go quiet and leave by the back way.
 *
 * All of it is data (`LifeData.evenings`); a week without it has no evenings out.
 */
import type { Character } from '../agent/character.ts';
import { hasQuirk, tileOf } from '../agent/character.ts';
import { addStress, witnesses } from '../agent/feelings.ts';
import { addMoodlet, endTask } from '../agent/life.ts';
import { NEEDS, clampNeed } from '../agent/needs.ts';
import { QUIET, startWalk } from '../agent/walk.ts';
import { TICKS_PER_DAY, TICKS_PER_GAME_HOUR, TICKS_PER_GAME_MINUTE, dateAtTick, formatClock } from '../core/calendar.ts';
import { believed } from '../mind/beliefs.ts';
import { remember } from '../mind/memory.ts';
import { caughtLying, lies, plausibility, spots } from '../mind/secrets.ts';
import type { Thought } from '../mind/thought.ts';
import { person } from '../mind/thought.ts';
import type { Sim } from '../sim.ts';
import { cue } from '../talk/humour.ts';
import { hearers, homeworkSubject, speak } from '../talk/speech.ts';
import { choreAt } from './chores.ts';
import { goAway, type Away } from './week.ts';

const MINUTE = TICKS_PER_GAME_MINUTE;
const HOUR = TICKS_PER_GAME_HOUR;
/** How long a reply takes to come. */
const BEAT = 2 * MINUTE;
/** This late is on time. */
const GRACE = 10;

/** The evenings out of whoever is old enough to want them and young enough to have to ask. */
export interface EveningsDef {
  /** After "left for": "town". */
  place: string;
  /** By weekday (0 is Monday): how likely they are to want out that evening. */
  chance: number[];
  /** By weekday: the hour they are to be home by. */
  curfew: number[];
  /** Days without going out, for coming home late. */
  grounded: number;
}

/** Tonight's going out: what was asked, what was said, and how it ended. */
export interface Evening {
  /**
   * 'wants': has yet to ask. 'allowed': on the way out. 'refused': waiting
   * for the house to go quiet. 'out': gone. 'home': back, and it has not
   * been had out yet.
   */
  state: 'wants' | 'allowed' | 'refused' | 'out' | 'home';
  /** Nothing more before this tick. */
  next: number;
  /** The tick they are to be home by. */
  curfew: number;
  /** Without leave, and not by the door. */
  sneaked: boolean;
  /** Whether they have tried for an hour more. */
  pushed: boolean;
  /** Who gave leave. */
  by: number | null;
  /** The parent who knows they are overdue, or gone, and since when. */
  knownTo: number | null;
  knownAt: number;
  /** When they last went looking for a parent to ask. */
  sought: number;
  /** When they came in, and how many minutes after the curfew. */
  back: number;
  late: number;
  /** What a parent has already said tonight, so that it is not said twice. */
  told: string;
}

function about(c: Character): boolean {
  return c.away === null && !c.pose.asleep && !c.meltdown;
}

function dayStart(sim: Sim): number {
  return sim.tick - (sim.tick % TICKS_PER_DAY);
}

/** The time of day of a tick: "22:30". */
export function clockOf(tick: number): string {
  return formatClock(dateAtTick(tick));
}

const clock = clockOf;

function her(c: Character): string {
  return c.sex === 'f' ? 'her' : 'his';
}

function short(c: Character, act: Thought['act'], kind: string, tone: Thought['tone'] = 'neutral'): Thought {
  return { act, kind, tone, content: { subject: person(c.id), verb: 'be' } };
}

function say(sim: Sim, c: Character, thought: Thought, to: Character | null = null): void {
  if (sim.lang && about(c) && c.talk === null) speak(sim, c, [thought], to ? { to } : {});
}

/** An answer, a moment later. */
function reply(sim: Sim, c: Character, thought: Thought, to: Character, beats = 1): void {
  if (sim.lang) cue(sim, c, to, [thought], beats * BEAT);
}

function parentsOf(sim: Sim, c: Character): Character[] {
  return sim.characters.filter((p) => c.relations[p.id]?.role === 'parent');
}

/** Sits up for them: whoever was on the way to bed turns back. */
function waitUp(sim: Sim, parent: Character, c: Character): void {
  parent.waitingUp = c.id;
  const task = parent.task;
  if (!task || task.commanded || task.object === null) return;
  if (sim.catalog.find(sim.world.objects[task.object]!.type.id, task.action)?.sleep) endTask(sim, parent, false);
}

/** Whoever was waiting up for them need not any more. */
function release(sim: Sim, c: Character): void {
  for (const p of sim.characters) if (p.waitingUp === c.id) p.waitingUp = null;
}

function drop(sim: Sim, c: Character): void {
  release(sim, c);
  c.evening = null;
}

/**
 * Walks over to somebody, to have a word. Never from an order, a talk, the
 * bath, the table or the stove. 'idle': only with nothing in hand. 'light':
 * not from a duty, a need that presses, or bed. Returns whether they set out.
 */
function seek(sim: Sim, c: Character, other: Character, from: 'idle' | 'light' | 'any'): boolean {
  if (c.outing !== null || c.quest !== null || c.activity === 'opening-door') return false;
  const task = c.task;
  // On the way over already.
  if (!task && c.route.length > 0) return false;
  if (task) {
    if (from === 'idle' || task.commanded || task.person !== null || task.action === 'eat-meal' || task.action === 'cook-dinner') return false;
    const at = task.object === null ? null : sim.world.objects[task.object]!;
    if (at && sim.world.roomOf(at)?.bathroom) return false;
    if (from === 'light') {
      const action = at ? sim.catalog.find(at.type.id, task.action) : null;
      if (!at || !action || action.sleep || action.duty !== undefined || choreAt(sim, c, at, action) !== null || NEEDS.some((need) => c.alarms[need])) return false;
    }
    endTask(sim, c, false);
  }
  return startWalk(sim.world, c, [tileOf(other)], null, QUIET);
}

/** In the middle of something that is not dropped for this: an order, a talk, the bath, the table, a need that presses. */
function tied(sim: Sim, c: Character): boolean {
  if (NEEDS.some((need) => c.alarms[need])) return true;
  const task = c.task;
  if (!task) return false;
  if (task.commanded || task.person !== null || task.action === 'eat-meal' || task.action === 'cook-dinner') return true;
  const at = task.object === null ? null : sim.world.objects[task.object]!;
  return at !== null && sim.world.roomOf(at)?.bathroom === true;
}

/** Whether tonight is a night before school. */
function schoolNight(sim: Sim, c: Character): boolean {
  const tomorrow = (sim.date.weekdayIndex + 1) % 7;
  return sim.life?.jobs[c.name]?.hours[tomorrow] !== undefined;
}

// ---------------------------------------------------------------------------
// Wanting out, and asking
// ---------------------------------------------------------------------------

/** What they know has to be done before there is any point in asking: their chore, and the homework on a school night. */
function owes(sim: Sim, c: Character): boolean {
  if (sim.family.rota.some((chore) => chore.who === c.id && chore.cover === null && chore.state === 'open' && !chore.claimed)) return true;
  return schoolNight(sim, c) && c.homework === 'due';
}

/** Five in the afternoon: whether tonight is a night for going out. Asked after dinner; until then the homework gets done. */
function plan(sim: Sim, c: Character, def: EveningsDef): void {
  // What was not had out by the next evening is water under the bridge.
  if (c.evening && c.evening.state !== 'out') drop(sim, c);
  if (c.evening || c.away || c.sick || c.meltdown) return;
  const day = sim.date.weekdayIndex;
  const chance = (def.chance[day] ?? 0) * (0.6 + c.personality.extraversion / 125);
  if (sim.rng.next() >= chance) return;
  const curfew = dayStart(sim) + Math.round(((def.curfew[day] ?? 21) - 6) * HOUR);
  c.evening = { state: 'wants', next: dayStart(sim) + Math.round(13.25 * HOUR), curfew, sneaked: false, pushed: false, by: null, knownTo: null, knownAt: 0, sought: 0, back: 0, late: 0, told: '' };
}

/** Why a parent says no, or not yet; null for yes. */
function objection(sim: Sim, parent: Character, c: Character): { why: string; kind: 'no' | 'first' | 'after'; until?: number } | null {
  if (c.grounded > sim.tick) return { why: `${c.name} is grounded`, kind: 'no' };
  // Something the family does together comes first.
  for (const ritual of sim.life!.rituals) {
    if (!ritual.days.includes(sim.date.weekdayIndex)) continue;
    const start = dayStart(sim) + Math.round((ritual.at - 6) * HOUR);
    if (start > sim.tick) return { why: `${ritual.name} comes first`, kind: 'after', until: start + ritual.minutes * MINUTE };
  }
  const chores = sim.family.rota.filter((chore) => chore.who === c.id && chore.cover === null);
  if (chores.some((chore) => chore.state === 'skipped')) return { why: `${c.name} left ${her(c)} chore undone`, kind: 'no' };
  if (chores.some((chore) => chore.state === 'open' && !chore.claimed)) return { why: `${her(c)} chore comes first`, kind: 'first' };
  if (schoolNight(sim, c) && c.homework === 'due' && believed(parent.beliefs, homeworkSubject(c.id), 'homework', sim.tick) !== 'done') {
    return { why: 'the homework comes first', kind: 'first' };
  }
  if ((parent.relations[c.id]?.trust ?? 50) < 30) return { why: `${parent.name} does not trust ${c.sex === 'f' ? 'her' : 'him'} to come back on time`, kind: 'no' };
  return null;
}

/** Leave is given, or there was nobody to give it: on the way out in a moment. */
function allow(sim: Sim, c: Character, e: Evening, parent: Character | null): void {
  e.state = 'allowed';
  e.by = parent ? parent.id : null;
  e.next = sim.tick + BEAT;
  if (!parent) {
    sim.record('evening', c, `${c.name} is going out: there was nobody to ask.`, {});
    return;
  }
  reply(sim, parent, short(parent, 'Agree', 'out'), c);
  sim.record('evening', c, `${parent.name} let ${c.name} go out, to be home by ${clock(e.curfew)}.`, { person: parent.id });
}

/** Told to stay in, some take it; some wait for the house to go quiet (section 10). Returns whether they mean to go all the same. */
function defies(sim: Sim, c: Character, e: Evening, parent: Character | null): boolean {
  let chance = 0.12 - c.attributes.willpower * 0.01;
  if (hasQuirk(c, 'daredevil')) chance += 0.25;
  if (c.personality.curiosity >= 65) chance += 0.08;
  // Easier with nobody about; and easier against a parent they are at odds with.
  if (!parent) chance += 0.3;
  else if ((c.relations[parent.id]?.affinity ?? 0) < 10) chance += 0.15;
  if (sim.rng.next() >= chance) return false;
  e.state = 'refused';
  e.sneaked = true;
  e.next = Math.max(sim.tick + 45 * MINUTE, dayStart(sim) + 15 * HOUR);
  return true;
}

function refuse(sim: Sim, c: Character, e: Evening, parent: Character, why: string): void {
  reply(sim, parent, short(parent, 'Refuse', c.grounded > sim.tick ? 'grounded' : 'out', 'irritated'), c);
  sim.record('curfew', c, `${parent.name} would not let ${c.name} go out: ${why}.`, { person: parent.id });
  addMoodlet(sim, c, { id: 'kept-in', label: 'not allowed out', value: -6, hours: 6 });
  addStress(sim, c, 3);
  if (defies(sim, c, e, parent)) return;
  reply(sim, c, short(c, 'Disagree', 'groan', 'irritated'), parent, 2);
  drop(sim, c);
}

function ask(sim: Sim, c: Character, e: Evening): void {
  // Not worth it any more.
  if (e.curfew - sim.tick < 60 * MINUTE) {
    drop(sim, c);
    return;
  }
  if (sim.tick < e.next || !about(c) || c.outing !== null || c.fire !== null || c.talk !== null || c.task?.commanded) return;
  const ritual = sim.family.ritual;
  if (ritual && !ritual.done) return;
  // Told what comes first, they do not ask again until it is done.
  if (e.told !== '' && owes(sim, c)) return;
  const up = parentsOf(sim, c).filter(about);
  if (up.length === 0) {
    // Nobody to ask. Grounded, that is no leave: they stay in, or go the other way.
    if (c.grounded > sim.tick) {
      if (!defies(sim, c, e, null)) drop(sim, c);
    } else allow(sim, c, e, null);
    return;
  }
  const parent = hearers(sim, c).find((p) => up.includes(p) && p.talk === null);
  if (!parent) {
    // Off to find one, now and then, and asked on the way in. Nobody is chased round the house.
    if (sim.tick - e.sought >= 10 * MINUTE && seek(sim, c, up.find((p) => p.talk === null) ?? up[0]!, 'light')) e.sought = sim.tick;
    return;
  }
  say(sim, c, short(c, 'Ask', 'out'), parent);
  const no = objection(sim, parent, c);
  if (!no) {
    allow(sim, c, e, parent);
    return;
  }
  if (no.kind === 'no') {
    refuse(sim, c, e, parent, no.why);
    return;
  }
  // Not yet: after the film, or once the dishes are done. Said once; she asks again.
  if (e.told !== no.why) {
    e.told = no.why;
    reply(sim, parent, short(parent, 'Refuse', no.kind === 'after' ? 'after' : 'chore-first'), c);
    sim.record('evening', c, `${parent.name} told ${c.name}: ${no.why}.`, { person: parent.id });
  }
  e.next = no.until ?? sim.tick + 5 * MINUTE;
}

/** With leave: one try for an hour more, then out of the door. */
function setOut(sim: Sim, c: Character, e: Evening, def: EveningsDef): void {
  if (sim.tick < e.next || c.outing !== null || !about(c) || c.fire !== null || c.task?.commanded) return;
  // Held up for too long: not worth it any more.
  if (e.curfew - sim.tick < 45 * MINUTE) {
    drop(sim, c);
    return;
  }
  const parent = e.by === null ? null : sim.characters[e.by]!;
  if (!e.pushed) {
    e.pushed = true;
    if (parent && about(parent) && sim.rng.next() < 0.2 + c.personality.extraversion / 250) {
      say(sim, c, short(c, 'Ask', 'later'), parent);
      const trust = parent.relations[c.id]?.trust ?? 50;
      if (trust >= 55 && sim.rng.next() < 0.25 + c.attributes.charisma * 0.05) {
        e.curfew += HOUR;
        reply(sim, parent, short(parent, 'Agree', 'later'), c);
        sim.record('evening', c, `${c.name} talked ${parent.name} into an hour more: home by ${clock(e.curfew)}.`, { person: parent.id });
      } else {
        reply(sim, parent, short(parent, 'Refuse', 'later', 'irritated'), c);
      }
      e.next = sim.tick + 2 * BEAT;
      return;
    }
  }
  // Whether they will be back on time is settled on the doorstep: by Willpower, and by how they stand with whoever said yes.
  let onTime = 0.3 + c.attributes.willpower * 0.05;
  if (parent && (c.relations[parent.id]?.affinity ?? 0) >= 30) onTime += 0.1;
  const back = sim.rng.next() < onTime ? e.curfew - (5 + sim.rng.int(20)) * MINUTE : e.curfew + (15 + sim.rng.int(76)) * MINUTE;
  if (c.task) endTask(sim, c, false);
  c.outing = { kind: 'out', place: def.place, back, leaveBy: sim.tick + 30 * MINUTE, retry: 0 };
}

// ---------------------------------------------------------------------------
// Out the back way
// ---------------------------------------------------------------------------

function slipOut(sim: Sim, c: Character, e: Evening, def: EveningsDef): void {
  if (sim.tick < e.next || sim.tick % (2 * MINUTE) !== 0) return;
  // Half past eleven and still in: asleep, or never alone.
  if (sim.tick > dayStart(sim) + 17.5 * HOUR) {
    drop(sim, c);
    return;
  }
  if (!about(c) || c.fire !== null || c.quest !== null || tied(sim, c)) return;
  const room = sim.world.roomAtTile(c.level, Math.floor(c.x), Math.floor(c.y));
  if (!room?.owners.includes(c.name)) {
    // Up to their room first.
    const bed = c.bed === null ? null : sim.world.objects[c.bed]!;
    if (bed && c.route.length === 0) {
      if (c.task) endTask(sim, c, false);
      startWalk(sim.world, c, bed.useTiles, null, QUIET);
    }
    return;
  }
  if (witnesses(sim, c).length > 0) return;
  if (c.task) endTask(sim, c, false);
  // The clumsy knock something over on the way out, and somebody may hear it.
  if (sim.rng.next() < Math.max(0.04, 0.3 - c.attributes.agility * 0.03)) {
    const parent = parentsOf(sim, c).find((p) => !p.away && !p.meltdown && sim.rng.next() < (p.pose.asleep ? 0.1 : 0.3) + p.attributes.perception * 0.05);
    if (parent) {
      if (parent.pose.asleep && parent.task && !parent.task.commanded) endTask(sim, parent, false);
      sim.record('curfew', c, `${parent.name} heard a noise and caught ${c.name} climbing out of ${her(c)} room.`, { person: parent.id });
      ground(sim, parent, c, def.grounded + 1);
      drop(sim, c);
      return;
    }
  }
  e.state = 'out';
  e.curfew = sim.tick;
  goAway(sim, c, { kind: 'out', place: def.place, back: sim.tick + (90 + sim.rng.int(120)) * MINUTE, leaveBy: sim.tick, retry: 0 }, `${c.name} waited until the house was quiet and climbed out of ${her(c)} room.`);
}

// ---------------------------------------------------------------------------
// Out, and overdue
// ---------------------------------------------------------------------------

function whileOut(sim: Sim, c: Character, e: Evening): void {
  if (e.knownTo !== null || sim.tick % (5 * MINUTE) !== 0) return;
  const up = parentsOf(sim, c).filter(about);
  if (e.sneaked) {
    // Now and then a parent looks in before going to bed.
    const parent = up.find(() => sim.rng.next() < 0.04);
    if (!parent) return;
    e.knownTo = parent.id;
    e.knownAt = sim.tick;
    waitUp(sim, parent, c);
    addStress(sim, parent, 8);
    addMoodlet(sim, parent, { id: 'worried', label: `worried about ${c.name}`, value: -6, hours: 4 });
    sim.record('curfew', c, `${parent.name} looked in on ${c.name} and found the bed empty.`, { person: parent.id });
    return;
  }
  if (sim.tick < e.curfew + GRACE * MINUTE) return;
  const parent = up.find((p) => p.id === e.by) ?? up[0];
  if (!parent) return;
  e.knownTo = parent.id;
  e.knownAt = sim.tick;
  waitUp(sim, parent, c);
  addStress(sim, parent, 4);
  addMoodlet(sim, parent, { id: 'worried', label: `worried about ${c.name}`, value: -5, hours: 3 });
  sim.record('curfew', c, `${parent.name} is waiting up for ${c.name}, who was to be home by ${clock(e.curfew)}.`, { person: parent.id });
}

/** Back on the lot: called as they come home. */
export function backFromTown(sim: Sim, c: Character, away: Away): void {
  const hours = (sim.tick - away.since) / HOUR;
  c.needs.energy = clampNeed(Math.max(20, c.needs.energy - 5 * hours));
  c.needs.hunger = clampNeed(Math.max(35, c.needs.hunger - 5 * hours));
  c.needs.fun = Math.max(c.needs.fun, 85);
  c.needs.social = Math.max(c.needs.social, 90);
  addMoodlet(sim, c, { id: 'night-out', label: 'had an evening out', value: 6, hours: 6 });
  const e = c.evening;
  if (!e) {
    sim.record('came-home', c, `${c.name} came home from ${away.place}.`, {});
    return;
  }
  e.state = 'home';
  e.back = sim.tick;
  e.late = e.sneaked ? 0 : Math.max(0, Math.round((sim.tick - e.curfew) / MINUTE));
  if (e.sneaked) sim.record('came-home', c, `${c.name} climbed back into ${her(c)} room.`, {});
  else sim.record('came-home', c, `${c.name} came home from ${away.place}${e.late > GRACE ? `, ${e.late} minutes late` : ''}.`, {});
}

// ---------------------------------------------------------------------------
// Having it out
// ---------------------------------------------------------------------------

/** No going out for some days. */
export function ground(sim: Sim, parent: Character, c: Character, days: number): void {
  c.grounded = Math.max(c.grounded, sim.tick + days * TICKS_PER_DAY);
  addMoodlet(sim, c, { id: 'grounded', label: 'grounded', value: -8, hours: 24 });
  addStress(sim, c, 6);
  addStress(sim, parent, 3);
  const relation = parent.relations[c.id];
  if (relation) relation.trust = Math.max(0, relation.trust - 6);
  const back = c.relations[parent.id];
  if (back) back.affinity = Math.max(-100, back.affinity - 4);
  remember(c.recall, { tick: sim.tick, what: 'grounded', actor: parent.id, target: c.id, where: null, weight: -12, source: 'own', text: `${parent.name} grounded ${c.name} for ${days} days.` }, c.id);
  sim.record('grounded', c, `${parent.name} grounded ${c.name} for ${days} days.`, { person: parent.id });
  reply(sim, parent, short(parent, 'Refuse', 'grounded', 'angry'), c, 2);
}

function confront(sim: Sim, parent: Character, c: Character, e: Evening, def: EveningsDef): void {
  release(sim, c);
  say(sim, parent, short(parent, 'Ask', 'out-there', 'irritated'), c);
  const what = e.sneaked ? `was out without leave` : `came home ${e.late} minutes late`;
  if (lies(sim, c)) {
    reply(sim, c, short(c, 'Inform', e.sneaked ? 'deny-out' : 'excuse'), parent);
    // A story about the bus does not explain an empty bed.
    if (!e.sneaked && plausibility(parent, c) >= 50 && !spots(sim, parent, c)) {
      sim.record('curfew', c, `${c.name} ${what} and told ${parent.name} the bus was late. ${parent.name} believed it.`, { person: parent.id });
    } else {
      caughtLying(sim, parent, c, `where ${c.sex === 'f' ? 'she' : 'he'} was`);
      ground(sim, parent, c, def.grounded + (e.sneaked ? 3 : 1));
    }
  } else {
    reply(sim, c, short(c, 'Confess', 'late', 'ashamed'), parent);
    const warned = c.lateWarned >= 0 && sim.tick - c.lateWarned < 7 * TICKS_PER_DAY;
    if (!e.sneaked && e.late <= 30 && !warned) {
      // Once is a telling-off.
      c.lateWarned = sim.tick;
      const relation = parent.relations[c.id];
      if (relation) relation.trust = Math.max(0, relation.trust - 3);
      addStress(sim, c, 3);
      reply(sim, parent, short(parent, 'Request', 'on-time', 'irritated'), c, 2);
      sim.record('curfew', c, `${c.name} ${what}. ${parent.name} told ${c.sex === 'f' ? 'her' : 'him'} off, and that was that.`, { person: parent.id });
    } else {
      sim.record('curfew', c, `${c.name} ${what} and owned up to ${parent.name}.`, { person: parent.id });
      ground(sim, parent, c, def.grounded + (e.sneaked ? 2 : 0));
    }
  }
  c.evening = null;
}

function settle(sim: Sim, c: Character, e: Evening, def: EveningsDef): void {
  if (sim.tick % MINUTE !== 0) return;
  if (!e.sneaked && e.late <= GRACE) {
    // Home when they said: that is noticed too.
    for (const parent of parentsOf(sim, c)) {
      const relation = parent.relations[c.id];
      if (relation && about(parent)) relation.trust = Math.min(100, relation.trust + 1);
    }
    sim.record('evening', c, `${c.name} was home on time.`, {});
    drop(sim, c);
    return;
  }
  let parent = e.knownTo === null ? null : sim.characters[e.knownTo]!;
  if (!parent) {
    // Whoever sees them come in knows what time it is.
    if (sim.tick - e.back <= 10 * MINUTE) {
      const seen = witnesses(sim, c).find((p) => c.relations[p.id]?.role === 'parent' && about(p));
      if (!seen) return;
      e.knownTo = seen.id;
      parent = seen;
    } else {
      sim.record('got-away', c, e.sneaked ? `${c.name} was out all evening without leave. Nobody noticed.` : `${c.name} came home ${e.late} minutes late. Nobody noticed.`, {});
      drop(sim, c);
      return;
    }
  }
  // Home is home: nobody sits up any longer than it takes to see them in.
  if (sim.tick - e.back > 20 * MINUTE || !about(c)) release(sim, c);
  // It waits until both are up and in one room: tonight, or at breakfast.
  if (!about(parent) || !about(c) || parent.fire !== null || c.fire !== null) return;
  if (!hearers(sim, parent).includes(c) || parent.talk !== null) {
    // Whoever sat up goes to meet them at the door; in the morning it can wait for breakfast.
    if (parent.waitingUp === c.id) seek(sim, parent, c, 'any');
    else if (sim.tick % (5 * MINUTE) === 0) seek(sim, parent, c, 'idle');
    return;
  }
  confront(sim, parent, c, e, def);
}

// ---------------------------------------------------------------------------
// The minute
// ---------------------------------------------------------------------------

/** How somebody's evening stands, for the page; null if there is nothing to say. */
export function eveningText(sim: Sim, c: Character): string | null {
  if (c.waitingUp !== null) return `waiting up for ${sim.characters[c.waitingUp]!.name}`;
  const e = c.evening;
  if (!e) return null;
  if (e.state === 'wants') return 'wants to go out tonight';
  if (e.state === 'allowed') return `may go out, home by ${clock(e.curfew)}`;
  if (e.state === 'refused') return 'not allowed out, and not taking it';
  if (e.state === 'home' && (e.sneaked || e.late > GRACE)) return e.sneaked ? 'was out without leave' : `came home ${e.late} minutes late`;
  return null;
}

/** Once a game minute. */
export function updateCurfew(sim: Sim): void {
  const def = sim.life?.evenings;
  if (!def) return;
  const date = sim.date;
  for (const c of sim.characters) {
    if (c.stage !== 'teen') continue;
    if (date.hour === 17 && date.minute === 0) plan(sim, c, def);
    const e = c.evening;
    if (!e) continue;
    if (e.state === 'wants') ask(sim, c, e);
    else if (e.state === 'allowed') {
      if (c.away?.kind === 'out') e.state = 'out';
      else if (!c.away) setOut(sim, c, e, def);
    } else if (e.state === 'refused') slipOut(sim, c, e, def);
    else if (e.state === 'out') {
      if (c.away?.kind === 'out') whileOut(sim, c, e);
      // Out, and not out: it cannot be, and it is not kept.
      else drop(sim, c);
    } else settle(sim, c, e, def);
  }
  // Nobody waits up all night: three hours past the time, they go to bed and have it out in the morning.
  for (const parent of sim.characters) {
    if (parent.waitingUp === null) continue;
    const who = sim.characters[parent.waitingUp]!;
    const e = who.evening;
    if (!e || parent.away) parent.waitingUp = null;
    else if (parent.pose.asleep) {
      // Dead on their feet, or told to go to bed: it will have to wait for the morning.
      if (who.away) sim.record('curfew', parent, `${parent.name} fell asleep waiting up for ${who.name}.`, { person: who.id });
      parent.waitingUp = null;
    } else if (sim.tick > Math.max(e.curfew, e.knownAt) + 3 * HOUR) {
      if (who.away) sim.record('curfew', parent, `${parent.name} gave up waiting for ${who.name} and went to bed.`, { person: who.id });
      parent.waitingUp = null;
    }
  }
}
