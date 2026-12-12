import type { Sim } from '../sim.ts';
import type { WorldObject } from '../world/types.ts';
import type { ActionDef, ActivityGroup, Stage } from './actions.ts';
import type { Character, Role } from './character.ts';

/**
 * Who likes doing what with whom (docs/design.md section 4.9). Each rule
 * multiplies the score of an activity when someone fitting is already at it
 * in the same room. The first rule that fits wins, so a new preference costs
 * one line.
 */
export interface CompanyRule {
  group: ActivityGroup;
  /** What the companion is to the character. Any, if left out. */
  role?: Role;
  /** The character's own life stage. Any, if left out. */
  stage?: Stage;
  factor: number;
}

export const COMPANY: readonly CompanyRule[] = [
  // Meals are better together.
  { group: 'meal', factor: 1.3 },
  // Siblings play together; parents watch as a couple.
  { group: 'screen', role: 'sibling', factor: 1.3 },
  { group: 'screen', role: 'spouse', factor: 1.3 },
  { group: 'screen', factor: 1.1 },
  // A teen wants to be left alone with a hobby; others do not mind much.
  { group: 'hobby', stage: 'teen', factor: 0.7 },
  { group: 'hobby', factor: 0.9 },
  // Spouses share a bed. Nobody else wants company in theirs.
  { group: 'sleep', role: 'spouse', factor: 1.15 },
  { group: 'sleep', factor: 0.5 },
];

/** The people already doing something of the same kind in the object's room. */
export function companions(sim: Sim, c: Character, object: WorldObject, group: ActivityGroup): Character[] {
  const world = sim.world;
  const room = world.roomOf(object);
  const found: Character[] = [];
  for (const other of sim.characters) {
    const task = other.task;
    if (other === c || !task || task.object === null) continue;
    const theirs = world.objects[task.object]!;
    if (group === 'sleep' ? theirs !== object : world.roomOf(theirs) !== room) continue;
    if (sim.catalog.find(theirs.type.id, task.action)?.group === group) found.push(other);
  }
  return found;
}

/** The multiplier company puts on an activity's score. 1 when nobody is there. */
export function companyFactor(sim: Sim, c: Character, object: WorldObject, action: ActionDef): number {
  if (!action.group) return 1;
  const others = companions(sim, c, object, action.group);
  if (others.length === 0) return 1;
  let best = 1;
  let bestDistance = 0;
  for (const other of others) {
    const relation = c.relations[other.id];
    const rule = COMPANY.find(
      (r) => r.group === action.group && (r.role === undefined || r.role === relation?.role) && (r.stage === undefined || r.stage === c.stage),
    );
    if (!rule) continue;
    let factor = rule.factor;
    // The outgoing want company more, loners less.
    const outgoing = c.personality.extraversion / 100;
    if (factor >= 1) factor = 1 + (factor - 1) * (0.5 + outgoing);
    else if (action.group === 'hobby') factor = Math.min(1.2, factor + (outgoing - 0.5) * 0.6);
    // Low Affinity after a quarrel turns the preference round.
    if ((relation?.affinity ?? 0) < 0) factor = factor >= 1 ? 1 / factor : factor * 0.8;
    if (Math.abs(factor - 1) > bestDistance) {
      bestDistance = Math.abs(factor - 1);
      best = factor;
    }
  }
  return best;
}
