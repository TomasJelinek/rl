import type { Rng } from '../core/rng.ts';

/**
 * The word set (docs/design.md section 8.2). Every word carries three tags:
 * the meaning it stands for, where it sits on that meaning's scale, and its
 * register. The speaker's real number picks the word.
 */
export type Register = 'neutral' | 'childish' | 'teen' | 'formal' | 'rough';
export const REGISTERS: readonly Register[] = ['neutral', 'childish', 'teen', 'formal', 'rough'];

/** What kind of word a meaning is: it decides where it can stand in a sentence. */
export type WordKind = 'adj' | 'verb' | 'noun' | 'time' | 'kin' | 'pet' | 'insult' | 'opener' | 'strong' | 'soft' | 'excl' | 'phrase';
export const WORD_KINDS: readonly WordKind[] = ['adj', 'verb', 'noun', 'time', 'kin', 'pet', 'insult', 'opener', 'strong', 'soft', 'excl', 'phrase'];

export interface Word {
  text: string;
  /** Where it sits on the scale of its meaning, 0–100, or null if the meaning has no scale. */
  strength: number | null;
  register: Register;
  /** 1: a small child knows it. 2: a teen. 3: a grown-up. */
  level: 1 | 2 | 3;
  /** A verb phrase of its own ("need the toilet"), not something one "is". */
  phrase: boolean;
}

export interface Entry {
  meaning: string;
  kind: WordKind;
  words: Word[];
}

/** Who is choosing the word: only what the lexicon needs to know of a voice. */
export interface WordChooser {
  register: Register;
  level: 1 | 2 | 3;
  /** Words picked up beyond their level, by their text. */
  learnt?: readonly string[];
}

/** How far from the best fit on a scale a word may sit and still be picked. */
const BAND = 14;
/** How likely a speaker with a register of their own is to reach for one of its words when there is one. */
const OWN_REGISTER = 0.7;

export class Lexicon {
  private readonly entries = new Map<string, Entry>();

  /** Reads the word list: one `meaning kind: word; word; ...` per line, `#` starts a comment. */
  constructor(source: string) {
    for (const raw of source.split('\n')) {
      const line = raw.trim();
      if (line === '' || line.startsWith('#')) continue;
      const colon = line.indexOf(':');
      if (colon < 0) throw new Error(`Lexicon: no colon in "${line}"`);
      const [meaning, kind, ...rest] = line.slice(0, colon).trim().split(/\s+/);
      if (!meaning || !kind || rest.length > 0 || !WORD_KINDS.includes(kind as WordKind)) throw new Error(`Lexicon: bad heading "${line.slice(0, colon)}"`);
      const key = `${kind}:${meaning}`;
      if (this.entries.has(key)) throw new Error(`Lexicon: "${key}" is there twice`);
      const words = line
        .slice(colon + 1)
        .split(';')
        .map((spec) => parseWord(spec.trim(), key));
      if (words.length === 0) throw new Error(`Lexicon: "${key}" has no words`);
      this.entries.set(key, { meaning, kind: kind as WordKind, words });
    }
  }

  has(kind: WordKind, meaning: string): boolean {
    return this.entries.has(`${kind}:${meaning}`);
  }

  entry(kind: WordKind, meaning: string): Entry | null {
    return this.entries.get(`${kind}:${meaning}`) ?? null;
  }

  all(): Entry[] {
    return [...this.entries.values()];
  }

  /** How many different words there are. */
  get size(): number {
    const texts = new Set<string>();
    for (const entry of this.entries.values()) for (const word of entry.words) texts.add(word.text.toLowerCase());
    return texts.size;
  }

  /** The words of a meaning that this speaker knows and would use. */
  known(kind: WordKind, meaning: string, who: WordChooser): Word[] {
    const entry = this.entries.get(`${kind}:${meaning}`);
    if (!entry) return [];
    const learnt = who.learnt ?? [];
    const fits = entry.words.filter((w) => (w.level <= who.level && (w.register === 'neutral' || w.register === who.register)) || learnt.includes(w.text));
    // Everyone can say something for every meaning: fall back on the plainest words.
    if (fits.length > 0) return fits;
    const neutral = entry.words.filter((w) => w.register === 'neutral');
    return neutral.length > 0 ? neutral : entry.words;
  }

  /**
   * Picks a word. With `amount`, the words nearest to it on the scale; a
   * speaker with a register of their own mostly prefers its words; words that
   * `avoid` says were just used are passed over if there is anything else.
   */
  pick(kind: WordKind, meaning: string, who: WordChooser, rng: Rng, amount?: number, avoid?: (text: string) => boolean): Word | null {
    let words = this.known(kind, meaning, who);
    if (words.length === 0) return null;
    if (amount !== undefined && words.some((w) => w.strength !== null)) {
      const scaled = words.filter((w) => w.strength !== null);
      const best = Math.min(...scaled.map((w) => Math.abs(w.strength! - amount)));
      words = scaled.filter((w) => Math.abs(w.strength! - amount) <= best + BAND);
    }
    if (avoid) {
      const fresh = words.filter((w) => !avoid(w.text));
      if (fresh.length > 0) words = fresh;
    }
    const own = words.filter((w) => w.register === who.register && w.register !== 'neutral');
    if (own.length > 0 && (own.length === words.length || rng.next() < OWN_REGISTER)) words = own;
    else if (own.length > 0) words = words.filter((w) => w.register === 'neutral');
    return words[rng.int(words.length)] ?? null;
  }

  /** The plainest word for a meaning: neutral, easy, and in the middle of its scale. For explaining a word to a child. */
  plain(kind: WordKind, meaning: string): Word | null {
    const entry = this.entries.get(`${kind}:${meaning}`);
    if (!entry) return null;
    const easy = entry.words.filter((w) => w.register === 'neutral' && w.level === 1 && !w.phrase);
    return easy[0] ?? entry.words[0] ?? null;
  }

  /** The meaning a word belongs to, for a child asking what it means. */
  meaningOf(text: string): { entry: Entry; word: Word } | null {
    for (const entry of this.entries.values()) {
      const word = entry.words.find((w) => w.text === text);
      if (word) return { entry, word };
    }
    return null;
  }
}

function parseWord(spec: string, key: string): Word {
  if (spec === '') throw new Error(`Lexicon: an empty word in "${key}"`);
  let text = spec;
  let phrase = false;
  if (text.endsWith('!')) {
    phrase = true;
    text = text.slice(0, -1);
  }
  let level: 1 | 2 | 3 = 1;
  let register: Register = 'neutral';
  let strength: number | null = null;
  // Tags may come in any order after the word: @strength /register ^level.
  for (;;) {
    const tag = /(?:@(\d+)|\/([a-z]+)|\^([123]))$/.exec(text);
    if (!tag) break;
    if (tag[1] !== undefined) strength = Number(tag[1]);
    else if (tag[2] !== undefined) {
      if (!REGISTERS.includes(tag[2] as Register)) throw new Error(`Lexicon: unknown register "${tag[2]}" in "${key}"`);
      register = tag[2] as Register;
    } else level = Number(tag[3]) as 1 | 2 | 3;
    text = text.slice(0, tag.index);
  }
  text = text.trim();
  if (text === '' || /[@^{}]/.test(text)) throw new Error(`Lexicon: bad word "${spec}" in "${key}"`);
  if (strength !== null && (strength < 0 || strength > 100)) throw new Error(`Lexicon: strength out of range in "${spec}" (${key})`);
  return { text, strength, register, level, phrase };
}
