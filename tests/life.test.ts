import { describe, expect, it } from 'vitest';
import { see } from '../src/sim/mind/mind.ts';
import { ADVERTS } from '../src/data/actions.ts';
import { OBJECT_TYPES } from '../src/data/objects.ts';
import { ActionCatalog, DIRTY, type ActionDef } from '../src/sim/agent/actions.ts';
import { tileOf } from '../src/sim/agent/character.ts';
import { varietyFactor, weigh } from '../src/sim/agent/decide.ts';
import { actionOf, describe as describeActivity } from '../src/sim/agent/life.ts';
import { NEEDS, fullNeeds, urgency } from '../src/sim/agent/needs.ts';
import { TICKS_PER_DAY, TICKS_PER_GAME_HOUR, TICKS_PER_GAME_MINUTE } from '../src/sim/core/calendar.ts';
import type { Sim } from '../src/sim/sim.ts';
import { sameTile, type WorldObject } from '../src/sim/world/types.ts';
import { NOVAKS } from '../src/data/families.ts';
import { NOVAK_HOUSE } from '../src/data/maps/novak-house.ts';
import { Sim as Game } from '../src/sim/sim.ts';
import { livingSim, novakSim } from './helpers.ts';

const HOUR = TICKS_PER_GAME_HOUR;
const MINUTE = TICKS_PER_GAME_MINUTE;

function find(sim: Sim, type: string, level?: number): WorldObject {
  const object = sim.world.objects.find((o) => o.type.id === type && (level === undefined || o.level === level));
  if (!object) throw new Error(`no ${type}`);
  return object;
}

/** Runs until the character is doing (not walking to) the given action, or fails. */
function runUntilDoing(sim: Sim, actionId: string, limit = 2 * HOUR): void {
  const c = sim.characters[0]!;
  for (let i = 0; i < limit; i++) {
    sim.step();
    if (c.task?.phase === 'doing' && c.task.action === actionId) return;
  }
  throw new Error(`never started "${actionId}": ${describeActivity(sim, c)}`);
}

function runUntilFree(sim: Sim, limit = 12 * HOUR): void {
  const c = sim.characters[0]!;
  for (let i = 0; i < limit; i++) {
    sim.step();
    if (!c.task && c.route.length === 0) return;
  }
  throw new Error(`still busy: ${describeActivity(sim, c)}`);
}

describe('needs', () => {
  it('run down at the rates of the design when nothing is done', () => {
    const sim = novakSim();
    const c = sim.characters[0]!;
    c.needs = fullNeeds();
    // For an average person: personality speeds some needs up and slows others.
    c.rates = { hunger: 1, thirst: 1, bladder: 1, bowel: 1, energy: 1, hygiene: 1, fun: 1, social: 1 };
    sim.run(4 * HOUR);
    expect(c.needs.hunger).toBeCloseTo(50, 0); // empties in 8 h
    expect(c.needs.thirst).toBeCloseTo(20, 0); // 5 h
    expect(c.needs.bladder).toBeCloseTo(20, 0); // 5 h
    expect(c.needs.bowel).toBeCloseTo(75, 0); // 16 h
    expect(c.needs.hygiene).toBeCloseTo(83.3, 0); // 24 h
    expect(c.needs.fun).toBeCloseTo(50, 0); // 8 h
    expect(c.needs.social).toBeCloseTo(66.7, 0); // 12 h
    expect(c.needs.energy).toBeGreaterThan(75);
    for (const need of NEEDS) {
      expect(c.needs[need]).toBeGreaterThanOrEqual(0);
      expect(c.needs[need]).toBeLessThanOrEqual(100);
    }
  });

  it('matter little when nearly full and dominate when nearly empty', () => {
    expect(urgency(100)).toBe(0);
    expect(urgency(80)).toBeLessThan(0.03);
    expect(urgency(15)).toBeGreaterThan(0.6);
    expect(urgency(0)).toBe(1);
    expect(urgency(15)).toBeGreaterThan(20 * urgency(80));
  });
});

describe('deciding', () => {
  it('weighs the top options by need: a starving character thinks of food', () => {
    const sim = livingSim();
    const c = sim.characters[0]!;
    c.needs = { ...fullNeeds(), hunger: 10 };
    const options = weigh(sim, c);
    for (const option of options.slice(0, 3)) {
      expect(option.why).toBe('hungry');
    }
    expect(options[0]!.score).toBeGreaterThan(30);
  });

  it('finds nothing worth doing when every need is full', () => {
    const sim = livingSim();
    const c = sim.characters[0]!;
    c.needs = fullNeeds();
    sim.tick = 6 * HOUR; // noon
    const options = weigh(sim, c);
    expect(options[0]!.score).toBeLessThan(3);
  });

  it('counts the eating when it scores the cooking', () => {
    const sim = livingSim();
    const c = sim.characters[0]!;
    c.needs = { ...fullNeeds(), hunger: 20 };
    const options = weigh(sim, c);
    const cook = options.find((o) => o.action === 'cook')!;
    const snack = options.find((o) => o.action === 'snack')!;
    expect(cook.score).toBeGreaterThan(snack.score);
  });

  it('prefers what is near', () => {
    const sim = livingSim();
    const c = sim.characters[0]!;
    c.needs = { ...fullNeeds(), bladder: 30 };
    // Viktor starts upstairs: the upstairs toilet beats the one downstairs.
    const options = weigh(sim, c).filter((o) => o.action === 'pee');
    expect(sim.world.objects[options[0]!.object!]!.level).toBe(1);
    expect(options[0]!.minutes).toBeLessThan(options[1]!.minutes);
  });

  it('tires of the same fun', () => {
    const sim = livingSim();
    const c = sim.characters[0]!;
    const tv = find(sim, 'tv');
    const watch = sim.catalog.find('tv', 'watch')!;
    expect(varietyFactor(c, tv, watch)).toBe(1);
    c.recent['tv.watch'] = 2;
    expect(varietyFactor(c, tv, watch)).toBeLessThan(0.5);
    // ...and gets over it within a day.
    sim.autonomy = false;
    sim.run(24 * HOUR);
    expect(varietyFactor(c, tv, watch)).toBeGreaterThan(0.9);
  });

  it('sleeps in a bed only at night, unless exhausted', () => {
    const sim = livingSim();
    const c = sim.characters[0]!;
    c.needs = { ...fullNeeds(), energy: 50 };
    sim.tick = 6 * HOUR; // noon
    expect(weigh(sim, c).some((o) => o.action === 'sleep')).toBe(false);
    c.needs.energy = 10;
    expect(weigh(sim, c).some((o) => o.action === 'sleep')).toBe(true);
    c.needs.energy = 50;
    sim.tick = 17 * HOUR; // 23:00
    const night = weigh(sim, c);
    expect(night[0]).toMatchObject({ action: 'sleep', why: 'bedtime', object: c.bed });
  });
});

describe('a character left alone', () => {
  it('eats, drinks, uses the toilet, washes, sleeps and has fun for three game days', () => {
    for (const seed of [1, 2, 3]) {
      const sim = livingSim(seed);
      const c = sim.characters[0]!;
      const done = new Set<string>();
      const lowSince: Partial<Record<string, number>> = {};
      let lastBusy = 0;
      let longestAtZero = 0;

      for (let tick = 0; tick < 3 * TICKS_PER_DAY; tick++) {
        sim.step();
        if (c.task?.phase === 'doing') {
          const action = actionOf(sim, c.task);
          for (const need of NEEDS) if ((action.effects[need] ?? 0) >= 10) done.add(need);
          if (action.sleep) done.add('sleep');
        }
        if (c.task || c.route.length > 0) lastBusy = tick;
        // Stuck: two game hours with nothing in hand and nowhere to go.
        if (tick - lastBusy > 2 * HOUR) throw new Error(`seed ${seed}: idle for two hours at tick ${tick}`);
        for (const need of NEEDS) {
          if (c.needs[need] <= 0.01) {
            lowSince[need] ??= tick;
            longestAtZero = Math.max(longestAtZero, tick - lowSince[need]!);
          } else {
            delete lowSince[need];
          }
        }
      }

      // Eating, drinking, toilet (both kinds), washing, fun, company and sleep all happened.
      for (const what of ['hunger', 'thirst', 'bladder', 'bowel', 'hygiene', 'fun', 'social', 'sleep']) {
        expect(done, `seed ${seed}: ${what}`).toContain(what);
      }
      // No need stayed at zero.
      expect(longestAtZero, `seed ${seed}`).toBeLessThan(30 * MINUTE);
      // Counted over the whole run: the event log itself only keeps the latest 500.
      expect(sim.eventCount, `seed ${seed}`).toBeGreaterThan(500);
      expect(sim.countOf('accident'), `seed ${seed}`).toBe(0);
      expect(sim.countOf('collapsed'), `seed ${seed}`).toBe(0);
      expect(sim.countOf('no-route'), `seed ${seed}`).toBe(0);
      // A moment's mood can dip (he lives alone here, and wakes up hungry); it must not be misery.
      expect(c.mood, `seed ${seed}`).toBeGreaterThan(-15);
    }
  });

  it('is in bed through the night and up in the morning', () => {
    const sim = livingSim(4);
    const c = sim.characters[0]!;
    let asleepAtThree = 0;
    let awakeAtNoon = 0;
    for (let tick = 0; tick < 3 * TICKS_PER_DAY; tick++) {
      sim.step();
      const date = sim.date;
      if (date.minute !== 0 || tick % MINUTE !== 0) continue;
      if (date.hour === 3 && c.pose.asleep) asleepAtThree++;
      // A day in bed with a cold does not count against them.
      if (date.hour === 12 && (!c.pose.asleep || c.sick !== null)) awakeAtNoon++;
    }
    expect(asleepAtThree).toBeGreaterThanOrEqual(2);
    expect(awakeAtNoon).toBe(3);
  });

  it('gives the same three days for the same seed', () => {
    const play = (): string => {
      const sim = livingSim(11);
      sim.run(3 * TICKS_PER_DAY);
      return JSON.stringify(sim.snapshot());
    };
    expect(play()).toBe(play());
  });

  it('runs far faster than 30x speed needs', () => {
    const sim = livingSim(5);
    const started = performance.now();
    sim.run(TICKS_PER_DAY);
    const seconds = (performance.now() - started) / 1000;
    expect(TICKS_PER_DAY / seconds).toBeGreaterThan(600);
  });
});

describe('critical needs', () => {
  it('drop everything to drink', () => {
    const sim = livingSim();
    const c = sim.characters[0]!;
    c.needs = { ...fullNeeds(), fun: 30 };
    sim.tick = 6 * HOUR;
    sim.run(30 * MINUTE);
    expect(c.task).not.toBeNull();
    expect(actionOf(sim, c.task!).effects.fun).toBeGreaterThan(0);

    c.needs.thirst = 14;
    sim.run(2);
    const task = c.task!;
    expect((actionOf(sim, task).effects.thirst ?? 0) >= 20).toBe(true);
    expect(task.why).toBe('thirsty');
  });

  it('see to the bladder before hunger, and take the quickest way', () => {
    const sim = livingSim();
    const c = sim.characters[0]!;
    c.needs = { ...fullNeeds(), hunger: 10, bladder: 10 };
    sim.run(2);
    expect(c.task!.action).toBe('pee');
    runUntilFree(sim);
    sim.run(2);
    // Critical hunger raids the fridge or the counter; it does not cook for 45 minutes.
    expect(['snack', 'sandwich']).toContain(c.task!.action);
  });

  it('end in an accident when the bladder gives out', () => {
    const sim = novakSim();
    const c = sim.characters[0]!;
    c.needs = { ...fullNeeds(), bladder: 0.2 };
    sim.run(2 * MINUTE);
    expect(sim.events.some((e) => e.kind === 'accident')).toBe(true);
    expect(c.needs.bladder).toBeGreaterThan(95);
    expect(c.needs.hygiene).toBeLessThan(55);
    expect(c.moodlets.some((m) => m.id === 'accident-bladder' && m.value < 0)).toBe(true);
    expect(sim.events[sim.events.length - 1]!.text).toBe(
      "Viktor did not make it to the toilet. It happened in the parents' bedroom.",
    );
  });

  it('end asleep on the floor when Energy runs out', () => {
    const sim = novakSim();
    const c = sim.characters[0]!;
    c.needs = { ...fullNeeds(), energy: 0.05 };
    sim.run(MINUTE);
    expect(c.pose).toEqual({ kind: 'lie', on: null, asleep: true });
    expect(sim.everyoneAsleep).toBe(true);
    expect(sim.events.some((e) => e.kind === 'collapsed')).toBe(true);
    sim.run(4 * HOUR);
    expect(c.pose.asleep).toBe(false);
    expect(c.needs.energy).toBeGreaterThan(25);
    expect(c.moodlets.some((m) => m.id === 'floor')).toBe(true);
  });
});

describe('the Voice commands', () => {
  it('can force every action of every object', () => {
    const sim = novakSim();
    const c = sim.characters[0]!;
    let forced = 0;
    for (const object of sim.world.objects) {
      for (const { action } of sim.catalog.menu(object)) {
        c.needs = fullNeeds();
        // Being ordered about this much would end in a meltdown; that has its own test.
        c.stress = 0;
        sim.tick = 6 * HOUR;
        sim.enqueue({ type: 'do', character: 0, object: object.index, action: action.id });
        runUntilDoing(sim, action.id);
        expect(c.task!.object, `${object.type.id}.${action.id}`).toBe(object.index);
        expect(c.task!.commanded).toBe(true);
        // Reserved for him alone, unless it is done on the move (a run), which frees the object.
        expect(object.users.every((u) => u === 0)).toBe(true);
        expect(object.users.length > 0 || action.roam !== undefined).toBe(true);
        forced++;
        // Keep the house in order for the next one.
        sim.enqueue({ type: 'set-object', object: object.index, broken: false, dirt: 0 });
      }
    }
    expect(forced).toBeGreaterThan(110);
  });

  it('are obeyed at once, whatever the character was doing', () => {
    const sim = livingSim();
    const c = sim.characters[0]!;
    c.needs = { ...fullNeeds(), fun: 20 };
    sim.tick = 6 * HOUR;
    sim.run(20 * MINUTE);
    const before = c.task!.object;
    const bathtub = find(sim, 'bathtub');
    sim.enqueue({ type: 'do', character: 0, object: bathtub.index, action: 'bath' });
    sim.step();
    expect(c.task).toMatchObject({ object: bathtub.index, action: 'bath', commanded: true, why: 'the Voice said so' });
    expect(sim.world.objects[before!]!.users).toEqual([]);
  });

  it('are not dropped for a critical need', () => {
    const sim = livingSim();
    const c = sim.characters[0]!;
    c.needs = fullNeeds();
    const tv = find(sim, 'tv');
    sim.enqueue({ type: 'do', character: 0, object: tv.index, action: 'watch' });
    runUntilDoing(sim, 'watch');
    c.needs.thirst = 14;
    sim.run(5 * MINUTE);
    expect(c.task).toMatchObject({ action: 'watch', commanded: true });
  });

  it('end, and the character goes back to their own life', () => {
    const sim = livingSim();
    const c = sim.characters[0]!;
    c.needs = { ...fullNeeds(), hunger: 40 };
    const poster = find(sim, 'poster');
    sim.enqueue({ type: 'do', character: 0, object: poster.index, action: 'look' });
    runUntilDoing(sim, 'look');
    sim.run(5 * MINUTE);
    expect(c.task === null || c.task.commanded === false).toBe(true);
    // Within half an hour he has found something of his own to do.
    let ownTask = false;
    for (let i = 0; i < 30 * MINUTE; i++) {
      sim.step();
      if (c.task && !c.task.commanded) ownTask = true;
    }
    expect(ownTask).toBe(true);
  });

  it('say why something cannot be done', () => {
    const sim = novakSim();
    const tv = find(sim, 'tv');
    sim.enqueue({ type: 'set-object', object: tv.index, broken: true });
    sim.enqueue({ type: 'do', character: 0, object: tv.index, action: 'watch' });
    sim.step();
    expect(sim.characters[0]!.task).toBeNull();
    expect(sim.events[sim.events.length - 1]).toMatchObject({ kind: 'refused', text: 'Viktor cannot watch TV: the TV is broken.' });
  });

  it('send the character to a spot, where they wait a moment', () => {
    const sim = livingSim();
    const c = sim.characters[0]!;
    c.needs = { ...fullNeeds(), hunger: 30 };
    const spot = { level: 1, x: 10, y: 8 };
    sim.enqueue({ type: 'walk-to-tile', character: 0, target: spot });
    sim.step();
    while (c.route.length > 0 || c.wait > 0) sim.step();
    expect(tileOf(c)).toEqual(spot);
    sim.run(2 * MINUTE);
    expect(c.task).toBeNull();
    sim.run(5 * MINUTE);
    expect(c.task).not.toBeNull();
  });
});

describe('actions', () => {
  it('fill the need they advertise, over their duration', () => {
    const sim = novakSim();
    const c = sim.characters[0]!;
    c.needs = { ...fullNeeds(), hunger: 30 };
    const fridge = find(sim, 'fridge');
    sim.enqueue({ type: 'do', character: 0, object: fridge.index, action: 'snack' });
    runUntilDoing(sim, 'snack');
    expect(fridge.useTiles.some((t) => sameTile(t, tileOf(c)))).toBe(true);
    const before = c.needs.hunger;
    const started = sim.tick;
    runUntilFree(sim);
    // A snack takes 4 minutes and is worth 24, less what hunger takes back meanwhile.
    expect(sim.tick - started).toBeGreaterThanOrEqual(4 * MINUTE - 1);
    expect(sim.tick - started).toBeLessThanOrEqual(4 * MINUTE + 1);
    expect(c.needs.hunger - before).toBeGreaterThan(22);
    expect(c.needs.hunger - before).toBeLessThan(24);
  });

  it('put the character on the object: in bed, asleep', () => {
    const sim = novakSim();
    const c = sim.characters[0]!;
    c.needs = { ...fullNeeds(), energy: 40 };
    sim.tick = 16 * HOUR; // 22:00
    const bed = find(sim, 'double_bed');
    sim.enqueue({ type: 'do', character: 0, object: bed.index, action: 'sleep' });
    runUntilDoing(sim, 'sleep');
    expect(c.pose).toEqual({ kind: 'lie', on: bed.index, asleep: true });
    expect(sim.everyoneAsleep).toBe(true);
    expect(describeActivity(sim, c)).toBe('asleep in bed');
  });

  it('sleep until rested, and at night until morning', () => {
    const sim = novakSim();
    const c = sim.characters[0]!;
    c.needs = { ...fullNeeds(), energy: 70 };
    sim.tick = 16 * HOUR; // 22:00
    const bed = find(sim, 'double_bed');
    sim.enqueue({ type: 'do', character: 0, object: bed.index, action: 'sleep' });
    runUntilDoing(sim, 'sleep');
    runUntilFree(sim);
    // Energy was full after about three hours, but it was still night.
    expect(sim.date.hour).toBe(6);
    expect(c.needs.energy).toBeGreaterThan(99);
    expect(sim.events[sim.events.length - 1]!.text).toBe('Viktor woke up.');
    // Hunger and thirst ran down more slowly than they would awake.
    expect(c.needs.hunger).toBeGreaterThan(50);
  });

  it('sit on a seat in the room to watch TV', () => {
    const sim = novakSim();
    const c = sim.characters[0]!;
    c.needs = { ...fullNeeds(), fun: 20 };
    const tv = find(sim, 'tv');
    sim.enqueue({ type: 'do', character: 0, object: tv.index, action: 'watch' });
    runUntilDoing(sim, 'watch');
    const seat = sim.world.objects[c.task!.seat!]!;
    expect(['sofa', 'armchair']).toContain(seat.type.id);
    expect(c.pose).toEqual({ kind: 'sit', on: seat.index, asleep: false });
    expect(seat.users).toEqual([0]);
    expect(tv.users).toEqual([0]);
    runUntilFree(sim);
    expect(seat.users).toEqual([]);
    expect(tv.users).toEqual([]);
    // +40 from the TV, less what an hour and the walk there cost.
    expect(c.needs.fun).toBeGreaterThan(42);
  });

  it('cook, then sit down at the table and eat, and leave the dishes', () => {
    const sim = novakSim();
    const c = sim.characters[0]!;
    c.needs = { ...fullNeeds(), hunger: 15 };
    const stove = find(sim, 'stove');
    const sink = find(sim, 'sink', 0);
    sim.enqueue({ type: 'do', character: 0, object: stove.index, action: 'cook' });
    runUntilDoing(sim, 'cook');
    runUntilDoing(sim, 'eat-meal');
    expect(sim.world.objects[c.task!.object!]!.type.id).toBe('chair');
    expect(c.task!.commanded).toBe(true);
    expect(c.pose.kind).toBe('sit');
    runUntilFree(sim);
    expect(c.needs.hunger).toBeGreaterThan(80);
    expect(stove.dirt).toBeGreaterThan(0);
    expect(sink.dirt).toBeGreaterThan(0);
    expect(c.moodlets.some((m) => m.id === 'meal' && m.value > 0)).toBe(true);
  });
});

describe('object states', () => {
  it('get dirty with use, annoy when dirty, and can be cleaned', () => {
    const sim = novakSim();
    const c = sim.characters[0]!;
    const shower = find(sim, 'shower');
    for (let i = 0; i < 6; i++) {
      c.needs = { ...fullNeeds(), hygiene: 10 };
      sim.enqueue({ type: 'do', character: 0, object: shower.index, action: 'shower' });
      runUntilDoing(sim, 'shower');
      runUntilFree(sim);
      shower.broken = false; // wear and tear is tested below
    }
    expect(shower.dirt).toBeGreaterThanOrEqual(DIRTY);
    // The last showers were in a dirty shower: less clean, and not pleased.
    expect(c.moodlets.some((m) => m.id === 'filth' && m.label === 'put up with a filthy shower')).toBe(true);
    expect(c.needs.hygiene).toBeLessThan(60);

    expect(sim.catalog.menu(shower).some((m) => m.action.id === 'clean')).toBe(true);
    sim.enqueue({ type: 'do', character: 0, object: shower.index, action: 'clean' });
    runUntilDoing(sim, 'clean');
    runUntilFree(sim);
    expect(shower.dirt).toBe(0);
    expect(sim.events.some((e) => e.kind === 'cleaned' && e.text === 'Viktor cleaned the shower.')).toBe(true);
  });

  it('are cleaned unprompted once they are filthy', () => {
    const sim = livingSim();
    const c = sim.characters[0]!;
    c.needs = fullNeeds();
    sim.tick = 6 * HOUR;
    const toilet = find(sim, 'toilet', 1);
    toilet.dirt = 95;
    sim.run(2);
    expect(c.task).toMatchObject({ object: toilet.index, action: 'clean', why: 'it is filthy' });
  });

  it('break, cannot be used while broken, and can be repaired', () => {
    const sim = novakSim();
    const c = sim.characters[0]!;
    const tv = find(sim, 'tv');
    // Kicking the TV breaks it one time in four.
    for (let i = 0; i < 60 && !tv.broken; i++) {
      c.stress = 0;
      sim.enqueue({ type: 'do', character: 0, object: tv.index, action: 'kick' });
      runUntilDoing(sim, 'kick');
      runUntilFree(sim);
    }
    expect(tv.broken).toBe(true);
    // Kicked to bits is somebody's doing, and nobody was there to see it.
    expect(sim.events.some((e) => e.kind === 'broke' && e.text === 'Viktor broke the TV. Nobody saw.')).toBe(true);
    expect(sim.deeds).toMatchObject([{ what: 'broke', by: 0, object: tv.index, unseen: true }]);

    const menu = sim.catalog.menu(tv);
    expect(menu[0]!.action.id).toBe('repair');
    expect(menu.find((m) => m.action.id === 'watch')!.blocked).toBe('broken');

    sim.enqueue({ type: 'do', character: 0, object: tv.index, action: 'repair' });
    runUntilDoing(sim, 'repair');
    runUntilFree(sim);
    expect(tv.broken).toBe(false);
    expect(c.task).toBeNull();
  });

  it('are repaired unprompted, and never used once known to be broken', () => {
    const sim = livingSim();
    const c = sim.characters[0]!;
    c.needs = fullNeeds();
    sim.tick = 6 * HOUR;
    const fridge = find(sim, 'fridge');
    fridge.broken = true;
    // He has not seen it yet, and takes it to work like everything else.
    expect(weigh(sim, c).some((o) => o.object === fridge.index && o.action === 'repair')).toBe(false);
    see(sim, c, fridge);
    const options = weigh(sim, c).filter((o) => o.object === fridge.index);
    expect(options.map((o) => o.action)).toEqual(['repair']);
    sim.run(2);
    expect(c.task).toMatchObject({ object: fridge.index, action: 'repair', why: 'it is broken' });
  });

  it('are given up when they turn out to be broken', () => {
    const sim = novakSim();
    const c = sim.characters[0]!;
    const tv = find(sim, 'tv');
    sim.enqueue({ type: 'do', character: 0, object: tv.index, action: 'watch' });
    sim.run(20);
    expect(c.task?.phase).toBe('going');
    tv.broken = true;
    // He cannot know from upstairs: he walks on, and finds out when he gets there.
    sim.run(2);
    expect(c.task?.phase).toBe('going');
    for (let i = 0; i < HOUR && c.task; i++) sim.step();
    expect(c.task).toBeNull();
    expect(sim.events.some((e) => e.kind === 'found' && e.text === 'Viktor found the TV broken.')).toBe(true);
    expect(c.moodlets.some((m) => m.id === 'let-down')).toBe(true);
    expect(tv.users).toEqual([]);
    // Not left frozen in mid-stride.
    sim.run(5);
    expect(c.activity).toBe('idle');
  });

  it('can be loaded into the dishwasher, which clears the kitchen', () => {
    const sim = novakSim();
    const sink = find(sim, 'sink', 0);
    const stove = find(sim, 'stove');
    const upstairs = find(sim, 'sink', 1);
    sink.dirt = 80;
    stove.dirt = 70;
    upstairs.dirt = 50;
    sim.enqueue({ type: 'do', character: 0, object: find(sim, 'dishwasher').index, action: 'run' });
    runUntilDoing(sim, 'run');
    runUntilFree(sim);
    expect(sink.dirt).toBe(0);
    expect(stove.dirt).toBe(0);
    // The bathroom sink upstairs is not in the kitchen.
    expect(upstairs.dirt).toBe(50);
  });
});

describe('mood', () => {
  it('follows the needs and the moodlets, which wear off', () => {
    const sim = novakSim();
    const c = sim.characters[0]!;
    c.needs = fullNeeds();
    sim.run(MINUTE + 1);
    const content = c.mood;
    expect(content).toBeGreaterThan(90);

    const coffee = find(sim, 'coffee_machine');
    sim.enqueue({ type: 'do', character: 0, object: coffee.index, action: 'coffee' });
    runUntilDoing(sim, 'coffee');
    runUntilFree(sim);
    coffee.broken = false;
    expect(c.moodlets.map((m) => m.label).filter((label) => !label.includes('broke'))).toEqual(['had a fresh coffee']);

    c.needs = { hunger: 20, thirst: 20, bladder: 60, bowel: 60, energy: 30, hygiene: 20, fun: 10, social: 20 };
    sim.run(MINUTE + 1);
    expect(c.mood).toBeLessThan(-30);
    expect(c.mood).toBeGreaterThanOrEqual(-100);

    sim.run(2 * HOUR + MINUTE);
    expect(c.moodlets).toEqual([]);
  });
});

describe('the action catalog', () => {
  const sit: ActionDef = { id: 'sit', label: 'Sit', doing: 'sitting', icon: '🪑', minutes: 5, effects: {} };

  it('offers at least a look and a kick on every object, and something of its own on most', () => {
    const sim = novakSim();
    for (const object of sim.world.objects) {
      const ids = sim.catalog.menu(object).map((m) => m.action.id);
      expect(ids).toContain('look');
      expect(ids).toContain('kick');
    }
    expect(sim.catalog.own('fridge').length).toBe(3);
    // The slice of cake is only on offer while there is cake.
    expect(sim.catalog.menu(find(sim, 'fridge')).map((m) => m.action.id)).toEqual(['snack', 'juice', 'look', 'kick']);
    // Second stages are not offered in the menu.
    expect(sim.catalog.menu(find(sim, 'chair')).map((m) => m.action.id)).toEqual(['sit', 'look', 'kick']);
  });

  it('accepts the game data', () => {
    expect(() => new ActionCatalog(OBJECT_TYPES, ADVERTS)).not.toThrow();
  });

  it('rejects unknown object types, needs, seats and second stages', () => {
    expect(() => new ActionCatalog(OBJECT_TYPES, { unicorn: [sit] })).toThrow(/unknown object type/);
    expect(() => new ActionCatalog(OBJECT_TYPES, { chair: [{ ...sit, effects: { joy: 5 } as never }] })).toThrow(/unknown need/);
    expect(() => new ActionCatalog(OBJECT_TYPES, { tv: [{ ...sit, seat: ['throne'] }] })).toThrow(/unknown seat/);
    expect(() => new ActionCatalog(OBJECT_TYPES, { stove: [{ ...sit, then: { type: 'chair', action: 'feast' } }] })).toThrow(/next stage/);
    expect(() => new ActionCatalog(OBJECT_TYPES, { chair: [sit, sit] })).toThrow(/used twice/);
    expect(() => new ActionCatalog(OBJECT_TYPES, { chair: [{ ...sit, minutes: 0 }] })).toThrow(/duration/);
    expect(() => new ActionCatalog(OBJECT_TYPES, { bed: [{ ...sit, until: 'energy' }] })).toThrow(/until/);
  });
});

describe('found in review', () => {
  it('a critical need ends a stroll at once, with no standing about afterwards', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const sim = livingSim(seed);
      const c = sim.characters[0]!;
      // Content, so that he strolls; then make him thirsty in mid-stride.
      c.needs = fullNeeds();
      let found = false;
      for (let i = 0; i < 2 * TICKS_PER_DAY && !found; i++) {
        c.needs = fullNeeds();
        sim.step();
        found = c.wandering && c.route.length > 2;
      }
      expect(found, `seed ${seed}: never went for a stroll`).toBe(true);
      c.needs.thirst = 14;
      sim.run(3);
      expect(c.wandering, `seed ${seed}`).toBe(false);
      expect(c.task, `seed ${seed}`).not.toBeNull();
      expect(c.task!.why, `seed ${seed}`).toBe('thirsty');
    }
  });

  it('does not stand about where the player sent him while a need is critical', () => {
    const sim = livingSim(3);
    const c = sim.characters[0]!;
    c.needs = fullNeeds();
    sim.enqueue({ type: 'walk-to-tile', character: 0, target: { level: 1, x: 7, y: 8 } });
    sim.step();
    c.needs.thirst = 10;
    let arrived = -1;
    for (let i = 0; i < HOUR && arrived < 0; i++) {
      sim.step();
      if (c.route.length === 0 && c.activity === 'idle') arrived = i;
    }
    expect(arrived).toBeGreaterThan(0);
    sim.run(3);
    expect(c.task?.why).toBe('thirsty');
  });

  it('finds another way when a door is locked on the way to an errand', () => {
    const sim = novakSim();
    const c = sim.characters[0]!;
    const counter = find(sim, 'counter');
    const door = sim.world.doors.find((d) => d.id === 'kitchen-door')!;
    sim.enqueue({ type: 'do', character: 0, object: counter.index, action: 'sandwich' });
    sim.step();
    expect(c.route.some((step) => step.door === door.index)).toBe(true);
    sim.enqueue({ type: 'set-door', door: door.index, state: 'locked' });
    runUntilDoing(sim, 'sandwich');
    expect(counter.useTiles.some((t) => sameTile(t, tileOf(c)))).toBe(true);
    expect(door.state).toBe('locked');
  });

  it('only takes orders the menu offers', () => {
    const sim = novakSim();
    const c = sim.characters[0]!;
    const before = { ...c.needs };
    // Not a second stage, not falling asleep on the spot, not mending what is whole.
    for (const [type, action] of [
      ['chair', 'eat-meal'],
      ['fridge', 'collapse'],
      ['wardrobe', 'repair'],
      ['wardrobe', 'clean'],
      ['fridge', 'no-such-thing'],
    ] as const) {
      sim.enqueue({ type: 'do', character: 0, object: find(sim, type).index, action });
      sim.step();
      expect(c.task, `${type}.${action}`).toBeNull();
      expect(c.route.length, `${type}.${action}`).toBe(0);
    }
    // What is no order at all is passed over; what cannot be done just now is refused aloud.
    expect(sim.events.filter((e) => e.kind === 'refused').map((e) => e.text)).toEqual([
      'Viktor cannot repair the wardrobe: that cannot be done there just now.',
      'Viktor cannot clean the wardrobe: that cannot be done there just now.',
    ]);
    expect(c.needs.hunger).toBeLessThanOrEqual(before.hunger);
    expect(sim.world.objects.every((o) => o.users.length === 0)).toBe(true);
  });

  it('lets a broken thing be cleaned', () => {
    const sim = novakSim();
    const stove = find(sim, 'stove');
    stove.broken = true;
    stove.dirt = 80;
    sim.enqueue({ type: 'do', character: 0, object: stove.index, action: 'clean' });
    runUntilDoing(sim, 'clean');
    runUntilFree(sim);
    expect(stove.dirt).toBe(0);
    expect(stove.broken).toBe(true);
  });

  it('says there is no way to a broken thing, not that it is broken, when asked to mend it', () => {
    // Shut in the bedroom: mending the TV is offered, but there is no way to it.
    const sim = novakSim();
    const c = sim.characters[0]!;
    for (const door of sim.world.doors) door.state = 'locked';
    const tv = find(sim, 'tv');
    tv.broken = true;
    sim.enqueue({ type: 'do', character: 0, object: tv.index, action: 'repair' });
    sim.step();
    expect(c.task).toBeNull();
    expect(sim.events[sim.events.length - 1]).toMatchObject({ kind: 'refused', text: 'Viktor cannot repair the TV: there is no way there.' });
  });

  it('stops using a thing that breaks under his hands, and does not break it twice', () => {
    const sim = novakSim();
    const c = sim.characters[0]!;
    const tv = find(sim, 'tv');
    c.needs.fun = 10;
    sim.enqueue({ type: 'do', character: 0, object: tv.index, action: 'watch' });
    runUntilDoing(sim, 'watch');
    sim.enqueue({ type: 'set-object', object: tv.index, broken: true });
    sim.run(2);
    expect(c.task).toBeNull();
    expect(c.pose).toEqual({ kind: 'stand', on: null, asleep: false });
    expect(sim.world.objects.every((o) => o.users.length === 0)).toBe(true);
    // Kicking a broken TV many times never "breaks" it again.
    for (let i = 0; i < 30; i++) {
      sim.enqueue({ type: 'do', character: 0, object: tv.index, action: 'kick' });
      runUntilFree(sim);
    }
    expect(sim.countOf('broke')).toBe(0);
  });

  it('sleeps in his own bed, not in the children\'s', () => {
    for (const seed of [1, 2, 3, 4]) {
      const sim = livingSim(seed);
      const c = sim.characters[0]!;
      let sleeps = 0;
      let last: unknown = null;
      for (let i = 0; i < 4 * TICKS_PER_DAY; i++) {
        sim.step();
        const task = c.task;
        if (task && task !== last && task.phase === 'doing' && task.action === 'sleep') {
          last = task;
          sleeps++;
          expect(task.object, `seed ${seed}`).toBe(c.bed);
        }
      }
      expect(sleeps, `seed ${seed}`).toBeGreaterThanOrEqual(3);
    }
  });

  it('takes someone else\'s bed only when his own is not to be had', () => {
    const sim = novakSim();
    const c = sim.characters[0]!;
    c.needs.energy = 5;
    const beds = (): string[] =>
      weigh(sim, c)
        .filter((o) => o.action === 'sleep')
        .map((o) => sim.world.objects[o.object!]!.type.id);
    expect(beds()).toEqual(['double_bed']);
    sim.world.objects[c.bed!]!.users = [98, 99];
    expect(beds().length).toBeGreaterThan(0);
    // A child's bed or the sofa.
    expect(beds().every((id) => id === 'bed' || id === 'sofa')).toBe(true);
  });

  it('gives each person a bed of their own', () => {
    const child = { ...NOVAKS[0]!, bedType: 'bed' };
    const sim = new Game({
      map: NOVAK_HOUSE,
      objectTypes: OBJECT_TYPES,
      adverts: ADVERTS,
      people: [NOVAKS[0]!, { ...child, name: 'Ema' }, { ...child, name: 'Tom' }, { ...child, name: 'Guest' }],
      seed: 1,
      autonomy: false,
    });
    const beds = sim.characters.map((c) => c.bed);
    expect(new Set(beds.slice(0, 3)).size).toBe(3);
    expect(beds.slice(0, 3).every((b) => b !== null)).toBe(true);
    // Two children's beds in the house: the third child goes without.
    expect(beds[3]).toBeNull();
  });

  it('takes a snapshot that later play does not change', () => {
    const sim = livingSim(5);
    const snapshot = JSON.stringify(sim.snapshot());
    const taken = sim.snapshot();
    sim.run(2 * HOUR);
    expect(JSON.stringify(taken)).toBe(snapshot);
    expect(JSON.stringify(sim.snapshot())).not.toBe(snapshot);
  });

  it('knows the mood from the first moment', () => {
    const sim = livingSim(1);
    expect(sim.characters[0]!.mood).not.toBe(0);
  });

  it('keeps bladder and bowel accidents as separate sorrows', () => {
    const sim = novakSim();
    const c = sim.characters[0]!;
    c.needs.bowel = 0.01;
    sim.run(MINUTE);
    c.needs.bladder = 0.01;
    sim.run(MINUTE);
    const values = c.moodlets.filter((m) => m.id.startsWith('accident')).map((m) => m.value).sort((a, b) => a - b);
    expect(values).toEqual([-25, -15]);
  });
});
