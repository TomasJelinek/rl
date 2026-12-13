import { describe, expect, it } from 'vitest';
import { NOVAK_LIFE } from '../src/data/life.ts';
import type { Character } from '../src/sim/agent/character.ts';
import { weigh } from '../src/sim/agent/decide.ts';
import { witnesses } from '../src/sim/agent/feelings.ts';
import { startTask } from '../src/sim/agent/life.ts';
import { fullNeeds } from '../src/sim/agent/needs.ts';
import { TICKS_PER_DAY, TICKS_PER_GAME_HOUR, TICKS_PER_GAME_MINUTE, dateAtTick } from '../src/sim/core/calendar.ts';
import { CHALLENGES, challengeMeltdown, challengeText, challengeTidy, noteVoice } from '../src/sim/family/challenges.ts';
import { afterRow, blockedNow, burning, calm, ignite } from '../src/sim/family/director.ts';
import { DREAMT, dreaming } from '../src/sim/family/dreams.ts';
import { copingStyle, isGreatDay, practise, skillFun } from '../src/sim/family/growth.ts';
import { atHome, awayText, bedtime, householdMoney, shiftToday } from '../src/sim/family/week.ts';
import { commit } from '../src/sim/mind/secrets.ts';
import type { EventKind, Sim, SimEvent } from '../src/sim/sim.ts';
import { hearers } from '../src/sim/talk/speech.ts';
import { suggest } from '../src/sim/voice/grammar.ts';
import type { TilePos, WorldObject } from '../src/sim/world/types.ts';
import { familySim, fullSim } from './helpers.ts';

const HOUR = TICKS_PER_GAME_HOUR;
const MINUTE = TICKS_PER_GAME_MINUTE;
const DAY = TICKS_PER_DAY;
const VIKTOR = 0;
const HANA = 1;
const EMA = 2;
const TOM = 3;
const MON = 0;
const WED = 2;
const FRI = 4;
const SAT = 5;
const SUN = 6;

/** The tick of an hour of the clock on a day of the first week. The game starts on Monday at six. */
function at(day: number, hour: number): number {
  return day * DAY + Math.round((hour - 6) * HOUR);
}

function find(sim: Sim, type: string, nth = 0): WorldObject {
  const object = sim.world.objects.filter((o) => o.type.id === type)[nth];
  if (!object) throw new Error(`no ${type}`);
  return object;
}

/** Everyone fed and rested, doing only what they are told: but with the whole week around them. */
function quiet(seed = 1, tick = 0): Sim {
  const sim = fullSim(seed, false);
  for (const c of sim.characters) c.needs = fullNeeds();
  sim.tick = tick;
  return sim;
}

function place(c: Character, level: number, x: number, y: number): void {
  c.level = level;
  c.height = level;
  c.x = x + 0.5;
  c.y = y + 0.5;
  c.prevX = c.x;
  c.prevY = c.y;
  c.prevHeight = level;
  c.route = [];
  c.goal = null;
  c.activity = 'idle';
}

/** Each in a room of their own, out of sight of the others. */
function apart(sim: Sim): void {
  place(sim.characters[VIKTOR]!, -1, 8, 9);
  place(sim.characters[HANA]!, 1, 6, 5);
  place(sim.characters[EMA]!, 1, 13, 4);
  place(sim.characters[TOM]!, 1, 12, 11);
}

/** Free tiles of the room a thing stands in, nearest to it first. */
function around(sim: Sim, object: WorldObject): TilePos[] {
  const use = object.useTiles[0]!;
  const room = sim.world.roomAtTile(use.level, use.x, use.y);
  const tiles: TilePos[] = [];
  for (let dx = -4; dx <= 4; dx++) {
    for (let dy = -4; dy <= 4; dy++) {
      const t = { level: use.level, x: use.x + dx, y: use.y + dy };
      if (sim.world.isWalkable(t.level, t.x, t.y) && sim.world.roomAtTile(t.level, t.x, t.y) === room) tiles.push(t);
    }
  }
  return tiles.sort((a, b) => Math.hypot(a.x - use.x, a.y - use.y) - Math.hypot(b.x - use.x, b.y - use.y) || a.x - b.x || a.y - b.y);
}

/** Puts them next to a thing, each on a tile of their own. */
function gather(sim: Sim, object: WorldObject, ...who: Character[]): void {
  const tiles = around(sim, object);
  who.forEach((c, i) => place(c, tiles[i]!.level, tiles[i]!.x, tiles[i]!.y));
}

/** Every roll of the dice comes out the same: low is lucky for whoever is trying something, high unlucky. */
function fate(sim: Sim, value: number): void {
  (sim.rng as unknown as { next: () => number }).next = () => value;
}

/** Steps the simulation and keeps everything that happens: the simulation itself only keeps the latest. */
function recorder(sim: Sim): { events: SimEvent[]; take: () => void; run: (ticks: number) => void; until: (done: () => boolean, limit?: number, what?: string) => void; of: (kind: EventKind) => SimEvent[] } {
  const events: SimEvent[] = [];
  let seen = sim.eventCount;
  const take = (): void => {
    while (seen < sim.eventCount) {
      const event = sim.events[sim.events.length - (sim.eventCount - seen)];
      seen++;
      if (event) events.push(event);
    }
  };
  return {
    events,
    take,
    run(ticks) {
      for (let i = 0; i < ticks; i++) {
        sim.step();
        take();
      }
    },
    until(done, limit = 3 * HOUR, what = 'the condition') {
      for (let i = 0; i < limit && !done(); i++) {
        sim.step();
        take();
      }
      if (!done()) throw new Error(`never reached ${what}; last: ${events.slice(-8).map((e) => e.text).join(' | ')}`);
    },
    of: (kind) => events.filter((e) => e.kind === kind),
  };
}

/** Sets them to something of their own accord, as they would have chosen it. */
function busy(sim: Sim, c: Character, type: string, action: string): void {
  if (!startTask(sim, c, find(sim, type), sim.catalog.find(type, action)!, false, 'felt like it')) throw new Error(`${c.name} could not ${action}`);
}

/** Takes them off the lot, as if they had left for the day. */
function out(sim: Sim, c: Character, hours: number): void {
  c.away = { kind: 'work', place: 'the garage', since: sim.tick, until: sim.tick + hours * HOUR, late: false };
  place(c, 0, -1000, -1000);
}

function asleep(sim: Sim, c: Character): void {
  c.needs.energy = 20;
  sim.enqueue({ type: 'do', character: c.id, object: c.bed!, action: 'sleep' });
  for (let i = 0; i < HOUR && !c.pose.asleep; i++) sim.step();
  if (!c.pose.asleep) throw new Error(`${c.name} never fell asleep`);
}

describe('a week with work and school in it (design 10.1)', () => {
  // One unattended week, looked at from several sides.
  const sim = fullSim(1);
  const log = recorder(sim);
  const start = householdMoney(sim);
  /** Hours away from home, by day and by person. */
  const hoursAway = Array.from({ length: 7 }, () => sim.characters.map(() => 0));
  const wrong: string[] = [];
  const unexplained: string[] = [];
  const stress = sim.characters.map(() => 0);
  const frozen = new Map<number, string>();
  let heard = sim.saidCount;
  let money = start;
  let trips = 0;
  let returns = 0;
  for (let tick = 0; tick < 7 * DAY; tick++) {
    const day = Math.floor(sim.tick / DAY);
    const before = log.events.length;
    const wasAway = sim.characters.map((c) => c.away !== null);
    sim.step();
    log.take();
    const now = log.events.slice(before);
    // Nothing touches whoever is out: nobody speaks to them, nothing about them changes.
    while (heard < sim.saidCount) {
      const said = sim.said[sim.said.length - (sim.saidCount - heard)];
      heard++;
      if (!said) continue;
      if (sim.characters[said.speaker]!.away) wrong.push(`${sim.characters[said.speaker]!.name} spoke while out`);
      if (said.to !== null && sim.characters[said.to]!.away) wrong.push(`${sim.characters[said.to]!.name} was spoken to while out`);
    }
    for (const c of sim.characters) {
      stress[c.id]! += c.stress;
      if (c.task?.person != null && sim.characters[c.task.person]!.away) wrong.push(`${c.name} went for ${sim.characters[c.task.person]!.name}, who is out`);
      if (!c.away) {
        if (wasAway[c.id]) returns++;
        frozen.delete(c.id);
        continue;
      }
      if (!wasAway[c.id]) trips++;
      hoursAway[day]![c.id]! += 1 / HOUR;
      if (c.task || c.quest || c.route.length > 0) wrong.push(`${c.name} was busy while out`);
      const state = JSON.stringify([c.needs, c.stress, c.moodlets.length, c.beliefs.length]);
      const was = frozen.get(c.id);
      if (was !== undefined && was !== state) wrong.push(`${c.name} changed while out`);
      frozen.set(c.id, state);
    }
    // Money only moves when something says so.
    const total = householdMoney(sim);
    if (total !== money && !now.some((e) => ['wages', 'bills', 'shopped', 'work'].includes(e.kind))) unexplained.push(`${money} to ${total} at tick ${sim.tick}`);
    money = total;
  }
  /** By the calendar: Monday starts at midnight, not at six. */
  const weekday = (e: SimEvent): number => dateAtTick(e.tick).weekdayIndex;
  const on = (kind: EventKind, day: number): SimEvent[] => log.of(kind).filter((e) => weekday(e) === day);

  it('empties the house on weekdays and fills it at the weekend', () => {
    // Out for the day, unless the day began with being ill or in no state to go: that is said, and is rare.
    const kept = log.of('stayed-home');
    const out = (id: number, day: number, hours: number): void => {
      const name = sim.characters[id]!.name;
      if (kept.some((e) => e.character === id && weekday(e) === day)) expect(hoursAway[day]![id], `${name} at home, day ${day}`).toBeLessThan(2.5);
      else expect(hoursAway[day]![id], `${name}, day ${day}`).toBeGreaterThan(hours);
    };
    for (const day of [MON, 1, WED, 3, FRI]) {
      out(VIKTOR, day, 6.5);
      out(EMA, day, 5);
      out(TOM, day, 4);
    }
    // Hana has Wednesday off, and the late shift on Thursday and Friday.
    for (const day of [MON, 1, 3, FRI]) out(HANA, day, 7.5);
    expect(kept.length).toBeLessThanOrEqual(3);
    expect(hoursAway[WED]![HANA]).toBeLessThan(3);
    // At the weekend only the shopping takes anyone out, and Ema's evenings.
    for (const day of [SAT, SUN]) {
      for (const c of sim.characters) if (c.id !== EMA) expect(hoursAway[day]![c.id], `${c.name}, day ${day}`).toBeLessThan(2.5);
      expect(hoursAway[day]![EMA]).toBeLessThan(5);
      expect(hoursAway[day]![TOM]).toBe(0);
      expect(on('alarm', day)).toHaveLength(0);
    }
    expect(on('alarm', MON).length).toBeGreaterThan(0);
    expect(trips).toBe(returns);
    expect(sim.characters.every((c) => atHome(c))).toBe(true);
  });

  it('has its own things on each day: bills on Monday, wages on Friday, pocket money and a film on Saturday, a late breakfast on Sunday', () => {
    expect(log.of('bills').map((e) => weekday(e))).toEqual([MON]);
    expect(log.of('wages').map((e) => weekday(e))).toEqual([FRI, FRI]);
    expect(log.of('pocket-money').map((e) => weekday(e))).toEqual([SAT, SAT]);
    const together = [...log.of('ritual'), ...log.of('ritual-part'), ...log.of('missed-ritual'), ...log.of('no-dinner')];
    const days = (name: string): number[] => [...new Set(together.filter((e) => e.text.includes(name)).map((e) => weekday(e)))];
    expect(days('film night')).toEqual([SAT]);
    expect(days('Sunday breakfast')).toEqual([SUN]);
    // Dinner is every day; most days most of them make it.
    expect(log.of('ritual').length + log.of('ritual-part').length).toBeGreaterThanOrEqual(4);
    // The weekend feels different, too.
    expect(bedtime(sim, sim.characters[TOM]!)).toBe(20.5);
  });

  it('leaves alone whoever is out', () => {
    expect(wrong).toEqual([]);
  });

  it('moves money only for wages, bills and shopping, and keeps the family fed and solvent', () => {
    expect(unexplained).toEqual([]);
    expect(log.of('shopped').length).toBeGreaterThanOrEqual(3);
    expect(householdMoney(sim)).toBeGreaterThan(start - 300);
    expect(sim.family.bank).toBeGreaterThan(0);
    // Nobody went hungry for want of food in the house.
    expect(log.of('short')).toHaveLength(0);
  });

  it('is harder than staying at home, but not a week of breakdowns', () => {
    for (const c of sim.characters) expect(stress[c.id]! / (7 * DAY), c.name).toBeLessThan(45);
    expect(log.of('meltdown').length).toBeLessThanOrEqual(3);
    // School and work send something home.
    expect(log.of('school').length + log.of('work').length).toBeGreaterThan(0);
    expect(log.of('report').length).toBeLessThanOrEqual(log.of('school').length + log.of('director').length);
  });

  it('gives them dreams, and things to tell of them', () => {
    expect(log.of('dream').length).toBeGreaterThanOrEqual(14);
    expect(log.of('dream-told').length).toBeGreaterThan(0);
    for (const e of log.of('dream-told')) expect(e.text).toMatch(/dream/i);
  });
});

describe('leaving and coming home', () => {
  it('sends each off in the morning and brings them back when the day is over', () => {
    const sim = quiet();
    const log = recorder(sim);
    log.run(3 * HOUR);
    // Nine o'clock on a Monday: nobody is in.
    for (const c of sim.characters) expect(c.away, c.name).not.toBeNull();
    expect(sim.characters[VIKTOR]!.away!.kind).toBe('work');
    expect(sim.characters[TOM]!.away!.kind).toBe('school');
    expect(awayText(sim.characters[VIKTOR]!)).toBe('at work until 16:50');
    expect(awayText(sim.characters[TOM]!)).toBe('at school until 13:20');
    expect(log.of('left').map((e) => e.character).sort()).toEqual([VIKTOR, HANA, EMA, TOM]);
    // An empty house passes as quickly as a sleeping one.
    expect(sim.everyoneAsleep).toBe(true);
    log.run(4.5 * HOUR);
    // Half past one: Tom is back, the others are not.
    expect(atHome(sim.characters[TOM]!)).toBe(true);
    expect(sim.characters[EMA]!.away).not.toBeNull();
    log.run(3.5 * HOUR);
    for (const c of sim.characters) expect(c.away, c.name).toBeNull();
    // They come in at the edge of the lot, a little the worse for the day.
    const viktor = sim.characters[VIKTOR]!;
    expect(viktor.level).toBe(NOVAK_LIFE.exit.level);
    expect(viktor.needs.energy).toBeLessThan(80);
    expect(viktor.needs.hunger).toBeLessThanOrEqual(60);
  });

  it('does not take orders for somebody who is out', () => {
    const sim = quiet();
    const log = recorder(sim);
    log.run(3 * HOUR);
    const viktor = sim.characters[VIKTOR]!;
    sim.enqueue({ type: 'do', character: VIKTOR, object: find(sim, 'fridge').index, action: 'snack' });
    log.run(1);
    expect(log.of('refused').at(-1)!.text).toBe('Viktor is not at home.');
    expect(viktor.task).toBeNull();
    // Which is no order at all, as far as the challenges go.
    expect(sim.family.voiceLog).toHaveLength(0);
  });

  it('keeps the ill at home', () => {
    const sim = quiet();
    const log = recorder(sim);
    const tom = sim.characters[TOM]!;
    tom.sick = { kind: 'cold', until: 3 * DAY, nextBout: 3 * DAY };
    log.run(3 * HOUR);
    expect(tom.away).toBeNull();
    expect(log.of('stayed-home').map((e) => e.text)).toEqual(['Tom is ill and stays at home.']);
  });

  it('has no work at the weekend and none on a day off', () => {
    const sim = quiet(1, at(SAT, 6));
    for (const c of sim.characters) expect(shiftToday(sim, c), c.name).toBeNull();
    sim.tick = at(WED, 6);
    expect(shiftToday(sim, sim.characters[HANA]!)).toBeNull();
    expect(shiftToday(sim, sim.characters[VIKTOR]!)).toEqual([8, 16.5]);
    const log = recorder(sim);
    sim.tick = at(SAT, 6);
    log.run(4 * HOUR);
    expect(log.of('left').filter((e) => !e.text.includes('market') && !e.text.includes('shop'))).toHaveLength(0);
  });

  it('is a different game without the week: nobody leaves, and the fridge fills itself', () => {
    const sim = familySim(1, false);
    for (const c of sim.characters) c.needs = fullNeeds();
    const fridge = find(sim, 'fridge');
    fridge.stock = 3;
    const log = recorder(sim);
    log.run(DAY + MINUTE);
    expect(sim.life).toBeNull();
    expect(sim.characters.every((c) => c.away === null)).toBe(true);
    expect(calm(sim)).toBe(1);
    expect(fridge.stock).toBe(fridge.type.stock);
    for (const kind of ['left', 'shopped', 'wages', 'bills', 'ritual', 'no-dinner', 'dream', 'director', 'alarm'] as EventKind[]) expect(log.of(kind), kind).toHaveLength(0);
  });

  it('is, without the week, the game it was before there was one', () => {
    // Two unattended days of the house on its own, to the event: what the week brought is the week's alone.
    const sim = familySim(1);
    sim.run(2 * DAY);
    expect(sim.eventCount).toBe(2326);
  });
});

describe('whoever is out is out (design 10.1)', () => {
  it('is not weighed as company by those at home', () => {
    const sim = fullSim(1);
    // Wednesday morning: Hana has the house to herself.
    sim.run(2 * DAY + 4 * HOUR);
    const hana = sim.characters[HANA]!;
    expect(sim.characters.filter((c) => c.away).map((c) => c.name)).toEqual(['Viktor', 'Ema', 'Tom']);
    hana.needs.social = 5;
    const options = weigh(sim, hana);
    expect(options.length).toBeGreaterThan(0);
    for (const option of options) {
      expect(Number.isFinite(option.score), option.label).toBe(true);
      expect(option.person === null || option.person === undefined || !sim.characters[option.person]!.away, option.label).toBe(true);
    }
  });

  it('is not seen or heard, and sees and hears nobody', () => {
    const sim = quiet(1, at(MON, 10));
    const [viktor, hana, ema, tom] = sim.characters as [Character, Character, Character, Character];
    gather(sim, find(sim, 'sofa'), hana, tom);
    expect(witnesses(sim, hana)).toEqual([tom]);
    expect(hearers(sim, hana)).toEqual([tom]);
    out(sim, viktor, 4);
    out(sim, ema, 4);
    // Two who are out stand on the same spot of nowhere.
    expect(witnesses(sim, viktor)).toEqual([]);
    expect(hearers(sim, viktor)).toEqual([]);
    out(sim, tom, 4);
    expect(witnesses(sim, hana)).toEqual([]);
    expect(hearers(sim, hana)).toEqual([]);
  });

  it('cannot be hugged, told off or sent for on an order', () => {
    const sim = quiet(1, at(MON, 10));
    apart(sim);
    const [viktor, hana] = sim.characters as [Character, Character];
    out(sim, viktor, 4);
    busy(sim, hana, 'bookshelf', 'read');
    const task = hana.task;
    const log = recorder(sim);
    sim.enqueue({ type: 'do-to', character: HANA, target: VIKTOR, action: 'hug' });
    log.run(MINUTE);
    expect(log.of('refused').map((e) => e.text)).toEqual(['Viktor is not at home.']);
    expect(hana.task).toBe(task);
    // Nothing the Voice did: the day is still one without an order.
    expect(sim.family.voiceLog).toHaveLength(0);
    // And the Voice bar does not offer him to be gone to, hugged or told.
    const offered = (words: string): string[] => {
      let tokens: Parameters<typeof suggest>[2] = [];
      for (const word of words.split(' ')) {
        const option = suggest(sim, hana, tokens, word).options[0];
        if (!option) throw new Error(`no "${word}"`);
        tokens = [...tokens, ...option.tokens];
      }
      return suggest(sim, hana, tokens).options.map((o) => o.label);
    };
    expect(offered('Hug')).toEqual(['Ema', 'Tom']);
    viktor.away = null;
    expect(offered('Hug')).toEqual(['Viktor', 'Ema', 'Tom']);
  });
});

describe('money (design 10.1)', () => {
  it('pays the bills on Monday morning, or worries when it cannot', () => {
    const sim = quiet(1, at(MON, 10) - 1);
    const log = recorder(sim);
    log.run(2);
    expect(sim.family.bank).toBe(NOVAK_LIFE.bank - NOVAK_LIFE.bills);
    const poor = quiet(1, at(MON, 10) - 1);
    poor.family.bank = 50;
    const hard = recorder(poor);
    hard.run(2);
    expect(poor.family.bank).toBe(50);
    expect(hard.of('short')).toHaveLength(1);
    expect(poor.characters[VIKTOR]!.moodlets.some((m) => m.id === 'money')).toBe(true);
    expect(poor.characters[TOM]!.moodlets.some((m) => m.id === 'money')).toBe(false);
  });

  it('pays the wages on Friday and pocket money on Saturday, out of the same account', () => {
    const sim = quiet(1, at(FRI, 16) - 1);
    const log = recorder(sim);
    log.run(2);
    expect(sim.family.bank).toBe(NOVAK_LIFE.bank + 420 + 380);
    expect(log.of('wages')).toHaveLength(2);
    sim.tick = at(SAT, 9) - 1;
    const before = householdMoney(sim);
    log.run(2);
    expect(log.of('pocket-money').map((e) => e.text)).toEqual(['Ema got her pocket money: 10.', 'Tom got his pocket money: 5.']);
    expect(sim.family.bank).toBe(NOVAK_LIFE.bank + 800 - 15);
    // It only changed pockets.
    expect(householdMoney(sim)).toBe(before);
  });

  it('docks the pocket money of whoever is being punished', () => {
    const sim = quiet(1, at(SAT, 9) - 1);
    const log = recorder(sim);
    sim.characters[TOM]!.forbidden = { group: 'screen', until: at(SUN, 9), punished: true };
    log.run(2);
    expect(log.of('pocket-money').map((e) => e.text)).toEqual(['Ema got her pocket money: 10.', 'No pocket money for Tom this week.']);
    expect(sim.family.bank).toBe(NOVAK_LIFE.bank - 10);
  });

  it('sends somebody shopping when the fridge is nearly empty, and the food has to be paid for', () => {
    const sim = quiet(1, at(WED, 10) - 1);
    const log = recorder(sim);
    const fridge = find(sim, 'fridge');
    fridge.stock = 1;
    const bank = sim.family.bank;
    log.until(() => log.of('shopped').length > 0, 4 * HOUR, 'the shopping');
    expect(fridge.stock).toBe(fridge.type.stock);
    expect(sim.family.bank).toBe(bank - (fridge.type.stock! - 1) * NOVAK_LIFE.foodPrice);
    expect(log.of('left')[0]!.text).toMatch(/left for the shop/);
  });

  it('does not send to the shop whoever is due at work before they would be back', () => {
    // Thursday: Hana is on the late shift, and leaves at half past twelve.
    const sim = quiet(1, at(3, 11.6));
    for (const id of [VIKTOR, EMA, TOM]) out(sim, sim.characters[id]!, 4);
    const log = recorder(sim);
    find(sim, 'fridge').stock = 1;
    log.run(2 * HOUR);
    expect(log.of('left').map((e) => e.text)).toEqual(['Hana left for the hospital.']);
    expect(log.of('stayed-home')).toHaveLength(0);
    // With the morning free she goes.
    const free = quiet(1, at(3, 8.9));
    for (const id of [VIKTOR, EMA, TOM]) out(free, free.characters[id]!, 4);
    const early = recorder(free);
    find(free, 'fridge').stock = 1;
    early.run(3.9 * HOUR);
    expect(early.of('left').map((e) => e.text)).toEqual(['Hana left for the shop.', 'Hana left for the hospital.']);
    expect(early.of('shopped')).toHaveLength(1);
  });

  it('gives up on the shop when there is no way out, and tries again within the hour', () => {
    const sim = quiet(1, at(WED, 10) - 1);
    const hana = sim.characters[HANA]!;
    out(sim, sim.characters[VIKTOR]!, 8);
    const log = recorder(sim);
    find(sim, 'fridge').stock = 1;
    log.until(() => hana.outing !== null, 10 * MINUTE, 'Hana setting out');
    const tried = sim.family.shopTried;
    // No way out for now, as with a locked door and no key: twenty minutes later there still is time to go.
    hana.outing!.retry = sim.tick + 20 * MINUTE;
    log.run(20 * MINUTE);
    expect(hana.outing).not.toBeNull();
    // After half an hour of it she gives the shop up, and it is tried again within the hour, not in three.
    hana.outing!.retry = sim.tick + HOUR;
    log.until(() => hana.outing === null, HOUR, 'giving up');
    expect(hana.away).toBeNull();
    expect(sim.tick - tried).toBeLessThanOrEqual(32 * MINUTE);
    expect(sim.tick - sim.family.shopTried).toBeGreaterThanOrEqual(2 * HOUR);
    expect(sim.tick - sim.family.shopTried).toBeLessThanOrEqual(2 * HOUR + 1);
    expect(log.of('stayed-home')).toHaveLength(0);
  });

  it('comes home with less than was wanted when the money runs out', () => {
    const sim = quiet(1, at(WED, 10) - 1);
    const log = recorder(sim);
    const fridge = find(sim, 'fridge');
    fridge.stock = 0;
    sim.family.bank = 4 * NOVAK_LIFE.foodPrice + 1;
    log.until(() => log.of('short').length > 0, 4 * HOUR, 'the shopping');
    expect(fridge.stock).toBe(4);
    expect(sim.family.bank).toBe(1);
  });
});

describe('rituals (design 10.1)', () => {
  it('gets the whole family to the table when dinner is ready', () => {
    const sim = quiet(1, at(MON, 17.5));
    apart(sim);
    const log = recorder(sim);
    log.run(2 * HOUR);
    expect(log.of('ritual').map((e) => e.text)).toEqual(['The whole family sat down to dinner together.']);
    // The best cook at home made it.
    expect(log.events.find((e) => e.kind === 'started' && e.text.includes('cooking for everyone'))?.character).toBe(HANA);
    for (const c of sim.characters) expect(c.moodlets.some((m) => m.id === 'ritual-dinner'), c.name).toBe(true);
    // And nobody was ordered about all day: that is one of the cards.
    expect(sim.family.challenges.dinner).toBeDefined();
    expect(log.of('challenge').map((e) => e.text)).toEqual(['Challenge met: Dinner for everyone.']);
  });

  it('minds who did not come, and an order that day spoils the card', () => {
    const sim = quiet(1, at(MON, 17.5));
    apart(sim);
    const log = recorder(sim);
    const tom = sim.characters[TOM]!;
    asleep(sim, tom);
    const before = sim.characters[HANA]!.relations[TOM]!.affinity;
    log.run(2 * HOUR);
    expect(log.of('missed-ritual').map((e) => e.text)).toEqual(['Tom did not come to dinner.']);
    expect(log.of('ritual')).toHaveLength(0);
    expect(sim.characters[HANA]!.relations[TOM]!.affinity).toBeLessThan(before);
    expect(sim.family.challenges.dinner).toBeUndefined();
  });

  it('has no dinner when nobody can cook it', () => {
    const sim = quiet(1, at(MON, 17.5));
    apart(sim);
    const log = recorder(sim);
    find(sim, 'stove').broken = true;
    log.run(2 * HOUR);
    expect(log.of('no-dinner').map((e) => e.text)).toEqual(['There was no dinner today.']);
    expect(log.of('ritual')).toHaveLength(0);
  });

  it('leaves everyone to what they are at when there is no stove to cook on', () => {
    const sim = quiet(1, at(MON, 17.6));
    apart(sim);
    const [viktor, hana, ema] = sim.characters as [Character, Character, Character];
    find(sim, 'stove').broken = true;
    busy(sim, viktor, 'tv', 'watch');
    busy(sim, hana, 'tv', 'watch');
    busy(sim, ema, 'bookshelf', 'read');
    const tasks = [viktor.task, hana.task, ema.task];
    const log = recorder(sim);
    // Past the time a cook is looked for, again and again.
    log.run(30 * MINUTE);
    expect([viktor.task, hana.task, ema.task]).toEqual(tasks);
    expect(sim.family.ritual).toMatchObject({ cook: null, ready: false });
    expect(sim.family.ritual!.tries).toBeLessThanOrEqual(4);
  });

  it('calls nobody to a film when the TV is broken', () => {
    const sim = quiet(1, at(SAT, 19.9));
    apart(sim);
    const viktor = sim.characters[VIKTOR]!;
    find(sim, 'tv').broken = true;
    busy(sim, viktor, 'bookshelf', 'read');
    const task = viktor.task;
    const log = recorder(sim);
    log.run(25 * MINUTE);
    expect(log.of('no-dinner').map((e) => e.text)).toEqual(['No film night: the TV is not working.']);
    expect(viktor.task).toBe(task);
    log.run(2 * HOUR);
    expect(log.of('missed-ritual')).toHaveLength(0);
    expect(log.of('no-dinner')).toHaveLength(1);
  });

  it('calls whoever was in the bath a little later, not every minute', () => {
    const sim = quiet(1, at(MON, 17.5));
    apart(sim);
    const log = recorder(sim);
    log.until(() => sim.family.ritual !== null && sim.family.ritual.ready && sim.tick >= sim.family.ritual.start - 2 * MINUTE, 2 * HOUR, 'dinner nearly ready');
    sim.enqueue({ type: 'do', character: TOM, object: find(sim, 'bathtub').index, action: 'bath' });
    log.until(() => sim.family.ritual!.announced, 10 * MINUTE, 'the call to dinner');
    // The others are on their way; Tom is in the bath, on an order, and is left there.
    expect(sim.family.ritual!.called).toEqual([VIKTOR, HANA, EMA]);
    expect(sim.characters[TOM]!.task?.action).toBe('bath');
    // He is not sent for every minute: the next call is at the next five minutes, and by then he has to be out of the bath.
    const called: number[] = [];
    for (let i = 0; i < 20 * MINUTE && !sim.family.ritual!.called.includes(TOM); i++) {
      if (i === 2 * MINUTE) sim.enqueue({ type: 'walk-to-tile', character: TOM, target: { level: 1, x: 12, y: 11 } });
      log.run(1);
      if (sim.family.ritual!.called.includes(TOM)) called.push(sim.tick);
    }
    expect(called).toHaveLength(1);
    expect((called[0]! - 1) % (5 * MINUTE)).toBe(0);
    expect(sim.characters[TOM]!.task?.action).toBe('eat-meal');
  });

  it('excuses whoever is at work', () => {
    // Thursday: Hana is on the late shift.
    const sim = quiet(1, at(3, 17.5));
    apart(sim);
    const hana = sim.characters[HANA]!;
    hana.away = { kind: 'work', place: 'the hospital', since: at(3, 12.5), until: at(3, 21) + 20 * MINUTE, late: false };
    place(hana, 0, -1000, -1000);
    const log = recorder(sim);
    log.run(2 * HOUR);
    expect(hana.away).not.toBeNull();
    expect(log.of('missed-ritual')).toHaveLength(0);
    expect(log.of('ritual-part').map((e) => e.text)).toEqual(['Viktor, Ema, Tom had dinner together.']);
  });

  it('puts a film on on Saturday evening, unless the power is out', () => {
    const sim = quiet(1, at(SAT, 19.9));
    apart(sim);
    const log = recorder(sim);
    log.run(1.5 * HOUR);
    expect(log.of('ritual').map((e) => e.text)).toEqual(['The whole family sat down to film night together.']);
    const dark = quiet(1, at(SAT, 19.9));
    dark.family.powerOut = at(SAT, 22);
    const none = recorder(dark);
    none.run(1.5 * HOUR);
    expect(none.of('no-dinner').map((e) => e.text)).toEqual(['No film night: the power is out.']);
  });
});

describe('house rules and what school sends home (design 10)', () => {
  it('has a parent send a child to bed, and the second time they go', () => {
    const sim = quiet(1, at(MON, 21));
    apart(sim);
    const log = recorder(sim);
    const tom = sim.characters[TOM]!;
    const hana = sim.characters[HANA]!;
    gather(sim, find(sim, 'sofa'), tom, hana);
    fate(sim, 0.99);
    log.run(MINUTE);
    expect(log.of('bedtime').map((e) => e.text)).toEqual(['Hana sent Tom to bed. Tom is not going yet.']);
    expect(tom.task).toBeNull();
    gather(sim, find(sim, 'sofa'), tom, hana);
    log.run(5 * MINUTE);
    expect(log.of('bedtime').at(-1)!.text).toBe('Hana sent Tom to bed.');
    expect(tom.task?.action).toBe('sleep');
    expect(tom.moodlets.some((m) => m.id === 'sent-to-bed')).toBe(true);
  });

  it('lets them stay up later before a day off, and leaves an early riser alone', () => {
    const sim = quiet(1, at(FRI, 21));
    apart(sim);
    const log = recorder(sim);
    const tom = sim.characters[TOM]!;
    expect(bedtime(sim, tom)).toBe(22);
    gather(sim, find(sim, 'sofa'), tom, sim.characters[HANA]!);
    log.run(10 * MINUTE);
    expect(log.of('bedtime')).toHaveLength(0);
    // Five in the morning is not late, it is early.
    sim.tick = at(1, 5) + DAY;
    gather(sim, find(sim, 'sofa'), tom, sim.characters[HANA]!);
    log.run(10 * MINUTE);
    expect(log.of('bedtime')).toHaveLength(0);
  });

  it('has a parent read what came home from school in the evening', () => {
    const sim = quiet(1, at(MON, 20) - 1);
    const log = recorder(sim);
    const tom = sim.characters[TOM]!;
    tom.report = { good: true, letter: false, tick: sim.tick, hidden: false };
    log.run(2);
    expect(log.of('report').map((e) => e.text)).toEqual(["Viktor saw Tom's mark, and was pleased."]);
    expect(tom.report).toBeNull();
    expect(tom.moodlets.some((m) => m.id === 'report' && m.value > 0)).toBe(true);
    expect(sim.characters[VIKTOR]!.moodlets.some((m) => m.id === 'proud')).toBe(true);
  });

  it('makes a bad mark an unhappy evening, unless it stays at the bottom of the schoolbag', () => {
    const sim = quiet(1, at(MON, 20) - 1);
    const log = recorder(sim);
    const tom = sim.characters[TOM]!;
    const ema = sim.characters[EMA]!;
    tom.report = { good: false, letter: true, tick: sim.tick, hidden: false };
    ema.report = { good: false, letter: false, tick: sim.tick, hidden: false };
    fate(sim, 0.99);
    log.run(2);
    const told = log.of('report').map((e) => e.text);
    // Whoever owned up had the evening that goes with it; whoever hid it still has it.
    for (const child of [tom, ema]) {
      if (child.report) expect(child.report.hidden, child.name).toBe(true);
      else {
        expect(told.some((t) => t.includes(child.name) && t.includes('not a happy evening')), child.name).toBe(true);
        expect(child.stress, child.name).toBeGreaterThan(0);
      }
    }
    expect(told.length + [tom, ema].filter((c) => c.report).length).toBe(2);
  });
});

describe('growing (design 4.7)', () => {
  it('makes them better at what they do, slowly, and says so at each whole step', () => {
    const sim = quiet();
    const log = recorder(sim);
    const tom = sim.characters[TOM]!;
    const play = sim.catalog.find('game_console', 'play')!;
    expect(tom.skills.gaming).toBe(0);
    practise(sim, tom, play, 2);
    const first = tom.skills.gaming;
    expect(first).toBeGreaterThan(0.1);
    expect(first).toBeLessThan(0.5);
    for (let i = 0; i < 8; i++) practise(sim, tom, play, 2);
    log.run(1);
    expect(tom.skills.gaming).toBeGreaterThan(1);
    expect(log.of('skill')[0]!.text).toBe('Tom is getting better at gaming (1).');
    // The better they are, the slower it goes, and the more fun it is.
    const hana = sim.characters[HANA]!;
    const cook = sim.catalog.find('stove', 'cook')!;
    const high = hana.skills.cooking;
    practise(sim, hana, cook, 2);
    expect(hana.skills.cooking - high).toBeLessThan(first);
    expect(skillFun(tom, play)).toBeGreaterThan(1);
    expect(skillFun(hana, cook)).toBe(1);
  });

  it('teaches nothing in the game without the week', () => {
    const sim = familySim(1, false);
    const tom = sim.characters[TOM]!;
    practise(sim, tom, sim.catalog.find('game_console', 'play')!, 5);
    expect(tom.skills.gaming).toBe(0);
  });

  it('grows a great day out of a long good mood: twice the practice, and nothing goes wrong', () => {
    const sim = quiet(1, DAY - 1);
    const log = recorder(sim);
    const ema = sim.characters[EMA]!;
    ema.goodHours = 20;
    fate(sim, 0);
    log.run(2);
    expect(log.of('great-day').map((e) => e.character)).toEqual([EMA]);
    expect(isGreatDay(sim, ema)).toBe(true);
    expect(isGreatDay(sim, sim.characters[TOM]!)).toBe(false);
    expect(ema.goodHours).toBe(0);
    const play = sim.catalog.find('game_console', 'play')!;
    const tom = sim.characters[TOM]!;
    ema.skills.gaming = 0;
    tom.attributes.intelligence = ema.attributes.intelligence;
    practise(sim, ema, play, 1);
    practise(sim, tom, play, 1);
    expect(ema.skills.gaming).toBeCloseTo(tom.skills.gaming * 2, 5);
    // It is over the next morning.
    sim.tick += DAY;
    expect(isGreatDay(sim, ema)).toBe(false);
  });

  it('lets the pressure out before it bursts, each in their own way', () => {
    const sim = quiet(1, at(SAT, 10));
    apart(sim);
    const log = recorder(sim);
    const hana = sim.characters[HANA]!;
    const viktor = sim.characters[VIKTOR]!;
    expect(copingStyle(hana)).toBe('run');
    expect(copingStyle(viktor)).toBe('drink');
    hana.stress = 80;
    viktor.stress = 80;
    log.run(10 * MINUTE);
    expect(log.of('coping').map((e) => e.text).sort()).toEqual(['Hana is running it off.', 'Viktor has poured himself a drink. It has been that kind of day.']);
    expect(hana.stress).toBeLessThan(70);
    expect(hana.task?.why).toBe('it has all got too much');
    // Not again for a good while.
    hana.stress = 80;
    log.run(HOUR);
    expect(log.of('coping')).toHaveLength(2);
  });
});

describe('dreams (design 7.1)', () => {
  function dreamer(): { sim: Sim; log: ReturnType<typeof recorder>; tom: Character } {
    const sim = quiet(1, at(MON, 23));
    apart(sim);
    const tom = sim.characters[TOM]!;
    asleep(sim, tom);
    return { sim, log: recorder(sim), tom };
  }

  it('gives a sleeper one dream a night, made of the day', () => {
    const { sim, log, tom } = dreamer();
    const dreams = (): SimEvent[] => log.of('dream').filter((e) => e.character === TOM);
    log.until(() => dreams().length > 0, 6 * HOUR, 'a dream');
    expect(dreams()).toHaveLength(1);
    expect(dreams()[0]!.text).toMatch(/^Tom is dreaming: \S/);
    const dream = dreaming(sim, tom)!;
    expect(dream.text.length).toBeGreaterThan(8);
    expect(['💭', '😊', '😱']).toContain(dream.icon);
    log.until(() => dreaming(sim, tom) === null, HOUR, 'the bubble gone');
    // The bubble has gone; the dream is not dreamt again that night.
    log.until(() => sim.date.hour === 5, 7 * HOUR, 'five in the morning');
    expect(tom.pose.asleep).toBe(true);
    expect(dreams()).toHaveLength(1);
  });

  it('is told at breakfast, if it is remembered', () => {
    const { sim, log, tom } = dreamer();
    log.until(() => tom.dream !== null, 6 * HOUR, 'a dream');
    tom.dream!.vivid = true;
    fate(sim, 0.5);
    const words = tom.dream!.text;
    // Morning: Tom is up, and Hana is there to hear it.
    sim.tick = at(1, 7);
    sim.enqueue({ type: 'walk-to-tile', character: TOM, target: around(sim, find(sim, 'sofa'))[0]! });
    log.until(() => !tom.pose.asleep, HOUR, 'Tom up');
    gather(sim, find(sim, 'sofa'), tom, sim.characters[HANA]!);
    tom.task = null;
    tom.route = [];
    log.until(() => log.of('dream-told').length > 0, HOUR, 'the dream told');
    expect(log.of('dream-told')[0]!.text).toContain('Tom told Hana the dream');
    expect(log.of('dream-told')[0]!.text).toMatch(/dream|dreamt/i);
    expect(tom.dream).toBeNull();
    expect(tom.recall.memories.some((m) => m.what === 'dream' && m.text?.includes(words.slice(0, 10)))).toBe(true);
  });

  it('is mostly forgotten by the morning', () => {
    const { sim, log, tom } = dreamer();
    log.until(() => tom.dream !== null, 6 * HOUR, 'a dream');
    fate(sim, 0.5);
    tom.dream!.vivid = false;
    sim.tick = at(1, 7);
    sim.enqueue({ type: 'walk-to-tile', character: TOM, target: around(sim, find(sim, 'sofa'))[0]! });
    log.until(() => !tom.pose.asleep, HOUR, 'Tom up');
    log.run(2 * MINUTE);
    expect(tom.dream).toBeNull();
    expect(tom.recall.memories.some((m) => m.what === 'dream')).toBe(false);
  });

  it('lets the Voice whisper to a sleeper: half believed in the morning, and nobody to blame', () => {
    const { sim, log, tom } = dreamer();
    const fridge = find(sim, 'fridge');
    const trust = tom.voiceTrust;
    // A lie, as it happens: there is food in the fridge.
    sim.enqueue({ type: 'tell', character: TOM, object: fridge.index, relation: 'holds', value: false });
    log.run(2 * MINUTE);
    expect(log.of('whispered').map((e) => e.text)).toEqual(['The Voice whispered to Tom in his sleep.']);
    expect(tom.pose.asleep).toBe(true);
    // It went into the dream, not into what he knows.
    expect(tom.dream?.whisper).not.toBeNull();
    expect(tom.beliefs.some((b) => b.source.kind === 'dream')).toBe(false);
    fate(sim, 0.5);
    sim.tick = at(1, 7);
    sim.enqueue({ type: 'walk-to-tile', character: TOM, target: around(sim, find(sim, 'sofa'))[0]! });
    log.until(() => !tom.pose.asleep, HOUR, 'Tom up');
    log.run(2 * MINUTE);
    const belief = tom.beliefs.find((b) => b.source.kind === 'dream');
    expect(belief).toBeDefined();
    expect(belief!.confidence).toBe(DREAMT);
    expect(belief!.relation).toBe('holds');
    expect(tom.voiceTrust).toBe(trust);
    expect(sim.family.voiceLog.at(-2)?.kind ?? sim.family.voiceLog.at(-1)?.kind).toBe('lie');
  });

  it('may give a secret away to whoever is awake to hear it', () => {
    const sim = quiet(1, at(MON, 23));
    apart(sim);
    const tom = sim.characters[TOM]!;
    const ema = sim.characters[EMA]!;
    const vase = find(sim, 'vase');
    const deed = commit(sim, tom, 'broke', vase, undefined, false);
    asleep(sim, tom);
    const log = recorder(sim);
    // Ema sits up by his bed.
    const bed = sim.world.objects[tom.bed!]!;
    const tiles = around(sim, bed).filter((t) => Math.floor(tom.x) !== t.x || Math.floor(tom.y) !== t.y);
    place(ema, tiles[0]!.level, tiles[0]!.x, tiles[0]!.y);
    // The Voice whispers, he dreams at once; and the dice say he talks.
    sim.enqueue({ type: 'tell', character: TOM, object: find(sim, 'fridge').index, relation: 'holds', value: true });
    fate(sim, 0.2);
    log.until(() => log.of('sleep-talk').length > 0 || log.of('mumbled').length > 0, 10 * MINUTE, 'talking in his sleep');
    expect(log.of('sleep-talk')).toHaveLength(1);
    expect(log.of('sleep-talk')[0]!.text).toContain('Ema heard.');
    expect(ema.beliefs.some((b) => b.subject === `deed:${deed.id}` && b.object === String(TOM))).toBe(true);
    expect(tom.pose.asleep).toBe(true);
  });

  it('has no dreams in the game without the week', () => {
    const sim = familySim(1, false);
    for (const c of sim.characters) c.needs = fullNeeds();
    sim.tick = at(MON, 23);
    const tom = sim.characters[TOM]!;
    asleep(sim, tom);
    fate(sim, 0);
    sim.run(10 * MINUTE);
    expect(tom.dream).toBeNull();
  });
});

describe('the Director and the trouble budget (design 12)', () => {
  it('stirs things up when it has been quiet for long enough', () => {
    const sim = quiet(1, at(SAT, 10) - 1);
    apart(sim);
    const log = recorder(sim);
    sim.family.quietSince = sim.tick - 10 * HOUR;
    log.run(2);
    expect(log.of('director')).toHaveLength(0);
    sim.family.quietSince = sim.tick - 60 * HOUR;
    sim.tick = at(SAT, 11) - 1;
    log.run(2);
    expect(log.of('director')).toHaveLength(1);
    expect(sim.family.lastEvent).not.toBe('');
    // Which is trouble enough for now.
    expect(sim.family.trouble).toBeGreaterThanOrEqual(13);
    sim.tick = at(SAT, 12) - 1;
    log.run(2);
    expect(log.of('director')).toHaveLength(1);
  });

  it('holds back in a crisis, at night, and when the slider says calm', () => {
    const ready = (change: (sim: Sim) => void, hour = 11): number => {
      const sim = quiet(1, at(SAT, hour) - 1);
      apart(sim);
      sim.family.quietSince = sim.tick - 50 * HOUR;
      change(sim);
      const log = recorder(sim);
      log.run(2);
      return log.of('director').length;
    };
    expect(ready(() => {})).toBe(1);
    expect(ready((sim) => (sim.family.trouble = 30))).toBe(0);
    expect(ready((sim) => (sim.characters[EMA]!.stress = 100) && (sim.characters[TOM]!.stress = 100) && (sim.characters[HANA]!.stress = 100))).toBe(0);
    expect(ready(() => {}, 23)).toBe(0);
    expect(ready((sim) => sim.enqueue({ type: 'set-director', level: 0 }))).toBe(0);
    // And chaotic means it does not wait long.
    const eager = quiet(1, at(SAT, 11) - 1);
    eager.family.quietSince = eager.tick - 13 * HOUR;
    eager.enqueue({ type: 'set-director', level: 5 });
    const log = recorder(eager);
    log.run(2);
    expect(eager.family.director).toBe(1);
    expect(log.of('director')).toHaveLength(1);
  });

  it('does not send the same thing twice running', () => {
    const sim = quiet(1, at(SAT, 9) - 1);
    apart(sim);
    const log = recorder(sim);
    const seen: string[] = [];
    for (let hour = 9; hour < 20; hour++) {
      sim.tick = at(SAT, hour) - 1;
      sim.family.quietSince = sim.tick - 60 * HOUR;
      sim.family.trouble = 0;
      sim.family.powerOut = 0;
      sim.family.storm = 0;
      log.run(2);
      seen.push(sim.family.lastEvent);
    }
    expect(log.of('director')).toHaveLength(11);
    for (let i = 1; i < seen.length; i++) expect(seen[i]).not.toBe(seen[i - 1]);
    expect(new Set(seen).size).toBeGreaterThanOrEqual(3);
  });

  it('keeps trouble apart from trouble: every upset makes the next less likely', () => {
    const sim = quiet();
    const easy = calm(sim);
    expect(easy).toBeGreaterThan(1);
    sim.record('row', sim.characters[EMA]!, 'A row.', { person: TOM });
    sim.record('mishap', sim.characters[EMA]!, 'A mishap.', {});
    expect(sim.family.trouble).toBe(16);
    expect(calm(sim)).toBeLessThan(easy);
    sim.record('meltdown', sim.characters[EMA]!, 'A meltdown.', {});
    sim.record('fire', sim.characters[EMA]!, 'A fire.', {});
    expect(calm(sim)).toBeLessThan(0.3);
    // It drains away again by the hour.
    const high = sim.family.trouble;
    sim.tick = at(MON, 12) - 1;
    sim.run(2);
    expect(sim.family.trouble).toBe(high - 2);
    // The slider turns the whole thing up or down.
    sim.family.trouble = 0;
    sim.family.director = 1;
    const wild = calm(sim);
    sim.family.director = 0;
    expect(calm(sim)).toBeLessThan(wild);
  });

  it('stops what runs on electricity in a power cut, and everything outdoors in a storm', () => {
    const sim = quiet(1, at(SAT, 10));
    apart(sim);
    const log = recorder(sim);
    const tv = find(sim, 'tv');
    const trampoline = find(sim, 'trampoline');
    const sofa = find(sim, 'sofa');
    const ema = sim.characters[EMA]!;
    expect(blockedNow(sim, tv)).toBeNull();
    sim.family.powerOut = sim.tick + HOUR;
    sim.family.storm = sim.tick + HOUR;
    expect(blockedNow(sim, tv)).toBe('the power is out');
    expect(blockedNow(sim, trampoline)).toBe('there is a storm outside');
    expect(blockedNow(sim, sofa)).toBeNull();
    expect(sim.order(ema, tv, 'watch').ok).toBe(false);
    expect(sim.order(ema, trampoline, 'jump').ok).toBe(false);
    log.run(HOUR + MINUTE);
    expect(log.of('power').map((e) => e.text)).toEqual(['The power is back.']);
    expect(log.of('storm').map((e) => e.text)).toEqual(['The storm has passed.']);
    expect(sim.order(ema, tv, 'watch').ok).toBe(true);
  });
});

describe('scuffles (design 13.1)', () => {
  function rivals(): { sim: Sim; log: ReturnType<typeof recorder>; ema: Character; tom: Character } {
    const sim = quiet(1, at(SAT, 10));
    apart(sim);
    const ema = sim.characters[EMA]!;
    const tom = sim.characters[TOM]!;
    gather(sim, find(sim, 'trampoline'), ema, tom);
    return { sim, log: recorder(sim), ema, tom };
  }

  it('lets a row between brother and sister come to blows, with nobody hurt for good', () => {
    const { sim, log, ema, tom } = rivals();
    fate(sim, 0);
    afterRow(sim, ema, tom);
    log.run(MINUTE);
    expect(log.of('scuffle')).toHaveLength(1);
    expect(log.of('scuffle')[0]!.text).toMatch(/^Ema and Tom came to blows\. /);
    // Nobody grown-up saw it: nobody is punished.
    expect(log.of('separated')).toHaveLength(0);
    expect(log.of('punished')).toHaveLength(0);
    expect(sim.family.trouble).toBeGreaterThanOrEqual(20);
    for (const c of [ema, tom]) expect(c.needs.energy, c.name).toBeGreaterThan(0);
  });

  it('has a parent who is near pull them apart and ground them both', () => {
    const { sim, log, ema, tom } = rivals();
    const hana = sim.characters[HANA]!;
    gather(sim, find(sim, 'trampoline'), ema, tom, hana);
    fate(sim, 0);
    afterRow(sim, ema, tom);
    log.run(MINUTE);
    expect(log.of('separated').map((e) => e.text)).toEqual(['Hana pulled Ema and Tom apart.']);
    expect(log.of('punished').map((e) => e.character).sort()).toEqual([EMA, TOM]);
    expect(ema.forbidden?.punished).toBe(true);
  });

  it('never starts one between a child and a parent, nor in the game without the week', () => {
    const { sim, log, ema } = rivals();
    fate(sim, 0);
    afterRow(sim, ema, sim.characters[HANA]!);
    log.run(MINUTE);
    expect(log.of('scuffle')).toHaveLength(0);
    const plain = familySim(1, false);
    fate(plain, 0);
    afterRow(plain, plain.characters[EMA]!, plain.characters[TOM]!);
    expect(plain.family.scuffle).toBeNull();
  });
});

describe('fire (design 13.5)', () => {
  it('is put out by a grown-up with water from the tap', () => {
    const sim = quiet(1, at(SAT, 10));
    apart(sim);
    const log = recorder(sim);
    const stove = find(sim, 'stove');
    const viktor = sim.characters[VIKTOR]!;
    gather(sim, stove, viktor);
    ignite(sim, stove, viktor);
    expect(burning(sim, stove)).toBe(true);
    expect(blockedNow(sim, stove)).toBe('it is on fire');
    expect(log.events).toHaveLength(0);
    fate(sim, 0.4);
    log.until(() => log.of('fire-out').length > 0, HOUR, 'the fire out');
    expect(log.of('doused').map((e) => e.text)).toEqual(['Viktor put out the stove.']);
    expect(log.of('fire-out')[0]!.text).toBe('The fire is out. Viktor put it out.');
    expect(burning(sim, stove)).toBe(false);
    // Caught in time: sooty, not ruined.
    expect(stove.broken).toBe(false);
    expect(stove.dirt).toBeGreaterThanOrEqual(70);
    expect(viktor.moodlets.some((m) => m.id === 'hero')).toBe(true);
    expect(viktor.moodlets.some((m) => m.id === 'fire-guilt')).toBe(true);
    expect(viktor.fire).toBeNull();
    expect(sim.family.fireAlarm).toBe(false);
  });

  it('sends the children out of the house', () => {
    const sim = quiet(1, at(SAT, 10));
    apart(sim);
    const log = recorder(sim);
    const stove = find(sim, 'stove');
    const tom = sim.characters[TOM]!;
    gather(sim, stove, tom);
    tom.personality.calm = 60;
    tom.personality.curiosity = 40;
    ignite(sim, stove, null);
    fate(sim, 0.99);
    log.until(() => sim.world.roomAtTile(tom.level, Math.floor(tom.x), Math.floor(tom.y))?.outdoor === true, 20 * MINUTE, 'Tom outside');
    expect(tom.fire?.role).toBe('flee');
  });

  it('burns a thing out if nobody comes, and the brigade sees to the rest', () => {
    const sim = quiet(1, at(SAT, 10));
    const log = recorder(sim);
    const stove = find(sim, 'stove');
    // Nobody is in.
    for (const c of sim.characters) c.away = { kind: 'shop', place: 'the market', since: sim.tick, until: sim.tick + 3 * HOUR, late: false };
    for (const c of sim.characters) place(c, 0, -1000, -1000);
    ignite(sim, stove, null);
    fate(sim, 0.99);
    log.run(26 * MINUTE);
    expect(log.of('burnt-out').map((e) => e.text)).toEqual(['The stove is burnt out.']);
    expect(stove.broken).toBe(true);
    expect(log.of('fire-out').map((e) => e.text)).toEqual(['The fire is out. It burnt itself out.']);
    expect(sim.family.fires).toHaveLength(0);
  });

  it('spreads to what stands next to it, and then the brigade is called', () => {
    const sim = quiet(1, at(SAT, 10));
    const log = recorder(sim);
    const stove = find(sim, 'stove');
    for (const c of sim.characters) c.away = { kind: 'shop', place: 'the market', since: sim.tick, until: sim.tick + 3 * HOUR, late: false };
    for (const c of sim.characters) place(c, 0, -1000, -1000);
    ignite(sim, stove, null);
    fate(sim, 0);
    log.run(3 * MINUTE);
    expect(sim.family.fires.length).toBeGreaterThanOrEqual(3);
    expect(log.of('fire').some((e) => e.text.startsWith('The fire has spread to '))).toBe(true);
    expect(sim.family.brigade).toBeGreaterThan(sim.tick);
    fate(sim, 0.99);
    log.run(16 * MINUTE);
    expect(log.of('brigade').map((e) => e.text)).toEqual(['The fire brigade put the fire out.']);
    expect(log.of('fire-out')[0]!.text).toBe('The fire is out. The fire brigade saw to it.');
    expect(sim.family.fires).toHaveLength(0);
    expect(sim.family.brigade).toBe(0);
  });

  it('never starts in the game without the week', () => {
    const sim = familySim(1, false);
    const stove = find(sim, 'stove');
    ignite(sim, stove, null);
    expect(burning(sim, stove)).toBe(false);
  });
});

describe('challenges (design 12)', () => {
  it('names the family on the cards', () => {
    const sim = quiet();
    expect(CHALLENGES.map((c) => c.id)).toEqual(['dinner', 'reconcile', 'tidy', 'meltdown']);
    expect(challengeText(sim, CHALLENGES[1]!)).toBe('Let Viktor and Ema fall out, and bring them together again using only true statements.');
    expect(challengeText(sim, CHALLENGES[2]!)).toContain('Get Tom to clean something up');
  });

  it('keeps what the Voice does: orders, truths, lies, praise and tampering', () => {
    const sim = quiet();
    const fridge = find(sim, 'fridge');
    sim.enqueue({ type: 'do', character: TOM, object: fridge.index, action: 'snack' });
    sim.enqueue({ type: 'tell', character: TOM, object: fridge.index, relation: 'holds', value: true });
    sim.enqueue({ type: 'tell', character: TOM, object: fridge.index, relation: 'holds', value: false });
    sim.enqueue({ type: 'praise', character: TOM });
    sim.enqueue({ type: 'set-object', object: fridge.index, dirt: 50 });
    sim.step();
    expect(sim.family.voiceLog.map((a) => a.kind)).toEqual(['command', 'truth', 'lie', 'judge', 'tamper']);
    expect(sim.family.voiceLog[0]).toMatchObject({ who: TOM, action: 'snack' });
  });

  it('ticks off "praise alone" when the child cleans up unasked after praise, and not after an order to clean', () => {
    const clean = (sim: Sim) => sim.catalog.find('sink', 'clean') ?? sim.catalog.find('toilet', 'clean')!;
    const sim = quiet();
    const tom = sim.characters[TOM]!;
    challengeTidy(sim, tom, clean(sim), false);
    expect(sim.family.challenges.tidy).toBeUndefined();
    noteVoice(sim, 'judge', TOM, 'praise');
    // An order does not count, and nor does somebody else cleaning.
    challengeTidy(sim, tom, clean(sim), true);
    challengeTidy(sim, sim.characters[EMA]!, clean(sim), false);
    expect(sim.family.challenges.tidy).toBeUndefined();
    challengeTidy(sim, tom, clean(sim), false);
    expect(sim.family.challenges.tidy).toBe(sim.tick);
    const pushed = quiet();
    noteVoice(pushed, 'judge', TOM, 'praise');
    noteVoice(pushed, 'command', TOM, 'clean');
    challengeTidy(pushed, pushed.characters[TOM]!, clean(pushed), false);
    expect(pushed.family.challenges.tidy).toBeUndefined();
  });

  it('ticks off "only lies" for a meltdown after a day of nothing but lies', () => {
    const sim = quiet(1, 2 * DAY);
    noteVoice(sim, 'lie', EMA);
    noteVoice(sim, 'lie', EMA);
    sim.record('meltdown', sim.characters[EMA]!, 'Ema has had enough.', {});
    expect(sim.family.challenges.meltdown).toBe(sim.tick);
    const honest = quiet(1, 2 * DAY);
    noteVoice(honest, 'lie', EMA);
    noteVoice(honest, 'truth', EMA);
    challengeMeltdown(honest);
    expect(honest.family.challenges.meltdown).toBeUndefined();
    const silent = quiet(1, 2 * DAY);
    challengeMeltdown(silent);
    expect(silent.family.challenges.meltdown).toBeUndefined();
  });

  it('ticks off "peace talks" when parent and teen fall out and make up with only the truth said', () => {
    const run = (kind: 'truth' | 'lie'): Sim => {
      const sim = quiet(1, at(SAT, 10) - 1);
      apart(sim);
      const viktor = sim.characters[VIKTOR]!;
      const ema = sim.characters[EMA]!;
      ema.relations[VIKTOR]!.affinity = 0;
      sim.run(2);
      expect(sim.family.oddsSince).toBeGreaterThan(0);
      noteVoice(sim, kind, EMA);
      ema.relations[VIKTOR]!.affinity = 40;
      viktor.relations[EMA]!.affinity = 40;
      sim.tick = at(SAT, 11) - 1;
      sim.run(2);
      return sim;
    };
    expect(run('truth').family.challenges.reconcile).toBeDefined();
    expect(run('lie').family.challenges.reconcile).toBeUndefined();
  });
});

describe('saving and loading (design 12)', () => {
  it('puts the whole game back exactly, and it goes on exactly as it would have', () => {
    const sim = fullSim(3);
    sim.run(2 * DAY + 5 * HOUR);
    const text = sim.save();
    const other = fullSim(8);
    other.run(3 * HOUR);
    other.load(text);
    expect(other.snapshot()).toEqual(sim.snapshot());
    expect(other.chronicle).toEqual(sim.chronicle);
    expect(other.date).toEqual(sim.date);
    // A day later they are still the same game.
    sim.run(DAY);
    other.run(DAY);
    expect(other.snapshot()).toEqual(sim.snapshot());
    expect(other.events.at(-1)).toEqual(sim.events.at(-1));
    expect(other.eventCount).toBe(sim.eventCount);
    expect(other.save()).toBe(sim.save());
  });

  it('saves in the middle of anything: somebody out, a fire, a dream', () => {
    const sim = fullSim(2);
    sim.run(at(MON, 10));
    expect(sim.characters.some((c) => c.away)).toBe(true);
    ignite(sim, find(sim, 'stove'), null);
    sim.run(2 * MINUTE);
    const other = fullSim(2);
    other.load(sim.save());
    sim.run(DAY);
    other.run(DAY);
    expect(other.snapshot()).toEqual(sim.snapshot());
  });

  it('is plain text, and refuses a save that is not of this household', () => {
    const sim = fullSim(1);
    sim.run(HOUR);
    const text = sim.save();
    expect(typeof text).toBe('string');
    expect(JSON.parse(text).state.version).toBe(10);
    const alone = familySim(1);
    alone.characters.pop();
    expect(() => alone.load(text)).toThrow(/another household/);
    expect(() => sim.load(text.replace('"version":10', '"version":8'))).toThrow(/another version/);
  });

  it('is the same week every time for the same seed', () => {
    const a = fullSim(5);
    const b = fullSim(5);
    a.run(3 * DAY);
    b.run(3 * DAY);
    expect(a.snapshot()).toEqual(b.snapshot());
    const c = fullSim(6);
    c.run(3 * DAY);
    expect(c.snapshot()).not.toEqual(a.snapshot());
  });
});
