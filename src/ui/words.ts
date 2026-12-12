import { energyState, type Character, type MeltdownStyle, type Quirk } from '../sim/agent/character.ts';
import { SICKNESS } from '../sim/agent/health.ts';
import { MELTDOWN_ICON } from '../sim/agent/life.ts';

/**
 * Words and small pictures for how someone is. No page code here, so all of it
 * can be tested.
 */

/** The steps of the Stress table (docs/design.md section 4.7). */
export const STRESS_STEPS = [25, 50, 75] as const;

/** A word for Stress between 0 and 100, one per row of the table in section 4.7. */
export function stressWord(stress: number): string {
  if (stress >= 100) return 'melting down';
  if (stress >= 75) return 'at breaking point';
  if (stress >= 50) return 'fed up';
  if (stress >= 25) return 'on edge';
  return 'calm';
}

/** A word for Shame between 0 and 100. */
export function shameWord(shame: number): string {
  if (shame >= 70) return 'mortified';
  if (shame >= 40) return 'embarrassed';
  if (shame >= 15) return 'sheepish';
  return 'at ease';
}

/** The face that goes with a mood between -100 and +100. */
export function moodFace(mood: number): string {
  if (mood >= 60) return '😄';
  if (mood >= 25) return '🙂';
  if (mood >= -10) return '😐';
  if (mood >= -40) return '😕';
  return '😣';
}

export const MELTDOWN_ICONS = MELTDOWN_ICON;
const MELTDOWN_WORDS: Record<MeltdownStyle, string> = {
  rage: 'In a rage',
  hide: 'Wants to be left alone',
  chaos: 'Running wild',
  cry: 'In tears',
};

/**
 * One face for the whole person: what shows first is what matters most.
 * Asleep, beside themself, ill, ashamed, strained, and only then plain mood.
 */
export function faceOf(c: Character): string {
  if (c.pose.asleep) return '😴';
  if (c.meltdown) return MELTDOWN_ICONS[c.meltdown.style];
  if (c.sick) return '🤒';
  if (c.shame >= 60) return '😳';
  if (c.stress >= 75) return '😠';
  return moodFace(c.mood);
}

/** The lines the Inspector shows only when they apply: a meltdown, an illness, too much or too little energy. */
export function conditions(c: Character): string[] {
  const lines: string[] = [];
  if (c.meltdown) lines.push(`${MELTDOWN_ICONS[c.meltdown.style]} ${MELTDOWN_WORDS[c.meltdown.style]}: will not take orders`);
  if (c.sick) lines.push(`🤒 Has ${SICKNESS[c.sick.kind].label}`);
  const energy = energyState(c);
  if (energy === 'hyper') lines.push('⚡ Full of beans: cannot sit still');
  else if (energy === 'sleepy') lines.push('🥱 Sleepy: dragging their feet');
  else if (energy === 'exhausted') lines.push('😵 Exhausted: barely upright');
  return lines;
}

const HOBBY_NAMES: Record<string, string> = {
  tv: 'TV',
  games: 'video games',
  ghosts: 'ghost hunting',
  weights: 'lifting weights',
  trampoline: 'the trampoline',
  guitar: 'the guitar',
};
const QUIRK_NAMES: Record<Quirk, string> = {
  'night-owl': 'night owl',
  glutton: 'glutton',
  prankster: 'prankster',
  abrasive: 'sharp-tongued',
  'grudge-holder': 'holds grudges',
  daredevil: 'daredevil',
  snorer: 'snorer',
};

/** "a, b and c" */
export function listed(words: readonly string[]): string {
  if (words.length <= 1) return words.join('');
  return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

/** Who they are in a line: the hobbies they love most, and their quirks. "Loves rocketry, tinkering and TV · snorer" */
export function whoLine(c: Character, hobbies = 3): string {
  const top = Object.entries(c.hobbies)
    .sort((a, b) => b[1] - a[1])
    .slice(0, hobbies)
    .map(([id]) => HOBBY_NAMES[id] ?? id);
  const parts: string[] = [];
  if (top.length > 0) parts.push(`Loves ${listed(top)}`);
  if (c.quirks.length > 0) parts.push(c.quirks.map((q) => QUIRK_NAMES[q]).join(', '));
  return parts.join(' · ');
}
