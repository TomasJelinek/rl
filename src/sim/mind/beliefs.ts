import { TICKS_PER_DAY } from '../core/calendar.ts';

/**
 * Beliefs: the private facts a character holds to be true
 * (docs/design.md section 7). They come from seeing, from being told, or
 * from the Voice; they go stale and can be wrong.
 *
 *   (subject, relation, object, confidence, source, when)
 *   (fridge, holds food, none, 70, told by Tom, today 14:05)
 *
 * A character holds one belief per (subject, relation): learning something
 * new about the same matter replaces the old belief, and if the two
 * disagree, the old one has been proved wrong.
 */
export type BeliefSource =
  /** Saw it with their own eyes. */
  | { kind: 'seen' }
  /** Was told by another character. */
  | { kind: 'told'; by: number }
  /** Was told by the Voice. */
  | { kind: 'voice' }
  /** Took a dream for real (section 7.1). */
  | { kind: 'dream' }
  /** Worked it out from what adds up (section 8.5): nobody said so, and nobody saw. */
  | { kind: 'guess' };

export interface Belief {
  /** What it is about: "object:12", "person:2", "room:kitchen". */
  subject: string;
  /** "works", "clean", "holds:food", "is-in". */
  relation: string;
  /** "yes", "no", "some", "none", a room id. */
  object: string;
  /** 0–100 at the time it was learnt. */
  confidence: number;
  source: BeliefSource;
  /** The tick it was learnt or last confirmed. */
  tick: number;
}

/** Seeing is believing. */
export const SEEN: BeliefSource = { kind: 'seen' };
/** A belief nobody has checked for this long counts as stale. */
export const STALE_AFTER = 2 * TICKS_PER_DAY;
/** Below this a belief is no longer acted on: the character has to go and look. */
export const ACT_ON = 25;

export function subjectOfObject(index: number): string {
  return `object:${index}`;
}

export function subjectOfPerson(id: number): string {
  return `person:${id}`;
}

export function findBelief(beliefs: readonly Belief[], subject: string, relation: string): Belief | undefined {
  for (const belief of beliefs) if (belief.subject === subject && belief.relation === relation) return belief;
  return undefined;
}

/**
 * How sure the character still is. What was seen is trusted for a day and
 * then fades over the next two until it is no longer acted on; what was only
 * heard fades from the start.
 */
export function confidenceNow(belief: Belief, tick: number): number {
  // Who did what is about the past: it does not go stale as the state of a thing does.
  if (belief.relation === 'by') return belief.confidence;
  const age = Math.max(0, tick - belief.tick);
  // Where a thing is kept is a habit of the house: it is gone by for much longer, and never quite forgotten.
  if (belief.relation === 'at') {
    const kept = belief.source.kind === 'seen' ? 3 * TICKS_PER_DAY : 0;
    return belief.confidence * (1 - 0.5 * Math.min(1, Math.max(0, age - kept) / (10 * TICKS_PER_DAY)));
  }
  const grace = belief.source.kind === 'seen' ? TICKS_PER_DAY : 0;
  const fading = Math.min(1, Math.max(0, age - grace) / STALE_AFTER);
  return belief.confidence * (1 - 0.8 * fading);
}

export function isStale(belief: Belief, tick: number): boolean {
  return tick - belief.tick > STALE_AFTER;
}

export interface Learnt {
  /** The belief as it now stands. */
  belief: Belief;
  /** The belief it replaced, if that one said something else: it was wrong. */
  disproved: Belief | null;
  /** Whether anything changed at all (false when it only confirmed what was known). */
  news: boolean;
}

/**
 * Takes in a fact. What is seen always wins. What is told only replaces a
 * belief the character is less sure of: nobody is talked out of what they
 * saw a minute ago by someone they half trust. But news that is `fresher`
 * than what they hold (the teller saw it since) is taken from anyone they
 * trust at all: yesterday's sighting does not stand against today's.
 */
export function learn(beliefs: Belief[], incoming: Belief, tick: number, fresher = false): Learnt {
  const i = beliefs.findIndex((b) => b.subject === incoming.subject && b.relation === incoming.relation);
  if (i < 0) {
    beliefs.push(incoming);
    return { belief: incoming, disproved: null, news: true };
  }
  const old = beliefs[i]!;
  if (old.object === incoming.object) {
    // Confirmed. Keep whichever source is the more certain, with the fresher time.
    if (incoming.source.kind === 'seen' || incoming.confidence >= confidenceNow(old, tick)) beliefs[i] = incoming;
    else old.tick = Math.max(old.tick, incoming.tick);
    return { belief: beliefs[i]!, disproved: null, news: false };
  }
  const outweighed = incoming.confidence < confidenceNow(old, tick) && !(fresher && incoming.confidence >= ACT_ON);
  if (incoming.source.kind !== 'seen' && outweighed) {
    // Not convinced.
    return { belief: old, disproved: null, news: false };
  }
  beliefs[i] = incoming;
  return { belief: incoming, disproved: old, news: true };
}

/** What the character believes about a matter, or null if they have no idea or are no longer sure enough to act on it. */
export function believed(beliefs: readonly Belief[], subject: string, relation: string, tick: number): string | null {
  const belief = findBelief(beliefs, subject, relation);
  if (!belief || confidenceNow(belief, tick) < ACT_ON) return null;
  return belief.object;
}
