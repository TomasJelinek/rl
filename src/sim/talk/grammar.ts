/**
 * English grammar for the realiser (docs/design.md section 8.1, step 4:
 * "tidy the grammar"). Small, exact rules: verb forms, agreement, articles,
 * plurals, contractions. No game state in here.
 */

export type Person = 1 | 2 | 3;
export type Tense = 'now' | 'past' | 'future' | 'usually' | 'perfect';

export interface VerbForms {
  base: string;
  /** Third person singular: "eats". */
  s: string;
  past: string;
  /** Past participle: "eaten". */
  part: string;
  /** "eating" */
  ing: string;
}

/** Irregular verbs: past and participle, and anything else that does not follow the rules. */
const IRREGULAR: Record<string, [past: string, part: string]> = {
  be: ['was', 'been'],
  have: ['had', 'had'],
  do: ['did', 'done'],
  go: ['went', 'gone'],
  eat: ['ate', 'eaten'],
  see: ['saw', 'seen'],
  say: ['said', 'said'],
  tell: ['told', 'told'],
  take: ['took', 'taken'],
  give: ['gave', 'given'],
  get: ['got', 'got'],
  make: ['made', 'made'],
  break: ['broke', 'broken'],
  find: ['found', 'found'],
  feel: ['felt', 'felt'],
  know: ['knew', 'known'],
  think: ['thought', 'thought'],
  come: ['came', 'come'],
  run: ['ran', 'run'],
  sit: ['sat', 'sat'],
  sleep: ['slept', 'slept'],
  drink: ['drank', 'drunk'],
  catch: ['caught', 'caught'],
  hide: ['hid', 'hidden'],
  lie: ['lied', 'lied'],
  win: ['won', 'won'],
  lose: ['lost', 'lost'],
  leave: ['left', 'left'],
  keep: ['kept', 'kept'],
  hear: ['heard', 'heard'],
  hold: ['held', 'held'],
  fall: ['fell', 'fallen'],
  forget: ['forgot', 'forgotten'],
  forgive: ['forgave', 'forgiven'],
  let: ['let', 'let'],
  put: ['put', 'put'],
  read: ['read', 'read'],
  hurt: ['hurt', 'hurt'],
  hit: ['hit', 'hit'],
  mean: ['meant', 'meant'],
  meet: ['met', 'met'],
  pay: ['paid', 'paid'],
  buy: ['bought', 'bought'],
  bring: ['brought', 'brought'],
  build: ['built', 'built'],
  burn: ['burnt', 'burnt'],
  wake: ['woke', 'woken'],
  wear: ['wore', 'worn'],
  write: ['wrote', 'written'],
  sing: ['sang', 'sung'],
  stand: ['stood', 'stood'],
  steal: ['stole', 'stolen'],
  throw: ['threw', 'thrown'],
  speak: ['spoke', 'spoken'],
  begin: ['began', 'begun'],
  fight: ['fought', 'fought'],
  flood: ['flooded', 'flooded'],
  quit: ['quit', 'quit'],
  upset: ['upset', 'upset'],
  shut: ['shut', 'shut'],
  cut: ['cut', 'cut'],
  set: ['set', 'set'],
  swim: ['swam', 'swum'],
  teach: ['taught', 'taught'],
  send: ['sent', 'sent'],
  spend: ['spent', 'spent'],
  sell: ['sold', 'sold'],
  ring: ['rang', 'rung'],
  ride: ['rode', 'ridden'],
  grow: ['grew', 'grown'],
  draw: ['drew', 'drawn'],
  fly: ['flew', 'flown'],
  blow: ['blew', 'blown'],
  choose: ['chose', 'chosen'],
  shake: ['shook', 'shaken'],
  bite: ['bit', 'bitten'],
  dig: ['dug', 'dug'],
  feed: ['fed', 'fed'],
  lend: ['lent', 'lent'],
  understand: ['understood', 'understood'],
  wind: ['wound', 'wound'],
  swear: ['swore', 'sworn'],
  stick: ['stuck', 'stuck'],
  bet: ['bet', 'bet'],
};

const VOWELS = 'aeiou';

function isVowel(ch: string | undefined): boolean {
  return ch !== undefined && VOWELS.includes(ch);
}

/** Verbs of more than one syllable that still double their last letter: the stress is on the end. */
const DOUBLING = new Set(['begin', 'forget', 'regret', 'admit', 'prefer', 'refer', 'commit', 'upset', 'permit', 'quit']);

/** Whether the last consonant doubles before -ed and -ing: stop → stopped, but open → opened. */
function doubles(base: string): boolean {
  if (DOUBLING.has(base)) return true;
  const n = base.length;
  if (n < 3) return false;
  const last = base[n - 1]!;
  if (isVowel(last) || 'wxy'.includes(last) || !isVowel(base[n - 2]) || isVowel(base[n - 3])) return false;
  // One syllable only: "stop", not "open".
  return (base.match(/[aeiouy]+/g) ?? []).length === 1;
}

/** Every form of a verb from its base. Only the first word of a phrase is a verb: "play a trick on". */
export function verbForms(base: string): VerbForms {
  if (base === 'be') return { base, s: 'is', past: 'was', part: 'been', ing: 'being' };
  if (base === 'have') return { base, s: 'has', past: 'had', part: 'had', ing: 'having' };
  let s: string;
  if (/(s|x|z|ch|sh|o)$/.test(base)) s = `${base}es`;
  else if (/[^aeiou]y$/.test(base)) s = `${base.slice(0, -1)}ies`;
  else s = `${base}s`;

  let ing: string;
  if (/ie$/.test(base)) ing = `${base.slice(0, -2)}ying`;
  else if (/[^e]e$/.test(base)) ing = `${base.slice(0, -1)}ing`;
  else if (doubles(base)) ing = `${base}${base[base.length - 1]}ing`;
  else ing = `${base}ing`;

  const irregular = IRREGULAR[base];
  if (irregular) return { base, s, past: irregular[0], part: irregular[1], ing };

  let past: string;
  if (/e$/.test(base)) past = `${base}d`;
  else if (/[^aeiou]y$/.test(base)) past = `${base.slice(0, -1)}ied`;
  else if (doubles(base)) past = `${base}${base[base.length - 1]}ed`;
  else past = `${base}ed`;
  return { base, s, past, part: past, ing };
}

/** Splits a verb phrase into its verb and the rest: "play a trick on" → ["play", " a trick on"]. */
function split(phrase: string): [verb: string, rest: string] {
  const i = phrase.indexOf(' ');
  return i < 0 ? [phrase, ''] : [phrase.slice(0, i), phrase.slice(i)];
}

export function be(person: Person, plural: boolean, past = false): string {
  if (past) return plural || person === 2 ? 'were' : 'was';
  if (plural || person === 2) return 'are';
  return person === 1 ? 'am' : 'is';
}

export interface VerbOptions {
  person: Person;
  plural?: boolean;
  tense?: Tense;
  negative?: boolean;
  /** "can", "must", "might", "want to", "have to". */
  modal?: string;
  /** In progress right now: "is eating". */
  progressive?: boolean;
}

/**
 * A verb phrase in the right form: "eats", "did not eat", "is not eating",
 * "will eat", "cannot eat", "wants to eat", "has eaten".
 */
export function conjugate(phrase: string, options: VerbOptions): string {
  const [verb, rest] = split(phrase);
  const { person, plural = false, tense = 'usually', negative = false, modal, progressive = false } = options;
  const forms = verbForms(verb);
  const third = person === 3 && !plural;
  const not = negative ? ' not' : '';
  const past = tense === 'past';

  if (modal) {
    // "want to" and "have to" are verbs themselves; the true modals are not.
    if (modal === 'want to' || modal === 'have to' || modal === 'need to') {
      const [head, to] = split(modal);
      return `${conjugate(head, { person, plural, tense, negative })}${to} ${verb}${rest}`;
    }
    if (modal === 'can') return `${past ? 'could' : 'can'}${negative ? (past ? ' not' : 'not') : ''} ${verb}${rest}`;
    return `${modal}${not} ${verb}${rest}`;
  }
  if (tense === 'future') return `will${not} ${verb}${rest}`;
  if (tense === 'perfect') return `${third ? 'has' : 'have'}${not} ${forms.part}${rest}`;
  if (verb === 'be') return `${be(person, plural, past)}${not}${rest}`;
  if (progressive || tense === 'now') return `${be(person, plural, past)}${not} ${forms.ing}${rest}`;
  if (negative) return `${past ? 'did' : third ? 'does' : 'do'} not ${verb}${rest}`;
  if (past) return `${forms.past}${rest}`;
  return `${third ? forms.s : verb}${rest}`;
}

/** The helper verb that opens a yes-or-no question, and the verb as it then stands: "Does he eat", "Is she eating". */
export function question(phrase: string, subject: string, options: VerbOptions): string {
  const [verb, rest] = split(phrase);
  const { person, plural = false, tense = 'usually', modal } = options;
  const third = person === 3 && !plural;
  const past = tense === 'past';
  if (modal === 'can') return `${past ? 'could' : 'can'} ${subject} ${verb}${rest}`;
  if (modal && modal !== 'want to' && modal !== 'have to' && modal !== 'need to') return `${modal} ${subject} ${verb}${rest}`;
  if (modal) return `${past ? 'did' : third ? 'does' : 'do'} ${subject} ${modal} ${verb}${rest}`;
  if (tense === 'future') return `will ${subject} ${verb}${rest}`;
  if (tense === 'perfect') return `${third ? 'has' : 'have'} ${subject} ${verbForms(verb).part}${rest}`;
  if (verb === 'be') return `${be(person, plural, past)} ${subject}${rest}`;
  if (tense === 'now') return `${be(person, plural, past)} ${subject} ${verbForms(verb).ing}${rest}`;
  return `${past ? 'did' : third ? 'does' : 'do'} ${subject} ${verb}${rest}`;
}

/** "a" or "an", by the sound the word starts with. */
export function article(word: string): 'a' | 'an' {
  const w = word.toLowerCase();
  if (/^(hour|honest|heir)/.test(w)) return 'an';
  if (/^(uni|use|usu|eu|one\b|once)/.test(w)) return 'a';
  return isVowel(w[0]) ? 'an' : 'a';
}

export function withArticle(word: string): string {
  return `${article(word)} ${word}`;
}

const IRREGULAR_PLURALS: Record<string, string> = {
  child: 'children',
  person: 'people',
  man: 'men',
  woman: 'women',
  foot: 'feet',
  tooth: 'teeth',
  mouse: 'mice',
  shelf: 'shelves',
  knife: 'knives',
  loaf: 'loaves',
  leaf: 'leaves',
};

/** The plural of a noun; of a phrase, the plural of its last word: "garden bench" → "garden benches". */
export function plural(noun: string): string {
  const i = noun.lastIndexOf(' ');
  const head = i < 0 ? '' : noun.slice(0, i + 1);
  const word = i < 0 ? noun : noun.slice(i + 1);
  const irregular = IRREGULAR_PLURALS[word];
  if (irregular) return head + irregular;
  if (/(s|x|z|ch|sh)$/.test(word)) return `${head}${word}es`;
  if (/[^aeiou]y$/.test(word)) return `${head}${word.slice(0, -1)}ies`;
  return `${head}${word}s`;
}

/** "Tom's", "the Novaks'". */
export function possessive(name: string): string {
  return /s$/.test(name) ? `${name}'` : `${name}'s`;
}

/** Everyday short forms, for those who talk that way: "I am" → "I'm", "do not" → "don't". */
const CONTRACTIONS: [RegExp, string][] = [
  [/\bI am\b(?= [\w'])/g, "I'm"],
  [/\bI will\b(?= (?!not\b)[\w'])/g, "I'll"],
  [/\b([Yy])ou are\b(?= [\w'])/g, "$1ou're"],
  [/\b([Ww])e are\b(?= [\w'])/g, "$1e're"],
  [/\b([Tt])hey are\b(?= [\w'])/g, "$1hey're"],
  [/\b([Ii])t is\b(?= [\w'])/g, "$1t's"],
  [/\b([Tt])hat is\b(?= [\w'])/g, "$1hat's"],
  [/\b([Tt])here is\b(?= [\w'])/g, "$1here's"],
  [/\b([Hh])e is\b(?= [\w'])/g, "$1e's"],
  [/\b([Ss])he is\b(?= [\w'])/g, "$1he's"],
  [/\b([Ww])hat is\b(?= [\w'])/g, "$1hat's"],
  [/\b([Ww])here is\b(?= [\w'])/g, "$1here's"],
  [/\b(is|are|was|were|do|does|did|have|has|had|would|could|should|must) not\b/g, "$1n't"],
  [/\b(Is|Are|Was|Were|Do|Does|Did|Have|Has|Had|Would|Could|Should) not\b/g, "$1n't"],
  [/\bcannot\b/g, "can't"],
  [/\bCannot\b/g, "Can't"],
  [/\bwill not\b/g, "won't"],
  [/\bWill not\b/g, "Won't"],
];

export function contract(text: string): string {
  let out = text;
  for (const [pattern, short] of CONTRACTIONS) out = out.replace(pattern, short);
  // "it's not" reads better than "it isn't" only by taste; but never "I'm n't" and the like.
  return out.replace(/'s n't\b/g, " isn't").replace(/'re n't\b/g, " aren't");
}

export function capitalise(text: string): string {
  const i = text.search(/[A-Za-z]/);
  return i < 0 ? text : text.slice(0, i) + text[i]!.toUpperCase() + text.slice(i + 1);
}

const COMPARATIVES: Record<string, string> = { good: 'better', bad: 'worse', fun: 'more fun' };

/** "messy" → "messier", "slow" → "slower", "ridiculous" → "more ridiculous" */
export function comparative(adjective: string): string {
  const word = adjective.toLowerCase();
  const known = COMPARATIVES[word];
  if (known) return known;
  const syllables = (word.match(/[aeiouy]+/g) ?? []).length;
  if (/[^aeiou]y$/.test(word) && syllables <= 3) return `${word.slice(0, -1)}ier`;
  if (syllables > 1 && !/(le|ow|er)$/.test(word)) return `more ${word}`;
  if (word.endsWith('e')) return `${word}r`;
  if (/^[^aeiou]*[aeiou][bdgmnpt]$/.test(word)) return `${word}${word.slice(-1)}er`;
  return `${word}er`;
}

/** "a, b and c" */
export function list(words: readonly string[]): string {
  if (words.length <= 1) return words.join('');
  return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

/**
 * Tidies a sentence put together from parts: one space between words, none
 * before punctuation, a capital after every full stop, and a full stop at
 * the end if there is nothing there.
 */
export function tidy(text: string): string {
  let out = text
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.!?…])/g, '$1')
    .replace(/([,.!?])\1+/g, '$1')
    .replace(/,([.!?])/g, '$1')
    .trim();
  if (out === '') return out;
  if (!/[.!?…]$/.test(out)) out += '.';
  out = capitalise(out).replace(/([.!?…]\s+)([a-z])/g, (_, gap: string, ch: string) => gap + ch.toUpperCase());
  return out.replace(/\bi\b/g, 'I');
}

/** The mistakes a sentence put together by rule can have. Empty when it reads as English. */
export function faults(sentence: string): string[] {
  const found: string[] = [];
  if (sentence.trim() === '') return ['empty'];
  if (!/^["'(]?[A-Z0-9]/.test(sentence)) found.push('no capital at the start');
  if (!/[.!?…]["')]?$/.test(sentence)) found.push('no full stop at the end');
  if (/\s{2,}/.test(sentence)) found.push('double space');
  if (/\s[,.!?]/.test(sentence)) found.push('space before punctuation');
  if (/[{}]|undefined|null|NaN|\[object/.test(sentence)) found.push('an unfilled slot');
  if (/\b(\w+) \1\b/i.test(sentence.replace(/\b(so|very|no|really|ha|hee|bye|now|there|chop|night|knock|well) \1\b/gi, ''))) found.push('a word twice in a row');
  if (/\ba [aeiou]/i.test(sentence.replace(/\ba (uni|use|usu|eu|one\b|once)/gi, ''))) found.push('"a" before a vowel');
  if (/\ban [^aeiouh\W]/i.test(sentence)) found.push('"an" before a consonant');
  if (/\b(we|you|they) (is|was|has|does)\b|\bI (is|has|does|are|were)\b|\b(he|she|it) (are|were|have|do|am)\b|\b(you|we|they) am\b/i.test(sentence.replace(/\b(Mom and|Dad and|and) (I|you|they|we)\b/gi, ''))) {
    found.push('subject and verb do not agree');
  }
  if (/\b(the|a|an) (the|a|an|my|your|his|her|our|their)\b/i.test(sentence)) found.push('two articles');
  if (/\b(me|him|her|them|us) (am|is|are)\b/i.test(sentence.replace(/\b(told|let|made|saw|heard) (me|him|her|them|us) (am|is|are)\b/gi, ''))) found.push('wrong pronoun case');
  if (/\b(to|will|can|could|must|might|should|would) (is|am|are|was|were|has|does|did)\b/i.test(sentence)) found.push('wrong verb form after a helper');
  if (/n't not\b|\bnot not\b/i.test(sentence)) found.push('double negative');
  if (/\b(up|out|down|off|away) (it|me|him|them)\b(?! (is|was|will|would|can|to|a|the))/i.test(sentence)) found.push('a pronoun after the particle of a phrasal verb');
  if (/\b(very|really|so|quite) (very|really|quite)\b/i.test(sentence)) found.push('two strengtheners');
  if (/[.!?]{2,}/.test(sentence.replace(/\.\.\./g, '…'))) found.push('doubled punctuation');
  return found;
}
