import { describe, expect, it } from 'vitest';
import { CHAT, HUG, ROW } from '../src/sim/agent/actions.ts';
import type { Character } from '../src/sim/agent/character.ts';
import { bedHours, walkSpeed } from '../src/sim/agent/character.ts';
import { appeal, hobbyFactor, isFree, weigh } from '../src/sim/agent/decide.ts';
import { addStress, meltdownStyle, stressFactor } from '../src/sim/agent/feelings.ts';
import { fallSick, mishapChance } from '../src/sim/agent/health.ts';
import { actionOf, describe as describeActivity } from '../src/sim/agent/life.ts';
import { fullNeeds } from '../src/sim/agent/needs.ts';
import { TICKS_PER_DAY, TICKS_PER_GAME_HOUR, TICKS_PER_GAME_MINUTE } from '../src/sim/core/calendar.ts';
import type { Sim } from '../src/sim/sim.ts';
import type { WorldObject } from '../src/sim/world/types.ts';
import { familySim, livingSim } from './helpers.ts';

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

/** A family that only does what it is told, wide awake and wanting for nothing. */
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

describe('the family', () => {
  it('is four people who cannot be mistaken for one another', () => {
    const sim = familySim();
    expect(sim.characters.map((c) => c.name)).toEqual(['Viktor', 'Hana', 'Ema', 'Tom']);
    expect(new Set(sim.characters.map((c) => c.color)).size).toBe(4);
    expect(new Set(sim.characters.map((c) => c.look.item)).size).toBe(4);
    expect(new Set(sim.characters.map((c) => c.look.gait)).size).toBe(4);
    expect(sim.characters.map((c) => c.stage)).toEqual(['adult', 'adult', 'teen', 'child']);
    expect(new Set(sim.characters.map((c) => meltdownStyle(c))).size).toBe(4);
  });

  it('gives the parents one bed and the children a bed each, in their own rooms', () => {
    const sim = familySim();
    const [viktor, hana, ema, tom] = sim.characters as [Character, Character, Character, Character];
    expect(viktor.bed).not.toBeNull();
    expect(hana.bed).toBe(viktor.bed);
    expect(ema.bed).not.toBe(tom.bed);
    const roomOfBed = (c: Character): string => sim.world.roomOf(sim.world.objects[c.bed!]!)!.id;
    expect(roomOfBed(viktor)).toBe('parents-bedroom');
    expect(roomOfBed(ema)).toBe('ema-room');
    expect(roomOfBed(tom)).toBe('tom-room');
    // Nobody starts on top of anybody else.
    const places = sim.characters.map((c) => `${c.level}:${Math.floor(c.x)}:${Math.floor(c.y)}`);
    expect(new Set(places).size).toBe(4);
  });

  it('knows what each is to the others', () => {
    const sim = familySim();
    const [viktor, hana, ema, tom] = sim.characters as [Character, Character, Character, Character];
    expect(viktor.relations[HANA]).toEqual({ role: 'spouse', affinity: 60, trust: 70 });
    expect(hana.relations[TOM]!.role).toBe('child');
    expect(tom.relations[HANA]!.role).toBe('parent');
    expect(ema.relations[TOM]).toEqual({ role: 'sibling', affinity: 20, trust: 70 });
    expect(Object.keys(tom.relations).length).toBe(3);
  });

  it('lets hobbies, age and temperament shape what each wants', () => {
    const sim = quietFamily();
    const [viktor, hana, ema, tom] = sim.characters as [Character, Character, Character, Character];
    for (const c of sim.characters) c.needs.fun = 30;
    sim.tick = 9 * HOUR; // 15:00
    const want = (c: Character, type: string, action: string): number => {
      const object = find(sim, type);
      return appeal(sim, c, object, sim.catalog.find(type, action)!)?.score ?? 0;
    };
    // The guitar is Ema's; the workbench is Viktor's; the trampoline is Tom's; the run is Hana's.
    expect(want(ema, 'guitar', 'play')).toBeGreaterThan(want(viktor, 'guitar', 'play') * 1.5);
    expect(want(viktor, 'workbench', 'tinker')).toBeGreaterThan(want(hana, 'workbench', 'tinker') * 1.5);
    expect(want(tom, 'trampoline', 'jump')).toBeGreaterThan(want(ema, 'trampoline', 'jump') * 2);
    expect(want(hana, 'shoe_rack', 'jog')).toBeGreaterThan(want(viktor, 'shoe_rack', 'jog') * 1.5);
    // Toys are for children, the stove and the drinks cabinet are not.
    expect(want(tom, 'toys', 'play')).toBeGreaterThan(0);
    expect(want(ema, 'toys', 'play')).toBe(0);
    expect(want(tom, 'stove', 'cook')).toBe(0);
    sim.tick = 13 * HOUR; // 19:00
    expect(want(tom, 'liquor_cabinet', 'drink')).toBe(0);
    expect(want(viktor, 'liquor_cabinet', 'drink')).toBeGreaterThan(0);
    expect(hobbyFactor(ema, sim.catalog.find('guitar', 'play')!)).toBeGreaterThan(1.3);
    expect(hobbyFactor(hana, sim.catalog.find('guitar', 'play')!)).toBeLessThan(0.7);
  });

  it('gives each their own pace, patience and bedtime', () => {
    const sim = familySim();
    const [viktor, hana, ema, tom] = sim.characters as [Character, Character, Character, Character];
    // The playful bore sooner; the outgoing get lonely sooner.
    expect(tom.rates.fun).toBeGreaterThan(viktor.rates.fun);
    expect(tom.rates.social).toBeGreaterThan(viktor.rates.social);
    expect(walkSpeed(viktor)).toBe(1);
    expect(walkSpeed(hana)).toBeGreaterThan(walkSpeed(viktor));
    // Things get to Ema; Hana takes them in her stride.
    expect(stressFactor(ema)).toBeGreaterThan(stressFactor(hana) * 1.3);
    expect(bedHours(tom)[0]).toBeLessThan(bedHours(viktor)[0]);
    expect(bedHours(ema)[0]).toBeGreaterThan(bedHours(viktor)[0]);
    // The neat clean sooner.
    const sink = find(sim, 'sink', 0);
    sink.dirt = 55;
    const clean = sim.catalog.find('sink', 'clean')!;
    expect(appeal(sim, hana, sink, clean)).not.toBeNull();
    expect(appeal(sim, tom, sink, clean)).toBeNull();
  });
});

describe('sharing things', () => {
  it('sleeps two in the double bed, each on their own side', () => {
    const sim = quietFamily();
    const bed = sim.world.objects[sim.characters[VIKTOR]!.bed!]!;
    order(sim, VIKTOR, bed, 'sleep');
    order(sim, HANA, bed, 'sleep');
    runUntil(sim, () => doing(sim.characters[VIKTOR]!, 'sleep') && doing(sim.characters[HANA]!, 'sleep'));
    expect([...bed.users].sort()).toEqual([VIKTOR, HANA]);
    expect(sim.characters[VIKTOR]!.task!.slot).not.toBe(sim.characters[HANA]!.task!.slot);
    // No room for a third.
    expect(isFree(bed, EMA)).toBe(false);
    order(sim, EMA, bed, 'sleep');
    sim.run(5);
    expect(sim.events.some((e) => e.kind === 'refused' && e.character === EMA)).toBe(true);
  });

  it('seats three on the sofa, but someone lying down takes all of it', () => {
    const sim = quietFamily();
    const sofa = find(sim, 'sofa');
    order(sim, VIKTOR, sofa, 'sit');
    order(sim, HANA, sofa, 'sit');
    order(sim, EMA, sofa, 'sit');
    runUntil(sim, () => [VIKTOR, HANA, EMA].every((id) => doing(sim.characters[id]!, 'sit')));
    expect(new Set([VIKTOR, HANA, EMA].map((id) => sim.characters[id]!.task!.slot)).size).toBe(3);
    expect(isFree(sofa, TOM)).toBe(false);

    const other = quietFamily();
    const couch = find(other, 'sofa');
    order(other, TOM, couch, 'nap');
    runUntil(other, () => doing(other.characters[TOM]!, 'nap'));
    expect(isFree(couch, VIKTOR)).toBe(false);
    other.characters[TOM]!.needs.energy = 100;
    runUntil(other, () => other.characters[TOM]!.task === null, 2 * HOUR);
    expect(couch.users).toEqual([]);
  });

  it('never has more people on anything than it holds, in two days of family life', () => {
    const sim = familySim(4);
    for (let t = 0; t < 2 * TICKS_PER_DAY; t++) {
      sim.step();
      if (t % 20 !== 0) continue;
      for (const object of sim.world.objects) {
        expect(object.users.length, object.type.id).toBeLessThanOrEqual(object.type.capacity ?? 1);
      }
      for (const room of sim.world.rooms) {
        if (!room.bathroom || room.user === null) continue;
        // Whoever has the bathroom is on a task that has to do with it.
        const task = sim.characters[room.user]!.task;
        expect(task && task.object !== null && sim.world.roomOf(sim.world.objects[task.object]!) === room, room.id).toBe(true);
      }
    }
  });
});

describe('the bathroom', () => {
  it('is locked from inside, and whoever comes next waits outside in turn', () => {
    const sim = quietFamily(3);
    const [viktor, hana, ema] = sim.characters as [Character, Character, Character];
    const shower = find(sim, 'shower');
    const toilet = find(sim, 'toilet', 1);
    const sink = find(sim, 'sink', 1);
    const room = sim.world.roomOf(shower)!;
    const door = sim.world.doorsOf(room)[0]!;

    order(sim, HANA, shower, 'shower');
    runUntil(sim, () => doing(hana, 'shower'));
    expect(room.user).toBe(HANA);
    expect(door.state).toBe('locked');
    expect(door.lockedBy).toBe(HANA);

    // Ema wants the toilet in there, which is free; the room is not.
    order(sim, EMA, toilet, 'pee');
    sim.run(2);
    expect(ema.task!.phase).toBe('waiting');
    expect(describeActivity(sim, ema)).toBe('waiting for the bathroom');
    order(sim, VIKTOR, sink, 'hands');
    sim.run(2);
    expect(room.queue).toEqual([EMA, VIKTOR]);
    expect(sim.countOf('queued')).toBe(1);
    expect(sim.countOf('queue')).toBe(1);
    expect(sim.chronicle.some((e) => e.kind === 'queue' && /Ema and Viktor are waiting for Hana/.test(e.text))).toBe(true);

    // They stand outside the door, not in the room.
    runUntil(sim, () => ema.route.length === 0 && viktor.route.length === 0 && ema.activity === 'idle', HOUR);
    const { outside } = sim.world.doorTiles(room, door);
    expect([Math.floor(ema.x), Math.floor(ema.y)]).toEqual([outside.x, outside.y]);
    expect(hana.task!.phase).toBe('doing');

    // When Hana is done the door is unlocked and Ema goes in first, then Viktor.
    runUntil(sim, () => hana.task === null, HOUR, 'Hana finishing');
    expect(door.lockedBy).toBeNull();
    runUntil(sim, () => doing(ema, 'pee'), HOUR, 'Ema on the toilet');
    expect(room.user).toBe(EMA);
    expect(viktor.task!.phase).toBe('waiting');
    runUntil(sim, () => doing(viktor, 'hands'), HOUR, 'Viktor at the sink');
    expect(room.queue).toEqual([]);
    runUntil(sim, () => viktor.task === null, HOUR);
    expect(room.user).toBeNull();
    expect(door.state).not.toBe('locked');
  });

  it('wears out the patience of whoever waits too long', () => {
    const sim = quietFamily(3);
    const [, hana, ema] = sim.characters as [Character, Character, Character];
    const bath = find(sim, 'bathtub');
    order(sim, HANA, bath, 'bath');
    runUntil(sim, () => doing(hana, 'bath'));
    // A very long bath.
    hana.task!.ticksLeft = 3 * HOUR;
    hana.task!.totalTicks = 3 * HOUR;
    sim.autonomy = true;
    // In the middle of the morning, when nobody thinks of going back to bed.
    sim.tick = 4 * HOUR;
    for (const c of sim.characters) if (c !== ema) c.idleUntil = 14 * HOUR;
    ema.needs.bladder = 28;
    // The only other toilet is out of order.
    find(sim, 'toilet', 0).broken = true;
    runUntil(sim, () => ema.task?.phase === 'waiting', HOUR, 'Ema queueing');
    const before = ema.stress;
    runUntil(sim, () => sim.countOf('gave-up') > 0, 2 * HOUR, 'Ema giving up');
    expect(sim.countOf('accident')).toBe(0);
    expect(ema.stress).toBeGreaterThan(before + 8);
    expect(sim.world.roomOf(bath)!.queue).not.toContain(EMA);
  });

  it('is sometimes left unlocked, and then someone walks in', () => {
    let walkedIn = 0;
    for (let seed = 1; seed <= 12 && walkedIn === 0; seed++) {
      const sim = quietFamily(seed);
      const [, hana, , tom] = sim.characters as [Character, Character, Character, Character];
      const bath = find(sim, 'bathtub');
      const room = sim.world.roomOf(bath)!;
      const door = sim.world.doorsOf(room)[0]!;
      order(sim, HANA, bath, 'bath');
      runUntil(sim, () => doing(hana, 'bath'));
      // She forgot to lock it.
      door.state = 'closed';
      door.lockedBy = null;
      order(sim, TOM, find(sim, 'toilet', 1), 'pee');
      sim.run(20 * MINUTE);
      if (sim.countOf('walked-in') === 0) continue;
      walkedIn++;
      expect(hana.shame).toBeGreaterThan(20);
      expect(hana.moodlets.some((m) => m.id === 'walked-in')).toBe(true);
      expect(sim.chronicle.some((e) => e.kind === 'walked-in' && e.text.startsWith('Tom walked in on Hana'))).toBe(true);
      // And then he waits outside like everyone else.
      expect(tom.task?.phase).toBe('waiting');
      expect(sim.world.roomAtTile(tom.level, Math.floor(tom.x), Math.floor(tom.y))).not.toBe(room);
    }
    expect(walkedIn).toBe(1);
  });
});

describe('stress', () => {
  it('builds up under orders that go against the grain, until they melt down', () => {
    const sim = quietFamily();
    const viktor = sim.characters[VIKTOR]!;
    const fridge = find(sim, 'fridge');

    // An order he would have chosen himself costs nothing.
    viktor.needs.hunger = 20;
    order(sim, VIKTOR, fridge, 'snack');
    sim.run(3);
    expect(viktor.stress).toBeLessThan(1);
    viktor.needs = fullNeeds();
    viktor.stress = 0;

    let orders = 0;
    while (!viktor.meltdown && orders < 30) {
      order(sim, VIKTOR, fridge, 'look');
      sim.run(30);
      orders++;
    }
    expect(viktor.meltdown).not.toBeNull();
    expect(orders).toBeGreaterThan(5);
    expect(orders).toBeLessThan(16);
    expect(sim.countOf('grumbled')).toBe(1);
    expect(sim.chronicle.some((e) => e.kind === 'meltdown' && e.character === VIKTOR)).toBe(true);

    // He cannot be commanded now.
    const refusedBefore = sim.countOf('refused');
    order(sim, VIKTOR, fridge, 'snack');
    sim.run(3);
    expect(sim.countOf('refused')).toBe(refusedBefore + 1);
    expect(viktor.task?.commanded ?? false).toBe(false);

    // A loner shuts himself away. A few hours later it is over, and Stress is back to 40.
    sim.autonomy = true;
    for (const c of sim.characters) if (c !== viktor) c.idleUntil = 10 * HOUR;
    runUntil(sim, () => doing(viktor, 'sulk'), HOUR, 'Viktor shutting himself away');
    expect(sim.world.roomOf(sim.world.objects[viktor.task!.object!]!)!.bathroom).toBe(true);
    runUntil(sim, () => viktor.meltdown === null, 5 * HOUR, 'the end of the meltdown');
    expect(viktor.stress).toBeLessThanOrEqual(40);
    expect(viktor.stress).toBeGreaterThan(30);
    expect(viktor.shame).toBeGreaterThan(0);
    expect(sim.countOf('calmed')).toBe(1);
    order(sim, VIKTOR, fridge, 'snack');
    sim.run(3);
    expect(viktor.task?.commanded).toBe(true);
  });

  it('breaks out differently in each of them', () => {
    const sim = quietFamily(2);
    const [, hana, ema, tom] = sim.characters as [Character, Character, Character, Character];
    sim.autonomy = true;
    sim.tick = 6 * HOUR;
    for (const c of [hana, ema, tom]) addStress(sim, c, 500);
    expect([hana, ema, tom].map((c) => c.meltdown?.style)).toEqual(['cry', 'rage', 'chaos']);
    sim.run(90 * MINUTE);
    // Hana cries on the sofa; Ema kicks things; Tom leaves a trail of mess.
    expect(sim.events.some((e) => e.character === HANA && /in tears on the sofa/.test(e.text))).toBe(true);
    expect(sim.events.some((e) => e.character === EMA && /kicking/.test(e.text))).toBe(true);
    expect(sim.events.filter((e) => e.character === TOM && /making a mess of/.test(e.text)).length).toBeGreaterThanOrEqual(3);
  });

  it('weighs on the mood, and so does shame', () => {
    const sim = quietFamily();
    const c = sim.characters[HANA]!;
    sim.run(MINUTE + 1);
    const before = c.mood;
    c.stress = 50;
    c.shame = 30;
    sim.run(MINUTE);
    expect(c.mood).toBeLessThan(before - 13);
    // Shame fades in hours.
    sim.run(4 * HOUR);
    expect(c.shame).toBe(0);
  });
});

describe('without words', () => {
  function meet(sim: Sim, who: number, target: number, action: string): void {
    sim.enqueue({ type: 'do-to', character: who, target, action });
    const c = sim.characters[who]!;
    runUntil(sim, () => c.task?.phase === 'doing' && c.task.person === target, HOUR, `${c.name} reaching the other`);
    runUntil(sim, () => c.task === null, HOUR);
  }

  it('a hug warms and a row sours, both ways', () => {
    const sim = quietFamily();
    const [viktor, hana] = sim.characters as [Character, Character];
    viktor.needs.social = 50;
    meet(sim, VIKTOR, HANA, HUG.id);
    expect(viktor.relations[HANA]!.affinity).toBeGreaterThan(60);
    expect(hana.relations[VIKTOR]!.affinity).toBeGreaterThan(60);
    expect(viktor.needs.social).toBeGreaterThan(55);
    // An everyday hug is not Chronicle material; one that mends a quarrel is.
    expect(sim.events.some((e) => e.kind === 'cuddle' && e.text === 'Viktor gave Hana a hug.')).toBe(true);
    expect(sim.chronicle.some((e) => e.kind === 'hug')).toBe(false);

    const warm = hana.relations[VIKTOR]!.affinity;
    meet(sim, VIKTOR, HANA, ROW.id);
    expect(hana.relations[VIKTOR]!.affinity).toBeLessThan(warm - 5);
    expect(viktor.relations[HANA]!.affinity).toBeLessThan(warm - 5);
    expect(hana.stress).toBeGreaterThan(5);
    expect(hana.moodlets.some((m) => m.label === 'had a row with Viktor')).toBe(true);
    expect(sim.chronicle.some((e) => e.text === 'Viktor and Hana had a row.')).toBe(true);
    meet(sim, VIKTOR, HANA, HUG.id);
    expect(sim.chronicle.some((e) => e.kind === 'hug' && e.text === 'Viktor gave Hana a hug.')).toBe(true);
    // Time heals.
    const sour = hana.relations[VIKTOR]!.affinity;
    sim.run(6 * HOUR);
    expect(hana.relations[VIKTOR]!.affinity).toBeGreaterThan(sour);
  });

  it('a chat is company for both', () => {
    const sim = quietFamily();
    const [, hana, ema] = sim.characters as [Character, Character, Character];
    hana.needs.social = 40;
    ema.needs.social = 40;
    meet(sim, HANA, EMA, CHAT.id);
    expect(hana.needs.social).toBeGreaterThan(65);
    expect(ema.needs.social).toBeGreaterThan(65);
    expect(sim.countOf('chat')).toBe(1);
  });

  it('nobody can be chatted to in their sleep', () => {
    const sim = quietFamily();
    const [viktor, hana] = sim.characters as [Character, Character];
    order(sim, HANA, sim.world.objects[hana.bed!]!, 'sleep');
    runUntil(sim, () => hana.pose.asleep);
    sim.enqueue({ type: 'do-to', character: VIKTOR, target: HANA, action: CHAT.id });
    sim.run(3);
    expect(viktor.task).toBeNull();
    expect(sim.events.some((e) => e.kind === 'refused' && /Hana is asleep/.test(e.text))).toBe(true);
  });

  it('they turn to each other by themselves', () => {
    const sim = familySim(5);
    sim.run(TICKS_PER_DAY);
    expect(sim.countOf('chat')).toBeGreaterThan(0);
    expect(sim.countOf('hug') + sim.countOf('cuddle')).toBeGreaterThan(0);
    // And what they do to each other moves how they stand: nobody is where they started with everyone.
    const moved = sim.characters.filter((c) => Object.values(c.relations).some((r) => r.affinity !== 60 && r.affinity !== 50 && r.affinity !== 20));
    expect(moved.length).toBe(4);
  });

  it('spouses who have fallen out do not share a bed', () => {
    const sim = quietFamily();
    const [viktor, hana] = sim.characters as [Character, Character];
    sim.tick = 16.5 * HOUR; // 22:30
    for (const c of [viktor, hana]) c.needs.energy = 30;
    const bed = sim.world.objects[viktor.bed!]!;
    order(sim, HANA, bed, 'sleep');
    runUntil(sim, () => hana.pose.asleep);
    const sleepPlaces = (): string[] =>
      weigh(sim, viktor)
        .filter((o) => o.action === 'sleep')
        .map((o) => sim.world.objects[o.object!]!.type.id);
    expect(sleepPlaces()).toEqual(['double_bed']);
    viktor.relations[HANA]!.affinity = -20;
    const places = sleepPlaces();
    expect(places.length).toBeGreaterThan(0);
    expect(places).not.toContain('double_bed');
    expect(places).toContain('sofa');
  });
});

describe('health and mishaps', () => {
  it('an upset stomach comes in bouts, leaves a mess, and passes', () => {
    const sim = quietFamily();
    const tom = sim.characters[TOM]!;
    expect(fallSick(sim, tom, 'stomach')).toBe(true);
    expect(fallSick(sim, tom, 'cold')).toBe(false);
    expect(tom.moodlets.some((m) => m.label === 'has an upset stomach')).toBe(true);
    const dirtBefore = sim.world.objects.reduce((sum, o) => sum + o.dirt, 0);
    runUntil(sim, () => sim.countOf('retched') > 0, 2 * HOUR, 'a bout');
    expect(sim.world.objects.reduce((sum, o) => sum + o.dirt, 0)).toBeGreaterThan(dirtBefore);
    runUntil(sim, () => tom.sick === null, 6 * HOUR, 'getting better');
    expect(sim.chronicle.map((e) => e.kind)).toEqual(expect.arrayContaining(['sick', 'retched', 'well']));
  });

  it('eating out of the bin is a gamble', () => {
    let sick = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const sim = quietFamily(seed);
      const viktor = sim.characters[VIKTOR]!;
      order(sim, VIKTOR, find(sim, 'bin'), 'rummage');
      runUntil(sim, () => doing(viktor, 'rummage'));
      runUntil(sim, () => viktor.task === null);
      if (viktor.sick) sick++;
    }
    expect(sick).toBeGreaterThan(2);
    expect(sick).toBeLessThan(12);
  });

  it('the kind look after the sick', () => {
    const sim = quietFamily();
    const [, hana, , tom] = sim.characters as [Character, Character, Character, Character];
    fallSick(sim, tom, 'cold');
    sim.autonomy = true;
    for (const c of sim.characters) if (c !== hana) c.idleUntil = 10 * HOUR;
    runUntil(sim, () => sim.countOf('comfort') > 0, 2 * HOUR, 'Hana comforting Tom');
    expect(sim.chronicle.some((e) => e.text === 'Hana comforted Tom.')).toBe(true);
    expect(tom.moodlets.some((m) => m.id === 'comforted')).toBe(true);
  });

  it('the clumsy, the stressed and the tired have more mishaps', () => {
    const sim = quietFamily();
    const [viktor, hana] = sim.characters as [Character, Character];
    expect(mishapChance(viktor, 'burn')).toBeGreaterThan(mishapChance(hana, 'burn') * 1.5);
    expect(mishapChance(hana, 'shock')).toBeGreaterThan(mishapChance(viktor, 'shock') * 2);
    const calm = mishapChance(hana, 'burn');
    hana.stress = 30;
    expect(mishapChance(hana, 'burn')).toBeCloseTo(calm * 2);
    hana.needs.energy = 15;
    expect(mishapChance(hana, 'burn')).toBeCloseTo(calm * 4);
  });

  it('a burnt dinner is told of in the Chronicle', () => {
    const sim = quietFamily();
    const viktor = sim.characters[VIKTOR]!;
    const stove = find(sim, 'stove');
    order(sim, VIKTOR, stove, 'cook');
    runUntil(sim, () => doing(viktor, 'cook'));
    // The dice are loaded: whatever can go wrong does.
    (sim.rng as { next: () => number }).next = () => 0.02;
    runUntil(sim, () => !doing(viktor, 'cook'), 2 * HOUR);
    expect(sim.chronicle.some((e) => e.kind === 'mishap' && /Viktor burnt the food/.test(e.text))).toBe(true);
    expect(viktor.moodlets.some((m) => m.id === 'burnt')).toBe(true);
    expect(stove.dirt).toBeGreaterThan(40);
  });

  it('a botched repair gives a shock and mends nothing', () => {
    const sim = quietFamily();
    const hana = sim.characters[HANA]!;
    const tv = find(sim, 'tv');
    tv.broken = true;
    order(sim, HANA, tv, 'repair');
    runUntil(sim, () => doing(hana, 'repair'));
    (sim.rng as { next: () => number }).next = () => 0.01;
    runUntil(sim, () => hana.task === null, 2 * HOUR);
    expect(tv.broken).toBe(true);
    expect(sim.countOf('repaired')).toBe(0);
    expect(sim.chronicle.some((e) => e.kind === 'mishap' && /shock/.test(e.text))).toBe(true);
  });
});

describe('out and about', () => {
  it('a run takes Hana round the garden and brings her back to herself', () => {
    const sim = quietFamily();
    const hana = sim.characters[HANA]!;
    hana.needs.fun = 30;
    const rack = find(sim, 'shoe_rack');
    order(sim, HANA, rack, 'jog');
    runUntil(sim, () => doing(hana, 'jog'), HOUR);
    expect(rack.users).toEqual([]);
    expect(hana.hurry).toBeGreaterThan(1);
    const walked = hana.distanceWalked;
    let outside = 0;
    let ticks = 0;
    while (doing(hana, 'jog') && ticks < HOUR) {
      sim.step();
      ticks++;
      if (sim.world.roomAtTile(hana.level, Math.floor(hana.x), Math.floor(hana.y))?.id === 'garden') outside++;
    }
    expect(ticks).toBe(30 * MINUTE);
    expect(outside).toBeGreaterThan(20 * MINUTE);
    expect(hana.distanceWalked - walked).toBeGreaterThan(80);
    expect(hana.hurry).toBe(1);
    expect(hana.needs.fun).toBeGreaterThan(60);
  });

  it('does things when alone that it would not do in company', () => {
    let sang = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const sim = livingSim(seed);
      sim.autonomy = false;
      const viktor = sim.characters[VIKTOR]!;
      order(sim, VIKTOR, find(sim, 'shower'), 'shower');
      runUntil(sim, () => doing(viktor, 'shower'));
      if (viktor.task!.alone) {
        sang++;
        expect(describeActivity(sim, viktor)).toBe('singing in the shower');
      }
    }
    expect(sang).toBeGreaterThan(1);
    expect(sang).toBeLessThan(10);
  });
});

describe('a week of family life, unattended', () => {
  // Four weeks from four seeds: what must happen every week is asserted of each,
  // and what only happens in most weeks is asserted of the lot.
  const SEEDS = [7, 8, 9, 10];
  const weeks = SEEDS.map((seed) => {
    const sim = familySim(seed);
    const hours: Record<string, number>[] = sim.characters.map(() => ({}));
    for (let t = 0; t < 7 * TICKS_PER_DAY; t++) {
      sim.step();
      for (const c of sim.characters) {
        const task = c.task;
        if (!task || task.phase !== 'doing') continue;
        const tally = hours[c.id]!;
        const action = actionOf(sim, task);
        const key = action.hobby ?? action.id;
        tally[key] = (tally[key] ?? 0) + 1 / HOUR;
      }
    }
    return { seed, sim, hours };
  });
  /** Hours a week, on average over the four weeks. */
  const spent = (who: number, what: string): number => weeks.reduce((sum, w) => sum + (w.hours[who]![what] ?? 0), 0) / weeks.length;

  it('fills the Chronicle with mishaps and pranks every week, and sickness, rows, queues and meltdowns most weeks', () => {
    // Measured over seeds 1 to 12: someone is ill in eleven weeks of twelve, there is a queue and a row in all twelve.
    let sick = 0;
    let meltdowns = 0;
    let queues = 0;
    let rows = 0;
    for (const { seed, sim } of weeks) {
      const kinds = new Set(sim.chronicle.map((e) => e.kind));
      for (const kind of ['mishap', 'prank'] as const) expect(kinds.has(kind), `seed ${seed}: ${kind}`).toBe(true);
      if (kinds.has('sick')) sick++;
      if (kinds.has('queue')) queues++;
      // Now and then a week goes by without a quarrel.
      if (kinds.has('row')) rows++;
      expect(sim.chronicle.length, `seed ${seed}`).toBeGreaterThan(25);
      // Not flooded either: nothing takes up more than half of it.
      for (const kind of kinds) {
        const share = sim.chronicle.filter((e) => e.kind === kind).length / sim.chronicle.length;
        expect(share, `seed ${seed}: ${kind}`).toBeLessThan(0.5);
      }
      if (kinds.has('meltdown')) meltdowns++;
      expect(sim.chronicle.filter((e) => e.kind === 'meltdown').length, `seed ${seed}`).toBeLessThan(8);
    }
    expect(sick).toBeGreaterThanOrEqual(3);
    expect(meltdowns).toBeGreaterThanOrEqual(2);
    expect(queues).toBe(4);
    expect(rows).toBe(4);
  });

  it('shows four clearly different ways of spending the days', () => {
    // Viktor is at his workbench and his rocket; nobody else is.
    const tinkering = (who: number): number => spent(who, 'tinkering') + spent(who, 'rocketry');
    expect(tinkering(VIKTOR)).toBeGreaterThan(5);
    for (const other of [HANA, EMA, TOM]) expect(tinkering(VIKTOR)).toBeGreaterThan(tinkering(other) * 2);
    // Hana runs, reads and keeps the house clean.
    const hanas = (who: number): number => spent(who, 'jogging') + spent(who, 'reading') + spent(who, 'clean');
    expect(hanas(HANA)).toBeGreaterThan(8);
    for (const other of [VIKTOR, EMA, TOM]) expect(hanas(HANA)).toBeGreaterThan(hanas(other) * 2);
    // Ema plays games and the guitar.
    const emas = (who: number): number => spent(who, 'games') + spent(who, 'guitar');
    expect(emas(EMA)).toBeGreaterThan(8);
    for (const other of [VIKTOR, HANA]) expect(emas(EMA)).toBeGreaterThan(emas(other) * 2);
    // Tom is on the trampoline, among his toys and after ghosts.
    const toms = (who: number): number => spent(who, 'trampoline') + spent(who, 'toys') + spent(who, 'ghosts');
    expect(toms(TOM)).toBeGreaterThan(5);
    for (const other of [VIKTOR, HANA, EMA]) expect(toms(TOM)).toBeGreaterThan(toms(other) * 2);
    // And he sleeps the longest.
    for (const other of [VIKTOR, HANA, EMA]) expect(spent(TOM, 'sleep')).toBeGreaterThan(spent(other, 'sleep'));
  });

  it('keeps everyone fed, washed and out of serious trouble', () => {
    for (const { seed, sim } of weeks) {
      expect(sim.countOf('collapsed'), `seed ${seed}`).toBe(0);
      expect(sim.countOf('accident'), `seed ${seed}`).toBeLessThan(4);
      for (const c of sim.characters) {
        expect(Number.isFinite(c.mood)).toBe(true);
        expect(c.stress).toBeGreaterThanOrEqual(0);
        expect(c.stress).toBeLessThanOrEqual(100);
        for (const relation of Object.values(c.relations)) {
          expect(relation.affinity).toBeGreaterThanOrEqual(-100);
          expect(relation.affinity).toBeLessThanOrEqual(100);
        }
      }
    }
  });

  it('plays out the same way from the same seed, orders included', () => {
    const play = (): Sim => {
      const sim = familySim(9);
      sim.run(2 * HOUR);
      sim.enqueue({ type: 'do', character: EMA, object: find(sim, 'fridge').index, action: 'snack' });
      sim.enqueue({ type: 'do-to', character: TOM, target: EMA, action: 'prank' });
      sim.run(TICKS_PER_DAY);
      return sim;
    };
    const a = play();
    const b = play();
    expect(JSON.stringify(a.snapshot())).toBe(JSON.stringify(b.snapshot()));
    expect(a.chronicle.map((e) => e.text)).toEqual(b.chronicle.map((e) => e.text));
  });
});
