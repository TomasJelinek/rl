import { describe, expect, it } from 'vitest';
import { START_VOICE_TRUST, type Character } from '../src/sim/agent/character.ts';
import { suits } from '../src/sim/agent/decide.ts';
import { NEEDS, fullNeeds } from '../src/sim/agent/needs.ts';
import { TICKS_PER_DAY, TICKS_PER_GAME_HOUR, TICKS_PER_GAME_MINUTE } from '../src/sim/core/calendar.ts';
import { Rng } from '../src/sim/core/rng.ts';
import { findBelief, subjectOfObject } from '../src/sim/mind/beliefs.ts';
import { reason } from '../src/sim/mind/concepts.ts';
import { VOICE_CAUGHT, VOICE_RIGHT, lookInside, see, thinksBroken } from '../src/sim/mind/mind.ts';
import { objectRef, person, thing, voiceRef, type Ref, type Thought } from '../src/sim/mind/thought.ts';
import type { Sim } from '../src/sim/sim.ts';
import { article, conjugate, contract, faults, plural, question, verbForms, withArticle } from '../src/sim/talk/grammar.ts';
import { lintLanguage } from '../src/sim/talk/lint.ts';
import { realise, sentencesOf } from '../src/sim/talk/realise.ts';
import { sampleThoughts } from '../src/sim/talk/sample.ts';
import { REPEAT_TICKS, homeworkSubject, sentenceKey, speak } from '../src/sim/talk/speech.ts';
import type { Utterance } from '../src/sim/talk/types.ts';
import { registerOf, vocabulary } from '../src/sim/talk/voice.ts';
import type { WorldObject } from '../src/sim/world/types.ts';
import { EN } from '../src/data/lang/en.ts';
import { dataNames } from '../tools/names.ts';
import { familySim } from './helpers.ts';

const HOUR = TICKS_PER_GAME_HOUR;
const MINUTE = TICKS_PER_GAME_MINUTE;
const DAY = TICKS_PER_DAY;
const VIKTOR = 0;
const HANA = 1;
const EMA = 2;
const TOM = 3;

/** The speaker, in a thought of their own. */
function me(c: Character): Ref {
  return person(c.id);
}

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

function runUntil(sim: Sim, done: () => boolean, limit = 3 * HOUR, what = 'the condition'): void {
  for (let i = 0; i < limit; i++) {
    if (done()) return;
    sim.step();
  }
  if (!done()) throw new Error(`never reached ${what}`);
}

/** What was said between two people, as "Act:kind" per turn, greetings left out. */
function turns(sim: Sim, a: number, b: number): Utterance[] {
  return sim.said.filter((u) => u.to !== null && [a, b].includes(u.speaker) && [a, b].includes(u.to) && u.thoughts[0]!.act !== 'Greet');
}

function acts(utterance: Utterance): string {
  return utterance.thoughts.map((t) => t.act + (t.kind ? `:${t.kind}` : '')).join('+');
}

/** Every way a speaker might put the same thoughts. */
function ways(sim: Sim, speaker: Character, listener: Character | null, thoughts: readonly Thought[], it: Ref | null = null, here: Ref | null = null, n = 600): Set<string> {
  const found = new Set<string>();
  const rng = new Rng(11);
  for (let i = 0; i < n; i++) {
    const spoken = realise(sim, sim.lang!, speaker, thoughts, { listener, it, here }, rng);
    if (spoken) found.add(spoken.text);
  }
  return found;
}

describe('grammar', () => {
  it('knows the forms of verbs, regular and not', () => {
    expect(verbForms('fix')).toMatchObject({ s: 'fixes', past: 'fixed', ing: 'fixing' });
    expect(verbForms('try')).toMatchObject({ s: 'tries', past: 'tried', ing: 'trying' });
    expect(verbForms('stop')).toMatchObject({ past: 'stopped', ing: 'stopping' });
    expect(verbForms('bake')).toMatchObject({ past: 'baked', ing: 'baking' });
    expect(verbForms('break')).toMatchObject({ past: 'broke', part: 'broken' });
    expect(verbForms('wind')).toMatchObject({ past: 'wound' });
    expect(verbForms('go')).toMatchObject({ s: 'goes', past: 'went', part: 'gone' });
  });

  it('makes the verb agree, in every tense, with and without "not"', () => {
    expect(conjugate('watch TV', { person: 3, plural: false, tense: 'now' })).toBe('is watching TV');
    expect(conjugate('watch TV', { person: 1, plural: false, tense: 'now' })).toBe('am watching TV');
    expect(conjugate('like cake', { person: 3, plural: false, tense: 'usually' })).toBe('likes cake');
    expect(conjugate('like cake', { person: 3, plural: false, tense: 'usually', negative: true })).toBe('does not like cake');
    expect(conjugate('break the TV', { person: 2, plural: false, tense: 'past' })).toBe('broke the TV');
    expect(conjugate('break the TV', { person: 2, plural: false, tense: 'past', negative: true })).toBe('did not break the TV');
    expect(conjugate('do the homework', { person: 2, plural: false, tense: 'perfect', negative: true })).toBe('have not done the homework');
    expect(conjugate('fix it', { person: 1, plural: false, tense: 'future' })).toBe('will fix it');
    expect(conjugate('be hungry', { person: 3, plural: false, tense: 'usually' })).toBe('is hungry');
    expect(conjugate('be hungry', { person: 1, plural: true, tense: 'past' })).toBe('were hungry');
  });

  it('turns a statement into a question', () => {
    expect(question('be broken', 'the TV', { person: 3, plural: false, tense: 'usually' })).toBe('is the TV broken');
    expect(question('like cake', 'you', { person: 2, plural: false, tense: 'usually' })).toBe('do you like cake');
  });

  it('picks the article and the plural', () => {
    expect(article('apple')).toBe('an');
    expect(article('hour')).toBe('an');
    expect(article('unicorn')).toBe('a');
    expect(withArticle('cake')).toBe('a cake');
    expect(plural('dish')).toBe('dishes');
    expect(plural('story')).toBe('stories');
    expect(plural('child')).toBe('children');
  });

  it('contracts, but never at the end of a sentence', () => {
    expect(contract('I am hungry. It is not fair.')).toBe("I'm hungry. It's not fair.");
    expect(contract('That is just how it is.')).toBe("That's just how it is.");
    expect(contract('I will not do it.')).toBe("I won't do it.");
    expect(contract('You are not listening.')).toBe("You're not listening.");
    expect(contract('The TV is not working.')).toBe("The TV isn't working.");
  });

  it('spots the mistakes a sentence put together by rule can have', () => {
    expect(faults('The TV is broken.')).toEqual([]);
    expect(faults('I was just there.')).toEqual([]);
    expect(faults('Chop chop.')).toEqual([]);
    expect(faults('the TV is broken.')).toContain('no capital at the start');
    expect(faults('The TV is broken')).toContain('no full stop at the end');
    expect(faults('There is a apple.')).toContain('"a" before a vowel');
    expect(faults('You is late.')).toContain('subject and verb do not agree');
    expect(faults('I will sort out it.')).toContain('a pronoun after the particle of a phrasal verb');
    expect(faults('The the TV is broken.')).toContain('a word twice in a row');
    expect(faults('Hello , Mom.')).toContain('space before punctuation');
    expect(faults('I like {O}.')).toContain('an unfilled slot');
  });
});

describe('the language pack', () => {
  it('passes the data linter and is big enough to start with', () => {
    const report = lintLanguage(EN, dataNames());
    expect(report.errors).toEqual([]);
    expect(report.words).toBeGreaterThanOrEqual(600);
    expect(report.patterns).toBeGreaterThanOrEqual(60);
  });

  it('is caught out by the linter when something is missing', () => {
    const broken = { ...EN, words: EN.words.replace(/^hunger adj: .*$/m, ''), patterns: EN.patterns.filter((p) => !p.startsWith('Thank')) };
    const report = lintLanguage(broken, dataNames());
    expect(report.errors.some((e) => e.includes('hunger'))).toBe(true);
    expect(report.errors).toContain('no pattern for Thank');
  });
});

describe('voices', () => {
  it('gives each of the family their own register and vocabulary', () => {
    const sim = quietFamily();
    const [viktor, hana, ema, tom] = sim.characters as [Character, Character, Character, Character];
    expect(registerOf(viktor)).toBe('rough');
    expect(registerOf(ema)).toBe('teen');
    expect(registerOf(tom)).toBe('childish');
    expect(vocabulary(tom)).toBeLessThan(vocabulary(hana));
  });

  it('puts the same thought differently in different mouths', () => {
    const sim = quietFamily();
    const [viktor, hana, ema, tom] = sim.characters as [Character, Character, Character, Character];
    const tired = (c: Character): Thought[] => [{ act: 'Complain', tone: 'sad', content: { subject: me(c), verb: 'feel', object: thing('energy'), amount: 85 } }];
    const said = [viktor, hana, ema, tom].map((c) => ways(sim, c, null, tired(c)));
    for (const set of said) expect(set.size).toBeGreaterThan(3);
    // Each has ways of saying it that nobody else has.
    said.forEach((set, i) => {
      const others = new Set(said.filter((_, j) => j !== i).flatMap((s) => [...s]));
      expect([...set].filter((text) => !others.has(text)).length).toBeGreaterThan(0);
    });
    // The child keeps to words a child knows.
    const all = [...said[TOM]!].join(' ').toLowerCase();
    for (const word of ['knackered', 'exhausted', 'shattered']) expect(all).not.toContain(word);
    expect([...said[VIKTOR]!].join(' ').toLowerCase()).toMatch(/knackered|shattered|done in|proper/);
  });

  it('says nothing in its sleep', () => {
    const sim = quietFamily();
    const tom = sim.characters[TOM]!;
    const thought: Thought = { act: 'Complain', content: { subject: me(tom), verb: 'feel', object: thing('hunger'), amount: 80 } };
    tom.pose.asleep = true;
    expect(speak(sim, tom, [thought])).toBeNull();
    tom.pose.asleep = false;
    expect(speak(sim, tom, [thought])).not.toBeNull();
  });
});

describe('the sentence sampler', () => {
  it('says at least 190 of 200 sampled sentences in good English', () => {
    const sim = quietFamily(3);
    const all = sampleThoughts(sim);
    // Every act is in the sample.
    const covered = new Set(all.flatMap((s) => s.thoughts.map((t) => t.act)));
    expect(covered.size).toBeGreaterThanOrEqual(20);
    for (const seed of [1, 2, 3]) {
      const rng = new Rng(seed);
      let good = 0;
      const bad: string[] = [];
      for (let i = 0; i < 200; i++) {
        const sample = rng.pick(all);
        const spoken = realise(sim, sim.lang!, sample.speaker, sample.thoughts, { listener: sample.listener, it: sample.it ?? null, here: sample.here ?? null }, rng);
        const wrong = spoken ? spoken.sentences.flatMap((s) => faults(s)) : ['no pattern fits'];
        if (wrong.length === 0) good++;
        else bad.push(`${spoken?.text ?? acts({ thoughts: sample.thoughts } as Utterance)}: ${wrong.join(', ')}`);
      }
      expect(good, bad.join('\n')).toBeGreaterThanOrEqual(190);
    }
  });

  it('has words for everything in the sample, whoever says it', () => {
    const sim = quietFamily(2);
    const rng = new Rng(5);
    for (const sample of sampleThoughts(sim)) {
      const spoken = realise(sim, sim.lang!, sample.speaker, sample.thoughts, { listener: sample.listener, it: sample.it ?? null, here: sample.here ?? null }, rng);
      expect(spoken, `${sample.speaker.name}: ${acts({ thoughts: sample.thoughts } as Utterance)}`).not.toBeNull();
    }
  });
});

describe('worked example: a planted lie (docs/design.md section 8.8)', () => {
  /** Ema has seen the fridge empty; the Voice tells Tom there is a cake in it; Tom tells Ema. */
  function plant(seed: number): { sim: Sim; tom: Character; ema: Character; fridge: WorldObject } {
    const sim = quietFamily(seed);
    const [, , ema, tom] = sim.characters as [Character, Character, Character, Character];
    const fridge = find(sim, 'fridge');
    fridge.stock = 0;
    lookInside(sim, ema, fridge);
    sim.run(HOUR);
    sim.enqueue({ type: 'tell', character: TOM, object: fridge.index, relation: 'has', item: 'cake', value: true });
    sim.step();
    return { sim, tom, ema, fridge };
  }

  it('Tom believes the Voice, and Ema her own eyes', () => {
    let asDesigned = 0;
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const { sim, tom, ema, fridge } = plant(seed);
      expect(findBelief(tom.beliefs, subjectOfObject(fridge.index), 'has:cake')).toMatchObject({ object: 'yes', source: { kind: 'voice' }, confidence: START_VOICE_TRUST });
      expect(START_VOICE_TRUST).toBeGreaterThan(tom.relations[EMA]!.trust);
      sim.enqueue({ type: 'do-to', character: TOM, target: EMA, action: 'chat' });
      runUntil(sim, () => sim.countOf('chat') > 0, 2 * HOUR, 'the chat');
      const said = turns(sim, TOM, EMA);
      const all = `seed ${seed}: ${said.map((u) => u.text).join(' / ')}`;
      // Ema says what she saw; Tom says what the Voice said. Whoever brings it up, neither gives way.
      const hers = said.find((u) => u.speaker === EMA && u.thoughts[0]!.act === 'Disagree' && u.thoughts[0]!.report?.verb === 'see');
      const his = said.find((u) => u.speaker === TOM && u.thoughts[0]!.act === 'Disagree' && u.thoughts[0]!.report?.verb === 'say');
      expect(hers, all).toBeDefined();
      expect(his, all).toBeDefined();
      expect(his!.thoughts[0]!.report!.by).toEqual({ kind: 'voice' });
      expect(his!.text).toMatch(/The Voice/);
      expect(findBelief(tom.beliefs, subjectOfObject(fridge.index), 'has:cake')?.object).toBe('yes');
      expect(findBelief(tom.beliefs, subjectOfObject(fridge.index), 'holds')?.object).not.toBe('none');
      expect(findBelief(ema.beliefs, subjectOfObject(fridge.index), 'has:cake')).toBeUndefined();
      expect(findBelief(ema.beliefs, subjectOfObject(fridge.index), 'holds')?.object).toBe('none');
      // The order of the design: Tom's news, Ema's no, Tom's "The Voice said there is a cake!"
      const news = said.findIndex((u) => u.speaker === TOM && acts(u) === 'Inform' && /cake/.test(u.text));
      if (news < 0) continue;
      asDesigned++;
      expect(said[news + 1]).toBe(hers);
      expect(acts(hers!)).toBe('Disagree');
      expect(acts(his!)).toMatch(/^Disagree:insist/);
      expect(said.indexOf(his!)).toBeGreaterThan(news + 1);
      expect(acts(said[said.indexOf(his!) + 1]!)).toBe('Disagree:stand');
    }
    expect(asDesigned).toBeGreaterThanOrEqual(4);
  });

  it('at the fridge Tom finds out: "There is no cake. The Voice lied!"', () => {
    const { sim, tom, fridge } = plant(2);
    tom.needs.hunger = 30;
    // Left to himself, the hungry boy goes for the cake.
    sim.autonomy = true;
    for (const c of sim.characters) if (c !== tom) c.idleUntil = sim.tick + 100 * HOUR;
    runUntil(sim, () => sim.countOf('found-out') > 0 && tom.voiceTrust < START_VOICE_TRUST, 3 * HOUR, 'Tom at the fridge');
    expect(tom.voiceTrust).toBe(START_VOICE_TRUST - VOICE_CAUGHT);
    expect(findBelief(tom.beliefs, subjectOfObject(fridge.index), 'has:cake')?.object).not.toBe('yes');
    const outcry = sim.said.find((u) => u.speaker === TOM && acts(u) === 'Complain+Accuse')!;
    expect(outcry).toBeDefined();
    expect(outcry.text).toMatch(/no cake/);
    expect(outcry.text).toMatch(/The Voice (lied|fibbed|made things up)/);
    expect(sim.chronicle.some((e) => e.text === 'Tom found no cake in the fridge. The Voice had said otherwise.')).toBe(true);
    // The next thing the Voice says about it is not believed so easily.
    expect(tom.voiceTrust).toBeLessThan(tom.relations[EMA]!.trust);
  });

  it('can come out in the very words of the design', () => {
    const { sim, tom, ema, fridge } = plant(1);
    const it = objectRef('fridge', fridge.index);
    const cake: Thought = { act: 'Inform', tone: 'excited', content: { subject: it, verb: 'hold', object: thing('cake') } };
    const told = [...ways(sim, tom, ema, [cake])];
    expect(told).toContain('Hey! There is a cake in the fridge!');
    const empty: Thought = { act: 'Disagree', content: { subject: it, verb: 'be', object: thing('empty') }, report: { by: me(ema), verb: 'see' } };
    expect([...ways(sim, ema, tom, [empty], it)]).toContain('No. It is empty. I looked.');
    const insist: Thought = { act: 'Disagree', kind: 'insist', tone: 'excited', content: { subject: it, verb: 'hold', object: thing('cake') }, report: { by: voiceRef(), verb: 'say' } };
    expect([...ways(sim, tom, ema, [insist], it)]).toContain('The Voice said there is a cake!');
    const outcry: Thought[] = [
      { act: 'Complain', tone: 'sad', content: { subject: it, verb: 'hold', object: thing('cake'), mode: 'is-not' } },
      { act: 'Accuse', tone: 'angry', content: { subject: voiceRef(), verb: 'lie', time: 'past' } },
    ];
    expect([...ways(sim, tom, null, outcry, null, it)]).toContain('There is no cake. The Voice lied!');
  });

  it('comes out differently when the states are different', () => {
    // Ema has not looked: she takes his word for it.
    const sim = quietFamily(2);
    const [, , ema] = sim.characters as [Character, Character, Character, Character];
    const fridge = find(sim, 'fridge');
    sim.enqueue({ type: 'tell', character: TOM, object: fridge.index, relation: 'has', item: 'cake', value: true });
    sim.enqueue({ type: 'do-to', character: TOM, target: EMA, action: 'chat' });
    runUntil(sim, () => sim.countOf('chat') > 0, 2 * HOUR, 'the chat');
    const said = turns(sim, TOM, EMA);
    const news = said.findIndex((u) => u.speaker === TOM && acts(u) === 'Inform' && /cake/.test(u.text));
    expect(acts(said[news + 1]!)).toMatch(/^Agree/);
    expect(findBelief(ema.beliefs, subjectOfObject(fridge.index), 'has:cake')).toMatchObject({ object: 'yes', source: { kind: 'told', by: TOM } });
  });
});

describe('worked example: a negotiation that memory decides (docs/design.md section 8.8)', () => {
  /** Monday afternoon, homework due, and Ema wants the computer. */
  function afternoon(seed: number): { sim: Sim; hana: Character; ema: Character; desk: WorldObject } {
    const sim = quietFamily(seed);
    const [, hana, ema] = sim.characters as [Character, Character, Character, Character];
    sim.tick = 10 * HOUR;
    ema.homework = 'due';
    ema.needs.fun = 20;
    const desk = find(sim, 'computer_desk');
    return { sim, hana, ema, desk };
  }

  function ask(sim: Sim, ema: Character, desk: WorldObject): Utterance[] {
    const before = sim.countOf('chat');
    const from = sim.saidCount;
    ema.asking = { object: desk.index, action: 'play' };
    sim.enqueue({ type: 'do-to', character: EMA, target: HANA, action: 'chat' });
    runUntil(sim, () => sim.countOf('chat') > before || (sim.characters[EMA]!.talk === null && sim.saidCount > from + 3), 2 * HOUR, 'the talk');
    sim.run(2 * MINUTE);
    return turns(sim, EMA, HANA).filter((u) => u.id >= from);
  }

  it('a broken promise is remembered, and decides it', () => {
    for (const seed of [1, 2, 3, 4]) {
      const { sim, hana, ema, desk } = afternoon(seed);
      hana.relations[EMA]!.trust = 45;
      hana.recall.memories.push({ tick: sim.tick - 6 * DAY, what: 'broke-promise', actor: EMA, target: HANA, where: null, weight: -30, source: 'own', open: true });
      const said = ask(sim, ema, desk);
      expect(said.map(acts), `seed ${seed}`).toEqual(['Request:permission', 'Refuse', 'Offer+Promise', 'Remind+Refuse:first', 'Complain:unfair']);
      const [request, refusal, offer, reminder, storm] = said as [Utterance, Utterance, Utterance, Utterance, Utterance];
      expect(request.text).toBe('Mom, can I play on the computer?');
      expect(refusal.text).toMatch(/You (have not|haven't) done your homework\.$/);
      expect(offer.text).toMatch(/for (an|one) hour/);
      expect(reminder.text).toMatch(/last week/);
      expect(reminder.text).toMatch(/Homework first\.$/);
      expect(storm.text).toMatch(/unfair/);
      expect(storm.gesture).toBe('🙄');
      // No deal, no leave, and it goes down in the Chronicle with what was said.
      expect(sim.deals).toEqual([]);
      expect(ema.forbidden).toMatchObject({ group: 'screen' });
      expect(sim.chronicle.at(-1)!.text).toBe(`Hana would not let Ema play on the computer: "${reminder.text}"`);
    }
  });

  it('can come out in the very words of the design', () => {
    const { sim, hana, ema } = afternoon(1);
    const homework = thing('homework');
    const refusal: Thought = { act: 'Refuse', content: { subject: me(hana), verb: 'allow' }, reason: { subject: me(ema), verb: 'do', object: homework, time: 'perfect', mode: 'is-not' } };
    expect([...ways(sim, hana, ema, [refusal])]).toContain('No. You have not done your homework.');
    const offer: Thought[] = [
      { act: 'Offer', link: 'if', content: { subject: me(ema), verb: 'do', object: homework, time: 'future', how: ['later'] }, reason: { subject: me(ema), verb: 'play', how: ['for-an-hour'] } },
      { act: 'Promise', content: { subject: me(ema), verb: 'promise' } },
    ];
    expect([...ways(sim, ema, hana, offer, homework)]).toContain('If I play for one hour, I will do it after. I promise.');
    const reminder: Thought[] = [
      { act: 'Remind', content: { subject: me(ema), verb: 'promise', time: 'past', how: ['last-week', 'too'] } },
      { act: 'Refuse', kind: 'first', content: { subject: me(ema), verb: 'do', object: homework, mode: 'must', how: ['first'] } },
    ];
    expect([...ways(sim, hana, ema, reminder)]).toContain('You promised last week too. Homework first.');
    const storm: Thought = { act: 'Complain', kind: 'unfair', tone: 'irritated', content: { subject: thing('this'), verb: 'be', object: thing('unfair'), amount: 75 } };
    expect([...ways(sim, ema, hana, [storm])]).toContain('Ugh. This is so unfair.');
  });

  it('with trust and no bad memory the same offer makes a deal; keeping it raises trust', () => {
    const { sim, hana, ema, desk } = afternoon(1);
    const said = ask(sim, ema, desk);
    expect(said.map(acts)).toEqual(['Request:permission', 'Refuse', 'Offer+Promise', 'Agree:accept']);
    expect(sim.deals).toMatchObject([{ by: EMA, to: HANA, what: 'homework' }]);
    expect(ema.forbidden).toBeNull();
    expect(ema.intent).toMatchObject({ object: desk.index, action: 'play' });
    expect(sim.chronicle.at(-1)!.text).toBe('Ema and Hana made a deal: play on the computer for an hour now, homework after.');
    const trust = hana.relations[EMA]!.trust;
    ema.homework = 'done';
    sim.run(HOUR);
    expect(sim.deals).toEqual([]);
    expect(hana.relations[EMA]!.trust).toBeGreaterThan(trust);
    expect(sim.countOf('deal-kept')).toBe(1);
    expect(hana.recall.memories.some((m) => m.what === 'broke-promise')).toBe(false);
    // Remembered as a promise kept, not merely made.
    expect(hana.recall.memories.find((m) => m.what === 'kept-promise')?.clause).toMatchObject({ verb: 'keep-promise', subject: { kind: 'person', id: EMA } });
  });

  it('breaking it costs trust, is remembered, and is brought up the next time', () => {
    const { sim, hana, ema, desk } = afternoon(1);
    ask(sim, ema, desk);
    const trust = hana.relations[EMA]!.trust;
    // The evening goes by and the homework stays undone.
    for (let h = 0; h < 14 && sim.deals.length > 0; h++) {
      for (const c of sim.characters) c.needs = fullNeeds();
      sim.run(HOUR);
    }
    expect(sim.deals).toEqual([]);
    expect(sim.countOf('deal-broken')).toBe(1);
    expect(hana.relations[EMA]!.trust).toBeLessThan(trust);
    expect(hana.recall.memories.find((m) => m.what === 'broke-promise')).toMatchObject({ actor: EMA, target: HANA, open: true });
    // Tuesday afternoon: the same question, a different answer.
    for (const c of sim.characters) c.needs = fullNeeds();
    sim.tick = DAY + 10 * HOUR;
    ema.homework = 'due';
    ema.forbidden = null;
    ema.stress = 0;
    hana.relations[EMA]!.trust = 70;
    const said = ask(sim, ema, desk);
    expect(said.map(acts)).toEqual(['Request:permission', 'Refuse', 'Offer+Promise', 'Remind+Refuse:first', 'Complain:unfair']);
    expect(said[3]!.text).toMatch(/yesterday (too|as well)\. Homework first\.$/);
    expect(sim.deals).toEqual([]);
  });

  it('homework done, and believed done, gets leave at once', () => {
    const { sim, hana, ema, desk } = afternoon(2);
    ema.homework = 'done';
    const said = ask(sim, ema, desk);
    // She says so, and is taken at her word.
    expect(said.map(acts)).toEqual(['Request:permission', 'Refuse', 'Inform', 'Agree:accept']);
    expect(findBelief(hana.beliefs, homeworkSubject(EMA), 'homework')).toMatchObject({ object: 'done' });
    expect(ema.forbidden).toBeNull();
    expect(sim.countOf('allowed')).toBe(1);
  });
});

describe('talk in the house', () => {
  it('shows a bubble while something is said, and takes it away after', () => {
    const sim = quietFamily();
    const tom = sim.characters[TOM]!;
    const said = speak(sim, tom, [{ act: 'Complain', tone: 'sad', content: { subject: me(tom), verb: 'feel', object: thing('hunger'), amount: 80 } }])!;
    expect(said.to).toBeNull();
    expect(tom.saying).toMatchObject({ text: said.text, icon: said.icon, tone: 'sad', from: sim.tick });
    expect(tom.saying!.until).toBeGreaterThan(sim.tick + MINUTE);
    sim.run(tom.saying!.until - sim.tick + MINUTE);
    expect(tom.saying).toBeNull();
    // It stays in the transcript.
    expect(sim.said.filter((u) => u.speaker === TOM).map((u) => u.text)).toEqual([said.text]);
  });

  it('is overheard: whoever is in earshot learns what was said', () => {
    const sim = quietFamily();
    const [viktor, hana, , tom] = sim.characters as [Character, Character, Character, Character];
    const tv = find(sim, 'tv');
    place(viktor, 0, 12, 10);
    place(hana, 0, 13, 10);
    place(tom, 0, 12, 11);
    const broken: Thought = { act: 'Inform', content: { subject: objectRef('tv', tv.index), verb: 'be', object: thing('broken') } };
    const said = speak(sim, tom, [broken], { to: viktor })!;
    expect(said.heard.sort()).toEqual([VIKTOR, HANA]);
    // Hana, who was not spoken to, takes it in. Viktor answers for himself in a conversation.
    expect(thinksBroken(hana, tv, sim.tick)).toBe(true);
    expect(findBelief(hana.beliefs, subjectOfObject(tv.index), 'works')).toMatchObject({ source: { kind: 'told', by: TOM } });
    // Ema, upstairs, heard nothing.
    expect(thinksBroken(sim.characters[EMA]!, tv, sim.tick)).toBe(false);
  });

  it('a child asks about a word it does not know, and has learnt it', () => {
    let asked = 0;
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const sim = quietFamily(seed);
      const [, , ema, tom] = sim.characters as [Character, Character, Character, Character];
      const fridge = find(sim, 'fridge');
      fridge.stock = 0;
      lookInside(sim, ema, fridge);
      sim.enqueue({ type: 'tell', character: TOM, object: fridge.index, relation: 'has', item: 'cake', value: true });
      sim.enqueue({ type: 'do-to', character: TOM, target: EMA, action: 'chat' });
      runUntil(sim, () => sim.countOf('chat') > 0, 2 * HOUR, 'the chat');
      const said = turns(sim, TOM, EMA);
      const question = said.findIndex((u) => acts(u) === 'Ask:word');
      if (question < 0) continue;
      asked++;
      const word = /'(\w+)'/.exec(said[question]!.text)![1]!;
      expect(acts(said[question + 1]!)).toBe('Inform:define');
      expect(said[question + 1]!.text).toMatch(/means? /);
      expect(tom.words).toContain(word);
      expect(sim.events.some((e) => e.kind === 'learnt' && e.text === `Tom picked up a new word from Ema: "${word}".`)).toBe(true);
      // And the talk goes on from where it was.
      expect(said[question + 2]!.speaker).toBe(TOM);
      expect(acts(said[question + 2]!)).toMatch(/^Disagree/);
    }
    expect(asked).toBeGreaterThan(0);
  });

  it('nobody says the same sentence twice within ten game minutes', () => {
    for (const seed of [1, 2]) {
      const sim = familySim(seed);
      const last = new Map<string, number>();
      let seen = 0;
      let count = 0;
      for (let h = 0; h < 72; h++) {
        sim.run(HOUR);
        for (const u of sim.said) {
          if (u.id < seen) continue;
          for (const sentence of sentencesOf(u.text)) {
            const key = `${u.speaker}|${sentenceKey(sentence)}`;
            const before = last.get(key);
            if (before !== undefined) expect(u.tick - before, `${sim.characters[u.speaker]!.name}: "${sentence}"`).toBeGreaterThanOrEqual(REPEAT_TICKS);
            last.set(key, u.tick);
            expect(faults(sentence), sentence).toEqual([]);
          }
          count++;
        }
        seen = sim.saidCount;
      }
      // Three days of family life are not silent.
      expect(count).toBeGreaterThan(150);
    }
  });

  it('plays out word for word the same from the same seed', () => {
    const play = (): Sim => {
      const sim = familySim(5);
      sim.run(DAY);
      return sim;
    };
    const a = play();
    const b = play();
    expect(a.said.length).toBeGreaterThan(40);
    expect(a.said.map((u) => u.text)).toEqual(b.said.map((u) => u.text));
    expect(JSON.stringify(a.snapshot())).toBe(JSON.stringify(b.snapshot()));
  });

  it('over a school week the children ask for leave, and homework gets done or does not', () => {
    let asked = 0;
    let homework = 0;
    for (const seed of [1, 2, 3]) {
      const sim = familySim(seed);
      sim.run(5 * DAY);
      asked += sim.countOf('forbade') + sim.countOf('allowed') + sim.countOf('deal');
      homework += sim.countOf('homework');
      // Whatever was agreed has been settled one way or the other by the weekend.
      expect(sim.deals.filter((d) => d.due < sim.tick - HOUR)).toEqual([]);
    }
    expect(asked).toBeGreaterThanOrEqual(3);
    expect(homework).toBeGreaterThanOrEqual(2);
  }, 120_000);

  it('greets once, not at every meeting', () => {
    const sim = familySim(4);
    sim.run(DAY);
    const greetings = new Map<string, number[]>();
    for (const u of sim.said) {
      if (u.thoughts[0]!.act !== 'Greet' || u.to === null) continue;
      const key = `${u.speaker}>${u.to}`;
      greetings.set(key, [...(greetings.get(key) ?? []), u.tick]);
    }
    expect(greetings.size).toBeGreaterThan(3);
    for (const [key, ticks] of greetings) {
      for (let i = 1; i < ticks.length; i++) expect(ticks[i]! - ticks[i - 1]!, key).toBeGreaterThanOrEqual(2 * HOUR);
    }
  });

  it('tells nobody what they were just told by the same person', () => {
    const sim = quietFamily();
    const [viktor, , , tom] = sim.characters as [Character, Character, Character, Character];
    const tv = find(sim, 'tv');
    tv.broken = true;
    place(tom, 0, 12, 10);
    sim.run(MINUTE + 1);
    expect(thinksBroken(tom, tv, sim.tick)).toBe(true);
    place(viktor, -1, 8, 9);
    sim.enqueue({ type: 'do-to', character: TOM, target: VIKTOR, action: 'chat' });
    runUntil(sim, () => sim.countOf('chat') > 0, 2 * HOUR, 'the chat');
    const said = turns(sim, TOM, VIKTOR);
    const news = said.filter((u) => acts(u) === 'Inform' && /TV/.test(u.text));
    expect(news.map((u) => u.speaker)).toEqual([TOM]);
    // Viktor, who is handy, says he will see to it.
    expect(said.some((u) => u.speaker === VIKTOR && acts(u) === 'Promise:will')).toBe(true);
    expect(viktor.errands).toMatchObject([{ object: tv.index }]);
  });
});

describe('talk that goes by what each one knows and may do', () => {
  it('advises what the other one could do, not what the adviser would', () => {
    const sim = quietFamily();
    const [viktor, hana, ema, tom] = sim.characters as [Character, Character, Character, Character];
    for (const [adviser, advised] of [[hana, tom], [tom, hana], [viktor, ema], [ema, viktor], [tom, ema]] as const) {
      for (const need of NEEDS) {
        const way = reason(sim, adviser, need, advised);
        if (way.object && way.action) expect(suits(sim, advised, way.object, way.action), `${adviser.name} to ${advised.name} for ${need}: ${way.object.type.id}.${way.action.id}`).toBe(true);
      }
    }
    // Nobody is sent to a bed that is not theirs.
    expect(reason(sim, tom, 'energy', hana).object?.index).not.toBe(tom.bed);
    expect(reason(sim, hana, 'energy', tom).object?.index).not.toBe(hana.bed);
  });

  it('a hungry child is told what a child can do, asks why, and then does it', () => {
    let asked = 0;
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const sim = quietFamily(seed);
      const tom = sim.characters[TOM]!;
      tom.needs.hunger = 20;
      sim.enqueue({ type: 'do-to', character: TOM, target: HANA, action: 'chat' });
      runUntil(sim, () => sim.countOf('chat') > 0, 2 * HOUR, 'the chat');
      const said = turns(sim, TOM, HANA);
      const advice = said.findIndex((u) => u.speaker === HANA && acts(u) === 'Propose:advise');
      expect(advice, `seed ${seed}`).toBeGreaterThanOrEqual(0);
      // However many times he asks why, in the end he answers what was said.
      const after = said.slice(advice + 1);
      if (after.some((u) => acts(u) === 'Ask:why')) {
        asked++;
        expect(after.some((u) => u.speaker === HANA && /^Inform:(because|said-so)/.test(acts(u)))).toBe(true);
      }
      const answer = after.filter((u) => u.speaker === TOM && !acts(u).startsWith('Ask')).at(0)!;
      expect(acts(answer), `seed ${seed}: ${said.map((u) => u.text).join(' / ')}`).toBe('Agree:accept');
      expect(tom.intent).not.toBeNull();
      const object = sim.world.objects[tom.intent!.object]!;
      expect(suits(sim, tom, object, sim.catalog.find(object.type.id, tom.intent!.action)!)).toBe(true);
    }
    expect(asked).toBeGreaterThan(0);
  });

  /** Viktor, Hana and Tom together in the living room; Tom and Hana have both seen the shower upstairs broken. */
  function threeInARoom(seed: number): { sim: Sim; viktor: Character; hana: Character; tom: Character; shower: WorldObject } {
    const sim = quietFamily(seed);
    const [viktor, hana, , tom] = sim.characters as [Character, Character, Character, Character];
    const shower = find(sim, 'shower');
    place(viktor, 0, 12, 10);
    place(hana, 0, 13, 10);
    place(tom, 0, 12, 11);
    shower.broken = true;
    see(sim, tom, shower);
    see(sim, hana, shower);
    return { sim, viktor, hana, tom, shower };
  }

  it('a bystander who has seen it since puts a word in, and is believed', () => {
    for (const seed of [1, 2, 3]) {
      const { sim, viktor, hana, tom, shower } = threeInARoom(seed);
      // It was mended, and only Hana has seen that.
      shower.broken = false;
      sim.run(10 * MINUTE);
      see(sim, hana, shower);
      sim.enqueue({ type: 'do-to', character: TOM, target: VIKTOR, action: 'chat' });
      runUntil(sim, () => sim.countOf('chat') > 0, 2 * HOUR, 'the chat');
      const news = sim.said.findIndex((u) => u.speaker === TOM && u.to === VIKTOR && acts(u) === 'Inform' && /shower/.test(u.text));
      expect(news, `seed ${seed}`).toBeGreaterThanOrEqual(0);
      const chime = sim.said[news + 1]!;
      expect(chime.speaker).toBe(HANA);
      expect(acts(chime)).toBe('Disagree');
      expect(chime.thoughts[0]!.report).toMatchObject({ verb: 'see' });
      expect(thinksBroken(viktor, shower, sim.tick)).toBe(false);
      expect(thinksBroken(tom, shower, sim.tick)).toBe(false);
      // Nobody promises to mend what works, and it is not brought up again.
      expect(viktor.errands).toEqual([]);
      expect(sim.said.slice(news + 2).some((u) => /shower/.test(u.text))).toBe(false);
    }
  });

  it('a bystander whose knowledge is older keeps quiet', () => {
    const { sim, viktor, hana, tom, shower } = threeInARoom(1);
    // Hana saw it mended; then it broke again, and only Tom has seen that.
    shower.broken = false;
    see(sim, hana, shower);
    sim.run(10 * MINUTE);
    shower.broken = true;
    see(sim, tom, shower);
    sim.enqueue({ type: 'do-to', character: TOM, target: VIKTOR, action: 'chat' });
    runUntil(sim, () => sim.countOf('chat') > 0, 2 * HOUR, 'the chat');
    expect(sim.said.some((u) => u.speaker === HANA && u.thoughts[0]!.act === 'Disagree')).toBe(false);
    expect(thinksBroken(viktor, shower, sim.tick)).toBe(true);
    expect(thinksBroken(tom, shower, sim.tick)).toBe(true);
  });

  it('whoever eats the last slice knows there is none left', () => {
    const sim = quietFamily();
    const tom = sim.characters[TOM]!;
    const fridge = find(sim, 'fridge');
    sim.enqueue({ type: 'set-object', object: fridge.index, items: { cake: 1 } });
    sim.enqueue({ type: 'tell', character: TOM, object: fridge.index, relation: 'has', item: 'cake', value: true });
    sim.step();
    expect(fridge.items['cake']).toBe(1);
    sim.enqueue({ type: 'do', character: TOM, object: fridge.index, action: 'cake' });
    runUntil(sim, () => (fridge.items['cake'] ?? 0) === 0, 2 * HOUR, 'the cake eaten');
    expect(findBelief(tom.beliefs, subjectOfObject(fridge.index), 'has:cake')).toMatchObject({ object: 'no', source: { kind: 'seen' } });
    // The Voice told the truth, and he saw so for himself: a little more Trust, and nothing to be let down by.
    expect(tom.voiceTrust).toBe(START_VOICE_TRUST + VOICE_RIGHT);
    expect(sim.countOf('found-out')).toBe(0);
    expect(sim.said.some((u) => /no cake/.test(u.text))).toBe(false);
  });

  it('the reason given with a complaint is heard', () => {
    const sim = quietFamily(2);
    const [, hana, ema] = sim.characters as [Character, Character, Character, Character];
    const fridge = find(sim, 'fridge');
    fridge.stock = 0;
    lookInside(sim, ema, fridge);
    ema.needs.hunger = 20;
    sim.enqueue({ type: 'do-to', character: EMA, target: HANA, action: 'chat' });
    runUntil(sim, () => sim.countOf('chat') > 0, 2 * HOUR, 'the chat');
    expect(turns(sim, EMA, HANA).some((u) => u.speaker === EMA && /fridge|no food/.test(u.text))).toBe(true);
    expect(findBelief(hana.beliefs, subjectOfObject(fridge.index), 'holds')).toMatchObject({ object: 'none', source: { kind: 'told', by: EMA } });
    // Having said what is wrong, she is not asked how she is.
    expect(turns(sim, EMA, HANA).some((u) => u.speaker === HANA && /^Ask:(how|wrong)/.test(acts(u)))).toBe(false);
  });

  it('a child takes sarcasm at its word, and is put right', () => {
    for (const seed of [1, 2, 3]) {
      const sim = quietFamily(seed);
      const [, , ema, tom] = sim.characters as [Character, Character, Character, Character];
      const shower = find(sim, 'shower');
      shower.broken = true;
      see(sim, ema, shower);
      // In a foul mood the teenager says the opposite of what she means.
      ema.needs = { hunger: 38, thirst: 45, bladder: 60, bowel: 60, energy: 30, hygiene: 20, fun: 12, social: 25 };
      sim.run(5);
      expect(ema.mood).toBeLessThan(20);
      sim.enqueue({ type: 'do-to', character: EMA, target: TOM, action: 'chat' });
      runUntil(sim, () => sim.countOf('chat') > 0, 2 * HOUR, 'the chat');
      const said = turns(sim, EMA, TOM);
      const news = said.findIndex((u) => u.speaker === EMA && u.sarcastic);
      expect(news, `seed ${seed}: ${said.map((u) => u.text).join(' / ')}`).toBeGreaterThanOrEqual(0);
      expect(said[news]!.text).toMatch(/^(Oh great|Lovely|Brilliant)\. The shower/);
      expect(acts(said[news + 1]!)).toBe('Agree:good');
      expect(said[news + 1]!.speaker).toBe(TOM);
      expect(acts(said[news + 2]!)).toBe('Disagree:meant-not');
      // He heard what was said, all the same.
      expect(thinksBroken(tom, shower, sim.tick)).toBe(true);
    }
  });
});
