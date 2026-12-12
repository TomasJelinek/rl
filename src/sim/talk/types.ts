import type { Clause, Ref, Thought, Tone } from '../mind/thought.ts';

/** One thing said: what the player reads, and the thought behind it (docs/design.md section 8.5). */
export interface Utterance {
  id: number;
  tick: number;
  speaker: number;
  /** Who it was said to, or null when said to nobody: a mutter, an outcry. */
  to: number | null;
  text: string;
  /** What was meant. The listener takes in this, not the text. */
  thoughts: Thought[];
  /** What it is about: all that is left of the bubble at speed. */
  icon: string;
  tone: Tone;
  /** A laugh, an eye-roll, a sigh beside the bubble. */
  gesture?: string;
  /** The conversation it belongs to, if any. */
  talk: number | null;
  /** Everyone in earshot, the listener included. */
  heard: number[];
  sarcastic: boolean;
  /** A word in it that the child it was said to does not know. */
  hard?: string;
}

/** A fact as the simulation keeps it in beliefs: "object:12 / works / no". */
export interface Fact {
  subject: string;
  relation: string;
  value: string;
}

/** What one turn carries besides its words: what the reply will need to know. */
export interface MoveData {
  fact?: Fact;
  clause?: Clause;
  reason?: Clause;
  need?: string;
  object?: number;
  action?: string;
  word?: string;
  /** The tick of the memory being told: with what it is of, that names it. */
  memory?: number;
  /** How many times "why" has been asked. */
  depth?: number;
  /** The reason behind a refusal, for whoever asks why. */
  why?: Clause;
  /** What the other one said, when this turn says otherwise. */
  claim?: Fact;
  /** A word in it that the child it was said to does not know. */
  hard?: string;
  /** It was said with a good word for a bad thing. */
  sarcastic?: boolean;
  /** The turn a child's question cut into: the talk goes back to it once the word is explained. */
  back?: Move;
}

/** One turn of a conversation, before it is put into words. */
export interface Move {
  speaker: number;
  thoughts: Thought[];
  /** Where in the reply table this turn stands: "news", "news.disagree", "permission.offer". */
  topic: string;
  /** Whether it calls for an answer. */
  expects: boolean;
  /** The conversation ends with it. */
  ends?: boolean;
  gesture?: string;
  data?: MoveData;
}

/** A conversation between two people (section 8.4). Others in earshot hear it, and may put a word in. */
export interface Talk {
  id: number;
  /** Who started it, and who they turned to. */
  a: number;
  b: number;
  /** What it is on the surface: a chat, a row, comforting, saying sorry. */
  action: string;
  turns: number;
  /** The tick of the next turn. */
  next: number;
  last: Move | null;
  /** What was last talked about: it can be "it". */
  it: Ref | null;
  /** The matters already gone over. */
  topics: string[];
  /** The concepts the last matter touched: the next one drifts from there. */
  about: string[];
  /** What the one who started it wants leave for, if that is why they came. */
  asking: { object: number; action: string } | null;
  /** Someone else in earshot has already put a word in. */
  joined: boolean;
  /** The last word has been said; it ends when the bubble has been read. */
  closing: boolean;
  over: boolean;
}

/** Something one person promised another (section 8.4). Keeping it raises Trust; breaking it is an open wrong. */
export interface Deal {
  id: number;
  by: number;
  to: number;
  what: 'homework' | 'repair';
  /** The thing to be mended. */
  object?: number;
  made: number;
  due: number;
  /** The one who promised has done it. */
  done?: boolean;
}
