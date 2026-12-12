import { describe, expect, it } from 'vitest';
import { ELBOW_ROOM, QUEUE_GAP, queueLine, queueOffset, slotOffset, stepAside } from '../src/render/crowd.ts';
import { fullNeeds } from '../src/sim/agent/needs.ts';
import { TICKS_PER_DAY, TICKS_PER_GAME_HOUR } from '../src/sim/core/calendar.ts';
import { NOTABLE, type SimEvent } from '../src/sim/sim.ts';
import { CHRONICLE_ICONS, chronicleDays, splitAtNames } from '../src/ui/chronicle.ts';
import { moodWord, summary } from '../src/ui/inspector.ts';
import { STRESS_STEPS, conditions, faceOf, listed, shameWord, stressWord, whoLine } from '../src/ui/words.ts';
import { familySim, livingSim } from './helpers.ts';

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

describe('how someone is, in words and faces', () => {
  it('has a word for every step of the Stress table', () => {
    expect(stressWord(0)).toBe('calm');
    expect(stressWord(24.9)).toBe('calm');
    expect(stressWord(25)).toBe('on edge');
    expect(stressWord(50)).toBe('fed up');
    expect(stressWord(75)).toBe('at breaking point');
    expect(stressWord(100)).toBe('melting down');
    expect(STRESS_STEPS).toEqual([25, 50, 75]);
  });

  it('has a word for Shame', () => {
    expect(shameWord(0)).toBe('at ease');
    expect(shameWord(20)).toBe('sheepish');
    expect(shameWord(50)).toBe('embarrassed');
    expect(shameWord(90)).toBe('mortified');
  });

  it('shows the face of what matters most', () => {
    const c = familySim(1, false).characters[1]!;
    c.mood = 70;
    expect(faceOf(c)).toBe('😄');
    c.mood = -80;
    expect(faceOf(c)).toBe('😣');
    c.stress = 80;
    expect(faceOf(c)).toBe('😠');
    c.shame = 70;
    expect(faceOf(c)).toBe('😳');
    c.sick = { kind: 'cold', until: 1000, nextBout: 1000 };
    expect(faceOf(c)).toBe('🤒');
    c.meltdown = { until: 1000, style: 'cry', acts: 0 };
    expect(faceOf(c)).toBe('😭');
    c.pose.asleep = true;
    expect(faceOf(c)).toBe('😴');
  });

  it('lists a meltdown, an illness and an energy extreme only when they apply', () => {
    const c = familySim(1, false).characters[0]!;
    c.needs.energy = 60;
    expect(conditions(c)).toEqual([]);
    c.sick = { kind: 'cold', until: 1000, nextBout: 1000 };
    c.meltdown = { until: 1000, style: 'rage', acts: 0 };
    c.needs.energy = 5;
    expect(conditions(c)).toEqual(['🤬 In a rage: will not take orders', '🤒 Has a cold', '😵 Exhausted: barely upright']);
  });

  it('says who someone is in a line', () => {
    const [viktor, hana] = familySim(1, false).characters;
    expect(whoLine(viktor!)).toBe('Loves rocketry, tinkering and TV · snorer');
    expect(whoLine(hana!, 2)).toBe('Loves jogging and cooking');
    expect(listed(['a'])).toBe('a');
    expect(listed(['a', 'b', 'c'])).toBe('a, b and c');
  });
});

describe('the Chronicle panel', () => {
  const event = (tick: number, kind: SimEvent['kind'], text: string, character = 0): SimEvent => ({ tick, kind, character, text });

  it('lists the newest first, in groups of one day', () => {
    const events = [
      event(0, 'hug', 'Tom gave Hana a hug.', 3),
      event(TICKS_PER_GAME_HOUR, 'row', 'Ema and Tom had a row.', 2),
      // Monday starts at 06:00, so 20 hours on it is Tuesday, 02:00.
      event(20 * TICKS_PER_GAME_HOUR, 'meltdown', 'Viktor has had enough and is in a rage.'),
    ];
    const days = chronicleDays(events);
    expect(days.map((d) => [d.weekday, d.day])).toEqual([
      ['Tuesday', 2],
      ['Monday', 1],
    ]);
    expect(days[0]!.lines).toEqual([{ clock: '02:00', icon: '💥', text: 'Viktor has had enough and is in a rage.', character: 0 }]);
    expect(days[1]!.lines.map((l) => `${l.clock} ${l.icon} ${l.character}`)).toEqual(['07:00 💢 2', '06:00 🤗 3']);
  });

  it('keeps only the newest lines', () => {
    const events = Array.from({ length: 400 }, (_, i) => event(i * 20, 'hug', `hug ${i}`));
    const days = chronicleDays(events, 150);
    const lines = days.flatMap((d) => d.lines);
    expect(lines).toHaveLength(150);
    expect(lines[0]!.text).toBe('hug 399');
    expect(lines[149]!.text).toBe('hug 250');
    expect(chronicleDays([], 150)).toEqual([]);
  });

  it('has a picture for everything the simulation finds worth remembering', () => {
    const sim = familySim(3);
    sim.run(2 * TICKS_PER_DAY);
    expect(sim.chronicle.length).toBeGreaterThan(0);
    for (const e of sim.chronicle) expect(CHRONICLE_ICONS[e.kind], e.kind).toBeDefined();
    // And for everything else the Chronicle may ever keep.
    for (const kind of NOTABLE) expect(CHRONICLE_ICONS[kind], kind).toBeDefined();
  });

  it('cuts a sentence at the names in it', () => {
    const names = ['Viktor', 'Hana', 'Ema', 'Tom'];
    expect(splitAtNames('Tom gave Hana a hug.', names)).toEqual(['', 'Tom', ' gave ', 'Hana', ' a hug.']);
    expect(splitAtNames('The dishwasher broke.', names)).toEqual(['The dishwasher broke.']);
    // Not inside another word.
    expect(splitAtNames('Tomato soup for Ema', names)).toEqual(['Tomato soup for ', 'Ema', '']);
  });
});

describe('several people in one place', () => {
  it('gives each their own place on shared furniture', () => {
    // Three along a sofa three tiles wide.
    expect([0, 1, 2].map((slot) => slotOffset(slot, 3, 3))).toEqual([-1, 0, 1]);
    // Two sides of a double bed, two on a bench.
    expect([0, 1].map((slot) => slotOffset(slot, 2, 2))).toEqual([-0.5, 0.5]);
    // A chair has one place, in the middle.
    expect(slotOffset(0, 1, 1)).toBe(0);
    // A place that does not exist is the last one, not somewhere off the end.
    expect(slotOffset(5, 2, 2)).toBe(0.5);
  });

  it('moves two people apart who stand too close, each by half', () => {
    const moves = stepAside([
      { x: 5, y: 5 },
      { x: 5.2, y: 5 },
      { x: 9, y: 9 },
    ]);
    expect(moves[0]!.x).toBeCloseTo(-(ELBOW_ROOM - 0.2) / 2);
    expect(moves[1]!.x).toBeCloseTo((ELBOW_ROOM - 0.2) / 2);
    expect(moves[0]!.y).toBeCloseTo(0);
    // Far enough away already.
    expect(moves[2]).toEqual({ x: 0, y: 0 });
  });

  it('leaves the seated where they are, and parts those on the very same spot', () => {
    const [seated, standing] = stepAside([
      { x: 5, y: 5, fixed: true },
      { x: 5, y: 5.1 },
    ]);
    expect(seated).toEqual({ x: 0, y: 0 });
    expect(standing!.y).toBeCloseTo(ELBOW_ROOM - 0.1);

    const people = [
      { x: 3, y: 3 },
      { x: 3, y: 3 },
      { x: 3, y: 3 },
    ];
    const moved = stepAside(people).map((m, i) => ({ x: people[i]!.x + m.x, y: people[i]!.y + m.y }));
    for (let i = 0; i < moved.length; i++) {
      for (let j = i + 1; j < moved.length; j++) {
        expect(Math.hypot(moved[i]!.x - moved[j]!.x, moved[i]!.y - moved[j]!.y)).toBeGreaterThan(ELBOW_ROOM * 0.8);
      }
    }
  });

  it('lines people up outside the bathroom along the landing, not through a wall', () => {
    const world = familySim(1, false).world;
    const bathroom = world.roomById('bathroom')!;
    const line = queueLine(world, bathroom)!;
    const door = world.doorsOf(bathroom)[0]!;
    const { outside } = world.doorTiles(bathroom, door);
    expect([line.x, line.y]).toEqual([outside.x + 0.5, outside.y + 0.5]);
    // The first in line stands at the door; the others each a step further along.
    expect(queueOffset(line, 0)).toEqual({ x: 0, y: 0 });
    for (const place of [1, 2]) {
      const offset = queueOffset(line, place);
      expect(Math.hypot(offset.x, offset.y)).toBeCloseTo(place * QUEUE_GAP);
      const x = Math.floor(line.x + offset.x);
      const y = Math.floor(line.y + offset.y);
      expect(world.roomAtTile(outside.level, x, y)?.id).toBe('landing');
      expect(world.isWalkable(outside.level, x, y)).toBe(true);
    }
  });
});
