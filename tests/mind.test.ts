import { describe, expect, it } from 'vitest';
import { CLEAN, REPAIR } from '../src/sim/agent/actions.ts';
import type { Character } from '../src/sim/agent/character.ts';
import { appeal, weigh } from '../src/sim/agent/decide.ts';
import { fallSick } from '../src/sim/agent/health.ts';
import { startTask } from '../src/sim/agent/life.ts';
import { CRITICAL, fullNeeds } from '../src/sim/agent/needs.ts';
import { TICKS_PER_DAY, TICKS_PER_GAME_HOUR, TICKS_PER_GAME_MINUTE } from '../src/sim/core/calendar.ts';
import { ACT_ON, SEEN, believed, confidenceNow, findBelief, learn, subjectOfObject, type Belief } from '../src/sim/mind/beliefs.ts';
import { reason } from '../src/sim/mind/concepts.ts';
import { MAX_MEMORIES, attitude, feeling, remember, settle, type Memory, type Recall } from '../src/sim/mind/memory.ts';
import { APART, FEAR_FACTOR, FEAR_FADES_AFTER, MISLED_TRUST, attitudeTo, fearOf, forgivesAfter, grievance, lookInside, see, thinksBroken, thinksEmpty } from '../src/sim/mind/mind.ts';
import type { Sim } from '../src/sim/sim.ts';
import type { WorldObject } from '../src/sim/world/types.ts';
import { beliefLines, desireLines, fearLines, memoryLines, reasoningLine } from '../src/ui/words.ts';
import { familySim, livingSim } from './helpers.ts';

/** "Tom hid the TV remote from Ema. Ema did not find it funny." */
const PRANKED = /^Tom .*Ema.*\. Ema did not find it funny\.$/;
const HOUR = TICKS_PER_GAME_HOUR;
const MINUTE = TICKS_PER_GAME_MINUTE;
const DAY = TICKS_PER_DAY;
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
  if (!done()) throw new Error(`never reached ${what}`);
}

/** Puts one character on a tile. */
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

/** Lets time pass with everyone kept fed and rested, and nobody deciding anything. */
function pass(sim: Sim, ticks: number): void {
  for (let t = 0; t < ticks; t += HOUR) {
    for (const c of sim.characters) {
      c.needs = fullNeeds();
      c.stress = 0;
    }
    sim.run(Math.min(HOUR, ticks - t));
  }
}

/** Every cold shoulder, the first (told of) and the ones after it (not). */
function coldShoulders(sim: Sim): number {
  return sim.events.filter((e) => e.text.endsWith('the cold shoulder.')).length;
}

function belief(subject: string, relation: string, object: string, confidence: number, source: Belief['source'], tick: number): Belief {
  return { subject, relation, object, confidence, source, tick };
}

describe('beliefs', () => {
  it('are learnt, confirmed and corrected', () => {
    const held: Belief[] = [];
    const first = learn(held, belief('object:3', 'works', 'yes', 100, SEEN, 10), 10);
    expect(first).toMatchObject({ news: true, disproved: null });
    // Seeing the same again is no news; it only freshens the belief.
    const again = learn(held, belief('object:3', 'works', 'yes', 100, SEEN, 500), 500);
    expect(again.news).toBe(false);
    expect(held).toHaveLength(1);
    expect(held[0]!.tick).toBe(500);
    // Seeing otherwise proves the old belief wrong.
    const broke = learn(held, belief('object:3', 'works', 'no', 100, SEEN, 900), 900);
    expect(broke.news).toBe(true);
    expect(broke.disproved).toMatchObject({ object: 'yes' });
    expect(held).toHaveLength(1);
    expect(believed(held, 'object:3', 'works', 900)).toBe('no');
    // One belief per matter: another relation is another belief.
    learn(held, belief('object:3', 'holds', 'food', 100, SEEN, 900), 900);
    expect(held).toHaveLength(2);
  });

  it('are not overturned by hearsay weaker than what was seen, but hearsay fills a gap and beats old news', () => {
    const held: Belief[] = [];
    learn(held, belief('object:3', 'works', 'no', 100, SEEN, 0), 0);
    // Told otherwise by someone half trusted, a minute later: not convinced.
    const told = learn(held, belief('object:3', 'works', 'yes', 60, { kind: 'told', by: 2 }, 20), 20);
    expect(told).toMatchObject({ news: false, disproved: null });
    expect(believed(held, 'object:3', 'works', 20)).toBe('no');
    // Three days on, what was seen has faded and the same words go in.
    const later = 3 * DAY;
    expect(confidenceNow(held[0]!, later)).toBeLessThan(60);
    const now = learn(held, belief('object:3', 'works', 'yes', 60, { kind: 'told', by: 2 }, later), later);
    expect(now.news).toBe(true);
    expect(now.disproved).toMatchObject({ object: 'no' });
    expect(held[0]!.source).toEqual({ kind: 'told', by: 2 });
    // Hearsay about something they had no idea of is simply taken in.
    expect(learn(held, belief('object:9', 'holds', 'none', 40, { kind: 'voice' }, later), later).news).toBe(true);
  });

  it('go stale: what was seen holds for a day, then fades until it is no longer acted on', () => {
    const seen = belief('object:1', 'works', 'no', 100, SEEN, 0);
    expect(confidenceNow(seen, DAY)).toBe(100);
    expect(confidenceNow(seen, 2 * DAY)).toBeCloseTo(60);
    expect(confidenceNow(seen, 3 * DAY)).toBeCloseTo(20);
    expect(confidenceNow(seen, 30 * DAY)).toBeCloseTo(20);
    expect(believed([seen], 'object:1', 'works', DAY)).toBe('no');
    // Too old to go by: they would have to go and look.
    expect(believed([seen], 'object:1', 'works', 3 * DAY)).toBeNull();
    expect(20).toBeLessThan(ACT_ON);
    // What was only heard fades from the start.
    const heard = belief('object:1', 'works', 'no', 70, { kind: 'told', by: 1 }, 0);
    expect(confidenceNow(heard, DAY)).toBeLessThan(70);
    expect(findBelief([heard], 'object:1', 'holds')).toBeUndefined();
  });
});

describe('memory', () => {
  const memory = (what: string, actor: number | null, target: number | null, weight: number, tick = 0): Memory => ({ tick, what, actor, target, where: null, weight, source: 'own' });
  const empty = (): Recall => ({ memories: [], routine: {} });

  it('keeps what is significant and merges the routine into counts', () => {
    const recall = empty();
    for (let i = 0; i < 212; i++) expect(remember(recall, memory('chat', 0, 1, 3, i), 0)).toBeNull();
    for (let i = 0; i < 31; i++) remember(recall, memory('chat', 2, 0, 3, i), 0);
    remember(recall, memory('nap', null, null, 5), 0);
    expect(recall.memories).toHaveLength(0);
    // From the owner's point of view: with whom, whoever started it.
    expect(recall.routine).toEqual({ 'chat:1': 212, 'chat:2': 31, nap: 1 });
    const kept = remember(recall, memory('row', 1, 0, -30), 0);
    expect(kept).not.toBeNull();
    expect(recall.memories).toHaveLength(1);
    // Exactly on the line is still routine.
    expect(remember(recall, memory('hug', 1, 0, 20), 0)).toBeNull();
    expect(remember(recall, memory('hug', 1, 0, 21), 0)).not.toBeNull();
  });

  it('fades slowly and never to nothing; an open wrong does not fade, a settled one barely stings', () => {
    const row = memory('row', 1, 0, -40);
    expect(feeling(row, 0)).toBe(-40);
    expect(feeling(row, 14 * DAY)).toBeCloseTo(-40 * 0.65);
    expect(feeling(row, 3000 * DAY)).toBeCloseTo(-40 * 0.3);
    const open = { ...row, open: true };
    expect(feeling(open, 3000 * DAY)).toBe(-40);
    const recall: Recall = { memories: [open], routine: {} };
    expect(settle(recall, 2, 'apology')).toBe(0);
    expect(settle(recall, 1, 'apology')).toBe(1);
    expect(open).toMatchObject({ open: false, settled: 'apology' });
    expect(feeling(open, 0)).toBeCloseTo(-8);
  });

  it('holds a few hundred memories, and lets the faintest go first but never an open wrong', () => {
    const recall = empty();
    remember(recall, { ...memory('prank', 1, 0, -21, 0), open: true }, 0);
    for (let i = 0; i < MAX_MEMORIES + 50; i++) remember(recall, memory('hug', 1, 0, 25 + (i % 40), 10 + i), 0);
    expect(recall.memories).toHaveLength(MAX_MEMORIES);
    expect(recall.memories.some((m) => m.what === 'prank' && m.open)).toBe(true);
    // The weakest of the rest went.
    expect(Math.min(...recall.memories.filter((m) => !m.open).map((m) => m.weight))).toBeGreaterThan(25);
  });

  it('adds up to an attitude: warm with a friend, cold over an open wrong however warm things were', () => {
    const recall = empty();
    expect(attitude(recall, 1, 0, 60, 0).word).toBe('warm');
    expect(attitude(recall, 1, 0, 95, 0).word).toBe('devoted');
    expect(attitude(recall, 1, 0, 5, 0).word).toBe('easy');
    expect(attitude(recall, 1, 0, -30, 0).word).toBe('cool');
    expect(attitude(recall, 1, 0, -80, 0).word).toBe('cold');
    const wrong = remember(recall, { ...memory('prank', 1, 0, -35), open: true }, 0)!;
    const sore = attitude(recall, 1, 0, 60, 0);
    expect(sore.word).toBe('cold');
    expect(sore.grievance).toBe(wrong);
    expect(sore.because).toBe(wrong);
    // What they did to the other weighs on them far less than what was done to them.
    const guilty = empty();
    remember(guilty, memory('prank', 0, 1, -35), 0);
    expect(attitude(guilty, 1, 0, 60, 0)).toMatchObject({ word: 'warm', grievance: null });
    // Nothing held against someone else.
    expect(attitude(recall, 2, 0, 60, 0).word).toBe('warm');
  });
});

describe('the concept table', () => {
  it('is read off the house and what can be done in it', () => {
    const { concepts } = quietFamily();
    expect(concepts.from('fridge', 'is-in')).toEqual(['room:kitchen']);
    expect(concepts.from('fridge', 'holds')).toEqual(['food']);
    expect(concepts.from('fridge', 'allows')).toContain('fridge.snack');
    expect(concepts.from('fridge.snack', 'fixes')).toContain('hunger');
    expect(concepts.from('tv', 'allows')).toContain('tv.watch');
    expect(concepts.from('tv.watch', 'fixes')).toContain('fun');
    // Cooking fixes hunger through the meal it leads to, and needs food to start with.
    expect(concepts.from('stove.cook', 'fixes')).toContain('hunger');
    expect(concepts.from('stove.cook', 'needs')).toEqual(['food']);
    expect(concepts.to('fixes', 'bladder')).toContain('toilet.pee');
    expect(concepts.to('fixes', 'energy')).toEqual(expect.arrayContaining(['double_bed.sleep', 'sofa.nap']));
    expect(concepts.to('is-in', 'room:bathroom')).toEqual(expect.arrayContaining(['toilet', 'shower', 'bathtub']));
    expect(concepts.all.get('fridge')).toMatchObject({ kind: 'object', word: 'fridge' });
    expect(concepts.all.get('hunger')).toMatchObject({ kind: 'need' });
    expect(concepts.all.get('room:kitchen')).toMatchObject({ kind: 'room', word: 'kitchen' });
    // The toilet is a room and a thing; the two are kept apart.
    expect(concepts.all.get('room:toilet')).toMatchObject({ kind: 'room' });
    expect(concepts.all.get('toilet')).toMatchObject({ kind: 'object' });
    expect(concepts.all.get('fridge.snack')).toMatchObject({ kind: 'activity', word: 'having a snack' });
    // Every link leads from one known concept to another.
    for (const link of concepts.links) {
      expect(concepts.all.has(link.from), link.from).toBe(true);
      expect(concepts.all.has(link.to), link.to).toBe(true);
    }
  });

  it('gives a chain of reasons from a need to a place, and another way round what is believed empty', () => {
    const sim = quietFamily();
    const viktor = sim.characters[VIKTOR]!;
    const fridge = find(sim, 'fridge');
    viktor.needs.hunger = 20;
    const first = reason(sim, viktor, 'hunger');
    expect(first.ruledOut).toEqual([]);
    expect(first.chain[0]).toMatchObject({ subject: { kind: 'person', id: VIKTOR }, verb: 'feel', object: { kind: 'thing', id: 'hunger' } });
    expect(first.chain.some((c) => c.verb === 'hold' && c.subject.kind === 'object' && c.subject.type === 'fridge')).toBe(true);
    expect(first.text).toMatch(/^hungry → .+ fixes hunger → the fridge holds food → .+ is in the kitchen$/);

    // He opens the fridge and it is empty.
    fridge.stock = 0;
    lookInside(sim, viktor, fridge);
    const second = reason(sim, viktor, 'hunger');
    expect(second.ruledOut).toEqual(['the fridge is empty']);
    expect(second.object).not.toBeNull();
    expect(second.action!.takes).toBeUndefined();
    expect(second.chain.some((c) => c.verb === 'hold')).toBe(false);
    expect(reasoningLine(sim, viktor)).toContain('(not: the fridge is empty)');
  });
});

describe('what they believe decides what they do', () => {
  it('a false belief sends them to the empty fridge, where they find out and remember who said so', () => {
    const sim = livingSim(2);
    const viktor = sim.characters[VIKTOR]!;
    const fridge = find(sim, 'fridge');
    viktor.needs = fullNeeds();
    sim.tick = 5 * HOUR; // 11:00
    // The fridge is emptied behind his back, and the Voice tells him it is full.
    sim.enqueue({ type: 'set-object', object: fridge.index, stock: 0 });
    sim.enqueue({ type: 'tell', character: VIKTOR, object: fridge.index, relation: 'holds', value: true });
    sim.step();
    expect(fridge.stock).toBe(0);
    expect(findBelief(viktor.beliefs, subjectOfObject(fridge.index), 'holds')).toMatchObject({ object: 'food', source: { kind: 'voice' } });
    expect(sim.events.some((e) => e.kind === 'told' && e.text === 'The Voice told Viktor that the fridge is full.')).toBe(true);
    expect(thinksEmpty(viktor, fridge, sim.tick)).toBe(false);

    // Starving, he goes for the quickest thing he knows of.
    viktor.needs.hunger = 8;
    sim.run(3);
    expect(viktor.task).toMatchObject({ object: fridge.index, action: 'snack', phase: 'going' });
    runUntil(sim, () => sim.countOf('found-out') > 0, HOUR, 'Viktor finding the fridge empty');
    expect(sim.chronicle[sim.chronicle.length - 1]).toMatchObject({ kind: 'found-out', text: 'Viktor found the fridge empty. The Voice had said otherwise.' });
    expect(viktor.needs.hunger).toBeLessThan(10);

    // The belief is corrected, and he remembers who told him.
    expect(findBelief(viktor.beliefs, subjectOfObject(fridge.index), 'holds')).toMatchObject({ object: 'none', source: { kind: 'seen' } });
    expect(thinksEmpty(viktor, fridge, sim.tick)).toBe(true);
    expect(viktor.recall.memories).toHaveLength(1);
    expect(viktor.recall.memories[0]).toMatchObject({ what: 'misled', by: 'voice', target: VIKTOR });
    expect(viktor.moodlets.some((m) => m.id === 'let-down' && m.label === 'found the fridge empty')).toBe(true);
    expect(beliefLines(sim, viktor)).toEqual(['the fridge is empty (saw it)']);

    // So he finds another way to eat: nothing that needs the fridge.
    for (let i = 0; i < 5; i++) {
      for (const option of weigh(sim, viktor)) {
        if (option.object === null) continue;
        const action = sim.catalog.find(sim.world.objects[option.object]!.type.id, option.action)!;
        expect(action.takes, option.label).toBeUndefined();
      }
    }
    runUntil(sim, () => viktor.needs.hunger > 25, 2 * HOUR, 'Viktor eating something else');
    expect(sim.countOf('found-out')).toBe(1);

    // Told again that it is full, he knows better: he saw it himself.
    sim.enqueue({ type: 'tell', character: VIKTOR, object: fridge.index, relation: 'holds', value: true });
    sim.step();
    expect(sim.events.some((e) => e.text === 'The Voice told Viktor that the fridge is full. Viktor knows better.')).toBe(true);
    expect(thinksEmpty(viktor, fridge, sim.tick)).toBe(true);
  });

  it('with nothing to cook, the errand ends at the empty fridge', () => {
    const sim = quietFamily();
    const hana = sim.characters[HANA]!;
    const fridge = find(sim, 'fridge');
    fridge.stock = 1;
    sim.enqueue({ type: 'do', character: HANA, object: find(sim, 'stove').index, action: 'cook' });
    sim.run(2);
    expect(hana.task).toMatchObject({ object: fridge.index, action: 'fetch' });
    // And she will not set out for the stove again for a while.
    expect(hana.avoid[find(sim, 'stove').index]).toBeGreaterThan(sim.tick);
    runUntil(sim, () => hana.task === null, HOUR);
    expect(fridge.stock).toBe(1);
    expect(sim.events.some((e) => e.kind === 'found-out')).toBe(false);
    // One portion is not enough for a meal, but it is there: she does not think the fridge empty.
    expect(thinksEmpty(hana, fridge, sim.tick)).toBe(false);
    // With enough in it, cooking takes two portions.
    fridge.stock = 5;
    sim.enqueue({ type: 'do', character: HANA, object: find(sim, 'stove').index, action: 'cook' });
    runUntil(sim, () => hana.task?.action === 'cook' && hana.task.phase === 'doing', HOUR, 'Hana cooking');
    expect(fridge.stock).toBe(3);
  });

  it('the groceries come every morning, and nobody goes on thinking the fridge is empty', () => {
    const sim = quietFamily();
    const [viktor, hana] = sim.characters as [Character, Character];
    const fridge = find(sim, 'fridge');
    expect(fridge.stock).toBe(fridge.type.stock);
    fridge.stock = 0;
    place(hana, 0, 5, 5);
    place(viktor, 0, 3, 4);
    lookInside(sim, viktor, fridge);
    // Hana, standing by, saw it too.
    expect(thinksEmpty(viktor, fridge, sim.tick)).toBe(true);
    expect(thinksEmpty(hana, fridge, sim.tick)).toBe(true);
    expect(thinksEmpty(sim.characters[TOM]!, fridge, sim.tick)).toBe(false);
    pass(sim, DAY - sim.tick + 1);
    expect(fridge.stock).toBe(fridge.type.stock);
    expect(thinksEmpty(viktor, fridge, sim.tick)).toBe(false);
    expect(thinksEmpty(hana, fridge, sim.tick)).toBe(false);
  });

  it('what broke unseen is noticed by whoever is in the room, and the news travels in a chat', () => {
    const sim = quietFamily();
    const [viktor, , , tom] = sim.characters as [Character, Character, Character, Character];
    const tv = find(sim, 'tv');
    tv.broken = true;
    // Nobody knows.
    expect(thinksBroken(tom, tv, sim.tick)).toBe(false);
    sim.autonomy = true;
    for (const c of sim.characters) c.idleUntil = 100 * HOUR;
    tom.idleUntil = 0;
    tom.needs.fun = 5;
    sim.tick = 4 * HOUR;
    place(tom, 0, 12, 10);
    place(viktor, -1, 8, 9);
    // Standing in the living room, he sees it within the minute.
    sim.run(MINUTE + 1);
    expect(thinksBroken(tom, tv, sim.tick)).toBe(true);
    expect(weigh(sim, tom).some((o) => o.object === tv.index)).toBe(false);
    sim.autonomy = false;
    // Viktor, in the cellar, has no idea, and would not think of mending it.
    expect(thinksBroken(viktor, tv, sim.tick)).toBe(false);
    expect(weigh(sim, viktor).some((o) => o.object === tv.index && o.action === 'repair')).toBe(false);
    sim.enqueue({ type: 'do-to', character: TOM, target: VIKTOR, action: 'chat' });
    runUntil(sim, () => sim.countOf('chat') > 0, 2 * HOUR, 'the chat');
    expect(findBelief(viktor.beliefs, subjectOfObject(tv.index), 'works')).toMatchObject({ object: 'no', source: { kind: 'told', by: TOM } });
    expect(weigh(sim, viktor).some((o) => o.object === tv.index && o.action === 'repair')).toBe(true);
    expect(beliefLines(sim, viktor)).toEqual(['the TV is broken (Tom said so)']);
  });

  it('being told something false costs the teller trust when it comes out', () => {
    const sim = quietFamily();
    const [viktor, , , tom] = sim.characters as [Character, Character, Character, Character];
    const tv = find(sim, 'tv');
    // Tom saw it broken; it was mended since, and he passes on the old news.
    tv.broken = true;
    see(sim, tom, tv);
    tv.broken = false;
    sim.enqueue({ type: 'do-to', character: TOM, target: VIKTOR, action: 'chat' });
    runUntil(sim, () => sim.countOf('chat') > 0, 2 * HOUR, 'the chat');
    expect(thinksBroken(viktor, tv, sim.tick)).toBe(true);
    expect(beliefLines(sim, viktor)).toEqual(['the TV is broken (Tom said so) — mistaken']);
    const trust = viktor.relations[TOM]!.trust;
    // Viktor walks into the living room and sees for himself.
    place(viktor, 0, 12, 10);
    sim.run(MINUTE + 1);
    expect(thinksBroken(viktor, tv, sim.tick)).toBe(false);
    expect(sim.chronicle[sim.chronicle.length - 1]).toMatchObject({ kind: 'found-out', text: 'Viktor saw that the TV works after all. Tom had said otherwise.' });
    expect(viktor.relations[TOM]!.trust).toBeCloseTo(trust - MISLED_TRUST, 1);
    expect(viktor.recall.memories.some((m) => m.what === 'misled' && m.actor === TOM)).toBe(true);
  });
});

describe('beliefs gone stale', () => {
  it('news of a mending is believed over an older sighting, from anyone trusted at all', () => {
    const sim = quietFamily();
    const [viktor, , , tom] = sim.characters as [Character, Character, Character, Character];
    const toilet = find(sim, 'toilet', 0);
    toilet.broken = true;
    see(sim, tom, toilet);
    see(sim, viktor, toilet);
    sim.run(10 * MINUTE);
    // Viktor mends it; Tom was not there.
    toilet.broken = false;
    see(sim, viktor, toilet);
    expect(thinksBroken(tom, toilet, sim.tick)).toBe(true);
    sim.enqueue({ type: 'do-to', character: VIKTOR, target: TOM, action: 'chat' });
    runUntil(sim, () => sim.countOf('chat') > 0, 2 * HOUR, 'the chat');
    expect(thinksBroken(tom, toilet, sim.tick)).toBe(false);
    expect(findBelief(tom.beliefs, subjectOfObject(toilet.index), 'works')).toMatchObject({ object: 'yes', source: { kind: 'told', by: VIKTOR } });
    tom.needs.bladder = 5;
    sim.autonomy = true;
    expect(weigh(sim, tom).some((o) => o.object === toilet.index && o.action === 'pee')).toBe(true);
    // The other way round it does not work: old news does not beat a fresh sighting.
    expect(learn([belief('object:3', 'works', 'no', 100, SEEN, 100)], belief('object:3', 'works', 'yes', 70, { kind: 'told', by: 2 }, 200), 200).news).toBe(false);
    expect(learn([belief('object:3', 'works', 'no', 100, SEEN, 100)], belief('object:3', 'works', 'yes', 70, { kind: 'told', by: 2 }, 200), 200, true).news).toBe(true);
    // Not from someone they do not trust at all.
    expect(learn([belief('object:3', 'works', 'no', 100, SEEN, 100)], belief('object:3', 'works', 'yes', ACT_ON - 1, { kind: 'told', by: 2 }, 200), 200, true).news).toBe(false);
  });

  it('someone who thinks a mended thing is broken goes to mend it, and sees that it works', () => {
    const sim = quietFamily();
    const viktor = sim.characters[VIKTOR]!;
    const tv = find(sim, 'tv');
    tv.broken = true;
    see(sim, viktor, tv);
    tv.broken = false;
    place(viktor, -1, 8, 9);
    sim.autonomy = true;
    for (const c of sim.characters) c.idleUntil = sim.tick + 100 * HOUR;
    const options = weigh(sim, viktor);
    expect(options.filter((o) => o.object === tv.index).map((o) => o.action)).toEqual(['repair']);
    expect(startTask(sim, viktor, tv, REPAIR, false, 'it is broken')).toBe(true);
    runUntil(sim, () => viktor.task === null, HOUR, 'Viktor at the TV');
    expect(thinksBroken(viktor, tv, sim.tick)).toBe(false);
    expect(sim.countOf('repaired')).toBe(0);
    expect(weigh(sim, viktor).some((o) => o.object === tv.index && o.action === 'repair')).toBe(false);
  });

  it('waiting outside a bathroom, nobody knows that the toilet broke: one wait, not seventy', () => {
    const sim = quietFamily();
    const [viktor, hana] = sim.characters as [Character, Character];
    const shower = find(sim, 'shower', 1);
    const toilet = find(sim, 'toilet', 1);
    sim.enqueue({ type: 'do', character: VIKTOR, object: shower.index, action: 'shower' });
    runUntil(sim, () => viktor.task?.phase === 'doing', HOUR, 'Viktor in the shower');
    toilet.broken = true;
    hana.needs.bladder = 5;
    expect(startTask(sim, hana, toilet, sim.catalog.find('toilet', 'pee')!, false, 'bursting')).toBe(true);
    expect(hana.task).toMatchObject({ phase: 'waiting' });
    const queued = sim.countOf('queued') + sim.countOf('queue');
    sim.run(5 * MINUTE);
    expect(hana.task).toMatchObject({ phase: 'waiting', action: 'pee' });
    expect(sim.countOf('queued') + sim.countOf('queue')).toBe(queued);
    // Her turn comes; she goes in, finds it broken, and knows.
    runUntil(sim, () => thinksBroken(hana, toilet, sim.tick), 2 * HOUR, 'Hana finding out');
    expect(sim.events.some((e) => e.kind === 'found' && e.text === 'Hana found the toilet broken.')).toBe(true);
    expect(hana.task).toBeNull();
  });
});

describe('meeting again', () => {
  /** Tom plays a prank on Ema that she does not find funny. */
  function prankEma(sim: Sim): void {
    const ema = sim.characters[EMA]!;
    ema.stress = 60;
    sim.enqueue({ type: 'do-to', character: TOM, target: EMA, action: 'prank' });
    runUntil(sim, () => sim.countOf('prank') > 0, 2 * HOUR, 'the prank');
    ema.stress = 0;
  }

  /** Sends the two to opposite ends of the house, out of each other's sight. */
  function part(sim: Sim): void {
    place(sim.characters[TOM]!, 0, 1, 14);
    place(sim.characters[EMA]!, 1, 12, 5);
    place(sim.characters[VIKTOR]!, -1, 8, 9);
    place(sim.characters[HANA]!, 0, 13, 5);
  }

  it('someone wronged on Monday greets the culprit coldly on Thursday', () => {
    const sim = quietFamily();
    const [, , ema, tom] = sim.characters as [Character, Character, Character, Character];
    expect(sim.date.weekday).toBe('Monday');
    prankEma(sim);
    // What the prank was is made up on the spot: salt in the breakfast, a rubber spider.
    expect(sim.chronicle.some((e) => e.kind === 'prank' && PRANKED.test(e.text))).toBe(true);
    const wrong = grievance(ema, TOM)!;
    expect(wrong).toMatchObject({ what: 'prank', actor: TOM, target: EMA, open: true });
    expect(attitudeTo(sim, ema, tom).word).toBe('cold');
    expect(desireLines(ema)).toEqual(['to get even with Tom']);
    expect(memoryLines(sim, ema)).toEqual([expect.stringMatching(new RegExp(`${PRANKED.source.slice(0, -1)} Not settled\\.$`))]);

    part(sim);
    pass(sim, 3 * DAY);
    expect(sim.date.weekday).toBe('Thursday');
    expect(sim.countOf('snubbed')).toBe(0);
    expect(grievance(ema, TOM)).toBe(wrong);

    // Thursday: Tom walks into her room.
    place(tom, 1, 12, 4);
    sim.run(MINUTE + 1);
    const snub = sim.chronicle[sim.chronicle.length - 1]!;
    expect(snub).toMatchObject({ kind: 'snubbed', character: EMA, person: TOM, text: 'Ema gave Tom the cold shoulder.' });
    // Kept as a thought, with the old matter as its reason, for speech to tell later.
    expect(snub.thought).toMatchObject({
      act: 'Greet',
      tone: 'cold',
      link: 'because',
      content: { subject: { kind: 'person', id: EMA }, verb: 'greet', object: { kind: 'person', id: TOM } },
      reason: { subject: { kind: 'person', id: TOM }, verb: 'prank', object: { kind: 'person', id: EMA } },
    });
    expect(ema.moodlets.some((m) => m.label === 'is still sore at Tom')).toBe(true);
    expect(tom.moodlets.some((m) => m.label === 'got the cold shoulder from Ema')).toBe(true);
    // Tom himself holds nothing against her.
    expect(sim.events.some((e) => e.kind === 'snubbed' && e.character === TOM)).toBe(false);

    // Standing in the same room all afternoon is one meeting, not thirty.
    pass(sim, 2 * HOUR);
    expect(coldShoulders(sim)).toBe(1);
  });

  it('saying sorry settles it, and the next meeting is an ordinary one', () => {
    const sim = quietFamily();
    const [, , ema, tom] = sim.characters as [Character, Character, Character, Character];
    prankEma(sim);
    part(sim);
    pass(sim, APART + HOUR);
    place(tom, 1, 12, 4);
    sim.run(MINUTE + 1);
    expect(sim.countOf('snubbed')).toBe(1);
    // Having felt the cold shoulder, Tom can bring himself to say it.
    sim.autonomy = true;
    expect(weigh(sim, tom).some((o) => o.person === EMA && o.action === 'sorry')).toBe(true);
    sim.autonomy = false;
    const before = ema.relations[TOM]!.affinity;
    sim.enqueue({ type: 'do-to', character: TOM, target: EMA, action: 'sorry' });
    runUntil(sim, () => sim.countOf('sorry') > 0, HOUR, 'the apology');
    expect(sim.chronicle[sim.chronicle.length - 1]).toMatchObject({ kind: 'sorry', text: 'Tom said sorry to Ema.' });
    expect(grievance(ema, TOM)).toBeNull();
    expect(ema.recall.memories[0]).toMatchObject({ what: 'prank', open: false, settled: 'apology' });
    expect(ema.relations[TOM]!.affinity).toBeGreaterThan(before);
    expect(ema.desires.filter((d) => d.kind !== 'hobby')).toEqual([]);
    expect(ema.moodlets.some((m) => m.id === `sore-${TOM}`)).toBe(false);
    expect(memoryLines(sim, ema)).toEqual([expect.stringMatching(new RegExp(`${PRANKED.source.slice(0, -1)} \\(said sorry\\)$`))]);
    part(sim);
    pass(sim, APART + HOUR);
    place(tom, 1, 12, 4);
    sim.run(MINUTE + 1);
    expect(coldShoulders(sim)).toBe(1);
  });

  it('nobody stops for a row on the way to the toilet', () => {
    // Ema has a short fuse: meeting Tom with the prank unsettled, she often has it out there and then.
    const rows = (pressed: boolean): number => {
      let count = 0;
      for (let seed = 1; seed <= 10; seed++) {
        const sim = quietFamily(seed);
        const [, , ema, tom] = sim.characters as [Character, Character, Character, Character];
        prankEma(sim);
        part(sim);
        pass(sim, APART + HOUR);
        sim.autonomy = true;
        for (const c of sim.characters) c.idleUntil = sim.tick + 100 * HOUR;
        if (pressed) {
          ema.needs.bladder = 5;
          ema.alarms.bladder = true;
        }
        place(tom, 1, 12, 4);
        sim.run(MINUTE + 1);
        expect(coldShoulders(sim)).toBe(1);
        if (ema.task?.action === 'row') count++;
      }
      return count;
    };
    expect(rows(false)).toBeGreaterThan(0);
    expect(rows(true)).toBe(0);
  });

  it('getting even settles it too, and the one paid back knows they had it coming', () => {
    const sim = quietFamily();
    const [, , ema, tom] = sim.characters as [Character, Character, Character, Character];
    prankEma(sim);
    // The wish to get even makes a prankster of her for once.
    sim.autonomy = true;
    const options = weigh(sim, ema);
    sim.autonomy = false;
    expect(options.find((o) => o.person === TOM && o.action === 'prank')).toMatchObject({ why: 'getting even with Tom' });
    expect(options.some((o) => o.person === VIKTOR && o.action === 'prank')).toBe(false);
    tom.stress = 60;
    sim.enqueue({ type: 'do-to', character: EMA, target: TOM, action: 'prank' });
    runUntil(sim, () => sim.countOf('prank') > 1, 2 * HOUR, 'the prank back');
    expect(grievance(ema, TOM)).toBeNull();
    expect(ema.recall.memories[0]).toMatchObject({ settled: 'paid-back' });
    expect(sim.chronicle.some((e) => e.kind === 'wish' && e.text === 'Ema got even with Tom.')).toBe(true);
    expect(ema.moodlets.some((m) => m.label === 'did it: get even with Tom')).toBe(true);
    // No feud: Tom has no open wrong to pay back in turn.
    expect(grievance(tom, EMA)).toBeNull();
    expect(tom.desires).toEqual([]);
  });

  it('the kind forgive in a day; a grudge-holder takes weeks', () => {
    const sim = quietFamily();
    const [viktor, hana] = sim.characters as [Character, Character];
    expect(forgivesAfter(hana)).toBe(DAY);
    expect(forgivesAfter(viktor)).toBe(4 * DAY);
    viktor.quirks.push('grudge-holder');
    expect(forgivesAfter(viktor)).toBe(16 * DAY);
    viktor.quirks.pop();

    sim.enqueue({ type: 'do-to', character: VIKTOR, target: HANA, action: 'row' });
    runUntil(sim, () => sim.countOf('row') > 0, 2 * HOUR, 'the row');
    expect(grievance(hana, VIKTOR)).toMatchObject({ what: 'row', open: true });
    // He is her husband: he wants to make it up.
    expect(desireLines(viktor)).toEqual(['to make it up with Hana']);
    place(viktor, -1, 8, 9);
    place(hana, 1, 12, 4);
    pass(sim, DAY + HOUR);
    expect(grievance(hana, VIKTOR)).toBeNull();
    expect(sim.events.some((e) => e.kind === 'forgave' && e.text === 'Hana has forgiven Viktor.')).toBe(true);
    expect(hana.recall.memories.find((m) => m.what === 'row')).toMatchObject({ settled: 'forgiven' });
    expect(viktor.desires.filter((d) => d.kind !== 'hobby')).toEqual([]);
  });

  it('a kindness is remembered and thanked for at the next meeting', () => {
    const sim = quietFamily();
    const [, hana, , tom] = sim.characters as [Character, Character, Character, Character];
    fallSick(sim, tom, 'cold');
    sim.enqueue({ type: 'do-to', character: HANA, target: TOM, action: 'comfort' });
    runUntil(sim, () => sim.countOf('comfort') > 0, 2 * HOUR, 'the comforting');
    expect(tom.recall.memories).toHaveLength(1);
    expect(tom.recall.memories[0]).toMatchObject({ what: 'comfort', actor: HANA, weight: 50 });
    expect(attitudeTo(sim, tom, hana).word).toBe('devoted');
    place(tom, 0, 1, 14);
    place(hana, 1, 12, 4);
    pass(sim, APART + HOUR);
    place(hana, 0, 2, 14);
    sim.run(MINUTE + 1);
    expect(sim.chronicle[sim.chronicle.length - 1]).toMatchObject({ kind: 'thanked', text: 'Tom thanked Hana.' });
    // Once is enough.
    place(hana, 1, 12, 4);
    pass(sim, APART + HOUR);
    place(hana, 0, 2, 14);
    sim.run(MINUTE + 1);
    expect(sim.countOf('thanked')).toBe(1);
    expect(sim.events.some((e) => e.kind === 'greeted' && e.text === 'Tom was glad to see Hana.')).toBe(true);
  });
});

describe('fears', () => {
  it('keep them away from what they dread, and leave the rest alone', () => {
    const sim = quietFamily();
    const [viktor, hana, , tom] = sim.characters as [Character, Character, Character, Character];
    expect(fearLines(tom)).toEqual(['the cellar at night']);
    const shelves = find(sim, 'storage_shelves');
    const hunt = sim.catalog.find('storage_shelves', 'hunt')!;
    // By day the cellar is where the ghosts are hunted; after dark it is where they live.
    sim.tick = 6 * HOUR; // noon
    expect(fearOf(sim, tom, shelves, hunt)).toBeNull();
    expect(fearOf(sim, viktor, shelves, hunt)).toBeNull();
    sim.tick = 14 * HOUR; // 20:00
    expect(fearOf(sim, tom, shelves, hunt)).toMatchObject({ id: 'cellar-night' });

    // Hana will not eat in a filthy kitchen, but she will clean it.
    const fridge = find(sim, 'fridge');
    const snack = sim.catalog.find('fridge', 'snack')!;
    const sink = find(sim, 'sink', 0);
    hana.needs.hunger = 30;
    sim.tick = 6 * HOUR;
    const clean = appeal(sim, hana, fridge, snack)!.score;
    sink.dirt = 90;
    expect(fearOf(sim, hana, fridge, snack)).toMatchObject({ id: 'filthy-kitchen' });
    expect(appeal(sim, hana, fridge, snack)!.score).toBeCloseTo(clean * FEAR_FACTOR);
    expect(fearOf(sim, viktor, fridge, snack)).toBeNull();
    expect(fearOf(sim, hana, find(sim, 'dishwasher'), sim.catalog.find('dishwasher', 'run')!)).toBeNull();
    // Scrubbing the sink or mending the stove is not what she dreads.
    expect(fearOf(sim, hana, sink, CLEAN)).toBeNull();
    expect(fearOf(sim, hana, find(sim, 'stove'), REPAIR)).toBeNull();
    // Cleaning the sink is on her mind, and whatever she likes best is either that or somewhere else.
    const options = weigh(sim, hana);
    expect(options.some((o) => o.object === sink.index && o.action === 'clean')).toBe(true);
    const best = options[0]!;
    expect(best.action === 'clean' || sim.world.roomOf(sim.world.objects[best.object!]!)?.id !== 'kitchen').toBe(true);

    // Viktor dances when nobody is looking.
    const stereo = find(sim, 'stereo');
    const dance = sim.catalog.find('stereo', 'dance')!;
    expect(fearOf(sim, viktor, stereo, dance)).toBeNull();
    place(hana, 0, 12, 10);
    expect(fearOf(sim, viktor, stereo, dance)).toMatchObject({ id: 'dancing' });
    expect(fearOf(sim, viktor, stereo, sim.catalog.find('stereo', 'listen')!)).toBeNull();
  });

  it('cost double when the Voice sends them into one, and fade when faced often enough', () => {
    const sim = quietFamily();
    const tom = sim.characters[TOM]!;
    const shelves = find(sim, 'storage_shelves');
    const stress = (): number => {
      tom.stress = 0;
      tom.task = null;
      sim.enqueue({ type: 'do', character: TOM, object: shelves.index, action: 'look' });
      sim.step();
      return tom.stress;
    };
    sim.tick = 6 * HOUR;
    const byDay = stress();
    sim.tick = 14 * HOUR;
    const byNight = stress();
    expect(byDay).toBeGreaterThan(0);
    expect(byNight).toBeCloseTo(byDay * 2, 1);

    for (let i = 1; i < FEAR_FADES_AFTER; i++) {
      tom.stress = 0;
      sim.tick = 14 * HOUR;
      sim.enqueue({ type: 'do', character: TOM, object: shelves.index, action: 'look' });
      runUntil(sim, () => sim.countOf('feared') === i, 2 * HOUR, `facing it for the ${i}. time`);
      expect(tom.fears[0]!.faced).toBe(i);
      expect(tom.moodlets.some((m) => m.label === 'had to face the cellar at night')).toBe(true);
      runUntil(sim, () => tom.task === null, HOUR);
    }
    expect(sim.chronicle.some((e) => e.kind === 'feared' && e.text === 'Tom faced the cellar at night, scared stiff.')).toBe(true);
    expect(fearLines(tom)).toEqual([`the cellar at night (faced ${FEAR_FADES_AFTER - 1}×)`]);
    tom.stress = 0;
    sim.tick = 14 * HOUR;
    sim.enqueue({ type: 'do', character: TOM, object: shelves.index, action: 'look' });
    runUntil(sim, () => sim.countOf('overcame') > 0, 2 * HOUR, 'getting over it');
    expect(sim.chronicle[sim.chronicle.length - 1]).toMatchObject({ kind: 'overcame', text: 'Tom is no longer afraid of the cellar at night.' });
    expect(tom.fears).toEqual([]);
    expect(tom.moodlets.find((m) => m.id === 'brave-cellar-night')).toMatchObject({ value: 8 });
    expect(fearOf(sim, tom, shelves, sim.catalog.find('storage_shelves', 'hunt')!)).toBeNull();
  });

  it('cost their stress on arrival when night fell after the order was given', () => {
    const order = (tick: number): { stress: number; feared: number } => {
      const sim = quietFamily();
      const tom = sim.characters[TOM]!;
      const shelves = find(sim, 'storage_shelves');
      place(tom, 0, 1, 14);
      sim.tick = tick;
      sim.enqueue({ type: 'do', character: TOM, object: shelves.index, action: 'look' });
      runUntil(sim, () => tom.task?.phase === 'doing', HOUR, 'Tom at the shelves');
      return { stress: tom.stress, feared: sim.countOf('feared') };
    };
    // 12:00: nothing to fear. 18:59: it is dark by the time he gets down there.
    const byDay = order(6 * HOUR);
    const atDusk = order(13 * HOUR - MINUTE);
    expect(byDay.feared).toBe(0);
    expect(atDusk.feared).toBe(1);
    expect(atDusk.stress).toBeGreaterThan(byDay.stress + 6);
  });
});

describe('wishes', () => {
  it('form out of what they love, pull them towards it, and come true with time spent on it', () => {
    const sim = quietFamily();
    const viktor = sim.characters[VIKTOR]!;
    const bench = find(sim, 'workbench');
    const tinker = sim.catalog.find('workbench', 'tinker')!;
    viktor.needs.fun = 40;
    sim.tick = 6 * HOUR;
    const before = appeal(sim, viktor, bench, tinker)!;
    viktor.desires.push({ kind: 'hobby', label: 'get the old radio working', hobby: 'tinkering', need: 2, done: 0, until: sim.tick + 3 * DAY });
    const after = appeal(sim, viktor, bench, tinker)!;
    expect(after.score).toBeCloseTo(before.score + 3);
    expect(after.why).toBe('wants to get the old radio working');
    expect(desireLines(viktor)).toEqual(['to get the old radio working (0.0 of 2 h)']);

    for (let hours = 1; hours <= 2; hours++) {
      viktor.needs = fullNeeds();
      viktor.stress = 0;
      sim.enqueue({ type: 'do', character: VIKTOR, object: bench.index, action: 'tinker' });
      runUntil(sim, () => viktor.task?.phase === 'doing', HOUR, 'Viktor at the bench');
      runUntil(sim, () => viktor.task === null, 2 * HOUR, 'Viktor done tinkering');
      if (hours === 1) expect(viktor.desires[0]).toMatchObject({ done: 1 });
    }
    expect(viktor.desires).toEqual([]);
    expect(sim.chronicle.some((e) => e.kind === 'wish' && e.text === "Viktor's wish came true: to get the old radio working.")).toBe(true);
    expect(viktor.moodlets.find((m) => m.label === 'did it: get the old radio working')).toMatchObject({ value: 12 });
  });

  it('lapse when nothing comes of them, and turn up by themselves in a week of family life', () => {
    const sim = quietFamily();
    const ema = sim.characters[EMA]!;
    ema.desires.push({ kind: 'hobby', label: 'beat the final boss', hobby: 'games', need: 5, done: 0, until: sim.tick + 2 * HOUR });
    pass(sim, 3 * HOUR);
    expect(ema.desires.filter((d) => d.label === 'beat the final boss')).toEqual([]);
    expect(sim.events.some((e) => e.kind === 'wish-lost' && e.text === 'Ema gave up on the wish to beat the final boss.')).toBe(true);
    expect(ema.moodlets.some((m) => m.id === 'wish-lost')).toBe(true);

    // Wishes that come of a hobby, not the wish to get even or to make up.
    const week = familySim(5);
    let wished = 0;
    let came = 0;
    for (let hour = 0; hour < 7 * 24; hour++) {
      const from = week.tick;
      week.run(HOUR);
      for (const e of week.events) {
        if (e.tick < from || e.person !== undefined) continue;
        if (e.kind === 'wished') wished++;
        if (e.kind === 'wish') came++;
      }
    }
    // Measured over seeds 1 to 12: four to twelve wishes come true in a week.
    expect(wished).toBeGreaterThan(2);
    expect(came).toBeGreaterThan(0);
    for (const c of week.characters) expect(c.desires.length).toBeLessThanOrEqual(3);
  });

  it('a lifelong wish does not keep the passing ones from forming', () => {
    const sim = quietFamily();
    const viktor = sim.characters[VIKTOR]!;
    viktor.desires.push({ kind: 'hobby', label: 'launch a rocket that works', hobby: 'rocketry', need: 30, done: 0, until: null });
    let radio = false;
    for (let hour = 0; hour < 40 * 24 && !radio; hour++) {
      pass(sim, HOUR);
      radio = viktor.desires.some((d) => d.hobby === 'tinkering');
    }
    expect(radio).toBe(true);
    expect(viktor.desires.some((d) => d.hobby === 'rocketry')).toBe(true);
  });
});

describe('a week with minds', () => {
  const sim = familySim(8);
  /** The longest run of hours anyone spent with hunger critical. */
  let hungriest = 0;
  /** Cold shoulders between the same two that came closer together than a meeting allows. */
  let crowded = 0;
  let cold = 0;
  {
    const hungry = sim.characters.map(() => 0);
    const last = new Map<string, number>();
    for (let hour = 0; hour < 7 * 24; hour++) {
      const from = sim.tick;
      sim.run(HOUR);
      sim.characters.forEach((c, i) => {
        hungry[i] = c.needs.hunger < CRITICAL ? hungry[i]! + 1 : 0;
        hungriest = Math.max(hungriest, hungry[i]!);
      });
      for (const e of sim.events) {
        if (e.tick < from || !e.text.endsWith('the cold shoulder.')) continue;
        const pair = `${e.character}>${e.person}`;
        if (e.tick - (last.get(pair) ?? -APART) < APART) crowded++;
        last.set(pair, e.tick);
        cold++;
      }
    }
  }

  it('keeps every Chronicle event as a thought that can be told later', () => {
    expect(sim.chronicle.length).toBeGreaterThan(40);
    for (const event of sim.chronicle) {
      expect(event.thought, event.text).toBeDefined();
      expect(event.thought!.content.verb.length, event.text).toBeGreaterThan(0);
      // What wears out breaks by itself; what is kicked or knocked over, somebody broke.
      if (event.kind === 'broke') expect(event.thought!.content).toMatchObject(event.text.endsWith(' broke.') ? { subject: { kind: 'object' } } : { subject: { kind: 'person', id: event.character }, verb: 'break' });
      // Whoever caught someone is the one who did the catching.
      if (event.kind === 'caught') expect(event.thought!.content).toMatchObject({ subject: { kind: 'person', id: event.person }, object: { kind: 'person', id: event.character } });
    }
  });

  it('leaves everyone with memories, a few beliefs, and nobody starved by an empty fridge', () => {
    for (const c of sim.characters) {
      expect(c.recall.memories.length, c.name).toBeGreaterThan(0);
      expect(c.recall.memories.length).toBeLessThanOrEqual(MAX_MEMORIES);
      expect(Object.keys(c.recall.routine).length, c.name).toBeGreaterThan(0);
      // Beliefs are kept only of what is out of the ordinary: a handful, not one per object.
      // Who did what is kept apart: one belief per deed, at most.
      // Where their things are is kept apart too: one belief per thing they know of.
      expect(c.beliefs.filter((b) => b.relation !== 'by' && b.relation !== 'at').length).toBeLessThan(12);
      expect(c.beliefs.filter((b) => b.relation === 'at').length).toBeLessThanOrEqual(sim.items.length);
      expect(c.beliefs.filter((b) => b.relation === 'by').length).toBeLessThanOrEqual(sim.deeds.length);
      // One belief per matter.
      const matters = new Set(c.beliefs.map((b) => `${b.subject}/${b.relation}`));
      expect(matters.size).toBe(c.beliefs.length);
    }
    expect(sim.characters.reduce((n, c) => n + c.beliefs.length, 0)).toBeGreaterThan(0);
    expect(sim.countOf('collapsed')).toBe(0);
    // The fridge runs low now and then, but nobody goes hungry for long.
    expect(hungriest).toBeLessThanOrEqual(4);
    // The cold shoulder is told of once per wrong, and shown once per meeting.
    expect(sim.countOf('snubbed')).toBeLessThan(15);
    expect(cold).toBeGreaterThan(0);
    expect(crowded).toBe(0);
  });
});
