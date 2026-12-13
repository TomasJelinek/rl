import { describe, expect, it } from 'vitest';
import { START_VOICE_TRUST, type Character } from '../src/sim/agent/character.ts';
import { appeal } from '../src/sim/agent/decide.ts';
import { fullNeeds } from '../src/sim/agent/needs.ts';
import { TICKS_PER_DAY, TICKS_PER_GAME_HOUR, TICKS_PER_GAME_MINUTE } from '../src/sim/core/calendar.ts';
import { Rng } from '../src/sim/core/rng.ts';
import { findBelief, subjectOfObject } from '../src/sim/mind/beliefs.ts';
import { VOICE_CAUGHT, VOICE_RIGHT, lookInside, see } from '../src/sim/mind/mind.ts';
import { commit, isSecret, learnCulprit, thinksDid } from '../src/sim/mind/secrets.ts';
import type { Sim } from '../src/sim/sim.ts';
import type { Utterance } from '../src/sim/talk/types.ts';
import { accepts, chipText, kindOf, sentence, suggest, understand, type VoiceToken } from '../src/sim/voice/grammar.ts';
import { HABIT_MAX, HABIT_STEP, PROMISE_BROKEN, PROMISE_KEPT, VOICE_IGNORED, appealChoices, canJudge, findGone, preview, promiseBonus } from '../src/sim/voice/voice.ts';
import type { WorldObject } from '../src/sim/world/types.ts';
import { voiceLines, voiceTrustWord } from '../src/ui/words.ts';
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
  throw new Error(`never reached ${what}`);
}

/** Types a sentence the way a player would: a few letters of each word, and the first suggestion taken. */
function type(sim: Sim, c: Character, ...letters: string[]): VoiceToken[] {
  const tokens: VoiceToken[] = [];
  for (const typed of letters) {
    const { options } = suggest(sim, c, tokens, typed);
    if (!options[0]) throw new Error(`nothing fits "${typed}" after "${sentence(sim, tokens)}"`);
    tokens.push(...options[0].tokens);
  }
  return tokens;
}

function written(sim: Sim, c: Character, tokens: VoiceToken[]): string {
  return sentence(sim, tokens, kindOf(sim, c, tokens));
}

/** Says it, and gives back what the character said in reply. */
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

describe('the Voice bar: guided typing (design 9.2)', () => {
  it('offers all four kinds of sentence to begin with', () => {
    const sim = quietFamily();
    const tom = sim.characters[TOM]!;
    const { options, complete } = suggest(sim, tom, []);
    expect(complete).toBe(false);
    const first = options.slice(0, 8);
    for (const kind of ['command', 'tell', 'ask', 'promise'] as const) expect(first.some((o) => o.kind === kind), kind).toBe(true);
    // No word is offered twice.
    const labels = options.map((o) => o.label);
    expect(new Set(labels).size).toBe(labels.length);
  });

  it('narrows by the letters typed, and knows other words for the same thing', () => {
    const sim = quietFamily();
    const tom = sim.characters[TOM]!;
    expect(suggest(sim, tom, [], 'wh').options.map((o) => o.label)).toEqual(['What', 'Why', 'Where']);
    expect(suggest(sim, tom, [], 'refrig').options.map((o) => o.label)).toEqual(['the fridge']);
    expect(suggest(sim, tom, [], 'couch').options.some((o) => o.label === 'Sit on the sofa')).toBe(true);
    // A word from further on brings the way there: "bath" is "Take a bath".
    const bath = suggest(sim, tom, [], 'bath').options[0]!;
    expect(bath.label).toBe('Take a bath');
    expect(bath.ends).toBe(true);
    expect(bath.tokens).toHaveLength(2);
    expect(suggest(sim, tom, [], 'xyzzy').options).toEqual([]);
  });

  it('writes the sentence out as it will be said', () => {
    const sim = quietFamily();
    const [viktor, , , tom] = sim.characters as [Character, Character, Character, Character];
    expect(written(sim, viktor, type(sim, viktor, 'sleep', 'in', 'bathtub'))).toBe('Sleep in the bathtub.');
    expect(written(sim, tom, type(sim, tom, 'there is', 'cake', 'in', 'fridge'))).toBe('There is a cake in the fridge.');
    expect(written(sim, tom, type(sim, tom, 'there is no', 'cake', 'in', 'fridge'))).toBe('There is no cake in the fridge.');
    expect(written(sim, tom, type(sim, tom, 'what', 'think', 'ema'))).toBe('What do you think of Ema?');
    expect(written(sim, tom, type(sim, tom, 'if', 'take', 'shower', 'there will', 'cake'))).toBe('If you take a shower, there will be cake.');
    expect(written(sim, tom, type(sim, tom, 'tell', 'ema', 'that', 'tv', 'broken'))).toBe('Tell Ema that the TV is broken.');
    expect(written(sim, tom, type(sim, tom, 'tv', 'works'))).toBe('The TV works.');
    expect(written(sim, viktor, type(sim, viktor, 'kick', 'rocket'))).toBe("Kick Viktor's rocket.");
  });

  it('a sentence can be whole and still go on', () => {
    const sim = quietFamily();
    const ema = sim.characters[EMA]!;
    const sleep = type(sim, ema, 'sleep');
    const found = suggest(sim, ema, sleep);
    expect(found.complete).toBe(true);
    expect(found.options.map((o) => o.label)).toEqual(expect.arrayContaining(['on the sofa', 'in', 'at']));
    // Her own bed, not the nearest one.
    expect(understand(sim, ema, sleep)).toEqual({ kind: 'do', object: ema.bed, action: 'sleep' });
  });

  it('takes a click in the world where the thing clicked can come next, and nowhere else', () => {
    const sim = quietFamily();
    const tom = sim.characters[TOM]!;
    const fridge: VoiceToken = { t: 'object', index: find(sim, 'fridge').index };
    const ema: VoiceToken = { t: 'person', id: EMA };
    const kitchen: VoiceToken = { t: 'room', id: 'kitchen' };
    // To begin with: a thing there is something to say about, or a person, starts a statement; a sofa or a room starts nothing.
    expect(accepts(sim, tom, [], fridge)).toBe(true);
    expect(accepts(sim, tom, [], { t: 'object', index: find(sim, 'tv').index })).toBe(true);
    expect(accepts(sim, tom, [], { t: 'object', index: find(sim, 'sofa').index })).toBe(false);
    expect(accepts(sim, tom, [], kitchen)).toBe(false);
    const kick = type(sim, tom, 'kick');
    expect(accepts(sim, tom, kick, fridge)).toBe(true);
    expect(accepts(sim, tom, kick, ema)).toBe(false);
    const go = type(sim, tom, 'go', 'to');
    for (const token of [fridge, ema, kitchen]) expect(accepts(sim, tom, go, token)).toBe(true);
    // Nobody is sent to hug themself.
    expect(accepts(sim, tom, type(sim, tom, 'hug'), { t: 'person', id: TOM })).toBe(false);
    // One in particular: the second chair, not the nearest.
    const chairs = sim.world.objects.filter((o) => o.type.id === 'chair');
    const sit = [...type(sim, tom, 'sit', 'down', 'at'), { t: 'object', index: chairs[3]!.index } as VoiceToken];
    expect(understand(sim, tom, sit)).toEqual({ kind: 'do', object: chairs[3]!.index, action: 'sit' });
    expect(chipText(sim, sit[3]!)).toBe('the chair');
  });

  it('thousands of random paths through the suggestions all end in a sentence that is understood, and can be said', () => {
    const sim = quietFamily(5);
    apart(sim);
    const [viktor, , ema, tom] = sim.characters as [Character, Character, Character, Character];
    // Something for "who" and "Tom broke the vase" to be about.
    commit(sim, tom, 'broke', find(sim, 'vase'));
    commit(sim, ema, 'ate', find(sim, 'fridge'), 'cake');
    void viktor;
    const rng = new Rng(77);
    const kinds = new Set<string>();
    const meanings = new Set<string>();
    let finished = 0;
    for (let path = 0; path < 3000; path++) {
      const listener = sim.characters[path % sim.characters.length]!;
      const tokens: VoiceToken[] = [];
      for (let step = 0; step < 12; step++) {
        const { options, complete } = suggest(sim, listener, tokens);
        // Never a dead end: either there is a next word, or the sentence is whole.
        expect(options.length > 0 || complete, `dead end after "${sentence(sim, tokens)}"`).toBe(true);
        if (complete && (options.length === 0 || rng.next() < 0.5)) break;
        tokens.push(...options[rng.int(options.length)]!.tokens);
      }
      const text = written(sim, listener, tokens);
      const meaning = understand(sim, listener, tokens);
      expect(meaning, `not understood: "${text}"`).not.toBeNull();
      expect(text).toMatch(/^[A-Z].*[.?]$/);
      expect(text).not.toMatch(/ {2}| ,|undefined|\{/);
      expect(preview(sim, listener, tokens), `no preview for "${text}"`).not.toBe('');
      kinds.add(kindOf(sim, listener, tokens)!);
      meanings.add(meaning!.kind);
      finished++;
      // And it can be said without anything going wrong: every tenth one is.
      if (path % 10 === 0) {
        sim.enqueue({ type: 'say', character: listener.id, words: tokens });
        sim.run(3);
        expect(sim.events.some((e) => e.kind === 'voice' && e.text.endsWith(`"${text}"`)), text).toBe(true);
      }
    }
    expect(finished).toBe(3000);
    expect([...kinds].sort()).toEqual(['ask', 'command', 'promise', 'tell']);
    expect([...meanings].sort()).toEqual(['ask', 'do', 'do-to', 'fetch', 'give', 'go', 'mock', 'pass-on', 'promise', 'put', 'tell', 'tell-place']);
  });

  it('what is put together by typing letters is understood too', () => {
    const sim = quietFamily(2);
    const tom = sim.characters[TOM]!;
    const rng = new Rng(5);
    for (let path = 0; path < 300; path++) {
      const tokens: VoiceToken[] = [];
      for (let step = 0; step < 12; step++) {
        const { options, complete } = suggest(sim, tom, tokens);
        if (complete && (options.length === 0 || rng.next() < 0.5)) break;
        const wanted = options[rng.int(options.length)]!;
        // The first two letters of what they are after, and whatever comes up first.
        const letters = wanted.label.replace(/^the /, '').slice(0, 2);
        const typed = suggest(sim, tom, tokens, letters).options;
        expect(typed.length, `"${letters}" after "${sentence(sim, tokens)}"`).toBeGreaterThan(0);
        tokens.push(...typed[0]!.tokens);
      }
      expect(understand(sim, tom, tokens), sentence(sim, tokens)).not.toBeNull();
    }
  });
});

describe('Command (design 9.3)', () => {
  it('a typed command is obeyed, and answered: gladly, or with "Do I have to?"', () => {
    const sim = quietFamily();
    apart(sim);
    const [viktor, , ema] = sim.characters as [Character, Character, Character];
    const bathtub = find(sim, 'bathtub');
    expect(preview(sim, viktor, type(sim, viktor, 'sleep', 'in', 'bathtub'))).toBe('Viktor will hate this, and will do it.');
    const stress = viktor.stress;
    const reply = say(sim, viktor, 'sleep', 'in', 'bathtub');
    expect(acts(reply[0])).toBe('Disagree:have-to');
    expect(reply[0]!.text).toMatch(/\?$/);
    expect(viktor.task).toMatchObject({ object: bathtub.index, action: 'doze', commanded: true });
    expect(viktor.stress).toBeGreaterThan(stress);
    // He does not forget what the Voice made him do.
    expect(viktor.recall.memories.some((m) => m.by === 'voice' && m.text === 'The Voice made Viktor sleep in the bathtub.')).toBe(true);
    runUntil(sim, () => viktor.pose.asleep, 2 * HOUR, 'Viktor asleep in the bathtub');
    expect(viktor.pose.on).toBe(bathtub.index);

    // What she would do anyway is no burden.
    ema.needs.fun = 30;
    expect(preview(sim, ema, type(sim, ema, 'play', 'guitar'))).toBe('Ema will not mind.');
    expect(acts(say(sim, ema, 'play', 'guitar')[0])).toBe('Agree:accept');
    expect(ema.task).toMatchObject({ action: 'play', commanded: true });
  });

  it('"Go to" takes a room, a thing or a person', () => {
    const sim = quietFamily();
    apart(sim);
    const tom = sim.characters[TOM]!;
    say(sim, tom, 'go', 'to', 'kitchen');
    runUntil(sim, () => tom.activity === 'idle' && tom.route.length === 0, HOUR, 'Tom in the kitchen');
    expect(sim.world.roomAtTile(tom.level, Math.floor(tom.x), Math.floor(tom.y))?.id).toBe('kitchen');
  });

  it('"Tell Hana that the TV is broken" sends them over to say it, and she believes it as far as she trusts them', () => {
    const sim = quietFamily(3);
    const [, hana, , tom] = sim.characters as [Character, Character, Character, Character];
    const tv = find(sim, 'tv');
    const reply = say(sim, tom, 'tell', 'hana', 'that', 'tv', 'broken');
    expect(reply.length).toBe(1);
    expect(tom.errand).toMatchObject({ to: HANA, statement: { what: 'fact', object: tv.index, relation: 'works', value: false } });
    expect(tom.task).toMatchObject({ person: HANA, action: 'chat', commanded: true });
    runUntil(sim, () => tom.errand === null, 2 * HOUR, 'Tom telling Hana');
    const told = sim.said.find((u) => u.speaker === TOM && u.to === HANA && /TV|telly/i.test(u.text));
    expect(told, sim.said.map((u) => u.text).join(' / ')).toBeDefined();
    sim.run(5 * MINUTE);
    expect(findBelief(hana.beliefs, subjectOfObject(tv.index), 'works')).toMatchObject({ object: 'no', source: { kind: 'told', by: TOM } });
    // The messenger was not told it was true, and holds nothing himself.
    expect(findBelief(tom.beliefs, subjectOfObject(tv.index), 'works')).toBeUndefined();
  });

  it('"Tell Hana that Ema broke the vase" plants it in her head by way of Tom', () => {
    const sim = quietFamily(4);
    apart(sim);
    const [, hana, ema, tom] = sim.characters as [Character, Character, Character, Character];
    const deed = commit(sim, tom, 'broke', find(sim, 'vase'));
    say(sim, tom, 'tell', 'hana', 'that', 'ema', 'broke');
    expect(tom.errand?.statement).toEqual({ what: 'deed', deed: deed.id, culprit: EMA });
    runUntil(sim, () => tom.errand === null, 2 * HOUR, 'Tom telling Hana');
    sim.run(5 * MINUTE);
    // He knows better than anyone that it is a lie: she may take it, or see through it.
    const believes = thinksDid(hana, deed, sim.tick) === ema.id;
    const sawThrough = sim.events.some((e) => e.kind === 'lie' && e.character === TOM);
    expect(believes || sawThrough).toBe(true);
  });

  it('"Make fun of Tom" is done whether or not it is kind', () => {
    const sim = quietFamily(2);
    const [, hana, , tom] = sim.characters as [Character, Character, Character, Character];
    // Hana is kind, and no joker: left to herself she would not.
    say(sim, hana, 'make', 'fun', 'tom');
    expect(hana.errand).toMatchObject({ to: TOM, statement: null });
    runUntil(sim, () => hana.errand === null, 2 * HOUR, 'Hana making fun of Tom');
    expect(sim.said.some((u) => u.speaker === HANA && u.to === tom.id && u.thoughts[0]!.act === 'Tease')).toBe(true);
    sim.run(5 * MINUTE);
    expect(sim.countOf('joke')).toBeGreaterThan(0);
  });

  it('nobody in a meltdown listens', () => {
    const sim = quietFamily();
    const tom = sim.characters[TOM]!;
    tom.meltdown = { style: 'cry', until: sim.tick + HOUR, acts: 0 };
    expect(preview(sim, tom, type(sim, tom, 'how', 'are'))).toBe('Tom is in no state to listen.');
    expect(say(sim, tom, 'how', 'are')).toEqual([]);
    expect(sim.events.some((e) => e.kind === 'refused' && e.text === 'Tom is in no state to listen.')).toBe(true);
  });
});

describe('Tell (design 9.4)', () => {
  it('the planted lie, from typed letters to "The Voice lied!"', () => {
    const sim = quietFamily(2);
    const [, , ema, tom] = sim.characters as [Character, Character, Character, Character];
    const fridge = find(sim, 'fridge');
    void ema;
    const tokens = type(sim, tom, 'th', 'ca', 'in', 'fr');
    expect(written(sim, tom, tokens)).toBe('There is a cake in the fridge.');
    expect(preview(sim, tom, tokens)).toBe('Tom will believe this.');
    sim.enqueue({ type: 'say', character: TOM, words: tokens });
    sim.step();
    expect(sim.events.some((e) => e.text === 'The Voice, to Tom: "There is a cake in the fridge."')).toBe(true);
    expect(acts(sim.said.filter((u) => u.speaker === TOM).at(-1))).toBe('Ask:really');
    expect(findBelief(tom.beliefs, subjectOfObject(fridge.index), 'has:cake')).toMatchObject({ object: 'yes', source: { kind: 'voice' }, confidence: START_VOICE_TRUST });
    // Left to himself, the hungry boy goes for the cake that is not there.
    tom.needs.hunger = 30;
    sim.autonomy = true;
    for (const c of sim.characters) if (c !== tom) c.idleUntil = sim.tick + 100 * HOUR;
    runUntil(sim, () => sim.countOf('found-out') > 0, 3 * HOUR, 'Tom at the fridge');
    const outcry = sim.said.find((u) => u.speaker === TOM && acts(u) === 'Complain+Accuse')!;
    expect(outcry).toBeDefined();
    expect(outcry.text).toMatch(/no cake/);
    expect(outcry.text).toMatch(/The Voice (lied|fibbed|made things up)/);
    expect(tom.voiceTrust).toBe(START_VOICE_TRUST - VOICE_CAUGHT);
    expect(tom.recall.memories.some((m) => m.what === 'misled' && m.by === 'voice')).toBe(true);
  });

  it('a true tip that they see for themselves gives Trust back', () => {
    const sim = quietFamily();
    const tom = sim.characters[TOM]!;
    const tv = find(sim, 'tv');
    const fridge = find(sim, 'fridge');
    tom.voiceTrust = 50;
    tv.broken = true;
    say(sim, tom, 'tv', 'broken');
    expect(findBelief(tom.beliefs, subjectOfObject(tv.index), 'works')).toMatchObject({ object: 'no', source: { kind: 'voice' } });
    see(sim, tom, tv);
    expect(tom.voiceTrust).toBe(50 + VOICE_RIGHT);
    // Seen once: looking again proves nothing new.
    see(sim, tom, tv);
    expect(tom.voiceTrust).toBe(50 + VOICE_RIGHT);
    fridge.stock = 0;
    say(sim, tom, 'fridge', 'empty');
    lookInside(sim, tom, fridge);
    expect(tom.voiceTrust).toBe(50 + 2 * VOICE_RIGHT);
  });

  it('with Trust gone they do not listen, and a grumpy one assumes the opposite', () => {
    const sim = quietFamily();
    const [viktor, hana] = sim.characters as [Character, Character];
    const tv = find(sim, 'tv');
    for (const c of [viktor, hana]) c.voiceTrust = VOICE_IGNORED - 5;
    hana.mood = 40;
    hana.stress = 0;
    viktor.stress = 70;
    expect(preview(sim, hana, type(sim, hana, 'tv', 'broken'))).toBe('Hana no longer believes the Voice.');
    expect(acts(say(sim, hana, 'tv', 'broken')[0])).toBe('Disagree:not-believe');
    expect(findBelief(hana.beliefs, subjectOfObject(tv.index), 'works')).toBeUndefined();
    expect(preview(sim, viktor, type(sim, viktor, 'tv', 'broken'))).toBe('Viktor no longer believes the Voice, and may assume the opposite.');
    say(sim, viktor, 'tv', 'broken');
    expect(findBelief(viktor.beliefs, subjectOfObject(tv.index), 'works')).toMatchObject({ object: 'yes', source: { kind: 'guess' } });
    expect(sim.events.at(-1)!.text).toBe('The Voice told Viktor that the TV is broken. Viktor does not believe the Voice any more, and takes it that the opposite is true.');
    // Commands still work at no Trust at all (section 9.4).
    viktor.voiceTrust = 0;
    say(sim, viktor, 'kick', 'tv');
    expect(viktor.task).toMatchObject({ object: tv.index, action: 'kick' });
    expect(voiceTrustWord(0)).toBe('no longer believes it');
  });

  it('nobody is talked out of what they saw', () => {
    const sim = quietFamily();
    const viktor = sim.characters[VIKTOR]!;
    const fridge = find(sim, 'fridge');
    fridge.stock = 0;
    lookInside(sim, viktor, fridge);
    expect(preview(sim, viktor, type(sim, viktor, 'fridge', 'full'))).toBe('Viktor knows better.');
    expect(acts(say(sim, viktor, 'fridge', 'full')[0])).toBe('Disagree:not-true');
    expect(findBelief(viktor.beliefs, subjectOfObject(fridge.index), 'holds')?.object).toBe('none');
  });

  it('"Tom broke the vase": a secret given away, or a lie that costs Trust when the truth comes out', () => {
    const sim = quietFamily();
    apart(sim);
    const [, hana, ema, tom] = sim.characters as [Character, Character, Character, Character];
    const deed = commit(sim, tom, 'broke', find(sim, 'vase'));
    expect(isSecret(sim, deed)).toBe(true);
    expect(written(sim, hana, type(sim, hana, 'ema', 'broke'))).toBe('Ema broke the vase.');
    say(sim, hana, 'ema', 'broke');
    expect(thinksDid(hana, deed, sim.tick)).toBe(ema.id);
    // Tom knows better, whoever says it.
    expect(preview(sim, tom, type(sim, tom, 'ema', 'broke'))).toBe('Tom knows better.');
    say(sim, tom, 'ema', 'broke');
    expect(thinksDid(tom, deed, sim.tick)).toBe(tom.id);
  });
});

describe('Ask (design 9.5)', () => {
  it('they answer from what they hold to be true', () => {
    const sim = quietFamily();
    apart(sim);
    const [viktor, hana, ema, tom] = sim.characters as [Character, Character, Character, Character];
    const deed = commit(sim, tom, 'broke', find(sim, 'vase'));
    // Hana has no idea; Ema was told it was Viktor, and says so.
    expect(acts(say(sim, hana, 'who', 'broke')[0])).toBe('Disagree:dunno');
    sim.enqueue({ type: 'tell-deed', character: EMA, deed: deed.id, culprit: VIKTOR });
    sim.step();
    const hers = say(sim, ema, 'who', 'broke')[0]!;
    expect(acts(hers)).toBe('Inform');
    expect(hers.text).toMatch(/Dad|Viktor/);
    expect(hers.text).toMatch(/Voice/);
    expect(sim.events.at(-1)!.text).toBe(`The Voice asked Ema who broke the vase. Ema: "${hers.text}"`);

    // How they are, what they fear, what they think of each other.
    tom.needs.hunger = 10;
    expect(say(sim, tom, 'how', 'are')[0]!.text).toMatch(/hungry|starving|peckish|famished|empty|food|eat/i);
    expect(say(sim, tom, 'what', 'afraid')[0]!.text).toMatch(/afraid of the cellar at night/);
    expect(acts(say(sim, hana, 'what', 'afraid')[0])).toBe(hana.fears.length > 0 ? 'Inform' : 'Agree:nothing');
    expect(say(sim, hana, 'what', 'think', 'viktor')[0]!.text).toMatch(/love|like|fond|adore/i);
    hana.relations[VIKTOR]!.affinity = -80;
    expect(say(sim, hana, 'what', 'think', 'viktor')[0]!.text).toMatch(/hate|dislike|loathe|detest/i);
    void viktor;
  });

  it('where someone is: seen now, seen a while ago, or no idea', () => {
    const sim = quietFamily();
    apart(sim);
    const [viktor, hana, , tom] = sim.characters as [Character, Character, Character, Character];
    expect(acts(say(sim, viktor, 'where', 'is', 'tom')[0])).toBe('Disagree:dunno');
    hana.seenAt[TOM] = [{ tick: sim.tick - HOUR, room: 'kitchen' }];
    expect(say(sim, hana, 'where', 'is', 'tom')[0]!.text).toMatch(/Tom was in the kitchen/);
    place(tom, hana.level, Math.floor(hana.x) + 1, Math.floor(hana.y));
    expect(say(sim, hana, 'where', 'is', 'tom')[0]!.text).toMatch(/Tom is in/);
  });

  it('whoever has something to hide may lie to the Voice, and the log does not give them away', () => {
    let lied = 0;
    let owned = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const sim = quietFamily(seed);
      apart(sim);
      const tom = sim.characters[TOM]!;
      commit(sim, tom, 'broke', find(sim, 'vase'));
      const reply = say(sim, tom, 'who', 'broke')[0]!;
      if (acts(reply).startsWith('Deny')) {
        lied++;
        expect(sim.liesToVoice).toBe(1);
      } else {
        owned++;
        expect(acts(reply)).toBe('Confess');
        expect(sim.liesToVoice).toBe(0);
      }
      expect(sim.events.at(-1)!.text).not.toMatch(/lie|lied/);
    }
    expect(lied).toBeGreaterThan(0);
    expect(owned).toBeGreaterThan(0);
  });

  it('owning up where a parent can hear is owning up to the parent', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const sim = quietFamily(seed);
      apart(sim);
      const [, hana, , tom] = sim.characters as [Character, Character, Character, Character];
      const deed = commit(sim, tom, 'broke', find(sim, 'vase'));
      place(hana, tom.level, Math.floor(tom.x) + 1, Math.floor(tom.y));
      const reply = say(sim, tom, 'what', 'hiding')[0]!;
      if (acts(reply) !== 'Confess:own-up') {
        expect(thinksDid(hana, deed, sim.tick)).toBeNull();
        continue;
      }
      expect(thinksDid(hana, deed, sim.tick)).toBe(TOM);
      expect(isSecret(sim, deed)).toBe(false);
      expect(sim.events.some((e) => e.kind === 'confessed' && e.text === 'Tom owned up to the Voice to breaking the vase. Hana heard it.')).toBe(true);
      return;
    }
    throw new Error('Tom never owned up');
  });

  it('with no Trust left they mostly keep things to themselves', () => {
    let kept = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const sim = quietFamily(seed);
      const tom = sim.characters[TOM]!;
      tom.voiceTrust = 10;
      if (acts(say(sim, tom, 'what', 'afraid')[0]) === 'Agree:nothing') kept++;
    }
    expect(kept).toBeGreaterThanOrEqual(5);
  });
});

describe('Promise (design 9.6)', () => {
  /** Hana is promised cake for taking a shower, and goes and takes one. */
  function promised(seed = 1): { sim: Sim; hana: Character; fridge: WorldObject } {
    const sim = quietFamily(seed);
    apart(sim);
    const hana = sim.characters[HANA]!;
    const reply = say(sim, hana, 'if', 'take', 'shower', 'there will', 'cake');
    expect(acts(reply[0])).toBe('Agree:accept');
    expect(sim.promises).toHaveLength(1);
    expect(sim.promises[0]).toMatchObject({ to: HANA, type: 'shower', action: 'shower', reward: 'cake', done: null });
    expect(voiceLines(sim, hana)).toContain('Was promised cake for taking a shower.');
    return { sim, hana, fridge: find(sim, 'fridge') };
  }

  it('the reward pulls as far as the Voice is trusted', () => {
    const { sim, hana } = promised();
    const shower = find(sim, 'shower');
    const action = sim.catalog.find('shower', 'shower')!;
    // Clean and content, she would not think of a shower.
    expect(appeal(sim, hana, shower, action)).toBeNull();
    const full = promiseBonus(sim, hana, shower, action);
    expect(full).toBeGreaterThan(8);
    hana.voiceTrust = 40;
    expect(promiseBonus(sim, hana, shower, action)).toBeCloseTo(full / 2);
    hana.voiceTrust = START_VOICE_TRUST;
    sim.autonomy = true;
    for (const c of sim.characters) if (c !== hana) c.idleUntil = sim.tick + 100 * HOUR;
    runUntil(sim, () => hana.task?.action === 'shower', 2 * HOUR, 'Hana heading for the shower');
    expect(hana.task!.why).toBe('the Voice promised something for it');
    expect(hana.task!.commanded).toBe(false);
  });

  it('a kept and a broken promise move Trust in opposite directions', () => {
    // Kept: the cake is put in the fridge while she is in the shower.
    const kept = promised();
    kept.sim.enqueue({ type: 'do', character: HANA, object: find(kept.sim, 'shower').index, action: 'shower' });
    kept.sim.enqueue({ type: 'set-object', object: kept.fridge.index, items: { cake: 3 } });
    runUntil(kept.sim, () => kept.sim.countOf('promise-kept') > 0, 3 * HOUR, 'the promise kept');
    expect(kept.hana.voiceTrust).toBe(START_VOICE_TRUST + PROMISE_KEPT);
    expect(kept.sim.promises).toEqual([]);
    expect(kept.sim.chronicle.at(-1)!.text).toBe('The Voice kept its promise to Hana: there is cake in the fridge.');
    expect(findBelief(kept.hana.beliefs, subjectOfObject(kept.fridge.index), 'has:cake')?.object).toBe('yes');
    expect(kept.hana.recall.memories.some((m) => m.what === 'voice-kept' && m.by === 'voice' && m.weight > 0)).toBe(true);

    // Broken: she showers, and no cake comes.
    const broken = promised();
    broken.sim.enqueue({ type: 'do', character: HANA, object: find(broken.sim, 'shower').index, action: 'shower' });
    runUntil(broken.sim, () => broken.sim.promises[0]?.done !== null, 2 * HOUR, 'Hana out of the shower');
    expect(broken.hana.voiceTrust).toBe(START_VOICE_TRUST);
    expect(voiceLines(broken.sim, broken.hana)).toContain('Has done it (taking a shower): now waiting for the cake.');
    runUntil(broken.sim, () => broken.sim.countOf('promise-broken') > 0, 4 * HOUR, 'the promise broken');
    expect(broken.hana.voiceTrust).toBe(START_VOICE_TRUST - PROMISE_BROKEN);
    expect(broken.sim.chronicle.at(-1)!.text).toBe('The Voice broke its promise to Hana: no cake for taking a shower.');
    // An open wrong against the Voice, and she says so.
    expect(broken.hana.recall.memories.some((m) => m.what === 'voice-broke' && m.by === 'voice' && m.open === true)).toBe(true);
    expect(broken.sim.said.at(-1)!.text).toMatch(/The Voice (lied|fibbed|made things up)/);
    expect(kept.hana.voiceTrust).toBeGreaterThan(broken.hana.voiceTrust);

    // A promise kept later makes up for the one that was broken.
    const again = broken.sim;
    say(again, broken.hana, 'if', 'take', 'shower', 'there will', 'cake');
    again.enqueue({ type: 'set-object', object: broken.fridge.index, items: { cake: 3 } });
    again.enqueue({ type: 'do', character: HANA, object: find(again, 'shower').index, action: 'shower' });
    runUntil(again, () => again.countOf('promise-kept') > 0, 3 * HOUR, 'the second promise kept');
    expect(broken.hana.recall.memories.find((m) => m.what === 'voice-broke')).toMatchObject({ open: false, settled: 'made-up' });
  });

  it('a kept promise is not a lie if someone else gets to the cake first', () => {
    const { sim, hana, fridge } = promised();
    sim.enqueue({ type: 'do', character: HANA, object: find(sim, 'shower').index, action: 'shower' });
    sim.enqueue({ type: 'set-object', object: fridge.index, items: { cake: 1 } });
    runUntil(sim, () => sim.countOf('promise-kept') > 0, 3 * HOUR, 'the promise kept');
    const trust = hana.voiceTrust;
    // Gone again before she looks.
    sim.enqueue({ type: 'set-object', object: fridge.index, items: { cake: 0 } });
    sim.step();
    lookInside(sim, hana, fridge);
    sim.enqueue({ type: 'do', character: HANA, object: fridge.index, action: 'cake' });
    sim.run(HOUR);
    expect(hana.voiceTrust).toBe(trust);
    expect(sim.countOf('found-out')).toBe(0);
  });

  it('only what a reward could move them to can be promised for', () => {
    const sim = quietFamily();
    apart(sim);
    const [viktor, , , tom] = sim.characters as [Character, Character, Character, Character];
    const starts = (c: Character, typed: string): string[] => suggest(sim, c, [{ t: 'w', text: 'If you' }], typed).options.map((o) => o.label);
    // Nobody is paid to kick the furniture or stare at it.
    expect(starts(viktor, 'kick')).toEqual([]);
    expect(starts(viktor, 'stare')).toEqual([]);
    // Mending is for the grown-ups; cleaning can be made worth a child's while.
    expect(starts(viktor, 'repair')).toEqual(['repair']);
    expect(starts(tom, 'repair')).toEqual([]);
    const toilet = find(sim, 'toilet');
    say(sim, tom, 'if', 'clean', 'toilet', 'there will', 'cake');
    expect(sim.promises).toHaveLength(1);
    const clean = sim.catalog.find('toilet', 'clean')!;
    expect(promiseBonus(sim, tom, toilet, clean)).toBeGreaterThan(8);
    sim.autonomy = true;
    for (const c of sim.characters) if (c !== tom) c.idleUntil = sim.tick + 100 * HOUR;
    runUntil(sim, () => tom.task?.action === 'clean', 3 * HOUR, 'Tom going to clean the toilet');
    expect(tom.task!.why).toBe('the Voice promised something for it');
  });

  it('a promise for something never done lapses, and nothing is owed', () => {
    const { sim, hana } = promised();
    sim.run(DAY + HOUR);
    expect(sim.promises).toEqual([]);
    expect(hana.voiceTrust).toBe(START_VOICE_TRUST);
    expect(sim.countOf('promise-broken')).toBe(0);
  });

  it('someone who no longer believes the Voice does not believe its promises either', () => {
    const sim = quietFamily();
    const hana = sim.characters[HANA]!;
    hana.voiceTrust = 10;
    expect(preview(sim, hana, type(sim, hana, 'if', 'take', 'shower', 'there will', 'cake'))).toBe('Hana will not believe it.');
    expect(acts(say(sim, hana, 'if', 'take', 'shower', 'there will', 'cake')[0])).toBe('Disagree:not-believe');
    expect(promiseBonus(sim, hana, find(sim, 'shower'), sim.catalog.find('shower', 'shower')!)).toBeLessThan(2);
  });
});

describe('Praise and scold (design 9.7)', () => {
  /** Tom washes his hands; the Voice has something to say about it. */
  function washed(sim: Sim, tom: Character): void {
    // Being ordered about again and again wears on him; that is not what is under test here.
    tom.stress = 0;
    sim.enqueue({ type: 'do', character: TOM, object: find(sim, 'sink').index, action: 'hands' });
    runUntil(sim, () => tom.lastDone?.key === 'sink.hands' && !tom.lastDone.judged, HOUR, 'Tom washing his hands');
  }

  it('each word of praise makes them a little readier to do it again, up to a limit', () => {
    const sim = quietFamily();
    apart(sim);
    const tom = sim.characters[TOM]!;
    const sink = find(sim, 'sink');
    const hands = sim.catalog.find('sink', 'hands')!;
    tom.needs.hygiene = 50;
    const before = appeal(sim, tom, sink, hands)!.score;
    washed(sim, tom);
    expect(canJudge(sim, tom)).toBe(true);
    sim.enqueue({ type: 'praise', character: TOM });
    sim.step();
    expect(tom.habits['sink.hands']).toBeCloseTo(HABIT_STEP);
    expect(sim.events.at(-1)!.text).toBe('The Voice praised Tom for washing hands.');
    expect(tom.moodlets.some((m) => m.id === 'praised')).toBe(true);
    // Once for each thing done.
    expect(canJudge(sim, tom)).toBe(false);
    sim.enqueue({ type: 'praise', character: TOM });
    sim.step();
    expect(tom.habits['sink.hands']).toBeCloseTo(HABIT_STEP);
    tom.needs.hygiene = 50;
    expect(appeal(sim, tom, sink, hands)!.score).toBeCloseTo(before * (1 + HABIT_STEP));
    for (let i = 0; i < 8; i++) {
      washed(sim, tom);
      sim.enqueue({ type: 'praise', character: TOM });
      sim.step();
    }
    expect(tom.habits['sink.hands']).toBeCloseTo(HABIT_MAX);
    expect(voiceLines(sim, tom)).toContain('Praised for washing hands: does it 30% more readily.');
  });

  it('a scolding does the opposite, and adds a little Stress', () => {
    const sim = quietFamily();
    apart(sim);
    const tom = sim.characters[TOM]!;
    washed(sim, tom);
    const stress = tom.stress;
    sim.enqueue({ type: 'scold', character: TOM });
    sim.step();
    expect(tom.habits['sink.hands']).toBeCloseTo(-HABIT_STEP);
    expect(tom.stress).toBeGreaterThan(stress);
    expect(sim.events.at(-1)!.text).toBe('The Voice scolded Tom for washing hands.');
    // Praise the next time, and it is as it was.
    washed(sim, tom);
    sim.enqueue({ type: 'praise', character: TOM });
    sim.step();
    expect(tom.habits['sink.hands']).toBeUndefined();
  });

  it('there is nothing to praise long after it was done', () => {
    const sim = quietFamily();
    apart(sim);
    const tom = sim.characters[TOM]!;
    washed(sim, tom);
    sim.run(HOUR);
    expect(canJudge(sim, tom)).toBe(false);
    sim.enqueue({ type: 'praise', character: TOM });
    sim.step();
    expect(tom.habits).toEqual({});
  });
});

describe('Appeals and meddling (design 9.8 and 9.9)', () => {
  it('a thing put out of sight is found gone, and the Voice is asked where it is', () => {
    const sim = quietFamily();
    apart(sim);
    const [, , ema, tom] = sim.characters as [Character, Character, Character, Character];
    const guitar = find(sim, 'guitar');
    sim.enqueue({ type: 'hide', object: guitar.index, hidden: true });
    sim.enqueue({ type: 'do', character: EMA, object: guitar.index, action: 'play' });
    sim.step();
    // Gone: it cannot even be ordered.
    expect(guitar.hidden).toBe(true);
    expect(sim.events.some((e) => e.text === 'Ema cannot play the guitar: the guitar is gone.')).toBe(true);
    // Left to herself she goes for it, not knowing.
    ema.needs.fun = 20;
    sim.autonomy = true;
    for (const c of sim.characters) if (c !== ema) c.idleUntil = sim.tick + 100 * HOUR;
    runUntil(sim, () => sim.appeals.length > 0, 4 * HOUR, 'Ema missing her guitar');
    const appeal = sim.appeals[0]!;
    expect(appeal).toMatchObject({ from: EMA, kind: 'where', object: guitar.index });
    expect(appeal.text).toMatch(/^Voice[,!] [Ww]here is (the|my) guitar\?$/);
    expect(sim.events.some((e) => e.text === 'Ema cannot find the guitar.')).toBe(true);
    expect(appealChoices(sim, appeal)).toEqual(['It is back where it was', 'Viktor took it', 'Hana took it', 'Tom took it']);
    // She does not go back for what she knows is gone.
    sim.run(30 * MINUTE);
    expect(sim.countOf('found')).toBe(1);

    // "Tom took it": something to hold against him.
    sim.enqueue({ type: 'answer', appeal: appeal.id, choice: 3 });
    sim.step();
    expect(sim.appeals).toEqual([]);
    expect(ema.recall.memories.some((m) => m.what === 'took' && m.actor === tom.id && m.open === true && m.by === 'voice')).toBe(true);
    // Put back, it is there for her again.
    sim.enqueue({ type: 'hide', object: guitar.index, hidden: false });
    sim.step();
    expect(findBelief(ema.beliefs, subjectOfObject(guitar.index), 'there')).toBeUndefined();
  });

  it('silence costs a little Trust; an answer gives a little', () => {
    const sim = quietFamily();
    apart(sim);
    const ema = sim.characters[EMA]!;
    const guitar = find(sim, 'guitar');
    guitar.hidden = true;
    findGone(sim, ema, guitar);
    expect(sim.appeals).toHaveLength(1);
    sim.run(HOUR);
    expect(sim.appeals).toEqual([]);
    expect(ema.voiceTrust).toBeLessThan(START_VOICE_TRUST);
    expect(sim.events.some((e) => e.kind === 'appeal-ignored' && e.text === 'The Voice did not answer Ema.')).toBe(true);

    const trust = ema.voiceTrust;
    findGone(sim, ema, guitar);
    sim.enqueue({ type: 'answer', appeal: sim.appeals[0]!.id, choice: 0 });
    sim.step();
    expect(guitar.hidden).toBe(false);
    expect(ema.voiceTrust).toBeGreaterThan(trust);
  });

  it('stuck on who did it, they ask the Voice; the answer is believed, true or not', () => {
    const sim = quietFamily();
    apart(sim);
    const [viktor, hana, , tom] = sim.characters as [Character, Character, Character, Character];
    const vase = find(sim, 'vase');
    const deed = commit(sim, tom, 'broke', vase);
    vase.broken = true;
    see(sim, hana, vase);
    expect(hana.cases).toHaveLength(1);
    // Nobody to ask, nothing to go on: after a while she turns to the Voice.
    sim.autonomy = true;
    for (const c of sim.characters) c.idleUntil = sim.tick + 100 * HOUR;
    runUntil(sim, () => sim.appeals.length > 0, 4 * HOUR, 'Hana asking the Voice');
    const appeal = sim.appeals[0]!;
    expect(appeal).toMatchObject({ from: HANA, kind: 'who', deed: deed.id });
    expect(appeal.text).toMatch(/^Voice[,!] [Ww]ho (broke|bust|smashed|wrecked) the vase\?$/);
    expect(appealChoices(sim, appeal)).toEqual(['It was Viktor', 'It was Ema', 'It was Tom']);
    sim.enqueue({ type: 'answer', appeal: appeal.id, choice: 0 });
    sim.step();
    expect(thinksDid(hana, deed, sim.tick)).toBe(viktor.id);
    // Asked once: the same case does not come back to the Voice.
    sim.run(3 * HOUR);
    expect(sim.countOf('appeal')).toBe(1);
  });

  it('an appeal that has answered itself is taken back, and nothing is held against the Voice', () => {
    const sim = quietFamily();
    apart(sim);
    const [, hana, ema, tom] = sim.characters as [Character, Character, Character, Character];
    const guitar = find(sim, 'guitar');
    guitar.hidden = true;
    findGone(sim, ema, guitar);
    findGone(sim, tom, guitar);
    expect(sim.appeals).toHaveLength(2);
    // Put back from the menu: neither need ask any more.
    sim.enqueue({ type: 'hide', object: guitar.index, hidden: false });
    sim.step();
    expect(sim.appeals).toEqual([]);

    // A case that is closed by somebody owning up.
    const vase = find(sim, 'vase');
    const deed = commit(sim, tom, 'broke', vase);
    vase.broken = true;
    see(sim, hana, vase);
    sim.autonomy = true;
    for (const c of sim.characters) c.idleUntil = sim.tick + 100 * HOUR;
    runUntil(sim, () => sim.appeals.some((a) => a.kind === 'who'), 4 * HOUR, 'Hana asking the Voice');
    learnCulprit(sim, hana, deed, tom.id, { kind: 'seen' }, 100);
    sim.run(2 * HOUR);
    expect(sim.appeals).toEqual([]);
    expect(sim.countOf('appeal-ignored')).toBe(0);
    expect(hana.voiceTrust).toBe(START_VOICE_TRUST);
    expect(ema.voiceTrust).toBe(START_VOICE_TRUST);
  });

  it('torn over a secret, a child asks the Voice whether to tell', () => {
    for (const choice of [0, 1]) {
      const sim = quietFamily(2);
      apart(sim);
      const [, hana, ema, tom] = sim.characters as [Character, Character, Character, Character];
      const vase = find(sim, 'vase');
      const deed = commit(sim, tom, 'broke', vase);
      vase.broken = true;
      see(sim, hana, vase);
      learnCulprit(sim, ema, deed, tom.id, { kind: 'seen' }, 100);
      sim.autonomy = true;
      for (const c of sim.characters) c.idleUntil = sim.tick + 100 * HOUR;
      runUntil(sim, () => sim.appeals.some((a) => a.kind === 'torn'), 30 * HOUR, 'Ema asking whether to tell');
      const appeal = sim.appeals.find((a) => a.kind === 'torn')!;
      expect(appeal).toMatchObject({ from: EMA, deed: deed.id, parent: HANA });
      expect(appeal.text).toMatch(/^Voice, should I tell Mom/);
      expect(appealChoices(sim, appeal)).toEqual(['Tell', 'Keep the secret']);
      sim.enqueue({ type: 'answer', appeal: appeal.id, choice });
      sim.step();
      if (choice === 0) {
        expect(ema.tellOn).toMatchObject({ deed: deed.id });
        expect(sim.events.some((e) => e.text === 'The Voice told Ema to tell. Ema is going to tell on Tom.')).toBe(true);
      } else {
        expect(ema.tellOn).toBeNull();
        expect(deed.paid).toContain(EMA);
        expect(sim.events.some((e) => e.text === "The Voice told Ema to keep Tom's secret.")).toBe(true);
      }
      // Asked once.
      const asked = sim.events.filter((e) => e.kind === 'appeal' && e.character === EMA).length;
      sim.run(6 * HOUR);
      expect(sim.events.filter((e) => e.kind === 'appeal' && e.character === EMA).length).toBe(asked);
    }
  });

  it('an order that cannot be carried out is refused aloud, and so is an errand to a sleeper', () => {
    const sim = quietFamily();
    apart(sim);
    const [viktor, hana, , tom] = sim.characters as [Character, Character, Character, Character];
    say(sim, viktor, 'repair', 'tv');
    expect(sim.events.some((e) => e.kind === 'refused' && e.text === 'Viktor cannot repair the TV: that cannot be done there just now.')).toBe(true);
    expect(viktor.task).toBeNull();
    tom.pose.asleep = true;
    expect(preview(sim, hana, type(sim, hana, 'make', 'fun', 'tom'))).toBe('Tom is asleep.');
  });

  it('plays out the same with the Voice meddling, from the same seed', () => {
    const play = (): unknown => {
      const sim = familySim(6);
      const [viktor, hana, ema, tom] = sim.characters as [Character, Character, Character, Character];
      sim.run(2 * HOUR);
      say(sim, hana, 'if', 'take', 'shower', 'there will', 'cake');
      say(sim, tom, 'tv', 'is broken');
      say(sim, ema, 'what', 'hiding');
      say(sim, viktor, 'make', 'fun', 'tom');
      sim.enqueue({ type: 'hide', object: find(sim, 'guitar').index, hidden: true });
      sim.run(6 * HOUR);
      for (const appeal of [...sim.appeals]) sim.enqueue({ type: 'answer', appeal: appeal.id, choice: 1 });
      sim.enqueue({ type: 'praise', character: TOM });
      sim.enqueue({ type: 'scold', character: EMA });
      sim.run(10 * HOUR);
      return sim.snapshot();
    };
    expect(play()).toEqual(play());
  });

  it('a door can be locked and unlocked behind their backs', () => {
    const sim = quietFamily();
    const door = sim.world.doors[0]!;
    sim.enqueue({ type: 'set-door', door: door.index, state: 'locked' });
    sim.step();
    expect(door.state).toBe('locked');
    door.lockedBy = TOM;
    sim.enqueue({ type: 'set-door', door: door.index, state: 'closed' });
    sim.step();
    expect(door).toMatchObject({ state: 'closed', lockedBy: null });
  });
});
