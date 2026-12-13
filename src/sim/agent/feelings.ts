import { TICKS_PER_GAME_HOUR, TICKS_PER_GAME_MINUTE } from '../core/calendar.ts';
import type { Sim } from '../sim.ts';
import { beginMeltdown, endMeltdown, isFun } from './life.ts';
import { hasQuirk, type Character, type MeltdownStyle, type Role } from './character.ts';
import { NEEDS } from './needs.ts';

/** Shame fades in hours (docs/design.md section 4.7). */
const SHAME_FADE_PER_MINUTE = 8 / 60;
/** Where Stress stands after a meltdown has run its course. */
export const STRESS_AFTER_MELTDOWN = 40;
const SIGHT = 8;
/** How far the family trust each other to begin with, and where lost Trust creeps back to. */
export const START_TRUST = 70;
/** Where a relationship stands when nothing has happened lately. */
export const NATURAL_AFFINITY: Record<Role, number> = { spouse: 60, parent: 50, child: 50, sibling: 20 };

/** How hard things hit this character: the calm and strong-willed shrug more off. */
export function stressFactor(c: Character): number {
  // Teens take everything harder.
  const age = c.stage === 'teen' ? 1.1 : 1;
  return Math.max(0.4, 1.5 - c.personality.calm / 100 - (c.attributes.willpower - 5) * 0.04) * age;
}

/** Raises Stress. At 100 the character melts down. */
export function addStress(sim: Sim, c: Character, amount: number): void {
  if (c.meltdown) return;
  // Someone who has just blown their top is spent: little gets to them for a while.
  const spent = c.moodlets.some((m) => m.id === 'meltdown') ? 0.35 : 1;
  c.stress = Math.min(100, c.stress + amount * stressFactor(c) * spent);
  if (c.stress >= 100) beginMeltdown(sim, c);
}

export function relieve(c: Character, amount: number): void {
  c.stress = Math.max(0, c.stress - amount);
}

export function addShame(c: Character, amount: number): void {
  c.shame = Math.min(100, c.shame + amount);
}

/** Shows a passing reaction over the character's head. */
export function react(sim: Sim, c: Character, icon: string, minutes = 1.5): void {
  c.react = { icon, until: sim.tick + Math.round(minutes * TICKS_PER_GAME_MINUTE) };
}

/** How a meltdown plays out follows personality (section 4.7). */
export function meltdownStyle(c: Character): MeltdownStyle {
  if (hasQuirk(c, 'prankster')) return 'chaos';
  if (c.personality.calm < 35) return 'rage';
  if (c.personality.kindness >= 70) return 'cry';
  if (c.personality.extraversion < 40) return 'hide';
  return 'rage';
}

/** The others who can see this character right now: awake, on the same floor, in line of sight. */
export function witnesses(sim: Sim, c: Character): Character[] {
  const seen: Character[] = [];
  // Nobody at home sees whoever is out, and those who are out do not see each other.
  if (c.away) return seen;
  for (const other of sim.characters) {
    if (other === c || other.away || other.pose.asleep || other.level !== c.level) continue;
    if (Math.hypot(other.x - c.x, other.y - c.y) > SIGHT) continue;
    if (sim.world.sees(c.level, other.x, other.y, c.x, c.y)) seen.push(other);
  }
  return seen;
}

/** Once a game minute: what builds the pressure, and what lets it out. */
export function updateFeelings(sim: Sim, c: Character): void {
  const tick = sim.tick;
  if (c.react && c.react.until <= tick) c.react = null;
  if (c.shame > 0) c.shame = Math.max(0, c.shame - SHAME_FADE_PER_MINUTE);

  if (tick % TICKS_PER_GAME_HOUR === 0) {
    // Time heals: a relationship below where it naturally stands creeps back up (section 4.8).
    for (const relation of Object.values(c.relations)) {
      const natural = NATURAL_AFFINITY[relation.role];
      if (relation.affinity < natural) relation.affinity = Math.min(natural, relation.affinity + (hasQuirk(c, 'grudge-holder') ? 0.25 : 0.5));
      // And so does lost Trust, more slowly: about two points a day.
      if (relation.trust < START_TRUST) relation.trust = Math.min(START_TRUST, relation.trust + 0.08);
    }
  }

  if (c.meltdown) {
    if (tick >= c.meltdown.until) endMeltdown(sim, c);
    return;
  }

  // Unmet needs, waiting about, feeling ill and a low mood all add to the pressure.
  let up = 0;
  for (const need of NEEDS) {
    if (c.alarms[need]) up += 0.3;
    // With a day's work behind them, only what is bad enough to wake them is felt in their sleep.
    else if (c.needs[need] < 30 && !(sim.life && c.pose.asleep)) up += 0.075;
  }
  if (c.task?.phase === 'waiting') up += 0.6;
  if (c.sick) up += 0.03;
  if (c.mood < 0) up += 0.04;
  if (up > 0) addStress(sim, c, up);

  // Rest and fun let it out again, and so does simply being left alone.
  let down = 0.01;
  if (c.pose.asleep) down += 0.05;
  else if (c.task?.phase === 'doing' && isFun(sim, c)) down += 0.06;
  relieve(c, down);
}

export function meltdownTicks(sim: Sim): number {
  return Math.round((2.5 + sim.rng.next()) * TICKS_PER_GAME_HOUR);
}
