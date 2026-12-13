import { describe, expect, it } from 'vitest';
import type { Character } from '../src/sim/agent/character.ts';
import { rollMishap } from '../src/sim/agent/health.ts';
import { fullNeeds } from '../src/sim/agent/needs.ts';
import { TICKS_PER_DAY, TICKS_PER_GAME_HOUR, TICKS_PER_GAME_MINUTE } from '../src/sim/core/calendar.ts';
import { Rng } from '../src/sim/core/rng.ts';
import { SEEN, findBelief } from '../src/sim/mind/beliefs.ts';
import { grievance } from '../src/sim/mind/mind.ts';
import { CERTAIN, LIE_TRUST, caseOf, commit, deedWhen, isSecret, learnCulprit, minds, noticeBroken, secretsKnown, secretsOf, suspects, thinksDid, verdict, type Deed } from '../src/sim/mind/secrets.ts';
import { person, type Thought } from '../src/sim/mind/thought.ts';
import { intrigueTopics } from '../src/sim/talk/intrigue.ts';
import { forgetOldTalk } from '../src/sim/talk/moves.ts';
import { START_VOICE_TRUST } from '../src/sim/agent/character.ts';
import { VOICE_CAUGHT } from '../src/sim/mind/mind.ts';
import type { Sim } from '../src/sim/sim.ts';
import { comparative } from '../src/sim/talk/grammar.ts';
import { inclined, isRunning, jokeAbout, nicknameOf, selfJoke, tellJoke, thickSkin, wit } from '../src/sim/talk/humour.ts';
import { realise } from '../src/sim/talk/realise.ts';
import { homeworkSubject } from '../src/sim/talk/speech.ts';
import type { Utterance } from '../src/sim/talk/types.ts';
import type { WorldObject } from '../src/sim/world/types.ts';
import { familySim } from './helpers.ts';

const HOUR = TICKS_PER_GAME_HOUR;
const MINUTE = TICKS_PER_GAME_MINUTE;
const DAY = TICKS_PER_DAY;
const VIKTOR = 0;
const HANA = 1;
const EMA = 2;
const TOM = 3;

function find(sim: Sim, type: string): WorldObject {
  const object = sim.world.objects.find((o) => o.type.id === type);
  if (!object) throw new Error(`no ${type}`);
  return object;
}

/** Everyone fed and rested, doing only what they are told, in the middle of the morning. */
function quietFamily(seed = 1): Sim {
  const sim = familySim(seed, false);
  for (const c of sim.characters) c.needs = fullNeeds();
  sim.tick = 4 * HOUR;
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

/** Puts one person on a free tile next to another. */
function beside(sim: Sim, c: Character, other: Character): void {
  const x = Math.floor(other.x);
  const y = Math.floor(other.y);
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
    if (!sim.world.isWalkable(other.level, x + dx, y + dy) || !sim.world.sees(other.level, x + dx + 0.5, y + dy + 0.5, other.x, other.y)) continue;
    if (sim.characters.some((o) => o !== c && o.level === other.level && Math.floor(o.x) === x + dx && Math.floor(o.y) === y + dy)) continue;
    place(c, other.level, x + dx, y + dy);
    return;
  }
  throw new Error(`no room beside ${other.name}`);
}

/** Each in a room of their own, out of sight of the others: cellar, parents' bedroom, Ema's room, Tom's room. */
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
  if (!done()) throw new Error(`never reached ${what}`);
}

function acts(utterance: Utterance): string {
  return utterance.thoughts.map((t) => t.act + (t.kind ? `:${t.kind}` : '')).join('+');
}

/** One whole conversation, started by `a`: what was said in it, greetings left out. */
function chat(sim: Sim, a: number, b: number): Utterance[] {
  const before = sim.countOf('chat');
  const from = sim.saidCount;
  sim.enqueue({ type: 'do-to', character: a, target: b, action: 'chat' });
  // Over when both have said their piece and turned away: not every talk ends as a chat.
  const over = (): boolean => sim.countOf('chat') > before || (sim.saidCount > from + 1 && sim.characters[a]!.talk === null && sim.characters[b]!.talk === null && sim.characters[a]!.task === null);
  runUntil(sim, over, 3 * HOUR, 'the chat');
  sim.run(2 * MINUTE);
  return sim.said.filter((u) => u.id >= from && u.thoughts[0]!.act !== 'Greet');
}

/** Every way a speaker might put the same thoughts. */
function ways(sim: Sim, speaker: Character, listener: Character | null, thoughts: readonly Thought[], n = 800): Set<string> {
  const found = new Set<string>();
  const rng = new Rng(11);
  for (let i = 0; i < n; i++) {
    const spoken = realise(sim, sim.lang!, speaker, thoughts, { listener }, rng);
    if (spoken) found.add(spoken.text);
  }
  return found;
}

/** Tom, alone in the living room, kicks the vase to bits; then he is back in his room as if nothing had happened. */
function vaseBroken(seed: number): { sim: Sim; vase: WorldObject; deed: Deed } {
  const sim = quietFamily(seed);
  const tom = sim.characters[TOM]!;
  const vase = find(sim, 'vase');
  apart(sim);
  place(tom, 0, 12, 10);
  sim.enqueue({ type: 'do', character: TOM, object: vase.index, action: 'kick' });
  runUntil(sim, () => vase.broken, HOUR, 'the kick');
  runUntil(sim, () => tom.task === null, HOUR, 'Tom to be done');
  place(tom, 1, 12, 11);
  return { sim, vase, deed: sim.deeds[0]! };
}

describe('a deed, and who knows of it (docs/design.md section 8.5)', () => {
  it('is not let slip as small talk by the one who did it', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const { sim, deed } = vaseBroken(seed);
      const [, , ema, tom] = sim.characters as [Character, Character, Character, Character];
      // His sister would not mind, and they get on: just the person to tell a story to.
      beside(sim, ema, tom);
      const said = [...chat(sim, TOM, EMA), ...chat(sim, EMA, TOM)];
      expect(said.length, `seed ${seed}`).toBeGreaterThan(1);
      for (const u of said) expect(u.speaker === TOM && /\bI (broke|smashed|bust|wrecked)\b/.test(u.text), `seed ${seed}: ${u.text}`).toBe(false);
      expect(isSecret(sim, deed)).toBe(true);
      expect(thinksDid(ema, deed, sim.tick)).toBeNull();
    }
  });

  it('once known, stays known: who did it is not forgotten as the days go by', () => {
    const { sim, deed } = vaseBroken(1);
    const [viktor, hana, , tom] = sim.characters as [Character, Character, Character, Character];
    learnCulprit(sim, hana, deed, TOM, { kind: 'told', by: TOM }, 100);
    learnCulprit(sim, viktor, deed, TOM, { kind: 'seen' }, 100);
    for (const days of [1, 2, 3, 5]) {
      sim.tick += DAY;
      expect(thinksDid(hana, deed, sim.tick), `after ${days} days`).toBe(TOM);
      expect(thinksDid(viktor, deed, sim.tick), `after ${days} days`).toBe(TOM);
      expect(isSecret(sim, deed)).toBe(false);
      expect(secretsOf(sim, tom)).toEqual([]);
      // Nothing left to own up to, to either of them.
      for (const parent of [hana, viktor]) {
        const keys: string[] = [];
        intrigueTopics(sim, tom, parent, (key) => keys.push(key));
        expect(keys.filter((key) => key.startsWith('ownup:'))).toEqual([]);
      }
    }
  });

  it('says "yesterday" by the calendar: what was done before dawn was done today', () => {
    const sim = quietFamily(1);
    const tom = sim.characters[TOM]!;
    apart(sim);
    // Four in the morning, twenty-two hours into the game's first day.
    sim.tick = 22 * HOUR;
    const deed = commit(sim, tom, 'broke', find(sim, 'vase'));
    sim.tick = 25 * HOUR;
    expect(deedWhen(sim, deed)).toEqual([]);
    sim.tick = 41 * HOUR;
    expect(deedWhen(sim, deed)).toEqual([]);
    // Past midnight.
    sim.tick = 43 * HOUR;
    expect(deedWhen(sim, deed)).toEqual(['yesterday']);
    sim.tick += 2 * DAY;
    expect(deedWhen(sim, deed)).toEqual(['the-other-day']);
  });

  it('costs the Voice its Trust when it named the wrong one', () => {
    const { sim, deed } = vaseBroken(1);
    const [, hana, , tom] = sim.characters as [Character, Character, Character, Character];
    sim.enqueue({ type: 'tell-deed', character: HANA, deed: deed.id, culprit: EMA });
    sim.step();
    expect(thinksDid(hana, deed, sim.tick)).toBe(EMA);
    expect(hana.voiceTrust).toBe(START_VOICE_TRUST);
    // Tom owns up after all.
    learnCulprit(sim, hana, deed, TOM, { kind: 'told', by: tom.id }, 100);
    expect(thinksDid(hana, deed, sim.tick)).toBe(TOM);
    expect(hana.voiceTrust).toBe(START_VOICE_TRUST - VOICE_CAUGHT);
    expect(sim.chronicle.at(-1)).toMatchObject({ kind: 'found-out', text: 'Hana found out that it was Tom who broke the vase. The Voice had said otherwise.' });
    expect(hana.recall.memories.some((m) => m.what === 'misled' && m.by === 'voice')).toBe(true);
  });

  it('done unseen, it is a secret: only the one who did it knows', () => {
    const { sim, vase, deed } = vaseBroken(1);
    const [viktor, hana, ema, tom] = sim.characters as [Character, Character, Character, Character];
    expect(sim.deeds).toHaveLength(1);
    expect(deed).toMatchObject({ what: 'broke', by: TOM, object: vase.index, room: 'living', unseen: true });
    expect(sim.chronicle.some((e) => e.kind === 'broke' && e.text === 'Tom broke the vase. Nobody saw.')).toBe(true);
    expect(isSecret(sim, deed)).toBe(true);
    expect(secretsOf(sim, tom)).toEqual([deed]);
    expect(thinksDid(tom, deed, sim.tick)).toBe(TOM);
    for (const other of [viktor, hana, ema]) {
      expect(thinksDid(other, deed, sim.tick)).toBeNull();
      expect(secretsKnown(sim, other)).toEqual([]);
    }
    // He remembers it, and not fondly.
    expect(tom.recall.memories.some((m) => m.what === 'broke' && m.deed === deed.id && m.weight < 0)).toBe(true);
    // The grown-ups would mind; his sister would not: it is not her vase.
    expect(minds(sim, hana, deed)).toBe(true);
    expect(minds(sim, viktor, deed)).toBe(true);
    expect(minds(sim, ema, deed)).toBe(false);
  });

  it('done in front of a parent, it is no secret, and he is told off there and then', () => {
    const sim = quietFamily(1);
    const [, hana, , tom] = sim.characters as [Character, Character, Character, Character];
    const vase = find(sim, 'vase');
    apart(sim);
    place(tom, 0, 12, 10);
    place(hana, 0, 13, 11);
    const trust = hana.relations[TOM]!.trust;
    sim.enqueue({ type: 'do', character: TOM, object: vase.index, action: 'kick' });
    runUntil(sim, () => vase.broken, HOUR, 'the kick');
    const deed = sim.deeds[0]!;
    expect(deed.unseen).toBe(false);
    expect(isSecret(sim, deed)).toBe(false);
    expect(thinksDid(hana, deed, sim.tick)).toBe(TOM);
    expect(sim.chronicle.some((e) => e.kind === 'broke' && e.text === 'Tom broke the vase. Hana saw it.')).toBe(true);
    expect(sim.chronicle.some((e) => e.kind === 'told-off' && e.text === 'Hana told Tom off for breaking the vase.')).toBe(true);
    expect(hana.relations[TOM]!.trust).toBeLessThan(trust);
    expect(tom.shame).toBeGreaterThan(0);
    const scolding = sim.said.find((u) => u.speaker === HANA && u.to === TOM && acts(u) === 'Accuse');
    expect(scolding).toBeDefined();
    expect(scolding!.text).toMatch(/You (broke|smashed|bust|busted|wrecked) the vase!$/);
    // Nothing to find out: nobody opens a case.
    sim.run(10 * MINUTE);
    expect(hana.cases).toEqual([]);
  });

  it('what wears out is nobody\'s deed, and what is mended is no longer found', () => {
    const { sim, vase, deed } = vaseBroken(2);
    const hana = sim.characters[HANA]!;
    sim.enqueue({ type: 'set-object', object: vase.index, broken: false });
    sim.run(2);
    expect(deed.undone).toBe(true);
    // Broken again by nobody in particular: there is nothing to ask about.
    sim.enqueue({ type: 'set-object', object: vase.index, broken: true });
    place(hana, 0, 13, 10);
    sim.run(5 * MINUTE);
    expect(hana.cases).toEqual([]);
  });

  it('the Voice can reveal a secret, or plant a lie; nobody is talked out of what they saw', () => {
    const { sim, deed } = vaseBroken(1);
    const [viktor, hana, , tom] = sim.characters as [Character, Character, Character, Character];
    sim.enqueue({ type: 'tell-deed', character: HANA, deed: deed.id, culprit: TOM });
    sim.enqueue({ type: 'tell-deed', character: VIKTOR, deed: deed.id, culprit: EMA });
    sim.enqueue({ type: 'tell-deed', character: TOM, deed: deed.id, culprit: EMA });
    sim.run(2);
    expect(thinksDid(hana, deed, sim.tick)).toBe(TOM);
    expect(thinksDid(viktor, deed, sim.tick)).toBe(EMA);
    expect(thinksDid(tom, deed, sim.tick)).toBe(TOM);
    expect(sim.events.some((e) => e.text === 'The Voice told Tom that Ema broke the vase. Tom knows better.')).toBe(true);
    // What the Voice says is hearsay: short of certain.
    expect(findBelief(hana.beliefs, `deed:${deed.id}`, 'by')!.confidence).toBeLessThan(CERTAIN);
    expect(isSecret(sim, deed)).toBe(false);
  });
});

describe('an investigation (docs/design.md section 8.5; docs/implementation.md step 6)', () => {
  /** Hana comes into the living room and finds the pieces. */
  function found(seed: number): { sim: Sim; hana: Character; tom: Character; deed: Deed } {
    const { sim, deed } = vaseBroken(seed);
    const hana = sim.characters[HANA]!;
    place(hana, 0, 13, 10);
    runUntil(sim, () => hana.cases.length > 0, 10 * MINUTE, 'Hana to notice');
    return { sim, hana, tom: sim.characters[TOM]!, deed };
  }

  it('whoever minds and finds the damage wants to know who did it, and says so', () => {
    const { sim, hana, deed } = found(1);
    expect(caseOf(hana, deed)).toMatchObject({ deed: deed.id, asked: [], denied: [], spotted: [] });
    expect(sim.chronicle.some((e) => e.kind === 'case' && e.text === 'Hana found the vase broken, and wants to know who did it.')).toBe(true);
    const outcry = sim.said[sim.said.length - 1]!;
    expect(outcry).toMatchObject({ speaker: HANA, to: null });
    expect(acts(outcry)).toBe('Ask:who');
    expect(outcry.text).toMatch(/[Ww]ho (broke|smashed) the vase\?$/);
    // Ema passes the same pieces and thinks nothing of it.
    const ema = sim.characters[EMA]!;
    place(ema, 0, 12, 10);
    sim.run(5 * MINUTE);
    expect(ema.cases).toEqual([]);
  });

  it('Tom breaks the vase unseen; Hana asks around; someone is accused', () => {
    let accusations = 0;
    let confessions = 0;
    let wrongly = 0;
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const { sim, hana, tom, deed } = found(seed);
      const trust = hana.relations[TOM]!.trust;
      // She asks each of the others in turn.
      for (const other of [VIKTOR, EMA, TOM]) {
        if (!caseOf(hana, deed)) break;
        beside(sim, hana, sim.characters[other]!);
        const said = chat(sim, HANA, other);
        const question = said.find((u) => u.speaker === HANA && acts(u).startsWith('Ask:who'));
        const charge = said.find((u) => u.speaker === HANA && acts(u).startsWith('Accuse'));
        expect(question ?? charge, `seed ${seed}: Hana to ${sim.characters[other]!.name}`).toBeDefined();
        if (question) expect(question.text).toMatch(/[Ww]ho (broke|smashed) the vase\?$/);
      }
      expect(sim.countOf('asked'), `seed ${seed}`).toBeGreaterThan(0);
      // Nobody owned up: she settles on whoever fits best, and has it out with them.
      for (let round = 0; round < 3 && caseOf(hana, deed); round++) {
        const suspect = verdict(sim, hana, caseOf(hana, deed)!);
        expect(suspect, `seed ${seed}: a suspect`).not.toBeNull();
        beside(sim, hana, suspect!);
        const said = chat(sim, HANA, suspect!.id);
        const charge = said.find((u) => u.speaker === HANA && acts(u) === 'Accuse');
        expect(charge, `seed ${seed}: the accusation`).toBeDefined();
        expect(charge!.text).toMatch(/You (broke|smashed) the vase!$/);
      }
      // One way or another it is over: Tom owned up, or someone stands accused.
      expect(caseOf(hana, deed), `seed ${seed}`).toBeNull();
      const accused = sim.chronicle.filter((e) => e.kind === 'accused');
      const owned = sim.chronicle.filter((e) => e.kind === 'confessed' || (e.kind === 'accused' && e.text.endsWith('Tom owned up.')));
      accusations += accused.length > 0 ? 1 : 0;
      confessions += owned.length > 0 ? 1 : 0;
      wrongly += accused.some((e) => e.text.includes('Wrongly')) ? 1 : 0;
      expect(accused.length + owned.length, `seed ${seed}`).toBeGreaterThan(0);
      if (thinksDid(hana, deed, sim.tick) === TOM) {
        // Found out: no secret any more, and it has cost him.
        expect(secretsOf(sim, tom)).toEqual([]);
        expect(hana.relations[TOM]!.trust).toBeLessThan(trust);
        expect(sim.chronicle.some((e) => e.kind === 'told-off' && e.character === TOM)).toBe(true);
      }
    }
    // Over eight tellings both ways out come up: he owns up, and someone is accused.
    expect(accusations).toBeGreaterThan(0);
    expect(confessions).toBeGreaterThan(0);
    expect(accusations + confessions).toBeGreaterThanOrEqual(8);
    expect(wrongly).toBeLessThan(8);
  });

  it('by itself, with everyone living their lives, it comes out within two days', () => {
    let solved = 0;
    for (const seed of [1, 2, 3, 4]) {
      const sim = familySim(seed);
      sim.run(3 * HOUR);
      const tom = sim.characters[TOM]!;
      const vase = find(sim, 'vase');
      // Tom knocks it over while nobody is looking.
      vase.broken = true;
      const deed = commit(sim, tom, 'broke', vase);
      deed.unseen = true;
      for (const other of sim.characters) {
        if (other === tom) continue;
        other.beliefs = other.beliefs.filter((b) => b.subject !== `deed:${deed.id}`);
        other.recall.memories = other.recall.memories.filter((m) => m.deed !== deed.id);
      }
      sim.run(2 * DAY);
      const kinds = sim.chronicle.filter((e) => /the vase/.test(e.text)).map((e) => e.kind);
      expect(kinds, `seed ${seed}`).toContain('case');
      if (kinds.includes('accused') || kinds.includes('confessed') || kinds.includes('told-off')) solved++;
    }
    expect(solved).toBeGreaterThanOrEqual(3);
  });

  it('goes by who was seen where: whoever was seen in the room fits better', () => {
    const { sim, hana, deed } = found(3);
    const before = suspects(sim, hana, deed);
    const ema = before.find((s) => s.who.id === EMA)!.score;
    // Viktor says he saw Ema in the living room at the time.
    hana.seenAt[EMA] = [{ tick: deed.tick, room: 'living', by: VIKTOR }];
    const after = suspects(sim, hana, deed);
    expect(after.find((s) => s.who.id === EMA)!.score).toBeGreaterThan(ema + 10);
    expect(after[0]!.who.id).toBe(EMA);
  });

  it('a case nobody solves is given up after a day', () => {
    const { sim, hana, deed } = found(1);
    sim.run(DAY + 2 * HOUR);
    expect(caseOf(hana, deed)).toBeNull();
    expect(sim.chronicle.some((e) => e.kind === 'unsolved' && e.text === 'Hana never found out who broke the vase.')).toBe(true);
  });
});

describe('lies (docs/design.md section 8.5)', () => {
  it('a lie that comes out costs Trust sharply, and is an open wrong', () => {
    let lied = 0;
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]) {
      const { sim, deed } = vaseBroken(seed);
      const [, hana, , tom] = sim.characters as [Character, Character, Character, Character];
      // He would rather not say.
      tom.personality.kindness = 10;
      place(hana, 0, 13, 10);
      runUntil(sim, () => hana.cases.length > 0, 10 * MINUTE, 'Hana to notice');
      place(hana, 1, 13, 11);
      const said = chat(sim, HANA, TOM);
      const denial = said.find((u) => u.speaker === TOM && acts(u).startsWith('Deny'));
      // He said it was not him, and she took his word for it.
      if (!denial || sim.countOf('lie') > 0 || thinksDid(hana, deed, sim.tick) === TOM) continue;
      lied++;
      const trust = hana.relations[TOM]!.trust;
      // Hearsay does not show him up: she may believe it, but it proves nothing.
      sim.enqueue({ type: 'tell-deed', character: HANA, deed: deed.id, culprit: TOM });
      sim.run(2);
      expect(sim.countOf('lie')).toBe(0);
      // Then she finds the proof: a piece of the vase under his bed.
      learnCulprit(sim, hana, deed, TOM, SEEN, 100);
      expect(sim.chronicle.some((e) => e.kind === 'lie' && e.text === 'Hana found out that Tom lied about breaking the vase.'), `seed ${seed}`).toBe(true);
      expect(hana.relations[TOM]!.trust).toBeLessThanOrEqual(trust - LIE_TRUST);
      expect(grievance(hana, TOM)).toMatchObject({ what: 'lied', actor: TOM, open: true });
      expect(caseOf(hana, deed)).toBeNull();
    }
    expect(lied).toBeGreaterThan(1);
  });

  it('a denial seen through is pressed, and the lie is held against the liar', () => {
    let spotted = 0;
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]) {
      const { sim } = vaseBroken(seed);
      const [, hana, , tom] = sim.characters as [Character, Character, Character, Character];
      tom.personality.kindness = 10;
      place(hana, 0, 13, 10);
      runUntil(sim, () => hana.cases.length > 0, 10 * MINUTE, 'Hana to notice');
      place(hana, 1, 13, 11);
      const trust = hana.relations[TOM]!.trust;
      const said = chat(sim, HANA, TOM);
      const pressed = said.findIndex((u) => u.speaker === HANA && acts(u) === 'Accuse:admit');
      if (pressed < 0) continue;
      spotted++;
      expect(acts(said[pressed - 1]!)).toMatch(/^Deny/);
      expect(sim.chronicle.some((e) => e.kind === 'lie' && e.character === TOM), `seed ${seed}`).toBe(true);
      expect(hana.relations[TOM]!.trust).toBeLessThanOrEqual(trust - LIE_TRUST);
      expect(grievance(hana, TOM)).toMatchObject({ what: 'lied', actor: TOM, open: true });
    }
    expect(spotted).toBeGreaterThan(0);
  });

  it('"I already did my homework": believed for now, and found out in the evening', () => {
    let lies = 0;
    let caught = 0;
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) {
      const sim = quietFamily(seed);
      const [, hana, ema] = sim.characters as [Character, Character, Character];
      const desk = find(sim, 'computer_desk');
      apart(sim);
      sim.tick = 10 * HOUR;
      ema.homework = 'due';
      ema.needs.fun = 20;
      place(ema, 1, 7, 5);
      ema.asking = { object: desk.index, action: 'play' };
      const said = chat(sim, EMA, HANA);
      const claim = said.find((u) => u.speaker === EMA && acts(u) === 'Inform' && /done/.test(u.text));
      if (!claim) continue;
      lies++;
      expect(ema.homework).toBe('due');
      const belief = findBelief(hana.beliefs, homeworkSubject(EMA), 'homework');
      if (sim.chronicle.some((e) => e.kind === 'lie')) {
        // Seen through on the spot.
        caught++;
        continue;
      }
      expect(belief, `seed ${seed}`).toMatchObject({ object: 'done', source: { kind: 'told', by: EMA } });
      const trust = hana.relations[EMA]!.trust;
      // Eight in the evening: Hana looks in the schoolbag. She does not miss much.
      ema.homework = 'due';
      runUntil(sim, () => sim.tick % DAY === 14 * HOUR + 1, DAY, 'the evening');
      if (!sim.chronicle.some((e) => e.kind === 'lie')) continue;
      caught++;
      expect(sim.chronicle.some((e) => e.text === 'Hana found out that Ema lied about the homework.')).toBe(true);
      expect(hana.relations[EMA]!.trust).toBeCloseTo(trust - LIE_TRUST, 0);
      expect(findBelief(hana.beliefs, homeworkSubject(EMA), 'homework')).toMatchObject({ object: 'due' });
    }
    expect(lies).toBeGreaterThan(1);
    expect(caught).toBeGreaterThan(0);
  });
});

describe('an accusation denied (docs/design.md section 8.5)', () => {
  it('leaves the accuser believing it: the matter is closed, and not opened again', () => {
    let denials = 0;
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const { sim, vase, deed } = vaseBroken(seed);
      const [, hana, , tom] = sim.characters as [Character, Character, Character, Character];
      // A hard little liar, for once.
      tom.personality.kindness = 20;
      tom.attributes.willpower = 9;
      noticeBroken(sim, hana, vase);
      learnCulprit(sim, hana, deed, TOM, { kind: 'told', by: EMA }, 65);
      expect(verdict(sim, hana, caseOf(hana, deed)!)).toBe(tom);
      beside(sim, hana, tom);
      const said = chat(sim, HANA, TOM);
      const charge = said.findIndex((u) => u.speaker === HANA && acts(u) === 'Accuse');
      expect(charge, `seed ${seed}`).toBeGreaterThanOrEqual(0);
      expect(deed.accused).toMatchObject([{ by: HANA, whom: TOM }]);
      if (!acts(said[charge + 1]!).startsWith('Deny')) continue;
      denials++;
      expect(sim.chronicle.some((e) => e.kind === 'accused' && e.text === 'Hana accused Tom of breaking the vase. Tom denied it.')).toBe(true);
      expect(caseOf(hana, deed)).toBeNull();
      expect(thinksDid(hana, deed, sim.tick)).toBe(TOM);
      expect(isSecret(sim, deed)).toBe(false);
      // Coming upon the pieces again changes nothing.
      const cases = sim.countOf('case');
      noticeBroken(sim, hana, vase);
      expect(caseOf(hana, deed)).toBeNull();
      expect(sim.countOf('case')).toBe(cases);
    }
    expect(denials).toBeGreaterThan(0);
  });
});

describe('gossip and blackmail (docs/design.md section 8.5)', () => {
  it('a story told wrong is let stand by the one whose secret it is', () => {
    const { sim, deed } = vaseBroken(1);
    const [viktor, , , tom] = sim.characters as [Character, Character, Character, Character];
    // Viktor has heard that it was Ema.
    const memory = tom.recall.memories.find((m) => m.deed === deed.id)!;
    viktor.recall.memories.push({ ...memory, actor: EMA, source: 'told', by: HANA, weight: -10, light: true, drift: 1, clause: { ...memory.clause!, subject: person(EMA) } });
    beside(sim, viktor, tom);
    const said = chat(sim, VIKTOR, TOM);
    const tale = said.findIndex((u) => u.speaker === VIKTOR && acts(u) === 'Inform:gossip');
    expect(tale).toBeGreaterThanOrEqual(0);
    expect(said[tale]!.text).toMatch(/Ema \w+ (it|the vase)/);
    // No "No. I broke it": he says as little as he can.
    expect(said[tale + 1]).toMatchObject({ speaker: TOM });
    expect(acts(said[tale + 1]!)).toBe('Agree:i-see');
    expect(said.some((u) => u.speaker === TOM && acts(u).startsWith('Disagree'))).toBe(false);
    expect(isSecret(sim, deed)).toBe(true);
    // And Viktor does not tell him the same story again the next day.
    sim.tick += DAY + HOUR;
    const keys: string[] = [];
    intrigueTopics(sim, viktor, tom, (key) => keys.push(key));
    expect(keys.filter((key) => key.startsWith('gossip:'))).toEqual([]);
  });

  it('an old story heard today does not silence the newer ones', () => {
    const { sim, ema } = flood(1);
    const viktor = sim.characters[VIKTOR]!;
    ema.relations[TOM]!.affinity = -20;
    const fresh = ema.recall.memories.find((m) => m.what === 'flooded')!;
    const offered = (): string[] => {
      const keys: string[] = [];
      intrigueTopics(sim, ema, viktor, (key) => keys.push(key));
      return keys.filter((key) => key.startsWith('gossip:'));
    };
    expect(offered()).toEqual([`gossip:flooded@${fresh.tick}`]);
    // Somebody tells her about something from days ago: it goes in after the flood, with its old date.
    sim.tick += 3 * DAY - 2 * HOUR;
    ema.recall.memories.push({ ...fresh, tick: 0, what: 'burnt', actor: HANA, source: 'told', by: TOM, weight: -10, light: true, clause: { subject: person(HANA), verb: 'burn', object: { kind: 'thing', id: 'the:food' }, time: 'past' } });
    expect(offered()).toEqual([`gossip:flooded@${fresh.tick}`]);
  });

  it('what was said long ago is no longer kept note of', () => {
    const sim = quietFamily(1);
    const ema = sim.characters[EMA]!;
    ema.told['1|greet'] = sim.tick;
    ema.told['1|gossip:flooded@40'] = sim.tick - 20 * DAY;
    ema.jokes['cb:flooded@40'] = { times: 1, laughs: 0, last: sim.tick - 40 * DAY };
    ema.jokes['mimic:0'] = { times: 5, laughs: 6, last: sim.tick - 40 * DAY, running: true };
    ema.butt['cb:burnt@40'] = { laughed: 0, hurt: 1 };
    ema.butt['mimic:2'] = { laughed: 1, hurt: 0 };
    forgetOldTalk(ema, sim.tick + 35 * DAY);
    expect(Object.keys(ema.told)).toEqual([]);
    forgetOldTalk(ema, sim.tick);
    ema.told['1|greet'] = sim.tick;
    forgetOldTalk(ema, sim.tick + DAY);
    expect(Object.keys(ema.told)).toEqual(['1|greet']);
    // A running joke is kept, however old; a joke about one mishap goes with the mishap.
    expect(Object.keys(ema.jokes)).toEqual(['mimic:0']);
    expect(Object.keys(ema.butt)).toEqual(['mimic:2']);
  });

  /** Tom floods the bathroom with Ema standing in the door. Only she saw. */
  function flood(seed: number): { sim: Sim; deed: Deed; ema: Character; tom: Character } {
    const sim = quietFamily(seed);
    const [, , ema, tom] = sim.characters as [Character, Character, Character, Character];
    const tub = find(sim, 'bathtub');
    apart(sim);
    place(tom, 1, 9, 5);
    place(ema, 1, 9, 4);
    for (let i = 0; i < 2000 && sim.deeds.length === 0; i++) rollMishap(sim, tom, tub, 'flood');
    const deed = sim.deeds[0]!;
    expect(deed).toMatchObject({ what: 'flooded', by: TOM, room: 'bathroom', unseen: false });
    apart(sim);
    return { sim, deed, ema, tom };
  }

  it('a sister who saw it is in on the secret, and does not go and tell while they get along', () => {
    const { sim, deed, ema } = flood(1);
    const hana = sim.characters[HANA]!;
    expect(isSecret(sim, deed)).toBe(true);
    expect(secretsKnown(sim, ema)).toEqual([deed]);
    ema.relations[TOM]!.affinity = 40;
    place(ema, 1, 7, 5);
    const said = chat(sim, EMA, HANA);
    expect(said.some((u) => acts(u) === 'Inform:gossip')).toBe(false);
    expect(thinksDid(hana, deed, sim.tick)).toBeNull();
  });

  it('told by someone who has it in for the culprit, the story travels, and may change on the way', () => {
    let drifted = 0;
    let told = 0;
    const versions = new Set<string>();
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]) {
      const { sim, deed, ema } = flood(seed);
      const viktor = sim.characters[VIKTOR]!;
      // Ema has fallen out with Tom, so she tells on him; and she is careless with the truth.
      ema.relations[TOM]!.affinity = -20;
      ema.personality.playfulness = 100;
      ema.attributes.perception = 1;
      place(ema, -1, 7, 9);
      const said = chat(sim, EMA, VIKTOR);
      const tale = said.find((u) => u.speaker === EMA && acts(u) === 'Inform:gossip');
      if (!tale) continue;
      told++;
      versions.add(tale.text.replace(/^[^?.]*[?.] /, ''));
      const event = sim.chronicle.find((e) => e.kind === 'gossip')!;
      expect(event.text).toMatch(/^Ema told Viktor: "/);
      const heard = viktor.recall.memories.find((m) => m.source === 'told' && m.by === EMA && m.what === 'flooded');
      expect(heard, `seed ${seed}`).toBeDefined();
      if ((heard!.drift ?? 0) > 0) {
        drifted++;
        expect(event.text).toMatch(/The story has changed in the telling\.$/);
      } else {
        // Told straight, he now knows who it was.
        expect(thinksDid(viktor, deed, sim.tick)).toBe(TOM);
      }
    }
    expect(told).toBeGreaterThan(10);
    expect(drifted).toBeGreaterThan(0);
    expect(drifted).toBeLessThan(told);
    // More than one version of it is going round.
    expect(versions.size).toBeGreaterThan(1);
  });

  it('whoever was there puts a changed story right', () => {
    const { sim, ema } = flood(1);
    const [viktor] = sim.characters as [Character];
    // Viktor has heard a tall version of it from somewhere.
    const memory = ema.recall.memories.find((m) => m.what === 'flooded')!;
    viktor.recall.memories.push({ ...memory, source: 'told', by: HANA, weight: -10, light: true, drift: 1, clause: { ...memory.clause!, object: { kind: 'thing', id: 'the:whole-house' } } });
    viktor.relations[TOM]!.affinity = -30;
    place(viktor, 1, 13, 5);
    const said = chat(sim, VIKTOR, EMA);
    const tale = said.findIndex((u) => u.speaker === VIKTOR && acts(u) === 'Inform:gossip');
    expect(tale).toBeGreaterThanOrEqual(0);
    expect(said[tale]!.text).toMatch(/whole (house|place)/);
    const correction = said[tale + 1]!;
    expect(correction.speaker).toBe(EMA);
    expect(acts(correction)).toBe('Disagree');
    expect(correction.thoughts[0]!.report).toMatchObject({ verb: 'see' });
    expect(correction.text).toMatch(/bathroom/);
    // He tells it right from now on.
    const mine = viktor.recall.memories.find((m) => m.what === 'flooded' && m.source === 'told')!;
    expect(mine.drift).toBe(0);
    expect(mine.clause!.object).toMatchObject({ kind: 'room', id: 'bathroom' });
  });

  it('"Clean the sink, or I tell Mom": the price of silence is paid, or it is not', () => {
    const outcomes = new Set<string>();
    for (const [seed, willpower, kindness] of [
      [1, 4, 55],
      [2, 9, 55],
      [3, 4, 90],
    ] as const) {
      const { sim, deed, ema, tom } = flood(seed);
      const sink = sim.world.objects.find((o) => o.type.id === 'sink' && sim.world.roomOf(o)?.id === 'kitchen')!;
      sink.dirt = 60;
      tom.attributes.willpower = willpower;
      tom.personality.kindness = kindness;
      ema.relations[TOM]!.affinity = 0;
      place(ema, 1, 13, 11);
      const said = chat(sim, EMA, TOM);
      const threat = said.find((u) => u.speaker === EMA && acts(u) === 'Threaten');
      expect(threat, `seed ${seed}`).toBeDefined();
      expect(threat!.text).toMatch(/^(Clean|Tidy up|Scrub|Wipe|Mop) the sink, or I('ll| will) tell (Mom|Dad)\.$/);
      expect(deed.priced).toEqual([EMA]);
      expect(grievance(tom, EMA)).toMatchObject({ what: 'blackmail', open: true });
      const event = sim.chronicle.find((e) => e.kind === 'blackmail')!;
      const answer = said[said.indexOf(threat!) + 1]!;
      if (kindness >= 60) {
        // The kind would rather say it themselves.
        outcomes.add('owns up');
        expect(event.text).toMatch(/Tom would rather own up\.$/);
        expect(tom.ownUp).toMatchObject({ deed: deed.id });
        expect(acts(answer)).toBe('Refuse');
      } else if (willpower > 6) {
        // The strong-willed call the bluff, and she goes and tells.
        outcomes.add('refuses');
        expect(event.text).toMatch(/Tom would not\.$/);
        expect(ema.tellOn).toMatchObject({ deed: deed.id });
        expect(sim.deals).toEqual([]);
        place(ema, 1, 7, 5);
        const telling = chat(sim, EMA, HANA);
        expect(telling.some((u) => u.speaker === EMA && acts(u) === 'Inform:gossip' && /Tom/.test(u.text))).toBe(true);
        expect(thinksDid(sim.characters[HANA]!, deed, sim.tick)).toBe(TOM);
        expect(ema.tellOn).toBeNull();
      } else {
        // The rest pay: off he goes to clean it, and she keeps quiet.
        outcomes.add('pays');
        expect(event.text).toBe('Ema made Tom clean the sink, or she would tell on him for flooding the bathroom.');
        expect(acts(answer)).toBe('Agree:give-in');
        expect(sim.deals).toMatchObject([{ what: 'hush', by: TOM, to: EMA, object: sink.index, deed: deed.id }]);
        // Left to himself, he goes and does it.
        expect(tom.intent).toMatchObject({ object: sink.index, action: 'clean' });
        // (Nobody else is going to do it for him today.)
        for (const other of sim.characters) if (other !== tom) other.personality.neatness = 0;
        sim.autonomy = true;
        runUntil(sim, () => sink.dirt === 0, 3 * HOUR, 'the sink to be cleaned');
        expect(sim.events.some((e) => e.kind === 'cleaned' && e.text === 'Tom cleaned the sink.')).toBe(true);
        runUntil(sim, () => sim.deals.length === 0, 2 * HOUR, 'the deal to be settled');
        expect(sim.countOf('told-on')).toBe(0);
        // Paid for, her silence holds: asked straight out by Mom, she knows nothing.
        expect(deed.priced).toEqual([EMA]);
        expect(ema.tellOn).toBeNull();
        expect(isSecret(sim, deed)).toBe(true);
      }
    }
    expect([...outcomes].sort()).toEqual(['owns up', 'pays', 'refuses']);
  });
});

describe('humour (docs/design.md section 8.6)', () => {
  it('is read off what someone already is', () => {
    const sim = quietFamily();
    const [viktor, hana, ema, tom] = sim.characters as [Character, Character, Character, Character];
    // Ema is the wit of the family; Viktor is not.
    expect(wit(ema)).toBeGreaterThan(wit(hana));
    expect(wit(ema)).toBeGreaterThan(wit(viktor));
    expect(wit(tom)).toBeGreaterThan(wit(viktor));
    expect(sim.characters.map((c) => c.humour.style)).toEqual(['dad', 'dry', 'teasing', 'pranks']);
    // All four joke, the children more readily; someone with neither high spirits nor wit does not.
    for (const c of sim.characters) expect(inclined(c), c.name).toBe(true);
    viktor.personality.playfulness = 20;
    expect(inclined(viktor)).toBe(false);
    hana.attributes.intelligence = 2;
    hana.attributes.creativity = 2;
    expect(inclined(hana)).toBe(false);
    // A bad mood thins the skin.
    const calm = thickSkin(tom, ema);
    tom.mood = -40;
    tom.stress = 60;
    expect(thickSkin(tom, ema)).toBeLessThan(calm - 15);
  });

  it('a callback joke is built from a real mishap someone remembers', () => {
    const sim = quietFamily(1);
    const [, , ema, tom] = sim.characters as [Character, Character, Character, Character];
    const table = find(sim, 'dining_table');
    apart(sim);
    place(tom, 0, 11, 6);
    place(ema, 0, 13, 6);
    // Nothing to tease him with yet but what he is like.
    const before = jokeAbout(sim, ema, tom);
    expect(before === null || !['callback', 'outing', 'nick'].includes(before.kind)).toBe(true);
    // Tom drops his plate, and Ema is there to see it.
    for (let i = 0; i < 2000 && sim.countOf('mishap') === 0; i++) rollMishap(sim, tom, table, 'drop');
    expect(sim.chronicle.some((e) => e.text === 'Tom dropped the plate. Food everywhere.')).toBe(true);
    const memory = ema.recall.memories.find((m) => m.what === 'dropped' && m.actor === TOM)!;
    expect(memory).toMatchObject({ source: 'witnessed', light: true });
    sim.tick += 2 * HOUR;
    const joke = jokeAbout(sim, ema, tom)!;
    expect(joke.key).toBe(`cb:dropped@${memory.tick}`);
    expect(['callback', 'nick']).toContain(joke.kind);
    expect(joke.thoughts[0]).toMatchObject({ act: 'Tease', content: { subject: { kind: 'person', id: TOM }, verb: 'drop', time: 'past' } });
    const said = [...ways(sim, ema, tom, joke.thoughts)];
    expect(said.length).toBeGreaterThan(1);
    if (joke.kind === 'callback') {
      expect(said).toContain('Remember when you dropped the plate?');
      expect(said).toContain('Careful. Do not drop the plate again.');
      for (const text of said) expect(text, text).toMatch(/drop(ped)? the plate/);
    } else {
      for (const text of said) expect(text, text).toContain(joke.nick!);
    }
    // And without the memory there is no such joke.
    ema.recall.memories = ema.recall.memories.filter((m) => m !== memory);
    const without = jokeAbout(sim, ema, tom);
    expect(without === null || !without.key.startsWith('cb:')).toBe(true);
  });

  it('the other kinds are built from what the target is like, and what they always say', () => {
    const sim = quietFamily(1);
    const [viktor, hana, ema, tom] = sim.characters as [Character, Character, Character, Character];
    const kinds = new Map<string, string>();
    for (const [joker, target] of [
      [tom, viktor],
      [ema, viktor],
      [tom, ema],
      [ema, hana],
      [viktor, tom],
    ] as const) {
      for (let i = 0; i < 40; i++) {
        const joke = jokeAbout(sim, joker, target);
        if (!joke) continue;
        const text = realise(sim, sim.lang!, joker, joke.thoughts, { listener: target }, sim.wordRng)?.text;
        if (text) kinds.set(joke.kind, text);
      }
    }
    // Viktor is slow and snores; Ema is messy and lazy; everyone has a catchphrase.
    expect([...kinds.keys()].sort()).toEqual(expect.arrayContaining(['exaggerate', 'mimic', 'worse']));
    expect(kinds.get('mimic')).toMatch(/'(It only needs a new gasket|Chop chop|I am not even joking|Ghost hunters never give up)'/);
    expect(kinds.get('worse')).toMatch(/(slower|messier|untidier|sillier|dafter|more \w+) than/);
    expect(comparative('messy')).toBe('messier');
    expect(comparative('slow')).toBe('slower');
    expect(comparative('ridiculous')).toBe('more ridiculous');
    expect(comparative('big')).toBe('bigger');
  });

  it('a joke at their own expense is made out of their own mishap, and offends nobody', () => {
    const sim = quietFamily(1);
    const [viktor, hana] = sim.characters as [Character, Character];
    const stove = find(sim, 'stove');
    apart(sim);
    place(viktor, 0, 5, 5);
    place(hana, 0, 6, 5);
    expect(selfJoke(sim, viktor)).toBeNull();
    for (let i = 0; i < 2000 && sim.countOf('mishap') === 0; i++) rollMishap(sim, viktor, stove, 'burn');
    const joke = selfJoke(sim, viktor)!;
    expect(joke).toMatchObject({ kind: 'self', topic: 'burnt', harsh: false });
    const said = [...ways(sim, viktor, hana, joke.thoughts)];
    expect(said.some((text) => /^Who burnt the food\? Me\./.test(text))).toBe(true);
    for (const text of said) expect(text, text).toMatch(/burnt the food/);
  });

  it('"Hi, Hungry. I am Dad."', () => {
    const sim = quietFamily(1);
    const [viktor, , , tom] = sim.characters as [Character, Character, Character, Character];
    const thought: Thought = { act: 'Tease', kind: 'dad', tone: 'playful', content: { subject: { kind: 'person', id: TOM }, verb: 'feel', object: { kind: 'thing', id: 'hunger' }, amount: 65 } };
    const said = [...ways(sim, viktor, tom, [thought])];
    expect(said.some((text) => /^Hi, Hungry\. I('m| am) Dad\.$/.test(text))).toBe(true);
    for (const text of said) expect(text, text).toMatch(/^(Hi|Hello), [A-Z][a-z]+\. I('m| am) Dad\./);
  });
});

describe('worked example: a joke that goes wrong (docs/design.md section 8.8)', () => {
  /**
   * Yesterday Tom flooded the bathroom, with Ema and Viktor there to see it.
   * Today all four are in the living room, Ema is bored, and Tom is off for a bath.
   */
  function evening(seed: number, nickname?: string): { sim: Sim; viktor: Character; hana: Character; ema: Character; tom: Character } {
    const sim = quietFamily(seed);
    const [viktor, hana, ema, tom] = sim.characters as [Character, Character, Character, Character];
    const tub = find(sim, 'bathtub');
    apart(sim);
    place(tom, 1, 9, 5);
    place(ema, 1, 9, 4);
    place(viktor, 1, 8, 4);
    for (let i = 0; i < 2000 && sim.deeds.length === 0; i++) rollMishap(sim, tom, tub, 'flood');
    expect(sim.deeds).toHaveLength(1);
    sim.run(5 * MINUTE);
    sim.tick += DAY - (sim.tick % MINUTE);
    for (const c of sim.characters) {
      c.needs = fullNeeds();
      c.stress = 0;
      c.shame = 0;
      c.moodlets = [];
      c.saying = null;
    }
    sim.cues.length = 0;
    place(viktor, 0, 13, 10);
    place(hana, 0, 13, 8);
    place(ema, 0, 11, 10);
    place(tom, 0, 12, 11);
    ema.needs.fun = 30;
    // Thin skin today.
    tom.stress = 35;
    tom.relations[EMA]!.affinity = 30;
    viktor.relations[EMA]!.affinity = 45;
    if (nickname) sim.nicknames.push({ of: TOM, name: nickname, by: EMA, tick: sim.tick - HOUR, from: 'flooded', laughs: 0, stuck: false });
    sim.enqueue({ type: 'do', character: TOM, object: tub.index, action: 'bath' });
    sim.run(2);
    expect(tom.task).toMatchObject({ object: tub.index, action: 'bath' });
    return { sim, viktor, hana, ema, tom };
  }

  it('Ema teases, Viktor laughs, Tom takes offence, and Hana takes his side', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const { sim, viktor, hana, ema, tom } = evening(seed);
      const from = sim.saidCount;
      const shame = tom.shame;
      const affinity = tom.relations[EMA]!.affinity;

      // Ema: bored, a tease, and she remembers the flood. He is off to the very bath he flooded.
      const joke = jokeAbout(sim, ema, tom)!;
      expect(joke, `seed ${seed}`).toMatchObject({ kind: 'outing', topic: 'flooded', apt: true });
      expect(joke.nick).toMatch(/^(Captain|Professor|Sir|King) (Flood|Splash|Puddle)$/);
      // Only thought of so far: it is a nickname once she has said it.
      expect(sim.nicknames).toEqual([]);
      const landing = tellJoke(sim, ema, tom, joke)!;
      expect(sim.nicknames).toMatchObject([{ of: TOM, name: joke.nick, by: EMA, from: 'flooded', stuck: false }]);
      expect(grievance(tom, EMA)).toMatchObject({ what: 'tease', open: true });
      sim.run(40 * MINUTE);
      const said = sim.said.filter((u) => u.id >= from);
      const [tease, answer, word] = said as [Utterance, Utterance, Utterance];

      expect(tease).toMatchObject({ speaker: EMA, to: TOM });
      expect(acts(tease)).toBe('Tease:outing');
      expect(tease.text, `seed ${seed}`).toMatch(new RegExp(`^(Going for a bath( again)?, ${joke.nick}\\?|Look out\\. ${joke.nick} is going for a bath\\.)$`));

      // Viktor likes Ema's jokes, and was there for the flood: he laughs.
      expect(sim.events.some((e) => e.kind === 'laughed' && e.character === VIKTOR), `seed ${seed}`).toBe(true);
      expect(landing.laughers).toBe(1);

      // Tom: thin skin today, an audience, and the flood is a sore spot.
      expect(['hurt', 'cries']).toContain(landing.reaction);
      expect(answer).toMatchObject({ speaker: TOM, to: EMA });
      expect(acts(answer)).toBe('Disagree:offence+Deny:fault');
      expect(tom.shame).toBeGreaterThan(shame);
      expect(tom.relations[EMA]!.affinity).toBeLessThan(affinity + 2);
      expect(sim.chronicle.some((e) => e.kind === 'offended' && e.character === TOM)).toBe(true);
      // Everyone who was there now knows where it hurts.
      for (const who of [ema, viktor, hana]) expect(who.soreSpots[TOM]).toContain('flooded');

      // Hana: kind, and she sees it. She comforts Tom and turns on Ema.
      expect(word).toMatchObject({ speaker: HANA, to: EMA });
      expect(acts(word)).toBe('Request:enough+Request:apologise');
      expect(word.text, `seed ${seed}`).toMatch(/, Ema[.!] .*(Tom|your brother)\.( Now\.)?$/);
      expect(sim.chronicle.some((e) => e.kind === 'sided' && e.text === "Hana took Tom's side against Ema.")).toBe(true);
      expect(tom.moodlets.some((m) => m.id === 'stood-up-for')).toBe(true);

      // And Ema says sorry, or rolls her eyes.
      const last = said[3]!;
      expect(last.speaker).toBe(EMA);
      expect(['Apologise', 'Disagree:dismiss']).toContain(acts(last));
      if (acts(last) === 'Apologise') expect(grievance(tom, EMA)).toBeNull();
    }
  });

  it('can come out in the very words of the design', () => {
    const { sim, hana, ema, tom } = evening(1, 'Captain Flood');
    const joke = jokeAbout(sim, ema, tom)!;
    expect(joke).toMatchObject({ kind: 'outing', nick: 'Captain Flood' });
    expect([...ways(sim, ema, tom, joke.thoughts)]).toContain('Going for a bath, Captain Flood?');
    const offence: Thought[] = [
      { act: 'Disagree', kind: 'offence', tone: 'angry', content: { subject: { kind: 'person', id: TOM }, verb: 'say' } },
      { act: 'Deny', kind: 'fault', tone: 'angry', content: { subject: { kind: 'person', id: TOM }, verb: 'say' } },
    ];
    expect([...ways(sim, tom, ema, offence)]).toContain('Stop it! It was not my fault!');
    const siding: Thought[] = [
      { act: 'Request', kind: 'enough', tone: 'irritated', content: { subject: { kind: 'person', id: EMA }, verb: 'stop' } },
      { act: 'Request', kind: 'apologise', tone: 'irritated', content: { subject: { kind: 'person', id: EMA }, verb: 'apologise-to', object: { kind: 'person', id: TOM } } },
    ];
    expect([...ways(sim, hana, ema, siding, 3000)]).toContain('Enough, Ema. Say sorry to your brother.');
  });

  it('comes out differently when the states are different', () => {
    // In a good mood, among friends, and with nobody watching, he laughs along.
    const { sim, viktor, hana, ema, tom } = evening(2);
    place(viktor, -1, 8, 9);
    place(hana, 1, 4, 4);
    tom.stress = 0;
    tom.mood = 60;
    tom.humour.sore = [];
    tom.personality.calm = 80;
    tom.relations[EMA]!.affinity = 70;
    const joke = jokeAbout(sim, ema, tom)!;
    const landing = tellJoke(sim, ema, tom, joke)!;
    expect(['laughs', 'banter']).toContain(landing.reaction);
    expect(landing.laughers).toBe(0);
    expect(grievance(tom, EMA)).toBeNull();
    expect(sim.countOf('sided')).toBe(0);
    expect(tom.butt[joke.key]).toMatchObject({ laughed: 1, hurt: 0 });

    // Without the memory of the flood there is no such joke to make.
    const other = evening(3);
    other.ema.recall.memories = other.ema.recall.memories.filter((m) => m.what !== 'flooded');
    const without = jokeAbout(other.sim, other.ema, other.tom);
    expect(without === null || without.topic !== 'flooded').toBe(true);

    // And a kind sister would not go there once she knows it hurts.
    const kind = evening(4);
    kind.ema.personality.kindness = 80;
    kind.ema.soreSpots[TOM] = ['flooded'];
    const gentle = jokeAbout(kind.sim, kind.ema, kind.tom);
    expect(gentle === null || gentle.topic !== 'flooded').toBe(true);
  });
});

describe('jokes that stay (docs/design.md section 8.6)', () => {
  it('a nickname that gets laughs sticks, and the Chronicle says who coined it', () => {
    const sim = quietFamily(1);
    const [viktor, hana, ema, tom] = sim.characters as [Character, Character, Character, Character];
    const tub = find(sim, 'bathtub');
    apart(sim);
    place(tom, 1, 9, 5);
    place(ema, 1, 9, 4);
    for (let i = 0; i < 2000 && sim.deeds.length === 0; i++) rollMishap(sim, tom, tub, 'flood');
    place(viktor, 0, 13, 10);
    place(hana, -1, 8, 9);
    place(ema, 0, 11, 10);
    place(tom, 0, 12, 11);
    // He takes it well, and Viktor is easily amused.
    tom.humour.sore = [];
    tom.personality.calm = 90;
    tom.relations[EMA]!.affinity = 80;
    viktor.relations[EMA]!.affinity = 80;
    expect(nicknameOf(sim, tom)).toBeNull();
    for (let day = 0; day < 6 && !nicknameOf(sim, tom); day++) {
      sim.tick += DAY;
      tom.stress = 0;
      tom.shame = 0;
      ema.saying = null;
      const joke = jokeAbout(sim, ema, tom);
      if (joke?.nick) tellJoke(sim, ema, tom, joke);
    }
    const nickname = nicknameOf(sim, tom)!;
    expect(nickname).toMatchObject({ of: TOM, by: EMA, from: 'flooded', stuck: true });
    expect(nickname.name).toMatch(/^(Captain|Professor|Sir|King) (Flood|Splash|Puddle)$/);
    expect(sim.chronicle.some((e) => e.kind === 'nickname' && e.text === `Tom has a nickname now: ${nickname.name}. Ema coined it.`)).toBe(true);
    // Told more than once, and laughed at: by now it is a running joke too, and the log says so once.
    const key = Object.keys(ema.jokes).find((k) => k.startsWith('cb:flooded@'))!;
    for (let day = 0; day < 8; day++) {
      sim.tick += 2 * DAY + HOUR;
      ema.saying = null;
      tom.stress = 0;
      tom.shame = 0;
      const joke = jokeAbout(sim, ema, tom);
      if (joke?.key === key) tellJoke(sim, ema, tom, joke);
    }
    expect(ema.jokes[key]!.laughs).toBeGreaterThanOrEqual(4);
    expect(isRunning(ema, key)).toBe(true);
    expect(sim.chronicle.filter((e) => e.kind === 'running-joke').map((e) => e.text)).toEqual(['Ema has a running joke about Tom.']);
    // Once it has stuck, the others use it too: Viktor could never have coined it, and now it is in his jokes.
    expect(wit(viktor)).toBeLessThan(60);
    const fromDad = new Set<string | undefined>();
    for (let day = 0; day < 12; day++) {
      sim.tick += DAY;
      fromDad.add(jokeAbout(sim, viktor, tom)?.nick);
    }
    expect(fromDad.has(nickname.name)).toBe(true);
    expect(sim.nicknames).toHaveLength(1);
  });

  it('a joke goes stale: told twice to no laughter, it is dropped', () => {
    const sim = quietFamily(1);
    const [, hana, ema] = sim.characters as [Character, Character, Character];
    apart(sim);
    place(ema, 1, 7, 5);
    const told: string[] = [];
    for (let day = 0; day < 6; day++) {
      sim.tick += DAY;
      ema.saying = null;
      hana.stress = 0;
      const joke = jokeAbout(sim, ema, hana);
      if (!joke) continue;
      told.push(joke.key);
      tellJoke(sim, ema, hana, joke);
    }
    // No joke more than twice, unless it has become a family gag.
    for (const key of new Set(told)) {
      const use = ema.jokes[key]!;
      if (use.laughs < 2) expect(told.filter((k) => k === key).length, key).toBeLessThanOrEqual(2);
    }
  });

  it('a prank answered with a prank is a prank war', () => {
    const sim = quietFamily(1);
    const [, , ema, tom] = sim.characters as [Character, Character, Character, Character];
    apart(sim);
    place(ema, 1, 13, 11);
    sim.enqueue({ type: 'do-to', character: TOM, target: EMA, action: 'prank' });
    runUntil(sim, () => sim.countOf('prank') === 1, 2 * HOUR, 'the prank');
    expect(sim.chronicle.find((e) => e.kind === 'prank')!.text).toMatch(/^Tom .+\. Ema (laughed|did not find it funny)\.$/);
    expect(sim.countOf('prank-war')).toBe(0);
    runUntil(sim, () => ema.task === null && tom.task === null, HOUR, 'both to be free');
    sim.enqueue({ type: 'do-to', character: EMA, target: TOM, action: 'prank' });
    runUntil(sim, () => sim.countOf('prank') === 2, 2 * HOUR, 'the answer');
    expect(sim.chronicle.some((e) => e.kind === 'prank-war' && e.text === 'Ema and Tom are in a prank war.')).toBe(true);
    // Once is enough to say so.
    runUntil(sim, () => ema.task === null && tom.task === null, HOUR, 'both to be free');
    sim.enqueue({ type: 'do-to', character: TOM, target: EMA, action: 'prank' });
    runUntil(sim, () => sim.countOf('prank') === 3, 2 * HOUR, 'the third');
    expect(sim.countOf('prank-war')).toBe(1);
  });
});

describe('taking sides (docs/design.md section 8.5)', () => {
  it('a witness to a row joins the side they like better', () => {
    let sided = 0;
    for (const seed of [1, 2, 3, 4]) {
      const sim = quietFamily(seed);
      const [, hana, ema, tom] = sim.characters as [Character, Character, Character, Character];
      apart(sim);
      place(ema, 0, 11, 10);
      place(tom, 0, 12, 10);
      place(hana, 0, 13, 8);
      hana.relations[TOM]!.affinity = 70;
      hana.relations[EMA]!.affinity = 20;
      const stress = ema.stress;
      sim.enqueue({ type: 'do-to', character: EMA, target: TOM, action: 'row' });
      runUntil(sim, () => sim.countOf('row') > 0, 2 * HOUR, 'the row');
      sim.run(10 * MINUTE);
      if (sim.countOf('sided') === 0) continue;
      sided++;
      expect(sim.chronicle.some((e) => e.kind === 'sided' && e.text === "Hana took Tom's side against Ema.")).toBe(true);
      const word = sim.said.find((u) => u.speaker === HANA && u.to === EMA && acts(u).startsWith('Request'));
      expect(word, `seed ${seed}`).toBeDefined();
      expect(acts(word!)).toBe('Request:enough');
      expect(ema.stress).toBeGreaterThan(stress);
      // Only once a row.
      expect(sim.countOf('sided')).toBe(1);
    }
    expect(sided).toBeGreaterThanOrEqual(3);
  });
});

describe('step 6 as a whole', () => {
  it('plays out the same from the same seed, secrets and jokes and all', () => {
    const run = (): string => {
      const sim = familySim(5);
      sim.run(3 * DAY);
      return JSON.stringify({ snapshot: sim.snapshot(), said: sim.said.map((u) => u.text), chronicle: sim.chronicle.map((e) => e.text) });
    };
    expect(run()).toBe(run());
  });

  it('over a fortnight the family has secrets, questions, tales and jokes, and no flood of any of them', { timeout: 120_000 }, () => {
    const totals: Record<string, number> = {};
    for (const seed of [2, 3]) {
      const sim = familySim(seed);
      sim.run(14 * DAY);
      for (const kind of ['case', 'asked', 'accused', 'confessed', 'told-off', 'gossip', 'joke', 'laughed', 'offended', 'lie'] as const) totals[kind] = (totals[kind] ?? 0) + sim.countOf(kind);
      totals.deeds = (totals.deeds ?? 0) + sim.deedCount;
      totals.nicknames = (totals.nicknames ?? 0) + sim.nicknames.length;
      // Every deed still on the books has someone who did it, and beliefs point only at deeds that exist.
      for (const c of sim.characters) {
        for (const belief of c.beliefs) {
          if (belief.relation !== 'by') continue;
          expect(sim.deeds.some((d) => `deed:${d.id}` === belief.subject)).toBe(true);
        }
        expect(c.cases.length).toBeLessThanOrEqual(sim.deeds.length);
      }
      // Jokes are a few a day, not a few an hour.
      expect(sim.countOf('joke')).toBeLessThan(14 * 12);
      expect(sim.cues.length).toBeLessThan(10);
    }
    for (const kind of ['deeds', 'case', 'asked', 'confessed', 'told-off', 'gossip', 'joke', 'laughed', 'offended']) expect(totals[kind], kind).toBeGreaterThan(0);
    expect(totals.accused! + totals.confessed!).toBeGreaterThan(2);
    expect(totals.nicknames).toBeGreaterThan(0);
  });
});
