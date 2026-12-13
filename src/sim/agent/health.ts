import { calm, ignite } from '../family/director.ts';
import { isGreatDay } from '../family/growth.ts';
import { TICKS_PER_GAME_HOUR, TICKS_PER_GAME_MINUTE } from '../core/calendar.ts';
import { the } from '../core/text.ts';
import type { Sim } from '../sim.ts';
import type { WorldObject } from '../world/types.ts';
import { DIRTY, type MishapKind } from './actions.ts';
import { energyState, type Character, type SicknessKind } from './character.ts';
import { addShame, addStress, react, witnesses } from './feelings.ts';
import { addMoodlet, retch } from './life.ts';
import type { Need } from './needs.ts';
import { commit, embarrass } from '../mind/secrets.ts';
import { person, thing } from '../mind/thought.ts';

interface SicknessInfo {
  /** "Tom has ..." */
  label: string;
  hours: number;
  mood: number;
  /** How much faster needs run down while it lasts. */
  rates: Partial<Record<Need, number>>;
  /** Bouts of being sick. */
  retches: boolean;
  /** Chance of passing it on, per bout, to each person close by. */
  catching: number;
}

/** The ailments of section 4.3. Nobody dies of any of them. */
export const SICKNESS: Record<SicknessKind, SicknessInfo> = {
  stomach: { label: 'an upset stomach', hours: 5, mood: -8, rates: { hunger: 0.5, energy: 1.2 }, retches: true, catching: 0 },
  runs: { label: 'the runs', hours: 5, mood: -8, rates: { bowel: 5, thirst: 1.5 }, retches: false, catching: 0 },
  bug: { label: 'a stomach bug', hours: 14, mood: -12, rates: { hunger: 0.5, energy: 1.3 }, retches: true, catching: 0.1 },
  cold: { label: 'a cold', hours: 30, mood: -6, rates: { energy: 1.3 }, retches: false, catching: 0.04 },
  hangover: { label: 'a hangover', hours: 5, mood: -8, rates: { thirst: 1.8, energy: 1.2 }, retches: false, catching: 0 },
};

/** Chance per person per game hour of coming down with something out of the blue. */
const COLD_PER_HOUR = 0.002;
const BUG_PER_HOUR = 0.0006;
const CLOSE = 3;

export function sickRate(c: Character, need: Need): number {
  return c.sick ? (SICKNESS[c.sick.kind].rates[need] ?? 1) : 1;
}

export function fallSick(sim: Sim, c: Character, kind: SicknessKind, hours = SICKNESS[kind].hours): boolean {
  if (c.sick) return false;
  const info = SICKNESS[kind];
  c.sick = { kind, until: sim.tick + hours * TICKS_PER_GAME_HOUR, nextBout: sim.tick + (10 + sim.rng.int(30)) * TICKS_PER_GAME_MINUTE };
  addMoodlet(sim, c, { id: 'sick', label: `has ${info.label}`, value: info.mood, hours });
  sim.record('sick', c, `${c.name} has ${info.label}.`, {});
  return true;
}

/** Once a game minute: bouts, passing it on, getting better, and catching something new. */
export function updateHealth(sim: Sim, c: Character): void {
  const tick = sim.tick;
  const sick = c.sick;
  if (sick) {
    const info = SICKNESS[sick.kind];
    if (tick >= sick.until) {
      c.sick = null;
      sim.record('well', c, `${c.name} is over ${info.label}.`, {});
    } else if (tick >= sick.nextBout) {
      sick.nextBout = tick + (80 + sim.rng.int(100)) * TICKS_PER_GAME_MINUTE;
      if (info.retches) retch(sim, c);
      else if (sick.kind === 'cold' && !c.pose.asleep) react(sim, c, '🤧');
      if (info.catching > 0) {
        for (const other of sim.characters) {
          if (other === c || other.sick || other.level !== c.level) continue;
          if (Math.hypot(other.x - c.x, other.y - c.y) > CLOSE) continue;
          if (sim.rng.next() < info.catching) fallSick(sim, other, sick.kind);
        }
      }
    }
  } else if (tick % TICKS_PER_GAME_HOUR === 0) {
    const roll = sim.rng.next();
    if (roll < BUG_PER_HOUR) fallSick(sim, c, 'bug');
    else if (roll < BUG_PER_HOUR + COLD_PER_HOUR) fallSick(sim, c, 'cold');
  }
}

/** What the food does once it is down (section 4.3): the bin is a gamble. */
export function afterEating(sim: Sim, c: Character, source: WorldObject, food: string): void {
  c.lastFood = { food, tick: sim.tick };
  if (c.likes.includes(food)) addMoodlet(sim, c, { id: 'taste', label: `loved the ${food}`, value: 4, hours: 2 });
  else if (c.hates.includes(food)) addMoodlet(sim, c, { id: 'taste', label: `had to eat ${food === 'bin' ? 'out of the bin' : food}`, value: -4, hours: 2 });
  const roll = sim.rng.next();
  if (food === 'bin') {
    if (roll < 0.4) fallSick(sim, c, 'stomach');
    else if (roll < 0.65) fallSick(sim, c, 'runs');
  } else if (source.dirt >= DIRTY) {
    if (roll < 0.2) fallSick(sim, c, 'stomach');
  } else if (food === 'leftovers' && roll < 0.06) {
    fallSick(sim, c, 'runs');
  }
}

/** Jumping about on a full stomach. */
export function afterExertion(sim: Sim, c: Character): void {
  const ate = c.lastFood;
  if (!ate || sim.tick - ate.tick > 45 * TICKS_PER_GAME_MINUTE) return;
  if ((ate.food === 'cake' || ate.food === 'meal') && sim.rng.next() < 0.35) {
    if (fallSick(sim, c, 'stomach', 2)) c.sick!.nextBout = sim.tick;
  }
}

const MISHAP_CHANCE: Record<MishapKind, number> = { burn: 0.05, drop: 0.02, shock: 0.02, flood: 0.04 };

/** How likely something goes wrong: the stressed, the sleepy and the unskilled are clumsy (section 4.7). */
export function mishapChance(c: Character, kind: MishapKind): number {
  let chance = MISHAP_CHANCE[kind];
  if (c.stress >= 25) chance *= 2;
  const energy = energyState(c);
  if (energy === 'sleepy' || energy === 'exhausted') chance *= 2;
  if (kind === 'burn') chance *= Math.max(0.3, 1.6 - c.skills.cooking * 0.14);
  if (kind === 'drop' && c.stage === 'child') chance *= 2;
  if (kind === 'flood' && c.attributes.perception <= 4) chance *= 2.5;
  if (kind === 'shock') chance = (10 - c.skills.handiness) * 0.02 * (c.stress >= 25 ? 1.5 : 1);
  return chance;
}

/**
 * Rolls for a mishap at the end of an action. Returns true if it happened.
 * A botched repair leaves the thing broken.
 */
export function rollMishap(sim: Sim, c: Character, object: WorldObject, kind: MishapKind): boolean {
  // On a great day nothing goes wrong; and trouble keeps its distance from trouble (section 12).
  if (isGreatDay(sim, c)) return false;
  if (sim.rng.next() >= mishapChance(c, kind) * calm(sim)) return false;
  const name = the(object.type.name);
  switch (kind) {
    case 'burn':
      object.dirt = Math.min(100, object.dirt + 50);
      addMoodlet(sim, c, { id: 'burnt', label: 'burnt the food', value: -6, hours: 3 });
      embarrass(sim, c, 'burnt', { subject: person(c.id), verb: 'burn', object: thing('the:food'), time: 'past' }, `${c.name} burnt the food.`, -22);
      sim.record('mishap', c, `${c.name} burnt the food on ${name}.`, { object: object.index });
      break;
    case 'drop':
      object.dirt = Math.min(100, object.dirt + 45);
      addMoodlet(sim, c, { id: 'dropped', label: 'dropped the plate', value: -3, hours: 2 });
      embarrass(sim, c, 'dropped', { subject: person(c.id), verb: 'drop', object: thing('the:plate'), time: 'past' }, `${c.name} dropped the plate.`, -22);
      sim.record('mishap', c, `${c.name} dropped the plate. Food everywhere.`, { object: object.index });
      break;
    case 'flood': {
      const room = sim.world.roomOf(object);
      for (const other of sim.world.objects) if (sim.world.roomOf(other) === room) other.dirt = Math.min(100, other.dirt + 35);
      addMoodlet(sim, c, { id: 'flood', label: 'flooded the bathroom', value: -5, hours: 3 });
      sim.record('mishap', c, `${c.name} let ${name} run over. The bathroom is under water.`, { object: object.index });
      // Whoever wades in next will want to know who did that (section 8.5).
      commit(sim, c, 'flooded', object, undefined, false);
      break;
    }
    case 'shock':
      addMoodlet(sim, c, { id: 'shock', label: `got a shock from ${name}`, value: -10, hours: 3 });
      sim.record('mishap', c, `${c.name} got a shock from ${name}. It is still broken.`, { object: object.index });
      break;
  }
  // Now and then it does not stop at burnt food or a spark (section 13.5).
  if (sim.life && (kind === 'burn' || kind === 'shock') && sim.rng.next() < (kind === 'burn' ? 0.2 : 0.1)) ignite(sim, object, c);
  react(sim, c, kind === 'shock' ? '⚡' : '😱', 2);
  addStress(sim, c, kind === 'shock' ? 12 : 6);
  if (witnesses(sim, c).length > 0) addShame(c, 8);
  return true;
}
