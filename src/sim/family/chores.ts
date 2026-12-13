/**
 * Chores (docs/design.md section 10): the cooking, the dishes, the laundry
 * and the cleaning are duties the parents hand out, a day at a time. Whoever
 * has one does it when they get round to it: the grown-ups mostly do, the
 * young need telling, and some say it is done when it is not. What is left
 * undone a parent does in the end, and holds it against whoever left it. At
 * the end of the week everybody knows who did how many of the chores, their
 * own and other people's, and whoever did far more than their share minds.
 *
 * The rota is data (`LifeData.chores`); a week without it has no chores.
 */
import { CLEAN, WORTH_CLEANING, type ActionDef, type Stage } from '../agent/actions.ts';
import type { Character } from '../agent/character.ts';
import { addStress, relieve, witnesses } from '../agent/feelings.ts';
import { addMoodlet, endTask, startTask } from '../agent/life.ts';
import { TICKS_PER_DAY, TICKS_PER_GAME_HOUR, TICKS_PER_GAME_MINUTE } from '../core/calendar.ts';
import { wronged } from '../mind/mind.ts';
import { remember } from '../mind/memory.ts';
import { caughtLying, lies, plausibility, spots } from '../mind/secrets.ts';
import type { Thought } from '../mind/thought.ts';
import { person, thing } from '../mind/thought.ts';
import type { Sim } from '../sim.ts';
import { hearers, speak } from '../talk/speech.ts';
import type { WorldObject } from '../world/types.ts';
import { blockedNow } from './director.ts';
import { shiftToday } from './week.ts';

const MINUTE = TICKS_PER_GAME_MINUTE;
const HOUR = TICKS_PER_GAME_HOUR;

/** A chore of the house, and when it is to be done. */
export interface ChoreDef {
  id: string;
  /** After "did" and "has": "the dishes", "the cooking". */
  name: string;
  /**
   * How it is done. 'cook': dinner, at the stove, when the family is called
   * to it. 'task': one action at one type of object. 'clean': anything in the
   * house that is dirty enough to be worth it.
   */
  kind: 'cook' | 'task' | 'clean';
  /** For a task: what it is done at, and how. */
  type?: string;
  action?: string;
  /** Weekdays it is due on (0 is Monday). */
  days: number[];
  /** Hours of the day: from when it can be done, and by when it has to be. */
  from: number;
  by: number;
  /** The youngest who may be given it. */
  youngest: Stage;
}

/** One chore of today, as it was handed out. */
export interface Chore {
  id: string;
  /** Whose turn it is. */
  who: number;
  /** Who handed it out. */
  by: number;
  /** Ticks: from when, and by when. */
  from: number;
  until: number;
  state: 'open' | 'done' | 'skipped' | 'excused';
  /** Who did it in the end. */
  doneBy: number | null;
  /** How often they have been told, and when they may be told again. */
  nags: number;
  nagAt: number;
  /** They said it was done, and were believed: by whom. */
  claimed: boolean;
  claimedTo: number | null;
  /** Whose chore this was, when a parent is doing it for them. */
  cover: number | null;
  /** How much of it is left: the cleaning is three things, the rest one. */
  left: number;
}

const RANK: Record<Stage, number> = { child: 0, teen: 1, adult: 2 };
/** What can fairly be asked of each, next to a grown-up. */
const SHARE: Record<Stage, number> = { child: 0.3, teen: 0.6, adult: 1 };
/** Told this often, they go and do it. */
const NAGS = 2;
/** How far over their share someone has to be to mind: the young sooner. */
const TOO_MUCH: Record<Stage, number> = { child: 2, teen: 2, adult: 3 };

function about(c: Character): boolean {
  return c.away === null && !c.pose.asleep && !c.meltdown;
}

function defOf(sim: Sim, chore: Chore): ChoreDef | null {
  return sim.life?.chores?.find((d) => d.id === chore.id) ?? null;
}

/** The first tick of the day of the ticks, which starts at six. */
function dayStart(sim: Sim): number {
  return sim.tick - (sim.tick % TICKS_PER_DAY);
}

function tickOf(sim: Sim, hour: number): number {
  return dayStart(sim) + Math.round((hour - 6) * HOUR);
}

function short(c: Character, act: Thought['act'], kind: string, tone: Thought['tone'] = 'neutral'): Thought {
  return { act, kind, tone, content: { subject: person(c.id), verb: 'be' } };
}

function say(sim: Sim, c: Character, thought: Thought, to: Character | null = null): void {
  if (sim.lang && about(c) && c.talk === null) speak(sim, c, [thought], to ? { to } : {});
}

/** Whether they are in for long enough of it: not at work or school through the hours it falls in. */
function homeFor(sim: Sim, c: Character, def: ChoreDef): boolean {
  const shift = shiftToday(sim, c);
  if (!shift) return true;
  const gone = shift[0] - 0.5;
  const back = shift[1] + 0.5;
  const before = Math.min(def.by, gone) - def.from;
  const after = def.by - Math.max(def.from, back);
  // The cook has to be there from the first potato to the table.
  const needed = def.kind === 'cook' ? def.by - def.from : 0.75;
  return Math.max(before, after) >= needed - 1e-9;
}

/** This week's chores done, by whoever did them. */
export function choresDone(sim: Sim, c: Character): number {
  return sim.family.choresDone[c.id] ?? 0;
}

/** One more of the week's chores done by them, their own or somebody else's. */
function count(sim: Sim, c: Character): void {
  sim.family.choresDone[c.id] = choresDone(sim, c) + 1;
}

/** The chore of theirs that is due, if any. */
export function dueChore(sim: Sim, c: Character): Chore | null {
  return sim.family.rota.find((chore) => chore.who === c.id && chore.state === 'open' && sim.tick >= chore.from && sim.tick <= chore.until) ?? null;
}

/** Whether an action at an object is what a chore asks for. */
function fits(def: ChoreDef, object: WorldObject, action: ActionDef): boolean {
  if (def.kind === 'task') return object.type.id === def.type && action.id === def.action;
  if (def.kind === 'clean') return action === CLEAN && object.dirt >= WORTH_CLEANING;
  return false;
}

/** The chore of theirs that this would get done, if it is due. */
export function choreAt(sim: Sim, c: Character, object: WorldObject, action: ActionDef): Chore | null {
  if (!sim.life?.chores) return null;
  for (const chore of sim.family.rota) {
    if (chore.who !== c.id || chore.state !== 'open' || sim.tick < chore.from || sim.tick > chore.until) continue;
    const def = defOf(sim, chore);
    if (def && fits(def, object, action)) return chore;
  }
  return null;
}

/**
 * How much a chore that is due pulls (section 5: a duty that is due). The
 * grown-ups get on with it; the young go by their Willpower, and by how
 * often they have been told.
 */
export function choreScore(sim: Sim, c: Character, object: WorldObject, action: ActionDef): { score: number; why: string } | null {
  const chore = choreAt(sim, c, object, action);
  if (!chore || object.broken || blockedNow(sim, object) !== null) return null;
  let score = c.stage === 'adult' ? 12 : c.attributes.willpower * 1.1 - 1;
  score += chore.nags * 5;
  // The later it gets, the harder it is to put off.
  score += 6 * Math.min(1, (sim.tick - chore.from) / Math.max(1, chore.until - chore.from));
  if (c.forbidden?.punished || c.grounded > sim.tick) score += 3;
  // No going out before it is done.
  if (c.evening?.state === 'wants') score += 4;
  return { score, why: chore.cover !== null ? 'somebody has to' : chore.nags > 0 ? 'was told to' : 'it is their turn' };
}

/** Who has what today, for the page: "the dishes, by 21:00". */
export function choresOf(sim: Sim, c: Character): { chore: Chore; def: ChoreDef }[] {
  const mine: { chore: Chore; def: ChoreDef }[] = [];
  for (const chore of sim.family.rota) {
    const def = chore.who === c.id && chore.cover === null ? defOf(sim, chore) : null;
    if (def) mine.push({ chore, def });
  }
  return mine;
}

// ---------------------------------------------------------------------------
// Handing them out
// ---------------------------------------------------------------------------

/** Today's rota: each chore to whoever has had fewest this week for their age, of those who are in for it. */
function handOut(sim: Sim, parent: Character): void {
  const family = sim.family;
  const day = Math.floor(sim.tick / TICKS_PER_DAY);
  family.rotaDay = day;
  family.rota = [];
  const given = family.choresGiven;
  const today = new Map<number, number>();
  for (const def of sim.life!.chores!) {
    if (!def.days.includes(sim.date.weekdayIndex)) continue;
    const able = sim.characters.filter((c) => RANK[c.stage] >= RANK[def.youngest] && !c.sick && homeFor(sim, c, def) && (def.kind !== 'cook' || c.skills.cooking >= 1));
    if (able.length === 0) continue;
    // The chores they have had this week, against what can be asked of them; two on one day count for more. Whoever is in disgrace goes first.
    const load = (c: Character): number => ((given[c.id] ?? 0) + (today.get(c.id) ?? 0) * 2) / SHARE[c.stage] - (c.forbidden?.punished || c.grounded > sim.tick ? 3 : 0);
    const turn = (c: Character): number => (c.id + day) % sim.characters.length;
    const who = [...able].sort((a, b) => load(a) - load(b) || turn(a) - turn(b))[0]!;
    given[who.id] = (given[who.id] ?? 0) + 1;
    today.set(who.id, (today.get(who.id) ?? 0) + 1);
    family.rota.push({ id: def.id, who: who.id, by: parent.id, from: tickOf(sim, def.from), until: tickOf(sim, def.by), state: 'open', doneBy: null, nags: 0, nagAt: 0, claimed: false, claimedTo: null, cover: null, left: def.kind === 'clean' ? 3 : 1 });
  }
  if (family.rota.length === 0) return;
  // "Viktor has the cooking, Tom the dishes and the cleaning, and Ema the laundry."
  const and = (items: string[]): string => (items.length === 1 ? items[0]! : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]!}`);
  const whose = [...new Set(family.rota.map((chore) => chore.who))];
  const parts = whose.map((id, i) => `${sim.characters[id]!.name} ${i === 0 ? 'has ' : ''}${and(family.rota.filter((chore) => chore.who === id).map((chore) => defOf(sim, chore)!.name))}`);
  const list = and(parts);
  sim.record('rota', parent, `${parent.name} handed out the chores: ${list}.`, {});
  say(sim, parent, short(parent, 'Inform', 'rota'));
  // Somebody always has something to say about it.
  const grumbler = hearers(sim, parent).find((c) => c.stage !== 'adult' && c.attributes.willpower < 6 && family.rota.some((chore) => chore.who === c.id));
  if (grumbler) say(sim, grumbler, short(grumbler, 'Disagree', 'have-to', 'irritated'), parent);
}

// ---------------------------------------------------------------------------
// Doing them, and not doing them
// ---------------------------------------------------------------------------

/** Today's cooking, if it is on the rota, not done yet, and this is the meal it is for. */
function cooking(sim: Sim): Chore | null {
  return sim.family.rota.find((c) => c.state === 'open' && sim.tick >= c.from - HOUR && sim.tick <= c.until + HOUR && defOf(sim, c)?.kind === 'cook') ?? null;
}

/** The cook has a meal on the table: that is the cooking done, whoever's turn it was. */
export function cooked(sim: Sim, cook: Character): void {
  if (!sim.life?.chores) return;
  const chore = cooking(sim);
  if (!chore) return;
  count(sim, cook);
  chore.state = 'done';
  chore.doneBy = cook.id;
  const whose = sim.characters[chore.who]!;
  sim.record('chore', cook, cook === whose ? `${cook.name} did the cooking.` : `${cook.name} did the cooking, though it was ${whose.name}'s turn.`, cook === whose ? {} : { person: whose.id });
}

/** Whoever has the cooking today, if they are to be asked first. */
export function cookToday(sim: Sim): number | null {
  return cooking(sim)?.who ?? null;
}

/** Something has been done. If it is what a chore on the rota asks for, that chore is settled, and it counts for whoever did it. */
export function choreDone(sim: Sim, c: Character, object: WorldObject, action: ActionDef): void {
  if (!sim.life?.chores || sim.family.rota.length === 0) return;
  // Theirs first; then anybody's that this does.
  const open = sim.family.rota.filter((chore) => chore.state === 'open' && sim.tick >= chore.from);
  const chore = open.find((o) => o.who === c.id && fitsDone(sim, o, object, action)) ?? open.find((o) => fitsDone(sim, o, object, action));
  if (!chore) return;
  const def = defOf(sim, chore)!;
  // The cleaning is more than one thing, while there is more that needs it.
  chore.left--;
  if (chore.left > 0 && places(sim, c, def).some((place) => place.object !== object)) return;
  count(sim, c);
  chore.state = 'done';
  chore.doneBy = c.id;
  const whose = sim.characters[chore.cover ?? chore.who]!;
  if (chore.who === c.id && chore.cover === null) {
    sim.record('chore', c, `${c.name} did ${def.name}.`, {});
    // A duty off their back.
    relieve(c, 1);
  } else if (whose === c) {
    // Too late to count, but before a parent had to.
    sim.record('chore', c, `${c.name} did ${def.name} after all.`, {});
  } else {
    sim.record('chore', c, `${c.name} did ${def.name}, though it was ${whose.name}'s turn.`, { person: whose.id });
  }
}

/** As `fits`, for what has just been finished: the thing is clean by now. */
function fitsDone(sim: Sim, chore: Chore, object: WorldObject, action: ActionDef): boolean {
  const def = defOf(sim, chore);
  if (!def) return false;
  if (def.kind === 'clean') return action === CLEAN;
  return fits(def, object, action);
}

function doing(sim: Sim, c: Character, def: ChoreDef): boolean {
  const task = c.task;
  if (!task || task.object === null) return false;
  const object = sim.world.objects[task.object]!;
  const action = sim.catalog.find(object.type.id, task.action);
  return action !== null && (def.kind === 'clean' ? action === CLEAN : fits(def, object, action));
}

/** Where a chore can be done just now, nearest first; empty if nowhere. */
function places(sim: Sim, c: Character, def: ChoreDef): { object: WorldObject; action: ActionDef }[] {
  const near = (o: WorldObject): number => Math.abs(o.level - c.level) * 40 + Math.hypot(o.x - c.x, o.y - c.y);
  const found: { object: WorldObject; action: ActionDef }[] = [];
  for (const object of sim.world.objects) {
    if (object.broken || object.hidden || blockedNow(sim, object) !== null) continue;
    if (def.kind === 'clean' && object.dirt >= WORTH_CLEANING) found.push({ object, action: CLEAN });
    if (def.kind === 'task' && object.type.id === def.type) {
      const action = sim.catalog.find(object.type.id, def.action!);
      if (action) found.push({ object, action });
    }
  }
  return found.sort((a, b) => (def.kind === 'clean' ? b.object.dirt - a.object.dirt : 0) || near(a.object) - near(b.object) || a.object.index - b.object.index);
}

/** A parent who sees them idle about it says so. The first time some argue, or say it is done; the second time they go. */
function nag(sim: Sim, parent: Character, c: Character, chore: Chore, def: ChoreDef): void {
  chore.nags++;
  chore.nagAt = sim.tick + 20 * MINUTE;
  say(sim, parent, short(parent, 'Request', 'chore', chore.nags > 1 ? 'irritated' : 'neutral'), c);
  if (chore.nags > 1) addStress(sim, parent, 2);
  if (chore.nags === 1 && plausibility(parent, c) >= 50 && lies(sim, c)) {
    say(sim, c, short(c, 'Inform', 'did-it'), parent);
    if (spots(sim, parent, c)) {
      caughtLying(sim, parent, c, def.name);
      return;
    }
    chore.claimed = true;
    chore.claimedTo = parent.id;
    sim.record('chore-claimed', c, `${c.name} told ${parent.name} that ${def.name} ${isAre(def)} done. ${parent.name} believed it.`, { person: parent.id });
    return;
  }
  if (chore.nags < NAGS) {
    if (c.attributes.willpower < 6) say(sim, c, short(c, 'Disagree', 'have-to', 'irritated'), parent);
    return;
  }
  // Told twice: off they go, unless the Voice has them at something.
  if (c.task?.commanded) return;
  const where = places(sim, c, def);
  if (where.length === 0) return;
  if (c.task) endTask(sim, c, false);
  for (const { object, action } of where) {
    if (startTask(sim, c, object, action, false, `${parent.name} said so`)) {
      sim.record('chore-told', c, `${parent.name} told ${c.name} to get on with ${def.name}.`, { person: parent.id });
      return;
    }
  }
}

function isAre(def: ChoreDef): string {
  return /s$/.test(def.name) ? 'are' : 'is';
}

/** Time is up and it is not done. */
function lapse(sim: Sim, chore: Chore, def: ChoreDef): void {
  const c = sim.characters[chore.who]!;
  // In the middle of it: a little longer.
  if (doing(sim, c, def)) {
    chore.until = sim.tick + 15 * MINUTE;
    return;
  }
  // Cooking that nobody saw to (there was no dinner), a chore of somebody ill or at work, and a cover that came to nothing are let go.
  if (def.kind === 'cook' || chore.cover !== null || c.sick || c.away) {
    chore.state = 'excused';
    return;
  }
  // Nothing in the house needed cleaning after all, or the machine is broken: nobody's fault.
  if (places(sim, c, def).length === 0) {
    chore.state = 'excused';
    return;
  }
  chore.state = 'skipped';
  sim.family.choresSkipped[c.id] = (sim.family.choresSkipped[c.id] ?? 0) + 1;
  sim.record('chore-skipped', c, `${c.name} left ${def.name} undone.`, {});
  const parents = sim.characters.filter((p) => p.stage === 'adult' && p !== c && about(p));
  const parent = parents.find((p) => p.id === chore.by) ?? parents[0];
  if (!parent) return;
  // Whoever was told it was done sees that it is not.
  const told = chore.claimedTo === null ? null : sim.characters[chore.claimedTo]!;
  if (chore.claimed) caughtLying(sim, told && !told.away ? told : parent, c, def.name);
  remember(parent.recall, { tick: sim.tick, what: 'skipped-chore', actor: c.id, target: parent.id, where: null, weight: -5, source: 'own', text: `${c.name} left ${def.name} undone.` }, parent.id);
  const relation = parent.relations[c.id];
  if (relation) relation.affinity = Math.max(-100, relation.affinity - 2);
  // And somebody has to do it.
  if (places(sim, parent, def).length > 0) {
    sim.family.rota.push({ id: chore.id, who: parent.id, by: parent.id, from: sim.tick, until: sim.tick + 90 * MINUTE, state: 'open', doneBy: null, nags: 0, nagAt: 0, claimed: false, claimedTo: null, cover: c.id, left: 1 });
  }
}

// ---------------------------------------------------------------------------
// The end of the week
// ---------------------------------------------------------------------------

/** What each can fairly be asked for out of everything that was done this week. */
export function fairShares(sim: Sim): { c: Character; done: number; fair: number }[] {
  const total = sim.characters.reduce((sum, c) => sum + choresDone(sim, c), 0);
  const weight = sim.characters.reduce((sum, c) => sum + SHARE[c.stage], 0);
  return sim.characters.map((c) => ({ c, done: choresDone(sim, c), fair: (total * SHARE[c.stage]) / weight }));
}

/** Sunday night: whoever did far more than their share of the week's chores minds, and minds most whoever did least of theirs. */
function reckon(sim: Sim): void {
  const shares = fairShares(sim);
  const total = shares.reduce((sum, s) => sum + s.done, 0);
  if (total < 6) return;
  const idle = [...shares].sort((a, b) => a.done - a.fair - (b.done - b.fair) || a.c.id - b.c.id)[0]!;
  // Nothing is held against, or by, whoever is out just now.
  if (idle.done - idle.fair > -2 || idle.c.away) return;
  for (const s of shares) {
    if (s.c === idle.c || s.c.away || s.done - s.fair < TOO_MUCH[s.c.stage]) continue;
    const text = `${s.c.name} did ${s.done} of the week's ${total} chores, and ${idle.c.name} ${idle.done}.`;
    sim.record('unfair', s.c, `${text} ${s.c.name} minds.`, { person: idle.c.id });
    addMoodlet(sim, s.c, { id: 'unfair', label: 'does more than their share', value: -6, hours: 48 });
    // A standing grievance (section 10): it is held against them until it is made up for.
    wronged(sim, s.c, idle.c, 'unfair', -22, text);
    const relation = s.c.relations[idle.c.id];
    if (relation) relation.affinity = Math.max(-100, relation.affinity - 3);
    if (about(s.c) && about(idle.c) && hearers(sim, s.c).includes(idle.c)) {
      say(sim, s.c, { act: 'Complain', kind: 'unfair', tone: 'irritated', content: { subject: thing('this'), verb: 'be', object: thing('unfair'), amount: 75 } }, idle.c);
    }
  }
}

// ---------------------------------------------------------------------------
// The minute
// ---------------------------------------------------------------------------

/** Once a game minute. */
export function updateChores(sim: Sim): void {
  const defs = sim.life?.chores;
  if (!defs || defs.length === 0) return;
  const family = sim.family;
  const date = sim.date;
  const day = Math.floor(sim.tick / TICKS_PER_DAY);
  // Handed out in the morning, by the first parent who is up; with none up by noon there is no rota that day.
  if (family.rotaDay !== day && date.hour >= 7 && date.hour < 12) {
    const parent = sim.characters.find((c) => c.stage === 'adult' && about(c) && !c.sick);
    if (parent) handOut(sim, parent);
  }
  if (family.rotaDay !== day && family.rota.length > 0 && date.hour >= 6 && date.hour < 7) family.rota = [];
  for (const chore of [...family.rota]) {
    if (chore.state !== 'open') continue;
    const def = defOf(sim, chore);
    if (!def) {
      chore.state = 'excused';
      continue;
    }
    // Dinner may be late: the cooking is not given up on until an hour after it was due.
    if (sim.tick > chore.until + (def.kind === 'cook' ? HOUR : 0)) {
      // Whoever is out for the evening answers for it when they are back.
      if (sim.characters[chore.who]!.away?.kind !== 'out') lapse(sim, chore, def);
      continue;
    }
    // Telling them: half an hour in, by a parent who can see them at something else.
    if (def.kind === 'cook' || chore.cover !== null || chore.claimed || sim.tick < chore.from + 30 * MINUTE || sim.tick < chore.nagAt || sim.tick % (5 * MINUTE) !== 0) continue;
    const c = sim.characters[chore.who]!;
    if (c.stage === 'adult' || !about(c) || c.outing !== null || c.fire !== null || doing(sim, c, def)) continue;
    // Not from the bath, and not at the table.
    const at = c.task?.object == null ? null : sim.world.objects[c.task.object]!;
    if (at && (sim.world.roomOf(at)?.bathroom || c.task!.action === 'eat-meal')) continue;
    const parent = witnesses(sim, c).find((p) => c.relations[p.id]?.role === 'parent' && !p.meltdown && p.fire === null && p.talk === null);
    if (parent) nag(sim, parent, c, chore, def);
  }
  // Once Sunday's dishes are done, or not.
  if (date.weekdayIndex === 6 && date.hour === 21 && date.minute === 30) reckon(sim);
  if (sim.tick % HOUR === 0) {
    // A new week, a clean slate.
    if (date.weekdayIndex === 0 && date.hour === 6) {
      family.choresGiven = {};
      family.choresDone = {};
      family.choresSkipped = {};
    }
  }
}
