import { describe, expect, it } from 'vitest';
import { ADVERTS } from '../src/data/actions.ts';
import { NOVAK_THINGS } from '../src/data/belongings.ts';
import { HAIR_STYLES, MOST_QUIRKS, QUIRKS, cleanEdits, customHousehold, editsOf, nameProblem, tidyName, type Household, type PersonEdit } from '../src/data/custom.ts';
import { NOVAKS } from '../src/data/families.ts';
import { EN } from '../src/data/lang/en.ts';
import { NOVAK_LIFE } from '../src/data/life.ts';
import { NOVAK_HOUSE } from '../src/data/maps/novak-house.ts';
import { OBJECT_TYPES } from '../src/data/objects.ts';
import { describe as doing } from '../src/sim/agent/life.ts';
import { TICKS_PER_DAY, TICKS_PER_GAME_HOUR } from '../src/sim/core/calendar.ts';
import { CHALLENGES } from '../src/sim/family/challenges.ts';
import { ignite } from '../src/sim/family/director.ts';
import { householdMoney } from '../src/sim/family/week.ts';
import { NOTABLE, Sim, type SimEvent } from '../src/sim/sim.ts';
import { CHRONICLE_ICONS } from '../src/ui/chronicle.ts';
import { HINTS, alertFor, challengeRows, hintProgress, houseBadges, lifeConditions, listOrder, money, moneyLine, nextHint, photoCaption, pocketLine, skillRows, worthPhoto } from '../src/ui/life.ts';
import { DEFAULT_PREFS, askResume, latestSave, loadPrefs, memoryStore, readFamily, readSave, readSeed, savePrefs, takeResume, writeFamily, writeSave, writeSeed, type Saved } from '../src/ui/store.ts';
import { fullSim } from './helpers.ts';

const VIKTOR = 0;
const HANA = 1;
const EMA = 2;
const TOM = 3;
const HOUR = TICKS_PER_GAME_HOUR;
const MINUTE = HOUR / 60;
const HOBBIES = ['cooking', 'games', 'music', 'reading', 'toys', 'tv'];
const BASE: Household = { people: NOVAKS, things: NOVAK_THINGS, life: NOVAK_LIFE, map: NOVAK_HOUSE, objectTypes: OBJECT_TYPES };

function find(sim: Sim, type: string) {
  const object = sim.world.objects.find((o) => o.type.id === type);
  if (!object) throw new Error(`no ${type}`);
  return object;
}

function event(kind: SimEvent['kind'], character: number, extra: Partial<SimEvent> = {}): SimEvent {
  return { tick: 0, kind, character, text: 'Something happened.', ...extra } as SimEvent;
}

describe('money and the house, in words', () => {
  it('writes sums with a gap between the thousands', () => {
    expect(money(0)).toBe('0');
    expect(money(940)).toBe('940');
    // A narrow gap that does not break at the end of a line.
    expect(money(1240)).toBe('1\u202f240');
    expect(money(1234567.4)).toBe('1\u202f234\u202f567');
  });

  it('shows what the family has, and what each of them carries', () => {
    const sim = fullSim(1);
    expect(moneyLine(sim)).toBe(`💰 ${money(householdMoney(sim))}`);
    // The bank is the grown-ups' business.
    expect(pocketLine(sim, sim.characters[VIKTOR]!)).toMatch(/^💰 \d+ in his pocket · 900 in the bank$/);
    expect(pocketLine(sim, sim.characters[HANA]!)).toMatch(/in her pocket · 900 in the bank$/);
    expect(pocketLine(sim, sim.characters[TOM]!)).toMatch(/^💰 \d+ in his pocket$/);
  });

  it('marks a fire, a power cut and a storm in the top bar', () => {
    const sim = fullSim(1, false);
    expect(houseBadges(sim)).toEqual([]);
    ignite(sim, find(sim, 'stove'), null);
    sim.family.powerOut = sim.tick + HOUR;
    sim.family.storm = sim.tick + 2 * HOUR;
    const badges = houseBadges(sim);
    expect(badges.map((b) => b.icon)).toEqual(['🔥', '🕯️', '⛈️']);
    expect(badges[1]!.title).toContain('07:00');
    expect(badges[2]!.title).toContain('08:00');
  });

  it('always shows cooking and handiness, and other skills once there is something to show', () => {
    const sim = fullSim(1);
    const tom = sim.characters[TOM]!;
    for (const skill of Object.keys(tom.skills) as (keyof typeof tom.skills)[]) tom.skills[skill] = 0;
    expect(skillRows(tom).map((r) => r.label)).toEqual(['Cooking', 'Handiness']);
    tom.skills.cooking = 2.26;
    const other = (Object.keys(tom.skills) as (keyof typeof tom.skills)[]).find((s) => s !== 'cooking' && s !== 'handiness')!;
    tom.skills[other] = 0.5;
    const rows = skillRows(tom);
    expect(rows).toHaveLength(3);
    expect(rows.find((r) => r.label === 'Cooking')!.value).toBe(2.3);
  });

  it('lists every challenge, and when it was met', () => {
    const sim = fullSim(1);
    const rows = challengeRows(sim);
    expect(rows.map((r) => r.id)).toEqual(CHALLENGES.map((c) => c.id));
    expect(rows.every((r) => r.met === null && r.title !== '' && r.text !== '')).toBe(true);
    sim.family.challenges[rows[0]!.id] = TICKS_PER_DAY + 13 * HOUR + 15 * MINUTE;
    expect(challengeRows(sim)[0]!.met).toBe('Tuesday 19:15');
  });

  it('says who is fighting a fire and who is running from it', () => {
    const sim = fullSim(1, false);
    const viktor = sim.characters[VIKTOR]!;
    expect(lifeConditions(sim, viktor)).toEqual([]);
    viktor.fire = { role: 'fight' } as NonNullable<typeof viktor.fire>;
    expect(lifeConditions(sim, viktor)).toEqual(['🧯 Fighting the fire']);
    viktor.fire = { role: 'flee' } as NonNullable<typeof viktor.fire>;
    expect(lifeConditions(sim, viktor)).toEqual(['🏃 Getting out of the house']);
  });
});

describe('what somebody is doing when they are not doing anything in the house', () => {
  it('says where they are, and until when', () => {
    const sim = fullSim(1);
    sim.run(3.5 * HOUR);
    const viktor = sim.characters[VIKTOR]!;
    expect(viktor.away).not.toBeNull();
    expect(doing(sim, viktor)).toMatch(/^at work until \d\d:\d\d$/);
    expect(doing(sim, sim.characters[EMA]!)).toMatch(/^at school until \d\d:\d\d$/);
  });

  it('says what they are doing about a fire', () => {
    const sim = fullSim(1, false);
    const viktor = sim.characters[VIKTOR]!;
    const texts = { fight: 'fighting the fire', flee: 'getting out of the house', freeze: 'frozen to the spot', watch: 'watching the fire' } as const;
    for (const role of Object.keys(texts) as (keyof typeof texts)[]) {
      viktor.fire = { role } as NonNullable<typeof viktor.fire>;
      expect(doing(sim, viktor)).toBe(texts[role]);
    }
    viktor.fire = null;
    expect(doing(sim, viktor)).not.toMatch(/fire/);
  });
});

describe('favourites, villains and alerts', () => {
  it('puts favourites first and villains last, each in the family order', () => {
    expect(listOrder(4, {})).toEqual([0, 1, 2, 3]);
    expect(listOrder(4, { 3: 'favourite', 0: 'villain' })).toEqual([3, 1, 2, 0]);
    expect(listOrder(4, { 2: 'favourite', 1: 'favourite', 3: 'villain' })).toEqual([1, 2, 0, 3]);
  });

  it('tells everyone of the big things, and of small ones only about marked people', () => {
    const fire = alertFor(event('fire', VIKTOR), {});
    expect(fire).toMatchObject({ big: true, character: VIKTOR, icon: CHRONICLE_ICONS.fire });
    const small = [...NOTABLE].find((kind) => alertFor(event(kind, EMA), {}) === null)!;
    expect(small).toBeDefined();
    expect(alertFor(event(small, EMA), { [TOM]: 'favourite' })).toBeNull();
    expect(alertFor(event(small, EMA), { [EMA]: 'favourite' })).toMatchObject({ big: false, character: EMA });
    // Someone it was done to counts as well, and so does a villain.
    expect(alertFor(event(small, EMA, { person: TOM }), { [TOM]: 'villain' })).not.toBeNull();
    // What the Chronicle does not keep is never worth a card.
    expect(alertFor(event('walk' as SimEvent['kind'], EMA), { [EMA]: 'favourite' })).toBeNull();
  });

  it('has an icon for everything that can be on a card', () => {
    for (const kind of NOTABLE) expect(CHRONICLE_ICONS[kind], kind).toBeDefined();
  });

  it('takes pictures of moments, with the day and the hour under them', () => {
    expect(worthPhoto(event('fire', 0))).toBe(true);
    expect(worthPhoto(event('ritual', 0))).toBe(true);
    expect(worthPhoto(event('work', 0))).toBe(false);
    expect(photoCaption(TICKS_PER_DAY + 13 * HOUR + 15 * MINUTE, 'Dinner.')).toBe('Tuesday 19:15 · Dinner.');
  });
});

describe('the first five minutes (docs/implementation.md step 9)', () => {
  it('walks a new player from a click to an order to a lie', () => {
    expect(HINTS).toHaveLength(3);
    expect(nextHint({ picked: false, ordered: false, lied: false })).toBe(0);
    expect(nextHint({ picked: true, ordered: false, lied: false })).toBe(1);
    expect(nextHint({ picked: true, ordered: true, lied: false })).toBe(2);
    // Someone who went straight to the orders is not sent back to the start.
    expect(nextHint({ picked: false, ordered: true, lied: false })).toBe(2);
    expect(nextHint({ picked: false, ordered: false, lied: true })).toBeNull();
  });

  it('is done within five game minutes by an order and a lie', () => {
    const sim = fullSim(1);
    expect(nextHint(hintProgress(sim, false))).toBe(0);
    expect(nextHint(hintProgress(sim, true))).toBe(1);
    const fridge = find(sim, 'fridge');
    sim.enqueue({ type: 'do', character: VIKTOR, object: fridge.index, action: 'snack' });
    sim.run(MINUTE);
    expect(nextHint(hintProgress(sim, true))).toBe(2);
    // The fridge is full: that it is empty is a lie.
    sim.enqueue({ type: 'tell', character: VIKTOR, object: fridge.index, relation: 'holds', value: false });
    sim.run(MINUTE);
    expect(sim.tick).toBeLessThan(5 * MINUTE);
    expect(nextHint(hintProgress(sim, true))).toBeNull();
  });

  it('does not take the truth for a lie', () => {
    const sim = fullSim(1);
    sim.enqueue({ type: 'tell', character: VIKTOR, object: find(sim, 'fridge').index, relation: 'holds', value: true });
    sim.run(MINUTE);
    expect(hintProgress(sim, true).lied).toBe(false);
  });
});

describe('what is kept between visits', () => {
  const saved = (when: string, stamp: number, game = '{}'): Saved => ({ v: 1, when, stamp, seed: 7, family: null, game });

  it('starts with the settings as they come, and keeps changes', () => {
    const store = memoryStore();
    expect(loadPrefs(store)).toEqual(DEFAULT_PREFS);
    const prefs = loadPrefs(store);
    prefs.hints = false;
    prefs.marks[TOM] = 'favourite';
    savePrefs(store, prefs);
    expect(loadPrefs(store)).toEqual({ ...DEFAULT_PREFS, hints: false, marks: { [TOM]: 'favourite' } });
    // The defaults are nobody's to change.
    expect(DEFAULT_PREFS.marks).toEqual({});
  });

  it('shrugs off settings that are not settings', () => {
    const store = memoryStore();
    store.setItem('household.prefs', 'not json');
    expect(loadPrefs(store)).toEqual(DEFAULT_PREFS);
    store.setItem('household.prefs', JSON.stringify({ hints: 'yes', alerts: false, marks: { 1: 'hero', 2: 'villain' } }));
    expect(loadPrefs(store)).toEqual({ ...DEFAULT_PREFS, alerts: false, marks: { 2: 'villain' } });
  });

  it('keeps a game in each of two places', () => {
    const store = memoryStore();
    expect(readSave(store, 'save')).toBeNull();
    expect(latestSave(store)).toBeNull();
    expect(writeSave(store, 'save', saved('Monday 09:00, day 1', 10))).toBe(true);
    expect(readSave(store, 'save')).toEqual(saved('Monday 09:00, day 1', 10));
    expect(readSave(store, 'autosave')).toBeNull();
    expect(latestSave(store)).toBe('save');
    writeSave(store, 'autosave', saved('Tuesday 06:00, day 2', 20));
    expect(latestSave(store)).toBe('autosave');
    writeSave(store, 'save', saved('Tuesday 09:00, day 2', 30));
    expect(latestSave(store)).toBe('save');
  });

  it('does not open what is not a saved game', () => {
    const store = memoryStore();
    store.setItem('household.save', JSON.stringify({ v: 2, when: 'x', game: '{}' }));
    expect(readSave(store, 'save')).toBeNull();
    store.setItem('household.save', JSON.stringify({ v: 1, when: 'x' }));
    expect(readSave(store, 'save')).toBeNull();
    store.setItem('household.save', '{');
    expect(readSave(store, 'save')).toBeNull();
    // One from before the stamp: still good, and older than any other.
    store.setItem('household.save', JSON.stringify({ v: 1, when: 'x', game: '{}', family: 'no' }));
    expect(readSave(store, 'save')).toEqual({ v: 1, when: 'x', stamp: 0, seed: 1, family: null, game: '{}' });
  });

  it('says so when the browser will not keep a thing', () => {
    const refuse = (): never => {
      throw new Error('full');
    };
    const full = { ...memoryStore(), setItem: refuse, removeItem: refuse };
    expect(writeSave(full, 'save', saved('x', 1))).toBe(false);
    // Nothing that needs the page to start again goes ahead on a write that did not take.
    expect(askResume(full, 'save')).toBe(false);
    expect(writeSeed(full, 5)).toBe(false);
    expect(writeFamily(full, editsOf(NOVAKS))).toBe(false);
    expect(writeFamily(full, null)).toBe(false);
    const good = memoryStore();
    expect(askResume(good, 'save')).toBe(true);
    expect(writeSeed(good, 5)).toBe(true);
    expect(writeFamily(good, editsOf(NOVAKS))).toBe(true);
    expect(writeFamily(good, null)).toBe(true);
  });

  it('asks for a kept game once', () => {
    const store = memoryStore();
    expect(takeResume(store)).toBeNull();
    askResume(store, 'autosave');
    expect(takeResume(store)).toBe('autosave');
    expect(takeResume(store)).toBeNull();
    store.setItem('household.resume', '"somewhere"');
    expect(takeResume(store)).toBeNull();
  });

  it('keeps the seed and the family for the next new game', () => {
    const store = memoryStore();
    expect(readSeed(store)).toBe(1);
    writeSeed(store, 4242);
    expect(readSeed(store)).toBe(4242);
    store.setItem('household.seed', '-3');
    expect(readSeed(store)).toBe(1);
    expect(readFamily(store)).toBeNull();
    const edits = editsOf(NOVAKS);
    writeFamily(store, edits);
    expect(readFamily(store)).toEqual(edits);
    writeFamily(store, null);
    expect(readFamily(store)).toBeNull();
  });

  it('gives back the very game that was kept', () => {
    const store = memoryStore();
    const sim = fullSim(3);
    sim.run(2 * HOUR);
    writeSave(store, 'save', { v: 1, when: 'now', stamp: 1, seed: 3, family: null, game: sim.save() });
    const again = fullSim(3);
    again.load(readSave(store, 'save')!.game);
    expect(again.snapshot()).toEqual(sim.snapshot());
  });
});

describe('a family of your own (docs/design.md section 11)', () => {
  const edited = (change: (edits: PersonEdit[]) => void): PersonEdit[] => {
    const edits = editsOf(NOVAKS);
    change(edits);
    return edits;
  };

  it('starts from the people as they are', () => {
    const edits = editsOf(NOVAKS);
    expect(edits.map((e) => e.name)).toEqual(['Viktor', 'Hana', 'Ema', 'Tom']);
    expect(cleanEdits(JSON.parse(JSON.stringify(edits)), NOVAKS, Object.keys(Object.assign({}, ...NOVAKS.map((p) => p.hobbies))))).toEqual(edits);
    // A copy: changing it changes nobody.
    edits[0]!.attributes.strength = 1;
    edits[0]!.quirks.push('snorer');
    expect(editsOf(NOVAKS)[0]!.attributes.strength).toBe(NOVAKS[0]!.attributes.strength);
    expect(editsOf(NOVAKS)[0]!.quirks).toEqual(NOVAKS[0]!.quirks);
  });

  it('leaves the family alone when nothing was changed', () => {
    expect(customHousehold(BASE, null)).toBe(BASE);
    const same = customHousehold(BASE, editsOf(NOVAKS));
    expect(same.people).toEqual(BASE.people);
    expect(same.things).toEqual(BASE.things);
    expect(same.life).toEqual(BASE.life);
    expect(same.map).toEqual(BASE.map);
    expect(same.objectTypes).toEqual(BASE.objectTypes);
  });

  it('tidies names and says what is wrong with them', () => {
    expect(tidyName(' max ')).toBe('Max');
    expect(tidyName('ANNA-marie the 2nd')).toBe('Annamariet');
    expect(tidyName('42')).toBe('');
    expect(nameProblem(['Viktor', 'Hana', 'Ema', 'Max'])).toBeNull();
    expect(nameProblem(['Viktor', 'Hana', 'Ema', 'Ema'])).toMatch(/share a name/);
    expect(nameProblem(['Viktor', 'Hana', 'Ema', 'M'])).toMatch(/not a name/);
    expect(nameProblem(['Viktor', 'Hana', 'Ema', ''])).toMatch(/not a name/);
  });

  it('brings whatever comes back from the browser into range', () => {
    expect(cleanEdits(null, NOVAKS, HOBBIES)).toBeNull();
    expect(cleanEdits('family', NOVAKS, HOBBIES)).toBeNull();
    expect(cleanEdits([{}, {}], NOVAKS, HOBBIES)).toBeNull();
    const start = editsOf(NOVAKS);
    const raw = [
      { name: 'x', shirt: -5, hairStyle: 'mohawk', humour: 'slapstick', attributes: { strength: 99, agility: 'fast' }, personality: { neatness: -20 }, quirks: 'snorer' },
      { name: '  greta ', shirt: 0x123456, quirks: ['snorer', 'glutton', 'night-owl', 'daredevil', 'liar'], hobbies: { cooking: 250, knitting: 80, games: 0, music: 33.4 } },
      null,
      { name: 'Greta' },
    ];
    const edits = cleanEdits(raw, NOVAKS, HOBBIES)!;
    expect(edits).toHaveLength(4);
    // A name that will not do, and two the same: everyone keeps the name they had.
    expect(edits.map((e) => e.name)).toEqual(['Viktor', 'Hana', 'Ema', 'Tom']);
    expect(edits[0]).toMatchObject({ shirt: start[0]!.shirt, hairStyle: start[0]!.hairStyle, humour: start[0]!.humour, quirks: start[0]!.quirks });
    expect(edits[0]!.attributes.strength).toBe(10);
    expect(edits[0]!.attributes.agility).toBe(start[0]!.attributes.agility);
    expect(edits[0]!.personality.neatness).toBe(0);
    expect(edits[1]!.shirt).toBe(0x123456);
    expect(edits[1]!.quirks).toHaveLength(MOST_QUIRKS);
    expect(edits[1]!.quirks.every((q) => QUIRKS.includes(q))).toBe(true);
    expect(edits[1]!.hobbies).toEqual({ cooking: 100, music: 33 });
    expect(edits[2]).toEqual({ ...start[2]!, hobbies: Object.fromEntries(Object.entries(start[2]!.hobbies).filter(([hobby]) => HOBBIES.includes(hobby))) });
    // Without the clash the new name stands.
    raw[3] = { name: 'Max' };
    expect(cleanEdits(raw, NOVAKS, HOBBIES)!.map((e) => e.name)).toEqual(['Viktor', 'Greta', 'Ema', 'Max']);
  });

  it('carries a new name to everything that was theirs', () => {
    const home = customHousehold(
      BASE,
      edited((edits) => {
        edits[VIKTOR]!.name = 'Karel';
        edits[TOM]!.name = 'Max';
        edits[TOM]!.shirt = 0x22aa55;
        edits[TOM]!.hairStyle = HAIR_STYLES[1]!;
        edits[TOM]!.humour = 'dry';
      }),
    );
    expect(home.people.map((p) => p.name)).toEqual(['Karel', 'Hana', 'Ema', 'Max']);
    const max = home.people[TOM]!;
    expect(max.color).toBe(0x22aa55);
    expect(max.look).toMatchObject({ shirt: 0x22aa55, hairStyle: HAIR_STYLES[1], height: NOVAKS[TOM]!.look.height });
    expect(max.humour?.style).toBe('dry');
    expect(max.surname).toBe(NOVAKS[TOM]!.surname);
    // What the others are to each other, under the new names.
    for (const [i, person] of home.people.entries()) {
      expect(Object.keys(person.family ?? {}).sort()).toEqual(home.people.filter((_, j) => j !== i && NOVAKS[i]!.family?.[NOVAKS[j]!.name]).map((p) => p.name).sort());
    }
    expect(Object.keys(home.life.jobs).sort()).toEqual(['Ema', 'Hana', 'Karel', 'Max']);
    expect(home.life.jobs.Max).toEqual(NOVAK_LIFE.jobs.Tom);
    expect(home.life.pocketMoney).toEqual({ Ema: NOVAK_LIFE.pocketMoney.Ema, Max: NOVAK_LIFE.pocketMoney.Tom });
    const owners = new Set(home.things.map((item) => item.owner).filter((owner) => owner !== undefined));
    expect([...owners].every((owner) => home.people.some((p) => p.name === owner))).toBe(true);
    expect(home.things.filter((item) => item.owner === 'Max')).toHaveLength(NOVAK_THINGS.filter((item) => item.owner === 'Tom').length);
    const rooms = home.map.rooms.map((room) => room.name);
    expect(rooms).toContain("Max's room");
    expect(rooms).not.toContain("Tom's room");
    expect(home.map.rooms.find((room) => room.name === "Max's room")!.owners).toEqual(['Max']);
    expect(home.map.rooms.flatMap((room) => room.owners ?? []).sort()).toEqual(['Ema', 'Hana', 'Karel', 'Max']);
    expect(home.map.doors.map((door) => door.name)).toContain("Max's door");
    expect(home.objectTypes.find((type) => type.id === 'rocket')!.name).toBe("Karel's rocket");
    // The family the game came with is as it was.
    expect(NOVAK_HOUSE.rooms.map((room) => room.name)).toContain("Tom's room");
    expect(NOVAKS[TOM]!.name).toBe('Tom');
  });

  it('lets two people swap names', () => {
    const home = customHousehold(
      BASE,
      edited((edits) => {
        edits[EMA]!.name = 'Tom';
        edits[TOM]!.name = 'Ema';
      }),
    );
    const roomOf = (owner: string): string => home.map.rooms.find((room) => room.owners?.includes(owner))!.name;
    expect(roomOf('Tom')).toBe("Tom's room");
    expect(roomOf('Ema')).toBe("Ema's room");
    // The girl who is now Tom has the room that was Ema's.
    expect(home.map.rooms.findIndex((room) => room.owners?.includes('Tom'))).toBe(NOVAK_HOUSE.rooms.findIndex((room) => room.owners?.includes('Ema')));
    expect(home.life.jobs.Tom).toEqual(NOVAK_LIFE.jobs.Ema);
    expect(home.people[EMA]!.family).toEqual(Object.fromEntries(Object.entries(NOVAKS[EMA]!.family ?? {}).map(([name, role]) => [name === 'Tom' ? 'Ema' : name, role])));
  });

  it('runs a week day with the new family as with the old', () => {
    const home = customHousehold(
      BASE,
      edited((edits) => {
        edits[VIKTOR]!.name = 'Karel';
        edits[TOM]!.name = 'Max';
      }),
    );
    const make = (h: Household): Sim => new Sim({ map: h.map, objectTypes: h.objectTypes, adverts: ADVERTS, people: h.people, seed: 5, language: EN, belongings: h.things, life: h.life });
    const sim = make(home);
    const plain = make(BASE);
    // Each wakes in their own bed.
    expect(sim.characters.map((c) => [c.x, c.y, c.level])).toEqual(plain.characters.map((c) => [c.x, c.y, c.level]));
    sim.run(TICKS_PER_DAY);
    plain.run(TICKS_PER_DAY);
    // Work and school under the new names: the same day, word for word but for the names.
    expect(sim.eventCounts.left).toBe(4);
    expect(sim.eventCounts['came-home']).toBe(4);
    expect(sim.eventCounts).toEqual(plain.eventCounts);
    const told = (s: Sim): string[] => s.chronicle.map((e) => e.text.replace(/Karel/g, 'Viktor').replace(/Max/g, 'Tom'));
    expect(told(sim)).toEqual(told(plain));
    expect(sim.chronicle.some((e) => /\b(Viktor|Tom)\b/.test(e.text))).toBe(false);
    // A save of one family is not a save of the other, but opens in a house of the same shape.
    const again = make(home);
    again.load(sim.save());
    expect(again.snapshot()).toEqual(sim.snapshot());
  });
});
