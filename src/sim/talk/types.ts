import type { Clause, Ref, Thought, Tone } from '../mind/thought.ts';
import type { JokeRef } from './humour.ts';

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
  /** The deed it is about (section 8.5), by its id. */
  deed?: number;
  /** Who is named in it: the one blamed, the one seen. */
  who?: number;
  /** It was said against better knowledge. */
  lie?: boolean;
  /** The joke made (section 8.6). */
  joke?: JokeRef;
  /** The kind of event a story is about: "flooded", "prank". */
  what?: string;
  /** How many times the story has changed on its way here. */
  drift?: number;
  /** The room someone was seen in. */
  room?: string;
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
  /** What saying it brings about, once it has really been said. Run once, and then dropped. */
  said?: () => void;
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

/** A line waiting for its moment: an answer called across the room, outside any conversation (section 8.4, groups). */
export interface Cue {
  /** The line is an apology to whoever it is said to: it settles what was between them. */
  sorry?: boolean;
  /** The line takes this person's side against whoever it is said to. */
  sides?: number;
  /** Lines that follow once this one has been said; their `at` counts from then. */
  then?: Cue[];
  at: number;
  speaker: number;
  to: number | null;
  thoughts: Thought[];
  gesture?: string;
}

/** A name earned from a deed (section 8.6). One that gets laughs sticks. */
export interface Nickname {
  of: number;
  name: string;
  /** Who coined it, and when. */
  by: number;
  tick: number;
  /** What it was earned by: "flooded", "lazy". */
  from: string;
  laughs: number;
  stuck: boolean;
}

/** Something one person promised another (section 8.4). Keeping it raises Trust; breaking it is an open wrong. */
export interface Deal {
  id: number;
  by: number;
  to: number;
  what: 'homework' | 'repair' | 'hush';
  /** The thing to be mended, or cleaned as the price of silence. */
  object?: number;
  /** The secret that silence was bought for. */
  deed?: number;
  made: number;
  due: number;
  /** The one who promised has done it. */
  done?: boolean;
}
