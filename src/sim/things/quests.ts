import { DOZE } from '../agent/actions.ts';
import { hasQuirk, tileOf, type Character } from '../agent/character.ts';
import { addShame, addStress, react, witnesses } from '../agent/feelings.ts';
import { addMoodlet, endTask, startTask } from '../agent/life.ts';
import { clampNeed } from '../agent/needs.ts';
import { QUIET, passOf, startWalk, stopWalking } from '../agent/walk.ts';
import { START_MINUTE_OF_DAY, TICKS_PER_DAY, TICKS_PER_GAME_HOUR, TICKS_PER_GAME_MINUTE } from '../core/calendar.ts';
import { the } from '../core/text.ts';
import { findBelief } from '../mind/beliefs.ts';
import { remember } from '../mind/memory.ts';
import { findPath } from '../path/astar.ts';
import { VOICE_CAUGHT } from '../mind/mind.ts';
import { commit, learnCulprit, lies, noticeSneaked, noticeTaken, putRight, tellOff, type Deed } from '../mind/secrets.ts';
import { objectRef, person, type Ref, type Thought } from '../mind/thought.ts';
import type { Sim } from '../sim.ts';
import { I, affinity, short, trustIn } from '../talk/moves.ts';
import { speak } from '../talk/speech.ts';
import { lostAppeal } from '../voice/voice.ts';
import { sameTile, type Door, type TilePos, type WorldObject } from '../world/types.ts';
import {
  POCKETS,
  carried,
  holdsKey,
  itemName,
  itemSubject,
  itemsOnFloor,
  learnPlace,
  mayOpen,
  mayTake,
  moveItem,
  placeKey,
  pocketItem,
  placeText,
  samePlace,
  seeItems,
  thinksAt,
  thinksGone,
  tilesOf,
  type Item,
  type Place,
} from './items.ts';

/**
 * What people do about things (docs/design.md sections 6.1 to 6.3, 10.2 and
 * 13.4): look for what they need, ask who has seen it, search the house;
 * lock up at night; get back in when locked out; and get at what they are
 * not allowed, key first. A quest is a small plan that is not done at one
 * object, so it runs beside the tasks: whenever there is nothing in hand.
 */
export type Quest = { until: number } & (
  | { kind: 'round'; lock: boolean; doors: number[] }
  | {
      kind: 'find';
      item: number;
      /** Places already looked in, and people already asked. */
      tried: string[];
      asked: number[];
      /** The stores still to go through, once asking has led nowhere; null before the search starts. */
      search: number[] | null;
      /** What they wanted it for: to be taken up again once they have it. */
      then: { object: number; action: string } | null;
      /** Told by the Voice to take it: then a sleeper's pocket is no obstacle. */
      ordered: boolean;
    }
  | { kind: 'get-in'; stage: 'key' | 'ring' | 'climb' | 'bench'; rings: number; next: number }
  | { kind: 'let-in'; door: number; who: number; opened: boolean }
  | { kind: 'give'; item: number; to: number; why: 'voice' | 'found' | 'back' }
  | { kind: 'put'; item: number; object: number }
  | { kind: 'raid'; target: number; key: number; stage: 'key' | 'there' | 'back'; home: Place; also: number[] }
  | { kind: 'pilfer'; item: number }
);

const MINUTE = TICKS_PER_GAME_MINUTE;
const HOUR = TICKS_PER_GAME_HOUR;
/** How long a look into a cupboard takes someone of middling Perception. */
const LOOK_MINUTES = 3;
/** How many stores they go through before giving up for the day. */
const MAX_SEARCH = 8;
/** The house is locked for the night from this hour, and open again from that. */
export const LOCK_UP_HOUR = 22;
export const UNLOCK_HOUR = 6;
/** How long someone locked out waits between rings, and how often they ring. */
const RING_EVERY = 6 * MINUTE;
const RINGS = 3;
/** Nobody gets at the same forbidden thing again for this long. */
const RAID_AGAIN = 3 * TICKS_PER_DAY;

export function hourOf(tick: number): number {
  return ((START_MINUTE_OF_DAY + tick / MINUTE) / 60) % 24;
}

/** Off the lot at work or school: not here to see, hear, lock up or be robbed. */
function gone(c: Character): boolean {
  return c.away !== null;
}

function awake(c: Character): boolean {
  return !c.pose.asleep;
}

function outdoors(sim: Sim, c: Character): boolean {
  if (gone(c)) return true;
  const at = tileOf(c);
  return sim.world.roomAtTile(at.level, at.x, at.y)?.outdoor === true;
}

function say(sim: Sim, c: Character, thoughts: Thought[], to: Character | null = null, gesture?: string): void {
  if (sim.lang && awake(c)) speak(sim, c, thoughts, { ...(to ? { to } : {}), ...(gesture ? { gesture } : {}) });
}

/** A thing as the Chronicle names it beside whoever is doing something with it: "her purse", not "Hana's purse". */
function named(sim: Sim, c: Character, item: Item): string {
  return item.owner === c.id ? `${c.sex === 'f' ? 'her' : 'his'} ${item.noun}` : itemName(sim, item);
}

function itemRef(item: Item): Ref {
  return { kind: 'item', id: item.id };
}

/** The doors between the house and the garden: those with a lock, an outdoor side and an ordinary room behind. */
export function houseDoors(sim: Sim): Door[] {
  return sim.world.doors.filter((door) => {
    if (door.lock === null) return false;
    const a = sim.world.roomAtTile(door.a.level, door.a.x, door.a.y);
    const b = sim.world.roomAtTile(door.b.level, door.b.x, door.b.y);
    if (!a || !b || a.outdoor === b.outdoor) return false;
    return (a.outdoor ? b : a).access !== 'forbidden-to-some';
  });
}

function sides(sim: Sim, door: Door): { inside: TilePos; outside: TilePos } {
  const a = sim.world.roomAtTile(door.a.level, door.a.x, door.a.y);
  return a?.outdoor ? { inside: door.b, outside: door.a } : { inside: door.a, outside: door.b };
}

export function houseLocked(sim: Sim): boolean {
  const doors = houseDoors(sim);
  return doors.length > 0 && doors.every((d) => d.state === 'locked');
}

function isAt(c: Character, tiles: readonly TilePos[]): boolean {
  const here = tileOf(c);
  return tiles.some((t) => sameTile(t, here));
}

/** Sets them walking to one of the tiles. False if there is no way. */
function walkTo(sim: Sim, c: Character, tiles: readonly TilePos[]): boolean {
  if (tiles.length === 0) return false;
  return startWalk(sim.world, c, [...tiles], null, QUIET);
}

function done(c: Character): false {
  c.quest = null;
  return false;
}

/** Whether a quest can be given to them now: awake, in their right mind, and not already on one. */
function free(c: Character): boolean {
  return awake(c) && !c.meltdown && c.quest === null;
}

// ---------------------------------------------------------------------------
// Taking and handing over
// ---------------------------------------------------------------------------

/** Puts a thing in their pocket. If the pockets are full, the least of what they carry is put down where they stand. */
function pocket(sim: Sim, c: Character, item: Item): void {
  pocketItem(sim, c, item);
}

/** The deed of having taken this thing, if it has not been put right. */
function takenBy(sim: Sim, item: Item, by?: number): Deed | null {
  for (let i = sim.deeds.length - 1; i >= 0; i--) {
    const deed = sim.deeds[i]!;
    if (deed.what === 'took' && deed.thing === item.id && !deed.undone && (by === undefined || deed.by === by)) return deed;
  }
  return null;
}

/** A thing is back with its owner, or where it belongs: what was done is undone. */
function restored(sim: Sim, item: Item): void {
  putRight(sim, item.id);
}

/**
 * Takes a thing from where it is. Taking what is someone else's is a deed
 * (section 13.4): unseen, a secret; seen by whoever minds, a telling-off.
 */
function take(sim: Sim, c: Character, item: Item): void {
  const from = item.place;
  const store = from.at === 'object' ? sim.world.objects[from.index]! : null;
  pocket(sim, c, item);
  for (const other of witnesses(sim, c)) learnPlace(sim, other, item, item.place, { kind: 'seen' });
  if (item.owner === c.id || mayTake(c, item)) {
    restored(sim, item);
    sim.record('took', c, `${c.name} took ${named(sim, c, item)} from ${placeText(sim, from).replace(/^(in|under|on) /, '')}.`, store ? { object: store.index } : {});
    return;
  }
  commit(sim, c, 'took', store, undefined, true, { thing: item.id, some: false });
}

/** One hands a thing to the other. Both know where it is now. */
function handOver(sim: Sim, from: Character, to: Character, item: Item): void {
  pocket(sim, to, item);
  learnPlace(sim, from, item, item.place, { kind: 'seen' });
  for (const other of witnesses(sim, from)) learnPlace(sim, other, item, item.place, { kind: 'seen' });
  if (item.owner === to.id) restored(sim, item);
}

/**
 * Someone asks another for a thing that the other carries, or where it is.
 * Returns whether they now have it, were refused it to their face, or are none the wiser.
 */
function askFor(sim: Sim, c: Character, other: Character, item: Item): 'got' | 'refused' | 'no' {
  const has = item.place.at === 'pocket' && item.place.who === other.id;
  say(sim, c, [{ act: 'Ask', kind: 'where-item', content: { subject: I(c), verb: 'find', object: itemRef(item), mode: 'cannot' } }], other);
  if (!awake(other) || other.meltdown) return 'no';
  if (has) {
    const deed = takenBy(sim, item, other.id);
    if (deed) {
      // They took it. Owning up means handing it back; lying means not having seen it.
      if (lies(sim, other)) {
        say(sim, other, [short(other, 'Disagree', 'dunno')], c);
        return 'no';
      }
      handOver(sim, other, c, item);
      say(sim, other, [{ act: 'Confess', kind: 'own-up', tone: 'ashamed', content: { subject: I(other), verb: 'take', object: itemRef(item), time: 'past' } }], c);
      sim.record('confessed', other, `${other.name} owned up to ${c.name}, and gave ${itemName(sim, item)} back.`, { person: c.id });
      learnCulprit(sim, c, deed, other.id, { kind: 'told', by: other.id }, 100);
      tellOff(sim, c, other, deed, false);
      return 'got';
    }
    // It is theirs to carry: they lend it if it is the asker's to have, or if they like them well enough.
    const lends = item.owner === c.id || (mayTake(c, item) && affinity(other, c) >= 0) || (item.owner === other.id && item.kind === 'key' && c.stage === 'adult' && affinity(other, c) >= 20);
    if (!lends) {
      say(sim, other, [short(other, 'Refuse', 'mine')], c);
      learnPlace(sim, c, item, item.place, { kind: 'seen' });
      return 'refused';
    }
    handOver(sim, other, c, item);
    say(sim, other, [short(other, 'Agree', 'here')], c);
    sim.record('gave', other, `${other.name} gave ${c.name} ${itemName(sim, item)}.`, { person: c.id });
    return 'got';
  }
  // Where they think it is; or that they have no idea.
  const place = thinksAt(other, item, sim.tick);
  if (place && !(place.at === 'pocket' && place.who === c.id)) {
    const content =
      place.at === 'pocket'
        ? { subject: person(place.who), verb: 'have', object: itemRef(item) }
        : place.at === 'object'
          ? { subject: itemRef(item), verb: 'be-in', object: objectRef(sim.world.objects[place.index]!.type.id, place.index) }
          : null;
    if (content) {
      say(sim, other, [{ act: 'Inform', content }], c);
      learnPlace(sim, c, item, place, { kind: 'told', by: other.id }, Math.max(40, trustIn(c, other)));
      return 'no';
    }
  }
  say(sim, other, [short(other, 'Disagree', 'dunno')], c);
  return 'no';
}

// ---------------------------------------------------------------------------
// Looking for a thing
// ---------------------------------------------------------------------------

/** Starts someone looking for a thing: where they think it is, then asking, then searching. */
export function seek(sim: Sim, c: Character, item: Item, then: { object: number; action: string } | null = null, ordered = false): void {
  c.quest = { kind: 'find', item: item.id, tried: [], asked: [], search: null, then, ordered, until: sim.tick + 3 * HOUR };
}

/** The stores worth going through for a thing: their own room first, then the rooms everyone uses, nearest first. */
function searchList(sim: Sim, c: Character, tried: readonly string[]): number[] {
  const scored: { index: number; score: number }[] = [];
  for (const object of sim.world.objects) {
    if (!object.type.holds || object.hidden || tried.includes(placeKey({ at: 'object', index: object.index }))) continue;
    if (!mayOpen(sim, c, object)) continue;
    if (object.type.lock && !holdsKey(c, object.type.lock)) continue;
    const own = sim.world.roomOf(object)?.owners.includes(c.name) ? -1000 : 0;
    scored.push({ index: object.index, score: own + Math.abs(object.x - c.x) + Math.abs(object.y - c.y) + Math.abs(object.level - c.level) * 20 });
  }
  return scored
    .sort((a, b) => a.score - b.score || a.index - b.index)
    .slice(0, MAX_SEARCH)
    .map((s) => s.index);
}

/** They look into a place: it takes a moment, longer for the unobservant. */
function look(sim: Sim, c: Character, place: Place): void {
  seeItems(sim, c, place);
  c.wait = Math.round(LOOK_MINUTES * MINUTE * (1.6 - c.attributes.perception / 10));
}

/** What they thought was there is not: if the Voice had said so, the Voice is caught out (section 9.4). */
function notThere(sim: Sim, c: Character, item: Item, place: Place, voice: boolean): void {
  const where = placeText(sim, place);
  sim.record('found', c, `${c.name} did not find ${named(sim, c, item)} ${where}.${voice ? ' The Voice had said otherwise.' : ''}`, place.at === 'object' ? { object: place.index } : {});
  if (!voice) return;
  c.voiceTrust = Math.max(0, c.voiceTrust - VOICE_CAUGHT);
  remember(c.recall, { tick: sim.tick, what: 'misled', actor: null, target: c.id, where: null, weight: -25, source: 'own', by: 'voice', text: `The Voice said ${itemName(sim, item)} was ${where}. It was not.` }, c.id);
  sim.record('found-out', c, `${c.name} caught the Voice out: ${named(sim, c, item)} was not ${where}.`, {});
  say(sim, c, [{ act: 'Accuse', tone: 'angry', content: { subject: { kind: 'voice' }, verb: 'lie', time: 'past' } }], null, '😠');
}

function stepFind(sim: Sim, c: Character, q: Extract<Quest, { kind: 'find' }>): boolean {
  const item = sim.items[q.item];
  if (!item) return done(c);
  if (item.place.at === 'pocket' && item.place.who === c.id) {
    learnPlace(sim, c, item, item.place, { kind: 'seen' });
    c.quest = null;
    const then = q.then;
    const object = then ? sim.world.objects[then.object] : undefined;
    const action = then && object ? sim.catalog.find(object.type.id, then.action) : null;
    if (object && action) startTask(sim, c, object, action, false, `has ${the(item.noun)} now`);
    return false;
  }
  // Where they think it is.
  const believed = findBelief(c.beliefs, itemSubject(item.id), 'at');
  const place = thinksAt(c, item, sim.tick);
  if (place && !q.tried.includes(placeKey(place)) && !(place.at === 'pocket' && place.who === c.id)) {
    const holder = place.at === 'pocket' ? sim.characters[place.who] : undefined;
    if (place.at === 'pocket' && (!holder || q.asked.includes(holder.id))) {
      q.tried.push(placeKey(place));
      return true;
    }
    if (!isAt(c, tilesOf(sim, place))) {
      // No way there just now: they know where it is, and that is that.
      if (!walkTo(sim, c, tilesOf(sim, place))) return cannotGet(sim, c, item, 'there is no way there');
      return true;
    }
    q.tried.push(placeKey(place));
    const store = place.at === 'object' ? sim.world.objects[place.index] : undefined;
    if (store?.type.lock && !holdsKey(c, store.type.lock)) return cannotGet(sim, c, item, `${the(store.type.name)} is locked`);
    if (holder) {
      q.asked.push(holder.id);
      // A sleeper's pocket is only gone through by someone who means to (the raid, or the Voice's "Take"); otherwise they wait for the morning.
      if (!awake(holder)) {
        if (!q.ordered) return done(c);
        if (!samePlace(item.place, place)) {
          look(sim, c, place);
          notThere(sim, c, item, place, believed?.source.kind === 'voice');
          return true;
        }
        if (sim.rng.next() >= stealth(c, holder)) {
          caughtAt(sim, c, holder, item, false);
          return false;
        }
        take(sim, c, item);
        c.wait = MINUTE;
        return true;
      }
      // Refused to their face: they know who has it, and there is nothing to search for.
      if (askFor(sim, c, holder, item) === 'refused') return done(c);
      return true;
    }
    const voice = believed?.source.kind === 'voice';
    look(sim, c, place);
    if (samePlace(item.place, place)) take(sim, c, item);
    else notThere(sim, c, item, place, voice);
    return true;
  }
  if (place && place.at === 'pocket' && place.who === c.id) {
    // They thought it was in their pocket. It is not.
    learnPlace(sim, c, item, null, { kind: 'seen' });
    return true;
  }
  // No idea: ask whoever is about, nearest first.
  const others = sim.characters
    .filter((o) => o !== c && awake(o) && !o.meltdown && !q.asked.includes(o.id) && o.level === c.level && Math.hypot(o.x - c.x, o.y - c.y) < 12)
    .sort((a, b) => Math.hypot(a.x - c.x, a.y - c.y) - Math.hypot(b.x - c.x, b.y - c.y) || a.id - b.id);
  const other = others[0];
  if (other) {
    const near = tilesOf(sim, { at: 'pocket', who: other.id });
    if (!isAt(c, near) && (Math.hypot(other.x - c.x, other.y - c.y) > 2.5 || !sim.world.sees(c.level, c.x, c.y, other.x, other.y))) {
      if (!walkTo(sim, c, near)) q.asked.push(other.id);
      return true;
    }
    q.asked.push(other.id);
    if (askFor(sim, c, other, item) === 'refused') return done(c);
    return true;
  }
  // Nobody knows: go through the house.
  if (q.search === null) q.search = searchList(sim, c, q.tried);
  const next = q.search[0];
  if (next !== undefined) {
    const spot: Place = { at: 'object', index: next };
    if (!isAt(c, tilesOf(sim, spot))) {
      if (!walkTo(sim, c, tilesOf(sim, spot))) q.search.shift();
      return true;
    }
    q.search.shift();
    q.tried.push(placeKey(spot));
    look(sim, c, spot);
    if (samePlace(item.place, spot)) take(sim, c, item);
    return true;
  }
  // Nowhere. If somebody took it, they want to know who; otherwise the Voice may know.
  giveUp(sim, c, item);
  return done(c);
}

/** They know where it is and cannot get at it: the search ends there, and what they know stays as it is. */
function cannotGet(sim: Sim, c: Character, item: Item, why: string): false {
  sim.record('refused', c, `${c.name} cannot get at ${named(sim, c, item)}: ${why}.`, {});
  return done(c);
}

function giveUp(sim: Sim, c: Character, item: Item): void {
  learnPlace(sim, c, item, null, { kind: 'seen' });
  addStress(sim, c, 5);
  addMoodlet(sim, c, { id: 'lost-thing', label: '', value: -4, hours: 4 }, `cannot find ${the(item.noun)}`);
  say(sim, c, [{ act: 'Complain', kind: 'lost', tone: 'irritated', content: { subject: I(c), verb: 'find', object: itemRef(item), mode: 'cannot' } }], null, '❓');
  // Taken, not lost: then it is a case (and the Chronicle says so). Otherwise the Voice may know.
  if (noticeTaken(sim, c, item.id)) return;
  sim.record('gave-up', c, `${c.name} cannot find ${named(sim, c, item)} anywhere.`, {});
  lostAppeal(sim, c, item);
}

/** Once a day, when up and about: they go through their pockets, and miss what should be there. */
function patPockets(sim: Sim, c: Character, day: number): void {
  c.patted = day;
  // What they missed while busy with something else comes first.
  while (c.lost.length > 0) {
    const item = sim.items[c.lost.shift()!];
    if (!item || (item.place.at === 'pocket' && item.place.who === c.id) || !thinksGone(c, item)) continue;
    seek(sim, c, item);
    return;
  }
  const mine = placeKey({ at: 'pocket', who: c.id });
  for (const item of sim.items) {
    if (item.owner !== c.id || findBelief(c.beliefs, itemSubject(item.id), 'at')?.object !== mine) continue;
    if (item.place.at === 'pocket' && item.place.who === c.id) continue;
    learnPlace(sim, c, item, null, { kind: 'seen' });
    sim.record('missed', c, `${c.name} reaches into a pocket: ${the(item.noun)} is not there.`, {});
    react(sim, c, '❓');
    seek(sim, c, item);
    return;
  }
}

/** A lock they thought they had the key to, and have not: the key is gone from their pocket. */
export function keyMissing(sim: Sim, c: Character, lock: string, then: { object: number; action: string } | null = null): void {
  const mine = placeKey({ at: 'pocket', who: c.id });
  const key = sim.items.find((i) => i.opens === lock && findBelief(c.beliefs, itemSubject(i.id), 'at')?.object === mine && !(i.place.at === 'pocket' && i.place.who === c.id));
  if (!key) return;
  learnPlace(sim, c, key, null, { kind: 'seen' });
  sim.record('missed', c, `${c.name} reaches into a pocket: ${the(key.noun)} is not there.`, {});
  react(sim, c, '❓');
  // The key comes before a search for anything else, or an errand with something; in the middle of anything more pressing it waits.
  const q = c.quest;
  if (free(c) || (awake(c) && !c.meltdown && q !== null && q.kind !== 'get-in' && q.kind !== 'let-in' && q.kind !== 'raid')) seek(sim, c, key, then);
  else if (!c.lost.includes(key.id)) c.lost.push(key.id);
}

/** Whether they would set out for a locked thing: they take themselves to have the key. */
export function thinksCanOpen(c: Character, lock: string): boolean {
  return c.keysThought.includes(lock);
}

// ---------------------------------------------------------------------------
// Locking up, and getting back in
// ---------------------------------------------------------------------------

function stepRound(sim: Sim, c: Character, q: Extract<Quest, { kind: 'round' }>): boolean {
  if (!holdsKey(c, houseDoors(sim)[0]?.lock ?? null)) return done(c);
  const index = q.doors[0];
  if (index === undefined) {
    sim.record(q.lock ? 'locked-up' : 'unlocked', c, q.lock ? `${c.name} locked up for the night.` : `${c.name} unlocked the doors for the day.`, {});
    return done(c);
  }
  const door = sim.world.doors[index]!;
  if ((door.state === 'locked') === q.lock || !holdsKey(c, door.lock)) {
    q.doors.shift();
    return true;
  }
  // The house is locked from within; the shed from the garden, so as not to be shut in it.
  const { inside, outside } = sides(sim, door);
  const stand = houseDoors(sim).includes(door) ? inside : outside;
  if (!isAt(c, [stand])) {
    if (!walkTo(sim, c, [stand])) q.doors.shift();
    return true;
  }
  door.state = q.lock ? 'locked' : 'closed';
  door.lockedBy = null;
  q.doors.shift();
  c.wait = MINUTE / 2;
  return true;
}

/** The spare key, or any key to the house they believe to be somewhere out here. */
function keyOutside(sim: Sim, c: Character): Item | null {
  const lock = houseDoors(sim)[0]?.lock;
  for (const item of sim.items) {
    if (item.opens !== lock) continue;
    const place = thinksAt(c, item, sim.tick);
    if (!place || place.at === 'pocket') continue;
    const at = tilesOf(sim, place)[0];
    if (at && sim.world.roomAtTile(at.level, at.x, at.y)?.outdoor) return item;
  }
  return null;
}

/** Who comes to the door: someone awake with a key, or a sleeper the bell has woken. */
function answerBell(sim: Sim, c: Character, door: Door): Character | null {
  const lock = door.lock;
  const inside = sim.characters.filter((o) => o !== c && !outdoors(sim, o) && !o.meltdown && holdsKey(o, lock) && o.quest?.kind !== 'let-in');
  const near = (o: Character): number => Math.abs(o.x - door.x) + Math.abs(o.y - door.y) + Math.abs(o.level - door.level) * 12;
  const up = inside.filter((o) => awake(o) && !gone(o) && !(o.task?.commanded ?? false)).sort((a, b) => near(a) - near(b) || a.id - b.id)[0];
  if (up) return up;
  // The bell at night: a light sleeper hears it, a heavy one snores on.
  for (const sleeper of inside.filter((o) => !awake(o) && !gone(o))) {
    const hears = sleeper.attributes.perception * 0.06 - (hasQuirk(sleeper, 'snorer') ? 0.1 : 0);
    if (sim.rng.next() < hears) return sleeper;
  }
  return null;
}

function stepGetIn(sim: Sim, c: Character, q: Extract<Quest, { kind: 'get-in' }>): boolean {
  const lock = houseDoors(sim)[0]?.lock ?? null;
  if (!outdoors(sim, c) || !houseLocked(sim)) return done(c);
  if (holdsKey(c, lock)) {
    // With a key they simply walk in.
    const door = houseDoors(sim)[0]!;
    if (walkTo(sim, c, [sides(sim, door).inside])) sim.record('let-in', c, `${c.name} let ${c.sex === 'f' ? 'herself' : 'himself'} in with ${the(sim.items.find((i) => i.opens === lock && i.place.at === 'pocket' && i.place.who === c.id)?.noun ?? 'key')}.`, { door: door.index });
    return done(c);
  }
  if (sim.tick < q.next) return true;
  if (q.stage === 'key') {
    const key = keyOutside(sim, c);
    if (key) {
      const place = thinksAt(c, key, sim.tick)!;
      if (!isAt(c, tilesOf(sim, place))) {
        if (walkTo(sim, c, tilesOf(sim, place))) return true;
      } else {
        look(sim, c, place);
        if (samePlace(key.place, place)) take(sim, c, key);
        else notThere(sim, c, key, place, findBelief(c.beliefs, itemSubject(key.id), 'at')?.source.kind === 'voice');
        return true;
      }
    }
    q.stage = 'ring';
    return true;
  }
  const door = houseDoors(sim).find((d) => d.id.includes('front')) ?? houseDoors(sim)[0]!;
  const { outside } = sides(sim, door);
  if (q.stage === 'ring') {
    if (!isAt(c, [outside])) {
      if (!walkTo(sim, c, [outside])) q.stage = 'bench';
      return true;
    }
    if (q.rings >= RINGS) {
      q.stage = 'climb';
      return true;
    }
    q.rings++;
    q.next = sim.tick + RING_EVERY;
    if (q.rings === 1) sim.record('locked-out', c, `${c.name} is locked out, and rings the bell.`, { door: door.index });
    react(sim, c, '🔔');
    say(sim, c, [short(c, 'Request', 'let-in', 'irritated')]);
    const who = answerBell(sim, c, door);
    if (who) {
      // Whatever they were at is left, sleep included: someone is at the door.
      if (who.task) endTask(sim, who, false);
      who.quest = { kind: 'let-in', door: door.index, who: c.id, opened: false, until: sim.tick + 20 * MINUTE };
      q.next = sim.tick + 12 * MINUTE;
    }
    return true;
  }
  if (q.stage === 'climb') {
    q.stage = 'bench';
    // Only the nimble and the reckless try climbing in (section 6.2): Agility decides how that ends.
    const tries = c.attributes.agility >= 6 && (c.stage !== 'adult' || hasQuirk(c, 'daredevil') || c.personality.calm < 50);
    if (!tries) return true;
    const kitchen = houseDoors(sim).find((d) => d.id.includes('back')) ?? door;
    if (sim.rng.next() < c.attributes.agility * 0.1 - 0.1) {
      const to = sides(sim, kitchen).inside;
      stopWalking(c);
      c.level = to.level;
      c.height = to.level;
      c.x = to.x + 0.5;
      c.y = to.y + 0.5;
      c.prevX = c.x;
      c.prevY = c.y;
      c.prevHeight = c.height;
      sim.record('climbed-in', c, `${c.name} climbed in at the back of the house.`, { door: kitchen.index });
      react(sim, c, '🪟');
      return done(c);
    }
    addStress(sim, c, 10);
    addMoodlet(sim, c, { id: 'bruised', label: 'fell off the sill', value: -8, hours: 6 });
    sim.record('mishap', c, `${c.name} tried to climb in, slipped and landed in the flower bed.`, {});
    react(sim, c, '💥', 2);
    q.next = sim.tick + 3 * MINUTE;
    return true;
  }
  // Nothing for it: the garden bench, until someone opens up (section 6.2).
  const bench = sim.world.objects.find((o) => o.type.id === 'bench' && sim.world.roomOf(o)?.outdoor && o.users.length === 0);
  c.quest = null;
  if (bench && startTask(sim, c, bench, DOZE, false, 'locked out')) {
    sim.record('slept-out', c, `${c.name} gave up ringing, and lay down on the garden bench.`, { object: bench.index });
    addMoodlet(sim, c, { id: 'locked-out', label: 'locked out for the night', value: -8, hours: 8 });
  } else {
    c.idleUntil = sim.tick + 30 * MINUTE;
  }
  return false;
}

function stepLetIn(sim: Sim, c: Character, q: Extract<Quest, { kind: 'let-in' }>): boolean {
  const door = sim.world.doors[q.door]!;
  const who = sim.characters[q.who]!;
  const { inside } = sides(sim, door);
  if (!q.opened) {
    if (!outdoors(sim, who)) return done(c);
    if (!isAt(c, [inside])) {
      if (!walkTo(sim, c, [inside])) return done(c);
      return true;
    }
    door.state = 'closed';
    door.lockedBy = null;
    q.opened = true;
    q.until = sim.tick + 6 * MINUTE;
    sim.record('let-in', c, `${c.name} unlocked ${the(door.name)} for ${who.name}.`, { door: door.index, person: who.id });
    say(sim, c, [short(c, 'Ask', 'out-there', hourOf(sim.tick) >= LOCK_UP_HOUR || hourOf(sim.tick) < UNLOCK_HOUR ? 'irritated' : 'neutral')], who);
    // The one outside comes in, and is glad of it: up from the bench, if they had given up.
    who.quest = null;
    if (who.task) endTask(sim, who, false);
    const indoors = tilesOf(sim, { at: 'pocket', who: c.id }).filter((t) => sim.world.roomAtTile(t.level, t.x, t.y)?.outdoor !== true);
    if (walkTo(sim, who, indoors.length > 0 ? indoors : [inside])) say(sim, who, [short(who, 'Thank', 'thanks')], c);
    const relation = who.relations[c.id];
    if (relation) relation.affinity = Math.min(100, relation.affinity + 2);
    return true;
  }
  // Locked again behind them, if it is the night: once they are through and standing.
  if (who.route.length > 0 || who.activity !== 'idle') return true;
  const night = hourOf(sim.tick) >= LOCK_UP_HOUR || hourOf(sim.tick) < UNLOCK_HOUR;
  if (night && !sim.characters.some((o) => outdoors(sim, o))) door.state = 'locked';
  return done(c);
}

// ---------------------------------------------------------------------------
// Giving and putting away
// ---------------------------------------------------------------------------

function stepGive(sim: Sim, c: Character, q: Extract<Quest, { kind: 'give' }>): boolean {
  const item = sim.items[q.item];
  const to = sim.characters[q.to];
  if (!item || !to || !(item.place.at === 'pocket' && item.place.who === c.id)) return done(c);
  const near = tilesOf(sim, { at: 'pocket', who: to.id });
  if (!isAt(c, near)) {
    if (!walkTo(sim, c, near)) return done(c);
    return true;
  }
  if (!awake(to)) {
    // Asleep: it is left for the morning.
    q.until = Math.min(q.until, sim.tick);
    return done(c);
  }
  handOver(sim, c, to, item);
  if (q.why === 'found') {
    say(sim, c, [{ act: 'Inform', content: { subject: I(c), verb: 'find', object: itemRef(item), time: 'past' } }], to);
    say(sim, to, [short(to, 'Thank', 'thanks')], c);
    const relation = to.relations[c.id];
    if (relation) {
      relation.affinity = Math.min(100, relation.affinity + 4);
      relation.trust = Math.min(100, relation.trust + 3);
    }
    remember(to.recall, { tick: sim.tick, what: 'returned', actor: c.id, target: to.id, where: null, weight: 14, source: 'own', text: `${c.name} found ${itemName(sim, item)} and brought it back.` }, to.id);
    sim.record('returned', c, `${c.name} found ${itemName(sim, item)} and gave it back to ${to.name}.`, { person: to.id });
  } else if (q.why === 'back') {
    say(sim, c, [short(c, 'Apologise', 'sorry', 'ashamed')], to);
    restored(sim, item);
    sim.record('returned', c, `${c.name} gave ${itemName(sim, item)} back to ${to.name}.`, { person: to.id });
  } else {
    say(sim, c, [short(c, 'Agree', 'here')], to);
    sim.record('gave', c, `${c.name} gave ${to.name} ${named(sim, c, item)}.`, { person: to.id });
  }
  return done(c);
}

function stepPut(sim: Sim, c: Character, q: Extract<Quest, { kind: 'put' }>): boolean {
  const item = sim.items[q.item];
  const object = sim.world.objects[q.object];
  if (!item || !object || !(item.place.at === 'pocket' && item.place.who === c.id)) return done(c);
  if (!isAt(c, object.useTiles)) {
    if (!walkTo(sim, c, object.useTiles)) return done(c);
    return true;
  }
  if (object.type.lock && !holdsKey(c, object.type.lock)) {
    sim.record('refused', c, `${c.name} cannot put anything in ${the(object.type.name)}: it is locked.`, { object: object.index });
    return done(c);
  }
  moveItem(sim, item, { at: 'object', index: object.index });
  learnPlace(sim, c, item, item.place, { kind: 'seen' });
  for (const other of witnesses(sim, c)) learnPlace(sim, other, item, item.place, { kind: 'seen' });
  sim.record('put', c, `${c.name} put ${named(sim, c, item)} ${placeText(sim, item.place)}.`, { object: object.index });
  return done(c);
}

// ---------------------------------------------------------------------------
// Getting at what they are not allowed (section 6.3)
// ---------------------------------------------------------------------------

/** How well a sleeper's pocket can be gone through: the thief's Agility against the sleeper's Perception. */
export function stealth(c: Character, sleeper: Character): number {
  return Math.max(0.1, Math.min(0.95, 0.55 + c.attributes.agility * 0.05 - sleeper.attributes.perception * 0.04 + (hasQuirk(sleeper, 'snorer') ? 0.1 : 0)));
}

/** Caught with a hand in the pocket: the sleeper is awake, and not pleased. */
function caughtAt(sim: Sim, c: Character, by: Character, item: Item, had: boolean, also: readonly number[] = []): void {
  // What they are caught at: the taking already done, or the one just tried (done before the sleeper is quite awake, who then sees who it is).
  const deed = (had ? takenBy(sim, item, c.id) : null) ?? commit(sim, c, 'took', null, undefined, false, { thing: item.id, some: false });
  if (!awake(by)) endTask(sim, by, false);
  // Everything that came out of that pocket goes back into it.
  for (const id of had ? [item.id, ...also] : []) {
    const one = sim.items[id]!;
    if (!(one.place.at === 'pocket' && one.place.who === c.id)) continue;
    pocketItem(sim, by, one);
    learnPlace(sim, c, one, one.place, { kind: 'seen' });
  }
  for (const id of [item.id, ...also]) putRight(sim, id);
  deed.undone = true;
  learnPlace(sim, by, item, item.place, { kind: 'seen' });
  learnPlace(sim, c, item, item.place, { kind: 'seen' });
  addShame(c, 15);
  react(sim, c, '😳', 2);
  react(sim, by, '😠', 2);
  const text = `${by.name} woke and caught ${c.name} with a hand on ${itemName(sim, item)}.`;
  sim.record('caught', c, text, { person: by.id });
  learnCulprit(sim, by, deed, c.id, { kind: 'seen' }, 100);
  say(sim, by, [{ act: 'Accuse', tone: 'angry', content: { subject: person(c.id), verb: 'take', object: itemRef(item), time: 'past' } }], c);
  tellOff(sim, by, c, deed, false);
  c.quest = null;
}

/** What getting at the thing gives: a mouthful from the cabinet, a go on the rocket. */
function enjoy(sim: Sim, c: Character, object: WorldObject): void {
  c.needs.fun = clampNeed(c.needs.fun + 30);
  if (object.type.id === 'liquor_cabinet') {
    addMoodlet(sim, c, { id: 'tipsy', label: 'had a go at the liquor', value: 6, hours: 3 });
    c.needs.energy = clampNeed(c.needs.energy - 8);
  } else {
    addMoodlet(sim, c, { id: 'dared', label: 'got at what is not allowed', value: 6, hours: 3 });
  }
  c.raided[object.index] = sim.tick;
  react(sim, c, '🤫', 2);
  commit(sim, c, 'sneaked', object);
}

function stepRaid(sim: Sim, c: Character, q: Extract<Quest, { kind: 'raid' }>): boolean {
  const key = sim.items[q.key];
  const target = sim.world.objects[q.target];
  if (!key || !target) return done(c);
  const mine = key.place.at === 'pocket' && key.place.who === c.id;
  // Anyone up and about who would mind: not tonight.
  const watched = witnesses(sim, c).some((o) => o.stage === 'adult');
  if (q.stage === 'key') {
    if (mine) {
      q.stage = 'there';
      return true;
    }
    if (watched) return done(c);
    // Where they take it to be: that is where they go.
    const place = thinksAt(c, key, sim.tick);
    if (!place) return done(c);
    const holder = place.at === 'pocket' ? sim.characters[place.who]! : null;
    if (holder && (holder === c || awake(holder))) return done(c);
    if (!isAt(c, tilesOf(sim, place))) {
      if (!walkTo(sim, c, tilesOf(sim, place))) return done(c);
      return true;
    }
    const store = place.at === 'object' ? sim.world.objects[place.index] : undefined;
    if (store?.type.lock && !holdsKey(c, store.type.lock)) return done(c);
    if (!samePlace(key.place, place)) {
      // Not there after all: so much for tonight.
      seeItems(sim, c, place);
      return done(c);
    }
    if (holder) {
      if (sim.rng.next() >= stealth(c, holder)) {
        caughtAt(sim, c, holder, key, false);
        return false;
      }
      q.home = place;
    }
    take(sim, c, key);
    // And whatever else in that pocket the way there needs: the house key, for the shed at night.
    if (holder && findPath(sim.world, tileOf(c), target.useTiles, passOf(c)) === null) {
      for (const other of carried(sim, holder)) {
        if (other.opens === null || holdsKey(c, other.opens)) continue;
        const lock = other.opens;
        const way = findPath(sim.world, tileOf(c), target.useTiles, { canPassLocked: (door) => door.lockedBy === null && door.lock !== null && (door.lock === lock || holdsKey(c, door.lock)) });
        if (way === null) continue;
        take(sim, c, other);
        q.also.push(other.id);
        break;
      }
    }
    c.wait = MINUTE;
    q.stage = 'there';
    return true;
  }
  if (q.stage === 'there') {
    if (!mine || watched) return done(c);
    if (!isAt(c, target.useTiles)) {
      if (!walkTo(sim, c, target.useTiles)) return done(c);
      return true;
    }
    enjoy(sim, c, target);
    c.wait = 6 * MINUTE;
    q.stage = 'back';
    return true;
  }
  // Back with the key, if they are the careful kind and the owner has not woken; otherwise it stays in their pocket.
  const careful = c.attributes.intelligence >= 7 || c.personality.neatness >= 60;
  const holder = q.home.at === 'pocket' ? sim.characters[q.home.who]! : null;
  if (!mine || !careful || (holder && awake(holder))) return done(c);
  if (!isAt(c, tilesOf(sim, q.home))) {
    if (!walkTo(sim, c, tilesOf(sim, q.home))) return done(c);
    return true;
  }
  if (holder && sim.rng.next() >= Math.min(0.97, stealth(c, holder) + 0.15)) {
    caughtAt(sim, c, holder, key, true, q.also);
    return false;
  }
  for (const id of [key.id, ...q.also]) {
    const item = sim.items[id]!;
    if (!(item.place.at === 'pocket' && item.place.who === c.id)) continue;
    moveItem(sim, item, q.home);
    learnPlace(sim, c, item, item.place, { kind: 'seen' });
    restored(sim, item);
  }
  sim.record('put-back', c, `${c.name} put ${itemName(sim, key)} back. Nobody is the wiser.`, {});
  return done(c);
}

/** How much someone is drawn to what they may not have: Curiosity and daring against a quiet nature. The odds at each hour of the night it is tried at: about one go a week for the boldest. */
function temptation(c: Character, object: WorldObject): number {
  const { curiosity, calm, kindness } = c.personality;
  let p = (curiosity - 45) / 150 + (hasQuirk(c, 'daredevil') ? 0.15 : 0) + (hasQuirk(c, 'night-owl') ? 0.08 : 0) + c.stress / 400 - (calm - 40) / 300 - (kindness - 40) / 300;
  // The liquor is a teen's dare; the rocket shed draws the small ones more.
  if (object.type.id === 'liquor_cabinet') p += c.stage === 'teen' ? 0.1 : -1;
  return Math.max(0, Math.min(0.06, p * 0.1));
}

/** The forbidden things a young one could get at, with the key each needs. */
function forbidden(sim: Sim, c: Character): { object: WorldObject; key: Item }[] {
  const found: { object: WorldObject; key: Item }[] = [];
  for (const object of sim.world.objects) {
    let lock: string | null = null;
    if (object.type.adultsOnly && object.type.lock) lock = object.type.lock;
    else {
      const room = sim.world.roomOf(object);
      if (room?.access === 'forbidden-to-some') lock = sim.world.doorsOf(room)[0]?.lock ?? null;
    }
    if (lock === null || holdsKey(c, lock)) continue;
    const key = sim.items.find((i) => i.opens === lock && thinksAt(c, i, sim.tick) !== null);
    if (key && !found.some((f) => f.key === key)) found.push({ object, key });
  }
  return found;
}

/** Late at night, with the grown-ups asleep: whether one of the young ones goes after what is locked away. */
function maybeRaid(sim: Sim, c: Character): void {
  if (c.stage === 'adult' || c.meltdown || c.quest !== null || c.sick !== null || c.task?.commanded) return;
  if (c.forbidden?.punished) return;
  for (const { object, key } of forbidden(sim, c)) {
    if (sim.tick - (c.raided[object.index] ?? -Infinity) < RAID_AGAIN) continue;
    if (sim.rng.next() >= temptation(c, object)) continue;
    const where = thinksAt(c, key, sim.tick);
    if (!where) continue;
    const holder = where.at === 'pocket' ? sim.characters[where.who] : null;
    if (holder && awake(holder)) continue;
    // Up they get.
    if (c.task) endTask(sim, c, false);
    c.raided[object.index] = sim.tick;
    c.quest = { kind: 'raid', target: object.index, key: key.id, stage: 'key', home: where, also: [], until: sim.tick + 90 * MINUTE };
    sim.record('sneaked-out', c, `${c.name} is up, and after ${the(key.noun)}.`, { object: object.index });
    return;
  }
}

// ---------------------------------------------------------------------------
// Small thefts (section 13.4), and what is lost and found (section 10.2)
// ---------------------------------------------------------------------------

/** How much there is to take of a thing: sweets by the piece, money by the coin. */
function amount(item: Item): number {
  return item.kind === 'sweets' ? item.count : item.cash;
}

function stepPilfer(sim: Sim, c: Character, q: Extract<Quest, { kind: 'pilfer' }>): boolean {
  const item = sim.items[q.item];
  if (!item || item.place.at !== 'object' || amount(item) <= 0) return done(c);
  const store = sim.world.objects[item.place.index]!;
  if (!isAt(c, store.useTiles)) {
    if (!walkTo(sim, c, store.useTiles)) return done(c);
    return true;
  }
  // Somebody is looking, or it is locked away: another time.
  if (witnesses(sim, c).length > 0 || (store.type.lock && !holdsKey(c, store.type.lock))) return done(c);
  seeItems(sim, c, item.place);
  if (item.kind === 'sweets') {
    item.count -= 1;
    c.needs.fun = clampNeed(c.needs.fun + 12);
    c.needs.hunger = clampNeed(c.needs.hunger + 5);
  } else {
    // Coins go where they keep their own: with nowhere to put them, they are left alone.
    const purse = sim.items.find((i) => i.owner === c.id && (i.kind === 'wallet' || i.kind === 'piggy'));
    if (!purse) return done(c);
    const coins = Math.min(item.cash, 5);
    item.cash -= coins;
    purse.cash += coins;
  }
  react(sim, c, '🤫');
  c.wait = MINUTE;
  if (!sim.deeds.some((d) => d.what === 'took' && d.thing === item.id && d.some && d.by === c.id && !d.undone && sim.tick - d.tick < TICKS_PER_DAY)) {
    commit(sim, c, 'took', store, undefined, true, { thing: item.id, some: true });
  }
  return done(c);
}

/** Now and then someone helps themself to a little of what is not theirs: a sibling's sweets, coins from a purse. */
function maybePilfer(sim: Sim, c: Character): void {
  if (!free(c) || c.task !== null || c.stage === 'adult') return;
  for (const item of sim.items) {
    if (item.owner === c.id || item.place.at !== 'object' || amount(item) <= 0) continue;
    if (item.kind !== 'sweets' && item.kind !== 'wallet' && item.kind !== 'jar' && item.kind !== 'piggy') continue;
    const place = thinksAt(c, item, sim.tick);
    if (!place || !samePlace(place, item.place)) continue;
    const mean = (60 - c.personality.kindness) / 60;
    const p = item.kind === 'sweets' ? 0.02 + 0.05 * Math.max(0, mean) : 0.03 * Math.max(0, mean);
    if (sim.rng.next() >= p) continue;
    const owner = item.owner === null ? null : sim.characters[item.owner]!;
    if (owner && witnesses(sim, c).includes(owner)) continue;
    c.quest = { kind: 'pilfer', item: item.id, until: sim.tick + 30 * MINUTE };
    return;
  }
}

/** The owner looks at what is theirs to count, and sees whether some of it has gone. */
function count(sim: Sim, c: Character): void {
  // What is locked away from the children: a grown-up in the room may see that someone has been at it.
  if (c.stage === 'adult') {
    const room = sim.world.roomAtTile(c.level, Math.floor(c.x), Math.floor(c.y));
    for (const deed of sim.deeds) {
      if (deed.what !== 'sneaked' || deed.object === null || deed.by === c.id || sim.world.roomOf(sim.world.objects[deed.object]!) !== room) continue;
      if (sim.rng.next() < c.attributes.perception * 0.03) noticeSneaked(sim, c, deed.object);
    }
  }
  for (const item of sim.items) {
    // Their own, and for the grown-ups what is the household's.
    if (item.owner !== c.id && !(item.owner === null && c.stage === 'adult')) continue;
    if (item.kind !== 'sweets' && item.cash <= 0 && c.counted[item.id] === undefined) continue;
    const near = item.place.at === 'pocket' ? item.place.who === c.id : isAt(c, tilesOf(sim, item.place)) || (item.place.at === 'object' && sim.world.roomOf(sim.world.objects[item.place.index]!) === sim.world.roomAtTile(c.level, Math.floor(c.x), Math.floor(c.y)));
    if (!near) continue;
    const now = amount(item);
    const before = c.counted[item.id];
    c.counted[item.id] = now;
    if (before === undefined || now >= before) continue;
    // Money is only missed by those who keep count; sweets by anyone.
    if (item.kind !== 'sweets' && sim.rng.next() >= c.attributes.perception * 0.1) continue;
    noticeTaken(sim, c, item.id);
  }
}

/** Something slips out of a pocket: when they fall over, or come back from a run (section 10.2). */
export function maybeDrop(sim: Sim, c: Character, chance: number): void {
  const mine = carried(sim, c);
  if (mine.length === 0 || sim.rng.next() >= chance) return;
  const item = mine[Math.floor(sim.rng.next() * mine.length)]!;
  const at = tileOf(c);
  moveItem(sim, item, { at: 'floor', level: at.level, x: at.x, y: at.y });
  sim.record('dropped', c, `${itemName(sim, item)} slipped out of ${c.name}'s pocket.`, {});
}

/** Someone comes upon a thing lying about: their own they pick up; another's they take back to its owner, or keep (section 10.2). */
function spot(sim: Sim, c: Character, item: Item): void {
  if (item.place.at !== 'floor') return;
  seeItems(sim, c, item.place);
  const owner = item.owner === null ? null : sim.characters[item.owner]!;
  if (!owner || owner === c) {
    pocket(sim, c, item);
    restored(sim, item);
    sim.record('found', c, `${c.name} found ${named(sim, c, item)} on the floor, and picked it up.`, {});
    return;
  }
  if (c.personality.kindness >= 50 || trustIn(c, owner) >= 80 || item.kind === 'key') {
    pocket(sim, c, item);
    sim.record('found', c, `${c.name} found ${itemName(sim, item)} on the floor.`, { person: owner.id });
    if (c.quest === null) c.quest = { kind: 'give', item: item.id, to: owner.id, why: 'found', until: sim.tick + 2 * HOUR };
    return;
  }
  // Finders keepers: and that is a secret.
  pocket(sim, c, item);
  commit(sim, c, 'took', null, undefined, true, { thing: item.id, some: false });
}

// ---------------------------------------------------------------------------
// The clock
// ---------------------------------------------------------------------------

/** One step of whatever they are about. Returns whether they are still about it: then nothing else is decided. */
export function stepQuest(sim: Sim, c: Character): boolean {
  const q = c.quest;
  if (!q) return false;
  if (sim.tick >= q.until || c.meltdown || !awake(c)) return done(c);
  switch (q.kind) {
    case 'round':
      return stepRound(sim, c, q);
    case 'find':
      return stepFind(sim, c, q);
    case 'get-in':
      return stepGetIn(sim, c, q);
    case 'let-in':
      return stepLetIn(sim, c, q);
    case 'give':
      return stepGive(sim, c, q);
    case 'put':
      return stepPut(sim, c, q);
    case 'raid':
      return stepRaid(sim, c, q);
    case 'pilfer':
      return stepPilfer(sim, c, q);
  }
}

/** What they are about, for the status line: "looking for the shed key". */
export function questText(sim: Sim, c: Character): string | null {
  const q = c.quest;
  if (!q) return null;
  const name = (id: number): string => (sim.items[id] ? (sim.items[id]!.owner === c.id ? `${c.sex === 'f' ? 'her' : 'his'} ${sim.items[id]!.noun}` : itemName(sim, sim.items[id]!)) : 'something');
  switch (q.kind) {
    case 'round':
      return q.lock ? 'locking up for the night' : 'unlocking the doors';
    case 'find':
      return `looking for ${name(q.item)}`;
    case 'get-in':
      return q.stage === 'key' ? 'locked out, and after the spare key' : 'locked out, and ringing the bell';
    case 'let-in':
      return `going to open the door for ${sim.characters[q.who]?.name ?? 'someone'}`;
    case 'give':
      return `taking ${name(q.item)} to ${sim.characters[q.to]?.name ?? 'someone'}`;
    case 'put':
      return `putting ${name(q.item)} away`;
    case 'raid':
      return q.stage === 'back' ? `putting ${name(q.key)} back` : q.stage === 'key' ? `after ${name(q.key)}` : `sneaking to ${the(sim.world.objects[q.target]!.type.name)}`;
    case 'pilfer':
      return 'up to something';
  }
}

/** Someone in a room kept locked, with every door of it locked and no key to any: they let themself out. */
function letOut(sim: Sim, c: Character): void {
  const at = tileOf(c);
  const room = sim.world.roomAtTile(at.level, at.x, at.y);
  if (!room || room.outdoor || room.access !== 'forbidden-to-some') return;
  const doors = sim.world.doors.filter((d) => [d.a, d.b].some((t) => sim.world.roomAtTile(t.level, t.x, t.y) === room));
  if (doors.length === 0 || doors.some((d) => d.state !== 'locked' || d.lock === null || d.lockedBy !== null || holdsKey(c, d.lock))) return;
  const door = doors[0]!;
  door.state = 'closed';
  sim.record('unlocked', c, `${c.name} was shut in ${the(room.name)} without the key, and turned the latch from inside.`, { door: door.index });
}

/** Once a game minute, for everyone: what the hour asks for, and what lies about. */
export function updateThings(sim: Sim): void {
  if (sim.items.length === 0) return;
  const hour = hourOf(sim.tick);
  const night = hour >= LOCK_UP_HOUR || hour < UNLOCK_HOUR;
  const doors = houseDoors(sim);
  const lock = doors[0]?.lock ?? null;
  const day = Math.floor(sim.tick / TICKS_PER_DAY);

  // What they were about lapses when its time is up, whatever else they have taken up since; and nobody locks up in their sleep.
  for (const c of sim.characters) if (c.quest && (sim.tick >= c.quest.until || (c.quest.kind === 'round' && !awake(c)))) c.quest = null;

  // Things lying about are come upon by whoever passes.
  for (const item of itemsOnFloor(sim)) {
    if (item.place.at !== 'floor') continue;
    const { level, x, y } = item.place;
    for (const c of sim.characters) {
      if (gone(c)) continue;
      // Their own they know at a glance, from across the room; another's only when they all but step on it.
      const far = Math.hypot(c.x - (x + 0.5), c.y - (y + 0.5));
      if (!awake(c) || c.meltdown || c.level !== level || far > (item.owner === c.id ? 4 : 1.6)) continue;
      if (!sim.world.sees(level, c.x, c.y, x + 0.5, y + 0.5)) continue;
      // With full pockets it is left where it lies.
      if (carried(sim, c).length >= POCKETS) continue;
      if (sim.rng.next() >= c.attributes.perception * 0.08) continue;
      spot(sim, c, item);
      break;
    }
  }

  // Whoever is by what they keep count of sees whether some of it has gone.
  if (sim.tick % (10 * MINUTE) === 0) for (const c of sim.characters) if (awake(c) && !gone(c) && !c.meltdown && c.quest === null) count(sim, c);
  // Shut in the shed without the key: the latch turns from inside.
  if (sim.tick % (10 * MINUTE) === 0) for (const c of sim.characters) if (awake(c) && !gone(c) && !c.meltdown) letOut(sim, c);

  if (!sim.autonomy) return;
  const onTheHour = sim.tick % HOUR === 0;
  // The grown-ups who would notice: at home, and awake.
  const nobodyUp = sim.characters.every((o) => o.stage !== 'adult' || !awake(o) || gone(o));
  for (const c of sim.characters) {
    if (gone(c) || c.outing || c.fire) continue;
    if (!awake(c)) {
      // The young ones, in the small hours.
      if (onTheHour && (hour >= 23 || hour < 3) && nobodyUp) maybeRaid(sim, c);
      continue;
    }
    if (c.meltdown) continue;
    // Locked out: no key, and every door shut for the night.
    if (c.quest === null && lock !== null && outdoors(sim, c) && houseLocked(sim) && !holdsKey(c, lock) && c.task?.action !== DOZE.id) {
      if (c.task && !c.task.commanded) endTask(sim, c, false);
      c.quest = { kind: 'get-in', stage: 'key', rings: 0, next: sim.tick, until: sim.tick + 2 * HOUR };
      continue;
    }
    if (c.quest !== null) continue;
    if (sim.tick % (10 * MINUTE) === 0) {
      // Locking up at night and opening up in the morning are for a grown-up with a key (section 10.1).
      if (c.stage === 'adult' && holdsKey(c, lock) && !c.task?.commanded && !sim.characters.some((o) => o.quest?.kind === 'round')) {
        // The shed and the like, found open, are locked on the same round: first, while the way out is still open.
        const sheds = night ? sim.world.doors.filter((d) => d.lock !== null && !doors.includes(d) && d.state !== 'locked' && d.lockedBy === null && holdsKey(c, d.lock)) : [];
        const want = night ? sheds.length > 0 || doors.some((d) => d.state !== 'locked') : hour < 12 && doors.some((d) => d.state === 'locked');
        // Someone who notices things does not lock the others out.
        const someoneOut = sim.characters.some((o) => o !== c && outdoors(sim, o));
        const leaves = night && someoneOut && c.attributes.perception >= 7 && hour >= LOCK_UP_HOUR && hour < 23.5;
        if (want && !leaves && !outdoors(sim, c)) {
          // On the way to something else, that waits: the doors first.
          if (c.task && c.task.phase === 'going') endTask(sim, c, false);
          c.quest = { kind: 'round', lock: night, doors: [...sheds, ...doors].map((d) => d.index), until: sim.tick + 30 * MINUTE };
          continue;
        }
      }
      if (c.patted !== day && hour >= 7 && hour < 21 && c.task === null) patPockets(sim, c, day);
      if (c.quest !== null) continue;
    }
    if (onTheHour) {
      if ((hour >= 23 || hour < 3) && nobodyUp) maybeRaid(sim, c);
      if (c.quest === null && !night) maybePilfer(sim, c);
    }
  }
}

/** The player's orders about things (section 10.2): give, take, put away, look for. */
export function orderGive(sim: Sim, c: Character, item: Item, to: Character): boolean {
  if (!(item.place.at === 'pocket' && item.place.who === c.id) || to === c || c.meltdown) return false;
  if (c.task) endTask(sim, c, false);
  c.quest = { kind: 'give', item: item.id, to: to.id, why: 'voice', until: sim.tick + 2 * HOUR };
  return true;
}

export function orderPut(sim: Sim, c: Character, item: Item, object: WorldObject): boolean {
  if (!(item.place.at === 'pocket' && item.place.who === c.id) || !object.type.holds || c.meltdown) return false;
  if (c.task) endTask(sim, c, false);
  c.quest = { kind: 'put', item: item.id, object: object.index, until: sim.tick + 2 * HOUR };
  return true;
}

export function orderFind(sim: Sim, c: Character, item: Item, take = false): boolean {
  if (c.meltdown || (item.place.at === 'pocket' && item.place.who === c.id)) return false;
  if (c.task) endTask(sim, c, false);
  seek(sim, c, item, null, take);
  return true;
}
