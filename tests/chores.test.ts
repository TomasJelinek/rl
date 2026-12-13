import { describe, expect, it } from 'vitest';
import { ADVERTS } from '../src/data/actions.ts';
import { NOVAK_THINGS } from '../src/data/belongings.ts';
import { NOVAKS } from '../src/data/families.ts';
import { EN } from '../src/data/lang/en.ts';
import { NOVAK_LIFE } from '../src/data/life.ts';
import { NOVAK_HOUSE } from '../src/data/maps/novak-house.ts';
import { OBJECT_TYPES } from '../src/data/objects.ts';
import { CLEAN } from '../src/sim/agent/actions.ts';
import type { Character } from '../src/sim/agent/character.ts';
import { weigh } from '../src/sim/agent/decide.ts';
import { endTask, startTask } from '../src/sim/agent/life.ts';
import { fullNeeds } from '../src/sim/agent/needs.ts';
import { TICKS_PER_DAY, TICKS_PER_GAME_HOUR, TICKS_PER_GAME_MINUTE } from '../src/sim/core/calendar.ts';
import { choresDone, choresOf, cookToday, cooked, dueChore, fairShares, type Chore } from '../src/sim/family/chores.ts';
import { eveningText, type Evening } from '../src/sim/family/curfew.ts';
import { awayText } from '../src/sim/family/week.ts';
import { NOTABLE, Sim, type EventKind, type SimEvent } from '../src/sim/sim.ts';
import type { WorldObject } from '../src/sim/world/types.ts';
import { CHRONICLE_ICONS } from '../src/ui/chronicle.ts';
import { lifeConditions } from '../src/ui/life.ts';
import { fullSim } from './helpers.ts';

const HOUR = TICKS_PER_GAME_HOUR;
const MINUTE = TICKS_PER_GAME_MINUTE;
const DAY = TICKS_PER_DAY;
const VIKTOR = 0;
const HANA = 1;
const EMA = 2;
const TOM = 3;
const MON = 0;
const THU = 3;
const FRI = 4;
const SAT = 5;
const SUN = 6;

/** The tick of an hour of the clock on a day of the first week. The game starts on Monday at six. */
function at(day: number, hour: number): number {
  return day * DAY + Math.round((hour - 6) * HOUR);
}

function find(sim: Sim, type: string): WorldObject {
  const object = sim.world.objects.find((o) => o.type.id === type);
  if (!object) throw new Error(`no ${type}`);
  return object;
}

/** Everyone fed and rested, doing only what they are told: but with the whole week around them. */
function quiet(tick = 0, seed = 1): Sim {
  const sim = fullSim(seed, false);
  for (const c of sim.characters) c.needs = fullNeeds();
  sim.tick = tick;
  // Nothing out of the blue.
  sim.family.director = 0;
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

/** In the living room, by the sofa, a step apart. */
function together(...who: Character[]): void {
  who.forEach((c, i) => place(c, 0, 10 + i, 10));
}

/** Off the lot, as if they had left for the day. */
function gone(sim: Sim, c: Character, hours = 12): void {
  c.away = { kind: 'work', place: 'the garage', since: sim.tick, until: sim.tick + hours * HOUR, late: false };
  place(c, 0, -1000, -1000);
}

/** Every roll of the dice comes out the same: low is lucky for whoever is trying something, high unlucky. */
function fate(sim: Sim, value: number): void {
  (sim.rng as unknown as { next: () => number }).next = () => value;
}

/** Steps the simulation and keeps everything that happens: the simulation itself only keeps the latest. */
function recorder(sim: Sim): { events: SimEvent[]; run: (ticks: number) => void; until: (done: () => boolean, limit?: number, what?: string) => void; of: (kind: EventKind) => SimEvent[]; texts: (kind: EventKind) => string[] } {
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
    texts: (kind) => events.filter((e) => e.kind === kind).map((e) => e.text),
  };
}

/** Puts a chore on today's rota, due from now. */
function give(sim: Sim, id: string, who: number, minutes = 90, more: Partial<Chore> = {}): Chore {
  const chore: Chore = { id, who, by: HANA, from: sim.tick, until: sim.tick + minutes * MINUTE, state: 'open', doneBy: null, nags: 0, nagAt: 0, claimed: false, claimedTo: null, cover: null, left: id === 'cleaning' ? 3 : 1, ...more };
  sim.family.rota.push(chore);
  sim.family.rotaDay = Math.floor(sim.tick / DAY);
  return chore;
}

/** Ema wants out tonight, and has not asked yet. */
function wanting(sim: Sim, day: number, curfew: number, more: Partial<Evening> = {}): Evening {
  const evening: Evening = { state: 'wants', next: sim.tick, curfew: at(day, curfew), sneaked: false, pushed: false, by: null, knownTo: null, knownAt: 0, sought: 0, back: 0, late: 0, told: '', ...more };
  sim.characters[EMA]!.evening = evening;
  return evening;
}

/** Ema is out for the evening with leave, and due back at the given tick. */
function outNow(sim: Sim, day: number, curfew: number, back: number, more: Partial<Evening> = {}): Evening {
  const ema = sim.characters[EMA]!;
  const evening = wanting(sim, day, curfew, { state: 'out', by: VIKTOR, pushed: true, ...more });
  ema.away = { kind: 'out', place: 'town', since: sim.tick, until: back, late: false, ...(evening.sneaked ? { sneaked: true } : {}) };
  place(ema, 0, -1000, -1000);
  return evening;
}

function plainLife(): Sim {
  const life = { ...NOVAK_LIFE };
  delete life.chores;
  delete life.evenings;
  return new Sim({ map: NOVAK_HOUSE, objectTypes: OBJECT_TYPES, adverts: ADVERTS, people: NOVAKS, seed: 1, autonomy: false, language: EN, belongings: NOVAK_THINGS, life });
}

describe('the chore rota (design 10)', () => {
  it('is handed out in the morning by a parent, a chore each as far as they go', () => {
    const sim = quiet(at(MON, 7) - 1);
    const log = recorder(sim);
    log.run(2);
    expect(log.texts('rota')).toEqual(['Viktor handed out the chores: Viktor has the cooking and Hana the dishes.']);
    expect(sim.family.rota.map((chore) => [chore.id, chore.who, chore.state])).toEqual([
      ['cooking', VIKTOR, 'open'],
      ['dishes', HANA, 'open'],
    ]);
    // The dishes are for after dinner.
    expect(sim.family.rota[1]!.from).toBe(at(MON, 19.25));
    expect(sim.family.rota[1]!.until).toBe(at(MON, 21));
    expect(dueChore(sim, sim.characters[HANA]!)).toBeNull();
    // Once a day, and no more.
    log.run(2 * HOUR);
    expect(log.of('rota')).toHaveLength(1);
    // It is said, too.
    expect(sim.saidCount).toBeGreaterThan(0);
  });

  it('gives the next chore to whoever has done least for their age', () => {
    const sim = quiet(at(MON, 7) - 1);
    // The parents have had their turns this week.
    sim.family.choresGiven = { [VIKTOR]: 4, [HANA]: 4 };
    const log = recorder(sim);
    log.run(2);
    expect(log.texts('rota')).toEqual(['Viktor handed out the chores: Ema has the cooking and Tom the dishes.']);
    // What can be asked of a child is less than of a grown-up: the same number of chores is not the same share.
    sim.family.choresDone = { [VIKTOR]: 10, [HANA]: 10, [EMA]: 6, [TOM]: 3 };
    const shares = fairShares(sim);
    expect(shares[TOM]!.fair).toBeLessThan(shares[EMA]!.fair);
    expect(shares[EMA]!.fair).toBeLessThan(shares[VIKTOR]!.fair);
    expect(Math.round(shares.reduce((sum, s) => sum + s.fair, 0))).toBe(29);
  });

  it('gives whoever is in disgrace the first chore, and nobody a chore they are out for', () => {
    const sim = quiet(at(MON, 7) - 1);
    sim.characters[EMA]!.grounded = sim.tick + 2 * DAY;
    recorder(sim).run(2);
    expect(sim.family.rota[0]).toMatchObject({ id: 'cooking', who: EMA });
    // Thursday: Hana is at the hospital until nine. The cooking and the dishes go to the others.
    const thursday = quiet(at(THU, 7) - 1);
    thursday.family.choresGiven = { [VIKTOR]: 5, [EMA]: 5, [TOM]: 5 };
    recorder(thursday).run(2);
    expect(thursday.family.rota).toHaveLength(2);
    expect(thursday.family.rota.some((chore) => chore.who === HANA)).toBe(false);
    // Tom is too young for the stove.
    expect(thursday.family.rota[0]!.who).not.toBe(TOM);
  });

  it('has the laundry twice a week and the cleaning on Saturday', () => {
    const sim = quiet(at(SAT, 7) - 1);
    recorder(sim).run(2);
    expect(sim.family.rota.map((chore) => chore.id)).toEqual(['cooking', 'dishes', 'laundry', 'cleaning']);
    // Four chores, four people: nobody has two while somebody has none.
    expect(new Set(sim.family.rota.map((chore) => chore.who)).size).toBe(4);
    // Not the laundry for an eight-year-old.
    expect(sim.family.rota[2]!.who).not.toBe(TOM);
    const lines = lifeConditions(sim, sim.characters[sim.family.rota[3]!.who]!);
    expect(lines).toContain('🧹 Has the cleaning today by 13:00');
  });

  it('pulls whoever has a chore that is due, the grown-ups harder than the young, and harder once they have been told', () => {
    const sim = quiet(at(MON, 19.5));
    const viktor = sim.characters[VIKTOR]!;
    const tom = sim.characters[TOM]!;
    const ema = sim.characters[EMA]!;
    fate(sim, 0.5);
    const option = (c: Character, action: string): { score: number; why: string } | undefined => weigh(sim, c).find((o) => o.action === action);
    // Without a chore a child does not think of the dishwasher, and nobody of the laundry.
    expect(option(tom, 'run')).toBeUndefined();
    expect(option(ema, 'laundry')).toBeUndefined();
    together(viktor, tom);
    const mine = give(sim, 'dishes', TOM);
    const child = option(tom, 'run')!;
    expect(child.why).toBe('it is their turn');
    expect(dueChore(sim, tom)).toBe(mine);
    mine.who = VIKTOR;
    const adult = option(viktor, 'run')!;
    expect(adult.score).toBeGreaterThan(child.score + 5);
    expect(option(tom, 'run')).toBeUndefined();
    mine.who = TOM;
    mine.nags = 2;
    expect(option(tom, 'run')!.score).toBeCloseTo(child.score + 10, 5);
    expect(option(tom, 'run')!.why).toBe('was told to');
    // The later it gets, the harder it pulls.
    mine.nags = 0;
    mine.from = sim.tick - 80 * MINUTE;
    mine.until = sim.tick + 10 * MINUTE;
    expect(option(tom, 'run')!.score).toBeGreaterThan(child.score + 4);
    // The laundry is nobody's idea of fun, but it is Ema's turn.
    give(sim, 'laundry', EMA);
    expect(option(ema, 'laundry')!.why).toBe('it is their turn');
    // A broken machine is no chore.
    find(sim, 'washing_machine').broken = true;
    expect(option(ema, 'laundry')).toBeUndefined();
  });

  it('is settled by doing it, and counts for whoever did it', () => {
    const sim = quiet(at(MON, 19.5));
    const tom = sim.characters[TOM]!;
    const viktor = sim.characters[VIKTOR]!;
    const log = recorder(sim);
    const mine = give(sim, 'dishes', TOM);
    expect(startTask(sim, tom, find(sim, 'dishwasher'), sim.catalog.find('dishwasher', 'run')!, false, 'it is their turn')).toBe(true);
    log.until(() => log.of('chore').length > 0, HOUR, 'the dishes');
    expect(log.texts('chore')).toEqual(['Tom did the dishes.']);
    expect(mine).toMatchObject({ state: 'done', doneBy: TOM });
    expect(choresDone(sim, tom)).toBe(1);
    expect(lifeConditions(sim, tom)).toEqual(['✅ Did the dishes', '🧺 1 chore done this week']);
    // Somebody else's chore, done by whoever got to it first.
    const hers = give(sim, 'laundry', EMA);
    expect(startTask(sim, viktor, find(sim, 'washing_machine'), sim.catalog.find('washing_machine', 'laundry')!, false, 'felt like it')).toBe(true);
    log.until(() => log.of('chore').length > 1, HOUR, 'the laundry');
    expect(log.texts('chore')[1]).toBe("Viktor did the laundry, though it was Ema's turn.");
    expect(hers).toMatchObject({ state: 'done', doneBy: VIKTOR });
    expect(choresDone(sim, viktor)).toBe(1);
    expect(choresDone(sim, sim.characters[EMA]!)).toBe(0);
    expect(lifeConditions(sim, sim.characters[EMA]!)).toEqual(['🧹 Had the laundry; Viktor did it']);
  });

  it('takes more than one thing to have done the cleaning, while more needs it', () => {
    const sim = quiet(at(SAT, 10.5));
    const tom = sim.characters[TOM]!;
    const log = recorder(sim);
    for (const object of sim.world.objects) object.dirt = 0;
    const dirty = ['sink', 'toilet', 'stove', 'bathtub'].map((type) => find(sim, type));
    for (const object of dirty) object.dirt = 70;
    const mine = give(sim, 'cleaning', TOM, 150);
    for (let n = 0; n < 3; n++) {
      expect(mine.state).toBe('open');
      expect(startTask(sim, tom, dirty[n]!, CLEAN, false, 'it is their turn')).toBe(true);
      log.until(() => log.of('cleaned').length > n, HOUR, 'the cleaning');
    }
    expect(mine).toMatchObject({ state: 'done', doneBy: TOM, left: 0 });
    expect(log.texts('chore')).toEqual(['Tom did the cleaning.']);
    // One chore, however many things it took; and what is cleaned on no rota is nobody's chore.
    expect(choresDone(sim, tom)).toBe(1);
    expect(startTask(sim, tom, dirty[3]!, CLEAN, false, 'it is filthy')).toBe(true);
    log.until(() => log.of('cleaned').length > 3, HOUR, 'the bath');
    expect(choresDone(sim, tom)).toBe(1);
    // With only one thing in the house that needs it, one is enough.
    const other = quiet(at(SAT, 10.5));
    for (const object of other.world.objects) object.dirt = 0;
    find(other, 'sink').dirt = 70;
    const only = give(other, 'cleaning', TOM, 150);
    const second = recorder(other);
    expect(startTask(other, other.characters[TOM]!, find(other, 'sink'), CLEAN, false, 'it is their turn')).toBe(true);
    second.until(() => second.of('cleaned').length > 0, HOUR, 'the sink');
    expect(only.state).toBe('done');
  });

  it('has a parent tell a child who is idle about it: once to no end, twice and they go', () => {
    const sim = quiet(at(MON, 20));
    const tom = sim.characters[TOM]!;
    const hana = sim.characters[HANA]!;
    together(hana, tom);
    const log = recorder(sim);
    const mine = give(sim, 'dishes', TOM, 60, { from: sim.tick - 35 * MINUTE });
    // Tom is not one for lying today.
    fate(sim, 0.99);
    const stress = hana.stress;
    log.until(() => mine.nags === 1, 10 * MINUTE, 'the first telling');
    expect(tom.task).toBeNull();
    expect(log.of('chore-told')).toHaveLength(0);
    log.until(() => mine.nags === 2, 30 * MINUTE, 'the second telling');
    expect(log.texts('chore-told')).toEqual(['Hana told Tom to get on with the dishes.']);
    expect(tom.task).toMatchObject({ action: 'run', commanded: false });
    expect(hana.stress).toBeGreaterThan(stress);
    log.until(() => mine.state === 'done', HOUR, 'the dishes');
    expect(log.texts('chore')).toEqual(['Tom did the dishes.']);
    // Nobody is told who is at it already, or who has no chore, and grown-ups are not told at all.
    const other = quiet(at(MON, 20));
    together(other.characters[HANA]!, other.characters[VIKTOR]!);
    const his = give(other, 'dishes', VIKTOR, 60, { from: other.tick - 35 * MINUTE });
    recorder(other).run(20 * MINUTE);
    expect(his.nags).toBe(0);
  });

  it('lets a child say it is done when it is not: believed, or seen through', () => {
    const sim = quiet(at(MON, 20));
    const tom = sim.characters[TOM]!;
    const hana = sim.characters[HANA]!;
    together(hana, tom);
    const log = recorder(sim);
    const mine = give(sim, 'dishes', TOM, 60, { from: sim.tick - 35 * MINUTE });
    // A clever liar and a parent who is not looking.
    tom.attributes.intelligence = 10;
    hana.attributes.perception = 0;
    fate(sim, 0.04);
    log.until(() => mine.nags === 1, 10 * MINUTE, 'the telling');
    expect(log.texts('chore-claimed')).toEqual(['Tom told Hana that the dishes are done. Hana believed it.']);
    expect(mine.claimed).toBe(true);
    expect(lifeConditions(sim, tom)).toContain('🧼 Says the dishes are done');
    // Believed, he is left in peace: until the time is up, and the dishes are still there.
    const trust = hana.relations[TOM]!.trust;
    log.until(() => mine.state !== 'open', 70 * MINUTE, 'the time being up');
    expect(mine.nags).toBe(1);
    expect(log.texts('chore-skipped')).toEqual(['Tom left the dishes undone.']);
    expect(log.texts('lie')).toEqual(['Hana found out that Tom lied about the dishes.']);
    expect(hana.relations[TOM]!.trust).toBeLessThan(trust);

    // A sharp-eyed parent sees through it on the spot.
    const other = quiet(at(MON, 20));
    together(other.characters[HANA]!, other.characters[TOM]!);
    const second = recorder(other);
    const his = give(other, 'dishes', TOM, 60, { from: other.tick - 35 * MINUTE });
    fate(other, 0);
    second.until(() => his.nags === 1, 10 * MINUTE, 'the telling');
    expect(second.texts('lie')).toEqual(['Hana found out that Tom lied about the dishes.']);
    expect(his.claimed).toBe(false);
    expect(second.of('chore-claimed')).toHaveLength(0);
  });

  it('leaves a chore that was not done to a parent, who holds it against whoever left it', () => {
    const sim = quiet(at(MON, 21) - 1);
    const ema = sim.characters[EMA]!;
    const hana = sim.characters[HANA]!;
    const log = recorder(sim);
    const mine = give(sim, 'dishes', EMA, 0, { from: sim.tick - HOUR, until: sim.tick });
    const affinity = hana.relations[EMA]!.affinity;
    log.run(2);
    expect(mine.state).toBe('skipped');
    expect(log.texts('chore-skipped')).toEqual(['Ema left the dishes undone.']);
    expect(sim.family.choresSkipped[EMA]).toBe(1);
    expect(hana.relations[EMA]!.affinity).toBeLessThan(affinity - 1);
    expect(hana.recall.routine['skipped-chore:2']).toBe(1);
    expect(lifeConditions(sim, ema)).toContain('🧹 Left the dishes undone');
    // And somebody has to do it.
    const cover = sim.family.rota[1]!;
    expect(cover).toMatchObject({ id: 'dishes', who: HANA, cover: EMA, state: 'open' });
    expect(lifeConditions(sim, hana)).toContain('🧹 Doing the dishes for Ema');
    fate(sim, 0.5);
    expect(weigh(sim, hana).find((o) => o.action === 'run')!.why).toBe('somebody has to');
    expect(startTask(sim, hana, find(sim, 'dishwasher'), sim.catalog.find('dishwasher', 'run')!, false, 'somebody has to')).toBe(true);
    log.until(() => cover.state === 'done', HOUR, 'the dishes');
    expect(log.texts('chore')).toEqual(["Hana did the dishes, though it was Ema's turn."]);
    expect(choresDone(sim, hana)).toBe(1);
  });

  it('gives whoever is in the middle of it a little longer, and says so when it is done too late', () => {
    const sim = quiet(at(MON, 21) - 1);
    const tom = sim.characters[TOM]!;
    const log = recorder(sim);
    const mine = give(sim, 'dishes', TOM, 0, { from: sim.tick - HOUR, until: sim.tick });
    expect(startTask(sim, tom, find(sim, 'dishwasher'), sim.catalog.find('dishwasher', 'run')!, false, 'it is their turn')).toBe(true);
    log.run(2);
    expect(mine.state).toBe('open');
    expect(mine.until).toBeGreaterThan(sim.tick);
    log.until(() => mine.state === 'done', HOUR, 'the dishes');
    expect(log.texts('chore')).toEqual(['Tom did the dishes.']);
    expect(log.of('chore-skipped')).toHaveLength(0);
    // Left undone, and then done before a parent got to it: late is late, but it is said.
    const other = quiet(at(MON, 21) - 1);
    const ema = other.characters[EMA]!;
    const second = recorder(other);
    give(other, 'dishes', EMA, 0, { from: other.tick - HOUR, until: other.tick });
    second.run(2);
    const cover = other.family.rota[1]!;
    expect(cover.cover).toBe(EMA);
    expect(startTask(other, ema, find(other, 'dishwasher'), other.catalog.find('dishwasher', 'run')!, false, 'felt like it')).toBe(true);
    second.until(() => cover.state === 'done', HOUR, 'the dishes');
    expect(second.texts('chore')).toEqual(['Ema did the dishes after all.']);
    expect(other.family.choresSkipped[EMA]).toBe(1);
  });

  it('lets a chore go that could not be done: out, ill, or the machine broken', () => {
    for (const why of ['out', 'ill', 'broken'] as const) {
      const sim = quiet(at(MON, 21) - 1);
      const ema = sim.characters[EMA]!;
      const log = recorder(sim);
      const mine = give(sim, 'dishes', EMA, 0, { from: sim.tick - HOUR, until: sim.tick });
      if (why === 'out') gone(sim, ema);
      if (why === 'ill') ema.sick = { kind: 'cold', until: sim.tick + DAY } as NonNullable<Character['sick']>;
      if (why === 'broken') find(sim, 'dishwasher').broken = true;
      log.run(2);
      expect(mine.state, why).toBe('excused');
      expect(log.of('chore-skipped'), why).toHaveLength(0);
      expect(sim.family.rota, why).toHaveLength(1);
    }
  });

  it('puts whoever has the cooking at the stove, and counts the dinner for whoever cooked it', () => {
    const sim = quiet(at(MON, 18.5) - 50 * MINUTE - 1);
    const ema = sim.characters[EMA]!;
    const log = recorder(sim);
    give(sim, 'cooking', EMA, 0, { from: at(MON, 17.67), until: at(MON, 18.5) });
    expect(cookToday(sim)).toBe(EMA);
    log.run(2);
    expect(sim.family.ritual).toMatchObject({ id: 'dinner', cook: EMA });
    log.until(() => sim.family.ritual!.ready, 2 * HOUR, 'dinner');
    expect(log.texts('chore')).toEqual(['Ema did the cooking.']);
    expect(choresDone(sim, ema)).toBe(1);
    expect(sim.family.rota[0]).toMatchObject({ state: 'done', doneBy: EMA });

    // Whoever has it is out: the best cook who is in sees to it, and it is said whose turn it was.
    const other = quiet(at(MON, 18.5) - 50 * MINUTE - 1);
    const second = recorder(other);
    give(other, 'cooking', EMA, 0, { from: at(MON, 17.67), until: at(MON, 18.5) });
    gone(other, other.characters[EMA]!);
    second.run(2);
    expect(other.family.ritual!.cook).toBe(HANA);
    second.until(() => other.family.ritual!.ready, 2 * HOUR, 'dinner');
    expect(second.texts('chore')).toEqual(["Hana did the cooking, though it was Ema's turn."]);
    // Sunday breakfast is not the dinner the rota means.
    const sunday = quiet(at(SUN, 8.5));
    give(sunday, 'cooking', EMA, 0, { from: at(SUN, 17.67), until: at(SUN, 18.5) });
    expect(cookToday(sunday)).toBeNull();
  });

  it('does not give up on the cooking while dinner may still come', () => {
    const sim = quiet(at(MON, 18.5));
    const log = recorder(sim);
    const mine = give(sim, 'cooking', EMA, 0, { from: at(MON, 17.67), until: at(MON, 18.5) });
    log.run(15 * MINUTE);
    expect(mine.state).toBe('open');
    // Dinner at a quarter to seven, cooked by somebody else.
    cooked(sim, sim.characters[HANA]!);
    log.run(1);
    expect(mine).toMatchObject({ state: 'done', doneBy: HANA });
    expect(log.texts('chore')).toEqual(["Hana did the cooking, though it was Ema's turn."]);
    // No dinner at all: an hour on, it is let go.
    const other = quiet(at(MON, 18.5));
    const none = give(other, 'cooking', EMA, 0, { from: at(MON, 17.67), until: at(MON, 18.5) });
    recorder(other).run(HOUR + 2 * MINUTE);
    expect(none.state).toBe('excused');
  });

  it('does not send a child to bed who still has the dishes to do, and does not tell them both in one breath', () => {
    const bedtimes = (withChore: boolean): { log: ReturnType<typeof recorder>; mine: Chore | null; sim: Sim } => {
      const sim = quiet(at(MON, 20.75) - 1);
      together(sim.characters[HANA]!, sim.characters[TOM]!);
      const log = recorder(sim);
      const mine = withChore ? give(sim, 'dishes', TOM, 45, { from: sim.tick - 40 * MINUTE }) : null;
      fate(sim, 0.99);
      return { log, mine, sim };
    };
    // Past his bedtime with nothing to do: off to bed.
    const plain = bedtimes(false);
    plain.log.run(11 * MINUTE);
    expect(plain.log.of('bedtime').length).toBeGreaterThan(0);
    // With the dishes still his: told about those, and bed can wait.
    const { log, mine, sim } = bedtimes(true);
    log.until(() => mine!.state === 'done', HOUR, 'the dishes');
    expect(log.of('bedtime')).toHaveLength(0);
    expect(log.texts('chore-told')).toEqual(['Hana told Tom to get on with the dishes.']);
    expect(log.of('chore-skipped')).toHaveLength(0);
    // "Do the dishes" and "off to bed" are not said in one breath.
    expect(sim.said.some((said) => said.thoughts[0]!.kind === 'chore')).toBe(true);
    expect(sim.said.some((said) => said.thoughts[0]!.kind === 'bed')).toBe(false);
  });

  it('holds a chore against whoever went out and left it, once they are back, and the lie against whoever told it', () => {
    const sim = quiet(at(FRI, 21) - 1);
    const hana = sim.characters[HANA]!;
    const log = recorder(sim);
    outNow(sim, FRI, 22.5, at(FRI, 22));
    const mine = give(sim, 'dishes', EMA, 0, { from: sim.tick - HOUR, until: sim.tick, by: VIKTOR, claimed: true, claimedTo: HANA });
    const trust = hana.relations[EMA]!.trust;
    log.run(30 * MINUTE);
    // Out is no excuse, but nothing is done about it behind her back.
    expect(mine.state).toBe('open');
    expect(log.of('chore-skipped')).toHaveLength(0);
    sim.tick = at(FRI, 22) - 1;
    log.run(MINUTE + 1);
    expect(mine.state).toBe('skipped');
    expect(log.texts('chore-skipped')).toEqual(['Ema left the dishes undone.']);
    // It was Hana she told, not Viktor who handed it out.
    expect(log.texts('lie')).toEqual(['Hana found out that Ema lied about the dishes.']);
    expect(hana.relations[EMA]!.trust).toBeLessThan(trust);
    // At work is another matter.
    const other = quiet(at(FRI, 21) - 1);
    gone(other, other.characters[EMA]!);
    const his = give(other, 'dishes', EMA, 0, { from: other.tick - HOUR, until: other.tick });
    recorder(other).run(2);
    expect(his.state).toBe('excused');
  });

  it('docks the pocket money of whoever left two chores undone', () => {
    const sim = quiet(at(SAT, 9) - 1);
    sim.family.choresSkipped = { [TOM]: 2, [EMA]: 1 };
    const log = recorder(sim);
    log.run(2);
    expect(log.texts('pocket-money')).toEqual(['Ema got her pocket money: 10.', 'No pocket money for Tom this week: the chores were left undone.']);
  });

  it('reckons up on Sunday night: whoever did far more than their share minds, and the week starts afresh on Monday', () => {
    const sim = quiet(at(SUN, 21.5) - 1);
    const hana = sim.characters[HANA]!;
    sim.family.choresDone = { [VIKTOR]: 1, [HANA]: 10, [EMA]: 4, [TOM]: 2 };
    const log = recorder(sim);
    const affinity = hana.relations[VIKTOR]!.affinity;
    log.run(2);
    expect(log.texts('unfair')).toEqual(["Hana did 10 of the week's 17 chores, and Viktor 1. Hana minds."]);
    expect(log.of('unfair')[0]).toMatchObject({ character: HANA });
    expect(hana.moodlets.some((m) => m.id === 'unfair')).toBe(true);
    expect(hana.relations[VIKTOR]!.affinity).toBeLessThan(affinity);
    expect(hana.recall.memories.some((m) => m.what === 'unfair' && m.actor === VIKTOR)).toBe(true);
    // An even week is nobody's grievance.
    const even = quiet(at(SUN, 21.5) - 1);
    even.family.choresDone = { [VIKTOR]: 5, [HANA]: 7, [EMA]: 3, [TOM]: 2 };
    const second = recorder(even);
    second.run(2);
    expect(second.of('unfair')).toHaveLength(0);
    // Nothing is held against whoever is out at that hour: not there to hear it.
    const away = quiet(at(SUN, 21.5) - 1);
    away.family.choresDone = { [VIKTOR]: 1, [HANA]: 10, [EMA]: 4, [TOM]: 2 };
    gone(away, away.characters[VIKTOR]!);
    const third = recorder(away);
    third.run(2);
    expect(third.of('unfair')).toHaveLength(0);
    // Monday morning: a clean slate.
    even.tick = at(SUN, 30) - 1;
    even.family.choresSkipped = { [TOM]: 2 };
    even.family.choresGiven = { [TOM]: 2 };
    second.run(2);
    expect(even.family.choresDone).toEqual({});
    expect(even.family.choresSkipped).toEqual({});
    expect(even.family.choresGiven).toEqual({});
  });

  it('is not there without the data: no rota, no evenings out', () => {
    const sim = plainLife();
    sim.tick = at(FRI, 7) - 1;
    const log = recorder(sim);
    log.run(2);
    expect(sim.family.rota).toEqual([]);
    sim.tick = at(FRI, 17) - 1;
    fate(sim, 0);
    log.run(2);
    expect(sim.characters[EMA]!.evening).toBeNull();
    expect(log.of('rota')).toHaveLength(0);
    expect(choresOf(sim, sim.characters[EMA]!)).toEqual([]);
  });
});

describe("the teenager's curfew (design 10)", () => {
  it('has Ema want out some evenings, mostly at the weekend, and never Tom', () => {
    const sim = quiet(at(FRI, 17) - 1);
    fate(sim, 0.8);
    recorder(sim).run(2);
    const ema = sim.characters[EMA]!;
    // She knows by five, and asks once dinner is over.
    expect(ema.evening).toMatchObject({ state: 'wants', curfew: at(FRI, 22.5), next: at(FRI, 19.25), sneaked: false });
    expect(sim.characters[TOM]!.evening).toBeNull();
    expect(sim.characters[HANA]!.evening).toBeNull();
    expect(eveningText(sim, ema)).toBe('wants to go out tonight');
    expect(lifeConditions(sim, ema)).toContain('🌆 Wants to go out tonight');
    // The same roll on a Monday keeps her in; and nobody goes out ill.
    const monday = quiet(at(MON, 17) - 1);
    fate(monday, 0.8);
    recorder(monday).run(2);
    expect(monday.characters[EMA]!.evening).toBeNull();
    const ill = quiet(at(FRI, 17) - 1);
    ill.characters[EMA]!.sick = { kind: 'cold', until: ill.tick + DAY } as NonNullable<Character['sick']>;
    fate(ill, 0);
    recorder(ill).run(2);
    expect(ill.characters[EMA]!.evening).toBeNull();
  });

  it('has her ask a parent, who lets her go and says by when', () => {
    const sim = quiet(at(FRI, 19.5));
    const ema = sim.characters[EMA]!;
    const viktor = sim.characters[VIKTOR]!;
    together(viktor, ema);
    place(sim.characters[HANA]!, 1, 6, 5);
    const log = recorder(sim);
    const evening = wanting(sim, FRI, 22.5);
    // No pushing her luck tonight, and no hurry to be back.
    fate(sim, 0.99);
    log.until(() => log.of('evening').length > 0, 10 * MINUTE, 'leave');
    expect(log.texts('evening')).toEqual(['Viktor let Ema go out, to be home by 22:30.']);
    expect(evening).toMatchObject({ state: 'allowed', by: VIKTOR });
    expect(eveningText(sim, ema)).toBe('may go out, home by 22:30');
    log.until(() => ema.away !== null, HOUR, 'leaving');
    expect(log.texts('left')).toEqual(['Ema left for town.']);
    expect(ema.away).toMatchObject({ kind: 'out', place: 'town' });
    expect(evening.state === 'allowed' || evening.state === 'out').toBe(true);
    log.run(MINUTE);
    expect(evening.state).toBe('out');
    expect(awayText(ema)).toBe('out in town, due home by 22:30');
    // With the dice against her she will be late.
    expect(ema.away!.until).toBeGreaterThan(evening.curfew);
  });

  it('has a parent say no, or not yet, and why', () => {
    const asking = (day: number, hour: number, setUp: (sim: Sim) => void): { sim: Sim; log: ReturnType<typeof recorder>; evening: Evening } => {
      const sim = quiet(at(day, hour));
      together(sim.characters[VIKTOR]!, sim.characters[EMA]!);
      place(sim.characters[HANA]!, 1, 6, 5);
      const log = recorder(sim);
      const evening = wanting(sim, day, day === FRI || day === SAT ? 22.5 : 21);
      setUp(sim);
      fate(sim, 0.99);
      log.run(3 * MINUTE);
      return { sim, log, evening };
    };
    // Grounded.
    const grounded = asking(FRI, 19.5, (sim) => (sim.characters[EMA]!.grounded = sim.tick + 2 * DAY));
    expect(grounded.log.texts('curfew')).toEqual(['Viktor would not let Ema go out: Ema is grounded.']);
    expect(grounded.sim.characters[EMA]!.evening).toBeNull();
    expect(grounded.sim.characters[EMA]!.moodlets.some((m) => m.id === 'kept-in')).toBe(true);
    expect(lifeConditions(grounded.sim, grounded.sim.characters[EMA]!)).toContain('🚪 Grounded until Sunday');
    // Not trusted to come back.
    const distrust = asking(FRI, 19.5, (sim) => (sim.characters[VIKTOR]!.relations[EMA]!.trust = 20));
    expect(distrust.log.texts('curfew')).toEqual(['Viktor would not let Ema go out: Viktor does not trust her to come back on time.']);
    // A chore she left undone today.
    const skipped = asking(FRI, 19.5, (sim) => give(sim, 'dishes', EMA, 60, { state: 'skipped' }));
    expect(skipped.log.texts('curfew')).toEqual(['Viktor would not let Ema go out: Ema left her chore undone.']);
    // The dishes first: she can ask again.
    const chore = asking(FRI, 19.5, (sim) => give(sim, 'dishes', EMA, 60));
    expect(chore.log.texts('evening')).toEqual(['Viktor told Ema: her chore comes first.']);
    expect(chore.evening.state).toBe('wants');
    expect(chore.log.of('curfew')).toHaveLength(0);
    chore.sim.family.rota[0]!.state = 'done';
    chore.log.until(() => chore.evening.state !== 'wants', 30 * MINUTE, 'asking again');
    expect(chore.log.texts('evening')[1]).toBe('Viktor let Ema go out, to be home by 22:30.');
    // Homework, on a school night.
    const homework = asking(MON, 19.5, (sim) => (sim.characters[EMA]!.homework = 'due'));
    expect(homework.log.texts('evening')).toEqual(['Viktor told Ema: the homework comes first.']);
    const friday = asking(FRI, 19.5, (sim) => (sim.characters[EMA]!.homework = 'due'));
    expect(friday.log.texts('evening')).toEqual(['Viktor let Ema go out, to be home by 22:30.']);
    // Film night comes first.
    const film = asking(SAT, 19.5, () => {});
    expect(film.log.texts('evening')).toEqual(['Viktor told Ema: film night comes first.']);
    expect(film.evening.next).toBe(at(SAT, 21.25));
  });

  it('does not have her drop her homework or chase a parent round the house to ask', () => {
    const sim = quiet(at(FRI, 19.5));
    const ema = sim.characters[EMA]!;
    const viktor = sim.characters[VIKTOR]!;
    place(viktor, -1, 8, 9);
    place(sim.characters[HANA]!, 1, 6, 5);
    const log = recorder(sim);
    const evening = wanting(sim, FRI, 22.5);
    const desk = sim.world.objects.find((o) => o.type.id === 'computer_desk' && sim.world.roomOf(o)?.owners.includes('Ema'))!;
    fate(sim, 0.99);
    // In the middle of her homework she stays at it.
    ema.homework = 'due';
    expect(startTask(sim, ema, desk, sim.catalog.find('computer_desk', 'homework')!, false, 'homework is due')).toBe(true);
    log.run(12 * MINUTE);
    expect(ema.task).toMatchObject({ action: 'homework' });
    expect(evening.sought).toBe(0);
    // Something she can put down, she does, and goes to find him: once, not every minute.
    endTask(sim, ema, false);
    expect(startTask(sim, ema, desk, sim.catalog.find('computer_desk', 'play')!, false, 'felt like it')).toBe(true);
    log.until(() => evening.sought > 0, 3 * MINUTE, 'setting out');
    const sought = evening.sought;
    expect(ema.task).toBeNull();
    expect(ema.route.length).toBeGreaterThan(0);
    log.until(() => log.of('evening').length > 0, 20 * MINUTE, 'asking');
    expect(evening.sought).toBe(sought);
    expect(log.texts('evening')).toEqual(['Viktor let Ema go out, to be home by 22:30.']);
  });

  it('has her told once what comes first, and ask again only when it is done', () => {
    const sim = quiet(at(MON, 19.5));
    const ema = sim.characters[EMA]!;
    together(sim.characters[VIKTOR]!, ema);
    place(sim.characters[HANA]!, 1, 6, 5);
    const log = recorder(sim);
    const evening = wanting(sim, MON, 21);
    ema.homework = 'due';
    fate(sim, 0.99);
    log.run(25 * MINUTE);
    expect(log.texts('evening')).toEqual(['Viktor told Ema: the homework comes first.']);
    const asked = (): number => sim.said.filter((said) => said.speaker === EMA && said.thoughts[0]!.kind === 'out').length;
    expect(asked()).toBe(1);
    expect(evening.state).toBe('wants');
    // The homework done, she is back at once.
    ema.homework = 'done';
    log.run(2 * MINUTE);
    expect(asked()).toBe(2);
    expect(log.texts('evening')[1]).toBe('Viktor let Ema go out, to be home by 21:00.');
  });

  it('gives a grounded girl no leave just because nobody is in to say no', () => {
    const home = (roll: number): Sim => {
      const sim = quiet(at(FRI, 19.5));
      gone(sim, sim.characters[VIKTOR]!);
      gone(sim, sim.characters[HANA]!);
      sim.characters[EMA]!.grounded = sim.tick + 2 * DAY;
      wanting(sim, FRI, 22.5);
      fate(sim, roll);
      const log = recorder(sim);
      log.run(3 * MINUTE);
      expect(log.of('evening')).toHaveLength(0);
      expect(sim.characters[EMA]!.outing).toBeNull();
      return sim;
    };
    // She stays in.
    expect(home(0.99).characters[EMA]!.evening).toBeNull();
    // Or she does not, and then it is not by the door.
    expect(home(0).characters[EMA]!.evening).toMatchObject({ state: 'refused', sneaked: true });
  });

  it('lets her go without asking when there is nobody to ask, and lets the evening go when it is too late', () => {
    const sim = quiet(at(FRI, 19.5));
    gone(sim, sim.characters[VIKTOR]!);
    gone(sim, sim.characters[HANA]!);
    const log = recorder(sim);
    wanting(sim, FRI, 22.5);
    fate(sim, 0.99);
    log.run(2 * MINUTE);
    expect(log.texts('evening')).toEqual(['Ema is going out: there was nobody to ask.']);
    // An hour before the curfew it is not worth it any more.
    const late = quiet(at(FRI, 21.5) + MINUTE);
    wanting(late, FRI, 22.5);
    recorder(late).run(2 * MINUTE);
    expect(late.characters[EMA]!.evening).toBeNull();
  });

  it('lets her talk a parent who trusts her into an hour more', () => {
    const sim = quiet(at(FRI, 19.5));
    const viktor = sim.characters[VIKTOR]!;
    together(viktor, sim.characters[EMA]!);
    place(sim.characters[HANA]!, 1, 6, 5);
    const log = recorder(sim);
    const evening = wanting(sim, FRI, 22.5);
    fate(sim, 0);
    log.until(() => log.of('evening').length > 1, 15 * MINUTE, 'an hour more');
    expect(log.texts('evening')).toEqual(['Viktor let Ema go out, to be home by 22:30.', 'Ema talked Viktor into an hour more: home by 23:30.']);
    expect(evening.curfew).toBe(at(FRI, 23.5));
    // Not a parent who does not trust her that far.
    const other = quiet(at(FRI, 19.5));
    together(other.characters[VIKTOR]!, other.characters[EMA]!);
    place(other.characters[HANA]!, 1, 6, 5);
    other.characters[VIKTOR]!.relations[EMA]!.trust = 40;
    const second = recorder(other);
    const hers = wanting(other, FRI, 22.5);
    fate(other, 0);
    second.until(() => other.characters[EMA]!.outing !== null, 15 * MINUTE, 'setting out');
    expect(hers.curfew).toBe(at(FRI, 22.5));
    expect(second.of('evening')).toHaveLength(1);
  });

  it('notices when she is home on time', () => {
    const sim = quiet(at(FRI, 22));
    const ema = sim.characters[EMA]!;
    const viktor = sim.characters[VIKTOR]!;
    const log = recorder(sim);
    outNow(sim, FRI, 22.5, sim.tick + 20 * MINUTE);
    const trust = viktor.relations[EMA]!.trust;
    log.until(() => ema.away === null, HOUR, 'coming home');
    expect(log.texts('came-home')).toEqual(['Ema came home from town.']);
    expect(ema.moodlets.some((m) => m.id === 'night-out')).toBe(true);
    log.run(2 * MINUTE);
    expect(log.texts('evening')).toEqual(['Ema was home on time.']);
    expect(viktor.relations[EMA]!.trust).toBe(trust + 1);
    expect(ema.evening).toBeNull();
    expect(log.of('curfew')).toHaveLength(0);
  });

  /** Ema is out and overdue; Viktor sits up for her; she comes in so many minutes late. */
  function overdue(late: number, setUp: (sim: Sim) => void = () => {}): { sim: Sim; log: ReturnType<typeof recorder> } {
    const sim = quiet(at(FRI, 22.5) + 5 * MINUTE);
    const viktor = sim.characters[VIKTOR]!;
    place(viktor, 0, 10, 10);
    const log = recorder(sim);
    outNow(sim, FRI, 22.5, at(FRI, 22.5) + late * MINUTE);
    setUp(sim);
    log.until(() => viktor.waitingUp === EMA, 10 * MINUTE, 'waiting up');
    log.until(() => sim.characters[EMA]!.away === null, 2 * HOUR, 'coming home');
    return { sim, log };
  }

  it('has a parent wait up for her when she is late, and not go to bed', () => {
    const sim = quiet(at(FRI, 22.5) + 5 * MINUTE);
    const viktor = sim.characters[VIKTOR]!;
    const hana = sim.characters[HANA]!;
    const log = recorder(sim);
    const evening = outNow(sim, FRI, 22.5, at(FRI, 27));
    viktor.needs.energy = 15;
    hana.needs.energy = 15;
    fate(sim, 0.5);
    expect(weigh(sim, viktor).some((o) => o.action === 'sleep')).toBe(true);
    log.run(5 * MINUTE + 1);
    expect(log.texts('curfew')).toEqual(['Viktor is waiting up for Ema, who was to be home by 22:30.']);
    expect(viktor.waitingUp).toBe(EMA);
    expect(evening.knownTo).toBe(VIKTOR);
    expect(eveningText(sim, viktor)).toBe('waiting up for Ema');
    expect(weigh(sim, viktor).some((o) => o.action === 'sleep')).toBe(false);
    // One of them is enough.
    expect(hana.waitingUp).toBeNull();
    expect(weigh(sim, hana).some((o) => o.action === 'sleep')).toBe(true);
    // Nobody sits up all night.
    sim.tick = evening.knownAt + 3 * HOUR;
    log.run(2 * MINUTE);
    expect(log.texts('curfew')[1]).toBe('Viktor gave up waiting for Ema and went to bed.');
    expect(viktor.waitingUp).toBeNull();
    // It is not forgotten, though.
    expect(evening.knownTo).toBe(VIKTOR);
  });

  it('turns a parent back who was on the way to bed, and lets one who nods off sleep', () => {
    const sim = quiet(at(FRI, 22.5) + 5 * MINUTE);
    const viktor = sim.characters[VIKTOR]!;
    gone(sim, sim.characters[HANA]!);
    const log = recorder(sim);
    const evening = outNow(sim, FRI, 22.5, at(FRI, 27));
    place(viktor, 0, 10, 10);
    const bed = sim.world.objects[viktor.bed!]!;
    expect(startTask(sim, viktor, bed, sim.catalog.find(bed.type.id, 'sleep')!, false, 'bedtime')).toBe(true);
    log.run(5 * MINUTE + 1);
    expect(viktor.waitingUp).toBe(EMA);
    expect(viktor.task).toBeNull();
    // Told to go to bed all the same, he sleeps; it waits for the morning.
    viktor.needs.energy = 20;
    sim.enqueue({ type: 'do', character: VIKTOR, object: viktor.bed!, action: 'sleep' });
    log.until(() => viktor.pose.asleep, HOUR, 'falling asleep');
    log.run(MINUTE);
    expect(log.texts('curfew')).toEqual(['Viktor is waiting up for Ema, who was to be home by 22:30.', 'Viktor fell asleep waiting up for Ema.']);
    expect(viktor.waitingUp).toBeNull();
    expect(evening.knownTo).toBe(VIKTOR);
  });

  it('lets her off with a telling-off the first time, if she owns up and it was not much', () => {
    const { sim, log } = overdue(20, (s) => fate(s, 0.99));
    const ema = sim.characters[EMA]!;
    const viktor = sim.characters[VIKTOR]!;
    expect(log.texts('came-home')).toEqual(['Ema came home from town, 20 minutes late.']);
    const trust = viktor.relations[EMA]!.trust;
    log.until(() => ema.evening === null, 30 * MINUTE, 'having it out');
    expect(log.texts('curfew').slice(1)).toEqual(['Ema came home 20 minutes late. Viktor told her off, and that was that.']);
    expect(log.of('grounded')).toHaveLength(0);
    expect(ema.grounded).toBe(0);
    expect(ema.lateWarned).toBeGreaterThan(0);
    expect(viktor.relations[EMA]!.trust).toBe(trust - 3);
    expect(viktor.waitingUp).toBeNull();

    // The second time in a week there is no letting off.
    const again = overdue(20, (s) => {
      fate(s, 0.99);
      s.characters[EMA]!.lateWarned = s.tick - 2 * DAY;
    });
    again.log.until(() => again.sim.characters[EMA]!.evening === null, 30 * MINUTE, 'having it out');
    expect(again.log.texts('grounded')).toEqual(['Viktor grounded Ema for 3 days.']);
  });

  it('grounds her for coming home very late', () => {
    const { sim, log } = overdue(50, (s) => fate(s, 0.99));
    const ema = sim.characters[EMA]!;
    const viktor = sim.characters[VIKTOR]!;
    const trust = viktor.relations[EMA]!.trust;
    const affinity = ema.relations[VIKTOR]!.affinity;
    log.until(() => ema.evening === null, 30 * MINUTE, 'having it out');
    expect(log.texts('curfew').slice(1)).toEqual(['Ema came home 50 minutes late and owned up to Viktor.']);
    expect(log.texts('grounded')).toEqual(['Viktor grounded Ema for 3 days.']);
    expect(ema.grounded).toBe(log.of('grounded')[0]!.tick + 3 * DAY);
    expect(ema.moodlets.some((m) => m.id === 'grounded')).toBe(true);
    expect(viktor.relations[EMA]!.trust).toBe(trust - 6);
    expect(ema.relations[VIKTOR]!.affinity).toBe(affinity - 4);
    expect(ema.recall.routine['grounded:0']).toBe(1);
    expect(lifeConditions(sim, ema)).toContain('🚪 Grounded until Monday');
  });

  it('lets her tell a story about the bus: believed, or not', () => {
    const believed = overdue(50, (s) => {
      // A clever liar and a parent who is not looking.
      s.characters[EMA]!.attributes.intelligence = 10;
      s.characters[VIKTOR]!.attributes.perception = 0;
      fate(s, 0.04);
    });
    believed.log.until(() => believed.sim.characters[EMA]!.evening === null, 30 * MINUTE, 'having it out');
    expect(believed.log.texts('curfew').slice(1)).toEqual(['Ema came home 50 minutes late and told Viktor the bus was late. Viktor believed it.']);
    expect(believed.sim.characters[EMA]!.grounded).toBe(0);
    expect(believed.log.of('lie')).toHaveLength(0);

    const caught = overdue(50, (s) => fate(s, 0));
    const trust = caught.sim.characters[VIKTOR]!.relations[EMA]!.trust;
    caught.log.until(() => caught.sim.characters[EMA]!.evening === null, 30 * MINUTE, 'having it out');
    expect(caught.log.texts('lie')).toEqual(['Viktor found out that Ema lied about where she was.']);
    expect(caught.log.texts('grounded')).toEqual(['Viktor grounded Ema for 4 days.']);
    expect(caught.sim.characters[VIKTOR]!.relations[EMA]!.trust).toBeLessThan(trust - 6);
  });

  it('lets her get away with it when nobody is up to see her come in', () => {
    const sim = quiet(at(FRI, 22.5) + 5 * MINUTE);
    const ema = sim.characters[EMA]!;
    gone(sim, sim.characters[VIKTOR]!);
    gone(sim, sim.characters[HANA]!);
    const log = recorder(sim);
    outNow(sim, FRI, 22.5, at(FRI, 23.25));
    log.until(() => ema.away === null, 2 * HOUR, 'coming home');
    log.until(() => ema.evening === null, 15 * MINUTE, 'the end of it');
    expect(log.texts('got-away')).toEqual(['Ema came home 45 minutes late. Nobody noticed.']);
    expect(log.of('curfew')).toHaveLength(0);
    expect(ema.grounded).toBe(0);
  });

  it('has her climb out of her room when she was told no and will not take it', () => {
    const sim = quiet(at(SAT, 21));
    const ema = sim.characters[EMA]!;
    const tom = sim.characters[TOM]!;
    const log = recorder(sim);
    const evening = wanting(sim, SAT, 22.5, { state: 'refused', sneaked: true });
    expect(eveningText(sim, ema)).toBe('not allowed out, and not taking it');
    // Not from the living room: up to her room first. And not with her brother in there, looking on.
    place(ema, 0, 10, 10);
    place(tom, 1, 13, 4);
    fate(sim, 0.99);
    log.run(2 * MINUTE);
    expect(ema.away).toBeNull();
    expect(ema.route.length).toBeGreaterThan(0);
    log.until(() => sim.world.roomAtTile(ema.level, Math.floor(ema.x), Math.floor(ema.y))?.owners.includes('Ema') === true && ema.route.length === 0, HOUR, 'her room');
    log.run(6 * MINUTE);
    expect(ema.away).toBeNull();
    place(tom, 1, 12, 11);
    log.until(() => ema.away !== null, 10 * MINUTE, 'climbing out');
    expect(log.texts('slipped-out')).toEqual(['Ema waited until the house was quiet and climbed out of her room.']);
    expect(ema.away).toMatchObject({ kind: 'out', sneaked: true });
    expect(evening.state).toBe('out');
    expect(awayText(ema)).toBe('out without leave');
    expect(log.of('left')).toHaveLength(0);
    // Back the way she went, to her own room; and if nobody looked in, nobody knows.
    log.until(() => ema.away === null, 5 * HOUR, 'climbing back in');
    expect(log.texts('came-home')).toEqual(['Ema climbed back into her room.']);
    expect(sim.world.roomAtTile(ema.level, Math.floor(ema.x), Math.floor(ema.y))?.owners).toEqual(['Ema']);
    log.until(() => ema.evening === null, 15 * MINUTE, 'the end of it');
    expect(log.texts('got-away')).toEqual(['Ema was out all evening without leave. Nobody noticed.']);
    expect(ema.grounded).toBe(0);
  });

  it('gets her caught on the way out if she is clumsy and a parent hears it', () => {
    const sim = quiet(at(SAT, 21));
    const ema = sim.characters[EMA]!;
    const log = recorder(sim);
    wanting(sim, SAT, 22.5, { state: 'refused', sneaked: true });
    fate(sim, 0);
    log.until(() => ema.evening === null, 5 * MINUTE, 'the noise');
    expect(log.texts('curfew')).toEqual(['Viktor heard a noise and caught Ema climbing out of her room.']);
    expect(log.texts('grounded')).toEqual(['Viktor grounded Ema for 4 days.']);
    expect(ema.away).toBeNull();
    expect(ema.grounded).toBe(log.of('grounded')[0]!.tick + 4 * DAY);
  });

  it('has a parent find the bed empty, sit up, and have it out with her whatever she says', () => {
    for (const honest of [true, false]) {
      const sim = quiet(at(SAT, 22));
      const ema = sim.characters[EMA]!;
      const viktor = sim.characters[VIKTOR]!;
      gone(sim, sim.characters[HANA]!);
      const log = recorder(sim);
      const evening = outNow(sim, SAT, 22, sim.tick + 40 * MINUTE, { sneaked: true, by: null });
      // A parent looks in.
      fate(sim, 0);
      log.run(5 * MINUTE);
      expect(log.texts('curfew')).toEqual(['Viktor looked in on Ema and found the bed empty.']);
      expect(viktor.waitingUp).toBe(EMA);
      expect(evening.knownTo).toBe(VIKTOR);
      fate(sim, honest ? 0.99 : 0);
      log.until(() => ema.away === null, HOUR, 'climbing back in');
      log.until(() => ema.evening === null, HOUR, 'having it out');
      if (honest) {
        expect(log.texts('curfew')[1]).toBe('Ema was out without leave and owned up to Viktor.');
        expect(log.texts('grounded')).toEqual(['Viktor grounded Ema for 5 days.']);
      } else {
        // "I was in my room all night" does not explain an empty bed.
        expect(log.texts('lie')).toEqual(['Viktor found out that Ema lied about where she was.']);
        expect(log.texts('grounded')).toEqual(['Viktor grounded Ema for 6 days.']);
      }
      expect(viktor.waitingUp).toBeNull();
      expect(ema.grounded).toBeGreaterThan(sim.tick);
    }
  });

  it('counts the hours of sitting up from when the bed was found empty, and keeps no evening out that is not one', () => {
    const sim = quiet(at(SAT, 24));
    const ema = sim.characters[EMA]!;
    const viktor = sim.characters[VIKTOR]!;
    gone(sim, sim.characters[HANA]!);
    const log = recorder(sim);
    // Out since nine; it is midnight.
    outNow(sim, SAT, 21, at(SAT, 25), { sneaked: true, by: null });
    fate(sim, 0);
    log.run(5 * MINUTE);
    expect(log.texts('curfew')).toEqual(['Viktor looked in on Ema and found the bed empty.']);
    log.run(10 * MINUTE);
    expect(viktor.waitingUp).toBe(EMA);
    // Marked as out while standing in the kitchen: dropped, and nobody waits.
    ema.away = null;
    place(ema, 0, 5, 5);
    log.run(MINUTE);
    expect(ema.evening).toBeNull();
    expect(viktor.waitingUp).toBeNull();
  });

  it('gives the evening up when there is no way out of the house', () => {
    const sim = quiet(at(FRI, 20));
    const ema = sim.characters[EMA]!;
    wanting(sim, FRI, 22.5, { state: 'allowed', by: VIKTOR, pushed: true });
    ema.outing = { kind: 'out', place: 'town', back: at(FRI, 22.25), leaveBy: sim.tick - 1, retry: 0 };
    recorder(sim).run(2);
    expect(ema.outing).toBeNull();
    expect(ema.evening).toBeNull();
  });

  it('forgets by the next evening what was not had out', () => {
    const sim = quiet(at(SAT, 17) - 1);
    const ema = sim.characters[EMA]!;
    wanting(sim, FRI, 22.5, { state: 'home', knownTo: VIKTOR, late: 50, back: at(FRI, 23.3) });
    sim.characters[VIKTOR]!.waitingUp = EMA;
    fate(sim, 0.99);
    recorder(sim).run(2);
    expect(ema.evening).toBeNull();
    expect(sim.characters[VIKTOR]!.waitingUp).toBeNull();
  });

  it('has an icon in the Chronicle for everything that is worth remembering', () => {
    for (const kind of ['chore-claimed', 'chore-skipped', 'unfair', 'curfew', 'slipped-out', 'got-away', 'grounded'] as const) {
      expect(NOTABLE.has(kind), kind).toBe(true);
      expect(CHRONICLE_ICONS[kind], kind).toBeTruthy();
    }
    // The everyday is not: who has the dishes, who did them, who asked to go out.
    for (const kind of ['rota', 'chore', 'chore-told', 'evening'] as const) expect(NOTABLE.has(kind), kind).toBe(false);
  });
});

describe('chores and evenings in a saved game', () => {
  it('goes on from a save in the middle of an evening out exactly as it would have', () => {
    const sim = fullSim(3);
    const log = recorder(sim);
    log.run(at(MON, 19.5));
    const ema = sim.characters[EMA]!;
    ema.homework = 'done';
    wanting(sim, MON, 21);
    log.until(() => ema.away?.kind === 'out', HOUR, 'going out');
    // She will be late, and somebody will sit up.
    ema.away!.until = ema.evening!.curfew + 45 * MINUTE;
    log.until(() => sim.characters.some((c) => c.waitingUp === EMA), 3 * HOUR, 'waiting up');
    expect(sim.family.rota.length).toBeGreaterThan(0);
    const text = sim.save();
    const other = fullSim(3);
    other.load(text);
    expect(other.family.rota).toEqual(sim.family.rota);
    expect(other.characters[EMA]!.evening).toEqual(ema.evening);
    expect(other.characters.map((c) => c.waitingUp)).toEqual(sim.characters.map((c) => c.waitingUp));
    for (let i = 0; i < 4 * HOUR; i++) {
      sim.step();
      other.step();
    }
    expect(other.save()).toBe(sim.save());
    expect(ema.away).toBeNull();
  });

  it('opens a save from before there were chores and a curfew', () => {
    const sim = fullSim(2);
    recorder(sim).run(30 * MINUTE);
    const data = JSON.parse(sim.save()) as { state: { version: number; family: Record<string, unknown>; characters: Record<string, unknown>[] } };
    expect(data.state.version).toBe(10);
    data.state.version = 9;
    for (const key of ['rota', 'rotaDay', 'choresGiven', 'choresDone', 'choresSkipped']) delete data.state.family[key];
    for (const c of data.state.characters) for (const key of ['grounded', 'evening', 'waitingUp', 'lateWarned']) delete c[key];
    const other = fullSim(2);
    other.load(JSON.stringify(data));
    expect(other.family).toMatchObject({ rota: [], rotaDay: -1, choresGiven: {}, choresDone: {}, choresSkipped: {} });
    for (const c of other.characters) expect(c).toMatchObject({ grounded: 0, evening: null, waitingUp: null, lateWarned: -1 });
    // And the day goes on: the rota is handed out, late.
    const log = recorder(other);
    log.run(2 * HOUR);
    expect(log.of('rota')).toHaveLength(1);
  });
});

describe('a week with chores and evenings in it', () => {
  const sim = fullSim(4);
  const log = recorder(sim);
  const ema = sim.characters[EMA]!;
  const wrong: string[] = [];
  let trips = 0;
  let returns = 0;
  let wasOut = false;
  const days: Chore[][] = [];
  for (let tick = 0; tick < 7 * DAY; tick++) {
    log.run(1);
    const out = ema.away?.kind === 'out';
    if (out && !wasOut) {
      trips++;
      // By the door only with leave, and never while grounded.
      if (!ema.away!.sneaked && ema.grounded > sim.tick) wrong.push('Ema left by the door while grounded');
      if (!ema.evening) wrong.push('Ema is out and nobody knows what for');
    }
    if (!out && wasOut) returns++;
    wasOut = out;
    for (const c of sim.characters) {
      if (c.waitingUp !== null && c.stage !== 'adult') wrong.push(`${c.name} is waiting up`);
      if (c.evening && c.stage !== 'teen') wrong.push(`${c.name} has an evening out`);
    }
    // The rota as it stands at the end of each day, before the next one is handed out.
    if (sim.tick % DAY === 0) days.push(sim.family.rota.map((chore) => ({ ...chore })));
  }

  it('hands out the rota every morning, and every chore comes to some end', () => {
    expect(log.of('rota')).toHaveLength(7);
    expect(days).toHaveLength(7);
    for (const [day, rota] of days.entries()) {
      const mine = rota.filter((chore) => chore.cover === null).map((chore) => chore.id);
      expect(mine.slice(0, 2), `day ${day}`).toEqual(['cooking', 'dishes']);
      for (const chore of rota) expect(chore.state, `${chore.id}, day ${day}`).not.toBe('open');
    }
    expect(days[5]!.map((chore) => chore.id)).toContain('cleaning');
    expect(days[2]!.map((chore) => chore.id)).toContain('laundry');
  });

  it('gets most chores done, by everybody', () => {
    const done = days.flat().filter((chore) => chore.state === 'done').length;
    const all = days.flat().filter((chore) => chore.cover === null).length;
    expect(done / all).toBeGreaterThan(0.6);
    // The cooking and the dishes go round: no one person has them all week.
    for (const id of ['cooking', 'dishes']) expect(new Set(days.flat().filter((chore) => chore.id === id && chore.cover === null).map((chore) => chore.who)).size, id).toBeGreaterThanOrEqual(2);
    expect(log.of('chore').length).toBeGreaterThanOrEqual(10);
    // Tom never has the cooking or the laundry.
    expect(days.flat().some((chore) => chore.who === TOM && (chore.id === 'cooking' || chore.id === 'laundry'))).toBe(false);
  });

  it('keeps the evenings out in order', () => {
    expect(wrong).toEqual([]);
    expect(trips).toBeGreaterThan(0);
    expect(returns).toBe(trips);
    expect(ema.away).toBeNull();
    // Every time a parent sat up, it was for Ema.
    for (const event of log.of('curfew')) expect(event.text).toContain('Ema');
  });
});
