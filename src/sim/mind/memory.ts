import { TICKS_PER_DAY } from '../core/calendar.ts';
import type { Clause } from './thought.ts';

/**
 * Memory: what turns a single moment into a relationship
 * (docs/design.md section 4.10).
 *
 *   (when, what happened, who did it, to whom, where, weight, source)
 *
 * Significant memories are kept for life and fade slowly without ever
 * reaching nothing. Routine events merge into counts.
 */
export type MemorySource = 'own' | 'witnessed' | 'told' | 'dream';

export interface Memory {
  tick: number;
  /** The kind of event: "row", "prank", "comfort", "walked-in". */
  what: string;
  /** Who did it, or null when it just happened (a sickness, a mishap of one's own). */
  actor: number | null;
  /** To whom, or null. */
  target: number | null;
  /** The room it happened in. */
  where: string | null;
  /** -100 (humiliated in front of everyone) .. +100 (cared for while ill). */
  weight: number;
  source: MemorySource;
  /** Who told them, for second-hand memories and for beliefs that proved false. */
  by?: number | 'voice';
  /** The plain sentence, until speech can tell it from the clause. */
  text?: string;
  /** A kindness that has been acknowledged. */
  thanked?: boolean;
  /** A wrong that has already been answered with a cold shoulder for all to see. */
  shown?: boolean;
  /** The event as a thought, so that it can be told. */
  clause?: Clause;
  /** A wrong done to the one remembering it, not yet settled: it still stings in full. */
  open?: boolean;
  /** The deed it is a memory of (section 8.5), by its id. */
  deed?: number;
  /** Kept as a story, not as a feeling: it does not colour how they see the person. A mishap seen, a tale heard. */
  light?: boolean;
  /** How many times the story changed on its way to them (section 8.5, gossip drifts). */
  drift?: number;
  /** How it was settled, once it was. A settled wrong stays in memory but no longer stings. */
  settled?: 'apology' | 'made-up' | 'paid-back' | 'forgiven';
}

/** Beyond this weight a memory is significant, and kept for life. */
export const SIGNIFICANT = 20;
/** A character holds a few hundred significant memories. */
export const MAX_MEMORIES = 300;
/** The sting or warmth halves in this time, down to a floor it never goes below. */
const HALF_LIFE = 14 * TICKS_PER_DAY;
const FLOOR = 0.3;
/** What is left of a wrong once it is settled. */
const SETTLED = 0.2;

export interface Recall {
  memories: Memory[];
  /** Routine events as counts: "chat:1" → 212 chats with character 1. */
  routine: Record<string, number>;
}

/** How much a memory is felt now: it fades, but an open wrong does not, and a settled one barely stings. */
export function feeling(memory: Memory, tick: number): number {
  if (memory.settled) return memory.weight * SETTLED;
  if (memory.open) return memory.weight;
  const age = Math.max(0, tick - memory.tick);
  return memory.weight * (FLOOR + (1 - FLOOR) * Math.pow(0.5, age / HALF_LIFE));
}

export function routineKey(what: string, other: number | null): string {
  return other === null ? what : `${what}:${other}`;
}

/**
 * Stores an experience. A significant one is kept; a routine one only adds
 * to a count. Returns the stored memory, or null if it was merged.
 */
export function remember(recall: Recall, memory: Memory, owner: number): Memory | null {
  if (Math.abs(memory.weight) <= SIGNIFICANT && !memory.light) {
    // The other person in it, from the owner's point of view.
    const other = memory.actor !== null && memory.actor !== owner ? memory.actor : memory.target !== owner ? memory.target : null;
    const key = routineKey(memory.what, other);
    recall.routine[key] = (recall.routine[key] ?? 0) + 1;
    return null;
  }
  recall.memories.push(memory);
  if (recall.memories.length > MAX_MEMORIES) forgetWeakest(recall, memory.tick);
  return memory;
}

/** Makes room: the faintest memory goes, never an open wrong. */
function forgetWeakest(recall: Recall, tick: number): void {
  let weakest = -1;
  let least = Infinity;
  recall.memories.forEach((m, i) => {
    if (m.open) return;
    const felt = Math.abs(feeling(m, tick));
    if (felt < least) {
      least = felt;
      weakest = i;
    }
  });
  if (weakest >= 0) recall.memories.splice(weakest, 1);
  else recall.memories.shift();
}

/** Whether a memory is about a person from the owner's point of view: something they did, or something done to them. */
export function concerns(memory: Memory, other: number): boolean {
  return memory.actor === other || memory.target === other;
}

/** The memories about a person that come back on seeing them, strongest first (section 4.10, meeting again). */
export function memoriesAbout(recall: Recall, other: number, tick: number): Memory[] {
  return recall.memories
    .filter((m) => concerns(m, other))
    .sort((a, b) => Math.abs(feeling(b, tick)) - Math.abs(feeling(a, tick)));
}

export type AttitudeWord = 'devoted' | 'warm' | 'easy' | 'cool' | 'cold' | 'hostile';

export interface Attitude {
  word: AttitudeWord;
  /** What the memories about the person add up to. */
  score: number;
  /** The memory that explains it best, or null. */
  because: Memory | null;
  /** An open wrong by that person, if there is one. */
  grievance: Memory | null;
}

/**
 * How one person feels about another, from what they remember of them and
 * how they stand in general (Affinity). An open wrong makes for a cold
 * greeting however warm things were before.
 */
export function attitude(recall: Recall, other: number, owner: number, affinity: number, tick: number): Attitude {
  const about = memoriesAbout(recall, other, tick);
  let score = affinity * 0.5;
  let grievance: Memory | null = null;
  for (const m of about) {
    if (m.light) continue;
    // What the other did counts in full; what the owner did to them weighs on the owner much less.
    const share = m.actor === other ? 1 : 0.25;
    score += feeling(m, tick) * share * 0.5;
    if (m.open && m.actor === other && m.target === owner && (!grievance || m.weight < grievance.weight)) grievance = m;
  }
  let word: AttitudeWord;
  if (grievance) word = score < -40 ? 'hostile' : 'cold';
  else if (score >= 45) word = 'devoted';
  else if (score >= 20) word = 'warm';
  else if (score >= 0) word = 'easy';
  else if (score >= -25) word = 'cool';
  else word = score < -50 ? 'hostile' : 'cold';
  return { word, score, because: grievance ?? about.find((m) => !m.light) ?? null, grievance };
}

/** Settles every open wrong one person holds against another. Returns how many there were. */
export function settle(recall: Recall, culprit: number, how: NonNullable<Memory['settled']>): number {
  let settled = 0;
  for (const m of recall.memories) {
    if (m.open && m.actor === culprit) {
      m.open = false;
      m.settled = how;
      settled++;
    }
  }
  return settled;
}
