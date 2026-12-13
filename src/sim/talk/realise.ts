import type { Character } from '../agent/character.ts';
import type { Rng } from '../core/rng.ts';
import { fill, lowerFirst, the } from '../core/text.ts';
import { attitudeTo } from '../mind/mind.ts';
import { sameRef, type Clause, type Ref, type Thought } from '../mind/thought.ts';
import type { Sim } from '../sim.ts';
import { be, capitalise, comparative, conjugate, contract, plural as pluralOf, question, tidy, verbForms, withArticle, type Person, type Tense } from './grammar.ts';
import type { Word, WordKind } from './lexicon.ts';
import type { Language, Pattern } from './pack.ts';
import { voiceOf, type Voice } from './voice.ts';

/**
 * From thought to sentence (docs/design.md section 8.1): pick a pattern that
 * fits the act, pick the words by the speaker's real numbers, apply the
 * speaker's voice, tidy the grammar. Nothing here is a stored line.
 */
export interface SayContext {
  listener: Character | null;
  /** What was last talked about: it can be "it". */
  it?: Ref | null;
  /** What the speaker is standing at: "There is no cake", not "in the fridge". */
  here?: Ref | null;
  /** Patterns this speaker used lately, to be passed over. */
  stalePatterns?: readonly number[];
}

export interface Spoken {
  text: string;
  sentences: string[];
  patterns: number[];
  /** The words taken from the lexicon, for a child who may not know one. */
  words: Word[];
  /** A bad fact said with a good word. */
  sarcastic: boolean;
}

interface Np {
  text: string;
  person: Person;
  plural: boolean;
  /** "my", "your", "her". */
  poss: string;
}

/** Verbs that say how things are, not what is going on: "I know", never "I am knowing". */
const STATIVE = new Set(['be', 'feel', 'hold', 'have', 'like', 'love', 'hate', 'know', 'want', 'need', 'think', 'mind', 'care', 'be-in', 'remember', 'forget', 'mean']);
/** What the simulation calls an event, and the verb the lexicon has for it. */
export const VERB_ALIAS: Readonly<Record<string, string>> = {
  row: 'row-with',
  'walked-in': 'walk-in-on',
  caught: 'catch',
  fix: 'repair',
  chat: 'chat-with',
  misled: 'lie-to',
  love: 'like',
  'broke-promise': 'break-promise',
  'kept-promise': 'keep-promise',
  lied: 'lie-to',
  accused: 'accuse',
};
/** Things that come one at a time: "a cake", but "food". */
const COUNTED = new Set(['cake', 'snack', 'sandwich', 'sausage', 'meal', 'trick', 'deal', 'promise', 'idea', 'problem', 'ghost', 'lie', 'mess', 'hour']);
/** Things that are always somebody's: "your homework". */
const OWNED = new Set(['homework', 'room', 'bed', 'fault', 'turn']);
const LITERAL = new Set(['this', 'that', 'it', 'nothing', 'everything', 'something', 'who']);
const TONE_FALLBACK = 'neutral';
/** The kinds of word a child can pick up or ask about: words that mean something, not greetings and noises. */
const CONTENT: ReadonlySet<WordKind> = new Set<WordKind>(['adj', 'verb', 'noun', 'insult', 'strong']);

export function sentencesOf(text: string): string[] {
  return text
    .split(/(?<=[.!?…])\s+/)
    .map((s) => s.trim())
    .filter((s) => s !== '');
}

class Wording {
  readonly words: Word[] = [];
  private mentioned: Ref[] = [];
  private addressed: string | null | undefined;
  private recent: string[];

  private readonly sim: Sim;
  private readonly lang: Language;
  private readonly speaker: Character;
  private readonly listener: Character | null;
  readonly voice: Voice;
  private readonly rng: Rng;
  private it: Ref | undefined;
  private readonly here: Ref | undefined;

  constructor(sim: Sim, lang: Language, speaker: Character, listener: Character | null, voice: Voice, rng: Rng, it: Ref | null, here: Ref | null) {
    this.sim = sim;
    this.lang = lang;
    this.speaker = speaker;
    this.listener = listener;
    this.voice = voice;
    this.rng = rng;
    this.it = it ?? undefined;
    this.here = here ?? undefined;
    this.recent = speaker.spoken.slice(-4).map((s) => s.text.toLowerCase());
  }

  // --- Words ---------------------------------------------------------------

  /** A word for a meaning: a pet word if they have one for it, else by scale and register, steering clear of what they just said. */
  word(kind: WordKind, meaning: string, amount?: number): Word | null {
    const lexicon = this.lang.lexicon;
    const pets = this.voice.pet.length === 0 ? [] : lexicon.known(kind, meaning, this.voice).filter((w) => this.voice.pet.includes(w.text.toLowerCase()));
    let word: Word | null = null;
    if (pets.length > 0 && this.rng.next() < 0.4) word = pets[0]!;
    else word = lexicon.pick(kind, meaning, this.voice, this.rng, amount, (text) => text.length > 3 && this.recent.some((s) => s.includes(text.toLowerCase())));
    if (word && CONTENT.has(kind)) this.words.push(word);
    return word;
  }

  private text(kind: WordKind, meaning: string, amount?: number): string | null {
    return this.word(kind, meaning, amount)?.text ?? null;
  }

  /** A strengthener, or nothing: the hot-headed and the small use more of them. */
  private emphasis(amount: number | undefined, word: Word): string {
    // Only a number behind the word calls for more: "so lazy", but never "really broken" for a plain fact, or "very great".
    if (amount === undefined || word.text.includes(' ') || (word.strength ?? 0) >= 72) return '';
    let chance = this.voice.child ? 0.7 : 0.2 + this.voice.heat * 0.5;
    if (amount !== undefined && word.strength !== null && amount - word.strength >= 15) chance += 0.45;
    if (amount !== undefined && amount < 55) chance -= 0.3;
    if (this.rng.next() >= chance) return '';
    const strong = this.text('strong', 'strong');
    return strong ? `${strong} ` : '';
  }

  // --- Who and what --------------------------------------------------------

  private again(ref: Ref): boolean {
    return this.mentioned.some((r) => sameRef(r, ref));
  }

  /** What one person calls another: Mom, Dad, or the name. */
  private nameOf(who: Character): string {
    const mine = this.speaker.relations[who.id]?.role;
    const theirs = this.listener?.relations[who.id]?.role;
    if (mine === 'parent' || (theirs === 'parent' && this.speaker.stage === 'adult')) {
      const entry = this.lang.lexicon.entry('kin', who.sex === 'f' ? 'mother' : 'father');
      const plain = entry?.words.find((w) => w.register === 'neutral');
      if (plain) return plain.text;
    }
    return who.name;
  }

  /** A third person as the listener's kin, in a parent's mouth: "your brother". */
  private kinOf(who: Character): string | null {
    const listener = this.listener;
    if (!listener || listener.relations[who.id]?.role !== 'sibling' || this.speaker.relations[listener.id]?.role !== 'child') return null;
    if (this.rng.next() >= 0.6) return null;
    const word = this.lang.lexicon.plain('kin', who.sex === 'f' ? 'sister' : 'brother');
    return word ? `your ${word.text}` : null;
  }

  private objectName(typeId: string): string {
    const spoken = this.lang.names[typeId];
    if (spoken) return spoken;
    return this.sim.objectTypes.find((t) => t.id === typeId)?.name ?? typeId.replace(/_/g, ' ');
  }

  /** Whose something is, if it carries its owner in its name: "Viktor's rocket" is "my rocket" to Viktor. */
  private owned(name: string): string {
    const own = `${this.speaker.name}'s `;
    if (name.startsWith(own)) return `my ${name.slice(own.length)}`;
    if (this.listener && name.startsWith(`${this.listener.name}'s `)) return `your ${name.slice(this.listener.name.length + 3)}`;
    return the(name);
  }

  np(ref: Ref, role: 'S' | 'O', owner?: Np): Np {
    switch (ref.kind) {
      case 'person': {
        if (ref.id === this.speaker.id) return { text: role === 'S' ? 'I' : 'me', person: 1, plural: false, poss: 'my' };
        if (this.listener && ref.id === this.listener.id) return { text: 'you', person: 2, plural: false, poss: 'your' };
        const who = this.sim.characters[ref.id];
        if (!who) return { text: 'someone', person: 3, plural: false, poss: 'their' };
        const female = who.sex === 'f';
        const poss = female ? 'her' : 'his';
        if (this.again(ref)) return { text: role === 'S' ? (female ? 'she' : 'he') : female ? 'her' : 'him', person: 3, plural: false, poss };
        this.mentioned.push(ref);
        return { text: (role === 'O' ? this.kinOf(who) : null) ?? this.nameOf(who), person: 3, plural: false, poss };
      }
      case 'voice':
        return { text: 'the Voice', person: 3, plural: false, poss: 'its' };
      case 'item': {
        // A belonging: "my wallet", "your sweets", "Dad's shed key", "the spare key".
        const item = this.sim.items[ref.id];
        if (!item) return { text: 'something', person: 3, plural: false, poss: 'its' };
        const plural = item.kind === 'sweets';
        if (this.again(ref) || sameRef(ref, this.it)) return { text: plural ? (role === 'S' ? 'they' : 'them') : 'it', person: 3, plural, poss: plural ? 'their' : 'its' };
        this.mentioned.push(ref);
        const whose = item.owner === null ? null : this.sim.characters[item.owner];
        let text = `the ${item.noun}`;
        if (whose && whose.id === this.speaker.id) text = `my ${item.noun}`;
        else if (whose && this.listener && whose.id === this.listener.id) text = `your ${item.noun}`;
        else if (whose && this.again({ kind: 'person', id: whose.id })) text = `${whose.sex === 'f' ? 'her' : 'his'} ${item.noun}`;
        else if (whose) text = `${this.kinOf(whose) ?? this.nameOf(whose)}'s ${item.noun}`;
        return { text, person: 3, plural, poss: plural ? 'their' : 'its' };
      }
      case 'object': {
        if (this.again(ref) || sameRef(ref, this.it)) return { text: 'it', person: 3, plural: false, poss: 'its' };
        this.mentioned.push(ref);
        const name = this.objectName(ref.type);
        return { text: this.owned(name), person: 3, plural: /(shelves|toys|weights)$/i.test(name), poss: 'its' };
      }
      case 'room': {
        if (this.again(ref) || sameRef(ref, this.it)) return { text: 'it', person: 3, plural: false, poss: 'its' };
        this.mentioned.push(ref);
        const room = this.sim.world.rooms.find((r) => r.id === ref.id);
        const spoken = this.lang.names[`room:${ref.id}`];
        if (spoken) return { text: the(spoken), person: 3, plural: false, poss: 'its' };
        if (!room) return { text: `the ${ref.id}`, person: 3, plural: false, poss: 'its' };
        return { text: this.owned(room.name), person: 3, plural: false, poss: 'its' };
      }
      case 'thing': {
        if (LITERAL.has(ref.id)) return { text: ref.id, person: 3, plural: false, poss: 'its' };
        // One particular thing everyone knows of: "the cake", "the plate".
        if (ref.id.startsWith('the:')) {
          const id = ref.id.slice(4);
          return { text: `the ${this.lang.lexicon.plain('noun', id)?.text ?? id.replace(/[-_]/g, ' ')}`, person: 3, plural: false, poss: 'its' };
        }
        if (ref.id !== 'food' && (this.again(ref) || sameRef(ref, this.it))) return { text: 'it', person: 3, plural: false, poss: 'its' };
        this.mentioned.push(ref);
        const id = ref.id.startsWith('food:') ? ref.id.slice(5) : ref.id;
        const noun = this.text('noun', id) ?? id.replace(/[-_]/g, ' ');
        if (OWNED.has(id) && owner) return { text: `${owner.poss} ${noun}`, person: 3, plural: false, poss: 'its' };
        // A food in general: "I love sausages", "I love cake", "I love a good meal".
        if (ref.id.startsWith('food:')) {
          if (id === 'meal') return { text: `a good ${noun}`, person: 3, plural: false, poss: 'its' };
          if (COUNTED.has(id) && id !== 'cake') return { text: pluralOf(noun), person: 3, plural: true, poss: 'their' };
          return { text: noun, person: 3, plural: false, poss: 'its' };
        }
        return { text: COUNTED.has(id) ? withArticle(noun) : noun, person: 3, plural: false, poss: 'its' };
      }
    }
  }

  /** The bare noun for a thing, with no article: "cake", "homework". */
  private bare(ref: Ref): string | null {
    if (ref.kind === 'thing') {
      if (ref.id.startsWith('vp:') || LITERAL.has(ref.id)) return null;
      if (this.activity(ref.id)) return null;
      const id = ref.id.startsWith('food:') ? ref.id.slice(5) : ref.id;
      return this.text('noun', id) ?? id.replace(/[-_]/g, ' ');
    }
    if (ref.kind === 'object') return this.objectName(ref.type);
    return null;
  }

  // --- Verbs ---------------------------------------------------------------

  /** An activity ("tv.watch") as a verb phrase and the thing it is done at: "watch TV". */
  private activity(id: string): { phrase: string; type: string } | null {
    const dot = id.indexOf('.');
    if (dot < 0) return null;
    const type = id.slice(0, dot);
    const action = this.sim.catalog.find(type, id.slice(dot + 1));
    if (!action) return null;
    return { phrase: lowerFirst(fill(action.label, this.objectName(type))), type };
  }

  private verb(id: string): string {
    return this.text('verb', VERB_ALIAS[id] ?? id) ?? id.replace(/-/g, ' ');
  }

  private tense(c: Clause, modal: string | undefined): Tense {
    if (c.time === 'past') return 'past';
    if (c.time === 'future') return 'future';
    if (c.time === 'perfect') return 'perfect';
    if (c.time === 'now' && !STATIVE.has(c.verb) && !modal) return 'now';
    return 'usually';
  }

  private modal(c: Clause): string | undefined {
    switch (c.mode) {
      case 'wants':
        return 'want to';
      case 'can':
      case 'cannot':
        return 'can';
      case 'must':
        return 'have to';
      case 'might':
        return 'might';
      default:
        return undefined;
    }
  }

  private negative(c: Clause): boolean {
    return c.mode === 'is-not' || c.mode === 'cannot';
  }

  /** With whom, where, when and how: everything after the verb and its object. */
  private tail(c: Clause): string {
    let out = '';
    if (c.with) out += ` with ${this.np(c.with, 'O').text}`;
    if (c.where) out += ` in ${this.np(c.where, 'O').text}`;
    for (const how of c.how ?? []) out += ` ${this.text('time', how) ?? how.replace(/-/g, ' ')}`;
    return out;
  }

  /** The verb phrase of a clause in its base form, object and all: "watch TV with me", "do your homework first". */
  private phrase(c: Clause, subject: Np | null): string {
    const object = c.object;
    if (c.verb === 'do' && object?.kind === 'thing') {
      if (object.id.startsWith('vp:')) return object.id.slice(3) + this.tail(c);
      const activity = this.activity(object.id);
      if (activity) return activity.phrase + this.tail(c);
      return `do ${this.np(object, 'O', subject ?? undefined).text}${this.tail(c)}`;
    }
    if (c.verb === 'feel' && object?.kind === 'thing') {
      const word = this.word('adj', object.id, c.amount);
      if (word) return (word.phrase ? word.text : `be ${word.text}`) + this.tail(c);
    }
    if (c.verb === 'be' && object) {
      const state = this.stateWord(c);
      return `be ${state ?? this.np(object, 'O', subject ?? undefined).text}${this.tail(c)}`;
    }
    if ((c.verb === 'like' || c.verb === 'hate' || c.verb === 'love') && object?.kind === 'thing') {
      const verb = this.text('verb', c.verb === 'hate' ? 'hate' : 'like', c.verb === 'love' ? 85 : c.amount) ?? c.verb;
      const activity = this.activity(object.id);
      if (activity) return `${verb} ${gerund(activity.phrase)}${this.tail(c)}`;
      return `${verb} ${this.bare(object) ?? this.np(object, 'O').text}${this.tail(c)}`;
    }
    const verb = this.verb(c.verb);
    return `${object ? withObject(verb, this.np(object, 'O', subject ?? undefined).text) : verb}${this.tail(c)}`;
  }

  /** The word for a state: "broken", "empty", "unfair". Null if the thing is not a state. */
  private stateWord(c: Clause): string | null {
    if (c.object?.kind !== 'thing') return null;
    // A vase is not "out of order", and does not "work": what is fragile is smashed, or mended.
    const other = c.object.id === 'broken' ? 'smashed' : c.object.id === 'working' ? 'mended' : null;
    const id = other && c.subject.kind === 'object' && this.fragile(c.subject.type) && this.lang.lexicon.has('adj', other) ? other : c.object.id;
    const word = this.word('adj', id, c.amount);
    if (!word || word.phrase) return null;
    return this.emphasis(c.amount, word) + word.text;
  }

  private fragile(type: string): boolean {
    return this.sim.world.objects.some((o) => o.type.id === type && o.type.fragile === true);
  }

  /** A thing by its name, even if it was just spoken of: for where "it" would not be understood. */
  private named(ref: Ref, role: 'S' | 'O'): string {
    if (ref.kind !== 'object' && ref.kind !== 'room') return this.np(ref, role).text;
    const mentioned = this.mentioned;
    const it = this.it;
    this.mentioned = [];
    this.it = undefined;
    const text = this.np(ref, role).text;
    this.mentioned = [...mentioned, ...this.mentioned];
    this.it = it;
    return text;
  }

  /** Whether the place a thing is in goes without saying: they are standing at it, or it was just named. */
  private understood(ref: Ref): boolean {
    return sameRef(ref, this.it) || sameRef(ref, this.here) || this.again(ref);
  }

  // --- Clauses -------------------------------------------------------------

  /** A whole clause, in lower case and with no full stop: "the fridge is empty", "you have not done your homework". */
  clause(c: Clause): string {
    const negative = this.negative(c);
    const object = c.object;

    // A store and what is in it: "there is a cake in the fridge", "the fridge is empty".
    if (c.verb === 'hold' && object?.kind === 'thing') {
      const none = object.id === 'none' || (object.id === 'food' && negative);
      if (none) return this.voice.child ? 'there is no food' : `${this.np(c.subject, 'S').text} is empty${this.tail(c)}`;
      const inside = this.understood(c.subject) ? '' : ` in ${this.np(c.subject, 'O').text}`;
      const item = this.bare(object) ?? object.id;
      if (negative) return `there is no ${item}${inside}${this.tail(c)}`;
      return `there is ${COUNTED.has(item) ? withArticle(item) : item}${inside}${this.tail(c)}`;
    }
    if (c.verb === 'be' && object?.kind === 'thing' && object.id === 'empty' && this.voice.child && c.subject.kind === 'object' && !negative) {
      return `there is no food${this.tail(c)}`;
    }

    const subject = this.np(c.subject, 'S');
    const past = c.time === 'past';

    if (c.verb === 'be-in' && object) return `${subject.text} ${be(subject.person, subject.plural, past)}${negative ? ' not' : ''} in ${this.np(object, 'O').text}`;

    // How someone feels: the number picks the word.
    if (c.verb === 'feel' && object?.kind === 'thing') {
      const amount = c.amount === undefined ? undefined : this.voice.heat < 0.35 && !this.voice.child ? c.amount - 18 : c.amount;
      const word = this.word('adj', object.id, amount);
      if (word) {
        if (word.phrase) return `${subject.text} ${conjugate(word.text, { person: subject.person, plural: subject.plural, tense: past ? 'past' : 'usually', negative })}${this.tail(c)}`;
        return `${subject.text} ${be(subject.person, subject.plural, past)}${negative ? ' not' : ''} ${this.emphasis(c.amount, word)}${word.text}${this.tail(c)}`;
      }
    }

    // How something is.
    if (c.verb === 'be' && object) {
      const state = this.stateWord(c);
      const rest = state ?? this.np(object, 'O', subject).text;
      return `${subject.text} ${be(subject.person, subject.plural, past)}${negative ? ' not' : ''} ${rest}${this.tail(c)}`;
    }

    const modal = this.modal(c);
    const options = { person: subject.person, plural: subject.plural, tense: this.tense(c, modal), negative, ...(modal ? { modal } : {}) };
    return `${subject.text} ${conjugate(this.phrase(c, subject), options)}`;
  }

  /** The clause as a yes-or-no question, without the question mark: "is the TV broken". */
  ask(c: Clause): string | null {
    const object = c.object;
    if (c.verb === 'hold' && object?.kind === 'thing') {
      const inside = this.understood(c.subject) ? '' : ` in ${this.np(c.subject, 'O').text}`;
      const item = this.bare(object) ?? object.id;
      return `is there ${object.id === 'food' ? 'any food' : COUNTED.has(item) ? withArticle(item) : item}${inside}`;
    }
    const subject = this.np(c.subject, 'S');
    const past = c.time === 'past';
    if (c.verb === 'be' && object) {
      const state = this.stateWord(c);
      return `${be(subject.person, subject.plural, past)} ${subject.text} ${state ?? this.np(object, 'O', subject).text}${this.tail(c)}`;
    }
    if (c.verb === 'feel' && object?.kind === 'thing') {
      const word = this.word('adj', object.id, c.amount);
      if (!word) return null;
      if (!word.phrase) return `${be(subject.person, subject.plural, past)} ${subject.text} ${word.text}`;
      return question(word.text, subject.text, { person: subject.person, plural: subject.plural, tense: past ? 'past' : 'usually' });
    }
    const modal = this.modal(c);
    return question(this.phrase(c, subject), subject.text, { person: subject.person, plural: subject.plural, tense: this.tense(c, modal), ...(modal ? { modal } : {}) });
  }

  /** The verb phrase alone, for orders, offers and proposals: "watch TV", "fix the TV". */
  vp(c: Clause): string {
    const who = this.np(c.subject, 'S');
    return `${this.negative(c) ? 'do not ' : ''}${this.phrase(c, who)}`;
  }

  /** What a short question or a rule names: "TV?", "Homework first." */
  topic(c: Clause): string | null {
    const object = c.object;
    if (!object) return null;
    if (object.kind === 'thing') {
      const activity = this.activity(object.id);
      if (activity) return this.objectName(activity.type);
    }
    return this.bare(object);
  }

  /** What to call the listener, if anything: Mom, a pet name, a mild insult, or their name. */
  address(force: boolean, tone: string): string | null {
    const listener = this.listener;
    if (!listener) return null;
    if (this.addressed === undefined) {
      if (!force && this.rng.next() >= 0.25 + 0.3 * this.voice.chatty) this.addressed = null;
      else {
        const role = this.speaker.relations[listener.id]?.role;
        const about = attitudeTo(this.sim, this.speaker, listener).word;
        const sore = about === 'cold' || about === 'hostile' || tone === 'angry' || tone === 'irritated';
        const fond = (about === 'devoted' || about === 'warm') && this.voice.polite > 0.6 && !sore;
        if (role === 'parent') this.addressed = this.nameOf(listener);
        else if (role === 'sibling' && sore && this.rng.next() < 0.4) this.addressed = this.text('insult', 'insult') ?? listener.name;
        else if ((role === 'child' || role === 'spouse') && fond && this.rng.next() < 0.35) this.addressed = this.text('pet', 'pet') ?? listener.name;
        else this.addressed = listener.name;
      }
    }
    return this.addressed;
  }

  /** How they know: "I looked", "Mom said so". */
  report(thought: Thought): string | null {
    const report = thought.report;
    if (!report) return null;
    // What happened was seen; how things stand was looked at.
    if (report.verb === 'see') return this.text('phrase', thought.content.time === 'past' && thought.content.verb !== 'be' ? 'i-saw' : 'i-looked') ?? this.text('phrase', 'i-looked');
    if (report.verb === 'think') return 'I think so';
    const by = this.np(report.by, 'S');
    return this.rng.next() < 0.5 || by.person === 1 ? `${by.text} said so` : `${by.text} told me`;
  }

  /** The content as something reported: "The Voice said there is a cake". */
  reported(thought: Thought): string | null {
    const report = thought.report;
    if (!report) return null;
    if (report.verb === 'think') return `I think ${this.clause(thought.content)}`;
    const by = this.np(report.by, 'S');
    if (report.verb === 'see') return `${by.text} saw that ${this.clause(thought.content)}`;
    return `${by.text} said ${this.clause(thought.content)}`;
  }

  /** What a word means, in plainer words: "very tired". */
  means(text: string): string | null {
    const found = this.lang.lexicon.meaningOf(text);
    if (!found) return null;
    const plain = this.lang.lexicon.plain(found.entry.kind, found.entry.meaning);
    if (!plain || plain.text === text) return null;
    if (found.entry.kind === 'verb') return `to ${plain.text}`;
    if (found.word.strength !== null && plain.strength !== null && found.word.strength - plain.strength >= 15) return `very ${plain.text}`;
    return plain.text;
  }

  // --- Patterns ------------------------------------------------------------

  tags(thought: Thought): Set<string> {
    const tags = new Set<string>();
    const { content } = thought;
    const subject = content.subject;
    if (subject.kind === 'person') {
      if (subject.id === this.speaker.id) tags.add('self');
      else if (this.listener && subject.id === this.listener.id) tags.add('you');
    } else tags.add('world');
    if (content.verb === 'feel') tags.add('feel');
    if (thought.reason) tags.add('reason');
    if (thought.report) tags.add('report');
    if (this.listener) tags.add('to');
    const voice = this.voice;
    if (voice.chatty < 0.4) tags.add('terse');
    if (voice.chatty > 0.6) tags.add('chatty');
    if (voice.polite > 0.6) tags.add('polite');
    if (voice.polite < 0.35) tags.add('rude');
    if (voice.heat > 0.55) tags.add('hot');
    tags.add(voice.child ? 'child' : voice.teen ? 'teen' : 'adult');
    if (voice.sarcastic) tags.add('sarcastic');
    tags.add(thought.tone ?? TONE_FALLBACK);
    if (thought.kind) tags.add(`k:${thought.kind}`);
    if (thought.name) tags.add('nick');
    return tags;
  }

  /** Fills one slot, or null if this thought has nothing for it: the pattern then does not fit. */
  slot(slot: string, thought: Thought): string | null {
    const tone = thought.tone ?? TONE_FALLBACK;
    const { content, reason } = thought;
    switch (slot) {
      case 'C':
        return this.clause(content);
      case 'R':
        return reason ? this.clause(reason) : null;
      case 'Q':
        return this.ask(content);
      case 'State':
      case 'state': {
        if (content.object?.kind !== 'thing') return null;
        const amount = content.amount;
        const word = this.word('adj', content.object.id, amount);
        return word && !word.phrase ? word.text : null;
      }
      case 'vp':
      case 'Vp':
        return this.vp(content);
      case 'ving':
        return gerund(this.phrase(content, this.np(content.subject, 'S')));
      case 'rving':
        return reason ? gerund(this.phrase(reason, this.np(reason.subject, 'S'))) : null;
      case 'rpart':
        return reason ? participle(this.phrase(reason, this.np(reason.subject, 'S'))) : null;
      case 'Topic': {
        const topic = this.topic(content);
        return topic ? capitalise(topic) : null;
      }
      case 'opener':
        return this.text('opener', `open.${tone}`) ?? this.text('opener', 'open.neutral');
      case 'to,': {
        const name = this.address(false, tone);
        return name ? `${name}, ` : '';
      }
      case ',to': {
        const name = this.address(false, tone);
        return name ? `, ${name}` : '';
      }
      case 'to!':
        return this.address(true, tone);
      case ',insult': {
        const insult = this.text('insult', 'insult');
        return insult ? `, ${insult}` : '';
      }
      case 'an:insult': {
        const insult = this.text('insult', 'insult');
        return insult ? withArticle(insult) : null;
      }
      case 'report':
        return this.report(thought);
      case 'reported':
        return this.reported(thought);
      case 'quote':
        return content.object?.kind === 'thing' && content.object.id.startsWith('word:') ? `'${content.object.id.slice(5)}'` : null;
      case 'means':
        return content.object?.kind === 'thing' && content.object.id.startsWith('word:') ? this.means(content.object.id.slice(5)) : null;
      case 'catch':
        return this.voice.catchphrase;
      // --- Asking around, and jokes (sections 8.5 and 8.6).
      case 'did':
        // The deed without the doer: "Who broke the vase?", "Remember when you flooded the bathroom?"
        return conjugate(this.phrase(content, null), { person: 2, plural: false, tense: 'past' });
      case 'v':
        return this.verb(content.verb);
      case 'O':
        return content.object ? (thought.act === 'Tease' ? this.named(content.object, 'O') : this.np(content.object, 'O').text) : null;
      case 'is-O': {
        // "is the guitar", "are the toys".
        if (!content.object) return null;
        const o = this.np(content.object, 'S');
        return `${be(o.person, o.plural)} ${o.text}`;
      }
      case 'RS':
        return reason ? (thought.act === 'Tease' ? this.named(reason.subject, 'S') : this.np(reason.subject, 'S').text) : null;
      case 'comp': {
        if (content.object?.kind !== 'thing') return null;
        // One word that can be made more of: "messier", "more ridiculous".
        const words = this.lang.lexicon.known('adj', content.object.id, this.voice).filter((w) => !w.phrase && !w.text.includes(' '));
        const word = words[this.rng.int(Math.max(1, words.length))];
        return word ? comparative(word.text) : null;
      }
      case 'nick':
        return thought.name ?? null;
      case 'mimic':
        return this.listener?.speech.catchphrase ?? null;
      case 'outing': {
        // What they are off to do, as a jaunt: "going for a bath", "off to watch TV".
        const activity = reason?.object?.kind === 'thing' ? this.activity(reason.object.id) : null;
        if (!activity) return null;
        const jaunt = /^(?:take|have) (an? .+)$/i.exec(activity.phrase);
        return jaunt ? `going for ${jaunt[1]}` : `off to ${activity.phrase}`;
      }
      case 'AsName': {
        // How they feel, taken for their name: "Hi, Hungry."
        if (content.object?.kind !== 'thing') return null;
        const word = this.word('adj', content.object.id, content.amount);
        return word && !word.phrase ? capitalise(word.text) : null;
      }
      case 'Self': {
        // What the listener calls the speaker: Dad, or their name.
        const listener = this.listener;
        if (listener?.relations[this.speaker.id]?.role === 'parent') {
          const kin = this.lang.lexicon.plain('kin', this.speaker.sex === 'f' ? 'mother' : 'father');
          if (kin) return kin.text;
        }
        return this.speaker.name;
      }
      default: {
        const colon = slot.indexOf(':');
        const name = slot.slice(0, colon);
        const arg = slot.slice(colon + 1);
        if (name === 'p') return this.text('phrase', arg);
        if (name === 'e') return this.text('excl', `excl.${arg}`);
        return null;
      }
    }
  }

  /** One thought as one or two sentences, by a pattern that fits; null if none does. */
  thought(thought: Thought, stale: readonly number[], first = true): { text: string; pattern: Pattern } | null {
    const tags = this.tags(thought);
    let fitting = this.lang.patternsFor(thought.act).filter((p) => p.need.every((t) => tags.has(t)) && !p.not.some((t) => tags.has(t)));
    // What follows in the same breath takes no opener: "There is no cake. The Voice lied!"
    if (!first) {
      const plain = fitting.filter((p) => !p.slots.includes('opener'));
      if (plain.length > 0) fitting = plain;
    }
    // A thought of a particular kind keeps to the patterns made for it, if there are any.
    if (thought.kind) {
      const own = fitting.filter((p) => p.need.includes(`k:${thought.kind}`));
      if (own.length > 0) fitting = own;
    }
    const fresh = fitting.filter((p) => !stale.includes(p.index));
    const pool = fresh.length > 0 ? fresh : fitting;
    // The more a pattern asks for, the better it fits: it gets more of a chance.
    const order = pool
      .map((p) => ({ p, key: this.rng.next() ** (1 / (1 + p.need.length)) }))
      .sort((a, b) => b.key - a.key)
      .map((entry) => entry.p);
    for (const pattern of order) {
      const mark = this.mentioned.length;
      const used = this.words.length;
      let failed = false;
      const text = pattern.text.replace(/\{([^{}]+)\}/g, (_, slot: string) => {
        const value = failed ? null : this.slot(slot, thought);
        if (value === null) failed = true;
        return value ?? '';
      });
      if (!failed) return { text, pattern };
      this.mentioned.length = mark;
      this.words.length = used;
    }
    return null;
  }
}

const PARTICLES = new Set(['up', 'out', 'down', 'off', 'in', 'away', 'over', 'back']);

/** A verb with its object. A phrasal verb takes a pronoun in the middle: "sort out the tap", but "sort it out". */
function withObject(verb: string, object: string): string {
  const parts = verb.split(' ');
  if (parts.length === 2 && PARTICLES.has(parts[1]!) && /^(it|me|you|him|her|us|them)$/.test(object)) return `${parts[0]} ${object} ${parts[1]}`;
  return `${verb} ${object}`;
}

/** "watch TV" → "watching TV" */
function gerund(phrase: string): string {
  const space = phrase.indexOf(' ');
  const verb = space < 0 ? phrase : phrase.slice(0, space);
  return verbForms(verb).ing + (space < 0 ? '' : phrase.slice(space));
}

/** "play a trick on you" → "played a trick on you" */
function participle(phrase: string): string {
  const space = phrase.indexOf(' ');
  const verb = space < 0 ? phrase : phrase.slice(0, space);
  return verbForms(verb).part + (space < 0 ? '' : phrase.slice(space));
}

/** Cleans up what empty slots leave behind: ". I am hungry", "Hello , Mom", "Yes.." */
function mend(text: string): string {
  return tidy(
    text
      .replace(/\s+/g, ' ')
      .replace(/^[\s.,!?]+/, '')
      .replace(/([.!?…])\s*[,.]+/g, '$1')
      .replace(/,\s*,/g, ',')
      .replace(/,\s*([.!?])/g, '$1'),
  );
}

/**
 * Says one or more thoughts in the speaker's voice. Returns null if there is
 * no pattern for one of them: then nothing is said.
 */
export function realise(sim: Sim, lang: Language, speaker: Character, thoughts: readonly Thought[], context: SayContext, rng: Rng): Spoken | null {
  const voice = voiceOf(sim, speaker, context.listener);
  const wording = new Wording(sim, lang, speaker, context.listener, voice, rng, context.it ?? null, context.here ?? null);
  const parts: string[] = [];
  const patterns: number[] = [];
  let sarcastic = false;
  for (const thought of thoughts) {
    const said = wording.thought(thought, [...(context.stalePatterns ?? []), ...patterns], parts.length === 0);
    if (!said) return null;
    parts.push(said.text);
    patterns.push(said.pattern.index);
    if (said.pattern.sarcastic) sarcastic = true;
  }
  let text = mend(parts.join(' '));
  if (text === '') return null;
  if (rng.next() < voice.contracts) text = contract(text);
  // Half asleep, the sentence trails off.
  if (voice.mumbling) text = text.replace(/[.!]$/, '…');
  return { text, sentences: sentencesOf(text), patterns, words: wording.words, sarcastic };
}
