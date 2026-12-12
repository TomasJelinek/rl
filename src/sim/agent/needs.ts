import { TICKS_PER_GAME_HOUR } from '../core/calendar.ts';

/** The eight needs (docs/design.md section 4.3). Each runs from 0 (desperate) to 100 (satisfied). */
export const NEEDS = ['hunger', 'thirst', 'bladder', 'bowel', 'energy', 'hygiene', 'fun', 'social'] as const;
export type Need = (typeof NEEDS)[number];
export type Needs = Record<Need, number>;

export interface NeedInfo {
  label: string;
  /** How the character feels when it is low: "Viktor is hungry". */
  low: string;
  /** Hours for a full need to empty while awake. */
  emptiesInHours: number;
  /** How much slower it empties during sleep (0 = not at all). */
  asleep: number;
}

export const NEED_INFO: Record<Need, NeedInfo> = {
  hunger: { label: 'Hunger', low: 'hungry', emptiesInHours: 8, asleep: 0.45 },
  thirst: { label: 'Thirst', low: 'thirsty', emptiesInHours: 5, asleep: 0.22 },
  bladder: { label: 'Bladder', low: 'bursting', emptiesInHours: 5, asleep: 0.25 },
  bowel: { label: 'Bowel', low: 'desperate for the toilet', emptiesInHours: 16, asleep: 0.5 },
  // The design says "about 16 h awake". 18 leaves a little in the tank at bedtime,
  // so a normal day ends in bed and not asleep on the kitchen floor.
  energy: { label: 'Energy', low: 'tired', emptiesInHours: 18, asleep: 0 },
  hygiene: { label: 'Hygiene', low: 'grubby', emptiesInHours: 24, asleep: 0.5 },
  fun: { label: 'Fun', low: 'bored', emptiesInHours: 8, asleep: 0 },
  social: { label: 'Social', low: 'lonely', emptiesInHours: 12, asleep: 0 },
};

/** Below this a need is critical: the character drops what they are doing. */
export const CRITICAL = 15;
/** A critical need counts as dealt with once it is back above this. */
export const RECOVERED = 30;

/** How much a need loses per tick while awake. */
export function decayPerTick(need: Need): number {
  return 100 / (NEED_INFO[need].emptiesInHours * TICKS_PER_GAME_HOUR);
}

/**
 * How much a need matters right now, 0..1. Non-linear: at 80 it barely
 * registers, at 15 it dominates everything (docs/design.md section 5).
 */
export function urgency(value: number): number {
  const lack = Math.min(1, Math.max(0, (100 - value) / 100));
  return Math.pow(lack, 2.5);
}

/** The same, tuned by who it is: the playful bore quickly, loners need little company (section 4.2). */
export function personalRate(
  need: Need,
  who: { stage: string; quirks: readonly string[]; attributes: { endurance: number }; personality: { playfulness: number; extraversion: number } },
): number {
  switch (need) {
    case 'fun':
      return 0.8 + who.personality.playfulness / 250;
    case 'social':
      return 0.6 + who.personality.extraversion / 125;
    case 'energy':
      return (1.24 - who.attributes.endurance * 0.04) * (who.stage === 'child' ? 1.12 : 1);
    case 'hunger':
      return (who.quirks.includes('glutton') ? 1.25 : 1) * (who.stage === 'adult' ? 1 : 1.08);
    default:
      return 1;
  }
}

export function fullNeeds(): Needs {
  return { hunger: 100, thirst: 100, bladder: 100, bowel: 100, energy: 100, hygiene: 100, fun: 100, social: 100 };
}

export function clampNeed(value: number): number {
  return value < 0 ? 0 : value > 100 ? 100 : value;
}
