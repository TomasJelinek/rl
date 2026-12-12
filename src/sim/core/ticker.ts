import { TICKS_PER_REAL_SECOND } from './calendar.ts';

/** Pause, 1x, 5x and 30x. */
export const SPEEDS = [0, 1, 5, 30] as const;
export type Speed = (typeof SPEEDS)[number];

const FASTEST = SPEEDS[SPEEDS.length - 1]!;

/** If a frame takes very long, drop ticks instead of trying to catch up. */
const MAX_TICKS_PER_ADVANCE = 240;

/**
 * Turns elapsed real time into a number of simulation ticks.
 * It is given the elapsed time; it never reads a clock itself.
 */
export class Ticker {
  speed: Speed = 1;
  /** While set, an unpaused game runs at the top speed: the fast night (docs/DESIGN.md section 2). */
  fastForward = false;
  private pending = 0;

  /** The speed the game is really running at. */
  get effectiveSpeed(): number {
    if (this.speed === 0) return 0;
    return this.fastForward ? FASTEST : this.speed;
  }

  /** Returns how many ticks to run for this much real time. */
  advance(realSeconds: number): number {
    if (this.speed === 0 || realSeconds <= 0) return 0;
    this.pending += realSeconds * TICKS_PER_REAL_SECOND * this.effectiveSpeed;
    let ticks = Math.floor(this.pending);
    this.pending -= ticks;
    if (ticks > MAX_TICKS_PER_ADVANCE) {
      ticks = MAX_TICKS_PER_ADVANCE;
      this.pending = 0;
    }
    return ticks;
  }

  /** How far we are into the next tick, 0..1. Used to smooth drawing. */
  get fraction(): number {
    return this.speed === 0 ? 1 : this.pending;
  }
}
