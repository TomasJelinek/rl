import type { Character } from '../agent/character.ts';
import { TICKS_PER_DAY } from '../core/calendar.ts';
import { person, type Ref, type Thought, type Tone } from '../mind/thought.ts';
import type { Move, MoveData } from './types.ts';

/**
 * The small parts every turn of a conversation is put together from
 * (docs/design.md section 8.4).
 */

/** Nobody tells the same person the same thing twice in this long. */
export const TELL_AGAIN = TICKS_PER_DAY;

export function I(c: Character): Ref {
  return person(c.id);
}

export function trustIn(c: Character, other: Character): number {
  return c.relations[other.id]?.trust ?? 50;
}

export function affinity(c: Character, other: Character): number {
  return c.relations[other.id]?.affinity ?? 0;
}

export function mark(c: Character, listener: Character, key: string, tick: number): void {
  c.told[`${listener.id}|${key}`] = tick;
}

export function toldLately(c: Character, listener: Character, key: string, tick: number, within = TELL_AGAIN): boolean {
  const at = c.told[`${listener.id}|${key}`];
  return at !== undefined && tick - at < within;
}

/** How long a note of what was said to whom, or of a joke made, is worth keeping. */
const KEEP_TOLD = 14 * TICKS_PER_DAY;
const KEEP_JOKES = 30 * TICKS_PER_DAY;

/** Once a day: notes of what was said long ago are dropped, so that they do not pile up over a long game. */
export function forgetOldTalk(c: Character, tick: number): void {
  for (const key of Object.keys(c.told)) if (tick - c.told[key]! > KEEP_TOLD) delete c.told[key];
  for (const key of Object.keys(c.jokes)) if (!c.jokes[key]!.running && tick - c.jokes[key]!.last > KEEP_JOKES) delete c.jokes[key];
  // Jokes made of one particular mishap carry its tick: once that is long ago, so is how they took it.
  for (const key of Object.keys(c.butt)) {
    const at = /@(\d+)$/.exec(key);
    if (at && tick - Number(at[1]) > KEEP_JOKES) delete c.butt[key];
  }
}

/** A turn that closes the matter. */
export const done = (speaker: Character, thoughts: Thought[], topic: string, extra: Partial<Move> = {}): Move => ({ speaker: speaker.id, thoughts, topic, expects: false, ...extra });

/** A turn that calls for an answer. */
export const more = (speaker: Character, thoughts: Thought[], topic: string, data?: MoveData, extra: Partial<Move> = {}): Move => ({
  speaker: speaker.id,
  thoughts,
  topic,
  expects: true,
  ...(data ? { data } : {}),
  ...extra,
});

/** A short answer that is all phrase: "Okay.", "Oh no.", "Me too." */
export const short = (c: Character, act: Thought['act'], kind: string, tone?: Tone): Thought => ({ act, kind, content: { subject: I(c), verb: 'say' }, ...(tone ? { tone } : {}) });

/** A candidate for the next matter of a conversation. */
export interface Candidate {
  key: string;
  score: number;
  about: string[];
  make: () => Move;
}
