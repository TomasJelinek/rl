import { energyState, type Attributes, type Character, type HumourStyle, type MeltdownStyle, type Personality, type Quirk } from '../sim/agent/character.ts';
import { SICKNESS } from '../sim/agent/health.ts';
import { MELTDOWN_ICON } from '../sim/agent/life.ts';
import { NEEDS, type Need } from '../sim/agent/needs.ts';
import { lowerFirst, the } from '../sim/core/text.ts';
import { capitalise } from '../sim/talk/grammar.ts';
import { ACT_ON, confidenceNow, type Belief } from '../sim/mind/beliefs.ts';
import { reason } from '../sim/mind/concepts.ts';
import { feeling } from '../sim/mind/memory.ts';
import { attitudeTo, grievance } from '../sim/mind/mind.ts';
import { deedOf, deedText, minds, secretsKnown, secretsOf, suspects, thinksDid, type Deed } from '../sim/mind/secrets.ts';
import { nicknameOf, wit } from '../sim/talk/humour.ts';
import { dateAtTick, formatClock } from '../sim/core/calendar.ts';
import type { Sim } from '../sim/sim.ts';
import { carried, itemName, placeOfKey, placeText, samePlace } from '../sim/things/items.ts';
import { socialAction } from '../sim/agent/actions.ts';
import { fill } from '../sim/core/text.ts';
import { VOICE_IGNORED } from '../sim/voice/voice.ts';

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
  if (belief.source.kind === 'guess') return 'worked it out';
  return 'saw it';
}

/**
 * What a character holds to be true about the house, where it is worth
 * showing: what they think is broken or empty, and anything they have wrong.
 */
export function beliefLines(sim: Sim, c: Character): string[] {
  const lines: string[] = [];
  for (const belief of c.beliefs) {
    if (confidenceNow(belief, sim.tick) < ACT_ON) continue;
    // Who did what: what they did themselves goes without saying.
    if (belief.relation === 'by' && belief.subject.startsWith('deed:')) {
      const deed = deedOf(sim, Number(belief.subject.slice(5)));
      const who = sim.characters[Number(belief.object)];
      if (!deed || !who || who === c) continue;
      lines.push(`${who.name} ${deedText(sim, deed)} (${sourceWord(sim, belief)})${who.id === deed.by ? '' : ' — mistaken'}`);
      continue;
    }
    // Where a belonging is: worth a line when they have it wrong, or have lost track of it.
    if (belief.relation === 'at' && belief.subject.startsWith('item:')) {
      const item = sim.items[Number(belief.subject.slice(5))];
      if (!item) continue;
      const name = item.owner === c.id ? `${c.sex === 'f' ? 'her' : 'his'} ${item.noun}` : itemName(sim, item);
      if (belief.object === 'gone') {
        if (!(item.place.at === 'pocket' && item.place.who === c.id)) lines.push(`does not know where ${name} is`);
        continue;
      }
      const thought = placeOfKey(belief.object);
      if (!thought || samePlace(thought, item.place)) continue;
      const where = thought.at === 'pocket' && thought.who === c.id ? `in ${c.sex === 'f' ? 'her' : 'his'} own pocket` : placeText(sim, thought);
      lines.push(`${name} is ${where} (${sourceWord(sim, belief)}) — mistaken`);
      continue;
    }
    if (!belief.subject.startsWith('object:')) continue;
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

/** What is in their pockets (section 10.2), and what they are after. */
export function carryLines(sim: Sim, c: Character): string[] {
  const lines = carried(sim, c).map((item) => {
    const whose = item.owner === c.id ? '' : item.owner === null ? ' (the household\'s)' : ` (${sim.characters[item.owner]!.name}'s)`;
    const more = item.kind === 'sweets' ? `: ${item.count} left` : item.cash > 0 ? `: ${item.cash} in it` : '';
    return `${item.icon} ${item.noun}${whose}${more}`;
  });
  if (c.forbidden?.punished) lines.push('🚫 no screens, as a punishment');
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

// ---------------------------------------------------------------------------
// The Inspector's tabs (docs/design.md section 2.1)
// ---------------------------------------------------------------------------

/** One generated sentence under the name: what they are, and what is on their mind. "Car mechanic. Suspects Ema of breaking the vase." */
export function storyLine(sim: Sim, c: Character): string {
  const job = `${c.job}.`;
  const more = onTheirMind(sim, c);
  return more ? `${job} ${more}` : job;
}

/** Whom an investigator has in mind: the best fit among those they have not already accused and let go. */
function suspectOf(sim: Sim, c: Character, deed: Deed): Character | null {
  const best = suspects(sim, c, deed).find((s) => !deed.accused.some((a) => a.by === c.id && a.whom === s.who.id));
  return best && best.score >= 25 ? best.who : null;
}

function onTheirMind(sim: Sim, c: Character): string | null {
  // Something they are trying to get to the bottom of.
  for (const k of c.cases) {
    const deed = deedOf(sim, k.deed);
    if (!deed) continue;
    const best = suspectOf(sim, c, deed);
    if (best) return `Suspects ${best.name} of ${deedText(sim, deed, true)}.`;
    return `Wants to know who ${deedText(sim, deed)}.`;
  }
  // Something they hope stays hidden, or know about someone else.
  const own = secretsOf(sim, c)[0];
  if (own) return `Hopes nobody finds out who ${deedText(sim, own)}.`;
  const known = secretsKnown(sim, c)[0];
  if (known) return `Knows that ${sim.characters[known.by]!.name} ${deedText(sim, known)}, and has not told.`;
  // A wrong not yet settled.
  for (const other of sim.characters) {
    if (other === c || !grievance(c, other.id)) continue;
    return `Has a bone to pick with ${other.name}.`;
  }
  const wish = c.desires.find((d) => d.kind !== 'hobby') ?? c.desires[0];
  if (wish) return `Wants to ${wish.label}.`;
  const nickname = nicknameOf(sim, c);
  if (nickname) return `Known in the family as ${nickname.name}.`;
  return null;
}

const ATTRIBUTE_ORDER: readonly (keyof Attributes)[] = ['strength', 'agility', 'endurance', 'intelligence', 'charisma', 'willpower', 'creativity', 'perception'];
const PERSONALITY_ORDER: readonly (keyof Personality)[] = ['extraversion', 'neatness', 'activity', 'playfulness', 'kindness', 'calm', 'curiosity'];
/** A word for each end of a personality slider. */
const PERSONALITY_WORDS: Record<keyof Personality, readonly [string, string]> = {
  extraversion: ['reserved', 'outgoing'],
  neatness: ['messy', 'tidy'],
  activity: ['laid-back', 'restless'],
  playfulness: ['serious', 'playful'],
  kindness: ['hard', 'kind'],
  calm: ['hot-headed', 'steady'],
  curiosity: ['set in ways', 'curious'],
};

/** The eight attributes, each 1 to 10. */
export function attributeRows(c: Character): { label: string; value: number }[] {
  return ATTRIBUTE_ORDER.map((key) => ({ label: capitalise(key), value: c.attributes[key] }));
}

/** The seven sliders, each with a word when it is far to one side. */
export function personalityRows(c: Character): { label: string; value: number; word: string }[] {
  return PERSONALITY_ORDER.map((key) => {
    const value = c.personality[key];
    const [low, high] = PERSONALITY_WORDS[key];
    return { label: capitalise(key), value, word: value >= 70 ? high : value <= 30 ? low : '' };
  });
}

const STYLE_NAMES: Record<HumourStyle, string> = {
  silly: 'Silly jokes',
  teasing: 'A tease',
  sarcastic: 'Sarcasm',
  dry: 'Dry wit',
  pranks: 'Pranks',
  'self-mocking': 'Laughs at themself',
  mean: 'Mean jokes',
  dad: 'Dad jokes',
};
const SORE_NAMES: Record<string, string> = {
  lazy: 'being called lazy',
  messy: 'being called messy',
  slow: 'being called slow',
  silly: 'being called silly',
  greedy: 'being called greedy',
  loud: 'the snoring',
  catchphrase: 'being mimicked',
  flooded: 'the flood',
  broke: 'things they broke',
  burnt: 'burnt dinners',
  dropped: 'dropped plates',
  accident: 'the accident',
  collapsed: 'falling asleep on their feet',
  ate: 'what they ate',
};

function soreWord(topic: string): string {
  return SORE_NAMES[topic] ?? topic;
}

/** Their sense of humour (section 8.6): the style, how witty, where it hurts, and what the family calls them. */
export function humourLines(sim: Sim, c: Character): string[] {
  const sharp = wit(c);
  const lines = [`${STYLE_NAMES[c.humour.style]} · wit ${Math.round(sharp)} (${sharp >= 70 ? 'sharp' : sharp >= 50 ? 'fair' : 'slow on the uptake'})`];
  if (c.humour.sore.length > 0) lines.push(`Sore spots: ${listed(c.humour.sore.map(soreWord))}`);
  for (const nickname of sim.nicknames) {
    if (nickname.of !== c.id) continue;
    const coiner = sim.characters[nickname.by]?.name ?? 'someone';
    lines.push(nickname.stuck ? `Known as ${nickname.name} (${coiner} coined it)` : `${coiner} has tried calling them ${nickname.name}`);
  }
  const running = Object.values(c.jokes).filter((use) => use.running).length;
  if (running > 0) lines.push(running === 1 ? 'Has a running joke' : `Has ${running} running jokes`);
  return lines;
}

/** The kinds of food, as they are said in a list of tastes. */
const FOOD_NAMES: Record<string, string> = {
  meal: 'a cooked meal',
  sausage: 'sausages',
  snack: 'snacks',
  cake: 'cake',
  leftovers: 'leftovers',
  bin: 'anything out of the bin',
};

/** What they like and cannot stand to eat. */
export function tasteLines(c: Character): string[] {
  const named = (foods: readonly string[]): string => listed(foods.map((food) => FOOD_NAMES[food] ?? food));
  const lines: string[] = [];
  if (c.likes.length > 0) lines.push(`Likes ${named(c.likes)}`);
  if (c.hates.length > 0) lines.push(`Cannot stand ${named(c.hates)}`);
  return lines;
}

/** Every hobby, the best loved first: "rocketry 95". */
export function hobbyLine(c: Character): string {
  return Object.entries(c.hobbies)
    .sort((a, b) => b[1] - a[1])
    .map(([id, love]) => `${HOBBY_NAMES[id] ?? id} ${love}`)
    .join(' · ');
}

export function quirkLine(c: Character): string {
  return c.quirks.map((q) => QUIRK_NAMES[q]).join(' · ');
}

export interface PersonRow {
  id: number;
  name: string;
  role: string;
  affinity: number;
  trust: number;
  /** A one-word attitude, with "sore" when a wrong is still open. */
  word: string;
  /** The memory that explains it, as a sentence; empty if there is none. */
  because: string;
}

/** Everyone they know (section 2.1, the People tab): how liked, how trusted, and why. */
export function peopleRows(sim: Sim, c: Character): PersonRow[] {
  const rows: PersonRow[] = [];
  for (const other of sim.characters) {
    const relation = c.relations[other.id];
    if (!relation) continue;
    const about = attitudeTo(sim, c, other);
    const memory = about.grievance ?? about.because;
    rows.push({
      id: other.id,
      name: other.name,
      role: relation.role,
      affinity: Math.round(relation.affinity),
      trust: Math.round(relation.trust),
      word: about.grievance ? `${about.word}, sore` : about.word,
      because: memory?.text ? `${memory.text}${memory.open ? ' Not settled.' : ''}` : '',
    });
  }
  return rows;
}

export interface SecretLine {
  deed: number;
  culprit: number;
  text: string;
  /** Who would mind and does not know yet: the player can tell them. */
  tell: { id: number; name: string }[];
}

/** The secrets they hold: what they did and got away with, and what they know of others (section 8.5). */
export function secretLines(sim: Sim, c: Character): SecretLine[] {
  const lines: SecretLine[] = [];
  const tellable = (deed: { id: number; by: number }): { id: number; name: string }[] => {
    const full = deedOf(sim, deed.id)!;
    return sim.characters.filter((o) => minds(sim, o, full) && thinksDid(o, full, sim.tick) !== full.by).map((o) => ({ id: o.id, name: o.name }));
  };
  for (const deed of secretsOf(sim, c)) {
    const inOnIt = sim.characters.filter((o) => o !== c && thinksDid(o, deed, sim.tick) === c.id).map((o) => o.name);
    lines.push({ deed: deed.id, culprit: deed.by, text: `${capitalise(deedText(sim, deed))}. ${inOnIt.length === 0 ? 'Nobody knows.' : `Only ${listed(inOnIt)} ${inOnIt.length === 1 ? 'knows' : 'know'}.`}`, tell: tellable(deed) });
  }
  for (const deed of secretsKnown(sim, c)) {
    lines.push({ deed: deed.id, culprit: deed.by, text: `Knows that ${sim.characters[deed.by]!.name} ${deedText(sim, deed)}.`, tell: tellable(deed) });
  }
  return lines;
}

/** What they are trying to find out, and whom they have in mind (section 8.5, investigations). */
export function caseLines(sim: Sim, c: Character): string[] {
  const lines: string[] = [];
  for (const k of c.cases) {
    const deed = deedOf(sim, k.deed);
    if (!deed) continue;
    const best = suspectOf(sim, c, deed);
    const asked = k.asked.map((id) => sim.characters[id]?.name).filter((name): name is string => name !== undefined);
    const suspect = best ? `Suspects ${best.name}.` : 'No idea yet.';
    lines.push(`Who ${lowerFirst(deedText(sim, deed))}? ${suspect}${asked.length > 0 ? ` Has asked ${listed(asked)}.` : ''}`);
  }
  return lines;
}

/** A word for how far someone takes the Voice at its word (docs/design.md section 9.4). */
export function voiceTrustWord(trust: number): string {
  if (trust < VOICE_IGNORED) return 'no longer believes it';
  if (trust < 55) return 'has doubts';
  if (trust < 85) return 'takes it at its word';
  return 'trusts it completely';
}

/** A habit's key as words: "sink.hands" is "washing hands". */
function habitWords(sim: Sim, key: string): string {
  const dot = key.indexOf('.');
  const type = key.slice(0, dot);
  const id = key.slice(dot + 1);
  if (type === 'social') return socialAction(id)?.doing.replace('{name}', 'someone') ?? id;
  const action = sim.catalog.find(type, id);
  return action ? fill(action.doing, sim.objectTypes.find((t) => t.id === type)?.name ?? null) : key;
}

/** How this person stands with the Voice: Trust, what was promised, what praise and scolding have made of them (section 9). */
export function voiceLines(sim: Sim, c: Character): string[] {
  const lines = [`Trust in the Voice: ${Math.round(c.voiceTrust)}, ${voiceTrustWord(c.voiceTrust)}.`];
  for (const promise of sim.promises) {
    if (promise.to !== c.id) continue;
    lines.push(promise.done === null ? `Was promised ${promise.reward} for ${promise.doing}.` : `Has done it (${promise.doing}): now waiting for the ${promise.reward}.`);
  }
  const errand = c.errand;
  const to = errand ? sim.characters[errand.to] : undefined;
  if (errand && to) lines.push(errand.statement ? `Sent to tell ${to.name} something.` : `Sent to make fun of ${to.name}.`);
  const habits = Object.entries(c.habits).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
  for (const [key, value] of habits) {
    lines.push(`${value > 0 ? 'Praised for' : 'Scolded for'} ${habitWords(sim, key)}: does it ${Math.round(Math.abs(value) * 100)}% ${value > 0 ? 'more' : 'less'} readily.`);
  }
  return lines;
}
