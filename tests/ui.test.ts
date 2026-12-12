import { describe, expect, it } from 'vitest';
import { fullNeeds } from '../src/sim/agent/needs.ts';
import { moodWord, summary } from '../src/ui/inspector.ts';
import { livingSim } from './helpers.ts';

describe('the Inspector in words', () => {
  it('has a word for every mood', () => {
    expect(moodWord(100)).toBe('delighted');
    expect(moodWord(30)).toBe('cheerful');
    expect(moodWord(0)).toBe('all right');
    expect(moodWord(-30)).toBe('grumpy');
    expect(moodWord(-100)).toBe('miserable');
  });

  it('sums someone up in one sentence, naming the lowest need', () => {
    const c = livingSim(1).characters[0]!;
    c.needs = fullNeeds();
    c.mood = 70;
    expect(summary(c)).toBe('Viktor is delighted.');
    c.needs.hunger = 30;
    c.needs.fun = 35;
    expect(summary(c)).toBe('Viktor is delighted, but hungry.');
    c.needs.energy = 5;
    c.mood = -50;
    expect(summary(c)).toBe('Viktor is miserable, and very tired.');
  });
});
