import { describe, expect, it } from 'vitest';
import { DOZE } from '../src/sim/agent/actions.ts';
import type { Character } from '../src/sim/agent/character.ts';
import { fullNeeds } from '../src/sim/agent/needs.ts';
import { passOf } from '../src/sim/agent/walk.ts';
import { TICKS_PER_DAY, TICKS_PER_GAME_HOUR, TICKS_PER_GAME_MINUTE } from '../src/sim/core/calendar.ts';
import { VOICE_CAUGHT } from '../src/sim/mind/mind.ts';
import { isSecret } from '../src/sim/mind/secrets.ts';
import type { Sim } from '../src/sim/sim.ts';
import { carried, holdsKey, itemsIn, learnPlace, moveItem, pocketItem, thinksAt, thinksGone, type Item, type Place } from '../src/sim/things/items.ts';
import { houseDoors, houseLocked, keyMissing, maybeDrop, stealth } from '../src/sim/things/quests.ts';
import type { Utterance } from '../src/sim/talk/types.ts';
import { sentence, suggest, understand, type VoiceToken } from '../src/sim/voice/grammar.ts';
import { appealChoices, preview } from '../src/sim/voice/voice.ts';
import type { WorldObject } from '../src/sim/world/types.ts';
import { beliefLines, carryLines } from '../src/ui/words.ts';
import { familySim, novakSim } from './helpers.ts';

const HOUR = TICKS_PER_GAME_HOUR;
const MINUTE = TICKS_PER_GAME_MINUTE;
const DAY = TICKS_PER_DAY;
const VIKTOR = 0;
const HANA = 1;
const EMA = 2;
const TOM = 3;
/** Eleven at night: the game starts at six in the morning. */
const NIGHT = 17 * HOUR;

function find(sim: Sim, type: string, nth = 0): WorldObject {
  const object = sim.world.objects.filter((o) => o.type.id === type)[nth];
  if (!object) throw new Error(`no ${type}`);
  return object;
}

function thing(sim: Sim, owner: number | null, noun: string): Item {
  const item = sim.items.find((i) => i.owner === owner && i.noun === noun);
  if (!item) throw new Error(`no ${noun}`);
  return item;
}

/** Everyone fed and rested, doing only what they are told. */
function quietFamily(seed = 1, tick = 4 * HOUR): Sim {
  const sim = familySim(seed, false);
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

function runUntil(sim: Sim, done: () => boolean, limit = 3 * HOUR, what = 'the condition'): void {
  for (let i = 0; i < limit; i++) {
    if (done()) return;
    sim.step();
  }
  if (done()) return;
  throw new Error(`never reached ${what}; last: ${sim.events.slice(-8).map((e) => e.text).join(' | ')}`);
}

/** Every roll of the dice comes out the same: low is lucky for whoever is trying something, high unlucky. */
function fate(sim: Sim, value: number): void {
  (sim.rng as unknown as { next: () => number }).next = () => value;
}

function outdoors(sim: Sim, c: Character): boolean {
  return sim.world.roomAtTile(c.level, Math.floor(c.x), Math.floor(c.y))?.outdoor === true;
}

function lockHouse(sim: Sim): void {
  for (const door of houseDoors(sim)) door.state = 'locked';
}

function has(c: Character, item: Item): boolean {
  return item.place.at === 'pocket' && item.place.who === c.id;
}

function asleep(sim: Sim, c: Character, bed: WorldObject): void {
  c.needs.energy = 20;
  sim.enqueue({ type: 'do', character: c.id, object: bed.index, action: 'sleep' });
  runUntil(sim, () => c.pose.asleep, HOUR, `${c.name} asleep`);
}

function type(sim: Sim, c: Character, ...letters: string[]): VoiceToken[] {
  const tokens: VoiceToken[] = [];
  for (const typed of letters) {
    const { options } = suggest(sim, c, tokens, typed);
    if (!options[0]) throw new Error(`nothing fits "${typed}" after "${sentence(sim, tokens)}"`);
    tokens.push(...options[0].tokens);
  }
  return tokens;
}

function say(sim: Sim, c: Character, ...letters: string[]): Utterance[] {
  const tokens = type(sim, c, ...letters);
  if (!understand(sim, c, tokens)) throw new Error(`not a whole sentence: "${sentence(sim, tokens)}"`);
  const before = sim.said.length;
  sim.enqueue({ type: 'say', character: c.id, words: tokens });
  sim.step();
  return sim.said.slice(before).filter((u) => u.speaker === c.id);
}

function acts(utterance: Utterance | undefined): string {
  return utterance ? utterance.thoughts.map((t) => t.act + (t.kind ? `:${t.kind}` : '')).join('+') : '';
}

describe('belongings (design 10.2)', () => {
  it('everyone starts with what is theirs, where it is kept', () => {
    const sim = quietFamily();
    const [viktor, hana, ema, tom] = sim.characters as [Character, Character, Character, Character];
    expect(carried(sim, viktor).map((i) => i.noun)).toEqual(['house key', 'shed key', 'cabinet key', 'wallet']);
    expect(carried(sim, hana).map((i) => i.noun)).toEqual(['house key']);
    expect(carried(sim, ema).map((i) => i.noun)).toEqual(['house key', 'wallet']);
    expect(carried(sim, tom)).toEqual([]);
    expect(itemsIn(sim, find(sim, 'sideboard')).map((i) => i.noun)).toEqual(['purse', 'cash jar']);
    // Tom keeps his sweets and his piggy bank under his own bed.
    const sweets = thing(sim, TOM, 'sweets');
    expect(sweets.place.at).toBe('object');
    const bed = sim.world.objects[(sweets.place as { index: number }).index]!;
    expect(sim.world.roomOf(bed)?.owners).toEqual(['Tom']);
    // The spare key is under the flowers: the grown-ups and Ema know, Tom does not.
    const spare = thing(sim, null, 'spare key');
    expect(spare.place).toEqual({ at: 'object', index: find(sim, 'flower_bed').index });
    expect(thinksAt(ema, spare, sim.tick)).toEqual(spare.place);
    expect(thinksAt(hana, spare, sim.tick)).toEqual(spare.place);
    expect(thinksAt(tom, spare, sim.tick)).toBeNull();
  });

  it('a key opens its lock for whoever carries it', () => {
    const sim = quietFamily();
    const [viktor, hana, , tom] = sim.characters as [Character, Character, Character, Character];
    expect(viktor.keys).toEqual(['house', 'liquor', 'shed']);
    expect(hana.keys).toEqual(['house']);
    expect(tom.keys).toEqual([]);
    const shed = sim.world.doors.find((d) => d.id === 'shed-door')!;
    expect(shed.state).toBe('locked');
    expect(passOf(viktor).canPassLocked!(shed)).toBe(true);
    expect(passOf(hana).canPassLocked!(shed)).toBe(false);
    expect(passOf(tom).canPassLocked!(shed)).toBe(false);
  });

  it('Viktor lets himself into the shed and locks it behind him; Tom cannot get in', () => {
    const sim = quietFamily();
    const [viktor, , , tom] = sim.characters as [Character, Character, Character, Character];
    const rocket = find(sim, 'rocket');
    const shed = sim.world.doors.find((d) => d.id === 'shed-door')!;
    sim.enqueue({ type: 'walk-to-object', character: TOM, object: rocket.index });
    sim.enqueue({ type: 'walk-to-object', character: VIKTOR, object: rocket.index });
    sim.step();
    expect(tom.route.length).toBe(0);
    runUntil(sim, () => sim.world.roomAtTile(viktor.level, Math.floor(viktor.x), Math.floor(viktor.y))?.id === 'shed' && viktor.route.length === 0, HOUR, 'Viktor in the shed');
    sim.run(MINUTE);
    expect(shed.state).toBe('locked');
    expect(sim.world.roomAtTile(tom.level, Math.floor(tom.x), Math.floor(tom.y))?.id).not.toBe('shed');
  });

  it('the pockets hold only so much: one thing more, and something is put down', () => {
    const sim = quietFamily();
    const viktor = sim.characters[VIKTOR]!;
    // Hana hands him her key and Ema hers: five things, and then a sixth.
    apart(sim);
    place(sim.characters[HANA]!, -1, 8, 10);
    say(sim, sim.characters[HANA]!, 'give', 'house', 'to', 'viktor');
    runUntil(sim, () => carried(sim, viktor).length === 5, HOUR, 'five things');
    place(sim.characters[EMA]!, -1, 7, 9);
    say(sim, sim.characters[EMA]!, 'give', 'wallet', 'to', 'viktor');
    runUntil(sim, () => sim.countOf('dropped') > 0, HOUR, 'something put down');
    expect(carried(sim, viktor).length).toBe(5);
    expect(sim.items.filter((i) => i.place.at === 'floor').length).toBe(1);
  });

  it('what is in the pockets, and what they have wrong, shows in the Inspector', () => {
    const sim = quietFamily();
    const viktor = sim.characters[VIKTOR]!;
    expect(carryLines(sim, viktor)).toEqual(['🔑 house key', '🗝️ shed key', '🗝️ cabinet key', '👛 wallet: 40 in it']);
    const key = thing(sim, VIKTOR, 'shed key');
    sim.enqueue({ type: 'move-item', item: key.id, place: { at: 'object', index: find(sim, 'sideboard').index } });
    sim.step();
    // Nobody saw it go: he still takes it to be in his pocket.
    expect(has(viktor, key)).toBe(false);
    expect(viktor.keys).toEqual(['house', 'liquor']);
    expect(viktor.keysThought).toEqual(['house', 'liquor', 'shed']);
    expect(beliefLines(sim, viktor)).toContain('his shed key is in his own pocket (saw it) — mistaken');
    expect(carryLines(sim, viktor).length).toBe(3);
  });

  it('a move the game cannot make is ignored', () => {
    const sim = quietFamily();
    const key = thing(sim, VIKTOR, 'shed key');
    const before = { ...key.place };
    sim.enqueue({ type: 'move-item', item: key.id, place: { at: 'object', index: find(sim, 'fridge').index } });
    sim.enqueue({ type: 'move-item', item: key.id, place: { at: 'pocket', who: 9 } });
    sim.enqueue({ type: 'move-item', item: 99, place: { at: 'pocket', who: TOM } });
    sim.step();
    expect(key.place).toEqual(before);
  });
});

describe('a key that is not where it should be (design 6.2)', () => {
  it('he sets off for the shed, finds his pocket empty at the door, and searches his own room first', () => {
    const sim = quietFamily();
    apart(sim);
    const viktor = sim.characters[VIKTOR]!;
    const key = thing(sim, VIKTOR, 'shed key');
    moveItem(sim, key, { at: 'object', index: find(sim, 'double_bed').index });
    sim.enqueue({ type: 'walk-to-object', character: VIKTOR, object: find(sim, 'rocket').index });
    runUntil(sim, () => sim.countOf('missed') > 0, HOUR, 'the key missed');
    expect(viktor.quest?.kind).toBe('find');
    expect(thinksGone(viktor, key)).toBe(true);
    expect(viktor.keysThought).not.toContain('shed');
    runUntil(sim, () => has(viktor, key), 2 * HOUR, 'the key found');
    sim.run(5 * MINUTE);
    expect(viktor.quest).toBeNull();
    expect(viktor.keys).toContain('shed');
    // His own: no deed in taking it back.
    expect(sim.deeds.length).toBe(0);
  });

  it('asks whoever is about, and is told where it was last seen', () => {
    const sim = quietFamily();
    apart(sim);
    const [viktor, hana] = sim.characters as [Character, Character];
    const key = thing(sim, VIKTOR, 'shed key');
    const sideboard: Place = { at: 'object', index: find(sim, 'sideboard').index };
    moveItem(sim, key, sideboard);
    learnPlace(sim, hana, key, sideboard, { kind: 'seen' });
    learnPlace(sim, viktor, key, null, { kind: 'seen' });
    place(hana, -1, 9, 10);
    keyMissing(sim, viktor, 'shed');
    expect(viktor.quest).toBeNull();
    // He knows it is gone already: he starts looking when he needs it.
    sim.enqueue({ type: 'say', character: VIKTOR, words: type(sim, viktor, 'look', 'for', 'shed') });
    runUntil(sim, () => sim.said.some((u) => u.speaker === HANA && acts(u) === 'Inform'), HOUR, 'Hana said where it is');
    expect(sim.said.some((u) => u.speaker === VIKTOR && acts(u) === 'Ask:where-item')).toBe(true);
    expect(thinksAt(viktor, key, sim.tick)).toEqual(sideboard);
    runUntil(sim, () => has(viktor, key), 2 * HOUR, 'the key fetched');
  });

  it('with nobody to ask and nothing found, the Voice is asked; its answer is acted on', () => {
    const sim = quietFamily();
    apart(sim);
    const viktor = sim.characters[VIKTOR]!;
    const key = thing(sim, VIKTOR, 'shed key');
    // Under Ema's bed: not a place he would go through.
    const under: Place = { at: 'object', index: find(sim, 'bed').index };
    expect(sim.world.roomOf(find(sim, 'bed'))?.owners).toEqual(['Ema']);
    moveItem(sim, key, under);
    keyMissing(sim, viktor, 'shed');
    expect(viktor.quest?.kind).toBe('find');
    runUntil(sim, () => sim.appeals.length > 0, 6 * HOUR, 'an appeal');
    const appeal = sim.appeals[0]!;
    expect(appeal.kind).toBe('lost');
    expect(appeal.text).toMatch(/^Voice[,!] where(?: is|'s) my shed key\?$/i);
    expect(sim.countOf('gave-up')).toBe(1);
    expect(sim.said.filter((u) => u.speaker === VIKTOR && acts(u) === 'Ask:where-item').length).toBe(3);
    expect(appealChoices(sim, appeal)).toEqual(['It is under the bed', 'Hana has it', 'Ema has it', 'Tom has it']);
    sim.enqueue({ type: 'answer', appeal: appeal.id, choice: 0 });
    sim.step();
    expect(thinksAt(viktor, key, sim.tick)).toEqual(under);
    runUntil(sim, () => has(viktor, key), 2 * HOUR, 'the key fetched');
    expect(sim.appeals.length).toBe(0);
  });

  it('a false answer is found out when they get there', () => {
    const sim = quietFamily();
    apart(sim);
    const viktor = sim.characters[VIKTOR]!;
    const key = thing(sim, VIKTOR, 'shed key');
    moveItem(sim, key, { at: 'pocket', who: TOM });
    learnPlace(sim, viktor, key, null, { kind: 'seen' });
    const trust = viktor.voiceTrust;
    const heard = say(sim, viktor, 'shed', 'is in', 'sideboard');
    expect(acts(heard[0])).toBe('Ask:really');
    expect(thinksAt(viktor, key, sim.tick)).toEqual({ at: 'object', index: find(sim, 'sideboard').index });
    say(sim, viktor, 'look', 'for', 'shed');
    runUntil(sim, () => sim.countOf('found-out') > 0, 2 * HOUR, 'the Voice caught out');
    expect(viktor.voiceTrust).toBe(trust - VOICE_CAUGHT);
    expect(thinksGone(viktor, key)).toBe(true);
  });
});

describe('locked out (design 6.2)', () => {
  /** Tom in the garden by the front door, at night, with every door locked. */
  function lockedOut(who: number, seed = 1): { sim: Sim; c: Character } {
    const sim = quietFamily(seed, NIGHT);
    apart(sim);
    lockHouse(sim);
    const c = sim.characters[who]!;
    place(c, 0, 8, 15);
    c.quest = { kind: 'get-in', stage: 'key', rings: 0, next: sim.tick, until: sim.tick + 2 * HOUR };
    return { sim, c };
  }

  it('the house is locked when every door to the garden is', () => {
    const sim = quietFamily();
    expect(houseDoors(sim).map((d) => d.id).sort()).toEqual(['back-door', 'front-door', 'garden-door']);
    expect(houseLocked(sim)).toBe(false);
    lockHouse(sim);
    expect(houseLocked(sim)).toBe(true);
  });

  it('one way in: ring the bell, and someone with a key comes down', () => {
    const { sim, c: tom } = lockedOut(TOM);
    const hana = sim.characters[HANA]!;
    place(hana, 0, 8, 10);
    runUntil(sim, () => sim.countOf('let-in') > 0, HOUR, 'let in');
    expect(sim.countOf('locked-out')).toBe(1);
    expect(sim.said.some((u) => u.speaker === TOM && acts(u) === 'Request:let-in')).toBe(true);
    expect(sim.said.some((u) => u.speaker === HANA && acts(u) === 'Ask:out-there')).toBe(true);
    runUntil(
      sim,
      () => {
        // Never locked in his face, once it has been opened for him.
        if (houseLocked(sim) && outdoors(sim, tom)) throw new Error('the door was locked on Tom');
        return !outdoors(sim, tom) && tom.route.length === 0;
      },
      HOUR,
      'Tom indoors',
    );
    // It is night: locked again behind him.
    runUntil(sim, () => hana.quest === null, HOUR, 'Hana done');
    expect(houseLocked(sim)).toBe(true);
    expect(sim.countOf('slept-out')).toBe(0);
  });

  it('someone in the middle of something still comes to the door', () => {
    const sim = quietFamily(1, NIGHT);
    apart(sim);
    const [, hana, , tom] = sim.characters as [Character, Character, Character, Character];
    // Only Hana has a key on her, and she is at the television of her own accord.
    for (const item of sim.items) if (item.opens === 'house' && item.owner !== HANA) moveItem(sim, item, { at: 'object', index: find(sim, 'sideboard').index });
    place(hana, 0, 11, 10);
    sim.enqueue({ type: 'do', character: HANA, object: find(sim, 'tv').index, action: 'watch' });
    runUntil(sim, () => hana.task !== null && hana.task.phase !== 'going', HOUR, 'Hana watching');
    hana.task!.commanded = false;
    lockHouse(sim);
    place(tom, 0, 8, 15);
    tom.quest = { kind: 'get-in', stage: 'key', rings: 0, next: sim.tick, until: sim.tick + 2 * HOUR };
    runUntil(sim, () => sim.countOf('let-in') > 0, HOUR, 'let in');
    expect(hana.task).toBeNull();
    runUntil(sim, () => !outdoors(sim, tom) && tom.route.length === 0, HOUR, 'Tom indoors');
    expect(sim.countOf('climbed-in')).toBe(0);
  });

  it('another: the spare key under the flowers, for someone who knows of it', () => {
    const { sim, c: ema } = lockedOut(EMA);
    const own = thing(sim, EMA, 'house key');
    moveItem(sim, own, { at: 'pocket', who: VIKTOR });
    const spare = thing(sim, null, 'spare key');
    runUntil(sim, () => has(ema, spare), HOUR, 'the spare key taken');
    runUntil(sim, () => !outdoors(sim, ema) && ema.route.length === 0, HOUR, 'Ema indoors');
    expect(sim.countOf('locked-out')).toBe(0);
    expect(sim.events.some((e) => e.kind === 'let-in' && e.text === 'Ema let herself in with the spare key.')).toBe(true);
    // The household's key is hers to take: nothing to answer for.
    expect(sim.deeds.length).toBe(0);
    expect(houseLocked(sim)).toBe(true);
  });

  it('a third: nobody comes, and the nimble climb in', () => {
    const { sim, c: tom } = lockedOut(TOM);
    // Nobody indoors has a key on them.
    for (const item of sim.items) if (item.opens === 'house') moveItem(sim, item, { at: 'object', index: find(sim, 'sideboard').index });
    fate(sim, 0.05);
    runUntil(sim, () => sim.countOf('climbed-in') > 0, 2 * HOUR, 'climbed in');
    expect(sim.events.filter((e) => e.kind === 'locked-out').length).toBe(1);
    expect(outdoors(sim, tom)).toBe(false);
    expect(tom.quest).toBeNull();
    expect(houseLocked(sim)).toBe(true);
  });

  it('a slip on the way in hurts, and leaves only the bench', () => {
    const { sim, c: tom } = lockedOut(TOM);
    for (const item of sim.items) if (item.opens === 'house') moveItem(sim, item, { at: 'object', index: find(sim, 'sideboard').index });
    fate(sim, 0.96);
    const stress = tom.stress;
    runUntil(sim, () => sim.countOf('slept-out') > 0, 2 * HOUR, 'slept out');
    expect(sim.countOf('mishap')).toBe(1);
    expect(tom.stress).toBeGreaterThan(stress);
    expect(tom.task?.action).toBe(DOZE.id);
    expect(outdoors(sim, tom)).toBe(true);
  });

  it('the fourth: a grown man does not climb; he sleeps on the garden bench', () => {
    const { sim, c: viktor } = lockedOut(VIKTOR);
    for (const item of sim.items) if (item.opens === 'house') moveItem(sim, item, { at: 'object', index: find(sim, 'sideboard').index });
    runUntil(sim, () => sim.countOf('slept-out') > 0, 2 * HOUR, 'slept out');
    expect(sim.countOf('mishap')).toBe(0);
    expect(sim.countOf('climbed-in')).toBe(0);
    expect(viktor.task?.action).toBe(DOZE.id);
    expect(sim.world.objects[viktor.task!.object!]!.type.id).toBe('bench');
    expect(viktor.moodlets.some((m) => m.id === 'locked-out')).toBe(true);
  });

  it('living by themselves, whoever is shut out at night sets about getting in', () => {
    const sim = familySim(2);
    for (const c of sim.characters) c.needs = fullNeeds();
    sim.tick = NIGHT;
    lockHouse(sim);
    const tom = sim.characters[TOM]!;
    place(tom, 0, 8, 15);
    sim.run(2 * MINUTE);
    expect(tom.quest?.kind).toBe('get-in');
    runUntil(sim, () => !outdoors(sim, tom) || tom.task?.action === DOZE.id, 3 * HOUR, 'Tom in, or on the bench');
  });
});

describe('getting at what is locked away (design 6.3)', () => {
  /** Viktor asleep in his bed, the others out of the way, and Ema after the cabinet key. */
  function raid(luck: number): { sim: Sim; viktor: Character; ema: Character; key: Item } {
    const sim = quietFamily(1, NIGHT);
    apart(sim);
    const [viktor, hana, ema] = sim.characters as [Character, Character, Character];
    place(viktor, 1, 4, 5);
    place(hana, -1, 8, 9);
    asleep(sim, viktor, find(sim, 'double_bed'));
    const key = thing(sim, VIKTOR, 'cabinet key');
    fate(sim, luck);
    ema.quest = { kind: 'raid', target: find(sim, 'liquor_cabinet').index, key: key.id, stage: 'key', home: key.place, also: [], until: sim.tick + 90 * MINUTE };
    return { sim, viktor, ema, key };
  }

  it('the odds of a hand in a sleeper\'s pocket: Agility against Perception', () => {
    const sim = quietFamily();
    const [viktor, hana, ema, tom] = sim.characters as [Character, Character, Character, Character];
    // Viktor snores and notices little; Hana notices everything.
    expect(stealth(ema, viktor)).toBeCloseTo(0.75);
    expect(stealth(tom, viktor)).toBeCloseTo(0.85);
    expect(stealth(ema, hana)).toBeCloseTo(0.53);
    expect(stealth(viktor, hana)).toBeLessThan(stealth(ema, hana));
  });

  it('Ema takes the cabinet key while Viktor sleeps, has her go at the liquor, and puts the key back', () => {
    const { sim, viktor, ema, key } = raid(0.05);
    runUntil(sim, () => has(ema, key), HOUR, 'the key taken');
    expect(viktor.pose.asleep).toBe(true);
    expect(ema.keys).toContain('liquor');
    const took = sim.deeds.find((d) => d.what === 'took')!;
    expect(took.by).toBe(EMA);
    expect(isSecret(sim, took)).toBe(true);
    runUntil(sim, () => sim.deeds.some((d) => d.what === 'sneaked'), HOUR, 'at the cabinet');
    expect(ema.moodlets.some((m) => m.id === 'tipsy')).toBe(true);
    runUntil(sim, () => sim.countOf('put-back') > 0, HOUR, 'the key put back');
    expect(has(viktor, key)).toBe(true);
    expect(viktor.pose.asleep).toBe(true);
    expect(ema.quest).toBeNull();
    // The key is back: only the liquor is still to answer for.
    expect(took.undone).toBe(true);
    expect(sim.deeds.find((d) => d.what === 'sneaked')!.undone).not.toBe(true);
    expect(viktor.keysThought).toContain('liquor');
  });

  it('or he wakes with her hand in his pocket: no liquor, and no screens for two days', () => {
    const { sim, viktor, ema, key } = raid(0.96);
    runUntil(sim, () => sim.countOf('caught') > 0, HOUR, 'caught');
    expect(viktor.pose.asleep).toBe(false);
    expect(has(viktor, key)).toBe(true);
    expect(ema.quest).toBeNull();
    expect(ema.forbidden).toMatchObject({ group: 'screen', punished: true });
    expect(ema.forbidden!.until).toBeGreaterThan(sim.tick + 2 * DAY - HOUR);
    expect(sim.countOf('punished')).toBe(1);
    expect(sim.said.some((u) => u.speaker === VIKTOR && acts(u) === 'Refuse:punish')).toBe(true);
    expect(sim.deeds.some((d) => d.what === 'sneaked')).toBe(false);
    expect(ema.shame).toBeGreaterThan(0);
    expect(carryLines(sim, ema)).toContain('🚫 no screens, as a punishment');
    // It lasts through the next morning, and the one after; then it is over.
    const until = ema.forbidden!.until;
    sim.run(DAY);
    expect(ema.forbidden?.punished).toBe(true);
    sim.run(until - sim.tick + HOUR);
    expect(ema.forbidden).toBeNull();
  });

  it('caught putting the keys back, every one of them goes back: one telling-off, one punishment', () => {
    const sim = quietFamily(1, NIGHT);
    apart(sim);
    lockHouse(sim);
    const [viktor, hana, ema] = sim.characters as [Character, Character, Character];
    place(viktor, 1, 4, 5);
    place(hana, -1, 8, 9);
    asleep(sim, viktor, find(sim, 'double_bed'));
    const shedKey = thing(sim, VIKTOR, 'shed key');
    const houseKey = thing(sim, VIKTOR, 'house key');
    // Her own key is downstairs: for the way out she needs his.
    const own = thing(sim, EMA, 'house key');
    moveItem(sim, own, { at: 'object', index: find(sim, 'sideboard').index });
    learnPlace(sim, ema, own, own.place, { kind: 'seen' });
    fate(sim, 0.05);
    ema.quest = { kind: 'raid', target: find(sim, 'rocket').index, key: shedKey.id, stage: 'key', home: shedKey.place, also: [], until: sim.tick + 3 * HOUR };
    runUntil(sim, () => sim.deeds.some((d) => d.what === 'sneaked'), 2 * HOUR, 'Ema at the rocket');
    expect(has(ema, shedKey) && has(ema, houseKey)).toBe(true);
    fate(sim, 0.96);
    runUntil(sim, () => sim.countOf('caught') > 0, 2 * HOUR, 'caught');
    expect(has(viktor, shedKey)).toBe(true);
    expect(has(viktor, houseKey)).toBe(true);
    expect(sim.deeds.filter((d) => d.what === 'took').every((d) => d.undone)).toBe(true);
    expect(ema.quest).toBeNull();
    sim.run(30 * MINUTE);
    expect(sim.countOf('punished')).toBe(1);
    expect(sim.countOf('caught')).toBe(1);
  });

  it('a raid goes by where the key is thought to be: moved behind her back, the night comes to nothing', () => {
    const { sim, viktor, ema, key } = raid(0.05);
    moveItem(sim, key, { at: 'object', index: find(sim, 'sideboard').index });
    runUntil(sim, () => ema.quest === null, HOUR, 'the raid off');
    // She went to his bedside, not to the sideboard she knows nothing of.
    expect(ema.level).toBe(1);
    expect(key.place).toEqual({ at: 'object', index: find(sim, 'sideboard').index });
    expect(viktor.pose.asleep).toBe(true);
    expect(sim.deeds.length).toBe(0);
    expect(thinksGone(ema, key)).toBe(true);
  });

  it('Tom takes the house key too, for the shed at night, and keeps both: in the morning Viktor misses them', () => {
    const sim = quietFamily(1, NIGHT);
    apart(sim);
    lockHouse(sim);
    const [viktor, hana, , tom] = sim.characters as [Character, Character, Character, Character];
    place(viktor, 1, 4, 5);
    place(hana, -1, 8, 9);
    asleep(sim, viktor, find(sim, 'double_bed'));
    const shedKey = thing(sim, VIKTOR, 'shed key');
    const houseKey = thing(sim, VIKTOR, 'house key');
    fate(sim, 0.05);
    tom.quest = { kind: 'raid', target: find(sim, 'rocket').index, key: shedKey.id, stage: 'key', home: shedKey.place, also: [], until: sim.tick + 90 * MINUTE };
    runUntil(sim, () => sim.deeds.some((d) => d.what === 'sneaked'), 2 * HOUR, 'Tom at the rocket');
    expect(has(tom, shedKey)).toBe(true);
    expect(has(tom, houseKey)).toBe(true);
    expect(sim.world.roomAtTile(tom.level, Math.floor(tom.x), Math.floor(tom.y))?.id).toBe('shed');
    // Locked behind him, all the way.
    expect(houseLocked(sim)).toBe(true);
    runUntil(sim, () => tom.quest === null, HOUR, 'the raid over');
    // Not the careful kind: the keys stay in his pocket.
    expect(has(tom, shedKey)).toBe(true);
    expect(sim.countOf('put-back')).toBe(0);

    // Morning. Viktor reaches for his keys.
    sim.enqueue({ type: 'walk-to-tile', character: VIKTOR, target: { level: 1, x: 5, y: 5 } });
    runUntil(sim, () => !viktor.pose.asleep && viktor.route.length === 0, HOUR, 'Viktor up');
    place(tom, 1, 6, 5);
    keyMissing(sim, viktor, 'shed');
    expect(sim.countOf('missed')).toBe(1);
    // Tom owns up (the dice say so), hands it back, and is punished.
    fate(sim, 0.96);
    runUntil(sim, () => has(viktor, shedKey), HOUR, 'the key back');
    expect(sim.countOf('confessed')).toBe(1);
    expect(tom.forbidden?.punished).toBe(true);
  });

  it('asked for it, a liar has not seen it: and the owner wants to know who took it', () => {
    const sim = quietFamily();
    apart(sim);
    const [viktor, , , tom] = sim.characters as [Character, Character, Character, Character];
    const key = thing(sim, VIKTOR, 'shed key');
    // Tom takes it on the Voice's word, from the sleeper's pocket.
    place(viktor, 1, 4, 5);
    place(sim.characters[HANA]!, -1, 8, 9);
    asleep(sim, viktor, find(sim, 'double_bed'));
    fate(sim, 0.05);
    expect(preview(sim, tom, type(sim, tom, 'take', 'shed'))).toBe('Tom thinks Viktor has it, and will try his pocket while he sleeps.');
    say(sim, tom, 'take', 'shed');
    runUntil(sim, () => has(tom, key), HOUR, 'the key taken');
    expect(sim.deeds.some((d) => d.what === 'took' && d.by === TOM && d.thing === key.id)).toBe(true);
    sim.run(5 * MINUTE);
    expect(tom.quest).toBeNull();
    // Viktor wakes, misses it, and asks Tom, who lies.
    sim.enqueue({ type: 'walk-to-tile', character: VIKTOR, target: { level: 1, x: 5, y: 5 } });
    runUntil(sim, () => !viktor.pose.asleep && viktor.route.length === 0, HOUR, 'Viktor up');
    place(tom, 1, 6, 5);
    place(sim.characters[HANA]!, -1, 8, 9);
    keyMissing(sim, viktor, 'shed');
    runUntil(sim, () => sim.said.some((u) => u.speaker === TOM && acts(u) === 'Disagree:dunno'), HOUR, 'Tom lied');
    runUntil(sim, () => viktor.quest === null, 6 * HOUR, 'the search over');
    expect(has(tom, key)).toBe(true);
    expect(sim.countOf('gave-up')).toBe(0);
    expect(viktor.cases.length).toBe(1);
    // A case, not an appeal about where it is: somebody took it.
    expect(sim.appeals.filter((a) => a.kind === 'lost').length).toBe(0);
  });
});

describe('orders about things, from the Voice bar (design 10.2)', () => {
  it('"Give the key to Tom" works: and then the shed opens for Tom', () => {
    const sim = quietFamily();
    apart(sim);
    const [viktor, , , tom] = sim.characters as [Character, Character, Character, Character];
    const key = thing(sim, VIKTOR, 'shed key');
    const tokens = type(sim, viktor, 'give', 'shed', 'to', 'tom');
    expect(sentence(sim, tokens, 'command')).toBe("Give Viktor's shed key to Tom.");
    expect(understand(sim, viktor, tokens)).toEqual({ kind: 'give', item: key.id, to: TOM });
    expect(preview(sim, viktor, tokens)).toBe('Viktor will take it to Tom.');
    const heard = say(sim, viktor, 'give', 'shed', 'to', 'tom');
    expect(acts(heard[0])).toBe('Agree:accept');
    runUntil(sim, () => has(tom, key), HOUR, 'the key given');
    expect(sim.events.some((e) => e.kind === 'gave' && e.text === "Viktor gave Tom his shed key.")).toBe(true);
    expect(holdsKey(tom, 'shed')).toBe(true);
    expect(viktor.keys).not.toContain('shed');
    expect(viktor.keysThought).not.toContain('shed');
    // Given, not taken: nothing to hide.
    expect(sim.deeds.length).toBe(0);
    sim.enqueue({ type: 'walk-to-object', character: TOM, object: find(sim, 'rocket').index });
    runUntil(sim, () => sim.world.roomAtTile(tom.level, Math.floor(tom.x), Math.floor(tom.y))?.id === 'shed', HOUR, 'Tom in the shed');
  });

  it('only what is in their pocket can be given or put away; only what is not, looked for', () => {
    const sim = quietFamily();
    const [viktor, , , tom] = sim.characters as [Character, Character, Character, Character];
    const labels = (c: Character, ...letters: string[]): string[] => suggest(sim, c, type(sim, c, ...letters)).options.map((o) => o.label);
    expect(labels(viktor, 'give')).toEqual(["Viktor's house key", "Viktor's shed key", "Viktor's cabinet key", "Viktor's wallet"]);
    // Tom's pockets are empty: "Give" and "Put" are not offered at all.
    expect(suggest(sim, tom, [], 'give').options.some((o) => o.label === 'Give')).toBe(false);
    expect(suggest(sim, tom, [], 'put').options.some((o) => o.label === 'Put')).toBe(false);
    expect(labels(viktor, 'look', 'for')).not.toContain("Viktor's wallet");
    expect(labels(viktor, 'look', 'for')).toContain("Hana's purse");
    expect(labels(tom, 'look', 'for')).toContain("Viktor's wallet");
  });

  it('"Put ... in ..." puts it away, where everyone who sees knows to find it', () => {
    const sim = quietFamily();
    apart(sim);
    const viktor = sim.characters[VIKTOR]!;
    const wallet = thing(sim, VIKTOR, 'wallet');
    const sideboard = find(sim, 'sideboard');
    say(sim, viktor, 'put', 'wallet', 'in', 'sideboard');
    runUntil(sim, () => wallet.place.at === 'object', HOUR, 'the wallet put away');
    expect(wallet.place).toEqual({ at: 'object', index: sideboard.index });
    expect(thinksAt(viktor, wallet, sim.tick)).toEqual(wallet.place);
    expect(sim.countOf('put')).toBe(1);
  });

  it('a locked cabinet takes nothing from someone without its key', () => {
    const sim = quietFamily();
    apart(sim);
    const ema = sim.characters[EMA]!;
    const tokens = type(sim, ema, 'put', 'wallet', 'in', 'liquor');
    expect(preview(sim, ema, tokens)).toBe('The liquor cabinet is locked, and Ema has no key to it.');
  });

  it('"Where is ...?" is answered from what they believe', () => {
    const sim = quietFamily();
    apart(sim);
    const [viktor, hana, , tom] = sim.characters as [Character, Character, Character, Character];
    expect(sentence(sim, type(sim, hana, 'where', 'is', 'shed'), 'ask')).toBe("Where is Viktor's shed key?");
    expect(say(sim, viktor, 'where', 'is', 'shed')[0]!.text).toMatch(/^I have (it|my shed key)\.$/);
    expect(say(sim, hana, 'where', 'is', 'shed')[0]!.text).toMatch(/has his shed key\.$/);
    expect(say(sim, hana, 'where', 'is', 'purse')[0]!.text).toMatch(/^My purse is in the sideboard\.$/);
    // Tom has never been told about the spare key.
    expect(acts(say(sim, tom, 'where', 'is', 'spare')[0])).toBe('Disagree:dunno');
    expect(sentence(sim, type(sim, hana, 'where', 'are', 'sweets'), 'ask')).toBe("Where are Tom's sweets?");
  });

  it('told where a thing is, they believe it unless they have it in their own pocket', () => {
    const sim = quietFamily();
    apart(sim);
    const [viktor, hana] = sim.characters as [Character, Character];
    const key = thing(sim, VIKTOR, 'shed key');
    expect(preview(sim, viktor, type(sim, viktor, 'shed', 'is in', 'sideboard'))).toBe('Viktor knows better.');
    expect(acts(say(sim, viktor, 'shed', 'is in', 'sideboard')[0])).toBe('Disagree:not-true');
    expect(thinksAt(viktor, key, sim.tick)).toEqual({ at: 'pocket', who: VIKTOR });
    const emaHasIt: VoiceToken[] = [{ t: 'person', id: EMA }, { t: 'w', text: 'has' }, { t: 'thing', id: key.id }];
    expect(sentence(sim, emaHasIt, 'tell')).toBe("Ema has Viktor's shed key.");
    expect(preview(sim, hana, emaHasIt)).toBe('Hana will believe this.');
    sim.enqueue({ type: 'say', character: HANA, words: emaHasIt });
    sim.step();
    expect(thinksAt(hana, key, sim.tick)).toEqual({ at: 'pocket', who: EMA });
    expect(beliefLines(sim, hana)).toContain("Viktor's shed key is in Ema's pocket (the Voice said so) — mistaken");
  });
});

describe('small thefts, and lost and found (design 10.2, 13.4)', () => {
  it('a sweet goes missing from under the bed; its owner counts, and wants to know who', () => {
    const sim = quietFamily();
    apart(sim);
    const [, , ema, tom] = sim.characters as [Character, Character, Character, Character];
    const sweets = thing(sim, TOM, 'sweets');
    place(tom, -1, 8, 10);
    ema.quest = { kind: 'pilfer', item: sweets.id, until: sim.tick + 30 * MINUTE };
    runUntil(sim, () => sweets.count === 7, HOUR, 'a sweet taken');
    const deed = sim.deeds.find((d) => d.what === 'took')!;
    expect(deed).toMatchObject({ by: EMA, thing: sweets.id, some: true });
    expect(isSecret(sim, deed)).toBe(true);
    // Tom comes back to his room, and counts.
    place(ema, 0, 8, 10);
    place(tom, 1, 12, 11);
    runUntil(sim, () => tom.cases.length > 0, HOUR, 'Tom on the case');
    expect(tom.counted[sweets.id]).toBe(7);
  });

  it('nobody helps themself while someone is looking', () => {
    const sim = quietFamily();
    apart(sim);
    const [, , ema, tom] = sim.characters as [Character, Character, Character, Character];
    const sweets = thing(sim, TOM, 'sweets');
    ema.quest = { kind: 'pilfer', item: sweets.id, until: sim.tick + 30 * MINUTE };
    place(tom, 1, 13, 11);
    runUntil(sim, () => ema.quest === null, HOUR, 'given up');
    expect(sweets.count).toBe(8);
    expect(sim.deeds.length).toBe(0);
  });

  it('what slips out of a pocket lies there until someone comes upon it: the kind bring it back', () => {
    const sim = quietFamily();
    apart(sim);
    const [viktor, hana] = sim.characters as [Character, Character];
    place(viktor, 0, 8, 10);
    fate(sim, 0.05);
    maybeDrop(sim, viktor, 1);
    const dropped = sim.items.find((i) => i.place.at === 'floor')!;
    expect(dropped.owner).toBe(VIKTOR);
    expect(thinksAt(viktor, dropped, sim.tick)).toEqual({ at: 'pocket', who: VIKTOR });
    place(viktor, -1, 8, 9);
    place(hana, 0, 8, 11);
    const affinity = viktor.relations[HANA]!.affinity;
    runUntil(sim, () => sim.countOf('returned') > 0, 2 * HOUR, 'returned');
    expect(has(viktor, dropped)).toBe(true);
    expect(viktor.relations[HANA]!.affinity).toBeGreaterThan(affinity);
    expect(sim.deeds.length).toBe(0);
  });

  it('finders keepers, for the less kind: and that is a secret', () => {
    const sim = quietFamily();
    apart(sim);
    const [viktor, , ema] = sim.characters as [Character, Character, Character];
    const wallet = thing(sim, VIKTOR, 'wallet');
    ema.relations[VIKTOR]!.trust = 50;
    moveItem(sim, wallet, { at: 'floor', level: 0, x: 8, y: 10 });
    place(ema, 0, 8, 11);
    fate(sim, 0.05);
    runUntil(sim, () => has(ema, wallet), HOUR, 'the wallet pocketed');
    const deed = sim.deeds.find((d) => d.what === 'took')!;
    expect(deed).toMatchObject({ by: EMA, thing: wallet.id });
    expect(deed.some).toBeUndefined();
    expect(ema.quest).toBeNull();
    expect(has(viktor, wallet)).toBe(false);
  });
});

describe('what stands in the way (design 6.2, 10.2)', () => {
  it('a thing known to be behind a lock is not searched for: the search ends, and what is known stays', () => {
    const sim = quietFamily();
    apart(sim);
    const hana = sim.characters[HANA]!;
    const purse = thing(sim, HANA, 'purse');
    const cabinet: Place = { at: 'object', index: find(sim, 'liquor_cabinet').index };
    moveItem(sim, purse, cabinet);
    learnPlace(sim, hana, purse, cabinet, { kind: 'seen' });
    say(sim, hana, 'look', 'for', 'purse');
    runUntil(sim, () => hana.quest === null, 2 * HOUR, 'the search over');
    expect(sim.events.filter((e) => e.kind === 'refused').map((e) => e.text)).toEqual(['Hana cannot get at her purse: the liquor cabinet is locked.']);
    expect(purse.place).toEqual(cabinet);
    expect(thinksAt(hana, purse, sim.tick)).toEqual(cabinet);
    expect(sim.countOf('gave-up')).toBe(0);
    expect(sim.appeals.length).toBe(0);
  });

  it('nor one in a room there is no way into', () => {
    const sim = quietFamily();
    apart(sim);
    const ema = sim.characters[EMA]!;
    const wallet = thing(sim, EMA, 'wallet');
    const shed: Place = { at: 'floor', level: 0, x: 18, y: 2 };
    moveItem(sim, wallet, shed);
    learnPlace(sim, ema, wallet, shed, { kind: 'seen' });
    // By its token, not its name: "wallet" alone would be Viktor's.
    sim.enqueue({ type: 'say', character: EMA, words: [...type(sim, ema, 'look', 'for'), { t: 'thing', id: wallet.id }] });
    sim.step();
    runUntil(sim, () => ema.quest === null, 2 * HOUR, 'the search over');
    expect(sim.events.filter((e) => e.kind === 'refused').map((e) => e.text)).toEqual(['Ema cannot get at her wallet: there is no way there.']);
    expect(thinksAt(ema, wallet, sim.tick)).toEqual(shed);
    expect(sim.countOf('gave-up')).toBe(0);
  });

  it('pockets hold five things, whoever fills them', () => {
    const sim = quietFamily();
    apart(sim);
    const viktor = sim.characters[VIKTOR]!;
    const purse = thing(sim, HANA, 'purse');
    const jar = thing(sim, null, 'cash jar');
    sim.enqueue({ type: 'move-item', item: purse.id, place: { at: 'pocket', who: VIKTOR } });
    sim.step();
    expect(carried(sim, viktor).length).toBe(5);
    sim.enqueue({ type: 'move-item', item: jar.id, place: { at: 'pocket', who: VIKTOR } });
    sim.step();
    expect(has(viktor, jar)).toBe(false);
    expect(carried(sim, viktor).length).toBe(5);
    // Handed one more, something else is put down: not a key, and not the wallet.
    pocketItem(sim, viktor, jar);
    expect(has(viktor, jar)).toBe(true);
    expect(carried(sim, viktor).length).toBe(5);
    expect(purse.place.at).toBe('floor');
    expect(sim.countOf('dropped')).toBe(1);
  });

  it('a key missed in the middle of something else is looked for when there is time', () => {
    const sim = familySim(1);
    for (const c of sim.characters) c.needs = fullNeeds();
    sim.tick = 3 * HOUR;
    const [viktor, , ema] = sim.characters as [Character, Character, Character];
    const key = thing(sim, VIKTOR, 'shed key');
    moveItem(sim, key, { at: 'pocket', who: EMA });
    // Shut out, he has other things on his mind.
    viktor.quest = { kind: 'get-in', stage: 'ring', rings: 0, next: sim.tick + DAY, until: sim.tick + MINUTE };
    keyMissing(sim, viktor, 'shed');
    expect(viktor.lost).toEqual([key.id]);
    expect(viktor.quest.kind).toBe('get-in');
    runUntil(sim, () => viktor.quest?.kind === 'find' && viktor.quest.item === key.id, 8 * HOUR, 'the key looked for');
    expect(viktor.lost).toEqual([]);
    expect(ema.id).toBe(EMA);
  });

  it('with nobody else in the house there is nobody to give to: the word is not offered', () => {
    const sim = novakSim();
    const viktor = sim.characters[0]!;
    expect(carried(sim, viktor).length).toBeGreaterThan(0);
    expect(suggest(sim, viktor, [], 'give').options.map((o) => sentence(sim, o.tokens))).toEqual([]);
    expect(suggest(sim, viktor, [], 'put').options.length).toBeGreaterThan(0);
  });

  it('shut in the shed without the key, the latch turns from inside; and it is locked again on the night round', () => {
    const sim = familySim(1);
    for (const c of sim.characters) c.needs = fullNeeds();
    sim.tick = 15 * HOUR;
    const viktor = sim.characters[VIKTOR]!;
    const door = sim.world.doors.find((d) => d.id === 'shed-door')!;
    const key = thing(sim, VIKTOR, 'shed key');
    place(viktor, 0, 18, 2);
    expect(door.state).toBe('locked');
    moveItem(sim, key, { at: 'object', index: find(sim, 'sideboard').index });
    runUntil(sim, () => door.state !== 'locked', 30 * MINUTE, 'the latch turned');
    expect(sim.events.some((e) => e.text === 'Viktor was shut in the rocket shed without the key, and turned the latch from inside.')).toBe(true);
    // With the key in his pocket again, he sees to it when he locks up.
    moveItem(sim, key, { at: 'pocket', who: VIKTOR });
    runUntil(sim, () => door.state === 'locked', 6 * HOUR, 'the shed locked again');
    expect(sim.world.roomAtTile(viktor.level, Math.floor(viktor.x), Math.floor(viktor.y))?.id).not.toBe('shed');
  });
});

describe('two days with locks and keys', () => {
  it('the house is locked at night and opened in the morning, nothing is lost, and it all plays the same twice', () => {
    const play = (): Sim => {
      const sim = familySim(3);
      sim.run(2 * DAY);
      return sim;
    };
    const sim = play();
    expect(sim.countOf('locked-up')).toBeGreaterThanOrEqual(1);
    expect(sim.countOf('unlocked')).toBeGreaterThanOrEqual(1);
    // Every thing is somewhere, and the money has only changed hands.
    for (const item of sim.items) {
      if (item.place.at === 'pocket') expect(sim.characters[item.place.who]).toBeDefined();
      if (item.place.at === 'object') expect(sim.world.objects[item.place.index]!.type.holds).toBe(true);
      if (item.place.at === 'floor') expect(sim.world.isWalkable(item.place.level, item.place.x, item.place.y)).toBe(true);
    }
    expect(sim.items.reduce((sum, i) => sum + i.cash, 0)).toBe(157);
    for (const c of sim.characters) {
      expect(c.keys).toEqual([...new Set(carried(sim, c).flatMap((i) => (i.opens ? [i.opens] : [])))].sort());
      expect(carried(sim, c).length).toBeLessThanOrEqual(5);
    }
    const snapshot = sim.snapshot() as { items: unknown[] };
    expect(snapshot.items.length).toBe(sim.items.length);
    expect(JSON.stringify(play().snapshot())).toBe(JSON.stringify(snapshot));
  });
});
