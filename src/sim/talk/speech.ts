import type { Character } from '../agent/character.ts';
import { NEEDS, type Need } from '../agent/needs.ts';
import { TICKS_PER_GAME_MINUTE } from '../core/calendar.ts';
import { ACT_ON, confidenceNow, findBelief, subjectOfObject, type Belief, type BeliefSource } from '../mind/beliefs.ts';
import { hear } from '../mind/mind.ts';
import { objectRef, person, thing, type Act, type Clause, type Ref, type Thought } from '../mind/thought.ts';
import type { Sim } from '../sim.ts';
import { contract } from './grammar.ts';
import type { Word } from './lexicon.ts';
import { realise } from './realise.ts';
import type { Fact, Talk, Utterance } from './types.ts';
import { vocabulary } from './voice.ts';

/** Nobody says the same sentence twice within this long (docs/design.md, step 5). */
export const REPEAT_TICKS = 10 * TICKS_PER_GAME_MINUTE;
/** How far a voice carries, in tiles. */
const EARSHOT = 7;
const MAX_SAID = 600;
const TRIES = 12;

const NEED_ICON: Record<Need, string> = { hunger: '🍽️', thirst: '🥤', bladder: '🚽', bowel: '🚽', energy: '😴', hygiene: '🚿', fun: '🎲', social: '👥' };
const ACT_ICON: Record<Act, string> = {
  Greet: '👋',
  Inform: '💬',
  Ask: '❓',
  Propose: '💡',
  Request: '🙏',
  Offer: '🤝',
  Promise: '🤞',
  Threaten: '⚠️',
  Complain: '😩',
  Praise: '👍',
  Thank: '🙏',
  Apologise: '🙇',
  Accuse: '👉',
  Deny: '🙅',
  Confess: '😔',
  Tease: '😜',
  Comfort: '🫂',
  Remind: '☝️',
  Agree: '👌',
  Disagree: '👎',
  Refuse: '✋',
  Farewell: '👋',
};
const THING_ICON: Record<string, string> = { cake: '🍰', food: '🍽️', none: '🍽️', empty: '🍽️', homework: '📚', broken: '🔧', working: '🔧', unfair: '⚖️', late: '🕙' };

/** What a thought is about, as one icon: all that is left of the bubble at speed (section 8.7). */
export function iconFor(sim: Sim, thought: Thought): string {
  const object = thought.content.object;
  if (object?.kind === 'thing') {
    if ((NEEDS as readonly string[]).includes(object.id)) return NEED_ICON[object.id as Need];
    const dot = object.id.indexOf('.');
    if (dot > 0) {
      const action = sim.catalog.find(object.id.slice(0, dot), object.id.slice(dot + 1));
      if (action) return action.icon;
    }
    const icon = THING_ICON[object.id];
    if (icon) return icon;
  }
  return ACT_ICON[thought.act];
}

/** How a sentence is told apart from another: the same words are the same sentence, shouted or not, short forms or long. */
export function sentenceKey(sentence: string): string {
  return contract(sentence)
    .toLowerCase()
    .replace(/[.!?…]+$/, '')
    .trim();
}

/** How long a bubble stays up: long enough to read at 1x, where a game minute is a second (section 8.7). */
export function readingTicks(text: string): number {
  const words = text.split(/\s+/).length;
  return Math.round(Math.max(2, Math.min(5.5, 1.2 + words * 0.35)) * TICKS_PER_GAME_MINUTE);
}

/** Everyone awake who can hear this character: close by, with no wall or shut door between. */
export function hearers(sim: Sim, c: Character): Character[] {
  const heard: Character[] = [];
  if (c.away) return heard;
  for (const other of sim.characters) {
    if (other === c || other.away || other.pose.asleep || other.level !== c.level) continue;
    if (Math.hypot(other.x - c.x, other.y - c.y) > EARSHOT) continue;
    if (sim.world.sees(c.level, c.x, c.y, other.x, other.y)) heard.push(other);
  }
  return heard;
}

// ---------------------------------------------------------------------------
// Facts: what a clause says about the house, as beliefs keep it
// ---------------------------------------------------------------------------

export function homeworkSubject(id: number): string {
  return `person:${id}`;
}

/** The fact a clause states, if it states one a belief can hold: "the TV is broken", "there is a cake in the fridge". */
export function factOf(clause: Clause): Fact | null {
  const { subject, object } = clause;
  const no = clause.mode === 'is-not';
  if (subject.kind === 'object' && subject.index !== undefined && object?.kind === 'thing') {
    const about = subjectOfObject(subject.index);
    if (clause.verb === 'be') {
      if (object.id === 'broken') return { subject: about, relation: 'works', value: no ? 'yes' : 'no' };
      if (object.id === 'working') return { subject: about, relation: 'works', value: no ? 'no' : 'yes' };
      if (object.id === 'empty') return { subject: about, relation: 'holds', value: no ? 'food' : 'none' };
    }
    if (clause.verb === 'hold') {
      if (object.id === 'none') return { subject: about, relation: 'holds', value: 'none' };
      if (object.id === 'food') return { subject: about, relation: 'holds', value: no ? 'none' : 'food' };
      return { subject: about, relation: `has:${object.id}`, value: no ? 'no' : 'yes' };
    }
  }
  if (subject.kind === 'person' && clause.verb === 'do' && object?.kind === 'thing' && object.id === 'homework' && clause.time === 'perfect') {
    return { subject: homeworkSubject(subject.id), relation: 'homework', value: no ? 'due' : 'done' };
  }
  return null;
}

/** A fact as a clause, so that it can be said. */
export function clauseOf(sim: Sim, fact: Fact): Clause | null {
  if (fact.subject.startsWith('person:')) {
    const who = person(Number(fact.subject.slice(7)));
    const clause: Clause = { subject: who, verb: 'do', object: thing('homework'), time: 'perfect' };
    if (fact.value !== 'done') clause.mode = 'is-not';
    return clause;
  }
  const object = sim.world.objects[Number(fact.subject.slice(fact.subject.indexOf(':') + 1))];
  if (!object) return null;
  const subject = objectRef(object.type.id, object.index);
  if (fact.relation === 'works') return { subject, verb: 'be', object: thing(fact.value === 'no' ? 'broken' : 'working') };
  if (fact.relation === 'holds') return fact.value === 'none' ? { subject, verb: 'be', object: thing('empty') } : { subject, verb: 'hold', object: thing('food') };
  if (fact.relation.startsWith('has:')) {
    const clause: Clause = { subject, verb: 'hold', object: thing(fact.relation.slice(4)) };
    if (fact.value !== 'yes') clause.mode = 'is-not';
    return clause;
  }
  return null;
}

/** Whether a fact is bad news: something broken, something gone. */
export function badNews(fact: Fact): boolean {
  return fact.value === 'no' || fact.value === 'none' || fact.value === 'due';
}

/**
 * What someone already holds on a matter: the same, the contrary, or
 * nothing. An empty fridge holds no cake, whatever anyone says.
 */
export function stance(c: Character, fact: Fact, tick: number): { kind: 'same' | 'contrary' | 'none'; belief: Belief | null } {
  const sure = (b: Belief | undefined): b is Belief => b !== undefined && confidenceNow(b, tick) >= ACT_ON;
  const own = findBelief(c.beliefs, fact.subject, fact.relation);
  if (sure(own)) return { kind: own.object === fact.value ? 'same' : 'contrary', belief: own };
  if (fact.relation.startsWith('has:') && fact.value === 'yes') {
    const store = findBelief(c.beliefs, fact.subject, 'holds');
    if (sure(store) && store.object === 'none') return { kind: 'contrary', belief: store };
  }
  if (fact.relation === 'holds' && fact.value === 'none') {
    const item = c.beliefs.find((b) => b.subject === fact.subject && b.relation.startsWith('has:') && b.object === 'yes' && sure(b));
    if (item) return { kind: 'contrary', belief: item };
  }
  return { kind: 'none', belief: null };
}

/** Takes a told fact in. Something in a store means the store is not empty. Returns whether it is now believed. */
export function takeIn(sim: Sim, c: Character, fact: Fact, source: BeliefSource, confidence: number, fresher = false): boolean {
  const believed = hear(sim, c, fact.subject, fact.relation, fact.value, source, confidence, fresher);
  if (believed && fact.relation.startsWith('has:') && fact.value === 'yes') {
    const store = findBelief(c.beliefs, fact.subject, 'holds');
    if (store && store.object === 'none') c.beliefs = c.beliefs.filter((b) => b !== store);
  }
  // And an empty store has nothing in it, whatever they thought before.
  if (believed && fact.relation === 'holds' && fact.value === 'none') {
    c.beliefs = c.beliefs.filter((b) => !(b.subject === fact.subject && b.relation.startsWith('has:') && b.object === 'yes'));
  }
  return believed;
}

// ---------------------------------------------------------------------------
// Speaking
// ---------------------------------------------------------------------------

export interface SpeakOptions {
  to?: Character | null;
  talk?: Talk | null;
  /** What was last talked about. */
  it?: Ref | null;
  /** What the speaker is standing at. */
  here?: Ref | null;
  gesture?: string;
  /** Said in their sleep (section 7.1). */
  asleep?: boolean;
}

/**
 * Puts thoughts into the speaker's words and says them: a bubble over their
 * head, a line in the transcript, and everyone in earshot hears it. Returns
 * null if nothing was said: no language, asleep, or no fresh way to say it.
 */
export function speak(sim: Sim, speaker: Character, thoughts: readonly Thought[], options: SpeakOptions = {}): Utterance | null {
  const lang = sim.lang;
  if (!lang || thoughts.length === 0 || (speaker.pose.asleep && !options.asleep)) return null;
  // Nobody speaks from work, and nobody is spoken to there.
  if (speaker.away || options.to?.away) return null;
  const listener = options.to ?? null;
  const cutoff = sim.tick - REPEAT_TICKS;
  const lately = new Set(speaker.spoken.filter((s) => s.tick > cutoff).map((s) => s.text));
  const stalePatterns = speaker.spoken.slice(-3).flatMap((s) => s.patterns ?? []);

  let spoken = null;
  for (let attempt = 0; attempt < TRIES && !spoken; attempt++) {
    const tried = realise(sim, lang, speaker, thoughts, { listener, it: options.it ?? null, here: options.here ?? null, stalePatterns }, sim.wordRng);
    if (!tried) return null;
    const keys = tried.sentences.map(sentenceKey);
    // Not what they said a moment ago, and not the same sentence twice in one breath.
    if (keys.every((key) => !lately.has(key)) && new Set(keys).size === keys.length) spoken = tried;
  }
  if (!spoken) return null;

  spoken.sentences.forEach((sentence, i) => speaker.spoken.push({ text: sentenceKey(sentence), tick: sim.tick, ...(i === 0 ? { patterns: spoken.patterns } : {}) }));
  // Keep what the rule needs, and the last few for steering clear of the same words.
  const keep = speaker.spoken.filter((s, i) => s.tick > cutoff || i >= speaker.spoken.length - 6);
  speaker.spoken = keep;

  const first = thoughts[0]!;
  const utterance: Utterance = {
    id: sim.saidCount++,
    tick: sim.tick,
    speaker: speaker.id,
    to: listener ? listener.id : null,
    text: spoken.text,
    thoughts: [...thoughts],
    icon: iconFor(sim, first),
    tone: first.tone ?? 'neutral',
    talk: options.talk ? options.talk.id : null,
    heard: [],
    sarcastic: spoken.sarcastic,
  };
  if (options.gesture) utterance.gesture = options.gesture;
  speaker.saying = { text: spoken.text, icon: utterance.icon, tone: utterance.tone, from: sim.tick, until: sim.tick + readingTicks(spoken.text), ...(options.gesture ? { gesture: options.gesture } : {}) };
  sim.said.push(utterance);
  if (sim.said.length > MAX_SAID) sim.said.shift();

  for (const other of hearers(sim, speaker)) {
    utterance.heard.push(other.id);
    // Anyone in earshot hears what is said and stores it as a belief (section 8.4). The one spoken to answers for themself.
    if (other !== listener) for (const thought of thoughts) eavesdrop(sim, other, speaker, thought);
    if (other.stage === 'child') pickUp(sim, other, speaker, spoken.words, other === listener ? utterance : null);
  }
  return utterance;
}

const STATING: ReadonlySet<Act> = new Set<Act>(['Inform', 'Disagree', 'Complain', 'Accuse', 'Refuse']);

function eavesdrop(sim: Sim, c: Character, speaker: Character, thought: Thought): void {
  if (!STATING.has(thought.act)) return;
  const trust = c.relations[speaker.id]?.trust ?? 50;
  for (const clause of [thought.content, thought.reason]) {
    const fact = clause ? factOf(clause) : null;
    if (!fact) continue;
    takeIn(sim, c, fact, { kind: 'told', by: speaker.id }, trust);
    // The speaker plainly knows: no need to tell them.
    c.told[`${speaker.id}|fact:${fact.subject}/${fact.relation}=${fact.value}`] = sim.tick;
  }
}

/** Children learn the words they overhear, rough ones included (section 8.3). */
function pickUp(sim: Sim, child: Character, speaker: Character, words: readonly Word[], said: Utterance | null): void {
  const level = vocabulary(child);
  for (const word of words) {
    const beyond = word.level > level;
    if ((!beyond && word.register !== 'rough') || child.words.includes(word.text) || word.text.includes(' ')) continue;
    // A word said straight to them that they do not know: they may ask about it.
    if (said && beyond && !said.hard) {
      said.hard = word.text;
      continue;
    }
    if (sim.rng.next() >= 0.3) continue;
    learnWord(sim, child, speaker, word.text, word.register === 'rough');
  }
}

export function learnWord(sim: Sim, child: Character, from: Character, word: string, rough: boolean): void {
  if (child.words.includes(word)) return;
  child.words.push(word);
  const thought: Thought = { act: 'Inform', content: { subject: person(child.id), verb: 'learn', object: thing(`word:${word}`), time: 'past' } };
  sim.record(rough ? 'word' : 'learnt', child, `${child.name} picked up a new word from ${from.name}: "${word}".`, { person: from.id, thought });
}
