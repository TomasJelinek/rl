import { energyState, hasQuirk, type Character, type Sighting } from '../agent/character.ts';
import { addShame, addStress, react, witnesses } from '../agent/feelings.ts';
import { addMoodlet } from '../agent/life.ts';
import { TICKS_PER_DAY, TICKS_PER_GAME_HOUR, TICKS_PER_GAME_MINUTE } from '../core/calendar.ts';
import { lowerFirst, the } from '../core/text.ts';
import type { Sim } from '../sim.ts';
import { speak } from '../talk/speech.ts';
import { itemName, learnPlace, pocketItem } from '../things/items.ts';
import type { WorldObject } from '../world/types.ts';
import { ACT_ON, SEEN, confidenceNow, findBelief, learn, type Belief, type BeliefSource } from './beliefs.ts';
import { remember } from './memory.ts';
import { addDesire, misled, sourceText, voiceRight, wronged } from './mind.ts';
import { objectRef, person, roomRef, thing, type Clause, type Thought } from './thought.ts';

/**
 * Deeds, secrets and getting to the bottom of them (docs/design.md section
 * 8.5). Whoever does something they would be blamed for holds a secret, unless
 * someone saw. Whoever finds the damage asks around, checks the answers
 * against what they know of who was where, and accuses whoever fits best,
 * rightly or wrongly.
 */
export type DeedKind = 'broke' | 'flooded' | 'ate' | 'took' | 'sneaked';

/** Something done that someone would be blamed for. The truth of it: what each person believes is in their own head. */
export interface Deed {
  id: number;
  tick: number;
  what: DeedKind;
  by: number;
  /** The thing broken, the tub that ran over, the store that was emptied. */
  object: number | null;
  /** What was eaten: "cake". */
  item?: string;
  /** The belonging that was taken (section 13.4), by its id; `some` when only some of it went: sweets, money. */
  thing?: number;
  some?: boolean;
  room: string | null;
  /** Nobody else saw it happen. */
  unseen: boolean;
  /** Who has been accused of it, and by whom. */
  accused: { by: number; whom: number; tick: number }[];
  /** Who has already named a price for their silence: nobody asks twice. */
  priced: number[];
  /** Whose silence has been paid for. */
  paid: number[];
  /** Who has come upon it already: the log says so once. */
  found: number[];
  /** The damage has been put right since: what is broken now is not this. */
  undone?: boolean;
}

/** Someone trying to find out who did it. */
export interface Case {
  deed: number;
  since: number;
  /** When they last saw the place as it should be: whoever did it did it after that. */
  from: number;
  asked: number[];
  /** Who said it was not them. */
  denied: number[];
  /** Whose denial they saw through. */
  spotted: number[];
  /** They have turned to the Voice over it once already (section 9.9). */
  appealed?: boolean;
}

/** A deed is of no more interest to anyone after this long. */
export const DEED_DAYS = 10;
/** A case not solved in this time is given up. */
const CASE_TICKS = TICKS_PER_DAY;
/** With nothing to go on, they ask around this long before settling on whoever fits best. */
const ASK_AROUND = 5 * TICKS_PER_GAME_HOUR;
/** What a discovered lie costs in Trust (section 8.5): sharply more than an honest mistake. */
export const LIE_TRUST = 15;
/** What being found out costs the culprit in Trust, lie or no lie. */
const DEED_TRUST = 5;
const MAX_SIGHTINGS = 12;
const SIGHT_EVERY = 20 * TICKS_PER_GAME_MINUTE;
/** How sure a belief has to be to count as knowing: they saw it, or the culprit said so. */
export const CERTAIN = 90;
/** How likely per minute someone walking past a fragile thing knocks it over, before clumsiness is counted. */
const BUMP_CHANCE = 0.004;

function roomIdOf(sim: Sim, c: Character): string | null {
  return sim.world.roomAtTile(c.level, Math.floor(c.x), Math.floor(c.y))?.id ?? null;
}

export function deedOf(sim: Sim, id: number): Deed | null {
  return sim.deeds.find((d) => d.id === id) ?? null;
}

function deedSubject(id: number): string {
  return `deed:${id}`;
}

/** The deed as a thought, with whoever is said to have done it: "Tom broke the vase". */
export function deedClause(sim: Sim, deed: Deed, who: number = deed.by): Clause {
  const subject = person(who);
  const object = deed.object === null ? null : sim.world.objects[deed.object]!;
  switch (deed.what) {
    case 'broke':
      return { subject, verb: 'break', object: object ? objectRef(object.type.id, object.index) : thing('something'), time: 'past' };
    case 'flooded':
      return { subject, verb: 'flood', object: deed.room ? roomRef(deed.room) : thing('the:house'), time: 'past' };
    case 'ate':
      return { subject, verb: 'eat', object: thing(`the:${deed.item ?? 'food'}`), time: 'past' };
    case 'took':
      return { subject, verb: 'take', object: deed.thing === undefined ? thing('something') : { kind: 'item', id: deed.thing }, time: 'past' };
    case 'sneaked':
      return { subject, verb: 'get-into', object: object ? objectRef(object.type.id, object.index) : thing('something'), time: 'past' };
  }
}

/** The deed in plain words for the log: "broke the vase", or "breaking the vase". */
export function deedText(sim: Sim, deed: Deed, ing = false): string {
  const object = deed.object === null ? null : sim.world.objects[deed.object]!;
  const room = deed.room ? sim.world.rooms.find((r) => r.id === deed.room) : undefined;
  switch (deed.what) {
    case 'broke':
      return `${ing ? 'breaking' : 'broke'} ${object ? the(object.type.name) : 'something'}`;
    case 'flooded':
      return `${ing ? 'flooding' : 'flooded'} ${room ? the(lowerFirst(room.name)) : 'the house'}`;
    case 'ate':
      return `${ing ? 'eating' : 'ate'} the last of the ${deed.item ?? 'food'}`;
    case 'took': {
      const item = deed.thing === undefined ? undefined : sim.items[deed.thing];
      const name = item ? itemName(sim, item) : 'something';
      if (!deed.some) return `${ing ? 'taking' : 'took'} ${name}`;
      return item && item.kind !== 'sweets' ? `${ing ? 'taking' : 'took'} money from ${name}` : `${ing ? 'taking' : 'took'} some of ${name}`;
    }
    case 'sneaked':
      return `${ing ? 'getting' : 'got'} into ${object ? the(object.type.name) : 'something'}`;
  }
}

/** What was found, and what they want to know: "found the vase broken, and wants to know who did it". */
function foundText(sim: Sim, deed: Deed): string {
  const object = deed.object === null ? null : sim.world.objects[deed.object]!;
  const room = deed.room ? sim.world.rooms.find((r) => r.id === deed.room) : undefined;
  if (deed.what === 'broke') return `found ${object ? the(object.type.name) : 'something'} broken, and wants to know who did it`;
  if (deed.what === 'flooded') return `found ${room ? the(lowerFirst(room.name)) : 'the house'} under water, and wants to know who did it`;
  if (deed.what === 'took') {
    const item = deed.thing === undefined ? undefined : sim.items[deed.thing];
    const name = item ? itemName(sim, item) : 'something';
    return deed.some ? `sees that someone has been at ${name}, and wants to know who` : `cannot find ${name} anywhere, and wants to know who took it`;
  }
  if (deed.what === 'sneaked') return `sees that someone has been at ${object ? the(object.type.name) : 'something'}, and wants to know who`;
  return `found the ${deed.item ?? 'food'} gone, and wants to know who ate it`;
}

/** When it was, if not today: what tells one flood from another. "yesterday", "the-other-day". */
export function deedWhen(sim: Sim, deed: Deed): string[] {
  // By the calendar: the game's first tick is six in the morning, and "yesterday" ends at midnight.
  const day = (tick: number): number => Math.floor((tick + 6 * TICKS_PER_GAME_HOUR) / TICKS_PER_DAY);
  const days = day(sim.tick) - day(deed.tick);
  if (days <= 0) return [];
  return [days === 1 ? 'yesterday' : days <= 4 ? 'the-other-day' : 'last-week'];
}

/** The deed as an accusation or a question, with the day it was done if that was not today. */
export function deedCharge(sim: Sim, deed: Deed, who: number): Clause {
  const clause = deedClause(sim, deed, who);
  const when = deedWhen(sim, deed);
  return when.length > 0 ? { ...clause, how: when } : clause;
}

/** A thing has been mended, or the water mopped up: nobody comes upon the damage any more. */
export function mended(sim: Sim, object: WorldObject): void {
  for (const deed of sim.deeds) if (deed.what === 'broke' && deed.object === object.index) deed.undone = true;
}

/** Whether someone would hold a deed against whoever did it: the grown-ups for damage, anyone for what was theirs or what they were looking forward to. */
export function minds(sim: Sim, c: Character, deed: Deed): boolean {
  if (c.id === deed.by) return false;
  if (deed.what === 'ate') return deed.item !== undefined && c.likes.includes(deed.item);
  if (deed.what === 'took') {
    // Whose it was; and the grown-ups for what is the household's, or a child's.
    const item = deed.thing === undefined ? undefined : sim.items[deed.thing];
    if (!item) return false;
    return item.owner === c.id || (c.stage === 'adult' && (item.owner === null || sim.characters[item.owner]?.stage !== 'adult'));
  }
  if (c.stage === 'adult') return true;
  const object = deed.object === null ? null : sim.world.objects[deed.object]!;
  return object !== null && (sim.world.roomOf(object)?.owners.includes(c.name) ?? false);
}

export function culpritBelief(c: Character, deed: Deed): Belief | undefined {
  return findBelief(c.beliefs, deedSubject(deed.id), 'by');
}

/** Who this person holds to have done it, if they are sure enough to act on it. */
export function thinksDid(c: Character, deed: Deed, tick: number): number | null {
  const belief = culpritBelief(c, deed);
  if (!belief || confidenceNow(belief, tick) < ACT_ON) return null;
  return Number(belief.object);
}

/** Whether nobody who would mind knows who did it. */
export function isSecret(sim: Sim, deed: Deed): boolean {
  if (sim.tick - deed.tick > DEED_DAYS * TICKS_PER_DAY) return false;
  return !sim.characters.some((c) => minds(sim, c, deed) && thinksDid(c, deed, sim.tick) === deed.by);
}

/** What someone has done and so far got away with. The player sees every secret (section 8.5). */
export function secretsOf(sim: Sim, c: Character): Deed[] {
  return sim.deeds.filter((d) => d.by === c.id && isSecret(sim, d));
}

/** The secrets of others that this person is in on. */
export function secretsKnown(sim: Sim, c: Character): Deed[] {
  return sim.deeds.filter((d) => d.by !== c.id && isSecret(sim, d) && thinksDid(c, d, sim.tick) === d.by);
}

// ---------------------------------------------------------------------------
// Doing it, and being seen
// ---------------------------------------------------------------------------

/**
 * Someone has done it. They know; so does whoever saw. A grown-up who saw
 * says so there and then; seen by nobody, it is a secret.
 */
export function commit(sim: Sim, c: Character, what: DeedKind, object: WorldObject | null, item?: string, logged = true, taken?: { thing: number; some: boolean }): Deed {
  const seenBy = witnesses(sim, c);
  const deed: Deed = { id: sim.deedCount++, tick: sim.tick, what, by: c.id, object: object ? object.index : null, room: roomIdOf(sim, c), unseen: seenBy.length === 0, accused: [], priced: [], paid: [], found: [] };
  if (item !== undefined) deed.item = item;
  if (taken) {
    deed.thing = taken.thing;
    if (taken.some) deed.some = true;
  }
  sim.deeds.push(deed);
  // Old deeds are forgotten, and what anyone believed about them with them.
  const cutoff = sim.tick - DEED_DAYS * TICKS_PER_DAY;
  if (sim.deeds.some((d) => d.tick < cutoff)) {
    const gone = sim.deeds.filter((d) => d.tick < cutoff).map((d) => deedSubject(d.id));
    sim.deeds.splice(0, sim.deeds.length, ...sim.deeds.filter((d) => d.tick >= cutoff));
    for (const other of sim.characters) other.beliefs = other.beliefs.filter((b) => !gone.includes(b.subject));
  }

  const clause = deedClause(sim, deed);
  const text = `${c.name} ${deedText(sim, deed)}.`;
  learn(c.beliefs, { subject: deedSubject(deed.id), relation: 'by', object: String(c.id), confidence: 100, source: SEEN, tick: sim.tick }, sim.tick);
  remember(c.recall, { tick: sim.tick, what, actor: c.id, target: null, where: deed.room, weight: -25, source: 'own', clause, text, deed: deed.id }, c.id);
  if (seenBy.length > 0) addShame(c, 8);
  if (logged) {
    sim.record(what === 'broke' ? 'broke' : 'deed', c, `${text} ${seenBy.length === 0 ? 'Nobody saw.' : `${seenBy.map((o) => o.name).join(' and ')} saw it.`}`, {
      ...(object ? { object: object.index } : {}),
      thought: { act: 'Inform', content: clause },
    });
  }

  let scolded = false;
  for (const other of seenBy) {
    const cares = minds(sim, other, deed);
    learn(other.beliefs, { subject: deedSubject(deed.id), relation: 'by', object: String(c.id), confidence: 100, source: SEEN, tick: sim.tick }, sim.tick);
    remember(other.recall, { tick: sim.tick, what, actor: c.id, target: null, where: deed.room, weight: cares ? -24 : -10, source: 'witnessed', clause, text, deed: deed.id, light: !cares }, other.id);
    // One telling-off is enough.
    if (cares && !scolded && !other.meltdown && !c.meltdown) {
      scolded = true;
      tellOff(sim, other, c, deed, false);
      if (sim.lang && other.talk === null) speak(sim, other, [{ act: 'Accuse', tone: 'angry', content: clause }], { to: c });
    }
  }
  return deed;
}

/**
 * Something that makes them look a fool, and is nobody's loss but their own:
 * the dinner burnt, an accident, asleep on the floor. They remember it, and so
 * does whoever was looking: it is what jokes are made of (section 8.6).
 */
export function embarrass(sim: Sim, c: Character, what: string, clause: Clause, text: string, weight: number): void {
  const where = roomIdOf(sim, c);
  remember(c.recall, { tick: sim.tick, what, actor: c.id, target: null, where, weight, source: 'own', clause, text }, c.id);
  for (const other of witnesses(sim, c)) {
    remember(other.recall, { tick: sim.tick, what, actor: c.id, target: null, where, weight: -10, source: 'witnessed', clause, text, light: true }, other.id);
  }
}

/** Found out, and told so: the shame of it, and a little less Trust. A lie on top costs far more. */
export function tellOff(sim: Sim, by: Character, culprit: Character, deed: Deed, lied: boolean): void {
  addShame(culprit, 12);
  addStress(sim, culprit, 8);
  addMoodlet(sim, culprit, { id: 'told-off', label: `was told off by ${by.name}`, value: -5, hours: 3 });
  react(sim, culprit, '😳', 2);
  const relation = by.relations[culprit.id];
  if (relation) relation.trust = Math.max(0, relation.trust - DEED_TRUST);
  if (lied) caughtLying(sim, by, culprit, deedText(sim, deed, true));
  sim.record('told-off', culprit, `${by.name} told ${culprit.name} off for ${deedText(sim, deed, true)}.`, { person: by.id, thought: { act: 'Accuse', content: deedClause(sim, deed) } });
  // Taking what is not theirs, or going where they may not: a parent takes the screens away (section 6.3).
  if ((deed.what === 'took' || deed.what === 'sneaked') && by.stage === 'adult' && culprit.stage !== 'adult') punish(sim, by, culprit);
  if (deed.what === 'took' && deed.thing !== undefined && !deed.some) giveBack(sim, by, culprit, deed);
}

/** A thing taken is back where it belongs: the taking is undone, and nobody asks after it any more. */
export function putRight(sim: Sim, thing: number): void {
  for (const deed of sim.deeds) {
    if (deed.what !== 'took' || deed.thing !== thing || deed.some || deed.undone) continue;
    deed.undone = true;
    for (const c of sim.characters) c.cases = c.cases.filter((k) => k.deed !== deed.id);
  }
}

/** Someone who would mind sees that the liquor has gone down, or that the shed has been got into. */
export function noticeSneaked(sim: Sim, c: Character, object: number): void {
  for (let i = sim.deeds.length - 1; i >= 0; i--) {
    const deed = sim.deeds[i]!;
    if (deed.what !== 'sneaked' || deed.object !== object || sim.tick - deed.tick > 2 * TICKS_PER_DAY) continue;
    notice(sim, c, deed);
    return;
  }
}

/** What was taken and is still in their pocket does not stay there once it has come out (section 13.4). */
function giveBack(sim: Sim, by: Character, culprit: Character, deed: Deed): void {
  const item = sim.items[deed.thing!];
  if (!item || !(item.place.at === 'pocket' && item.place.who === culprit.id)) return;
  const owner = item.owner === null ? null : sim.characters[item.owner]!;
  if (owner === null || owner === by) {
    // Handed over on the spot: and with it whatever else of theirs was taken along.
    const loot = [item, ...sim.items.filter((i) => i !== item && i.owner === by.id && i.place.at === 'pocket' && i.place.who === culprit.id && sim.deeds.some((d) => d.what === 'took' && d.thing === i.id && d.by === culprit.id && !d.some && !d.undone))];
    for (const one of loot) {
      pocketItem(sim, by, one);
      learnPlace(sim, culprit, one, one.place, SEEN);
      putRight(sim, one.id);
    }
    sim.record('returned', culprit, `${culprit.name} had to give ${loot.map((one) => itemName(sim, one)).join(' and ')} back to ${by.name}.`, { person: by.id });
  } else if (culprit.quest === null && owner !== culprit) {
    // Sent to take it back to whose it is.
    culprit.quest = { kind: 'give', item: item.id, to: owner.id, why: 'back', until: sim.tick + 3 * TICKS_PER_GAME_HOUR };
  }
}

/** How long the screens stay off after a punishment. */
export const PUNISHED_TICKS = 2 * TICKS_PER_DAY;

/** "No screens for two days!" (section 6.3). A second punishment while one runs only starts the two days again. */
export function punish(sim: Sim, by: Character, culprit: Character): void {
  // One night's mischief is punished once, however many things come out of it.
  if (culprit.forbidden?.punished && culprit.forbidden.until - sim.tick > PUNISHED_TICKS - TICKS_PER_DAY) return;
  culprit.forbidden = { group: 'screen', until: sim.tick + PUNISHED_TICKS, punished: true };
  addMoodlet(sim, culprit, { id: 'punished', label: 'no screens for two days', value: -6, hours: 12 });
  sim.record('punished', culprit, `${by.name} took the screens away from ${culprit.name} for two days.`, { person: by.id });
  if (sim.lang && by.talk === null) speak(sim, by, [{ act: 'Refuse', kind: 'punish', tone: 'angry', content: { subject: person(culprit.id), verb: 'play', mode: 'is-not' } }], { to: culprit });
}

/**
 * A lie has come out (section 8.5): Trust drops sharply, it is an open wrong,
 * and the one lied to will tell of it.
 */
export function caughtLying(sim: Sim, victim: Character, liar: Character, about: string): void {
  const relation = victim.relations[liar.id];
  if (relation) relation.trust = Math.max(0, relation.trust - LIE_TRUST);
  const text = `${victim.name} found out that ${liar.name} lied about ${about}.`;
  wronged(sim, victim, liar, 'lied', -30, text);
  sim.record('lie', liar, text, { person: victim.id, thought: { act: 'Accuse', content: { subject: person(liar.id), verb: 'lie-to', object: person(victim.id), time: 'past' } } });
}

/** Whether someone asked a question whose honest answer would cost them answers with a lie: the unkind and the pranksters more readily. */
export function lies(sim: Sim, c: Character): boolean {
  let chance = 0.25 + (50 - c.personality.kindness) / 100;
  if (hasQuirk(c, 'prankster')) chance += 0.25;
  if (c.stage !== 'adult') chance += 0.1;
  return sim.rng.next() < Math.max(0.05, Math.min(0.9, chance));
}

/** How far a lie is taken at its word: by Trust in the liar, their Charisma, and how clever the lie is. */
export function plausibility(listener: Character, liar: Character): number {
  const trust = listener.relations[liar.id]?.trust ?? 50;
  return Math.min(CERTAIN - 5, trust * (0.6 + liar.attributes.intelligence * 0.03 + liar.attributes.charisma * 0.02));
}

/** Whether a listener sees through a lie outright: the perceptive do, and a clever liar is harder to catch. */
export function spots(sim: Sim, listener: Character, liar: Character): boolean {
  const chance = 0.05 + listener.attributes.perception * 0.05 - liar.attributes.intelligence * 0.03;
  return sim.rng.next() < Math.max(0.03, Math.min(0.6, chance));
}

// ---------------------------------------------------------------------------
// Who was where
// ---------------------------------------------------------------------------

/** One person sees another: where, and when. Kept as a short list, for alibis. */
export function sight(sim: Sim, c: Character, other: Character): void {
  const room = roomIdOf(sim, other);
  if (!room) return;
  const list = (c.seenAt[other.id] ??= []);
  const last = list[list.length - 1];
  if (last && last.room === room && last.by === undefined && sim.tick - last.tick < SIGHT_EVERY) return;
  list.push({ tick: sim.tick, room });
  if (list.length > MAX_SIGHTINGS) list.shift();
}

/** Someone says where they saw a third person: it counts, as far as the teller is trusted. */
export function hearSighting(c: Character, about: number, sighting: Sighting, by: number): void {
  const list = (c.seenAt[about] ??= []);
  list.push({ ...sighting, by });
  list.sort((a, b) => a.tick - b.tick);
  if (list.length > MAX_SIGHTINGS) list.shift();
}

/** The sighting that puts a suspect at the scene in the time it must have happened, if this person has one. */
export function placedAt(c: Character, suspect: number, deed: Deed, from: number, to: number): Sighting | null {
  if (!deed.room) return null;
  for (const sighting of c.seenAt[suspect] ?? []) {
    if (sighting.room === deed.room && sighting.tick >= from - SIGHT_EVERY && sighting.tick <= to) return sighting;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Finding it, and finding out
// ---------------------------------------------------------------------------

export function caseOf(c: Character, deed: Deed): Case | null {
  return c.cases.find((k) => k.deed === deed.id) ?? null;
}

function openCase(sim: Sim, c: Character, deed: Deed, found: boolean): Case {
  const left = deed.room ? c.leftRoom[deed.room] : undefined;
  const k: Case = { deed: deed.id, since: sim.tick, from: Math.max(left ?? 0, sim.tick - TICKS_PER_DAY), asked: [], denied: [], spotted: [] };
  c.cases.push(k);
  if (found && !deed.found.includes(c.id)) {
    deed.found.push(c.id);
    sim.record('case', c, `${c.name} ${foundText(sim, deed)}.`, {
      ...(deed.object !== null ? { object: deed.object } : {}),
      thought: { act: 'Ask', kind: 'who', content: deedClause(sim, deed) },
    });
    if (sim.lang && c.talk === null) speak(sim, c, [whoAsks(sim, deed, 'irritated')]);
  }
  return k;
}

/** "Who broke the vase?" */
export function whoAsks(sim: Sim, deed: Deed, tone: Thought['tone'] = 'neutral'): Thought {
  return { act: 'Ask', kind: 'who', ...(tone ? { tone } : {}), content: { ...deedCharge(sim, deed, deed.by), subject: thing('who') } };
}

/** Coming upon the damage: whoever minds, and has no idea who did it, sets out to learn. */
function notice(sim: Sim, c: Character, deed: Deed): void {
  if (deed.by === c.id || !minds(sim, c, deed) || caseOf(c, deed) || c.meltdown) return;
  if (thinksDid(c, deed, sim.tick) !== null) return;
  openCase(sim, c, deed, true);
}

/** They see that a thing is broken. */
export function noticeBroken(sim: Sim, c: Character, object: WorldObject): void {
  for (let i = sim.deeds.length - 1; i >= 0; i--) {
    const deed = sim.deeds[i]!;
    if (deed.what !== 'broke' || deed.object !== object.index) continue;
    // Mended since, and broken again: that is wear, and nobody's doing.
    if (!deed.undone) notice(sim, c, deed);
    return;
  }
}

/** They have looked everywhere for a thing of theirs, or see that some of it is gone: if somebody took it, they want to know who. */
export function noticeTaken(sim: Sim, c: Character, thing: number): boolean {
  for (let i = sim.deeds.length - 1; i >= 0; i--) {
    const deed = sim.deeds[i]!;
    if (deed.what !== 'took' || deed.thing !== thing || deed.undone) continue;
    notice(sim, c, deed);
    return caseOf(c, deed) !== null;
  }
  return false;
}

/** They look for what they knew was there, and it is gone. */
export function noticeMissing(sim: Sim, c: Character, source: WorldObject, item: string): void {
  for (let i = sim.deeds.length - 1; i >= 0; i--) {
    const deed = sim.deeds[i]!;
    if (deed.what !== 'ate' || deed.object !== source.index || deed.item !== item || sim.tick - deed.tick > TICKS_PER_DAY) continue;
    notice(sim, c, deed);
    return;
  }
}

/** Once a game minute: what there is to see in the room they are in. A flood is hard to miss. */
export function lookAround(sim: Sim, c: Character, room: string): void {
  for (const deed of sim.deeds) {
    if (deed.what !== 'flooded' || deed.room !== room || sim.tick - deed.tick > 6 * TICKS_PER_GAME_HOUR) continue;
    notice(sim, c, deed);
  }
}

/**
 * How well a suspect fits (section 8.5): what the investigator was told and
 * by whom, whether the suspect was seen there, what they have done before,
 * how their denial went down, and how the two of them stand.
 */
export function suspicion(sim: Sim, c: Character, deed: Deed, suspect: Character): number {
  let score = 0;
  const belief = culpritBelief(c, deed);
  if (belief) {
    const sure = confidenceNow(belief, sim.tick);
    if (sure >= ACT_ON) score += Number(belief.object) === suspect.id ? sure : -sure * 0.5;
  }
  const k = caseOf(c, deed);
  const from = k ? k.from : deed.tick - TICKS_PER_GAME_HOUR;
  const to = k ? k.since : sim.tick;
  const there = placedAt(c, suspect.id, deed, from, to);
  if (there) score += there.by === undefined ? 22 : 14;
  else if ((c.seenAt[suspect.id] ?? []).some((s) => s.tick >= from && s.tick <= to)) score -= 8;
  // Whoever has done such things before is thought of first.
  const record = c.recall.memories.filter((m) => m.deed !== undefined && m.deed !== deed.id && m.actor === suspect.id).length;
  score += Math.min(12, record * 6);
  if (suspect.stage === 'child') score += 8;
  else if (suspect.stage === 'teen') score += 5;
  if (hasQuirk(suspect, 'prankster') || hasQuirk(suspect, 'daredevil')) score += 4;
  score -= Math.max(-10, Math.min(6, (c.relations[suspect.id]?.affinity ?? 0) / 10));
  if (k?.spotted.includes(suspect.id)) score += 35;
  else if (k?.denied.includes(suspect.id)) score -= (c.relations[suspect.id]?.trust ?? 50) / 10;
  return score;
}

/** Everyone else, best fit first. */
export function suspects(sim: Sim, c: Character, deed: Deed): { who: Character; score: number }[] {
  return sim.characters
    .filter((o) => o !== c)
    .map((who) => ({ who, score: suspicion(sim, c, deed, who) }))
    .sort((a, b) => b.score - a.score || a.who.id - b.who.id);
}

/**
 * Whom the investigator is ready to accuse, if anyone yet. With something
 * solid they do not wait; with nothing solid they ask everyone first, and
 * then settle on whoever fits best.
 */
export function verdict(sim: Sim, c: Character, k: Case): Character | null {
  const deed = deedOf(sim, k.deed);
  if (!deed) return null;
  // Nobody is accused of the same thing twice by the same person.
  const best = suspects(sim, c, deed).filter((s) => !deed.accused.some((a) => a.by === c.id && a.whom === s.who.id))[0];
  if (!best) return null;
  if (best.score >= 55) return best.who;
  const askedAll = sim.characters.every((o) => o === c || k.asked.includes(o.id));
  if ((askedAll || sim.tick - k.since >= ASK_AROUND) && best.score > 0) return best.who;
  return null;
}

/**
 * Someone comes to believe who did it: they saw, they were told, the culprit
 * owned up. Being certain at last shows up whoever said otherwise.
 */
export function learnCulprit(sim: Sim, c: Character, deed: Deed, who: number, source: BeliefSource, confidence: number): boolean {
  // The Voice named the right one, and now they know it for themselves.
  if (confidence >= CERTAIN && source.kind !== 'voice') voiceRight(c, culpritBelief(c, deed), String(who));
  const result = learn(c.beliefs, { subject: deedSubject(deed.id), relation: 'by', object: String(who), confidence, source, tick: sim.tick }, sim.tick);
  const believed = Number(result.belief.object) === who;
  if (!believed) return false;
  const k = caseOf(c, deed);
  // Whoever told them has said what they know: no need to ask them as well.
  if (k && source.kind === 'told' && !k.asked.includes(source.by)) k.asked.push(source.by);
  if (confidence >= CERTAIN) {
    const culprit = sim.characters[who];
    const old = result.disproved;
    let caught = false;
    // Whoever pointed at someone else was wrong, or lying; and the Voice is not above that either (section 9.4).
    if (old && culprit && (old.source.kind === 'told' || old.source.kind === 'voice')) {
      const teller = old.source.kind === 'told' ? sim.characters[old.source.by] : undefined;
      if (teller === culprit) {
        caughtLying(sim, c, culprit, deedText(sim, deed, true));
        caught = true;
      } else {
        const text = `${c.name} found out that it was ${culprit.name} who ${deedText(sim, deed)}.`;
        misled(sim, c, old, text, deedClause(sim, deed, who));
        sim.record('found-out', c, text + sourceText(sim, old.source), { person: who });
      }
    }
    // "It was not me", they said.
    if (!caught && culprit && k?.denied.includes(who) && !k.spotted.includes(who)) caughtLying(sim, c, culprit, deedText(sim, deed, true));
    // And whoever they accused in the meantime is owed something.
    for (const wrong of deed.accused) {
      if (wrong.by !== c.id || wrong.whom === who) continue;
      const innocent = sim.characters[wrong.whom];
      if (!innocent) continue;
      addMoodlet(sim, c, { id: `guilt-${innocent.id}`, label: `accused ${innocent.name} wrongly`, value: -5, hours: 6 });
      addDesire(sim, c, { kind: 'make-up', label: `make it up with ${innocent.name}`, person: innocent.id, need: 1, done: 0, until: sim.tick + 3 * TICKS_PER_DAY });
    }
    if (k) c.cases = c.cases.filter((other) => other !== k);
  } else if (!k && source.kind !== 'guess' && minds(sim, c, deed) && who !== c.id) {
    // Hearsay about something they knew nothing of: now they want to know.
    openCase(sim, c, deed, false);
  }
  return true;
}

/** Once a game hour: a case nobody could solve is given up. */
export function updateCases(sim: Sim, c: Character): void {
  if (c.cases.length === 0) return;
  for (const k of [...c.cases]) {
    const deed = deedOf(sim, k.deed);
    if (deed && sim.tick - k.since < CASE_TICKS) continue;
    c.cases = c.cases.filter((other) => other !== k);
    if (deed && !deed.accused.some((a) => a.by === c.id)) sim.record('unsolved', c, `${c.name} never found out who ${deedText(sim, deed)}.`, {});
  }
}

// ---------------------------------------------------------------------------
// Fragile things
// ---------------------------------------------------------------------------

/** How clumsy someone is on their feet just now: the small, the wound up and the overexcited most of all. */
function clumsiness(c: Character): number {
  let factor = 1;
  if (c.stage === 'child') factor *= 2;
  if (energyState(c) === 'hyper') factor *= 2.5;
  if (hasQuirk(c, 'daredevil')) factor *= 1.5;
  if (c.stress >= 60) factor *= 2;
  if (c.attributes.agility <= 4) factor *= 1.5;
  if (c.meltdown) factor *= 3;
  return factor;
}

/** Once a game minute: walking past something fragile, they may knock it over. */
export function maybeBump(sim: Sim, c: Character): void {
  if (c.activity !== 'walking' || sim.fragile.length === 0) return;
  for (const index of sim.fragile) {
    const object = sim.world.objects[index]!;
    if (object.broken || object.level !== c.level) continue;
    if (Math.hypot(object.x + object.w / 2 - c.x, object.y + object.h / 2 - c.y) > 1.6) continue;
    if (sim.rng.next() >= BUMP_CHANCE * clumsiness(c)) continue;
    object.broken = true;
    react(sim, c, '😱', 2);
    addMoodlet(sim, c, { id: 'broke', label: `knocked over ${the(object.type.name)}`, value: -4, hours: 2 });
    commit(sim, c, 'broke', object);
    return;
  }
}
