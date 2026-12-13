/**
 * Pacing and trouble (docs/design.md sections 12, 13.1 and 13.5): the
 * trouble budget that keeps disasters apart, the Director who stirs things
 * when life has been calm for too long, siblings who come to blows, and a
 * fire that spreads until someone puts it out.
 *
 * An event only changes the world. How the family takes it is not scripted.
 */
import type { Character } from '../agent/character.ts';
import { addShame, addStress, react, relieve } from '../agent/feelings.ts';
import { addMoodlet, endTask } from '../agent/life.ts';
import { QUIET, startWalk, stopWalking } from '../agent/walk.ts';
import { TICKS_PER_GAME_HOUR, TICKS_PER_GAME_MINUTE } from '../core/calendar.ts';
import { capitalise, the } from '../core/text.ts';
import { wronged } from '../mind/mind.ts';
import { remember } from '../mind/memory.ts';
import { commit, punish } from '../mind/secrets.ts';
import { person, type Thought } from '../mind/thought.ts';
import type { EventKind, Sim } from '../sim.ts';
import { speak } from '../talk/speech.ts';
import type { TilePos, WorldObject } from '../world/types.ts';
import { isGreatDay } from './growth.ts';

const MINUTE = TICKS_PER_GAME_MINUTE;
const HOUR = TICKS_PER_GAME_HOUR;

/** What each kind of trouble takes out of the budget (section 12). */
const TROUBLE: Partial<Record<EventKind, number>> = {
  meltdown: 35,
  row: 8,
  prank: 6,
  mishap: 8,
  sick: 8,
  accident: 6,
  collapsed: 8,
  broke: 5,
  caught: 6,
  'locked-out': 10,
  scuffle: 20,
  fire: 40,
  director: 15,
};

export interface Fire {
  object: number;
  since: number;
}

export interface FireRole {
  role: 'fight' | 'flee' | 'freeze' | 'watch';
  stage: 'water' | 'douse';
}

/** Things that do not burn. */
const FIREPROOF = new Set(['sink', 'bathtub', 'shower', 'toilet', 'fridge', 'flower_bed', 'trampoline', 'weights', 'bench', 'washing_machine', 'dishwasher', 'mirror']);
const TAPS = ['sink', 'bathtub', 'shower'];

function about(c: Character): boolean {
  return c.away === null && !c.pose.asleep && !c.meltdown;
}

function say(sim: Sim, c: Character, act: Thought['act'], kind: string, tone: Thought['tone'], to: Character | null = null): void {
  if (sim.lang && about(c)) speak(sim, c, [{ act, kind, tone, content: { subject: person(c.id), verb: 'be' } }], to ? { to } : {});
}

/** Every event passes through here: trouble draws on the budget. */
export function noteTrouble(sim: Sim, kind: EventKind): void {
  if (!sim.life) return;
  const cost = TROUBLE[kind];
  if (!cost) return;
  sim.family.trouble = Math.min(100, sim.family.trouble + cost);
  // Small trouble fills the budget; only the big kind starts the quiet over.
  if (cost >= 15) sim.family.quietSince = sim.tick;
}

/**
 * How ready fresh trouble is to start by itself: above 1 when life has been
 * quiet, well below when the household is already in the middle of something.
 * The slider moves it too. Without the week's data it is always 1.
 */
export function calm(sim: Sim): number {
  if (!sim.life) return 1;
  const budget = Math.max(0.2, Math.min(1.3, 1.3 - sim.family.trouble / 45));
  return budget * (0.5 + sim.family.director);
}

/** Why a thing cannot be used just now, or null: no power, a storm outside, or it is on fire. */
export function blockedNow(sim: Sim, object: WorldObject): string | null {
  if (!sim.life) return null;
  const family = sim.family;
  if (family.fires.some((f) => f.object === object.index)) return 'it is on fire';
  if (family.powerOut > sim.tick && object.type.electric) return 'the power is out';
  if (family.storm > sim.tick && sim.world.roomOf(object)?.outdoor) return 'there is a storm outside';
  return null;
}

// ---------------------------------------------------------------------------
// The Director
// ---------------------------------------------------------------------------

function tension(sim: Sim): number {
  const home = sim.characters.filter((c) => c.away === null);
  if (home.length === 0) return 100;
  const stress = home.reduce((sum, c) => sum + c.stress, 0) / home.length;
  const cases = sim.characters.reduce((sum, c) => sum + c.cases.length, 0);
  return stress + home.filter((c) => c.meltdown).length * 30 + cases * 5;
}

function stopUsers(sim: Sim, test: (object: WorldObject) => boolean): void {
  for (const c of sim.characters) {
    const object = c.task?.object == null ? null : sim.world.objects[c.task.object]!;
    if (!object || !test(object)) continue;
    endTask(sim, c, false);
    react(sim, c, '😮');
  }
}

function direct(sim: Sim): void {
  const family = sim.family;
  const rng = sim.rng;
  const world = sim.world;
  const first = sim.characters.find(about) ?? sim.characters[0]!;
  const events: { id: string; run: () => string }[] = [];
  const fridge = world.objects.find((o) => o.type.id === 'fridge' && !o.broken && o.type.breakable);
  if (fridge) events.push({ id: 'fridge', run: () => ((fridge.broken = true), 'The fridge has broken down.') });
  const pipe = world.objects.find((o) => TAPS.includes(o.type.id) && !o.broken && world.roomOf(o)?.bathroom);
  if (pipe) {
    events.push({
      id: 'pipe',
      run: () => {
        const room = world.roomOf(pipe);
        if (pipe.type.breakable) pipe.broken = true;
        for (const other of world.objects) if (world.roomOf(other) === room) other.dirt = Math.min(100, other.dirt + 35);
        return `A pipe has burst in ${the(room?.name ?? 'bathroom')}.`;
      },
    });
  }
  events.push({
    id: 'power',
    run: () => {
      family.powerOut = sim.tick + (120 + rng.int(90)) * MINUTE;
      stopUsers(sim, (o) => o.type.electric === true);
      return 'The power has gone out.';
    },
  });
  events.push({
    id: 'storm',
    run: () => {
      family.storm = sim.tick + (180 + rng.int(120)) * MINUTE;
      stopUsers(sim, (o) => world.roomOf(o)?.outdoor === true);
      return 'A storm is coming in. Nothing to be done in the garden for a while.';
    },
  });
  const pupil = sim.characters.find((c) => sim.life!.jobs[c.name]?.kind === 'school' && c.report === null);
  if (pupil) {
    events.push({
      id: 'letter',
      run: () => {
        pupil.report = { good: rng.next() < 0.4, letter: true, tick: sim.tick, hidden: false };
        return `A letter has come from ${pupil.name}'s school.`;
      },
    });
  }
  const fresh = events.filter((e) => e.id !== family.lastEvent);
  const event = fresh[rng.int(fresh.length)]!;
  family.lastEvent = event.id;
  sim.record('director', first, event.run(), {});
}

function updateDirector(sim: Sim): void {
  const family = sim.family;
  const hour = sim.date.hour;
  family.trouble = Math.max(0, family.trouble - 2);
  if (hour < 8 || hour >= 20) return;
  // Calm for too long: something happens. In a crisis the Director holds back.
  const quiet = (sim.tick - family.quietSince) / HOUR;
  const need = 66 - 54 * family.director;
  if (quiet < need || family.trouble >= 12 || tension(sim) >= 45 || family.fires.length > 0) return;
  if (family.powerOut > sim.tick || family.storm > sim.tick || !sim.characters.some(about)) return;
  direct(sim);
}

// ---------------------------------------------------------------------------
// Scuffles (section 13.1)
// ---------------------------------------------------------------------------

/** A row between siblings may come to blows, a moment later. */
export function afterRow(sim: Sim, a: Character, b: Character): void {
  if (!sim.life || sim.family.scuffle) return;
  if (a.stage === 'adult' || b.stage === 'adult' || a.relations[b.id]?.role !== 'sibling' || !about(a) || !about(b)) return;
  const chance = (0.12 + (a.stress + b.stress) / 500 + (100 - a.personality.calm - b.personality.calm) / 600) * calm(sim);
  if (sim.rng.next() < chance) sim.family.scuffle = [a.id, b.id];
}

function scuffle(sim: Sim, a: Character, b: Character): void {
  if (!about(a) || !about(b) || a.level !== b.level || Math.hypot(a.x - b.x, a.y - b.y) > 4) return;
  const rng = sim.rng;
  const power = (c: Character): number => c.attributes.strength + c.attributes.agility * 0.7 + c.attributes.endurance * 0.5 + c.skills.fitness * 0.3 + c.stress / 25 + rng.next() * 4;
  const pa = power(a);
  const pb = power(b);
  const [winner, loser] = pa >= pb ? [a, b] : [b, a];
  const even = Math.abs(pa - pb) < 1.2;
  for (const c of [a, b]) {
    if (c.task) endTask(sim, c, false);
    stopWalking(c);
    react(sim, c, '💢', 2);
  }
  // Someone grown-up who hears it pulls them apart, and grounds both.
  const parent = sim.characters.find((p) => p.stage === 'adult' && about(p) && p.level === a.level && Math.hypot(p.x - a.x, p.y - a.y) < 9 && a.relations[p.id]?.role === 'parent');
  let text = `${a.name} and ${b.name} came to blows. `;
  if (even) {
    text += 'Neither got the better of it.';
    for (const [c, other] of [[a, b], [b, a]] as const) {
      addMoodlet(sim, c, { id: 'scuffle', label: 'fought it out', value: 3, hours: 4 });
      relieve(c, 10);
      const relation = c.relations[other.id];
      if (relation) relation.affinity = Math.min(100, relation.affinity + 5);
    }
  } else {
    text += `${loser.name} got the worst of it.`;
    addShame(loser, 18);
    if (rng.next() < 0.35) addMoodlet(sim, loser, { id: 'black-eye', label: 'has a black eye', value: -3, hours: 72 });
    else addMoodlet(sim, loser, { id: 'scuffle', label: 'lost a scuffle', value: -5, hours: 6 });
    if (winner.personality.calm < 50) relieve(winner, 15);
    for (const [c, other] of [[a, b], [b, a]] as const) {
      const relation = c.relations[other.id];
      if (relation) relation.affinity = Math.max(-100, relation.affinity - 8);
    }
    if (!parent) wronged(sim, loser, winner, 'hit', -14, `${winner.name} hit ${loser.name}.`);
  }
  sim.record('scuffle', a, text, { person: b.id });
  if (!parent) return;
  say(sim, parent, 'Request', 'stop-it', 'angry');
  sim.record('separated', parent, `${parent.name} pulled ${a.name} and ${b.name} apart.`, { person: a.id });
  punish(sim, parent, a);
  punish(sim, parent, b);
}

// ---------------------------------------------------------------------------
// Fire (section 13.5)
// ---------------------------------------------------------------------------

export function burning(sim: Sim, object: WorldObject): boolean {
  return sim.family.fires.some((f) => f.object === object.index);
}

/** Sets a thing alight. Whoever was at it lets go. */
export function ignite(sim: Sim, object: WorldObject, by: Character | null): void {
  if (!sim.life || burning(sim, object) || FIREPROOF.has(object.type.id)) return;
  const family = sim.family;
  const first = family.fires.length === 0;
  family.fires.push({ object: object.index, since: sim.tick });
  if (by && family.fireBy === null) family.fireBy = by.id;
  stopUsers(sim, (o) => o === object);
  sim.record('fire', by ?? sim.characters[0]!, first ? `${capitalise(the(object.type.name))} is on fire!` : `The fire has spread to ${the(object.type.name)}.`, { object: object.index });
}

function near(c: Character, object: WorldObject): number {
  return c.level === object.level ? Math.hypot(c.x - (object.x + 0.5), c.y - (object.y + 0.5)) : 99;
}

function standBy(sim: Sim, object: WorldObject): TilePos[] {
  const tiles: TilePos[] = [...object.useTiles];
  for (let dx = -1; dx <= object.type.w; dx++) {
    for (let dy = -1; dy <= object.type.h; dy++) {
      const t = { level: object.level, x: object.x + dx, y: object.y + dy };
      if (sim.world.isWalkable(t.level, t.x, t.y) && !tiles.some((o) => o.x === t.x && o.y === t.y)) tiles.push(t);
    }
  }
  return tiles;
}

function at(c: Character, tiles: readonly TilePos[]): boolean {
  return tiles.some((t) => t.level === c.level && t.x === Math.floor(c.x) && t.y === Math.floor(c.y));
}

function outside(sim: Sim): TilePos[] {
  const exit = sim.life!.exit;
  const tiles: TilePos[] = [];
  for (let dx = -3; dx <= 3; dx++) {
    for (let dy = -3; dy <= 0; dy++) {
      const t = { level: exit.level, x: exit.x + dx, y: exit.y + dy };
      if ((dx !== 0 || dy !== 0) && sim.world.isWalkable(t.level, t.x, t.y) && sim.world.roomAtTile(t.level, t.x, t.y)?.outdoor) tiles.push(t);
    }
  }
  return tiles.length > 0 ? tiles : [exit];
}

function putOut(sim: Sim, object: WorldObject, by: Character | null): void {
  const family = sim.family;
  const fire = family.fires.find((f) => f.object === object.index);
  if (!fire) return;
  family.fires = family.fires.filter((f) => f !== fire);
  object.dirt = Math.max(object.dirt, 70);
  // What burnt for long is past saving.
  if (sim.tick - fire.since >= 12 * MINUTE) burnOut(sim, object);
  if (by) sim.record('doused', by, `${by.name} put out ${the(object.type.name)}.`, { object: object.index });
}

function burnOut(sim: Sim, object: WorldObject): void {
  object.broken = true;
  object.dirt = 100;
  const culprit = sim.family.fireBy === null ? null : sim.characters[sim.family.fireBy]!;
  // Somebody will want to know who did that (section 8.5).
  if (culprit) commit(sim, culprit, 'broke', object, undefined, false);
}

/** What each does about it follows who they are (section 13.5). */
function roleOf(sim: Sim, c: Character): FireRole['role'] {
  if (c.personality.calm < 30 && sim.rng.next() < 0.4) return 'freeze';
  if (c.stage === 'adult') return c.attributes.willpower >= 5 || isGreatDay(sim, c) ? 'fight' : 'flee';
  if (c.stage === 'teen') return c.personality.calm >= 40 && sim.rng.next() < 0.5 ? 'fight' : 'flee';
  return c.personality.curiosity >= 80 ? 'watch' : 'flee';
}

function act(sim: Sim, c: Character, role: FireRole): void {
  const family = sim.family;
  const fires = family.fires.map((f) => sim.world.objects[f.object]!).sort((a, b) => near(c, a) - near(c, b) || a.index - b.index);
  const fire = fires[0]!;
  // Nothing else gets decided while it burns.
  c.idleUntil = sim.tick + 2 * MINUTE;
  if (c.task) endTask(sim, c, false);
  if (c.route.length > 0 || c.wait > 0 || c.activity !== 'idle') return;
  if (role.role === 'freeze') {
    addStress(sim, c, 2);
    react(sim, c, '😱');
    return;
  }
  if (role.role === 'watch' && near(c, fire) >= 3) {
    react(sim, c, '😮');
    return;
  }
  if (role.role === 'fight') {
    if (role.stage === 'water') {
      const taps = sim.world.objects.filter((o) => TAPS.includes(o.type.id) && !o.broken && !burning(sim, o)).sort((a, b) => Math.abs(a.level - c.level) * 40 + Math.hypot(a.x - c.x, a.y - c.y) - (Math.abs(b.level - c.level) * 40 + Math.hypot(b.x - c.x, b.y - c.y)) || a.index - b.index);
      const tap = taps[0];
      if (tap && !at(c, tap.useTiles) && startWalk(sim.world, c, tap.useTiles, null, QUIET)) return;
      c.wait = MINUTE / 2;
      role.stage = 'douse';
      return;
    }
    const tiles = standBy(sim, fire);
    if (!at(c, tiles)) {
      if (!startWalk(sim.world, c, tiles, null, QUIET)) role.role = 'flee';
      return;
    }
    role.stage = 'water';
    if (sim.rng.next() < 0.25) addMoodlet(sim, c, { id: 'singed', label: 'singed eyebrows', value: -2, hours: 72 });
    if (sim.rng.next() < 0.5 + c.attributes.agility * 0.03 + c.skills.handiness * 0.02 + (isGreatDay(sim, c) ? 0.3 : 0)) {
      putOut(sim, fire, c);
      family.fireFought = c.id;
    } else react(sim, c, '😰');
    return;
  }
  // Out of the house, and stay there.
  const safe = outside(sim);
  if (!at(c, safe)) startWalk(sim.world, c, safe, null, QUIET);
}

function updateFires(sim: Sim): void {
  const family = sim.family;
  const world = sim.world;
  if (family.fires.length === 0) return;
  // The brigade comes when it is past what a bucket can do.
  const oldest = Math.min(...family.fires.map((f) => f.since));
  if (family.brigade === 0 && (family.fires.length >= 3 || sim.tick - oldest >= 15 * MINUTE)) {
    family.brigade = sim.tick + 15 * MINUTE;
    const caller = sim.characters.find((c) => about(c) && c.stage !== 'child' && c.fire !== null) ?? sim.characters.find(about);
    if (caller) sim.record('brigade-called', caller, `${caller.name} called the fire brigade.`, {});
  }
  if (family.brigade !== 0 && sim.tick >= family.brigade) {
    for (const fire of [...family.fires]) putOut(sim, world.objects[fire.object]!, null);
    sim.record('brigade', sim.characters.find(about) ?? sim.characters[0]!, 'The fire brigade put the fire out.', {});
  }
  // It burns what it has, and reaches for what stands next to it.
  for (const fire of [...family.fires]) {
    const object = world.objects[fire.object]!;
    if (sim.tick - fire.since >= 25 * MINUTE) {
      family.fires = family.fires.filter((f) => f !== fire);
      burnOut(sim, object);
      sim.record('burnt-out', sim.characters[0]!, `${capitalise(the(object.type.name))} is burnt out.`, { object: object.index });
      continue;
    }
    if (family.fires.length >= 6 || sim.rng.next() >= 0.05) continue;
    const next = world.objects.filter((o) => o.level === object.level && !o.hidden && !o.broken && !burning(sim, o) && !FIREPROOF.has(o.type.id) && Math.hypot(o.x - object.x, o.y - object.y) <= 2.5);
    if (next.length > 0) ignite(sim, next[sim.rng.int(next.length)]!, null);
  }
  if (family.fires.length === 0) {
    fireOver(sim);
    return;
  }
  // Who knows of it, and what they do.
  const burningNow = family.fires.map((f) => world.objects[f.object]!);
  for (const c of sim.characters) {
    // The last of it may just have been put out.
    if (family.fires.length === 0) break;
    if (c.away || c.meltdown) continue;
    const close = burningNow.some((o) => near(c, o) <= 8 && world.sees(c.level, c.x, c.y, o.x + 0.5, o.y + 0.5));
    if (c.pose.asleep) {
      // Smoke wakes whoever sleeps nearby; a shout wakes the light sleepers.
      const smoke = burningNow.some((o) => near(c, o) <= 6) && sim.tick - oldest >= 4 * MINUTE;
      if (smoke || (family.fireAlarm && c.attributes.perception >= 5)) endTask(sim, c, false);
      continue;
    }
    if (c.fire === null) {
      if (!close && !family.fireAlarm) continue;
      c.fire = { role: roleOf(sim, c), stage: 'water' };
      c.outing = c.outing?.kind === 'shop' ? null : c.outing;
      if (!family.fireAlarm) {
        family.fireAlarm = true;
        say(sim, c, 'Complain', 'fire', 'afraid');
      }
    }
    act(sim, c, c.fire);
  }
  if (family.fires.length === 0) fireOver(sim);
}

function fireOver(sim: Sim): void {
  const family = sim.family;
  const by = family.fireBy === null ? null : sim.characters[family.fireBy]!;
  const hero = family.fireFought === null ? null : sim.characters[family.fireFought]!;
  for (const c of sim.characters) {
    if (c.fire === null) continue;
    c.fire = null;
    c.idleUntil = sim.tick;
    addStress(sim, c, 8);
    addMoodlet(sim, c, { id: 'fire', label: 'there was a fire in the house', value: -5, hours: 6 });
    if (by && by !== c) remember(c.recall, { tick: sim.tick, what: 'fire', actor: by.id, target: null, where: null, weight: -12, source: 'own', text: `${by.name} set the house on fire.` }, c.id);
  }
  if (by) {
    addShame(by, 25);
    addMoodlet(sim, by, { id: 'fire-guilt', label: 'set the house on fire', value: -8, hours: 12 });
  }
  if (hero) addMoodlet(sim, hero, { id: 'hero', label: 'put the fire out', value: 8, hours: 12 });
  const how = family.brigade !== 0 && sim.tick >= family.brigade ? 'The fire brigade saw to it.' : hero ? `${hero.name} put it out.` : 'It burnt itself out.';
  sim.record('fire-out', hero ?? by ?? sim.characters[0]!, `The fire is out. ${how}`, {});
  family.fireBy = null;
  family.fireFought = null;
  family.fireAlarm = false;
  family.brigade = 0;
}

/** Once a game minute. */
export function updateTrouble(sim: Sim): void {
  if (!sim.life) return;
  const family = sim.family;
  const first = sim.characters.find(about) ?? sim.characters[0]!;
  if (family.powerOut !== 0 && sim.tick >= family.powerOut) {
    family.powerOut = 0;
    sim.record('power', first, 'The power is back.', {});
  }
  if (family.storm !== 0 && sim.tick >= family.storm) {
    family.storm = 0;
    sim.record('storm', first, 'The storm has passed.', {});
  }
  const pair = family.scuffle;
  if (pair) {
    family.scuffle = null;
    scuffle(sim, sim.characters[pair[0]]!, sim.characters[pair[1]]!);
  }
  updateFires(sim);
  if (sim.tick % HOUR === 0) updateDirector(sim);
}
