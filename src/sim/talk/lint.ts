import { NEEDS } from '../agent/needs.ts';
import type { Tone } from '../mind/thought.ts';
import { EVENT_VERBS } from '../sim.ts';
import type { WordKind } from './lexicon.ts';
import { ACTS, Language, type LanguagePack } from './pack.ts';
import { VERB_ALIAS } from './realise.ts';

/**
 * The data linter (docs/implementation.md, step 5): checks a language pack
 * against what the simulation thinks in. A meaning the code uses and the pack
 * has no word for would come out as a bare id in someone's mouth; this finds
 * it before anyone hears it.
 */
export interface LintReport {
  /** Different words, counted one by one: what the lexicon holds, what the patterns spell out, the names of things and the little words of the grammar. */
  words: number;
  /** Different entries in the lexicon, a set phrase counting as one. */
  entries: number;
  meanings: number;
  patterns: number;
  errors: string[];
}

const TONES: readonly Tone[] = ['neutral', 'warm', 'irritated', 'angry', 'sad', 'playful', 'cold', 'ashamed', 'excited', 'afraid'];

/** The meanings the simulation itself puts into thoughts. Each must have a word. */
export const REQUIRED: readonly (readonly [WordKind, string])[] = [
  ...NEEDS.map((need) => ['adj', need] as const),
  ...(['gladness', 'sadness', 'stress', 'sickness', 'fear', 'anger', 'shame'] as const).map((m) => ['adj', m] as const),
  ...(['broken', 'working', 'smashed', 'mended', 'empty', 'late', 'unfair', 'busy'] as const).map((m) => ['adj', m] as const),
  ...(['messy', 'lazy', 'mean', 'silly', 'slow', 'greedy', 'loud', 'kind', 'handy', 'clever', 'brave', 'funny'] as const).map((m) => ['adj', m] as const),
  ...(['do', 'play', 'repair', 'promise', 'lie', 'leave', 'stop', 'hurry', 'allow', 'learn', 'comfort', 'thank', 'apologise-to', 'like', 'hate', 'say', 'break', 'flood', 'eat', 'burn', 'drop', 'collapse', 'have-accident', 'sleep', 'laze', 'snore', 'clean', 'tell', 'tease'] as const).map((m) => ['verb', m] as const),
  ...Object.values(EVENT_VERBS).map((m) => ['verb', VERB_ALIAS[m] ?? m] as const),
  ...Object.values(VERB_ALIAS).map((m) => ['verb', m] as const),
  ...(['later', 'first', 'for-an-hour', 'too', 'last-week', 'yesterday', 'earlier', 'again', 'on-purpose'] as const).map((m) => ['time', m] as const),
  ['kin', 'mother'],
  ['kin', 'father'],
  ['kin', 'brother'],
  ['kin', 'sister'],
  // What nicknames are coined from: a title, and each kind of mishap in a word.
  ['noun', 'title.m'],
  ['noun', 'title.f'],
  ...(['flooded', 'broke', 'burnt', 'dropped', 'collapsed', 'ate'] as const).map((m) => ['noun', `nick.${m}`] as const),
  ...(['plate', 'house', 'whole-house'] as const).map((m) => ['noun', m] as const),
  ['pet', 'pet'],
  ['insult', 'insult'],
  ['strong', 'strong'],
  ['noun', 'homework'],
  ['noun', 'food'],
  ['noun', 'cake'],
  ...TONES.map((tone) => ['opener', `open.${tone}`] as const),
];

function wordsIn(text: string, into: Set<string>): void {
  for (const word of text.toLowerCase().match(/[a-z][a-z'-]*/g) ?? []) into.add(word);
}

/**
 * Checks a pack. `names` are the words things bring with them from the data:
 * objects, rooms, foods, what can be done, who lives here.
 */
export function lintLanguage(pack: LanguagePack, names: readonly string[]): LintReport {
  const errors: string[] = [];
  let lang: Language;
  try {
    lang = new Language(pack);
  } catch (error) {
    return { words: 0, entries: 0, meanings: 0, patterns: 0, errors: [(error as Error).message] };
  }
  const lexicon = lang.lexicon;
  const words = new Set<string>();

  for (const entry of lexicon.all()) {
    const seen = new Set<string>();
    for (const word of entry.words) {
      wordsIn(word.text, words);
      const key = `${word.text}/${word.register}`;
      if (seen.has(key)) errors.push(`${entry.kind} ${entry.meaning}: "${word.text}" is there twice`);
      seen.add(key);
      if (/\s{2,}|^\s|\s$/.test(word.text)) errors.push(`${entry.kind} ${entry.meaning}: stray spaces in "${word.text}"`);
      if (entry.kind === 'phrase' && /[.!?]$/.test(word.text)) errors.push(`phrase ${entry.meaning}: "${word.text}" brings its own full stop`);
    }
    // Every meaning must be sayable by everyone: at least one plain word a small child knows.
    if (!entry.words.some((w) => w.register === 'neutral' && w.level === 1)) errors.push(`${entry.kind} ${entry.meaning}: no plain word that everyone knows`);
  }

  for (const [kind, meaning] of REQUIRED) {
    if (!lexicon.has(kind, meaning)) errors.push(`the simulation uses ${kind} "${meaning}", and the pack has no word for it`);
  }

  for (const act of ACTS) {
    if (lang.patternsFor(act).length === 0) errors.push(`no pattern for ${act}`);
  }
  const texts = new Set<string>();
  for (const pattern of lang.patterns) {
    const where = `pattern ${pattern.index} (${pattern.act})`;
    const key = `${pattern.act}|${[...pattern.need].sort().join(' ')}|${[...pattern.not].sort().join(' ')}|${pattern.text}`;
    if (texts.has(key)) errors.push(`${where}: the same pattern twice`);
    texts.add(key);
    wordsIn(pattern.text.replace(/\{[^{}]*\}/g, ' '), words);
    if (!/[.!?]$/.test(pattern.text)) errors.push(`${where}: no full stop at the end`);
    for (const slot of pattern.slots) {
      const colon = slot.indexOf(':');
      if (colon < 0 || slot === 'an:insult') continue;
      const name = slot.slice(0, colon);
      const arg = slot.slice(colon + 1);
      if (name === 'p' && !lexicon.has('phrase', arg)) errors.push(`${where}: no phrase "${arg}"`);
      if (name === 'e' && !lexicon.has('excl', `excl.${arg}`)) errors.push(`${where}: no exclamation "excl.${arg}"`);
    }
  }

  for (const name of [...names, ...Object.values(pack.names), ...pack.functionWords]) wordsIn(name, words);
  return { words: words.size, entries: lexicon.size, meanings: lexicon.all().length, patterns: lang.patterns.length, errors };
}
