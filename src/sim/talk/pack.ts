import type { Act } from '../mind/thought.ts';
import { Lexicon } from './lexicon.ts';

/**
 * A language pack (docs/design.md section 8.1): the words, the sentence
 * patterns and the spoken names of things, kept apart from the thoughts. The
 * simulation thinks without it; with it, the thoughts can be heard.
 */
export interface LanguagePack {
  id: string;
  /** The word list, one meaning per line (see the lexicon). */
  words: string;
  /** Sentence patterns, one per line: `Act | tags | text`. */
  patterns: readonly string[];
  /** What a thing is called in speech where its label is clumsy: an object type id, or `room:<id>`. */
  names: Readonly<Record<string, string>>;
  /** The little words the grammar supplies itself, listed for the count. */
  functionWords: readonly string[];
}

export const ACTS: readonly Act[] = [
  'Greet',
  'Inform',
  'Ask',
  'Propose',
  'Request',
  'Offer',
  'Promise',
  'Threaten',
  'Complain',
  'Praise',
  'Thank',
  'Apologise',
  'Accuse',
  'Deny',
  'Confess',
  'Tease',
  'Comfort',
  'Remind',
  'Agree',
  'Disagree',
  'Refuse',
  'Farewell',
];

/**
 * A sentence pattern is grammar, not a finished line: each slot takes
 * whatever the thought holds (section 8.2).
 */
export interface Pattern {
  index: number;
  act: Act;
  /** What must hold of the thought and the voice for the pattern to fit. */
  need: string[];
  /** What must not. */
  not: string[];
  text: string;
  /** The slots in the text, in order. */
  slots: string[];
  /** A bad fact said with a good word. */
  sarcastic: boolean;
}

/** Every slot a pattern may use. A name before a colon takes an argument: `{p:agree}`. */
export const SLOTS: readonly string[] = [
  'C',
  'R',
  'Q',
  'State',
  'state',
  'vp',
  'Vp',
  'ving',
  'rving',
  'rpart',
  'Topic',
  'opener',
  'to,',
  ',to',
  'to!',
  ',insult',
  'an:insult',
  'report',
  'reported',
  'again',
  'quote',
  'means',
  'catch',
  'did',
  'v',
  'O',
  'is-O',
  'RS',
  'comp',
  'nick',
  'mimic',
  'outing',
  'AsName',
  'Self',
  'p',
  'e',
];

/** The tags a pattern may ask for, besides `k:<kind>`. */
export const TAGS: readonly string[] = [
  // What the thought holds.
  'feel',
  'world',
  'you',
  'self',
  'reason',
  'report',
  'to',
  'nick',
  // The voice.
  'terse',
  'chatty',
  'polite',
  'rude',
  'hot',
  'child',
  'teen',
  'adult',
  'sarcastic',
  // The tone.
  'neutral',
  'warm',
  'irritated',
  'angry',
  'sad',
  'playful',
  'cold',
  'ashamed',
  'excited',
  'afraid',
];

export function parsePattern(line: string, index: number): Pattern {
  const parts = line.split('|').map((part) => part.trim());
  if (parts.length !== 3) throw new Error(`Pattern ${index}: expected "Act | tags | text" in "${line}"`);
  const [act, tags, text] = parts as [string, string, string];
  if (!ACTS.includes(act as Act)) throw new Error(`Pattern ${index}: unknown act "${act}"`);
  const need: string[] = [];
  const not: string[] = [];
  let sarcastic = false;
  for (const tag of tags.split(/\s+/).filter((t) => t !== '')) {
    const bare = tag.startsWith('!') ? tag.slice(1) : tag;
    if (!bare.startsWith('k:') && !TAGS.includes(bare)) throw new Error(`Pattern ${index}: unknown tag "${tag}"`);
    if (tag.startsWith('!')) not.push(bare);
    else need.push(bare);
    if (tag === 'sarcastic') sarcastic = true;
  }
  const slots = [...text.matchAll(/\{([^{}]+)\}/g)].map((m) => m[1]!);
  for (const slot of slots) {
    const name = slot.includes(':') && !SLOTS.includes(slot) ? slot.slice(0, slot.indexOf(':')) : slot;
    if (!SLOTS.includes(name)) throw new Error(`Pattern ${index}: unknown slot "{${slot}}"`);
  }
  if (text === '') throw new Error(`Pattern ${index}: no text`);
  return { index, act: act as Act, need, not, text, slots, sarcastic };
}

/** A language pack read and checked, ready for speaking. */
export class Language {
  readonly id: string;
  readonly lexicon: Lexicon;
  readonly patterns: Pattern[];
  readonly names: Readonly<Record<string, string>>;
  private readonly byAct = new Map<Act, Pattern[]>();

  constructor(pack: LanguagePack) {
    this.id = pack.id;
    this.lexicon = new Lexicon(pack.words);
    this.patterns = pack.patterns.map((line, i) => parsePattern(line, i));
    this.names = pack.names;
    for (const pattern of this.patterns) {
      const list = this.byAct.get(pattern.act) ?? [];
      list.push(pattern);
      this.byAct.set(pattern.act, list);
    }
  }

  patternsFor(act: Act): readonly Pattern[] {
    return this.byAct.get(act) ?? [];
  }
}
