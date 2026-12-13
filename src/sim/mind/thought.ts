/**
 * Thoughts: small structures that belong to no particular language
 * (docs/design.md section 8.1). The simulation thinks in these; the language
 * pack turns them into words. Memories and the Chronicle store them too, so
 * anything that happened can be told later, by anyone, in their own voice.
 */

/** Something a thought can be about. */
export type Ref =
  | { kind: 'person'; id: number }
  /** An object of a type; `index` picks out one particular object. */
  | { kind: 'object'; type: string; index?: number }
  | { kind: 'room'; id: string }
  /**
   * Any other concept: a food, a need, a state ("cake", "hunger", "broken"),
   * an activity as `type.action` ("tv.watch"), or `vp:` and a verb phrase
   * taken from the data as it stands ("vp:beat the final boss").
   */
  | { kind: 'thing'; id: string }
  /** A belonging, by its id: Viktor's wallet, the shed key (section 10.2). */
  | { kind: 'item'; id: number }
  /** The Voice: the player. */
  | { kind: 'voice' };

export type Mode = 'is' | 'is-not' | 'wants' | 'can' | 'cannot' | 'must' | 'might';
export type Time = 'past' | 'now' | 'future' | 'usually' | 'perfect';

/** Who does what to whom, with what, where and when. */
export interface Clause {
  subject: Ref;
  /** A verb concept: "eat", "break", "be", "feel", "have", "hug". */
  verb: string;
  object?: Ref;
  where?: Ref;
  mode?: Mode;
  time?: Time;
  /** A number behind a word on a scale: Hunger 88 is "starving". Always "how much", 0–100: the bigger, the stronger the word. */
  amount?: number;
  /** When and how, as time words of the lexicon: "last-week", "again", "first", "later", "for-an-hour", "too". */
  how?: string[];
  /** Together with whom. */
  with?: Ref;
}

export type Act =
  | 'Greet'
  | 'Inform'
  | 'Ask'
  | 'Propose'
  | 'Request'
  | 'Offer'
  | 'Promise'
  | 'Threaten'
  | 'Complain'
  | 'Praise'
  | 'Thank'
  | 'Apologise'
  | 'Accuse'
  | 'Deny'
  | 'Confess'
  | 'Tease'
  | 'Comfort'
  | 'Remind'
  | 'Agree'
  | 'Disagree'
  | 'Refuse'
  | 'Farewell';

export type Link = 'because' | 'but' | 'and' | 'so' | 'if';
export type Tone = 'neutral' | 'warm' | 'irritated' | 'angry' | 'sad' | 'playful' | 'cold' | 'ashamed' | 'excited' | 'afraid';

export interface Thought {
  act: Act;
  content: Clause;
  /** The real cause, taken from the simulation. */
  reason?: Clause;
  link?: Link;
  tone?: Tone;
  /** "I think that ...", "Mom said that ...", "I saw that ...". */
  report?: { by: Ref; verb: 'think' | 'say' | 'see' };
  /** Who it is said to, if anyone. */
  to?: Ref;
  /**
   * What sort of thing it is within its act, for choosing a sentence pattern:
   * an Ask can be "how" (are you), "doing", "why", "word"; a Request can ask
   * "permission" or a "favour". Not part of the meaning the listener takes in.
   */
  kind?: string;
  /** A name to call someone by, coined in this language and kept as it was coined: a nickname (section 8.6). */
  name?: string;
}

export function person(id: number): Ref {
  return { kind: 'person', id };
}

export function objectRef(type: string, index?: number): Ref {
  return index === undefined ? { kind: 'object', type } : { kind: 'object', type, index };
}

export function roomRef(id: string): Ref {
  return { kind: 'room', id };
}

/** The Voice: the player. */
export function voiceRef(): Ref {
  return { kind: 'voice' };
}

export function thing(id: string): Ref {
  return { kind: 'thing', id };
}

export function sameRef(a: Ref | undefined, b: Ref | undefined): boolean {
  if (!a || !b) return a === b;
  if (a.kind !== b.kind) return false;
  switch (a.kind) {
    case 'person':
      return a.id === (b as typeof a).id;
    case 'object':
      return a.type === (b as typeof a).type && a.index === (b as typeof a).index;
    case 'room':
      return a.id === (b as typeof a).id;
    case 'thing':
      return a.id === (b as typeof a).id;
    case 'item':
      return a.id === (b as typeof a).id;
    case 'voice':
      return true;
  }
}
