import { energyState, type Character, type MeltdownStyle, type Quirk } from '../sim/agent/character.ts';
import { SICKNESS } from '../sim/agent/health.ts';
import { MELTDOWN_ICON } from '../sim/agent/life.ts';
import { NEEDS, type Need } from '../sim/agent/needs.ts';
import { the } from '../sim/core/text.ts';
import { ACT_ON, confidenceNow, type Belief } from '../sim/mind/beliefs.ts';
import { reason } from '../sim/mind/concepts.ts';
import { feeling } from '../sim/mind/memory.ts';
import { attitudeTo } from '../sim/mind/mind.ts';
import { dateAtTick, formatClock } from '../sim/core/calendar.ts';
import type { Sim } from '../sim/sim.ts';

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

/** Where a belief came from, in a word or two. */
function sourceWord(sim: Sim, belief: Belief): string {
  if (belief.source.kind === 'told') return `${sim.characters[belief.source.by]?.name ?? 'someone'} said so`;
  if (belief.source.kind === 'voice') return 'the Voice said so';
  if (belief.source.kind === 'dream') return 'dreamt it';
  return 'saw it';
}

/**
 * What a character holds to be true about the house, where it is worth
 * showing: what they think is broken or empty, and anything they have wrong.
 */
export function beliefLines(sim: Sim, c: Character): string[] {
  const lines: string[] = [];
  for (const belief of c.beliefs) {
    if (confidenceNow(belief, sim.tick) < ACT_ON || !belief.subject.startsWith('object:')) continue;
    const object = sim.world.objects[Number(belief.subject.slice(7))];
    if (!object) continue;
    let claim: string;
    let truth: boolean;
    if (belief.relation === 'works') {
      claim = belief.object === 'no' ? 'is broken' : 'works';
      truth = object.broken === (belief.object === 'no');
    } else if (belief.relation === 'holds') {
      claim = belief.object === 'none' ? 'is empty' : 'has food in it';
      truth = object.stock <= 0 === (belief.object === 'none');
    } else continue;
    // What is as everyone expects, and true, is not worth a line.
    if (truth && (belief.object === 'yes' || belief.object === 'food')) continue;
    lines.push(`${the(object.type.name)} ${claim} (${sourceWord(sim, belief)})${truth ? '' : ' — mistaken'}`);
  }
  return lines;
}

/** What they want, each with how far along it is. */
export function desireLines(c: Character): string[] {
  return c.desires.map((d) => (d.kind === 'hobby' ? `to ${d.label} (${d.done.toFixed(1)} of ${d.need} h)` : `to ${d.label}`));
}

export function fearLines(c: Character): string[] {
  return c.fears.map((f) => (f.faced > 0 ? `${f.label} (faced ${f.faced}×)` : f.label));
}

/**
 * The memories that weigh most, as sentences; a wrong not yet settled says so.
 * The same thing happening again is one line with a count.
 */
export function memoryLines(sim: Sim, c: Character, count = 3): string[] {
  const lines = new Map<string, number>();
  const strongest = c.recall.memories.filter((m) => m.text).sort((a, b) => Math.abs(feeling(b, sim.tick)) - Math.abs(feeling(a, sim.tick)));
  for (const m of strongest) {
    const line = `${m.text}${m.open ? ' Not settled.' : m.settled ? ` (${SETTLED_WORDS[m.settled]})` : ''}`;
    if (!lines.has(line) && lines.size >= count) continue;
    lines.set(line, (lines.get(line) ?? 0) + 1);
  }
  return [...lines].map(([line, times]) => (times > 1 ? `${line} (×${times})` : line));
}
const SETTLED_WORDS = { apology: 'said sorry', 'made-up': 'made up', 'paid-back': 'paid back', forgiven: 'forgiven' } as const;

/** How they would go about their most pressing need, as a chain of thoughts (section 7). */
export function reasoningLine(sim: Sim, c: Character): string | null {
  let lowest: Need = NEEDS[0]!;
  for (const need of NEEDS) if (c.needs[need] < c.needs[lowest]) lowest = need;
  if (c.needs[lowest] >= 45) return null;
  const thought = reason(sim, c, lowest);
  return thought.ruledOut.length > 0 ? `${thought.text} (not: ${thought.ruledOut.join(', ')})` : thought.text;
}

/** How one person feels about another, in a word. */
export function attitudeWord(sim: Sim, c: Character, other: Character): string {
  const about = attitudeTo(sim, c, other);
  return about.grievance ? `${about.word}, sore` : about.word;
}

/** The tone of something said, as a small picture beside the bubble (docs/design.md section 8.7). */
export const TONE_ICONS: Record<string, string> = {
  neutral: '',
  warm: '💛',
  irritated: '💢',
  angry: '😠',
  sad: '💧',
  playful: '😜',
  cold: '❄️',
  ashamed: '😳',
  excited: '✨',
  afraid: '😨',
};

export interface SpeechBubble {
  /** The sentence, with any gesture after it. Empty at speed. */
  text: string;
  /** What it is about. */
  icon: string;
  /** In what tone, or empty for a plain one. */
  tone: string;
}

/**
 * What the bubble of someone speaking shows: the sentence at 1x and when
 * paused; faster than that there is no time to read, so only what it is
 * about and in what tone (section 8.7). Null when they are saying nothing.
 */
export function speechBubble(c: Character, tick: number, speed: number): SpeechBubble | null {
  const saying = c.saying;
  if (!saying || tick >= saying.until || c.pose.asleep) return null;
  const tone = TONE_ICONS[saying.tone] ?? '';
  if (speed > 1) return { text: '', icon: saying.icon, tone: saying.gesture ?? tone };
  return { text: saying.gesture ? `${saying.text} ${saying.gesture}` : saying.text, icon: saying.icon, tone };
}

export interface TalkLine {
  id: number;
  /** "07:42" */
  clock: string;
  /** The id of whoever said it, and their name. */
  speaker: number;
  name: string;
  /** Who it was said to; empty for a mutter. */
  to: string;
  text: string;
  /** They were not the one spoken to: they overheard it. */
  overheard: boolean;
}

/** The last things someone said or heard, oldest first: the Inspector's transcript (section 8.7). */
export function talkLines(sim: Sim, c: Character, limit = 8): TalkLine[] {
  const lines: TalkLine[] = [];
  for (let i = sim.said.length - 1; i >= 0 && lines.length < limit; i--) {
    const u = sim.said[i]!;
    if (u.speaker !== c.id && !u.heard.includes(c.id)) continue;
    const speaker = sim.characters[u.speaker]!;
    lines.push({
      id: u.id,
      clock: formatClock(dateAtTick(u.tick)),
      speaker: u.speaker,
      name: speaker.name,
      to: u.to === null ? '' : sim.characters[u.to]!.name,
      text: u.gesture ? `${u.text} ${u.gesture}` : u.text,
      overheard: u.speaker !== c.id && u.to !== c.id,
    });
  }
  return lines.reverse();
}
