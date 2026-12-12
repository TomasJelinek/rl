import { describe, expect, it } from 'vitest';
import {
  TICKS_PER_DAY,
  TICKS_PER_GAME_MINUTE,
  dateAtTick,
  formatDate,
} from '../src/sim/core/calendar.ts';
import { Rng } from '../src/sim/core/rng.ts';
import { Ticker } from '../src/sim/core/ticker.ts';
import { novakSim } from './helpers.ts';

describe('calendar', () => {
  it('starts on Monday, Spring, Year 1 at 06:00', () => {
    expect(formatDate(dateAtTick(0))).toBe('Monday · Spring · Year 1 · 06:00 · Day 1');
  });

  it('counts one game minute per 20 ticks', () => {
    expect(formatDate(dateAtTick(TICKS_PER_GAME_MINUTE - 1))).toContain('06:00');
    expect(formatDate(dateAtTick(TICKS_PER_GAME_MINUTE))).toContain('06:01');
  });

  it('rolls over at midnight, not at 06:00', () => {
    const justBeforeMidnight = 18 * 60 * TICKS_PER_GAME_MINUTE - 1;
    expect(formatDate(dateAtTick(justBeforeMidnight))).toBe('Monday · Spring · Year 1 · 23:59 · Day 1');
    expect(formatDate(dateAtTick(justBeforeMidnight + 1))).toBe('Tuesday · Spring · Year 1 · 00:00 · Day 2');
  });

  it('knows the weekend', () => {
    expect(dateAtTick(4 * TICKS_PER_DAY).weekday).toBe('Friday');
    expect(dateAtTick(4 * TICKS_PER_DAY).isWeekend).toBe(false);
    expect(dateAtTick(5 * TICKS_PER_DAY).weekday).toBe('Saturday');
    expect(dateAtTick(5 * TICKS_PER_DAY).isWeekend).toBe(true);
    expect(dateAtTick(6 * TICKS_PER_DAY).isWeekend).toBe(true);
    expect(dateAtTick(7 * TICKS_PER_DAY).weekday).toBe('Monday');
  });

  it('has seasons of one week and years of four seasons', () => {
    expect(dateAtTick(7 * TICKS_PER_DAY).season).toBe('Summer');
    expect(dateAtTick(14 * TICKS_PER_DAY).season).toBe('Autumn');
    expect(dateAtTick(21 * TICKS_PER_DAY).season).toBe('Winter');
    expect(formatDate(dateAtTick(28 * TICKS_PER_DAY))).toBe('Monday · Spring · Year 2 · 06:00 · Day 29');
  });
});

describe('ticker', () => {
  it('runs 20 ticks per real second at 1x', () => {
    const ticker = new Ticker();
    let ticks = 0;
    for (let frame = 0; frame < 60; frame++) ticks += ticker.advance(1 / 60);
    expect(ticks).toBeGreaterThanOrEqual(19);
    expect(ticks).toBeLessThanOrEqual(20);
  });

  it('runs faster at 5x and 30x, and not at all when paused', () => {
    const count = (speed: 0 | 1 | 5 | 30): number => {
      const ticker = new Ticker();
      ticker.speed = speed;
      let ticks = 0;
      for (let frame = 0; frame < 600; frame++) ticks += ticker.advance(1 / 60);
      return ticks;
    };
    expect(count(0)).toBe(0);
    expect(Math.round(count(1) / 10)).toBe(20);
    expect(Math.round(count(5) / 10)).toBe(100);
    expect(Math.round(count(30) / 10)).toBe(600);
  });

  it('runs at the top speed while fast-forwarding, but stays paused when paused', () => {
    const ticker = new Ticker();
    ticker.fastForward = true;
    expect(ticker.effectiveSpeed).toBe(30);
    let ticks = 0;
    for (let frame = 0; frame < 60; frame++) ticks += ticker.advance(1 / 60);
    expect(Math.round(ticks / 10)).toBe(60);
    ticker.speed = 0;
    expect(ticker.effectiveSpeed).toBe(0);
    expect(ticker.advance(1)).toBe(0);
    ticker.fastForward = false;
    ticker.speed = 5;
    expect(ticker.effectiveSpeed).toBe(5);
  });

  it('drops ticks after a very long frame instead of catching up', () => {
    const ticker = new Ticker();
    ticker.speed = 30;
    expect(ticker.advance(10)).toBeLessThanOrEqual(240);
    expect(ticker.advance(1 / 60)).toBeLessThanOrEqual(11);
  });
});

describe('random numbers', () => {
  it('gives the same sequence for the same seed', () => {
    const a = new Rng(42);
    const b = new Rng(42);
    const c = new Rng(43);
    const seqA = Array.from({ length: 20 }, () => a.next());
    const seqB = Array.from({ length: 20 }, () => b.next());
    const seqC = Array.from({ length: 20 }, () => c.next());
    expect(seqA).toEqual(seqB);
    expect(seqA).not.toEqual(seqC);
    for (const v of seqA) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('can be saved and restored', () => {
    const a = new Rng(7);
    a.next();
    const b = new Rng(0);
    b.state = a.state;
    expect(b.next()).toBe(a.next());
  });
});

describe('headless simulation', () => {
  it('advances one game day with no graphics', () => {
    const sim = novakSim();
    expect(formatDate(sim.date)).toBe('Monday · Spring · Year 1 · 06:00 · Day 1');
    sim.run(TICKS_PER_DAY);
    expect(formatDate(sim.date)).toBe('Tuesday · Spring · Year 1 · 06:00 · Day 2');
  });
});
