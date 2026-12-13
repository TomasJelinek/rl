import { tileOf, type Character } from '../agent/character.ts';
import { the } from '../core/text.ts';
import { confidenceNow, findBelief, learn, ACT_ON, type BeliefSource } from '../mind/beliefs.ts';
import type { Sim } from '../sim.ts';
import type { Door, TilePos, WorldObject } from '../world/types.ts';

/**
 * Belongings (docs/design.md section 10.2): small things with an owner that
 * are carried in a pocket, kept somewhere or lying about. Keys are such
 * things (section 6.2): a lock opens for whoever carries a key to it.
 * Where each thing really is lives here; where people think it is lives in
 * their own heads, as a belief, and the two can differ.
 */

export type ItemKind = 'key' | 'wallet' | 'sweets' | 'diary' | 'piggy' | 'jar';

/** Something to start the game with: given in the data, by names. */
export interface ItemDef {
  kind: ItemKind;
  /** What it is called, without owner or article: "house key", "purse". */
  noun: string;
  icon: string;
  /** Whose it is, by name. None: the household's. */
  owner?: string;
  /** The lock it opens. */
  opens?: string;
  /** The money in it. */
  cash?: number;
  /** How much of it there is to have: sweets. */
  count?: number;
  /** Where it is kept: an object type (the owner's own, if their room has one). None: in the owner's pocket. */
  in?: string;
  /** Who knows where it is to begin with, besides its owner: everyone, everyone but the small children, the adults, or nobody. Default 'all'. */
  known?: 'all' | 'grown' | 'adults' | 'none';
}

export type Place = { at: 'pocket'; who: number } | { at: 'object'; index: number } | { at: 'floor'; level: number; x: number; y: number };

export interface Item {
  id: number;
  kind: ItemKind;
  noun: string;
  icon: string;
  owner: number | null;
  opens: string | null;
  cash: number;
  count: number;
  place: Place;
}

/** The things of a household at the start of a game, each where it is kept, and who knows where that is. */
export function createItems(sim: Sim, defs: readonly ItemDef[]): Item[] {
  const items: Item[] = [];
  const kept: ItemDef[] = [];
  for (const def of defs) {
    const owner = def.owner === undefined ? null : (sim.characters.find((c) => c.name === def.owner) ?? null);
    // What belongs to someone who is not in this game is left out.
    if (def.owner !== undefined && !owner) continue;
    let place: Place | null = owner ? { at: 'pocket', who: owner.id } : null;
    if (def.in !== undefined) {
      const stores = sim.world.objects.filter((o) => o.type.id === def.in);
      const store = (owner ? stores.find((o) => sim.world.roomOf(o)?.owners.includes(owner.name)) : undefined) ?? stores[0];
      place = store ? { at: 'object', index: store.index } : place;
    }
    if (!place) continue;
    const item: Item = { id: items.length, kind: def.kind, noun: def.noun, icon: def.icon, owner: owner ? owner.id : null, opens: def.opens ?? null, cash: def.cash ?? 0, count: def.count ?? 0, place };
    items.push(item);
    kept.push(def);
  }
  sim.items.push(...items);
  items.forEach((item, i) => {
    const known = kept[i]!.known ?? 'all';
    for (const c of sim.characters) {
      const knows = c.id === item.owner || known === 'all' || (known === 'grown' && c.stage !== 'child') || (known === 'adults' && c.stage === 'adult');
      // Their own they are sure of; where the others keep theirs they know well enough.
      if (knows) learn(c.beliefs, { subject: itemSubject(item.id), relation: 'at', object: placeKey(item.place), confidence: c.id === item.owner ? 100 : KNOWN, source: { kind: 'seen' }, tick: sim.tick }, sim.tick);
    }
    if (item.owner !== null && (item.kind === 'sweets' || item.cash > 0)) sim.characters[item.owner]!.counted[item.id] = item.kind === 'sweets' ? item.count : item.cash;
  });
  for (const c of sim.characters) refreshKeys(sim, c);
  return items;
}

/** How sure people are, to begin with, of where the others keep their things. */
export const KNOWN = 70;

/** How many things go in the pockets (section 10.2: space is limited). */
export const POCKETS = 5;

export function samePlace(a: Place, b: Place): boolean {
  if (a.at === 'pocket' && b.at === 'pocket') return a.who === b.who;
  if (a.at === 'object' && b.at === 'object') return a.index === b.index;
  if (a.at === 'floor' && b.at === 'floor') return a.level === b.level && a.x === b.x && a.y === b.y;
  return false;
}

/** A place as the value of a belief: "pocket:2", "object:17", "floor". */
export function placeKey(place: Place): string {
  return place.at === 'pocket' ? `pocket:${place.who}` : place.at === 'object' ? `object:${place.index}` : `floor:${place.level}:${place.x}:${place.y}`;
}

export function placeOfKey(key: string): Place | null {
  const [at, a, b, c] = key.split(':');
  if (at === 'pocket') return { at: 'pocket', who: Number(a) };
  if (at === 'object') return { at: 'object', index: Number(a) };
  if (at === 'floor') return { at: 'floor', level: Number(a), x: Number(b), y: Number(c) };
  return null;
}

export function itemSubject(id: number): string {
  return `item:${id}`;
}

/** "Viktor's wallet", "the house key", "the spare key". */
export function itemName(sim: Sim, item: Item): string {
  const owner = item.owner === null ? null : sim.characters[item.owner];
  return owner ? `${owner.name}'s ${item.noun}` : `the ${item.noun}`;
}

/** "in Viktor's pocket", "in the sideboard", "on the floor". */
export function placeText(sim: Sim, place: Place): string {
  if (place.at === 'pocket') return `in ${sim.characters[place.who]?.name ?? 'someone'}'s pocket`;
  if (place.at === 'object') {
    const object = sim.world.objects[place.index];
    if (!object) return 'somewhere';
    return `${object.type.id === 'flower_bed' || /bed$/.test(object.type.id) ? 'under' : 'in'} ${the(object.type.name)}`;
  }
  const room = sim.world.roomAtTile(place.level, place.x, place.y);
  return room ? `on the ${room.outdoor ? 'ground' : 'floor'} in ${the(room.name.toLowerCase())}` : 'on the floor';
}

export function carried(sim: Sim, c: Character): Item[] {
  return sim.items.filter((i) => i.place.at === 'pocket' && i.place.who === c.id);
}

export function itemsIn(sim: Sim, object: WorldObject): Item[] {
  return sim.items.filter((i) => i.place.at === 'object' && i.place.index === object.index);
}

export function itemsOnFloor(sim: Sim): Item[] {
  return sim.items.filter((i) => i.place.at === 'floor');
}

/** Whether they really have a key to this lock on them. */
export function holdsKey(c: Character, lock: string | null): boolean {
  return lock !== null && c.keys.includes(lock);
}

/** The tiles to stand on to get at a place: at the object, or by the thing on the floor. */
export function tilesOf(sim: Sim, place: Place): TilePos[] {
  if (place.at === 'object') return sim.world.objects[place.index]?.useTiles ?? [];
  if (place.at === 'floor') return [{ level: place.level, x: place.x, y: place.y }];
  const who = sim.characters[place.who];
  if (!who) return [];
  const at = { level: who.level, x: Math.floor(who.x), y: Math.floor(who.y) };
  const tiles: TilePos[] = [];
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) if ((dx !== 0 || dy !== 0) && sim.world.isWalkable(at.level, at.x + dx, at.y + dy)) tiles.push({ level: at.level, x: at.x + dx, y: at.y + dy });
  // Beside them, not on the other side of a wall.
  const near = tiles.filter((t) => sim.world.sees(at.level, t.x + 0.5, t.y + 0.5, who.x, who.y));
  return near.length > 0 ? near : tiles;
}

/** Where they hold a thing to be, if they are sure enough to go by it. */
export function thinksAt(c: Character, item: Item, tick: number): Place | null {
  const belief = findBelief(c.beliefs, itemSubject(item.id), 'at');
  if (!belief || belief.object === 'gone' || confidenceNow(belief, tick) < ACT_ON) return null;
  return placeOfKey(belief.object);
}

/** They know it is not where they thought, and have no idea where it is. */
export function thinksGone(c: Character, item: Item): boolean {
  return findBelief(c.beliefs, itemSubject(item.id), 'at')?.object === 'gone';
}

/** The locks they carry keys to, and those they take themselves to carry keys to: kept on the character for the walking code. */
export function refreshKeys(sim: Sim, c: Character): void {
  const keys = new Set<string>();
  const thought = new Set<string>();
  const mine = placeKey({ at: 'pocket', who: c.id });
  for (const item of sim.items) {
    if (item.opens === null) continue;
    if (item.place.at === 'pocket' && item.place.who === c.id) keys.add(item.opens);
    if (findBelief(c.beliefs, itemSubject(item.id), 'at')?.object === mine) thought.add(item.opens);
  }
  c.keys = [...keys].sort();
  c.keysThought = [...thought].sort();
}

/** Someone learns where a thing is (or, with null, that it is not where they thought). */
export function learnPlace(sim: Sim, c: Character, item: Item, place: Place | null, source: BeliefSource, confidence = 100): boolean {
  const value = place ? placeKey(place) : 'gone';
  // Having no idea where it is stands in the way of nothing: any word of where it is, is news.
  if (place && thinksGone(c, item)) c.beliefs = c.beliefs.filter((b) => !(b.subject === itemSubject(item.id) && b.relation === 'at'));
  const result = learn(c.beliefs, { subject: itemSubject(item.id), relation: 'at', object: value, confidence, source, tick: sim.tick }, sim.tick);
  if (item.opens !== null) refreshKeys(sim, c);
  return result.belief.object === value;
}

/** Moves a thing. Whoever it is taken from or handed to is not told here: see `notice`. */
export function moveItem(sim: Sim, item: Item, place: Place): void {
  const from = item.place;
  item.place = place;
  if (item.opens === null) return;
  for (const p of [from, place]) if (p.at === 'pocket' && sim.characters[p.who]) refreshKeys(sim, sim.characters[p.who]!);
}

/**
 * Puts a thing in someone's pocket. With the pockets full, the least of what
 * they carry is put down where they stand first (section 10.2: space is limited).
 */
export function pocketItem(sim: Sim, c: Character, item: Item): void {
  if (item.place.at === 'pocket' && item.place.who === c.id) return;
  const mine = carried(sim, c);
  if (mine.length >= POCKETS) {
    const out = mine.find((i) => i.kind !== 'key' && i.kind !== 'wallet') ?? mine.find((i) => i.owner !== c.id) ?? mine[0]!;
    const at = tileOf(c);
    moveItem(sim, out, { at: 'floor', level: at.level, x: at.x, y: at.y });
    learnPlace(sim, c, out, out.place, { kind: 'seen' });
    sim.record('dropped', c, `${c.name} has no room in the pockets, and put ${itemName(sim, out)} down.`, {});
  }
  moveItem(sim, item, { at: 'pocket', who: c.id });
  learnPlace(sim, c, item, item.place, { kind: 'seen' });
}

/** Everyone who can see a place sees what is there now: the thing itself, and that what they thought was there is not. */
export function seeItems(sim: Sim, c: Character, place: Place): void {
  const key = placeKey(place);
  for (const item of sim.items) {
    if (samePlace(item.place, place)) learnPlace(sim, c, item, place, { kind: 'seen' });
    else if (findBelief(c.beliefs, itemSubject(item.id), 'at')?.object === key) learnPlace(sim, c, item, null, { kind: 'seen' });
  }
}

/** Whether a key-locked door opens for them. A door someone locked from inside opens only for that person. */
export function opensFor(c: Character, door: Door): boolean {
  return door.lockedBy === c.id || (door.lockedBy === null && holdsKey(c, door.lock));
}

/** Whether a thing is theirs to take: their own, or the household's (which the children may not always touch). */
export function mayTake(c: Character, item: Item): boolean {
  if (item.owner === c.id) return true;
  if (item.owner !== null) return false;
  return c.stage === 'adult' || (item.kind === 'key' && item.opens === 'house');
}

/** Whether a store is theirs to look in: not someone else's wardrobe, not the liquor cabinet for a child (section 6.3). */
export function mayOpen(sim: Sim, c: Character, object: WorldObject): boolean {
  if (object.type.adultsOnly && c.stage !== 'adult') return false;
  const owners = sim.world.roomOf(object)?.owners ?? [];
  return owners.length === 0 || owners.includes(c.name);
}
