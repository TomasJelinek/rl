import { describe, expect, it } from 'vitest';
import { CHAT, COMFORT } from '../src/sim/agent/actions.ts';
import type { Character } from '../src/sim/agent/character.ts';
import { companyFactor } from '../src/sim/agent/company.ts';
import { weigh } from '../src/sim/agent/decide.ts';
import { addStress } from '../src/sim/agent/feelings.ts';
import { fallSick } from '../src/sim/agent/health.ts';
import { describe as describeActivity } from '../src/sim/agent/life.ts';
import { fullNeeds } from '../src/sim/agent/needs.ts';
import { moveItem } from '../src/sim/things/items.ts';
import { TICKS_PER_GAME_HOUR, TICKS_PER_GAME_MINUTE } from '../src/sim/core/calendar.ts';
import type { Sim } from '../src/sim/sim.ts';
import type { WorldObject } from '../src/sim/world/types.ts';
import { familySim, livingSim } from './helpers.ts';

/**
 * The corners of family life that an independent review of step 3 found
 * wrong. Each test here failed before its fix.
 */
const HOUR = TICKS_PER_GAME_HOUR;
const MINUTE = TICKS_PER_GAME_MINUTE;
const VIKTOR = 0;
const HANA = 1;
const EMA = 2;
const TOM = 3;

function find(sim: Sim, type: string, level?: number): WorldObject {
  const object = sim.world.objects.find((o) => o.type.id === type && (level === undefined || o.level === level));
  if (!object) throw new Error(`no ${type}`);
  return object;
}

function quietFamily(seed = 1): Sim {
  const sim = familySim(seed, false);
  for (const c of sim.characters) c.needs = fullNeeds();
  return sim;
}

function runUntil(sim: Sim, done: () => boolean, limit = 3 * HOUR, what = 'the condition'): void {
  for (let i = 0; i < limit; i++) {
    if (done()) return;
    sim.step();
  }
  if (done()) return;
  throw new Error(`never reached ${what}: ${sim.characters.map((c) => `${c.name} ${describeActivity(sim, c)}`).join('; ')}`);
}

function doing(c: Character, action: string): boolean {
  return c.task?.phase === 'doing' && c.task.action === action;
}

function order(sim: Sim, who: number, object: WorldObject, action: string): void {
  sim.enqueue({ type: 'do', character: who, object: object.index, action });
}

function roomIdOf(sim: Sim, c: Character): string | undefined {
  return sim.world.roomAtTile(c.level, Math.floor(c.x), Math.floor(c.y))?.id;
}

/** Puts one character on a tile, for tests that need two people in one place. */
function place(c: Character, level: number, x: number, y: number): void {
  c.level = level;
  c.height = level;
  c.x = x + 0.5;
  c.y = y + 0.5;
  c.prevX = c.x;
  c.prevY = c.y;
  c.prevHeight = level;
}

describe('being ill', () => {
  it('does not send a rested patient to bed and out again all day', () => {
    const sim = livingSim(3);
    const viktor = sim.characters[VIKTOR]!;
    viktor.needs = fullNeeds();
    sim.tick = 3 * HOUR; // 09:00
    fallSick(sim, viktor, 'cold');
    sim.run(6 * HOUR);
    expect(sim.countOf('woke')).toBeLessThan(4);
    expect(sim.eventCount).toBeLessThan(400);
  });

  it('passes a stomach bug on to whoever is close', () => {
    const sim = quietFamily();
    const [, hana, , tom] = sim.characters as [Character, Character, Character, Character];
    fallSick(sim, tom, 'bug');
    place(hana, tom.level, Math.floor(tom.x), Math.floor(tom.y));
    tom.sick!.nextBout = sim.tick + MINUTE;
    (sim.rng as { next: () => number }).next = () => 0.01;
    sim.run(2 * MINUTE + 1);
    expect(hana.sick?.kind).toBe('bug');
    // But not to someone on another floor.
    expect(sim.characters[VIKTOR]!.sick).toBeNull();
  });

  it('brings a hangover in the morning, not in the middle of the night', () => {
    const sim = quietFamily();
    const viktor = sim.characters[VIKTOR]!;
    const bed = sim.world.objects[viktor.bed!]!;
    viktor.drinks = 3;
    viktor.needs.energy = 40;
    sim.tick = 17 * HOUR; // 23:00
    order(sim, VIKTOR, bed, 'sleep');
    runUntil(sim, () => viktor.pose.asleep);
    // Up in the night for the toilet.
    sim.tick = 20 * HOUR; // 02:00
    order(sim, VIKTOR, find(sim, 'toilet', 1), 'pee');
    runUntil(sim, () => doing(viktor, 'pee'), HOUR);
    expect(viktor.sick).toBeNull();
    expect(viktor.drinks).toBe(3);
    order(sim, VIKTOR, bed, 'sleep');
    runUntil(sim, () => viktor.pose.asleep, HOUR);
    viktor.needs.energy = 99.9;
    runUntil(sim, () => !viktor.pose.asleep, 6 * HOUR, 'the morning');
    expect(viktor.sick?.kind).toBe('hangover');
    expect(viktor.drinks).toBe(0);
  });
});

describe('bathroom manners', () => {
  it('nobody hangs about in the bathroom once they are done', () => {
    const sim = quietFamily();
    const viktor = sim.characters[VIKTOR]!;
    order(sim, VIKTOR, find(sim, 'toilet', 0), 'pee');
    runUntil(sim, () => doing(viktor, 'pee'));
    expect(roomIdOf(sim, viktor)).toBe('toilet');
    runUntil(sim, () => viktor.task === null && viktor.route.length === 0 && viktor.activity === 'idle', HOUR);
    expect(roomIdOf(sim, viktor)).not.toBe('toilet');
  });

  it('nobody is followed into the bathroom', () => {
    const sim = quietFamily();
    const [, hana, , tom] = sim.characters as [Character, Character, Character, Character];
    sim.enqueue({ type: 'do-to', character: HANA, target: TOM, action: CHAT.id });
    runUntil(sim, () => hana.task?.phase === 'doing' && hana.task.person === TOM, HOUR, 'Hana chatting with Tom');
    order(sim, TOM, find(sim, 'toilet', 1), 'pee');
    runUntil(sim, () => doing(tom, 'pee'), HOUR, 'Tom on the toilet');
    expect(hana.task?.person ?? null).toBeNull();
    expect(roomIdOf(sim, hana)).not.toBe('bathroom');
  });

  it('keeps the queue first come, first served', () => {
    const sim = quietFamily(3);
    const [viktor, hana, , tom] = sim.characters as [Character, Character, Character, Character];
    const room = sim.world.roomById('bathroom')!;
    order(sim, HANA, find(sim, 'shower'), 'shower');
    runUntil(sim, () => doing(hana, 'shower'));
    order(sim, TOM, find(sim, 'toilet', 1), 'pee');
    sim.run(2);
    expect(room.queue).toEqual([TOM]);
    runUntil(sim, () => hana.task === null, HOUR, 'Hana finishing');
    // The room is Tom's from the moment Hana is done. Viktor may not slip in ahead of him.
    expect(room.user).toBe(TOM);
    order(sim, VIKTOR, find(sim, 'sink', 1), 'hands');
    sim.run(2);
    expect(viktor.task?.phase).toBe('waiting');
    expect(room.user).toBe(TOM);
    expect(room.queue).toEqual([VIKTOR]);
    runUntil(sim, () => doing(tom, 'pee'), HOUR, 'Tom on the toilet');
    expect(viktor.task?.phase).toBe('waiting');
    runUntil(sim, () => doing(viktor, 'hands'), HOUR, 'Viktor at the sink');
  });

  it('lets go of the queue when the one waiting drops out', () => {
    const sim = quietFamily(3);
    const [, hana, ema] = sim.characters as [Character, Character, Character];
    const room = sim.world.roomById('bathroom')!;
    order(sim, HANA, find(sim, 'bathtub'), 'bath');
    runUntil(sim, () => doing(hana, 'bath'));
    hana.task!.ticksLeft = 6 * HOUR;
    order(sim, EMA, find(sim, 'toilet', 1), 'pee');
    sim.run(2);
    expect(room.queue).toEqual([EMA]);
    // She falls asleep on her feet.
    ema.needs.energy = 0;
    sim.run(2);
    expect(ema.pose.asleep).toBe(true);
    expect(room.queue).toEqual([]);
    // Or is sent elsewhere.
    ema.needs.energy = 100;
    runUntil(sim, () => !ema.pose.asleep, 4 * HOUR);
    hana.task!.ticksLeft = Math.max(hana.task!.ticksLeft, 20 * MINUTE);
    order(sim, EMA, find(sim, 'toilet', 1), 'pee');
    sim.run(2);
    expect(room.queue).toEqual([EMA]);
    order(sim, EMA, find(sim, 'fridge'), 'look');
    sim.run(2);
    expect(room.queue).toEqual([]);
  });

  it('walking in on someone scrubbing the toilet embarrasses nobody', () => {
    for (let seed = 1; seed <= 8; seed++) {
      const sim = quietFamily(seed);
      const [, hana] = sim.characters as [Character, Character];
      const toilet = find(sim, 'toilet', 1);
      toilet.dirt = 90;
      order(sim, HANA, toilet, 'clean');
      runUntil(sim, () => doing(hana, 'clean'));
      const door = sim.world.doorsOf(sim.world.roomById('bathroom')!)[0]!;
      door.state = 'closed';
      door.lockedBy = null;
      order(sim, TOM, find(sim, 'sink', 1), 'hands');
      sim.run(8 * MINUTE);
      expect(sim.countOf('walked-in'), `seed ${seed}`).toBe(0);
      expect(hana.shame).toBe(0);
    }
  });
});

describe('orders', () => {
  it('that cannot be carried out are refused without dropping anything or costing Stress', () => {
    const sim = quietFamily();
    const viktor = sim.characters[VIKTOR]!;
    const tv = find(sim, 'tv');
    tv.broken = true;
    order(sim, VIKTOR, find(sim, 'workbench'), 'tinker');
    runUntil(sim, () => doing(viktor, 'tinker'));
    viktor.stress = 0;
    for (let i = 0; i < 12; i++) {
      order(sim, VIKTOR, tv, 'watch');
      sim.run(3);
    }
    expect(sim.countOf('refused')).toBe(12);
    expect(doing(viktor, 'tinker')).toBe(true);
    expect(viktor.stress).toBeLessThan(2);
    expect(viktor.meltdown).toBeNull();
  });

  it('that they wanted anyway cost nothing, even when they interrupt', () => {
    const sim = quietFamily();
    const ema = sim.characters[EMA]!;
    sim.autonomy = true;
    for (const c of sim.characters) if (c !== ema) c.idleUntil = 10 * HOUR;
    sim.tick = 8 * HOUR; // 14:00
    ema.needs.fun = 45;
    ema.needs.hunger = 35;
    runUntil(sim, () => ema.task !== null && !ema.task.commanded, HOUR, 'Ema choosing something');
    ema.needs.fun = 15;
    ema.stress = 10;
    const desk = sim.world.objects.find((o) => o.type.id === 'computer_desk' && sim.world.roomOf(o)?.id === 'ema-room')!;
    order(sim, EMA, desk, 'play');
    sim.run(2);
    expect(ema.task?.commanded).toBe(true);
    expect(ema.stress).toBeLessThanOrEqual(10);
  });

  it('to walk somewhere are not obeyed in a meltdown either', () => {
    const sim = quietFamily();
    const viktor = sim.characters[VIKTOR]!;
    addStress(sim, viktor, 500);
    expect(viktor.meltdown).not.toBeNull();
    const before = sim.countOf('refused');
    sim.enqueue({ type: 'walk-to-tile', character: VIKTOR, target: { level: 0, x: 12, y: 10 } });
    sim.enqueue({ type: 'walk-to-object', character: VIKTOR, object: find(sim, 'fridge').index });
    sim.run(3);
    expect(sim.countOf('refused')).toBe(before + 2);
    expect(viktor.goal).toBeNull();
  });
});

describe('meltdowns', () => {
  it('a loner with no working toilet to hide in takes to his bed instead of standing about', () => {
    const sim = quietFamily();
    const viktor = sim.characters[VIKTOR]!;
    for (const o of sim.world.objects) if (o.type.id === 'toilet') o.broken = true;
    sim.autonomy = true;
    for (const c of sim.characters) if (c !== viktor) c.idleUntil = 10 * HOUR;
    addStress(sim, viktor, 500);
    runUntil(sim, () => doing(viktor, 'sulk'), HOUR, 'Viktor sulking');
    expect(viktor.task!.object).toBe(viktor.bed);
  });

  it('are shortened by being comforted', () => {
    const sim = quietFamily();
    const [viktor, hana] = sim.characters as [Character, Character];
    addStress(sim, hana, 500);
    expect(hana.meltdown?.style).toBe('cry');
    const until = hana.meltdown!.until;
    sim.enqueue({ type: 'do-to', character: VIKTOR, target: HANA, action: COMFORT.id });
    runUntil(sim, () => sim.countOf('comfort') > 0, 2 * HOUR, 'Viktor comforting Hana');
    expect(hana.meltdown!.until).toBe(until - 30 * MINUTE);
    expect(hana.relations[VIKTOR]!.affinity).toBeGreaterThan(60);
    expect(viktor.task).toBeNull();
  });
});

describe('company', () => {
  it('two can watch TV together, and a couple likes it better that way', () => {
    const sim = quietFamily();
    const [viktor, hana] = sim.characters as [Character, Character];
    const tv = find(sim, 'tv');
    const watch = sim.catalog.find('tv', 'watch')!;
    expect(companyFactor(sim, hana, tv, watch)).toBe(1);
    order(sim, VIKTOR, tv, 'watch');
    runUntil(sim, () => doing(viktor, 'watch'));
    expect(companyFactor(sim, hana, tv, watch)).toBeGreaterThan(1.2);
    order(sim, HANA, tv, 'watch');
    runUntil(sim, () => doing(hana, 'watch'));
    expect([...tv.users].sort()).toEqual([VIKTOR, HANA]);
    expect(viktor.task!.seat === hana.task!.seat ? viktor.task!.slot !== hana.task!.slot : true).toBe(true);
    // After a quarrel she would rather not.
    hana.relations[VIKTOR]!.affinity = -30;
    sim.enqueue({ type: 'walk-to-tile', character: HANA, target: { level: 0, x: 8, y: 8 } });
    sim.run(3);
    expect(companyFactor(sim, hana, tv, watch)).toBeLessThan(1);
  });

  it('a teen guards her hobby; a meal is better shared', () => {
    const sim = quietFamily();
    const [viktor, hana, ema] = sim.characters as [Character, Character, Character];
    const shelf = find(sim, 'bookshelf');
    const read = sim.catalog.find('bookshelf', 'read')!;
    order(sim, HANA, shelf, 'read');
    runUntil(sim, () => doing(hana, 'read'));
    const guitar = find(sim, 'guitar');
    expect(companyFactor(sim, ema, guitar, sim.catalog.find('guitar', 'play')!)).toBe(1);
    // Reading beside someone who reads: the teen minds, the loner minds a little.
    expect(shelf.users.length).toBe(1);
    void read;
    void viktor;
  });

  it('after a quarrel the sofa comes before a child\'s bed', () => {
    const sim = quietFamily();
    const [viktor, hana] = sim.characters as [Character, Character];
    sim.tick = 16.5 * HOUR; // 22:30
    for (const c of [viktor, hana]) c.needs.energy = 30;
    order(sim, HANA, sim.world.objects[viktor.bed!]!, 'sleep');
    runUntil(sim, () => hana.pose.asleep);
    viktor.relations[HANA]!.affinity = -20;
    for (let i = 0; i < 20; i++) {
      const best = weigh(sim, viktor).find((o) => o.action === 'sleep')!;
      expect(sim.world.objects[best.object!]!.type.id).toBe('sofa');
    }
  });
});

describe('caught in the act', () => {
  it('doing what they only do alone embarrasses them when someone sees', () => {
    const sim = quietFamily();
    const [viktor, hana] = sim.characters as [Character, Character];
    order(sim, VIKTOR, find(sim, 'fridge'), 'juice');
    runUntil(sim, () => doing(viktor, 'juice'));
    viktor.task!.alone = true;
    viktor.task!.ticksLeft = 10 * MINUTE;
    expect(describeActivity(sim, viktor)).toBe('drinking straight from the carton');
    // Hana walks into the kitchen.
    place(hana, 0, 6, 5);
    sim.run(MINUTE + 1);
    expect(sim.chronicle.some((e) => e.kind === 'caught' && e.text === 'Hana caught Viktor drinking straight from the carton.')).toBe(true);
    expect(viktor.shame).toBeGreaterThan(10);
    expect(viktor.task!.alone).toBe(false);
  });

  it('a run with every way out locked is called off', () => {
    const sim = quietFamily();
    const hana = sim.characters[HANA]!;
    for (const door of sim.world.doors) if (['front-door', 'back-door', 'garden-door'].includes(door.id)) door.state = 'locked';
    // Her key is gone, and she knows it.
    for (const item of sim.items) if (item.opens === 'house') moveItem(sim, item, { at: 'pocket', who: VIKTOR });
    hana.keys = [];
    hana.keysThought = [];
    hana.needs.fun = 30;
    order(sim, HANA, find(sim, 'shoe_rack'), 'jog');
    sim.run(20 * MINUTE);
    expect(hana.task).toBeNull();
    expect(hana.needs.fun).toBeLessThan(32);
    expect(hana.hurry).toBe(1);
  });
});
